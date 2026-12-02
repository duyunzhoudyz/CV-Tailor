import { normalizeBulletText, type ResumeLocale, type RoleCategory } from '../core/resumeSchema';
import { getTemplateManifest } from '../templates/renderer/templateManifest';
import { getRoleCategoryProfile } from './careerProfiles';
import { isPredominantlyChinese } from './localizedView';

const BRACKETED_PLACEHOLDER_LABEL =
  '(?:待补充(?:量化指标|指标|数据|结果)?|待填(?:写)?|待确认|待完善|[mM][eE][tT][rR][iI][cC]\\b|[pP][lL][aA][cC][eE][hH][oO][lL][dD][eE][rR]\\b|[tT][oO][dD][oO]\\b|[tT][bB][dD]\\b|[tT][bB][aA]\\b|[fF][iI][xX][mM][eE]\\b)';
const PLACEHOLDER_LABEL =
  /(?:待补充(?:量化指标|指标|数据|结果)?|待填(?:写)?|待确认|待完善|metric\b|placeholder\b|todo\b|tbd\b|tba\b|fixme\b)/i;
const BRACKETED_LABELED_PLACEHOLDER = `(?:[\\[［【][ \\t]{0,16}${BRACKETED_PLACEHOLDER_LABEL}[^\\[\\]［］【】\\r\\n]{0,120}[\\]］】]|[(（][ \\t]{0,16}${BRACKETED_PLACEHOLDER_LABEL}[^()（）\\r\\n]{0,120}[)）])`;
const BRACKETED_ELLIPSIS_OR_BLANK =
  '(?:[\\[［【][ \\t]{0,16}(?:\\.{3,32}|…{1,32}|_{1,32}|[xX]{1,3}[ \\t]{0,4}[%％]?|N\\/A)[ \\t]{0,16}[\\]］】]|[(（][ \\t]{0,16}(?:\\.{3,32}|…{1,32}|_{1,32}|[xX]{1,3}[ \\t]{0,4}[%％]?|N\\/A)[ \\t]{0,16}[)）])';
const STANDALONE_PLACEHOLDER_TOKEN =
  '(?:\\b(?:TBD|TODO|TBA|FIXME)\\b|待补充(?:量化指标|指标|数据|结果)?|待填写|待填|待确认|(?<![A-Za-z0-9])[Xx]{1,3}\\s*(?:%|％|倍|ms|s(?![A-Za-z])|万|亿|pp|pt)(?![A-Za-z0-9]))';

export const METRIC_PLACEHOLDER_REGEX = new RegExp(
  `${BRACKETED_LABELED_PLACEHOLDER}|${BRACKETED_ELLIPSIS_OR_BLANK}|${STANDALONE_PLACEHOLDER_TOKEN}`,
  'g',
);

export function getMetricPlaceholderHint(placeholder: string): string {
  const trimmed = placeholder.trim();
  const isBracketed =
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    (trimmed.startsWith('［') && trimmed.endsWith('］')) ||
    (trimmed.startsWith('【') && trimmed.endsWith('】')) ||
    (trimmed.startsWith('(') && trimmed.endsWith(')')) ||
    (trimmed.startsWith('（') && trimmed.endsWith('）'));
  if (!isBracketed) return '';
  const inner = trimmed
    .slice(1, -1)
    .replace(new RegExp(`^\\s*${PLACEHOLDER_LABEL.source}\\s*[:：]?\\s*`, 'i'), '')
    .trim();
  if (!inner || /^(?:\.{3,}|…+|_+|N\/A)$/i.test(inner)) return '';
  return inner;
}

/**
 * Single Source of Truth (Wave 2 Methodology Contract) shared across:
 * - `resumeAuditEngine.ts` (6-dimension scoring & bullet diagnostics)
 * - `recruiterSkimEngine.ts` (6-second F-pattern skim & 2.5-line wall detection)
 * - `proseTightenerEngine.ts` (synonym diversification, fluff removal & pre-adoption score gate)
 */

