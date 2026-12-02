import { z } from 'zod';
import { DEFAULT_TARGET_PROFILE, computeDeterministicHash, createStableId, type ResumeDocument, type RoleCategory } from '../core/resumeSchema';
import type { ResumeDocMetaPatch } from '../core/storageRepository';
import { getTemplateById } from '../templates/templateCatalog';
import { ROLE_CATEGORY_PROFILES, getRoleCategoryProfile, inferTargetProfileFromContent } from './careerProfiles';
import { analyzeJdGapWithMaster, extractJobMetadataFromJd } from './jdGapAnalyzer';
import { auditResumeDocument, extractJdKeywords } from './resumeAuditEngine';

export const BATCH_JD_QUEUE_KEY = 'rmp_batch_jd_queue_v1';

const actionSchema = z.object({
  id: z.string(),
  severity: z.enum(['high', 'medium', 'low']),
  module: z.string(),
  message: z.string(),
  fixHint: z.string(),
  targetRef: z.object({
    section: z.enum(['target', 'basics', 'experience', 'projects', 'skills', 'education', 'layout']),
    itemId: z.string().optional(),
    bulletId: z.string().optional(),
  }).optional(),
});
const resultSchema = z.object({
  overallScore: z.number().finite(),
  jdFitScore: z.number().finite(),
  matchedKeywords: z.array(z.string()),
  masterRecoverableKeywords: z.array(z.string()),
  masterExperienceRecoverableKeywords: z.array(z.string()).optional(),
  missingKeywords: z.array(z.string()),
  priorityActions: z.array(actionSchema),
  recommendedTemplateId: z.string(),
});
export type BatchJdErrorCode = 'JD_EMPTY' | 'ANALYSIS_FAILED';

export const BATCH_JD_ERROR_MESSAGES: Record<
  BatchJdErrorCode,
  Record<'zh-CN' | 'en-US', string>
> = {
  JD_EMPTY: {
    'zh-CN': '岗位 JD 内容为空，请补充岗位职责或任职要求后再试。',
    'en-US': 'JD is empty.',
  },
  ANALYSIS_FAILED: {
    'zh-CN': '岗位 JD 分析失败，请检查内容后重试。',
    'en-US': 'JD analysis failed.',
  },
};

const itemSchema = z.object({
  id: z.string().min(1),
  company: z.string(),
  roleTitle: z.string(),
  jdText: z.string(),
  status: z.enum(['pending', 'analyzing', 'done', 'error']),
  createdAt: z.string(),
  updatedAt: z.string(),
  result: resultSchema.optional().catch(undefined),
  tailoredDocId: z.string().optional(),
  errorCode: z.enum(['JD_EMPTY', 'ANALYSIS_FAILED']).optional(),
  errorMessage: z.string().optional(),
});

export type BatchJdAnalysisResult = z.infer<typeof resultSchema>;
export type BatchJdItem = z.infer<typeof itemSchema>;
export type BatchJdQueueItem = BatchJdItem;

export function loadBatchJdQueue(): BatchJdItem[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(BATCH_JD_QUEUE_KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    return stored.flatMap((row): BatchJdItem[] => {
      const parsed = itemSchema.safeParse(row);
      if (!parsed.success) return [];
      const item = parsed.data;
      // An interrupted or damaged analysis can be retried with the original JD.
      return [item.status === 'analyzing' || (item.status === 'done' && !item.result)
        ? { ...item, status: 'pending' }
        : item];
    });
  } catch {
    return [];
  }
}

