import React, { useEffect, useState } from 'react';
import {
  RiAlertLine,
  RiCheckLine,
  RiCheckboxCircleLine,
  RiEdit2Line,
  RiEyeLine,
  RiShieldCheckLine,
  RiShieldFlashLine,
  RiSparkling2Line,
} from '@remixicon/react';
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/base/modal/modal';
import { Button } from '@/components/base/buttons/button';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { Chip } from '@/components/base/badges/chip';
import { Textarea } from '@/components/base/textarea/textarea';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import type { ResumeDocument, VerifiedFact } from '@/core/resumeSchema';
import {
  METRIC_PLACEHOLDER_REGEX,
  buildSummaryExtraNumericSources,
  resolveScopedVerifiedFacts,
  verifyEditedCandidate,
  type AiRiskWarning,
  type AiRiskWarningCode,
  type BulletRiskAuditInput,
  type BulletRiskAuditResult,
  type FactTargetScope,
} from '@/methodology/aiRiskGuard';
import { resolveLocalizedResumeView } from '@/methodology/localizedView';
import {
  computeReadableDiff,
  type BatchBulletDiffItem,
  type BatchPolishResult,
  type DiffToken,
} from '@/methodology/resumeOptimizer';
import { cx } from '@/utils/cx';

export interface BatchReviewSelection {
  applySummary: boolean;
  selectedBulletIds: string[];
  editedSummary?: string;
  editedBullets?: Record<string, string>;
  confirmedDerivedKeys?: string[];
  riskUncheckedCount?: number;
  staleSkippedKeys?: string[];
}

export interface BatchReviewModalProps {
  proposal: BatchPolishResult | null;
  verifiedFacts?: string[];
  structuredVerifiedFacts?: VerifiedFact[];
  doc?: ResumeDocument;
  staleKeys?: string[];
  onApplySelected: (selection: BatchReviewSelection) => void;
  onClose: () => void;
}

function getBulletReviewKey({ section, itemId, bulletId }: BatchBulletDiffItem): string {
  return JSON.stringify([section, itemId, bulletId]);
}

const EXTRA_PLACEHOLDER_REGEX =
  /(?:[\[［【]\s*(?:请补充|待补充|请填写|待填写|请确认|待确认)[^\]］】]*[\]］】]|[(（]\s*(?:请补充|待补充|请填写|待填写|请确认|待确认)[^)）]*[)）])/g;

function findBatchPlaceholders(text: string): string[] {
  if (!text) return [];
  const found = new Set<string>();
  const baseMatches = text.match(new RegExp(METRIC_PLACEHOLDER_REGEX.source, 'g')) ?? [];
  for (const match of baseMatches) {
    if (match.trim()) found.add(match.trim());
  }
  const extraMatches = text.match(new RegExp(EXTRA_PLACEHOLDER_REGEX.source, 'g')) ?? [];
  for (const match of extraMatches) {
    if (match.trim()) found.add(match.trim());
  }
  return Array.from(found);
}

function verifyBatchCandidate(
  originalText: string,
  candidateText: string,
  verifiedFacts?: string[],
  options?: Omit<BulletRiskAuditInput, 'originalText' | 'rewrittenText' | 'verifiedFacts'>,
): BulletRiskAuditResult {
  const base = verifyEditedCandidate(originalText, candidateText, verifiedFacts, options);
  const placeholders = findBatchPlaceholders(candidateText);
  if (placeholders.length === 0) return base;
  const covered = new Set(
    base.warnings.filter((w) => w.code === 'UNFILLED_PLACEHOLDER').map((w) => w.claim),
  );
  const extraWarnings = placeholders
    .filter((ph) => !covered.has(ph))
    .map((ph) => ({
      code: 'UNFILLED_PLACEHOLDER' as const,
      claim: ph,
      severity: 'high' as const,
      message: `正文仍有未填写的占位「${ph}」，请删除或替换为已核实的数据。`,
    }));
  if (extraWarnings.length === 0) return base;
  return {
    ...base,
    passed: false,
    hasHardRisk: true,
    defaultChecked: false,
    warnings: [...base.warnings, ...extraWarnings],
  };
}

function isPureDerivedRatioAudit(audit: BulletRiskAuditResult): boolean {
  return (
    !audit.hasHardRisk &&
    audit.unverifiedNumbers.length === 0 &&
    audit.warnings.length > 0 &&
    audit.warnings.every((w) => w.code === 'DERIVED_RATIO')
  );
}

function evaluateCardRiskState(params: {
  isStale: boolean;
  effectiveText: string;
  initialText: string;
  initialDefaultChecked?: boolean;
  initialUnverifiedNumbers?: string[];
  initialWarnings?: string[];
  initialWarningCodes?: AiRiskWarningCode[];
  initialRiskDetails?: AiRiskWarning[];
  auditOverride?: BulletRiskAuditResult;
}): {
  hasHardRisk: boolean;
  isConfirmableDerived: boolean;
  initialHasAnyRisk: boolean;
  unverifiedNumbers: string[];
  warnings: string[];
} {
  const placeholders = findBatchPlaceholders(params.effectiveText);
  const initialPlaceholders = findBatchPlaceholders(params.initialText);
  const initialCodes =
    params.initialRiskDetails?.map((d) => d.code) ?? params.initialWarningCodes;
  const initialHasAnyRisk =
    params.initialDefaultChecked === false ||
    initialPlaceholders.length > 0 ||
    Boolean(params.initialUnverifiedNumbers && params.initialUnverifiedNumbers.length > 0) ||
    Boolean(params.initialWarnings && params.initialWarnings.length > 0) ||
    Boolean(initialCodes && initialCodes.length > 0);

  if (params.isStale) {
    return {
      hasHardRisk: false,
      isConfirmableDerived: false,
      initialHasAnyRisk,
      unverifiedNumbers: [],
      warnings: [],
    };
  }

  const placeholderMessages = placeholders.map(
    (ph) => `正文仍有未填写的占位「${ph}」，请删除或替换为已核实的数据。`,
  );

  if (params.auditOverride) {
    const unverifiedNumbers = params.auditOverride.unverifiedNumbers;
    const warnings = Array.from(
      new Set([
        ...params.auditOverride.warnings.map((w) => w.message),
        ...placeholderMessages,
      ]),
    );
    const pureDerived =
      placeholders.length === 0 && isPureDerivedRatioAudit(params.auditOverride);
    const hasHardRisk =
      placeholders.length > 0 || (!params.auditOverride.passed && !pureDerived);
    return {
      hasHardRisk,
      isConfirmableDerived: pureDerived,
      initialHasAnyRisk,
      unverifiedNumbers,
      warnings,
    };
  }

  const unverifiedNumbers = params.initialUnverifiedNumbers ?? [];
  const warnings = Array.from(
    new Set([...(params.initialWarnings ?? []), ...placeholderMessages]),
  );
  const pureDerived =
    initialPlaceholders.length === 0 &&
    placeholders.length === 0 &&
    unverifiedNumbers.length === 0 &&
    Array.isArray(initialCodes) &&
    initialCodes.length > 0 &&
    initialCodes.every((code) => code === 'DERIVED_RATIO') &&
    (params.initialWarnings === undefined ||
      params.initialWarnings.length === initialCodes.length);

  return {
    hasHardRisk: initialHasAnyRisk && !pureDerived,
    isConfirmableDerived: pureDerived,
    initialHasAnyRisk,
    unverifiedNumbers,
    warnings,
  };
}

