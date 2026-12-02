import React, { useEffect, useMemo, useState } from 'react';
import {
  RiAddLine,
  RiArrowDownLine,
  RiArrowDownSLine,
  RiArrowUpLine,
  RiAwardLine,
  RiBookOpenLine,
  RiBriefcase4Line,
  RiDeleteBinLine,
  RiEyeLine,
  RiEyeOffLine,
  RiInformationLine,
  RiLayoutTop2Line,
  RiLock2Line,
  RiPaletteLine,
  RiRestartLine,
  RiShieldKeyholeLine,
  RiStethoscopeLine,
} from '@remixicon/react';
import {
  createStableId,
  type EvidenceVisibility,
  type ExtensionBlock,
  type ExtensionBlockEntry,
  type ExtensionBlockKind,
  type ResumeDocument,
  type ResumeSectionKey,
  type SectionSlot,
} from '@/core/resumeSchema';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import { inferAudienceCoordinates } from '@/methodology/policy/policyResolver';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Chip } from '@/components/base/badges/chip';
import { Input } from '@/components/base/input/input';
import { Textarea } from '@/components/base/textarea/textarea';
import { Select, SelectItem } from '@/components/base/select/select';
import { cx } from '@/utils/cx';

export interface ExtensionBlocksSectionProps {
  doc: ResumeDocument;
  onChangeDocument: (next: ResumeDocument, options?: { coalesce?: boolean }) => void;
  uiLanguage?: UiLocale;
  focusBlockRequest?: { kind: ExtensionBlockKind; seq?: number } | null;
}

interface BlockKindMeta {
  kind: ExtensionBlockKind;
  titleZh: string;
  titleEn: string;
  shortLabelZh: string;
  shortLabelEn: string;
  icon: typeof RiBookOpenLine;
  defaultVisibility: EvidenceVisibility;
}

const BLOCK_KIND_CATALOG: readonly BlockKindMeta[] = [
  {
    kind: 'publications',
    titleZh: '学术发表 / 基金 / 专利',
    titleEn: 'Publications, Grants & Patents',
    shortLabelZh: '学术发表/基金/专利',
    shortLabelEn: 'Publications',
    icon: RiBookOpenLine,
    defaultVisibility: 'shareable',
  },
  {
    kind: 'credentials',
    titleZh: '执业资格与职称',
    titleEn: 'Credentials & Licensure',
    shortLabelZh: '执业资格/职称',
    shortLabelEn: 'Credentials',
    icon: RiAwardLine,
    defaultVisibility: 'shareable',
  },
  {
    kind: 'clinical-practice',
    titleZh: '临床实践与规培',
    titleEn: 'Clinical Practice & Residency',
    shortLabelZh: '临床实践/规培',
    shortLabelEn: 'Clinical Practice',
    icon: RiStethoscopeLine,
    defaultVisibility: 'shareable',
  },
  {
    kind: 'portfolio',
    titleZh: '作品集与代表作',
    titleEn: 'Portfolio & Selected Works',
    shortLabelZh: '作品集/代表作',
    shortLabelEn: 'Portfolio',
    icon: RiPaletteLine,
    defaultVisibility: 'shareable',
  },
  {
    kind: 'leadership-scope',
    titleZh: '管理幅度与预算 / P&L',
    titleEn: 'Leadership Scope & P&L',
    shortLabelZh: '管理幅度/P&L',
    shortLabelEn: 'Leadership Scope',
    icon: RiBriefcase4Line,
    defaultVisibility: 'shareable',
  },
  {
    kind: 'channel-dossier',
    titleZh: '渠道专属私密档案',
    titleEn: 'Channel-Only Private Dossier',
    shortLabelZh: '渠道私密档案',
    shortLabelEn: 'Channel Dossier',
    icon: RiShieldKeyholeLine,
    defaultVisibility: 'review-before-share',
  },
];

const PUBLICATION_STATUS_OPTIONS = [
  { id: 'submitted', labelZh: '投稿中', labelEn: 'Submitted' },
  { id: 'under-review', labelZh: '审稿中', labelEn: 'Under review' },
  { id: 'accepted', labelZh: '已录用', labelEn: 'Accepted' },
  { id: 'published', labelZh: '已发表', labelEn: 'Published' },
  { id: 'patent-filed', labelZh: '专利申请', labelEn: 'Patent filed' },
  { id: 'patent-granted', labelZh: '专利授权', labelEn: 'Patent granted' },
  { id: 'grant-awarded', labelZh: '基金获批', labelEn: 'Grant awarded' },
] as const;

const CREDENTIAL_STATUS_OPTIONS = [
  { id: 'active', labelZh: '有效', labelEn: 'Active' },
  { id: 'in-progress', labelZh: '在考', labelEn: 'In progress' },
  { id: 'expired', labelZh: '已过期', labelEn: 'Expired' },
  { id: 'claimed', labelZh: '待核验', labelEn: 'Unverified' },
] as const;

const CREDENTIAL_CATEGORY_OPTIONS = [
  { id: '执业资格', labelZh: '执业资格', labelEn: 'Practice License' },
  { id: '专业技术职称', labelZh: '专业技术职称', labelEn: 'Professional Title' },
  { id: '行业认证', labelZh: '行业认证', labelEn: 'Industry Certification' },
  { id: '特种作业证', labelZh: '特种作业证', labelEn: 'Special Operation Permit' },
] as const;

const CLINICAL_STATUS_OPTIONS = [
  { id: '已结业（含规培合格证）', labelZh: '已结业（含规培合格证）', labelEn: 'Completed (Residency Certified)' },
  { id: '在培', labelZh: '在培', labelEn: 'In residency' },
  { id: '已完成临床轮转', labelZh: '已完成临床轮转', labelEn: 'Rotation completed' },
  { id: '进修完成', labelZh: '进修完成', labelEn: 'Fellowship completed' },
] as const;

const CORE_SECTION_ORDER_FALLBACK: readonly ResumeSectionKey[] = [
  'summary',
  'experience',
  'projects',
  'skills',
  'education',
  'certifications',
];

const CORE_SECTION_LABELS: Record<ResumeSectionKey, readonly [string, string]> = {
  summary: ['个人优势', 'Summary'],
  experience: ['工作与实习经历', 'Experience'],
  projects: ['核心项目', 'Projects'],
  skills: ['专业技能', 'Skills'],
  education: ['教育背景', 'Education'],
  certifications: ['证书与荣誉', 'Certifications'],
};

function getFieldStr(entry: ExtensionBlockEntry, key: string): string {
  const value = entry.fields[key];
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  return '';
}

function getBlockMeta(kind: ExtensionBlockKind): BlockKindMeta {
  return BLOCK_KIND_CATALOG.find((item) => item.kind === kind) ?? BLOCK_KIND_CATALOG[0];
}