export const BANNED_AI_BUZZWORDS = ['抓手', '赋能', '闭环', '沉淀', '撬动'] as const;

export const CONTRACT_VAGUE_FILLER_WORDS = [
  '很多',
  '不少',
  '大幅',
  '显著',
  '一定程度',
  '较好地',
  '各种',
  '等等',
] as const;

export const CONTRACT_WEAK_OPENING_PATTERNS = [
  '负责',
  '参与',
  '协助',
  '配合',
  '帮助',
  '日常维护',
  '做过',
  '接触过',
  '写了不少',
  '完成领导交办',
  'helped',
  'assisted',
  'worked on',
  'responsible for',
] as const;

export const CONTRACT_WEAK_LEAD_PREFIXES = [
  ...CONTRACT_WEAK_OPENING_PATTERNS,
  '主要负责',
  '日常负责',
  '主要参与',
  '协助完成',
  'participated in',
  'maintained',
  'supported',
  'developed and maintained',
] as const;

/**
 * Certified strong action & collaborative-execution verbs.
 * Strictly excludes corporate buzzwords (`沉淀`, `撬动`, `赋能`, `抓手`, `闭环`)
 * and passive/weak openings (`负责`, `承担`, `完成`, `整治`, `维持`, `解决`, `配合落地`).
 */
export const CONTRACT_STRONG_ACTION_VERBS = [
  // Chinese ownership & engineering/business execution verbs
  '主导',
  '重构',
  '改造',
  '设计',
  '构建',
  '自研',
  '自主研发',
  '研发',
  '搭建',
  '攻克',
  '突破',
  '优化',
  '调优',
  '压降',
  '重塑',
  '提速',
  '改进',
  '降低',
  '加快',
  '牵头',
  '推进',
  '落地',
  '实施',
  '推动',
  '驱动',
  '制定',
  '治理',
  '拆解',
  '实现',
  '统筹',
  '孵化',
  '精简',
  '统一',
  '压缩',
  '封装',
  '保障',
  '交付',
  '完成交付',
  '压测',
  '扩容',
  '解耦',
  '隔离',
  '熔断',
  '调度',
  '训练',
  '微调',
  '蒸馏',
  '对齐',
  '评测',
  '抑制',
  '洞察',
  '操盘',
  '定义',
  '提炼',
  '建立',
  '梳理',
  '把控',
  // Certified non-escalating collaborative & sole-scope verbs
  '协同构建',
  '协同落地',
  '联合攻坚',
  '独立承担',
  '独立推进',
  '独立交付',
  // English ownership & execution verbs
  'architected',
  'engineered',
  'spearheaded',
  'optimized',
  'optimised',
  'tuned',
  'improved',
  'coordinated',
  'headed',
  'reduced',
  'decreased',
  'accelerated',
  'delivered',
  'provided',
  'built',
  'developed',
  'created',
  'led',
  'designed',
  'devised',
  'launched',
  'rolled out',
  'deployed',
  'scaled',
  'expanded',
  'downsized',
  'adjusted the scale of',
  'migrated',
  'transitioned',
  'automated',
  'cut',
  'drove',
  'advanced',
  'shipped',
  'established',
  'pioneered',
  'streamlined',
  'transformed',
  'eliminated',
  'overhauled',
  'boosted',
  'increased',
  'slashed',
  'implemented',
  'put in place',
  'refactored',
  'restructured',
  'collaborated on',
  'contributed to',
] as const;

