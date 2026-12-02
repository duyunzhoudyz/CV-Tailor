import {
  DEFAULT_TARGET_PROFILE,
  type ResumeDocument,
  type ResumeSectionKey,
  normalizeResumeDocument,
} from '../core/resumeSchema';
import { getRoleCategoryProfile } from './careerProfiles';
import {
  extractJobMetadataFromJd,
  parseTieredJdRequirements,
} from './jdGapAnalyzer';
import { isPredominantlyChinese, resolveLocalizedResumeView } from './localizedView';
import {
  CONTRACT_STRONG_ACTION_VERBS,
  CONTRACT_WEAK_LEAD_PREFIXES,
  METRIC_PLACEHOLDER_REGEX,
  evaluateContractStrongLead,
  getContractColumnLengthPolicy,
  isMostlyEnglishBullet,
} from './methodologyContract';
import type { AuditTargetRef, ResumeAuditReport } from './resumeAuditEngine';
import { matchesTechTerm } from './techLexicon';

export interface RecruiterSkimCheck {
  id:
    | 'headline-snap'
    | 'top-fold-metrics'
    | 'top-fold-jd-hooks'
    | 'left-edge-verbs'
    | 'visual-wall-compliance';
  label: string;
  status: 'pass' | 'warn' | 'fail';
  badge: string;
  detail: string;
  targetRef?: AuditTargetRef;
}

export interface LeftEdgeLeadItem {
  bulletId: string;
  leadText: string;
  isStrongLead: boolean;
  section?: 'experience' | 'projects';
  parentTitle?: string;
}

export interface RecruiterSkimReport {
  skimScore: number; // 0..100
  estimatedDecision: 'strong-hook' | 'borderline' | 'high-bounce-risk';
  topFoldMetricTokens: string[];
  topFoldMatchedMustKeywords: string[];
  leftEdgeLeadStream: LeftEdgeLeadItem[];
  wallOfTextBulletIds: string[];
  hasForeignAvatarWarning: boolean;
  isMultiColumn: boolean;
  checks: RecruiterSkimCheck[];
}

export interface EvaluateRecruiterSkimOptions {
  activeTemplateId?: string;
  locale?: 'zh-CN' | 'en-US';
}

export interface TemplateColumnLengthPolicy {
  isMultiColumn: boolean;
  /** Prompt #2/#3 统一生成天花板（只设上限不设硬下限防凑字） */
  bulletMaxZhChars: number;
  bulletMaxEnWords: number;
  summaryMaxZhChars: number;
  summaryMaxEnWords: number;
  /** 6 秒扫读视觉墙（>2.5 行）告警阈值 */
  wallThresholdZhChars: number;
  wallThresholdEnWords: number;
}

/**
 * Shared column-width & character ceiling resolver backed by `getTemplateManifest`.
 * Dual-column: ZH ≤ 64 chars / EN ≤ 32 words; Single-column: ZH ≤ 84 chars / EN ≤ 35 words;
 * Summary: ZH ≤ 120 chars / EN ≤ 65 words.
 */
export function getTemplateColumnLengthPolicy(templateId?: string): TemplateColumnLengthPolicy {
  const contract = getContractColumnLengthPolicy(templateId);
  return {
    isMultiColumn: contract.isMultiColumn,
    bulletMaxZhChars: contract.bulletMaxZhChars,
    bulletMaxEnWords: contract.bulletMaxEnWords,
    summaryMaxZhChars: contract.summaryMaxZhChars,
    summaryMaxEnWords: contract.summaryMaxEnWords,
    wallThresholdZhChars: contract.wallThresholdZhChars,
    wallThresholdEnWords: contract.wallThresholdEnWords,
  };
}

export const WEAK_LEAD_PREFIXES: readonly string[] = CONTRACT_WEAK_LEAD_PREFIXES;

export const STRONG_LEAD_VERBS: readonly string[] = CONTRACT_STRONG_ACTION_VERBS;

const GENERIC_HEADLINE_PLACEHOLDERS = /^(?:个人简历|求职简历|简历|resume|cv|curriculum vitae|应届毕业生|求职者|待业)$/i;

const HEADLINE_GENERIC_STOPWORDS = new Set([
  '高级',
  '资深',
  '中级',
  '初级',
  '专家',
  '实习',
  '工程师',
  '开发',
  '研发',
  '经理',
  '专员',
  '负责人',
  'senior',
  'junior',
  'staff',
  'lead',
  'principal',
  'engineer',
  'developer',
  'manager',
  'specialist',
  'intern',
  'and',
  'the',
  'of',
  'for',
]);

