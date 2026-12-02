import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  RiAlertLine,
  RiArrowDownLine,
  RiArrowDownSLine,
  RiArrowUpLine,
  RiArrowUpSLine,
  RiBarChart2Line,
  RiCheckLine,
  RiCheckboxCircleLine,
  RiCloseLine,
  RiDeleteBinLine,
  RiEdit2Line,
  RiErrorWarningLine,
  RiKey2Line,
  RiLoader4Line,
  RiMagicLine,
  RiRefreshLine,
  RiShieldCheckLine,
  RiShieldFlashLine,
  RiSparkling2Line,
  RiStopCircleLine,
} from '@remixicon/react';
import {
  createStableId,
  type BulletItem,
  type ResumeDocument,
  type ResumeLocale,
  type TargetProfile,
  type VerifiedFact,
} from '@/core/resumeSchema';
import { translateUi, useOptionalI18n, type UiLocale } from '@/core/i18n';
import type { ByokConfig } from '@/byok/byokClient';
import { ByokClientError } from '@/byok/byokClient';
import { METRIC_REGEX, type BulletDiagnosticItem } from '@/methodology/resumeAuditEngine';
import {
  METRIC_PLACEHOLDER_REGEX,
  resolveScopedVerifiedFacts,
  verifyEditedCandidate,
  type AiRiskWarning,
  type BulletRiskAuditResult,
  type FactTargetScope,
} from '@/methodology/aiRiskGuard';
import {
  computeReadableDiff,
  optimizeSingleBulletWithByok,
  type SingleBulletRewriteResult,
} from '@/methodology/resumeOptimizer';
import {
  CAMPUS_PROXY_PRESETS,
  QUANT_DIMENSION_META,
  QUANT_UNIT_OPTIONS,
  buildMultiStyleLocalRewrites,
  classifyBulletQuantDimension,
  computeQuantificationOptions,
  diagnoseBulletEvidenceSlots,
  type ComputedMetricOption,
  type EvidenceMicroCapsule,
  type LocalRewriteStyle,
  type MetricCalcMode,
  type MultiStyleLocalCandidate,
  type QuantDimension,
  type QuantMetricUnit,
} from '@/methodology/quantificationCoach';
import { Textarea } from '@/components/base/textarea/textarea';
import { Input } from '@/components/base/input/input';
import { NumberField } from '@/components/base/number-field/number-field';
import { Select, SelectItem } from '@/components/base/select/select';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { cx } from '@/utils/cx';

export interface BulletEditorRowProps {
  docId?: string;
  doc?: ResumeDocument;
  bullet: BulletItem;
  diagnostic?: BulletDiagnosticItem;
  contextTitle: string;
  techStack: string[];
  targetRole: string;
  targetJd: string;
  targetProfile: TargetProfile;
  missingJdKeywords: string[];
  recommendedFramework: 'XYZ' | 'STAR' | 'CAR';
  locale: ResumeLocale;
  uiLanguage?: UiLocale;
  byokConfig: ByokConfig;
  hasUsableByok?: boolean;
  verifiedFacts?: VerifiedFact[];
  factTargetRef?: string;
  targetScope?: FactTargetScope;
  isHighlighted?: boolean;
  onUpdateText: (nextText: string, tag?: BulletItem['methodologyTag']) => void;
  onAdoptRewrite?: (
    nextText: string,
    tag?: BulletItem['methodologyTag'],
    verifiedFact?: { targetRef: string; factText: string; question?: string }
  ) => void;
  onAppendVerifiedFact?: (fact: { targetRef: string; factText: string; question?: string }) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onDelete: () => void;
  onOpenByokModal: () => void;
}

interface ProposalSourceSnapshot {
  docId?: string;
  bulletId: string;
  factTargetRef?: string;
  sourceTextSnapshot: string;
  factAnswersSnapshot: string[];
}

interface TrackedByokProposal {
  result: SingleBulletRewriteResult;
  snapshot: ProposalSourceSnapshot;
  staleOnArrival: boolean;
}

interface LocalMultiStyleProposal {
  candidates: MultiStyleLocalCandidate[];
  activeStyle: LocalRewriteStyle;
  sourceText: string;
  sourceTextSnapshot: string;
  factAnswersSnapshot: string[];
  docId?: string;
  bulletId: string;
  factTargetRef?: string;
  framework: 'XYZ' | 'STAR' | 'CAR';
}

const ADOPTED_FLASH_MS = 640;

const EXTRA_PLACEHOLDER_REGEX =
  /(?:[\[［【]\s*(?:请补充|待补充|请填写|待填写|请确认|待确认)[^\]］】]*[\]］】]|[(（]\s*(?:请补充|待补充|请填写|待填写|请确认|待确认)[^)）]*[)）])/g;

const KNOWN_CAPSULE_PROMPT_PREFIXES = [
  '用户与业务规模：',
  '业务与流量规模：',
  '覆盖系统范围：',
  '场景核心约束：',
  '业务推进机制：',
  '核心技术方案：',
  '关键工程机制：',
  '个人核心动作：',
  '核心业务结果：',
  '性能耗时变化：',
  '质量稳定结果：',
  '效率或成本收益：',
  'Business & user scale:',
  'System & traffic scale:',
  'Coverage scope:',
  'Core constraint:',
  'Workflow mechanism:',
  'Technical approach:',
  'Engineering mechanism:',
  'Personal contribution:',
  'Business outcome:',
  'Latency or cycle change:',
  'Quality & stability outcome:',
  'Efficiency or cost impact:',
] as const;

function normalizeSnapshotText(text: string): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

