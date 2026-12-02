import React, { useState } from 'react';
import { RiAddLine, RiDeleteBinLine } from '@remixicon/react';
import {
  CustomSection,
  EducationItem,
  ResumeDocument,
  SkillGroup,
  createStableId,
} from '@/core/resumeSchema';
import { pruneTranslationOrphans } from '@/core/bilingualTranslator';
import {
  COMMON_CERTIFICATIONS,
  DEGREE_OPTIONS,
  SKILL_CATEGORY_TREE,
} from '@/methodology/careerProfiles';
import type { ResumeAuditReport } from '@/methodology/resumeAuditEngine';
import { Input } from '@/components/base/input/input';
import { ComboBox, ComboBoxItem } from '@/components/base/combobox/combobox';
import { Select, SelectItem } from '@/components/base/select/select';
import { NumberField } from '@/components/base/number-field/number-field';
import { Textarea } from '@/components/base/textarea/textarea';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Tag, TagGroup } from '@/components/base/tag-group/tag-group';
import { Label } from '@/components/base/input/label';
import { RegionCascaderField } from '@/components/form/RegionCascaderField';
import { MonthRangeField } from '@/components/form/MonthRangeField';
import { TreeSelectField } from '@/components/form/TreeSelectField';
import { TagInputField } from '@/components/form/TagInputField';

interface SkillsEducationSectionProps {
  mode: 'skills' | 'education';
  doc: ResumeDocument;
  audit: ResumeAuditReport;
  onChangeDocument: (next: ResumeDocument) => void;
}

export const PRESET_SKILL_CATEGORIES = [
  '核心编程语言与框架',
  '前端与跨端工程',
  '后端与分布式架构',
  '架构与性能调优',
  'AI 与大模型应用工程',
  '算法与机器学习',
  '数据工程与 BI 分析',
  '云原生、DevOps 与安全',
  '云原生与数据库',
  '测试开发与质量保障',
  '产品与商业化方法论',
  '用户增长与运营投放',
  '设计工具与体验系统',
  '视觉品牌与 3D 动效',
  '金融建模与商业分析',
  '财务审计与合规法务',
  '嵌入式、硬件与机器人',
  '科研方法与生物医药',
  '团队管理与项目交付',
  '专业资质与办公工具',
];

function parseGpaScore(gpaStr: string): number {
  if (!gpaStr.trim()) return Number.NaN;
  const m = gpaStr.match(/(\d+(?:\.\d{1,2})?)/);
  return m ? Number(m[1]) : Number.NaN;
}

function parseGpaScale(gpaStr: string): string {
  if (/\/\s*5(?:\.0)?/.test(gpaStr)) return '5.0';
  if (/\/\s*100/.test(gpaStr)) return '100';
  return '4.0';
}

function extractGpaRankNote(gpaStr: string): string {
  const m = gpaStr.match(/[（(]([^）)]+)[）)]/);
  return m ? m[1].trim() : '';
}

function formatGpaWithRank(scoreNum: number, scale: string, rankNote: string): string {
  const formatted = scale === '100' ? scoreNum.toFixed(1) : scoreNum.toFixed(2);
  const cleanRank = rankNote.trim();
  return cleanRank ? `${formatted} / ${scale}（${cleanRank}）` : `${formatted} / ${scale}`;
}

// The shared pickers identify tags by value. Give repeated imported tags their own index-based remove controls.
function editableTags(
  values: string[], label: string, onChange: (next: string[], removed: ReadonlySet<number>) => void,
  color: 'gray' | 'blue' = 'gray',
) {
  const firstIndices = new Map<string, number>();
  const duplicates: Array<{ id: number; name: string }> = [];
  values.forEach((name, id) => {
    if (firstIndices.has(name)) duplicates.push({ id, name });
    else firstIndices.set(name, id);
  });
  return {
    values: duplicates.length ? [...firstIndices.keys()] : values,
    onChange(next: string[]) {
      const kept = new Set(next);
      const removed = new Set<number>();
      for (const [name, index] of firstIndices) if (!kept.has(name)) removed.add(index);
      onChange(duplicates.length ? [
        ...values.filter((_, index) => !removed.has(index)), ...next.filter((name) => !firstIndices.has(name)),
      ] : next, removed);
    },
    duplicates: duplicates.length ? (
      <TagGroup aria-label={label} size="small" items={duplicates} onRemove={(keys) => {
        const removed = new Set(Array.from(keys, Number));
        onChange(values.filter((_, index) => !removed.has(index)), removed);
      }}>
        {(item) => <Tag id={item.id} color={color}>{item.name}</Tag>}
      </TagGroup>
    ) : null,
  };
}

