import React, { memo, useEffect, useRef, useState } from 'react';
import {
  RiAlertLine,
  RiArrowDownLine,
  RiArrowUpLine,
  RiCheckLine,
  RiDeleteBinLine,
  RiErrorWarningLine,
  RiLoader4Line,
  RiMagicLine,
  RiRefreshLine,
  RiShieldFlashLine,
  RiSparkling2Line,
  RiStopCircleLine,
} from '@remixicon/react';
import type { BulletItem, ResumeLocale, TargetProfile, VerifiedFact } from '@/core/resumeSchema';
import type { ByokConfig } from '@/byok/byokClient';
import { ByokClientError } from '@/byok/byokClient';
import type { BulletDiagnosticItem } from '@/methodology/resumeAuditEngine';
import {
  buildLocalDeterministicRewriteSuggestion,
  optimizeSingleBulletWithByok,
  type SingleBulletRewriteResult,
} from '@/methodology/resumeOptimizer';
import { Textarea } from '@/components/base/textarea/textarea';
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
  byokConfig: ByokConfig;
  verifiedFacts?: VerifiedFact[];
  isHighlighted?: boolean;
  onUpdateText: (nextText: string, tag?: BulletItem['methodologyTag']) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onDelete: () => void;
  onOpenByokModal: () => void;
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
    byokConfig,
    verifiedFacts,
    isHighlighted,
    onUpdateText,
    onMoveUp,
    onMoveDown,
    onDelete,
    onOpenByokModal,
  }) => {
    const [framework, setFramework] = useState<'XYZ' | 'STAR' | 'CAR'>(
      bullet.methodologyTag && bullet.methodologyTag !== 'RAW'
        ? bullet.methodologyTag
        : recommendedFramework
    );
    const [loading, setLoading] = useState(false);
    const [errorState, setErrorState] = useState<{ message: string; fix?: string } | null>(null);
    const [proposal, setProposal] = useState<SingleBulletRewriteResult | null>(null);
    const [localProposal, setLocalProposal] = useState<{
      rewrittenText: string;
      rationale: string;
      diffTokens: SingleBulletRewriteResult['diffTokens'];
    } | null>(null);
    const abortControllerRef = useRef<AbortController | null>(null);

    // Abort any in-flight request when bullet switches or row unmounts
    useEffect(() => {
      return () => {
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
      };
    }, [bullet.id]);

    // Sync framework and clear stale diff proposals when bullet content/id changes or undo occurs
    useEffect(() => {
      setFramework(
        bullet.methodologyTag && bullet.methodologyTag !== 'RAW'
          ? bullet.methodologyTag
          : recommendedFramework
      );
      setProposal(null);
      setLocalProposal(null);
      setErrorState(null);
    }, [bullet.id, bullet.text, bullet.methodologyTag, recommendedFramework]);

    const score = diagnostic?.score ?? 80;
    const issues = diagnostic?.issues || [];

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
      setLocalProposal(
        buildLocalDeterministicRewriteSuggestion({
          bulletText: bullet.text,
          targetProfile,
          framework,
          locale,
        })
      );
    };

    return (
      <div
        id={`bullet-row-${bullet.id}`}
        className={cx(
          'space-y-2 rounded-2xl border p-3 transition-colors',
          isHighlighted
            ? 'border-accent-500 bg-status-blue-background/25 ring-2 ring-accent-500/30'
            : 'border-separator-border bg-background-secondary-default/70'
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <Chip
              color={score >= 85 ? 'lime' : score >= 70 ? 'blue' : 'orange'}
              variant="caption"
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

          <div className="flex items-center gap-1">
            <Button
              variant="secondary"
              size="xs"
              leadingIcon={RiMagicLine}
              onClick={runLocalSuggestion}
            >
              速改
            </Button>

            <Button
              variant="primary"
              size="xs"
              disabled={loading || !bullet.text.trim()}
              leadingIcon={loading ? RiLoader4Line : RiSparkling2Line}
              onClick={() => runByokOptimize(false)}
            >
              {loading ? '精修中…' : 'AI 精修'}
            </Button>

            {loading ? (
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={RiStopCircleLine}
                onClick={cancelByokOptimize}
              >
                取消
              </Button>
            ) : null}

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

        {/* Display ALL detected diagnostic issues so nothing is hidden */}
        {issues.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {issues.map((iss, idx) => (
              <Chip key={idx} color="orange" variant="caption" className="whitespace-normal text-start">
                {iss}
              </Chip>
            ))}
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

        {localProposal ? (
          <div className="space-y-2 rounded-xl border border-separator-border bg-background-primary-default p-3 text-caption-1-regular">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-text-primary">本地建议</span>
              <span className="truncate text-text-tertiary">{localProposal.rationale}</span>
            </div>
            <div className="rounded-lg bg-background-secondary-default p-2 leading-relaxed">
              {localProposal.diffTokens.map((tok, i) => (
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
            <div className="flex justify-end gap-1.5">
              <Button variant="secondary" size="xs" onClick={() => setLocalProposal(null)}>
                放弃
              </Button>
              <Button
                variant="primary"
                size="xs"
                leadingIcon={RiCheckLine}
                onClick={() => {
                  onUpdateText(localProposal.rewrittenText, framework);
                  setLocalProposal(null);
                }}
              >
                采纳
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
                {!proposal.fromDeterministicCache && proposal.latencyMs > 0 ? (
                  <span className="text-caption-2-regular text-text-tertiary">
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
                取消
              </Button>
              <Button
                variant="primary"
                size="xs"
                leadingIcon={RiCheckLine}
                onClick={() => {
                  onUpdateText(proposal.rewrittenText, proposal.frameworkApplied);
                  setProposal(null);
                }}
              >
                采纳
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }
);

BulletEditorRow.displayName = 'BulletEditorRow';