type CardViewMode = 'diff' | 'preview';

interface ReviewCopy {
  title: string;
  description: (count: number, summaryChanged?: boolean) => string;
  closeLabel: string;
  riskCleanBanner: string;
  riskCleanSub: string;
  riskAlertTitle: (count: number) => string;
  riskAlertSub: string;
  derivedAlertTitle: (count: number) => string;
  derivedAlertSub: string;
  summaryTitle: string;
  summaryChip: string;
  unchangedChip: string;
  riskChip: string;
  derivedPendingChip: string;
  derivedConfirmedChip: string;
  confirmDerivedCta: string;
  staleChip: string;
  staleBanner: (count: number) => string;
  staleCardHint: string;
  scopeConflictChip: string;
  scopeConflictHint: string;
  verifiedEditedChip: string;
  diffMode: string;
  previewMode: string;
  fixInlineCta: string;
  cancelEdit: string;
  resetEdit: string;
  confirmFixAndSelect: string;
  confirmDerivedEditAndSelect: string;
  confirmFixOnly: string;
  originalRefLabel: string;
  inlineEditorLabel: string;
  livePassedBadge: string;
  liveDerivedBadge: string;
  liveBlockedBadge: (count: number) => string;
  unverifiedNumsPrefix: (nums: string[]) => string;
  rationalePrefix: string;
  emptyBullets: string;
  discardAll: string;
  adoptSelected: (count: number) => string;
}

const REVIEW_COPY: Record<UiLocale, ReviewCopy> = {
  'zh-CN': {
    title: '全篇精修审阅',
    description: (count, summaryChanged = true) =>
      summaryChanged
        ? `勾选需要采纳的改写项（1 条优势 + ${count} 条要点）`
        : `勾选需要采纳的改写项（${count} 条要点，个人优势无改动）`,
    closeLabel: '关闭批改审阅弹窗',
    riskCleanBanner: 'Risk Guard 已核验 · 0 处未核实数字与职责夸大',
    riskCleanSub: '所有精修项均严格忠于原文与已核实事实，可直接勾选采纳。',
    riskAlertTitle: (count) =>
      `Risk Guard 已拦截 ${count} 处疑似新增未核实数字或职责夸大，标红项已锁定勾选`,
    riskAlertSub: '请点击卡片内「就地修正数字/措辞」改回真实数据并实时复验，通过后才可勾选采纳。',
    derivedAlertTitle: (count) =>
      `检测到 ${count} 处由原文基线算术推导的比例，默认未自动勾选`,
    derivedAlertSub:
      '请人工核对推导口径无误后点击「确认口径并勾选」，或就地微调措辞后再采纳写入。',
    summaryTitle: '个人优势',
    summaryChip: '摘要',
    unchangedChip: '无改动',
    riskChip: 'Risk Guard · 拦截待核实',
    derivedPendingChip: '推导比例 · 待确认',
    derivedConfirmedChip: '已确认推导口径',
    confirmDerivedCta: '确认口径并勾选',
    staleChip: '原文已变更 · 已跳过',
    staleBanner: (count) => `检测到 ${count} 项原文或关联经历已变更，已自动锁定跳过以避免覆盖最新编辑`,
    staleCardHint: '该项原文或关联经历已在生成后被修改，应用时将自动跳过，不会覆盖您的最新编辑。',
    scopeConflictChip: '要点定位冲突 · 已跳过',
    scopeConflictHint: '要点 ID 重复或关联经历无法匹配，已锁定采纳。',
    verifiedEditedChip: '就地复验通过',
    diffMode: '对比 Diff',
    previewMode: '成句预览',
    fixInlineCta: '就地修正数字/措辞',
    cancelEdit: '取消',
    resetEdit: '恢复原改写',
    confirmFixAndSelect: '保存修正并勾选采纳',
    confirmDerivedEditAndSelect: '确认口径并勾选采纳',
    confirmFixOnly: '仅保存文本',
    originalRefLabel: '原句参考：',
    inlineEditorLabel: '就地修正改写文本（实时复验）',
    livePassedBadge: 'Risk Guard 实时复验通过 · 已绿灯放行',
    liveDerivedBadge: '仅含原文基线算术推导比例 · 可确认口径并勾选采纳',
    liveBlockedBadge: (count) => `仍有 ${count} 项风险待修正`,
    unverifiedNumsPrefix: (nums) =>
      `Risk Guard：检测到原文及已核实事实中未出现的新数字：${nums.join('、')}，请就地修正并通过实时复验后再采纳`,
    rationalePrefix: '优化说明：',
    emptyBullets:
      '本次未匹配到需改写的经历要点（当前要点已达标，或模型返回的条目 ID 未对齐，可重试或单条精修）。',
    discardAll: '全部放弃',
    adoptSelected: (count) => `采纳已选 (${count})`,
  },
  'en-US': {
    title: 'Batch Polish Review',
    description: (count, summaryChanged = true) =>
      summaryChanged
        ? `Select rewrites to apply (1 summary + ${count} bullets)`
        : `Select rewrites to apply (${count} bullets; summary unchanged)`,
    closeLabel: 'Close batch review dialog',
    riskCleanBanner: 'Risk Guard verified · 0 unverified figures or ownership inflation',
    riskCleanSub: 'Every rewrite stays grounded in your original text and verified facts.',
    riskAlertTitle: (count) =>
      `Risk Guard flagged ${count} item(s) with unverified numbers or ownership escalation (selection locked until fixed)`,
    riskAlertSub:
      'Use "Fix figures / wording" on any flagged card to adjust in place and pass real-time verification before selecting.',
    derivedAlertTitle: (count) =>
      `${count} item(s) contain ratios derived from your original baseline (not auto-selected)`,
    derivedAlertSub:
      'Verify the derived ratio wording and click "Confirm ratio & select", or edit in place before applying.',
    summaryTitle: 'Executive Summary',
    summaryChip: 'Summary',
    unchangedChip: 'Unchanged',
    riskChip: 'Risk Guard · Flagged',
    derivedPendingChip: 'Derived ratio · Confirm',
    derivedConfirmedChip: 'Ratio confirmed',
    confirmDerivedCta: 'Confirm ratio & select',
    staleChip: 'Source changed · Skipped',
    staleBanner: (count) => `${count} item(s) changed in the editor after generation and are locked to skip.`,
    staleCardHint: 'Original content changed after this draft was generated; this item will be skipped to preserve your newer edits.',
    scopeConflictChip: 'Bullet location conflict · Skipped',
    scopeConflictHint: 'Selection is locked because the bullet ID is duplicated or its parent entry could not be matched.',
    verifiedEditedChip: 'Re-verified',
    diffMode: 'Diff view',
    previewMode: 'Clean preview',
    fixInlineCta: 'Fix figures / wording',
    cancelEdit: 'Cancel',
    resetEdit: 'Restore draft',
    confirmFixAndSelect: 'Save fix & select',
    confirmDerivedEditAndSelect: 'Confirm ratio & select',
    confirmFixOnly: 'Save text',
    originalRefLabel: 'Original: ',
    inlineEditorLabel: 'Edit rewrite in place (live verification)',
    livePassedBadge: 'Risk Guard live check passed · cleared to adopt',
    liveDerivedBadge: 'Contains only baseline-derived ratio · confirm to select',
    liveBlockedBadge: (count) => `${count} issue(s) remaining`,
    unverifiedNumsPrefix: (nums) =>
      `Risk Guard detected new figure(s) not present in original text or verified facts: ${nums.join(', ')}. Fix in place and pass verification before adopting.`,
    rationalePrefix: 'Rationale: ',
    emptyBullets:
      'No experience bullets needed rewrites in this batch (already strong, or try single-bullet coaching).',
    discardAll: 'Discard all',
    adoptSelected: (count) => `Apply selected (${count})`,
  },
};