// A numeric comparison qualifies through its measured endpoint, not its separator.
export const CONTRACT_METRIC_REGEX =
  /([¥￥$€]\s*\d+(\.\d+)?\s*[kKmMwW万亿]?)|((?<!第\s*|\biPhone\s*|[A-Za-z\d.])(?![3456]G\b|[248]K\b)\d+(?:,\d{3})*(?:\.\d+)?\s*(?:%|％|pp\b|pt\b|bps\b|基点|个?百分点|mm\b|[μµ]m\b|㎡|m²|万平|ms\b|s\b|秒|分钟|小时|倍|x\b|万元|亿元|元|万|亿|[kKmMwWgG]\b|TB\b|QPS\b|TPS\b|RPS\b|FPS\b|Stars\b|人次|人|例|台|张\s*(?:病床|床位)|床|篇|项|件|份|单|家|户|座|课时|节|吨|公里|天|次))|(\bP9[059]\s*(?:延迟|耗时)?\s*(?:<|<=|≤|降至|降到|约|为|达)?\s*\d|\bSLA\s*\d|\bNPS\s*\d|\bROI\s*\d|\bAUC\s*(?:达|提升|为)?\s*\d|\bTop\s*\d+%?|前\s*\d+%|零(?:故障|事故|差错|工伤|投诉|违章)|国自然|\b(?:CCF-[ABC]|CVPR|NeurIPS|ACL|ICML|SCI|SSCI|CSSCI|JCR|NSFC|CPK|OEE|IRR|EBITDA)\b)/i;

export interface ContractColumnLengthPolicy {
  isMultiColumn: boolean;
  /** Prompt #2/#3 generation ceiling (no hard lower bound to prevent fluff padding) */
  bulletMaxZhChars: number;
  bulletMaxEnWords: number;
  summaryMaxZhChars: number;
  summaryMaxEnWords: number;
  /** 6-second recruiter skim (>2.5 lines) wall-of-text threshold */
  wallThresholdZhChars: number;
  wallThresholdEnWords: number;
  /** Audit bullet optimal range (aligned with widow-tightening & wall thresholds) */
  auditOptimalMinZhChars: number;
  auditOptimalMaxZhChars: number;
  auditOptimalMinEnWords: number;
  auditOptimalMaxEnWords: number;
}

export function getContractColumnLengthPolicy(
  templateId?: string,
  overrideMultiColumn?: boolean,
): ContractColumnLengthPolicy {
  const manifest = getTemplateManifest(templateId || 'ats-standard');
  const isMultiColumn =
    overrideMultiColumn ??
    (manifest.shell === 'sidebar' ||
      manifest.shell === 'split' ||
      manifest.layoutVariant === 'deedy-modern');
  const wallThresholdZhChars = isMultiColumn ? 68 : 98;
  const wallThresholdEnWords = 38;
  return {
    isMultiColumn,
    bulletMaxZhChars: isMultiColumn ? 64 : 84,
    bulletMaxEnWords: isMultiColumn ? 32 : 35,
    summaryMaxZhChars: 120,
    summaryMaxEnWords: 65,
    wallThresholdZhChars,
    wallThresholdEnWords,
    auditOptimalMinZhChars: 18,
    auditOptimalMaxZhChars: isMultiColumn ? 98 : 115,
    auditOptimalMinEnWords: 8,
    auditOptimalMaxEnWords: 44,
  };
}

export function isMostlyEnglishBullet(text: string): boolean {
  if (isChineseSentenceWithLatinTerms(text)) return false;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  return latin > cjk * 2 && latin >= 16;
}

