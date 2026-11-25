import React, { useEffect, useMemo, useState } from 'react';
import {
  RiAddLine,
  RiArrowDownSLine,
  RiArrowLeftRightLine,
  RiArrowUpSLine,
  RiCheckLine,
  RiDeleteBinLine,
  RiFileCopy2Line,
  RiFileList3Line,
  RiGitBranchLine,
  RiLockLine,
  RiSparkling2Line,
  RiStarFill,
  RiStarLine,
  RiVipCrownLine,
} from '@remixicon/react';
import { Drawer, DrawerHeader } from '@/components/base/drawer/drawer';
import { Tabs, TabList, Tab, TabPanel } from '@/components/base/tabs/tabs';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Input } from '@/components/base/input/input';
import { Textarea } from '@/components/base/textarea/textarea';
import { Select, SelectItem } from '@/components/base/select/select';
import { Chip, type ChipColor } from '@/components/base/badges/chip';
import { AlertDialog } from '@/components/base/modal/modal';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import type { ResumeDocument } from '@/core/resumeSchema';
import type { ResumeDocMeta } from '@/core/storageRepository';
import {
  diffResumeDocuments,
  type BulletDiffItem,
  type DiffStatus,
  type DiffToken,
  type FieldDiffItem,
} from '@/core/versionDiff';
import {
  analyzeJdGapWithMaster,
  extractJobMetadataFromJd,
  type MasterEvidenceMatch,
} from '@/methodology/jdGapAnalyzer';
import { cx } from '@/utils/cx';

export const DOCHUB_DRAFT_STORAGE_KEY = 'tailorcv_dochub_tailored_draft_v1';

interface TailoredDraftCache {
  jdDraft: string;
  roleDraft: string;
  titleDraft: string;
  roleTouched: boolean;
  titleTouched: boolean;
}

const EMPTY_DRAFT: TailoredDraftCache = {
  jdDraft: '',
  roleDraft: '',
  titleDraft: '',
  roleTouched: false,
  titleTouched: false,
};

let moduleDraftCache: TailoredDraftCache | null = null;

function readTailoredDraftCache(): TailoredDraftCache {
  try {
    const raw = sessionStorage.getItem(DOCHUB_DRAFT_STORAGE_KEY);
    if (!raw) {
      moduleDraftCache = null;
      return EMPTY_DRAFT;
    }
    const parsed = JSON.parse(raw) as Partial<TailoredDraftCache>;
    const hydrated: TailoredDraftCache = {
      jdDraft: typeof parsed.jdDraft === 'string' ? parsed.jdDraft : '',
      roleDraft: typeof parsed.roleDraft === 'string' ? parsed.roleDraft : '',
      titleDraft: typeof parsed.titleDraft === 'string' ? parsed.titleDraft : '',
      roleTouched: Boolean(parsed.roleTouched),
      titleTouched: Boolean(parsed.titleTouched),
    };
    moduleDraftCache = hydrated;
    return hydrated;
  } catch {
    // Fallback to module cache only when sessionStorage is inaccessible
    return moduleDraftCache ?? EMPTY_DRAFT;
  }
}

