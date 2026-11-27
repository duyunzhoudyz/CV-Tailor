import React, { useEffect, useMemo, useState } from 'react';
import {
  CollectionRendererContext,
  DefaultCollectionRenderer,
} from 'react-aria-components';
import type { Key } from 'react-aria-components';
import {
  RiAddLine,
  RiCheckboxBlankLine,
  RiCheckboxFill,
  RiCloseLine,
  RiDeleteBinLine,
  RiFilter3Line,
  RiNodeTree,
} from '@remixicon/react';
import { Label } from '@/components/base/input/label';
import { HintText } from '@/components/base/input/hint-text';
import { Input } from '@/components/base/input/input';
import { SearchField } from '@/components/base/search-field/search-field';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Tag, TagGroup } from '@/components/base/tag-group/tag-group';
import { Popover, PopoverTrigger } from '@/components/base/popover/popover';
import { TreeView, TreeViewItem } from '@/components/base/tree-view/tree-view';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { cx } from '@/utils/cx';
import type { TreeOption } from '@/methodology/careerProfiles';

export interface TreeSelectFieldProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  placeholder?: string;
  treeOptions: TreeOption[];
  values: string[];
  onChange: (nextValues: string[]) => void;
  quickSuggestions?: string[];
  /** Optional resume roleCategory (e.g. 'backend', 'ai-algorithm') to pin and auto-expand the matching skill domain first. */
  preferredRoleCategory?: string;
  className?: string;
}

// Bypass per-row motion height-auto measurement for large 600+ skill taxonomies
// so live search filtering and expand-all stay instant without layout thrashing.
const INSTANT_TREE_RENDERER = { ...DefaultCollectionRenderer };

// Auto-expand down to leaves when search results are focused; for broad single-char
// queries matching >120 leaves, expand only top-level domains to keep typing instant.
const AUTO_EXPAND_ALL_LEAF_THRESHOLD = 120;

const ROLE_CATEGORY_TO_SKILL_DOMAIN: Record<string, string> = {
  frontend: 'cat-frontend',
  backend: 'cat-backend',
  'ai-algorithm': 'cat-ai',
  data: 'cat-data',
  cloud: 'cat-cloud-sec',
  qa: 'cat-qa',
  product: 'cat-product',
  design: 'cat-design',
  operations: 'cat-marketing',
  finance: 'cat-finance-legal',
  hardware: 'cat-hardware',
  research: 'cat-research-bio',
  management: 'cat-management-general',
  'general-function': 'cat-finance-legal',
};

interface NodeStats {
  total: number;
  selected: number;
}

function isBranchNode(node: TreeOption): boolean {
  return Boolean(node.children && node.children.length > 0);
}

function resolvePreferredDomainId(
  preferredRoleCategory: string | undefined,
  nodes: TreeOption[]
): string | null {
  if (!preferredRoleCategory) return null;
  const trimmed = preferredRoleCategory.trim();
  if (!trimmed) return null;
  if (nodes.some((n) => n.id === trimmed)) return trimmed;
  const mapped = ROLE_CATEGORY_TO_SKILL_DOMAIN[trimmed];
  if (mapped && nodes.some((n) => n.id === mapped)) return mapped;
  return null;
}

function collectDefaultExpandedIds(nodes: TreeOption[]): string[] {
  const first = nodes[0];
  if (!first) return [];
  const ids = [first.id];
  const firstSubBranch = first.children?.find((child) => isBranchNode(child));
  if (firstSubBranch) {
    ids.push(firstSubBranch.id);
  }
  return ids;
}

function collectDomainAndSubBranchIds(domain: TreeOption): string[] {
  const ids = [domain.id];
  for (const child of domain.children ?? []) {
    if (isBranchNode(child)) {
      ids.push(child.id);
    }
  }
  return ids;
}

function collectAllBranchIds(nodes: TreeOption[], acc: string[] = []): string[] {
  for (const node of nodes) {
    if (isBranchNode(node)) {
      acc.push(node.id);
      collectAllBranchIds(node.children!, acc);
    }
  }
  return acc;
}