function createInitialEntry(kind: ExtensionBlockKind): ExtensionBlockEntry {
  const id = createStableId(`ent-${kind}`);
  switch (kind) {
    case 'publications':
      return { id, fields: { title: '', venue: '', year: '', authorRole: '', status: 'published', link: '' } };
    case 'credentials':
      return {
        id,
        fields: {
          name: '',
          category: '执业资格',
          issuer: '',
          jurisdiction: '',
          status: 'active',
          issueDate: '',
          validUntil: '',
          licenseNo: '',
        },
      };
    case 'clinical-practice':
      return {
        id,
        fields: { title: '', department: '', period: '', role: '', status: '在培', note: '' },
      };
    case 'portfolio':
      return {
        id,
        visibility: 'shareable',
        fields: { title: '', link: '', role: '', year: '', accessPassword: '' },
      };
    case 'leadership-scope':
      return { id, fields: { teamSize: '', scope: '', budget: '', period: '' } };
    case 'channel-dossier':
      return {
        id,
        visibility: 'review-before-share',
        fields: {
          politicalStatus: '',
          nativePlace: '',
          ethnicity: '',
          birthDate: '',
          gender: '',
          maritalStatus: '',
          expectedSalary: '',
          earliestStartDate: '',
          linkedinUrl: '',
          workAuthorization: '',
          photoSpecNote: '',
        },
      };
  }
}

interface ResolvedSlotRow {
  ref: string;
  visible: boolean;
  label: string;
  kindTag: 'core' | 'block' | 'custom';
  blockKind?: ExtensionBlockKind;
}

function buildEffectiveSlots(doc: ResumeDocument, isEn: boolean): ResolvedSlotRow[] {
  const metaMap = new Map<string, Omit<ResolvedSlotRow, 'visible'>>();

  for (const key of CORE_SECTION_ORDER_FALLBACK) {
    metaMap.set(`core:${key}`, {
      ref: `core:${key}`,
      label: isEn ? CORE_SECTION_LABELS[key][1] : CORE_SECTION_LABELS[key][0],
      kindTag: 'core',
    });
  }
  for (const cs of doc.customSections ?? []) {
    metaMap.set(`custom:${cs.id}`, {
      ref: `custom:${cs.id}`,
      label: cs.title.trim() || (isEn ? 'Custom section' : '自定义模块'),
      kindTag: 'custom',
    });
  }
  for (const block of doc.extensionBlocks ?? []) {
    if (block.kind === 'channel-dossier') continue;
    const meta = getBlockMeta(block.kind);
    metaMap.set(`block:${block.id}`, {
      ref: `block:${block.id}`,
      label: block.title.trim() || (isEn ? meta.titleEn : meta.titleZh),
      kindTag: 'block',
      blockKind: block.kind,
    });
  }

  const defaultRefs = [
    ...new Set([
      ...doc.layout.sectionOrder.map((key) => `core:${key}`),
      ...CORE_SECTION_ORDER_FALLBACK.map((key) => `core:${key}`),
      ...(doc.customSections ?? []).map((cs) => `custom:${cs.id}`),
      ...(doc.extensionBlocks ?? [])
        .filter((b) => b.kind !== 'channel-dossier')
        .map((b) => `block:${b.id}`),
    ]),
  ];

  const rows: ResolvedSlotRow[] = [];
  const seen = new Set<string>();

  for (const slot of doc.layout.sectionSlots ?? []) {
    if (seen.has(slot.ref)) continue;
    const info = metaMap.get(slot.ref);
    if (!info) continue;
    seen.add(slot.ref);
    rows.push({ ...info, visible: slot.visible });
  }

  for (const ref of defaultRefs) {
    if (seen.has(ref)) continue;
    const info = metaMap.get(ref);
    if (!info) continue;
    seen.add(ref);
    rows.push({ ...info, visible: true });
  }

  return rows;
}