function isChineseSentenceWithLatinTerms(text: string): boolean {
  return /^[\s（(「“]*[\u4e00-\u9fff]/.test(text) && /(?:[\u4e00-\u9fff][^\u4e00-\u9fff]*){6}/.test(text);
}

export function countBulletWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

const WEAK_OPENING_CONTEXT_PREFIX =
  /^(?:(?:在[^，,；;。\r\n]{1,40}?(?:过程中|期间|时)|在(?:本?项目|团队)[中内])[，,]?\s*)?(?:(?:主要|日常|独立)\s*)?/;

export function stripBulletOpeningContextPrefix(lowerTrimmed: string): string {
  return lowerTrimmed.replace(WEAK_OPENING_CONTEXT_PREFIX, '');
}

export function matchContractWeakOpening(text: string): string | undefined {
  const trimmed = normalizeBulletText(text);
  const lowerTrimmed = trimmed.toLowerCase();
  const openingLead = stripBulletOpeningContextPrefix(lowerTrimmed);
  return CONTRACT_WEAK_OPENING_PATTERNS.find((w) => {
    const lw = w.toLowerCase();
    return lowerTrimmed.startsWith(lw) || openingLead.startsWith(lw);
  });
}

export function evaluateContractStrongLead(
  text: string,
  extraStrongVerbs: readonly string[] = [],
  startsWithWeakOverride?: boolean,
): boolean {
  const trimmed = normalizeBulletText(text);
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  const strippedOpening = stripBulletOpeningContextPrefix(lower);

  const startsWeak =
    Boolean(startsWithWeakOverride) ||
    Boolean(matchContractWeakOpening(trimmed)) ||
    CONTRACT_WEAK_LEAD_PREFIXES.some(
      (prefix) =>
        lower.startsWith(prefix.toLowerCase()) || strippedOpening.startsWith(prefix.toLowerCase()),
    );
  if (startsWeak) return false;

  const strongPool = Array.from(new Set([...CONTRACT_STRONG_ACTION_VERBS, ...extraStrongVerbs]));
  const leadWindow = lower.slice(0, 22);
  const isStarCarLead = /^(?:针对|面对|面向)/.test(trimmed);

  return (
    strongPool.some((verb) => {
      const lv = verb.toLowerCase();
      if (BANNED_AI_BUZZWORDS.includes(lv as (typeof BANNED_AI_BUZZWORDS)[number])) {
        return false;
      }
      if (/^[a-z]/.test(lv)) {
        return new RegExp(`^${lv.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lower);
      }
      return (
        lower.startsWith(lv) ||
        strippedOpening.startsWith(lv) ||
        leadWindow.slice(0, 6).includes(lv)
      );
    }) ||
    (isStarCarLead &&
      strongPool.some((verb) => {
        const lv = verb.toLowerCase();
        return (
          !BANNED_AI_BUZZWORDS.includes(lv as (typeof BANNED_AI_BUZZWORDS)[number]) &&
          lower.includes(lv)
        );
      }))
  );
}

export interface BulletScoreSimulationContext {
  roleCategory?: RoleCategory;
  locale?: ResumeLocale;
  templateId?: string;
  isMultiColumn?: boolean;
}

export interface ContractBulletEvaluation {
  score: number;
  hasMetric: boolean;
  startsWithWeakVerb: boolean;
  weakVerbMatched?: string;
  hasActionVerb: boolean;
  isStrongLead: boolean;
  isVisualWall: boolean;
  hasBannedBuzzword: boolean;
  lengthStatus: 'too-short' | 'optimal' | 'too-long';
}

export function evaluateContractBullet(
  rawText: string,
  context?: BulletScoreSimulationContext,
): ContractBulletEvaluation {
  const trimmed = normalizeBulletText(rawText);
  const cleanForMetric = trimmed.replace(METRIC_PLACEHOLDER_REGEX, '');
  const lowerTrimmed = trimmed.toLowerCase();
  const roleCategory = context?.roleCategory ?? 'frontend';
  const roleProfile = getRoleCategoryProfile(roleCategory);
  const policy = getContractColumnLengthPolicy(context?.templateId, context?.isMultiColumn);

  const combinedStrongVerbs = Array.from(
    new Set([...CONTRACT_STRONG_ACTION_VERBS, ...roleProfile.extraStrongVerbs]),
  );

  const hasMetric = CONTRACT_METRIC_REGEX.test(cleanForMetric);
  const weakVerbMatched = matchContractWeakOpening(trimmed);
  const startsWithWeakVerb = Boolean(weakVerbMatched);
  const hasActionVerb = combinedStrongVerbs.some((v) => {
    const lv = v.toLowerCase();
    if (BANNED_AI_BUZZWORDS.includes(lv as (typeof BANNED_AI_BUZZWORDS)[number])) return false;
    if (/^[a-z]/.test(lv)) {
      return new RegExp(`\\b${lv.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lowerTrimmed);
    }
    return lowerTrimmed.includes(lv);
  });
  const vagueMatched = CONTRACT_VAGUE_FILLER_WORDS.filter((w) => trimmed.includes(w));
  const hasBannedBuzzword = BANNED_AI_BUZZWORDS.some((b) => trimmed.includes(b));

  const locale = context?.locale ?? 'zh-CN';
  const isZhBullet = isPredominantlyChinese(trimmed) || isChineseSentenceWithLatinTerms(trimmed);
  const isEnglishBullet = !isZhBullet && (isMostlyEnglishBullet(trimmed) || locale === 'en-US');

  let lengthStatus: ContractBulletEvaluation['lengthStatus'] = 'optimal';
  let isVisualWall = false;
  if (isEnglishBullet) {
    const wordCount = countBulletWords(trimmed);
    lengthStatus =
      wordCount < policy.auditOptimalMinEnWords
        ? 'too-short'
        : wordCount > policy.auditOptimalMaxEnWords
          ? 'too-long'
          : 'optimal';
    isVisualWall = wordCount > policy.wallThresholdEnWords;
  } else {
    const charLen = trimmed.length;
    lengthStatus =
      charLen < policy.auditOptimalMinZhChars
        ? 'too-short'
        : charLen > policy.auditOptimalMaxZhChars
          ? 'too-long'
          : 'optimal';
    isVisualWall = charLen > policy.wallThresholdZhChars;
  }

  let bulletScore = 100;
  if (startsWithWeakVerb) {
    bulletScore -= 24;
  } else if (!hasActionVerb) {
    bulletScore -= 12;
  }
  if (!hasMetric) {
    bulletScore -= roleCategory === 'design' ? 18 : 28;
  }
  if (vagueMatched.length > 0) {
    bulletScore -= 12;
  }
  if (lengthStatus === 'too-short') {
    bulletScore -= 15;
  } else if (lengthStatus === 'too-long') {
    bulletScore -= 10;
  }

  const isStrongLead = evaluateContractStrongLead(
    trimmed,
    roleProfile.extraStrongVerbs,
    startsWithWeakVerb,
  );

  return {
    score: Math.max(20, bulletScore),
    hasMetric,
    startsWithWeakVerb,
    weakVerbMatched,
    hasActionVerb,
    isStrongLead,
    isVisualWall,
    hasBannedBuzzword,
    lengthStatus,
  };
}

/**
 * Lightweight deterministic pre-adoption score simulation gate.
 * Returns the integer bullet score delta (`afterScore - beforeScore`, e.g. `+12`, `+24`, `0`),
 * while penalizing any candidate that introduces a banned AI buzzword or degrades strong-lead / visual-wall compliance.
 */
export function simulateBulletScoreDelta(
  beforeText: string,
  afterText: string,
  context?: BulletScoreSimulationContext,
): number {
  const beforeEval = evaluateContractBullet(beforeText, context);
  const afterEval = evaluateContractBullet(afterText, context);

  let delta = afterEval.score - beforeEval.score;

  // Never allow introducing new banned corporate buzzwords (`沉淀`, `撬动`, `赋能`, `抓手`, `闭环`)
  if (!beforeEval.hasBannedBuzzword && afterEval.hasBannedBuzzword) {
    delta -= 16;
  }
  // Never allow degrading an existing recruiter-skim strong lead into a weak/flat lead
  if (beforeEval.isStrongLead && !afterEval.isStrongLead) {
    delta -= 12;
  }
  // Reward clearing a 2.5-line recruiter-skim visual wall, and penalize creating a new wall
  if (beforeEval.isVisualWall && !afterEval.isVisualWall && delta >= 0) {
    delta += 6;
  } else if (!beforeEval.isVisualWall && afterEval.isVisualWall) {
    delta -= 10;
  }

  return delta;
}