/** False indicates the browser could not save the queue. The caller can keep using its in-memory copy. */
export function saveBatchJdQueue(items: readonly BatchJdItem[]): boolean {
  try {
    localStorage.setItem(BATCH_JD_QUEUE_KEY, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

const jobHeading = /^\s*#\s*(?:岗位|职位|role|job(?:\s*title)?|position)\s*[:：]\s*(.*)$/i;
const hardEqualsDivider = /^\s*={3,}\s*$/;
const markdownHrDivider = /^\s*-{3,}\s*$/;
const metadataLabel = /^(?:招聘(?:岗位|职位|公司|团队|编号)|目标岗位|职位(?:名称|编号)?|岗位(?:名称|编号)?|(?:所属)?公司(?:名称)?|(?:所属)?团队|部门|编号|job\s*(?:title|id|code)|position|role|title|company|org(?:anization)?|team|employer|req(?:uisition)?\s*id)\s*[:：]/i;
const jobTitleHint = /工程师|架构师|经理|总监|专家|科学家|设计师|分析师|开发|研发|算法|运维|测试|产品|运营|负责人|\b(?:engineer|architect|developer|manager|director|lead|designer|scientist|analyst|specialist)\b/i;
const blockHeaderAnchorRegex =
  /(?:^|\n)\s*(?:#\s*(?:岗位|职位|role|job|position)\s*[:：]|(?:招聘岗位|目标岗位|招聘职位|职位名称|岗位名称|职位|岗位|Job\s*Title|Position|Role|Title|岗位职责|职位职责|工作职责|任职要求|岗位要求|Responsibilities|Requirements|Qualifications)\s*[:：]?)/i;

interface RawJdBlock {
  heading: string;
  dividerKind: 'initial' | 'heading' | 'equals' | 'hr';
  lines: string[];
}

function extractBlockBodyText(lines: readonly string[]): { text: string; bodyAfterMeta: string; hasInferredHeading: boolean; bodyMeta: ReturnType<typeof extractJobMetadataFromJd> } {
  const text = lines.join('\n').trim();
  if (!text) {
    return { text: '', bodyAfterMeta: '', hasInferredHeading: false, bodyMeta: { role: '', company: '', jobId: '' } };
  }
  const bodyMeta = extractJobMetadataFromJd(text);
  const content = text.split('\n');
  const firstLineMeta = extractJobMetadataFromJd(content[0]);
  const hasInferredHeading = Boolean(
    content.length > 1 &&
      firstLineMeta.company &&
      (classifyRoleTitle(firstLineMeta.role) || jobTitleHint.test(firstLineMeta.role)),
  );
  let bodyStart = hasInferredHeading ? 1 : 0;
  while (
    bodyStart < content.length &&
    (!content[bodyStart].trim() ||
      content[bodyStart].split(/[|｜]/).every((part) => metadataLabel.test(part.trim())))
  ) {
    bodyStart += 1;
  }
  return {
    text,
    bodyAfterMeta: content.slice(bodyStart).join('\n').trim(),
    hasInferredHeading,
    bodyMeta,
  };
}

function hasExplicitJobAnchor(block: RawJdBlock): boolean {
  if (block.heading) return true;
  const text = block.lines.join('\n').trim();
  if (!text) return false;
  if (blockHeaderAnchorRegex.test(text)) return true;
  const firstLine = text.split('\n').find((l) => l.trim().length > 0) || '';
  const firstMeta = extractJobMetadataFromJd(firstLine);
  return Boolean(firstMeta.role && firstMeta.company);
}

/** Separators and Markdown job headings start a new JD; intra-JD Markdown `---` rules are preserved intact. */
export function parseBulkJdInput(rawText: string): BatchJdItem[] {
  const rawBlocks: RawJdBlock[] = [];
  let current: RawJdBlock = { heading: '', dividerKind: 'initial', lines: [] };
  for (const line of rawText.split(/\r\n?|\n/)) {
    const headingMatch = jobHeading.exec(line);
    if (headingMatch) {
      rawBlocks.push(current);
      current = { heading: headingMatch[1].trim(), dividerKind: 'heading', lines: [] };
    } else if (hardEqualsDivider.test(line)) {
      rawBlocks.push(current);
      current = { heading: '', dividerKind: 'equals', lines: [] };
    } else if (markdownHrDivider.test(line)) {
      rawBlocks.push(current);
      current = { heading: '', dividerKind: 'hr', lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  rawBlocks.push(current);

  // Drop empty separator-only blocks first while preserving divider provenance on the surviving blocks
  const nonEmptyBlocks = rawBlocks.filter(
    (b) => Boolean(b.heading) || b.lines.join('\n').trim().length > 0,
  );

  // Merge Markdown `---` sub-blocks that belong to the same single JD:
  // 1) A `---` block lacking job/section headers and < 60 chars merges into its neighbor;
  // 2) A header-only block (has heading/role, empty bodyAfterMeta) followed by a `---` body block without its own role merges together.
  const mergedBlocks: RawJdBlock[] = [];
  for (let i = 0; i < nonEmptyBlocks.length; i += 1) {
    const blk = nonEmptyBlocks[i];
    const blkText = blk.lines.join('\n').trim();
    const prev = mergedBlocks[mergedBlocks.length - 1];

    if (blk.dividerKind === 'hr' && prev) {
      const prevParsed = extractBlockBodyText(prev.lines);
      const prevHasTitleOnly =
        Boolean(prev.heading || prevParsed.bodyMeta.role) && prevParsed.bodyAfterMeta.length === 0;
      const blkMeta = extractJobMetadataFromJd(blkText);
      const blkHasOwnRole = Boolean(blk.heading || blkMeta.role);

      const isShortHeaderlessFragment = !hasExplicitJobAnchor(blk) && blkText.length < 60;
      const isBodyContinuationAfterHeader = prevHasTitleOnly && !blkHasOwnRole;

      if (isShortHeaderlessFragment || isBodyContinuationAfterHeader) {
        prev.lines.push(...blk.lines);
        continue;
      }
    }

    // Leading short headerless preface before `---` merges forward into the following unheaded block
    const next = nonEmptyBlocks[i + 1];
    if (
      !prev &&
      !hasExplicitJobAnchor(blk) &&
      blkText.length < 60 &&
      next &&
      next.dividerKind === 'hr' &&
      !next.heading
    ) {
      next.lines = [...blk.lines, ...next.lines];
      continue;
    }

    mergedBlocks.push({ ...blk, lines: [...blk.lines] });
  }

  const now = new Date().toISOString();
  return mergedBlocks.flatMap(({ heading, lines }): BatchJdItem[] => {
    const { text, bodyAfterMeta, bodyMeta } = extractBlockBodyText(lines);
    if (!text && !heading) return [];
    const headingMeta = extractJobMetadataFromJd(heading);
    return [{
      id: createStableId('jd'),
      company: headingMeta.company || bodyMeta.company,
      roleTitle: headingMeta.role || heading || bodyMeta.role,
      jdText: bodyAfterMeta,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    }];
  });
}

type TitleCategory = RoleCategory | 'academic' | 'finance' | 'campus';

const academicTitle = /研究员|科研(?:岗|人员|助理)|学术研究|博士后|教职|教授|讲师|\b(?:researcher|research\s+scientist|ph\.?\s*d\.?|post[ -]?doc(?:toral)?|professor|faculty)\b/i;
const productTitle = /产品(?:主管|负责人|专家|总监|经理)|\b(?:pm|product (?:manager|lead|owner|director)|head of product)\b/i;
const roleTitlePatterns: ReadonlyArray<readonly [TitleCategory, RegExp]> = [
  ['product', /产品(?:运营|专员|岗)|(?:商业|策略|增长)产品|商业化|商业经理/i],
  ['frontend', /前端|客户端|全栈|\b(?:front[ -]?end|full[ -]?stack|web (?:developer|engineer|architect))\b/i],
  ['design', /设计|\b(?:designer|ux)\b/i],
  ['operations', /增长|运营|市场|品牌|\b(?:growth|marketing|operations)\b/i],
  ['ai-algorithm', /(?:算法|机器学习|人工智能|大模型|\b(?:ai|ml|llm))\s*(?:工程|架构|开发|专家|岗)|\b(?:(?:ai|ml|llm|machine learning) (?:engineer|architect|developer)|data scientist)\b/i],
  ['backend', /后端|服务端|架构|研发|软件工程|测试|运维|数据|工程师|\b(?:back[ -]?end|devops|sre|engineer|developer|architect)\b/i],
  ['finance', /投行|投资银行|金融|咨询|投研|财务|会计|\b(?:investment bank(?:ing|er)?|finance|financial|consultant|consulting|accountant)\b/i],
  ['general-function', /法务|人力|\b(?:hr|legal|recruiter|human resources)\b/i],
  ['campus', /管培|校招|应届生|\b(?:management trainee|campus recruit(?:ment)?|graduate trainee)\b/i],
  ['management', /管理岗|总监|副总裁|首席(?!科学家|研究员)|高管|负责人|\b(?:director|vp|cto|ceo)\b/i],
  ['academic', /科学家|博士|\bdoctorate\b/i],
];
const researchOutput = /论文|发表|\b(?:SCI|CCF|papers?|publications?|publish(?:ed|ing)?)\b/i;
const researchContext = /期刊|学术|课题|实验室|科研|\b(?:journals?|academic|research|lab(?:orator(?:y|ies))?)\b/i;

function classifyRoleTitle(roleTitle: string): TitleCategory | undefined {
  const title = roleTitle.replace(/\([^)]*\)|（[^）]*）/g, ' ');
  const isExplicitProduct = productTitle.test(title);
  if (!isExplicitProduct && academicTitle.test(title)) return 'academic';
  if (isExplicitProduct) return 'product';
  return roleTitlePatterns.find(([, pattern]) => pattern.test(title))?.[0];
}

function resolveRoleCategory(jdText: string, fallback: RoleCategory, titleCategory?: TitleCategory): RoleCategory {
  if (titleCategory === 'finance' || titleCategory === 'campus') return 'general-function';
  if (titleCategory && titleCategory !== 'academic') return titleCategory;

  const keywords = new Set(extractJdKeywords(jdText).map((keyword) => keyword.toLowerCase()));
  let best = fallback;
  let bestScore = 0;
  for (const profile of Object.values(ROLE_CATEGORY_PROFILES)) {
    const score = [...profile.domainKeywordsZh, ...profile.domainKeywordsEn]
      .filter((keyword) => keywords.has(keyword.toLowerCase())).length;
    if (score > bestScore || (score === bestScore && profile.id === fallback)) {
      best = profile.id;
      bestScore = score;
    }
  }
  return best;
}

function recommendTemplate(role: RoleCategory, titleCategory: TitleCategory | undefined, item: BatchJdItem): string {
  if (titleCategory === 'academic' || (!titleCategory && researchOutput.test(item.jdText) && researchContext.test(item.jdText))) {
    return 'academic-research-pro';
  }
  if (titleCategory === 'finance') return 'finance-consulting-pro';
  if (titleCategory === 'campus') return 'campus-honors-pro';
  if (role === 'ai-algorithm') return 'ai-architect-pro';
  if (role === 'frontend' && /架构|\barchitect(?:ure)?\b/i.test(item.roleTitle)) return 'deedy-modern-pro';
  return getRoleCategoryProfile(role).recommendedTemplateId;
}

const severityRank = { high: 0, medium: 1, low: 2 };

class BatchJdQueueError extends Error {
  readonly code: BatchJdErrorCode;

  constructor(code: BatchJdErrorCode, message: string) {
    super(message);
    this.name = 'BatchJdQueueError';
    this.code = code;
  }
}

function analyzeItem(
  masterResume: ResumeDocument,
  currentResume: ResumeDocument,
  item: BatchJdItem,
  uiLocale?: 'zh-CN' | 'en-US',
): BatchJdAnalysisResult {
  if (typeof item.jdText !== 'string') {
    throw new BatchJdQueueError(
      'ANALYSIS_FAILED',
      uiLocale ? BATCH_JD_ERROR_MESSAGES.ANALYSIS_FAILED[uiLocale] : 'JD analysis failed.',
    );
  }
  if (!item.jdText.trim()) {
    throw new BatchJdQueueError(
      'JD_EMPTY',
      uiLocale ? BATCH_JD_ERROR_MESSAGES.JD_EMPTY[uiLocale] : 'JD is empty.',
    );
  }
  const targetProfile = currentResume.targetProfile ?? DEFAULT_TARGET_PROFILE;
  const titleCategory = classifyRoleTitle(item.roleTitle);
  const roleCategory = resolveRoleCategory(item.jdText, (masterResume.targetProfile ?? DEFAULT_TARGET_PROFILE).roleCategory, titleCategory);
  const currentDoc: ResumeDocument = {
    ...currentResume,
    targetJd: item.jdText,
    targetRole: item.roleTitle,
    targetProfile: { ...targetProfile, roleCategory, roleSubcategory: targetProfile.roleCategory === roleCategory ? targetProfile.roleSubcategory : '' },
  };
  const audit = auditResumeDocument(currentDoc);
  const gaps = analyzeJdGapWithMaster({ currentDoc, masterDoc: masterResume });
  const jdDimension = audit.dimensions.find((dimension) => dimension.key === 'jdAlignment');
  return {
    overallScore: audit.overallScore,
    jdFitScore: audit.jdMatch.hasTargetJd ? jdDimension?.score ?? 0 : 0,
    matchedKeywords: gaps.matchedKeywords,
    masterRecoverableKeywords: gaps.injectableFromMaster,
    masterExperienceRecoverableKeywords: gaps.details
      .filter((detail) => detail.status !== 'proven' && detail.masterHasExperienceEvidence)
      .map((detail) => detail.keyword),
    missingKeywords: gaps.trueMissingKeywords,
    priorityActions: [...audit.actionableChecklist]
      .sort((a, b) => severityRank[a.severity] - severityRank[b.severity])
      .slice(0, 3),
    recommendedTemplateId: recommendTemplate(roleCategory, titleCategory, item),
  };
}

export interface RunBatchJdAnalysisOptions {
  concurrency?: number;
  signal?: AbortSignal;
  /** Defaults to the master. Pass the selected draft to distinguish omitted evidence from true gaps. */
  currentResume?: ResumeDocument;
  /** Optional UI locale for localized empty/error messages; defaults to legacy English strings when omitted. */
  uiLocale?: 'zh-CN' | 'en-US';
  /** Reports transitions with the zero-based input index, before sorting. */
  onProgress?: (item: BatchJdItem, index: number, total: number) => void;
}

// Yield a browser task between reports so user input can trigger cancellation.
function yieldForAnalysis(signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, 0);
    signal?.addEventListener('abort', finish, { once: true });
  });
}

/** Cancellation returns finished results and restores unfinished rows to their original state. */
export async function runBatchJdAnalysis(
  masterResume: ResumeDocument,
  items: readonly BatchJdItem[],
  options: RunBatchJdAnalysisOptions = {},
): Promise<BatchJdItem[]> {
  const { concurrency = 1, signal, currentResume = masterResume, uiLocale, onProgress } = options;
  const rows = items.map((item) => item.status === 'analyzing' ? { ...item, status: 'pending' as const } : item);
  const total = rows.length;
  const workerCount = Math.min(total, Number.isFinite(concurrency) ? Math.max(1, Math.floor(concurrency)) : 1);
  let nextIndex = 0;

  function update(index: number, item: BatchJdItem) {
    rows[index] = item;
    onProgress?.(item, index, total);
  }

  async function work() {
    while (!signal?.aborted && nextIndex < total) {
      const index = nextIndex++;
      const original = rows[index];
      const item: BatchJdItem = {
        ...original,
        status: 'analyzing',
        updatedAt: new Date().toISOString(),
        result: undefined,
        errorCode: undefined,
        errorMessage: undefined,
      };
      update(index, item);
      await yieldForAnalysis(signal);
      if (signal?.aborted) {
        update(index, original);
        return;
      }

      let finished: BatchJdItem;
      try {
        finished = {
          ...item,
          status: 'done',
          result: analyzeItem(masterResume, currentResume, item, uiLocale),
        };
      } catch (error) {
        const errorCode: BatchJdErrorCode =
          error instanceof BatchJdQueueError ? error.code : 'ANALYSIS_FAILED';
        finished = {
          ...item,
          status: 'error',
          errorCode,
          errorMessage:
            error instanceof Error
              ? error.message
              : uiLocale
                ? BATCH_JD_ERROR_MESSAGES.ANALYSIS_FAILED[uiLocale]
                : 'JD analysis failed.',
        };
      }
      update(index, { ...finished, updatedAt: new Date().toISOString() });
    }
  }

  await Promise.all(Array.from({ length: workerCount }, work));
  return rows.sort((a, b) => (b.result?.jdFitScore ?? -1) - (a.result?.jdFitScore ?? -1));
}

const DEFAULT_BATCH_SECTION_ORDER = [
  'summary',
  'experience',
  'projects',
  'skills',
  'education',
  'certifications',
] as const;

function cloneTailoredResume(masterResume: ResumeDocument, item: BatchJdItem, id: string, updatedAt: string): ResumeDocument {
  const cloned = structuredClone(masterResume);
  delete cloned.interviewPrep;
  const title = [item.company.trim(), item.roleTitle.trim()].filter(Boolean).join(' · ') || masterResume.title;
  const profile = cloned.targetProfile ?? DEFAULT_TARGET_PROFILE;
  const roleCategory = resolveRoleCategory(item.jdText, profile.roleCategory, classifyRoleTitle(item.roleTitle));
  return {
    ...cloned,
    id,
    title,
    targetRole: item.roleTitle.trim(),
    targetJd: item.jdText,
    targetProfile: { ...profile, roleCategory, roleSubcategory: profile.roleCategory === roleCategory ? profile.roleSubcategory : '' },
    updatedAt,
  };
}

/** Produces a document and index metadata for the caller's edition-gated library write. */
export function buildTailoredDocumentFromJd(masterResume: ResumeDocument, item: BatchJdItem): {
  doc: ResumeDocument;
  meta: ResumeDocMetaPatch;
  masterRecoverableKeywords: string[];
} {
  const doc = cloneTailoredResume(masterResume, item, createStableId('tailored'), new Date().toISOString());
  return {
    doc,
    meta: {
      title: doc.title,
      role: 'tailored',
      parentId: masterResume.id,
      targetJobTitle: doc.targetRole,
      sourceQueueItemId: item.id,
      updatedAt: doc.updatedAt,
    },
    masterRecoverableKeywords: [...(item.result?.masterRecoverableKeywords ?? [])],
  };
}

export interface TailoredResumeSourceMeta {
  parentId: string;
  sourceQueueItemId: string;
  company: string;
  roleTitle: string;
  jdHash: string;
}

export interface TailoredResumeDerivation {
  doc: ResumeDocument;
  appliedTemplateId: string;
  recommendedPreviewTemplateId: string;
  recoveredEvidenceCount: number;
  recoveredNotes: string[];
  sourceMeta: TailoredResumeSourceMeta;
}

/** Local, repeatable derivation. The caller controls the edition-gated library write. */
export function deriveTailoredResumeFromQueueItem(
  masterDoc: ResumeDocument,
  item: BatchJdQueueItem,
  options?: { applyRecommendedTemplate?: boolean; allowProTemplate?: boolean; injectMasterEvidence?: boolean },
): TailoredResumeDerivation {
  const id = `tailored-${computeDeterministicHash(masterDoc.id).toString(16)}-${item.id}`;
  const doc = cloneTailoredResume(masterDoc, item, item.tailoredDocId || id, item.updatedAt);
  const inferred = inferTargetProfileFromContent({ targetRole: doc.targetRole });
  const titleCategory = classifyRoleTitle(doc.targetRole);
  if (inferred.careerStage !== DEFAULT_TARGET_PROFILE.careerStage) {
    doc.targetProfile.careerStage = inferred.careerStage;
  } else if (titleCategory === 'campus') {
    doc.targetProfile.careerStage = 'campus-grad';
  }
  if (inferred.careerStage === 'campus-intern') doc.targetProfile.roleLevel = 'intern';
  else if (inferred.careerStage === 'campus-grad' || titleCategory === 'campus') doc.targetProfile.roleLevel = 'junior';
  if (!doc.targetProfile.roleSubcategory && inferred.roleCategory === doc.targetProfile.roleCategory) {
    doc.targetProfile.roleSubcategory = inferred.roleSubcategory;
  }

  const recommended = getTemplateById(item.result?.recommendedTemplateId || recommendTemplate(doc.targetProfile.roleCategory, titleCategory, item));
  const current = getTemplateById(doc.layout.templateId);
  const isAllowed = (tier: typeof current.tier) => tier === 'community' || options?.allowProTemplate === true;
  const applied = options?.applyRecommendedTemplate !== false && isAllowed(recommended.tier)
    ? recommended
    : isAllowed(current.tier) ? current : getTemplateById('ats-standard');
  if (applied.id !== doc.layout.templateId) {
    const userOrder = doc.layout.sectionOrder;
    const hasCustomSectionOrder =
      Array.isArray(userOrder) &&
      userOrder.length > 0 &&
      userOrder.join(',') !== DEFAULT_BATCH_SECTION_ORDER.join(',') &&
      userOrder.join(',') !== current.recommendedSectionOrder.join(',');
    doc.layout = {
      ...doc.layout,
      templateId: applied.id,
      accentColor: applied.defaultAccent,
      sectionOrder: hasCustomSectionOrder ? [...userOrder] : [...applied.recommendedSectionOrder],
    };
  }

  // The clone already retains master's prose; report only revalidated coverage absent from the analyzed draft.
  const recoverable = new Set(item.result?.masterExperienceRecoverableKeywords ?? item.result?.masterRecoverableKeywords);
  const recoveredNotes = options?.injectMasterEvidence !== false && recoverable.size > 0
    ? analyzeJdGapWithMaster({ currentDoc: doc }).details.flatMap((detail) => {
        const source = detail.provenSources?.[0];
        if (!recoverable.has(detail.keyword) || !source) return [];
        const location = source.bulletIndex === undefined ? '项目概述' : `第 ${source.bulletIndex + 1} 条`;
        return [`${detail.keyword}：${source.entryTitle} · ${location}`];
      })
    : [];

  return {
    doc,
    appliedTemplateId: applied.id,
    recommendedPreviewTemplateId: recommended.id,
    recoveredEvidenceCount: recoveredNotes.length,
    recoveredNotes,
    sourceMeta: {
      parentId: masterDoc.id,
      sourceQueueItemId: item.id,
      company: item.company.trim(),
      roleTitle: item.roleTitle.trim(),
      jdHash: computeDeterministicHash(item.jdText.trim()).toString(16).padStart(8, '0'),
    },
  };
}