function writeTailoredDraftCache(next: TailoredDraftCache): void {
  const isEmpty = !next.jdDraft && !next.roleDraft && !next.titleDraft;
  moduleDraftCache = isEmpty ? null : next;
  try {
    if (isEmpty) {
      sessionStorage.removeItem(DOCHUB_DRAFT_STORAGE_KEY);
    } else {
      sessionStorage.setItem(DOCHUB_DRAFT_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Keep in-memory module cache even if sessionStorage is unavailable
  }
}

export interface DocumentHubDrawerProps {
  isOpen: boolean;
  activeDoc: ResumeDocument;
  documents: ResumeDocMeta[];
  maxDocuments: number;
  allowCrossVersionDiff: boolean;
  onSwitchDocument: (docId: string) => void;
  onCreateTailoredFromMaster: (params: {
    parentId: string;
    title: string;
    targetRole: string;
    targetJd: string;
  }) => void;
  onSetMasterRole: (docId: string) => void;
  onDeleteDocument: (docId: string) => void;
  onLoadDocumentById: (docId: string) => ResumeDocument | null;
  onAdoptMasterKeyword?: (keyword: string) => void;
  onOpenUpgradeModal: () => void;
  onClose: () => void;
}

function getDiffStatusMeta(locale: UiLocale): Record<DiffStatus, { label: string; color: ChipColor }> {
  return locale === 'en-US'
    ? {
        added: { label: 'Added', color: 'lime' },
        removed: { label: 'Removed', color: 'rose' },
        modified: { label: 'Edited', color: 'blue' },
        unchanged: { label: 'Unchanged', color: 'neutral' },
      }
    : {
        added: { label: '新增', color: 'lime' },
        removed: { label: '移除', color: 'rose' },
        modified: { label: '修改', color: 'blue' },
        unchanged: { label: '未变更', color: 'neutral' },
      };
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

function buildDefaultTailoredTitle(role: string, company: string, locale: UiLocale): string {
  const suffix = locale === 'en-US' ? 'Tailored' : '定向版';
  if (company && role) return `${company} · ${role}`;
  if (role) return `${role} · ${suffix}`;
  if (company) return `${company} · ${suffix}`;
  return '';
}

function formatSourceLocation(source: MasterEvidenceMatch, locale: UiLocale): string {
  if (source.bulletIndex !== undefined) {
    return locale === 'en-US'
      ? `${source.entryTitle} · Bullet #${source.bulletIndex + 1}`
      : `${source.entryTitle} · 第 ${source.bulletIndex + 1} 条`;
  }
  return source.entryTitle;
}

const WordDiffView: React.FC<{ tokens: DiffToken[]; emptyLabel: string; className?: string }> = ({
  tokens,
  emptyLabel,
  className,
}) => {
  if (tokens.length === 0) {
    return <span className="text-caption-1-regular text-text-tertiary">{emptyLabel}</span>;
  }
  return (
    <span className={cx('break-words text-body-2-regular text-text-primary', className)}>
      {tokens.map((tok, idx) => {
        if (tok.type === 'added') {
          return (
            <ins
              key={idx}
              className="rounded-sm bg-status-lime-background px-0.5 text-status-lime-text no-underline"
            >
              {tok.value}
            </ins>
          );
        }
        if (tok.type === 'removed') {
          return (
            <del
              key={idx}
              className="rounded-sm bg-status-rose-background px-0.5 text-status-rose-text line-through"
            >
              {tok.value}
            </del>
          );
        }
        return <span key={idx}>{tok.value}</span>;
      })}
    </span>
  );
};

const FieldChangesList: React.FC<{ changes: FieldDiffItem[]; emptyLabel: string }> = ({
  changes,
  emptyLabel,
}) => {
  if (changes.length === 0) return null;
  return (
    <div className="space-y-1.5">
      {changes.map((field) => (
        <div
          key={field.field}
          className="rounded-xl border border-separator-border bg-background-secondary-default px-2.5 py-2"
        >
          <div className="mb-1 text-caption-1-semibold text-text-secondary">{field.label}</div>
          <WordDiffView tokens={field.diffTokens} emptyLabel={emptyLabel} />
        </div>
      ))}
    </div>
  );
};

const BulletDiffsList: React.FC<{
  bullets: BulletDiffItem[];
  statusMeta: Record<DiffStatus, { label: string; color: ChipColor }>;
  emptyLabel: string;
}> = ({ bullets, statusMeta, emptyLabel }) => {
  if (bullets.length === 0) return null;
  return (
    <div className="space-y-1.5">
      {bullets.map((bullet) => {
        const meta = statusMeta[bullet.status];
        return (
          <div
            key={`${bullet.id}-${bullet.status}`}
            className="flex items-start gap-2 rounded-xl border border-separator-border bg-background-secondary-default px-2.5 py-2"
          >
            <Chip color={meta.color} variant="caption" className="mt-0.5 shrink-0">
              {meta.label}
            </Chip>
            <div className="min-w-0 flex-1">
              <WordDiffView tokens={bullet.diffTokens} emptyLabel={emptyLabel} />
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const DocumentHubDrawer: React.FC<DocumentHubDrawerProps> = ({
  isOpen,
  activeDoc,
  documents,
  maxDocuments,
  allowCrossVersionDiff,
  onSwitchDocument,
  onCreateTailoredFromMaster,
  onSetMasterRole,
  onDeleteDocument,
  onLoadDocumentById,
  onAdoptMasterKeyword,
  onOpenUpgradeModal,
  onClose,
}) => {
  const uiLocale: UiLocale = useOptionalI18n()?.locale ?? 'zh-CN';
  const isEn = uiLocale === 'en-US';
  const diffStatusMeta = useMemo(() => getDiffStatusMeta(uiLocale), [uiLocale]);
  const emptyDiffLabel = isEn ? '(Empty)' : '（空）';

  const initialDraft = readTailoredDraftCache();
  const [selectedTab, setSelectedTab] = useState<'hub' | 'diff'>('hub');
  const [createExpanded, setCreateExpanded] = useState(true);
  const [jdDraft, setJdDraft] = useState(initialDraft.jdDraft);
  const [roleDraft, setRoleDraft] = useState(initialDraft.roleDraft);
  const [titleDraft, setTitleDraft] = useState(initialDraft.titleDraft);
  const [roleTouched, setRoleTouched] = useState(initialDraft.roleTouched);
  const [titleTouched, setTitleTouched] = useState(initialDraft.titleTouched);
  const [pendingDelete, setPendingDelete] = useState<ResumeDocMeta | null>(null);
  const [adoptedKeywords, setAdoptedKeywords] = useState<string[]>([]);

  const hubScrollFade = useScrollFade();
  const diffScrollFade = useScrollFade();

  const masterDocs = useMemo(
    () => documents.filter((d) => d.role === 'master'),
    [documents],
  );
  const tailoredDocs = useMemo(
    () => documents.filter((d) => d.role !== 'master'),
    [documents],
  );

  const primaryMasterMeta = useMemo(
    () => masterDocs[0] ?? documents[0] ?? null,
    [masterDocs, documents],
  );

  const activeDocMeta = useMemo(
    () => documents.find((d) => d.id === activeDoc.id) ?? null,
    [documents, activeDoc.id],
  );

  const docTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const doc of documents) {
      map.set(doc.id, doc.title);
    }
    return map;
  }, [documents]);

  const defaultBaseId = useMemo(() => {
    if (activeDocMeta?.role === 'tailored' && activeDocMeta.parentId) {
      const parentExists = documents.some((d) => d.id === activeDocMeta.parentId);
      if (parentExists) return activeDocMeta.parentId;
    }
    return primaryMasterMeta?.id ?? activeDoc.id;
  }, [activeDocMeta, documents, primaryMasterMeta, activeDoc.id]);

  const [baseDocId, setBaseDocId] = useState<string>(defaultBaseId);
  const [targetDocId, setTargetDocId] = useState<string>(activeDoc.id);

  // Sync draft changes to module cache + sessionStorage so upgrade round-trips never lose input
  useEffect(() => {
    writeTailoredDraftCache({
      jdDraft,
      roleDraft,
      titleDraft,
      roleTouched,
      titleTouched,
    });
  }, [jdDraft, roleDraft, titleDraft, roleTouched, titleTouched]);

  useEffect(() => {
    if (!isOpen) return;
    const restored = readTailoredDraftCache();
    if (restored.jdDraft || restored.roleDraft || restored.titleDraft) {
      setJdDraft(restored.jdDraft);
      setRoleDraft(restored.roleDraft);
      setTitleDraft(restored.titleDraft);
      setRoleTouched(restored.roleTouched);
      setTitleTouched(restored.titleTouched);
      setCreateExpanded(true);
    }
    setBaseDocId(defaultBaseId);
    setTargetDocId(activeDoc.id);
    setAdoptedKeywords([]);
    hubScrollFade.reset();
    diffScrollFade.reset();
  }, [isOpen, defaultBaseId, activeDoc.id, hubScrollFade.reset, diffScrollFade.reset]);

  useEffect(() => {
    if (documents.length === 0) return;
    if (!documents.some((d) => d.id === baseDocId)) {
      setBaseDocId(defaultBaseId);
    }
    if (!documents.some((d) => d.id === targetDocId)) {
      setTargetDocId(activeDoc.id);
    }
  }, [documents, baseDocId, targetDocId, defaultBaseId, activeDoc.id]);

  const extractedMeta = useMemo(() => extractJobMetadataFromJd(jdDraft), [jdDraft]);

  const handleJdChange = (nextJd: string) => {
    setJdDraft(nextJd);
    const meta = extractJobMetadataFromJd(nextJd);
    if (!roleTouched) {
      setRoleDraft(meta.role);
    }
    if (!titleTouched) {
      setTitleDraft(buildDefaultTailoredTitle(meta.role, meta.company, uiLocale));
    }
  };

  const isUnlimited = maxDocuments >= 999;
  const isAtLimit = !isUnlimited && documents.length >= maxDocuments;
  const capacityLabel = isUnlimited
    ? isEn
      ? `${documents.length} / Unlimited`
      : `${documents.length} / 无限`
    : `${documents.length} / ${maxDocuments}`;

  const handleCreateSubmit = () => {
    if (isAtLimit) {
      // Preserve draft before navigating to Upgrade modal
      writeTailoredDraftCache({
        jdDraft,
        roleDraft,
        titleDraft,
        roleTouched,
        titleTouched,
      });
      onOpenUpgradeModal();
      return;
    }
    const parentId = primaryMasterMeta?.id || activeDoc.id;
    const cleanRole = roleDraft.trim() || extractedMeta.role || (isEn ? 'Target Role' : '目标岗位');
    const cleanTitle =
      titleDraft.trim() ||
      buildDefaultTailoredTitle(cleanRole, extractedMeta.company, uiLocale) ||
      `${cleanRole} · ${isEn ? 'Tailored' : '定向版'}`;

    onCreateTailoredFromMaster({
      parentId,
      title: cleanTitle,
      targetRole: cleanRole,
      targetJd: jdDraft.trim(),
    });

    setJdDraft('');
    setRoleDraft('');
    setTitleDraft('');
    setRoleTouched(false);
    setTitleTouched(false);
    writeTailoredDraftCache(EMPTY_DRAFT);
    setCreateExpanded(false);
  };

  const resolveDoc = (docId: string): ResumeDocument | null => {
    if (!docId) return null;
    if (docId === activeDoc.id) return activeDoc;
    return onLoadDocumentById(docId);
  };

  const baseDoc = useMemo(
    () => (allowCrossVersionDiff ? resolveDoc(baseDocId) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allowCrossVersionDiff, baseDocId, activeDoc, documents],
  );

  const targetDoc = useMemo(
    () => (allowCrossVersionDiff ? resolveDoc(targetDocId) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allowCrossVersionDiff, targetDocId, activeDoc, documents],
  );

  const diffReport = useMemo(() => {
    if (!allowCrossVersionDiff || !baseDoc || !targetDoc || baseDoc.id === targetDoc.id) {
      return null;
    }
    return diffResumeDocuments(baseDoc, targetDoc);
  }, [allowCrossVersionDiff, baseDoc, targetDoc]);

  const masterDocForGap = useMemo(() => {
    if (activeDocMeta?.role !== 'tailored') return null;
    const masterId =
      (activeDocMeta.parentId && documents.some((d) => d.id === activeDocMeta.parentId)
        ? activeDocMeta.parentId
        : primaryMasterMeta?.id) || '';
    if (!masterId || masterId === activeDoc.id) return null;
    return resolveDoc(masterId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDocMeta, documents, primaryMasterMeta, activeDoc]);

  const masterGapReport = useMemo(() => {
    if (!masterDocForGap) return null;
    return analyzeJdGapWithMaster({
      currentDoc: activeDoc,
      masterDoc: masterDocForGap,
    });
  }, [activeDoc, masterDocForGap]);

  const sortedInjectableItems = useMemo(() => {
    if (!masterGapReport) return [];
    const fromDetails =
      masterGapReport.injectableDetails && masterGapReport.injectableDetails.length > 0
        ? masterGapReport.injectableDetails
        : masterGapReport.details
            .filter((d) => d.status === 'injectable')
            .map((d) => ({
              keyword: d.keyword,
              hasExperienceEvidence: Boolean(d.masterHasExperienceEvidence),
              sources: d.masterSources ?? [],
            }));
    if (fromDetails.length > 0) {
      return [...fromDetails].sort(
        (a, b) => Number(b.hasExperienceEvidence) - Number(a.hasExperienceEvidence),
      );
    }
    return masterGapReport.injectableFromMaster.map((keyword) => ({
      keyword,
      hasExperienceEvidence: false,
      sources: [] as MasterEvidenceMatch[],
    }));
  }, [masterGapReport]);

  const handleAdoptKeyword = (keyword: string) => {
    if (!onAdoptMasterKeyword) return;
    onAdoptMasterKeyword(keyword);
    setAdoptedKeywords((prev) => (prev.includes(keyword) ? prev : [...prev, keyword]));
  };

  const renderDocCard = (doc: ResumeDocMeta) => {
    const isActive = doc.id === activeDoc.id;
    const isMaster = doc.role === 'master';
    const parentTitle = doc.parentId ? docTitleMap.get(doc.parentId) : undefined;
    const canDelete = documents.length > 1;

    return (
      <div
        key={doc.id}
        className={cx(
          'space-y-2.5 rounded-2xl border p-3.5 transition-colors',
          isActive
            ? 'border-accent-500 bg-accent-50/40'
            : 'border-border-button-default bg-background-primary-default hover:border-border-button-hover',
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              if (!isActive) {
                onSwitchDocument(doc.id);
              }
            }}
            className="min-w-0 flex-1 cursor-pointer rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-body-medium text-text-primary">{doc.title}</span>
              <Chip color={isMaster ? 'purple' : 'blue'} variant="caption">
                {isMaster
                  ? isEn
                    ? 'Master'
                    : '母版 Master'
                  : isEn
                    ? 'Tailored'
                    : '岗位定向版'}
              </Chip>
              {isActive ? (
                <Chip color="lime" variant="caption">
                  {isEn ? 'Active' : '当前编辑'}
                </Chip>
              ) : null}
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {doc.targetJobTitle ? (
                <Chip color="soft" variant="caption">
                  {isEn ? `Target: ${doc.targetJobTitle}` : `目标：${doc.targetJobTitle}`}
                </Chip>
              ) : null}
              {!isMaster && doc.parentId ? (
                <span className="inline-flex items-center gap-1 text-caption-1-regular text-text-secondary">
                  <RiGitBranchLine className="size-3.5 shrink-0 text-foreground-icon-tertiary" />
                  <span className="truncate">
                    {parentTitle
                      ? isEn
                        ? `Derived from "${parentTitle}"`
                        : `派生自「${parentTitle}」`
                      : isEn
                        ? 'Original master removed'
                        : '原母版已移除'}
                  </span>
                </span>
              ) : null}
            </div>

            <div className="mt-1 text-caption-1-regular text-text-tertiary">
              {isEn ? 'Updated ' : '更新于 '}
              {formatDateTime(doc.updatedAt)}
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {!isActive ? (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => onSwitchDocument(doc.id)}
              >
                {isEn ? 'Edit' : '切换编辑'}
              </Button>
            ) : null}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-separator-border pt-2">
          <div>
            {!isMaster ? (
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={RiStarLine}
                onClick={() => onSetMasterRole(doc.id)}
              >
                {isEn ? 'Set as Master' : '设为母版'}
              </Button>
            ) : (
              <span className="inline-flex items-center gap-1 text-caption-1-medium text-text-secondary">
                <RiStarFill className="size-3.5 text-status-purple-text" />
                {isEn ? 'Full source-of-truth master' : '全量事实源母版'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {documents.length > 1 && !isActive ? (
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={allowCrossVersionDiff ? undefined : RiLockLine}
                title={
                  allowCrossVersionDiff
                    ? undefined
                    : isEn
                      ? 'Pro feature: cross-version structured diff'
                      : 'Pro 功能：跨版本结构化 Diff 对比'
                }
                onClick={() => {
                  setBaseDocId(doc.id);
                  setTargetDocId(activeDoc.id);
                  setSelectedTab('diff');
                }}
              >
                {isEn ? 'Compare' : '与当前对比'}
              </Button>
            ) : null}
            <IconButton
              size="small"
              icon={RiDeleteBinLine}
              disabled={!canDelete}
              aria-label={
                canDelete
                  ? isEn
                    ? `Delete résumé ${doc.title}`
                    : `删除简历 ${doc.title}`
                  : isEn
                    ? 'Keep at least 1 résumé'
                    : '至少保留 1 份简历'
              }
              title={
                canDelete
                  ? isEn
                    ? `Delete ${doc.title}`
                    : `删除 ${doc.title}`
                  : isEn
                    ? 'Cannot delete the last résumé'
                    : '禁止删光最后 1 份简历'
              }
              onClick={() => {
                if (canDelete) setPendingDelete(doc);
              }}
              className={cx(canDelete && 'text-text-error-primary')}
            />
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <Drawer
        isOpen={isOpen}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        placement="end"
        size="lg"
      >
        <DrawerHeader
          icon={RiFileCopy2Line}
          title={
            <span className="inline-flex items-center gap-2">
              <span>{isEn ? 'Document Library' : '一母多投文档库'}</span>
              <Chip color={isAtLimit ? 'orange' : 'neutral'} variant="caption">
                {capacityLabel}
              </Chip>
            </span>
          }
          description={
            isEn
              ? 'Maintain one full master résumé, tailor copies per JD, and inspect structured diffs.'
              : '维护 1 份全量母版，按不同岗位 JD 派生定向版并做跨版本结构化 Diff'
          }
          closeLabel={isEn ? 'Close document library drawer' : '关闭文档库抽屉'}
        />

        <Tabs
          selectedKey={selectedTab}
          onSelectionChange={(key) => {
            const next = String(key) === 'diff' ? 'diff' : 'hub';
            setSelectedTab(next);
          }}
          className="flex min-h-0 flex-1 flex-col gap-0"
        >
          <div className="shrink-0 px-4">
            <TabList aria-label={isEn ? 'Document library and diff' : '文档库与版本对比'}>
              <Tab id="hub" icon={RiFileList3Line} count={capacityLabel}>
                {isEn ? 'Library' : '文档列表'}
              </Tab>
              <Tab
                id="diff"
                icon={allowCrossVersionDiff ? RiGitBranchLine : RiLockLine}
              >
                {isEn ? 'Cross-version Diff' : '跨版本 Diff 对比'}
              </Tab>
            </TabList>
          </div>

          <TabPanel
            id="hub"
            className="relative flex min-h-0 flex-1 flex-col -mb-4"
          >
            <div
              onScroll={hubScrollFade.onScroll}
              className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4"
            >
              {/* FREE Feature Card: Master Zero-Fabrication Evidence Recovery (surfaced in main Hub tab!) */}
              {masterDocForGap && masterGapReport ? (
                <section
                  aria-label={isEn ? 'Free master evidence recovery' : '母版零编造实证召回'}
                  className="space-y-3 rounded-2xl border border-status-cyan-text/30 bg-background-secondary-default p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <RiSparkling2Line className="size-4 shrink-0 text-status-cyan-text" aria-hidden />
                      <h3 className="text-body-medium text-text-primary">
                        {isEn ? 'Zero-Fabrication Master Evidence Recall' : '母版零编造实证召回'}
                      </h3>
                      <Chip color="lime" variant="caption">
                        {isEn ? 'Free' : '免费'}
                      </Chip>
                    </div>
                    {masterGapReport.hasTargetJd ? (
                      <Chip color="blue" variant="caption" className="tabular-nums">
                        {isEn
                          ? `Fit ${masterGapReport.matchRate}% → up to ${masterGapReport.potentialMatchRate}%`
                          : `命中率 ${masterGapReport.matchRate}% → 可达 ${masterGapReport.potentialMatchRate}%`}
                      </Chip>
                    ) : null}
                  </div>

                  {!masterGapReport.hasTargetJd ? (
                    <p className="text-body-2-regular text-text-tertiary">
                      {isEn
                        ? 'Add a target JD to this tailored copy to surface real evidence already proven in your master résumé.'
                        : '当前定向版尚未填写目标 JD，补充 JD 后将自动比对母版事实并标出可零编造补回的实证片段。'}
                    </p>
                  ) : sortedInjectableItems.length === 0 ? (
                    <p className="text-body-2-regular text-text-secondary">
                      {isEn
                        ? 'This tailored copy already covers all JD-relevant keywords found in your master résumé.'
                        : '当前定向版已覆盖母版中与该 JD 相关的全部关键词，无遗漏实证项。'}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-caption-1-regular text-text-secondary">
                        {isEn
                          ? `Found ${sortedInjectableItems.length} JD keyword(s) backed by your master "${masterDocForGap.title}". Inspect the original sentence before recovering:`
                          : `在母版「${masterDocForGap.title}」中检出 ${sortedInjectableItems.length} 项当前版漏掉的 JD 关键词，请核对原句来源后一键零编造补回：`}
                      </p>
                      <div className="space-y-2">
                        {sortedInjectableItems.map((entry) => {
                          const adopted = adoptedKeywords.includes(entry.keyword);
                          const primarySource =
                            entry.sources.find(
                              (s) => s.sourceType === 'experience' || s.sourceType === 'project',
                            ) ?? entry.sources[0];

                          return (
                            <div
                              key={entry.keyword}
                              className="space-y-1.5 rounded-xl border border-separator-border bg-background-primary-default p-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-body-2-semibold text-text-primary">
                                    {entry.keyword}
                                  </span>
                                  <Chip
                                    color={entry.hasExperienceEvidence ? 'cyan' : 'yellow'}
                                    variant="caption"
                                  >
                                    {entry.hasExperienceEvidence
                                      ? isEn
                                        ? 'Experience prose proof'
                                        : '来自经历正文实证'
                                      : isEn
                                        ? 'Skills / summary only'
                                        : '仅来自技能栏'}
                                  </Chip>
                                </div>
                                <Button
                                  variant={adopted ? 'secondary' : 'primary'}
                                  size="xs"
                                  disabled={!onAdoptMasterKeyword || adopted}
                                  leadingIcon={adopted ? RiCheckLine : RiAddLine}
                                  onClick={() => handleAdoptKeyword(entry.keyword)}
                                >
                                  {adopted
                                    ? isEn
                                      ? `Recovered ${entry.keyword}`
                                      : `已补回 ${entry.keyword}`
                                    : isEn
                                      ? `Recover ${entry.keyword}`
                                      : `补回 ${entry.keyword}`}
                                </Button>
                              </div>

                              {primarySource ? (
                                <div className="rounded-lg bg-background-secondary-default px-2.5 py-1.5 text-caption-1-regular">
                                  <div className="text-caption-2-semibold text-text-secondary">
                                    {formatSourceLocation(primarySource, uiLocale)}
                                  </div>
                                  <p className="mt-0.5 text-text-primary">
                                    “{primarySource.snippet}”
                                  </p>
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              ) : null}

              {/* Top: One-click tailored derivation from master */}
              <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                <button
                  type="button"
                  onClick={() => setCreateExpanded((v) => !v)}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <RiSparkling2Line className="size-4 shrink-0 text-accent-600" />
                    <span className="truncate text-body-medium text-text-primary">
                      {isEn
                        ? 'Create tailored résumé from master by JD'
                        : '从当前母版按 JD 一键派生岗位定制版'}
                    </span>
                  </div>
                  {createExpanded ? (
                    <RiArrowUpSLine className="size-4 shrink-0 text-foreground-icon-secondary" />
                  ) : (
                    <RiArrowDownSLine className="size-4 shrink-0 text-foreground-icon-secondary" />
                  )}
                </button>

                {createExpanded ? (
                  <div className="mt-3 space-y-3 border-t border-separator-border pt-3">
                    {isAtLimit ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-status-orange-text/25 bg-status-orange-background px-3 py-2.5">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="text-body-2-medium text-status-orange-text">
                            {isEn
                              ? `Library limit reached (${documents.length} / ${maxDocuments})`
                              : `已达当前版本上限（${documents.length} / ${maxDocuments} 份）`}
                          </div>
                          <p className="text-caption-1-regular text-text-secondary">
                            {isEn
                              ? 'Free includes 1 master + 1 tailored copy. Upgrade to Pro for unlimited tailored roles & cross-version diff.'
                              : '免费基础版含 1 母版 + 1 定向版，升级 Pro 解锁无限岗位派生版与跨版本 Diff。'}
                          </p>
                          {jdDraft.trim() ? (
                            <p className="text-caption-2-medium text-status-blue-text">
                              {isEn
                                ? 'Your JD draft is saved automatically and will restore after upgrading.'
                                : '已自动暂存你的 JD 草稿，升级返回后将自动恢复，不会丢失输入。'}
                            </p>
                          ) : null}
                        </div>
                        <Button
                          variant="primary"
                          size="xs"
                          leadingIcon={RiVipCrownLine}
                          onClick={onOpenUpgradeModal}
                        >
                          {isEn ? 'Upgrade Pro' : '升级 Pro'}
                        </Button>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-1.5 text-caption-1-regular text-text-secondary">
                      <span>{isEn ? 'Source master:' : '派生母版源：'}</span>
                      <Chip color="purple" variant="caption">
                        {primaryMasterMeta?.title || activeDoc.title}
                      </Chip>
                    </div>

                    <Textarea
                      label={
                        isEn
                          ? 'Paste target job description (0-LLM auto-extracts role & title)'
                          : '粘贴目标岗位 JD（0-LLM 自动识别岗位与标题）'
                      }
                      size="small"
                      rows={4}
                      value={jdDraft}
                      onChange={handleJdChange}
                      placeholder={
                        isEn
                          ? 'Paste the full JD, e.g. [Stripe] Staff Frontend Engineer (React / TypeScript)...'
                          : '粘贴完整 JD，例如：【字节跳动】高级前端工程师（React / TypeScript）...'
                      }
                    />

                    {(extractedMeta.company || extractedMeta.role || extractedMeta.jobId) ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-caption-1-regular text-text-tertiary">
                          {isEn ? 'Detected:' : '自动识别：'}
                        </span>
                        {extractedMeta.company ? (
                          <Chip color="blue" variant="caption">
                            {isEn ? `Company: ${extractedMeta.company}` : `公司：${extractedMeta.company}`}
                          </Chip>
                        ) : null}
                        {extractedMeta.role ? (
                          <Chip color="lime" variant="caption">
                            {isEn ? `Role: ${extractedMeta.role}` : `岗位：${extractedMeta.role}`}
                          </Chip>
                        ) : null}
                        {extractedMeta.jobId ? (
                          <Chip color="neutral" variant="caption">
                            {isEn ? `ID: ${extractedMeta.jobId}` : `编号：${extractedMeta.jobId}`}
                          </Chip>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <Input
                        label={isEn ? 'Target role title' : '目标岗位名'}
                        size="small"
                        value={roleDraft}
                        onChange={(val) => {
                          setRoleTouched(true);
                          setRoleDraft(val);
                          if (!titleTouched) {
                            setTitleDraft(
                              buildDefaultTailoredTitle(val.trim(), extractedMeta.company, uiLocale),
                            );
                          }
                        }}
                        placeholder={isEn ? 'e.g. Senior Frontend Architect' : '例如：高级前端架构师'}
                      />
                      <Input
                        label={isEn ? 'Tailored copy title' : '派生版本标题'}
                        size="small"
                        value={titleDraft}
                        onChange={(val) => {
                          setTitleTouched(true);
                          setTitleDraft(val);
                        }}
                        placeholder={
                          isEn ? 'e.g. Stripe · Senior Frontend Architect' : '例如：字节跳动 · 高级前端架构师'
                        }
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-caption-1-regular text-text-tertiary">
                        {isEn
                          ? 'Deep-clones your master experience without mutating the master.'
                          : '将完整深拷贝母版经历与事实，绝不污染母版内容'}
                      </span>
                      <Button
                        variant="primary"
                        size="small"
                        leadingIcon={isAtLimit ? RiVipCrownLine : RiAddLine}
                        onClick={handleCreateSubmit}
                      >
                        {isAtLimit
                          ? isEn
                            ? 'Upgrade for unlimited copies'
                            : '升级解锁更多版本'
                          : isEn
                            ? 'Create tailored copy'
                            : '派生岗位定制版'}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Master Résumés */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-caption-1-semibold text-text-secondary">
                    {isEn
                      ? `Master Résumé (${masterDocs.length})`
                      : `母版简历 Master（${masterDocs.length}）`}
                  </h3>
                  <span className="text-caption-1-regular text-text-tertiary">
                    {isEn ? 'Full experience & verified metrics' : '保留全量经历与量化事实'}
                  </span>
                </div>
                {masterDocs.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border-button-default p-4 text-center text-body-2-regular text-text-tertiary">
                    {isEn
                      ? 'No master designated yet. Click "Set as Master" on any copy below.'
                      : '尚未指定母版，可在下方定向版点击「设为母版」。'}
                  </div>
                ) : (
                  <div className="space-y-2.5">{masterDocs.map(renderDocCard)}</div>
                )}
              </section>

              {/* Tailored Résumés */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-caption-1-semibold text-text-secondary">
                    {isEn
                      ? `Tailored Copies (${tailoredDocs.length})`
                      : `岗位定向版 Tailored（${tailoredDocs.length}）`}
                  </h3>
                  <span className="text-caption-1-regular text-text-tertiary">
                    {isEn ? 'Focused per target JD' : '按 JD 裁剪重点与关键词'}
                  </span>
                </div>
                {tailoredDocs.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border-button-default p-5 text-center text-body-2-regular text-text-tertiary">
                    {isEn
                      ? 'No tailored copies yet. Paste a JD above to branch one from your master.'
                      : '暂无岗位定向版，粘贴目标 JD 即可从母版一键派生专属版本。'}
                  </div>
                ) : (
                  <div className="space-y-2.5">{tailoredDocs.map(renderDocCard)}</div>
                )}
              </section>
            </div>
            <ScrollFade
              progress={hubScrollFade.progress}
              surfaceClassName="from-background-full"
            />
          </TabPanel>

          <TabPanel
            id="diff"
            className="relative flex min-h-0 flex-1 flex-col -mb-4"
          >
            <div
              onScroll={diffScrollFade.onScroll}
              className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4"
            >
              {/* Pro Unlock Card for Cross-Version Diff */}
              {!allowCrossVersionDiff ? (
                <div className="space-y-4 rounded-3xl border border-border-button-default bg-background-secondary-default p-5">
                  <div className="flex items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-status-purple-background text-status-purple-text">
                      <RiVipCrownLine className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-headline-medium text-text-primary">
                          {isEn ? 'Structured Cross-Version Diff' : '跨版本结构化 Diff 对比'}
                        </h3>
                        <Chip color="purple" variant="caption">
                          {isEn ? 'Pro' : 'Pro 专属'}
                        </Chip>
                      </div>
                      <p className="text-body-2-regular text-text-secondary">
                        {isEn
                          ? 'Compare any two résumés (Master vs. Tailored, Role A vs. Role B) with word-level additions, removals, and section summaries.'
                          : '对比任意两份简历（如母版 vs 岗位定向版、A 岗 vs B 岗），精准呈现基础信息、工作/项目经历、技能栈与教育背景的增删改及词级红删绿增高亮。'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="rounded-xl border border-separator-border bg-background-primary-default p-3">
                      <div className="text-body-2-medium text-text-primary">
                        {isEn ? 'Word-level Diff' : '词级红删绿增 Diff'}
                      </div>
                      <p className="mt-0.5 text-caption-1-regular text-text-tertiary">
                        {isEn
                          ? 'Inspect every bullet rewrite and trim before submitting.'
                          : '逐条 Bullet 精确定位改写与裁剪细节，投递前复核不漏重点'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-separator-border bg-background-primary-default p-3">
                      <div className="text-body-2-medium text-text-primary">
                        {isEn ? 'Unlimited Tailored Roles + Delivery Pack' : '无限岗位派生 + 投递包'}
                      </div>
                      <p className="mt-0.5 text-caption-1-regular text-text-tertiary">
                        {isEn
                          ? 'Unlock unlimited tailored copies, cross-version diffs, and one-click job delivery packs.'
                          : '一次解锁无限份定向简历、跨版本对比与面试高频追问准备'}
                      </p>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <Button
                      variant="primary"
                      size="medium"
                      leadingIcon={RiVipCrownLine}
                      onClick={onOpenUpgradeModal}
                    >
                      {isEn ? 'Upgrade to Pro' : '升级商业增强版 Pro 解锁'}
                    </Button>
                  </div>
                </div>
              ) : documents.length < 2 ? (
                <div className="rounded-2xl border border-dashed border-border-button-default p-6 text-center text-body-2-regular text-text-tertiary">
                  {isEn
                    ? 'You only have 1 résumé so far. Create at least one tailored copy to compare versions.'
                    : '当前仅有 1 份简历，请先在「一母多投文档库」派生至少 1 份岗位定向版后再进行跨版本对比。'}
                </div>
              ) : (
                <>
                  {/* Base / Target Version Selectors */}
                  <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                      <div className="min-w-0 flex-1">
                        <Select
                          label={isEn ? 'Base version (default Master)' : '基准版本（默认母版）'}
                          size="sm"
                          selectedKey={baseDocId}
                          onSelectionChange={(k) => setBaseDocId(String(k))}
                        >
                          {documents.map((doc) => (
                            <SelectItem key={doc.id} id={doc.id} textValue={doc.title}>
                              <span className="flex items-center gap-1.5 truncate">
                                <span className="truncate">{doc.title}</span>
                                <span className="text-caption-1-regular text-text-tertiary">
                                  {doc.role === 'master'
                                    ? isEn
                                      ? 'Master'
                                      : '母版'
                                    : isEn
                                      ? 'Tailored'
                                      : '定向'}
                                </span>
                              </span>
                            </SelectItem>
                          ))}
                        </Select>
                      </div>

                      <div className="flex shrink-0 justify-center">
                        <IconButton
                          size="small"
                          icon={RiArrowLeftRightLine}
                          aria-label={isEn ? 'Swap base and target versions' : '互换基准版本与目标版本'}
                          onClick={() => {
                            setBaseDocId(targetDocId);
                            setTargetDocId(baseDocId);
                          }}
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <Select
                          label={isEn ? 'Target version (default Active)' : '目标版本（默认当前版）'}
                          size="sm"
                          selectedKey={targetDocId}
                          onSelectionChange={(k) => setTargetDocId(String(k))}
                        >
                          {documents.map((doc) => (
                            <SelectItem key={doc.id} id={doc.id} textValue={doc.title}>
                              <span className="flex items-center gap-1.5 truncate">
                                <span className="truncate">{doc.title}</span>
                                <span className="text-caption-1-regular text-text-tertiary">
                                  {doc.role === 'master'
                                    ? isEn
                                      ? 'Master'
                                      : '母版'
                                    : isEn
                                      ? 'Tailored'
                                      : '定向'}
                                </span>
                              </span>
                            </SelectItem>
                          ))}
                        </Select>
                      </div>
                    </div>
                  </div>

                  {baseDocId === targetDocId ? (
                    <div className="rounded-2xl border border-dashed border-border-button-default p-6 text-center text-body-2-regular text-text-tertiary">
                      {isEn
                        ? 'Base and target are the same document. Pick two different versions.'
                        : '基准版本与目标版本相同，请选择两份不同的文档进行对比。'}
                    </div>
                  ) : !baseDoc || !targetDoc ? (
                    <div className="rounded-2xl border border-dashed border-border-button-default p-6 text-center text-body-2-regular text-text-tertiary">
                      {isEn
                        ? 'Could not load the selected document. Switch to it once to save before comparing.'
                        : '未能读取所选文档内容，请先切换到该文档保存一次后再试。'}
                    </div>
                  ) : !diffReport || !diffReport.hasChanges ? (
                    <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-6 text-center text-body-2-regular text-text-secondary">
                      {isEn
                        ? `"${baseDoc.title}" and "${targetDoc.title}" are identical.`
                        : `「${baseDoc.title}」与「${targetDoc.title}」内容完全一致，暂无结构或文字差异。`}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* Change Summary Strip */}
                      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-separator-border bg-background-secondary-default px-3.5 py-2.5">
                        <Chip color="blue" variant="caption">
                          {isEn
                            ? `${diffReport.summary.totalChanges} total changes`
                            : `共 ${diffReport.summary.totalChanges} 处变更`}
                        </Chip>
                        {diffReport.summary.basicsChanged > 0 ? (
                          <Chip color="soft" variant="caption">
                            {isEn ? 'Basics' : '基础信息'} {diffReport.summary.basicsChanged}
                          </Chip>
                        ) : null}
                        {diffReport.experienceDiffs.length > 0 ? (
                          <Chip color="soft" variant="caption">
                            {isEn ? 'Experience' : '工作经历'} +{diffReport.summary.experienceAdded} / ~
                            {diffReport.summary.experienceModified} / -
                            {diffReport.summary.experienceRemoved}
                          </Chip>
                        ) : null}
                        {diffReport.projectDiffs.length > 0 ? (
                          <Chip color="soft" variant="caption">
                            {isEn ? 'Projects' : '项目经历'} +{diffReport.summary.projectsAdded} / ~
                            {diffReport.summary.projectsModified} / -
                            {diffReport.summary.projectsRemoved}
                          </Chip>
                        ) : null}
                        {diffReport.skillDiffs.length > 0 ? (
                          <Chip color="soft" variant="caption">
                            {isEn ? 'Skills' : '技能组'} +{diffReport.summary.skillsAdded} / ~
                            {diffReport.summary.skillsModified} / -
                            {diffReport.summary.skillsRemoved}
                          </Chip>
                        ) : null}
                        {diffReport.educationDiffs.length > 0 ? (
                          <Chip color="soft" variant="caption">
                            {isEn ? 'Education' : '教育背景'} {diffReport.educationDiffs.length}
                          </Chip>
                        ) : null}
                        {diffReport.summary.certificationsChanged > 0 ? (
                          <Chip color="soft" variant="caption">
                            {isEn ? 'Certifications' : '证书荣誉'} {diffReport.summary.certificationsChanged}
                          </Chip>
                        ) : null}
                      </div>

                      {diffReport.basicsChanges.length > 0 ? (
                        <section className="space-y-2">
                          <h4 className="text-caption-1-semibold text-text-secondary">
                            {isEn
                              ? `Basics & Target Role (${diffReport.basicsChanges.length})`
                              : `基础信息与目标岗位（${diffReport.basicsChanges.length}）`}
                          </h4>
                          <FieldChangesList
                            changes={diffReport.basicsChanges}
                            emptyLabel={emptyDiffLabel}
                          />
                        </section>
                      ) : null}

                      {diffReport.experienceDiffs.length > 0 ? (
                        <section className="space-y-2">
                          <h4 className="text-caption-1-semibold text-text-secondary">
                            {isEn
                              ? `Experience Changes (${diffReport.experienceDiffs.length})`
                              : `工作经历变更（${diffReport.experienceDiffs.length}）`}
                          </h4>
                          <div className="space-y-2.5">
                            {diffReport.experienceDiffs.map((exp) => {
                              const meta = diffStatusMeta[exp.status];
                              return (
                                <div
                                  key={`${exp.id}-${exp.status}`}
                                  className="space-y-2 rounded-2xl border border-border-button-default bg-background-primary-default p-3"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="truncate text-body-medium text-text-primary">
                                      {exp.title}
                                    </span>
                                    <Chip color={meta.color} variant="caption">
                                      {meta.label}
                                    </Chip>
                                  </div>
                                  <FieldChangesList
                                    changes={exp.fieldChanges}
                                    emptyLabel={emptyDiffLabel}
                                  />
                                  <BulletDiffsList
                                    bullets={exp.bulletDiffs}
                                    statusMeta={diffStatusMeta}
                                    emptyLabel={emptyDiffLabel}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      ) : null}

                      {diffReport.projectDiffs.length > 0 ? (
                        <section className="space-y-2">
                          <h4 className="text-caption-1-semibold text-text-secondary">
                            {isEn
                              ? `Project Changes (${diffReport.projectDiffs.length})`
                              : `项目经历变更（${diffReport.projectDiffs.length}）`}
                          </h4>
                          <div className="space-y-2.5">
                            {diffReport.projectDiffs.map((proj) => {
                              const meta = diffStatusMeta[proj.status];
                              return (
                                <div
                                  key={`${proj.id}-${proj.status}`}
                                  className="space-y-2 rounded-2xl border border-border-button-default bg-background-primary-default p-3"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="truncate text-body-medium text-text-primary">
                                      {proj.title}
                                    </span>
                                    <Chip color={meta.color} variant="caption">
                                      {meta.label}
                                    </Chip>
                                  </div>
                                  <FieldChangesList
                                    changes={proj.fieldChanges}
                                    emptyLabel={emptyDiffLabel}
                                  />
                                  <BulletDiffsList
                                    bullets={proj.bulletDiffs}
                                    statusMeta={diffStatusMeta}
                                    emptyLabel={emptyDiffLabel}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      ) : null}

                      {diffReport.skillDiffs.length > 0 ? (
                        <section className="space-y-2">
                          <h4 className="text-caption-1-semibold text-text-secondary">
                            {isEn
                              ? `Skills Changes (${diffReport.skillDiffs.length})`
                              : `技能栈变更（${diffReport.skillDiffs.length}）`}
                          </h4>
                          <div className="space-y-2.5">
                            {diffReport.skillDiffs.map((skill) => {
                              const meta = diffStatusMeta[skill.status];
                              return (
                                <div
                                  key={`${skill.id}-${skill.status}`}
                                  className="space-y-2 rounded-2xl border border-border-button-default bg-background-primary-default p-3"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="truncate text-body-medium text-text-primary">
                                      {skill.category}
                                    </span>
                                    <Chip color={meta.color} variant="caption">
                                      {meta.label}
                                    </Chip>
                                  </div>
                                  {(skill.addedItems.length > 0 || skill.removedItems.length > 0) ? (
                                    <div className="flex flex-wrap gap-1.5">
                                      {skill.addedItems.map((item) => (
                                        <Chip key={`add-${item}`} color="lime" variant="caption">
                                          + {item}
                                        </Chip>
                                      ))}
                                      {skill.removedItems.map((item) => (
                                        <Chip key={`rem-${item}`} color="rose" variant="caption">
                                          - {item}
                                        </Chip>
                                      ))}
                                    </div>
                                  ) : null}
                                  <div className="rounded-xl border border-separator-border bg-background-secondary-default px-2.5 py-2">
                                    <WordDiffView
                                      tokens={skill.diffTokens}
                                      emptyLabel={emptyDiffLabel}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      ) : null}

                      {diffReport.educationDiffs.length > 0 ? (
                        <section className="space-y-2">
                          <h4 className="text-caption-1-semibold text-text-secondary">
                            {isEn
                              ? `Education Changes (${diffReport.educationDiffs.length})`
                              : `教育背景变更（${diffReport.educationDiffs.length}）`}
                          </h4>
                          <div className="space-y-2.5">
                            {diffReport.educationDiffs.map((edu) => {
                              const meta = diffStatusMeta[edu.status];
                              return (
                                <div
                                  key={`${edu.id}-${edu.status}`}
                                  className="space-y-2 rounded-2xl border border-border-button-default bg-background-primary-default p-3"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="truncate text-body-medium text-text-primary">
                                      {edu.title}
                                    </span>
                                    <Chip color={meta.color} variant="caption">
                                      {meta.label}
                                    </Chip>
                                  </div>
                                  <FieldChangesList
                                    changes={edu.fieldChanges}
                                    emptyLabel={emptyDiffLabel}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      ) : null}

                      {(diffReport.certifications.added.length > 0 ||
                        diffReport.certifications.removed.length > 0) ? (
                        <section className="space-y-2">
                          <h4 className="text-caption-1-semibold text-text-secondary">
                            {isEn ? 'Certifications & Awards' : '证书与荣誉变更'}
                          </h4>
                          <div className="flex flex-wrap gap-1.5 rounded-2xl border border-border-button-default bg-background-primary-default p-3">
                            {diffReport.certifications.added.map((cert) => (
                              <Chip key={`cert-add-${cert}`} color="lime" variant="caption">
                                + {cert}
                              </Chip>
                            ))}
                            {diffReport.certifications.removed.map((cert) => (
                              <Chip key={`cert-rem-${cert}`} color="rose" variant="caption">
                                - {cert}
                              </Chip>
                            ))}
                          </div>
                        </section>
                      ) : null}
                    </div>
                  )}
                </>
              )}
            </div>
            <ScrollFade
              progress={diffScrollFade.progress}
              surfaceClassName="from-background-full"
            />
          </TabPanel>
        </Tabs>
      </Drawer>

      <AlertDialog
        isOpen={Boolean(pendingDelete)}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        title={isEn ? 'Delete this résumé copy?' : '确认删除该简历版本？'}
        description={
          pendingDelete
            ? isEn
              ? `Permanently delete "${pendingDelete.title}" (${
                  pendingDelete.role === 'master' ? 'Master' : 'Tailored'
                }). This cannot be undone.`
              : `将永久移除「${pendingDelete.title}」（${
                  pendingDelete.role === 'master' ? '母版 Master' : '岗位定向版'
                }），删除后无法撤销。`
            : ''
        }
        confirmLabel={isEn ? 'Delete' : '确认删除'}
        cancelLabel={isEn ? 'Cancel' : '取消'}
        onConfirm={() => {
          if (pendingDelete && documents.length > 1) {
            onDeleteDocument(pendingDelete.id);
            setPendingDelete(null);
          }
        }}
      />
    </>
  );
};