function findRemainingPlaceholders(text: string): string[] {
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

function sanitizeSlotFactInput(
  rawDraft: string,
  dynamicCapsulePrefixes: readonly string[],
  joinSeparator: string
): string | null {
  const trimmedRaw = (rawDraft || '').trim();
  if (!trimmedRaw) return null;
  if (findRemainingPlaceholders(trimmedRaw).length > 0) return null;

  const allPrefixes = Array.from(
    new Set([...KNOWN_CAPSULE_PROMPT_PREFIXES, ...dynamicCapsulePrefixes].map((p) => p.trim()).filter(Boolean))
  );

  const segments = trimmedRaw.split(/[；;]+/);
  const validSegments: string[] = [];

  for (const seg of segments) {
    const cleanSeg = seg.trim();
    if (!cleanSeg) continue;
    let rest = cleanSeg;
    let stripped = true;
    while (stripped && rest) {
      stripped = false;
      for (const prefix of allPrefixes) {
        if (rest.toLowerCase().startsWith(prefix.toLowerCase())) {
          rest = rest.slice(prefix.length).replace(/^[，,\s]+/, '').trim();
          stripped = true;
        }
      }
    }
    if (
      rest.length > 0 &&
      /[\p{L}\p{N}]/u.test(rest) &&
      !/^[^：:\r\n]{1,28}[：:]\s*$/.test(rest) &&
      findRemainingPlaceholders(rest).length === 0
    ) {
      validSegments.push(cleanSeg);
    }
  }

  if (validSegments.length === 0) return null;
  return validSegments.join(joinSeparator).trim();
}

function resolveAuthoritativeFactAnswers(params: {
  facts: VerifiedFact[];
  scope: FactTargetScope;
  doc?: ResumeDocument;
  strictScopeOnly: boolean;
}): string[] {
  const { facts, scope, doc, strictScopeOnly } = params;
  if (facts.length === 0) return [];
  const scoped = resolveScopedVerifiedFacts(facts, scope, doc);
  if (strictScopeOnly) {
    return scoped;
  }
  const targetRefLess = facts
    .filter((f) => !(f.targetRef && f.targetRef.trim()))
    .map((f) => (f.answer || '').trim())
    .filter(Boolean);
  return Array.from(new Set([...scoped, ...targetRefLess]));
}

function deduplicateRiskWarnings(messages: string[]): string[] {
  const cleaned = Array.from(new Set(messages.map((m) => m.trim()).filter(Boolean)));
  return cleaned.filter(
    (msg, idx) =>
      !cleaned.some(
        (other, otherIdx) =>
          otherIdx !== idx && other.length > msg.length && other.includes(msg)
      )
  );
}

function formatByokErrorForToast(
  err: ByokClientError,
  locale: UiLocale,
  translate: (key: string) => string,
  fallbackKey: string
): { message: string; description?: string } {
  if (locale !== 'en-US') {
    return {
      message: err.message,
      description: err.actionableFix || undefined,
    };
  }
  const msgKey = `byok.modal.error.${err.code}`;
  const hintKey = `${msgKey}.hint`;
  const translatedMsg = translate(msgKey);
  const translatedHint = translate(hintKey);
  const upstream = err.details?.upstreamMessage?.trim();
  const safeUpstream = upstream && !/[\u4e00-\u9fff]/.test(upstream) ? upstream : undefined;
  return {
    message: translatedMsg !== msgKey ? translatedMsg : translate(fallbackKey),
    description: translatedHint !== hintKey ? translatedHint : safeUpstream,
  };
}

function formatStructuredRiskWarning(warning: AiRiskWarning, isEn: boolean): string {
  if (!isEn) return warning.message;
  const claim = warning.claim;
  switch (warning.code) {
    case 'UNFILLED_PLACEHOLDER':
      return `Unfilled placeholder "${claim}" remains — remove or replace with verified data.`;
    case 'UNVERIFIED_NUMBER':
      if (warning.message.includes('统计口径') || warning.message.includes('比较边界')) {
        return `AI rewrite altered the statistical qualifier or comparison boundary of "${claim}" (e.g. P99/P95/avg or </≤/>/≥). Verify before applying.`;
      }
      return `AI rewrite added an unverified numeric claim "${claim}" not grounded in the original bullet or verified facts.`;
    case 'DERIVED_RATIO': {
      const pairMatch = warning.message.match(/^由原文\s+(.+?)\s+与\s+(.+?)\s+推导/);
      if (pairMatch) {
        return `Derived "${claim}" from ${pairMatch[1]} and ${pairMatch[2]} (not stated verbatim in original text). Confirm accuracy before applying.`;
      }
      return `Derived ratio/multiplier "${claim}" is not stated verbatim in the original bullet. Confirm accuracy before applying.`;
    }
    case 'OWNERSHIP_ESCALATION':
      return `Rewrite introduced unsupported ownership phrasing "${claim}". Keep your actual contribution and collaboration scope accurate.`;
    case 'METRIC_OBJECT_SWAPPED':
      return `Metric "${claim}" may have drifted across business objects. Verify each figure stays attached to its original target.`;
    case 'UNVERIFIED_SKILL_ADDED':
      return `AI rewrite inserted target-JD skill "${claim}" without evidence in this bullet, tech stack, or verified facts.`;
  }
}

function localizeRiskWarningText(raw: string, isEn: boolean): string {
  if (!isEn || !/[\u4e00-\u9fff]/.test(raw)) return raw;
  const phMatch = raw.match(/未填写的占位「([^」]+)」/);
  if (phMatch) {
    return `Unfilled placeholder "${phMatch[1]}" remains — remove or replace with verified data.`;
  }
  const numMatch = raw.match(/未出现的数字声明「([^」]+)」/);
  if (numMatch) {
    return `AI rewrite added an unverified numeric claim "${numMatch[1]}" not grounded in the original bullet or verified facts.`;
  }
  const statMatch = raw.match(/改变了数字「([^」]+)」的统计口径/);
  if (statMatch) {
    return `AI rewrite altered the statistical qualifier or comparison boundary of "${statMatch[1]}". Verify before applying.`;
  }
  const derivedMatch = raw.match(/^由原文\s+(.+?)\s+与\s+(.+?)\s+推导/);
  if (derivedMatch) {
    return `Derived figure from ${derivedMatch[1]} and ${derivedMatch[2]} (not stated verbatim in original text). Confirm accuracy before applying.`;
  }
  const ownerMatch = raw.match(/(?:未支撑的职责表述|非主导事项调整为)「([^」]+)」/);
  if (ownerMatch) {
    return `Rewrite introduced unsupported ownership phrasing "${ownerMatch[1]}". Keep your actual contribution scope accurate.`;
  }
  const swapMatch = raw.match(/将数值「([^」]+)」与其他指标/);
  if (swapMatch) {
    return `Metric "${swapMatch[1]}" may have drifted across business objects. Verify each figure matches its original target.`;
  }
  const skillMatch = raw.match(/专有工具\/硬技能词「([^」]+)」/);
  if (skillMatch) {
    return `AI rewrite inserted target-JD skill "${skillMatch[1]}" without evidence in this bullet, tech stack, or verified facts.`;
  }
  return 'Risk Guard flagged an unverified figure or ownership shift in this rewrite. Verify accuracy before applying.';
}

function evaluateCandidateWithRiskGuard(
  originalText: string,
  candidateText: string,
  verifiedFactAnswers: string[],
  isEn = false
): {
  audit: BulletRiskAuditResult;
  remainingPlaceholders: string[];
  warnings: string[];
  unverifiedNumbers: string[];
} {
  const audit = verifyEditedCandidate(originalText, candidateText, verifiedFactAnswers);
  const remainingPlaceholders = findRemainingPlaceholders(candidateText);
  const warningMessages = new Set<string>(
    audit.warnings.map((w) => formatStructuredRiskWarning(w, isEn))
  );
  const coveredClaims = new Set<string>(
    audit.warnings.filter((w) => w.code === 'UNFILLED_PLACEHOLDER').map((w) => w.claim)
  );
  for (const ph of remainingPlaceholders) {
    if (!coveredClaims.has(ph)) {
      warningMessages.add(
        isEn
          ? `Unfilled placeholder "${ph}" remains — remove or replace with verified data.`
          : `正文仍有未填写的占位「${ph}」，请删除或替换为已核实的数据。`
      );
    }
  }
  return {
    audit:
      remainingPlaceholders.length > 0 && audit.passed
        ? {
            ...audit,
            passed: false,
            hasHardRisk: true,
            defaultChecked: false,
          }
        : audit,
    remainingPlaceholders,
    warnings: Array.from(warningMessages),
    unverifiedNumbers: audit.unverifiedNumbers,
  };
}

const QUANT_DIMENSIONS: ReadonlyArray<QuantDimension> = [
  'efficiency',
  'scale',
  'quality',
  'cost',
];

function parseNumericDraftFromInput(raw: string): number | null | undefined {
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function formatCharDeltaBadge(delta: number, isEn: boolean): string {
  if (delta === 0) return isEn ? '0' : '字数不变';
  const sign = delta > 0 ? '+' : '';
  return isEn ? `${sign}${delta} chars` : `${sign}${delta} 字`;
}

function resolveBulletTargetScope(params: {
  bulletId: string;
  targetScope?: FactTargetScope;
  factTargetRef?: string;
  diagnosticSection?: BulletDiagnosticItem['section'];
}): FactTargetScope {
  if (params.targetScope) {
    return params.targetScope;
  }
  const rawRef = (params.factTargetRef || '').trim();
  if (rawRef) {
    const parts = rawRef
      .split(':')
      .map((p) => p.trim())
      .filter(Boolean);
    const normalizeSec = (token: string): FactTargetScope['section'] =>
      token === 'projects' || token === 'project'
        ? 'projects'
        : token === 'basics'
          ? 'basics'
          : 'experience';

    if (parts.length >= 3) {
      return {
        section: normalizeSec(parts[0]),
        itemId: parts[1],
        bulletId: parts[2] || params.bulletId,
      };
    }
    if (parts.length === 2) {
      return {
        section: normalizeSec(parts[0]),
        itemId: parts[1] !== params.bulletId ? parts[1] : undefined,
        bulletId: params.bulletId,
      };
    }
    if (parts.length === 1 && parts[0] !== 'basics') {
      return {
        section: params.diagnosticSection === 'projects' ? 'projects' : 'experience',
        bulletId: parts[0] || params.bulletId,
      };
    }
  }
  return {
    section: params.diagnosticSection === 'projects' ? 'projects' : 'experience',
    bulletId: params.bulletId,
  };
}

export const BulletEditorRow: React.FC<BulletEditorRowProps> = memo(
  ({
    docId,
    doc,
    bullet,
    diagnostic,
    contextTitle,
    techStack,
    targetRole,
    targetJd,
    targetProfile,
    missingJdKeywords,
    recommendedFramework,
    locale,
    uiLanguage,
    byokConfig,
    hasUsableByok,
    verifiedFacts,
    factTargetRef,
    targetScope,
    isHighlighted,
    onUpdateText,
    onAdoptRewrite,
    onAppendVerifiedFact,
    onMoveUp,
    onMoveDown,
    onDelete,
    onOpenByokModal,
  }) => {
    const i18n = useOptionalI18n();
    const resolvedUiLocale: UiLocale = (uiLanguage ?? i18n?.locale) === 'en-US' ? 'en-US' : 'zh-CN';
    const isEnUi = resolvedUiLocale === 'en-US';
    const translateByKey = (key: string): string =>
      i18n && uiLanguage === undefined ? i18n.t(key) : translateUi(resolvedUiLocale, key);
    const [framework, setFramework] = useState<'XYZ' | 'STAR' | 'CAR'>(
      bullet.methodologyTag && bullet.methodologyTag !== 'RAW'
        ? bullet.methodologyTag
        : recommendedFramework
    );
    const [loading, setLoading] = useState(false);
    const [errorState, setErrorState] = useState<{ message: string; fix?: string } | null>(null);
    const [trackedProposal, setTrackedProposal] = useState<TrackedByokProposal | null>(null);
    const [isEditingProposal, setIsEditingProposal] = useState(false);
    const [proposalDraftText, setProposalDraftText] = useState('');
    const [editedProposalText, setEditedProposalText] = useState<string | undefined>(undefined);
    const [riskConfirmed, setRiskConfirmed] = useState(false);
    const [localProposal, setLocalProposal] = useState<LocalMultiStyleProposal | null>(null);
    const [adoptedFlash, setAdoptedFlash] = useState(false);
    const [issuesExpanded, setIssuesExpanded] = useState(false);

    // Inline 4-dimension quantification coach micro-drawer + 2-stage evidence slot state
    const [quantDrawerOpen, setQuantDrawerOpen] = useState(false);
    const [slotFactDraft, setSlotFactDraft] = useState('');
    const [slotFactPlaceholder, setSlotFactPlaceholder] = useState('');
    const [withdrawnFactBlocked, setWithdrawnFactBlocked] = useState(false);
    const slotFactInputRef = useRef<HTMLInputElement | null>(null);
    const [quantDimension, setQuantDimension] = useState<QuantDimension>('efficiency');
    const [quantMode, setQuantMode] = useState<MetricCalcMode>('before-after');
    const [quantMetricLabel, setQuantMetricLabel] = useState('');
    const [quantUnit, setQuantUnit] = useState<QuantMetricUnit>('分钟');
    const [quantBeforeCommitted, setQuantBeforeCommitted] = useState<number | undefined>(undefined);
    const [quantBeforeDraft, setQuantBeforeDraft] = useState<number | null | undefined>(undefined);
    const [quantAfterCommitted, setQuantAfterCommitted] = useState<number | undefined>(undefined);
    const [quantAfterDraft, setQuantAfterDraft] = useState<number | null | undefined>(undefined);
    const [quantSingleCommitted, setQuantSingleCommitted] = useState<number | undefined>(undefined);
    const [quantSingleDraft, setQuantSingleDraft] = useState<number | null | undefined>(undefined);
    const [quantConfidentialMask, setQuantConfidentialMask] = useState(false);
    const [selectedQuantOptionId, setSelectedQuantOptionId] = useState<
      ComputedMetricOption['id'] | null
    >(null);
    const [quantFieldResetKey, setQuantFieldResetKey] = useState(0);

    const resolvedTargetScope = useMemo(
      () =>
        resolveBulletTargetScope({
          bulletId: bullet.id,
          targetScope,
          factTargetRef,
          diagnosticSection: diagnostic?.section,
        }),
      [bullet.id, targetScope, factTargetRef, diagnostic?.section]
    );

    const authoritativeVerifiedFacts = useMemo(
      () => (doc ? (doc.verifiedFacts ?? []) : (verifiedFacts ?? [])),
      [doc, verifiedFacts]
    );

    const abortControllerRef = useRef<AbortController | null>(null);
    const flashTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const latestBulletTextRef = useRef(bullet.text);
    latestBulletTextRef.current = bullet.text;
    const latestBulletIdRef = useRef(bullet.id);
    latestBulletIdRef.current = bullet.id;
    const latestDocIdRef = useRef(docId ?? doc?.id);
    latestDocIdRef.current = docId ?? doc?.id;
    const latestDocRef = useRef(doc);
    latestDocRef.current = doc;
    const latestFactTargetRef = useRef(factTargetRef);
    latestFactTargetRef.current = factTargetRef;
    const latestTargetScopeRef = useRef(resolvedTargetScope);
    latestTargetScopeRef.current = resolvedTargetScope;
    const latestAuthoritativeFactsRef = useRef(authoritativeVerifiedFacts);
    latestAuthoritativeFactsRef.current = authoritativeVerifiedFacts;

    // Abort any in-flight request & clear state when switching bullet/document identity or unmounting
    useEffect(() => {
      setTrackedProposal(null);
      setIsEditingProposal(false);
      setProposalDraftText('');
      setEditedProposalText(undefined);
      setRiskConfirmed(false);
      setLocalProposal(null);
      setErrorState(null);
      setAdoptedFlash(false);
      setIssuesExpanded(false);
      setQuantDrawerOpen(false);
      setSlotFactDraft('');
      setSlotFactPlaceholder('');
      setWithdrawnFactBlocked(false);
      setQuantBeforeCommitted(undefined);
      setQuantBeforeDraft(undefined);
      setQuantAfterCommitted(undefined);
      setQuantAfterDraft(undefined);
      setQuantSingleCommitted(undefined);
      setQuantSingleDraft(undefined);
      setSelectedQuantOptionId(null);
      return () => {
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
        if (flashTimerRef.current !== undefined) {
          clearTimeout(flashTimerRef.current);
          flashTimerRef.current = undefined;
        }
      };
    }, [bullet.id, docId, factTargetRef]);

    useEffect(() => {
      setRiskConfirmed(false);
      setWithdrawnFactBlocked(false);
    }, [authoritativeVerifiedFacts]);

    // Sync framework preference without wiping an open rewrite reference diff during manual character edits
    useEffect(() => {
      setFramework(
        bullet.methodologyTag && bullet.methodologyTag !== 'RAW'
          ? bullet.methodologyTag
          : recommendedFramework
      );
    }, [bullet.id, bullet.methodologyTag, recommendedFramework]);

    const score = diagnostic?.score ?? 80;
    const issues = diagnostic?.issues || [];
    const isOfflinePrimary = hasUsableByok === false;
    const isEnLocale = locale === 'en-US';
    const isCampusStage =
      targetProfile.careerStage === 'campus-intern' || targetProfile.careerStage === 'campus-grad';
    const defaultConfidentialMask =
      targetProfile.careerStage === 'employed-passive' ||
      targetProfile.strategyFocus.includes('confidential-mask');
    const hasMetricPlaceholder =
      bullet.text.includes('[待补充') || bullet.text.includes('[Metric:');
    const needsQuantification =
      hasMetricPlaceholder ||
      (diagnostic !== undefined ? !diagnostic.hasMetric : !METRIC_REGEX.test(bullet.text));

    const recommendedQuantDim = useMemo(
      () => classifyBulletQuantDimension(bullet.text, targetProfile.roleCategory),
      [bullet.text, targetProfile.roleCategory]
    );

    const slotDiagnosis = useMemo(
      () =>
        diagnoseBulletEvidenceSlots(
          bullet.text,
          targetProfile.roleCategory,
          isEnUi || isEnLocale ? 'en-US' : 'zh-CN'
        ),
      [bullet.text, targetProfile.roleCategory, isEnUi, isEnLocale]
    );

    const activeCapsulePrefixes = useMemo(
      () =>
        slotDiagnosis.slotList.flatMap((s) => s.capsules.map((c) => c.promptPrefix)),
      [slotDiagnosis]
    );

    const validatedSlotFact = useMemo(
      () =>
        sanitizeSlotFactInput(
          slotFactDraft,
          activeCapsulePrefixes,
          isEnUi || isEnLocale ? '; ' : '；'
        ),
      [slotFactDraft, activeCapsulePrefixes, isEnUi, isEnLocale]
    );

    const effectiveFactTargetRef = useMemo(() => {
      if (factTargetRef && factTargetRef.trim()) return factTargetRef.trim();
      if (resolvedTargetScope.itemId) {
        return `${resolvedTargetScope.section}:${resolvedTargetScope.itemId}:${bullet.id}`;
      }
      return `${resolvedTargetScope.section}:${bullet.id}`;
    }, [factTargetRef, resolvedTargetScope, bullet.id]);

    const effectiveBefore =
      quantBeforeDraft === null ? undefined : (quantBeforeDraft ?? quantBeforeCommitted);
    const effectiveAfter =
      quantAfterDraft === null ? undefined : (quantAfterDraft ?? quantAfterCommitted);
    const effectiveSingle =
      quantSingleDraft === null ? undefined : (quantSingleDraft ?? quantSingleCommitted);

    const quantOptions = useMemo(
      () =>
        quantDrawerOpen
          ? computeQuantificationOptions(bullet.text, {
              dimension: quantDimension,
              mode: quantMode,
              metricLabel: quantMetricLabel,
              beforeValue: effectiveBefore,
              afterValue: effectiveAfter,
              singleValue: effectiveSingle,
              unit: quantUnit,
              confidentialMask: quantConfidentialMask,
              locale,
            })
          : [],
      [
        quantDrawerOpen,
        bullet.text,
        quantDimension,
        quantMode,
        quantMetricLabel,
        effectiveBefore,
        effectiveAfter,
        effectiveSingle,
        quantUnit,
        quantConfidentialMask,
        locale,
      ]
    );

    const selectedQuantOption =
      quantOptions.find((opt) => opt.id === selectedQuantOptionId) ?? quantOptions[0] ?? null;

    // Deduplicate diagnostic messages so missing-metric warnings never repeat twice
    const dedupedDiagnostics: Array<{ tag: string; detail: string; tone: 'orange' | 'cyan' }> = [];
    let metricIssueAlreadyListed = false;
    if (hasMetricPlaceholder) {
      metricIssueAlreadyListed = true;
      dedupedDiagnostics.push({
        tag: isEnUi ? 'Unfilled metric slot' : '含待填指标占位',
        detail: isEnUi
          ? 'Contains a metric placeholder · Replace with verified figures before applying'
          : '含待填指标占位 · 建议替换为真实业务数据，绝不虚构',
        tone: 'cyan',
      });
    }
    for (const iss of issues) {
      const issDetail =
        isEnUi && /[\u4e00-\u9fff]/.test(iss)
          ? iss.includes('缺少可验证成果指标')
            ? 'Missing verifiable outcome metrics (add latency, scale, or conversion baseline).'
            : iss.includes('被动职责词') || iss.includes('被动弱动词')
              ? `Opens with passive phrasing${diagnostic?.weakVerbMatched ? ` "${diagnostic.weakVerbMatched}"` : ''}; replace with concrete execution verbs.`
              : iss.includes('缺少高力度行动动词')
                ? 'Missing a crisp action verb to clarify your contribution.'
                : iss.includes('主观模糊词')
                  ? 'Contains vague qualifiers; replace with verifiable baseline numbers.'
                  : iss.includes('信息密度偏低')
                    ? 'Low information density; include both technical mechanism and measurable impact.'
                    : iss.includes('单条偏长')
                      ? 'Overly dense single bullet; consider splitting into two focused bullets.'
                      : 'Needs stronger evidence specificity and verifiable outcome framing.'
          : iss;

      if (iss.includes('缺少可验证成果指标') || iss.includes('Missing verifiable outcome')) {
        if (metricIssueAlreadyListed) continue;
        metricIssueAlreadyListed = true;
        dedupedDiagnostics.push({
          tag: isEnUi ? 'Missing metric' : '缺量化指标',
          detail: issDetail,
          tone: 'orange',
        });
      } else if (
        (iss.includes('被动职责词') || iss.includes('被动弱动词') || iss.includes('Opens with passive phrasing')) &&
        diagnostic?.weakVerbMatched
      ) {
        dedupedDiagnostics.push({
          tag: isEnUi ? `Weak verb "${diagnostic.weakVerbMatched}"` : `弱动词「${diagnostic.weakVerbMatched}」`,
          detail: issDetail,
          tone: 'orange',
        });
      } else if (iss.includes('缺少高力度行动动词') || iss.includes('Missing a crisp action verb')) {
        dedupedDiagnostics.push({
          tag: isEnUi ? 'Missing strong verb' : '缺强行动动词',
          detail: issDetail,
          tone: 'orange',
        });
      } else if (iss.includes('主观模糊词') || iss.includes('Contains vague qualifiers')) {
        dedupedDiagnostics.push({
          tag: isEnUi ? 'Vague wording' : '含模糊词',
          detail: issDetail,
          tone: 'orange',
        });
      } else if (iss.includes('信息密度偏低') || iss.includes('Low information density')) {
        dedupedDiagnostics.push({
          tag: isEnUi ? 'Low density' : '信息密度偏低',
          detail: issDetail,
          tone: 'orange',
        });
      } else if (iss.includes('单条偏长') || iss.includes('Overly dense single bullet')) {
        dedupedDiagnostics.push({
          tag: isEnUi ? 'Bullet too long' : '单条偏长',
          detail: issDetail,
          tone: 'orange',
        });
      } else {
        dedupedDiagnostics.push({
          tag: issDetail.length > (isEnUi ? 22 : 14) ? `${issDetail.slice(0, isEnUi ? 22 : 14)}…` : issDetail,
          detail: issDetail,
          tone: 'orange',
        });
      }
    }
    if (!metricIssueAlreadyListed && diagnostic !== undefined && !diagnostic.hasMetric) {
      dedupedDiagnostics.push({
        tag: isEnUi ? 'Missing metric' : '缺量化指标',
        detail: isEnUi
          ? 'Missing verifiable metrics · Add % lift, latency delta, or scale'
          : '缺量化指标 · 可补充提升 % / 耗时 / 规模',
        tone: 'cyan',
      });
    }

    const triggerAdoptFlash = () => {
      setAdoptedFlash(true);
      if (flashTimerRef.current !== undefined) {
        clearTimeout(flashTimerRef.current);
      }
      flashTimerRef.current = setTimeout(() => {
        setAdoptedFlash(false);
        flashTimerRef.current = undefined;
      }, ADOPTED_FLASH_MS);
    };

    const resetQuantNumericFields = () => {
      setQuantBeforeCommitted(undefined);
      setQuantBeforeDraft(undefined);
      setQuantAfterCommitted(undefined);
      setQuantAfterDraft(undefined);
      setQuantSingleCommitted(undefined);
      setQuantSingleDraft(undefined);
      setSelectedQuantOptionId(null);
      setQuantFieldResetKey((k) => k + 1);
    };

    const openQuantDrawer = () => {
      const dim = classifyBulletQuantDimension(bullet.text, targetProfile.roleCategory);
      const meta = QUANT_DIMENSION_META[dim];
      setQuantDimension(dim);
      setQuantMode(meta.defaultMode);
      setQuantUnit(meta.defaultUnit);
      setQuantMetricLabel('');
      setQuantConfidentialMask(defaultConfidentialMask);
      resetQuantNumericFields();
      setQuantDrawerOpen(true);
    };

    const toggleQuantDrawer = () => {
      if (quantDrawerOpen) {
        setQuantDrawerOpen(false);
      } else {
        openQuantDrawer();
      }
    };

    const handleSelectQuantDimension = (nextDim: QuantDimension) => {
      setQuantDimension(nextDim);
      const hasAnyValue =
        effectiveBefore !== undefined ||
        effectiveAfter !== undefined ||
        effectiveSingle !== undefined;
      if (!hasAnyValue) {
        const meta = QUANT_DIMENSION_META[nextDim];
        setQuantMode(meta.defaultMode);
        setQuantUnit(meta.defaultUnit);
      }
      setSelectedQuantOptionId(null);
    };

    const handleSelectEvidenceCapsule = (capsule: EvidenceMicroCapsule) => {
      const sep = isEnUi || isEnLocale ? '; ' : '；';
      setSlotFactPlaceholder(capsule.placeholder);
      setSlotFactDraft((prev) => {
        const trimmed = prev.trim();
        if (!trimmed) return capsule.promptPrefix;
        if (trimmed.includes(capsule.promptPrefix.trim())) return prev;
        return `${trimmed.replace(/[；;，,\s]+$/, '')}${sep}${capsule.promptPrefix}`;
      });
      if (
        capsule.suggestedDimension &&
        effectiveBefore === undefined &&
        effectiveAfter === undefined &&
        effectiveSingle === undefined
      ) {
        setQuantDimension(capsule.suggestedDimension);
        if (capsule.suggestedMode) {
          setQuantMode(capsule.suggestedMode);
        }
      }
      queueMicrotask(() => {
        slotFactInputRef.current?.focus();
      });
    };

    const handleSynthesizeSlotRewrite = () => {
      const cleanFact = sanitizeSlotFactInput(
        slotFactDraft,
        activeCapsulePrefixes,
        isEnUi || isEnLocale ? '; ' : '；'
      );
      if (!cleanFact) return;
      const questionLabel = isEnUi
        ? `STAR/XYZ Evidence Slot (${slotDiagnosis.missingSlots.join(', ') || 'verified'})`
        : `STAR/XYZ 证据槽位补全（${slotDiagnosis.missingSlots.join(' / ') || '已核实'}）`;
      const factEntry: VerifiedFact = {
        id: createStableId('fact'),
        question: questionLabel,
        answer: cleanFact,
        targetRef: effectiveFactTargetRef,
        createdAt: new Date().toISOString(),
      };
      // Transiently include the newly entered fact ONLY for this immediate synthesis pass;
      // subsequent verification strictly reads authoritative `doc.verifiedFacts`.
      const synthesisFacts = [...latestAuthoritativeFactsRef.current, factEntry];
      onAppendVerifiedFact?.({
        targetRef: effectiveFactTargetRef,
        factText: cleanFact,
        question: questionLabel,
      });

      setErrorState(null);
      setWithdrawnFactBlocked(false);
      clearByokProposalState();
      const currentText = latestBulletTextRef.current;
      const candidates = buildMultiStyleLocalRewrites({
        bulletText: currentText,
        targetProfile,
        techStack,
        verifiedFacts: synthesisFacts,
        bulletId: bullet.id,
        targetScope: resolvedTargetScope,
        doc,
        locale,
      });
      setSlotFactDraft('');
      if (candidates.length > 0) {
        const preferredStyle: LocalRewriteStyle =
          framework === 'CAR' || framework === 'STAR' ? 'method-car' : 'impact-xyz';
        const initialStyle =
          candidates.find((c) => c.style === preferredStyle)?.style ?? candidates[0].style;
        const factAnswersAtSynthesis = resolveAuthoritativeFactAnswers({
          facts: synthesisFacts,
          scope: resolvedTargetScope,
          doc,
          strictScopeOnly: true,
        });
        setLocalProposal({
          candidates,
          activeStyle: initialStyle,
          sourceText: currentText,
          sourceTextSnapshot: normalizeSnapshotText(currentText),
          factAnswersSnapshot: factAnswersAtSynthesis,
          docId: latestDocIdRef.current,
          bulletId: bullet.id,
          factTargetRef: latestFactTargetRef.current,
          framework,
        });
      }
    };

    const handleAdoptQuantOption = () => {
      if (!selectedQuantOption) return;
      const meta = QUANT_DIMENSION_META[quantDimension];
      const cleanLabel =
        quantMetricLabel.trim() || (isEnUi ? meta.defaultMetricLabelEn : meta.defaultMetricLabel);
      const verifiedFact = {
        targetRef: factTargetRef || bullet.id,
        factText: selectedQuantOption.verifiedFactText,
        question: isEnUi
          ? `4D Metric Coach (${meta.labelEn} · ${cleanLabel})`
          : `4 维量化挖掘（${meta.label} · ${cleanLabel}）`,
      };
      if (onAdoptRewrite) {
        onAdoptRewrite(selectedQuantOption.fusedBulletText, framework, verifiedFact);
      } else {
        onUpdateText(selectedQuantOption.fusedBulletText, framework);
        onAppendVerifiedFact?.(verifiedFact);
      }
      setQuantDrawerOpen(false);
      resetQuantNumericFields();
      triggerAdoptFlash();
    };

    const cancelByokOptimize = () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setLoading(false);
    };

    const clearByokProposalState = () => {
      setTrackedProposal(null);
      setIsEditingProposal(false);
      setProposalDraftText('');
      setEditedProposalText(undefined);
      setRiskConfirmed(false);
    };

    const runByokOptimize = async (bypassCache = false) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const currentFacts = latestAuthoritativeFactsRef.current;
      const currentScope = latestTargetScopeRef.current;
      const currentDoc = latestDocRef.current;
      const factAnswersAtRequest = resolveAuthoritativeFactAnswers({
        facts: currentFacts,
        scope: currentScope,
        doc: currentDoc,
        strictScopeOnly: Boolean(targetScope || latestFactTargetRef.current),
      });

      const requestSnapshot: ProposalSourceSnapshot = {
        docId: latestDocIdRef.current,
        bulletId: latestBulletIdRef.current,
        factTargetRef: latestFactTargetRef.current,
        sourceTextSnapshot: normalizeSnapshotText(latestBulletTextRef.current),
        factAnswersSnapshot: factAnswersAtRequest,
      };

      setLoading(true);
      setErrorState(null);
      setWithdrawnFactBlocked(false);
      setLocalProposal(null);
      setIsEditingProposal(false);
      setProposalDraftText('');
      setEditedProposalText(undefined);
      setRiskConfirmed(false);
      try {
        const res = await optimizeSingleBulletWithByok({
          config: byokConfig,
          bulletText: latestBulletTextRef.current,
          contextTitle,
          techStack,
          targetRole,
          targetJd,
          framework,
          locale,
          targetProfile,
          diagnosticIssues: issues,
          missingJdKeywords,
          verifiedFacts: currentFacts,
          targetScope: currentScope,
          doc: currentDoc,
          signal: controller.signal,
          bypassCache,
        });
        if (!controller.signal.aborted) {
          if (
            latestDocIdRef.current !== requestSnapshot.docId ||
            latestBulletIdRef.current !== requestSnapshot.bulletId ||
            latestFactTargetRef.current !== requestSnapshot.factTargetRef
          ) {
            return;
          }
          const staleOnArrival =
            normalizeSnapshotText(latestBulletTextRef.current) !==
            requestSnapshot.sourceTextSnapshot;
          setTrackedProposal({
            result: res,
            snapshot: requestSnapshot,
            staleOnArrival,
          });
        }
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        if (err instanceof ByokClientError) {
          const formatted = formatByokErrorForToast(
            err,
            resolvedUiLocale,
            translateByKey,
            'common.error'
          );
          setErrorState({ message: formatted.message, fix: formatted.description });
        } else {
          const rawErrMsg = err instanceof Error ? err.message.trim() : '';
          const safeMsg =
            rawErrMsg && (!isEnUi || !/[\u4e00-\u9fff]/.test(rawErrMsg))
              ? rawErrMsg
              : isEnUi
                ? 'Rewrite request failed. Check your model settings.'
                : '改写请求失败，请检查模型配置。';
          setErrorState({ message: safeMsg });
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
          setLoading(false);
        }
      }
    };

    const runLocalSuggestion = () => {
      setErrorState(null);
      setWithdrawnFactBlocked(false);
      clearByokProposalState();
      const currentText = latestBulletTextRef.current;
      const currentFacts = latestAuthoritativeFactsRef.current;
      const candidates = buildMultiStyleLocalRewrites({
        bulletText: currentText,
        targetProfile,
        techStack,
        verifiedFacts: currentFacts,
        bulletId: bullet.id,
        targetScope: resolvedTargetScope,
        doc,
        locale,
      });
      if (candidates.length === 0) {
        setLocalProposal(null);
        return;
      }
      const preferredStyle: LocalRewriteStyle =
        framework === 'CAR' || framework === 'STAR' ? 'method-car' : 'impact-xyz';
      const initialStyle =
        candidates.find((c) => c.style === preferredStyle)?.style ?? candidates[0].style;
      const factAnswersAtSynthesis = resolveAuthoritativeFactAnswers({
        facts: currentFacts,
        scope: resolvedTargetScope,
        doc,
        strictScopeOnly: Boolean(targetScope || factTargetRef),
      });
      setLocalProposal({
        candidates,
        activeStyle: initialStyle,
        sourceText: currentText,
        sourceTextSnapshot: normalizeSnapshotText(currentText),
        factAnswersSnapshot: factAnswersAtSynthesis,
        docId: latestDocIdRef.current,
        bulletId: bullet.id,
        factTargetRef: latestFactTargetRef.current,
        framework,
      });
    };

    const activeLocalCandidate = localProposal
      ? (localProposal.candidates.find((c) => c.style === localProposal.activeStyle) ??
        localProposal.candidates[0] ??
        null)
      : null;

    const currentNormalizedBullet = normalizeSnapshotText(bullet.text);

    const effectiveDocId = docId ?? doc?.id;

    const isLocalProposalStale = Boolean(
      localProposal &&
        (localProposal.docId !== effectiveDocId ||
          localProposal.bulletId !== bullet.id ||
          localProposal.factTargetRef !== factTargetRef ||
          localProposal.sourceTextSnapshot !== currentNormalizedBullet)
    );
    const localNeedsQuantBridge = Boolean(
      activeLocalCandidate &&
        !METRIC_REGEX.test(activeLocalCandidate.rewrittenText) &&
        !hasMetricPlaceholder
    );
    const localRemainingPlaceholders = useMemo(
      () =>
        activeLocalCandidate ? findRemainingPlaceholders(activeLocalCandidate.rewrittenText) : [],
      [activeLocalCandidate]
    );

    const proposal = trackedProposal?.result ?? null;
    const isProposalStale = Boolean(
      trackedProposal &&
        (trackedProposal.staleOnArrival ||
          trackedProposal.snapshot.docId !== effectiveDocId ||
          trackedProposal.snapshot.bulletId !== bullet.id ||
          trackedProposal.snapshot.factTargetRef !== factTargetRef ||
          trackedProposal.snapshot.sourceTextSnapshot !== currentNormalizedBullet)
    );

    const verifiedFactAnswers = useMemo(
      () =>
        resolveAuthoritativeFactAnswers({
          facts: authoritativeVerifiedFacts,
          scope: resolvedTargetScope,
          doc,
          strictScopeOnly: Boolean(targetScope || factTargetRef),
        }),
      [authoritativeVerifiedFacts, resolvedTargetScope, doc, targetScope, factTargetRef]
    );

    const liveLocalCandidateAudit = useMemo(() => {
      if (!localProposal || !activeLocalCandidate) return null;
      return verifyEditedCandidate(
        localProposal.sourceText,
        activeLocalCandidate.rewrittenText,
        verifiedFactAnswers,
        {
          techStack,
        }
      );
    }, [localProposal, activeLocalCandidate, verifiedFactAnswers, techStack]);

    const isLocalFactWithdrawn = Boolean(
      localProposal &&
        activeLocalCandidate &&
        ((activeLocalCandidate.riskClean && liveLocalCandidateAudit && !liveLocalCandidateAudit.passed) ||
          withdrawnFactBlocked)
    );
    const liveLocalRiskClean = Boolean(
      activeLocalCandidate?.riskClean && liveLocalCandidateAudit?.passed
    );

    const proposalBaselineText =
      proposal?.originalText || trackedProposal?.snapshot.sourceTextSnapshot || bullet.text;
    const effectiveProposalText = editedProposalText ?? proposal?.rewrittenText ?? '';

    const isByokFactWithdrawn = useMemo(() => {
      if (!trackedProposal || !proposal) return false;
      const snapshotFacts = trackedProposal.snapshot.factAnswersSnapshot;
      if (snapshotFacts.length === 0) return false;
      const auditAtSynthesis = verifyEditedCandidate(
        proposalBaselineText,
        effectiveProposalText,
        snapshotFacts,
        {
          techStack,
          targetJd,
          roleCategory: targetProfile.roleCategory,
        }
      );
      const auditNow = verifyEditedCandidate(
        proposalBaselineText,
        effectiveProposalText,
        verifiedFactAnswers,
        {
          techStack,
          targetJd,
          roleCategory: targetProfile.roleCategory,
        }
      );
      if (auditAtSynthesis.passed && !auditNow.passed) return true;
      return auditNow.unverifiedNumbers.length > auditAtSynthesis.unverifiedNumbers.length;
    }, [
      trackedProposal,
      proposal,
      proposalBaselineText,
      effectiveProposalText,
      verifiedFactAnswers,
      techStack,
      targetJd,
      targetProfile.roleCategory,
    ]);

    const effectiveProposalGuard = useMemo(() => {
      if (!proposal) {
        return {
          remainingPlaceholders: [] as string[],
          warnings: [] as string[],
          unverifiedNumbers: [] as string[],
          passed: true,
        };
      }
      const liveEval = evaluateCandidateWithRiskGuard(
        proposalBaselineText,
        effectiveProposalText,
        verifiedFactAnswers,
        isEnUi
      );
      if (editedProposalText !== undefined) {
        return {
          remainingPlaceholders: liveEval.remainingPlaceholders,
          warnings: liveEval.warnings,
          unverifiedNumbers: liveEval.unverifiedNumbers,
          passed:
            liveEval.audit.passed &&
            liveEval.remainingPlaceholders.length === 0 &&
            liveEval.warnings.length === 0,
        };
      }
      const localizedProposalWarnings = (proposal.riskWarnings ?? []).map((w) =>
        localizeRiskWarningText(w, isEnUi)
      );
      const mergedWarnings = deduplicateRiskWarnings([
        ...localizedProposalWarnings,
        ...liveEval.warnings,
      ]);
      const mergedUnverifiedNumbers = Array.from(
        new Set([...(proposal.unverifiedNumbers ?? []), ...liveEval.unverifiedNumbers])
      );
      if (
        proposal.defaultChecked === false &&
        mergedWarnings.length === 0 &&
        mergedUnverifiedNumbers.length === 0 &&
        liveEval.remainingPlaceholders.length === 0
      ) {
        mergedWarnings.push(
          isEnUi
            ? 'This rewrite did not pass the default Risk Guard check. Please verify accuracy before applying.'
            : '该改写未通过默认 Risk Guard 校验，请人工核实真实性后再采纳。'
        );
      }
      return {
        remainingPlaceholders: liveEval.remainingPlaceholders,
        warnings: mergedWarnings,
        unverifiedNumbers: mergedUnverifiedNumbers,
        passed:
          liveEval.remainingPlaceholders.length === 0 &&
          mergedWarnings.length === 0 &&
          mergedUnverifiedNumbers.length === 0,
      };
    }, [
      proposal,
      proposalBaselineText,
      effectiveProposalText,
      editedProposalText,
      verifiedFactAnswers,
      isEnUi,
    ]);

    const proposalDiffTokens = useMemo(() => {
      if (!proposal) return [];
      if (editedProposalText !== undefined) {
        return computeReadableDiff(proposalBaselineText, editedProposalText);
      }
      return proposal.diffTokens;
    }, [proposal, proposalBaselineText, editedProposalText]);

    const proposalDraftEval = useMemo(() => {
      if (!isEditingProposal || !proposal) return null;
      return evaluateCandidateWithRiskGuard(
        proposalBaselineText,
        proposalDraftText.trim(),
        verifiedFactAnswers,
        isEnUi
      );
    }, [isEditingProposal, proposal, proposalBaselineText, proposalDraftText, verifiedFactAnswers, isEnUi]);

    const proposalHasRemainingPlaceholders =
      effectiveProposalGuard.remainingPlaceholders.length > 0;
    const proposalHasRiskWarnings =
      !proposalHasRemainingPlaceholders &&
      (effectiveProposalGuard.warnings.length > 0 ||
        effectiveProposalGuard.unverifiedNumbers.length > 0);
    const proposalEditedReverified =
      editedProposalText !== undefined && effectiveProposalGuard.passed;

    const startEditingProposal = () => {
      if (!proposal || isProposalStale) return;
      setProposalDraftText(effectiveProposalText);
      setIsEditingProposal(true);
    };

    const commitInlineProposalEdit = () => {
      const trimmed = proposalDraftText.trim();
      if (!trimmed) return;
      setEditedProposalText(trimmed);
      setRiskConfirmed(false);
      setIsEditingProposal(false);
      setProposalDraftText('');
    };

    const resetInlineProposalEdit = () => {
      setEditedProposalText(undefined);
      setRiskConfirmed(false);
      setIsEditingProposal(false);
      setProposalDraftText('');
    };

    const handleAdoptProposal = () => {
      if (!trackedProposal || !proposal) return;
      // Defense-in-depth live snapshot verification right before write
      const liveSnapshotMismatch =
        trackedProposal.staleOnArrival ||
        trackedProposal.snapshot.docId !== latestDocIdRef.current ||
        trackedProposal.snapshot.bulletId !== latestBulletIdRef.current ||
        trackedProposal.snapshot.factTargetRef !== latestFactTargetRef.current ||
        trackedProposal.snapshot.sourceTextSnapshot !==
          normalizeSnapshotText(latestBulletTextRef.current);
      if (liveSnapshotMismatch) {
        setTrackedProposal((prev) => (prev ? { ...prev, staleOnArrival: true } : null));
        return;
      }
      const finalText = effectiveProposalText.trim();
      if (!finalText) return;
      if (findRemainingPlaceholders(finalText).length > 0) return;

      // Re-verify against latest authoritative doc.verifiedFacts & resolvedTargetScope right before write
      const latestDoc = latestDocRef.current;
      const latestFacts = latestDoc
        ? (latestDoc.verifiedFacts ?? [])
        : latestAuthoritativeFactsRef.current;
      const latestFactAnswers = resolveAuthoritativeFactAnswers({
        facts: latestFacts,
        scope: latestTargetScopeRef.current,
        doc: latestDoc,
        strictScopeOnly: Boolean(targetScope || latestFactTargetRef.current),
      });
      const liveAudit = verifyEditedCandidate(proposalBaselineText, finalText, latestFactAnswers, {
        techStack,
        targetJd,
        roleCategory: targetProfile.roleCategory,
      });
      if (trackedProposal.snapshot.factAnswersSnapshot.length > 0) {
        const snapshotAudit = verifyEditedCandidate(
          proposalBaselineText,
          finalText,
          trackedProposal.snapshot.factAnswersSnapshot,
          {
            techStack,
            targetJd,
            roleCategory: targetProfile.roleCategory,
          }
        );
        if (
          (snapshotAudit.passed && !liveAudit.passed) ||
          liveAudit.unverifiedNumbers.length > snapshotAudit.unverifiedNumbers.length
        ) {
          setWithdrawnFactBlocked(true);
          setRiskConfirmed(false);
          return;
        }
      }
      if ((proposalHasRiskWarnings || !liveAudit.passed) && !riskConfirmed) return;

      if (onAdoptRewrite) {
        onAdoptRewrite(finalText, proposal.frameworkApplied);
      } else {
        onUpdateText(finalText, proposal.frameworkApplied);
      }
      clearByokProposalState();
      triggerAdoptFlash();
    };

    const handleAdoptLocalProposal = () => {
      if (!localProposal || !activeLocalCandidate) return;
      const liveSnapshotMismatch =
        localProposal.docId !== latestDocIdRef.current ||
        localProposal.bulletId !== latestBulletIdRef.current ||
        localProposal.factTargetRef !== latestFactTargetRef.current ||
        localProposal.sourceTextSnapshot !== normalizeSnapshotText(latestBulletTextRef.current);
      if (liveSnapshotMismatch) return;
      const finalText = activeLocalCandidate.rewrittenText.trim();
      if (!finalText || !activeLocalCandidate.riskClean) return;
      if (findRemainingPlaceholders(finalText).length > 0) return;

      // Re-verify against latest authoritative doc.verifiedFacts & resolvedTargetScope right before write
      const latestDoc = latestDocRef.current;
      const latestFacts = latestDoc
        ? (latestDoc.verifiedFacts ?? [])
        : latestAuthoritativeFactsRef.current;
      const latestFactAnswers = resolveAuthoritativeFactAnswers({
        facts: latestFacts,
        scope: latestTargetScopeRef.current,
        doc: latestDoc,
        strictScopeOnly: Boolean(targetScope || latestFactTargetRef.current),
      });
      const liveAudit = verifyEditedCandidate(
        localProposal.sourceText,
        finalText,
        latestFactAnswers,
        {
          techStack,
        }
      );
      if (!liveAudit.passed) {
        setWithdrawnFactBlocked(true);
        return;
      }

      if (onAdoptRewrite) {
        onAdoptRewrite(finalText, localProposal.framework);
      } else {
        onUpdateText(finalText, localProposal.framework);
      }
      setLocalProposal(null);
      triggerAdoptFlash();
    };

    const activeDimMeta = QUANT_DIMENSION_META[quantDimension];

    return (
      <div
        id={`bullet-row-${bullet.id}`}
        className={cx(
          'space-y-2 rounded-2xl border p-3 transition-colors',
          isHighlighted
            ? 'border-accent-500 bg-status-blue-background/25 ring-2 ring-accent-500/30'
            : 'border-separator-border bg-background-secondary-default/70',
          adoptedFlash && 'bullet-adopted-flash'
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <Chip
              color={score >= 85 ? 'lime' : score >= 70 ? 'blue' : 'orange'}
              variant="caption"
              className="tabular-nums"
            >
              {isEnUi ? `${score} pts` : `${score} 分`}
            </Chip>
            {bullet.methodologyTag && bullet.methodologyTag !== 'RAW' ? (
              <Chip color="purple" variant="caption">
                {bullet.methodologyTag}
              </Chip>
            ) : null}
            <SegmentedControl
              aria-label={isEnUi ? 'Select rewrite framework' : '选择改写方法论'}
              selectedKeys={[framework]}
              onSelectionChange={(keys) => {
                const first = Array.from(keys)[0];
                if (first) setFramework(String(first) as 'XYZ' | 'STAR' | 'CAR');
              }}
            >
              <SegmentedControlItem
                id="XYZ"
                className="min-h-6 px-1.5 py-0.5 text-caption-2-medium max-sm:min-h-8"
              >
                XYZ
              </SegmentedControlItem>
              <SegmentedControlItem
                id="STAR"
                className="min-h-6 px-1.5 py-0.5 text-caption-2-medium max-sm:min-h-8"
              >
                STAR
              </SegmentedControlItem>
              <SegmentedControlItem
                id="CAR"
                className="min-h-6 px-1.5 py-0.5 text-caption-2-medium max-sm:min-h-8"
              >
                CAR
              </SegmentedControlItem>
            </SegmentedControl>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <Button
              variant="secondary"
              size="xs"
              leadingIcon={RiBarChart2Line}
              aria-expanded={quantDrawerOpen}
              onClick={toggleQuantDrawer}
              className={cx(
                quantDrawerOpen
                  ? 'border-accent-500/55 bg-status-blue-background/45 text-accent-600'
                  : needsQuantification
                    ? 'border-status-cyan-text/30 text-status-cyan-text hover:bg-status-cyan-background/45'
                    : undefined
              )}
            >
              {isEnUi ? 'Find Metrics' : '挖掘数字'}
            </Button>

            {isOfflinePrimary ? (
              <>
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={!bullet.text.trim()}
                  leadingIcon={RiMagicLine}
                  onClick={runLocalSuggestion}
                  className="border-accent-500/35 text-accent-600 hover:border-accent-500/55 hover:bg-status-blue-background/45"
                >
                  {isEnUi ? `Offline ${framework}` : `离线 ${framework} 速改`}
                </Button>

                <Button
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiKey2Line}
                  onClick={onOpenByokModal}
                >
                  {isEnUi ? 'AI Polish (Key)' : 'AI 深度精修（需密钥）'}
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={!bullet.text.trim()}
                  leadingIcon={RiMagicLine}
                  onClick={runLocalSuggestion}
                >
                  {isEnUi ? 'Offline Rewrite' : '离线速改'}
                </Button>

                <Button
                  variant="secondary"
                  size="xs"
                  disabled={loading || !bullet.text.trim()}
                  leadingIcon={loading ? RiLoader4Line : RiSparkling2Line}
                  onClick={() => runByokOptimize(false)}
                  className="border-accent-500/35 text-accent-600 hover:border-accent-500/55 hover:bg-status-blue-background/45"
                >
                  {loading
                    ? isEnUi
                      ? 'Polishing…'
                      : '精修中…'
                    : isEnUi
                      ? 'AI Polish'
                      : 'AI 精修'}
                </Button>

                {loading ? (
                  <Button
                    variant="secondary"
                    size="xs"
                    leadingIcon={RiStopCircleLine}
                    onClick={cancelByokOptimize}
                  >
                    {isEnUi ? 'Cancel' : '取消'}
                  </Button>
                ) : null}
              </>
            )}

            {onMoveUp ? (
              <Button
                iconOnly
                variant="secondary"
                size="xs"
                leadingIcon={RiArrowUpLine}
                aria-label={isEnUi ? 'Move bullet up' : '上移要点'}
                onClick={onMoveUp}
                className="text-text-secondary hover:text-text-primary"
              />
            ) : null}
            {onMoveDown ? (
              <Button
                iconOnly
                variant="secondary"
                size="xs"
                leadingIcon={RiArrowDownLine}
                aria-label={isEnUi ? 'Move bullet down' : '下移要点'}
                onClick={onMoveDown}
                className="text-text-secondary hover:text-text-primary"
              />
            ) : null}

            <Button
              iconOnly
              variant="secondary"
              size="xs"
              leadingIcon={RiDeleteBinLine}
              aria-label={isEnUi ? 'Delete bullet' : '删除此条要点'}
              onClick={onDelete}
              className="text-text-secondary hover:text-text-error-primary"
            />
          </div>
        </div>

        {/* Single-row deduplicated summary pill with expandable coaching hints */}
        {dedupedDiagnostics.length > 0 ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-expanded={issuesExpanded}
                onClick={() => setIssuesExpanded((prev) => !prev)}
                className={cx(
                  'flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-1 text-start text-caption-1-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                  dedupedDiagnostics.every((d) => d.tone === 'cyan')
                    ? 'border-status-cyan-text/20 bg-status-cyan-background/40 text-status-cyan-text hover:bg-status-cyan-background/65'
                    : 'border-status-orange-text/20 bg-status-orange-background/40 text-status-orange-text hover:bg-status-orange-background/65'
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {dedupedDiagnostics.every((d) => d.tone === 'cyan') ? (
                    <RiBarChart2Line className="size-3.5 shrink-0" aria-hidden />
                  ) : (
                    <RiAlertLine className="size-3.5 shrink-0" aria-hidden />
                  )}
                  <span className="truncate">
                    {isEnUi
                      ? `${dedupedDiagnostics.length} tip(s): `
                      : `${dedupedDiagnostics.length} 项可优化：`}
                    {dedupedDiagnostics.map((d) => d.tag).join(' · ')}
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-0.5 text-caption-2-medium opacity-85">
                  <span>
                    {issuesExpanded
                      ? isEnUi
                        ? 'Hide'
                        : '收起'
                      : isEnUi
                        ? 'Tips'
                        : '建议'}
                  </span>
                  {issuesExpanded ? (
                    <RiArrowUpSLine className="size-3.5" aria-hidden />
                  ) : (
                    <RiArrowDownSLine className="size-3.5" aria-hidden />
                  )}
                </span>
              </button>

              {needsQuantification && !quantDrawerOpen ? (
                <Button
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiBarChart2Line}
                  onClick={openQuantDrawer}
                  className="shrink-0 border-status-cyan-text/30 text-status-cyan-text hover:bg-status-cyan-background/45"
                >
                  {isEnUi ? 'Quantify' : '去量化'}
                </Button>
              ) : null}
            </div>

            {issuesExpanded ? (
              <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-primary-default px-2.5 py-2 text-caption-1-regular text-text-secondary">
                <ul className="space-y-1">
                  {dedupedDiagnostics.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <span
                        aria-hidden
                        className={cx(
                          'mt-1.5 size-1.5 shrink-0 rounded-full',
                          item.tone === 'cyan' ? 'bg-status-cyan-text' : 'bg-status-orange-text'
                        )}
                      />
                      <span className="min-w-0 flex-1">{item.detail}</span>
                    </li>
                  ))}
                </ul>
                {diagnostic?.suggestion ? (
                  <p className="border-t border-separator-border pt-1.5 text-caption-1-medium text-text-primary">
                    {isEnUi && /[\u4e00-\u9fff]/.test(diagnostic.suggestion)
                      ? `Apply the ${framework} framework: lead with a crisp action verb and ground outcomes with real metrics.`
                      : diagnostic.suggestion}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <Textarea
          aria-label={isEnUi ? `Edit résumé bullet: ${contextTitle}` : `编辑履历要点：${contextTitle}`}
          size="small"
          rows={2}
          autoResize
          showCount
          value={bullet.text}
          onChange={(val) => onUpdateText(val)}
          placeholder={
            isEnUi
              ? 'Start with a strong action verb, concrete mechanism, and measurable result…'
              : '使用强行动动词开头，写清技术/业务手段与可量化结果…'
          }
        />

        {/* Inline 4-Dimension Quantification Coach Micro-Drawer + 2-Stage Evidence Slot Micro-Coach */}
        {quantDrawerOpen ? (
          <section
            aria-label={isEnUi ? 'Guided 4D Quantification Coach' : '引导式 4 维量化挖掘器'}
            className="space-y-2.5 rounded-xl border border-accent-500/30 bg-background-primary-default p-3 text-caption-1-regular"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <RiBarChart2Line className="size-4 shrink-0 text-accent-600" aria-hidden />
                <span className="text-body-2-semibold text-text-primary">
                  {isEnUi ? '4D Quantification Coach' : '4 维量化挖掘器'}
                </span>
                <Chip color="blue" variant="caption">
                  {isEnUi
                    ? `Suggested: ${QUANT_DIMENSION_META[recommendedQuantDim].shortLabelEn}`
                    : `推荐：${QUANT_DIMENSION_META[recommendedQuantDim].shortLabel}`}
                </Chip>
              </div>
              <Button
                iconOnly
                variant="ghost"
                size="xs"
                leadingIcon={RiCloseLine}
                aria-label={isEnUi ? 'Close quantification coach' : '收起量化挖掘器'}
                onClick={() => setQuantDrawerOpen(false)}
              />
            </div>

            {/* Stage 1 -> Stage 2: STAR/XYZ 3-Slot Evidence Micro-Probes (0 fabricated digits) */}
            <div
              data-testid="evidence-slot-coach"
              className="space-y-2 rounded-xl border border-separator-border bg-background-secondary-default p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-caption-1-semibold text-text-primary">
                  {isEnUi
                    ? 'STAR/XYZ Evidence Slots (10s Micro-Check)'
                    : 'STAR/XYZ 证据槽位微追问（10 秒补全真实事实）'}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {slotDiagnosis.slotList.map((slotItem) => (
                    <Chip
                      key={slotItem.slot}
                      color={slotItem.present ? 'lime' : 'orange'}
                      variant="caption"
                      className="gap-1"
                      data-slot-status={`${slotItem.slot}:${slotItem.present ? 'present' : 'missing'}`}
                    >
                      {slotItem.present ? (
                        <RiCheckboxCircleLine className="size-3 shrink-0" aria-hidden />
                      ) : (
                        <RiAlertLine className="size-3 shrink-0" aria-hidden />
                      )}
                      <span>
                        {slotItem.label}
                        {slotItem.present
                          ? isEnUi
                            ? ' · Ready'
                            : ' · 已备'
                          : isEnUi
                            ? ' · Missing'
                            : ' · 待补'}
                      </span>
                    </Chip>
                  ))}
                </div>
              </div>

              {!slotDiagnosis.allComplete ? (
                <>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {slotDiagnosis.slotList
                      .filter((s) => !s.present)
                      .flatMap((s) => s.capsules)
                      .map((capsule) => (
                        <button
                          key={capsule.id}
                          type="button"
                          onClick={() => handleSelectEvidenceCapsule(capsule)}
                          className="cursor-pointer rounded-full border border-border-button-default bg-background-primary-default px-2.5 py-0.5 text-caption-2-medium text-text-secondary transition-colors outline-none hover:border-border-button-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                        >
                          + {capsule.label}
                        </button>
                      ))}
                  </div>

                  <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end">
                    <div className="min-w-0 flex-1">
                      <Input
                        ref={slotFactInputRef}
                        label={
                          isEnUi
                            ? 'Real fact notes (never auto-invents figures)'
                            : '补充真实事实（严格零编造，将受 targetScope 校验后合成）'
                        }
                        size="small"
                        value={slotFactDraft}
                        onChange={setSlotFactDraft}
                        placeholder={
                          slotFactPlaceholder ||
                          (isEnUi
                            ? 'Click a quick capsule above or type your real scale / mechanism / outcome…'
                            : '点选上方微胶囊，直接填入真实并发量级 / 核心机制 / 耗时或稳定性变化…')
                        }
                      />
                    </div>
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiMagicLine}
                      disabled={!validatedSlotFact}
                      onClick={handleSynthesizeSlotRewrite}
                      className="shrink-0"
                    >
                      {isEnUi ? 'Synthesize Verified XYZ' : '约束合成真实 XYZ'}
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-caption-1-regular text-status-lime-text">
                  {isEnUi
                    ? 'All 3 evidence slots (complexity, mechanism, measurable impact) are grounded.'
                    : '复杂度、核心机制与结果口径三类证据槽位均已齐备。'}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <SegmentedControl
                aria-label={isEnUi ? 'Select quantification dimension' : '选择量化挖掘维度'}
                selectedKeys={[quantDimension]}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0];
                  if (first) handleSelectQuantDimension(String(first) as QuantDimension);
                }}
              >
                {QUANT_DIMENSIONS.map((dim) => (
                  <SegmentedControlItem
                    key={dim}
                    id={dim}
                    className="px-2 py-0.5 text-caption-1-medium"
                  >
                    {isEnUi
                      ? QUANT_DIMENSION_META[dim].shortLabelEn
                      : QUANT_DIMENSION_META[dim].shortLabel}
                    {dim === recommendedQuantDim ? (isEnUi ? ' *' : ' · 荐') : ''}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>

              <SegmentedControl
                aria-label={isEnUi ? 'Select calculation mode' : '选择数值换算模式'}
                selectedKeys={[quantMode]}
                onSelectionChange={(keys) => {
                  const first = Array.from(keys)[0];
                  if (first) {
                    setQuantMode(String(first) as MetricCalcMode);
                    setSelectedQuantOptionId(null);
                  }
                }}
              >
                <SegmentedControlItem
                  id="before-after"
                  className="px-2 py-0.5 text-caption-1-medium"
                >
                  {isEnUi ? 'Before / After' : '前后对比'}
                </SegmentedControlItem>
                <SegmentedControlItem
                  id="single-scale"
                  className="px-2 py-0.5 text-caption-1-medium"
                >
                  {isEnUi ? 'Single Scale' : '单值规模'}
                </SegmentedControlItem>
              </SegmentedControl>
            </div>

            <p className="text-caption-1-regular text-text-secondary">
              {isEnUi ? activeDimMeta.promptQuestionEn : activeDimMeta.promptQuestion}
            </p>

            {isCampusStage ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-caption-2-medium text-text-tertiary">
                  {isEnUi ? 'Campus proxy templates:' : '校招代理指标模板：'}
                </span>
                {CAMPUS_PROXY_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setQuantDimension(preset.dimension);
                      setQuantMode(preset.mode);
                      setQuantMetricLabel(isEnUi || isEnLocale ? preset.metricLabelEn : preset.metricLabel);
                      setQuantUnit(preset.unit);
                      setSelectedQuantOptionId(null);
                    }}
                    className="cursor-pointer rounded-md border border-border-button-default bg-background-secondary-default px-2 py-0.5 text-caption-2-medium text-text-secondary transition-colors outline-none hover:border-border-button-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                  >
                    {isEnUi ? preset.labelEn : preset.label}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <Input
                  label={isEnUi ? 'Metric label' : '指标口径'}
                  size="small"
                  value={quantMetricLabel}
                  onChange={setQuantMetricLabel}
                  placeholder={
                    isEnUi ? activeDimMeta.defaultMetricLabelEn : activeDimMeta.defaultMetricLabel
                  }
                />
              </div>

              <div className="sm:col-span-3">
                <Select
                  label={isEnUi ? 'Unit' : '单位'}
                  size="sm"
                  selectedKey={quantUnit}
                  onSelectionChange={(key) => {
                    if (key) {
                      setQuantUnit(String(key) as QuantMetricUnit);
                      setSelectedQuantOptionId(null);
                    }
                  }}
                >
                  {QUANT_UNIT_OPTIONS.map((u) => (
                    <SelectItem
                      key={u.value}
                      id={u.value}
                      textValue={isEnUi ? u.enLabel : u.label}
                    >
                      {isEnUi ? u.enLabel : u.label}
                    </SelectItem>
                  ))}
                </Select>
              </div>

              {quantMode === 'before-after' ? (
                <>
                  <div className="sm:col-span-2">
                    <NumberField
                      key={`before-${quantFieldResetKey}`}
                      label={isEnUi ? 'Before' : '改造前'}
                      size="small"
                      hideSteppers
                      minValue={0}
                      placeholder={isEnUi ? 'Baseline' : '实测原值'}
                      value={quantBeforeCommitted ?? NaN}
                      onChange={(val) => {
                        const clean = Number.isFinite(val) ? val : undefined;
                        setQuantBeforeCommitted(clean);
                        setQuantBeforeDraft(clean);
                      }}
                      onInput={(e) => {
                        const parsed = parseNumericDraftFromInput(
                          (e.target as HTMLInputElement).value
                        );
                        setQuantBeforeDraft(parsed);
                      }}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <NumberField
                      key={`after-${quantFieldResetKey}`}
                      label={isEnUi ? 'After' : '改造后'}
                      size="small"
                      hideSteppers
                      minValue={0}
                      placeholder={isEnUi ? 'Result' : '实测新值'}
                      value={quantAfterCommitted ?? NaN}
                      onChange={(val) => {
                        const clean = Number.isFinite(val) ? val : undefined;
                        setQuantAfterCommitted(clean);
                        setQuantAfterDraft(clean);
                      }}
                      onInput={(e) => {
                        const parsed = parseNumericDraftFromInput(
                          (e.target as HTMLInputElement).value
                        );
                        setQuantAfterDraft(parsed);
                      }}
                    />
                  </div>
                </>
              ) : (
                <div className="sm:col-span-4">
                  <NumberField
                    key={`single-${quantFieldResetKey}`}
                    label={isEnUi ? 'Verified value' : '真实数值'}
                    size="small"
                    hideSteppers
                    minValue={0}
                    placeholder={isEnUi ? 'Enter verified scale' : '填写可核实规模数'}
                    value={quantSingleCommitted ?? NaN}
                    onChange={(val) => {
                      const clean = Number.isFinite(val) ? val : undefined;
                      setQuantSingleCommitted(clean);
                      setQuantSingleDraft(clean);
                    }}
                    onInput={(e) => {
                      const parsed = parseNumericDraftFromInput(
                        (e.target as HTMLInputElement).value
                      );
                      setQuantSingleDraft(parsed);
                    }}
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Checkbox
                size="sm"
                isSelected={quantConfidentialMask}
                onChange={(checked) => {
                  setQuantConfidentialMask(checked);
                  setSelectedQuantOptionId(null);
                }}
              >
                {isEnUi
                  ? 'Confidential mask (prefer relative % change over sensitive raw baselines)'
                  : '在职脱敏（优先输出相对变化比例，隐藏敏感绝对基数）'}
              </Checkbox>
              <span className="text-caption-2-regular text-text-tertiary">
                {isEnUi ? activeDimMeta.exampleHintEn : activeDimMeta.exampleHint}
              </span>
            </div>

            {quantOptions.length === 0 ? (
              <div className="rounded-lg border border-separator-border bg-background-secondary-default px-2.5 py-2 text-caption-1-regular text-text-tertiary">
                {quantMode === 'before-after'
                  ? isEnUi
                    ? 'Enter real Before (> 0) and After figures to compute exact %, multiplier, or percentage points (pp)—zero fake defaults.'
                    : '请填入真实有效的「改造前」（> 0）与「改造后」数值，系统将自动换算精确比例 / 倍数 / 百分点 (pp)，绝不预设假数字。'
                  : isEnUi
                    ? 'Enter a real scale value (> 0) to generate a verified anchor phrase and lock it into verifiedFacts.'
                    : '请填入大于 0 的真实规模数值，系统将自动生成可核实锚点句式并写入已核实事实库。'}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-1 gap-1.5">
                  {quantOptions.map((opt) => {
                    const isSelected = selectedQuantOption?.id === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => setSelectedQuantOptionId(opt.id)}
                        className={cx(
                          'flex w-full cursor-pointer flex-col items-start gap-1 rounded-xl border px-2.5 py-2 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                          isSelected
                            ? 'border-accent-500 bg-status-blue-background/30'
                            : 'border-separator-border bg-background-secondary-default hover:border-border-button-hover'
                        )}
                      >
                        <div className="flex w-full flex-wrap items-center justify-between gap-1.5">
                          <Chip
                            color={
                              opt.id === 'percentage-points'
                                ? 'purple'
                                : opt.id === 'masked-ratio'
                                  ? 'cyan'
                                  : isSelected
                                    ? 'blue'
                                    : 'soft'
                            }
                            variant="caption"
                          >
                            {opt.label}
                          </Chip>
                          {isSelected ? (
                            <span className="inline-flex items-center gap-0.5 text-caption-2-medium text-accent-600">
                              <RiCheckLine className="size-3.5" aria-hidden />
                              {isEnUi ? 'Selected' : '已选中'}
                            </span>
                          ) : null}
                        </div>
                        <span className="text-body-2-medium text-text-primary">
                          {opt.metricPhrase}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {selectedQuantOption ? (
                  <div className="space-y-1 rounded-lg border border-separator-border bg-background-secondary-default p-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-caption-2-medium text-text-tertiary">
                        {isEnUi ? 'Fused bullet preview' : '融合后完整要点预览'}
                      </span>
                      <Chip color="lime" variant="caption" className="gap-1">
                        <RiShieldCheckLine className="size-3 shrink-0" aria-hidden />
                        <span>
                          {isEnUi
                            ? 'Saved to verifiedFacts · Risk Guard clean'
                            : '同步写入已核实事实库 · Risk Guard 绿灯'}
                        </span>
                      </Chip>
                    </div>
                    <p className="text-caption-1-regular leading-relaxed text-text-primary">
                      {selectedQuantOption.fusedBulletText}
                    </p>
                  </div>
                ) : null}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <Button variant="secondary" size="xs" onClick={() => setQuantDrawerOpen(false)}>
                {isEnUi ? 'Cancel' : '取消'}
              </Button>
              <Button
                variant="primary"
                size="xs"
                leadingIcon={RiCheckLine}
                disabled={!selectedQuantOption}
                onClick={handleAdoptQuantOption}
              >
                {isEnUi ? 'Fuse & Apply' : '融合采纳'}
              </Button>
            </div>
          </section>
        ) : null}

        {errorState ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-status-rose-text/20 bg-status-rose-background p-2.5 text-caption-1-regular text-status-rose-text"
          >
            <div className="flex items-start gap-1.5">
              <RiErrorWarningLine className="mt-0.5 size-4 shrink-0" />
              <div>
                <div className="font-medium">{errorState.message}</div>
                {errorState.fix ? <div className="text-text-secondary">{errorState.fix}</div> : null}
              </div>
            </div>
            <Button variant="secondary" size="xs" onClick={onOpenByokModal}>
              {isEnUi ? 'Configure BYOK' : '去配置 BYOK'}
            </Button>
          </div>
        ) : null}

        {/* Zero-Key 3-Style Rewrite Comparison Lab */}
        {localProposal && activeLocalCandidate ? (
          <div className="space-y-2 rounded-xl border border-separator-border bg-background-primary-default p-3 text-caption-1-regular">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="group"
                aria-label={isEnUi ? 'Offline 3-style rewrite switcher' : '离线三风格重铸切换'}
                className="flex flex-wrap items-center gap-1"
              >
                {localProposal.candidates.map((cand) => {
                  const isActive = cand.style === activeLocalCandidate.style;
                  const shortName =
                    cand.style === 'impact-xyz'
                      ? isEnUi || isEnLocale
                        ? 'Impact'
                        : '结果前置'
                      : cand.style === 'method-car'
                        ? isEnUi || isEnLocale
                          ? 'Method'
                          : '方法纵深'
                        : isEnUi || isEnLocale
                          ? 'Concise'
                          : '极简省行';
                  return (
                    <button
                      key={cand.style}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() =>
                        setLocalProposal((prev) =>
                          prev ? { ...prev, activeStyle: cand.style } : null
                        )
                      }
                      className={cx(
                        'inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-caption-1-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                        isActive
                          ? 'border-accent-500/50 bg-status-blue-background text-status-blue-text'
                          : 'border-border-button-default bg-background-secondary-default text-text-secondary hover:border-border-button-hover hover:text-text-primary'
                      )}
                    >
                      <span>{shortName}</span>
                      <span
                        className={cx(
                          'rounded px-1 text-caption-2-medium tabular-nums',
                          cand.charDelta < 0
                            ? 'bg-status-lime-background text-status-lime-text'
                            : 'bg-background-tertiary-default text-text-tertiary'
                        )}
                      >
                        {formatCharDeltaBadge(cand.charDelta, isEnUi || isEnLocale)}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {liveLocalRiskClean && !isLocalFactWithdrawn ? (
                  <Chip color="lime" variant="caption" className="gap-1">
                    <RiShieldCheckLine className="size-3 shrink-0" aria-hidden />
                    <span>{isEnUi ? 'Scope Locked · Risk Clean' : '零越权 · Risk Clean'}</span>
                  </Chip>
                ) : isLocalFactWithdrawn ? (
                  <Chip color="orange" variant="caption" className="gap-1">
                    <RiShieldFlashLine className="size-3 shrink-0" aria-hidden />
                    <span>{isEnUi ? 'Fact Withdrawn · Regenerate' : '事实已撤回 · 需重新合成'}</span>
                  </Chip>
                ) : (
                  <Chip color="orange" variant="caption" className="gap-1">
                    <RiShieldFlashLine className="size-3 shrink-0" aria-hidden />
                    <span>{isEnUi ? 'Review Needed' : '需人工复核'}</span>
                  </Chip>
                )}
                {isLocalProposalStale ? (
                  <Chip color="orange" variant="caption">
                    {isEnUi ? 'Outdated' : '原句已修改 · 已过期'}
                  </Chip>
                ) : null}
              </div>
            </div>

            {isLocalProposalStale ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-status-orange-text/30 bg-status-orange-background/45 px-2.5 py-2 text-caption-1-medium text-status-orange-text"
              >
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <RiAlertLine className="size-4 shrink-0" aria-hidden />
                  <span>
                    {isEnUi
                      ? 'Original text changed. Regenerate from the latest text before applying.'
                      : '原句已修改，请基于最新内容重新生成'}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiRefreshLine}
                  onClick={runLocalSuggestion}
                  className="shrink-0"
                >
                  {isEnUi ? 'Regenerate' : '基于最新内容重新生成'}
                </Button>
              </div>
            ) : isLocalFactWithdrawn ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-status-rose-text/30 bg-status-rose-background/45 px-2.5 py-2 text-caption-1-medium text-status-rose-text"
              >
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <RiShieldFlashLine className="size-4 shrink-0" aria-hidden />
                  <span>
                    {isEnUi
                      ? 'A verified fact used by this rewrite was removed or withdrawn. Regenerate from current facts before applying.'
                      : '所依赖的已核实事实已被删除或撤销，请基于最新事实重新合成后再采纳'}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiRefreshLine}
                  onClick={runLocalSuggestion}
                  className="shrink-0"
                >
                  {isEnUi ? 'Regenerate' : '重新合成'}
                </Button>
              </div>
            ) : null}

            <div className="rounded-lg bg-background-secondary-default p-2 leading-relaxed">
              {activeLocalCandidate.diffTokens.map((tok, i) => (
                <span
                  key={i}
                  className={
                    tok.type === 'removed'
                      ? 'bg-status-rose-background text-status-rose-text line-through'
                      : tok.type === 'added'
                        ? 'bg-status-lime-background font-medium text-status-lime-text'
                        : 'text-text-primary'
                  }
                >
                  {tok.value}
                </span>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-text-secondary">
              <span className="min-w-0 flex-1">{activeLocalCandidate.rationale}</span>
              {localNeedsQuantBridge ? (
                <Button
                  variant="ghost"
                  size="xs"
                  leadingIcon={RiBarChart2Line}
                  onClick={openQuantDrawer}
                  className="shrink-0 text-status-cyan-text"
                >
                  {isEnUi ? 'Add verified metrics' : '补充真实量化数据'}
                </Button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <Button variant="secondary" size="xs" onClick={() => setLocalProposal(null)}>
                {isEnUi ? 'Dismiss' : '关闭参考'}
              </Button>
              <Button
                variant="primary"
                size="xs"
                leadingIcon={RiCheckLine}
                disabled={
                  isLocalProposalStale ||
                  isLocalFactWithdrawn ||
                  !liveLocalRiskClean ||
                  !activeLocalCandidate.rewrittenText.trim() ||
                  localRemainingPlaceholders.length > 0
                }
                onClick={handleAdoptLocalProposal}
              >
                {isEnUi ? 'Apply' : '采纳'}
              </Button>
            </div>
          </div>
        ) : null}

        {proposal ? (
          <div
            className={cx(
              'space-y-2 rounded-xl border bg-background-primary-default p-3 text-caption-1-regular shadow-xs',
              isProposalStale
                ? 'border-status-orange-text/45'
                : isByokFactWithdrawn || proposalHasRemainingPlaceholders || proposalHasRiskWarnings
                  ? 'border-status-rose-text/40'
                  : 'border-accent-500/35'
            )}
          >
            {isProposalStale ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-status-orange-text/30 bg-status-orange-background/45 px-2.5 py-2 text-caption-1-medium text-status-orange-text"
              >
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <RiAlertLine className="size-4 shrink-0" aria-hidden />
                  <span>
                    {isEnUi
                      ? 'Original text changed. Regenerate from the latest text before applying.'
                      : '原句已修改，请基于最新内容重新生成'}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiRefreshLine}
                  disabled={loading || !bullet.text.trim()}
                  onClick={() => runByokOptimize(true)}
                  className="shrink-0"
                >
                  {isEnUi ? 'Regenerate' : '基于最新内容重新生成'}
                </Button>
              </div>
            ) : isByokFactWithdrawn || withdrawnFactBlocked ? (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-status-rose-text/30 bg-status-rose-background/45 px-2.5 py-2 text-caption-1-medium text-status-rose-text"
              >
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <RiShieldFlashLine className="size-4 shrink-0" aria-hidden />
                  <span>
                    {isEnUi
                      ? 'A verified fact used by this rewrite was removed or withdrawn. Regenerate from current facts before applying.'
                      : '所依赖的已核实事实已被删除或撤销，请基于最新事实重新合成后再采纳'}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiRefreshLine}
                  disabled={loading || !bullet.text.trim()}
                  onClick={() => runByokOptimize(true)}
                  className="shrink-0"
                >
                  {isEnUi ? 'Regenerate' : '重新合成'}
                </Button>
              </div>
            ) : null}

            {!isProposalStale &&
            !isByokFactWithdrawn &&
            !withdrawnFactBlocked &&
            (proposalHasRemainingPlaceholders || proposalHasRiskWarnings) ? (
              <div
                role="alert"
                className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-status-rose-text/30 bg-status-rose-background/45 px-2.5 py-2 text-caption-1-regular text-status-rose-text"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  <RiShieldFlashLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-body-2-medium text-status-rose-text">
                      {proposalHasRemainingPlaceholders
                        ? isEnUi
                          ? 'Placeholder detected — fill in real figures or remove placeholders before applying'
                          : 'Risk Guard 拦截：正文残留未替换占位符，请先就地填数或清除占位后再采纳'
                        : isEnUi
                          ? 'Risk Guard alert — review warnings below, edit in place, or confirm before applying'
                          : 'Risk Guard 提醒：检测到未核实数字或职责风险，请就地修正或勾选确认后再采纳'}
                    </div>
                    {proposalHasRemainingPlaceholders ? (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-text-secondary">
                          {isEnUi ? 'Remaining placeholders:' : '残留占位：'}
                        </span>
                        {effectiveProposalGuard.remainingPlaceholders.map((ph) => (
                          <Chip key={ph} color="rose" variant="caption">
                            {ph}
                          </Chip>
                        ))}
                      </div>
                    ) : null}
                    {effectiveProposalGuard.unverifiedNumbers.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-text-secondary">
                          {isEnUi ? 'Unverified figures:' : '未核实数值：'}
                        </span>
                        {effectiveProposalGuard.unverifiedNumbers.map((num) => (
                          <Chip key={num} color="orange" variant="caption">
                            {num}
                          </Chip>
                        ))}
                      </div>
                    ) : null}
                    {effectiveProposalGuard.warnings.length > 0 ? (
                      <ul className="space-y-0.5 text-text-secondary">
                        {effectiveProposalGuard.warnings.map((warning, idx) => (
                          <li key={idx} className="flex items-start gap-1">
                            <RiAlertLine
                              className="mt-0.5 size-3.5 shrink-0 text-status-orange-text"
                              aria-hidden
                            />
                            <span>{warning}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </div>
                {!isEditingProposal ? (
                  <Button
                    variant="secondary"
                    size="xs"
                    leadingIcon={RiEdit2Line}
                    onClick={startEditingProposal}
                    className="shrink-0"
                  >
                    {proposalHasRemainingPlaceholders
                      ? isEnUi
                        ? 'Fill / Edit'
                        : '就地填数/修正'
                      : isEnUi
                        ? 'Edit in place'
                        : '就地微调'}
                  </Button>
                ) : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip color="blue" variant="caption">
                  {isEnUi ? `${proposal.frameworkApplied} Rewrite` : `${proposal.frameworkApplied} 改写`}
                </Chip>
                {isProposalStale ? (
                  <Chip color="orange" variant="caption">
                    {isEnUi ? 'Outdated' : '原句已修改 · 已过期'}
                  </Chip>
                ) : proposalEditedReverified ? (
                  <Chip color="lime" variant="caption" className="gap-1">
                    <RiShieldCheckLine className="size-3 shrink-0" aria-hidden />
                    <span>{isEnUi ? 'Re-verified' : '就地复验通过'}</span>
                  </Chip>
                ) : null}
                {!proposal.fromDeterministicCache && proposal.latencyMs > 0 ? (
                  <span className="text-caption-2-regular tabular-nums text-text-tertiary">
                    {(proposal.latencyMs / 1000).toFixed(1)}s
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {!isProposalStale && !isEditingProposal ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    leadingIcon={RiEdit2Line}
                    onClick={startEditingProposal}
                  >
                    {isEnUi ? 'Edit draft' : '就地微调候选'}
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiRefreshLine}
                  disabled={loading || !bullet.text.trim()}
                  onClick={() => runByokOptimize(true)}
                >
                  {isEnUi ? 'Retry' : '重试'}
                </Button>
              </div>
            </div>

            {isEditingProposal && !isProposalStale ? (
              <div className="space-y-2 rounded-xl border border-accent-500/40 bg-background-secondary-default p-2.5">
                <Textarea
                  label={isEnUi ? 'Edit rewrite candidate (live Risk Guard check)' : '就地微调候选文本（实时复验）'}
                  size="small"
                  rows={3}
                  autoResize
                  value={proposalDraftText}
                  onChange={setProposalDraftText}
                />

                {proposalDraftEval ? (
                  proposalDraftText.trim().length > 0 &&
                  proposalDraftEval.audit.passed &&
                  proposalDraftEval.remainingPlaceholders.length === 0 ? (
                    <div
                      role="status"
                      className="flex items-center gap-1.5 rounded-lg border border-status-lime-text/30 bg-status-lime-background/50 px-2.5 py-1.5 text-caption-1-medium text-status-lime-text"
                    >
                      <RiCheckboxCircleLine className="size-4 shrink-0" aria-hidden />
                      <span>
                        {isEnUi
                          ? 'Risk Guard live check passed · ready to apply'
                          : 'Risk Guard 实时复验通过 · 保存后可直接采纳'}
                      </span>
                    </div>
                  ) : (
                    <div
                      role="status"
                      className="space-y-1 rounded-lg border border-status-rose-text/25 bg-status-rose-background/40 px-2.5 py-1.5 text-caption-1-regular text-status-rose-text"
                    >
                      <div className="flex items-center gap-1.5 text-caption-1-semibold">
                        <RiAlertLine className="size-3.5 shrink-0" aria-hidden />
                        <span>
                          {!proposalDraftText.trim()
                            ? isEnUi
                              ? 'Candidate text cannot be empty'
                              : '候选文本不能为空'
                            : proposalDraftEval.remainingPlaceholders.length > 0
                              ? isEnUi
                                ? `${proposalDraftEval.remainingPlaceholders.length} placeholder(s) remaining`
                                : `仍有 ${proposalDraftEval.remainingPlaceholders.length} 处未替换占位待处理`
                              : isEnUi
                                ? `${proposalDraftEval.warnings.length} warning(s) remaining`
                                : `仍有 ${proposalDraftEval.warnings.length || 1} 项风险待核实`}
                        </span>
                      </div>
                      {proposalDraftEval.warnings.map((msg, idx) => (
                        <p key={idx} className="text-caption-2-regular text-status-rose-text">
                          · {msg}
                        </p>
                      ))}
                    </div>
                  )
                ) : null}

                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {editedProposalText !== undefined ? (
                    <Button variant="ghost" size="xs" onClick={resetInlineProposalEdit}>
                      {isEnUi ? 'Restore draft' : '恢复原改写'}
                    </Button>
                  ) : null}
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => {
                      setIsEditingProposal(false);
                      setProposalDraftText('');
                    }}
                  >
                    {isEnUi ? 'Cancel' : '取消'}
                  </Button>
                  <Button
                    variant="primary"
                    size="xs"
                    leadingIcon={RiCheckLine}
                    disabled={!proposalDraftText.trim()}
                    onClick={commitInlineProposalEdit}
                  >
                    {isEnUi ? 'Save edit' : '保存微调'}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="rounded-lg bg-background-secondary-default p-2.5 leading-relaxed">
                {proposalDiffTokens.map((tok, i) => (
                  <span
                    key={i}
                    className={
                      tok.type === 'removed'
                        ? 'bg-status-rose-background text-status-rose-text line-through'
                        : tok.type === 'added'
                          ? 'bg-status-lime-background font-medium text-status-lime-text'
                          : 'text-text-primary'
                    }
                  >
                    {tok.value}
                  </span>
                ))}
              </div>
            )}

            <div className="text-text-secondary">{proposal.rationale}</div>

            {proposal.jdKeywordsAligned.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-text-tertiary">
                  {isEnUi ? 'Aligned keywords:' : '对齐词：'}
                </span>
                {proposal.jdKeywordsAligned.map((k) => (
                  <Chip key={k} color="lime" variant="caption">
                    {k}
                  </Chip>
                ))}
              </div>
            ) : null}

            {proposal.missingMetricPlaceholders.length > 0 ? (
              <div className="rounded-lg border border-status-orange-text/20 bg-status-orange-background/50 px-2.5 py-1.5 text-status-orange-text">
                {isEnUi
                  ? `Replace metric placeholders with verified figures (${proposal.missingMetricPlaceholders.join('; ')})`
                  : `请将 [待补充指标] 替换为真实数据（${proposal.missingMetricPlaceholders.join('；')}）`}
              </div>
            ) : null}

            {!isProposalStale &&
            !isByokFactWithdrawn &&
            !withdrawnFactBlocked &&
            proposalHasRiskWarnings &&
            !isEditingProposal ? (
              <div className="rounded-lg border border-status-orange-text/25 bg-status-orange-background/35 px-2.5 py-2">
                <Checkbox
                  size="sm"
                  isSelected={riskConfirmed}
                  onChange={setRiskConfirmed}
                >
                  <span className="text-caption-1-medium text-text-primary">
                    {isEnUi
                      ? 'I have verified these figures and ownership wording are accurate'
                      : '我已核实上述风险提示，确认数字与职责表述真实无误'}
                  </span>
                </Checkbox>
              </div>
            ) : null}

            <div className="flex flex-wrap justify-end gap-1.5 pt-1">
              <Button variant="secondary" size="xs" onClick={clearByokProposalState}>
                {isEnUi ? 'Dismiss' : '关闭参考'}
              </Button>
              <Button
                variant={
                  proposalHasRiskWarnings && !isProposalStale && !isByokFactWithdrawn
                    ? 'danger'
                    : 'primary'
                }
                size="xs"
                leadingIcon={
                  proposalHasRiskWarnings && !isProposalStale && !isByokFactWithdrawn
                    ? RiShieldFlashLine
                    : RiCheckLine
                }
                disabled={
                  isProposalStale ||
                  isByokFactWithdrawn ||
                  withdrawnFactBlocked ||
                  isEditingProposal ||
                  !effectiveProposalText.trim() ||
                  proposalHasRemainingPlaceholders ||
                  (proposalHasRiskWarnings && !riskConfirmed)
                }
                onClick={handleAdoptProposal}
              >
                {proposalHasRiskWarnings && !isProposalStale && !isByokFactWithdrawn
                  ? isEnUi
                    ? 'Confirm & Apply'
                    : '确认无误并采纳'
                  : isEnUi
                    ? 'Apply'
                    : '采纳'}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }
);

BulletEditorRow.displayName = 'BulletEditorRow';
