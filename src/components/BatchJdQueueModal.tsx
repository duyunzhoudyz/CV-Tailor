import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RiAddLine,
  RiAlertLine,
  RiArrowDownSLine,
  RiArrowRightUpLine,
  RiArrowUpSLine,
  RiCheckboxCircleLine,
  RiDeleteBinLine,
  RiFileList3Line,
  RiFolderAddLine,
  RiPlayLine,
  RiSparkling2Line,
  RiStackLine,
  RiStopCircleLine,
  RiVipCrownLine,
} from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Chip, type ChipColor } from '@/components/base/badges/chip';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { Input } from '@/components/base/input/input';
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/base/modal/modal';
import { ProgressBar } from '@/components/base/progress/progress';
import { Tab, TabList, TabPanel, Tabs } from '@/components/base/tabs/tabs';
import { Textarea } from '@/components/base/textarea/textarea';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { useI18n, type UiLocale } from '@/core/i18n';
import { createStableId, type ResumeDocument } from '@/core/resumeSchema';
import {
  deriveTailoredResumeFromQueueItem,
  loadBatchJdQueue,
  parseBulkJdInput,
  runBatchJdAnalysis,
  saveBatchJdQueue,
  type BatchJdItem,
} from '@/methodology/batchJdQueue';
import { getTemplateById } from '@/templates/templateCatalog';
import { cx } from '@/utils/cx';

const KEYWORD_CHIP_LIMIT = 6;

export interface BatchJdQueueUpgradeContext {
  selectedItemIds: string[];
  masterDocId: string;
}

export type CreateTailoredDocResult =
  | string
  | {
      docId: string;
      created: boolean;
    }
  | null;

function normalizeCreateTailoredResult(
  result: CreateTailoredDocResult,
): { docId: string; created: boolean } | null {
  if (!result) return null;
  if (typeof result === 'string') {
    return { docId: result, created: true };
  }
  return result.docId ? { docId: result.docId, created: result.created } : null;
}

export interface BatchJdQueueModalProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  masterResume: ResumeDocument;
  currentResume?: ResumeDocument;
  existingDocCount: number;
  maxDocs: number;
  isPro: boolean;
  restoredSelectedIds?: string[] | null;
  autoDeriveItemIds?: string[] | null;
  onConsumeRestoredQueueAction?: () => void;
  onCreateTailoredDoc: (
    tailoredDoc: ResumeDocument,
    meta: {
      company: string;
      roleTitle: string;
      jdText: string;
      recommendedPreviewTemplateId?: string;
    },
  ) => CreateTailoredDocResult;
  onOpenDocument?: (docId: string, recommendedPreviewTemplateId?: string) => void;
  onOpenUpgrade?: (context?: BatchJdQueueUpgradeContext) => void;
}

const SAMPLE_BULK_JDS_ZH = `# 岗位：字节跳动 - 高级前端架构师（AI 工作台）
岗位职责：
1. 负责企业级 AI 文档与协作工作台前端架构设计，主导 TypeScript、React 19 核心基础设施与性能优化（LCP/INP）；
2. 设计多模型 LLM 流式渲染（SSE）、Zod Schema 校验与前端自动化测试（Vitest / Playwright）门禁。
任职要求：
- 4 年以上复杂 Web 应用研发经验，精通 TypeScript、React、Vite、Monorepo 与性能调优；
- 熟悉 AI 应用工程或 Web Worker 并发计算优先。
---
# 岗位：MiniMax - 高级 AI 应用工程师（Agent / RAG）
岗位职责：
1. 负责企业级知识库 RAG 检索增强、多智能体 Agent 工作流编排与大模型评测体系建设；
2. 优化流式交互体验，降低推理首字延迟（TTFT）并控制模型输出幻觉率。
任职要求：
- 精通 TypeScript 或 Python，具备 LLM、RAG、Prompt Engineering、SSE 流式渲染与结构化校验实战经验；
- 熟悉 MCP 协议、vLLM 或向量检索优先。
---
# 岗位：Stripe - Staff Frontend Engineer (Design Systems & Platform)
Responsibilities:
1. Architect accessible React + TypeScript design systems and high-density enterprise dashboards across multiple product teams.
2. Drive Core Web Vitals optimization, CI/CD release gates, and automated visual regression pipelines.
Requirements:
- 5+ years building production React, TypeScript, and Monorepo frontend architectures;
- Experience with WCAG accessibility, Zod validation, and developer tooling is a plus.`;

const SAMPLE_BULK_JDS_EN = `# Role: ByteDance - Senior Frontend Architect (AI Workbench)
Responsibilities:
1. Architect enterprise AI document workbenches using TypeScript, React 19, Vite, and Web Workers with measurable LCP/INP gains.
2. Build multi-model SSE streaming pipelines, Zod structured validation, and Vitest CI/CD quality gates.
Requirements:
- 4+ years in TypeScript, React, Monorepo engineering, and browser performance tuning.
---
# Role: Linear - Staff Product Engineer (Design Systems)
Responsibilities:
1. Own WCAG-compliant component primitives, keyboard-first workflows, and rendering performance at scale.
2. Collaborate across product squads to standardize tokens, automated tests, and release pipelines.
Requirements:
- Strong TypeScript, React, Monorepo, and Core Web Vitals optimization track record.
---
# Role: Anthropic - Full-Stack AI Application Engineer
Responsibilities:
1. Build production LLM evaluation harnesses, RAG retrieval pipelines, and prompt debugging tools.
2. Reduce streaming latency (TTFT), enforce schema validation, and ship reliable developer workflows.
Requirements:
- Proficient in TypeScript and Python with hands-on LLM, RAG, Agent, and SSE streaming experience.`;