const ROLE_CATEGORY_HEADLINE_TOKENS: Record<string, string[]> = {
  backend: ['后端', '服务端', '架构', '分布式', '系统', '云原生', 'java', 'go', 'golang', 'python', 'rust', 'c++', 'backend', 'server', 'infra', 'platform', 'distributed', 'sre', 'devops'],
  frontend: ['前端', '全栈', '客户端', '移动端', 'web', 'react', 'vue', 'typescript', 'javascript', 'ai', 'frontend', 'full-stack', 'fullstack', 'ui', 'design engineer'],
  'ai-algorithm': ['算法', 'ai', '大模型', 'llm', '机器学习', '深度学习', '数据科学', 'nlp', 'cv', 'rag', 'agent', 'algorithm', 'ml', 'machine learning', 'research', 'scientist', 'data'],
  product: ['产品', '商业化', '增长', '策略', 'pm', 'product', 'growth', 'monetization', 'saas', 'b2b'],
  design: ['设计', '交互', '体验', '视觉', 'ui', 'ux', 'design', 'designer', 'visual', 'brand', 'motion'],
  operations: ['运营', '增长', '市场', '营销', '商业', '渠道', '电商', 'operations', 'marketing', 'growth', 'gtm'],
  management: ['总监', '管理', '负责人', '架构师', '技术管理', 'vp', 'cto', 'gm', 'director', 'head', 'lead', 'manager', 'pmo'],
  'general-function': ['hr', 'hrbp', '财务', '法务', '咨询', '审计', '供应链', '运营', '风控', 'finance', 'legal', 'consulting', 'hrbp', 'analyst', 'supply'],
  'general-business': ['医师', '医生', '教师', '讲师', '工程师', '顾问', '主管', '经理', '质量', '项目', '交付', '临床', '教研', '制造', 'specialist', 'consultant', 'coordinator', 'engineer', 'physician', 'doctor', 'teacher', 'instructor', 'lead'],
};

// Matches meaningful metric anchors in top fold (including GPA 3.8/4.0, rankings, KPI deltas, and cross-industry units) while excluding ordinals (第1项), resolutions (1920x1080), hex, K8s/5G/4K, and plain years/ranges.
const METRIC_ANCHOR_GLOBAL_REGEX =
  /(?:(?:P9[059]|LCP|INP|CLS|FCP|TTFT|TPOT|SLA|NPS|ROI|ROAS|CTR|CVR|ARR|MRR|GMV|DAU|MAU|QPS|TPS|RPS|FPS|AUC|NDCG|IRR|EBITDA|CPK|OEE|IF)\s*(?:延迟|耗时)?\s*(?:由|从)?\s*\d+(?:\.\d+)?\s*(?:ms\b|s\b|%|％|万\+?|k\b|K\b|M\b|B\b|pp\b|pt\b|bps\b)?(?:\s*(?:->|→|至|到|降至|降到|提至|提升至|缩短至)\s*\d+(?:\.\d+)?\s*(?:ms\b|s\b|%|％|万\+?|k\b|K\b|M\b|B\b|pp\b|pt\b|bps\b)?)?)|(?:(?:GPA\s*[:：]?\s*)?\d\.\d{1,2}\s*\/\s*[45](?:\.0+)?)|(?:[¥￥$€]\s*\d+(?:\.\d+)?\s*[kKmMbBwW万亿]?)|(?:(?<!第\s*|[A-Za-z\d.])\d+(?:\.\d+)?\s*(?:ms\b|s\b|秒|分钟|小时|天|%|％|万元|亿元|元|万|亿|k\b|K\b|M\b|例|台|床|篇|课时|mm\b|μm\b|bps\b)\s*(?:->|→|至|到|降至|降到|提至|提升至|缩短至)\s*\d+(?:\.\d+)?\s*(?:ms\b|s\b|秒|分钟|小时|天|%|％|万元|亿元|元|万|亿|k\b|K\b|M\b|例|台|床|篇|课时|mm\b|μm\b|bps\b)?)|(?:(?:日活|月活|并发|覆盖|支撑|服务|团队|管理|管床|病床|床位|带队|接诊|主刀|授课|发表|主持)\s*\d+(?:\.\d+)?\s*(?:\+|万\+?|亿|k\b|K\b|M\b|人|人次|个|条|家|例|台|张|床|篇|项|课时)?)|(?:(?<!第\s*|[A-Za-z\d.])\d+(?:\.\d+)?\s*(?:%|％|pp\b|pt\b|ms\b|秒|倍|(?:x|X)\b(?![0-9A-Fa-f])|万元|亿元|元|万\+?|亿|k\+|K\+|M\+|QPS\b|TPS\b|Stars\b|bps\b))|(?:(?<!第\s*|[A-Za-z\d.])\d+(?:\.\d+)?\s*\+?\s*(?:人次|人|例|台|张?(?:病床|床位)|床|篇|项|件|份|单|家|户|座|课时|节课|节(?!日|假)|(?:mm|μm|um)\b|㎡|平方米|万平|吨|万?公里|km\b|天))|(?:(?<!第\s*|[A-Za-z\d.])\d+\+\s*(?:团队|成员|人|工程师|服务|组件|产品线|engineers?|users?|teams?|services?))|(?:Top\s*\d+%?|前\s*\d+%|零故障|零事故|零差错|零工伤|零投诉|零违章|\b(?:SCI(?:\s*一区|\s*Q[1-4])?|SSCI|CSSCI|NSFC)\b|国自然|一等奖学金|国家奖学金)/gi;

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function extractHeadlineTokens(raw: string): string[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];
  const tokens: string[] = [];
  const enTokens = cleaned.match(/[A-Za-z][A-Za-z0-9+#.-]*/g) || [];
  for (const t of enTokens) {
    const lower = t.toLowerCase();
    if (lower.length >= 2 && !HEADLINE_GENERIC_STOPWORDS.has(lower)) {
      tokens.push(lower);
    }
  }
  const zhChunks = cleaned.match(/[\u4e00-\u9fff]{2,}/g) || [];
  for (const chunk of zhChunks) {
    // Emit 2-char domain windows + full chunk so "高级前端架构师" matches "高级前端与 AI 应用工程师" via "前端"
    tokens.push(chunk);
    for (let i = 0; i <= chunk.length - 2; i += 1) {
      const bi = chunk.slice(i, i + 2);
      if (!HEADLINE_GENERIC_STOPWORDS.has(bi)) {
        tokens.push(bi);
      }
    }
  }
  return Array.from(new Set(tokens));
}

function extractMetricAnchorsFromText(rawText: string): string[] {
  const sanitized = rawText
    .replace(METRIC_PLACEHOLDER_REGEX, ' ')
    .replace(/(?<!\d)(?:19|20)\d{2}\s*(?:年\s*)?(?:[-~～–—至到]\s*(?:19|20)\d{2}\s*年?|年)/g, ' ')
    .replace(/\b(?:19|20)\d{2}(?:\.\d{1,2})?\b/g, ' ')
    .replace(/\b0[xX][0-9A-Fa-f]+\b/g, ' ')
    .replace(/\b\d+\s*[xX×]\s*\d+(?:\s*[xX×]\s*\d+)?\b/g, ' ')
    .replace(/\b(?:K8s|K3s|i18n|l10n|a11y|W3C|H5|B2B|B2C|C2C|O2O|S3|EC2|[23456]G|[248]K|1080[pP]|720[pP]|480[pP])\b/gi, ' ')
    .replace(
      /\b(?:React|Vue|Next\.js|Node\.js|Java|Python|Go|ES|HTML|CSS|HTTP|CET|iPhone|iPad|Android|iOS|JDK|PHP)\s*[-]?\s*\d+(?:\.\d+)?[A-Za-z]?\b/gi,
      ' '
    );

  const matches = sanitized.match(METRIC_ANCHOR_GLOBAL_REGEX) || [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of matches) {
    const token = raw.replace(/\s+/g, ' ').trim();
    if (!token || token.length < 2) continue;
    // Skip standalone years or tiny bare durations without achievement value
    if (/^(?:19|20)\d{2}$/.test(token)) continue;
    const normKey = token.toLowerCase();
    if (!seen.has(normKey)) {
      seen.add(normKey);
      out.push(token);
    }
  }
  return out;
}

function extractLeadText(text: string, isEnDoc: boolean): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  if (!isPredominantlyChinese(trimmed) && (isEnDoc || isMostlyEnglishBullet(trimmed))) {
    const words = trimmed.split(/\s+/).filter(Boolean);
    return words.slice(0, 2).join(' ');
  }
  const compact = trimmed.replace(/\s+/g, '');
  return compact.slice(0, 5);
}

