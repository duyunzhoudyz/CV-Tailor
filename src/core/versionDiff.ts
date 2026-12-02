import type {
  EducationItem,
  EvidenceRecord,
  EvidenceVisibility,
  ExtensionBlock,
  ExtensionBlockEntry,
  ExperienceItem,
  ProjectItem,
  ResumeDocument,
  SkillGroup,
} from './resumeSchema';
import { computeReadableDiff, type DiffToken } from '../methodology/resumeOptimizer';

export type { DiffToken };
export const computeWordDiff = computeReadableDiff;

export type DiffStatus = 'added' | 'removed' | 'modified' | 'unchanged';

export interface FieldDiffItem {
  field: string;
  label: string;
  before: string;
  after: string;
  diffTokens: DiffToken[];
}

export interface BulletDiffItem {
  id: string;
  status: Exclude<DiffStatus, 'unchanged'>;
  before: string;
  after: string;
  diffTokens: DiffToken[];
}

export interface ExperienceDiffItem {
  id: string;
  status: DiffStatus;
  title: string;
  baseItem?: ExperienceItem;
  targetItem?: ExperienceItem;
  fieldChanges: FieldDiffItem[];
  bulletDiffs: BulletDiffItem[];
}

export interface ProjectDiffItem {
  id: string;
  status: DiffStatus;
  title: string;
  baseItem?: ProjectItem;
  targetItem?: ProjectItem;
  fieldChanges: FieldDiffItem[];
  bulletDiffs: BulletDiffItem[];
}

export interface SkillGroupDiffItem {
  id: string;
  status: DiffStatus;
  category: string;
  baseCategory?: string;
  targetCategory?: string;
  addedItems: string[];
  removedItems: string[];
  diffTokens: DiffToken[];
}

export interface EducationDiffItem {
  id: string;
  status: DiffStatus;
  title: string;
  baseItem?: EducationItem;
  targetItem?: EducationItem;
  fieldChanges: FieldDiffItem[];
}

export interface ResumeVersionDiffSummary {
  totalChanges: number;
  basicsChanged: number;
  experienceAdded: number;
  experienceRemoved: number;
  experienceModified: number;
  projectsAdded: number;
  projectsRemoved: number;
  projectsModified: number;
  skillsAdded: number;
  skillsRemoved: number;
  skillsModified: number;
  educationAdded: number;
  educationRemoved: number;
  educationModified: number;
  certificationsChanged: number;
}

export interface RecordVersionDiff<T> {
  id: string;
  status: Exclude<DiffStatus, 'unchanged'>;
  baseItem?: T;
  targetItem?: T;
  fieldChanges: FieldDiffItem[];
}

export interface ExtensionBlockVersionDiff extends RecordVersionDiff<ExtensionBlock> {
  entryDiffs: RecordVersionDiff<ExtensionBlockEntry>[];
  entryOrderChange: FieldDiffItem | null;
}

export interface ResumeVersionDiffReport {
  baseId: string;
  targetId: string;
  baseTitle: string;
  targetTitle: string;
  hasChanges: boolean;
  summary: ResumeVersionDiffSummary;
  basicsChanges: FieldDiffItem[];
  experienceDiffs: ExperienceDiffItem[];
  projectDiffs: ProjectDiffItem[];
  skillDiffs: SkillGroupDiffItem[];
  educationDiffs: EducationDiffItem[];
  audienceProfileChanges: FieldDiffItem[];
  extensionBlockDiffs: ExtensionBlockVersionDiff[];
  extensionBlockOrderChange: FieldDiffItem | null;
  evidenceRecordDiffs: RecordVersionDiff<EvidenceRecord>[];
  evidenceRecordOrderChange: FieldDiffItem | null;
  certifications: {
    added: string[];
    removed: string[];
  };
}

function normalizeStr(value: string | undefined): string {
  return (value ?? '').trim();
}

function buildFieldDiff(field: string, label: string, beforeRaw: string | undefined, afterRaw: string | undefined): FieldDiffItem | null {
  const before = normalizeStr(beforeRaw);
  const after = normalizeStr(afterRaw);
  if (before === after) return null;
  return {
    field,
    label,
    before,
    after,
    diffTokens: computeWordDiff(before, after),
  };
}