interface BatchCopy {
  closeLabel: string;
  localOnlyBadge: string;
  masterLabel: string;
  quotaLabel: string;
  quotaUnlimited: string;
  quotaReached: string;
  upgradeCta: string;
  tabBulk: string;
  tabBulkShort: string;
  tabSingle: string;
  tabSingleShort: string;
  fillSamples: string;
  bulkPreviewCount: (count: number) => string;
  companyPlaceholder: string;
  rolePlaceholder: string;
  singleJdLabel: string;
  singleJdPlaceholder: string;
  addSingleCta: string;
  clearQueue: string;
  confirmClear: string;
  selectAllReady: string;
  deriveSelected: (count: number) => string;
  overallScoreLabel: string;
  fitScoreLabel: string;
  recoverableHint: string;
  experienceRecoverableBadge: (count: number) => string;
  skillOnlyRecoverableLabel: (count: number) => string;
  firstActionLabel: string;
  derivedBadge: string;
  removeItemLabel: string;
  saveWarning: string;
  quotaBlockedNotice: (max: number) => string;
  derivedSuccessNotice: (count: number, recoveredCount: number) => string;
  partialDeriveNotice: (created: number, skipped: number) => string;
  untitledRole: string;
  unnamedCompany: string;
  selectRowAria: (label: string) => string;
  collapsedSummary: (analyzed: number, total: number) => string;
  expandInputCta: string;
  collapseInputCta: string;
  winRateStripTitle: string;
  winRateStripSub: (shown: number, total: number) => string;
  topFitBadge: string;
  expandMoreChips: (remaining: number) => string;
  collapseChips: string;
  templateTryOnHint: string;
}

const BATCH_COPY: Record<UiLocale, BatchCopy> = {
  'zh-CN': {
    closeLabel: '关闭多 JD 批量队列弹窗',
    localOnlyBadge: '纯浏览器本地分析 · 绝不自动海投',
    masterLabel: '基准母版',
    quotaLabel: '文档库额度',
    quotaUnlimited: 'Pro 无限岗位定向版',
    quotaReached: '已达免费上限',
    upgradeCta: '升级 Pro 解锁无限定向版',
    tabBulk: '批量分隔粘贴导入（3–10 岗）',
    tabBulkShort: '批量粘贴',
    tabSingle: '单条添加岗位',
    tabSingleShort: '单条添加',
    fillSamples: '填入 3 个真实示例岗位',
    bulkPreviewCount: (count) => `预计识别 ${count} 个岗位 JD`,
    companyPlaceholder: '例如：字节跳动…',
    rolePlaceholder: '例如：高级前端架构师…',
    singleJdLabel: '目标岗位 JD 正文',
    singleJdPlaceholder: '粘贴完整岗位职责与任职要求…',
    addSingleCta: '添加到队列',
    clearQueue: '清空队列',
    confirmClear: '确认清空全部？',
    selectAllReady: '全选可派生岗位',
    deriveSelected: (count) => `批量派生所选 (${count})`,
    overallScoreLabel: '综合分',
    fitScoreLabel: 'JD 匹配',
    recoverableHint: '母版已有 · 零幻觉可直接补回',
    experienceRecoverableBadge: (count) => `母版经历/项目正文已有 ${count} 项实证可零编造带回`,
    skillOnlyRecoverableLabel: (count) => `仅母版技能栏/摘要提及 (${count})`,
    firstActionLabel: '首选优先动作',
    derivedBadge: '已派生至文档库',
    removeItemLabel: '从队列移除该岗位',
    saveWarning: '浏览器本地存储空间受限，队列当前仅保留在内存会话中。',
    quotaBlockedNotice: (max) =>
      `当前免费基础版文档库已达 ${max} 份上限，无法继续派生定向版。请清理旧文档或升级 Pro 解锁无限定向版。`,
    derivedSuccessNotice: (count, recoveredCount) =>
      recoveredCount > 0
        ? `已零编造派生 ${count} 份定向简历版至文档库，并从母版正文实证带回 ${recoveredCount} 项关键词证据。`
        : `已零编造派生 ${count} 份定向简历版至文档库。`,
    partialDeriveNotice: (created, skipped) =>
      `已派生 ${created} 份定向版；剩余 ${skipped} 份因达到免费版文档上限未派生，可升级 Pro 解锁。`,
    untitledRole: '未命名岗位',
    unnamedCompany: '未标注公司',
    selectRowAria: (label) => `选择派生 ${label}`,
    collapsedSummary: (analyzed, total) => `已完成 ${analyzed} / ${total} 个岗位胜率排序`,
    expandInputCta: '+ 继续添加/编辑岗位',
    collapseInputCta: '收起输入区',
    winRateStripTitle: '多岗胜率分布',
    winRateStripSub: (shown, total) =>
      total > shown ? `前 ${shown} 岗（共 ${total} 岗）` : `共 ${total} 个已分析岗位`,
    topFitBadge: '#1 最高胜率',
    expandMoreChips: (remaining) => `+${remaining} 展开`,
    collapseChips: '收起',
    templateTryOnHint: '打开后自动切入该模板',
  },
  'en-US': {
    closeLabel: 'Close batch JD queue modal',
    localOnlyBadge: 'Local browser engine · Never auto-applies',
    masterLabel: 'Master résumé',
    quotaLabel: 'Library slots',
    quotaUnlimited: 'Pro unlimited tailored copies',
    quotaReached: 'Free limit reached',
    upgradeCta: 'Upgrade to Pro for unlimited roles',
    tabBulk: 'Bulk paste (3–10 roles)',
    tabBulkShort: 'Bulk paste',
    tabSingle: 'Add single role',
    tabSingleShort: 'Single role',
    fillSamples: 'Load 3 sample roles',
    bulkPreviewCount: (count) => `Detected ${count} job description(s)`,
    companyPlaceholder: 'e.g. Stripe…',
    rolePlaceholder: 'e.g. Senior Frontend Architect…',
    singleJdLabel: 'Job description',
    singleJdPlaceholder: 'Paste responsibilities and requirements…',
    addSingleCta: 'Add to queue',
    clearQueue: 'Clear queue',
    confirmClear: 'Confirm clear all?',
    selectAllReady: 'Select all ready',
    deriveSelected: (count) => `Create ${count} tailored`,
    overallScoreLabel: 'Overall',
    fitScoreLabel: 'JD Fit',
    recoverableHint: 'In master · zero-fabrication recovery',
    experienceRecoverableBadge: (count) =>
      `Master experience/project prose proves ${count} item(s) for zero-fabrication recovery`,
    skillOnlyRecoverableLabel: (count) => `Master skills/summary only (${count})`,
    firstActionLabel: 'Top priority edit',
    derivedBadge: 'Saved to library',
    removeItemLabel: 'Remove job from queue',
    saveWarning: 'Browser storage is unavailable; the queue is kept in memory for this session.',
    quotaBlockedNotice: (max) =>
      `Free edition is limited to ${max} documents in your library. Remove an existing document or upgrade to Pro for unlimited tailored résumés.`,
    derivedSuccessNotice: (count, recoveredCount) =>
      recoveredCount > 0
        ? `Created ${count} tailored résumé(s) with ${recoveredCount} master prose evidence match(es) retained.`
        : `Created ${count} tailored résumé(s) in your library.`,
    partialDeriveNotice: (created, skipped) =>
      `Created ${created} tailored résumé(s); ${skipped} skipped due to the Free library limit.`,
    untitledRole: 'Untitled role',
    unnamedCompany: 'Unspecified company',
    selectRowAria: (label) => `Select ${label} to create tailored résumé`,
    collapsedSummary: (analyzed, total) => `${analyzed} of ${total} role(s) ranked by job fit`,
    expandInputCta: '+ Add / edit roles',
    collapseInputCta: 'Collapse input',
    winRateStripTitle: 'Multi-role fit distribution',
    winRateStripSub: (shown, total) =>
      total > shown ? `Top ${shown} of ${total} roles` : `${total} analyzed role(s)`,
    topFitBadge: '#1 Top fit',
    expandMoreChips: (remaining) => `+${remaining} more`,
    collapseChips: 'Less',
    templateTryOnHint: 'Auto-preview on open',
  },
};