function collectCollapsedPlaceholderIds(
  nodes: TreeOption[],
  expandedKeys: Set<Key>,
  acc: string[] = []
): string[] {
  for (const node of nodes) {
    if (isBranchNode(node)) {
      if (expandedKeys.has(node.id)) {
        collectCollapsedPlaceholderIds(node.children!, expandedKeys, acc);
      } else {
        acc.push(`${node.id}::__collapsed`);
      }
    }
  }
  return acc;
}

function computeTreeStats(
  nodes: TreeOption[],
  selectedSet: Set<string>,
  map: Map<string, NodeStats> = new Map()
): NodeStats {
  let total = 0;
  let selected = 0;
  for (const node of nodes) {
    if (isBranchNode(node)) {
      const childStats = computeTreeStats(node.children!, selectedSet, map);
      map.set(node.id, childStats);
      total += childStats.total;
      selected += childStats.selected;
    } else {
      total += 1;
      if (selectedSet.has(node.label.toLowerCase())) {
        selected += 1;
      }
    }
  }
  return { total, selected };
}

function countLeaves(nodes: TreeOption[]): number {
  let count = 0;
  for (const node of nodes) {
    if (isBranchNode(node)) {
      count += countLeaves(node.children!);
    } else {
      count += 1;
    }
  }
  return count;
}

function filterTreeBySelected(
  nodes: TreeOption[],
  selectedSet: Set<string>
): { nodes: TreeOption[]; leafCount: number; branchIds: string[] } {
  const result: TreeOption[] = [];
  let leafCount = 0;
  const branchIds: string[] = [];

  for (const node of nodes) {
    if (isBranchNode(node)) {
      const filteredChildren = filterTreeBySelected(node.children!, selectedSet);
      if (filteredChildren.nodes.length > 0) {
        result.push({ ...node, children: filteredChildren.nodes });
        branchIds.push(node.id, ...filteredChildren.branchIds);
        leafCount += filteredChildren.leafCount;
      }
    } else if (selectedSet.has(node.label.toLowerCase())) {
      result.push(node);
      leafCount += 1;
    }
  }

  return { nodes: result, leafCount, branchIds };
}

function filterTreeByTokens(
  nodes: TreeOption[],
  tokens: string[],
  ancestorText = ''
): { nodes: TreeOption[]; leafCount: number; branchIds: string[] } {
  const result: TreeOption[] = [];
  let leafCount = 0;
  const branchIds: string[] = [];

  for (const node of nodes) {
    const combinedText = ancestorText
      ? `${ancestorText} ${node.label.toLowerCase()}`
      : node.label.toLowerCase();
    const selfOrPathMatched = tokens.every((tok) => combinedText.includes(tok));

    if (isBranchNode(node)) {
      if (selfOrPathMatched) {
        // Branch label/path matched directly: keep its full subtree so users browsing a domain/subcategory see every skill.
        const subBranches = collectAllBranchIds(node.children!);
        const subLeafCount = countLeaves(node.children!);
        result.push(node);
        branchIds.push(node.id, ...subBranches);
        leafCount += subLeafCount;
      } else {
        const filteredChildren = filterTreeByTokens(node.children!, tokens, combinedText);
        if (filteredChildren.nodes.length > 0) {
          result.push({ ...node, children: filteredChildren.nodes });
          branchIds.push(node.id, ...filteredChildren.branchIds);
          leafCount += filteredChildren.leafCount;
        }
      }
    } else if (selfOrPathMatched) {
      result.push(node);
      leafCount += 1;
    }
  }

  return { nodes: result, leafCount, branchIds };
}

/**
 * BoardUI Two-Column Wide TreeSelect + TagGroup + IME-safe Custom Input.
 * Supports 3-level skill taxonomies (domain -> subcategory -> skill),
 * role-aware domain pinning, domain quick-navigation rail, selected-only view,
 * real-time search filtering, leading checkboxes, and a bottom selected tray.
 */
