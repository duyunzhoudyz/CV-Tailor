import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  RiArrowDownSLine,
  RiArrowRightLine,
  RiBriefcase4Line,
  RiCodeBoxLine,
  RiCrosshair2Line,
  RiFolder3Line,
  RiGraduationCapLine,
  RiMagicLine,
  RiPulseLine,
  RiStackLine,
  RiUser3Line,
} from '@remixicon/react';
import type {
  CareerStage,
  ExtensionBlockKind,
  ResumeDocument,
  RoleCategory,
} from '@/core/resumeSchema';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import type { AuditTargetRef, ResumeAuditReport } from '@/methodology/resumeAuditEngine';
import type { ByokConfig } from '@/byok/byokClient';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { cx } from '@/utils/cx';
import { AudienceTrackBar } from './editor/AudienceTrackBar';
import { ExtensionBlocksSection } from './editor/ExtensionBlocksSection';
import { TargetProfileSection } from './editor/TargetProfileSection';
import { BasicsSection } from './editor/BasicsSection';
import { ExperienceAndProjectsSection } from './editor/ExperienceAndProjectsSection';
import { SkillsEducationSection } from './editor/SkillsEducationSection';

export type EditorSectionKey =
  | 'target'
  | 'basics'
  | 'experience'
  | 'projects'
  | 'skills'
  | 'education';

export type FocusTargetEvent = AuditTargetRef & { seq?: number };

export interface ResumeEditorPanelProps {
  document: ResumeDocument;
  audit: ResumeAuditReport;
  byokConfig: ByokConfig;
  avatarUrl?: string | null;
  onAvatarChange?: (nextUrl: string | null) => void;
  focusTarget?: FocusTargetEvent | null;
  onConsumeFocusTarget?: () => void;
  onChangeDocument: (next: ResumeDocument, options?: { coalesce?: boolean }) => void;
  onApplyStageStrategy: (stage: CareerStage, roleCategory: RoleCategory) => void;
  onRequestOpenByok: () => void;
  uiLanguage?: UiLocale;
  initialSection?: EditorSectionKey;
  controlledSection?: EditorSectionKey;
  onSectionChange?: (section: EditorSectionKey) => void;
  auditScore?: number;
  highPriorityIssueCount?: number;
  onQuickBatchTry?: () => void;
  hasUsableByok?: boolean;
  onJumpToClinic?: () => void;
  scoreDeltaBadge?: number | null;
}

export const ResumeEditorPanel = React.memo(function ResumeEditorPanel(props: ResumeEditorPanelProps) {
  // The studio creates inline handlers when unrelated overlays toggle. Forward the latest
  // committed handlers without changing the identities seen by the editor tree.
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  }, [props]);
  const handlers = useMemo(() => ({
    onConsumeFocusTarget: () => latest.current.onConsumeFocusTarget?.(),
    onChangeDocument: (...args: Parameters<ResumeEditorPanelProps['onChangeDocument']>) =>
      latest.current.onChangeDocument(...args),
    onApplyStageStrategy: (...args: Parameters<ResumeEditorPanelProps['onApplyStageStrategy']>) =>
      latest.current.onApplyStageStrategy(...args),
    onRequestOpenByok: () => latest.current.onRequestOpenByok(),
    onJumpToClinic: () => latest.current.onJumpToClinic?.(),
  }), []);
  return (
    <ResumeEditorContent
      {...props}
      {...handlers}
      onJumpToClinic={props.onJumpToClinic ? handlers.onJumpToClinic : undefined}
    />
  );
});

/**
 * Single-focus section switcher: shows ONE focused editing card at a time instead of stacking
 * 6 expanded accordions, keeping visual density low and eliminating endless scroll walls.
 */