function renderReadableDiffTokens(tokens: DiffToken[]) {
  return tokens.map((tok, i) => {
    if (tok.type === 'removed') {
      return (
        <del
          key={i}
          className="mx-0.5 inline rounded-sm bg-status-rose-background px-1 py-px text-status-rose-text line-through"
        >
          {tok.value}
        </del>
      );
    }
    if (tok.type === 'added') {
      return (
        <ins
          key={i}
          className="mx-0.5 inline rounded-sm bg-status-lime-background px-1 py-px font-medium text-status-lime-text no-underline"
        >
          {tok.value}
        </ins>
      );
    }
    return (
      <span key={i} className="text-text-primary">
        {tok.value}
      </span>
    );
  });
}

/**
 * Replaces the old blind one-click batch banner with an item-by-item Diff review modal
 * supporting positive Risk Guard verification badges, clean sentence preview, and
 * in-place candidate correction with real-time verifyEditedCandidate checks.
 */
export const BatchReviewModal: React.FC<BatchReviewModalProps> = ({
  proposal,
  verifiedFacts,
  structuredVerifiedFacts,
  doc,
  staleKeys,
  onApplySelected,
  onClose,
}) => {
  const uiLocale: UiLocale = useOptionalI18n()?.locale ?? 'zh-CN';
  const copy = REVIEW_COPY[uiLocale];

  const [applySummary, setApplySummary] = useState(true);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [viewModes, setViewModes] = useState<Record<string, CardViewMode>>({});

  // In-place editing & live Risk Guard verification state
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftText, setDraftText] = useState<string>('');
  const [editedSummary, setEditedSummary] = useState<string | undefined>(undefined);
  const [editedBullets, setEditedBullets] = useState<Record<string, string>>({});
  const [verifiedAudits, setVerifiedAudits] = useState<Record<string, BulletRiskAuditResult>>({});
  const [confirmedDerivedKeys, setConfirmedDerivedKeys] = useState<Set<string>>(new Set());

  const listScrollFade = useScrollFade();

  useEffect(() => {
    if (proposal) {
      const staleSet = new Set(staleKeys ?? []);
      const summaryUnchangedOnInit =
        proposal.summaryUnchanged === true ||
        proposal.polishedSummary.trim() === proposal.originalSummary.trim();
      const summaryPlaceholders = findBatchPlaceholders(proposal.polishedSummary);
      const initialSummaryRisk =
        !summaryUnchangedOnInit &&
        (proposal.summaryDefaultChecked === false ||
          summaryPlaceholders.length > 0 ||
          Boolean(
            proposal.summaryUnverifiedNumbers && proposal.summaryUnverifiedNumbers.length > 0,
          ) ||
          Boolean(proposal.summaryRiskWarnings && proposal.summaryRiskWarnings.length > 0) ||
          Boolean(
            proposal.summaryRiskWarningCodes && proposal.summaryRiskWarningCodes.length > 0,
          ));
      setApplySummary(
        !summaryUnchangedOnInit &&
          !staleSet.has('__summary__') &&
          !initialSummaryRisk &&
          proposal.summaryDefaultChecked !== false,
      );
      setSelectedKeys(
        new Set(
          proposal.detailedUpdates
            .filter((u) => {
              if (staleSet.has(u.bulletId)) return false;
              const placeholders = findBatchPlaceholders(u.rewrittenText);
              const hasInitialRisk =
                u.defaultChecked === false ||
                placeholders.length > 0 ||
                Boolean(u.unverifiedNumbers && u.unverifiedNumbers.length > 0) ||
                Boolean(u.riskWarnings && u.riskWarnings.length > 0) ||
                Boolean(u.riskWarningCodes && u.riskWarningCodes.length > 0);
              return !hasInitialRisk && u.defaultChecked !== false;
            })
            .map(getBulletReviewKey),
        ),
      );
      setViewModes({});
      setEditingKey(null);
      setDraftText('');
      setEditedSummary(undefined);
      setEditedBullets({});
      setVerifiedAudits({});
      setConfirmedDerivedKeys(new Set());
      listScrollFade.reset();
    }
  }, [proposal, listScrollFade.reset]);

  if (!proposal) return null;

  const staleKeySet = new Set(staleKeys ?? []);
  const summaryIsStale = staleKeySet.has('__summary__');
  const summaryAuditOverride = verifiedAudits['__summary__'];
  const effectiveSummaryText = editedSummary ?? proposal.polishedSummary;
  const initialSummaryUnchanged =
    proposal.summaryUnchanged === true ||
    proposal.polishedSummary.trim() === proposal.originalSummary.trim();
  const effectiveSummaryUnchanged =
    editedSummary !== undefined
      ? editedSummary.trim() === proposal.originalSummary.trim()
      : initialSummaryUnchanged;
  const summaryRiskState = evaluateCardRiskState({
    isStale: summaryIsStale,
    effectiveText: effectiveSummaryText,
    initialText: proposal.polishedSummary,
    initialDefaultChecked: initialSummaryUnchanged ? true : proposal.summaryDefaultChecked,
    initialUnverifiedNumbers: initialSummaryUnchanged
      ? []
      : proposal.summaryUnverifiedNumbers,
    initialWarnings: initialSummaryUnchanged ? [] : proposal.summaryRiskWarnings,
    initialWarningCodes: initialSummaryUnchanged ? [] : proposal.summaryRiskWarningCodes,
    initialRiskDetails: initialSummaryUnchanged ? [] : proposal.summaryRiskDetails,
    auditOverride: summaryAuditOverride,
  });
  const summaryHasHardRisk = summaryRiskState.hasHardRisk;
  const summaryIsConfirmableDerived = summaryRiskState.isConfirmableDerived;
  const summaryDerivedConfirmed =
    summaryIsConfirmableDerived && confirmedDerivedKeys.has('__summary__');
  const summarySelectionLocked =
    summaryIsStale ||
    effectiveSummaryUnchanged ||
    summaryHasHardRisk ||
    (summaryIsConfirmableDerived && !summaryDerivedConfirmed);
  const summaryUnverifiedNums = summaryRiskState.unverifiedNumbers;
  const summaryWarnings = summaryRiskState.warnings;
  const summaryDiffTokens =
    editedSummary !== undefined
      ? computeReadableDiff(proposal.originalSummary, editedSummary)
      : proposal.summaryDiffTokens;
  const summaryViewMode: CardViewMode = viewModes['__summary__'] ?? 'diff';

  const viewDoc = doc ? resolveLocalizedResumeView(doc) : undefined;
  const effectiveStructuredFacts = structuredVerifiedFacts ?? doc?.verifiedFacts;
  const liveBulletTargets = new Map<string, { scope: FactTargetScope; techStack: string[] } | null>();
  for (const section of ['experience', 'projects'] as const) {
    for (const entry of viewDoc?.[section] ?? []) {
      for (const { id } of entry.bullets) {
        liveBulletTargets.set(id, liveBulletTargets.has(id) ? null : {
          scope: { section, itemId: entry.id, bulletId: id },
          techStack: entry.techStack,
        });
      }
    }
  }
  const seenUpdateIds = new Set<string>();
  const duplicateUpdateIds = new Set<string>();
  for (const { bulletId } of proposal.detailedUpdates) {
    if (seenUpdateIds.has(bulletId)) duplicateUpdateIds.add(bulletId);
    seenUpdateIds.add(bulletId);
  }

  const bulletStates = proposal.detailedUpdates.map((item, index) => {
    const key = getBulletReviewKey(item);
    const target = liveBulletTargets.get(item.bulletId);
    // The application callback still writes by bare ID, so duplicate IDs cannot be selected.
    const scopeConflict = duplicateUpdateIds.has(item.bulletId) || Boolean(viewDoc && (
      !target ||
      (item.section !== undefined && item.section !== target.scope.section) ||
      (item.itemId !== undefined && item.itemId !== target.scope.itemId)
    ));
    const scope = target?.scope ?? (item.section && item.itemId
      ? { section: item.section, itemId: item.itemId, bulletId: item.bulletId }
      : undefined);
    const isStale = scopeConflict || staleKeySet.has(item.bulletId);
    const auditOverride = verifiedAudits[key];
    const effectiveText = editedBullets[key] ?? item.rewrittenText;
    const riskState = evaluateCardRiskState({
      isStale,
      effectiveText,
      initialText: item.rewrittenText,
      initialDefaultChecked: item.defaultChecked,
      initialUnverifiedNumbers: item.unverifiedNumbers,
      initialWarnings: item.riskWarnings,
      initialWarningCodes: item.riskWarningCodes,
      initialRiskDetails: item.riskDetails,
      auditOverride,
    });
    const isDerivedConfirmed =
      riskState.isConfirmableDerived && confirmedDerivedKeys.has(key);
    const isSelectionLocked =
      isStale ||
      riskState.hasHardRisk ||
      (riskState.isConfirmableDerived && !isDerivedConfirmed);
    const diffTokens =
      editedBullets[key] !== undefined
        ? computeReadableDiff(item.originalText, effectiveText)
        : item.diffTokens;
    return {
      item,
      key,
      reactKey: `${key}:${index}`,
      scope,
      scopeConflict,
      techStack: target?.techStack,
      isStale,
      auditOverride,
      initialHasRisk: riskState.initialHasAnyRisk,
      hasHardRisk: riskState.hasHardRisk,
      isConfirmableDerived: riskState.isConfirmableDerived,
      isDerivedConfirmed,
      isSelectionLocked,
      unverifiedNumbers: riskState.unverifiedNumbers,
      riskWarnings: riskState.warnings,
      effectiveText,
      diffTokens,
    };
  });

  const activeStaleKeys: string[] = [
    ...(summaryIsStale ? ['__summary__'] : []),
    ...bulletStates
      .filter(({ item }) => staleKeySet.has(item.bulletId))
      .map(({ item }) => item.bulletId),
  ];
  const hardRiskBulletCount = bulletStates.filter((entry) => entry.hasHardRisk).length;
  const totalHardRiskCount = hardRiskBulletCount + (summaryHasHardRisk ? 1 : 0);
  const unconfirmedDerivedCount =
    (summaryIsConfirmableDerived && !summaryDerivedConfirmed ? 1 : 0) +
    bulletStates.filter((entry) => entry.isConfirmableDerived && !entry.isDerivedConfirmed).length;

  const toggleBullet = (key: string, checked: boolean) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const confirmDerivedItem = (key: string) => {
    setConfirmedDerivedKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    if (key === '__summary__') {
      setApplySummary(true);
    } else {
      toggleBullet(key, true);
    }
  };

  const setCardMode = (key: string, mode: CardViewMode) => {
    setViewModes((prev) => ({ ...prev, [key]: mode }));
  };

  const startEditing = (key: string, currentValue: string) => {
    setEditingKey(key);
    setDraftText(currentValue);
  };

  const cancelEditing = () => {
    setEditingKey(null);
    setDraftText('');
  };

  const resolveAuditContextForKey = (
    key: string,
  ): {
    facts?: string[];
    options?: Omit<BulletRiskAuditInput, 'originalText' | 'rewrittenText' | 'verifiedFacts'>;
  } => {
    if (key === '__summary__') {
      const scopedSummaryFacts =
        effectiveStructuredFacts !== undefined
          ? resolveScopedVerifiedFacts(effectiveStructuredFacts, { section: 'basics' }, viewDoc)
          : verifiedFacts;
      return {
        facts: scopedSummaryFacts,
        options: viewDoc
          ? { extraNumericSources: buildSummaryExtraNumericSources(viewDoc) }
          : undefined,
      };
    }

    const entry = bulletStates.find((bullet) => bullet.key === key);
    if (!entry || entry.isStale) return { facts: [] };
    const { scope, techStack } = entry;
    return {
      facts: effectiveStructuredFacts === undefined
        ? verifiedFacts
        : scope ? resolveScopedVerifiedFacts(effectiveStructuredFacts, scope, viewDoc) : [],
      options: techStack ? { techStack } : undefined,
    };
  };

  const commitInlineEdit = (
    key: string,
    originalText: string,
    autoSelectIfClean: boolean,
  ) => {
    const trimmed = draftText.trim();
    if (!trimmed) return;
    const { facts: keyFacts, options: keyOptions } = resolveAuditContextForKey(key);
    const check = verifyBatchCandidate(originalText, trimmed, keyFacts, keyOptions);
    const pureDerived =
      findBatchPlaceholders(trimmed).length === 0 && isPureDerivedRatioAudit(check);
    setVerifiedAudits((prev) => ({ ...prev, [key]: check }));
    setConfirmedDerivedKeys((prev) => {
      const next = new Set(prev);
      if (pureDerived && autoSelectIfClean) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
    if (key === '__summary__') {
      setEditedSummary(trimmed);
      if (trimmed === proposal.originalSummary.trim()) {
        setApplySummary(false);
      } else if (!check.passed && !pureDerived) {
        setApplySummary(false);
      } else if (autoSelectIfClean && (check.passed || pureDerived)) {
        setApplySummary(true);
      }
    } else {
      setEditedBullets((prev) => ({ ...prev, [key]: trimmed }));
      if (!check.passed && !pureDerived) {
        toggleBullet(key, false);
      } else if (autoSelectIfClean && (check.passed || pureDerived)) {
        toggleBullet(key, true);
      }
    }
    setEditingKey(null);
    setDraftText('');
  };

  const resetInlineEdit = (key: string) => {
    setVerifiedAudits((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setConfirmedDerivedKeys((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    if (key === '__summary__') {
      setEditedSummary(undefined);
      if (initialSummaryUnchanged || summaryRiskState.initialHasAnyRisk) {
        setApplySummary(false);
      }
    } else {
      setEditedBullets((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      const match = bulletStates.find((entry) => entry.key === key);
      if (match?.initialHasRisk) {
        toggleBullet(key, false);
      }
    }
    if (editingKey === key) {
      setEditingKey(null);
      setDraftText('');
    }
  };

  const renderModeToggle = (key: string, mode: CardViewMode) => (
    <div
      role="group"
      aria-label={copy.diffMode}
      className="inline-flex items-center rounded-lg border border-separator-border bg-background-primary-default p-0.5"
    >
      <button
        type="button"
        aria-pressed={mode === 'diff'}
        onClick={() => setCardMode(key, 'diff')}
        className={cx(
          'cursor-pointer rounded-md px-2 py-0.5 text-caption-2-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
          mode === 'diff'
            ? 'bg-background-tertiary-default text-text-primary'
            : 'text-text-tertiary hover:text-text-secondary',
        )}
      >
        {copy.diffMode}
      </button>
      <button
        type="button"
        aria-pressed={mode === 'preview'}
        onClick={() => setCardMode(key, 'preview')}
        className={cx(
          'inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-caption-2-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
          mode === 'preview'
            ? 'bg-background-tertiary-default text-text-primary'
            : 'text-text-tertiary hover:text-text-secondary',
        )}
      >
        <RiEyeLine className="size-3" aria-hidden />
        {copy.previewMode}
      </button>
    </div>
  );

  const renderInlineEditor = (key: string, originalText: string, hasCustomEdit: boolean) => {
    const trimmedDraft = draftText.trim();
    const { facts: keyFacts, options: keyOptions } = resolveAuditContextForKey(key);
    const liveAudit = verifyBatchCandidate(originalText, trimmedDraft, keyFacts, keyOptions);
    const livePureDerived =
      trimmedDraft.length > 0 &&
      findBatchPlaceholders(trimmedDraft).length === 0 &&
      isPureDerivedRatioAudit(liveAudit);
    const canConfirmClean = trimmedDraft.length > 0 && liveAudit.passed;
    const canConfirmDerived = livePureDerived;

    return (
      <div className="space-y-2.5 rounded-xl border border-accent-500/40 bg-background-primary-default p-3">
        <div className="rounded-lg bg-background-secondary-default px-2.5 py-1.5 text-caption-1-regular text-text-secondary">
          <span className="text-caption-1-semibold text-text-primary">{copy.originalRefLabel}</span>
          <span>{originalText}</span>
        </div>

        <Textarea
          label={copy.inlineEditorLabel}
          size="small"
          rows={3}
          autoResize
          value={draftText}
          onChange={setDraftText}
        />

        <div className="space-y-1.5">
          {canConfirmClean ? (
            <div
              role="status"
              className="flex items-center gap-1.5 rounded-lg border border-status-lime-text/30 bg-status-lime-background/50 px-2.5 py-1.5 text-caption-1-medium text-status-lime-text"
            >
              <RiCheckboxCircleLine className="size-4 shrink-0" aria-hidden />
              <span>{copy.livePassedBadge}</span>
            </div>
          ) : canConfirmDerived ? (
            <div
              role="status"
              className="space-y-1 rounded-lg border border-status-orange-text/25 bg-status-orange-background/40 px-2.5 py-1.5 text-caption-1-regular text-status-orange-text"
            >
              <div className="flex items-center gap-1.5 text-caption-1-semibold">
                <RiAlertLine className="size-3.5 shrink-0" aria-hidden />
                <span>{copy.liveDerivedBadge}</span>
              </div>
              {liveAudit.warnings.map((w, idx) => (
                <p key={idx} className="text-caption-2-regular text-status-orange-text">
                  · {w.message}
                </p>
              ))}
            </div>
          ) : (
            <div
              role="status"
              className="space-y-1 rounded-lg border border-status-rose-text/25 bg-status-rose-background/40 px-2.5 py-1.5 text-caption-1-regular text-status-rose-text"
            >
              <div className="flex items-center gap-1.5 text-caption-1-semibold">
                <RiAlertLine className="size-3.5 shrink-0" aria-hidden />
                <span>{copy.liveBlockedBadge(liveAudit.warnings.length || 1)}</span>
              </div>
              {liveAudit.warnings.map((w, idx) => (
                <p key={idx} className="text-caption-2-regular text-status-rose-text">
                  · {w.message}
                </p>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {hasCustomEdit ? (
            <Button variant="ghost" size="xs" onClick={() => resetInlineEdit(key)}>
              {copy.resetEdit}
            </Button>
          ) : null}
          <Button variant="secondary" size="xs" onClick={cancelEditing}>
            {copy.cancelEdit}
          </Button>
          <Button
            variant={canConfirmClean || canConfirmDerived ? 'primary' : 'secondary'}
            size="xs"
            disabled={!trimmedDraft}
            leadingIcon={canConfirmClean || canConfirmDerived ? RiCheckLine : undefined}
            onClick={() => commitInlineEdit(key, originalText, true)}
          >
            {canConfirmClean
              ? copy.confirmFixAndSelect
              : canConfirmDerived
                ? copy.confirmDerivedEditAndSelect
                : copy.confirmFixOnly}
          </Button>
        </div>
      </div>
    );
  };

  const effectiveApplySummary = !summarySelectionLocked && applySummary;
  const effectiveSelectedBullets = bulletStates
    .filter((entry) => !entry.isSelectionLocked && selectedKeys.has(entry.key));
  const selectedCount = (effectiveApplySummary ? 1 : 0) + effectiveSelectedBullets.length;

  const unresolvedRiskCount =
    totalHardRiskCount +
    (summaryIsConfirmableDerived && !effectiveApplySummary ? 1 : 0) +
    bulletStates.filter(
      (entry) => entry.isConfirmableDerived && !selectedKeys.has(entry.key),
    ).length;

  const handleSubmitSelection = () => {
    const cleanEditedBullets: Record<string, string> = {};
    for (const { item, key } of effectiveSelectedBullets) {
      if (editedBullets[key] !== undefined) {
        cleanEditedBullets[item.bulletId] = editedBullets[key];
      }
    }
    const confirmedDerivedToSubmit: string[] = [
      ...(effectiveApplySummary && summaryIsConfirmableDerived && summaryDerivedConfirmed
        ? ['__summary__']
        : []),
      ...effectiveSelectedBullets
        .filter((entry) => entry.isDerivedConfirmed)
        .map((entry) => entry.item.bulletId),
    ];
    const payload: BatchReviewSelection = {
      applySummary: effectiveApplySummary,
      selectedBulletIds: effectiveSelectedBullets.map(({ item }) => item.bulletId),
      ...(effectiveApplySummary && editedSummary !== undefined ? { editedSummary } : {}),
      ...(Object.keys(cleanEditedBullets).length > 0 ? { editedBullets: cleanEditedBullets } : {}),
      ...(confirmedDerivedToSubmit.length > 0
        ? { confirmedDerivedKeys: confirmedDerivedToSubmit }
        : {}),
      ...(unresolvedRiskCount > 0 ? { riskUncheckedCount: unresolvedRiskCount } : {}),
      ...(activeStaleKeys.length > 0 ? { staleSkippedKeys: activeStaleKeys } : {}),
    };
    onApplySelected(payload);
  };

  return (
    <Modal
      isOpen={Boolean(proposal)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="xl"
    >
      <ModalHeader
        icon={RiSparkling2Line}
        title={copy.title}
        description={copy.description(proposal.detailedUpdates.length, !effectiveSummaryUnchanged)}
        closeLabel={copy.closeLabel}
      />

      <ModalBody className="space-y-4">
        {/* Risk Guard Trust / Interception Header Banner */}
        {totalHardRiskCount > 0 ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-status-rose-text/30 bg-status-rose-background/40 p-3 text-caption-1-regular text-status-rose-text"
          >
            <RiShieldFlashLine className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="space-y-0.5">
              <p className="text-body-2-medium text-status-rose-text">
                {copy.riskAlertTitle(totalHardRiskCount)}
              </p>
              <p className="text-caption-1-regular text-text-secondary">{copy.riskAlertSub}</p>
            </div>
          </div>
        ) : unconfirmedDerivedCount > 0 ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-2xl border border-status-orange-text/30 bg-status-orange-background/40 p-3 text-caption-1-regular text-status-orange-text"
          >
            <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="space-y-0.5">
              <p className="text-body-2-medium text-status-orange-text">
                {copy.derivedAlertTitle(unconfirmedDerivedCount)}
              </p>
              <p className="text-caption-1-regular text-text-secondary">{copy.derivedAlertSub}</p>
            </div>
          </div>
        ) : (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-2xl border border-status-lime-text/30 bg-status-lime-background/50 p-3 text-status-lime-text"
          >
            <RiShieldCheckLine className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="space-y-0.5">
              <p className="text-body-2-semibold text-status-lime-text">{copy.riskCleanBanner}</p>
              <p className="text-caption-1-regular text-text-secondary">{copy.riskCleanSub}</p>
            </div>
          </div>
        )}

        {activeStaleKeys.length > 0 ? (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-2xl border border-status-orange-text/30 bg-status-orange-background/40 p-3 text-caption-1-medium text-status-orange-text"
          >
            <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{copy.staleBanner(activeStaleKeys.length)}</span>
          </div>
        ) : null}

        {/* Scrollable Diff Cards Container with BoardUI ScrollFade */}
        <div className="relative">
          <div
            onScroll={listScrollFade.onScroll}
            className="max-h-[60vh] space-y-3.5 overflow-y-auto overscroll-contain pe-1"
          >
            {/* Summary Diff Card */}
            <div
              className={cx(
                'space-y-2.5 rounded-2xl border bg-background-secondary-default p-3.5',
                summaryIsStale || (summaryIsConfirmableDerived && !summaryDerivedConfirmed)
                  ? 'border-status-orange-text/40'
                  : summaryHasHardRisk
                    ? 'border-status-rose-text/40'
                    : 'border-border-button-default',
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Checkbox
                  isSelected={effectiveApplySummary}
                  isDisabled={summarySelectionLocked}
                  onChange={(next) => {
                    if (summarySelectionLocked) return;
                    setApplySummary(next);
                  }}
                >
                  <span className="text-body-medium text-text-primary">{copy.summaryTitle}</span>
                </Checkbox>
                <div className="flex flex-wrap items-center gap-1.5">
                  {summaryIsStale ? (
                    <Chip color="orange" variant="caption">
                      {copy.staleChip}
                    </Chip>
                  ) : effectiveSummaryUnchanged ? (
                    <Chip color="neutral" variant="caption">
                      {copy.unchangedChip}
                    </Chip>
                  ) : summaryHasHardRisk ? (
                    <Chip color="rose" variant="caption">
                      {copy.riskChip}
                    </Chip>
                  ) : summaryIsConfirmableDerived ? (
                    summaryDerivedConfirmed ? (
                      <Chip color="lime" variant="caption">
                        {copy.derivedConfirmedChip}
                      </Chip>
                    ) : (
                      <Chip color="orange" variant="caption">
                        {copy.derivedPendingChip}
                      </Chip>
                    )
                  ) : summaryAuditOverride?.passed ? (
                    <Chip color="lime" variant="caption">
                      {copy.verifiedEditedChip}
                    </Chip>
                  ) : null}
                  <Chip color="purple" variant="caption">
                    {copy.summaryChip}
                  </Chip>
                  {renderModeToggle('__summary__', summaryViewMode)}
                </div>
              </div>

              {summaryIsStale ? (
                <div className="flex items-start gap-1.5 rounded-xl border border-status-orange-text/25 bg-status-orange-background/40 px-2.5 py-2 text-caption-1-regular text-status-orange-text">
                  <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>{copy.staleCardHint}</span>
                </div>
              ) : summaryHasHardRisk ? (
                <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-status-orange-text/25 bg-status-orange-background/40 px-2.5 py-2 text-caption-1-regular text-status-orange-text">
                  <div className="flex min-w-0 flex-1 items-start gap-1.5">
                    <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                      {summaryUnverifiedNums.length > 0
                        ? copy.unverifiedNumsPrefix(summaryUnverifiedNums)
                        : summaryWarnings.join('；')}
                    </span>
                  </div>
                  {editingKey !== '__summary__' ? (
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiEdit2Line}
                      onClick={() => startEditing('__summary__', effectiveSummaryText)}
                      className="shrink-0"
                    >
                      {copy.fixInlineCta}
                    </Button>
                  ) : null}
                </div>
              ) : summaryIsConfirmableDerived ? (
                <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-status-orange-text/25 bg-status-orange-background/40 px-2.5 py-2 text-caption-1-regular text-status-orange-text">
                  <div className="flex min-w-0 flex-1 items-start gap-1.5">
                    <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>{summaryWarnings.join('；')}</span>
                  </div>
                  {editingKey !== '__summary__' ? (
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {!summaryDerivedConfirmed ? (
                        <Button
                          variant="secondary"
                          size="xs"
                          leadingIcon={RiCheckLine}
                          onClick={() => confirmDerivedItem('__summary__')}
                        >
                          {copy.confirmDerivedCta}
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="xs"
                        leadingIcon={RiEdit2Line}
                        onClick={() => startEditing('__summary__', effectiveSummaryText)}
                      >
                        {copy.fixInlineCta}
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : editedSummary !== undefined && editingKey !== '__summary__' ? (
                <div className="flex items-center justify-end">
                  <Button
                    variant="ghost"
                    size="xs"
                    leadingIcon={RiEdit2Line}
                    onClick={() => startEditing('__summary__', effectiveSummaryText)}
                  >
                    {copy.fixInlineCta}
                  </Button>
                </div>
              ) : null}

              {!summaryIsStale && editingKey === '__summary__' ? (
                renderInlineEditor(
                  '__summary__',
                  proposal.originalSummary,
                  editedSummary !== undefined,
                )
              ) : (
                <div className="rounded-xl bg-background-primary-default p-3 text-body-2-regular leading-relaxed">
                  {summaryViewMode === 'preview' ? (
                    <p className="text-text-primary">{effectiveSummaryText}</p>
                  ) : (
                    <div>{renderReadableDiffTokens(summaryDiffTokens)}</div>
                  )}
                </div>
              )}

              <p className="text-caption-1-regular text-text-secondary">
                {copy.rationalePrefix}
                {proposal.summaryRationale}
              </p>
            </div>

            {/* Per-Bullet Diff Cards */}
            <div className="space-y-3">
              {bulletStates.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border-button-default p-4 text-center text-body-2-regular text-text-tertiary">
                  {copy.emptyBullets}
                </div>
              ) : null}

              {bulletStates.map(
                ({
                  item,
                  key,
                  reactKey,
                  scopeConflict,
                  isStale,
                  auditOverride,
                  hasHardRisk,
                  isConfirmableDerived,
                  isDerivedConfirmed,
                  isSelectionLocked,
                  unverifiedNumbers,
                  riskWarnings,
                  effectiveText,
                  diffTokens,
                }) => {
                  const checked = selectedKeys.has(key);
                  const mode: CardViewMode = viewModes[key] ?? 'diff';
                  const hasUnverifiedNums = unverifiedNumbers.length > 0;
                  const hasWarnings = riskWarnings.length > 0;
                  const isEditingThis = !isStale && editingKey === key;
                  const hasCustomEdit = editedBullets[key] !== undefined;

                  return (
                    <div
                      key={reactKey}
                      className={cx(
                        'space-y-2.5 rounded-2xl border bg-background-secondary-default p-3.5',
                        isStale || (isConfirmableDerived && !isDerivedConfirmed)
                          ? 'border-status-orange-text/40'
                          : hasHardRisk
                            ? 'border-status-rose-text/40'
                            : 'border-border-button-default',
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Checkbox
                          isSelected={!isSelectionLocked && checked}
                          isDisabled={isSelectionLocked}
                          onChange={(next) => {
                            if (isSelectionLocked) return;
                            toggleBullet(key, next);
                          }}
                        >
                          <span className="text-body-2-medium text-text-primary">
                            {item.contextTitle}
                          </span>
                        </Checkbox>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isStale ? (
                            <Chip color="orange" variant="caption">
                              {scopeConflict ? copy.scopeConflictChip : copy.staleChip}
                            </Chip>
                          ) : hasHardRisk ? (
                            <Chip color="rose" variant="caption">
                              {copy.riskChip}
                            </Chip>
                          ) : isConfirmableDerived ? (
                            isDerivedConfirmed ? (
                              <Chip color="lime" variant="caption">
                                {copy.derivedConfirmedChip}
                              </Chip>
                            ) : (
                              <Chip color="orange" variant="caption">
                                {copy.derivedPendingChip}
                              </Chip>
                            )
                          ) : auditOverride?.passed ? (
                            <Chip color="lime" variant="caption">
                              {copy.verifiedEditedChip}
                            </Chip>
                          ) : null}
                          <Chip color="blue" variant="caption">
                            {item.frameworkApplied}
                          </Chip>
                          {renderModeToggle(key, mode)}
                        </div>
                      </div>

                      {isStale ? (
                        <div className="flex items-start gap-1.5 rounded-xl border border-status-orange-text/25 bg-status-orange-background/40 px-2.5 py-2 text-caption-1-regular text-status-orange-text">
                          <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                          <span>{scopeConflict ? copy.scopeConflictHint : copy.staleCardHint}</span>
                        </div>
                      ) : hasHardRisk ? (
                        <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-status-rose-text/25 bg-status-rose-background/40 px-2.5 py-2 text-caption-1-regular text-status-rose-text">
                          <div className="flex min-w-0 flex-1 items-start gap-1.5">
                            <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                            <div className="space-y-0.5">
                              <p>
                                {hasUnverifiedNums
                                  ? copy.unverifiedNumsPrefix(unverifiedNumbers)
                                  : riskWarnings.join('；')}
                              </p>
                              {hasUnverifiedNums && hasWarnings ? (
                                <p className="text-text-secondary">{riskWarnings.join('；')}</p>
                              ) : null}
                            </div>
                          </div>
                          {!isEditingThis ? (
                            <Button
                              variant="secondary"
                              size="xs"
                              leadingIcon={RiEdit2Line}
                              onClick={() => startEditing(key, effectiveText)}
                              className="shrink-0"
                            >
                              {copy.fixInlineCta}
                            </Button>
                          ) : null}
                        </div>
                      ) : isConfirmableDerived ? (
                        <div className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-status-orange-text/25 bg-status-orange-background/40 px-2.5 py-2 text-caption-1-regular text-status-orange-text">
                          <div className="flex min-w-0 flex-1 items-start gap-1.5">
                            <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                            <p>{riskWarnings.join('；')}</p>
                          </div>
                          {!isEditingThis ? (
                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                              {!isDerivedConfirmed ? (
                                <Button
                                  variant="secondary"
                                  size="xs"
                                  leadingIcon={RiCheckLine}
                                  onClick={() => confirmDerivedItem(key)}
                                >
                                  {copy.confirmDerivedCta}
                                </Button>
                              ) : null}
                              <Button
                                variant="ghost"
                                size="xs"
                                leadingIcon={RiEdit2Line}
                                onClick={() => startEditing(key, effectiveText)}
                              >
                                {copy.fixInlineCta}
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      ) : hasCustomEdit && !isEditingThis ? (
                        <div className="flex items-center justify-end">
                          <Button
                            variant="ghost"
                            size="xs"
                            leadingIcon={RiEdit2Line}
                            onClick={() => startEditing(key, effectiveText)}
                          >
                            {copy.fixInlineCta}
                          </Button>
                        </div>
                      ) : null}

                      {isEditingThis ? (
                        renderInlineEditor(key, item.originalText, hasCustomEdit)
                      ) : (
                        <div className="rounded-xl bg-background-primary-default p-3 text-body-2-regular leading-relaxed">
                          {mode === 'preview' ? (
                            <p className="text-text-primary">{effectiveText}</p>
                          ) : (
                            <div>{renderReadableDiffTokens(diffTokens)}</div>
                          )}
                        </div>
                      )}

                      <p className="text-caption-1-regular text-text-secondary">
                        {copy.rationalePrefix}
                        {item.rationale}
                      </p>
                    </div>
                  );
                },
              )}
            </div>
          </div>
          <ScrollFade
            progress={listScrollFade.progress}
            surfaceClassName="from-background-full"
          />
        </div>
      </ModalBody>

      <ModalFooter>
        <Button variant="secondary" onClick={onClose}>
          {copy.discardAll}
        </Button>
        <Button
          variant="primary"
          leadingIcon={RiCheckLine}
          disabled={selectedCount === 0}
          onClick={handleSubmitSelection}
        >
          {copy.adoptSelected(selectedCount)}
        </Button>
      </ModalFooter>
    </Modal>
  );
};
