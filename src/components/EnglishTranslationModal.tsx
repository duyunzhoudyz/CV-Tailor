import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RiAddLine,
  RiArrowRightLine,
  RiBookOpenLine,
  RiDeleteBinLine,
  RiEdit2Line,
  RiFileCopy2Line,
  RiFilter3Line,
  RiLockLine,
  RiLockUnlockLine,
  RiRefreshLine,
  RiSparkling2Line,
  RiTranslate2,
} from '@remixicon/react';
import { AlertDialog, Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/base/modal/modal';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { Input } from '@/components/base/input/input';
import { Textarea } from '@/components/base/textarea/textarea';
import { Tab, TabList, TabPanel, Tabs } from '@/components/base/tabs/tabs';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import {
  applyManualEnglishOverlayEdit,
  deriveStandaloneEnglishDocument,
  getEnglishTranslationStatus,
  unlockEnglishBlock,
} from '@/core/bilingualTranslator';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import { EnglishTranslationOverlaySchema, type ResumeDocument } from '@/core/resumeSchema';
import { cx } from '@/utils/cx';

export interface EnglishTranslationModalProps {
  isOpen: boolean;
  onClose: () => void;
  doc: ResumeDocument;
  onChangeDoc: (nextDoc: ResumeDocument) => void;
  onSyncIncremental: (options?: {
    forceAll?: boolean;
    glossary?: Record<string, string>;
  }) => void | Promise<void>;
  onDeriveEnglishDoc: (derivedDoc: ResumeDocument) => void;
  onOpenUpgradeModal?: () => void;
  isTranslating?: boolean;
  canUseAiTranslate?: boolean;
}

type BlockFilterMode = 'all' | 'pending' | 'locked';

function parseCommaList(raw: string): string[] {
  return raw
    .split(/[,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

interface BlockCardHeaderProps {
  title: string;
  subtitle?: string;
  isLocked: boolean;
  isStale: boolean;
  isEn: boolean;
  onUnlock: () => void;
}

const BlockCardHeader: React.FC<BlockCardHeaderProps> = ({
  title,
  subtitle,
  isLocked,
  isStale,
  isEn,
  onUnlock,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator-border pb-2.5">
    <div className="min-w-0">
      <h4 className="text-body-medium text-text-primary">{title}</h4>
      {subtitle ? <p className="text-caption-1-regular text-text-tertiary">{subtitle}</p> : null}
    </div>
    <div className="flex flex-wrap items-center gap-1.5">
      {isLocked ? (
        <>
          <Chip color="purple" variant="caption">
            <span className="inline-flex items-center gap-1">
              <RiLockLine className="size-3.5" aria-hidden />
              {isEn ? 'Locked' : '已手修锁定'}
            </span>
          </Chip>
          <Button
            size="xs"
            variant="ghost"
            leadingIcon={RiLockUnlockLine}
            onClick={onUnlock}
            aria-label={isEn ? `Unlock ${title}` : `解锁 ${title}`}
          >
            {isEn ? 'Unlock sync' : '解锁同步'}
          </Button>
        </>
      ) : isStale ? (
        <Chip color="yellow" variant="caption">
          {isEn ? 'Pending sync' : '待同步'}
        </Chip>
      ) : (
        <Chip color="lime" variant="caption">
          {isEn ? 'Synced' : '已同步'}
        </Chip>
      )}
    </div>
  </div>
);

interface BilingualFieldRowProps {
  label: string;
  sourceText: string;
  translatedValue: string;
  placeholder: string;
  isEn: boolean;
  multiline?: boolean;
  onChange: (nextValue: string) => void;
  onBlur?: () => void;
}

const BilingualFieldRow: React.FC<BilingualFieldRowProps> = ({
  label,
  sourceText,
  translatedValue,
  placeholder,
  isEn,
  multiline = false,
  onChange,
  onBlur,
}) => (
  <div className="grid grid-cols-1 gap-2 md:grid-cols-2 md:items-start">
    <div className="rounded-xl border border-separator-border bg-background-primary-default px-3 py-2">
      <div className="text-caption-1-medium text-text-tertiary">
        {isEn ? `${label} (Source)` : `${label}（中文原文）`}
      </div>
      <p className="mt-1 whitespace-pre-wrap break-words text-body-2-regular text-text-secondary">
        {sourceText.trim() || '—'}
      </p>
    </div>
    <div className="min-w-0">
      {multiline ? (
        <Textarea
          label={isEn ? `${label} (English)` : `${label}（英文译文）`}
          size="small"
          rows={2}
          autoResize
          maxRows={6}
          value={translatedValue}
          onChange={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
        />
      ) : (
        <Input
          label={isEn ? `${label} (English)` : `${label}（英文译文）`}
          size="small"
          value={translatedValue}
          onChange={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
        />
      )}
    </div>
  </div>
);

/**
 * Bilingual Workbench Modal: section-level incremental English sync, side-by-side manual
 * editing with auto-lock/unlock, status filter bar, custom glossary management, and standalone en-US derivation.
 */
export const EnglishTranslationModal: React.FC<EnglishTranslationModalProps> = ({
  isOpen,
  onClose,
  doc,
  onChangeDoc,
  onSyncIncremental,
  onDeriveEnglishDoc,
  onOpenUpgradeModal,
  isTranslating = false,
  canUseAiTranslate = true,
}) => {
  const uiLocale: UiLocale = useOptionalI18n()?.locale ?? 'zh-CN';
  const isEn = uiLocale === 'en-US';

  const [activeTab, setActiveTab] = useState<'compare' | 'glossary'>('compare');
  const [blockFilter, setBlockFilter] = useState<BlockFilterMode>('all');
  const [termSource, setTermSource] = useState('');
  const [termTarget, setTermTarget] = useState('');
  const [listDrafts, setListDrafts] = useState<Record<string, string>>({});
  const [isPartialDeriveDialogOpen, setIsPartialDeriveDialogOpen] = useState(false);
  const [isFullRetranslateDialogOpen, setIsFullRetranslateDialogOpen] = useState(false);

  const compareScrollFade = useScrollFade();
  const glossaryScrollFade = useScrollFade();

  const prevTranslatedAtRef = useRef<string | undefined>(doc.enTranslation?.translatedAt);
  const prevDocIdRef = useRef<string>(doc.id);

  // Reset raw list drafts only when switching documents or receiving refreshed AI translations.
  useEffect(() => {
    const translatedAt = doc.enTranslation?.translatedAt;
    if (prevDocIdRef.current !== doc.id || prevTranslatedAtRef.current !== translatedAt) {
      setListDrafts({});
      prevDocIdRef.current = doc.id;
      prevTranslatedAtRef.current = translatedAt;
    }
  }, [doc.id, doc.enTranslation?.translatedAt]);

  useEffect(() => {
    if (!isOpen) {
      setListDrafts({});
      setBlockFilter('all');
      setIsPartialDeriveDialogOpen(false);
      setIsFullRetranslateDialogOpen(false);
      compareScrollFade.reset();
      glossaryScrollFade.reset();
    }
  }, [isOpen, compareScrollFade.reset, glossaryScrollFade.reset]);

  const status = useMemo(() => getEnglishTranslationStatus(doc), [doc]);
  const staleSet = useMemo(() => new Set(status.staleBlockIds), [status.staleBlockIds]);
  const lockedSet = useMemo(() => new Set(status.lockedBlockIds), [status.lockedBlockIds]);

  const pendingSyncCount = useMemo(
    () => status.staleBlockIds.filter((id) => !lockedSet.has(id)).length,
    [status.staleBlockIds, lockedSet],
  );

  const hasNoTranslation = !status.hasOverlay || status.coveredBlockCount === 0;
  const untranslatedBlockCount = Math.max(0, status.totalBlockCount - status.coveredBlockCount);
  const isPartiallyTranslated =
    status.hasOverlay && status.coveredBlockCount > 0 && untranslatedBlockCount > 0;

  const coveragePercent =
    status.totalBlockCount === 0
      ? 100
      : Math.round((status.coveredBlockCount / status.totalBlockCount) * 100);

  const glossary = doc.enTranslation?.glossary ?? {};
  const glossaryEntries = Object.entries(glossary);
  const en = doc.enTranslation;

  const matchesBlockFilter = (blockId: string): boolean => {
    if (blockFilter === 'all') return true;
    if (blockFilter === 'locked') return lockedSet.has(blockId);
    return staleSet.has(blockId) && !lockedSet.has(blockId);
  };

  const hasCertifications = doc.certifications.some((c) => c.trim());
  const allVisibleBlockIds = useMemo(() => {
    const ids: string[] = ['basics'];
    for (const exp of doc.experience) ids.push(`exp:${exp.id}`);
    for (const proj of doc.projects) ids.push(`proj:${proj.id}`);
    for (const group of doc.skills) ids.push(`skill:${group.id}`);
    for (const edu of doc.education) ids.push(`edu:${edu.id}`);
    if (hasCertifications) ids.push('certifications');
    for (const section of doc.customSections || []) ids.push(`custom:${section.id}`);
    return ids;
  }, [doc.experience, doc.projects, doc.skills, doc.education, hasCertifications, doc.customSections]);

  const visibleFilteredCount = useMemo(
    () => allVisibleBlockIds.filter((id) => matchesBlockFilter(id)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allVisibleBlockIds, blockFilter, staleSet, lockedSet],
  );

  const getListDraftValue = (draftKey: string, items: string[] | undefined, separator: string) =>
    Object.prototype.hasOwnProperty.call(listDrafts, draftKey)
      ? listDrafts[draftKey]
      : (items ?? []).join(separator);

  const updateListDraft = (draftKey: string, rawValue: string) => {
    setListDrafts((prev) => ({ ...prev, [draftKey]: rawValue }));
  };

  const commitListDraft = (draftKey: string, commit: (parsedItems: string[]) => void) => {
    if (!Object.prototype.hasOwnProperty.call(listDrafts, draftKey)) return;
    const rawValue = listDrafts[draftKey];
    const parsedItems = parseCommaList(rawValue);
    setListDrafts((prev) => {
      const next = { ...prev };
      delete next[draftKey];
      return next;
    });
    commit(parsedItems);
  };

  const updateGlossary = (nextGlossary: Record<string, string>) => {
    const nextOverlay = EnglishTranslationOverlaySchema.parse({
      ...(doc.enTranslation ?? {}),
      glossary: Object.keys(nextGlossary).length > 0 ? nextGlossary : undefined,
    });
    onChangeDoc({
      ...doc,
      enTranslation: nextOverlay,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAddGlossaryTerm = () => {
    const source = termSource.trim();
    const target = termTarget.trim();
    if (!source || !target) return;
    updateGlossary({ ...glossary, [source]: target });
    setTermSource('');
    setTermTarget('');
  };

  const handleRemoveGlossaryTerm = (sourceKey: string) => {
    const next = { ...glossary };
    delete next[sourceKey];
    updateGlossary(next);
  };

  const handleUnlock = (blockId: string) => {
    onChangeDoc(unlockEnglishBlock(doc, blockId));
  };

  const executeDerive = () => {
    const derived = deriveStandaloneEnglishDocument(doc);
    onDeriveEnglishDoc(derived);
  };

  const handleDeriveClick = () => {
    if (hasNoTranslation) return;
    if (isPartiallyTranslated) {
      setIsPartialDeriveDialogOpen(true);
      return;
    }
    executeDerive();
  };

  const handlePrimarySyncClick = () => {
    if (!canUseAiTranslate) {
      onOpenUpgradeModal?.();
      return;
    }
    void onSyncIncremental({ forceAll: false, glossary });
  };

  const handleFullRetranslateClick = () => {
    if (!canUseAiTranslate) {
      onOpenUpgradeModal?.();
      return;
    }
    if (status.lockedBlockIds.length > 0) {
      setIsFullRetranslateDialogOpen(true);
      return;
    }
    void onSyncIncremental({ forceAll: true, glossary });
  };

  const primarySyncLabel = isEn
    ? status.hasOverlay
      ? pendingSyncCount > 0
        ? `Incremental sync (${pendingSyncCount})`
        : 'Incremental English sync'
      : 'Translate full résumé'
    : status.hasOverlay
      ? pendingSyncCount > 0
        ? `智能增量同步英文（${pendingSyncCount} 块）`
        : '智能增量同步英文'
      : '一键整份英译';

  return (
    <>
      <Modal
        isOpen={isOpen}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        size="xl"
      >
        <ModalHeader
          icon={RiTranslate2}
          title={isEn ? 'Bilingual English Translation Workbench' : '英文简历同步与逐条精译'}
          description={
            isEn
              ? 'Incremental section-level sync: only modified sections re-translate, and manual edits auto-lock against AI overwrites.'
              : '基于分节哈希增量同步：仅翻译改动板块，手动修改自动锁定且不被 AI 覆盖。'
          }
          closeLabel={isEn ? 'Close English translation workbench' : '关闭英文精译工作台'}
        />

        <ModalBody className="space-y-4">
          {/* Status summary & action toolbar */}
          <div className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <Chip color={coveragePercent === 100 ? 'lime' : 'blue'} variant="caption">
                {isEn
                  ? `Coverage ${coveragePercent}% (${status.coveredBlockCount}/${status.totalBlockCount})`
                  : `覆盖率 ${coveragePercent}%（${status.coveredBlockCount}/${status.totalBlockCount}）`}
              </Chip>
              <Chip color={pendingSyncCount > 0 ? 'yellow' : 'neutral'} variant="caption">
                {isEn ? `Pending ${pendingSyncCount}` : `待同步 ${pendingSyncCount} 块`}
              </Chip>
              <Chip color={status.lockedBlockIds.length > 0 ? 'purple' : 'neutral'} variant="caption">
                {isEn
                  ? `Locked ${status.lockedBlockIds.length}`
                  : `已锁定 ${status.lockedBlockIds.length} 块`}
              </Chip>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="small"
                variant="primary"
                leadingIcon={RiSparkling2Line}
                disabled={isTranslating}
                onClick={handlePrimarySyncClick}
              >
                <span>
                  {isTranslating
                    ? isEn
                      ? 'Syncing English…'
                      : '正在同步英文…'
                    : primarySyncLabel}
                </span>
                {!canUseAiTranslate ? (
                  <span className="ms-1.5 rounded-full bg-background-primary-default/20 px-1.5 py-0.5 text-caption-2-semibold text-text-white">
                    Pro
                  </span>
                ) : null}
              </Button>
              <Button
                size="small"
                variant="secondary"
                leadingIcon={RiRefreshLine}
                disabled={isTranslating}
                onClick={handleFullRetranslateClick}
              >
                <span>{isEn ? 'Re-translate all' : '全篇重译'}</span>
                {!canUseAiTranslate ? (
                  <span className="ms-1.5 rounded-full bg-background-tertiary-default px-1.5 py-0.5 text-caption-2-semibold text-text-secondary">
                    Pro
                  </span>
                ) : null}
              </Button>
              <Button
                size="small"
                variant="secondary"
                leadingIcon={RiFileCopy2Line}
                disabled={isTranslating || hasNoTranslation}
                onClick={handleDeriveClick}
              >
                {isEn ? 'Derive standalone English résumé' : '派生独立英文简历'}
              </Button>
            </div>

            {hasNoTranslation ? (
              <p className="text-caption-1-regular text-text-tertiary">
                {isEn
                  ? 'Translate or enter English fields first before deriving a standalone English résumé.'
                  : '请先完成英文翻译或手动填写英文内容，再派生独立英文简历。'}
              </p>
            ) : null}
            {!canUseAiTranslate ? (
              <p className="text-caption-1-regular text-text-tertiary">
                {isEn
                  ? 'AI sync is a Pro feature. Click any Pro button to view upgrade plans, or edit manually below.'
                  : 'AI 一键英译与增量同步为 Pro 功能，点击带 Pro 标识按钮可查看升级方案，或直接在下方逐条手修。'}
              </p>
            ) : null}
          </div>

          <Tabs
            selectedKey={activeTab}
            onSelectionChange={(key) => {
              setActiveTab(key as 'compare' | 'glossary');
              compareScrollFade.reset();
              glossaryScrollFade.reset();
            }}
          >
            <TabList aria-label={isEn ? 'Translation workbench tabs' : '英文精译模式切换'}>
              <Tab id="compare" icon={RiEdit2Line} count={status.totalBlockCount}>
                {isEn ? 'Side-by-side edit' : '逐条对照手修'}
              </Tab>
              <Tab id="glossary" icon={RiBookOpenLine} count={glossaryEntries.length}>
                {isEn ? 'Glossary' : '术语表 Glossary'}
              </Tab>
            </TabList>

            <TabPanel id="compare" className="space-y-3 pt-1">
              {/* Top status filter bar kept outside the scroll region */}
              <div
                role="group"
                aria-label={isEn ? 'Filter sections by sync status' : '按同步状态筛选板块'}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-separator-border bg-background-secondary-default/75 px-3 py-2"
              >
                <div className="flex items-center gap-1.5 text-caption-1-medium text-text-secondary">
                  <RiFilter3Line className="size-3.5 text-foreground-icon-tertiary" aria-hidden />
                  <span>{isEn ? 'Status filter' : '状态筛选'}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      {
                        id: 'all' as const,
                        label: isEn
                          ? `All (${allVisibleBlockIds.length})`
                          : `全部 (${allVisibleBlockIds.length})`,
                      },
                      {
                        id: 'pending' as const,
                        label: isEn
                          ? `Pending (${pendingSyncCount})`
                          : `待同步 (${pendingSyncCount})`,
                      },
                      {
                        id: 'locked' as const,
                        label: isEn
                          ? `Locked (${status.lockedBlockIds.length})`
                          : `已锁定 (${status.lockedBlockIds.length})`,
                      },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={blockFilter === opt.id}
                      onClick={() => {
                        setBlockFilter(opt.id);
                        compareScrollFade.reset();
                      }}
                      className={cx(
                        'cursor-pointer rounded-lg px-2.5 py-1 text-caption-1-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                        blockFilter === opt.id
                          ? 'bg-background-primary-default text-text-primary shadow-2xs ring-1 ring-border-button-default'
                          : 'text-text-secondary hover:bg-background-primary-default/60 hover:text-text-primary',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative">
                <div
                  onScroll={compareScrollFade.onScroll}
                  className="max-h-[54vh] space-y-4 overflow-y-auto overscroll-contain pe-1"
                >
                  {visibleFilteredCount === 0 ? (
                    <div className="space-y-2 rounded-2xl border border-dashed border-border-button-default p-6 text-center">
                      <p className="text-body-2-regular text-text-tertiary">
                        {blockFilter === 'pending'
                          ? isEn
                            ? 'All sections are currently synced.'
                            : '当前没有待同步板块，所有内容均已保持最新。'
                          : isEn
                            ? 'No manually locked sections yet.'
                            : '当前没有手修锁定的板块。'}
                      </p>
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() => setBlockFilter('all')}
                      >
                        {isEn ? 'Show all sections' : '查看全部板块'}
                      </Button>
                    </div>
                  ) : null}

                  {/* Basics Block */}
                  {matchesBlockFilter('basics') ? (
                    <section className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5">
                      <BlockCardHeader
                        title={isEn ? 'Basics & Executive Summary' : '基础信息与个人优势'}
                        subtitle={
                          isEn
                            ? 'Header & summary · contact info and dates are preserved automatically'
                            : '基本资料与总结 · 联系方式与日期在派生英文版时自动保留'
                        }
                        isLocked={lockedSet.has('basics')}
                        isStale={staleSet.has('basics')}
                        isEn={isEn}
                        onUnlock={() => handleUnlock('basics')}
                      />
                      <div className="space-y-2.5">
                        <BilingualFieldRow
                          label={isEn ? 'Full Name' : '姓名'}
                          sourceText={doc.basics.fullName}
                          translatedValue={en?.basics?.fullName ?? ''}
                          placeholder="e.g. Zhiyuan Lin"
                          isEn={isEn}
                          onChange={(val) =>
                            onChangeDoc(
                              applyManualEnglishOverlayEdit(doc, 'basics', (ov) => ({
                                ...ov,
                                basics: { ...ov.basics, fullName: val },
                              })),
                            )
                          }
                        />
                        <BilingualFieldRow
                          label={isEn ? 'Headline' : '求职头衔'}
                          sourceText={doc.basics.headline}
                          translatedValue={en?.basics?.headline ?? ''}
                          placeholder="e.g. Senior Frontend & AI Application Engineer"
                          isEn={isEn}
                          onChange={(val) =>
                            onChangeDoc(
                              applyManualEnglishOverlayEdit(doc, 'basics', (ov) => ({
                                ...ov,
                                basics: { ...ov.basics, headline: val },
                              })),
                            )
                          }
                        />
                        <BilingualFieldRow
                          label={isEn ? 'Location' : '所在城市'}
                          sourceText={doc.basics.location}
                          translatedValue={en?.basics?.location ?? ''}
                          placeholder="e.g. Shanghai, China"
                          isEn={isEn}
                          onChange={(val) =>
                            onChangeDoc(
                              applyManualEnglishOverlayEdit(doc, 'basics', (ov) => ({
                                ...ov,
                                basics: { ...ov.basics, location: val },
                              })),
                            )
                          }
                        />
                        <BilingualFieldRow
                          label={isEn ? 'Years of Experience' : '工作年限'}
                          sourceText={doc.basics.yearsOfExperience}
                          translatedValue={en?.basics?.yearsOfExperience ?? ''}
                          placeholder="e.g. 5+ Years Experience"
                          isEn={isEn}
                          onChange={(val) =>
                            onChangeDoc(
                              applyManualEnglishOverlayEdit(doc, 'basics', (ov) => ({
                                ...ov,
                                basics: { ...ov.basics, yearsOfExperience: val },
                              })),
                            )
                          }
                        />
                        <BilingualFieldRow
                          label={isEn ? 'Summary' : '个人优势'}
                          sourceText={doc.basics.summary}
                          translatedValue={en?.basics?.summary ?? ''}
                          placeholder="Concise English executive summary…"
                          isEn={isEn}
                          multiline
                          onChange={(val) =>
                            onChangeDoc(
                              applyManualEnglishOverlayEdit(doc, 'basics', (ov) => ({
                                ...ov,
                                basics: { ...ov.basics, summary: val },
                              })),
                            )
                          }
                        />
                      </div>
                    </section>
                  ) : null}

                  {/* Experience Blocks */}
                  {doc.experience.map((exp, idx) => {
                    const blockId = `exp:${exp.id}`;
                    if (!matchesBlockFilter(blockId)) return null;
                    const enExp = en?.experience?.[exp.id];
                    return (
                      <section
                        key={exp.id}
                        className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5"
                      >
                        <BlockCardHeader
                          title={
                            isEn
                              ? `Experience #${idx + 1} · ${exp.company || 'Untitled Company'}`
                              : `工作经历 #${idx + 1} · ${exp.company || '未命名公司'}`
                          }
                          subtitle={
                            isEn
                              ? `${exp.startDate} – ${exp.endDate} · Role & ${exp.bullets.length} bullet(s)`
                              : `${exp.startDate} – ${exp.endDate} · 工作经历 #${idx + 1} · 职责要点`
                          }
                          isLocked={lockedSet.has(blockId)}
                          isStale={staleSet.has(blockId)}
                          isEn={isEn}
                          onUnlock={() => handleUnlock(blockId)}
                        />
                        <div className="space-y-2.5">
                          <BilingualFieldRow
                            label={isEn ? 'Company' : '公司名称'}
                            sourceText={exp.company}
                            translatedValue={enExp?.company ?? ''}
                            placeholder="English company name"
                            isEn={isEn}
                            onChange={(val) =>
                              onChangeDoc(
                                applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                  ...ov,
                                  experience: {
                                    ...ov.experience,
                                    [exp.id]: { ...ov.experience?.[exp.id], company: val },
                                  },
                                })),
                              )
                            }
                          />
                          <BilingualFieldRow
                            label={isEn ? 'Role Title' : '担任职位'}
                            sourceText={exp.role}
                            translatedValue={enExp?.role ?? ''}
                            placeholder="English role title"
                            isEn={isEn}
                            onChange={(val) =>
                              onChangeDoc(
                                applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                  ...ov,
                                  experience: {
                                    ...ov.experience,
                                    [exp.id]: { ...ov.experience?.[exp.id], role: val },
                                  },
                                })),
                              )
                            }
                          />
                          {exp.department ? (
                            <BilingualFieldRow
                              label={isEn ? 'Department' : '所属部门'}
                              sourceText={exp.department}
                              translatedValue={enExp?.department ?? ''}
                              placeholder="Department in English"
                              isEn={isEn}
                              onChange={(val) =>
                                onChangeDoc(
                                  applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                    ...ov,
                                    experience: {
                                      ...ov.experience,
                                      [exp.id]: { ...ov.experience?.[exp.id], department: val },
                                    },
                                  })),
                                )
                              }
                            />
                          ) : null}
                          <BilingualFieldRow
                            label={isEn ? 'Location' : '工作城市'}
                            sourceText={exp.location}
                            translatedValue={enExp?.location ?? ''}
                            placeholder="e.g. Shanghai, China"
                            isEn={isEn}
                            onChange={(val) =>
                              onChangeDoc(
                                applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                  ...ov,
                                  experience: {
                                    ...ov.experience,
                                    [exp.id]: { ...ov.experience?.[exp.id], location: val },
                                  },
                                })),
                              )
                            }
                          />
                          <BilingualFieldRow
                            label={isEn ? 'Tech Stack (comma-separated)' : '技术栈（逗号分隔）'}
                            sourceText={exp.techStack.join(', ')}
                            translatedValue={getListDraftValue(
                              `exp:${exp.id}:techStack`,
                              enExp?.techStack,
                              ', ',
                            )}
                            placeholder="TypeScript, React, Node.js"
                            isEn={isEn}
                            onChange={(val) => updateListDraft(`exp:${exp.id}:techStack`, val)}
                            onBlur={() =>
                              commitListDraft(`exp:${exp.id}:techStack`, (items) =>
                                onChangeDoc(
                                  applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                    ...ov,
                                    experience: {
                                      ...ov.experience,
                                      [exp.id]: { ...ov.experience?.[exp.id], techStack: items },
                                    },
                                  })),
                                ),
                              )
                            }
                          />
                          {exp.bullets.map((bullet, bIdx) => (
                            <BilingualFieldRow
                              key={bullet.id}
                              label={isEn ? `Bullet ${bIdx + 1}` : `经历要点 ${bIdx + 1}`}
                              sourceText={bullet.text}
                              translatedValue={enExp?.bullets?.[bullet.id] ?? ''}
                              placeholder="Action verb + technical scope + quantified impact…"
                              isEn={isEn}
                              multiline
                              onChange={(val) =>
                                onChangeDoc(
                                  applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                    ...ov,
                                    experience: {
                                      ...ov.experience,
                                      [exp.id]: {
                                        ...ov.experience?.[exp.id],
                                        bullets: {
                                          ...ov.experience?.[exp.id]?.bullets,
                                          [bullet.id]: val,
                                        },
                                      },
                                    },
                                  })),
                                )
                              }
                            />
                          ))}
                        </div>
                      </section>
                    );
                  })}

                  {/* Project Blocks */}
                  {doc.projects.map((proj, idx) => {
                    const blockId = `proj:${proj.id}`;
                    if (!matchesBlockFilter(blockId)) return null;
                    const enProj = en?.projects?.[proj.id];
                    return (
                      <section
                        key={proj.id}
                        className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5"
                      >
                        <BlockCardHeader
                          title={
                            isEn
                              ? `Project #${idx + 1} · ${proj.name || 'Untitled Project'}`
                              : `项目经历 #${idx + 1} · ${proj.name || '未命名项目'}`
                          }
                          subtitle={
                            isEn
                              ? `${proj.startDate} – ${proj.endDate} · Overview & ${proj.bullets.length} highlight(s)`
                              : `${proj.startDate} – ${proj.endDate} · 项目经历 #${idx + 1} · 项目要点`
                          }
                          isLocked={lockedSet.has(blockId)}
                          isStale={staleSet.has(blockId)}
                          isEn={isEn}
                          onUnlock={() => handleUnlock(blockId)}
                        />
                        <div className="space-y-2.5">
                          <BilingualFieldRow
                            label={isEn ? 'Project Name' : '项目名称'}
                            sourceText={proj.name}
                            translatedValue={enProj?.name ?? ''}
                            placeholder="English project title"
                            isEn={isEn}
                            onChange={(val) =>
                              onChangeDoc(
                                applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                  ...ov,
                                  projects: {
                                    ...ov.projects,
                                    [proj.id]: { ...ov.projects?.[proj.id], name: val },
                                  },
                                })),
                              )
                            }
                          />
                          <BilingualFieldRow
                            label={isEn ? 'Project Role' : '项目角色'}
                            sourceText={proj.role}
                            translatedValue={enProj?.role ?? ''}
                            placeholder="Project role"
                            isEn={isEn}
                            onChange={(val) =>
                              onChangeDoc(
                                applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                  ...ov,
                                  projects: {
                                    ...ov.projects,
                                    [proj.id]: { ...ov.projects?.[proj.id], role: val },
                                  },
                                })),
                              )
                            }
                          />
                          {proj.summary ? (
                            <BilingualFieldRow
                              label={isEn ? 'Project Overview' : '项目简介'}
                              sourceText={proj.summary}
                              translatedValue={enProj?.summary ?? ''}
                              placeholder="Project overview in English"
                              isEn={isEn}
                              multiline
                              onChange={(val) =>
                                onChangeDoc(
                                  applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                    ...ov,
                                    projects: {
                                      ...ov.projects,
                                      [proj.id]: { ...ov.projects?.[proj.id], summary: val },
                                    },
                                  })),
                                )
                              }
                            />
                          ) : null}
                          <BilingualFieldRow
                            label={isEn ? 'Project Stack (comma-separated)' : '项目技术栈（逗号分隔）'}
                            sourceText={proj.techStack.join(', ')}
                            translatedValue={getListDraftValue(
                              `proj:${proj.id}:techStack`,
                              enProj?.techStack,
                              ', ',
                            )}
                            placeholder="React 19, Vite, WebAssembly"
                            isEn={isEn}
                            onChange={(val) => updateListDraft(`proj:${proj.id}:techStack`, val)}
                            onBlur={() =>
                              commitListDraft(`proj:${proj.id}:techStack`, (items) =>
                                onChangeDoc(
                                  applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                    ...ov,
                                    projects: {
                                      ...ov.projects,
                                      [proj.id]: { ...ov.projects?.[proj.id], techStack: items },
                                    },
                                  })),
                                ),
                              )
                            }
                          />
                          {proj.bullets.map((bullet, bIdx) => (
                            <BilingualFieldRow
                              key={bullet.id}
                              label={isEn ? `Project Bullet ${bIdx + 1}` : `项目要点 ${bIdx + 1}`}
                              sourceText={bullet.text}
                              translatedValue={enProj?.bullets?.[bullet.id] ?? ''}
                              placeholder="Project bullet in English…"
                              isEn={isEn}
                              multiline
                              onChange={(val) =>
                                onChangeDoc(
                                  applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                    ...ov,
                                    projects: {
                                      ...ov.projects,
                                      [proj.id]: {
                                        ...ov.projects?.[proj.id],
                                        bullets: {
                                          ...ov.projects?.[proj.id]?.bullets,
                                          [bullet.id]: val,
                                        },
                                      },
                                    },
                                  })),
                                )
                              }
                            />
                          ))}
                        </div>
                      </section>
                    );
                  })}

                  {/* Skill Blocks */}
                  {doc.skills.map((group, idx) => {
                    const blockId = `skill:${group.id}`;
                    if (!matchesBlockFilter(blockId)) return null;
                    const enSkill = en?.skills?.[group.id];
                    return (
                      <section
                        key={group.id}
                        className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5"
                      >
                        <BlockCardHeader
                          title={
                            isEn
                              ? `Skill Group #${idx + 1} · ${group.category || 'Untitled Group'}`
                              : `技能分组 #${idx + 1} · ${group.category || '未命名分组'}`
                          }
                          subtitle={
                            isEn
                              ? `Technical skills · ${group.items.length} item(s)`
                              : `专业技能分组 #${idx + 1} · 共 ${group.items.length} 项词条`
                          }
                          isLocked={lockedSet.has(blockId)}
                          isStale={staleSet.has(blockId)}
                          isEn={isEn}
                          onUnlock={() => handleUnlock(blockId)}
                        />
                        <div className="space-y-2.5">
                          <BilingualFieldRow
                            label={isEn ? 'Skill Category' : '技能分类'}
                            sourceText={group.category}
                            translatedValue={enSkill?.category ?? ''}
                            placeholder="e.g. Core Frontend Stack"
                            isEn={isEn}
                            onChange={(val) =>
                              onChangeDoc(
                                applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                  ...ov,
                                  skills: {
                                    ...ov.skills,
                                    [group.id]: { ...ov.skills?.[group.id], category: val },
                                  },
                                })),
                              )
                            }
                          />
                          <BilingualFieldRow
                            label={isEn ? 'Skill Items (comma-separated)' : '技能词条（逗号分隔）'}
                            sourceText={group.items.join(', ')}
                            translatedValue={getListDraftValue(
                              `skill:${group.id}:items`,
                              enSkill?.items,
                              ', ',
                            )}
                            placeholder="TypeScript, React 19, Vite"
                            isEn={isEn}
                            onChange={(val) => updateListDraft(`skill:${group.id}:items`, val)}
                            onBlur={() =>
                              commitListDraft(`skill:${group.id}:items`, (items) =>
                                onChangeDoc(
                                  applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                    ...ov,
                                    skills: {
                                      ...ov.skills,
                                      [group.id]: {
                                        ...ov.skills?.[group.id],
                                        items,
                                      },
                                    },
                                  })),
                                ),
                              )
                            }
                          />
                        </div>
                      </section>
                    );
                  })}

                  {/* Education Blocks */}
                  {doc.education.map((edu, idx) => {
                    const blockId = `edu:${edu.id}`;
                    if (!matchesBlockFilter(blockId)) return null;
                    const enEdu = en?.education?.[edu.id];
                    return (
                      <section
                        key={edu.id}
                        className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5"
                      >
                        <BlockCardHeader
                          title={
                            isEn
                              ? `Education #${idx + 1} · ${edu.school || 'Untitled School'}`
                              : `教育背景 #${idx + 1} · ${edu.school || '未命名院校'}`
                          }
                          subtitle={
                            isEn
                              ? `${edu.startDate} – ${edu.endDate} · Degree & major`
                              : `${edu.startDate} – ${edu.endDate} · 教育背景 #${idx + 1} · 学历与专业`
                          }
                          isLocked={lockedSet.has(blockId)}
                          isStale={staleSet.has(blockId)}
                          isEn={isEn}
                          onUnlock={() => handleUnlock(blockId)}
                        />
                        <div className="space-y-2.5">
                          <BilingualFieldRow
                            label={isEn ? 'School' : '院校名称'}
                            sourceText={edu.school}
                            translatedValue={enEdu?.school ?? ''}
                            placeholder="e.g. Shanghai Jiao Tong University"
                            isEn={isEn}
                            onChange={(val) =>
                              onChangeDoc(
                                applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                  ...ov,
                                  education: {
                                    ...ov.education,
                                    [edu.id]: { ...ov.education?.[edu.id], school: val },
                                  },
                                })),
                              )
                            }
                          />
                          <BilingualFieldRow
                            label={isEn ? 'Degree' : '学位'}
                            sourceText={edu.degree}
                            translatedValue={enEdu?.degree ?? ''}
                            placeholder="e.g. B.Eng."
                            isEn={isEn}
                            onChange={(val) =>
                              onChangeDoc(
                                applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                  ...ov,
                                  education: {
                                    ...ov.education,
                                    [edu.id]: { ...ov.education?.[edu.id], degree: val },
                                  },
                                })),
                              )
                            }
                          />
                          <BilingualFieldRow
                            label={isEn ? 'Major' : '专业'}
                            sourceText={edu.major}
                            translatedValue={enEdu?.major ?? ''}
                            placeholder="e.g. Software Engineering"
                            isEn={isEn}
                            onChange={(val) =>
                              onChangeDoc(
                                applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                  ...ov,
                                  education: {
                                    ...ov.education,
                                    [edu.id]: { ...ov.education?.[edu.id], major: val },
                                  },
                                })),
                              )
                            }
                          />
                          <BilingualFieldRow
                            label={isEn ? 'City' : '学校城市'}
                            sourceText={edu.location}
                            translatedValue={enEdu?.location ?? ''}
                            placeholder="e.g. Shanghai, China"
                            isEn={isEn}
                            onChange={(val) =>
                              onChangeDoc(
                                applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                  ...ov,
                                  education: {
                                    ...ov.education,
                                    [edu.id]: { ...ov.education?.[edu.id], location: val },
                                  },
                                })),
                              )
                            }
                          />
                          <BilingualFieldRow
                            label={isEn ? 'GPA / Rank' : 'GPA / 成绩'}
                            sourceText={edu.gpa}
                            translatedValue={enEdu?.gpa ?? ''}
                            placeholder="e.g. 3.85 / 4.0"
                            isEn={isEn}
                            onChange={(val) =>
                              onChangeDoc(
                                applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                  ...ov,
                                  education: {
                                    ...ov.education,
                                    [edu.id]: { ...ov.education?.[edu.id], gpa: val },
                                  },
                                })),
                              )
                            }
                          />
                          {edu.honors ? (
                            <BilingualFieldRow
                              label={isEn ? 'Honors & Awards' : '荣誉奖项'}
                              sourceText={edu.honors}
                              translatedValue={enEdu?.honors ?? ''}
                              placeholder="Honors & Awards"
                              isEn={isEn}
                              onChange={(val) =>
                                onChangeDoc(
                                  applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                    ...ov,
                                    education: {
                                      ...ov.education,
                                      [edu.id]: { ...ov.education?.[edu.id], honors: val },
                                    },
                                  })),
                                )
                              }
                            />
                          ) : null}
                        </div>
                      </section>
                    );
                  })}

                  {/* Certifications Block */}
                  {hasCertifications && matchesBlockFilter('certifications') ? (
                    <section className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5">
                      <BlockCardHeader
                        title={isEn ? 'Certifications & Licenses' : '资质与证书'}
                        subtitle={
                          isEn
                            ? `Credentials · ${doc.certifications.filter((c) => c.trim()).length} item(s)`
                            : `资质与证书 · 共 ${doc.certifications.filter((c) => c.trim()).length} 项`
                        }
                        isLocked={lockedSet.has('certifications')}
                        isStale={staleSet.has('certifications')}
                        isEn={isEn}
                        onUnlock={() => handleUnlock('certifications')}
                      />
                      <BilingualFieldRow
                        label={
                          isEn
                            ? 'Certifications (one per line or comma-separated)'
                            : '证书列表（每行或逗号分隔）'
                        }
                        sourceText={doc.certifications.join(', ')}
                        translatedValue={getListDraftValue(
                          'certifications',
                          en?.certifications,
                          '\n',
                        )}
                        placeholder="AWS Solutions Architect Associate, PMP"
                        isEn={isEn}
                        multiline
                        onChange={(val) => updateListDraft('certifications', val)}
                        onBlur={() =>
                          commitListDraft('certifications', (items) =>
                            onChangeDoc(
                              applyManualEnglishOverlayEdit(doc, 'certifications', (ov) => ({
                                ...ov,
                                certifications: items,
                              })),
                            ),
                          )
                        }
                      />
                    </section>
                  ) : null}

                  {/* Custom Sections Blocks */}
                  {(doc.customSections || []).map((section, idx) => {
                    const blockId = `custom:${section.id}`;
                    if (!matchesBlockFilter(blockId)) return null;
                    const enSection = en?.customSections?.[section.id];
                    return (
                      <section
                        key={section.id}
                        className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5"
                      >
                        <BlockCardHeader
                          title={
                            isEn
                              ? `Custom Section #${idx + 1} · ${section.title || 'Untitled Section'}`
                              : `自定义分节 #${idx + 1} · ${section.title || '未命名分节'}`
                          }
                          subtitle={
                            isEn
                              ? `Custom entries · ${section.items.length} item(s)`
                              : `自定义分节 #${idx + 1} · 共 ${section.items.length} 条目`
                          }
                          isLocked={lockedSet.has(blockId)}
                          isStale={staleSet.has(blockId)}
                          isEn={isEn}
                          onUnlock={() => handleUnlock(blockId)}
                        />
                        <div className="space-y-2.5">
                          <BilingualFieldRow
                            label={isEn ? 'Section Title' : '分节标题'}
                            sourceText={section.title}
                            translatedValue={enSection?.title ?? ''}
                            placeholder="Custom section title in English"
                            isEn={isEn}
                            onChange={(val) =>
                              onChangeDoc(
                                applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                  ...ov,
                                  customSections: {
                                    ...ov.customSections,
                                    [section.id]: {
                                      ...ov.customSections?.[section.id],
                                      title: val,
                                    },
                                  },
                                })),
                              )
                            }
                          />
                          <BilingualFieldRow
                            label={
                              isEn
                                ? 'Entries (one per line or comma-separated)'
                                : '条目内容（换行或逗号分隔）'
                            }
                            sourceText={section.items.join('\n')}
                            translatedValue={getListDraftValue(
                              `custom:${section.id}:items`,
                              enSection?.items,
                              '\n',
                            )}
                            placeholder="One entry per line"
                            isEn={isEn}
                            multiline
                            onChange={(val) => updateListDraft(`custom:${section.id}:items`, val)}
                            onBlur={() =>
                              commitListDraft(`custom:${section.id}:items`, (items) =>
                                onChangeDoc(
                                  applyManualEnglishOverlayEdit(doc, blockId, (ov) => ({
                                    ...ov,
                                    customSections: {
                                      ...ov.customSections,
                                      [section.id]: {
                                        ...ov.customSections?.[section.id],
                                        items,
                                      },
                                    },
                                  })),
                                ),
                              )
                            }
                          />
                        </div>
                      </section>
                    );
                  })}
                </div>
                <ScrollFade
                  progress={compareScrollFade.progress}
                  surfaceClassName="from-background-full"
                />
              </div>
            </TabPanel>

            <TabPanel id="glossary" className="space-y-4 pt-1">
              <div className="space-y-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5">
                <div>
                  <h4 className="text-body-medium text-text-primary">
                    {isEn ? 'Fixed Bilingual Glossary' : '中英固定译名术语表'}
                  </h4>
                  <p className="mt-0.5 text-caption-1-regular text-text-secondary">
                    {isEn
                      ? 'Pin exact English translations for company names, internal codenames, or titles so AI sync always respects them.'
                      : '为公司名、内部产品代号或专有头衔指定固定英文译名，AI 增量同步与全篇重译时将严格套用。'}
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                  <Input
                    label={isEn ? 'Source term' : '中文原词'}
                    size="small"
                    value={termSource}
                    onChange={setTermSource}
                    placeholder={isEn ? 'e.g. Yunju Tech' : '例如：云矩智能'}
                  />
                  <Input
                    label={isEn ? 'Fixed English translation' : '英文固定译名'}
                    size="small"
                    value={termTarget}
                    onChange={setTermTarget}
                    placeholder="e.g. Yunju AI"
                  />
                  <Button
                    size="small"
                    variant="primary"
                    leadingIcon={RiAddLine}
                    disabled={!termSource.trim() || !termTarget.trim()}
                    onClick={handleAddGlossaryTerm}
                  >
                    {isEn ? 'Add term' : '添加词条'}
                  </Button>
                </div>
              </div>

              {glossaryEntries.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border-button-default p-6 text-center text-body-2-regular text-text-tertiary">
                  {isEn
                    ? 'No glossary terms yet. Add company names, product names, or custom titles.'
                    : '暂未配置固定译名。可添加公司名、产品名或岗位头衔（如「云矩智能 → Yunju AI」）。'}
                </div>
              ) : (
                <div className="relative">
                  <div
                    onScroll={glossaryScrollFade.onScroll}
                    className="max-h-[42vh] divide-y divide-separator-border overflow-y-auto overscroll-contain rounded-2xl border border-border-button-default bg-background-secondary-default"
                  >
                    {glossaryEntries.map(([srcTerm, enTerm]) => (
                      <div
                        key={srcTerm}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <span className="text-body-2-medium text-text-primary">{srcTerm}</span>
                          <RiArrowRightLine
                            className="size-3.5 shrink-0 text-foreground-icon-tertiary"
                            aria-hidden
                          />
                          <Chip color="blue" variant="caption">
                            {enTerm}
                          </Chip>
                        </div>
                        <Button
                          size="xs"
                          variant="ghost"
                          leadingIcon={RiDeleteBinLine}
                          aria-label={isEn ? `Delete term ${srcTerm}` : `删除术语 ${srcTerm}`}
                          onClick={() => handleRemoveGlossaryTerm(srcTerm)}
                        >
                          {isEn ? 'Delete' : '删除'}
                        </Button>
                      </div>
                    ))}
                  </div>
                  <ScrollFade
                    progress={glossaryScrollFade.progress}
                    surfaceClassName="from-background-secondary-default"
                  />
                </div>
              )}
            </TabPanel>
          </Tabs>
        </ModalBody>

        <ModalFooter>
          <Button variant="secondary" onClick={onClose}>
            {isEn ? 'Done' : '完成关闭'}
          </Button>
        </ModalFooter>
      </Modal>

      <AlertDialog
        isOpen={isPartialDeriveDialogOpen}
        onOpenChange={setIsPartialDeriveDialogOpen}
        variant="default"
        title={isEn ? 'Derive partially translated English résumé?' : '确认派生部分翻译的英文简历？'}
        description={
          isEn
            ? `${untranslatedBlockCount} section(s) are still untranslated and will keep the source text in the derived copy. Continue?`
            : `尚有 ${untranslatedBlockCount} 个区块未翻译，派生副本中这些区块将暂保留中文，确定继续派生吗？`
        }
        confirmLabel={isEn ? 'Continue' : '继续派生'}
        cancelLabel={isEn ? 'Cancel' : '取消'}
        onConfirm={executeDerive}
      />

      <AlertDialog
        isOpen={isFullRetranslateDialogOpen}
        onOpenChange={setIsFullRetranslateDialogOpen}
        variant="danger"
        title={
          isEn
            ? 'Re-translate all and overwrite locked edits?'
            : '确认全篇重译并覆盖手修锁定？'
        }
        description={
          isEn
            ? `${status.lockedBlockIds.length} manually locked section(s) will be overwritten by full re-translation. Continue?`
            : `当前有 ${status.lockedBlockIds.length} 个区块已手修锁定，全篇重译将覆盖这些手动修改，确定继续吗？`
        }
        confirmLabel={isEn ? 'Re-translate all' : '确认重译'}
        cancelLabel={isEn ? 'Cancel' : '取消'}
        onConfirm={() => {
          void onSyncIncremental({ forceAll: true, glossary });
        }}
      />
    </>
  );
};
