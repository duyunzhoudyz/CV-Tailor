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
  RiSparklingLine,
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
} from '@/methodology/jdGapAnalyzer';
import { cx } from '@/utils/cx';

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

const DIFF_STATUS_META: Record<DiffStatus, { label: string; color: ChipColor }> = {
  added: { label: '新增', color: 'lime' },
  removed: { label: '移除', color: 'rose' },
  modified: { label: '修改', color: 'blue' },
  unchanged: { label: '未变更', color: 'neutral' },
};

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

function buildDefaultTailoredTitle(role: string, company: string): string {
  if (company && role) return `${company} · ${role}`;
  if (role) return `${role} · 定向版`;
  if (company) return `${company} · 定向版`;
  return '';
}

const WordDiffView: React.FC<{ tokens: DiffToken[]; className?: string }> = ({
  tokens,
  className,
}) => {
  if (tokens.length === 0) {
    return <span className="text-caption-1-regular text-text-tertiary">（空）</span>;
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

const FieldChangesList: React.FC<{ changes: FieldDiffItem[] }> = ({ changes }) => {
  if (changes.length === 0) return null;
  return (
    <div className="space-y-1.5">
      {changes.map((field) => (
        <div
          key={field.field}
          className="rounded-xl border border-separator-border bg-background-secondary-default px-2.5 py-2"
        >
          <div className="mb-1 text-caption-1-semibold text-text-secondary">{field.label}</div>
          <WordDiffView tokens={field.diffTokens} />
        </div>
      ))}
    </div>
  );
};

const BulletDiffsList: React.FC<{ bullets: BulletDiffItem[] }> = ({ bullets }) => {
  if (bullets.length === 0) return null;
  return (
    <div className="space-y-1.5">
      {bullets.map((bullet) => {
        const meta = DIFF_STATUS_META[bullet.status];
        return (
          <div
            key={`${bullet.id}-${bullet.status}`}
            className="flex items-start gap-2 rounded-xl border border-separator-border bg-background-secondary-default px-2.5 py-2"
          >
            <Chip color={meta.color} variant="caption" className="mt-0.5 shrink-0">
              {meta.label}
            </Chip>
            <div className="min-w-0 flex-1">
              <WordDiffView tokens={bullet.diffTokens} />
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
  const [selectedTab, setSelectedTab] = useState<'hub' | 'diff'>('hub');
  const [createExpanded, setCreateExpanded] = useState(true);
  const [jdDraft, setJdDraft] = useState('');
  const [roleDraft, setRoleDraft] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const [roleTouched, setRoleTouched] = useState(false);
  const [titleTouched, setTitleTouched] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ResumeDocMeta | null>(null);
  const [adoptedKeywords, setAdoptedKeywords] = useState<string[]>([]);

  const hubScrollFade = useScrollFade();
  const diffScrollFade = useScrollFade();

  const masterDocs = useMemo(
    () => documents.filter((d) => d.role === 'master'),
    [documents]
  );
  const tailoredDocs = useMemo(
    () => documents.filter((d) => d.role !== 'master'),
    [documents]
  );

  const primaryMasterMeta = useMemo(
    () => masterDocs[0] ?? documents[0] ?? null,
    [masterDocs, documents]
  );

  const activeDocMeta = useMemo(
    () => documents.find((d) => d.id === activeDoc.id) ?? null,
    [documents, activeDoc.id]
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

  useEffect(() => {
    if (!isOpen) return;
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
      setTitleDraft(buildDefaultTailoredTitle(meta.role, meta.company));
    }
  };

  const isUnlimited = maxDocuments >= 999;
  const isAtLimit = !isUnlimited && documents.length >= maxDocuments;
  const capacityLabel = isUnlimited
    ? `${documents.length} / 无限`
    : `${documents.length} / ${maxDocuments}`;

  const handleCreateSubmit = () => {
    if (isAtLimit) {
      onOpenUpgradeModal();
      return;
    }
    const parentId = primaryMasterMeta?.id || activeDoc.id;
    const cleanRole = roleDraft.trim() || extractedMeta.role || '目标岗位';
    const cleanTitle =
      titleDraft.trim() ||
      buildDefaultTailoredTitle(cleanRole, extractedMeta.company) ||
      `${cleanRole} · 定向版`;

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
    [allowCrossVersionDiff, baseDocId, activeDoc, documents]
  );

  const targetDoc = useMemo(
    () => (allowCrossVersionDiff ? resolveDoc(targetDocId) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allowCrossVersionDiff, targetDocId, activeDoc, documents]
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
            : 'border-border-button-default bg-background-primary-default hover:border-border-button-hover'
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
                {isMaster ? '母版 Master' : '岗位定向版'}
              </Chip>
              {isActive ? (
                <Chip color="lime" variant="caption">
                  当前编辑
                </Chip>
              ) : null}
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {doc.targetJobTitle ? (
                <Chip color="soft" variant="caption">
                  目标：{doc.targetJobTitle}
                </Chip>
              ) : null}
              {!isMaster && doc.parentId ? (
                <span className="inline-flex items-center gap-1 text-caption-1-regular text-text-secondary">
                  <RiGitBranchLine className="size-3.5 shrink-0 text-foreground-icon-tertiary" />
                  <span className="truncate">
                    {parentTitle ? `派生自「${parentTitle}」` : '原母版已移除'}
                  </span>
                </span>
              ) : null}
            </div>

            <div className="mt-1 text-caption-1-regular text-text-tertiary">
              更新于 {formatDateTime(doc.updatedAt)}
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {!isActive ? (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => onSwitchDocument(doc.id)}
              >
                切换编辑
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
                设为母版
              </Button>
            ) : (
              <span className="inline-flex items-center gap-1 text-caption-1-medium text-text-secondary">
                <RiStarFill className="size-3.5 text-status-purple-text" />
                全量事实源母版
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {documents.length > 1 && !isActive ? (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => {
                  setBaseDocId(doc.id);
                  setTargetDocId(activeDoc.id);
                  setSelectedTab('diff');
                }}
              >
                与当前对比
              </Button>
            ) : null}
            <IconButton
              size="small"
              icon={RiDeleteBinLine}
              disabled={!canDelete}
              aria-label={canDelete ? `删除简历 ${doc.title}` : '至少保留 1 份简历'}
              title={canDelete ? `删除 ${doc.title}` : '禁止删光最后 1 份简历'}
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
              <span>一母多投文档库</span>
              <Chip color={isAtLimit ? 'orange' : 'neutral'} variant="caption">
                {capacityLabel}
              </Chip>
            </span>
          }
          description="维护 1 份全量母版，按不同岗位 JD 派生定向版并做跨版本结构化 Diff"
          closeLabel="关闭文档库抽屉"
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
            <TabList aria-label="文档库与版本对比">
              <Tab id="hub" icon={RiFileList3Line} count={capacityLabel}>
                一母多投文档库
              </Tab>
              <Tab
                id="diff"
                icon={allowCrossVersionDiff ? RiGitBranchLine : RiLockLine}
              >
                跨版本 Diff 对比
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
              {/* 顶部：从当前母版按 JD 一键派生岗位定制版 */}
              <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                <button
                  type="button"
                  onClick={() => setCreateExpanded((v) => !v)}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <RiSparklingLine className="size-4 shrink-0 text-accent-600" />
                    <span className="truncate text-body-medium text-text-primary">
                      从当前母版按 JD 一键派生岗位定制版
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
                            已达当前版本上限（{documents.length} / {maxDocuments} 份）
                          </div>
                          <p className="text-caption-1-regular text-text-secondary">
                            免费基础版含 1 母版 + 1 定向版，升级 Pro 解锁无限岗位派生版与跨版本 Diff。
                          </p>
                        </div>
                        <Button
                          variant="primary"
                          size="xs"
                          leadingIcon={RiVipCrownLine}
                          onClick={onOpenUpgradeModal}
                        >
                          升级 Pro
                        </Button>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-1.5 text-caption-1-regular text-text-secondary">
                      <span>派生母版源：</span>
                      <Chip color="purple" variant="caption">
                        {primaryMasterMeta?.title || activeDoc.title}
                      </Chip>
                    </div>

                    <Textarea
                      label="粘贴目标岗位 JD（0-LLM 自动识别岗位与标题）"
                      size="small"
                      rows={4}
                      value={jdDraft}
                      onChange={handleJdChange}
                      placeholder="粘贴完整 JD，例如：【字节跳动】高级前端工程师（React / TypeScript）..."
                    />

                    {(extractedMeta.company || extractedMeta.role || extractedMeta.jobId) ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-caption-1-regular text-text-tertiary">
                          自动识别：
                        </span>
                        {extractedMeta.company ? (
                          <Chip color="blue" variant="caption">
                            公司：{extractedMeta.company}
                          </Chip>
                        ) : null}
                        {extractedMeta.role ? (
                          <Chip color="lime" variant="caption">
                            岗位：{extractedMeta.role}
                          </Chip>
                        ) : null}
                        {extractedMeta.jobId ? (
                          <Chip color="neutral" variant="caption">
                            编号：{extractedMeta.jobId}
                          </Chip>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <Input
                        label="目标岗位名"
                        size="small"
                        value={roleDraft}
                        onChange={(val) => {
                          setRoleTouched(true);
                          setRoleDraft(val);
                          if (!titleTouched) {
                            setTitleDraft(
                              buildDefaultTailoredTitle(val.trim(), extractedMeta.company)
                            );
                          }
                        }}
                        placeholder="例如：高级前端架构师"
                      />
                      <Input
                        label="派生版本标题"
                        size="small"
                        value={titleDraft}
                        onChange={(val) => {
                          setTitleTouched(true);
                          setTitleDraft(val);
                        }}
                        placeholder="例如：字节跳动 · 高级前端架构师"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-caption-1-regular text-text-tertiary">
                        将完整深拷贝母版经历与事实，绝不污染母版内容
                      </span>
                      <Button
                        variant="primary"
                        size="small"
                        leadingIcon={isAtLimit ? RiVipCrownLine : RiAddLine}
                        onClick={handleCreateSubmit}
                      >
                        {isAtLimit ? '升级解锁更多版本' : '派生岗位定制版'}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* 母版简历区 */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-caption-1-semibold text-text-secondary">
                    母版简历 Master（{masterDocs.length}）
                  </h3>
                  <span className="text-caption-1-regular text-text-tertiary">
                    保留全量经历与量化事实
                  </span>
                </div>
                {masterDocs.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border-button-default p-4 text-center text-body-2-regular text-text-tertiary">
                    尚未指定母版，可在下方定向版点击「设为母版」。
                  </div>
                ) : (
                  <div className="space-y-2.5">{masterDocs.map(renderDocCard)}</div>
                )}
              </section>

              {/* 岗位定向版区 */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-caption-1-semibold text-text-secondary">
                    岗位定向版 Tailored（{tailoredDocs.length}）
                  </h3>
                  <span className="text-caption-1-regular text-text-tertiary">
                    按 JD 裁剪重点与关键词
                  </span>
                </div>
                {tailoredDocs.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border-button-default p-5 text-center text-body-2-regular text-text-tertiary">
                    暂无岗位定向版，粘贴目标 JD 即可从母版一键派生专属版本。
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
              {/* 母版已有但当前定向版漏掉的关键词（零编造补回） */}
              {masterDocForGap && masterGapReport ? (
                <div className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <RiSparklingLine className="size-4 shrink-0 text-accent-600" />
                      <span className="text-body-medium text-text-primary">
                        母版已有但当前版漏掉的关键词
                      </span>
                    </div>
                    {masterGapReport.hasTargetJd ? (
                      <Chip color="blue" variant="caption">
                        命中率 {masterGapReport.matchRate}% → 可达 {masterGapReport.potentialMatchRate}%
                      </Chip>
                    ) : null}
                  </div>

                  {!masterGapReport.hasTargetJd ? (
                    <p className="text-body-2-regular text-text-tertiary">
                      当前定向版尚未填写目标 JD，补充 JD 后将自动比对母版事实并标出可零编造补回的关键词。
                    </p>
                  ) : masterGapReport.injectableFromMaster.length === 0 ? (
                    <p className="text-body-2-regular text-text-secondary">
                      当前定向版已覆盖母版中与该 JD 相关的全部关键词，无遗漏项。
                    </p>
                  ) : (
                    <>
                      <p className="text-caption-1-regular text-text-secondary">
                        以下关键词在母版「{masterDocForGap.title}」已有事实记录，点击即可零编造补回当前版：
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {masterGapReport.injectableFromMaster.map((kw) => {
                          const adopted = adoptedKeywords.includes(kw);
                          return (
                            <Button
                              key={kw}
                              variant={adopted ? 'secondary' : 'primary'}
                              size="xs"
                              disabled={!onAdoptMasterKeyword || adopted}
                              leadingIcon={adopted ? RiCheckLine : RiAddLine}
                              onClick={() => handleAdoptKeyword(kw)}
                            >
                              {adopted ? `已补回 ${kw}` : `补回 ${kw}`}
                            </Button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              ) : null}

              {/* 社区版 Pro 解锁引导卡 */}
              {!allowCrossVersionDiff ? (
                <div className="space-y-4 rounded-3xl border border-border-button-default bg-background-secondary-default p-5">
                  <div className="flex items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-status-purple-background text-status-purple-text">
                      <RiVipCrownLine className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-headline-medium text-text-primary">
                          跨版本结构化 Diff 对比
                        </h3>
                        <Chip color="purple" variant="caption">
                          Pro 专属
                        </Chip>
                      </div>
                      <p className="text-body-2-regular text-text-secondary">
                        对比任意两份简历（如母版 vs 岗位定向版、A 岗 vs B 岗），精准呈现基础信息、工作/项目经历、技能栈与教育背景的增删改及词级红删绿增高亮。
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="rounded-xl border border-separator-border bg-background-primary-default p-3">
                      <div className="text-body-2-medium text-text-primary">词级红删绿增 Diff</div>
                      <p className="mt-0.5 text-caption-1-regular text-text-tertiary">
                        逐条 Bullet 精确定位改写与裁剪细节，投递前复核不漏重点
                      </p>
                    </div>
                    <div className="rounded-xl border border-separator-border bg-background-primary-default p-3">
                      <div className="text-body-2-medium text-text-primary">无限岗位派生 + 面试弹药库</div>
                      <p className="mt-0.5 text-caption-1-regular text-text-tertiary">
                        一次解锁无限份定向简历、跨版本对比与面试高频追问准备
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
                      升级商业增强版 Pro 解锁
                    </Button>
                  </div>
                </div>
              ) : documents.length < 2 ? (
                <div className="rounded-2xl border border-dashed border-border-button-default p-6 text-center text-body-2-regular text-text-tertiary">
                  当前仅有 1 份简历，请先在「一母多投文档库」派生至少 1 份岗位定向版后再进行跨版本对比。
                </div>
              ) : (
                <>
                  {/* 基准 / 目标版本选择器 */}
                  <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                      <div className="min-w-0 flex-1">
                        <Select
                          label="基准版本（默认母版）"
                          size="sm"
                          selectedKey={baseDocId}
                          onSelectionChange={(k) => setBaseDocId(String(k))}
                        >
                          {documents.map((doc) => (
                            <SelectItem key={doc.id} id={doc.id} textValue={doc.title}>
                              <span className="flex items-center gap-1.5 truncate">
                                <span className="truncate">{doc.title}</span>
                                <span className="text-caption-1-regular text-text-tertiary">
                                  {doc.role === 'master' ? '母版' : '定向'}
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
                          aria-label="互换基准版本与目标版本"
                          onClick={() => {
                            setBaseDocId(targetDocId);
                            setTargetDocId(baseDocId);
                          }}
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <Select
                          label="目标版本（默认当前版）"
                          size="sm"
                          selectedKey={targetDocId}
                          onSelectionChange={(k) => setTargetDocId(String(k))}
                        >
                          {documents.map((doc) => (
                            <SelectItem key={doc.id} id={doc.id} textValue={doc.title}>
                              <span className="flex items-center gap-1.5 truncate">
                                <span className="truncate">{doc.title}</span>
                                <span className="text-caption-1-regular text-text-tertiary">
                                  {doc.role === 'master' ? '母版' : '定向'}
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
                      基准版本与目标版本相同，请选择两份不同的文档进行对比。
                    </div>
                  ) : !baseDoc || !targetDoc ? (
                    <div className="rounded-2xl border border-dashed border-border-button-default p-6 text-center text-body-2-regular text-text-tertiary">
                      未能读取所选文档内容，请先切换到该文档保存一次后再试。
                    </div>
                  ) : !diffReport || !diffReport.hasChanges ? (
                    <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-6 text-center text-body-2-regular text-text-secondary">
                      「{baseDoc.title}」与「{targetDoc.title}」内容完全一致，暂无结构或文字差异。
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* 差异汇总栏 */}
                      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-separator-border bg-background-secondary-default px-3.5 py-2.5">
                        <Chip color="blue" variant="caption">
                          共 {diffReport.summary.totalChanges} 处变更
                        </Chip>
                        {diffReport.summary.basicsChanged > 0 ? (
                          <Chip color="soft" variant="caption">
                            基础信息 {diffReport.summary.basicsChanged}
                          </Chip>
                        ) : null}
                        {diffReport.experienceDiffs.length > 0 ? (
                          <Chip color="soft" variant="caption">
                            工作经历 +{diffReport.summary.experienceAdded} / ~
                            {diffReport.summary.experienceModified} / -
                            {diffReport.summary.experienceRemoved}
                          </Chip>
                        ) : null}
                        {diffReport.projectDiffs.length > 0 ? (
                          <Chip color="soft" variant="caption">
                            项目经历 +{diffReport.summary.projectsAdded} / ~
                            {diffReport.summary.projectsModified} / -
                            {diffReport.summary.projectsRemoved}
                          </Chip>
                        ) : null}
                        {diffReport.skillDiffs.length > 0 ? (
                          <Chip color="soft" variant="caption">
                            技能组 +{diffReport.summary.skillsAdded} / ~
                            {diffReport.summary.skillsModified} / -
                            {diffReport.summary.skillsRemoved}
                          </Chip>
                        ) : null}
                        {diffReport.educationDiffs.length > 0 ? (
                          <Chip color="soft" variant="caption">
                            教育背景 {diffReport.educationDiffs.length}
                          </Chip>
                        ) : null}
                        {diffReport.summary.certificationsChanged > 0 ? (
                          <Chip color="soft" variant="caption">
                            证书荣誉 {diffReport.summary.certificationsChanged}
                          </Chip>
                        ) : null}
                      </div>

                      {/* 基础信息与岗位目标变更 */}
                      {diffReport.basicsChanges.length > 0 ? (
                        <section className="space-y-2">
                          <h4 className="text-caption-1-semibold text-text-secondary">
                            基础信息与目标岗位（{diffReport.basicsChanges.length}）
                          </h4>
                          <FieldChangesList changes={diffReport.basicsChanges} />
                        </section>
                      ) : null}

                      {/* 工作经历 Diff */}
                      {diffReport.experienceDiffs.length > 0 ? (
                        <section className="space-y-2">
                          <h4 className="text-caption-1-semibold text-text-secondary">
                            工作经历变更（{diffReport.experienceDiffs.length}）
                          </h4>
                          <div className="space-y-2.5">
                            {diffReport.experienceDiffs.map((exp) => {
                              const meta = DIFF_STATUS_META[exp.status];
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
                                  <FieldChangesList changes={exp.fieldChanges} />
                                  <BulletDiffsList bullets={exp.bulletDiffs} />
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      ) : null}

                      {/* 项目经历 Diff */}
                      {diffReport.projectDiffs.length > 0 ? (
                        <section className="space-y-2">
                          <h4 className="text-caption-1-semibold text-text-secondary">
                            项目经历变更（{diffReport.projectDiffs.length}）
                          </h4>
                          <div className="space-y-2.5">
                            {diffReport.projectDiffs.map((proj) => {
                              const meta = DIFF_STATUS_META[proj.status];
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
                                  <FieldChangesList changes={proj.fieldChanges} />
                                  <BulletDiffsList bullets={proj.bulletDiffs} />
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      ) : null}

                      {/* 技能分组 Diff */}
                      {diffReport.skillDiffs.length > 0 ? (
                        <section className="space-y-2">
                          <h4 className="text-caption-1-semibold text-text-secondary">
                            技能栈变更（{diffReport.skillDiffs.length}）
                          </h4>
                          <div className="space-y-2.5">
                            {diffReport.skillDiffs.map((skill) => {
                              const meta = DIFF_STATUS_META[skill.status];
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
                                    <WordDiffView tokens={skill.diffTokens} />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      ) : null}

                      {/* 教育背景 Diff */}
                      {diffReport.educationDiffs.length > 0 ? (
                        <section className="space-y-2">
                          <h4 className="text-caption-1-semibold text-text-secondary">
                            教育背景变更（{diffReport.educationDiffs.length}）
                          </h4>
                          <div className="space-y-2.5">
                            {diffReport.educationDiffs.map((edu) => {
                              const meta = DIFF_STATUS_META[edu.status];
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
                                  <FieldChangesList changes={edu.fieldChanges} />
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      ) : null}

                      {/* 证书/荣誉 Diff */}
                      {(diffReport.certifications.added.length > 0 ||
                        diffReport.certifications.removed.length > 0) ? (
                        <section className="space-y-2">
                          <h4 className="text-caption-1-semibold text-text-secondary">
                            证书与荣誉变更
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
        title="确认删除该简历版本？"
        description={
          pendingDelete
            ? `将永久移除「${pendingDelete.title}」（${
                pendingDelete.role === 'master' ? '母版 Master' : '岗位定向版'
              }），删除后无法撤销。`
            : ''
        }
        confirmLabel="确认删除"
        cancelLabel="取消"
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