type EntityPair<T> = { base?: T; target?: T; baseIndex?: number; targetIndex?: number };

function pairByIdThenFallback<T extends { id: string }>(
  baseList: T[],
  targetList: T[],
  getFallbackKey: (item: T) => string
): EntityPair<T>[] {
  const matchedTargetIdx = new Set<number>();
  const matchedBaseIdx = new Set<number>();
  const pairs: EntityPair<T>[] = [];

  const targetById = new Map<string, number>();
  targetList.forEach((item, idx) => {
    targetById.set(item.id, idx);
  });

  // Pass 1: 稳定 ID 精确配对
  baseList.forEach((baseItem, bIdx) => {
    const tIdx = targetById.get(baseItem.id);
    if (tIdx !== undefined && !matchedTargetIdx.has(tIdx)) {
      matchedBaseIdx.add(bIdx);
      matchedTargetIdx.add(tIdx);
      pairs.push({ base: baseItem, target: targetList[tIdx], baseIndex: bIdx, targetIndex: tIdx });
    }
  });

  // Pass 2: 克隆后重新生成 ID 时，按语义键（如公司+岗位 / 项目名 / 技能分类）回退配对
  const remainingByKey = new Map<string, { indices: number[]; next: number }>();
  targetList.forEach((item, index) => {
    if (matchedTargetIdx.has(index)) return;
    const key = getFallbackKey(item).toLowerCase();
    if (!key) return;
    const bucket = remainingByKey.get(key);
    if (bucket) bucket.indices.push(index);
    else remainingByKey.set(key, { indices: [index], next: 0 });
  });
  baseList.forEach((baseItem, bIdx) => {
    if (matchedBaseIdx.has(bIdx)) return;
    const bucket = remainingByKey.get(getFallbackKey(baseItem).toLowerCase());
    const tIdx = bucket?.indices[bucket.next];
    if (bucket && tIdx !== undefined) {
      bucket.next++;
      matchedBaseIdx.add(bIdx);
      matchedTargetIdx.add(tIdx);
      pairs.push({ base: baseItem, target: targetList[tIdx], baseIndex: bIdx, targetIndex: tIdx });
    }
  });

  // 剩余仅在 base 存在的项（已删除）
  baseList.forEach((baseItem, bIdx) => {
    if (!matchedBaseIdx.has(bIdx)) {
      pairs.push({ base: baseItem });
    }
  });

  // 剩余仅在 target 存在的项（新增）
  targetList.forEach((targetItem, tIdx) => {
    if (!matchedTargetIdx.has(tIdx)) {
      pairs.push({ target: targetItem });
    }
  });

  return pairs;
}

function diffOrder<T>(field: string, label: string, pairs: EntityPair<T>[], title: (item: T) => string): FieldDiffItem | null {
  const beforeOrder = pairs.filter((pair) => pair.base && pair.target).sort((a, b) => a.baseIndex! - b.baseIndex!);
  if (!beforeOrder.some((pair, index) => index > 0 && beforeOrder[index - 1].targetIndex! > pair.targetIndex!)) return null;
  const afterOrder = [...beforeOrder].sort((a, b) => a.targetIndex! - b.targetIndex!);
  const before = beforeOrder.map((pair, index) => `${index + 1}. ${title(pair.base!)}`).join('\n');
  const after = afterOrder.map((pair, index) => `${index + 1}. ${title(pair.target!)}`).join('\n');
  return { field: `${field}.reordered`, label, before, after, diffTokens: computeWordDiff(before, after) };
}

