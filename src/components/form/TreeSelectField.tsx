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
import { useOptionalI18n } from '@/core/i18n';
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

// Display labels only: selecting a leaf still stores the original ATS skill string.
const ENGLISH_SKILL_GROUPS: Readonly<Partial<Record<string, string>>> = {
  'cat-frontend': 'Frontend and Cross-Platform Development',
  'sub-fe-core': 'Languages and Core Frameworks',
  'sub-fe-build': 'Build Tooling and Performance',
  'sub-fe-graphics': 'Graphics and Multimedia',
  'sub-fe-cross': 'Cross-Platform Apps and Mini Apps',
  'sub-fe-quality': 'Testing, Accessibility and Standards',
  'cat-backend': 'Backend and Distributed Systems',
  'sub-be-lang': 'Languages and Web Frameworks',
  'sub-be-distributed': 'Distributed Systems and Microservices',
  'sub-be-db': 'Databases and Storage Engines',
  'sub-be-mq': 'Middleware and Message Queues',
  'sub-be-highperf': 'Concurrency and Reliability',
  'cat-ai': 'AI, LLMs and Algorithm Engineering',
  'sub-ai-llm-train': 'LLM Pretraining and Fine-Tuning',
  'sub-ai-infer': 'Inference and AI Infrastructure',
  'sub-ai-agent': 'RAG, Agents and AI Applications',
  'sub-ai-multimodal': 'Multimodal AI, Vision, NLP and Speech',
  'sub-ai-ml': 'ML, Search, Ads and Recommendations',
  'sub-ai-mlops': 'MLOps and Model Governance',
  'cat-data': 'Data Engineering, Analytics and BI',
  'sub-data-warehouse': 'Warehouses, Lakehouses and Streaming',
  'sub-data-bi': 'Business Intelligence and Visualization',
  'sub-data-stats': 'Statistics, Causal Inference and A/B Tests',
  'sub-data-gov': 'Orchestration, Integration and Governance',
  'cat-cloud-sec': 'Cloud, DevOps, SRE and Security',
  'sub-cloud-k8s': 'Containers and Service Meshes',
  'sub-cloud-vendor': 'Public Cloud, Serverless and Edge',
  'sub-cloud-iac': 'IaC, CI/CD and Platform Engineering',
  'sub-cloud-obs': 'Observability and Site Reliability',
  'sub-cloud-sec': 'Network and Application Security',
  'cat-qa': 'Quality Assurance and Test Engineering',
  'sub-qa-auto': 'Web, Mobile and API Automation',
  'sub-qa-perf': 'Load and Reliability Testing',
  'sub-qa-shift': 'Contract, Chaos and Specialized Testing',
  'sub-qa-process': 'Quality Systems and Engineering Productivity',
  'cat-product': 'Product Management and Growth',
  'sub-pm-b2b': 'B2B SaaS and Enterprise Products',
  'sub-pm-growth': 'Consumer Products, PLG and Growth',
  'sub-pm-ai': 'AI Product Design and Evaluation',
  'sub-pm-monetize': 'Monetization, Pricing and Market Strategy',
  'sub-pm-exec': 'Requirements, Prototyping and Projects',
  'cat-design': 'UI/UX, Visual and Brand Design',
  'sub-des-ui': 'UI Design and Design Systems',
  'sub-des-motion': 'Interactive Prototypes and Motion',
  'sub-des-3d-ai': '3D, Visual Design and Generative AI',
  'sub-des-brand-uxr': 'Visual Identity and User Research',
  'cat-marketing': 'Operations, Marketing and Media Growth',
  'sub-mkt-user': 'Customer Lifecycle and Owned Channels',
  'sub-mkt-content': 'Content and Social Media Growth',
  'sub-mkt-paid': 'Performance Marketing and Paid Media',
  'sub-mkt-seo': 'SEO, SEM and Search Growth',
  'sub-mkt-ecom-b2b': 'E-commerce, Livestreaming and B2B',
  'cat-finance-legal': 'Finance, Consulting, Accounting and Legal',
  'sub-fin-ib': 'Investment Banking, Research and Valuation',
  'sub-fin-consult': 'Strategy Consulting and Business Analysis',
  'sub-fin-quant': 'Quantitative Finance, Risk and Fintech',
  'sub-fin-tools': 'Financial Data and Accounting Systems',
  'sub-fin-audit-legal': 'Audit, Tax and Corporate Law',
  'cat-hardware': 'Hardware, Embedded Systems and Robotics',
  'sub-hw-embedded': 'MCUs, RTOS and Embedded Linux',
  'sub-hw-chip': 'IC Design and FPGA Development',
  'sub-hw-pcb': 'Circuits, PCBs and Hardware Testing',
  'sub-hw-iot': 'Industrial Communication and IoT',
  'sub-hw-robotics': 'Robotics, SLAM and Autonomous Driving',
  'cat-research-bio': 'Research, Biomedicine and Clinical Work',
  'sub-res-ebm': 'Evidence-Based Research and Reviews',
  'sub-res-biostat': 'Biostatistics and Scientific Computing',
  'sub-res-clinical': 'Clinical Trials and Regulatory Compliance',
  'sub-res-bioinfo': 'Bioinformatics and Laboratory Skills',
  'sub-res-writing': 'Academic Writing, Grants and IP',
  'cat-management-general': 'Management, Collaboration and Credentials',
  'sub-mgmt-lead': 'Leadership, Strategy and Project Governance',
  'sub-mgmt-collab': 'Collaboration and Productivity Tools',
  'sub-mgmt-lang': 'Business Languages and Cross-Cultural Communication',
  'sub-mgmt-cert': 'Professional Certifications and Credentials',
};