export const TreeSelectField: React.FC<TreeSelectFieldProps> = ({
  label,
  hint,
  placeholder = '输入技能名按回车添加，或右侧从技能树勾选',
  treeOptions,
  values,
  onChange,
  quickSuggestions = [],
  preferredRoleCategory,
  className,
}) => {
  const preferredDomainId = useMemo(
    () => resolvePreferredDomainId(preferredRoleCategory, treeOptions),
    [preferredRoleCategory, treeOptions]
  );

  const orderedTreeOptions = useMemo(() => {
    if (!preferredDomainId) return treeOptions;
    const idx = treeOptions.findIndex((n) => n.id === preferredDomainId);
    if (idx <= 0) return treeOptions;
    return [treeOptions[idx], ...treeOptions.slice(0, idx), ...treeOptions.slice(idx + 1)];
  }, [preferredDomainId, treeOptions]);

  const [draft, setDraft] = useState('');
  const [treeOpen, setTreeOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  const [activeDomainId, setActiveDomainId] = useState<string>('all');
  const [manualExpandedKeys, setManualExpandedKeys] = useState<Set<Key>>(
    () => new Set(collectDefaultExpandedIds(orderedTreeOptions))
  );
  const [searchExpandedState, setSearchExpandedState] = useState<{
    query: string;
    keys: Set<Key>;
  } | null>(null);

  useEffect(() => {
    setManualExpandedKeys(new Set(collectDefaultExpandedIds(orderedTreeOptions)));
    setActiveDomainId('all');
  }, [preferredDomainId, orderedTreeOptions]);

  const treeFade = useScrollFade();
  const railFade = useScrollFade();

  const selectedSet = useMemo(
    () => new Set(values.map((v) => v.trim().toLowerCase())),
    [values]
  );

  const fullDomainStatsMap = useMemo(() => {
    const map = new Map<string, NodeStats>();
    computeTreeStats(orderedTreeOptions, selectedSet, map);
    return map;
  }, [orderedTreeOptions, selectedSet]);

  const fullLeafCount = useMemo(() => countLeaves(orderedTreeOptions), [orderedTreeOptions]);

  const queryTokens = useMemo(
    () =>
      searchQuery
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    [searchQuery]
  );
  const isSearching = queryTokens.length > 0;
  const normalizedQuery = queryTokens.join(' ');

  const domainScopedTree = useMemo(() => {
    if (activeDomainId === 'all') return orderedTreeOptions;
    const target = orderedTreeOptions.find((n) => n.id === activeDomainId);
    return target ? [target] : orderedTreeOptions;
  }, [activeDomainId, orderedTreeOptions]);

  const allScopedBranchIds = useMemo(
    () => collectAllBranchIds(domainScopedTree),
    [domainScopedTree]
  );

  const { visibleTree, matchedLeafCount, matchedBranchIds, autoExpandBranchIds } = useMemo(() => {
    let workingNodes = domainScopedTree;
    let workingBranchIds: string[] = [];
    let workingLeafCount = countLeaves(workingNodes);

    if (onlySelected) {
      const selectedFiltered = filterTreeBySelected(workingNodes, selectedSet);
      workingNodes = selectedFiltered.nodes;
      workingBranchIds = selectedFiltered.branchIds;
      workingLeafCount = selectedFiltered.leafCount;
    }

    if (!isSearching) {
      return {
        visibleTree: workingNodes,
        matchedLeafCount: workingLeafCount,
        matchedBranchIds: onlySelected ? workingBranchIds : allScopedBranchIds,
        autoExpandBranchIds: onlySelected ? workingBranchIds : ([] as string[]),
      };
    }

    const filtered = filterTreeByTokens(workingNodes, queryTokens);
    const autoIds =
      filtered.leafCount <= AUTO_EXPAND_ALL_LEAF_THRESHOLD
        ? filtered.branchIds
        : filtered.nodes.filter((n) => isBranchNode(n)).map((n) => n.id);

    return {
      visibleTree: filtered.nodes,
      matchedLeafCount: filtered.leafCount,
      matchedBranchIds: filtered.branchIds,
      autoExpandBranchIds: autoIds,
    };
  }, [domainScopedTree, onlySelected, selectedSet, isSearching, queryTokens, allScopedBranchIds]);

  const { statsMap, totalLeafCount } = useMemo(() => {
    const map = new Map<string, NodeStats>();
    const rootTotals = computeTreeStats(visibleTree, selectedSet, map);
    return { statsMap: map, totalLeafCount: rootTotals.total };
  }, [visibleTree, selectedSet]);

  const filterKey = `${normalizedQuery}|${onlySelected ? 'sel' : 'all'}|${activeDomainId}`;

  const activeExpandedKeys = useMemo<Set<Key>>(() => {
    if (!isSearching && !onlySelected) return manualExpandedKeys;
    if (searchExpandedState?.query === filterKey) {
      return searchExpandedState.keys;
    }
    return new Set<Key>(autoExpandBranchIds);
  }, [isSearching, onlySelected, manualExpandedKeys, autoExpandBranchIds, filterKey, searchExpandedState]);

  const collapsedPlaceholderKeys = useMemo<Set<Key>>(
    () => new Set(collectCollapsedPlaceholderIds(visibleTree, activeExpandedKeys)),
    [visibleTree, activeExpandedKeys]
  );

  const handleExpandedChange = (nextKeys: Set<Key>) => {
    if (!isSearching && !onlySelected) {
      setManualExpandedKeys(new Set(nextKeys));
      return;
    }
    setSearchExpandedState({ query: filterKey, keys: new Set(nextKeys) });
  };

  const toggleBranchExpanded = (branchId: string) => {
    const next = new Set(activeExpandedKeys);
    if (next.has(branchId)) {
      next.delete(branchId);
    } else {
      next.add(branchId);
    }
    handleExpandedChange(next);
  };

  const activeExpandDomain = useMemo(() => {
    if (activeDomainId !== 'all') {
      return orderedTreeOptions.find((n) => n.id === activeDomainId) ?? orderedTreeOptions[0] ?? null;
    }
    return (
      orderedTreeOptions.find((n) => manualExpandedKeys.has(n.id)) ??
      orderedTreeOptions[0] ??
      null
    );
  }, [activeDomainId, orderedTreeOptions, manualExpandedKeys]);

  const currentDomainBranchIds = useMemo(
    () => (activeExpandDomain ? collectAllBranchIds([activeExpandDomain]) : []),
    [activeExpandDomain]
  );

  const handleExpandAll = () => {
    if (isSearching || onlySelected) {
      setSearchExpandedState({ query: filterKey, keys: new Set(matchedBranchIds) });
    } else if (currentDomainBranchIds.length > 0) {
      setManualExpandedKeys((prev) => new Set([...prev, ...currentDomainBranchIds]));
    }
  };

  const handleCollapseAll = () => {
    if (isSearching || onlySelected) {
      setSearchExpandedState({ query: filterKey, keys: new Set() });
    } else {
      setManualExpandedKeys(new Set());
    }
  };

  const handleSelectDomainRail = (domainId: string) => {
    if (domainId === 'all' || domainId === activeDomainId) {
      setActiveDomainId('all');
      treeFade.reset();
      return;
    }
    setActiveDomainId(domainId);
    const domainNode = orderedTreeOptions.find((n) => n.id === domainId);
    if (domainNode && !isSearching && !onlySelected) {
      setManualExpandedKeys(new Set(collectDomainAndSubBranchIds(domainNode)));
    }
    treeFade.reset();
  };

  const closeTreePopover = () => {
    setTreeOpen(false);
    treeFade.reset();
    railFade.reset();
    setSearchQuery('');
    setOnlySelected(false);
    setActiveDomainId('all');
  };

  const addTags = (raw: string) => {
    const pieces = raw
      .split(/[,，、;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (pieces.length === 0) return;
    const merged = [...values];
    for (const p of pieces) {
      if (!merged.some((existing) => existing.toLowerCase() === p.toLowerCase())) {
        merged.push(p);
      }
    }
    onChange(merged);
  };

  const toggleItem = (itemLabel: string) => {
    const exists = values.some((v) => v.toLowerCase() === itemLabel.toLowerCase());
    if (exists) {
      onChange(values.filter((v) => v.toLowerCase() !== itemLabel.toLowerCase()));
    } else {
      onChange([...values, itemLabel]);
    }
  };

  const handleCommitDraft = () => {
    if (!draft.trim()) return;
    addTags(draft);
    setDraft('');
  };

  const unusedSuggestions = quickSuggestions.filter(
    (s) => !selectedSet.has(s.toLowerCase())
  );

  const renderTreeNodes = (nodes: TreeOption[], depth = 0): React.ReactNode =>
    nodes.map((node) => {
      if (isBranchNode(node)) {
        const stats = statsMap.get(node.id) ?? { total: 0, selected: 0 };
        const hasSelected = stats.selected > 0;
        const isExpanded = activeExpandedKeys.has(node.id);
        const placeholderId = `${node.id}::__collapsed`;
        return (
          <TreeViewItem
            key={node.id}
            id={node.id}
            label={node.label}
            className={depth === 0 ? 'text-body-2-medium' : undefined}
            onAction={() => toggleBranchExpanded(node.id)}
            trailingContent={
              <span
                className={cx(
                  'inline-flex items-center rounded-md px-1.5 py-0.5 text-caption-2-medium tabular-nums',
                  hasSelected
                    ? 'bg-status-blue-background text-accent-600'
                    : 'text-text-tertiary'
                )}
              >
                {hasSelected ? `${stats.selected} / ${stats.total}` : `${stats.total}`}
              </span>
            }
          >
            {isExpanded ? (
              renderTreeNodes(node.children!, depth + 1)
            ) : (
              // Synthetic disabled placeholder preserves React Aria's hasChildItems chevron
              // without reusing any real descendant ID or receiving keyboard focus.
              <TreeViewItem
                key={placeholderId}
                id={placeholderId}
                label=""
                textValue={`${node.label} 已折叠`}
                icon={null}
                isDisabled
                aria-hidden="true"
                className="hidden"
              />
            )}
          </TreeViewItem>
        );
      }

      const checked = selectedSet.has(node.label.toLowerCase());
      return (
        <TreeViewItem
          key={node.id}
          id={node.id}
          label={node.label}
          textValue={`${node.label}，${checked ? '已选' : '未选'}`}
          icon={checked ? RiCheckboxFill : RiCheckboxBlankLine}
          iconClassName={
            checked
              ? 'opacity-100 text-accent-600'
              : 'opacity-80 text-foreground-icon-tertiary'
          }
          className={
            checked
              ? 'bg-status-blue-background/35 text-accent-600'
              : undefined
          }
          trailingContent={
            <button
              type="button"
              role="checkbox"
              aria-checked={checked}
              aria-label={node.label}
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                toggleItem(node.label);
              }}
              className={cx(
                'cursor-pointer rounded-md px-1.5 py-0.5 text-caption-2-semibold transition-colors outline-none',
                checked
                  ? 'bg-status-blue-background text-accent-600'
                  : 'text-text-tertiary hover:bg-background-secondary-hover hover:text-text-primary'
              )}
            >
              {checked ? '已选' : '选择'}
            </button>
          }
          onAction={() => toggleItem(node.label)}
        />
      );
    });

  const expandTargetIds =
    isSearching || onlySelected ? matchedBranchIds : currentDomainBranchIds;
  const allExpanded =
    expandTargetIds.length > 0 && expandTargetIds.every((id) => activeExpandedKeys.has(id));
  const allCollapsed = activeExpandedKeys.size === 0;

  return (
    <div className={cx('flex w-full flex-col gap-1.5', className)}>
      {label ? <Label>{label}</Label> : null}

      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1">
          <Input
            size="small"
            value={draft}
            onChange={setDraft}
            placeholder={placeholder}
            aria-label={typeof label === 'string' ? label : '添加技能标签'}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                handleCommitDraft();
              }
            }}
          />
        </div>
        <Button
          variant="secondary"
          size="small"
          leadingIcon={RiAddLine}
          onClick={handleCommitDraft}
          disabled={!draft.trim()}
        >
          添加
        </Button>
        <PopoverTrigger
          isOpen={treeOpen}
          onOpenChange={(open) => {
            if (open) {
              setTreeOpen(true);
            } else {
              closeTreePopover();
            }
          }}
        >
          <Button
            variant="secondary"
            size="small"
            leadingIcon={RiNodeTree}
            aria-label="打开技能树选择器"
            className="shrink-0"
          >
            技能树
          </Button>
          <Popover
            aria-label="技能分类树选择器"
            placement="bottom end"
            className="w-[min(92vw,680px)] max-w-[calc(100vw-24px)] overflow-hidden p-0"
            dialogClassName="flex flex-col gap-0 p-0"
          >
            {/* Top Search & Control Bar */}
            <div className="flex flex-col gap-2 border-b border-separator-border bg-background-primary-default px-3.5 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-body-2-semibold text-text-primary">
                  按领域分类勾选标准 ATS 技能
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-caption-1-medium text-text-secondary tabular-nums">
                    已选 {values.length} 项
                  </span>
                  <IconButton
                    size="small"
                    icon={RiCloseLine}
                    aria-label="关闭技能树选择器"
                    onClick={closeTreePopover}
                  />
                </div>
              </div>

              <SearchField
                size="small"
                shape="rounded"
                aria-label="搜索技能或分类"
                placeholder="搜索技能、框架或领域（如 React / vLLM / 金融）"
                clearLabel="清空搜索"
                value={searchQuery}
                onChange={setSearchQuery}
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-caption-1-regular text-text-secondary tabular-nums">
                  {isSearching ? (
                    <>
                      命中{' '}
                      <span className="text-caption-1-semibold text-accent-600">
                        {matchedLeafCount}
                      </span>{' '}
                      项技能
                    </>
                  ) : onlySelected ? (
                    `当前已选筛选 · 显示 ${matchedLeafCount} 项`
                  ) : (
                    `共 ${orderedTreeOptions.length} 大类 · ${fullLeafCount} 项技能`
                  )}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  <Button
                    variant="ghost"
                    size="xs"
                    leadingIcon={RiFilter3Line}
                    aria-pressed={onlySelected}
                    disabled={values.length === 0 && !onlySelected}
                    className={cx(
                      'border',
                      onlySelected
                        ? 'border-accent-500/40 bg-status-blue-background text-accent-600 hover:bg-status-blue-background'
                        : 'border-border-button-default bg-background-primary-default text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary'
                    )}
                    onClick={() => {
                      setOnlySelected((prev) => !prev);
                      treeFade.reset();
                    }}
                  >
                    仅看已选 ({values.length})
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={allExpanded || totalLeafCount === 0}
                    onClick={handleExpandAll}
                  >
                    {isSearching || onlySelected ? '全部展开' : '展开当前领域'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={allCollapsed}
                    onClick={handleCollapseAll}
                  >
                    全部收起
                  </Button>
                </div>
              </div>
            </div>

            {/* Narrow-Screen Horizontal Domain Pill Strip */}
            <div
              aria-label="快速切换技能领域"
              className="flex items-center gap-1 overflow-x-auto border-b border-separator-border bg-background-secondary-default/55 px-3 py-2 sm:hidden"
            >
              <button
                type="button"
                aria-pressed={activeDomainId === 'all'}
                onClick={() => handleSelectDomainRail('all')}
                className={cx(
                  'shrink-0 cursor-pointer rounded-full border px-2.5 py-1 text-caption-2-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                  activeDomainId === 'all'
                    ? 'border-accent-500/40 bg-status-blue-background text-accent-600'
                    : 'border-border-button-default bg-background-primary-default text-text-secondary'
                )}
              >
                全部领域
              </button>
              {orderedTreeOptions.map((domain) => {
                const domainStats = fullDomainStatsMap.get(domain.id) ?? { total: 0, selected: 0 };
                const active = activeDomainId === domain.id;
                return (
                  <button
                    key={domain.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleSelectDomainRail(domain.id)}
                    className={cx(
                      'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-caption-2-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                      active
                        ? 'border-accent-500/40 bg-status-blue-background text-accent-600'
                        : 'border-border-button-default bg-background-primary-default text-text-secondary'
                    )}
                  >
                    <span>{domain.label}</span>
                    {domainStats.selected > 0 ? (
                      <span className="tabular-nums text-accent-600">({domainStats.selected})</span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Two-Column Wide Picker Body */}
            <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
              {/* Left 13-Domain Navigation Rail (Desktop / Wide Screens) */}
              <nav
                aria-label="技能大类快捷导航"
                className="relative hidden w-[196px] shrink-0 border-e border-separator-border bg-background-secondary-default/50 sm:flex sm:flex-col"
              >
                <div
                  onScroll={railFade.onScroll}
                  className="flex h-[360px] flex-col gap-0.5 overflow-y-auto overscroll-contain p-1.5"
                >
                  <button
                    type="button"
                    aria-pressed={activeDomainId === 'all'}
                    onClick={() => handleSelectDomainRail('all')}
                    className={cx(
                      'flex w-full cursor-pointer items-center justify-between gap-1.5 rounded-xl px-2.5 py-1.5 text-start text-caption-1-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                      activeDomainId === 'all'
                        ? 'bg-background-primary-default text-accent-600 shadow-2xs ring-1 ring-border-button-default'
                        : 'text-text-secondary hover:bg-background-primary-default/75 hover:text-text-primary'
                    )}
                  >
                    <span className="truncate">全部领域</span>
                    <span className="shrink-0 text-caption-2-medium text-text-tertiary tabular-nums">
                      {orderedTreeOptions.length}
                    </span>
                  </button>

                  {orderedTreeOptions.map((domain) => {
                    const domainStats = fullDomainStatsMap.get(domain.id) ?? {
                      total: 0,
                      selected: 0,
                    };
                    const active = activeDomainId === domain.id;
                    const isPinned = preferredDomainId === domain.id;
                    return (
                      <button
                        key={domain.id}
                        type="button"
                        aria-pressed={active}
                        title={domain.label}
                        onClick={() => handleSelectDomainRail(domain.id)}
                        className={cx(
                          'flex w-full cursor-pointer items-center justify-between gap-1.5 rounded-xl px-2.5 py-1.5 text-start text-caption-1-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                          active
                            ? 'bg-background-primary-default text-accent-600 shadow-2xs ring-1 ring-border-button-default'
                            : 'text-text-primary hover:bg-background-primary-default/75'
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-1">
                          <span className="truncate">{domain.label}</span>
                          {isPinned ? (
                            <span className="shrink-0 rounded bg-status-blue-background px-1 py-0.5 text-caption-2-semibold text-accent-600">
                              本岗
                            </span>
                          ) : null}
                        </span>
                        <span
                          className={cx(
                            'shrink-0 rounded-md px-1.5 py-0.5 text-caption-2-medium tabular-nums',
                            domainStats.selected > 0
                              ? 'bg-status-blue-background text-accent-600'
                              : 'text-text-tertiary'
                          )}
                        >
                          {domainStats.selected > 0 ? domainStats.selected : domainStats.total}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <ScrollFade
                  progress={railFade.progress}
                  surfaceClassName="from-background-secondary-default"
                />
              </nav>

              {/* Right 3-Level Skill Tree Grid */}
              <div className="relative min-w-0 flex-1 bg-background-primary-default">
                <div
                  onScroll={treeFade.onScroll}
                  className="h-[320px] overflow-y-auto overscroll-contain sm:h-[360px]"
                >
                  {visibleTree.length === 0 ? (
                    <div
                      role="status"
                      className="flex flex-col items-center gap-2 px-4 py-10 text-center"
                    >
                      <span className="text-body-2-regular text-text-secondary">
                        {onlySelected && !isSearching
                          ? '当前筛选范围内暂无已选技能'
                          : `未找到与「${searchQuery.trim()}」匹配的技能`}
                      </span>
                      <div className="flex flex-wrap items-center justify-center gap-1.5">
                        {searchQuery.trim() ? (
                          <Button
                            variant="secondary"
                            size="xs"
                            leadingIcon={RiAddLine}
                            onClick={() => {
                              addTags(searchQuery.trim());
                              setSearchQuery('');
                            }}
                          >
                            直接添加「{searchQuery.trim()}」
                          </Button>
                        ) : null}
                        {isSearching ? (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => setSearchQuery('')}
                          >
                            清空搜索
                          </Button>
                        ) : null}
                        {onlySelected ? (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => setOnlySelected(false)}
                          >
                            显示全部技能
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : (
                    <CollectionRendererContext.Provider value={INSTANT_TREE_RENDERER}>
                      <TreeView
                        aria-label="技能树"
                        size="sm"
                        selectionMode="none"
                        disabledKeys={collapsedPlaceholderKeys}
                        expandedKeys={activeExpandedKeys}
                        onExpandedChange={handleExpandedChange}
                        className="rounded-none border-0 p-1.5"
                      >
                        {renderTreeNodes(visibleTree)}
                      </TreeView>
                    </CollectionRendererContext.Provider>
                  )}
                </div>
                <ScrollFade
                  progress={treeFade.progress}
                  surfaceClassName="from-background-primary-default"
                />
              </div>
            </div>

            {/* Bottom Selected Skills Tray + Confirm Footer */}
            <div className="flex flex-col gap-2 border-t border-separator-border bg-background-secondary-default/65 px-3.5 py-2.5">
              {values.length > 0 ? (
                <div className="flex items-start justify-between gap-2">
                  <div
                    aria-label="当前已选技能托盘"
                    className="flex max-h-16 flex-1 flex-wrap items-center gap-1 overflow-y-auto"
                  >
                    {values.map((skill) => (
                      <button
                        key={skill}
                        type="button"
                        aria-label={`移除已选技能 ${skill}`}
                        onClick={() => toggleItem(skill)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-accent-500/30 bg-status-blue-background/75 px-2 py-0.5 text-caption-2-medium text-accent-600 transition-colors hover:bg-status-blue-background outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                      >
                        <span className="max-w-[140px] truncate">{skill}</span>
                        <RiCloseLine className="size-3 shrink-0" aria-hidden />
                      </button>
                    ))}
                  </div>
                  <Button
                    variant="ghost"
                    size="xs"
                    leadingIcon={RiDeleteBinLine}
                    className="shrink-0 text-text-secondary hover:text-text-error-primary"
                    onClick={() => {
                      onChange([]);
                      setOnlySelected(false);
                    }}
                  >
                    清空已选
                  </Button>
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-2">
                <span className="text-caption-2-regular text-text-secondary">
                  点击左侧勾选框多选技能，支持关键词搜索与回车自定义添加
                </span>
                <Button
                  variant="primary"
                  size="small"
                  onClick={closeTreePopover}
                  className="shrink-0"
                >
                  完成
                </Button>
              </div>
            </div>
          </Popover>
        </PopoverTrigger>
      </div>

      {values.length > 0 ? (
        <TagGroup
          aria-label={typeof label === 'string' ? `${label}已选列表` : '已选标签'}
          size="small"
          items={values.map((v) => ({ id: v, name: v }))}
          onRemove={(keys) => {
            const removeSet = new Set(Array.from(keys).map(String));
            onChange(values.filter((v) => !removeSet.has(v)));
          }}
        >
          {(item) => (
            <Tag id={item.id} color="blue">
              {item.name}
            </Tag>
          )}
        </TagGroup>
      ) : null}

      {unusedSuggestions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <span className="text-caption-1-medium text-text-tertiary">缺失 JD 词快捷采纳：</span>
          {unusedSuggestions.slice(0, 5).map((kw) => (
            <Button
              key={kw}
              variant="secondary"
              size="xs"
              leadingIcon={RiAddLine}
              onClick={() => toggleItem(kw)}
            >
              {kw}
            </Button>
          ))}
        </div>
      ) : null}

      {hint ? <HintText>{hint}</HintText> : null}
    </div>
  );
};