function removeTranslatedSlots(translated: string[], previousLength: number, removed: ReadonlySet<number>): string[] {
  return translated.filter((_, index) => index < previousLength && !removed.has(index));
}

function withoutBlockMeta(en: NonNullable<ResumeDocument['enTranslation']>, blockId: string) {
  if (!en.blockMeta || !Object.hasOwn(en.blockMeta, blockId)) return en;
  const blockMeta = { ...en.blockMeta };
  delete blockMeta[blockId];
  return { ...en, blockMeta };
}

function pickTargetSkillGroupIndex(groups: SkillGroup[], keyword: string): number {
  if (groups.length <= 1) return 0;
  const kwLower = keyword.trim().toLowerCase();
  for (const domain of SKILL_CATEGORY_TREE) {
    const inDomain = (domain.children ?? []).some((sub) =>
      (sub.children ?? []).some((leaf) => leaf.label.toLowerCase() === kwLower)
    );
    if (inDomain) {
      const domainTokens = domain.label
        .toLowerCase()
        .split(/[\s/、·（）()]+/)
        .filter((tok) => tok.length >= 2);
      const matchedIdx = groups.findIndex((group) => {
        const cat = group.category.toLowerCase();
        return domainTokens.some((tok) => cat.includes(tok));
      });
      if (matchedIdx >= 0) return matchedIdx;
    }
  }
  return 0;
}

