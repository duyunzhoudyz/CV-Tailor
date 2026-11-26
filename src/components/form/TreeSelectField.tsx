import React, { useMemo, useState } from 'react';
import {
  CollectionRendererContext,
  DefaultCollectionRenderer,
} from 'react-aria-components';
import type { Key } from 'react-aria-components';
import {
  RiAddLine,
  RiCheckboxBlankLine,
  RiCheckboxFill,
  RiNodeTree,
} from '@remixicon/react';
import { Label } from '@/components/base/input/label';
import { HintText } from '@/components/base/input/hint-text';
import { Input } from '@/components/base/input/input';
import { SearchField } from '@/components/base/search-field/search-field';
import { Button } from '@/components/base/buttons/button';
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
  className?: string;
}

// Bypass per-row motion height-auto measurement for large 600+ skill taxonomies
// so live search filtering and expand-all stay instant without layout thrashing.
const INSTANT_TREE_RENDERER = { ...DefaultCollectionRenderer };

// Auto-expand down to leaves when search results are focused; for broad single-char
// queries matching >120 leaves, expand only top-level domains to keep typing instant.
const AUTO_EXPAND_ALL_LEAF_THRESHOLD = 120;

interface NodeStats {
  total: number;
  selected: number;
}

function isBranchNode(node: TreeOption): boolean {
  return Boolean(node.children && node.children.length > 0);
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

function collectAllBranchIds(nodes: TreeOption[], acc: string[] = []): string[] {
  for (const node of nodes) {
    if (isBranchNode(node)) {
      acc.push(node.id);
      collectAllBranchIds(node.children!, acc);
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

/**
 * BoardUI TreeSelect + TagGroup + Custom Input.
 * Supports multi-level skill taxonomies (domain -> subcategory -> skill),
 * real-time case-insensitive search filtering, per-branch selection counts,
 * and expand/collapse controls.
 */
export const TreeSelectField: React.FC<TreeSelectFieldProps> = ({
  label,
  hint,
  placeholder = '输入技能名按回车添加，或右侧从技能树勾选',
  treeOptions,
  values,
  onChange,
  quickSuggestions = [],
  className,
}) => {
  const [draft, setDraft] = useState('');
  const [treeOpen, setTreeOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [manualExpandedKeys, setManualExpandedKeys] = useState<Set<Key>>(
    () => new Set(collectDefaultExpandedIds(treeOptions))
  );
  const [searchExpandedState, setSearchExpandedState] = useState<{
    query: string;
    keys: Set<Key>;
  } | null>(null);

  const treeFade = useScrollFade();

  const selectedSet = useMemo(
    () => new Set(values.map((v) => v.trim().toLowerCase())),
    [values]
  );

  const allBranchIds = useMemo(() => collectAllBranchIds(treeOptions), [treeOptions]);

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

  const { visibleTree, matchedLeafCount, matchedBranchIds, autoExpandBranchIds } = useMemo(() => {
    if (!isSearching) {
      return {
        visibleTree: treeOptions,
        matchedLeafCount: countLeaves(treeOptions),
        matchedBranchIds: [] as string[],
        autoExpandBranchIds: [] as string[],
      };
    }
    const filtered = filterTreeByTokens(treeOptions, queryTokens);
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
  }, [isSearching, queryTokens, treeOptions]);

  const { statsMap, totalLeafCount } = useMemo(() => {
    const map = new Map<string, NodeStats>();
    const rootTotals = computeTreeStats(visibleTree, selectedSet, map);
    return { statsMap: map, totalLeafCount: rootTotals.total };
  }, [visibleTree, selectedSet]);

  const fullLeafCount = useMemo(() => countLeaves(treeOptions), [treeOptions]);

  const activeExpandedKeys = useMemo<Set<Key>>(() => {
    if (!isSearching) return manualExpandedKeys;
    if (searchExpandedState?.query === normalizedQuery) {
      return searchExpandedState.keys;
    }
    return new Set<Key>(autoExpandBranchIds);
  }, [isSearching, manualExpandedKeys, autoExpandBranchIds, normalizedQuery, searchExpandedState]);

  const handleExpandedChange = (nextKeys: Set<Key>) => {
    if (!isSearching) {
      setManualExpandedKeys(new Set(nextKeys));
      return;
    }
    setSearchExpandedState({ query: normalizedQuery, keys: new Set(nextKeys) });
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

  const handleExpandAll = () => {
    if (isSearching) {
      setSearchExpandedState({ query: normalizedQuery, keys: new Set(matchedBranchIds) });
    } else {
      setManualExpandedKeys(new Set(allBranchIds));
    }
  };

  const handleCollapseAll = () => {
    if (isSearching) {
      setSearchExpandedState({ query: normalizedQuery, keys: new Set() });
    } else {
      setManualExpandedKeys(new Set());
    }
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
        const firstChild = node.children![0];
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
              // Keep a single lightweight child so React Aria preserves hasChildItems & chevron
              // without building hundreds of collapsed descendant nodes on every keystroke.
              <TreeViewItem
                key={firstChild.id}
                id={firstChild.id}
                label={firstChild.label}
                icon={null}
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
          icon={null}
          className={
            checked
              ? 'bg-status-blue-background/35 text-accent-600'
              : undefined
          }
          trailingContent={
            <span className="inline-flex items-center">
              {checked ? (
                <RiCheckboxFill
                  className="size-4 text-accent-600"
                  aria-hidden
                />
              ) : (
                <RiCheckboxBlankLine
                  className="size-4 text-foreground-icon-tertiary"
                  aria-hidden
                />
              )}
              <span className="sr-only">
                {checked ? '已选' : '未选'}
              </span>
            </span>
          }
          onAction={() => toggleItem(node.label)}
        />
      );
    });

  const expandableTotal = isSearching ? matchedBranchIds.length : allBranchIds.length;
  const allExpanded = expandableTotal > 0 && activeExpandedKeys.size >= expandableTotal;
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
              if (e.key === 'Enter') {
                e.preventDefault();
                handleCommitDraft();
              }
            }}
            onBlur={handleCommitDraft}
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
            setTreeOpen(open);
            if (!open) {
              treeFade.reset();
              setSearchQuery('');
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
            className="w-[380px] sm:w-[440px] max-w-[calc(100vw-32px)] p-2"
            dialogClassName="gap-2 p-1"
          >
            <div className="flex flex-col gap-2 px-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-body-2-medium text-text-primary">
                  按领域分类勾选标准 ATS 技能
                </span>
                <span className="shrink-0 text-caption-1-medium text-text-tertiary tabular-nums">
                  已选 {values.length} 项
                </span>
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

              <div className="flex items-center justify-between gap-2">
                <span className="text-caption-1-regular text-text-tertiary tabular-nums">
                  {isSearching ? (
                    <>
                      命中{' '}
                      <span className="text-caption-1-semibold text-accent-600">
                        {matchedLeafCount}
                      </span>{' '}
                      项技能
                    </>
                  ) : (
                    `共 ${treeOptions.length} 大类 · ${fullLeafCount} 项技能`
                  )}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={allExpanded || totalLeafCount === 0}
                    onClick={handleExpandAll}
                  >
                    全部展开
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

            <div className="relative border-t border-separator-border pt-1.5">
              <div
                onScroll={treeFade.onScroll}
                className="max-h-[380px] overflow-y-auto overscroll-contain"
              >
                {visibleTree.length === 0 ? (
                  <div
                    role="status"
                    className="flex flex-col items-center gap-2 px-4 py-8 text-center"
                  >
                    <span className="text-body-2-regular text-text-tertiary">
                      未找到与「{searchQuery.trim()}」匹配的技能
                    </span>
                    <div className="flex items-center gap-1.5">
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
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => setSearchQuery('')}
                      >
                        清空搜索
                      </Button>
                    </div>
                  </div>
                ) : (
                  <CollectionRendererContext.Provider value={INSTANT_TREE_RENDERER}>
                    <TreeView
                      aria-label="技能树"
                      size="sm"
                      selectionMode="none"
                      expandedKeys={activeExpandedKeys}
                      onExpandedChange={handleExpandedChange}
                      className="rounded-xl border-0 p-1"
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