function diffBullets(
  baseBullets: Array<{ id: string; text: string }>,
  targetBullets: Array<{ id: string; text: string }>
): { diffs: BulletDiffItem[]; reordered: FieldDiffItem | null } {
  const pairs = pairByIdThenFallback(baseBullets, targetBullets, (b) => normalizeStr(b.text));
  const diffs: BulletDiffItem[] = [];

  for (const pair of pairs) {
    if (pair.base && !pair.target) {
      const before = normalizeStr(pair.base.text);
      diffs.push({
        id: pair.base.id,
        status: 'removed',
        before,
        after: '',
        diffTokens: computeWordDiff(before, ''),
      });
    } else if (!pair.base && pair.target) {
      const after = normalizeStr(pair.target.text);
      diffs.push({
        id: pair.target.id,
        status: 'added',
        before: '',
        after,
        diffTokens: computeWordDiff('', after),
      });
    } else if (pair.base && pair.target) {
      const before = normalizeStr(pair.base.text);
      const after = normalizeStr(pair.target.text);
      if (before !== after) {
        diffs.push({
          id: pair.target.id,
          status: 'modified',
          before,
          after,
          diffTokens: computeWordDiff(before, after),
        });
      }
    }
  }

  return { diffs, reordered: diffOrder('bullets', '要点顺序重排', pairs, (bullet) => normalizeStr(bullet.text)) };
}

function formatExperienceTitle(item: ExperienceItem): string {
  return [item.company, item.role].filter(Boolean).join(' · ') || '未命名工作经历';
}

function formatProjectTitle(item: ProjectItem): string {
  return [item.name, item.role].filter(Boolean).join(' · ') || '未命名项目';
}

function formatEducationTitle(item: EducationItem): string {
  return [item.school, item.degree, item.major].filter(Boolean).join(' · ') || '未命名教育经历';
}

function stableContentJson(value: unknown): string | undefined {
  return JSON.stringify(value, (_, item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    const record = item as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  });
}

function diffRecordFields(before: object = {}, after: object = {}, prefix = ''): FieldDiffItem[] {
  const base = new Map(Object.entries(before));
  const target = new Map(Object.entries(after));
  const keys = new Set([...base.keys(), ...target.keys()]);
  const changes: FieldDiffItem[] = [];
  for (const key of keys) {
    const a = base.get(key);
    const b = target.get(key);
    if (a === b) continue;
    const aJson = stableContentJson(a);
    const bJson = stableContentJson(b);
    if (aJson === bJson) continue;
    const beforeText = typeof a === 'string' && (typeof b === 'string' || b === undefined) ? a : aJson ?? '';
    const afterText = typeof b === 'string' && (typeof a === 'string' || a === undefined) ? b : bJson ?? '';
    const field = `${prefix}${key}`;
    changes.push({ field, label: field, before: beforeText, after: afterText, diffTokens: computeWordDiff(beforeText, afterText) });
  }
  return changes;
}

function diffEvidenceEntities<T extends { id: string }>(
  pairs: EntityPair<T>[],
  fields: (base: T, target: T) => FieldDiffItem[],
): RecordVersionDiff<T>[] {
  return pairs.flatMap(({ base, target }): RecordVersionDiff<T>[] => {
    if (!base) return [{ id: target!.id, status: 'added', targetItem: target, fieldChanges: [] }];
    if (!target) return [{ id: base.id, status: 'removed', baseItem: base, fieldChanges: [] }];
    const fieldChanges = fields(base, target);
    return fieldChanges.length ? [{ id: target.id, status: 'modified', baseItem: base, targetItem: target, fieldChanges }] : [];
  });
}

function diffExtensions(baseDoc: ResumeDocument, targetDoc: ResumeDocument) {
  const pairs = pairByIdThenFallback(baseDoc.extensionBlocks ?? [], targetDoc.extensionBlocks ?? [], () => '');
  const order = diffOrder('extensionBlocks', '结构化区块重排', pairs, ({ id }) => id);
  const diffs = pairs.flatMap(({ base, target }): ExtensionBlockVersionDiff[] => {
    const { entries: baseEntries = [], id: _baseId, ...baseFields } = base ?? {};
    const { entries: targetEntries = [], id: _targetId, ...targetFields } = target ?? {};
    const entryPairs = pairByIdThenFallback(baseEntries, targetEntries, () => '');
    const entryOrderChange = diffOrder('entries', '区块条目重排', entryPairs, ({ id }) => id);
    const entryDiffs = diffEvidenceEntities(entryPairs, (a, b) => [
      ...diffRecordFields({ visibility: a.visibility, evidenceIds: a.evidenceIds }, { visibility: b.visibility, evidenceIds: b.evidenceIds }),
      ...diffRecordFields(a.fields, b.fields, 'fields.'),
    ]);
    const fieldChanges = base && target ? diffRecordFields(baseFields, targetFields) : [];
    if (base && target && !fieldChanges.length && !entryDiffs.length && !entryOrderChange) return [];
    return [{
      id: (target ?? base)!.id, status: !base ? 'added' : !target ? 'removed' : 'modified',
      baseItem: base, targetItem: target, fieldChanges, entryDiffs, entryOrderChange,
    }];
  });
  return { diffs, order };
}

