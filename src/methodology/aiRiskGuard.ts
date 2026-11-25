/**
 * Post-LLM deterministic Risk Guard (inspired by Resume-Matcher preservation & openResume guardrails).
 * Detects hallucinated numeric claims not grounded in original text or user verifiedFacts,
 * and hard-blocks identity, link, company/role, date, or experience-order tampering.
 */

import { ResumeDocument, normalizeDateToken } from '../core/resumeSchema';

export interface AiRiskWarning {
  code: 'UNVERIFIED_NUMBER' | 'OWNERSHIP_ESCALATION' | 'UNFILLED_PLACEHOLDER';
  claim: string;
  message: string;
  severity: 'high' | 'medium';
}

export interface BulletRiskAuditInput {
  originalText: string;
  rewrittenText: string;
  verifiedFacts?: string | string[];
}

export interface BulletRiskAuditResult {
  passed: boolean;
  hasHardRisk: boolean;
  defaultChecked: boolean;
  unverifiedNumbers: string[];
  warnings: AiRiskWarning[];
  originalNumbers: string[];
  rewrittenNumbers: string[];
}

export type FullProposalViolationCode =
  | 'IDENTITY_NAME_CHANGED'
  | 'IDENTITY_PHONE_CHANGED'
  | 'IDENTITY_EMAIL_CHANGED'
  | 'IDENTITY_LINK_CHANGED'
  | 'EXPERIENCE_ITEM_MISSING'
  | 'EXPERIENCE_REORDERED'
  | 'EXPERIENCE_COMPANY_CHANGED'
  | 'EXPERIENCE_ROLE_CHANGED'
  | 'EXPERIENCE_DATE_CHANGED'
  | 'PROJECT_ITEM_MISSING'
  | 'PROJECT_REORDERED'
  | 'PROJECT_DATE_CHANGED'
  | 'EDUCATION_TAMPERED';

export interface FullProposalHardViolation {
  code: FullProposalViolationCode;
  field: string;
  before: string;
  after: string;
  message: string;
}

export interface FullProposalWarning extends AiRiskWarning {
  targetPath: string;
  bulletId?: string;
}

export interface FullProposalAuditInput {
  beforeDoc: ResumeDocument;
  afterDoc: ResumeDocument;
  verifiedFacts?: string | string[];
}

export interface FullProposalAuditResult {
  passed: boolean;
  hasHardRisk: boolean;
  hardViolations: FullProposalHardViolation[];
  warnings: FullProposalWarning[];
}

// Tech versions & protocol identifiers exempted from numeric-claim hallucination flags.
const TECH_VERSION_EXEMPTION_REGEX =
  /\b(?:python|vue|react|angular|next(?:\.js)?|nuxt|node(?:\.js)?|java|jdk|jre|go|golang|rust|c\+\+|typescript|javascript|es|html|css|http|https|oauth|tls|ssl|ipv|mysql|postgresql|postgres|redis|kafka|docker|k8s|kubernetes|gpt|claude|qwen|glm|llama|deepseek|gemini|vite|webpack|tailwind|spring(?:\s+boot)?|cuda|tensorrt|ios|android|wcag|iso|rfc|cet|web|es|ts|php|ruby|swift|kotlin|dotnet|\.net|webpack|rollup|graphql|grpc|protobuf|linux|ubuntu|centos|windows|macos)\s*[/._-]?\s*v?\d+(?:\.\d+)*(?:[a-z])?\b/gi;

const STANDALONE_SEMVER_REGEX = /\bv\d+(?:\.\d+)+\b/gi;
const BRACKETED_PLACEHOLDER_LABEL =
  '(?:待补充(?:量化指标|指标|数据|结果)?|待填(?:写)?|待确认|待完善|[mM][eE][tT][rR][iI][cC]\\b|[pP][lL][aA][cC][eE][hH][oO][lL][dD][eE][rR]\\b|[tT][oO][dD][oO]\\b|[tT][bB][dD]\\b|[tT][bB][aA]\\b|[fF][iI][xX][mM][eE]\\b)';
const PLACEHOLDER_LABEL =
  /(?:待补充(?:量化指标|指标|数据|结果)?|待填(?:写)?|待确认|待完善|metric\b|placeholder\b|todo\b|tbd\b|tba\b|fixme\b)/i;
const BRACKETED_LABELED_PLACEHOLDER = `(?:[\\[［【]\\s*${BRACKETED_PLACEHOLDER_LABEL}[^\\]］】]*[\\]］】]|[(（]\\s*${BRACKETED_PLACEHOLDER_LABEL}[^)）]*[)）])`;
const BRACKETED_ELLIPSIS_OR_BLANK =
  '(?:[\\[［【]\\s*(?:\\.{3,}|…+|_+|[xX]{1,3}\\s*[%％]?|N\\/A)\\s*[\\]］】]|[(（]\\s*(?:\\.{3,}|…+|_+|[xX]{1,3}\\s*[%％]?|N\\/A)\\s*[)）])';
const STANDALONE_PLACEHOLDER_TOKEN =
  '(?:\\b(?:TBD|TODO|TBA|FIXME)\\b|待补充(?:量化指标|指标|数据|结果)?|待填写|待填|待确认|(?<![A-Za-z0-9])[Xx]{1,3}\\s*(?:%|％|倍|ms|s(?![A-Za-z])|万|亿|pp|pt)(?![A-Za-z0-9]))';