interface OrderedBulletItem {
  bulletId: string;
  section: 'experience' | 'projects';
  parentId: string;
  parentTitle: string;
  text: string;
}

const DEFAULT_SKIM_SECTION_ORDER: readonly ResumeSectionKey[] = [
  'summary',
  'experience',
  'projects',
  'skills',
  'education',
  'certifications',
];

/**
 * Mirrors ResumeSheetRenderer / AtsXrayInspector's `getEffectiveSectionOrder(doc)`:
 * preserves the exact user-configured `doc.layout.sectionOrder` without re-injecting hidden sections.
 */
function resolveEffectiveSectionOrder(doc: ResumeDocument): ResumeSectionKey[] {
  const sourceOrder = Array.isArray(doc.layout.sectionOrder)
    ? doc.layout.sectionOrder
    : DEFAULT_SKIM_SECTION_ORDER;
  const seen = new Set<ResumeSectionKey>();
  const ordered: ResumeSectionKey[] = [];
  for (const key of sourceOrder) {
    if (DEFAULT_SKIM_SECTION_ORDER.includes(key) && !seen.has(key)) {
      seen.add(key);
      ordered.push(key);
    }
  }
  return ordered;
}

function collectOrderedBullets(
  doc: ResumeDocument,
  effectiveOrder: readonly ResumeSectionKey[],
): OrderedBulletItem[] {
  const expPos = effectiveOrder.indexOf('experience');
  const projPos = effectiveOrder.indexOf('projects');
  const includeExp = expPos !== -1;
  const includeProj = projPos !== -1;
  const projectsFirst = includeProj && (!includeExp || projPos < expPos);

  const expBullets: OrderedBulletItem[] = includeExp
    ? doc.experience.flatMap((exp) =>
        exp.bullets.map((b) => ({
          bulletId: b.id,
          section: 'experience' as const,
          parentId: exp.id,
          parentTitle: [exp.company, exp.role].filter(Boolean).join(' · '),
          text: b.text,
        })),
      )
    : [];
  const projBullets: OrderedBulletItem[] = includeProj
    ? doc.projects.flatMap((proj) =>
        proj.bullets.map((b) => ({
          bulletId: b.id,
          section: 'projects' as const,
          parentId: proj.id,
          parentTitle: proj.name,
          text: b.text,
        })),
      )
    : [];

  return projectsFirst ? [...projBullets, ...expBullets] : [...expBullets, ...projBullets];
}

