import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Key } from 'react-aria-components';
import {
  RiAddLine,
  RiArrowDownLine,
  RiArrowUpLine,
  RiDeleteBinLine,
  RiDraggable,
} from '@remixicon/react';
import {
  BulletItem,
  DEFAULT_TARGET_PROFILE,
  ExperienceItem,
  ProjectItem,
  ResumeDocument,
  VerifiedFact,
  createStableId,
  normalizeDateToken,
} from '@/core/resumeSchema';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import type { ByokConfig } from '@/byok/byokClient';
import type { BulletDiagnosticItem, ResumeAuditReport } from '@/methodology/resumeAuditEngine';
import {
  applyLocalizedBulletEdit,
  resolveLocalizedResumeView,
} from '@/methodology/localizedView';
import { SKILL_CATEGORY_TREE } from '@/methodology/careerProfiles';
import { Accordion, AccordionItem } from '@/components/base/accordion/accordion';
import { Chip } from '@/components/base/badges/chip';
import { Input } from '@/components/base/input/input';
import { Button } from '@/components/base/buttons/button';
import { Radio, RadioGroup } from '@/components/base/radio/radio';
import { AlertDialog } from '@/components/base/modal/modal';
import { Label } from '@/components/base/input/label';
import { RegionCascaderField } from '@/components/form/RegionCascaderField';
import { MonthRangeField } from '@/components/form/MonthRangeField';
import { TreeSelectField } from '@/components/form/TreeSelectField';
import { useDragReorder } from '@/utils/listReorder';
import { cx } from '@/utils/cx';
import { BulletEditorRow } from './BulletEditorRow';

export interface ExperienceAndProjectsSectionProps {
  mode: 'experience' | 'projects';
  doc: ResumeDocument;
  audit: ResumeAuditReport;
  byokConfig: ByokConfig;
  hasUsableByok?: boolean;
  uiLanguage?: UiLocale;
  highlightedBulletId?: string | null;
  highlightedItemId?: string | null;
  onChangeDocument: (next: ResumeDocument, options?: { coalesce?: boolean }) => void;
  onOpenByokModal: () => void;
}

function appendVerifiedFactToDocument(
  current: ResumeDocument,
  fact?: { targetRef: string; factText: string; question?: string }
): ResumeDocument {
  const cleanText = fact?.factText?.trim();
  if (!fact || !cleanText) return current;
  const existing = current.verifiedFacts || [];
  if (
    existing.some(
      (item) => item.targetRef === fact.targetRef && item.answer.trim() === cleanText
    )
  ) {
    return current;
  }
  const nextFact: VerifiedFact = {
    id: createStableId('fact'),
    question: fact.question?.trim() || '内联量化挖掘核实数据',
    answer: cleanText,
    targetRef: fact.targetRef,
    createdAt: new Date().toISOString(),
  };
  return {
    ...current,
    verifiedFacts: [...existing, nextFact],
  };
}

function summarizeCardHealth(
  bullets: BulletItem[],
  diagMap: Map<string, BulletDiagnosticItem>
): { bulletCount: number; weakCount: number } {
  let weakCount = 0;
  for (const b of bullets) {
    const diag = diagMap.get(b.id);
    if (!b.text.trim() || (diag && (diag.score < 75 || diag.issues.length > 0))) {
      weakCount += 1;
    }
  }
  return { bulletCount: bullets.length, weakCount };
}

function cardHealthLabel({ bulletCount, weakCount }: ReturnType<typeof summarizeCardHealth>, isEn: boolean): string {
  if (!bulletCount) return isEn ? 'No bullets yet' : '待补充要点';
  if (isEn) {
    return `${bulletCount} ${bulletCount === 1 ? 'bullet' : 'bullets'} · ${weakCount ? `${weakCount} to strengthen` : 'Solid'}`;
  }
  return `${bulletCount} 条要点 · ${weakCount ? `${weakCount} 处待强化` : '表现扎实'}`;
}

function editorDate(raw: string, isEn: boolean): string {
  if (!isEn) return raw || '?';
  const normalized = normalizeDateToken(raw);
  return normalized === '至今' ? 'Present' : normalized || '?';
}