export const METRIC_PLACEHOLDER_REGEX = new RegExp(
  `${BRACKETED_LABELED_PLACEHOLDER}|${BRACKETED_ELLIPSIS_OR_BLANK}|${STANDALONE_PLACEHOLDER_TOKEN}`,
  'g'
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
const B2B_B2C_EXEMPTION_REGEX = /\b(?:b2b|b2c|c2c|o2o|2b|2c|0[-到至]1)\b/gi;
const DATE_EXEMPTION_REGEX =
  /(?<![\d.,¥$€])(?:19\d{2}|20\d{2}|2100)(?:\s*年(?:\d{1,2}月)?(?:\d{1,2}日)?|[./-](?:0?[1-9]|1[0-2])(?:[./-]\d{1,2})?)(?![\d%万亿倍])/g;

// Numeric claim patterns covering percentages, currency, performance metrics, scale, multiples, and counts.
const NUMERIC_CLAIM_REGEX =
  /(?:[¥￥$€]\s*\d+(?:,\d{3})*(?:\.\d+)?\s*(?:万亿|万|亿|千|百|[kKmMwWbB](?![a-zA-Z]))?)|(?:\b(?:P9[059]|SLA|NPS|ROI|AUC|NDCG|F1|Top)\s*(?:<=|>=|≤|≥|<|>|达|约|为|降至|提至|提升至)?\s*\d+(?:\.\d+)?\s*(?:%|％|个?百分点|ms|s(?![a-zA-Z])|pt|pp)?)|(?:前\s*\d+(?:\.\d+)?\s*[%％])|(?:\d+(?:,\d{3})*(?:\.\d+)?\s*\+?\s*(?:(?:%|％|个?百分点|秒|分钟|小时|万亿元|万元|亿元|千元|美元|人民币|元|倍|万亿|万|亿|千|天|周|个月|月|年|次|人团队|人员|人数|人|个|条|家|套|款|项|份|篇|台|节点|实例|业务线|模块|组件|页面|客户|用户|日活|月活)|(?:percent(?:age points?)?|pp|pt|ms|s|qps|tps|rpm|rps|fps|x|gb|tb|mb|stars?|years?|months?|weeks?|days?|users?|customers?|clients?|people|employees?|members?|engineers?|teams?|projects?|services?|modules?|pages?|[kwmbg])(?![a-zA-Z])))/gi;

const ARROW_COMPARISON_REGEX =
  /(\d+(?:\.\d+)?)\s*(ms|s|%|％|个?百分点|万|亿|k|K|m|M|w|W|倍|x|X|秒|分钟|小时)?\s*(?:->|→|降至|降到|提至|提升至)\s*(\d+(?:\.\d+)?)\s*(ms|s|%|％|个?百分点|万|亿|k|K|m|M|w|W|倍|x|X|秒|分钟|小时)?/gi;

const OWNERSHIP_PATTERNS = [
  /(?:独立|独自|单独)(?:负责|承担|完成|交付|主导|设计|开发|落地|推进)|全权负责|\b(?:solely|single[- ]?handedly|independently|sole owner)\b/gi,
  /主导|牵头|统筹|带领|领导(?!交办|力)|总负责|负责人|\b(?:led|spearhead(?:ed|s|ing)?|headed|owned|owner|drove|(?:team|technical|project) lead|(?:lead|leading|managed) (?:a |the )?(?:team|project|migration|initiative))\b/gi,
];
const SUPPORT_PREFIX = /(?:协助|帮助|配合|参与)(?:的)?(?:团队|上级|同事)?\s*$|(?:团队|上级|同事)(?:曾|正在|负责)?\s*$|\b(?:assist(?:ed|ing)?|help(?:ed|ing)?|support(?:ed|ing)?|team|manager|who)(?:\s+(?:in|with|to|the|their|our|a|team)){0,3}\s*$/i;

interface OwnershipMatchSpan {
  word: string;
  index: number;
  end: number;
}

function ownershipMatchSpans(text: string, pattern: RegExp): OwnershipMatchSpan[] {
  return [...text.matchAll(pattern)]
    .filter((match) => match[0] !== 'LED' && !SUPPORT_PREFIX.test(text.slice(0, match.index)))
    .map((match) => ({
      word: match[0],
      index: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
    }));
}

function ownershipClaims(text: string, pattern: RegExp): string[] {
  return ownershipMatchSpans(text, pattern).map((item) => item.word);
}

const CLAUSE_EN_STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'in', 'on', 'for', 'to', 'with', 'by', 'as', 'at', 'from',
  'is', 'was', 'are', 'were', 'be', 'been', 'into', 'over', 'this', 'that', 'our', 'their',
]);

interface ParsedOwnershipClause {
  raw: string;
  tier: 0 | 1 | 2;
  claim: string;
  objectTokens: Set<string>;
}

function splitOwnershipClauses(text: string): string[] {
  return text
    .normalize('NFKC')
    .split(/[，,；;。.!?！？\n]+|\s*(?:并且|同时|以及|且)\s*|(?<=[\u4e00-\u9fff])并(?!发|行|购|列|存|且)(?=[\u4e00-\u9fff])|\s+(?:and|while|whereas|but)\s+/gi)
    .map((clause) => clause.trim())
    .filter(Boolean);
}