export const SkillsEducationSection: React.FC<SkillsEducationSectionProps> = ({
  mode,
  doc,
  audit,
  onChangeDocument,
}) => {
  const [gpaScaleByEdu, setGpaScaleByEdu] = useState<Record<string, string>>({});
  if (mode === 'skills') {
    const patchSkillGroup = (idx: number, patch: Partial<SkillGroup>, removed?: ReadonlySet<number>) => {
      const group = doc.skills[idx];
      const next = [...doc.skills];
      next[idx] = { ...group, ...patch };
      let en = doc.enTranslation;
      if (en && removed?.size) {
        en = withoutBlockMeta(en, `skill:${group.id}`);
        const translated = en.skills?.[group.id];
        if (translated?.items) en = { ...en, skills: { ...en.skills, [group.id]: {
          ...translated, items: removeTranslatedSlots(translated.items, group.items.length, removed),
        } } };
      }
      onChangeDocument({ ...doc, updatedAt: new Date().toISOString(), skills: next, enTranslation: en });
    };

    const addSkillGroup = () => {
      onChangeDocument({
        ...doc,
        updatedAt: new Date().toISOString(),
        skills: [
          ...doc.skills,
          { id: createStableId('sk'), category: '新增技能分组', items: [] },
        ],
      });
    };

    const existingSkillsSet = new Set(
      doc.skills.flatMap((group) => group.items.map((item) => item.trim().toLowerCase()))
    );
    const globalMissingJdKeywords = audit.jdMatch.missingKeywords.filter(
      (kw) => !existingSkillsSet.has(kw.trim().toLowerCase())
    );

    const adoptGlobalMissingKeyword = (keyword: string) => {
      const trimmed = keyword.trim();
      if (!trimmed) return;
      if (doc.skills.length === 0) {
        onChangeDocument({
          ...doc,
          updatedAt: new Date().toISOString(),
          skills: [{ id: createStableId('sk'), category: '核心专业技能', items: [trimmed] }],
        });
        return;
      }
      const targetIdx = pickTargetSkillGroupIndex(doc.skills, trimmed);
      const targetGroup = doc.skills[targetIdx];
      if (targetGroup.items.some((item) => item.trim().toLowerCase() === trimmed.toLowerCase())) {
        return;
      }
      patchSkillGroup(targetIdx, { items: [...targetGroup.items, trimmed] });
    };

    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-caption-1-medium text-text-tertiary">
            共 {doc.skills.length} 组技能
          </span>
          <Button variant="secondary" size="xs" leadingIcon={RiAddLine} onClick={addSkillGroup}>
            新增分组
          </Button>
        </div>

        {globalMissingJdKeywords.length > 0 ? (
          <div
            data-testid="global-missing-jd-keywords-bar"
            className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-separator-border bg-background-secondary-default/80 px-3 py-2.5"
          >
            <span className="text-caption-1-semibold text-text-secondary">
              缺失 JD 词快捷采纳：
            </span>
            {globalMissingJdKeywords.slice(0, 8).map((kw) => (
              <Button
                key={kw}
                variant="secondary"
                size="xs"
                leadingIcon={RiAddLine}
                onClick={() => adoptGlobalMissingKeyword(kw)}
              >
                {kw}
              </Button>
            ))}
          </div>
        ) : null}

        {doc.skills.map((group, idx) => {
          const tags = editableTags(group.items, '重复技能条目', (items, removed) => patchSkillGroup(idx, { items }, removed), 'blue');
          return <div
            key={group.id}
            className="space-y-3 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5"
          >
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <ComboBox
                  label={`技能分组 #${idx + 1} 名称`}
                  size="small"
                  allowsCustomValue
                  inputValue={group.category}
                  onInputChange={(val) => patchSkillGroup(idx, { category: val })}
                  onSelectionChange={(k) => {
                    if (k != null) patchSkillGroup(idx, { category: String(k) });
                  }}
                  placeholder="选择或输入分组名称"
                >
                  {PRESET_SKILL_CATEGORIES.map((cat) => (
                    <ComboBoxItem key={cat} id={cat} textValue={cat}>
                      {cat}
                    </ComboBoxItem>
                  ))}
                </ComboBox>
              </div>
              <IconButton
                size="small"
                icon={RiDeleteBinLine}
                aria-label={`删除技能分组 ${group.category}`}
                onClick={() =>
                  onChangeDocument(pruneTranslationOrphans({
                    ...doc,
                    updatedAt: new Date().toISOString(),
                    skills: doc.skills.filter((s) => s.id !== group.id),
                  }))
                }
                className="text-text-error-primary"
              />
            </div>

            <TreeSelectField
              label="技能词清单"
              treeOptions={SKILL_CATEGORY_TREE}
              values={tags.values}
              preferredRoleCategory={doc.targetProfile.roleCategory}
              onChange={tags.onChange}
            />
            {tags.duplicates}
          </div>;
        })}
      </div>
    );
  }

  // Education & Certifications & Imported Custom Notes
  const patchEdu = (idx: number, patch: Partial<EducationItem>) => {
    const next = [...doc.education];
    next[idx] = { ...next[idx], ...patch };
    onChangeDocument({ ...doc, updatedAt: new Date().toISOString(), education: next });
  };

  const addEdu = () => {
    onChangeDocument({
      ...doc,
      updatedAt: new Date().toISOString(),
      education: [
        ...doc.education,
        {
          id: createStableId('edu'),
          school: '',
          degree: '本科 · 工学学士',
          major: '',
          location: '',
          startDate: '2020.09',
          endDate: '2024.06',
          gpa: '',
          honors: '',
        },
      ],
    });
  };

  const certTags = editableTags(doc.certifications, '重复证书条目', (certifications, removed) => {
    let en = doc.enTranslation;
    if (en && removed.size) {
      en = withoutBlockMeta(en, 'certifications');
      if (en.certifications) en = { ...en, certifications: removeTranslatedSlots(en.certifications, doc.certifications.length, removed) };
    }
    onChangeDocument(pruneTranslationOrphans({ ...doc, updatedAt: new Date().toISOString(), certifications, enTranslation: en }));
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-caption-1-medium text-text-tertiary">
          共 {doc.education.length} 段教育
        </span>
        <Button variant="secondary" size="xs" leadingIcon={RiAddLine} onClick={addEdu}>
          新增教育
        </Button>
      </div>

      {doc.education.map((edu, idx) => {
        const scale = edu.gpa.trim()
          ? parseGpaScale(edu.gpa)
          : gpaScaleByEdu[edu.id] || '4.0';
        const scoreVal = parseGpaScore(edu.gpa || '');
        const rankNote = extractGpaRankNote(edu.gpa || '');
        return (
          <div
            key={edu.id}
            className="space-y-3 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-body-2-medium text-text-primary">
                教育 #{idx + 1} · {edu.school || '待填写院校'}
              </span>
              <IconButton
                size="small"
                icon={RiDeleteBinLine}
                aria-label={`删除教育 ${edu.school}`}
                className="text-text-error-primary"
                onClick={() =>
                  onChangeDocument(pruneTranslationOrphans({
                    ...doc,
                    updatedAt: new Date().toISOString(),
                    education: doc.education.filter((e) => e.id !== edu.id),
                  }))
                }
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="毕业院校"
                size="small"
                isRequired
                value={edu.school}
                onChange={(val) => patchEdu(idx, { school: val })}
                placeholder="例如：北京邮电大学"
              />
              <Input
                label="专业名称"
                size="small"
                value={edu.major}
                onChange={(val) => patchEdu(idx, { major: val })}
                placeholder="例如：计算机科学与技术"
              />
              <Select
                label="学历学位"
                size="sm"
                triggerClassName="h-8"
                selectedKey={
                  DEGREE_OPTIONS.some((o) => o.value === edu.degree) ? edu.degree : null
                }
                placeholder={edu.degree || '选择学历学位'}
                onSelectionChange={(k) => patchEdu(idx, { degree: String(k) })}
              >
                {DEGREE_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} id={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </Select>
              <RegionCascaderField
                label="学校所在地区"
                value={edu.location || ''}
                onChange={(city) => patchEdu(idx, { location: city })}
              />
            </div>

            <MonthRangeField
              label="就读年月"
              startDate={edu.startDate}
              endDate={edu.endDate}
              presentLabel="在读"
              onChange={(s, e) => patchEdu(idx, { startDate: s, endDate: e })}
            />

      <div className="space-y-2.5">
        <div className="space-y-1">
          <Label>GPA / 成绩</Label>
          <div className="grid grid-cols-[minmax(0,1fr)_104px] gap-2">
            <NumberField
              aria-label="GPA 数值"
              size="small"
              placeholder="如 3.85"
              minValue={0}
              maxValue={scale === '100' ? 100 : Number(scale)}
              step={scale === '100' ? 0.5 : 0.05}
              value={scoreVal}
              onChange={(num) => {
                if (Number.isNaN(num)) {
                  patchEdu(idx, { gpa: '' });
                } else {
                  patchEdu(idx, { gpa: formatGpaWithRank(num, scale, rankNote) });
                }
              }}
            />
            <Select
              aria-label="GPA 满分制"
              size="sm"
              triggerClassName="h-8"
              selectedKey={scale}
              onSelectionChange={(k) => {
                const nextScale = String(k);
                setGpaScaleByEdu((prev) => ({ ...prev, [edu.id]: nextScale }));
                if (!Number.isNaN(scoreVal)) {
                  const clamped = Math.min(Number(nextScale), scoreVal);
                  patchEdu(idx, { gpa: formatGpaWithRank(clamped, nextScale, rankNote) });
                }
              }}
            >
              <SelectItem id="4.0">4.0 制</SelectItem>
              <SelectItem id="5.0">5.0 制</SelectItem>
              <SelectItem id="100">百分制</SelectItem>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Input
            label="排名备注"
            aria-label="专业排名备注"
            size="small"
            value={rankNote}
            onChange={(val) => {
              if (!Number.isNaN(scoreVal)) {
                patchEdu(idx, { gpa: formatGpaWithRank(scoreVal, scale, val) });
              } else {
                patchEdu(idx, { gpa: val.trim() });
              }
            }}
            placeholder="选填，如：专业前 8%"
          />

          <Input
            label="奖学金 / 荣誉"
            size="small"
            value={edu.honors || ''}
            onChange={(val) => patchEdu(idx, { honors: val })}
            placeholder="如：国家奖学金、ACM 铜奖"
          />
        </div>
      </div>
          </div>
        );
      })}

      {/* Certifications TagInput (replaces the Enter-eating textarea!) */}
      <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
        <TagInputField
          label="资格认证 / 语言成绩 / 荣誉证书"
          placeholder="输入证书后按回车添加（例如：CET-6 612分、AWS SAA）"
          values={certTags.values}
          presets={COMMON_CERTIFICATIONS}
          onChange={certTags.onChange}
        />
        {certTags.duplicates}
      </div>

      {/* Custom Sections (Papers, Patents, Campus Activities, Open Source) — Full CRUD */}
      <div className="space-y-3 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label>扩展模块（论文 / 专利 / 开源）</Label>
          <Button
            variant="secondary"
            size="xs"
            leadingIcon={RiAddLine}
            onClick={() => {
              const created: CustomSection = {
                id: createStableId('cs'),
                title: '发表论文与专利',
                items: [],
              };
              onChangeDocument({
                ...doc,
                updatedAt: new Date().toISOString(),
                customSections: [...(doc.customSections || []), created],
              });
            }}
          >
            新增扩展模块
          </Button>
        </div>

        {(doc.customSections || []).map((cs, csIdx) => {
          const tags = editableTags(cs.items, '重复扩展模块条目', (items, removed) => {
            const next = [...(doc.customSections || [])];
            next[csIdx] = { ...cs, items };
            let en = doc.enTranslation;
            if (en && removed.size) {
              en = withoutBlockMeta(en, `custom:${cs.id}`);
              const translated = en.customSections?.[cs.id];
              if (translated?.items) en = { ...en, customSections: { ...en.customSections, [cs.id]: {
                ...translated, items: removeTranslatedSlots(translated.items, cs.items.length, removed),
              } } };
            }
            onChangeDocument({ ...doc, updatedAt: new Date().toISOString(), customSections: next, enTranslation: en });
          });
          return <div
            key={cs.id}
            className="space-y-2.5 rounded-xl border border-separator-border bg-background-primary-default p-3"
          >
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  label={`扩展模块 #${csIdx + 1} 标题`}
                  size="small"
                  value={cs.title}
                  onChange={(val) => {
                    const next = [...(doc.customSections || [])];
                    next[csIdx] = { ...cs, title: val };
                    onChangeDocument({
                      ...doc,
                      updatedAt: new Date().toISOString(),
                      customSections: next,
                    });
                  }}
                />
              </div>
              <IconButton
                size="small"
                icon={RiDeleteBinLine}
                aria-label={`删除扩展模块 ${cs.title}`}
                className="text-text-error-primary"
                onClick={() =>
                  onChangeDocument(pruneTranslationOrphans({
                    ...doc,
                    updatedAt: new Date().toISOString(),
                    customSections: (doc.customSections || []).filter((c) => c.id !== cs.id),
                  }))
                }
              />
            </div>

            <TagInputField
              label="模块条目（回车添加一条）"
              placeholder="例如：NeurIPS 2025 第一作者论文 / 国家发明专利 ZL2024..."
              values={tags.values}
              onChange={tags.onChange}
            />
            {tags.duplicates}
          </div>;
        })}
      </div>

      {/* Preserve imported unmapped notes so zero content from old resumes is lost */}
      {doc.unmappedNotes ? (
        <div className="rounded-2xl border border-status-yellow-text/20 bg-status-yellow-background/30 p-3.5">
          <Textarea
            label="老简历导入未归类原文备忘（防内容丢失暂存区）"
            rows={4}
            autoResize
            value={doc.unmappedNotes}
            onChange={(val) =>
              onChangeDocument({
                ...doc,
                updatedAt: new Date().toISOString(),
                unmappedNotes: val,
              })
            }
            hint="可将有用条目整理到上方对应模块后清空此区。"
          />
        </div>
      ) : null}
    </div>
  );
};
