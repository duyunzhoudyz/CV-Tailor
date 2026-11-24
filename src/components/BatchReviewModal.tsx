import React, { useEffect, useState } from 'react';
import { RiAlertLine, RiCheckLine, RiShieldFlashLine, RiSparkling2Line } from '@remixicon/react';
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/base/modal/modal';
import { Button } from '@/components/base/buttons/button';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { Chip } from '@/components/base/badges/chip';
import { cx } from '@/utils/cx';
import type { BatchPolishResult } from '@/methodology/resumeOptimizer';

interface BatchReviewModalProps {
  proposal: BatchPolishResult | null;
  onApplySelected: (selection: {
    applySummary: boolean;
    selectedBulletIds: string[];
  }) => void;
  onClose: () => void;
}

/**
 * Replaces the old blind one-click batch banner with an item-by-item Diff review modal
 * where the user can inspect every word change and selectively adopt or skip each bullet.
 */
export const BatchReviewModal: React.FC<BatchReviewModalProps> = ({
  proposal,
  onApplySelected,
  onClose,
}) => {
  const [applySummary, setApplySummary] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (proposal) {
      setApplySummary(proposal.summaryDefaultChecked !== false);
      setSelectedIds(
        new Set(
          proposal.detailedUpdates
            .filter((u) => u.defaultChecked !== false)
            .map((u) => u.bulletId)
        )
      );
    }
  }, [proposal]);

  if (!proposal) return null;

  const flaggedBulletCount = proposal.detailedUpdates.filter(
    (u) =>
      u.defaultChecked === false ||
      (u.unverifiedNumbers && u.unverifiedNumbers.length > 0) ||
      (u.riskWarnings && u.riskWarnings.length > 0)
  ).length;
  const summaryHasRisk =
    proposal.summaryDefaultChecked === false ||
    Boolean(proposal.summaryUnverifiedNumbers && proposal.summaryUnverifiedNumbers.length > 0) ||
    Boolean(proposal.summaryRiskWarnings && proposal.summaryRiskWarnings.length > 0);
  const totalRiskCount = flaggedBulletCount + (summaryHasRisk ? 1 : 0);

  const toggleBullet = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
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
        title="全篇精修审阅"
        description={`勾选需要采纳的改写项（1 条优势 + ${proposal.detailedUpdates.length} 条要点）`}
        closeLabel="关闭批改审阅弹窗"
      />

      <ModalBody className="space-y-4">
        {totalRiskCount > 0 ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-status-rose-text/30 bg-status-rose-background/40 p-3 text-caption-1-regular text-status-rose-text"
          >
            <RiShieldFlashLine className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="space-y-0.5">
              <p className="text-body-2-medium text-status-rose-text">
                Risk Guard 已拦截 {totalRiskCount} 处疑似新增未核实数字，已自动设为默认不勾选
              </p>
              <p className="text-caption-1-regular text-text-secondary">
                请对照原文与已核实事实确认无虚构数据后，再手动勾选采纳。
              </p>
            </div>
          </div>
        ) : null}

        {/* Summary Diff Card */}
        <div
          className={cx(
            'space-y-2 rounded-2xl border bg-background-secondary-default p-3.5',
            summaryHasRisk ? 'border-status-rose-text/40' : 'border-border-button-default'
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Checkbox isSelected={applySummary} onChange={setApplySummary}>
              <span className="text-body-medium text-text-primary">个人优势</span>
            </Checkbox>
            <div className="flex flex-wrap items-center gap-1.5">
              {summaryHasRisk ? (
                <Chip color="rose" variant="caption">
                  Risk Guard · 未核实数字
                </Chip>
              ) : null}
              <Chip color="purple" variant="caption">
                摘要
              </Chip>
            </div>
          </div>
          {summaryHasRisk ? (
            <div className="flex items-start gap-1.5 rounded-xl border border-status-orange-text/25 bg-status-orange-background/40 px-2.5 py-2 text-caption-1-regular text-status-orange-text">
              <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {proposal.summaryUnverifiedNumbers && proposal.summaryUnverifiedNumbers.length > 0
                  ? `Risk Guard：检测到原文及已核实事实中未出现的新数字：${proposal.summaryUnverifiedNumbers.join('、')}，默认不勾选，请人工核实后再采纳`
                  : proposal.summaryRiskWarnings?.join('；')}
              </span>
            </div>
          ) : null}
          <div className="rounded-xl bg-background-primary-default p-3 text-body-2-regular leading-relaxed">
            {proposal.summaryDiffTokens.map((tok, i) => (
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
          <p className="text-caption-1-regular text-text-secondary">
            优化说明：{proposal.summaryRationale}
          </p>
        </div>

        {/* Per-Bullet Diff Cards */}
        <div className="space-y-3">
          {proposal.detailedUpdates.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border-button-default p-4 text-center text-body-2-regular text-text-tertiary">
              本次未匹配到需改写的经历要点（当前要点已达标，或模型返回的条目 ID 未对齐，可重试或单条精修）。
            </div>
          ) : null}
          {proposal.detailedUpdates.map((item) => {
            const checked = selectedIds.has(item.bulletId);
            const hasUnverifiedNums = Boolean(
              item.unverifiedNumbers && item.unverifiedNumbers.length > 0
            );
            const hasWarnings = Boolean(item.riskWarnings && item.riskWarnings.length > 0);
            const hasRisk = item.defaultChecked === false || hasUnverifiedNums || hasWarnings;
            return (
              <div
                key={item.bulletId}
                className={cx(
                  'space-y-2 rounded-2xl border bg-background-secondary-default p-3.5',
                  hasRisk ? 'border-status-rose-text/40' : 'border-border-button-default'
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Checkbox
                    isSelected={checked}
                    onChange={(next) => toggleBullet(item.bulletId, next)}
                  >
                    <span className="text-body-2-medium text-text-primary">
                      {item.contextTitle}
                    </span>
                  </Checkbox>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {hasRisk ? (
                      <Chip color="rose" variant="caption">
                        Risk Guard · 未核实数字
                      </Chip>
                    ) : null}
                    <Chip color="blue" variant="caption">
                      {item.frameworkApplied}
                    </Chip>
                  </div>
                </div>

                {hasRisk ? (
                  <div className="flex items-start gap-1.5 rounded-xl border border-status-rose-text/25 bg-status-rose-background/40 px-2.5 py-2 text-caption-1-regular text-status-rose-text">
                    <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <div className="space-y-0.5">
                      <p>
                        {hasUnverifiedNums
                          ? `Risk Guard：检测到原文及已核实事实中未出现的新数字：${item.unverifiedNumbers!.join('、')}，默认不勾选，请人工核实后再采纳`
                          : item.riskWarnings?.join('；')}
                      </p>
                      {hasUnverifiedNums && hasWarnings ? (
                        <p className="text-text-secondary">
                          {item.riskWarnings!.join('；')}
                        </p>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                <div className="rounded-xl bg-background-primary-default p-3 text-body-2-regular leading-relaxed">
                  {item.diffTokens.map((tok, i) => (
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

                <p className="text-caption-1-regular text-text-secondary">
                  优化说明：{item.rationale}
                </p>
              </div>
            );
          })}
        </div>
      </ModalBody>

      <ModalFooter>
        <Button variant="secondary" onClick={onClose}>
          全部放弃
        </Button>
        <Button
          variant="primary"
          leadingIcon={RiCheckLine}
          disabled={!applySummary && selectedIds.size === 0}
          onClick={() =>
            onApplySelected({
              applySummary,
              selectedBulletIds: Array.from(selectedIds),
            })
          }
        >
          采纳已选 ({(applySummary ? 1 : 0) + selectedIds.size})
        </Button>
      </ModalFooter>
    </Modal>
  );
};
