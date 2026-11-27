import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  RiAlertLine,
  RiArrowDownLine,
  RiArrowDownSLine,
  RiArrowUpLine,
  RiArrowUpSLine,
  RiBarChart2Line,
  RiCheckLine,
  RiCloseLine,
  RiDeleteBinLine,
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
import type { BulletItem, ResumeLocale, TargetProfile, VerifiedFact } from '@/core/resumeSchema';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import type { ByokConfig } from '@/byok/byokClient';
import { ByokClientError } from '@/byok/byokClient';
import { METRIC_REGEX, type BulletDiagnosticItem } from '@/methodology/resumeAuditEngine';
import {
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
  type ComputedMetricOption,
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

interface LocalMultiStyleProposal {
  candidates: MultiStyleLocalCandidate[];
  activeStyle: LocalRewriteStyle;
  sourceText: string;
  framework: 'XYZ' | 'STAR' | 'CAR';
}

const ADOPTED_FLASH_MS = 640;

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

export const BulletEditorRow: React.FC<BulletEditorRowProps> = memo(
  ({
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
    const isEnUi = (uiLanguage ?? i18n?.locale) === 'en-US';
    const [framework, setFramework] = useState<'XYZ' | 'STAR' | 'CAR'>(
      bullet.methodologyTag && bullet.methodologyTag !== 'RAW'
        ? bullet.methodologyTag
        : recommendedFramework
    );
    const [loading, setLoading] = useState(false);
    const [errorState, setErrorState] = useState<{ message: string; fix?: string } | null>(null);
    const [proposal, setProposal] = useState<SingleBulletRewriteResult | null>(null);
    const [localProposal, setLocalProposal] = useState<LocalMultiStyleProposal | null>(null);
    const [adoptedFlash, setAdoptedFlash] = useState(false);
    const [issuesExpanded, setIssuesExpanded] = useState(false);

    // Inline 4-dimension quantification coach micro-drawer state
    const [quantDrawerOpen, setQuantDrawerOpen] = useState(false);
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

    const abortControllerRef = useRef<AbortController | null>(null);
    const flashTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

    // Abort any in-flight request & clear state only when switching bullet identity or unmounting
    useEffect(() => {
      setProposal(null);
      setLocalProposal(null);
      setErrorState(null);
      setAdoptedFlash(false);
      setIssuesExpanded(false);
      setQuantDrawerOpen(false);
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
    }, [bullet.id]);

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
        tag: '含待填指标占位',
        detail: '含待填指标占位 · 建议替换为真实业务数据，绝不虚构',
        tone: 'cyan',
      });
    }
    for (const iss of issues) {
      if (iss.includes('缺少可验证成果指标')) {
        if (metricIssueAlreadyListed) continue;
        metricIssueAlreadyListed = true;
        dedupedDiagnostics.push({ tag: '缺量化指标', detail: iss, tone: 'orange' });
      } else if (iss.includes('被动职责词') && diagnostic?.weakVerbMatched) {
        dedupedDiagnostics.push({
          tag: `弱动词「${diagnostic.weakVerbMatched}」`,
          detail: iss,
          tone: 'orange',
        });
      } else if (iss.includes('缺少高力度行动动词')) {
        dedupedDiagnostics.push({ tag: '缺强行动动词', detail: iss, tone: 'orange' });
      } else if (iss.includes('主观模糊词')) {
        dedupedDiagnostics.push({ tag: '含模糊词', detail: iss, tone: 'orange' });
      } else if (iss.includes('信息密度偏低')) {
        dedupedDiagnostics.push({ tag: '信息密度偏低', detail: iss, tone: 'orange' });
      } else if (iss.includes('单条偏长')) {
        dedupedDiagnostics.push({ tag: '单条偏长', detail: iss, tone: 'orange' });
      } else {
        dedupedDiagnostics.push({
          tag: iss.length > 14 ? `${iss.slice(0, 14)}…` : iss,
          detail: iss,
          tone: 'orange',
        });
      }
    }
    if (!metricIssueAlreadyListed && diagnostic !== undefined && !diagnostic.hasMetric) {
      dedupedDiagnostics.push({
        tag: '缺量化指标',
        detail: '缺量化指标 · 可补充提升 % / 耗时 / 规模',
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

    const handleAdoptQuantOption = () => {
      if (!selectedQuantOption) return;
      const meta = QUANT_DIMENSION_META[quantDimension];
      const cleanLabel = quantMetricLabel.trim() || meta.defaultMetricLabel;
      const verifiedFact = {
        targetRef: factTargetRef || bullet.id,
        factText: selectedQuantOption.verifiedFactText,
        question: `4 维量化挖掘（${meta.label} · ${cleanLabel}）`,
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

    const runByokOptimize = async (bypassCache = false) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLoading(true);
      setErrorState(null);
      setLocalProposal(null);
      try {
        const res = await optimizeSingleBulletWithByok({
          config: byokConfig,
          bulletText: bullet.text,
          contextTitle,
          techStack,
          targetRole,
          targetJd,
          framework,
          locale,
          targetProfile,
          diagnosticIssues: issues,
          missingJdKeywords,
          verifiedFacts,
          signal: controller.signal,
          bypassCache,
        });
        if (!controller.signal.aborted) {
          setProposal(res);
        }
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        if (err instanceof ByokClientError) {
          setErrorState({ message: err.message, fix: err.actionableFix });
        } else {
          setErrorState({
            message: err instanceof Error ? err.message : '改写请求失败，请检查模型配置。',
          });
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
      setProposal(null);
      const candidates = buildMultiStyleLocalRewrites({
        bulletText: bullet.text,
        targetProfile,
        techStack,
        verifiedFacts,
        bulletId: bullet.id,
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
      setLocalProposal({
        candidates,
        activeStyle: initialStyle,
        sourceText: bullet.text,
        framework,
      });
    };

    const activeLocalCandidate = localProposal
      ? (localProposal.candidates.find((c) => c.style === localProposal.activeStyle) ??
        localProposal.candidates[0] ??
        null)
      : null;

    const localHasManualEdits = Boolean(
      localProposal && bullet.text !== localProposal.sourceText
    );
    const localNeedsQuantBridge = Boolean(
      activeLocalCandidate &&
        !METRIC_REGEX.test(activeLocalCandidate.rewrittenText) &&
        !hasMetricPlaceholder
    );
    const proposalHasManualEdits = Boolean(
      proposal && bullet.text.trim() !== proposal.originalText.trim()
    );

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
              {score} 分
            </Chip>
            {bullet.methodologyTag && bullet.methodologyTag !== 'RAW' ? (
              <Chip color="purple" variant="caption">
                {bullet.methodologyTag}
              </Chip>
            ) : null}
            <SegmentedControl
              aria-label="选择改写方法论"
              selectedKeys={[framework]}
              onSelectionChange={(keys) => {
                const first = Array.from(keys)[0];
                if (first) setFramework(String(first) as 'XYZ' | 'STAR' | 'CAR');
              }}
            >
              <SegmentedControlItem id="XYZ" className="px-1.5 py-0.5 text-caption-2-medium">
                XYZ
              </SegmentedControlItem>
              <SegmentedControlItem id="STAR" className="px-1.5 py-0.5 text-caption-2-medium">
                STAR
              </SegmentedControlItem>
              <SegmentedControlItem id="CAR" className="px-1.5 py-0.5 text-caption-2-medium">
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
                aria-label="上移要点"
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
                aria-label="下移要点"
                onClick={onMoveDown}
                className="text-text-secondary hover:text-text-primary"
              />
            ) : null}

            <Button
              iconOnly
              variant="secondary"
              size="xs"
              leadingIcon={RiDeleteBinLine}
              aria-label="删除此条要点"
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
                    {dedupedDiagnostics.length} 项可优化：
                    {dedupedDiagnostics.map((d) => d.tag).join(' · ')}
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-0.5 text-caption-2-medium opacity-85">
                  <span>{issuesExpanded ? '收起' : '建议'}</span>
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
                  去量化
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
                    {diagnostic.suggestion}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        <Textarea
          aria-label={`编辑履历要点：${contextTitle}`}
          size="small"
          rows={2}
          autoResize
          showCount
          value={bullet.text}
          onChange={(val) => onUpdateText(val)}
          placeholder="使用强行动动词开头，写清技术/业务手段与可量化结果…"
        />

        {/* Inline 4-Dimension Quantification Coach Micro-Drawer */}
        {quantDrawerOpen ? (
          <section
            aria-label="引导式 4 维量化挖掘器"
            className="space-y-2.5 rounded-xl border border-accent-500/30 bg-background-primary-default p-3 text-caption-1-regular"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <RiBarChart2Line className="size-4 shrink-0 text-accent-600" aria-hidden />
                <span className="text-body-2-semibold text-text-primary">4 维量化挖掘器</span>
                <Chip color="blue" variant="caption">
                  推荐：{QUANT_DIMENSION_META[recommendedQuantDim].shortLabel}
                </Chip>
              </div>
              <Button
                iconOnly
                variant="ghost"
                size="xs"
                leadingIcon={RiCloseLine}
                aria-label="收起量化挖掘器"
                onClick={() => setQuantDrawerOpen(false)}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <SegmentedControl
                aria-label="选择量化挖掘维度"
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
                    {QUANT_DIMENSION_META[dim].shortLabel}
                    {dim === recommendedQuantDim ? ' · 荐' : ''}
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>

              <SegmentedControl
                aria-label="选择数值换算模式"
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
                  前后对比
                </SegmentedControlItem>
                <SegmentedControlItem
                  id="single-scale"
                  className="px-2 py-0.5 text-caption-1-medium"
                >
                  单值规模
                </SegmentedControlItem>
              </SegmentedControl>
            </div>

            <p className="text-caption-1-regular text-text-secondary">
              {activeDimMeta.promptQuestion}
            </p>

            {isCampusStage ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-caption-2-medium text-text-tertiary">校招代理指标模板：</span>
                {CAMPUS_PROXY_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setQuantDimension(preset.dimension);
                      setQuantMode(preset.mode);
                      setQuantMetricLabel(preset.metricLabel);
                      setQuantUnit(preset.unit);
                      setSelectedQuantOptionId(null);
                    }}
                    className="cursor-pointer rounded-md border border-border-button-default bg-background-secondary-default px-2 py-0.5 text-caption-2-medium text-text-secondary transition-colors outline-none hover:border-border-button-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <Input
                  label="指标口径"
                  size="small"
                  value={quantMetricLabel}
                  onChange={setQuantMetricLabel}
                  placeholder={activeDimMeta.defaultMetricLabel}
                />
              </div>

              <div className="sm:col-span-3">
                <Select
                  label="单位"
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
                    <SelectItem key={u.value} id={u.value} textValue={u.label}>
                      {u.label}
                    </SelectItem>
                  ))}
                </Select>
              </div>

              {quantMode === 'before-after' ? (
                <>
                  <div className="sm:col-span-2">
                    <NumberField
                      key={`before-${quantFieldResetKey}`}
                      label="改造前"
                      size="small"
                      hideSteppers
                      minValue={0}
                      placeholder="实测原值"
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
                      label="改造后"
                      size="small"
                      hideSteppers
                      minValue={0}
                      placeholder="实测新值"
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
                    label="真实数值"
                    size="small"
                    hideSteppers
                    minValue={0}
                    placeholder="填写可核实规模数"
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
                在职脱敏（优先输出相对变化比例，隐藏敏感绝对基数）
              </Checkbox>
              <span className="text-caption-2-regular text-text-tertiary">
                {activeDimMeta.exampleHint}
              </span>
            </div>

            {quantOptions.length === 0 ? (
              <div className="rounded-lg border border-separator-border bg-background-secondary-default px-2.5 py-2 text-caption-1-regular text-text-tertiary">
                {quantMode === 'before-after'
                  ? '请填入真实有效的「改造前」（> 0）与「改造后」数值，系统将自动换算精确比例 / 倍数 / 百分点 (pp)，绝不预设假数字。'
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
                              已选中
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
                        融合后完整要点预览
                      </span>
                      <Chip color="lime" variant="caption" className="gap-1">
                        <RiShieldCheckLine className="size-3 shrink-0" aria-hidden />
                        <span>同步写入已核实事实库 · Risk Guard 绿灯</span>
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
                取消
              </Button>
              <Button
                variant="primary"
                size="xs"
                leadingIcon={RiCheckLine}
                disabled={!selectedQuantOption}
                onClick={handleAdoptQuantOption}
              >
                融合采纳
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
              去配置 BYOK
            </Button>
          </div>
        ) : null}

        {/* Zero-Key 3-Style Rewrite Comparison Lab */}
        {localProposal && activeLocalCandidate ? (
          <div className="space-y-2 rounded-xl border border-separator-border bg-background-primary-default p-3 text-caption-1-regular">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="group"
                aria-label="离线三风格重铸切换"
                className="flex flex-wrap items-center gap-1"
              >
                {localProposal.candidates.map((cand) => {
                  const isActive = cand.style === activeLocalCandidate.style;
                  const shortName =
                    cand.style === 'impact-xyz'
                      ? isEnLocale
                        ? 'Impact'
                        : '结果前置'
                      : cand.style === 'method-car'
                        ? isEnLocale
                          ? 'Method'
                          : '方法纵深'
                        : isEnLocale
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
                        {formatCharDeltaBadge(cand.charDelta, isEnLocale)}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {activeLocalCandidate.riskClean ? (
                  <Chip color="lime" variant="caption" className="gap-1">
                    <RiShieldCheckLine className="size-3 shrink-0" aria-hidden />
                    <span>零越权 · Risk Clean</span>
                  </Chip>
                ) : (
                  <Chip color="orange" variant="caption" className="gap-1">
                    <RiShieldFlashLine className="size-3 shrink-0" aria-hidden />
                    <span>需人工复核</span>
                  </Chip>
                )}
                {localHasManualEdits ? (
                  <Chip color="soft" variant="caption">
                    已手动微调 · 保留对照
                  </Chip>
                ) : null}
              </div>
            </div>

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
                  补充真实量化数据
                </Button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-1.5">
              {localHasManualEdits ? (
                <Button
                  variant="ghost"
                  size="xs"
                  leadingIcon={RiRefreshLine}
                  onClick={runLocalSuggestion}
                >
                  基于新正文重算
                </Button>
              ) : null}
              <Button variant="secondary" size="xs" onClick={() => setLocalProposal(null)}>
                {isEnUi ? 'Dismiss' : '关闭参考'}
              </Button>
              <Button
                variant="primary"
                size="xs"
                leadingIcon={RiCheckLine}
                disabled={!activeLocalCandidate.riskClean || !activeLocalCandidate.rewrittenText.trim()}
                onClick={() => {
                  if (onAdoptRewrite) {
                    onAdoptRewrite(activeLocalCandidate.rewrittenText, localProposal.framework);
                  } else {
                    onUpdateText(activeLocalCandidate.rewrittenText, localProposal.framework);
                  }
                  setLocalProposal(null);
                  triggerAdoptFlash();
                }}
              >
                {localHasManualEdits
                  ? isEnUi
                    ? 'Re-apply'
                    : '重新采纳'
                  : isEnUi
                    ? 'Apply'
                    : '采纳'}
              </Button>
            </div>
          </div>
        ) : null}

        {proposal ? (
          <div
            className={cx(
              'space-y-2 rounded-xl border bg-background-primary-default p-3 text-caption-1-regular shadow-xs',
              proposal.riskWarnings?.length || proposal.unverifiedNumbers?.length
                ? 'border-status-rose-text/40'
                : 'border-accent-500/35'
            )}
          >
            {proposal.riskWarnings?.length || proposal.unverifiedNumbers?.length ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-status-rose-text/30 bg-status-rose-background/45 px-2.5 py-2 text-caption-1-regular text-status-rose-text"
              >
                <RiShieldFlashLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-body-2-medium text-status-rose-text">
                    <span>Risk Guard 提醒：检测到未核实数字，请人工确认真实性后再采纳</span>
                  </div>
                  {proposal.unverifiedNumbers && proposal.unverifiedNumbers.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-text-secondary">未核实数值：</span>
                      {proposal.unverifiedNumbers.map((num) => (
                        <Chip key={num} color="orange" variant="caption">
                          {num}
                        </Chip>
                      ))}
                    </div>
                  ) : null}
                  {proposal.riskWarnings && proposal.riskWarnings.length > 0 ? (
                    <ul className="space-y-0.5 text-text-secondary">
                      {proposal.riskWarnings.map((warning, idx) => (
                        <li key={idx} className="flex items-start gap-1">
                          <RiAlertLine className="mt-0.5 size-3.5 shrink-0 text-status-orange-text" aria-hidden />
                          <span>{warning}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Chip color="blue" variant="caption">
                  {proposal.frameworkApplied} 改写
                </Chip>
                {proposalHasManualEdits ? (
                  <Chip color="soft" variant="caption">
                    已手动微调 · 保留对照
                  </Chip>
                ) : null}
                {!proposal.fromDeterministicCache && proposal.latencyMs > 0 ? (
                  <span className="text-caption-2-regular tabular-nums text-text-tertiary">
                    {(proposal.latencyMs / 1000).toFixed(1)}s
                  </span>
                ) : null}
              </div>
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={RiRefreshLine}
                onClick={() => runByokOptimize(true)}
              >
                重试
              </Button>
            </div>

            <div className="rounded-lg bg-background-secondary-default p-2.5 leading-relaxed">
              {proposal.diffTokens.map((tok, i) => (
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

            <div className="text-text-secondary">{proposal.rationale}</div>

            {proposal.jdKeywordsAligned.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-text-tertiary">对齐词：</span>
                {proposal.jdKeywordsAligned.map((k) => (
                  <Chip key={k} color="lime" variant="caption">
                    {k}
                  </Chip>
                ))}
              </div>
            ) : null}

            {proposal.missingMetricPlaceholders.length > 0 ? (
              <div className="rounded-lg border border-status-orange-text/20 bg-status-orange-background/50 px-2.5 py-1.5 text-status-orange-text">
                请将 [待补充指标] 替换为真实数据（{proposal.missingMetricPlaceholders.join('；')}）
              </div>
            ) : null}

            <div className="flex justify-end gap-1.5 pt-1">
              <Button variant="secondary" size="xs" onClick={() => setProposal(null)}>
                {isEnUi ? 'Dismiss' : '关闭参考'}
              </Button>
              <Button
                variant="primary"
                size="xs"
                leadingIcon={RiCheckLine}
                onClick={() => {
                  if (onAdoptRewrite) {
                    onAdoptRewrite(proposal.rewrittenText, proposal.frameworkApplied);
                  } else {
                    onUpdateText(proposal.rewrittenText, proposal.frameworkApplied);
                  }
                  setProposal(null);
                  triggerAdoptFlash();
                }}
              >
                {proposalHasManualEdits
                  ? isEnUi
                    ? 'Re-apply'
                    : '重新采纳'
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