function extractObjectTokensFromText(rawObject: string): Set<string> {
  const cleaned = rawObject
    .replace(/^(?:主要|日常)?(?:参与|协助|配合|帮助|负责|支持|完成|处理|推进|开展|进行)(?:了|过)?/, '')
    .replace(/^(?:assisted\s+(?:in|with)?|helped\s+(?:in|with)?|participated\s+in|supported|contributed\s+to|worked\s+on|responsible\s+for)\s+/i, '')
    .replace(/(?:了|着|过|的|地|得|与|和|及|在|对|将|把|工作|任务|相关|进行|开展)/g, ' ')
    .trim();

  const tokens = new Set<string>();
  const cjkRuns = cleaned.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  for (const run of cjkRuns) {
    if (run.length === 2) {
      tokens.add(run);
    } else {
      for (let i = 0; i < run.length - 1; i += 1) {
        tokens.add(run.slice(i, i + 2));
      }
    }
  }

  const latinWords = cleaned.toLowerCase().match(/[a-z0-9+#.-]{2,}/g) ?? [];
  for (const word of latinWords) {
    if (!CLAUSE_EN_STOPWORDS.has(word)) {
      tokens.add(word);
    }
  }
  return tokens;
}

function parseOwnershipClauses(text: string): ParsedOwnershipClause[] {
  return splitOwnershipClauses(text).map((clause) => {
    const tier2Matches = ownershipMatchSpans(clause, OWNERSHIP_PATTERNS[0]);
    const tier1Matches = ownershipMatchSpans(clause, OWNERSHIP_PATTERNS[1]);
    const tier: 0 | 1 | 2 = tier2Matches.length > 0 ? 2 : tier1Matches.length > 0 ? 1 : 0;
    const primaryMatch = tier === 2 ? tier2Matches[0] : tier === 1 ? tier1Matches[0] : undefined;
    let objectSlice = clause;
    if (primaryMatch) {
      const after = clause.slice(primaryMatch.end).trim();
      const before = clause.slice(0, primaryMatch.index).trim();
      objectSlice = after.length >= 2 ? after : before;
    }
    return {
      raw: clause,
      tier,
      claim: primaryMatch?.word ?? '',
      objectTokens: extractObjectTokensFromText(objectSlice),
    };
  });
}

function countTokenOverlap(a: Set<string>, b: Set<string>): number {
  let overlap = 0;
  for (const token of a) {
    if (b.has(token)) overlap += 1;
  }
  return overlap;
}

type StatQualifier = '' | 'p99' | 'p95' | 'p90' | 'p50' | 'avg' | 'max' | 'min';
type NumericComparator = 'exact' | 'gt' | 'gte' | 'lt' | 'lte' | 'approx';

interface ContextualNumericClaim {
  raw: string;
  sigs: string[];
  statQualifier: StatQualifier;
  comparator: NumericComparator;
}

const STAT_QUALIFIER_PATTERNS: ReadonlyArray<readonly [Exclude<StatQualifier, ''>, RegExp]> = [
  ['p99', /\bp99\b/gi],
  ['p95', /\bp95\b/gi],
  ['p90', /\bp90\b/gi],
  ['p50', /\bp50\b|\bmedian\b|中位数|中位值/gi],
  ['avg', /\b(?:avg|average|mean)\b|平均|均值|日均|月均/gi],
  ['max', /\b(?:max|maximum)\b|最高|最大/gi],
  ['min', /\b(?:min|minimum)\b|最低|最小/gi],
];

function findClauseBounds(text: string, index: number): { start: number; end: number } {
  const boundaryRe = /[，,；;。.!?！？\n]/;
  let start = index;
  while (start > 0 && !boundaryRe.test(text[start - 1])) {
    start -= 1;
  }
  let end = index;
  while (end < text.length && !boundaryRe.test(text[end])) {
    end += 1;
  }
  return { start, end };
}

function detectStatQualifier(masked: string, matchStart: number, matchText: string): StatQualifier {
  const { start: clauseStart } = findClauseBounds(masked, matchStart);
  const windowStart = Math.max(clauseStart, matchStart - 24);
  const prefixWithinMatch = matchText.slice(0, Math.max(0, matchText.search(/\d/)));
  const scope = `${masked.slice(windowStart, matchStart)}${prefixWithinMatch}`;

  let bestQualifier: StatQualifier = '';
  let bestEnd = -1;
  for (const [qualifier, regex] of STAT_QUALIFIER_PATTERNS) {
    regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(scope)) !== null) {
      const mEnd = m.index + m[0].length;
      if (mEnd >= bestEnd) {
        bestEnd = mEnd;
        bestQualifier = qualifier;
      }
    }
  }
  return bestQualifier;
}

function detectNumericComparator(
  masked: string,
  matchStart: number,
  matchEnd: number,
  matchText: string
): NumericComparator {
  const { start: clauseStart, end: clauseEnd } = findClauseBounds(masked, matchStart);
  const firstDigitIdx = matchText.search(/\d/);
  const prefixWithinMatch = firstDigitIdx > 0 ? matchText.slice(0, firstDigitIdx) : '';
  const nearLeft = `${masked.slice(Math.max(clauseStart, matchStart - 12), matchStart)}${prefixWithinMatch}`;
  const nearRight = masked.slice(matchEnd, Math.min(clauseEnd, matchEnd + 8));

  if (
    /(?:>=|≥|不少于|不低于|至少|\b(?:at\s+least|no\s+less\s+than))\s*$/i.test(nearLeft) ||
    /^\s*(?:及以上|或以上)/.test(nearRight)
  ) {
    return 'gte';
  }
  if (
    /(?:<=|≤|不超过|至多|不高于|\b(?:at\s+most|up\s+to|no\s+more\s+than))\s*$/i.test(nearLeft) ||
    /^\s*(?:及以下|或以下|以内|内(?![核存部容网置联嵌聚]))/.test(nearRight)
  ) {
    return 'lte';
  }
  if (
    /(?:(?<![-<>])>(?!=)|超过|超(?!级)|高于|大于|多于|\b(?:over|more\s+than|above|greater\s+than|exceed(?:s|ed|ing)?))\s*$/i.test(nearLeft) ||
    /\d\s*\+/.test(matchText) ||
    /^\s*(?:\+|以上|余)/.test(nearRight)
  ) {
    return 'gt';
  }
  if (
    /(?:(?<![<>])<(?!=)|低于|小于|少于|\b(?:under|less\s+than|below|fewer\s+than))\s*$/i.test(nearLeft) ||
    /^\s*(?:以下)/.test(nearRight)
  ) {
    return 'lt';
  }
  if (
    /(?:~|≈|大约|约|近|\b(?:about|approx(?:\.|imately)?|around|nearly))\s*$/i.test(nearLeft) ||
    /^\s*(?:左右|上下)/.test(nearRight)
  ) {
    return 'approx';
  }
  return 'exact';
}

type NumberClaimFamily =
  | 'percent'
  | 'multiplier'
  | 'currency'
  | 'magnitude'
  | 'latency'
  | 'throughput'
  | 'count'
  | 'plain';

