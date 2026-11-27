import React, { useCallback, useEffect, useRef, useState } from 'react';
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
} from '@/core/resumeSchema';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import type { ByokConfig } from '@/byok/byokClient';
import type { BulletDiagnosticItem, ResumeAuditReport } from '@/methodology/resumeAuditEngine';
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
          const nowIso = new Date().toISOString();
          const updated: ResumeDocument = {
            ...current,
            updatedAt: nowIso,
            experience: current.experience.map((item) =>
              item.id === expId
                ? {
                    ...item,
                    bullets: item.bullets.map((b) =>
                      b.id === bulletId
                        ? { ...b, text: nextText, methodologyTag: tag ?? b.methodologyTag }
                        : b
                    ),
                  }
                : item
            ),
          };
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
          const nowIso = new Date().toISOString();
          const updated: ResumeDocument = {
            ...current,
            updatedAt: nowIso,
            projects: current.projects.map((item) =>
              item.id === projId
                ? {
                    ...item,
                    bullets: item.bullets.map((b) =>
                      b.id === bulletId
                        ? { ...b, text: nextText, methodologyTag: tag ?? b.methodologyTag }
                        : b
                    ),
                  }
                : item
            ),
          };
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
      const created: ExperienceItem = {
        id: createStableId('exp'),
        company: '新公司名称',
        role: '岗位名称',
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
            text: '主导核心模块改造，通过具体技术方案与流程优化，实现 [待补充指标: 性能提升 X%]。',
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
                      aria-label={`拖动排序经历 ${exp.company || '未命名公司'}（支持 Alt+上下键）`}
                      title="拖动调整顺序（聚焦后支持 Alt+↑/↓ 键盘排序）"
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
                      {`${exp.company || '未命名公司'} · ${exp.role || '职位待填'}`}
                    </span>
                  }
                  description={
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 pe-22">
                      <span className="tabular-nums">
                        {exp.startDate || '?'} – {exp.endDate || '?'}
                        {exp.employmentType === 'internship' ? ' · 实习' : ''}
                      </span>
                      <Chip
                        color={
                          expHealth.bulletCount === 0 || expHealth.weakCount > 0 ? 'orange' : 'lime'
                        }
                        variant="caption"
                        className="py-0.5 tabular-nums"
                      >
                        {expHealth.bulletCount === 0
                          ? '待补充要点'
                          : expHealth.weakCount > 0
                            ? `${expHealth.bulletCount} 条要点 · ${expHealth.weakCount} 处待强化`
                            : `${expHealth.bulletCount} 条要点 · 表现扎实`}
                      </Chip>
                    </span>
                  }
                >
                  <div id={`item-card-${exp.id}`} className="space-y-3 pt-1">
                    <div className="space-y-1.5">
                      <Label>雇佣性质</Label>
                      <RadioGroup
                        aria-label="雇佣性质"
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
                          全职
                        </Radio>
                        <Radio value="internship" size="sm">
                          实习
                        </Radio>
                        <Radio value="part-time" size="sm">
                          兼职
                        </Radio>
                        <Radio value="freelance" size="sm">
                          自由职业
                        </Radio>
                      </RadioGroup>
                    </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    label="公司 / 机构"
                    size="small"
                    value={exp.company}
                    onChange={(val) => patchExperience(expIdx, { company: val })}
                  />
                  <Input
                    label="职位"
                    size="small"
                    value={exp.role}
                    onChange={(val) => patchExperience(expIdx, { role: val })}
                  />
                  <Input
                    label="部门"
                    size="small"
                    value={exp.department || ''}
                    onChange={(val) => patchExperience(expIdx, { department: val })}
                    placeholder="选填，如：基础研发部"
                  />
                  <RegionCascaderField
                    label="地点"
                    value={exp.location || ''}
                    onChange={(city) => patchExperience(expIdx, { location: city })}
                  />
                </div>

                <MonthRangeField
                  label="起止年月"
                  startDate={exp.startDate}
                  endDate={exp.endDate}
                  presentLabel="至今"
                  onChange={(s, e) => patchExperience(expIdx, { startDate: s, endDate: e })}
                />

                <TreeSelectField
                  label="技术栈 / 关键词"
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

                  {exp.bullets.map((bullet, bIdx) => (
                    <BulletEditorRow
                      key={bullet.id}
                      bullet={bullet}
                      diagnostic={diagMap.get(bullet.id)}
                      contextTitle={`${exp.company} · ${exp.role}`}
                      techStack={exp.techStack}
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
                        commitDocument((current) => ({
                          ...current,
                          updatedAt: new Date().toISOString(),
                          experience: current.experience.map((item) =>
                            item.id === exp.id
                              ? {
                                  ...item,
                                  bullets: item.bullets.map((b) =>
                                    b.id === bullet.id
                                      ? {
                                          ...b,
                                          text: nextText,
                                          methodologyTag: tag ?? b.methodologyTag,
                                        }
                                      : b
                                  ),
                                }
                              : item
                          ),
                        }));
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
                  ))}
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
                aria-label={`上移经历 ${exp.company}`}
                title="上移此段经历"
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
                aria-label={`下移经历 ${exp.company}`}
                title="下移此段经历"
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
                aria-label={`删除经历 ${exp.company}`}
                title="删除此段经历"
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmDelete({ id: exp.id, title: `${exp.company} · ${exp.role}` });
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
    const created: ProjectItem = {
      id: createStableId('proj'),
      name: '新核心项目',
      role: '核心设计 / 负责人',
      projectType: profile.careerStage === 'career-gap' ? 'open-source' : 'work',
      link: '',
      startDate: '2025.01',
      endDate: '至今',
      summary: '',
      techStack: [],
      bullets: [
        {
          id: createStableId('pb'),
          text: '针对核心业务瓶颈完成架构设计与落地，达成 [待补充指标: 关键效率提升 X%]。',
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
                    aria-label={`拖动排序项目 ${proj.name || '未命名项目'}（支持 Alt+上下键）`}
                    title="拖动调整顺序（聚焦后支持 Alt+↑/↓ 键盘排序）"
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
                    {`${proj.name || '未命名项目'} · ${proj.role || '角色待填'}`}
                  </span>
                }
                description={
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 pe-22">
                    <span className="tabular-nums">
                      {proj.startDate || '?'} – {proj.endDate || '?'}
                    </span>
                    <Chip
                      color={
                        projHealth.bulletCount === 0 || projHealth.weakCount > 0 ? 'orange' : 'lime'
                      }
                      variant="caption"
                      className="py-0.5 tabular-nums"
                    >
                      {projHealth.bulletCount === 0
                        ? '待补充要点'
                        : projHealth.weakCount > 0
                          ? `${projHealth.bulletCount} 条要点 · ${projHealth.weakCount} 处待强化`
                          : `${projHealth.bulletCount} 条要点 · 表现扎实`}
                    </Chip>
                  </span>
                }
              >
                <div id={`item-card-${proj.id}`} className="space-y-3 pt-1">
                  <div className="space-y-1.5">
                    <Label>项目性质</Label>
                    <RadioGroup
                      aria-label="项目性质"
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
                        企业核心项目
                      </Radio>
                      <Radio value="open-source" size="sm">
                        开源项目
                      </Radio>
                      <Radio value="academic" size="sm">
                        科研 / 课程
                      </Radio>
                      <Radio value="personal" size="sm">
                        独立作品
                      </Radio>
                    </RadioGroup>
                  </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label="项目名称"
                  size="small"
                  value={proj.name}
                  onChange={(val) => patchProject(projIdx, { name: val })}
                />
                <Input
                  label="角色"
                  size="small"
                  value={proj.role}
                  onChange={(val) => patchProject(projIdx, { role: val })}
                />
                <Input
                  label="项目链接"
                  size="small"
                  type="url"
                  value={proj.link || ''}
                  onChange={(val) => patchProject(projIdx, { link: val })}
                  placeholder="https://github.com/..."
                />
                <Input
                  label="一句话简介"
                  size="small"
                  value={proj.summary || ''}
                  onChange={(val) => patchProject(projIdx, { summary: val })}
                />
              </div>

              <MonthRangeField
                label="起止年月"
                startDate={proj.startDate}
                endDate={proj.endDate}
                presentLabel="至今"
                onChange={(s, e) => patchProject(projIdx, { startDate: s, endDate: e })}
              />

              <TreeSelectField
                label="技术栈 / 能力词"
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

                {proj.bullets.map((bullet, bIdx) => (
                  <BulletEditorRow
                    key={bullet.id}
                    bullet={bullet}
                    diagnostic={diagMap.get(bullet.id)}
                    contextTitle={proj.name}
                    techStack={proj.techStack}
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
                      commitDocument((current) => ({
                        ...current,
                        updatedAt: new Date().toISOString(),
                        projects: current.projects.map((item) =>
                          item.id === proj.id
                            ? {
                                ...item,
                                bullets: item.bullets.map((b) =>
                                  b.id === bullet.id
                                    ? {
                                        ...b,
                                        text: nextText,
                                        methodologyTag: tag ?? b.methodologyTag,
                                      }
                                    : b
                                ),
                              }
                            : item
                        ),
                      }));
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
                ))}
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
              aria-label={`上移项目 ${proj.name}`}
              title="上移此项目"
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
              aria-label={`下移项目 ${proj.name}`}
              title="下移此项目"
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
              aria-label={`删除项目 ${proj.name}`}
              title="删除此项目"
              onClick={(e) => {
                e.stopPropagation();
                setConfirmDelete({ id: proj.id, title: proj.name });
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