/**
 * Pure deterministic 6-second recruiter skim readability evaluator.
 * Evaluates top-fold 38% (112mm) visual hooks, F-pattern left-edge verb stream,
 * headline clarity, JD must-have hooks, >2.5-line walls of text, and international anti-bias photo norm.
 */
export function evaluateRecruiterSkimReadability(
  rawDoc: ResumeDocument,
  audit: ResumeAuditReport,
  options?: EvaluateRecruiterSkimOptions
): RecruiterSkimReport {
  const doc = normalizeResumeDocument(resolveLocalizedResumeView(rawDoc));
  const uiLocale = options?.locale ?? 'zh-CN';
  const isEn = uiLocale === 'en-US';
  const profile = doc.targetProfile || DEFAULT_TARGET_PROFILE;
  const roleProfile = getRoleCategoryProfile(profile.roleCategory);
  const resolvedTemplateId = options?.activeTemplateId || doc.layout.templateId;
  const columnPolicy = getTemplateColumnLengthPolicy(resolvedTemplateId);
  const { isMultiColumn } = columnPolicy;

  const effectiveOrder = resolveEffectiveSectionOrder(doc);
  const summaryVisible = effectiveOrder.includes('summary');
  const eduPos = effectiveOrder.indexOf('education');
  const expPos = effectiveOrder.indexOf('experience');
  const projPos = effectiveOrder.indexOf('projects');
  const educationInTopFold =
    eduPos !== -1 &&
    (eduPos <= 1 ||
      ((expPos === -1 || eduPos < expPos) && (projPos === -1 || eduPos < projPos)));

  const orderedBullets = collectOrderedBullets(doc, effectiveOrder);
  const topFoldBullets = orderedBullets.slice(0, 3);
  const leftEdgeBullets = orderedBullets.slice(0, 6);

  const bulletDiagMap = new Map(audit.bulletDiagnostics.map((d) => [d.bulletId, d]));

  let score = 100;
  const checks: RecruiterSkimCheck[] = [];

  // ---------------------------------------------------------------------------
  // 1. Headline 1-second snap check ('headline-snap')
  // ---------------------------------------------------------------------------
  const headline = doc.basics.headline.trim();
  const jdMeta = doc.targetJd.trim() ? extractJobMetadataFromJd(doc.targetJd) : { role: '', company: '', jobId: '' };
  const effectiveTargetRole = (doc.targetRole || jdMeta.role || '').trim();
  const lowerHeadline = headline.toLowerCase();

  if (!headline || GENERIC_HEADLINE_PLACEHOLDERS.test(headline)) {
    score -= 22;
    checks.push({
      id: 'headline-snap',
      label: isEn ? '1-Second Headline Clarity' : '头衔 1 秒秒懂校验',
      status: 'fail',
      badge: isEn ? 'Missing / Generic' : '空缺或泛化',
      detail: isEn
        ? effectiveTargetRole
          ? `Headline is missing or too generic for a 6-second skim. Align it directly with "${effectiveTargetRole}".`
          : 'Headline is missing or generic; recruiters need to identify your exact role and seniority in the first second.'
        : effectiveTargetRole
          ? `职业头衔为空或过于泛化，HR 首秒无法定位职级与方向；建议一键对齐为「${effectiveTargetRole}」。`
          : '职业头衔为空或过于泛化，HR 首秒无法快速判断岗位方向，建议填写「职级 + 目标岗位 + 核心方向」。',
      targetRef: { section: 'basics' },
    });
  } else {
    const targetTokens = extractHeadlineTokens(effectiveTargetRole);
    const roleHints = ROLE_CATEGORY_HEADLINE_TOKENS[profile.roleCategory] || [];
    const matchesTargetRole =
      targetTokens.length > 0 &&
      targetTokens.some((tok) => lowerHeadline.includes(tok.toLowerCase()));
    const matchesRoleCategory = roleHints.some((hint) => lowerHeadline.includes(hint.toLowerCase()));

    if (effectiveTargetRole && !matchesTargetRole && !matchesRoleCategory) {
      score -= 14;
      checks.push({
        id: 'headline-snap',
        label: isEn ? '1-Second Headline Clarity' : '头衔 1 秒秒懂校验',
        status: 'warn',
        badge: isEn ? 'Role mismatch' : '与目标岗错位',
        detail: isEn
          ? `Headline "${headline}" diverges from target role "${effectiveTargetRole}". Mirror key role wording for immediate recognition.`
          : `当前头衔「${headline}」与目标岗位「${effectiveTargetRole}」核心词存在错位，建议靠拢目标岗位标准命名。`,
        targetRef: { section: 'basics' },
      });
    } else if (headline.length > 48) {
      score -= 6;
      checks.push({
        id: 'headline-snap',
        label: isEn ? '1-Second Headline Clarity' : '头衔 1 秒秒懂校验',
        status: 'warn',
        badge: isEn ? 'Too verbose' : '头衔偏长',
        detail: isEn
          ? `Headline has ${headline.length} chars; tighten it under 40 chars so recruiters parse your focus in one glance.`
          : `头衔共 ${headline.length} 字略显冗长，建议压缩至 24 字内聚焦「职级 + 核心岗位」。`,
        targetRef: { section: 'basics' },
      });
    } else {
      checks.push({
        id: 'headline-snap',
        label: isEn ? '1-Second Headline Clarity' : '头衔 1 秒秒懂校验',
        status: 'pass',
        badge: isEn ? 'Instant match' : '1 秒秒懂',
        detail: isEn
          ? `Headline "${headline}" cleanly signals your target direction (${effectiveTargetRole || roleProfile.label}).`
          : `头衔「${headline}」与目标方向（${effectiveTargetRole || roleProfile.label}）高度一致，首秒即可建立清晰印象。`,
        targetRef: { section: 'basics' },
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Top-fold 112mm (top 38%) numeric eye-catching anchors ('top-fold-metrics')
  // ---------------------------------------------------------------------------
  const topFoldEducationLines = educationInTopFold
    ? doc.education.map((ed) =>
        [ed.school, ed.degree, ed.major, ed.gpa ? `GPA ${ed.gpa}` : '', ed.honors || '']
          .filter(Boolean)
          .join(' '),
      )
    : [];
  const topFoldMetricSource = [
    ...(summaryVisible ? [doc.basics.summary] : []),
    ...topFoldEducationLines,
    ...topFoldBullets.map((b) => b.text),
  ].join('\n');
  const topFoldMetricTokens = extractMetricAnchorsFromText(topFoldMetricSource).slice(0, 10);

  const firstUnquantifiedTopBullet = topFoldBullets.find(
    (b) => extractMetricAnchorsFromText(b.text).length === 0
  );
  const topFoldMetricTargetRef: AuditTargetRef =
    summaryVisible && !doc.basics.summary.trim()
      ? { section: 'basics' }
      : firstUnquantifiedTopBullet
        ? {
            section: firstUnquantifiedTopBullet.section,
            itemId: firstUnquantifiedTopBullet.parentId,
            bulletId: firstUnquantifiedTopBullet.bulletId,
          }
        : educationInTopFold && doc.education.length > 0
          ? { section: 'education', itemId: doc.education[0].id }
          : { section: summaryVisible ? 'basics' : 'experience' };

  if (topFoldMetricTokens.length >= 3) {
    checks.push({
      id: 'top-fold-metrics',
      label: isEn ? 'Top-Fold (38%) Quantified Anchors' : '首屏 112mm 数字吸睛锚点',
      status: 'pass',
      badge: isEn ? `${topFoldMetricTokens.length} anchors` : `${topFoldMetricTokens.length} 处数字锚点`,
      detail: isEn
        ? `Captured ${topFoldMetricTokens.length} quantified proofs in the top 38% fold (${topFoldMetricTokens.slice(0, 4).join(', ')}).`
        : `首屏黄金区（总结 + 前 3 条核心要点）成功捕获 ${topFoldMetricTokens.length} 处量化数字战绩，能迅速锁住 HR 视线。`,
      targetRef: topFoldMetricTargetRef,
    });
  } else if (topFoldMetricTokens.length >= 1) {
    score -= 10;
    checks.push({
      id: 'top-fold-metrics',
      label: isEn ? 'Top-Fold (38%) Quantified Anchors' : '首屏 112mm 数字吸睛锚点',
      status: 'warn',
      badge: isEn ? `Only ${topFoldMetricTokens.length} anchors` : `仅 ${topFoldMetricTokens.length} 处锚点`,
      detail: isEn
        ? `Only ${topFoldMetricTokens.length} metric anchor(s) appear in the top fold; add at least 3 concrete numbers (%, ms, scale) above the 112mm fold.`
        : `首屏仅检出 ${topFoldMetricTokens.length} 处数字战绩（建议 ≥ 3 处）；请把最硬核的量化成果提炼至个人总结与首段前 3 条。`,
      targetRef: topFoldMetricTargetRef,
    });
  } else {
    score -= 22;
    checks.push({
      id: 'top-fold-metrics',
      label: isEn ? 'Top-Fold (38%) Quantified Anchors' : '首屏 112mm 数字吸睛锚点',
      status: 'fail',
      badge: isEn ? '0 metrics above fold' : '首屏零数字战绩',
      detail: isEn
        ? 'No quantified metrics detected in the top 38% summary or opening 3 bullets. Recruiters skim numbers first—surface your strongest KPI immediately.'
        : '首屏个人总结与前 3 条要点均未检出可验证量化数字，6 秒扫读极易划走；请优先补充前后对比数据或业务规模。',
      targetRef: topFoldMetricTargetRef,
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Top-fold JD must-have hooks ('top-fold-jd-hooks')
  // ---------------------------------------------------------------------------
  const tieredJd = parseTieredJdRequirements(doc.targetJd, profile.roleCategory, doc);
  const mustHaveKeywords =
    tieredJd.mustHaveKeywords.length > 0
      ? tieredJd.mustHaveKeywords
      : audit.jdMatch.mustHaveKeywords;

  const skillsInTopTwo = effectiveOrder.indexOf('skills') !== -1 && effectiveOrder.indexOf('skills') <= 1;
  const certsInTopTwo =
    effectiveOrder.indexOf('certifications') !== -1 && effectiveOrder.indexOf('certifications') <= 1;
  const firstExp = expPos !== -1 ? doc.experience[0] : undefined;
  const firstProj = projPos !== -1 ? doc.projects[0] : undefined;

  const topFoldJdCorpus = [
    doc.basics.headline,
    ...(summaryVisible ? [doc.basics.summary] : []),
    ...(educationInTopFold
      ? doc.education.flatMap((ed) => [ed.school, ed.degree, ed.major, ed.gpa || '', ed.honors || ''])
      : []),
    firstExp ? `${firstExp.role} ${firstExp.techStack.join(' ')}` : '',
    firstProj ? `${firstProj.name} ${firstProj.summary || ''} ${firstProj.techStack.join(' ')}` : '',
    ...topFoldBullets.map((b) => b.text.replace(METRIC_PLACEHOLDER_REGEX, '')),
    ...(skillsInTopTwo ? doc.skills.flatMap((s) => [s.category, ...s.items]) : []),
    ...(certsInTopTwo ? doc.certifications : []),
  ].join(' \n ');

  const matchesTopFoldKeyword = (kw: string): boolean =>
    matchesTechTerm(topFoldJdCorpus, kw, {
      roleCategory: profile.roleCategory,
      allowSynonyms: true,
    });

  const topFoldMatchedMustKeywords = mustHaveKeywords.filter(matchesTopFoldKeyword);

  if (mustHaveKeywords.length === 0) {
    score -= 6;
    checks.push({
      id: 'top-fold-jd-hooks',
      label: isEn ? 'Top-Fold JD Must-Have Hooks' : '首屏 JD 核心钩子',
      status: 'warn',
      badge: isEn ? 'No JD pasted' : '未配置目标 JD',
      detail: isEn
        ? 'No target JD configured. Paste a job description under Edit -> Target Role & JD to inspect top-fold must-have keyword coverage.'
        : '尚未粘贴目标岗位 JD；在左侧「定位·JD」填入招聘要求后，可精确检测首屏前 38% 对硬门槛词的钩子覆盖。',
      targetRef: { section: 'target' },
    });
  } else {
    const passThreshold = Math.min(3, Math.max(1, Math.ceil(mustHaveKeywords.length * 0.5)));
    if (topFoldMatchedMustKeywords.length >= passThreshold) {
      checks.push({
        id: 'top-fold-jd-hooks',
        label: isEn ? 'Top-Fold JD Must-Have Hooks' : '首屏 JD 核心钩子',
        status: 'pass',
        badge: isEn
          ? `${topFoldMatchedMustKeywords.length}/${mustHaveKeywords.length} hit`
          : `命中 ${topFoldMatchedMustKeywords.length}/${mustHaveKeywords.length} 硬词`,
        detail: isEn
          ? `Top-fold surfaces ${topFoldMatchedMustKeywords.length} must-have JD hooks (${topFoldMatchedMustKeywords.slice(0, 5).join(', ')}).`
          : `首屏黄金区已直接呈现 ${topFoldMatchedMustKeywords.length} 个 JD 硬门槛词（${topFoldMatchedMustKeywords.slice(0, 5).join('、')}），契合度一目了然。`,
        targetRef: { section: 'basics' },
      });
    } else if (topFoldMatchedMustKeywords.length >= 1) {
      score -= 10;
      const missingPreview = mustHaveKeywords
        .filter((kw) => !topFoldMatchedMustKeywords.includes(kw))
        .slice(0, 4)
        .join(isEn ? ', ' : '、');
      checks.push({
        id: 'top-fold-jd-hooks',
        label: isEn ? 'Top-Fold JD Must-Have Hooks' : '首屏 JD 核心钩子',
        status: 'warn',
        badge: isEn
          ? `${topFoldMatchedMustKeywords.length}/${mustHaveKeywords.length} hit`
          : `仅中 ${topFoldMatchedMustKeywords.length}/${mustHaveKeywords.length} 词`,
        detail: isEn
          ? `Only ${topFoldMatchedMustKeywords.length} must-have keyword(s) appear above the fold. Pull real proof for ${missingPreview} into your summary or opening bullets.`
          : `首屏仅命中 ${topFoldMatchedMustKeywords.length} 个硬门槛词；若具备真实经验，建议将「${missingPreview}」前移至总结或首段要点。`,
        targetRef: { section: 'basics' },
      });
    } else {
      score -= 20;
      const missingPreview = mustHaveKeywords.slice(0, 4).join(isEn ? ', ' : '、');
      checks.push({
        id: 'top-fold-jd-hooks',
        label: isEn ? 'Top-Fold JD Must-Have Hooks' : '首屏 JD 核心钩子',
        status: 'fail',
        badge: isEn ? '0 hooks above fold' : '首屏零硬词钩子',
        detail: isEn
          ? `None of the JD must-have keywords (${missingPreview}) appear in the top 38% fold—high risk of instant rejection.`
          : `首屏黄金区未出现任何 JD 硬门槛关键词（如 ${missingPreview}），HR 极易判定不匹配而直接跳过。`,
        targetRef: { section: 'basics' },
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 4. F-pattern left-edge opening verb stream ('left-edge-verbs')
  // ---------------------------------------------------------------------------
  const isEnContentDoc = doc.locale === 'en-US';
  const leftEdgeLeadStream: LeftEdgeLeadItem[] = leftEdgeBullets.map((item) => {
    const trimmed = item.text.trim();
    const leadText = extractLeadText(trimmed, isEnContentDoc);
    const diag = bulletDiagMap.get(item.bulletId);
    const startsStrong = evaluateContractStrongLead(
      trimmed,
      roleProfile.extraStrongVerbs,
      Boolean(diag?.startsWithWeakVerb),
    );

    return {
      bulletId: item.bulletId,
      leadText,
      isStrongLead: startsStrong,
      section: item.section,
      parentTitle: item.parentTitle,
    };
  });

  const strongLeadCount = leftEdgeLeadStream.filter((item) => item.isStrongLead).length;
  const firstWeakLead = leftEdgeLeadStream.find((item) => !item.isStrongLead);
  const firstWeakLeadBullet = firstWeakLead
    ? leftEdgeBullets.find((b) => b.bulletId === firstWeakLead.bulletId)
    : undefined;

  if (leftEdgeLeadStream.length === 0) {
    score -= 18;
    checks.push({
      id: 'left-edge-verbs',
      label: isEn ? 'F-Pattern Left-Edge Verbs' : 'F 型左缘首词流力度',
      status: 'fail',
      badge: isEn ? 'No bullets' : '暂无要点',
      detail: isEn
        ? 'No experience or project bullets found to scan along the left F-pattern edge.'
        : '尚未添加工作或项目要点，无法形成 F 型左缘强动词扫描流。',
      targetRef: { section: 'experience' },
    });
  } else {
    const strongRatio = strongLeadCount / leftEdgeLeadStream.length;
    const firstBulletIsStrong = leftEdgeLeadStream[0]?.isStrongLead ?? false;

    if (strongRatio >= 0.65 && firstBulletIsStrong) {
      checks.push({
        id: 'left-edge-verbs',
        label: isEn ? 'F-Pattern Left-Edge Verbs' : 'F 型左缘首词流力度',
        status: 'pass',
        badge: isEn
          ? `${strongLeadCount}/${leftEdgeLeadStream.length} strong`
          : `${strongLeadCount}/${leftEdgeLeadStream.length} 强起笔`,
        detail: isEn
          ? `${strongLeadCount} of the opening ${leftEdgeLeadStream.length} bullets open with crisp action verbs along the F-pattern left rail.`
          : `首屏前 ${leftEdgeLeadStream.length} 条要点中 ${strongLeadCount} 条以强行动动词起笔，左缘扫读节奏凌厉清晰。`,
        targetRef: firstWeakLeadBullet
          ? {
              section: firstWeakLeadBullet.section,
              itemId: firstWeakLeadBullet.parentId,
              bulletId: firstWeakLeadBullet.bulletId,
            }
          : { section: 'experience' },
      });
    } else if (strongRatio >= 0.35) {
      score -= 10;
      checks.push({
        id: 'left-edge-verbs',
        label: isEn ? 'F-Pattern Left-Edge Verbs' : 'F 型左缘首词流力度',
        status: 'warn',
        badge: isEn
          ? `${strongLeadCount}/${leftEdgeLeadStream.length} strong`
          : `${strongLeadCount}/${leftEdgeLeadStream.length} 强起笔`,
        detail: isEn
          ? !firstBulletIsStrong
            ? `Your very first bullet opens weakly ("${leftEdgeLeadStream[0].leadText}"). Lead with ownership verbs or pin a stronger bullet to the top.`
            : `${leftEdgeLeadStream.length - strongLeadCount} opening bullet(s) lack crisp action leads; tighten passive phrasing.`
          : !firstBulletIsStrong
            ? `首屏第 1 条要点以弱起笔「${leftEdgeLeadStream[0].leadText}」开头，拖慢第一眼冲击力；建议改写或置顶王牌要点。`
            : `首屏前 ${leftEdgeLeadStream.length} 条中有 ${leftEdgeLeadStream.length - strongLeadCount} 条左缘起笔偏平淡/被动，建议替换为强主导动词。`,
        targetRef: firstWeakLeadBullet
          ? {
              section: firstWeakLeadBullet.section,
              itemId: firstWeakLeadBullet.parentId,
              bulletId: firstWeakLeadBullet.bulletId,
            }
          : { section: 'experience' },
      });
    } else {
      score -= 18;
      checks.push({
        id: 'left-edge-verbs',
        label: isEn ? 'F-Pattern Left-Edge Verbs' : 'F 型左缘首词流力度',
        status: 'fail',
        badge: isEn
          ? `Only ${strongLeadCount}/${leftEdgeLeadStream.length} strong`
          : `仅 ${strongLeadCount}/${leftEdgeLeadStream.length} 强起笔`,
        detail: isEn
          ? 'Most opening bullets begin with passive or vague phrasing along the left edge, making ownership invisible during a 6-second skim.'
          : '首屏多数要点以「负责/参与/协助」或平淡叙事起笔，左缘视线扫过时难以感知独立主导权。',
        targetRef: firstWeakLeadBullet
          ? {
              section: firstWeakLeadBullet.section,
              itemId: firstWeakLeadBullet.parentId,
              bulletId: firstWeakLeadBullet.bulletId,
            }
          : { section: 'experience' },
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 5. Visual walls (>2.5 lines) & international anti-bias avatar check
  // ---------------------------------------------------------------------------
  const zhWallThreshold = columnPolicy.wallThresholdZhChars;
  const enWallWordThreshold = columnPolicy.wallThresholdEnWords;
  const wallBullets: OrderedBulletItem[] = [];

  for (const item of orderedBullets) {
    const trimmed = item.text.trim();
    if (!trimmed) continue;
    const isBulletEnglish = !isPredominantlyChinese(trimmed) && (isEnContentDoc || isMostlyEnglishBullet(trimmed));
    const isWall = isBulletEnglish
      ? countWords(trimmed) > enWallWordThreshold
      : trimmed.length > zhWallThreshold;
    if (isWall) {
      wallBullets.push(item);
    }
  }

  const wallOfTextBulletIds = wallBullets.map((b) => b.bulletId);
  const hasForeignAvatarWarning =
    doc.locale === 'en-US' && Boolean(doc.basics.hasAvatar) && doc.layout.showAvatar !== false;

  const firstWall = wallBullets[0];
  const wallTargetRef: AuditTargetRef = firstWall
    ? { section: firstWall.section, itemId: firstWall.parentId, bulletId: firstWall.bulletId }
    : { section: 'basics' };

  if (wallOfTextBulletIds.length === 0 && !hasForeignAvatarWarning) {
    checks.push({
      id: 'visual-wall-compliance',
      label: isEn ? 'Visual Rhythm & Photo Compliance' : '视觉墙与外企头像合规',
      status: 'pass',
      badge: isEn ? 'Crisp & compliant' : '清爽无视觉墙',
      detail: isEn
        ? `Every bullet stays within the 2.5-line scanning ceiling (${isMultiColumn ? '68 ZH / 38 EN' : '98 ZH / 38 EN'}) with zero anti-bias photo conflicts.`
        : `所有要点均控制在 2.5 行清爽扫读上限内（当前${isMultiColumn ? '双栏 68 字' : '单栏 98 字'} / 英文 38 词），且无头像合规风险。`,
      targetRef: { section: 'layout' },
    });
  } else {
    const severityPenalty =
      (wallOfTextBulletIds.length >= 2 ? 16 : wallOfTextBulletIds.length === 1 ? 9 : 0) +
      (hasForeignAvatarWarning ? 10 : 0);
    score -= severityPenalty;

    const status: RecruiterSkimCheck['status'] =
      wallOfTextBulletIds.length >= 2 || (wallOfTextBulletIds.length >= 1 && hasForeignAvatarWarning)
        ? 'fail'
        : 'warn';

    const badgeParts: string[] = [];
    if (wallOfTextBulletIds.length > 0) {
      badgeParts.push(
        isEn ? `${wallOfTextBulletIds.length} text wall(s)` : `${wallOfTextBulletIds.length} 处超长视觉墙`
      );
    }
    if (hasForeignAvatarWarning) {
      badgeParts.push(isEn ? 'Photo on EN CV' : '英文版含头像');
    }

    const detailParts: string[] = [];
    if (wallOfTextBulletIds.length > 0) {
      detailParts.push(
        isEn
          ? `${wallOfTextBulletIds.length} bullet(s) exceed the 2.5-line threshold (${isMultiColumn ? '>68 ZH chars' : '>98 ZH chars'} / >38 EN words), creating dense walls of text that recruiters skip.`
          : `检出 ${wallOfTextBulletIds.length} 条超过 2.5 行的密集文字墙（阈值：${isMultiColumn ? '双栏中文 >68 字' : '单栏中文 >98 字'} / 英文 >38 词），建议拆分精简。`
      );
    }
    if (hasForeignAvatarWarning) {
      detailParts.push(
        isEn
          ? 'English résumé currently displays a profile photo—US/UK/international anti-bias hiring norms strongly recommend hiding photos.'
          : '当前为英文简历且开启了证件照显示：北美/英联邦及外企反歧视招聘规范强烈建议隐藏头像。'
      );
    }

    checks.push({
      id: 'visual-wall-compliance',
      label: isEn ? 'Visual Rhythm & Photo Compliance' : '视觉墙与外企头像合规',
      status,
      badge: badgeParts.join(' · '),
      detail: detailParts.join(' '),
      targetRef: wallOfTextBulletIds.length > 0 ? wallTargetRef : { section: 'basics' },
    });
  }

  const skimScore = Math.max(0, Math.min(100, score));
  const hasAnyFail = checks.some((c) => c.status === 'fail');
  const estimatedDecision: RecruiterSkimReport['estimatedDecision'] =
    skimScore >= 80 && !hasAnyFail
      ? 'strong-hook'
      : skimScore >= 58
        ? 'borderline'
        : 'high-bounce-risk';

  return {
    skimScore,
    estimatedDecision,
    topFoldMetricTokens,
    topFoldMatchedMustKeywords,
    leftEdgeLeadStream,
    wallOfTextBulletIds,
    hasForeignAvatarWarning,
    isMultiColumn,
    checks,
  };
}