const VISIBILITY_ORDER: readonly EvidenceVisibility[] = ['private', 'review-before-share', 'shareable'];

function stricterVisibility(a: EvidenceVisibility, b: EvidenceVisibility): EvidenceVisibility {
  return VISIBILITY_ORDER.indexOf(a) < VISIBILITY_ORDER.indexOf(b) ? a : b;
}

function mergeById<T extends { id: string }>(base: T[] | undefined, incoming: T[] | undefined, combine: (a: T, b: T) => T): T[] {
  const remaining = new Map(base?.map((item) => [item.id, item]));
  const merged = (incoming ?? []).map((item) => {
    const old = remaining.get(item.id);
    remaining.delete(item.id);
    return old ? combine(old, item) : item;
  });
  return [...merged, ...remaining.values()];
}

/** Combine incoming P1 evidence by stable ID without replacing legacy sections or relaxing visibility. */
export function mergeResumeEvidence(base: ResumeDocument, incoming: ResumeDocument): ResumeDocument {
  const extensionBlocks = mergeById(base.extensionBlocks, incoming.extensionBlocks, (a, b) => {
    if (a.kind !== b.kind) throw new Error(`扩展区块 ${a.id} 的类型不一致，无法合并`);
    const effBlockVis = a.visibility && b.visibility ? stricterVisibility(a.visibility, b.visibility) : (a.visibility ?? b.visibility);
    return {
      ...b,
      visibility: effBlockVis,
      entries: mergeById(a.entries, b.entries, (x, y) => {
        const visibility = stricterVisibility(x.visibility ?? a.visibility ?? 'shareable',
          y.visibility ?? b.visibility ?? 'shareable');
        return {
          ...y, fields: { ...x.fields, ...y.fields }, visibility,
          evidenceIds: x.evidenceIds || y.evidenceIds ? [...new Set([...(y.evidenceIds ?? []), ...(x.evidenceIds ?? [])])] : undefined,
        };
      }).map((entry) => {
        if (!effBlockVis || effBlockVis === 'shareable') return entry;
        const visibility = stricterVisibility(entry.visibility ?? effBlockVis, effBlockVis);
        return visibility === entry.visibility ? entry : { ...entry, visibility };
      }),
    };
  });
  const evidenceRecords = mergeById(base.evidenceRecords, incoming.evidenceRecords, (a, b) => ({
    ...b, visibility: stricterVisibility(a.visibility, b.visibility),
  }));
  return { ...base, audienceProfile: incoming.audienceProfile ?? base.audienceProfile, extensionBlocks, evidenceRecords };
}

/**
 * 对比两份简历文档（如「母版 vs 定向版」「A 岗 vs B 岗」），输出结构化差异与词级 LCS Diff。
 */