const STATUS_COLOR: Record<BatchJdItem['status'], ChipColor> = {
  pending: 'neutral',
  analyzing: 'blue',
  done: 'lime',
  error: 'rose',
};

export const BatchJdQueueModal: React.FC<BatchJdQueueModalProps> = ({
  isOpen,
  onOpenChange,
  masterResume,
  currentResume,
  existingDocCount,
  maxDocs,
  isPro,
  restoredSelectedIds,
  autoDeriveItemIds,
  onConsumeRestoredQueueAction,
  onCreateTailoredDoc,
  onOpenDocument,
  onOpenUpgrade,
}) => {
  const { locale, t } = useI18n();
  const copy = BATCH_COPY[locale];

  const [items, setItems] = useState<BatchJdItem[]>(() => loadBatchJdQueue());
  const [inputTab, setInputTab] = useState<'bulk' | 'single'>('bulk');
  const [inputExpanded, setInputExpanded] = useState<boolean>(
    () => !loadBatchJdQueue().some((item) => item.status === 'done' && Boolean(item.result)),
  );
  const [bulkInput, setBulkInput] = useState('');
  const [singleCompany, setSingleCompany] = useState('');
  const [singleRole, setSingleRole] = useState('');
  const [singleJd, setSingleJd] = useState('');

  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [expandedChipGroups, setExpandedChipGroups] = useState<Set<string>>(new Set());
  const [confirmClearArmed, setConfirmClearArmed] = useState(false);
  const [storageWarning, setStorageWarning] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'info' | 'warn' | 'ok'; text: string } | null>(null);

  const itemsRef = useRef<BatchJdItem[]>(items);
  itemsRef.current = items;
  const runIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastBlockedDeriveIdsRef = useRef<string[]>([]);
  const handledAutoDeriveKeyRef = useRef<string>('');
  const queueScrollFade = useScrollFade();

  useEffect(() => {
    if (isOpen) {
      const loaded = loadBatchJdQueue();
      itemsRef.current = loaded;
      setItems(loaded);
      setInputExpanded(!loaded.some((item) => item.status === 'done' && Boolean(item.result)));
      setExpandedChipGroups(new Set());
      setConfirmClearArmed(false);
      setNotice(null);
      lastBlockedDeriveIdsRef.current = [];
      if (restoredSelectedIds && restoredSelectedIds.length > 0) {
        const validSet = new Set(
          loaded
            .filter((row) => row.status === 'done' && !row.tailoredDocId)
            .map((row) => row.id),
        );
        setSelectedIds(new Set(restoredSelectedIds.filter((id) => validSet.has(id))));
      }
      queueScrollFade.reset();
      return;
    }
    runIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    handledAutoDeriveKeyRef.current = '';
    setIsRunning(false);
  }, [isOpen, restoredSelectedIds, queueScrollFade.reset]);

  useEffect(() => {
    return () => {
      runIdRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, []);

  const applyItemsUpdate = (updater: (prev: BatchJdItem[]) => BatchJdItem[]) => {
    const next = updater(itemsRef.current);
    itemsRef.current = next;
    setItems(next);
    const saved = saveBatchJdQueue(next);
    setStorageWarning(!saved);
    return next;
  };

  const remainingSlots = isPro ? Number.POSITIVE_INFINITY : Math.max(0, maxDocs - existingDocCount);
  const isAtDocLimit = !isPro && remainingSlots <= 0;

  const bulkPreviewCount = useMemo(() => {
    if (!bulkInput.trim()) return 0;
    return parseBulkJdInput(bulkInput).length;
  }, [bulkInput]);

  const sortedItems = useMemo(() => {
    return [...items].sort((a, b) => {
      const scoreA = a.result?.jdFitScore ?? -1;
      const scoreB = b.result?.jdFitScore ?? -1;
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [items]);

  const analyzedItems = useMemo(
    () => sortedItems.filter((item) => item.status === 'done' && Boolean(item.result)),
    [sortedItems],
  );

  const topFiveAnalyzed = useMemo(() => analyzedItems.slice(0, 5), [analyzedItems]);

  const derivableReadyIds = useMemo(
    () =>
      sortedItems
        .filter((item) => item.status === 'done' && !item.tailoredDocId)
        .map((item) => item.id),
    [sortedItems],
  );

  const selectedDerivableIds = useMemo(
    () => derivableReadyIds.filter((id) => selectedIds.has(id)),
    [derivableReadyIds, selectedIds],
  );

  const toggleChipGroup = (groupKey: string) => {
    setExpandedChipGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const handleAddBulk = () => {
    const parsed = parseBulkJdInput(bulkInput);
    if (parsed.length === 0) return;
    applyItemsUpdate((prev) => [...parsed, ...prev]);
    setBulkInput('');
    setNotice(null);
  };

  const handleAddSingle = () => {
    if (!singleJd.trim()) return;
    const now = new Date().toISOString();
    const parsedFromSingle = parseBulkJdInput(singleJd)[0];
    const nextItem: BatchJdItem = {
      id: createStableId('jd'),
      company: singleCompany.trim() || parsedFromSingle?.company || '',
      roleTitle: singleRole.trim() || parsedFromSingle?.roleTitle || '',
      jdText: singleJd.trim(),
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };
    applyItemsUpdate((prev) => [nextItem, ...prev]);
    setSingleCompany('');
    setSingleRole('');
    setSingleJd('');
    setNotice(null);
  };

  const handleRemoveItem = (id: string) => {
    const next = applyItemsUpdate((prev) => prev.filter((item) => item.id !== id));
    setSelectedIds((prev) => {
      const copySet = new Set(prev);
      copySet.delete(id);
      return copySet;
    });
    if (next.length === 0) {
      setInputExpanded(true);
    }
  };

  const handleClearAll = () => {
    if (!confirmClearArmed) {
      setConfirmClearArmed(true);
      return;
    }
    runIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsRunning(false);
    setSelectedIds(new Set());
    setExpandedChipGroups(new Set());
    setConfirmClearArmed(false);
    setNotice(null);
    setInputExpanded(true);
    applyItemsUpdate(() => []);
  };

  const handleRunAnalysis = async () => {
    if (itemsRef.current.length === 0 || isRunning) return;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const thisRunId = ++runIdRef.current;
    setIsRunning(true);
    setNotice(null);

    const snapshot = [...itemsRef.current];
    setProgress({ completed: 0, total: snapshot.length });
    const finishedIds = new Set<string>();

    const mergeResultIntoRow = (existing: BatchJdItem, incoming: BatchJdItem): BatchJdItem => ({
      ...existing,
      status: incoming.status,
      updatedAt: incoming.updatedAt,
      result: incoming.result,
      errorMessage: incoming.errorMessage,
      tailoredDocId: existing.tailoredDocId ?? incoming.tailoredDocId,
    });

    try {
      const ranked = await runBatchJdAnalysis(masterResume, snapshot, {
        concurrency: 1,
        signal: controller.signal,
        currentResume: currentResume ?? masterResume,
        onProgress: (updatedItem, _index, total) => {
          if (runIdRef.current !== thisRunId) return;
          if (updatedItem.status === 'done' || updatedItem.status === 'error') {
            finishedIds.add(updatedItem.id);
          }
          setProgress({ completed: finishedIds.size, total });
          const next = itemsRef.current.map((row) =>
            row.id === updatedItem.id ? mergeResultIntoRow(row, updatedItem) : row,
          );
          itemsRef.current = next;
          setItems(next);
        },
      });
      if (runIdRef.current !== thisRunId) return;

      const rankedById = new Map(ranked.map((row) => [row.id, row]));
      const updatedList = applyItemsUpdate((latest) =>
        latest
          .map((row) => {
            const updated = rankedById.get(row.id);
            return updated ? mergeResultIntoRow(row, updated) : row;
          })
          .sort((a, b) => {
            const scoreA = a.result?.jdFitScore ?? -1;
            const scoreB = b.result?.jdFitScore ?? -1;
            if (scoreB !== scoreA) return scoreB - scoreA;
            return b.createdAt.localeCompare(a.createdAt);
          }),
      );
      if (updatedList.some((row) => row.status === 'done' && Boolean(row.result))) {
        setInputExpanded(false);
      }
      if (controller.signal.aborted) {
        setNotice({ tone: 'info', text: t('batch.status.stopped') });
      }
    } finally {
      if (runIdRef.current === thisRunId) {
        abortControllerRef.current = null;
        setIsRunning(false);
      }
    }
  };

  const handleAbortAnalysis = () => {
    abortControllerRef.current?.abort();
  };

  const handleDeriveItems = (targetIds: string[]) => {
    if (targetIds.length === 0) return;
    if (isAtDocLimit) {
      lastBlockedDeriveIdsRef.current = [...targetIds];
      setNotice({ tone: 'warn', text: copy.quotaBlockedNotice(maxDocs) });
      return;
    }

    let slotsLeft = remainingSlots;
    let createdCount = 0;
    let skippedCount = 0;
    let totalRecoveredEvidence = 0;
    const blockedIds: string[] = [];
    const createdMap = new Map<string, string>();
    const currentRows = itemsRef.current;

    for (const id of targetIds) {
      const item = currentRows.find((row) => row.id === id);
      if (!item || item.tailoredDocId) continue;
      if (slotsLeft <= 0) {
        skippedCount += 1;
        blockedIds.push(id);
        continue;
      }
      const derived = deriveTailoredResumeFromQueueItem(masterResume, item, {
        applyRecommendedTemplate: true,
        allowProTemplate: isPro,
        injectMasterEvidence: true,
      });
      const createResult = normalizeCreateTailoredResult(
        onCreateTailoredDoc(derived.doc, {
          company: item.company,
          roleTitle: item.roleTitle,
          jdText: item.jdText,
          recommendedPreviewTemplateId: derived.recommendedPreviewTemplateId,
        }),
      );
      if (createResult) {
        createdMap.set(item.id, createResult.docId);
        createdCount += 1;
        totalRecoveredEvidence += derived.recoveredEvidenceCount;
        if (createResult.created && Number.isFinite(slotsLeft)) {
          slotsLeft -= 1;
        }
      } else {
        skippedCount += 1;
        blockedIds.push(id);
      }
    }

    lastBlockedDeriveIdsRef.current = blockedIds;

    if (createdMap.size > 0) {
      applyItemsUpdate((prev) =>
        prev.map((row) =>
          createdMap.has(row.id)
            ? { ...row, tailoredDocId: createdMap.get(row.id), updatedAt: new Date().toISOString() }
            : row,
        ),
      );
      setSelectedIds((prev) => {
        const nextSet = new Set(prev);
        for (const id of createdMap.keys()) nextSet.delete(id);
        return nextSet;
      });
    }

    if (createdCount > 0 && skippedCount === 0) {
      setNotice({
        tone: 'ok',
        text: copy.derivedSuccessNotice(createdCount, totalRecoveredEvidence),
      });
    } else if (createdCount > 0 && skippedCount > 0) {
      setNotice({ tone: 'warn', text: copy.partialDeriveNotice(createdCount, skippedCount) });
    } else if (skippedCount > 0) {
      setNotice({ tone: 'warn', text: copy.quotaBlockedNotice(maxDocs) });
    }
  };

  useEffect(() => {
    if (!isOpen || !autoDeriveItemIds || autoDeriveItemIds.length === 0) return;
    const key = autoDeriveItemIds.join(',');
    if (handledAutoDeriveKeyRef.current === key) return;
    handledAutoDeriveKeyRef.current = key;
    if (isPro) {
      handleDeriveItems(autoDeriveItemIds);
    }
    onConsumeRestoredQueueAction?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isPro, autoDeriveItemIds]);

  const handleRequestUpgrade = () => {
    if (!onOpenUpgrade) return;
    const chosenIds =
      selectedDerivableIds.length > 0
        ? selectedDerivableIds
        : lastBlockedDeriveIdsRef.current.length > 0
          ? lastBlockedDeriveIdsRef.current
          : [];
    onOpenUpgrade({
      selectedItemIds: chosenIds,
      masterDocId: masterResume.id,
    });
  };

  const renderExpandableKeywordChips = (params: {
    groupKey: string;
    keywords: string[];
    color: ChipColor;
    keyPrefix: string;
  }) => {
    const { groupKey, keywords, color, keyPrefix } = params;
    if (keywords.length === 0) {
      return <span className="text-caption-2-regular text-text-secondary">—</span>;
    }
    const isExpanded = expandedChipGroups.has(groupKey);
    const visible = isExpanded ? keywords : keywords.slice(0, KEYWORD_CHIP_LIMIT);
    const remaining = keywords.length - KEYWORD_CHIP_LIMIT;

    return (
      <>
        {visible.map((kw) => (
          <Chip key={`${keyPrefix}-${kw}`} color={color} variant="caption">
            {kw}
          </Chip>
        ))}
        {remaining > 0 ? (
          <button
            type="button"
            onClick={() => toggleChipGroup(groupKey)}
            className="inline-flex cursor-pointer items-center rounded-md border border-border-button-default bg-background-secondary-default px-1.5 py-0.5 text-caption-1-medium text-text-secondary transition-colors hover:border-border-button-hover hover:text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
          >
            {isExpanded ? copy.collapseChips : copy.expandMoreChips(remaining)}
          </button>
        ) : null}
      </>
    );
  };

  const allReadySelected =
    derivableReadyIds.length > 0 && selectedDerivableIds.length === derivableReadyIds.length;

  return (
    <Modal isOpen={isOpen} onOpenChange={onOpenChange} size="xl">
      <ModalHeader
        icon={RiStackLine}
        title={t('batch.title')}
        description={`${t('batch.description').replace(/[。.]$/, '')} · ${copy.localOnlyBadge}`}
        closeLabel={copy.closeLabel}
      />

      <ModalBody className="space-y-3.5">
        {/* Top Master & Document Quota Status Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-separator-border bg-background-secondary-default px-3.5 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="text-caption-1-medium text-text-secondary">{copy.masterLabel}:</span>
            <span className="max-w-[240px] truncate text-body-2-medium text-text-primary">
              {masterResume.title}
            </span>
            <Chip color={isAtDocLimit ? 'orange' : isPro ? 'blue' : 'neutral'} variant="caption">
              {isPro
                ? copy.quotaUnlimited
                : `${copy.quotaLabel} ${existingDocCount}/${maxDocs}${isAtDocLimit ? ` · ${copy.quotaReached}` : ''}`}
            </Chip>
          </div>

          {!isPro && onOpenUpgrade ? (
            <Button
              variant={isAtDocLimit ? 'primary' : 'secondary'}
              size="xs"
              leadingIcon={RiVipCrownLine}
              onClick={handleRequestUpgrade}
            >
              {copy.upgradeCta}
            </Button>
          ) : null}
        </div>

        {/* Add JDs: Auto-collapsed single-row bar once analyzed, expandable on demand */}
        {!inputExpanded && analyzedItems.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border-button-default bg-background-primary-default px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <RiCheckboxCircleLine
                className="size-4 shrink-0 text-status-lime-text"
                aria-hidden="true"
              />
              <span className="truncate text-body-2-medium text-text-primary">
                {copy.collapsedSummary(analyzedItems.length, items.length)}
              </span>
            </div>
            <Button
              variant="secondary"
              size="xs"
              trailingIcon={RiArrowDownSLine}
              onClick={() => setInputExpanded(true)}
            >
              {copy.expandInputCta}
            </Button>
          </div>
        ) : (
          <div className="rounded-3xl border border-border-button-default bg-background-primary-default p-4">
            <Tabs
              selectedKey={inputTab}
              onSelectionChange={(key) => setInputTab(String(key) as 'bulk' | 'single')}
            >
              <div className="flex items-center justify-between gap-2">
                <TabList aria-label={t('batch.add')} className="grid flex-1 grid-cols-2 gap-1">
                  <Tab
                    id="bulk"
                    icon={RiFileList3Line}
                    aria-label={copy.tabBulk}
                    className="min-w-0 justify-center px-2 text-center whitespace-normal"
                  >
                    <span className="sm:hidden">{copy.tabBulkShort}</span>
                    <span className="hidden sm:inline">{copy.tabBulk}</span>
                  </Tab>
                  <Tab
                    id="single"
                    icon={RiAddLine}
                    aria-label={copy.tabSingle}
                    className="min-w-0 justify-center px-2 text-center whitespace-normal"
                  >
                    <span className="sm:hidden">{copy.tabSingleShort}</span>
                    <span className="hidden sm:inline">{copy.tabSingle}</span>
                  </Tab>
                </TabList>
                {analyzedItems.length > 0 ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    trailingIcon={RiArrowUpSLine}
                    onClick={() => setInputExpanded(false)}
                    className="shrink-0"
                  >
                    {copy.collapseInputCta}
                  </Button>
                ) : null}
              </div>

              <TabPanel id="bulk" className="space-y-2.5 pt-1">
                <Textarea
                  label={t('batch.input')}
                  hint={locale === 'en-US'
                    ? 'Separate descriptions with --- or === on its own line, or use a “# Role: Job title” heading.'
                    : t('batch.inputHint')}
                  rows={5}
                  value={bulkInput}
                  onChange={setBulkInput}
                  placeholder={
                    locale === 'zh-CN'
                      ? '# 岗位：公司 - 职位名\n粘贴 JD 要求…\n---\n# 岗位：另一家公司 - 职位名\n…'
                      : '# Role: Company - Role\nPaste JD details…\n---\n# Role: Next Company - Role\n…'
                  }
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="small"
                      leadingIcon={RiSparkling2Line}
                      onClick={() =>
                        setBulkInput(locale === 'zh-CN' ? SAMPLE_BULK_JDS_ZH : SAMPLE_BULK_JDS_EN)
                      }
                    >
                      {copy.fillSamples}
                    </Button>
                    {bulkPreviewCount > 0 ? (
                      <Chip color="blue" variant="caption" className="tabular-nums">
                        {copy.bulkPreviewCount(bulkPreviewCount)}
                      </Chip>
                    ) : null}
                  </div>
                  <Button
                    variant="primary"
                    size="small"
                    leadingIcon={RiAddLine}
                    disabled={bulkPreviewCount === 0}
                    onClick={handleAddBulk}
                  >
                    {t('batch.add')}
                  </Button>
                </div>
              </TabPanel>

              <TabPanel id="single" className="space-y-3 pt-1">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Input
                    label={t('batch.company')}
                    size="small"
                    value={singleCompany}
                    onChange={setSingleCompany}
                    placeholder={copy.companyPlaceholder}
                  />
                  <Input
                    label={t('batch.role')}
                    size="small"
                    value={singleRole}
                    onChange={setSingleRole}
                    placeholder={copy.rolePlaceholder}
                  />
                </div>
                <Textarea
                  label={copy.singleJdLabel}
                  rows={4}
                  value={singleJd}
                  onChange={setSingleJd}
                  placeholder={copy.singleJdPlaceholder}
                />
                <div className="flex justify-end">
                  <Button
                    variant="primary"
                    size="small"
                    leadingIcon={RiAddLine}
                    disabled={!singleJd.trim()}
                    onClick={handleAddSingle}
                  >
                    {copy.addSingleCta}
                  </Button>
                </div>
              </TabPanel>
            </Tabs>
          </div>
        )}

        {/* Execution Controls & Progress */}
        <div className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-body-2-semibold text-text-primary">
                {t('batch.count', { count: items.length })}
              </span>
              {derivableReadyIds.length > 0 ? (
                <Checkbox
                  size="sm"
                  isSelected={allReadySelected}
                  isIndeterminate={
                    selectedDerivableIds.length > 0 &&
                    selectedDerivableIds.length < derivableReadyIds.length
                  }
                  onChange={(checked) => {
                    setSelectedIds(checked ? new Set(derivableReadyIds) : new Set());
                  }}
                >
                  <span className="text-caption-1-medium text-text-secondary">
                    {copy.selectAllReady}
                  </span>
                </Checkbox>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedDerivableIds.length > 0 ? (
                <Button
                  variant="secondary"
                  size="small"
                  leadingIcon={RiFolderAddLine}
                  onClick={() => handleDeriveItems(selectedDerivableIds)}
                >
                  {copy.deriveSelected(selectedDerivableIds.length)}
                </Button>
              ) : null}

              {items.length > 0 ? (
                confirmClearArmed ? (
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="danger"
                      size="small"
                      leadingIcon={RiDeleteBinLine}
                      onClick={handleClearAll}
                    >
                      {copy.confirmClear}
                    </Button>
                    <Button
                      variant="secondary"
                      size="small"
                      onClick={() => setConfirmClearArmed(false)}
                    >
                      {t('common.cancel')}
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="secondary"
                    size="small"
                    leadingIcon={RiDeleteBinLine}
                    onClick={handleClearAll}
                  >
                    {copy.clearQueue}
                  </Button>
                )
              ) : null}

              {isRunning ? (
                <Button
                  variant="danger"
                  size="small"
                  leadingIcon={RiStopCircleLine}
                  onClick={handleAbortAnalysis}
                >
                  {t('batch.abort')}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="small"
                  leadingIcon={RiPlayLine}
                  disabled={items.length === 0}
                  onClick={handleRunAnalysis}
                >
                  {t('batch.run')}
                </Button>
              )}
            </div>
          </div>

          {isRunning ? (
            <ProgressBar
              label={t('batch.progress', {
                completed: progress.completed,
                total: progress.total,
              })}
              value={progress.completed}
              maxValue={Math.max(1, progress.total)}
              valueLabel={`${progress.completed} / ${progress.total}`}
              size="md"
            />
          ) : null}
        </div>

        {/* Multi-Role Win-Rate Comparison Strip (Top 5) */}
        {topFiveAnalyzed.length > 0 ? (
          <section
            aria-label={copy.winRateStripTitle}
            className="space-y-2 rounded-2xl border border-separator-border bg-background-secondary-default/75 px-3.5 py-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-caption-1-semibold text-text-primary">
                {copy.winRateStripTitle}
              </span>
              <span className="text-caption-2-regular text-text-secondary">
                {copy.winRateStripSub(topFiveAnalyzed.length, analyzedItems.length)}
              </span>
            </div>
            <div className="space-y-1.5">
              {topFiveAnalyzed.map((item, rank) => {
                const score = Math.max(0, Math.min(100, Math.round(item.result!.jdFitScore)));
                const rowLabel = [item.company, item.roleTitle || copy.untitledRole]
                  .filter(Boolean)
                  .join(' · ');
                const isTopRank = rank === 0;
                return (
                  <div key={`bar-${item.id}`} className="flex items-center gap-2.5">
                    <span
                      className={cx(
                        'w-6 shrink-0 font-mono text-caption-2-semibold tabular-nums',
                        isTopRank ? 'text-accent-600' : 'text-text-secondary',
                      )}
                    >
                      #{rank + 1}
                    </span>
                    <span
                      className={cx(
                        'w-32 shrink-0 truncate text-caption-1-medium sm:w-44',
                        isTopRank ? 'text-text-primary' : 'text-text-secondary',
                      )}
                      title={rowLabel}
                    >
                      {rowLabel}
                    </span>
                    <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-background-tertiary-default">
                      <div
                        className={cx(
                          'h-full rounded-full transition-[width] duration-300',
                          isTopRank
                            ? 'bg-accent-500'
                            : score >= 75
                              ? 'bg-status-lime-text'
                              : score >= 50
                                ? 'bg-status-orange-text'
                                : 'bg-status-rose-text',
                        )}
                        style={{ width: `${Math.max(4, score)}%` }}
                      />
                    </div>
                    <span
                      className={cx(
                        'w-10 shrink-0 text-end font-mono text-caption-1-semibold tabular-nums',
                        isTopRank
                          ? 'text-accent-600'
                          : score >= 75
                            ? 'text-status-lime-text'
                            : score >= 50
                              ? 'text-status-orange-text'
                              : 'text-status-rose-text',
                      )}
                    >
                      {score}%
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Notices / Storage Warnings */}
        {storageWarning ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-2xl border border-status-yellow-text/25 bg-status-yellow-background/60 px-3.5 py-2.5 text-caption-1-medium text-status-yellow-text"
          >
            <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{copy.saveWarning}</span>
          </div>
        ) : null}

        {notice ? (
          <div
            role={notice.tone === 'warn' ? 'alert' : 'status'}
            className={cx(
              'flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-body-2-medium',
              notice.tone === 'ok' &&
                'border-status-lime-text/25 bg-status-lime-background/65 text-status-lime-text',
              notice.tone === 'warn' &&
                'border-status-orange-text/25 bg-status-orange-background/65 text-status-orange-text',
              notice.tone === 'info' &&
                'border-status-blue-text/25 bg-status-blue-background/65 text-status-blue-text',
            )}
          >
            <span>{notice.text}</span>
            {notice.tone === 'warn' && !isPro && onOpenUpgrade ? (
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={RiVipCrownLine}
                onClick={handleRequestUpgrade}
              >
                {copy.upgradeCta}
              </Button>
            ) : null}
          </div>
        ) : null}

        {/* Ranked Queue Leaderboard — spacious height, zero 380px slit */}
        {sortedItems.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-border-button-default bg-background-secondary-default/60 px-5 py-8 text-center">
            <p className="text-body-medium text-text-secondary">{t('batch.empty')}</p>
          </div>
        ) : (
          <div className="relative">
            <div
              onScroll={queueScrollFade.onScroll}
              className="max-h-[62vh] space-y-3 overflow-y-auto overscroll-contain pe-1"
            >
              {sortedItems.map((item, idx) => {
                const label = [item.company || copy.unnamedCompany, item.roleTitle || copy.untitledRole]
                  .filter(Boolean)
                  .join(' · ');
                const canSelect = item.status === 'done' && !item.tailoredDocId;
                const isSelected = selectedIds.has(item.id);
                const isTopWinner = idx === 0 && item.status === 'done' && Boolean(item.result);
                const tplMeta = item.result
                  ? getTemplateById(item.result.recommendedTemplateId)
                  : null;
                const firstAction = item.result?.priorityActions[0];

                const expRecoverable = item.result?.masterExperienceRecoverableKeywords;
                const hasExplicitExpRecoverable = Array.isArray(expRecoverable);
                const experienceRecoverableList = expRecoverable ?? [];
                const experienceRecoverableSet = new Set(experienceRecoverableList);
                const skillOnlyRecoverableList = hasExplicitExpRecoverable
                  ? (item.result?.masterRecoverableKeywords ?? []).filter(
                      (kw) => !experienceRecoverableSet.has(kw),
                    )
                  : [];

                return (
                  <article
                    key={item.id}
                    data-top-winner={isTopWinner ? 'true' : undefined}
                    className={cx(
                      'rounded-3xl border bg-background-primary-default p-4 shadow-2xs transition-colors',
                      isTopWinner
                        ? 'border-accent-500 ring-1 ring-accent-500/20'
                        : 'border-border-button-default',
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <div className="pt-0.5">
                          <Checkbox
                            size="sm"
                            aria-label={copy.selectRowAria(label)}
                            isSelected={isSelected}
                            isDisabled={!canSelect}
                            onChange={(checked) => {
                              setSelectedIds((prev) => {
                                const nextSet = new Set(prev);
                                if (checked) nextSet.add(item.id);
                                else nextSet.delete(item.id);
                                return nextSet;
                              });
                            }}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cx(
                                'font-mono text-caption-1-semibold tabular-nums',
                                isTopWinner ? 'text-accent-600' : 'text-text-secondary',
                              )}
                            >
                              #{idx + 1}
                            </span>
                            {isTopWinner ? (
                              <Chip color="blue" variant="caption" className="gap-1">
                                <RiVipCrownLine className="size-3.5 shrink-0" aria-hidden="true" />
                                {copy.topFitBadge}
                              </Chip>
                            ) : null}
                            <h3 className="truncate text-body-semibold text-text-primary">
                              {item.roleTitle || copy.untitledRole}
                            </h3>
                            {item.company ? (
                              <Chip color="soft" variant="caption">
                                {item.company}
                              </Chip>
                            ) : null}
                            <Chip color={STATUS_COLOR[item.status]} variant="caption">
                              {t(`batch.status.${item.status}`)}
                            </Chip>
                          </div>
                          {item.errorMessage ? (
                            <p className="mt-1 text-caption-1-medium text-text-error-primary">
                              {item.errorMessage}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {item.result ? (
                          <div className="flex items-center gap-2">
                            <div className="rounded-xl border border-separator-border bg-background-secondary-default px-2.5 py-1 text-center">
                              <div className="text-caption-2-medium text-text-secondary">
                                {copy.fitScoreLabel}
                              </div>
                              <div
                                className={cx(
                                  'font-mono text-body-semibold tabular-nums',
                                  item.result.jdFitScore >= 75
                                    ? 'text-status-lime-text'
                                    : item.result.jdFitScore >= 50
                                      ? 'text-status-orange-text'
                                      : 'text-status-rose-text',
                                )}
                              >
                                {item.result.jdFitScore}
                              </div>
                            </div>
                            <div className="rounded-xl border border-separator-border bg-background-secondary-default px-2.5 py-1 text-center">
                              <div className="text-caption-2-medium text-text-secondary">
                                {copy.overallScoreLabel}
                              </div>
                              <div className="font-mono text-body-semibold text-text-primary tabular-nums">
                                {item.result.overallScore}
                              </div>
                            </div>
                          </div>
                        ) : null}

                        <IconButton
                          size="small"
                          icon={RiDeleteBinLine}
                          onClick={() => handleRemoveItem(item.id)}
                          aria-label={copy.removeItemLabel}
                        />
                      </div>
                    </div>

                    {/* Detailed Diagnostics When Done */}
                    {item.result ? (
                      <div className="mt-3 space-y-2.5 border-t border-separator-border pt-3">
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                          {/* Matched */}
                          <div>
                            <div className="text-caption-2-semibold text-text-secondary">
                              {t('batch.matched')} ({item.result.matchedKeywords.length})
                            </div>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {renderExpandableKeywordChips({
                                groupKey: `${item.id}:matched`,
                                keywords: item.result.matchedKeywords,
                                color: 'lime',
                                keyPrefix: 'm',
                              })}
                            </div>
                          </div>

                          {/* Master Recoverable (Prioritize Master Experience/Project Prose Evidence) */}
                          <div>
                            <div className="text-caption-2-semibold text-status-cyan-text">
                              {t('batch.recoverable')} ({item.result.masterRecoverableKeywords.length})
                            </div>

                            {hasExplicitExpRecoverable ? (
                              <div className="mt-1 space-y-1.5">
                                {experienceRecoverableList.length > 0 ? (
                                  <div className="space-y-1">
                                    <div className="text-caption-2-medium text-status-cyan-text">
                                      {copy.experienceRecoverableBadge(experienceRecoverableList.length)}
                                    </div>
                                    <div className="flex flex-wrap gap-1">
                                      {renderExpandableKeywordChips({
                                        groupKey: `${item.id}:exp-rec`,
                                        keywords: experienceRecoverableList,
                                        color: 'cyan',
                                        keyPrefix: 'erec',
                                      })}
                                    </div>
                                  </div>
                                ) : null}

                                {skillOnlyRecoverableList.length > 0 ? (
                                  <div className="space-y-1">
                                    <div className="text-caption-2-regular text-text-secondary">
                                      {copy.skillOnlyRecoverableLabel(skillOnlyRecoverableList.length)}
                                    </div>
                                    <div className="flex flex-wrap gap-1">
                                      {renderExpandableKeywordChips({
                                        groupKey: `${item.id}:skill-rec`,
                                        keywords: skillOnlyRecoverableList,
                                        color: 'soft',
                                        keyPrefix: 'srec',
                                      })}
                                    </div>
                                  </div>
                                ) : null}

                                {experienceRecoverableList.length === 0 &&
                                skillOnlyRecoverableList.length === 0 ? (
                                  <span className="text-caption-2-regular text-text-secondary">—</span>
                                ) : null}
                              </div>
                            ) : (
                              <>
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {renderExpandableKeywordChips({
                                    groupKey: `${item.id}:rec`,
                                    keywords: item.result.masterRecoverableKeywords,
                                    color: 'cyan',
                                    keyPrefix: 'rec',
                                  })}
                                </div>
                                {item.result.masterRecoverableKeywords.length > 0 ? (
                                  <div className="mt-1 text-caption-2-regular text-text-secondary">
                                    {copy.recoverableHint}
                                  </div>
                                ) : null}
                              </>
                            )}
                          </div>

                          {/* True Missing Gaps */}
                          <div>
                            <div className="text-caption-2-semibold text-text-secondary">
                              {t('batch.missing')} ({item.result.missingKeywords.length})
                            </div>
                            <div className="mt-1 flex flex-wrap gap-1">
                              {renderExpandableKeywordChips({
                                groupKey: `${item.id}:missing`,
                                keywords: item.result.missingKeywords,
                                color: 'rose',
                                keyPrefix: 'gap',
                              })}
                            </div>
                          </div>
                        </div>

                        {/* Top Priority Action + Recommended Template + Derive CTA */}
                        <div className="flex flex-col justify-between gap-2.5 rounded-2xl bg-background-secondary-default px-3 py-2.5 sm:flex-row sm:items-center">
                          <div className="min-w-0 flex-1 space-y-1">
                            {firstAction ? (
                              <div className="text-caption-1-regular text-text-secondary">
                                <span className="text-caption-1-semibold text-text-primary">
                                  {copy.firstActionLabel}（{firstAction.module}）：
                                </span>
                                {firstAction.message}
                              </div>
                            ) : null}
                            {tplMeta ? (
                              <div className="flex flex-wrap items-center gap-1.5 text-caption-2-medium text-text-secondary">
                                <span>{t('batch.template')}:</span>
                                <Chip color={tplMeta.tier === 'pro' ? 'purple' : 'blue'} variant="caption">
                                  {locale === 'zh-CN' ? tplMeta.name : tplMeta.englishCode}
                                </Chip>
                                <span className="text-caption-2-regular text-text-tertiary">
                                  {copy.templateTryOnHint}
                                </span>
                              </div>
                            ) : null}
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            {item.tailoredDocId ? (
                              <>
                                <Chip color="lime" variant="caption" className="gap-1">
                                  <RiCheckboxCircleLine className="size-3" aria-hidden="true" />
                                  {copy.derivedBadge}
                                </Chip>
                                {onOpenDocument ? (
                                  <Button
                                    variant="secondary"
                                    size="small"
                                    trailingIcon={RiArrowRightUpLine}
                                    onClick={() => {
                                      onOpenDocument(
                                        item.tailoredDocId!,
                                        item.result?.recommendedTemplateId,
                                      );
                                      onOpenChange(false);
                                    }}
                                  >
                                    {t('batch.openTailored')}
                                  </Button>
                                ) : null}
                              </>
                            ) : (
                              <Button
                                variant="secondary"
                                size="small"
                                leadingIcon={RiFolderAddLine}
                                onClick={() => handleDeriveItems([item.id])}
                              >
                                {t('batch.createTailored')}
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
            <ScrollFade
              progress={queueScrollFade.progress}
              surfaceClassName="from-background-full"
            />
          </div>
        )}
      </ModalBody>

      <ModalFooter>
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          {t('common.close')}
        </Button>
      </ModalFooter>
    </Modal>
  );
};