function skillGroupLabel(node: TreeOption, isEn: boolean): string {
  return isEn ? ENGLISH_SKILL_GROUPS[node.id] ?? node.label : node.label;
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
  isEn: boolean,
  ancestorText = ''
): { nodes: TreeOption[]; leafCount: number; branchIds: string[] } {
  const result: TreeOption[] = [];
  let leafCount = 0;
  const branchIds: string[] = [];

  for (const node of nodes) {
    const englishLabel = isEn ? ENGLISH_SKILL_GROUPS[node.id] : undefined;
    const nodeText = englishLabel ? `${node.label} ${englishLabel}` : node.label;
    const combinedText = `${ancestorText} ${nodeText.toLowerCase()}`;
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
        const filteredChildren = filterTreeByTokens(node.children!, tokens, isEn, combinedText);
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
  placeholder,
  treeOptions,
  values,
  onChange,
  quickSuggestions = [],
  preferredRoleCategory,
  className,
}) => {
  const isEn = useOptionalI18n()?.locale === 'en-US';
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
  const selectedFade = useScrollFade();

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

    const filtered = filterTreeByTokens(workingNodes, queryTokens, isEn);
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
  }, [domainScopedTree, onlySelected, selectedSet, isSearching, queryTokens, allScopedBranchIds, isEn]);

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
    selectedFade.reset();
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
            label={skillGroupLabel(node, isEn)}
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
                textValue={isEn ? `${skillGroupLabel(node, true)} collapsed` : `${node.label} 已折叠`}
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
          textValue={isEn ? `${node.label}, ${checked ? 'selected' : 'not selected'}` : `${node.label}，${checked ? '已选' : '未选'}`}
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
                'cursor-pointer rounded-md px-1.5 py-0.5 text-caption-2-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                checked
                  ? 'bg-status-blue-background text-accent-600'
                  : 'text-text-tertiary hover:bg-background-secondary-hover hover:text-text-primary'
              )}
            >
              {isEn ? (checked ? 'Selected' : 'Select') : (checked ? '已选' : '选择')}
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
            placeholder={placeholder ?? (isEn ? 'Add skill, press Enter…' : '输入技能回车…')}
            aria-label={typeof label === 'string' ? label : isEn ? 'Add a skill' : '添加技能标签'}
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
          {isEn ? 'Add' : '添加'}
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
            aria-label={isEn ? 'Open skill tree' : '打开技能树选择器'}
            className="shrink-0"
          >
            {isEn ? 'Skill tree' : '技能树'}
          </Button>
          <Popover
            aria-label={isEn ? 'Skill picker' : '技能分类树选择器'}
            placement="bottom end"
            className="w-[min(92vw,680px)] max-w-[calc(100vw-24px)] overflow-hidden p-0"
            dialogClassName="flex flex-col gap-0 p-0"
          >
            {/* Top Search & Control Bar */}
            <div className="flex flex-col gap-2 border-b border-separator-border bg-background-primary-default px-3.5 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-body-2-semibold text-text-primary">
                  {isEn ? 'Browse ATS skills by domain' : '按领域分类勾选标准 ATS 技能'}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-caption-1-medium text-text-secondary tabular-nums">
                    {isEn ? `${values.length} selected` : `已选 ${values.length} 项`}
                  </span>
                  <IconButton
                    size="small"
                    icon={RiCloseLine}
                    aria-label={isEn ? 'Close skill picker' : '关闭技能树选择器'}
                    onClick={closeTreePopover}
                  />
                </div>
              </div>

              <SearchField
                size="small"
                shape="rounded"
                aria-label={isEn ? 'Search skills or categories' : '搜索技能或分类'}
                placeholder={isEn ? 'Search skills or domains, e.g. React or Finance' : '搜索技能、框架或领域（如 React / vLLM / 金融）'}
                clearLabel={isEn ? 'Clear search' : '清空搜索'}
                value={searchQuery}
                onChange={setSearchQuery}
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-caption-1-regular text-text-secondary tabular-nums">
                  {isSearching ? (
                    <>
                      {isEn ? 'Found' : '命中'}{' '}
                      <span className="text-caption-1-semibold text-accent-600">
                        {matchedLeafCount}
                      </span>{' '}
                      {isEn ? 'skills' : '项技能'}
                    </>
                  ) : onlySelected ? (
                    isEn ? `${matchedLeafCount} selected skills in view` : `当前已选筛选 · 显示 ${matchedLeafCount} 项`
                  ) : (
                    isEn ? `${orderedTreeOptions.length} domains · ${fullLeafCount} skills` : `共 ${orderedTreeOptions.length} 大类 · ${fullLeafCount} 项技能`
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
                    {isEn ? `Selected only (${values.length})` : `仅看已选 (${values.length})`}
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={allExpanded || totalLeafCount === 0}
                    onClick={handleExpandAll}
                  >
                    {isSearching || onlySelected ? (isEn ? 'Expand all' : '全部展开') : (isEn ? 'Expand current domain' : '展开当前领域')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={allCollapsed}
                    onClick={handleCollapseAll}
                  >
                    {isEn ? 'Collapse all' : '全部收起'}
                  </Button>
                </div>
              </div>
            </div>

            {/* Narrow-Screen Horizontal Domain Pill Strip */}
            <div
              aria-label={isEn ? 'Switch skill domain' : '快速切换技能领域'}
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
                {isEn ? 'All domains' : '全部领域'}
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
                    <span>{skillGroupLabel(domain, isEn)}</span>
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
                aria-label={isEn ? 'Skill domains' : '技能大类快捷导航'}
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
                    <span className="truncate">{isEn ? 'All domains' : '全部领域'}</span>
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
                        title={skillGroupLabel(domain, isEn)}
                        onClick={() => handleSelectDomainRail(domain.id)}
                        className={cx(
                          'flex w-full cursor-pointer items-center justify-between gap-1.5 rounded-xl px-2.5 py-1.5 text-start text-caption-1-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                          active
                            ? 'bg-background-primary-default text-accent-600 shadow-2xs ring-1 ring-border-button-default'
                            : 'text-text-primary hover:bg-background-primary-default/75'
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-1">
                          <span className="truncate">{skillGroupLabel(domain, isEn)}</span>
                          {isPinned ? (
                            <span className="shrink-0 rounded bg-status-blue-background px-1 py-0.5 text-caption-2-semibold text-accent-600">
                              {isEn ? 'For this role' : '本岗'}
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
                          ? (isEn ? 'No selected skills in this view' : '当前筛选范围内暂无已选技能')
                          : (isEn ? `No skills match “${searchQuery.trim()}”` : `未找到与「${searchQuery.trim()}」匹配的技能`)}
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
                            {isEn ? `Add “${searchQuery.trim()}”` : `直接添加「${searchQuery.trim()}」`}
                          </Button>
                        ) : null}
                        {isSearching ? (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => setSearchQuery('')}
                          >
                            {isEn ? 'Clear search' : '清空搜索'}
                          </Button>
                        ) : null}
                        {onlySelected ? (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => setOnlySelected(false)}
                          >
                            {isEn ? 'Show all skills' : '显示全部技能'}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : (
                    <CollectionRendererContext.Provider value={INSTANT_TREE_RENDERER}>
                      <TreeView
                        aria-label={isEn ? 'Skill tree' : '技能树'}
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
                  <div className="relative min-w-0 flex-1">
                    <div
                      role="group"
                      aria-label={isEn ? 'Selected skills' : '当前已选技能托盘'}
                      onScroll={selectedFade.onScroll}
                      className="flex max-h-16 flex-wrap items-center gap-1 overflow-y-auto overscroll-contain"
                    >
                      {values.map((skill) => (
                        <button
                          key={skill}
                          type="button"
                          aria-label={isEn ? `Remove selected skill ${skill}` : `移除已选技能 ${skill}`}
                          onClick={() => toggleItem(skill)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-accent-500/30 bg-status-blue-background/75 px-2 py-0.5 text-caption-2-medium text-accent-600 transition-colors hover:bg-status-blue-background outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                        >
                          <span className="max-w-[140px] truncate">{skill}</span>
                          <RiCloseLine className="size-3 shrink-0" aria-hidden />
                        </button>
                      ))}
                    </div>
                    <ScrollFade progress={selectedFade.progress} surfaceClassName="from-background-secondary-default" />
                  </div>
                  <Button
                    variant="ghost"
                    size="xs"
                    leadingIcon={RiDeleteBinLine}
                    className="shrink-0 text-text-secondary hover:text-text-error-primary"
                    onClick={() => {
                      onChange([]);
                      setOnlySelected(false);
                      selectedFade.reset();
                    }}
                  >
                    {isEn ? 'Clear selection' : '清空已选'}
                  </Button>
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-2">
                <span className="text-caption-2-regular text-text-secondary">
                  {isEn ? 'Select multiple skills, search by keyword, or press Enter in the input to add your own.' : '点击左侧勾选框多选技能，支持关键词搜索与回车自定义添加'}
                </span>
                <Button
                  variant="primary"
                  size="small"
                  onClick={closeTreePopover}
                  className="shrink-0"
                >
                  {isEn ? 'Done' : '完成'}
                </Button>
              </div>
            </div>
          </Popover>
        </PopoverTrigger>
      </div>

      {values.length > 0 ? (
        <TagGroup
          aria-label={isEn ? (typeof label === 'string' ? `${label}: selected skills` : 'Selected skill tags') : (typeof label === 'string' ? `${label}已选列表` : '已选标签')}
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
          <span className="text-caption-1-medium text-text-tertiary">{isEn ? 'Add missing JD keywords:' : '缺失 JD 词快捷采纳：'}</span>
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