export function diffResumeDocuments(
  baseDoc: ResumeDocument,
  targetDoc: ResumeDocument
): ResumeVersionDiffReport {
  // 1. 基础信息与目标岗位变更
  const basicsFields: Array<[string, string, string | undefined, string | undefined]> = [
    ['targetRole', '目标岗位', baseDoc.targetRole, targetDoc.targetRole],
    ['targetJd', '目标 JD', baseDoc.targetJd, targetDoc.targetJd],
    ['fullName', '姓名', baseDoc.basics.fullName, targetDoc.basics.fullName],
    ['headline', '头衔定位', baseDoc.basics.headline, targetDoc.basics.headline],
    ['email', '邮箱', baseDoc.basics.email, targetDoc.basics.email],
    ['phone', '电话', baseDoc.basics.phone, targetDoc.basics.phone],
    ['location', '城市', baseDoc.basics.location, targetDoc.basics.location],
    ['website', '个人主页', baseDoc.basics.website, targetDoc.basics.website],
    ['github', 'GitHub', baseDoc.basics.github, targetDoc.basics.github],
    ['yearsOfExperience', '工作年限', baseDoc.basics.yearsOfExperience, targetDoc.basics.yearsOfExperience],
    ['summary', '个人总结', baseDoc.basics.summary, targetDoc.basics.summary],
    ['layout.sectionSlots', '章节顺序与可见性',
      baseDoc.layout.sectionSlots?.map(({ ref, visible }) => ref + (visible ? '（显示）' : '（隐藏）')).join(' → '),
      targetDoc.layout.sectionSlots?.map(({ ref, visible }) => ref + (visible ? '（显示）' : '（隐藏）')).join(' → ')],
    ['layout.preferredPageLimit', '排版页数偏好', baseDoc.layout.preferredPageLimit ?? 'auto', targetDoc.layout.preferredPageLimit ?? 'auto'],
    ['targetProfile.preferredPageLimit', '投递页数偏好', baseDoc.targetProfile.preferredPageLimit, targetDoc.targetProfile.preferredPageLimit],
  ];

  const basicsChanges = basicsFields
    .map(([field, label, before, after]) => buildFieldDiff(field, label, before, after))
    .filter((item): item is FieldDiffItem => item !== null);

  // 2. 工作经历 Diff
  const expPairs = pairByIdThenFallback(
    baseDoc.experience,
    targetDoc.experience,
    (e) => `${normalizeStr(e.company)}::${normalizeStr(e.role)}`
  );
  const expOrder = diffOrder('experience', '工作经历重排', expPairs, formatExperienceTitle);
  if (expOrder) basicsChanges.push(expOrder);
  const experienceDiffs: ExperienceDiffItem[] = [];
  for (const pair of expPairs) {
    if (pair.base && !pair.target) {
      experienceDiffs.push({
        id: pair.base.id,
        status: 'removed',
        title: formatExperienceTitle(pair.base),
        baseItem: pair.base,
        fieldChanges: [],
        bulletDiffs: pair.base.bullets.map((b) => ({
          id: b.id,
          status: 'removed',
          before: normalizeStr(b.text),
          after: '',
          diffTokens: computeWordDiff(normalizeStr(b.text), ''),
        })),
      });
    } else if (!pair.base && pair.target) {
      experienceDiffs.push({
        id: pair.target.id,
        status: 'added',
        title: formatExperienceTitle(pair.target),
        targetItem: pair.target,
        fieldChanges: [],
        bulletDiffs: pair.target.bullets.map((b) => ({
          id: b.id,
          status: 'added',
          before: '',
          after: normalizeStr(b.text),
          diffTokens: computeWordDiff('', normalizeStr(b.text)),
        })),
      });
    } else if (pair.base && pair.target) {
      const fieldChanges = [
        buildFieldDiff('company', '公司', pair.base.company, pair.target.company),
        buildFieldDiff('role', '职位', pair.base.role, pair.target.role),
        buildFieldDiff('department', '部门', pair.base.department, pair.target.department),
        buildFieldDiff('location', '地点', pair.base.location, pair.target.location),
        buildFieldDiff('employmentType', '用工类型', pair.base.employmentType, pair.target.employmentType),
        buildFieldDiff(
          'period',
          '起止时间',
          `${pair.base.startDate} - ${pair.base.endDate}`,
          `${pair.target.startDate} - ${pair.target.endDate}`
        ),
        buildFieldDiff(
          'techStack',
          '技术栈',
          pair.base.techStack.join(' / '),
          pair.target.techStack.join(' / ')
        ),
      ].filter((item): item is FieldDiffItem => item !== null);
      const { diffs: bulletDiffs, reordered } = diffBullets(pair.base.bullets, pair.target.bullets);
      if (reordered) fieldChanges.push(reordered);

      if (fieldChanges.length > 0 || bulletDiffs.length > 0) {
        experienceDiffs.push({
          id: pair.target.id,
          status: 'modified',
          title: formatExperienceTitle(pair.target),
          baseItem: pair.base,
          targetItem: pair.target,
          fieldChanges,
          bulletDiffs,
        });
      }
    }
  }

  // 3. 项目经历 Diff
  const projectPairs = pairByIdThenFallback(
    baseDoc.projects,
    targetDoc.projects,
    (p) => normalizeStr(p.name)
  );
  const projectOrder = diffOrder('projects', '项目经历重排', projectPairs, formatProjectTitle);
  if (projectOrder) basicsChanges.push(projectOrder);
  const projectDiffs: ProjectDiffItem[] = [];
  for (const pair of projectPairs) {
    if (pair.base && !pair.target) {
      projectDiffs.push({
        id: pair.base.id,
        status: 'removed',
        title: formatProjectTitle(pair.base),
        baseItem: pair.base,
        fieldChanges: [],
        bulletDiffs: pair.base.bullets.map((b) => ({
          id: b.id,
          status: 'removed',
          before: normalizeStr(b.text),
          after: '',
          diffTokens: computeWordDiff(normalizeStr(b.text), ''),
        })),
      });
    } else if (!pair.base && pair.target) {
      projectDiffs.push({
        id: pair.target.id,
        status: 'added',
        title: formatProjectTitle(pair.target),
        targetItem: pair.target,
        fieldChanges: [],
        bulletDiffs: pair.target.bullets.map((b) => ({
          id: b.id,
          status: 'added',
          before: '',
          after: normalizeStr(b.text),
          diffTokens: computeWordDiff('', normalizeStr(b.text)),
        })),
      });
    } else if (pair.base && pair.target) {
      const fieldChanges = [
        buildFieldDiff('name', '项目名称', pair.base.name, pair.target.name),
        buildFieldDiff('role', '项目角色', pair.base.role, pair.target.role),
        buildFieldDiff('projectType', '项目类型', pair.base.projectType, pair.target.projectType),
        buildFieldDiff('summary', '项目简介', pair.base.summary, pair.target.summary),
        buildFieldDiff('link', '项目链接', pair.base.link, pair.target.link),
        buildFieldDiff(
          'period',
          '起止时间',
          `${pair.base.startDate} - ${pair.base.endDate}`,
          `${pair.target.startDate} - ${pair.target.endDate}`
        ),
        buildFieldDiff(
          'techStack',
          '技术栈',
          pair.base.techStack.join(' / '),
          pair.target.techStack.join(' / ')
        ),
      ].filter((item): item is FieldDiffItem => item !== null);
      const { diffs: bulletDiffs, reordered } = diffBullets(pair.base.bullets, pair.target.bullets);
      if (reordered) fieldChanges.push(reordered);

      if (fieldChanges.length > 0 || bulletDiffs.length > 0) {
        projectDiffs.push({
          id: pair.target.id,
          status: 'modified',
          title: formatProjectTitle(pair.target),
          baseItem: pair.base,
          targetItem: pair.target,
          fieldChanges,
          bulletDiffs,
        });
      }
    }
  }

  // 4. 技能分组 Diff
  const skillPairs = pairByIdThenFallback<SkillGroup>(
    baseDoc.skills,
    targetDoc.skills,
    (s) => normalizeStr(s.category)
  );
  const skillOrder = diffOrder('skills', '技能分组重排', skillPairs, (group) => group.category);
  if (skillOrder) basicsChanges.push(skillOrder);
  const skillDiffs: SkillGroupDiffItem[] = [];
  for (const pair of skillPairs) {
    if (pair.base && !pair.target) {
      const beforeLine = pair.base.items.join(' / ');
      skillDiffs.push({
        id: pair.base.id,
        status: 'removed',
        category: pair.base.category || '未命名技能组',
        baseCategory: pair.base.category,
        addedItems: [],
        removedItems: [...pair.base.items],
        diffTokens: computeWordDiff(beforeLine, ''),
      });
    } else if (!pair.base && pair.target) {
      const afterLine = pair.target.items.join(' / ');
      skillDiffs.push({
        id: pair.target.id,
        status: 'added',
        category: pair.target.category || '未命名技能组',
        targetCategory: pair.target.category,
        addedItems: [...pair.target.items],
        removedItems: [],
        diffTokens: computeWordDiff('', afterLine),
      });
    } else if (pair.base && pair.target) {
      const baseSet = new Set(pair.base.items.map((x) => x.trim().toLowerCase()));
      const targetSet = new Set(pair.target.items.map((x) => x.trim().toLowerCase()));
      const addedItems = pair.target.items.filter((x) => !baseSet.has(x.trim().toLowerCase()));
      const removedItems = pair.base.items.filter((x) => !targetSet.has(x.trim().toLowerCase()));
      const categoryChanged = normalizeStr(pair.base.category) !== normalizeStr(pair.target.category);

      if (categoryChanged || addedItems.length > 0 || removedItems.length > 0) {
        skillDiffs.push({
          id: pair.target.id,
          status: 'modified',
          category: pair.target.category || pair.base.category || '未命名技能组',
          baseCategory: pair.base.category,
          targetCategory: pair.target.category,
          addedItems,
          removedItems,
          diffTokens: computeWordDiff(pair.base.items.join(' / '), pair.target.items.join(' / ')),
        });
      }
    }
  }

  // 5. 教育背景 Diff
  const eduPairs = pairByIdThenFallback(
    baseDoc.education,
    targetDoc.education,
    (ed) => `${normalizeStr(ed.school)}::${normalizeStr(ed.major)}`
  );
  const eduOrder = diffOrder('education', '教育经历重排', eduPairs, formatEducationTitle);
  if (eduOrder) basicsChanges.push(eduOrder);
  const educationDiffs: EducationDiffItem[] = [];
  for (const pair of eduPairs) {
    if (pair.base && !pair.target) {
      educationDiffs.push({
        id: pair.base.id,
        status: 'removed',
        title: formatEducationTitle(pair.base),
        baseItem: pair.base,
        fieldChanges: [],
      });
    } else if (!pair.base && pair.target) {
      educationDiffs.push({
        id: pair.target.id,
        status: 'added',
        title: formatEducationTitle(pair.target),
        targetItem: pair.target,
        fieldChanges: [],
      });
    } else if (pair.base && pair.target) {
      const fieldChanges = [
        buildFieldDiff('school', '学校', pair.base.school, pair.target.school),
        buildFieldDiff('degree', '学历', pair.base.degree, pair.target.degree),
        buildFieldDiff('major', '专业', pair.base.major, pair.target.major),
        buildFieldDiff('location', '地点', pair.base.location, pair.target.location),
        buildFieldDiff(
          'period',
          '起止时间',
          `${pair.base.startDate} - ${pair.base.endDate}`,
          `${pair.target.startDate} - ${pair.target.endDate}`
        ),
        buildFieldDiff('gpa', 'GPA', pair.base.gpa, pair.target.gpa),
        buildFieldDiff('honors', '荣誉奖项', pair.base.honors, pair.target.honors),
      ].filter((item): item is FieldDiffItem => item !== null);

      if (fieldChanges.length > 0) {
        educationDiffs.push({
          id: pair.target.id,
          status: 'modified',
          title: formatEducationTitle(pair.target),
          baseItem: pair.base,
          targetItem: pair.target,
          fieldChanges,
        });
      }
    }
  }

  const customPairs = pairByIdThenFallback(baseDoc.customSections ?? [], targetDoc.customSections ?? [], (section) => normalizeStr(section.title));
  const customOrder = diffOrder('customSections', '扩展模块重排', customPairs, (section) => section.title);
  if (customOrder) basicsChanges.push(customOrder);
  for (const { base, target } of customPairs) {
    const section = (target ?? base)!;
    const change = buildFieldDiff(`customSections.${section.id}`, `扩展模块：${section.title}`,
      base && [base.title, ...base.items.map((item) => `- ${item}`)].join('\n'),
      target && [target.title, ...target.items.map((item) => `- ${item}`)].join('\n'));
    if (change) basicsChanges.push(change);
  }

  // Sync bookkeeping is not résumé content; compare actual translated values and user terms.
  const translatedSections = {
    basics: '基础信息', experience: '工作经历', projects: '项目经历', skills: '技能', education: '教育背景',
    certifications: '证书', customSections: '扩展模块', glossary: '术语表',
  } as const;
  for (const key of Object.keys(translatedSections) as Array<keyof typeof translatedSections>) {
    const before = baseDoc.enTranslation?.[key];
    const after = targetDoc.enTranslation?.[key];
    if (before === after) continue;
    const change = buildFieldDiff(`enTranslation.${key}`, `英文译文：${translatedSections[key]}`,
      before && Object.keys(before).length ? stableContentJson(before) : undefined,
      after && Object.keys(after).length ? stableContentJson(after) : undefined);
    if (change) basicsChanges.push(change);
  }

  // 6. 证书/荣誉列表 Diff
  const certPairs = pairByIdThenFallback(
    baseDoc.certifications.map((name, index) => ({ id: `base:${index}`, name })),
    targetDoc.certifications.map((name, index) => ({ id: `target:${index}`, name })),
    ({ name }) => normalizeStr(name),
  );
  const certOrder = diffOrder('certifications', '证书顺序重排', certPairs, ({ name }) => name);
  if (certOrder) basicsChanges.push(certOrder);
  const certAdded = certPairs.flatMap(({ base, target }) => !base && target ? [target.name] : []);
  const certRemoved = certPairs.flatMap(({ base, target }) => base && !target ? [base.name] : []);

  const audienceProfileChanges = diffRecordFields(baseDoc.audienceProfile, targetDoc.audienceProfile);
  const { diffs: extensionBlockDiffs, order: extensionBlockOrderChange } = diffExtensions(baseDoc, targetDoc);
  const evidencePairs = pairByIdThenFallback(baseDoc.evidenceRecords ?? [], targetDoc.evidenceRecords ?? [], () => '');
  const evidenceRecordOrderChange = diffOrder('evidenceRecords', '证据记录重排', evidencePairs, ({ id }) => id);
  const evidenceRecordDiffs = diffEvidenceEntities(evidencePairs, (a, b) => [
    ...diffRecordFields({ kind: a.kind, label: a.label, state: a.state, visibility: a.visibility },
      { kind: b.kind, label: b.label, state: b.state, visibility: b.visibility }),
    ...diffRecordFields(a.value, b.value, 'value.'),
    ...diffRecordFields(a.sourceRef, b.sourceRef, 'sourceRef.'),
  ]);

  const countBy = <T extends { status: DiffStatus }>(list: T[], status: DiffStatus): number =>
    list.filter((x) => x.status === status).length;

  const summary: ResumeVersionDiffSummary = {
    basicsChanged: basicsChanges.length,
    experienceAdded: countBy(experienceDiffs, 'added'),
    experienceRemoved: countBy(experienceDiffs, 'removed'),
    experienceModified: countBy(experienceDiffs, 'modified'),
    projectsAdded: countBy(projectDiffs, 'added'),
    projectsRemoved: countBy(projectDiffs, 'removed'),
    projectsModified: countBy(projectDiffs, 'modified'),
    skillsAdded: countBy(skillDiffs, 'added'),
    skillsRemoved: countBy(skillDiffs, 'removed'),
    skillsModified: countBy(skillDiffs, 'modified'),
    educationAdded: countBy(educationDiffs, 'added'),
    educationRemoved: countBy(educationDiffs, 'removed'),
    educationModified: countBy(educationDiffs, 'modified'),
    certificationsChanged: certAdded.length + certRemoved.length,
    totalChanges: 0,
  };

  summary.totalChanges =
    summary.basicsChanged +
    summary.experienceAdded +
    summary.experienceRemoved +
    summary.experienceModified +
    summary.projectsAdded +
    summary.projectsRemoved +
    summary.projectsModified +
    summary.skillsAdded +
    summary.skillsRemoved +
    summary.skillsModified +
    summary.educationAdded +
    summary.educationRemoved +
    summary.educationModified +
    summary.certificationsChanged +
    audienceProfileChanges.length + extensionBlockDiffs.length + evidenceRecordDiffs.length +
    Number(extensionBlockOrderChange !== null) + Number(evidenceRecordOrderChange !== null);

  return {
    baseId: baseDoc.id,
    targetId: targetDoc.id,
    baseTitle: baseDoc.title,
    targetTitle: targetDoc.title,
    hasChanges: summary.totalChanges > 0,
    summary,
    basicsChanges,
    experienceDiffs,
    projectDiffs,
    skillDiffs,
    educationDiffs,
    audienceProfileChanges,
    extensionBlockDiffs,
    extensionBlockOrderChange,
    evidenceRecordDiffs,
    evidenceRecordOrderChange,
    certifications: {
      added: certAdded,
      removed: certRemoved,
    },
  };
}