export const ExperienceAndProjectsSection: React.FC<ExperienceAndProjectsSectionProps> = ({
  mode,
  doc,
  audit,
  byokConfig,
  hasUsableByok,
  uiLanguage,
  highlightedBulletId,
  highlightedItemId,
  onChangeDocument,
  onOpenByokModal,
}) => {
  const i18n = useOptionalI18n();
  const effectiveUiLanguage: UiLocale = uiLanguage ?? i18n?.locale ?? 'zh-CN';
  const isEnUi = effectiveUiLanguage === 'en-US';
  const reorderTitle = isEnUi
    ? 'Drag to reorder, or use Alt+Up/Down when focused'
    : '拖动调整顺序（聚焦后支持 Alt+↑/↓ 键盘排序）';
  const [confirmDelete, setConfirmDelete] = useState<{ id: string; title: string } | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<Key>>(() => {
    const firstId = mode === 'experience' ? doc.experience[0]?.id : doc.projects[0]?.id;
    return firstId ? new Set<Key>([firstId]) : new Set<Key>();
  });

  // Reset expanded card when switching documents
  useEffect(() => {
    const firstId = mode === 'experience' ? doc.experience[0]?.id : doc.projects[0]?.id;
    setExpandedIds(firstId ? new Set<Key>([firstId]) : new Set<Key>());
  }, [doc.id, mode]);

  // Automatically expand the enclosing card when user clicks "定位修复" for any bullet or item
  useEffect(() => {
    if (highlightedItemId) {
      const hasItem =
        mode === 'experience'
          ? doc.experience.some((e) => e.id === highlightedItemId)
          : doc.projects.some((p) => p.id === highlightedItemId);
      if (hasItem) {
        setExpandedIds((prev) => new Set([...prev, highlightedItemId]));
      }
    }
    if (!highlightedBulletId) return;
    if (mode === 'experience') {
      const owner = doc.experience.find((e) =>
        e.bullets.some((b) => b.id === highlightedBulletId)
      );
      if (owner) {
        setExpandedIds((prev) => new Set([...prev, owner.id]));
      }
    } else {
      const owner = doc.projects.find((p) =>
        p.bullets.some((b) => b.id === highlightedBulletId)
      );
      if (owner) {
        setExpandedIds((prev) => new Set([...prev, owner.id]));
      }
    }
  }, [highlightedBulletId, highlightedItemId, mode, doc.experience, doc.projects]);

  const diagMap = new Map<string, BulletDiagnosticItem>(
    audit.bulletDiagnostics.map((d) => [d.bulletId, d])
  );
  const profile = doc.targetProfile || DEFAULT_TARGET_PROFILE;
  const localizedDoc = useMemo(() => resolveLocalizedResumeView(doc), [doc]);

  // Keep synchronous ref so back-to-back updates in one click (e.g. bullet text + verifiedFacts) never clobber each other
  const latestDocRef = useRef<ResumeDocument>(doc);
  latestDocRef.current = doc;

  const commitDocument = useCallback(
    (
      updater: (current: ResumeDocument) => ResumeDocument,
      options?: { coalesce?: boolean }
    ) => {
      const next = updater(latestDocRef.current);
      if (next === latestDocRef.current) return;
      latestDocRef.current = next;
      onChangeDocument(next, options);
    },
    [onChangeDocument]
  );

  const handleAppendVerifiedFact = useCallback(
    (fact: { targetRef: string; factText: string; question?: string }) => {
      const cleanText = fact.factText.trim();
      if (!cleanText) return;
      commitDocument(
        (current) => {
          const withFact = appendVerifiedFactToDocument(current, fact);
          if (withFact === current) return current;
          return {
            ...withFact,
            updatedAt: new Date().toISOString(),
          };
        },
        { coalesce: false }
      );
    },
    [commitDocument]
  );

  const handleAdoptExpRewrite = useCallback(
    (
      expId: string,
      bulletId: string,
      nextText: string,
      tag?: BulletItem['methodologyTag'],
      verifiedFact?: { targetRef: string; factText: string; question?: string }
    ) => {
      commitDocument(
        (current) => {
          const updated = applyLocalizedBulletEdit(
            current,
            'experience',
            expId,
            bulletId,
            nextText,
            tag
          );
          return appendVerifiedFactToDocument(updated, verifiedFact);
        },
        { coalesce: false }
      );
    },
    [commitDocument]
  );

  const handleAdoptProjRewrite = useCallback(
    (
      projId: string,
      bulletId: string,
      nextText: string,
      tag?: BulletItem['methodologyTag'],
      verifiedFact?: { targetRef: string; factText: string; question?: string }
    ) => {
      commitDocument(
        (current) => {
          const updated = applyLocalizedBulletEdit(
            current,
            'projects',
            projId,
            bulletId,
            nextText,
            tag
          );
          return appendVerifiedFactToDocument(updated, verifiedFact);
        },
        { coalesce: false }
      );
    },
    [commitDocument]
  );

  const handleReorderExperience = useCallback(
    (nextExperience: ExperienceItem[]) => {
      commitDocument(
        (current) => ({
          ...current,
          updatedAt: new Date().toISOString(),
          experience: nextExperience,
        }),
        { coalesce: false }
      );
    },
    [commitDocument]
  );

  const handleReorderProjects = useCallback(
    (nextProjects: ProjectItem[]) => {
      commitDocument(
        (current) => ({
          ...current,
          updatedAt: new Date().toISOString(),
          projects: nextProjects,
        }),
        { coalesce: false }
      );
    },
    [commitDocument]
  );

  const expDrag = useDragReorder(doc.experience, handleReorderExperience);
  const projDrag = useDragReorder(doc.projects, handleReorderProjects);

  if (mode === 'experience') {
    const addExperience = () => {
      const useBlankDefaults = isEnUi || doc.locale === 'en-US';
      const created: ExperienceItem = {
        id: createStableId('exp'),
        company: useBlankDefaults ? '' : '新公司名称',
        role: useBlankDefaults ? '' : '岗位名称',
        department: '',
        location: '',
        employmentType:
          profile.careerStage === 'campus-intern' ? 'internship' : 'full-time',
        startDate: '2024.06',
        endDate: '至今',
        techStack: [],
        bullets: [
          {
            id: createStableId('b'),
            text: useBlankDefaults
              ? ''
              : '主导核心模块改造，通过具体技术方案与流程优化，实现 [待补充指标: 性能提升 X%]。',
            methodologyTag: 'RAW',
          },
        ],
      };
      setExpandedIds((prev) => new Set([...prev, created.id]));
      commitDocument(
        (current) => ({
          ...current,
          updatedAt: new Date().toISOString(),
          experience: [created, ...current.experience],
        }),
        { coalesce: false }
      );
    };

    const patchExperience = (
      expIdx: number,
      patch: Partial<ExperienceItem>,
      options?: { coalesce?: boolean }
    ) => {
      commitDocument((current) => {
        const next = [...current.experience];
        if (!next[expIdx]) return current;
        next[expIdx] = { ...next[expIdx], ...patch };
        return { ...current, updatedAt: new Date().toISOString(), experience: next };
      }, options);
    };

    const moveExperience = (expIdx: number, dir: -1 | 1) => {
      commitDocument(
        (current) => {
          const target = expIdx + dir;
          if (target < 0 || target >= current.experience.length) return current;
          const next = [...current.experience];
          [next[expIdx], next[target]] = [next[target], next[expIdx]];
          return { ...current, updatedAt: new Date().toISOString(), experience: next };
        },
        { coalesce: false }
      );
    };

    const moveExpBullet = (expId: string, bulletId: string, dir: -1 | 1) => {
      commitDocument(
        (current) => ({
          ...current,
          updatedAt: new Date().toISOString(),
          experience: current.experience.map((item) => {
            if (item.id !== expId) return item;
            const bIdx = item.bullets.findIndex((b) => b.id === bulletId);
            const target = bIdx + dir;
            if (bIdx < 0 || target < 0 || target >= item.bullets.length) return item;
            const bullets = [...item.bullets];
            [bullets[bIdx], bullets[target]] = [bullets[target], bullets[bIdx]];
            return { ...item, bullets };
          }),
        }),
        { coalesce: false }
      );
    };

    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-caption-1-medium text-text-tertiary">
            {isEnUi ? `${doc.experience.length} roles` : `共 ${doc.experience.length} 段经历`}
          </span>
          <Button variant="secondary" size="xs" leadingIcon={RiAddLine} onClick={addExperience}>
            {isEnUi ? 'Add Experience' : '新增经历'}
          </Button>
        </div>

        <Accordion
          variant="separated"
          allowsMultipleExpanded
          expandedKeys={expandedIds}
          onExpandedChange={setExpandedIds}
        >
          {doc.experience.map((exp, expIdx) => {
            const dragProps = expDrag.getItemDragProps(expIdx);
            const isDragging = expDrag.dragIndex === expIdx;
            const isDragOver =
              expDrag.overIndex === expIdx &&
              expDrag.dragIndex !== null &&
              expDrag.dragIndex !== expIdx;
            const expHealth = summarizeCardHealth(exp.bullets, diagMap);
            const company = exp.company.trim() || (isEnUi ? 'Unnamed employer' : '未命名公司');

            return (
              <div
                key={exp.id}
                onDragOver={dragProps.onDragOver}
                onDragEnter={dragProps.onDragEnter}
                onDrop={dragProps.onDrop}
                onDragEnd={dragProps.onDragEnd}
                className={cx(
                  'relative rounded-2xl transition-shadow',
                  isDragging && 'opacity-60',
                  isDragOver && 'ring-2 ring-accent-500/40'
                )}
              >
                <AccordionItem
                  id={exp.id}
                  leadingControl={
                    <Button
                      iconOnly
                      variant="ghost"
                      size="xs"
                      leadingIcon={RiDraggable}
                      draggable={dragProps.draggable}
                      aria-label={isEnUi ? `Reorder experience at ${company} (Alt+Up/Down)` : `拖动排序经历 ${company}（支持 Alt+上下键）`}
                      title={reorderTitle}
                      onDragStart={dragProps.onDragStart}
                      onDragEnd={dragProps.onDragEnd}
                      onKeyDown={dragProps.onKeyDown}
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      className="size-7 cursor-grab rounded-lg bg-transparent text-foreground-icon-tertiary hover:bg-background-secondary-hover hover:text-foreground-icon-primary active:cursor-grabbing"
                    />
                  }
                  title={
                    <span className="block truncate pe-22">
                      {`${company} · ${exp.role || (isEnUi ? 'Job title not set' : '职位待填')}`}
                    </span>
                  }
                  description={
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 pe-22">
                      <span className="tabular-nums">
                        {editorDate(exp.startDate, isEnUi)} – {editorDate(exp.endDate, isEnUi)}
                        {exp.employmentType === 'internship' ? (isEnUi ? ' · Internship' : ' · 实习') : ''}
                      </span>
                      <Chip
                        color={
                          expHealth.bulletCount === 0 || expHealth.weakCount > 0 ? 'orange' : 'lime'
                        }
                        variant="caption"
                        className="py-0.5 tabular-nums"
                      >
                        {cardHealthLabel(expHealth, isEnUi)}
                      </Chip>
                    </span>
                  }
                >
                  <div id={`item-card-${exp.id}`} className="space-y-3 pt-1">
                    <div className="space-y-1.5">
                      <Label>{isEnUi ? 'Employment type' : '雇佣性质'}</Label>
                      <RadioGroup
                        aria-label={isEnUi ? 'Employment type' : '雇佣性质'}
                        orientation="horizontal"
                        value={exp.employmentType || 'full-time'}
                        onChange={(val) =>
                          patchExperience(expIdx, {
                            employmentType: val as ExperienceItem['employmentType'],
                          })
                        }
                        className="flex-row flex-wrap gap-3"
                      >
                        <Radio value="full-time" size="sm">
                          {isEnUi ? 'Full-time' : '全职'}
                        </Radio>
                        <Radio value="internship" size="sm">
                          {isEnUi ? 'Internship' : '实习'}
                        </Radio>
                        <Radio value="part-time" size="sm">
                          {isEnUi ? 'Part-time' : '兼职'}
                        </Radio>
                        <Radio value="freelance" size="sm">
                          {isEnUi ? 'Freelance' : '自由职业'}
                        </Radio>
                      </RadioGroup>
                    </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                  label={isEnUi ? 'Company or organization' : '公司 / 机构'}
                    size="small"
                    value={exp.company}
                    onChange={(val) => patchExperience(expIdx, { company: val })}
                  />
                  <Input
                  label={isEnUi ? 'Job title' : '职位'}
                    size="small"
                    value={exp.role}
                    onChange={(val) => patchExperience(expIdx, { role: val })}
                  />
                  <Input
                  label={isEnUi ? 'Department' : '部门'}
                    size="small"
                    value={exp.department || ''}
                    onChange={(val) => patchExperience(expIdx, { department: val })}
                    placeholder={isEnUi ? 'Optional, e.g. Infrastructure' : '选填，如：基础研发部'}
                  />
                  {isEnUi ? (
                    <Input
                      label="Location"
                      size="small"
                      value={exp.location || ''}
                      onChange={(location) => patchExperience(expIdx, { location })}
                    />
                  ) : (
                    <RegionCascaderField
                      label="地点"
                      value={exp.location || ''}
                      onChange={(city) => patchExperience(expIdx, { location: city })}
                    />
                  )}
                </div>

                <MonthRangeField
                  label={isEnUi ? 'Date range' : '起止年月'}
                  startDate={exp.startDate}
                  endDate={exp.endDate}
                  uiLanguage={effectiveUiLanguage}
                  onChange={(s, e) => patchExperience(expIdx, { startDate: s, endDate: e })}
                />

                <TreeSelectField
                  label={isEnUi ? 'Tech stack or keywords' : '技术栈 / 关键词'}
                  treeOptions={SKILL_CATEGORY_TREE}
                  values={exp.techStack}
                  quickSuggestions={audit.jdMatch.missingKeywords}
                  onChange={(nextStack) => patchExperience(expIdx, { techStack: nextStack })}
                />

                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center justify-between">
                    <Label>{isEnUi ? 'Core Bullets' : '核心要点'}</Label>
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiAddLine}
                      onClick={() =>
                        commitDocument(
                          (current) => ({
                            ...current,
                            updatedAt: new Date().toISOString(),
                            experience: current.experience.map((item) =>
                              item.id === exp.id
                                ? {
                                    ...item,
                                    bullets: [
                                      ...item.bullets,
                                      {
                                        id: createStableId('b'),
                                        text: '',
                                        methodologyTag: 'RAW',
                                      },
                                    ],
                                  }
                                : item
                            ),
                          }),
                          { coalesce: false }
                        )
                      }
                    >
                      {isEnUi ? 'Add Bullet' : '添加要点'}
                    </Button>
                  </div>

                  {exp.bullets.map((bullet, bIdx) => {
                    const localizedExp = localizedDoc.experience[expIdx] ?? exp;
                    const displayBullet = localizedExp.bullets[bIdx] ?? bullet;
                    return (
                      <BulletEditorRow
                        key={bullet.id}
                        docId={doc.id}
                        doc={doc}
                        bullet={displayBullet}
                        diagnostic={diagMap.get(bullet.id)}
                        contextTitle={
                          [localizedExp.company.trim(), localizedExp.role.trim()]
                            .filter(Boolean)
                            .join(' · ') || company
                        }
                        techStack={localizedExp.techStack}
                        targetRole={doc.targetRole}
                        targetJd={doc.targetJd}
                        targetProfile={profile}
                        missingJdKeywords={audit.jdMatch.missingKeywords}
                        recommendedFramework={audit.recommendedMethodology}
                        locale={doc.locale}
                        uiLanguage={effectiveUiLanguage}
                        byokConfig={byokConfig}
                        hasUsableByok={hasUsableByok}
                        verifiedFacts={doc.verifiedFacts}
                        factTargetRef={`experience:${exp.id}:${bullet.id}`}
                        onAppendVerifiedFact={handleAppendVerifiedFact}
                        onAdoptRewrite={(nextText, tag, verifiedFact) =>
                          handleAdoptExpRewrite(exp.id, bullet.id, nextText, tag, verifiedFact)
                        }
                        isHighlighted={highlightedBulletId === bullet.id}
                        onUpdateText={(nextText, tag) => {
                          commitDocument((current) =>
                            applyLocalizedBulletEdit(
                              current,
                              'experience',
                              exp.id,
                              bullet.id,
                              nextText,
                              tag
                            )
                          );
                        }}
                        onMoveUp={bIdx > 0 ? () => moveExpBullet(exp.id, bullet.id, -1) : undefined}
                        onMoveDown={
                          bIdx < exp.bullets.length - 1
                            ? () => moveExpBullet(exp.id, bullet.id, 1)
                            : undefined
                        }
                        onDelete={() => {
                          commitDocument(
                            (current) => ({
                              ...current,
                              updatedAt: new Date().toISOString(),
                              experience: current.experience.map((item) =>
                                item.id === exp.id
                                  ? {
                                      ...item,
                                      bullets: item.bullets.filter((b) => b.id !== bullet.id),
                                    }
                                  : item
                              ),
                            }),
                            { coalesce: false }
                          );
                        }}
                        onOpenByokModal={onOpenByokModal}
                      />
                    );
                  })}
                </div>
              </div>
            </AccordionItem>
            <div className="absolute end-11 top-3.5 z-10 flex shrink-0 items-center gap-0.5">
              <Button
                iconOnly
                variant="ghost"
                size="xs"
                leadingIcon={RiArrowUpLine}
                disabled={expIdx === 0}
                aria-label={isEnUi ? `Move experience up: ${company}` : `上移经历 ${company}`}
                title={isEnUi ? 'Move experience up' : '上移此段经历'}
                onClick={(e) => {
                  e.stopPropagation();
                  moveExperience(expIdx, -1);
                }}
                className="bg-transparent text-foreground-icon-secondary hover:bg-background-secondary-hover hover:text-text-primary"
              />
              <Button
                iconOnly
                variant="ghost"
                size="xs"
                leadingIcon={RiArrowDownLine}
                disabled={expIdx === doc.experience.length - 1}
                aria-label={isEnUi ? `Move experience down: ${company}` : `下移经历 ${company}`}
                title={isEnUi ? 'Move experience down' : '下移此段经历'}
                onClick={(e) => {
                  e.stopPropagation();
                  moveExperience(expIdx, 1);
                }}
                className="bg-transparent text-foreground-icon-secondary hover:bg-background-secondary-hover hover:text-text-primary"
              />
              <Button
                iconOnly
                variant="ghost"
                size="xs"
                leadingIcon={RiDeleteBinLine}
                aria-label={isEnUi ? `Delete experience: ${company}` : `删除经历 ${company}`}
                title={isEnUi ? 'Delete experience' : '删除此段经历'}
                onClick={(e) => {
                  e.stopPropagation();
                  const cleanRole = exp.role.trim();
                  setConfirmDelete({
                    id: exp.id,
                    title: cleanRole ? `${company} · ${cleanRole}` : company,
                  });
                }}
                className="bg-transparent text-foreground-icon-secondary hover:bg-status-rose-background hover:text-text-error-primary"
              />
            </div>
              </div>
            );
          })}
        </Accordion>

        <AlertDialog
          isOpen={Boolean(confirmDelete)}
          onOpenChange={(open) => {
            if (!open) setConfirmDelete(null);
          }}
          title={isEnUi ? 'Delete this experience?' : '确认删除这段工作经历？'}
          description={
            confirmDelete
              ? isEnUi
                ? `This will remove "${confirmDelete.title}" and all its bullets (undoable via Ctrl+Z).`
                : `将移除「${confirmDelete.title}」及其全部要点（可在顶栏使用 Ctrl+Z 撤销）。`
              : ''
          }
          confirmLabel={isEnUi ? 'Delete' : '确认删除'}
          cancelLabel={isEnUi ? 'Cancel' : '取消'}
          onConfirm={() => {
            if (confirmDelete) {
              const targetId = confirmDelete.id;
              commitDocument(
                (current) => ({
                  ...current,
                  updatedAt: new Date().toISOString(),
                  experience: current.experience.filter((e) => e.id !== targetId),
                }),
                { coalesce: false }
              );
              setConfirmDelete(null);
            }
          }}
        />
      </div>
    );
  }

  // Projects mode
  const addProject = () => {
    const useBlankDefaults = isEnUi || doc.locale === 'en-US';
    const created: ProjectItem = {
      id: createStableId('proj'),
      name: useBlankDefaults ? '' : '新核心项目',
      role: useBlankDefaults ? '' : '核心设计 / 负责人',
      projectType: profile.careerStage === 'career-gap' ? 'open-source' : 'work',
      link: '',
      startDate: '2025.01',
      endDate: '至今',
      summary: '',
      techStack: [],
      bullets: [
        {
          id: createStableId('pb'),
          text: useBlankDefaults
            ? ''
            : '针对核心业务瓶颈完成架构设计与落地，达成 [待补充指标: 关键效率提升 X%]。',
          methodologyTag: 'RAW',
        },
      ],
    };
      setExpandedIds((prev) => new Set([...prev, created.id]));
      commitDocument(
        (current) => ({
          ...current,
          updatedAt: new Date().toISOString(),
          projects: [created, ...current.projects],
        }),
        { coalesce: false }
      );
    };

  const patchProject = (
    projIdx: number,
    patch: Partial<ProjectItem>,
    options?: { coalesce?: boolean }
  ) => {
    commitDocument((current) => {
      const next = [...current.projects];
      if (!next[projIdx]) return current;
      next[projIdx] = { ...next[projIdx], ...patch };
      return { ...current, updatedAt: new Date().toISOString(), projects: next };
    }, options);
  };

  const moveProject = (projIdx: number, dir: -1 | 1) => {
    commitDocument(
      (current) => {
        const target = projIdx + dir;
        if (target < 0 || target >= current.projects.length) return current;
        const next = [...current.projects];
        [next[projIdx], next[target]] = [next[target], next[projIdx]];
        return { ...current, updatedAt: new Date().toISOString(), projects: next };
      },
      { coalesce: false }
    );
  };

  const moveProjBullet = (projId: string, bulletId: string, dir: -1 | 1) => {
    commitDocument(
      (current) => ({
        ...current,
        updatedAt: new Date().toISOString(),
        projects: current.projects.map((item) => {
          if (item.id !== projId) return item;
          const bIdx = item.bullets.findIndex((b) => b.id === bulletId);
          const target = bIdx + dir;
          if (bIdx < 0 || target < 0 || target >= item.bullets.length) return item;
          const bullets = [...item.bullets];
          [bullets[bIdx], bullets[target]] = [bullets[target], bullets[bIdx]];
          return { ...item, bullets };
        }),
      }),
      { coalesce: false }
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-caption-1-medium text-text-tertiary">
          {isEnUi ? `${doc.projects.length} projects` : `共 ${doc.projects.length} 个项目`}
        </span>
        <Button variant="secondary" size="xs" leadingIcon={RiAddLine} onClick={addProject}>
          {isEnUi ? 'Add Project' : '新增项目'}
        </Button>
      </div>

      <Accordion
        variant="separated"
        allowsMultipleExpanded
        expandedKeys={expandedIds}
        onExpandedChange={setExpandedIds}
      >
        {doc.projects.map((proj, projIdx) => {
          const dragProps = projDrag.getItemDragProps(projIdx);
          const isDragging = projDrag.dragIndex === projIdx;
          const isDragOver =
            projDrag.overIndex === projIdx &&
            projDrag.dragIndex !== null &&
            projDrag.dragIndex !== projIdx;
          const projHealth = summarizeCardHealth(proj.bullets, diagMap);
          const projectName = proj.name.trim() || (isEnUi ? 'Unnamed project' : '未命名项目');

          return (
            <div
              key={proj.id}
              onDragOver={dragProps.onDragOver}
              onDragEnter={dragProps.onDragEnter}
              onDrop={dragProps.onDrop}
              onDragEnd={dragProps.onDragEnd}
              className={cx(
                'relative rounded-2xl transition-shadow',
                isDragging && 'opacity-60',
                isDragOver && 'ring-2 ring-accent-500/40'
              )}
            >
              <AccordionItem
                id={proj.id}
                leadingControl={
                  <Button
                    iconOnly
                    variant="ghost"
                    size="xs"
                    leadingIcon={RiDraggable}
                    draggable={dragProps.draggable}
                    aria-label={isEnUi ? `Reorder project ${projectName} (Alt+Up/Down)` : `拖动排序项目 ${projectName}（支持 Alt+上下键）`}
                    title={reorderTitle}
                    onDragStart={dragProps.onDragStart}
                    onDragEnd={dragProps.onDragEnd}
                    onKeyDown={dragProps.onKeyDown}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="size-7 cursor-grab rounded-lg bg-transparent text-foreground-icon-tertiary hover:bg-background-secondary-hover hover:text-foreground-icon-primary active:cursor-grabbing"
                  />
                }
                title={
                  <span className="block truncate pe-22">
                    {`${projectName} · ${proj.role || (isEnUi ? 'Role not set' : '角色待填')}`}
                  </span>
                }
                description={
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 pe-22">
                    <span className="tabular-nums">
                      {editorDate(proj.startDate, isEnUi)} – {editorDate(proj.endDate, isEnUi)}
                    </span>
                    <Chip
                      color={
                        projHealth.bulletCount === 0 || projHealth.weakCount > 0 ? 'orange' : 'lime'
                      }
                      variant="caption"
                      className="py-0.5 tabular-nums"
                    >
                      {cardHealthLabel(projHealth, isEnUi)}
                    </Chip>
                  </span>
                }
              >
                <div id={`item-card-${proj.id}`} className="space-y-3 pt-1">
                  <div className="space-y-1.5">
                    <Label>{isEnUi ? 'Project type' : '项目性质'}</Label>
                    <RadioGroup
                      aria-label={isEnUi ? 'Project type' : '项目性质'}
                      orientation="horizontal"
                      value={proj.projectType || 'work'}
                      onChange={(val) =>
                        patchProject(projIdx, {
                          projectType: val as ProjectItem['projectType'],
                        })
                      }
                      className="flex-row flex-wrap gap-3"
                    >
                      <Radio value="work" size="sm">
                        {isEnUi ? 'Work project' : '企业核心项目'}
                      </Radio>
                      <Radio value="open-source" size="sm">
                        {isEnUi ? 'Open source' : '开源项目'}
                      </Radio>
                      <Radio value="academic" size="sm">
                        {isEnUi ? 'Research or coursework' : '科研 / 课程'}
                      </Radio>
                      <Radio value="personal" size="sm">
                        {isEnUi ? 'Personal project' : '独立作品'}
                      </Radio>
                    </RadioGroup>
                  </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label={isEnUi ? 'Project name' : '项目名称'}
                  size="small"
                  value={proj.name}
                  onChange={(val) => patchProject(projIdx, { name: val })}
                />
                <Input
                  label={isEnUi ? 'Role' : '角色'}
                  size="small"
                  value={proj.role}
                  onChange={(val) => patchProject(projIdx, { role: val })}
                />
                <Input
                  label={isEnUi ? 'Project link' : '项目链接'}
                  size="small"
                  type="url"
                  value={proj.link || ''}
                  onChange={(val) => patchProject(projIdx, { link: val })}
                  placeholder="https://github.com/…"
                />
                <Input
                  label={isEnUi ? 'One-line summary' : '一句话简介'}
                  size="small"
                  value={proj.summary || ''}
                  onChange={(val) => patchProject(projIdx, { summary: val })}
                />
              </div>

              <MonthRangeField
                label={isEnUi ? 'Date range' : '起止年月'}
                startDate={proj.startDate}
                endDate={proj.endDate}
                uiLanguage={effectiveUiLanguage}
                onChange={(s, e) => patchProject(projIdx, { startDate: s, endDate: e })}
              />

              <TreeSelectField
                label={isEnUi ? 'Tech stack or skills' : '技术栈 / 能力词'}
                treeOptions={SKILL_CATEGORY_TREE}
                values={proj.techStack}
                quickSuggestions={audit.jdMatch.missingKeywords}
                onChange={(nextStack) => patchProject(projIdx, { techStack: nextStack })}
              />

              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between">
                  <Label>{isEnUi ? 'Core Bullets' : '核心要点'}</Label>
                  <Button
                    variant="secondary"
                    size="xs"
                    leadingIcon={RiAddLine}
                    onClick={() =>
                      commitDocument(
                        (current) => ({
                          ...current,
                          updatedAt: new Date().toISOString(),
                          projects: current.projects.map((item) =>
                            item.id === proj.id
                              ? {
                                  ...item,
                                  bullets: [
                                    ...item.bullets,
                                    {
                                      id: createStableId('pb'),
                                      text: '',
                                      methodologyTag: 'RAW',
                                    },
                                  ],
                                }
                              : item
                          ),
                        }),
                        { coalesce: false }
                      )
                    }
                  >
                    {isEnUi ? 'Add Bullet' : '添加要点'}
                  </Button>
                </div>

                {proj.bullets.map((bullet, bIdx) => {
                  const localizedProj = localizedDoc.projects[projIdx] ?? proj;
                  const displayBullet = localizedProj.bullets[bIdx] ?? bullet;
                  return (
                    <BulletEditorRow
                      key={bullet.id}
                      docId={doc.id}
                      doc={doc}
                      bullet={displayBullet}
                      diagnostic={diagMap.get(bullet.id)}
                      contextTitle={localizedProj.name.trim() || projectName}
                      techStack={localizedProj.techStack}
                      targetRole={doc.targetRole}
                      targetJd={doc.targetJd}
                      targetProfile={profile}
                      missingJdKeywords={audit.jdMatch.missingKeywords}
                      recommendedFramework={audit.recommendedMethodology}
                      locale={doc.locale}
                      uiLanguage={effectiveUiLanguage}
                      byokConfig={byokConfig}
                      hasUsableByok={hasUsableByok}
                      verifiedFacts={doc.verifiedFacts}
                      factTargetRef={`projects:${proj.id}:${bullet.id}`}
                      onAppendVerifiedFact={handleAppendVerifiedFact}
                      onAdoptRewrite={(nextText, tag, verifiedFact) =>
                        handleAdoptProjRewrite(proj.id, bullet.id, nextText, tag, verifiedFact)
                      }
                      isHighlighted={highlightedBulletId === bullet.id}
                      onUpdateText={(nextText, tag) => {
                        commitDocument((current) =>
                          applyLocalizedBulletEdit(
                            current,
                            'projects',
                            proj.id,
                            bullet.id,
                            nextText,
                            tag
                          )
                        );
                      }}
                      onMoveUp={bIdx > 0 ? () => moveProjBullet(proj.id, bullet.id, -1) : undefined}
                      onMoveDown={
                        bIdx < proj.bullets.length - 1
                          ? () => moveProjBullet(proj.id, bullet.id, 1)
                          : undefined
                      }
                      onDelete={() => {
                        commitDocument(
                          (current) => ({
                            ...current,
                            updatedAt: new Date().toISOString(),
                            projects: current.projects.map((item) =>
                              item.id === proj.id
                                ? {
                                    ...item,
                                    bullets: item.bullets.filter((b) => b.id !== bullet.id),
                                  }
                                : item
                            ),
                          }),
                          { coalesce: false }
                        );
                      }}
                      onOpenByokModal={onOpenByokModal}
                    />
                  );
                })}
              </div>
            </div>
          </AccordionItem>
          <div className="absolute end-11 top-3.5 z-10 flex shrink-0 items-center gap-0.5">
            <Button
              iconOnly
              variant="ghost"
              size="xs"
              leadingIcon={RiArrowUpLine}
              disabled={projIdx === 0}
              aria-label={isEnUi ? `Move project up: ${projectName}` : `上移项目 ${projectName}`}
              title={isEnUi ? 'Move project up' : '上移此项目'}
              onClick={(e) => {
                e.stopPropagation();
                moveProject(projIdx, -1);
              }}
              className="bg-transparent text-foreground-icon-secondary hover:bg-background-secondary-hover hover:text-text-primary"
            />
            <Button
              iconOnly
              variant="ghost"
              size="xs"
              leadingIcon={RiArrowDownLine}
              disabled={projIdx === doc.projects.length - 1}
              aria-label={isEnUi ? `Move project down: ${projectName}` : `下移项目 ${projectName}`}
              title={isEnUi ? 'Move project down' : '下移此项目'}
              onClick={(e) => {
                e.stopPropagation();
                moveProject(projIdx, 1);
              }}
              className="bg-transparent text-foreground-icon-secondary hover:bg-background-secondary-hover hover:text-text-primary"
            />
            <Button
              iconOnly
              variant="ghost"
              size="xs"
              leadingIcon={RiDeleteBinLine}
              aria-label={isEnUi ? `Delete project: ${projectName}` : `删除项目 ${projectName}`}
              title={isEnUi ? 'Delete project' : '删除此项目'}
              onClick={(e) => {
                e.stopPropagation();
                const cleanRole = proj.role.trim();
                setConfirmDelete({
                  id: proj.id,
                  title: cleanRole ? `${projectName} · ${cleanRole}` : projectName,
                });
              }}
              className="bg-transparent text-foreground-icon-secondary hover:bg-status-rose-background hover:text-text-error-primary"
            />
          </div>
            </div>
          );
        })}
      </Accordion>

      <AlertDialog
        isOpen={Boolean(confirmDelete)}
        onOpenChange={(open) => {
          if (!open) setConfirmDelete(null);
        }}
        title={isEnUi ? 'Delete this project?' : '确认删除该项目经历？'}
        description={
          confirmDelete
            ? isEnUi
              ? `This will remove "${confirmDelete.title}" and all its bullets (undoable via Ctrl+Z).`
              : `将移除「${confirmDelete.title}」及其全部要点（可在顶栏使用 Ctrl+Z 撤销）。`
            : ''
        }
        confirmLabel={isEnUi ? 'Delete' : '确认删除'}
        cancelLabel={isEnUi ? 'Cancel' : '取消'}
        onConfirm={() => {
          if (confirmDelete) {
            const targetId = confirmDelete.id;
            commitDocument(
              (current) => ({
                ...current,
                updatedAt: new Date().toISOString(),
                projects: current.projects.filter((p) => p.id !== targetId),
              }),
              { coalesce: false }
            );
            setConfirmDelete(null);
          }
        }}
      />
    </div>
  );
};