const ResumeEditorContent = React.memo(function ResumeEditorContent({
  document: doc,
  audit,
  byokConfig,
  avatarUrl,
  onAvatarChange,
  focusTarget,
  onConsumeFocusTarget,
  onChangeDocument,
  onApplyStageStrategy,
  onRequestOpenByok,
  uiLanguage,
  initialSection,
  controlledSection,
  onSectionChange,
  auditScore,
  highPriorityIssueCount,
  onQuickBatchTry,
  hasUsableByok,
  onJumpToClinic,
  scoreDeltaBadge,
}: ResumeEditorPanelProps) {
  const i18n = useOptionalI18n();
  const effectiveUiLanguage: UiLocale = uiLanguage ?? i18n?.locale ?? 'zh-CN';
  const isEnUi = effectiveUiLanguage === 'en-US';
  const [uncontrolledSection, setUncontrolledSection] = useState<EditorSectionKey>(
    initialSection ?? 'basics'
  );
  const [extensionBlocksExpandedOverride, setExtensionBlocksExpandedOverride] = useState<boolean | null>(null);
  const [focusBlockRequest, setFocusBlockRequest] = useState<{
    kind: ExtensionBlockKind;
    seq?: number;
  } | null>(null);
  const [activeHighlight, setActiveHighlight] = useState<{
    bulletId?: string;
    itemId?: string;
  } | null>(null);
  const lastHandledFocusRef = useRef<FocusTargetEvent | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSectionChangeRef = useRef(onSectionChange);
  onSectionChangeRef.current = onSectionChange;
  const onConsumeFocusTargetRef = useRef(onConsumeFocusTarget);
  onConsumeFocusTargetRef.current = onConsumeFocusTarget;
  const controlledSectionRef = useRef(controlledSection);
  controlledSectionRef.current = controlledSection;

  const activeSection: EditorSectionKey = controlledSection ?? uncontrolledSection;

  const cancelPendingFocusScroll = () => {
    if (scrollTimerRef.current !== null) {
      clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = null;
    }
  };

  const selectSection = (next: EditorSectionKey) => {
    cancelPendingFocusScroll();
    setActiveHighlight(null);
    onConsumeFocusTargetRef.current?.();
    if (controlledSection === undefined) {
      setUncontrolledSection(next);
    }
    onSectionChange?.(next);
  };

  useEffect(() => {
    return () => cancelPendingFocusScroll();
  }, []);

  // One-shot consumption of focusTarget: switches section & scrolls only once per incoming target event,
  // never snapping back when the user manually chooses another section afterwards.
  useEffect(() => {
    if (!focusTarget || lastHandledFocusRef.current === focusTarget) return;
    lastHandledFocusRef.current = focusTarget;
    if (focusTarget.section !== 'layout') {
      const extensionPrefix = 'extension:';
      const targetExtensionKind = focusTarget.itemId?.startsWith(extensionPrefix)
        ? (focusTarget.itemId.slice(extensionPrefix.length) as ExtensionBlockKind)
        : null;
      const sec: EditorSectionKey = targetExtensionKind
        ? 'education'
        : (focusTarget.section as EditorSectionKey);
      if (controlledSectionRef.current === undefined) {
        setUncontrolledSection(sec);
      }
      onSectionChangeRef.current?.(sec);
      if (targetExtensionKind) {
        setExtensionBlocksExpandedOverride(true);
        setFocusBlockRequest({ kind: targetExtensionKind, seq: focusTarget.seq });
        setActiveHighlight(null);
      } else {
        setActiveHighlight(
          focusTarget.bulletId || focusTarget.itemId
            ? { bulletId: focusTarget.bulletId, itemId: focusTarget.itemId }
            : null
        );
      }
      cancelPendingFocusScroll();
      scrollTimerRef.current = setTimeout(() => {
        scrollTimerRef.current = null;
        if (targetExtensionKind) {
          const targetEl =
            document.querySelector<HTMLElement>(
              `[data-testid="extension-block-${targetExtensionKind}"]`
            ) ??
            document.querySelector<HTMLElement>(
              `[data-add-block-kind="${targetExtensionKind}"]`
            ) ??
            document.querySelector<HTMLElement>(
              '[data-testid="editor-extension-blocks-disclosure"]'
            );
          targetEl?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
          if (targetEl?.matches('[data-add-block-kind]')) {
            targetEl.focus?.({ preventScroll: true });
          }
          return;
        }
        const elId = focusTarget.bulletId
          ? `bullet-row-${focusTarget.bulletId}`
          : focusTarget.itemId
            ? `item-card-${focusTarget.itemId}`
            : `editor-sec-${sec}`;
        const el = document.getElementById(elId);
        el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      }, 140);
    }
    onConsumeFocusTargetRef.current?.();
  }, [focusTarget]);

  const sections: Array<{
    id: EditorSectionKey;
    label: string;
    icon: typeof RiUser3Line;
    count?: number;
  }> = [
    { id: 'basics', label: isEnUi ? 'Basics' : '基础', icon: RiUser3Line },
    { id: 'target', label: isEnUi ? 'Target·JD' : '定位·JD', icon: RiCrosshair2Line },
    {
      id: 'experience',
      label: isEnUi ? 'Experience' : '经历',
      icon: RiBriefcase4Line,
      count: doc.experience.length,
    },
    {
      id: 'projects',
      label: isEnUi ? 'Projects' : '项目',
      icon: RiFolder3Line,
      count: doc.projects.length,
    },
    {
      id: 'skills',
      label: isEnUi ? 'Skills' : '技能',
      icon: RiCodeBoxLine,
      count: doc.skills.length,
    },
    {
      id: 'education',
      label: isEnUi ? 'Education' : '教育',
      icon: RiGraduationCapLine,
      count: doc.education.length,
    },
  ];

  const flatContainer = activeSection === 'experience' || activeSection === 'projects';
  const roundedScore = typeof auditScore === 'number' ? Math.round(auditScore) : null;
  const issueCount =
    typeof highPriorityIssueCount === 'number' ? Math.max(0, Math.round(highPriorityIssueCount)) : null;
  const activeExtensionBlockCount = (doc.extensionBlocks ?? []).length;
  const hasCustomSectionSlots = Boolean(doc.layout.sectionSlots && doc.layout.sectionSlots.length > 0);
  const isExtensionBlocksOpen =
    extensionBlocksExpandedOverride !== null
      ? extensionBlocksExpandedOverride
      : activeSection === 'education';

  return (
    <div className="space-y-3">
      {/* Zero-Quiz 1-Row Audience Coordinates & Submission Track Capsule */}
      <AudienceTrackBar
        doc={doc}
        uiLanguage={effectiveUiLanguage}
        onChangeDocument={onChangeDocument}
      />

      {/* Compact 1-Row Diagnostic Pulse Bar */}
      {roundedScore !== null ? (
        <div
          role="group"
          aria-label={isEnUi ? 'Résumé diagnostics' : '简历诊断脉冲条'}
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-separator-border bg-background-primary-default px-3 py-2 shadow-2xs"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <RiPulseLine className="size-4 shrink-0 text-accent-600" aria-hidden />
            <span className="inline-flex items-baseline gap-0.5 tabular-nums">
              <span className="text-body-semibold text-text-primary">{roundedScore}</span>
              <span className="text-caption-2-regular text-text-tertiary">/100</span>
            </span>

            {typeof scoreDeltaBadge === 'number' && scoreDeltaBadge > 0 ? (
              <Chip color="lime" variant="caption" className="py-0.5 tabular-nums">
                +{scoreDeltaBadge}
              </Chip>
            ) : null}

            {issueCount !== null ? (
              onJumpToClinic ? (
                <button
                  type="button"
                  onClick={onJumpToClinic}
                  className="inline-flex min-h-6 min-w-6 cursor-pointer items-center gap-1 rounded-md outline-none transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-border-focus-ring max-sm:min-h-8"
                  title={isEnUi ? 'View clinic details' : '查看体检详情'}
                >
                  <Chip
                    color={issueCount > 0 ? 'orange' : 'lime'}
                    variant="caption"
                    className="py-0.5 tabular-nums"
                  >
                    {issueCount > 0
                      ? isEnUi
                        ? `${issueCount} priority ${issueCount === 1 ? 'fix' : 'fixes'}`
                        : `${issueCount} 项高优待修`
                      : isEnUi
                        ? 'Solid'
                        : '核心项稳健'}
                  </Chip>
                </button>
              ) : (
                <Chip
                  color={issueCount > 0 ? 'orange' : 'lime'}
                  variant="caption"
                  className="py-0.5 tabular-nums"
                >
                  {issueCount > 0
                    ? isEnUi
                      ? `${issueCount} priority ${issueCount === 1 ? 'fix' : 'fixes'}`
                      : `${issueCount} 项高优待修`
                    : isEnUi
                      ? 'Solid'
                      : '核心项稳健'}
                </Chip>
              )
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {onQuickBatchTry ? (
              <Button
                size="xs"
                variant="secondary"
                leadingIcon={RiMagicLine}
                title={
                  isEnUi
                    ? 'Deterministic local offline polish for 3 low-scoring bullets (zero network/AI calls)'
                    : '纯本地确定性规则试修 3 条低分要点，零联网不调用模型'
                }
                onClick={onQuickBatchTry}
                className="border-accent-500/40 bg-status-blue-background/30 text-accent-600 hover:border-accent-500/55 hover:bg-status-blue-background/55"
              >
                {isEnUi ? '0s Offline Try 3' : '0 秒离线试修 3 条'}
              </Button>
            ) : onJumpToClinic ? (
              <Button
                size="xs"
                variant="ghost"
                trailingIcon={RiArrowRightLine}
                onClick={onJumpToClinic}
              >
                {isEnUi ? 'Clinic' : '体检详情'}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Unified Elevated Sub-Navigation Bar (aligned in height, radius & active pill with Clinic) */}
      <div
        role="group"
        aria-label={isEnUi ? 'Editor section navigation' : '编辑分区导航'}
        className="grid grid-cols-3 gap-1 rounded-2xl border border-separator-border bg-background-tertiary-default/65 p-1"
      >
        {sections.map((sec) => {
          const active = activeSection === sec.id;
          return (
            <Button
              key={sec.id}
              variant="ghost"
              size="xs"
              aria-pressed={active}
              leadingIcon={sec.icon}
              onClick={() => selectSection(sec.id)}
              className={cx(
                'h-8 w-full justify-center rounded-xl px-2 transition-[background-color,color,box-shadow]',
                active
                  ? 'bg-background-primary-default text-text-primary shadow-xs ring-1 ring-border-button-default hover:bg-background-primary-default active:bg-background-primary-default'
                  : 'bg-transparent text-text-secondary hover:bg-background-primary-default/60 hover:text-text-primary active:bg-background-primary-default/80'
              )}
            >
              <span className="inline-flex min-w-0 items-center gap-1 truncate">
                <span className="truncate">{sec.label}</span>
                {typeof sec.count === 'number' && sec.count > 0 ? (
                  <span
                    className={cx(
                      'shrink-0 text-caption-2-medium tabular-nums',
                      active ? 'text-accent-600' : 'text-text-tertiary'
                    )}
                  >
                    {sec.count}
                  </span>
                ) : null}
              </span>
            </Button>
          );
        })}
      </div>

      {/* Focused Active Module */}
      <section
        id={`editor-sec-${activeSection}`}
        className={
          flatContainer
            ? 'space-y-3'
            : 'rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs'
        }
      >
        {activeSection === 'target' ? (
          <TargetProfileSection
            doc={doc}
            audit={audit}
            uiLanguage={effectiveUiLanguage}
            onChangeDocument={onChangeDocument}
            onApplyStageStrategy={onApplyStageStrategy}
            onJumpToClinic={onJumpToClinic}
          />
        ) : null}

        {activeSection === 'basics' ? (
          <BasicsSection
            doc={doc}
            avatarUrl={avatarUrl}
            onAvatarChange={onAvatarChange}
            onChangeDocument={onChangeDocument}
          />
        ) : null}

        {activeSection === 'experience' ? (
          <ExperienceAndProjectsSection
            mode="experience"
            doc={doc}
            audit={audit}
            byokConfig={byokConfig}
            hasUsableByok={hasUsableByok}
            uiLanguage={effectiveUiLanguage}
            highlightedBulletId={activeHighlight?.bulletId}
            highlightedItemId={activeHighlight?.itemId}
            onChangeDocument={onChangeDocument}
            onOpenByokModal={onRequestOpenByok}
          />
        ) : null}

        {activeSection === 'projects' ? (
          <ExperienceAndProjectsSection
            mode="projects"
            doc={doc}
            audit={audit}
            byokConfig={byokConfig}
            hasUsableByok={hasUsableByok}
            uiLanguage={effectiveUiLanguage}
            highlightedBulletId={activeHighlight?.bulletId}
            highlightedItemId={activeHighlight?.itemId}
            onChangeDocument={onChangeDocument}
            onOpenByokModal={onRequestOpenByok}
          />
        ) : null}

        {activeSection === 'skills' ? (
          <SkillsEducationSection
            mode="skills"
            doc={doc}
            audit={audit}
            onChangeDocument={onChangeDocument}
          />
        ) : null}

        {activeSection === 'education' ? (
          <SkillsEducationSection
            mode="education"
            doc={doc}
            audit={audit}
            onChangeDocument={onChangeDocument}
          />
        ) : null}
      </section>

      {/* Progressive Disclosure: Cross-Industry Extension Blocks & Free Section Ordering */}
      <section
        data-testid="editor-extension-blocks-disclosure"
        className="rounded-2xl border border-border-button-default bg-background-primary-default shadow-2xs"
      >
        <button
          type="button"
          aria-expanded={isExtensionBlocksOpen}
          onClick={() => setExtensionBlocksExpandedOverride(!isExtensionBlocksOpen)}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-start transition-colors hover:bg-background-secondary-default/70 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
        >
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
            <RiStackLine className="size-4 shrink-0 text-accent-600" aria-hidden />
            <span className="text-body-2-semibold text-text-primary">
              {isEnUi
                ? 'Cross-Industry Blocks & Section Order'
                : '跨行业扩展块与自由排序'}
            </span>
            {activeExtensionBlockCount > 0 ? (
              <Chip color="blue" variant="caption" className="py-0 tabular-nums">
                {isEnUi
                  ? `${activeExtensionBlockCount} active`
                  : `${activeExtensionBlockCount} 项已启用`}
              </Chip>
            ) : null}
            {hasCustomSectionSlots ? (
              <Chip
                color="soft"
                variant="caption"
                className="py-0"
                title={
                  isEnUi
                    ? 'When custom section order is enabled, templates prioritize single-column reading order'
                    : '启用自定义模块顺序时将优先按单栏阅读顺序排版'
                }
              >
                {isEnUi ? 'Custom order' : '自定义顺序'}
              </Chip>
            ) : null}
          </span>
          <RiArrowDownSLine
            className={cx(
              'size-4 shrink-0 text-foreground-icon-tertiary transition-transform duration-150',
              isExtensionBlocksOpen && 'rotate-180'
            )}
            aria-hidden
          />
        </button>

        {isExtensionBlocksOpen ? (
          <div className="border-t border-separator-border p-3.5">
            <ExtensionBlocksSection
              doc={doc}
              uiLanguage={effectiveUiLanguage}
              onChangeDocument={onChangeDocument}
              focusBlockRequest={focusBlockRequest}
            />
          </div>
        ) : null}
      </section>
    </div>
  );
});