export const ExtensionBlocksSection: React.FC<ExtensionBlocksSectionProps> = ({
  doc,
  onChangeDocument,
  uiLanguage,
  focusBlockRequest = null,
}) => {
  const i18n = useOptionalI18n();
  const effectiveUiLanguage: UiLocale = uiLanguage ?? i18n?.locale ?? 'zh-CN';
  const isEn = effectiveUiLanguage === 'en-US';

  const blocks = doc.extensionBlocks ?? [];
  const inferred = useMemo(() => inferAudienceCoordinates(doc), [doc]);

  const [expandedBlockIds, setExpandedBlockIds] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(blocks.map((b) => [b.id, true]))
  );
  const [showSlotOrganizer, setShowSlotOrganizer] = useState<boolean>(
    () => Boolean(doc.layout.sectionSlots?.length) || blocks.some((b) => b.kind !== 'channel-dossier')
  );

  useEffect(() => {
    if (!focusBlockRequest) return;
    const matching = (doc.extensionBlocks ?? []).filter((b) => b.kind === focusBlockRequest.kind);
    if (matching.length === 0) return;
    setExpandedBlockIds((prev) => {
      const next = { ...prev };
      for (const block of matching) {
        next[block.id] = true;
      }
      return next;
    });
  }, [doc.extensionBlocks, focusBlockRequest]);

  const recommendedKinds = useMemo<ReadonlySet<ExtensionBlockKind>>(() => {
    const rec = new Set<ExtensionBlockKind>();
    if (inferred.submissionTrack === 'academic-clinical-cv' || inferred.domainFamily === 'academic-research') {
      rec.add('publications');
      rec.add('credentials');
    }
    if (inferred.domainFamily === 'healthcare-pharma') {
      rec.add('credentials');
      rec.add('clinical-practice');
      rec.add('publications');
    }
    if (inferred.submissionTrack === 'cn-institutional' || inferred.domainFamily === 'public-sector-education') {
      rec.add('channel-dossier');
      rec.add('credentials');
    }
    if (inferred.submissionTrack === 'cn-platform-card' || inferred.submissionTrack === 'international-en') {
      rec.add('channel-dossier');
    }
    if (inferred.domainFamily === 'design-creative-media') {
      rec.add('portfolio');
    }
    if (
      inferred.states.includes('leading') ||
      doc.targetProfile?.careerStage === 'management-upgrade'
    ) {
      rec.add('leadership-scope');
    }
    return rec;
  }, [doc.targetProfile?.careerStage, inferred.domainFamily, inferred.states, inferred.submissionTrack]);

  const effectiveSlots = useMemo(() => buildEffectiveSlots(doc, isEn), [doc, isEn]);
  const hasCustomSlots = Boolean(doc.layout.sectionSlots && doc.layout.sectionSlots.length > 0);

  const updateBlocks = (
    nextBlocks: ExtensionBlock[],
    options?: {
      removedBlockId?: string;
      addedSlotBlockId?: string;
      coalesce?: boolean;
    }
  ) => {
    const removedBlockId = options?.removedBlockId;
    const addedSlotBlockId = options?.addedSlotBlockId;
    let nextSectionSlots = doc.layout.sectionSlots;
    let slotsChanged = false;

    if (removedBlockId && nextSectionSlots) {
      nextSectionSlots = nextSectionSlots.filter((slot) => slot.ref !== `block:${removedBlockId}`);
      slotsChanged = true;
    }
    if (addedSlotBlockId && nextSectionSlots && nextSectionSlots.length > 0) {
      const ref = `block:${addedSlotBlockId}`;
      if (!nextSectionSlots.some((slot) => slot.ref === ref)) {
        nextSectionSlots = [...nextSectionSlots, { ref, visible: true }];
        slotsChanged = true;
      }
    }

    const nextDoc: ResumeDocument = {
      ...doc,
      updatedAt: new Date().toISOString(),
      extensionBlocks: nextBlocks,
      ...(slotsChanged
        ? {
            layout: {
              ...doc.layout,
              sectionSlots: nextSectionSlots && nextSectionSlots.length > 0 ? nextSectionSlots : undefined,
            },
          }
        : {}),
    };

    if (options?.coalesce !== undefined) {
      onChangeDocument(nextDoc, { coalesce: options.coalesce });
    } else {
      onChangeDocument(nextDoc);
    }
  };

  const handleAddBlock = (kind: ExtensionBlockKind) => {
    const existing = blocks.find((b) => b.kind === kind);
    if (existing) {
      setExpandedBlockIds((prev) => ({ ...prev, [existing.id]: true }));
      if (kind !== 'channel-dossier') {
        const nextBlocks = blocks.map((b) =>
          b.id === existing.id
            ? { ...b, entries: [...b.entries, createInitialEntry(kind)] }
            : b
        );
        updateBlocks(nextBlocks, { addedSlotBlockId: existing.id, coalesce: false });
      }
      return;
    }

    const meta = getBlockMeta(kind);
    const created: ExtensionBlock = {
      id: createStableId(`blk-${kind}`),
      kind,
      kindVersion: 1,
      title: isEn ? meta.titleEn : meta.titleZh,
      visibility: meta.defaultVisibility,
      entries: [createInitialEntry(kind)],
    };
    setExpandedBlockIds((prev) => ({ ...prev, [created.id]: true }));
    if (kind !== 'channel-dossier') {
      setShowSlotOrganizer(true);
    }
    updateBlocks([...blocks, created], {
      addedSlotBlockId: kind !== 'channel-dossier' ? created.id : undefined,
      coalesce: false,
    });
  };

  const handleRemoveBlock = (blockId: string) => {
    updateBlocks(blocks.filter((b) => b.id !== blockId), {
      removedBlockId: blockId,
      coalesce: false,
    });
  };

  const handlePatchBlock = (
    blockId: string,
    updater: (block: ExtensionBlock) => ExtensionBlock,
    options?: { coalesce?: boolean }
  ) => {
    updateBlocks(
      blocks.map((b) => (b.id === blockId ? updater(b) : b)),
      options
    );
  };

  const handleAddEntry = (block: ExtensionBlock) => {
    handlePatchBlock(
      block.id,
      (prev) => ({
        ...prev,
        entries: [...prev.entries, createInitialEntry(block.kind)],
      }),
      { coalesce: false }
    );
  };

  const handleRemoveEntry = (blockId: string, entryId: string) => {
    handlePatchBlock(
      blockId,
      (prev) => ({
        ...prev,
        entries: prev.entries.filter((entry) => entry.id !== entryId),
      }),
      { coalesce: false }
    );
  };

  const handlePatchEntryField = (
    blockId: string,
    entryId: string,
    fieldKey: string,
    value: string,
    visibilityOverride?: EvidenceVisibility
  ) => {
    handlePatchBlock(blockId, (prev) => ({
      ...prev,
      entries: prev.entries.map((entry) => {
        if (entry.id !== entryId) return entry;
        return {
          ...entry,
          ...(visibilityOverride ? { visibility: visibilityOverride } : {}),
          fields: {
            ...entry.fields,
            [fieldKey]: value,
          },
        };
      }),
    }));
  };

  const handlePatchEntryVisibility = (
    blockId: string,
    entryId: string,
    visibility: EvidenceVisibility
  ) => {
    handlePatchBlock(
      blockId,
      (prev) => ({
        ...prev,
        entries: prev.entries.map((entry) =>
          entry.id === entryId ? { ...entry, visibility } : entry
        ),
      }),
      { coalesce: false }
    );
  };

  const commitSectionSlots = (rows: ResolvedSlotRow[]) => {
    const nextSlots: SectionSlot[] = rows.map(({ ref, visible }) => ({ ref, visible }));
    onChangeDocument(
      {
        ...doc,
        updatedAt: new Date().toISOString(),
        layout: {
          ...doc.layout,
          sectionSlots: nextSlots,
        },
      },
      { coalesce: false }
    );
  };

  const handleMoveSlot = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= effectiveSlots.length) return;
    const next = [...effectiveSlots];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    commitSectionSlots(next);
  };

  const handleToggleSlotVisibility = (index: number) => {
    const next = effectiveSlots.map((slot, idx) =>
      idx === index ? { ...slot, visible: !slot.visible } : slot
    );
    commitSectionSlots(next);
  };

  const handlePlaceAfterEduBeforeExp = (ref: string) => {
    const targetRow = effectiveSlots.find((row) => row.ref === ref);
    if (!targetRow) return;
    const withoutTarget = effectiveSlots.filter((row) => row.ref !== ref);
    const eduIdx = withoutTarget.findIndex((row) => row.ref === 'core:education');
    const expIdx = withoutTarget.findIndex((row) => row.ref === 'core:experience');

    const next = [...withoutTarget];
    if (eduIdx >= 0 && expIdx >= 0) {
      if (eduIdx < expIdx) {
        // Education is already before Experience: place block immediately after Education.
        next.splice(eduIdx + 1, 0, { ...targetRow, visible: true });
      } else {
        // Move Education before Experience, then insert block between Education and Experience.
        const [eduRow] = next.splice(eduIdx, 1);
        const updatedExpIdx = next.findIndex((row) => row.ref === 'core:experience');
        const insertAt = updatedExpIdx >= 0 ? updatedExpIdx : 0;
        next.splice(insertAt, 0, eduRow, { ...targetRow, visible: true });
      }
    } else if (eduIdx >= 0) {
      next.splice(eduIdx + 1, 0, { ...targetRow, visible: true });
    } else if (expIdx >= 0) {
      next.splice(expIdx, 0, { ...targetRow, visible: true });
    } else {
      next.unshift({ ...targetRow, visible: true });
    }

    commitSectionSlots(next);
  };

  const handleResetSectionSlots = () => {
    onChangeDocument(
      {
        ...doc,
        updatedAt: new Date().toISOString(),
        layout: {
          ...doc.layout,
          sectionSlots: undefined,
        },
      },
      { coalesce: false }
    );
  };

  const toggleBlockExpanded = (blockId: string) => {
    setExpandedBlockIds((prev) => ({ ...prev, [blockId]: !(prev[blockId] ?? true) }));
  };

  return (
    <div data-testid="extension-blocks-section" className="space-y-4">
      {/* On-demand progressive module picker (6 cross-industry typed blocks) */}
      <div className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default/70 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="text-body-2-semibold text-text-primary">
              {isEn ? 'Cross-Industry Extension Modules' : '跨行业扩展模块（按需添加）'}
            </h3>
            <p className="text-caption-2-regular text-text-tertiary">
              {isEn
                ? 'Add only the structured blocks relevant to your field; private fields never leak to default A4 or AI.'
                : '按需添加论文、执业资格、规培、作品集、管理幅度或私密报名档案，避免无关空表单干扰。'}
            </p>
          </div>
          {blocks.length > 0 ? (
            <Chip color="soft" variant="caption" className="tabular-nums">
              {isEn ? `${blocks.length} active` : `已添加 ${blocks.length} 类`}
            </Chip>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label={isEn ? 'Add extension module' : '添加跨行业扩展模块'}>
          {BLOCK_KIND_CATALOG.map((meta) => {
            const exists = blocks.some((b) => b.kind === meta.kind);
            const recommended = recommendedKinds.has(meta.kind);
            const label = isEn ? meta.shortLabelEn : meta.shortLabelZh;
            return (
              <Button
                key={meta.kind}
                variant="secondary"
                size="xs"
                leadingIcon={exists ? meta.icon : RiAddLine}
                data-add-block-kind={meta.kind}
                onClick={() => handleAddBlock(meta.kind)}
                className={cx(
                  'gap-1',
                  exists
                    ? 'border-accent-500/40 bg-status-blue-background/30 text-status-blue-text'
                    : recommended
                      ? 'border-accent-500/30 bg-background-primary-default text-text-primary'
                      : 'bg-background-primary-default text-text-secondary'
                )}
              >
                <span>{exists ? label : `+ ${label}`}</span>
                {!exists && recommended ? (
                  <span className="text-caption-2-semibold text-accent-600">
                    {isEn ? '· Rec' : '· 推荐'}
                  </span>
                ) : null}
              </Button>
            );
          })}
        </div>
      </div>

      {/* Rendered Active Extension Block Cards */}
      {blocks.length > 0 ? (
        <div className="space-y-3">
          {blocks.map((block) => {
            const meta = getBlockMeta(block.kind);
            const Icon = meta.icon;
            const isExpanded = expandedBlockIds[block.id] ?? true;
            const isDossier = block.kind === 'channel-dossier';

            return (
              <div
                key={block.id}
                data-testid={`extension-block-${block.kind}`}
                className={cx(
                  'space-y-3 rounded-2xl border p-3.5',
                  isDossier
                    ? 'border-status-orange-text/25 bg-status-orange-background/20'
                    : 'border-separator-border bg-background-secondary-default/65'
                )}
              >
                {/* Block Header */}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => toggleBlockExpanded(block.id)}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg text-start outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                  >
                    <Icon
                      className={cx(
                        'size-4 shrink-0',
                        isDossier ? 'text-status-orange-text' : 'text-accent-600'
                      )}
                      aria-hidden
                    />
                    <span className="truncate text-body-2-semibold text-text-primary">
                      {block.title || (isEn ? meta.titleEn : meta.titleZh)}
                    </span>
                    <Chip color={isDossier ? 'orange' : 'soft'} variant="caption" className="py-0 tabular-nums">
                      {isDossier
                        ? isEn
                          ? 'Private'
                          : '私密隔离'
                        : isEn
                          ? `${block.entries.length} ${block.entries.length === 1 ? 'item' : 'items'}`
                          : `${block.entries.length} 条`}
                    </Chip>
                    <RiArrowDownSLine
                      className={cx(
                        'ms-auto size-4 shrink-0 text-foreground-icon-tertiary transition-transform duration-150',
                        isExpanded && 'rotate-180'
                      )}
                      aria-hidden
                    />
                  </button>

                  <div className="flex shrink-0 items-center gap-1">
                    {!isDossier ? (
                      <Button
                        variant="secondary"
                        size="xs"
                        leadingIcon={RiAddLine}
                        onClick={() => {
                          setExpandedBlockIds((prev) => ({ ...prev, [block.id]: true }));
                          handleAddEntry(block);
                        }}
                      >
                        {isEn ? 'Add entry' : '新增条目'}
                      </Button>
                    ) : null}
                    <IconButton
                      size="small"
                      icon={RiDeleteBinLine}
                      aria-label={
                        isEn
                          ? `Delete module ${block.title || meta.titleEn}`
                          : `删除模块 ${block.title || meta.titleZh}`
                      }
                      className="text-text-error-primary"
                      onClick={() => handleRemoveBlock(block.id)}
                    />
                  </div>
                </div>

                {/* Channel-Dossier Prominent Lock Banner */}
                {isDossier ? (
                  <div
                    role="note"
                    data-testid="channel-dossier-lock-badge"
                    className="flex items-start gap-2 rounded-xl border border-status-orange-text/30 bg-status-orange-background px-3 py-2 text-caption-1-medium text-status-orange-text"
                  >
                    <RiLock2Line className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                      {isEn
                        ? 'For institutional forms or BOSS/Liepin drafts only — never written to default A4 PDF or AI requests.'
                        : '仅用于体制报名表或 BOSS/猎聘平台草稿，绝不写入默认 A4 PDF 与 AI 请求'}
                    </span>
                  </div>
                ) : null}

                {/* Publications Anti-Fabrication Guard Notice */}
                {block.kind === 'publications' ? (
                  <div
                    role="note"
                    className="flex items-start gap-2 rounded-xl border border-separator-border bg-background-primary-default px-3 py-2 text-caption-1-regular text-text-secondary"
                  >
                    <RiInformationLine className="mt-0.5 size-4 shrink-0 text-accent-600" aria-hidden />
                    <span>
                      {isEn
                        ? 'Never fabricate impact factors; record titles, venues, and publication status strictly as verified.'
                        : '绝不编造影响因子，请按原文填报标题、期刊/会议/资助方与真实状态。'}
                    </span>
                  </div>
                ) : null}

                {/* Expanded Form Entries */}
                {isExpanded ? (
                  <div className="space-y-3">
                    {!isDossier ? (
                      <Input
                        label={isEn ? 'Section heading in résumé' : '简历展示标题'}
                        size="small"
                        value={block.title}
                        onChange={(val) =>
                          handlePatchBlock(block.id, (prev) => ({ ...prev, title: val }))
                        }
                      />
                    ) : null}

                    {block.entries.map((entry, entryIdx) => {
                      if (block.kind === 'publications') {
                        return (
                          <div
                            key={entry.id}
                            className="space-y-2.5 rounded-xl border border-separator-border bg-background-primary-default p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-caption-1-semibold text-text-secondary">
                                {isEn ? `Publication / Grant #${entryIdx + 1}` : `成果 #${entryIdx + 1}`}
                              </span>
                              {block.entries.length > 1 ? (
                                <IconButton
                                  size="small"
                                  icon={RiDeleteBinLine}
                                  aria-label={isEn ? `Delete entry #${entryIdx + 1}` : `删除成果 #${entryIdx + 1}`}
                                  className="text-text-error-primary"
                                  onClick={() => handleRemoveEntry(block.id, entry.id)}
                                />
                              ) : null}
                            </div>

                            <Input
                              label={isEn ? 'Title' : '标题'}
                              size="small"
                              value={getFieldStr(entry, 'title')}
                              onChange={(val) => handlePatchEntryField(block.id, entry.id, 'title', val)}
                              placeholder={
                                isEn
                                  ? 'e.g. Early Endoscopic Detection of Gastric Lesions'
                                  : '如：基于多中心队列的早期胃镜病变识别研究'
                              }
                            />

                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <Input
                                label={isEn ? 'Journal / Conference / Funder' : '期刊 / 会议 / 资助方'}
                                size="small"
                                value={getFieldStr(entry, 'venue')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'venue', val)}
                                placeholder={isEn ? 'e.g. Lancet Digital Health / NSFC' : '如：中华消化杂志 / 国家自然科学基金'}
                              />
                              <Input
                                label={isEn ? 'Year' : '年份'}
                                size="small"
                                value={getFieldStr(entry, 'year')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'year', val)}
                                placeholder="2025"
                              />
                              <Input
                                label={isEn ? 'Author role' : '作者位次'}
                                size="small"
                                value={getFieldStr(entry, 'authorRole')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'authorRole', val)}
                                placeholder={isEn ? 'First / Co-first / Corresponding' : '如：第一作者 / 共同一作 / 通讯作者'}
                              />
                              <Select
                                label={isEn ? 'Status' : '状态'}
                                size="sm"
                                triggerClassName="h-8"
                                selectedKey={getFieldStr(entry, 'status') || 'published'}
                                onSelectionChange={(key) =>
                                  handlePatchEntryField(block.id, entry.id, 'status', String(key))
                                }
                              >
                                {PUBLICATION_STATUS_OPTIONS.map((opt) => (
                                  <SelectItem key={opt.id} id={opt.id}>
                                    {isEn ? opt.labelEn : opt.labelZh}
                                  </SelectItem>
                                ))}
                              </Select>
                            </div>

                            <Input
                              label={isEn ? 'Link / DOI' : '链接 / DOI'}
                              size="small"
                              dir="ltr"
                              value={getFieldStr(entry, 'link')}
                              onChange={(val) => handlePatchEntryField(block.id, entry.id, 'link', val)}
                              placeholder="https://doi.org/10.xxxx/..."
                            />
                          </div>
                        );
                      }

                      if (block.kind === 'credentials') {
                        return (
                          <div
                            key={entry.id}
                            className="space-y-2.5 rounded-xl border border-separator-border bg-background-primary-default p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-caption-1-semibold text-text-secondary">
                                {isEn ? `Credential #${entryIdx + 1}` : `资格 / 职称 #${entryIdx + 1}`}
                              </span>
                              {block.entries.length > 1 ? (
                                <IconButton
                                  size="small"
                                  icon={RiDeleteBinLine}
                                  aria-label={isEn ? `Delete credential #${entryIdx + 1}` : `删除资格 #${entryIdx + 1}`}
                                  className="text-text-error-primary"
                                  onClick={() => handleRemoveEntry(block.id, entry.id)}
                                />
                              ) : null}
                            </div>

                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <Input
                                label={isEn ? 'Official name' : '正式名称'}
                                size="small"
                                value={getFieldStr(entry, 'name')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'name', val)}
                                placeholder={isEn ? 'e.g. Medical Practice License / CPA' : '如：执业医师资格证 / 主治医师'}
                              />
                              <Select
                                label={isEn ? 'Category' : '类别'}
                                size="sm"
                                triggerClassName="h-8"
                                selectedKey={getFieldStr(entry, 'category') || '执业资格'}
                                onSelectionChange={(key) =>
                                  handlePatchEntryField(block.id, entry.id, 'category', String(key))
                                }
                              >
                                {CREDENTIAL_CATEGORY_OPTIONS.map((opt) => (
                                  <SelectItem key={opt.id} id={opt.id}>
                                    {isEn ? opt.labelEn : opt.labelZh}
                                  </SelectItem>
                                ))}
                              </Select>
                              <Input
                                label={isEn ? 'Issuing authority' : '颁发机构'}
                                size="small"
                                value={getFieldStr(entry, 'issuer')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'issuer', val)}
                                placeholder={isEn ? 'e.g. National Health Commission' : '如：国家卫生健康委员会'}
                              />
                              <Input
                                label={isEn ? 'Jurisdiction / Scope' : '适用范围'}
                                size="small"
                                value={getFieldStr(entry, 'jurisdiction')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'jurisdiction', val)}
                                placeholder={isEn ? 'e.g. Nationwide / Clinical Internal Medicine' : '如：全国通用 / 内科专业'}
                              />
                              <Select
                                label={isEn ? 'Status' : '状态'}
                                size="sm"
                                triggerClassName="h-8"
                                selectedKey={getFieldStr(entry, 'status') || 'active'}
                                onSelectionChange={(key) =>
                                  handlePatchEntryField(block.id, entry.id, 'status', String(key))
                                }
                              >
                                {CREDENTIAL_STATUS_OPTIONS.map((opt) => (
                                  <SelectItem key={opt.id} id={opt.id}>
                                    {isEn ? opt.labelEn : opt.labelZh}
                                  </SelectItem>
                                ))}
                              </Select>
                              <div className="grid grid-cols-2 gap-2">
                                <Input
                                  label={isEn ? 'Issue date' : '签发日期'}
                                  size="small"
                                  value={getFieldStr(entry, 'issueDate')}
                                  onChange={(val) => handlePatchEntryField(block.id, entry.id, 'issueDate', val)}
                                  placeholder="2022.05"
                                />
                                <Input
                                  label={isEn ? 'Valid until' : '有效期'}
                                  size="small"
                                  value={getFieldStr(entry, 'validUntil')}
                                  onChange={(val) => handlePatchEntryField(block.id, entry.id, 'validUntil', val)}
                                  placeholder={isEn ? '2030.12' : '2030.12 / 长期'}
                                />
                              </div>
                            </div>

                            {/* Private License Number with Lock Notice */}
                            <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
                              <Input
                                label={isEn ? 'License / Certificate number (local only)' : '证照编号（仅本地留存）'}
                                size="small"
                                dir="ltr"
                                value={getFieldStr(entry, 'licenseNo')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'licenseNo', val)}
                                placeholder={isEn ? 'Optional — stored locally only' : '选填，如 110310000012345'}
                              />
                              <p className="flex items-center gap-1.5 text-caption-2-medium text-text-secondary">
                                <RiLock2Line className="size-3.5 shrink-0 text-status-orange-text" aria-hidden />
                                <span>
                                  {isEn
                                    ? 'License numbers stay local only and are excluded from A4 résumés and AI requests by default.'
                                    : '证照编号仅本地留存，默认不进入 A4 简历与 AI 请求'}
                                </span>
                              </p>
                            </div>
                          </div>
                        );
                      }

                      if (block.kind === 'clinical-practice') {
                        return (
                          <div
                            key={entry.id}
                            className="space-y-2.5 rounded-xl border border-separator-border bg-background-primary-default p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-caption-1-semibold text-text-secondary">
                                {isEn ? `Clinical Rotation #${entryIdx + 1}` : `临床 / 规培记录 #${entryIdx + 1}`}
                              </span>
                              {block.entries.length > 1 ? (
                                <IconButton
                                  size="small"
                                  icon={RiDeleteBinLine}
                                  aria-label={isEn ? `Delete clinical record #${entryIdx + 1}` : `删除临床记录 #${entryIdx + 1}`}
                                  className="text-text-error-primary"
                                  onClick={() => handleRemoveEntry(block.id, entry.id)}
                                />
                              ) : null}
                            </div>

                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <Input
                                label={isEn ? 'Hospital / Institution' : '医院 / 规培基地'}
                                size="small"
                                value={getFieldStr(entry, 'title')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'title', val)}
                                placeholder={isEn ? 'e.g. Zhongshan Hospital' : '如：复旦大学附属中山医院'}
                              />
                              <Input
                                label={isEn ? 'Department' : '科室'}
                                size="small"
                                value={getFieldStr(entry, 'department')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'department', val)}
                                placeholder={isEn ? 'e.g. Gastroenterology' : '如：消化内科'}
                              />
                              <Input
                                label={isEn ? 'Period' : '周期'}
                                size="small"
                                value={getFieldStr(entry, 'period')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'period', val)}
                                placeholder="2022.07 - 2025.06"
                              />
                              <Input
                                label={isEn ? 'Role' : '角色'}
                                size="small"
                                value={getFieldStr(entry, 'role')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'role', val)}
                                placeholder={isEn ? 'Resident / Attending' : '如：住院医师 / 规培医师'}
                              />
                            </div>

                            <Select
                              label={isEn ? 'Residency status' : '规培状态'}
                              size="sm"
                              triggerClassName="h-8"
                              selectedKey={getFieldStr(entry, 'status') || '在培'}
                              onSelectionChange={(key) =>
                                handlePatchEntryField(block.id, entry.id, 'status', String(key))
                              }
                            >
                              {CLINICAL_STATUS_OPTIONS.map((opt) => (
                                <SelectItem key={opt.id} id={opt.id}>
                                  {isEn ? opt.labelEn : opt.labelZh}
                                </SelectItem>
                              ))}
                            </Select>

                            <Textarea
                              label={isEn ? 'De-identified case summary' : '脱敏病例汇总'}
                              rows={2}
                              autoResize
                              value={getFieldStr(entry, 'note')}
                              onChange={(val) => handlePatchEntryField(block.id, entry.id, 'note', val)}
                              placeholder={
                                isEn
                                  ? 'Record de-identified case counts & procedure scope only (never patient names or IDs)'
                                  : '仅填报脱敏后的病例量与操作范围（严禁录入患者姓名/病历号）'
                              }
                            />
                          </div>
                        );
                      }

                      if (block.kind === 'portfolio') {
                        const accessPwd = getFieldStr(entry, 'accessPassword');
                        const effectiveVisibility: EvidenceVisibility =
                          entry.visibility ?? (accessPwd.trim() ? 'review-before-share' : 'shareable');

                        return (
                          <div
                            key={entry.id}
                            className="space-y-2.5 rounded-xl border border-separator-border bg-background-primary-default p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <span className="text-caption-1-semibold text-text-secondary">
                                  {isEn ? `Work #${entryIdx + 1}` : `作品 / 代表作 #${entryIdx + 1}`}
                                </span>
                                {effectiveVisibility === 'review-before-share' ? (
                                  <Chip color="orange" variant="caption" className="gap-1 py-0">
                                    <RiLock2Line className="size-3 shrink-0" aria-hidden />
                                    <span>review-before-share</span>
                                  </Chip>
                                ) : null}
                              </div>
                              {block.entries.length > 1 ? (
                                <IconButton
                                  size="small"
                                  icon={RiDeleteBinLine}
                                  aria-label={isEn ? `Delete portfolio work #${entryIdx + 1}` : `删除作品 #${entryIdx + 1}`}
                                  className="text-text-error-primary"
                                  onClick={() => handleRemoveEntry(block.id, entry.id)}
                                />
                              ) : null}
                            </div>

                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <Input
                                label={isEn ? 'Work title' : '作品名'}
                                size="small"
                                value={getFieldStr(entry, 'title')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'title', val)}
                                placeholder={isEn ? 'e.g. Design System 3.0 Case Study' : '如：企业级设计系统 3.0 案例集'}
                              />
                              <Input
                                label={isEn ? 'External link' : '外链'}
                                size="small"
                                dir="ltr"
                                value={getFieldStr(entry, 'link')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'link', val)}
                                placeholder="https://behance.net/..."
                              />
                              <Input
                                label={isEn ? 'Personal role' : '个人角色'}
                                size="small"
                                value={getFieldStr(entry, 'role')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'role', val)}
                                placeholder={isEn ? 'Lead Interaction Designer' : '如：主创交互设计师'}
                              />
                              <Input
                                label={isEn ? 'Year' : '年份'}
                                size="small"
                                value={getFieldStr(entry, 'year')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'year', val)}
                                placeholder="2025"
                              />
                            </div>

                            <div className="grid grid-cols-1 gap-2.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5 sm:grid-cols-2">
                              <Input
                                label={isEn ? 'Access password (local only)' : '访问密码（仅本地留存）'}
                                size="small"
                                dir="ltr"
                                value={accessPwd}
                                onChange={(val) =>
                                  handlePatchEntryField(
                                    block.id,
                                    entry.id,
                                    'accessPassword',
                                    val,
                                    val.trim() ? 'review-before-share' : 'shareable'
                                  )
                                }
                                placeholder={
                                  isEn
                                    ? 'Optional — hidden automatically when publicly displayed'
                                    : '选填，公开展示作品时自动隐去密码'
                                }
                              />
                              <Select
                                label={isEn ? 'Sharing visibility' : '可见性策略'}
                                size="sm"
                                triggerClassName="h-8"
                                selectedKey={effectiveVisibility}
                                onSelectionChange={(key) =>
                                  handlePatchEntryVisibility(
                                    block.id,
                                    entry.id,
                                    String(key) as EvidenceVisibility
                                  )
                                }
                              >
                                <SelectItem id="shareable">
                                  {isEn ? 'Shareable (default A4)' : '可公开展示（默认 A4）'}
                                </SelectItem>
                                <SelectItem id="review-before-share">
                                  {isEn ? 'Review before share (review-before-share)' : '分享前复核（review-before-share）'}
                                </SelectItem>
                                <SelectItem id="private">
                                  {isEn ? 'Private (local only)' : '仅本地留存（private）'}
                                </SelectItem>
                              </Select>
                              <p className="flex items-center gap-1.5 text-caption-2-medium text-text-secondary sm:col-span-2">
                                <RiLock2Line className="size-3.5 shrink-0 text-status-orange-text" aria-hidden />
                                <span>
                                  {isEn
                                    ? 'Access passwords stay local only and are automatically hidden when works are publicly displayed.'
                                    : '访问密码仅本地留存，公开展示作品时自动隐去密码'}
                                </span>
                              </p>
                            </div>
                          </div>
                        );
                      }

                      if (block.kind === 'leadership-scope') {
                        return (
                          <div
                            key={entry.id}
                            className="space-y-2.5 rounded-xl border border-separator-border bg-background-primary-default p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-caption-1-semibold text-text-secondary">
                                {isEn ? `Scope Record #${entryIdx + 1}` : `管理幅度记录 #${entryIdx + 1}`}
                              </span>
                              {block.entries.length > 1 ? (
                                <IconButton
                                  size="small"
                                  icon={RiDeleteBinLine}
                                  aria-label={isEn ? `Delete leadership record #${entryIdx + 1}` : `删除管理记录 #${entryIdx + 1}`}
                                  className="text-text-error-primary"
                                  onClick={() => handleRemoveEntry(block.id, entry.id)}
                                />
                              ) : null}
                            </div>

                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <Input
                                label={isEn ? 'Team size' : '团队人数'}
                                size="small"
                                value={getFieldStr(entry, 'teamSize')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'teamSize', val)}
                                placeholder={isEn ? 'e.g. 24 engineers (3 leads)' : '如：24 人（含 3 名小组负责人）'}
                              />
                              <Input
                                label={isEn ? 'Period' : '周期'}
                                size="small"
                                value={getFieldStr(entry, 'period')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'period', val)}
                                placeholder="2023.01 - 至今"
                              />
                              <Input
                                label={isEn ? 'Scope / Remit' : '管辖范围'}
                                size="small"
                                value={getFieldStr(entry, 'scope')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'scope', val)}
                                placeholder={isEn ? 'e.g. Core Commerce & Platform' : '如：大前端平台 + 设计系统团队'}
                              />
                              <Input
                                label={isEn ? 'Budget / P&L scope' : '预算 / 产值口径'}
                                size="small"
                                value={getFieldStr(entry, 'budget')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'budget', val)}
                                placeholder={isEn ? 'e.g. $4M annual budget' : '如：年度研发预算 1,200 万元 / 产值口径'}
                              />
                            </div>
                          </div>
                        );
                      }

                      // channel-dossier (11 standardized private channel fields)
                      return (
                        <div
                          key={entry.id}
                          className="space-y-3 rounded-xl border border-separator-border bg-background-primary-default p-3"
                        >
                          <div className="space-y-2">
                            <span className="text-caption-1-semibold text-text-secondary">
                              {isEn ? 'Institutional / SOE / Hospital Form Fields' : '体制・国央企・医院报名表字段'}
                            </span>
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <Input
                                label={isEn ? 'Political affiliation' : '政治面貌'}
                                size="small"
                                value={getFieldStr(entry, 'politicalStatus')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'politicalStatus', val)}
                                placeholder={isEn ? 'e.g. Party Member' : '如：中共党员 / 群众'}
                              />
                              <Input
                                label={isEn ? 'Place of origin' : '籍贯'}
                                size="small"
                                value={getFieldStr(entry, 'nativePlace')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'nativePlace', val)}
                                placeholder={isEn ? 'e.g. Hangzhou, Zhejiang' : '如：浙江杭州'}
                              />
                              <Input
                                label={isEn ? 'Ethnicity' : '民族'}
                                size="small"
                                value={getFieldStr(entry, 'ethnicity')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'ethnicity', val)}
                                placeholder={isEn ? 'e.g. Han' : '如：汉族'}
                              />
                              <Input
                                label={isEn ? 'Date of birth' : '出生年月'}
                                size="small"
                                value={getFieldStr(entry, 'birthDate')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'birthDate', val)}
                                placeholder="1995-08"
                              />
                              <Input
                                label={isEn ? 'Gender' : '性别'}
                                size="small"
                                value={getFieldStr(entry, 'gender')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'gender', val)}
                                placeholder={isEn ? 'Optional' : '选填'}
                              />
                              <Input
                                label={isEn ? 'Marital / Parental status' : '婚育状况'}
                                size="small"
                                value={getFieldStr(entry, 'maritalStatus')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'maritalStatus', val)}
                                placeholder={isEn ? 'Optional' : '选填'}
                              />
                              <div className="sm:col-span-2">
                                <Input
                                  label={isEn ? 'ID photo specification' : '证件照规格'}
                                  size="small"
                                  value={getFieldStr(entry, 'photoSpecNote')}
                                  onChange={(val) => handlePatchEntryField(block.id, entry.id, 'photoSpecNote', val)}
                                  placeholder={isEn ? 'e.g. 295×413px, blue background' : '如：一寸 295×413 像素、蓝底/白底'}
                                />
                              </div>
                            </div>
                          </div>

                          <div className="space-y-2 border-t border-separator-border pt-2.5">
                            <span className="text-caption-1-semibold text-text-secondary">
                              {isEn ? 'BOSS / Liepin Platform Card Fields' : 'BOSS・猎聘平台字段'}
                            </span>
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <Input
                                label={isEn ? 'Expected salary' : '期望薪资'}
                                size="small"
                                value={getFieldStr(entry, 'expectedSalary')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'expectedSalary', val)}
                                placeholder={isEn ? 'e.g. 25–30k' : '如：25–30k × 14 薪'}
                              />
                              <Input
                                label={isEn ? 'Earliest start date' : '最快到岗时间'}
                                size="small"
                                value={getFieldStr(entry, 'earliestStartDate')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'earliestStartDate', val)}
                                placeholder={isEn ? 'e.g. Within 2 weeks' : '如：两周内 / 随时到岗'}
                              />
                            </div>
                          </div>

                          <div className="space-y-2 border-t border-separator-border pt-2.5">
                            <span className="text-caption-1-semibold text-text-secondary">
                              {isEn ? 'International English Application Fields' : '海外・外企英文网申字段'}
                            </span>
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <Input
                                label="LinkedIn"
                                size="small"
                                dir="ltr"
                                value={getFieldStr(entry, 'linkedinUrl')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'linkedinUrl', val)}
                                placeholder="https://linkedin.com/in/your-handle"
                              />
                              <Input
                                label={isEn ? 'Work authorization / Visa' : '工作签证 / 工作许可'}
                                size="small"
                                value={getFieldStr(entry, 'workAuthorization')}
                                onChange={(val) => handlePatchEntryField(block.id, entry.id, 'workAuthorization', val)}
                                placeholder={isEn ? 'e.g. Authorized to work without sponsorship' : '如：持有当地工作许可 / 需工签支持'}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Free Section Order & Visibility Organizer (writes doc.layout.sectionSlots only when user acts) */}
      <div
        data-testid="section-slots-organizer"
        className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default/65 p-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={showSlotOrganizer}
            onClick={() => setShowSlotOrganizer((prev) => !prev)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg text-start outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
          >
            <RiLayoutTop2Line className="size-4 shrink-0 text-accent-600" aria-hidden />
            <span className="text-body-2-semibold text-text-primary">
              {isEn ? 'Free Section Order & Visibility' : '自由模块编排（上移 / 下移 / 显隐）'}
            </span>
            {hasCustomSlots ? (
              <Chip
                color="blue"
                variant="caption"
                className="py-0"
                title={
                  isEn
                    ? 'When custom section order is enabled, templates prioritize single-column reading order'
                    : '启用自定义模块顺序时将优先按单栏阅读顺序排版'
                }
              >
                {isEn ? 'Custom order' : '已自定义排序'}
              </Chip>
            ) : null}
            <RiArrowDownSLine
              className={cx(
                'ms-auto size-4 shrink-0 text-foreground-icon-tertiary transition-transform duration-150',
                showSlotOrganizer && 'rotate-180'
              )}
              aria-hidden
            />
          </button>

          {hasCustomSlots ? (
            <Button
              variant="ghost"
              size="xs"
              leadingIcon={RiRestartLine}
              onClick={handleResetSectionSlots}
            >
              {isEn ? 'Reset order' : '恢复默认'}
            </Button>
          ) : null}
        </div>

        {hasCustomSlots ? (
          <p
            data-testid="custom-slot-order-hint"
            className="flex items-center gap-1.5 rounded-xl border border-separator-border bg-background-primary-default/80 px-2.5 py-1.5 text-caption-2-regular text-text-secondary"
          >
            <RiInformationLine className="size-3.5 shrink-0 text-accent-600" aria-hidden />
            <span>
              {isEn
                ? 'Custom section order is active — templates will prioritize single-column reading order across preview, PDF, and DOCX.'
                : '已启用自定义模块顺序，排版将优先按单栏阅读顺序呈现（画布、PDF 与 DOCX 保持一致）。'}
            </span>
          </p>
        ) : null}

        {showSlotOrganizer ? (
          <div className="space-y-1.5">
            <p className="text-caption-2-regular text-text-tertiary">
              {isEn
                ? 'Reorder core and extension sections freely (e.g. move Publications after Education and before Experience). Custom section order prioritizes single-column reading order; untouched résumés keep legacy ordering.'
                : '可自由调整核心分区与扩展块的展示顺序与显隐（支持一键将论文/资格/作品集排到教育背景之后、工作经历之前）；启用自定义模块顺序时将优先按单栏阅读顺序排版，未手动调整时不改写旧简历默认顺序。'}
            </p>
            <ul className="space-y-1.5">
              {effectiveSlots.map((slot, index) => (
                <li
                  key={slot.ref}
                  data-slot-ref={slot.ref}
                  className={cx(
                    'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition-colors',
                    slot.visible
                      ? 'border-separator-border bg-background-primary-default'
                      : 'border-separator-border/70 bg-background-tertiary-default/55 opacity-75'
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span className="w-4 shrink-0 text-caption-2-semibold text-text-tertiary tabular-nums">
                      {index + 1}.
                    </span>
                    <span
                      className={cx(
                        'truncate text-body-2-medium',
                        slot.visible ? 'text-text-primary' : 'text-text-tertiary line-through'
                      )}
                    >
                      {slot.label}
                    </span>
                    {slot.kindTag !== 'core' ? (
                      <Chip color={slot.kindTag === 'block' ? 'blue' : 'soft'} variant="caption" className="py-0">
                        {slot.kindTag === 'block'
                          ? isEn
                            ? 'Extension'
                            : '扩展块'
                          : isEn
                            ? 'Custom'
                            : '自定义'}
                      </Chip>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {slot.kindTag === 'block' ? (
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={
                          isEn
                            ? `Place ${slot.label} after Education and before Experience`
                            : `将 ${slot.label} 移至教育背景之后、工作经历之前`
                        }
                        title={
                          isEn
                            ? 'Place immediately after Education and before Experience'
                            : '一键排到教育背景之后、工作经历之前'
                        }
                        onClick={() => handlePlaceAfterEduBeforeExp(slot.ref)}
                        className="text-accent-600"
                      >
                        {isEn ? 'After Edu' : '移至教育后'}
                      </Button>
                    ) : null}

                    <IconButton
                      size="small"
                      icon={RiArrowUpLine}
                      disabled={index === 0}
                      aria-label={isEn ? `Move ${slot.label} up` : `上移 ${slot.label}`}
                      onClick={() => handleMoveSlot(index, -1)}
                      className="size-7"
                    />
                    <IconButton
                      size="small"
                      icon={RiArrowDownLine}
                      disabled={index === effectiveSlots.length - 1}
                      aria-label={isEn ? `Move ${slot.label} down` : `下移 ${slot.label}`}
                      onClick={() => handleMoveSlot(index, 1)}
                      className="size-7"
                    />
                    <IconButton
                      size="small"
                      icon={slot.visible ? RiEyeLine : RiEyeOffLine}
                      aria-pressed={slot.visible}
                      aria-label={
                        slot.visible
                          ? isEn
                            ? `Hide ${slot.label}`
                            : `隐藏 ${slot.label}`
                          : isEn
                            ? `Show ${slot.label}`
                            : `显示 ${slot.label}`
                      }
                      onClick={() => handleToggleSlotVisibility(index)}
                      className={cx('size-7', !slot.visible && 'text-text-tertiary')}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
};