function formatCanonicalNumber(n: number): string {
  const rounded = Number(n.toFixed(6));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function getScaleFactor(unit: string): number | null {
  switch (unit.toLowerCase()) {
    case '百':
      return 100;
    case '千':
    case 'k':
      return 1_000;
    case '万':
    case 'w':
      return 10_000;
    case 'm':
      return 1_000_000;
    case '亿':
      return 100_000_000;
    case 'b':
      return 1_000_000_000;
    case '万亿':
      return 1_000_000_000_000;
    default:
      return null;
  }
}

function maskExemptSpans(text: string): string {
  // Replace exempted spans with spaces of equal length so surrounding text remains cleanly tokenized.
  let masked = text.normalize('NFKC').replace(METRIC_PLACEHOLDER_REGEX, (m) => ' '.repeat(m.length));
  masked = masked.replace(TECH_VERSION_EXEMPTION_REGEX, (m) => ' '.repeat(m.length));
  masked = masked.replace(STANDALONE_SEMVER_REGEX, (m) => ' '.repeat(m.length));
  masked = masked.replace(B2B_B2C_EXEMPTION_REGEX, (m) => ' '.repeat(m.length));

  masked = masked.replace(DATE_EXEMPTION_REGEX, (m) => ' '.repeat(m.length));

  return masked;
}

function normalizeClaimKey(raw: string): string {
  return raw
    .trim()
    .replace(/％/g, '%')
    .replace(/￥/g, '¥')
    .replace(/,/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function classifyCanonicalClaim(norm: string): {
  family: NumberClaimFamily;
  normalizedValue: string;
} | null {
  // Strip metric label prefixes (e.g. "p99<=42ms", "top5%", "前10%") before unit classification
  let core = norm
    .replace(/^(?:p9[059]|sla|nps|roi|auc|ndcg|f1|top)(?:<=|>=|≤|≥|<|>|达|约|为|降至|提至|提升至)?/i, '')
    .replace(/^前/, '');

  // 1. Currency (prefix symbol or suffix currency unit, optionally combined with scale such as ¥5万 / 5万元)
  const prefixCurrency = core.match(/^([¥$€])(\d+(?:\.\d+)?)(万亿|万|亿|千|百|k|m|w|b)?$/i);
  if (prefixCurrency) {
    const symbol = prefixCurrency[1];
    const num = Number.parseFloat(prefixCurrency[2]);
    const scaleUnit = prefixCurrency[3] || '';
    if (Number.isFinite(num)) {
      const factor = scaleUnit ? (getScaleFactor(scaleUnit) ?? 1) : 1;
      const code = symbol === '$' ? 'usd' : symbol === '€' ? 'eur' : 'cny';
      return {
        family: 'currency',
        normalizedValue: `${code}:${formatCanonicalNumber(num * factor)}`,
      };
    }
  }

  const suffixCurrency = core.match(/^(\d+(?:\.\d+)?)\+?(万亿|万|亿|千|百|k|m|w|b)?(美元|人民币|元)$/i);
  if (suffixCurrency) {
    const num = Number.parseFloat(suffixCurrency[1]);
    const scaleUnit = suffixCurrency[2] || '';
    const unit = suffixCurrency[3];
    if (Number.isFinite(num)) {
      const factor = scaleUnit ? (getScaleFactor(scaleUnit) ?? 1) : 1;
      const code = unit === '美元' ? 'usd' : 'cny';
      return {
        family: 'currency',
        normalizedValue: `${code}:${formatCanonicalNumber(num * factor)}`,
      };
    }
  }

  // 2. Percent (% / 百分点 / pp / pt)
  const percentMatch = core.match(/^(\d+(?:\.\d+)?)\+?(%|percent|个?百分点|percentagepoints?|pp|pt)$/i);
  if (percentMatch) {
    const num = Number.parseFloat(percentMatch[1]);
    if (Number.isFinite(num)) {
      const unit = /^(?:%|percent)$/.test(percentMatch[2]) ? '%' : 'pp';
      return { family: 'percent', normalizedValue: `${unit}:${formatCanonicalNumber(num)}` };
    }
  }

  // 3. Multiplier (倍 / x)
  const multiplierMatch = core.match(/^(\d+(?:\.\d+)?)\+?(倍|x)$/i);
  if (multiplierMatch) {
    const num = Number.parseFloat(multiplierMatch[1]);
    if (Number.isFinite(num)) {
      return { family: 'multiplier', normalizedValue: formatCanonicalNumber(num) };
    }
  }

  // 4. Latency (ms / s / 秒 / 分钟 / 小时) normalized to milliseconds
  const latencyMatch = core.match(/^(\d+(?:\.\d+)?)\+?(ms|s|秒|分钟|小时)$/i);
  if (latencyMatch) {
    const num = Number.parseFloat(latencyMatch[1]);
    const unit = latencyMatch[2].toLowerCase();
    if (Number.isFinite(num)) {
      const msFactor =
        unit === 'ms'
          ? 1
          : unit === 's' || unit === '秒'
            ? 1_000
            : unit === '分钟'
              ? 60_000
              : 3_600_000;
      return { family: 'latency', normalizedValue: `${formatCanonicalNumber(num * msFactor)}ms` };
    }
  }

  // 5. Throughput (qps / tps / rpm / rps / fps)
  const throughputMatch = core.match(/^(\d+(?:\.\d+)?)\+?(qps|tps|rpm|rps|fps)$/i);
  if (throughputMatch) {
    const num = Number.parseFloat(throughputMatch[1]);
    const unit = throughputMatch[2].toLowerCase();
    if (Number.isFinite(num)) {
      return { family: 'throughput', normalizedValue: `${unit}:${formatCanonicalNumber(num)}` };
    }
  }

  // 6. Data storage size (mb / gb / tb / g) kept in magnitude family without colliding with plain counts
  const storageMatch = core.match(/^(\d+(?:\.\d+)?)\+?(mb|gb|tb|g)$/i);
  if (storageMatch) {
    const num = Number.parseFloat(storageMatch[1]);
    const unit = storageMatch[2].toLowerCase();
    if (Number.isFinite(num)) {
      const mbFactor = unit === 'mb' ? 1 : unit === 'tb' ? 1_048_576 : 1_024;
      return {
        family: 'magnitude',
        normalizedValue: `data:${formatCanonicalNumber(num * mbFactor)}mb`,
      };
    }
  }

  // 7. Magnitude (万 / 亿 / 万亿 / 千 / k / w / m / b)
  const magnitudeMatch = core.match(/^(\d+(?:\.\d+)?)\+?(万亿|万|亿|千|k|w|m|b)$/i);
  if (magnitudeMatch) {
    const num = Number.parseFloat(magnitudeMatch[1]);
    const factor = getScaleFactor(magnitudeMatch[2]);
    if (Number.isFinite(num) && factor !== null) {
      return { family: 'magnitude', normalizedValue: formatCanonicalNumber(num * factor) };
    }
  }

  // 8. Count (人 / 个 / 项 / 家 / 次 / 台 / 天 / 周 / 月 / 年 及同类计数词)
  const countMatch = core.match(
    /^(\d+(?:\.\d+)?)\+?(人团队|人员|人数|人|个月|业务线|个|条|家|套|款|项|份|篇|台|次|天|周|月|年|节点|实例|模块|组件|页面|客户|用户|日活|月活|stars?|years?|months?|weeks?|days?|users?|customers?|clients?|people|employees?|members?|engineers?|teams?|projects?|services?|modules?|pages?)$/i
  );
  if (countMatch) {
    const num = Number.parseFloat(countMatch[1]);
    if (Number.isFinite(num)) {
      const rawUnit = countMatch[2].toLowerCase().replace(/s$/, '');
      const unit = ({ 人团队: '人', 人员: '人', 人数: '人', 个月: '月',
        year: '年', month: '月', week: '周', day: '天', user: '用户', customer: '客户', client: '客户',
        people: '人', module: '模块', page: '页面',
      } as Record<string, string>)[rawUnit] ?? rawUnit;
      return { family: 'count', normalizedValue: `${unit}:${formatCanonicalNumber(num)}` };
    }
  }

  // 9. Plain unitless number only when no explicit dimension/unit is attached
  if (/^\d+(?:\.\d+)?$/.test(core)) {
    const num = Number.parseFloat(core);
    if (Number.isFinite(num)) {
      return { family: 'plain', normalizedValue: formatCanonicalNumber(num) };
    }
  }

  return null;
}

function extractCanonicalNumberSignature(claim: string): string[] {
  const norm = normalizeClaimKey(claim);
  const keys = new Set<string>([norm]);

  // Strictly family-scoped keys: unit-bearing claims never emit bare num:${n} or plain:${n} keys.
  const classified = classifyCanonicalClaim(norm);
  if (classified) {
    keys.add(`${classified.family}:${classified.normalizedValue}`);
  }

  return Array.from(keys);
}

function extractContextualNumericClaims(text: string): ContextualNumericClaim[] {
  if (!text || !text.trim()) return [];
  const masked = maskExemptSpans(text);
  const results: ContextualNumericClaim[] = [];
  const seen = new Set<string>();

  const pushClaim = (raw: string, matchStart: number, matchEnd: number, rawMatchText: string) => {
    const cleaned = raw.trim().replace(/\s+/g, ' ');
    if (!cleaned) return;
    const normKey = normalizeClaimKey(cleaned);
    const statQualifier = detectStatQualifier(masked, matchStart, rawMatchText);
    const comparator = detectNumericComparator(masked, matchStart, matchEnd, rawMatchText);
    const contextKey = `${normKey}|${statQualifier}|${comparator}`;
    if (!seen.has(contextKey)) {
      seen.add(contextKey);
      results.push({
        raw: cleaned,
        sigs: extractCanonicalNumberSignature(cleaned),
        statQualifier,
        comparator,
      });
    }
  };

  for (const match of masked.matchAll(NUMERIC_CLAIM_REGEX)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    pushClaim(match[0], start, end, match[0]);
  }

  for (const match of masked.matchAll(ARROW_COMPARISON_REGEX)) {
    const start = match.index ?? 0;
    const full = match[0];
    const leftNum = match[1];
    const leftUnit = match[2] || '';
    const rightNum = match[3];
    const rightUnit = match[4] || '';
    // Propagate unit across comparison endpoints when only one side states it (e.g. "280 降至 42ms").
    const inferredLeftUnit = leftUnit || rightUnit;
    const inferredRightUnit = rightUnit || leftUnit;
    const leftToken = leftNum ? `${leftNum}${inferredLeftUnit}` : '';
    const rightToken = rightNum ? `${rightNum}${inferredRightUnit}` : '';

    if (leftToken) {
      const leftRaw = `${leftNum}${leftUnit}`;
      const leftStart = start;
      const leftEnd = leftStart + leftRaw.length;
      pushClaim(leftToken, leftStart, leftEnd, leftRaw);
    }
    if (rightToken) {
      const rightRaw = `${rightNum}${rightUnit}`;
      const rightOffset = full.lastIndexOf(rightRaw);
      const rightStart = rightOffset >= 0 ? start + rightOffset : start;
      const rightEnd = rightStart + rightRaw.length;
      pushClaim(rightToken, rightStart, rightEnd, rightRaw);
    }
  }

  // Bare throughput and English counts still need provenance, but labels such as P99 are not claims.
  const withoutClaims = masked
    .replace(NUMERIC_CLAIM_REGEX, (m) => ' '.repeat(m.length))
    .replace(ARROW_COMPARISON_REGEX, (m) => ' '.repeat(m.length))
    .replace(/\b(?:P9[059]|F1)\b/gi, (match) => ' '.repeat(match.length));
  for (const match of withoutClaims.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?/g)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    pushClaim(match[0], start, end, match[0]);
  }

  return results;
}

/**
 * Extracts measurable numeric claims (percentages, currency, latency, scale, counts) from text
 * while exempting calendar years (1900-2100), placeholders, and tech stack version numbers.
 */
export function extractNumericClaims(text: string): string[] {
  const contextual = extractContextualNumericClaims(text);
  const results: string[] = [];
  const seen = new Set<string>();
  for (const item of contextual) {
    const key = normalizeClaimKey(item.raw);
    if (!seen.has(key)) {
      seen.add(key);
      results.push(item.raw);
    }
  }
  return results;
}

function normalizeVerifiedFactsText(verifiedFacts?: string | string[]): string {
  if (!verifiedFacts) return '';
  return Array.isArray(verifiedFacts) ? verifiedFacts.join('\n') : verifiedFacts;
}

function buildGroundedContextMap(text: string): Map<string, Set<string>> {
  const grounded = new Map<string, Set<string>>();
  const claims = extractContextualNumericClaims(text);
  for (const claim of claims) {
    const ctxKey = `${claim.statQualifier}|${claim.comparator}`;
    for (const sig of claim.sigs) {
      let set = grounded.get(sig);
      if (!set) {
        set = new Set<string>();
        grounded.set(sig, set);
      }
      set.add(ctxKey);
    }
  }
  return grounded;
}

/**
 * Checks claims against the original wording and user-verified figures, for both bullets and summaries.
 */
export function auditAiBulletProposal(input: BulletRiskAuditInput): BulletRiskAuditResult {
  const factsText = normalizeVerifiedFactsText(input.verifiedFacts);
  const groundingCorpus = `${input.originalText}\n${factsText}`;

  const originalNumbers = extractNumericClaims(input.originalText);
  const rewrittenContextual = extractContextualNumericClaims(input.rewrittenText);
  const rewrittenNumbers = extractNumericClaims(input.rewrittenText);
  const groundedContextMap = buildGroundedContextMap(groundingCorpus);

  const unverifiedNumbers: string[] = [];
  const unverifiedSeen = new Set<string>();
  const warnings: AiRiskWarning[] = [];

  for (const item of rewrittenContextual) {
    const hasMatchingValue = item.sigs.some((sig) => groundedContextMap.has(sig));
    if (!hasMatchingValue) {
      const key = normalizeClaimKey(item.raw);
      if (!unverifiedSeen.has(key)) {
        unverifiedSeen.add(key);
        unverifiedNumbers.push(item.raw);
        warnings.push({
          code: 'UNVERIFIED_NUMBER',
          claim: item.raw,
          severity: 'high',
          message: `AI 改写新增了原文与已核实事实中未出现的数字声明「${item.raw}」，请核对真实性后再决定是否采纳。`,
        });
      }
      continue;
    }

    const ctxKey = `${item.statQualifier}|${item.comparator}`;
    const hasMatchingContext = item.sigs.some((sig) => groundedContextMap.get(sig)?.has(ctxKey));
    if (!hasMatchingContext) {
      const key = `${normalizeClaimKey(item.raw)}|${ctxKey}`;
      if (!unverifiedSeen.has(key)) {
        unverifiedSeen.add(key);
        if (!unverifiedNumbers.includes(item.raw)) {
          unverifiedNumbers.push(item.raw);
        }
        warnings.push({
          code: 'UNVERIFIED_NUMBER',
          claim: item.raw,
          severity: 'high',
          message: `AI 改写改变了数字「${item.raw}」的统计口径或比较边界（如 P99/平均、精确值/>/≥/约），请人工核实后再决定是否采纳。`,
        });
      }
    }
  }

  let ownershipFlagged = false;
  for (const pattern of OWNERSHIP_PATTERNS) {
    const original = ownershipClaims(input.originalText, pattern);
    const rewritten = ownershipClaims(input.rewrittenText, pattern);
    if (rewritten.length <= original.length) continue;
    const claim = rewritten.find((word) => !original.includes(word)) ?? rewritten[original.length];
    ownershipFlagged = true;
    warnings.push({
      code: 'OWNERSHIP_ESCALATION',
      claim,
      severity: 'high',
      message: `改写新增了原文未支撑的职责表述「${claim}」，请保留真实的个人贡献与协作边界。`,
    });
  }

  // Clause-level ownership-to-object binding guard: detect swapping ownership across clauses
  // (e.g. "主导登录接入，参与支付改造" -> "参与登录接入，主导支付改造").
  if (!ownershipFlagged) {
    const origClauses = parseOwnershipClauses(input.originalText);
    const rewrittenClauses = parseOwnershipClauses(input.rewrittenText);
    const flaggedSwaps = new Set<string>();
    for (const rwClause of rewrittenClauses) {
      if (rwClause.tier === 0 || rwClause.objectTokens.size === 0) continue;
      let bestSupportedOverlap = 0;
      let bestLowerOverlap = 0;
      for (const origClause of origClauses) {
        if (origClause.objectTokens.size === 0) continue;
        const overlap = countTokenOverlap(rwClause.objectTokens, origClause.objectTokens);
        if (origClause.tier >= rwClause.tier) {
          bestSupportedOverlap = Math.max(bestSupportedOverlap, overlap);
        } else {
          bestLowerOverlap = Math.max(bestLowerOverlap, overlap);
        }
      }
      if (bestLowerOverlap > 0 && bestLowerOverlap > bestSupportedOverlap && !flaggedSwaps.has(rwClause.raw)) {
        flaggedSwaps.add(rwClause.raw);
        warnings.push({
          code: 'OWNERSHIP_ESCALATION',
          claim: rwClause.claim,
          severity: 'high',
          message: `改写将原文非主导事项调整为「${rwClause.claim}」（${rwClause.raw}），疑似发生职责对象互换，请人工复核个人贡献边界。`,
        });
      }
    }
  }

  for (const claim of new Set(input.rewrittenText.match(METRIC_PLACEHOLDER_REGEX) ?? [])) {
    warnings.push({
      code: 'UNFILLED_PLACEHOLDER',
      claim,
      severity: 'high',
      message: `正文仍有未填写的占位「${claim}」，请删除或替换为已核实的数据。`,
    });
  }

  const hasHardRisk = warnings.length > 0;
  return {
    passed: !hasHardRisk,
    hasHardRisk,
    defaultChecked: !hasHardRisk,
    unverifiedNumbers,
    warnings,
    originalNumbers,
    rewrittenNumbers,
  };
}

export function verifyEditedCandidate(
  originalText: string,
  editedText: string,
  verifiedFacts?: string[],
): BulletRiskAuditResult {
  return auditAiBulletProposal({ originalText, rewrittenText: editedText, verifiedFacts });
}

function normText(s: string | undefined): string {
  return (s || '').trim().replace(/\s+/g, ' ');
}

function normPhone(s: string | undefined): string {
  return (s || '').replace(/[\s\-()（）]/g, '');
}

function normUrl(s: string | undefined): string {
  return (s || '').trim().replace(/\/+$/, '').toLowerCase();
}

/**
 * Full-document Post-LLM Risk Guard:
 * Hard-blocks identity/contact/link changes, company/role/date tampering, and experience loss or reordering;
 * also audits every rewritten bullet/summary for unverified numeric claims.
 */
export function auditAiFullProposal(input: FullProposalAuditInput): FullProposalAuditResult {
  const { beforeDoc, afterDoc } = input;
  const hardViolations: FullProposalHardViolation[] = [];
  const warnings: FullProposalWarning[] = [];

  // 1. Identity & contact hard invariants
  if (normText(beforeDoc.basics.fullName) !== normText(afterDoc.basics.fullName)) {
    hardViolations.push({
      code: 'IDENTITY_NAME_CHANGED',
      field: 'basics.fullName',
      before: beforeDoc.basics.fullName,
      after: afterDoc.basics.fullName,
      message: `禁止篡改候选人姓名（「${beforeDoc.basics.fullName}」→「${afterDoc.basics.fullName}」）`,
    });
  }
  if (normPhone(beforeDoc.basics.phone) !== normPhone(afterDoc.basics.phone)) {
    hardViolations.push({
      code: 'IDENTITY_PHONE_CHANGED',
      field: 'basics.phone',
      before: beforeDoc.basics.phone,
      after: afterDoc.basics.phone,
      message: `禁止篡改联系电话（「${beforeDoc.basics.phone}」→「${afterDoc.basics.phone}」）`,
    });
  }
  if (normText(beforeDoc.basics.email).toLowerCase() !== normText(afterDoc.basics.email).toLowerCase()) {
    hardViolations.push({
      code: 'IDENTITY_EMAIL_CHANGED',
      field: 'basics.email',
      before: beforeDoc.basics.email,
      after: afterDoc.basics.email,
      message: `禁止篡改联系邮箱（「${beforeDoc.basics.email}」→「${afterDoc.basics.email}」）`,
    });
  }
  if (normUrl(beforeDoc.basics.website) !== normUrl(afterDoc.basics.website)) {
    hardViolations.push({
      code: 'IDENTITY_LINK_CHANGED',
      field: 'basics.website',
      before: beforeDoc.basics.website || '',
      after: afterDoc.basics.website || '',
      message: `禁止篡改个人主页链接（「${beforeDoc.basics.website || ''}」→「${afterDoc.basics.website || ''}」）`,
    });
  }
  if (normUrl(beforeDoc.basics.github) !== normUrl(afterDoc.basics.github)) {
    hardViolations.push({
      code: 'IDENTITY_LINK_CHANGED',
      field: 'basics.github',
      before: beforeDoc.basics.github || '',
      after: afterDoc.basics.github || '',
      message: `禁止篡改 GitHub/代码仓库外链（「${beforeDoc.basics.github || ''}」→「${afterDoc.basics.github || ''}」）`,
    });
  }

  // 2. Experience integrity, ordering, company/role & dates
  const afterExpMap = new Map(afterDoc.experience.map((e, idx) => [e.id, { item: e, idx }]));
  let lastMatchedExpIdx = -1;
  let expReorderedReported = false;

  for (let i = 0; i < beforeDoc.experience.length; i++) {
    const beforeExp = beforeDoc.experience[i];
    const matched = afterExpMap.get(beforeExp.id);

    if (!matched) {
      hardViolations.push({
        code: 'EXPERIENCE_ITEM_MISSING',
        field: `experience[${i}]`,
        before: `${beforeExp.company} · ${beforeExp.role}`,
        after: '(缺失)',
        message: `工作经历条目「${beforeExp.company} · ${beforeExp.role}」丢失，已拦截`,
      });
      continue;
    }

    if (matched.idx < lastMatchedExpIdx && !expReorderedReported) {
      expReorderedReported = true;
      hardViolations.push({
        code: 'EXPERIENCE_REORDERED',
        field: 'experience',
        before: beforeDoc.experience.map((e) => e.id).join(' -> '),
        after: afterDoc.experience.map((e) => e.id).join(' -> '),
        message: '工作经历条目顺序被擅自重排，已拦截',
      });
    }
    lastMatchedExpIdx = Math.max(lastMatchedExpIdx, matched.idx);

    const afterExp = matched.item;
    if (normText(beforeExp.company) !== normText(afterExp.company)) {
      hardViolations.push({
        code: 'EXPERIENCE_COMPANY_CHANGED',
        field: `experience.${beforeExp.id}.company`,
        before: beforeExp.company,
        after: afterExp.company,
        message: `公司名称被篡改（「${beforeExp.company}」→「${afterExp.company}」）`,
      });
    }
    if (normText(beforeExp.role) !== normText(afterExp.role)) {
      hardViolations.push({
        code: 'EXPERIENCE_ROLE_CHANGED',
        field: `experience.${beforeExp.id}.role`,
        before: beforeExp.role,
        after: afterExp.role,
        message: `岗位名称被篡改（「${beforeExp.role}」→「${afterExp.role}」）`,
      });
    }
    if (
      normalizeDateToken(beforeExp.startDate) !== normalizeDateToken(afterExp.startDate) ||
      normalizeDateToken(beforeExp.endDate) !== normalizeDateToken(afterExp.endDate)
    ) {
      hardViolations.push({
        code: 'EXPERIENCE_DATE_CHANGED',
        field: `experience.${beforeExp.id}.dates`,
        before: `${beforeExp.startDate} - ${beforeExp.endDate}`,
        after: `${afterExp.startDate} - ${afterExp.endDate}`,
        message: `「${beforeExp.company}」起止日期被篡改（${beforeExp.startDate}-${beforeExp.endDate} → ${afterExp.startDate}-${afterExp.endDate}）`,
      });
    }
  }

  // 3. Project integrity & date protection
  const afterProjMap = new Map(afterDoc.projects.map((p, idx) => [p.id, { item: p, idx }]));
  let lastMatchedProjIdx = -1;
  let projReorderedReported = false;

  for (let i = 0; i < beforeDoc.projects.length; i++) {
    const beforeProj = beforeDoc.projects[i];
    const matched = afterProjMap.get(beforeProj.id);
    if (!matched) {
      hardViolations.push({
        code: 'PROJECT_ITEM_MISSING',
        field: `projects[${i}]`,
        before: beforeProj.name,
        after: '(缺失)',
        message: `项目经历条目「${beforeProj.name}」丢失，已拦截`,
      });
      continue;
    }
    if (matched.idx < lastMatchedProjIdx && !projReorderedReported) {
      projReorderedReported = true;
      hardViolations.push({
        code: 'PROJECT_REORDERED',
        field: 'projects',
        before: beforeDoc.projects.map((p) => p.id).join(' -> '),
        after: afterDoc.projects.map((p) => p.id).join(' -> '),
        message: '项目经历条目顺序被擅自重排，已拦截',
      });
    }
    lastMatchedProjIdx = Math.max(lastMatchedProjIdx, matched.idx);

    const afterProj = matched.item;
    if (
      normalizeDateToken(beforeProj.startDate) !== normalizeDateToken(afterProj.startDate) ||
      normalizeDateToken(beforeProj.endDate) !== normalizeDateToken(afterProj.endDate)
    ) {
      hardViolations.push({
        code: 'PROJECT_DATE_CHANGED',
        field: `projects.${beforeProj.id}.dates`,
        before: `${beforeProj.startDate} - ${beforeProj.endDate}`,
        after: `${afterProj.startDate} - ${afterProj.endDate}`,
        message: `项目「${beforeProj.name}」起止日期被篡改`,
      });
    }
  }

  // 4. Education core facts protection
  const afterEduMap = new Map(afterDoc.education.map((ed) => [ed.id, ed]));
  for (const beforeEdu of beforeDoc.education) {
    const afterEdu = afterEduMap.get(beforeEdu.id);
    if (
      !afterEdu ||
      normText(beforeEdu.school) !== normText(afterEdu.school) ||
      normalizeDateToken(beforeEdu.startDate) !== normalizeDateToken(afterEdu.startDate) ||
      normalizeDateToken(beforeEdu.endDate) !== normalizeDateToken(afterEdu.endDate)
    ) {
      hardViolations.push({
        code: 'EDUCATION_TAMPERED',
        field: `education.${beforeEdu.id}`,
        before: `${beforeEdu.school} (${beforeEdu.startDate}-${beforeEdu.endDate})`,
        after: afterEdu ? `${afterEdu.school} (${afterEdu.startDate}-${afterEdu.endDate})` : '(缺失)',
        message: `教育背景「${beforeEdu.school}」被删改或日期变动`,
      });
    }
  }

  // A figure in a different bullet is not evidence for a new claim in the summary.
  const verifiedFacts = input.verifiedFacts ?? beforeDoc.verifiedFacts?.map((fact) => fact.answer);

  const summaryCheck = auditAiBulletProposal({
    originalText: beforeDoc.basics.summary,
    rewrittenText: afterDoc.basics.summary,
    verifiedFacts,
  });
  for (const w of summaryCheck.warnings) {
    warnings.push({ ...w, targetPath: 'basics.summary' });
  }

  const beforeBulletMap = new Map<string, string>();
  for (const exp of beforeDoc.experience) {
    for (const b of exp.bullets) beforeBulletMap.set(b.id, b.text);
  }
  for (const proj of beforeDoc.projects) {
    for (const b of proj.bullets) beforeBulletMap.set(b.id, b.text);
  }

  for (const exp of afterDoc.experience) {
    for (const b of exp.bullets) {
      const orig = beforeBulletMap.get(b.id) ?? '';
      const res = auditAiBulletProposal({
        originalText: orig,
        rewrittenText: b.text,
        verifiedFacts,
      });
      for (const w of res.warnings) {
        warnings.push({
          ...w,
          targetPath: `experience.${exp.id}.bullets.${b.id}`,
          bulletId: b.id,
        });
      }
    }
  }

  for (const proj of afterDoc.projects) {
    const summary = auditAiBulletProposal({
      originalText: beforeDoc.projects.find((item) => item.id === proj.id)?.summary ?? '',
      rewrittenText: proj.summary,
      verifiedFacts,
    });
    for (const w of summary.warnings) warnings.push({ ...w, targetPath: `projects.${proj.id}.summary` });
    for (const b of proj.bullets) {
      const orig = beforeBulletMap.get(b.id) ?? '';
      const res = auditAiBulletProposal({
        originalText: orig,
        rewrittenText: b.text,
        verifiedFacts,
      });
      for (const w of res.warnings) {
        warnings.push({
          ...w,
          targetPath: `projects.${proj.id}.bullets.${b.id}`,
          bulletId: b.id,
        });
      }
    }
  }

  return {
    passed: hardViolations.length === 0,
    hasHardRisk: hardViolations.length > 0 || warnings.length > 0,
    hardViolations,
    warnings,
  };
}
