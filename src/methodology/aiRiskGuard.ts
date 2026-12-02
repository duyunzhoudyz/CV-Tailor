/**
 * Post-LLM deterministic Risk Guard (Wave 2A bidirectional contract).
 * - Eliminates false positives: normalized "从 0 到 1" when grounded, entry-scoped techStack
 *   numeric terms (RocketMQ 5.0, AWS S3, ECharts 5, Tier-0, L1), P99 + comparator window fix,
 *   and traceable summary numeric provenance across experience/project bullets & yearsOfExperience.
 * - Closes false negatives: strict targetRef isolation for verifiedFacts, grouped
 *   (statQualifier, comparator, unit) verification, multi-number object-metric swap detection
 *   (METRIC_OBJECT_SWAPPED), and unverified JD hard-skill stuffing block (UNVERIFIED_SKILL_ADDED).
 * - Classifies arithmetic derivations from exact non-percent baseline pairs as DERIVED_RATIO
 *   (defaultChecked = false, requiring explicit user confirmation without "fabricated" stigma).
 */

import {
  ResumeDocument,
  RoleCategory,
  VerifiedFact,
  normalizeDateToken,
} from '../core/resumeSchema';
import {
  METRIC_PLACEHOLDER_REGEX,
  getMetricPlaceholderHint,
} from './methodologyContract';
import { extractJdKeywords } from './resumeAuditEngine';
import { matchesTechTerm, splitTechBaseAndVersion } from './techLexicon';

export { METRIC_PLACEHOLDER_REGEX, getMetricPlaceholderHint };

export type AiRiskWarningCode =
  | 'UNVERIFIED_NUMBER'
  | 'OWNERSHIP_ESCALATION'
  | 'UNFILLED_PLACEHOLDER'
  | 'METRIC_OBJECT_SWAPPED'
  | 'UNVERIFIED_SKILL_ADDED'
  | 'DERIVED_RATIO';

export interface AiRiskWarning {
  code: AiRiskWarningCode;
  claim: string;
  message: string;
  severity: 'high' | 'medium';
}

export interface FactTargetScope {
  section: 'basics' | 'experience' | 'projects';
  itemId?: string;
  bulletId?: string;
}

export interface NumericProvenanceTrace {
  claim: string;
  source: string;
}

export interface BulletRiskAuditInput {
  originalText: string;
  rewrittenText: string;
  verifiedFacts?: string | string[] | VerifiedFact[];
  /** Entry-local techStack only (NEVER merge global resume skills!). */
  techStack?: string[];
  /** Strict target scope for resolving structured VerifiedFact[] items. */
  targetScope?: FactTargetScope;
  /** Optional document reference for verifying bare-ID uniqueness in legacy targetRef values. */
  doc?: ResumeDocument;
  /** Additional traceable numeric sources (used for polishedSummary grounding only; never for ownership). */
  extraNumericSources?: Array<{ label: string; text: string }>;
  /** Target JD text and/or extracted JD keywords for UNVERIFIED_SKILL_ADDED detection. */
  targetJd?: string;
  jdKeywords?: string[];
  roleCategory?: RoleCategory;
  /** Additional grounded skill corpus (e.g. full resume proven stack when auditing summary only). */
  extraGroundedSkillText?: string;
}

export interface BulletRiskAuditResult {
  passed: boolean;
  hasHardRisk: boolean;
  defaultChecked: boolean;
  unverifiedNumbers: string[];
  warnings: AiRiskWarning[];
  originalNumbers: string[];
  rewrittenNumbers: string[];
  provenanceTraces?: NumericProvenanceTrace[];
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
  verifiedFacts?: string | string[] | VerifiedFact[];
}

export interface FullProposalAuditResult {
  passed: boolean;
  hasHardRisk: boolean;
  hardViolations: FullProposalHardViolation[];
  warnings: FullProposalWarning[];
}

// Standard runtime/language version patterns exempted in standalone extractNumericClaims.
const TECH_VERSION_EXEMPTION_REGEX =
  /\b(?:python|vue|react|angular|next(?:\.js)?|nuxt|node(?:\.js)?|java|jdk|jre|go|golang|rust|c\+\+|typescript|javascript|es|html|css|http|https|oauth|tls|ssl|ipv|mysql|postgresql|postgres|redis|kafka|docker|k8s|kubernetes|gpt|claude|qwen|glm|llama|deepseek|gemini|vite|webpack|tailwind|spring(?:\s+boot)?|cuda|tensorrt|ios|android|wcag|rfc|cet|web|ts|php|ruby|swift|kotlin|dotnet|\.net|rollup|graphql|grpc|protobuf|linux|ubuntu|centos|windows|macos)\s*[/._-]?\s*v?\d+(?:\.\d+)*(?:[a-z])?\b/gi;

const STANDALONE_SEMVER_REGEX = /\bv\d+(?:\.\d+)+\b/gi;
const SCOPED_STANDARD_REGEX = /\b(?:CAS|IFRS|ASC|GB\s*\/\s*T)\s*\d+(?:[.-]\d+)*(?![A-Za-z0-9.])/gi;

// Note: "0-1 / 从0到1" is intentionally NOT globally exempted here; it is gated by source grounding!
const B2B_B2C_EXEMPTION_REGEX = /\b(?:b2b|b2c|c2c|o2o|b2b2c|2b|2c)\b/gi;

// Matches "从0到1", "从 0 到 1", "0-1", "0到1", "0至1", "0 to 1" without colliding with decimals or unit ranges like "0-1ms".
const ZERO_TO_ONE_VARIANT_REGEX =
  /(?:从\s*)?(?<![\d.])0\s*(?:[-~～—–]|到|至|\bto\b)\s*1(?![\d.%％]|(?:\s*(?:ms|s|秒|分钟|小时|万|亿|元|美元|倍|x|%|％|pp|pt|gb|mb|tb|kb|qps|tps|rps|fps|人|个|次|天|周|月|年|条|家|台)\b))/gi;

const DATE_EXEMPTION_REGEX =
  /(?<![\d.,¥$€])(?:19\d{2}|20\d{2}|2100)(?:\s*年(?:\d{1,2}月)?(?:\d{1,2}日)?|[./-](?:0?[1-9]|1[0-2])(?:[./-]\d{1,2})?)(?![\d%万亿倍])/g;

const DECIMAL = String.raw`(?<![\d.])(?:[+−-]\s*)?\d+(?:,\d{3})*(?:\.\d+)?`;
const CURRENCY_CODE = 'CNY|RMB|USD|EUR|GBP|HKD|CAD|AUD|SGD|TWD|JPY';
const DOLLAR_SYMBOL = String.raw`(?:US|HK|CA|AU|SG|NT)\$`;
const CURRENCY_PREFIX = String.raw`(?:\b${DOLLAR_SYMBOL}|[¥￥$€£]|\b(?:${CURRENCY_CODE})\b)`;
const CURRENCY_SCALE = '万亿|万|亿|千|百|thousand|million|billion|[kmwb]';
const ZH_CURRENCY = '美金|美元|人民币|港元|港币|欧元|英镑|日元|元';
const EN_CURRENCY = String.raw`(?:(?:US|U\.S\.|HK|Hong\s+Kong|CA|Canadian|AU|Australian|SG|Singapore|NT)\s+)?dollars?|euros?|pounds?|yen|yuan`;
const CURRENCY_SUFFIX = `(?:${ZH_CURRENCY}|(?:${CURRENCY_CODE}|${EN_CURRENCY})(?![A-Za-z0-9]))`;
const SUFFIX_CURRENCY_VALUE = String.raw`(?:(?:${CURRENCY_SCALE})\s*)?${CURRENCY_SUFFIX}`;
const PREFIX_CURRENCY_KEY = new RegExp(String.raw`^(${DOLLAR_SYMBOL}|[¥$€£]|${CURRENCY_CODE})([+-]?\d+(?:\.\d+)?)(${CURRENCY_SCALE})?$`, 'i');
const SUFFIX_CURRENCY_KEY = new RegExp(String.raw`^([+-]?\d+(?:\.\d+)?)\+?(${CURRENCY_SCALE})?(${ZH_CURRENCY}|${CURRENCY_CODE}|${EN_CURRENCY.replaceAll(String.raw`\s+`, '')})$`, 'i');
const DOLLAR_CODES: Readonly<Record<string, string>> = {
  us: 'usd', 'u.s.': 'usd', hk: 'hkd', hongkong: 'hkd', ca: 'cad', canadian: 'cad',
  au: 'aud', australian: 'aud', sg: 'sgd', singapore: 'sgd', nt: 'twd',
};
const CURRENCY_CODES: Readonly<Record<string, string>> = {
  '¥': 'cny', rmb: 'cny', 人民币: 'cny', 元: 'cny', yuan: 'cny',
  '$': 'usd', 美元: 'usd', 美金: 'usd', dollar: 'usd', dollars: 'usd',
  'us$': 'usd', 'hk$': 'hkd', 'ca$': 'cad', 'au$': 'aud', 'sg$': 'sgd', 'nt$': 'twd',
  '€': 'eur', 欧元: 'eur', euro: 'eur', euros: 'eur',
  '£': 'gbp', 英镑: 'gbp', pound: 'gbp', pounds: 'gbp',
  港元: 'hkd', 港币: 'hkd', 日元: 'jpy', yen: 'jpy',
};
const ZH_UNITS = '个?百分点|基点|秒|分钟|小时|倍|万亿|万平|万|亿|千|天|周|个月|月|年|次|人团队|人员|人次|人数|人|个|条|家|套|款|项|份|篇|台|例|张\\s*(?:病床|床位)|床|课时|节|件|单|户|座|吨|公里|毫克|微克|千克|公斤|克|毫升|微升|升|毫米|厘米|米|节点|实例|业务线|模块|组件|页面|客户|用户|日活|月活';
const EN_UNITS = 'percentage points?|percent|pp|pt|bps|ms|s|qps|tps|rpm|rps|fps|x|gb|tb|mb|stars?|years?|months?|weeks?|days?|users?|customers?|clients?|people|employees?|members?|engineers?|teams?|projects?|services?|modules?|pages?|papers?|publications?|[kwmb]|kg|mg|[μµu]g|ng|pg|g|mL|[μµu]L|dL|L|mm|cm|[μµu]m|nm|km|ha|m[²³23]|kWh|Wh|kW|W|MPa|kPa|Pa|mmHg|mol|mmol|dB|IU|Hz|kHz|MHz|GHz|FTEs?|oz|lbs?|psi';
const CLAIM_UNIT = String.raw`(?:[%％°℃]|${SUFFIX_CURRENCY_VALUE}|${ZH_UNITS}|(?:${EN_UNITS})(?![A-Za-z0-9]))`;
const CLAIM_WITH_UNIT = String.raw`${DECIMAL}(?:\s*\+)?(?:\s*[A-Za-zμµ]{1,6}(?:[/^·][A-Za-zμµ0-9]{1,6})+|\s*${CLAIM_UNIT}|[A-Za-zμµ][A-Za-zμµ0-9²³/^·]*)`;
const NUMERIC_CLAIM_REGEX = new RegExp([
  String.raw`${CURRENCY_PREFIX}\s*${DECIMAL}(?:\s*(?:${CURRENCY_SCALE})(?![A-Za-z]))?`,
  String.raw`(?:\b(?:GPA|IF)\b|影响因子)\s*[:：]?\s*${DECIMAL}(?:\s*\/\s*\d+(?:\.\d+)?)?`,
  String.raw`\b(?:P9[059]|P50|SLA|NPS|ROI|AUC|NDCG|F1|Top)\s*(?:<=|>=|≤|≥|<|>|达|约|为|降至|提至|提升至)?\s*(?:${CLAIM_WITH_UNIT}|${DECIMAL})`,
  String.raw`前\s*${DECIMAL}\s*[%％]`,
  CLAIM_WITH_UNIT,
].join('|'), 'gi');
const BARE_NUMBER_REGEX = new RegExp(DECIMAL, 'g');
const METRIC_NUMBER_PREFIX_REGEX = new RegExp(String.raw`^(?:(?:\b(?:P9[059]|P50|SLA|NPS|ROI|AUC|NDCG|F1|Top|QPS|TPS|RPM|RPS|FPS)\b)\s*(?:峰值|均值|平均)?\s*(?:<=|>=|≤|≥|<|>|达到?|约|为|降至|提至|提升至|突破|超|稳定在|保持在)?\s*|(?:\b(?:GPA|IF)\b|影响因子)\s*[:：]?\s*|前\s*|${CURRENCY_PREFIX}\s*)`, 'i');

// Prefix throughput syntax such as "峰值 QPS 达到 1800" / "TPS 达 5000" so QPS numbers carry throughput family.
const PREFIX_THROUGHPUT_CLAIM_REGEX =
  /\b(QPS|TPS|RPM|RPS|FPS)\s*(?:峰值|均值|平均)?\s*(?:<=|>=|≤|≥|<|>|达到?|为|约|突破|超|稳定在|保持在|(?:提(?:升)?|提高|降(?:低)?)?[至到])?\s*([+−-]?\d+(?:,\d{3})*(?:\.\d+)?)(?!\d|\.\d|\s*(?:%|％|个?百分点|ms|s\b|秒|倍|万|亿|k|m|w|b))/gi;

const ARROW_COMPARISON_REGEX =
  new RegExp(String.raw`(${DECIMAL})\s*(${CLAIM_UNIT})?\s*(?:->|→|降至|降到|缩短至|缩短到|压降至|压降到|提至|提升至|提升到)\s*(${DECIMAL})\s*(${CLAIM_UNIT})?`, 'gi');

// A coordinated “and [metric] by” can share the verb of the preceding “from X to Y”.
const EN_COORDINATED_METRIC_DELTA = new RegExp(
  String.raw`\bfrom\s+${DECIMAL}\s*(?:${CLAIM_UNIT})?\s+to\s+${DECIMAL}\s*(?:${CLAIM_UNIT})?\s+and\s+(?:[A-Za-z-]+\s+){0,6}(?:rate|time|latency|size|costs?)\s+by\s*$`, 'i',
);

// Broader baseline pair extractor for DERIVED_RATIO (supports "由 480ms 降至 60ms", "480ms -> 60ms", "from 480ms to 60ms").
const EXACT_BASELINE_PAIR_REGEX =
  new RegExp(String.raw`(?:(由|从|\bfrom\b)\s*)?(${DECIMAL})\s*(${CLAIM_UNIT})?\s*(->|→|降至|降到|缩短至|缩短到|压降至|压降到|减少至|减少到|提至|提升至|提升到|提高至|提高到|增至|增长至|\bto\b|至|到)\s*(${DECIMAL})\s*(${CLAIM_UNIT})?`, 'gi');

const OWNERSHIP_PATTERNS = [
  /(?:独立|独自|单独)(?:负责|承担|完成|交付|主导|设计|开发|落地|推进)|全权负责|\b(?:solely|single[- ]?handedly|independently|sole owner)\b/gi,
  /主导|牵头|统筹|带领|领导(?!交办|力)|总负责|负责人|\b(?:led|spearhead(?:ed|s|ing)?|headed|owned|owner|drove|(?:team|technical|project) lead|(?:lead|leading|managed) (?:a |the )?(?:team|project|migration|initiative))\b/gi,
];
const SUPPORT_PREFIX =
  /(?:协助|帮助|配合|参与|跟台)(?:的)?(?:团队|上级|同事)?\s*$|(?:团队|上级|同事)(?:曾|正在|负责)?\s*$|\b(?:assist(?:ed|ing)?|help(?:ed|ing)?|support(?:ed|ing)?|team|manager|who)(?:\s+(?:in|with|to|the|their|our|a|team)){0,3}\s*$/i;

function escapeRegexLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Words that must NEVER be treated as a tech-stack identifier before a number.
const NON_TECH_NUMBER_WORDS = new Set([
  'p99', 'p95', 'p90', 'p50', 'sla', 'nps', 'roi', 'roas', 'auc', 'ndcg', 'f1', 'top',
  'qps', 'tps', 'rpm', 'rps', 'fps', 'lcp', 'inp', 'cls', 'fcp', 'ttft', 'tpot',
  'arr', 'mrr', 'ndr', 'nrr', 'gmv', 'dau', 'mau', 'arpu', 'ltv', 'cac', 'cpa', 'ctr', 'cvr',
  'under', 'below', 'over', 'above', 'about', 'around', 'nearly', 'approx', 'approximately',
  'least', 'most', 'than', 'up', 'to', 'from', 'by', 'in', 'on', 'at', 'of', 'for', 'with',
  'and', 'or', 'the', 'a', 'an', 'is', 'was', 'are', 'were', 'serving', 'hitting', 'reached',
  'reaching', 'throughput', 'latency', 'users', 'customers', 'clients', 'people', 'members',
  'teams', 'days', 'weeks', 'months', 'years', 'hours', 'minutes', 'seconds', 'items', 'pages',
  'modules', 'services', 'projects', 'orders', 'requests', 'queries', 'nodes', 'instances',
  'cny', 'rmb', 'usd', 'eur', 'gbp', 'hkd', 'jpy', 'gpa', 'if', 'iso', 'cas', 'ifrs', 'asc', 'sci', 'ssci', 'cssci', 'jcr', 'cet', 'cet-4', 'cet-6',
]);

const TRAILING_METRIC_UNIT_GUARD =
  new RegExp(String.raw`^(?:\s*\+)?\s*(?:${CLAIM_UNIT}|thousand\b|million\b|billion\b)`, 'i');

/**
 * Builds regex patterns for numeric-bearing technical terms grounded ONLY in the current
 * entry's original text, entry-local techStack, or entry-scoped verifiedFacts.
 * (e.g. RocketMQ 5.0, AWS S3, ECharts 5, Tier-0, L1).
 */
function buildScopedTechExemptionPatterns(
  originalText: string,
  techStack?: string[],
  scopedFactsText?: string
): RegExp[] {
  const rawPhrases = new Set<string>();

  const registerTerm = (raw: string) => {
    const cleaned = raw.normalize('NFKC').trim().replace(/\s+/g, ' ');
    if (!cleaned || !/\d/.test(cleaned)) return;
    if (/^(?:p9[059]|p50|f1)$/i.test(cleaned)) return;
    if (/^(?:ISO|CAS|IFRS|ASC|GB\s*\/\s*T|(?:SCI|SSCI|CSSCI)\s*Q)(?=\s*\d)/i.test(cleaned)) return;
    rawPhrases.add(cleaned);

    // Also allow standalone alphanumeric code tokens inside a multi-word techStack item (e.g. "S3" in "AWS S3"),
    // but NEVER bare numbers like "5.0" in "RocketMQ 5.0".
    for (const part of cleaned.split(/\s+/)) {
      if (
        /^[A-Za-z]{1,10}[-_]?\d+(?:\.\d+)*[A-Za-z0-9]*$/.test(part) &&
        !/^(?:p9[059]|p50|f1|top\d+)$/i.test(part) &&
        !/^\d/.test(part)
      ) {
        rawPhrases.add(part);
      }
    }
  };

  for (const item of techStack ?? []) {
    if (item && item.trim()) {
      registerTerm(item);
    }
  }

  const localSource = `${originalText || ''}\n${scopedFactsText || ''}`.normalize('NFKC');
  if (localSource.trim()) {
    for (const [standard] of originalText.normalize('NFKC').matchAll(SCOPED_STANDARD_REGEX)) {
      rawPhrases.add(standard.replace(/\s*\/\s*/g, '/').replace(/\s*(?=\d)/, ' '));
    }
    // 1. Compact or hyphenated tech/tier identifiers in original text: Tier-0, L1, L2, S3, EC2, UTF-8, WebGL2, 3D
    const compactMatches = localSource.matchAll(
      /(?<![A-Za-z0-9])(?:[A-Za-z]{1,12}[-_]\d+(?:\.\d+)*|[A-Za-z]{1,8}\d+(?:[A-Za-z0-9.]*)?|[23]D)(?![A-Za-z0-9.%％])/g
    );
    for (const m of compactMatches) {
      const token = m[0];
      const endPos = (m.index ?? 0) + token.length;
      const prefixAlpha = token.match(/^[A-Za-z]+/)?.[0]?.toLowerCase() ?? '';
      if (prefixAlpha && NON_TECH_NUMBER_WORDS.has(prefixAlpha)) continue;
      if (TRAILING_METRIC_UNIT_GUARD.test(localSource.slice(endPos, endPos + 12))) continue;
      registerTerm(token);
    }

    // 2. Spaced tech product + version in original text: RocketMQ 5.0, ECharts 5, Dubbo 3.2, AWS S3
    const spacedMatches = localSource.matchAll(
      /(?<![A-Za-z0-9])([A-Za-z][A-Za-z0-9+#._-]{1,24})\s+(v?\d+(?:\.\d+)*|[A-Za-z]{1,4}\d+)(?![A-Za-z0-9.%％])/g
    );
    for (const m of spacedMatches) {
      const head = m[1].toLowerCase();
      const full = m[0];
      const endPos = (m.index ?? 0) + full.length;
      if (NON_TECH_NUMBER_WORDS.has(head)) continue;
      if (TRAILING_METRIC_UNIT_GUARD.test(localSource.slice(endPos, endPos + 12))) continue;
      registerTerm(full);
    }
  }

  return Array.from(rawPhrases)
    .sort((a, b) => b.length - a.length)
    .map((phrase) => {
      const escaped = escapeRegexLiteral(phrase).replace(/\s+/g, '\\s*').replace(/\//g, '\\s*/\\s*');
      return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9.])`, 'gi');
    });
}

/**
 * Strictly resolves `VerifiedFact[]` by `targetRef`:
 * - Facts WITHOUT `targetRef` are NEVER used as numeric or ownership whitelists.
 * - Matches `section:itemId:bulletId`, `section:bulletId`, or `section:itemId` accurately.
 * - Bare IDs (no `:`) are accepted ONLY when uniquely locatable across the document (no loose `.endsWith`).
 */
export function resolveScopedVerifiedFacts(
  facts: VerifiedFact[] | undefined,
  scope: FactTargetScope,
  doc?: ResumeDocument
): string[] {
  if (!facts || facts.length === 0) return [];

  let bareIdFrequency: Map<string, number> | null = null;
  if (doc) {
    bareIdFrequency = new Map<string, number>();
    const bump = (id: string | undefined) => {
      if (!id) return;
      bareIdFrequency!.set(id, (bareIdFrequency!.get(id) ?? 0) + 1);
    };
    for (const exp of doc.experience) {
      bump(exp.id);
      for (const b of exp.bullets) bump(b.id);
    }
    for (const proj of doc.projects) {
      bump(proj.id);
      for (const b of proj.bullets) bump(b.id);
    }
  }

  const RESERVED_SECTIONS = new Set([
    'target',
    'basics',
    'experience',
    'projects',
    'skills',
    'education',
    'layout',
  ]);

  const matchedAnswers: string[] = [];
  for (const fact of facts) {
    const rawRef = (fact.targetRef || '').trim();
    const answer = (fact.answer || '').trim();
    if (!rawRef || !answer) continue;

    const parts = rawRef
      .split(':')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length === 0) continue;

    let isMatch = false;

    if (parts.length >= 3) {
      const [sec, itemId, bulletId] = parts;
      if (scope.section !== 'basics' && scope.bulletId) {
        isMatch =
          sec === scope.section &&
          bulletId === scope.bulletId &&
          (!scope.itemId || itemId === scope.itemId);
      } else if (scope.section === 'projects' && !scope.bulletId && bulletId === 'summary') {
        isMatch = sec === 'projects' && Boolean(scope.itemId) && itemId === scope.itemId;
      }
    } else if (parts.length === 2) {
      const [sec, targetId] = parts;
      if (scope.section === 'basics') {
        isMatch = sec === 'basics' && targetId === 'summary';
      } else if (sec === scope.section) {
        if (scope.bulletId) {
          // Matches either `section:bulletId` or `section:itemId` of the owning entry
          const matchesBullet = targetId === scope.bulletId;
          const matchesParentItem =
            Boolean(scope.itemId) &&
            targetId === scope.itemId &&
            (!doc ||
              (scope.section === 'experience'
                ? doc.experience.some((e) => e.id === targetId)
                : doc.projects.some((p) => p.id === targetId)));
          isMatch = matchesBullet || matchesParentItem;
        } else if (scope.itemId) {
          isMatch = targetId === scope.itemId;
        }
      }
    } else if (parts.length === 1) {
      const single = parts[0];
      if (single === 'basics') {
        isMatch = scope.section === 'basics';
      } else if (!RESERVED_SECTIONS.has(single)) {
        // Legacy bare ID: allowed ONLY when uniquely identifiable (exact match, never endsWith)
        const isUniqueInDoc = bareIdFrequency ? bareIdFrequency.get(single) === 1 : true;
        if (isUniqueInDoc) {
          if (scope.bulletId) {
            isMatch = single === scope.bulletId;
          } else if (scope.itemId) {
            isMatch = single === scope.itemId;
          }
        }
      }
    }

    if (isMatch) {
      matchedAnswers.push(answer);
    }
  }

  return matchedAnswers;
}

/**
 * Builds traceable numeric sources for `polishedSummary`:
 * `[beforeDoc.basics.summary, beforeDoc.basics.yearsOfExperience, ...experience/project bullets]`
 */
export function buildSummaryExtraNumericSources(
  beforeDoc: ResumeDocument
): Array<{ label: string; text: string }> {
  const sources: Array<{ label: string; text: string }> = [];
  const yoe = (beforeDoc.basics.yearsOfExperience || '').trim();
  if (yoe) {
    const normalizedYoe = /^\d+(?:\.\d+)?\+?$/.test(yoe) ? `${yoe}年 ${yoe} years` : yoe;
    sources.push({ label: 'basics.yearsOfExperience', text: normalizedYoe });
  }
  for (const exp of beforeDoc.experience) {
    for (const b of exp.bullets) {
      if (b.text.trim()) {
        sources.push({
          label: `experience:${exp.id}:${b.id}`,
          text: b.text,
        });
      }
    }
  }
  for (const proj of beforeDoc.projects) {
    if (proj.summary && proj.summary.trim()) {
      sources.push({
        label: `projects:${proj.id}:summary`,
        text: proj.summary,
      });
    }
    for (const b of proj.bullets) {
      if (b.text.trim()) {
        sources.push({
          label: `projects:${proj.id}:${b.id}`,
          text: b.text,
        });
      }
    }
  }
  sources.push(...collectEducationAndCredentialSources(beforeDoc));
  return sources;
}

function collectEducationAndCredentialSources(doc: ResumeDocument): Array<{ label: string; text: string }> {
  return [
    ...doc.education.flatMap((education) => [
      { label: `education:${education.id}:degree`, text: education.degree },
      { label: `education:${education.id}:major`, text: education.major },
      { label: `education:${education.id}:honors`, text: education.honors },
      { label: `education:${education.id}:gpa`, text: /^\s*\d/.test(education.gpa) ? `GPA ${education.gpa}` : education.gpa },
    ]),
    ...doc.certifications.map((text, index) => ({ label: `certifications:${index}`, text })),
    ...(doc.customSections ?? []).flatMap((section) => [
      { label: `customSections:${section.id}:title`, text: section.title },
      ...section.items.map((text, index) => ({ label: `customSections:${section.id}:${index}`, text })),
    ]),
  ].filter(({ text }) => text?.trim());
}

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
    .split(
      /[，,；;。.!?！？\n]+|\s*(?:并且|同时|以及|且)\s*|(?<=[\u4e00-\u9fff])并(?!发|行|购|列|存|且)(?=[\u4e00-\u9fff])|\s+(?:and|while|whereas|but)\s+/gi
    )
    .map((clause) => clause.trim())
    .filter(Boolean);
}

function extractObjectTokensFromText(rawObject: string): Set<string> {
  const cleaned = rawObject
    .replace(/^(?:主要|日常)?(?:参与|协助|配合|帮助|负责|支持|完成|处理|推进|开展|进行)(?:了|过)?/, '')
    .replace(
      /^(?:assisted\s+(?:in|with)?|helped\s+(?:in|with)?|participated\s+in|supported|contributed\s+to|worked\s+on|responsible\s+for)\s+/i,
      ''
    )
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

type StatQualifier = '' | 'p99' | 'p95' | 'p90' | 'p50' | 'avg' | 'daily-avg' | 'monthly-avg' | 'max' | 'min';
type NumericComparator = 'exact' | 'gt' | 'gte' | 'lt' | 'lte' | 'approx';
type NumericDirection = 'increase' | 'decrease' | 'not-increase' | 'not-decrease' | '';

interface ContextualNumericClaim {
  raw: string;
  sigs: string[];
  family: NumberClaimFamily | 'phrase';
  numericValue: number | null;
  statQualifier: StatQualifier;
  comparator: NumericComparator;
  direction?: NumericDirection;
  start: number;
  end: number;
  arrowGroupId?: number;
}

const STAT_QUALIFIER_PATTERNS: ReadonlyArray<readonly [Exclude<StatQualifier, ''>, RegExp]> = [
  ['p99', /\bp99\b/gi],
  ['p95', /\bp95\b/gi],
  ['p90', /\bp90\b/gi],
  ['p50', /\bp50\b|\bmedian\b|中位[数值]?/gi],
  ['avg', /\b(?:avg|average|mean)\b|平均|均值/gi],
  ['daily-avg', /\bdaily\s+(?:avg|average|mean)\b|日均|日平均/gi],
  ['monthly-avg', /\bmonthly\s+(?:avg|average|mean)\b|月均|月平均/gi],
  ['max', /\b(?:max|maximum|peak)\b|最高|最大|峰值/gi],
  ['min', /\b(?:min|minimum)\b|最低|最小/gi],
];

function findClauseBounds(text: string, index: number): { start: number; end: number } {
  const boundaryRe = /[，,；;。.!?！？\n]/;
  const isBoundary = (at: number) => boundaryRe.test(text[at]) &&
    !(/[.,]/.test(text[at]) && /\d/.test(text[at - 1] ?? '') && /\d/.test(text[at + 1] ?? ''));
  let start = index;
  while (start > 0 && !isBoundary(start - 1)) {
    start -= 1;
  }
  let end = index;
  while (end < text.length && !isBoundary(end)) {
    end += 1;
  }
  return { start, end };
}

/**
 * Computes the character offset inside `rawMatchText` where the actual metric number starts
 * (skipping metric label prefixes such as "P99 < " or "QPS 达到 " whose label names contain digits).
 */
function findMetricNumberOffsetInMatch(rawMatchText: string): number {
  return METRIC_NUMBER_PREFIX_REGEX.exec(rawMatchText)?.[0].length ?? 0;
}

function detectStatQualifier(
  masked: string,
  numStart: number,
  prevNumEndInClause: number
): StatQualifier {
  const { start: clauseStart } = findClauseBounds(masked, numStart);
  const windowStart = Math.max(clauseStart, prevNumEndInClause);
  const rawScope = masked.slice(windowStart, numStart);
  const scope = rawScope.split(/(?:并且?|以及|同时|而且|\band\b)/i).pop() ?? rawScope;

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
  numStart: number,
  numEnd: number,
  coreValueText: string,
  prevNumEndInClause: number
): NumericComparator {
  const { start: clauseStart, end: clauseEnd } = findClauseBounds(masked, numStart);
  const leftStart = Math.max(clauseStart, prevNumEndInClause, numStart - 32);
  const nearLeft = masked.slice(leftStart, numStart);
  const nearRight = masked.slice(numEnd, Math.min(clauseEnd, numEnd + 12));

  if (
    /(?:>=|≥|≧|大于等于|多于等于|不少于|不低于|不小于|至少|最少|\b(?:at\s+least|no\s+less\s+than|no\s+fewer\s+than|greater\s+than\s+or\s+equal\s+to))\s*$/i.test(
      nearLeft
    ) ||
    /^\s*(?:及以上|或以上|\b(?:or\s+more|or\s+above)\b)/i.test(nearRight)
  ) {
    return 'gte';
  }
  if (
    /(?:<=|≤|≦|小于等于|少于等于|不超过|至多|最多|不高于|不大于|\b(?:at\s+most|up\s+to|no\s+more\s+than|less\s+than\s+or\s+equal\s+to))\s*$/i.test(
      nearLeft
    ) ||
    /^\s*(?:及以下|或以下|以内|之内|内(?![核存部容网置联嵌聚])|\b(?:or\s+less|or\s+below|or\s+under)\b)/i.test(
      nearRight
    )
  ) {
    return 'lte';
  }
  if (
    /(?:(?<![-<>≤≥=])>(?!=)|超过|超(?!级)|高于|大于|多于|逾|\b(?:over|more\s+than|above|greater\s+than|higher\s+than|exceed(?:s|ed|ing)?))\s*$/i.test(
      nearLeft
    ) ||
    /\d\s*\+/.test(coreValueText) ||
    /^\s*(?:\+|以上|余)/.test(nearRight)
  ) {
    return 'gt';
  }
  if (
    /(?:(?<![<>≤≥=])<(?!=)|低于|小于|少于|不足|\b(?:under|less\s+than|below|fewer\s+than|lower\s+than))\s*$/i.test(
      nearLeft
    ) ||
    /^\s*(?:以下)/.test(nearRight)
  ) {
    return 'lt';
  }
  if (
    /(?:~|≈|大约|约|近|将近|\b(?:about|approx(?:\.|imately)?|around|nearly|roughly))\s*$/i.test(
      nearLeft
    ) ||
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
    case 'thousand':
      return 1_000;
    case '万':
    case 'w':
      return 10_000;
    case 'm':
      return 1_000_000;
    case 'million':
      return 1_000_000;
    case '亿':
      return 100_000_000;
    case 'b':
      return 1_000_000_000;
    case 'billion':
      return 1_000_000_000;
    case '万亿':
      return 1_000_000_000_000;
    default:
      return null;
  }
}

// Scale currency and basis points as decimals to avoid rounding distinct claims to the same key.
function shiftDecimal(value: string, places: number): string {
  const [whole, fraction = ''] = value.replace(/^[+-]/, '').split('.');
  const digits = whole + fraction;
  const at = whole.length + places;
  const integer = (at > 0 ? digits.slice(0, at).padEnd(at, '0') : '0').replace(/^0+(?=\d)/, '');
  const decimals = (at < 0 ? '0'.repeat(-at) + digits : digits.slice(at)).replace(/0+$/, '');
  const sign = value.startsWith('-') && (integer !== '0' || decimals) ? '-' : '';
  return `${sign}${integer}${decimals ? `.${decimals}` : ''}`;
}

interface MaskOptions {
  exemptZeroToOne: boolean;
  scopedTechPatterns?: RegExp[];
  useGlobalTechVersionRegex?: boolean;
}

function maskExemptSpans(text: string, options: MaskOptions): string {
  // Replace exempted spans with spaces of equal length so surrounding text remains cleanly tokenized.
  let masked = text.normalize('NFKC').replace(/−/g, '-').replace(METRIC_PLACEHOLDER_REGEX, (m) => ' '.repeat(m.length));

  if (options.scopedTechPatterns && options.scopedTechPatterns.length > 0) {
    for (const pattern of options.scopedTechPatterns) {
      masked = masked.replace(pattern, (m) => ' '.repeat(m.length));
    }
  }
  if (options.useGlobalTechVersionRegex !== false) {
    masked = masked.replace(TECH_VERSION_EXEMPTION_REGEX, (m) => ' '.repeat(m.length));
  }
  masked = masked.replace(STANDALONE_SEMVER_REGEX, (m) => ' '.repeat(m.length));
  masked = masked.replace(B2B_B2C_EXEMPTION_REGEX, (m) => ' '.repeat(m.length));
  if (options.exemptZeroToOne) {
    masked = masked.replace(ZERO_TO_ONE_VARIANT_REGEX, (m) => ' '.repeat(m.length));
  }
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
  numericValue: number;
  unitSubkind?: string;
} | null {
  // Prefix throughput e.g. "qps1800" / "qps达到1800"
  const prefixThroughput = norm.match(
    /^(qps|tps|rpm|rps|fps)(?:峰值|均值|平均)?(?:<=|>=|≤|≥|<|>|达到?|约|为|突破|超|稳定在|保持在)?([+-]?\d+(?:\.\d+)?)$/i
  );
  if (prefixThroughput) {
    const unit = prefixThroughput[1].toLowerCase();
    const num = Number.parseFloat(prefixThroughput[2]);
    if (Number.isFinite(num)) {
      return {
        family: 'throughput',
        normalizedValue: `${unit}:${formatCanonicalNumber(num)}`,
        numericValue: num,
        unitSubkind: unit,
      };
    }
  }

  // Strip metric label prefixes (e.g. "p99<=42ms", "top5%", "前10%") before unit classification
  const core = norm
    .replace(/^(?:p9[059]|p50|sla|nps|roi|auc|ndcg|f1|top)(?:<=|>=|≤|≥|<|>|达|约|为|降至|提至|提升至)?/i, '')
    .replace(/^前/, '');

  const prefixCurrency = core.match(PREFIX_CURRENCY_KEY);
  const suffixCurrency = prefixCurrency ? null : core.match(SUFFIX_CURRENCY_KEY);
  if (prefixCurrency || suffixCurrency) {
    const unit = prefixCurrency?.[1] ?? suffixCurrency![3];
    const value = prefixCurrency?.[2] ?? suffixCurrency![1];
    const scale = prefixCurrency ? prefixCurrency[3] : suffixCurrency![2];
    const code = CURRENCY_CODES[unit] ?? DOLLAR_CODES[unit.replace(/dollars?$/, '')] ?? unit;
    const amount = shiftDecimal(value, Math.log10(getScaleFactor(scale ?? '') ?? 1));
    return { family: 'currency', normalizedValue: `${code}:${amount}`, numericValue: Number(amount), unitSubkind: code };
  }

  const academicMetric = core.match(/^(gpa|if|影响因子)[:：]?([+-]?\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/);
  if (academicMetric) {
    const [, label, value, denominator] = academicMetric;
    const unit = label === '影响因子' ? 'if' : label;
    const scale = denominator ? `/${shiftDecimal(denominator, 0)}` : '';
    return { family: 'count', normalizedValue: `${unit}:${shiftDecimal(value, 0)}${scale}`, numericValue: Number(value), unitSubkind: unit };
  }

  // 2. Percent (% / 百分点 / pp / pt)
  const percentMatch = core.match(
    /^([+-]?\d+(?:\.\d+)?)\+?(%|percent|个?百分点|percentagepoints?|pp|pt|bps|基点)$/i
  );
  if (percentMatch) {
    const value = shiftDecimal(percentMatch[1], /^(?:bps|基点)$/.test(percentMatch[2]) ? -2 : 0);
    const num = Number(value);
    if (Number.isFinite(num)) {
      const unit = /^(?:%|percent)$/i.test(percentMatch[2]) ? '%' : 'pp';
      return {
        family: 'percent',
        normalizedValue: `${unit}:${value}`,
        numericValue: num,
        unitSubkind: unit,
      };
    }
  }

  // 3. Multiplier (倍 / x)
  const multiplierMatch = core.match(/^([+-]?\d+(?:\.\d+)?)\+?(倍|x)$/i);
  if (multiplierMatch) {
    const num = Number.parseFloat(multiplierMatch[1]);
    if (Number.isFinite(num)) {
      return {
        family: 'multiplier',
        normalizedValue: formatCanonicalNumber(num),
        numericValue: num,
        unitSubkind: 'x',
      };
    }
  }

  // 4. Latency (ms / s / 秒 / 分钟 / 小时) normalized to milliseconds
  const latencyMatch = core.match(/^([+-]?\d+(?:\.\d+)?)\+?(ms|s|秒|分钟|小时)$/i);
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
      const ms = num * msFactor;
      return {
        family: 'latency',
        normalizedValue: `${formatCanonicalNumber(ms)}ms`,
        numericValue: ms,
        unitSubkind: 'ms',
      };
    }
  }

  // 5. Throughput (qps / tps / rpm / rps / fps)
  const throughputMatch = core.match(/^([+-]?\d+(?:\.\d+)?)\+?(qps|tps|rpm|rps|fps)$/i);
  if (throughputMatch) {
    const num = Number.parseFloat(throughputMatch[1]);
    const unit = throughputMatch[2].toLowerCase();
    if (Number.isFinite(num)) {
      return {
        family: 'throughput',
        normalizedValue: `${unit}:${formatCanonicalNumber(num)}`,
        numericValue: num,
        unitSubkind: unit,
      };
    }
  }

  // 6. Data storage size (MB / GB / TB)
  const storageMatch = core.match(/^([+-]?\d+(?:\.\d+)?)\+?(mb|gb|tb)$/i);
  if (storageMatch) {
    const num = Number.parseFloat(storageMatch[1]);
    const unit = storageMatch[2].toLowerCase();
    if (Number.isFinite(num)) {
      const mbFactor = unit === 'mb' ? 1 : unit === 'tb' ? 1_048_576 : 1_024;
      const mb = num * mbFactor;
      return {
        family: 'magnitude',
        normalizedValue: `data:${formatCanonicalNumber(mb)}mb`,
        numericValue: mb,
        unitSubkind: 'data-mb',
      };
    }
  }

  // 7. Magnitude (万 / 亿 / 万亿 / 千 / k / w / m / b)
  const magnitudeMatch = core.match(/^([+-]?\d+(?:\.\d+)?)\+?(万亿|万|亿|千|百|k|w|m|b)$/i);
  if (magnitudeMatch) {
    const num = Number.parseFloat(magnitudeMatch[1]);
    const factor = getScaleFactor(magnitudeMatch[2]);
    if (Number.isFinite(num) && factor !== null) {
      const scaled = num * factor;
      return {
        family: 'magnitude',
        normalizedValue: formatCanonicalNumber(scaled),
        numericValue: scaled,
        unitSubkind: 'scale',
      };
    }
  }

  // 8. Count (人 / 个 / 项 / 家 / 次 / 台 / 天 / 周 / 月 / 年 及同类计数词)
  const countMatch = core.match(
    /^([+-]?\d+(?:\.\d+)?)\+?(人团队|人员|人次|人数|人|个月|业务线|个|条|家|套|款|项|份|篇|台|例|床|张(?:病床|床位)|课时|节|件|单|户|座|次|天|周|月|年|节点|实例|模块|组件|页面|客户|用户|日活|月活|stars?|years?|months?|weeks?|days?|users?|customers?|clients?|people|employees?|members?|engineers?|teams?|projects?|services?|modules?|pages?|papers?|publications?)$/i
  );
  if (countMatch) {
    const num = Number.parseFloat(countMatch[1]);
    if (Number.isFinite(num)) {
      const rawUnit = countMatch[2].toLowerCase().replace(/s$/, '');
      const unit =
        (
          {
            人团队: '人',
            人员: '人',
            人数: '人',
            个月: '月',
            year: '年',
            month: '月',
            week: '周',
            day: '天',
            user: '用户',
            customer: '客户',
            client: '客户',
            people: '人',
            module: '模块',
            page: '页面',
            paper: '篇',
            publication: '篇',
          } as Record<string, string>
        )[rawUnit] ?? rawUnit;
      return {
        family: 'count',
        normalizedValue: `${unit}:${formatCanonicalNumber(num)}`,
        numericValue: num,
        unitSubkind: unit,
      };
    }
  }

  // Unconverted units remain part of the signature, including units outside the conversion table.
  const unitMatch = core.match(/^([+-]?\d+(?:\.\d+)?)(?:\+)?([^\d.].*)?$/);
  if (unitMatch) {
    const [, value, rawUnit] = unitMatch;
    const unit = rawUnit === '微克' ? 'ug' : rawUnit === '微升' ? 'ul' : rawUnit?.replace(/[μµ](?=[gl](?:$|[^a-z]))/g, 'u');
    const num = Number(value);
    if (Number.isFinite(num)) {
      return unit
        ? { family: 'count', normalizedValue: `${unit}:${shiftDecimal(value, 0)}`, numericValue: num, unitSubkind: unit }
        : { family: 'plain', normalizedValue: shiftDecimal(value, 0), numericValue: num };
    }
  }

  return null;
}

function extractCanonicalNumberSignature(claim: string): {
  sigs: string[];
  family: NumberClaimFamily;
  numericValue: number | null;
} {
  const norm = normalizeClaimKey(claim);
  const classified = classifyCanonicalClaim(norm);
  if (classified) {
    // Strictly family-scoped key so "QPS 达到 1800" (throughput:qps:1800) never matches bare "增长 1800" (plain:1800),
    // and "P99 < 120ms" cleanly shares "latency:120ms" with "P99 低于 120ms".
    return {
      sigs: [`${classified.family}:${classified.normalizedValue}`],
      family: classified.family,
      numericValue: classified.numericValue,
    };
  }
  return {
    sigs: [norm],
    family: 'plain',
    numericValue: null,
  };
}

interface RawCandidateSpan {
  raw: string;
  sigClaimText?: string;
  numStart: number;
  numEnd: number;
  coreValueText: string;
  arrowGroupId?: number;
  forcedSig?: string;
  forcedFamily?: 'phrase';
}

function extractContextualNumericClaims(
  text: string,
  maskOptions: MaskOptions = { exemptZeroToOne: true }
): ContextualNumericClaim[] {
  if (!text || !text.trim()) return [];
  const masked = maskExemptSpans(text, maskOptions);
  const candidates: RawCandidateSpan[] = [];

  // 0. If "从 0 到 1" is NOT exempted in source, capture ungrounded "从 0 到 1" / "0-1" as a single atomic phrase claim
  let workingMasked = masked;
  if (!maskOptions.exemptZeroToOne) {
    for (const m of workingMasked.matchAll(ZERO_TO_ONE_VARIANT_REGEX)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      candidates.push({
        raw: m[0].trim().replace(/\s+/g, ' '),
        numStart: start,
        numEnd: end,
        coreValueText: m[0],
        forcedSig: 'phrase:0to1',
        forcedFamily: 'phrase',
      });
    }
    workingMasked = workingMasked.replace(ZERO_TO_ONE_VARIANT_REGEX, (m) => ' '.repeat(m.length));
  }

  // 1. Arrow comparison pairs first (propagating unit & sharing arrowGroupId so statQualifier closes cleanly)
  let arrowGroupCounter = 1;
  for (const match of workingMasked.matchAll(ARROW_COMPARISON_REGEX)) {
    const start = match.index ?? 0;
    const full = match[0];
    const leftNum = match[1];
    const leftUnit = match[2] || '';
    const rightNum = match[3];
    const rightUnit = match[4] || '';
    const inferredLeftUnit = leftUnit || rightUnit;
    const inferredRightUnit = rightUnit || leftUnit;
    const leftToken = leftNum ? `${leftNum}${inferredLeftUnit}` : '';
    const rightToken = rightNum ? `${rightNum}${inferredRightUnit}` : '';
    const groupId = arrowGroupCounter++;

    if (leftToken) {
      const leftStart = start;
      const leftEnd = start + (leftUnit ? full.indexOf(leftUnit, leftNum.length) + leftUnit.length : leftNum.length);
      const leftRaw = workingMasked.slice(leftStart, leftEnd);
      candidates.push({
        raw: leftToken,
        numStart: leftStart,
        numEnd: leftEnd,
        coreValueText: leftRaw,
        arrowGroupId: groupId,
      });
    }
    if (rightToken) {
      const rightEnd = start + full.trimEnd().length;
      const rightStart = start + full.lastIndexOf(rightNum, full.length - rightUnit.length - rightNum.length);
      const rightRaw = workingMasked.slice(rightStart, rightEnd);
      candidates.push({
        raw: rightToken,
        numStart: rightStart,
        numEnd: rightEnd,
        coreValueText: rightRaw,
        arrowGroupId: groupId,
      });
    }
  }

  // 2. Standard unit/metric claims
  for (const match of workingMasked.matchAll(NUMERIC_CLAIM_REGEX)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const offset = findMetricNumberOffsetInMatch(match[0]);
    const numStart = start + offset;
    const coreValueText = match[0].slice(offset);
    candidates.push({
      raw: match[0],
      numStart,
      numEnd: end,
      coreValueText,
    });
  }

  // 3. Prefix throughput claims e.g. "峰值 QPS 达到 1800"
  for (const match of workingMasked.matchAll(PREFIX_THROUGHPUT_CLAIM_REGEX)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const unit = match[1];
    const numStr = match[2];
    const numOffset = match[0].lastIndexOf(numStr);
    const numStart = numOffset >= 0 ? start + numOffset : start;
    candidates.push({
      raw: numStr,
      sigClaimText: `${unit}${numStr}`,
      numStart,
      numEnd: end,
      coreValueText: numStr,
    });
  }

  // 4. Remaining bare numbers (excluding metric names P99/P95/P90/P50/F1)
  const withoutClaims = workingMasked
    .replace(ARROW_COMPARISON_REGEX, (m) => ' '.repeat(m.length))
    .replace(NUMERIC_CLAIM_REGEX, (m) => ' '.repeat(m.length))
    .replace(PREFIX_THROUGHPUT_CLAIM_REGEX, (m) => ' '.repeat(m.length))
    .replace(/\b(?:P9[059]|P50|F1)\b/gi, (m) => ' '.repeat(m.length));

  for (const match of withoutClaims.matchAll(BARE_NUMBER_REGEX)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    candidates.push({
      raw: match[0],
      numStart: start,
      numEnd: end,
      coreValueText: match[0],
    });
  }

  // Sort by position and deduplicate overlapping spans (preferring richer typed claims over bare/duplicate spans)
  candidates.sort((a, b) => a.numStart - b.numStart || b.numEnd - a.numEnd);

  const nonOverlapping: RawCandidateSpan[] = [];
  for (const cand of candidates) {
    const prev = nonOverlapping.at(-1);
    const overlapsExisting = prev !== undefined && cand.numStart < prev.numEnd;
    if (!overlapsExisting) {
      nonOverlapping.push(cand);
    }
  }

  const results: ContextualNumericClaim[] = [];
  const seen = new Set<string>();
  const arrowLeftQualifier = new Map<number, StatQualifier>();
  let lastClauseStart = -1;
  let prevNumEndInClause = 0;

  for (const cand of nonOverlapping) {
    const cleaned = cand.raw.trim().replace(/\s+/g, ' ');
    if (!cleaned) continue;

    if (cand.forcedSig && cand.forcedFamily === 'phrase') {
      const key = `${cand.forcedSig}|exact`;
      if (!seen.has(key)) {
        seen.add(key);
        results.push({
          raw: cleaned,
          sigs: [cand.forcedSig],
          family: 'phrase',
          numericValue: null,
          statQualifier: '',
          comparator: 'exact',
          start: cand.numStart,
          end: cand.numEnd,
        });
      }
      continue;
    }

    const { start: clauseStart } = findClauseBounds(workingMasked, cand.numStart);
    if (clauseStart !== lastClauseStart) {
      lastClauseStart = clauseStart;
      prevNumEndInClause = clauseStart;
    }

    let statQualifier = detectStatQualifier(workingMasked, cand.numStart, prevNumEndInClause);
    if (cand.arrowGroupId !== undefined) {
      if (!arrowLeftQualifier.has(cand.arrowGroupId)) {
        arrowLeftQualifier.set(cand.arrowGroupId, statQualifier);
      } else if (!statQualifier) {
        statQualifier = arrowLeftQualifier.get(cand.arrowGroupId) ?? '';
      }
    }

    const comparator =
      cand.arrowGroupId !== undefined
        ? detectNumericComparator(
            workingMasked,
            cand.numStart,
            cand.numEnd,
            cand.coreValueText,
            cand.numStart
          )
        : detectNumericComparator(
            workingMasked,
            cand.numStart,
            cand.numEnd,
            cand.coreValueText,
            prevNumEndInClause
          );

    const clausePrefix = workingMasked.slice(prevNumEndInClause, cand.numStart);
    prevNumEndInClause = cand.numEnd;
    const { sigs, family, numericValue } = extractCanonicalNumberSignature(cand.sigClaimText ?? cleaned);
    const parallelPrefix = /^\s*and\s/i.test(clausePrefix) ? workingMasked.slice(clauseStart, cand.numStart) : '';
    const directionPrefix = EN_COORDINATED_METRIC_DELTA.test(parallelPrefix) ? parallelPrefix : clausePrefix;
    const direction = cand.arrowGroupId === undefined
      ? detectClaimDirection(cand.coreValueText, directionPrefix, workingMasked.slice(cand.numEnd, cand.numEnd + 20), family, comparator)
      : '';
    if (sigs[0].startsWith('percent:%:') && /(?:绝对(?:变化|变动|增幅|降幅)|按百分点|\babsolute\s+(?:change|increase|decrease|reduction)\b)/i.test(clausePrefix)) {
      sigs[0] = sigs[0].replace('percent:%:', 'percent:pp:');
    }
    const contextKey = `${sigs[0]}|${statQualifier}|${comparator}|${direction}`;
    if (!seen.has(contextKey)) {
      seen.add(contextKey);
      results.push({
        raw: cleaned,
        sigs,
        family,
        numericValue,
        statQualifier,
        comparator,
        direction,
        start: cand.numStart,
        end: cand.numEnd,
        arrowGroupId: cand.arrowGroupId,
      });
    }
  }

  return results;
}

/**
 * Extracts measurable numeric claims (percentages, currency, latency, scale, counts) from text
 * while exempting calendar years (1900-2100), placeholders, and tech stack version numbers.
 */
export function extractNumericClaims(text: string): string[] {
  const contextual = extractContextualNumericClaims(text, { exemptZeroToOne: true });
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

type MetricSemanticDomain =
  | 'latency_time'
  | 'throughput_concurrency'
  | 'storage_resource'
  | 'cost'
  | 'revenue'
  | 'conversion_growth'
  | 'quality_stability'
  | 'org_scale';

const METRIC_DOMAIN_PATTERNS: ReadonlyArray<readonly [MetricSemanticDomain, RegExp]> = [
  [
    'latency_time',
    /(?:延迟|时延|耗时|响应时间|响应速度|响应耗时|响应延迟|接口响应|加载时间|首屏|构建时间|打包时间|编译时间|等待时间|处理时间|查询时间|执行时间|同步时间|渲染时间|启动时间|交付周期|研发周期|排期|工期|对账时间|结算时间|出单时间|提速|时长|速度|\b(?:lcp|fcp|inp|ttfb|ttft|tpot|rt|latency|duration|response\s*time|load\s*time|build\s*time|execution\s*time|turnaround|speedup|faster)\b)/gi,
  ],
  [
    'throughput_concurrency',
    /(?:吞吐量?|并发量?|峰值流量|请求量|调用量|承载量|\b(?:qps|tps|rpm|rps|fps|throughput|concurrency|requests\s*per\s*second)\b)/gi,
  ],
  [
    'storage_resource',
    /(?:内存|显存|包体积|产物体积|镜像体积|体积|存储|磁盘|带宽|算力|资源占用|\b(?:cpu|gpu|bundle(?:\s*size)?|memory|ram|vram|storage|disk|bandwidth|footprint|binary\s*size)\b)/gi,
  ],
  [
    'cost',
    /(?:成本|费用|开销|支出|账单|预算|损耗|资损|花费|\b(?:cost|expense|spend|spending|billing|budget)\b)/gi,
  ],
  [
    'revenue',
    /(?:营收|收入|销售额|交易额|成交额|流水|利润|毛利|客单价|商业变现|\b(?:gmv|arr|mrr|arpu|ltv|roi|roas|revenue|sales|profit|income)\b)/gi,
  ],
  [
    'conversion_growth',
    /(?:转化率|转化|留存率|留存|点击率|打开率|完播率|付费率|复购率|续费率|激活率|响应率|拉新|日活|月活|用户数|客户数|活跃度?|曝光量?|\b(?:ctr|cvr|dau|mau|ndr|nrr|cac|cpa|conversion|retention|click[- ]?through|engagement|churn|signup|adoption)\b)/gi,
  ],
  [
    'quality_stability',
    /(?:错误率|报错率|失败率|异常率|崩溃率|闪退率|故障率|超时率|丢包率|误报率|漏报率|拦截率|命中率|缓存命中|准确率|召回率|覆盖率|可用性|稳定性|良品率|通过率|缺陷率?|漏洞|告警量?|工单量?|投诉率?|客诉|\b(?:sla|auc|ndcg|f1|crash(?:\s*rate)?|error\s*rate|failure\s*rate|bug|defect|accuracy|precision|recall|coverage|availability|uptime|cache\s*hit)\b)/gi,
  ],
  [
    'org_scale',
    /(?:人效|团队规模|人数|人员|成员|门店数|客户家数|\b(?:headcount|team\s*size|productivity)\b)/gi,
  ],
];

const GENERIC_METRIC_NOUN_STRIP_REGEX =
  /(?:响应耗时|响应时间|响应速度|响应延迟|接口响应|延迟|时延|耗时|时间|时长|速度|周期|吞吐量?|并发量?|流量|请求量|调用量|比例|比率|百分比|幅度|降幅|跌幅|增幅|涨幅|倍率|倍数|指标|数据|结果|表现|性能|效率|水平|接口|系统|服务|模块|链路|平台|页面|应用|\b(?:api|service|system|module|pipeline|platform|page|app|metric|rate|ratio|percentage|latency|duration|time|response|performance|efficiency)\b)/gi;

const PHRASAL_DIRECTION_PREFIX = String.raw`\b(?:set|sets|setting|spun|spin|backed|back|cleaned|clean|sped|speed|followed|follow|scal(?:e[ds]?|ing)|ramped|ramp|stepped|step|shut|broke|break|locked|lock|picked|pick|built|build|brought|bring|stood|stand|wired|wire|hooked|hook|wrapped|wrap)\s+`;
const DECREASE_DIRECTION_REGEX = new RegExp(String.raw`(?:降低|下降|降了|下跌|暴跌|下挫|下滑|回落|走低|缩小|缩窄|缩短|压降|减少|缩减|削减|节省|节约|压缩|降幅|跌幅|收敛|\b(?:(?<!${PHRASAL_DIRECTION_PREFIX})down|downsiz(?:e|ed|ing)|reduc(?:e|ed|ing|tion)|cut(?:ting)?|lower(?:ed|ing)?|decreas(?:e|ed|ing)|drop(?:ped)?|fell|fall(?:en|ing)?|declin(?:e|ed|ing)|sav(?:e|ed|ing)|shrink|narrow(?:ed|ing)?|less)\b)`, 'i');
const INCREASE_DIRECTION_REGEX = new RegExp(String.raw`(?:提升|提高|增长(?!团队|部门|小组|策略|业务线)|增加|上涨|上升|飙升|上扬|攀升|走高|扩充|扩大|增幅|涨幅|翻倍|\b(?:(?<!${PHRASAL_DIRECTION_PREFIX})up(?!\s+to\b)|expand(?:ed|ing)?|increas(?:e|ed|ing)|rise|rose|risen|rising|grew|growth(?!\s+(?:team|department|strategy))|lift(?:ed|ing)?|boost(?:ed|ing)?|rais(?:e|ed|ing)|higher|more)\b)`, 'i');

const DIRECTION_NEGATION = /(?:不再|并未|没有|停止|\b(?:no\s+longer|did\s+not|not)\b)\s*/;
const NEGATED_DECREASE = new RegExp(`${DIRECTION_NEGATION.source}${DECREASE_DIRECTION_REGEX.source}`, 'i');
const NEGATED_INCREASE = new RegExp(`${DIRECTION_NEGATION.source}${INCREASE_DIRECTION_REGEX.source}`, 'i');
const SCALING_DIRECTION = new RegExp(String.raw`(${DIRECTION_NEGATION.source})?\bscal(?:e[ds]?|ing)\s+(up|down)\b`, 'i');

const SPEEDUP_DIRECTION_REGEX =
  /(?:提速|加快|加速|效率提升|性能提升|\b(?:faster|speedup|accelerat(?:e|ed|ing))\b)/i;

const SUBCLAUSE_CONJ_SPLIT_REGEX =
  /(?:并且|同时|以及|且|(?<![合吞兼一相])并(?!发|行|购|列|存)|与|和|及|\band\b|\bwhile\b)/gi;

function detectClaimDirection(
  raw: string,
  before: string,
  after: string,
  family: ContextualNumericClaim['family'],
  comparator: NumericComparator,
): NumericDirection {
  // List conjunctions also join metric objects (e.g. “节省税务与采购成本”).
  const local = before.split(/并且|同时|(?<![合吞兼一相])并(?!发|行|购|列|存|未|没|不)|\b(?:while|whereas|but)\b/i).at(-1)!
    .replace(/\b(?:more|less|lower|higher)\s+than\b/gi, '');
  if (NEGATED_DECREASE.test(local)) return 'not-decrease';
  if (NEGATED_INCREASE.test(local)) return 'not-increase';
  if (raw.startsWith('-')) return 'decrease';
  if (raw.startsWith('+')) return 'increase';
  // “QPS 提升至” reports an attained throughput level, as does “QPS 到”.
  if (family === 'throughput' && /(?:提(?:升)?|提高)[至到]\s*$/.test(local)) return '';
  // A duration capped at X (“耗时缩短至 X 以内”) is an upper bound on the result.
  if (family === 'latency' && comparator === 'lte' && /(?:缩短|压降|降(?:低)?)[至到]\s*$/.test(local)) return '';
  const decrease = DECREASE_DIRECTION_REGEX.test(local);
  const increase = INCREASE_DIRECTION_REGEX.test(local);
  if (decrease !== increase) return decrease ? 'decrease' : 'increase';
  if (/^\s*(?:的\s*)?(?:降低|下降|下跌|暴跌|下挫|下滑|回落|走低|缩小|缩窄|降幅|跌幅|reduction\b|decrease\b|drop\b|down\b)/i.test(after)) return 'decrease';
  if (/^\s*(?:的\s*)?(?:提升|增长|增加|上涨|上升|飙升|上扬|攀升|走高|增幅|涨幅|increase\b|growth\b|up\b(?!\s+to\b))/i.test(after)) return 'increase';
  if (/\boptimi[sz](?:ed?|ing)\b.{0,48}\b(?:latency|bundle\s+size|response\s+time)\s+by\s*$/i.test(local)) return 'decrease';
  // Scaling can be the metric itself, but not when another verb states the measured direction.
  const scaling = !decrease && !increase && SCALING_DIRECTION.exec(local);
  if (scaling) {
    const down = scaling[2].toLowerCase() === 'down';
    return scaling[1] ? (down ? 'not-decrease' : 'not-increase') : (down ? 'decrease' : 'increase');
  }
  return '';
}

function extractMetricDomainsFromSlice(
  slice: string,
  unitFamily?: NumberClaimFamily,
  unitSubkind?: string
): Set<MetricSemanticDomain> {
  const domains = new Set<MetricSemanticDomain>();
  if (unitFamily === 'latency') {
    domains.add('latency_time');
  } else if (unitFamily === 'throughput') {
    domains.add('throughput_concurrency');
  } else if (unitSubkind === 'data-mb') {
    domains.add('storage_resource');
  }

  for (const [domain, regex] of METRIC_DOMAIN_PATTERNS) {
    regex.lastIndex = 0;
    if (regex.test(slice)) {
      domains.add(domain);
    }
  }
  return domains;
}

function tokenizeClauseMetricNouns(slice: string, stripGenericMetricNouns = false): Set<string> {
  for (const [, pattern] of STAT_QUALIFIER_PATTERNS) slice = slice.replace(pattern, ' ');
  let cleaned = slice
    .replace(/\d+(?:,\d{3})*(?:\.\d+)?\s*(?:%|％|个?百分点|pp|pt|ms|s|秒|分钟|小时|倍|x|万亿元|万元|亿元|千元|元|美元|人民币|万亿|万|亿|千|百|mb|gb|tb|qps|tps|rpm|rps|fps|人|个|条|家|次|天|周|个月|月|年)?/gi, ' ')
    .replace(METRIC_STOPWORDS_ZH_REGEX, ' ')
    .replace(/(?:降幅|跌幅|增幅|涨幅|幅度|比例|比率|提速)/g, ' ');
  if (stripGenericMetricNouns) {
    cleaned = cleaned.replace(GENERIC_METRIC_NOUN_STRIP_REGEX, ' ');
  }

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
  const enWords = cleaned.toLowerCase().match(/[a-z][a-z0-9+#.-]{1,}/g) ?? [];
  for (const w of enWords) {
    if (!METRIC_STOPWORDS_EN.has(w)) {
      tokens.add(w);
    }
  }
  return tokens;
}

function narrowSpanSubClause(masked: string, spanStart: number, spanEnd: number): {
  clauseSlice: string;
  subClauseSlice: string;
  subClauseStart: number;
  clauseStart: number;
  clauseEnd: number;
} {
  const { start: clauseStart, end: clauseEnd } = findClauseBounds(masked, spanStart);
  let segStart = clauseStart;
  let segEnd = clauseEnd;

  const leftText = masked.slice(clauseStart, spanStart);
  SUBCLAUSE_CONJ_SPLIT_REGEX.lastIndex = 0;
  let lastLeftConjEnd = -1;
  let m: RegExpExecArray | null;
  while ((m = SUBCLAUSE_CONJ_SPLIT_REGEX.exec(leftText)) !== null) {
    lastLeftConjEnd = clauseStart + m.index + m[0].length;
  }
  if (lastLeftConjEnd > segStart) {
    segStart = lastLeftConjEnd;
  }

  const rightText = masked.slice(spanEnd, clauseEnd);
  SUBCLAUSE_CONJ_SPLIT_REGEX.lastIndex = 0;
  const firstRightConj = SUBCLAUSE_CONJ_SPLIT_REGEX.exec(rightText);
  if (firstRightConj && firstRightConj.index !== undefined) {
    segEnd = spanEnd + firstRightConj.index;
  }

  return {
    clauseSlice: masked.slice(clauseStart, clauseEnd),
    subClauseSlice: masked.slice(segStart, segEnd),
    subClauseStart: segStart,
    clauseStart,
    clauseEnd,
  };
}

interface ExactBaselinePair {
  rawFrom: string;
  rawTo: string;
  beforeVal: number;
  afterVal: number;
  unitFamily: NumberClaimFamily;
  statQualifier: StatQualifier;
  domains: Set<MetricSemanticDomain>;
  objectTokens: Set<string>;
  specificSubjectTokens: Set<string>;
}

/**
 * Extracts exact non-percentage same-family baseline pairs (e.g. "480ms -> 60ms", "由 480ms 降至 60ms")
 * from original text along with business-object & semantic-domain bindings so `DERIVED_RATIO` only
 * matches homologous target clauses (blocking cross-object hijacks such as "转化率提升 87.5%").
 */
function extractExactNonPercentBaselinePairs(
  originalText: string,
  maskOptions: MaskOptions
): ExactBaselinePair[] {
  if (!originalText || !originalText.trim()) return [];
  const masked = maskExemptSpans(originalText, maskOptions);
  const pairs: ExactBaselinePair[] = [];

  for (const m of masked.matchAll(EXACT_BASELINE_PAIR_REGEX)) {
    const fullStart = m.index ?? 0;
    const fullEnd = fullStart + m[0].length;
    const leadWord = m[1] || '';
    const leftNumStr = m[2];
    const leftUnitRaw = m[3] || '';
    const connector = m[4] || '';
    const rightNumStr = m[5];
    const rightUnitRaw = m[6] || '';

    // Bare "至/到/to" without "由/从/from" can be a static range ("30到50ms") rather than a before->after baseline
    if (/^(?:至|到|to)$/i.test(connector) && !leadWord) continue;

    // Exclude percentage / percentage-point baselines (e.g. 12% -> 18%)
    if (/^(?:%|％|个?百分点|pp|pt|percent|bps|基点)$/i.test(leftUnitRaw) || /^(?:%|％|个?百分点|pp|pt|percent|bps|基点)$/i.test(rightUnitRaw)) {
      continue;
    }

    const { subClauseSlice, subClauseStart } = narrowSpanSubClause(masked, fullStart, fullEnd);
    const statQualifier = detectStatQualifier(masked, fullStart + m[0].indexOf(leftNumStr), subClauseStart);

    const effLeftUnit = leftUnitRaw || rightUnitRaw;
    const effRightUnit = rightUnitRaw || leftUnitRaw;
    if (!effLeftUnit && !effRightUnit) {
      // Both unitless bare numbers if exact
      const a = Number.parseFloat(leftNumStr.replace(/,/g, ''));
      const b = Number.parseFloat(rightNumStr.replace(/,/g, ''));
      if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b >= 0 && a !== b) {
        const leftComp = detectNumericComparator(masked, fullStart, fullStart + leftNumStr.length, leftNumStr, fullStart - 16);
        if (leftComp === 'exact') {
          pairs.push({
            rawFrom: leftNumStr,
            rawTo: rightNumStr,
            beforeVal: a,
            afterVal: b,
            unitFamily: 'plain',
            statQualifier,
            domains: extractMetricDomainsFromSlice(subClauseSlice, 'plain'),
            objectTokens: tokenizeClauseMetricNouns(subClauseSlice, false),
            specificSubjectTokens: tokenizeClauseMetricNouns(subClauseSlice, true),
          });
        }
      }
      continue;
    }

    const leftClass = classifyCanonicalClaim(normalizeClaimKey(`${leftNumStr}${effLeftUnit}`));
    const rightClass = classifyCanonicalClaim(normalizeClaimKey(`${rightNumStr}${effRightUnit}`));
    if (
      !leftClass ||
      !rightClass ||
      leftClass.family === 'percent' ||
      rightClass.family === 'percent' ||
      leftClass.family !== rightClass.family ||
      leftClass.unitSubkind !== rightClass.unitSubkind
    ) {
      continue;
    }

    // Must be exact baseline endpoints (no "约/大概/</>/≤/≥" approximate modifiers)
    const { start: clauseStart } = findClauseBounds(masked, fullStart);
    const leftPrefix = masked.slice(Math.max(clauseStart, fullStart - 16), fullStart + leadWord.length);
    if (/(?:~|≈|大约|约|近|<=|>=|≤|≥|<|>|\b(?:about|approx|around|under|over|below|above))\s*$/i.test(leftPrefix)) {
      continue;
    }

    const a = leftClass.numericValue;
    const b = rightClass.numericValue;
    if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b >= 0 && a !== b) {
      pairs.push({
        rawFrom: `${leftNumStr}${effLeftUnit}`,
        rawTo: `${rightNumStr}${effRightUnit}`,
        beforeVal: a,
        afterVal: b,
        unitFamily: leftClass.family,
        statQualifier,
        domains: extractMetricDomainsFromSlice(subClauseSlice, leftClass.family, leftClass.unitSubkind),
        objectTokens: tokenizeClauseMetricNouns(subClauseSlice, false),
        specificSubjectTokens: tokenizeClauseMetricNouns(subClauseSlice, true),
      });
    }
  }

  return pairs;
}

function matchesRoundedArithmeticValue(claimedRaw: string, claimedNum: number, exactTarget: number): boolean {
  if (!Number.isFinite(claimedNum) || !Number.isFinite(exactTarget) || exactTarget <= 0) return false;
  const numToken = claimedRaw.match(/\d+(?:\.(\d+))?/);
  const decimals = numToken?.[1]?.length ?? 0;
  const tolerance = decimals === 0 ? 0.5 + 1e-6 : 0.5 * Math.pow(10, -decimals) + 1e-6;
  return Math.abs(claimedNum - exactTarget) <= tolerance;
}

function isDerivedClaimHomologousToBaseline(
  claim: ContextualNumericClaim,
  kind: 'percent' | 'multiplier',
  pair: ExactBaselinePair,
  rewrittenMasked: string
): boolean {
  if (claim.statQualifier !== pair.statQualifier) return false;

  const { clauseSlice, subClauseSlice, clauseStart } = narrowSpanSubClause(
    rewrittenMasked,
    claim.start,
    claim.end
  );

  // If the claim sits inside parentheses e.g. "由 480ms 降至 60ms（耗时降低 87.5%）" or "（转化率提升 87.5%）",
  // isolate the parenthetical text first so any foreign object inside parens cannot borrow the outer clause's tokens.
  const offsetInClause = claim.start - clauseStart;
  const leftInClause = clauseSlice.slice(0, offsetInClause);
  const rightInClause = clauseSlice.slice(claim.end - clauseStart);
  const openParenIdx = Math.max(leftInClause.lastIndexOf('（'), leftInClause.lastIndexOf('('));
  const closeParenAfterLeft = Math.max(leftInClause.lastIndexOf('）'), leftInClause.lastIndexOf(')'));
  const isInsideParens = openParenIdx >= 0 && openParenIdx > closeParenAfterLeft;
  const closeParenRel = rightInClause.search(/[）)]/);
  const localText = isInsideParens
    ? clauseSlice.slice(
        openParenIdx + 1,
        closeParenRel >= 0 ? claim.end - clauseStart + closeParenRel : clauseSlice.length
      )
    : subClauseSlice;

  // 1. Direction consistency check
  const pairDecreased = pair.afterVal < pair.beforeVal;
  let hasDecreaseWord = DECREASE_DIRECTION_REGEX.test(localText);
  let hasIncreaseWord = INCREASE_DIRECTION_REGEX.test(localText);
  if (!hasDecreaseWord && !hasIncreaseWord) {
    const scaling = SCALING_DIRECTION.exec(localText)?.[2].toLowerCase();
    hasDecreaseWord = scaling === 'down';
    hasIncreaseWord = scaling === 'up';
  }
  const hasSpeedupWord = SPEEDUP_DIRECTION_REGEX.test(localText);

  if (kind === 'percent') {
    if (pairDecreased && hasIncreaseWord && !hasDecreaseWord && !hasSpeedupWord) {
      return false;
    }
    if (!pairDecreased && hasDecreaseWord && !hasIncreaseWord) {
      return false;
    }
  } else if (!pairDecreased && hasDecreaseWord && !hasIncreaseWord) {
    return false;
  }

  // 2. Semantic domain conflict check (e.g. latency baseline vs "转化率" / "错误率" / "成本" must be rejected)
  const localDomains = extractMetricDomainsFromSlice(localText);
  const localObjectTokens = tokenizeClauseMetricNouns(localText, false);
  const localSpecificTokens = tokenizeClauseMetricNouns(localText, true);

  if (localDomains.size > 0) {
    if (pair.domains.size === 0) {
      return false;
    }
    for (const dom of localDomains) {
      if (!pair.domains.has(dom)) {
        return false;
      }
    }
  }

  // If both baseline and rewritten local segment name specific business subjects (e.g. "订单查询" vs "支付结算"),
  // require subject overlap to prevent cross-entity hijacking within the same metric domain.
  if (
    pair.specificSubjectTokens.size > 0 &&
    localSpecificTokens.size > 0 &&
    countTokenOverlap(pair.specificSubjectTokens, localSpecificTokens) === 0
  ) {
    return false;
  }

  // 3. Positive homogeneity evidence:
  // (a) Direct parenthetical attachment right after the grounded baseline pair in the same clause with zero foreign nouns
  if (isInsideParens && localObjectTokens.size === 0 && localDomains.size === 0) {
    const outerBeforeParen = clauseSlice.slice(0, openParenIdx);
    const outerDomains = extractMetricDomainsFromSlice(outerBeforeParen);
    const outerTokens = tokenizeClauseMetricNouns(outerBeforeParen, false);
    const outerHasNoConflict =
      outerDomains.size === 0 || [...outerDomains].every((d) => pair.domains.has(d));
    if (
      outerHasNoConflict &&
      ((outerDomains.size > 0 && pair.domains.size > 0) ||
        countTokenOverlap(outerTokens, pair.objectTokens) > 0)
    ) {
      return true;
    }
  }

  // (b) Shared semantic metric domain (e.g. "延迟 480ms->60ms" -> "延迟降低 87.5%" or "响应耗时降幅 87.5%")
  if (pair.domains.size > 0 && localDomains.size > 0) {
    return true;
  }

  // (c) Direct business-object token overlap when no conflicting domain exists
  if (countTokenOverlap(localObjectTokens, pair.objectTokens) > 0) {
    return true;
  }

  // (d) Elliptical follow-up clause ("将响应耗时压缩，降幅达 87.5%") with zero local nouns inheriting immediately preceding clause
  if (!isInsideParens && localObjectTokens.size === 0 && localDomains.size === 0 && clauseStart > 0) {
    const prevClauseBounds = findClauseBounds(rewrittenMasked, Math.max(0, clauseStart - 2));
    const prevSlice = rewrittenMasked.slice(prevClauseBounds.start, prevClauseBounds.end);
    const prevDomains = extractMetricDomainsFromSlice(prevSlice);
    const prevTokens = tokenizeClauseMetricNouns(prevSlice, false);
    const prevConflict =
      prevDomains.size > 0 &&
      (pair.domains.size === 0 || [...prevDomains].some((d) => !pair.domains.has(d)));
    if (
      !prevConflict &&
      ((prevDomains.size > 0 && pair.domains.size > 0) ||
        countTokenOverlap(prevTokens, pair.objectTokens) > 0)
    ) {
      return true;
    }
  }

  return false;
}

function findMatchingDerivedRatioBaseline(
  claim: ContextualNumericClaim,
  pairs: ExactBaselinePair[],
  rewrittenMasked: string
): { pair: ExactBaselinePair; kind: 'percent' | 'multiplier' } | null {
  if (pairs.length === 0 || claim.numericValue === null) return null;

  if (claim.family === 'percent' && claim.sigs.some((s) => s.startsWith('percent:%:'))) {
    for (const pair of pairs) {
      const exactPct = (Math.abs(pair.beforeVal - pair.afterVal) / pair.beforeVal) * 100;
      if (
        matchesRoundedArithmeticValue(claim.raw, claim.numericValue, exactPct) &&
        isDerivedClaimHomologousToBaseline(claim, 'percent', pair, rewrittenMasked)
      ) {
        return { pair, kind: 'percent' };
      }
    }
  }

  if (claim.family === 'multiplier') {
    for (const pair of pairs) {
      const candidates: number[] = [];
      if (pair.afterVal > pair.beforeVal && pair.beforeVal > 0) {
        candidates.push(pair.afterVal / pair.beforeVal);
        candidates.push((pair.afterVal - pair.beforeVal) / pair.beforeVal);
      } else if (pair.beforeVal > pair.afterVal && pair.afterVal > 0) {
        candidates.push(pair.beforeVal / pair.afterVal);
        candidates.push((pair.beforeVal - pair.afterVal) / pair.afterVal);
      }
      if (
        candidates.some((target) => matchesRoundedArithmeticValue(claim.raw, claim.numericValue!, target)) &&
        isDerivedClaimHomologousToBaseline(claim, 'multiplier', pair, rewrittenMasked)
      ) {
        return { pair, kind: 'multiplier' };
      }
    }
  }

  return null;
}

interface GroundedEntry {
  contexts: Map<string, Set<string>>;
}

function addClaimsToGroundedMap(
  target: Map<string, GroundedEntry>,
  claims: ContextualNumericClaim[],
  sourceLabel: string,
): void {
  for (const claim of claims) {
    const ctxKey = `${claim.statQualifier}|${claim.comparator}`;
    for (const sig of claim.sigs) {
      let entry = target.get(sig);
      if (!entry) {
        entry = { contexts: new Map() };
        target.set(sig, entry);
      }
      const context = `${ctxKey}|${claim.direction ?? ''}`;
      let sources = entry.contexts.get(context);
      if (!sources) {
        sources = new Set();
        entry.contexts.set(context, sources);
      }
      sources.add(sourceLabel);
    }
  }
}

const METRIC_STOPWORDS_ZH_REGEX =
  /(?:提升至|提升到|提高至|提高到|降低至|降低到|下降至|下降到|缩短至|缩短到|压降至|压降到|减少至|减少到|增长至|增加至|稳定在|保持在|控制在|达到|实现|达成|完成|推动|助力|带来|提升|提高|降低|下降|缩短|压降|减少|增长|增加|优化|突破|超过|低于|小于|高于|大于|不少于|不超过|以内|以上|以下|左右|大约|峰值|均值|平均|由|从|至|到|约|达|为|了|的|将|使|把|让)/g;

const METRIC_STOPWORDS_EN = new Set([
  ...CLAUSE_EN_STOPWORDS,
  'reduced', 'reducing', 'cut', 'cutting', 'lowered', 'decreased', 'decreasing',
  'improved', 'improving', 'increased', 'increasing', 'boosted', 'lifted', 'raised',
  'achieved', 'achieving', 'delivered', 'delivering', 'reached', 'reaching', 'kept',
  'keeping', 'maintained', 'maintaining', 'under', 'below', 'above', 'more', 'less',
  'than', 'up', 'approx', 'approximately', 'around', 'nearly', 'about',
]);

interface MetricObjectBinding {
  sig: string;
  raw: string;
  arrowGroupId?: number;
  objectTokens: Set<string>;
}

function extractMetricObjectBindings(
  text: string,
  claims: ContextualNumericClaim[],
  maskOptions: MaskOptions
): MetricObjectBinding[] {
  if (claims.length === 0) return [];
  const normalized = maskExemptSpans(text, maskOptions);

  return claims
    .filter((c) => c.family !== 'phrase')
    .map((claim, idx) => {
      const { start: clauseStart, end: clauseEnd } = findClauseBounds(normalized, claim.start);
      // Sub-segment between adjacent non-arrow claims within the same punctuation clause (e.g. "A 10% 与 B 20%")
      let segStart = clauseStart;
      let segEnd = clauseEnd;

      const prev = idx > 0 ? claims[idx - 1] : undefined;
      if (
        prev &&
        prev.end >= clauseStart &&
        (claim.arrowGroupId === undefined || prev.arrowGroupId !== claim.arrowGroupId)
      ) {
        const between = normalized.slice(prev.end, claim.start);
        const conjMatch = between.match(
          /(?:并且|同时|以及|且|(?<![合吞兼一相])并(?!发|行|购|列|存)|与|和|及|\band\b|\bwhile\b)/i
        );
        if (conjMatch && conjMatch.index !== undefined) {
          segStart = prev.end + conjMatch.index + conjMatch[0].length;
        } else {
          segStart = prev.end;
        }
      }

      const next = idx < claims.length - 1 ? claims[idx + 1] : undefined;
      if (
        next &&
        next.start <= clauseEnd &&
        (claim.arrowGroupId === undefined || next.arrowGroupId !== claim.arrowGroupId)
      ) {
        const between = normalized.slice(claim.end, next.start);
        const conjMatch = between.match(
          /(?:并且|同时|以及|且|(?<![合吞兼一相])并(?!发|行|购|列|存)|与|和|及|\band\b|\bwhile\b)/i
        );
        if (conjMatch && conjMatch.index !== undefined) {
          segEnd = claim.end + conjMatch.index;
        } else {
          segEnd = next.start;
        }
      }

      const rawSlice = `${normalized.slice(segStart, claim.start)} ${normalized.slice(claim.end, segEnd)}`
        .replace(/\d+(?:,\d{3})*(?:\.\d+)?\s*(?:%|％|ms|s|倍|x|万|亿|千|元|人|个|条|家|次)?/gi, ' ')
        .replace(METRIC_STOPWORDS_ZH_REGEX, ' ');

      const tokens = new Set<string>();
      const cjkRuns = rawSlice.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
      for (const run of cjkRuns) {
        if (run.length === 2) {
          tokens.add(run);
        } else {
          for (let i = 0; i < run.length - 1; i += 1) {
            tokens.add(run.slice(i, i + 2));
          }
        }
      }
      const enWords = rawSlice.toLowerCase().match(/[a-z][a-z0-9+#.-]{1,}/g) ?? [];
      for (const w of enWords) {
        if (!METRIC_STOPWORDS_EN.has(w)) {
          tokens.add(w);
        }
      }

      return {
        sig: claim.sigs[0],
        raw: claim.raw,
        arrowGroupId: claim.arrowGroupId,
        objectTokens: tokens,
      };
    });
}

function detectMetricObjectSwaps(
  originalText: string,
  rewrittenText: string,
  origClaims: ContextualNumericClaim[],
  rewrittenClaims: ContextualNumericClaim[],
  maskOptions: MaskOptions
): AiRiskWarning[] {
  // Only check when original sentence has >= 2 distinct numeric signatures
  const distinctOrigSigs = new Set(origClaims.filter((c) => c.family !== 'phrase').map((c) => c.sigs[0]));
  if (distinctOrigSigs.size < 2) return [];

  const origBindings = extractMetricObjectBindings(originalText, origClaims, maskOptions);
  const rwBindings = extractMetricObjectBindings(rewrittenText, rewrittenClaims, maskOptions);
  if (origBindings.length < 2 || rwBindings.length === 0) return [];

  // Merge object tokens per canonical signature in original sentence
  const origTokensBySig = new Map<string, { tokens: Set<string>; arrowGroups: Set<number> }>();
  for (const b of origBindings) {
    let entry = origTokensBySig.get(b.sig);
    if (!entry) {
      entry = { tokens: new Set<string>(), arrowGroups: new Set<number>() };
      origTokensBySig.set(b.sig, entry);
    }
    for (const t of b.objectTokens) entry.tokens.add(t);
    if (b.arrowGroupId !== undefined) entry.arrowGroups.add(b.arrowGroupId);
  }

  // Merge object tokens per canonical signature in rewritten sentence as well for reciprocal verification
  const rwTokensBySig = new Map<string, Set<string>>();
  for (const b of rwBindings) {
    let set = rwTokensBySig.get(b.sig);
    if (!set) {
      set = new Set<string>();
      rwTokensBySig.set(b.sig, set);
    }
    for (const t of b.objectTokens) set.add(t);
  }

  const warnings: AiRiskWarning[] = [];
  const flaggedSigs = new Set<string>();

  for (const rw of rwBindings) {
    const ownOrig = origTokensBySig.get(rw.sig);
    if (!ownOrig || rw.objectTokens.size === 0 || flaggedSigs.has(rw.sig)) continue;

    for (const [otherSig, otherOrig] of origTokensBySig.entries()) {
      if (otherSig === rw.sig) continue;
      // Endpoints of the exact same arrow comparison ("280ms -> 42ms") share the same metric object
      const sharesArrowPair =
        ownOrig.arrowGroups.size > 0 &&
        [...ownOrig.arrowGroups].some((g) => otherOrig.arrowGroups.has(g));
      if (sharesArrowPair) continue;

      // Compute symmetric-difference unique object tokens for own vs other
      const uniqueOwn = new Set([...ownOrig.tokens].filter((t) => !otherOrig.tokens.has(t)));
      const uniqueOther = new Set([...otherOrig.tokens].filter((t) => !ownOrig.tokens.has(t)));
      if (uniqueOwn.size === 0 || uniqueOther.size === 0) continue;

      const overlapOwn = countTokenOverlap(rw.objectTokens, uniqueOwn);
      const overlapOther = countTokenOverlap(rw.objectTokens, uniqueOther);

      if (overlapOther > 0 && overlapOther > overlapOwn) {
        const otherRwTokens = rwTokensBySig.get(otherSig);
        const reciprocalMovedOrDropped = otherRwTokens
          ? countTokenOverlap(otherRwTokens, uniqueOwn) >
              countTokenOverlap(otherRwTokens, uniqueOther) ||
            countTokenOverlap(otherRwTokens, uniqueOther) === 0
          : overlapOther >= 1 && overlapOwn === 0;

        if (reciprocalMovedOrDropped) {
          flaggedSigs.add(rw.sig);
          warnings.push({
            code: 'METRIC_OBJECT_SWAPPED',
            claim: rw.raw,
            severity: 'high',
            message: `改写疑似将数值「${rw.raw}」与其他指标的业务对象互换漂移，请核对原文各指标对应的具体业务对象。`,
          });
          break;
        }
      }
    }
  }

  return warnings;
}

// Generic abstract domain words / metric labels that are NOT proprietary external tools or hard skills
const GENERIC_NON_TOOL_KEYWORDS = new Set([
  'web', 'ui', 'ux', 'api', 'sdk', 'ai', 'b2b', 'b2c', 'saas', 'mvp', 'gtm', 'prd',
  'sop', 'kpi', 'okr', 'roi', 'roas', 'ctr', 'cvr', 'cpa', 'cac', 'ltv', 'arr', 'mrr',
  'ndr', 'nrr', 'gmv', 'dau', 'mau', 'arpu', 'nps', 'sla', 'qps', 'tps', 'rps', 'fps',
  'p99', 'p95', 'p90', 'lcp', 'inp', 'cls', 'fcp', 'ttft', 'tpot', 'auc', 'ndcg', 'f1',
  'pm', 'gm', 'vp', 'cto', 'org', 'hrbp', 'kol', 'ssr', 'ci/cd', 'a/b', 'a/b testing',
  '性能优化', '性能调优', '工程化', '前端架构', '全栈开发', '状态管理', '组件库', '首屏加载',
  '流式交互', '结构化输出', '监控告警', '响应式布局', '高并发', '服务治理', '稳定性治理',
  '可观测性', '需求洞察', '产品规划', '商业化', '商业闭环', '跨部门协同', '跨部门协调',
  '用户访谈', '竞品分析', '路线图', '活动策划', '精细化运营', '转化漏斗', '留存体系',
  '商业变现', '组织建设', '梯队培养', '研发效能', '交付治理', '降本增效', '战略规划',
  '绩效体系', '制度建设', '流程优化', '合规风控', '风险防控', '用户体验', '界面改版',
  '视觉规范', '交互架构', '信息架构',
]);

/**
 * Strict unambiguous equivalence whitelist for anti-fabrication skill verification.
 * Intentionally decoupled from broad ATS recall synonyms (`ATS_SYNONYM_GROUPS` / `profile.synonyms`):
 * - Preserves 1:1 abbreviations/spellings (`K8s <-> Kubernetes`, `JS <-> JavaScript`, `TS <-> TypeScript`,
 *   `PG <-> PostgreSQL`, `Golang <-> Go`, `NodeJS <-> Node.js`).
 * - NEVER equates bare `"node"` (e.g. `"cluster node"`) with `"Node.js"`, and NEVER equates
 *   generic `"向量检索"` / `"检索增强"` with `"RAG"`.
 */
const STRICT_SKILL_EQUIVALENCE_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  ['k8s', 'kubernetes'],
  ['ts', 'typescript'],
  ['js', 'javascript'],
  ['pg', 'postgres', 'postgresql'],
  ['golang', 'go', 'go语言'],
  ['nodejs', 'node.js'],
  ['nextjs', 'next.js'],
  ['nuxtjs', 'nuxt.js'],
  ['vuejs', 'vue.js', 'vue'],
  ['reactjs', 'react.js', 'react'],
  ['.net', 'dotnet', '.net core'],
  ['c#', 'csharp'],
  ['c++', 'cpp'],
  ['mongo', 'mongodb'],
  ['es', 'elasticsearch'],
  ['wasm', 'webassembly'],
  ['websocket', 'websockets'],
  ['http2', 'http/2', 'http 2'],
  ['es6', 'ecmascript 6', 'es2015'],
  ['llm', 'large language model', '大语言模型', '大模型'],
  ['rag', 'retrieval-augmented generation', '检索增强生成'],
  ['sft', 'supervised fine-tuning', '有监督微调'],
  ['sse', 'server-sent events'],
  ['wcag', 'web content accessibility guidelines'],
  ['a11y', 'accessibility', '无障碍', '可访问性'],
  ['cpa', '注册会计师'],
  ['pmp', 'project management professional', '项目管理专业人士'],
  ['cfa', '特许金融分析师'],
  ['cka', 'certified kubernetes administrator'],
];

function containsHardSkillToken(corpus: string, skill: string, isSkillToken = false): boolean {
  const trimmed = skill.trim();
  if (!trimmed || !corpus) return false;
  const lowerSkill = trimmed.normalize('NFKC').toLowerCase();
  if (lowerSkill === 'go' || lowerSkill === 'c' || lowerSkill === 'node' || lowerSkill.startsWith('.')) {
    return matchesTechTerm(corpus, trimmed, {
      allowSynonyms: false,
      sourceType: isSkillToken ? 'skill' : 'experience',
    });
  }
  const lowerCorpus = corpus.normalize('NFKC').toLowerCase();

  if (/^[a-z0-9+#./\s-]+$/i.test(lowerSkill)) {
    const escaped = escapeRegexLiteral(lowerSkill).replace(/\\\s+/g, '\\s+');
    const re = new RegExp(`(?<![a-z0-9+#.-])${escaped}(?![a-z0-9+#-])`, 'i');
    if (re.test(lowerCorpus)) return true;
    return matchesTechTerm(corpus, trimmed, {
      allowSynonyms: false,
      sourceType: isSkillToken ? 'skill' : 'experience',
    });
  }
  return lowerCorpus.includes(lowerSkill);
}

function buildStrictSkillEquivalentSet(skill: string): string[] {
  const trimmed = skill.trim();
  const lower = trimmed.toLowerCase();
  const equivalents = new Set<string>([lower]);

  // Strip glued or spaced version suffix so "Vue3" / "React 19" grounds "Vue" / "React"
  // (specific version numbers themselves are audited separately by the numeric guard).
  const split = splitTechBaseAndVersion(trimmed);
  const baseWithoutVer =
    split.majorVersion !== null
      ? split.base
      : lower.replace(/\s*v?\d+(?:\.\d+)*$/, '').trim();
  if (baseWithoutVer.length >= 2) {
    equivalents.add(baseWithoutVer);
  }

  for (const group of STRICT_SKILL_EQUIVALENCE_GROUPS) {
    if (group.includes(lower) || group.includes(baseWithoutVer)) {
      for (const alias of group) equivalents.add(alias);
    }
  }

  return Array.from(equivalents);
}

function collectCandidateJdHardSkills(
  targetJd?: string,
  jdKeywords?: string[],
  roleCategory?: RoleCategory
): string[] {
  const rawList: string[] = [];
  if (jdKeywords && jdKeywords.length > 0) {
    rawList.push(...jdKeywords);
  }
  if (targetJd && targetJd.trim()) {
    rawList.push(...extractJdKeywords(targetJd, roleCategory));
    // Also capture explicit ASCII tool/framework names across long JDs beyond the top-20 slice (e.g. Excel, Kafka, Spark, Tableau)
    const asciiMatches = targetJd.match(/[A-Za-z][A-Za-z0-9+#.]*(?:\.[A-Za-z0-9]+)?/g) ?? [];
    for (const token of asciiMatches) {
      if (token.length >= 2) rawList.push(token);
    }
  }

  const STOP_EN = new Set([
    ...NON_TECH_NUMBER_WORDS,
    'engineering', 'engineer', 'developer', 'development', 'architect', 'architecture',
    'manager', 'management', 'product', 'design', 'designer', 'specialist', 'intern',
    'senior', 'junior', 'staff', 'lead', 'principal', 'director', 'head', 'team',
    'work', 'working', 'experience', 'experienced', 'proficient', 'familiar', 'familiarity',
    'strong', 'good', 'high', 'plus', 'preferred', 'bonus', 'required', 'requirements',
    'responsibilities', 'qualification', 'qualifications', 'must', 'have', 'nice',
    'build', 'building', 'system', 'systems', 'platform', 'service', 'core', 'app',
    'data', 'cloud', 'global', 'fintech', 'company', 'role', 'job', 'full', 'time',
    'degree', 'bachelor', 'master', 'phd', 'computer', 'science', 'english', 'cet',
  ]);

  const seen = new Set<string>();
  const filtered: string[] = [];
  for (const raw of rawList) {
    const cleaned = raw.replace(/^[./-]+|[.,;:()/]+$/g, '').trim();
    if (cleaned.length < 2) continue;
    const lower = cleaned.toLowerCase();
    if (seen.has(lower)) continue;
    if (GENERIC_NON_TOOL_KEYWORDS.has(lower) || STOP_EN.has(lower)) continue;
    if (/^\d+$/.test(lower)) continue;
    seen.add(lower);
    filtered.push(cleaned);
  }
  return filtered;
}

export function detectUnverifiedJdSkillsAdded(params: {
  originalText: string;
  rewrittenText: string;
  techStack?: string[];
  factsText: string;
  extraGroundedSkillText?: string;
  targetJd?: string;
  jdKeywords?: string[];
  roleCategory?: RoleCategory;
}): AiRiskWarning[] {
  const jdSkills = collectCandidateJdHardSkills(
    params.targetJd,
    params.jdKeywords,
    params.roleCategory
  );
  if (jdSkills.length === 0) return [];

  const groundedProseCorpus = [
    params.originalText,
    params.factsText,
    params.extraGroundedSkillText || '',
  ].join(' \n ');
  const techStackItems = (params.techStack ?? []).map((item) => item.trim()).filter(Boolean);

  const warnings: AiRiskWarning[] = [];
  const flaggedLower = new Set<string>();

  for (const skill of jdSkills) {
    const lower = skill.toLowerCase();
    if (flaggedLower.has(lower)) continue;
    if (!containsHardSkillToken(params.rewrittenText, skill, false)) continue;

    const equivalents = buildStrictSkillEquivalentSet(skill);
    const isGrounded = equivalents.some(
      (eq) =>
        containsHardSkillToken(groundedProseCorpus, eq, false) ||
        techStackItems.some((stackItem) => containsHardSkillToken(stackItem, eq, true)),
    );
    if (!isGrounded) {
      flaggedLower.add(lower);
      for (const eq of equivalents) flaggedLower.add(eq);
      warnings.push({
        code: 'UNVERIFIED_SKILL_ADDED',
        claim: skill,
        severity: 'high',
        message: `AI 改写强塞了目标 JD 中的专有工具/硬技能词「${skill}」，但本条原文、技术栈与已核实事实中均无依据，请确认真实经历后再采纳。`,
      });
    }
  }

  return warnings;
}

function resolveInputFactsText(input: BulletRiskAuditInput): string {
  if (!input.verifiedFacts) return '';
  if (typeof input.verifiedFacts === 'string') return input.verifiedFacts;
  if (input.verifiedFacts.length === 0) return '';
  const first = input.verifiedFacts[0];
  if (typeof first === 'string') {
    return (input.verifiedFacts as string[]).join('\n');
  }
  // Structured VerifiedFact[] array -> enforce strict targetRef scope isolation!
  const structured = input.verifiedFacts as VerifiedFact[];
  if (!input.targetScope) {
    return '';
  }
  return resolveScopedVerifiedFacts(structured, input.targetScope, input.doc).join('\n');
}

const CREDENTIAL_PATTERNS = [
  /执业医师(?:资格证?)?|医师(?:执业证|资格证)/gi,
  /注册会计师|\bCPA\b(?!\s*(?:成本|投放|低于|下降|降低|为|达|[=<>\d]))/gi,
  /特许金融分析师|\bCFA\b|\b(?:PMP|FRM|ACCA|CKA|CKAD|CKS|CISSP)\b/gi,
  /法律职业资格|律师执业证/gi,
  /[一二]级建造师|注册(?:建筑师|结构工程师|电气工程师)|教师资格证|护士执业证|执业药师/gi,
  /\b(?:GMP|GCP)\b/gi,
  /\bISO\s*\d+(?:[-:]\d+)*(?!\d)/gi,
  /\b(?:SCI|SSCI|CSSCI)\s*(?:Q[1-4]\b|[一二三四1-4]区)/gi,
  SCOPED_STANDARD_REGEX,
];
const PENDING_PUBLICATION = /投稿|在投|在审|送审|审稿中|待发表|尚?未(?:发表|录用|见刊)|返修|大修|小修|\b(?:submitted|under review|pending (?:publication|acceptance)|accepted\s+for\s+review|not\s+(?:yet\s+)?(?:published|accepted))\b/i;
const PENDING_CREDENTIAL = /报考|备考|在考|在培|规培中|认定中|准备考取|拟.{0,12}取得|待取得|正在申请|已(?:过期|失效)|(?:审核|申请|考试)中|预计.{0,12}(?:取得|通过|拿证|考取)|尚?未(?:取得|获得|通过|持有)|没有|暂无|并非|无(?:证书|资格|执业医师|注册会计师)|非(?:执业医师|注册会计师)|\b(?:studying for|preparing|not yet|candidate|sitting|pending|expired|in\s+progress)\b|(?:^|\s)(?:无|非|否|none|n\/a)\s*$/i;
const PUBLICATION_ACHIEVED = /发表|录用|刊登|见刊|刊出|已(?:被)?接收|\b(?:published|in\s+press|accepted(?!\s+for\s+review))\b/i;
const CREDENTIAL_ACHIEVED = /具备|拥有|持证|持有|取得|获得|考取|获证|通过|\b(?:certified|licensed|earned|obtained)\b/i;
const NEGATED_PUBLICATION_ACHIEVEMENT = /(?:[未待拟]|不曾|计划|准备|尚未|正在)(?:发表|录用|刊登|见刊|刊出|接收)|\b(?:not\s+(?:yet\s+)?(?:been\s+)?(?:published|accepted)|accepted\s+for\s+review)\b/gi;
const NEGATED_CREDENTIAL_ACHIEVEMENT = /(?:尚未|未|不曾|计划|准备|不|(?:拟|预计).{0,12}|待)(?:具备|拥有|持证|持有|取得|获得|考取|获证|通过)|\bnot\s+(?:yet\s+)?(?:been\s+)?(?:certified|licensed|earned|obtained)\b/gi;
const CREDENTIAL_TRAILING_STATUS = new RegExp(`(?:${PENDING_CREDENTIAL.source}|(?:报考|备考)中|\\b(?:sitting\\s+\\d{4}|pending certification)\\b)\\s*$`, 'i');
const CREDENTIAL_ENTITY = /证书|资格|执照|职称|规培|持证|认证|\b(?:certifications?|certificates?|licen[cs]es?|licensure|qualifications?)\b/i;
const PAPER_COUNT = /(\d+|[一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])\s*篇|\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:papers?|publications?|articles?)\b/gi;
const EN_PAPER_COUNTS = 'one two three four five six seven eight nine ten'.split(' ');
const ZH_PAPER_DIGITS = '零一二三四五六七八九';
const PUBLICATION_RANK = /\b(SCI|SSCI|CSSCI)(?:\s*(?:Q([1-4])\b|([一二三四1-4])区))?|\bCCF\s*[-–]?\s*([ABC])\b/gi;
const PUBLICATION_ROLES: ReadonlyArray<readonly [string, RegExp]> = [
  ['co-first-author', /共同(?:第?一作者|一作)|共一(?:作者)?|\b(?:co[- ]first[- ]author|joint first[- ]author)\b/gi],
  ['first-author', /第一作者|一作|\b(?:first|1st)[- ]author\b/gi],
  ['corresponding-author', /通讯作者|通信作者|\bcorresponding[- ]author\b/gi],
];
const PUBLICATION_KNOWN_VENUE = /\b(?:nature(?:\s+(?:medicine|communications))?|cvpr|neurips|icml|iclr|iccv|eccv|acl|emnlp|aaai|ijcai|kdd|lancet|jama|nejm|pnas)\b/gi;
const PUBLICATION_EXPLICIT_VENUE = /《([^》]+)》|(?:投稿[至于到]?|在投|送审[至于到]?|发表[在于]|录用于|\b(?:[Pp]ublished|[Aa]ccepted|[Ss]ubmitted|[Uu]nder review|[Ii]n press)\s+(?:in|at|to)\b)\s*(?:([A-Z][A-Za-z-]+(?:[ \t]+(?:[A-Z][A-Za-z-]+|(?:of|for|the)(?=[ \t]+[A-Z])))*)|([\p{Script=Han}]{1,24}?(?:杂志|学报|期刊|会议|年会)))/gu;

function splitStatusClauses(text: string): string[] {
  // Acronyms and standalone status qualifiers belong to the preceding claim, not independent evidence.
  return splitOwnershipClauses(text.normalize('NFKC').replace(/\(([^()]*)\)|\[([^\[\]]*)\]|【([^【】]*)】/g,
    (_, parens, brackets, lenticular) => {
      const content = (parens ?? brackets ?? lenticular).trim();
      const attached = /^(?:CPA|CFA|PMP|FRM|ACCA|CKA|CKAD|CKS|CISSP)$/i.test(content) ||
        PENDING_CREDENTIAL.test(content) || PENDING_PUBLICATION.test(content) ||
        content.search(PUBLICATION_KNOWN_VENUE) >= 0 || /^《[^》]+》$/.test(content);
      return attached ? ` ${splitOwnershipClauses(content).join(' ')}` : `；${content}；`;
    }).replace(/[()[\]【】]/g, '；'));
}

interface PublicationClaim {
  clause: string;
  facets: string[];
  count: number;
}

function publicationVenuePattern(clauses: string[]): RegExp {
  const names = new Set<string>();
  for (const clause of clauses) {
    for (const [, quoted, english, chinese] of clause.matchAll(PUBLICATION_EXPLICIT_VENUE)) {
      const name = (quoted ?? english ?? chinese).trim().replace(/^the\s+/i, '').toLowerCase();
      if (name && (quoted || name.search(PUBLICATION_RANK) < 0)) names.add(name);
    }
  }
  if (names.size === 0) return PUBLICATION_KNOWN_VENUE;
  const explicit = [...names].sort((a, b) => b.length - a.length)
    .map((name) => escapeRegexLiteral(name).replace(/\s+/g, '\\s+')).join('|');
  return new RegExp(`(?<![a-z0-9])(?:${explicit})(?![a-z0-9])|${PUBLICATION_KNOWN_VENUE.source}`, 'gi');
}

function publicationClaim(clause: string, venuePattern: RegExp): PublicationClaim {
  const facets = new Set<string>();
  let count = 0;
  for (const [, zh, en] of clause.matchAll(PAPER_COUNT)) {
    const amount = zh ?? en.toLowerCase();
    if (/^\d/.test(amount)) count += Number(amount);
    else if (en) count += EN_PAPER_COUNTS.indexOf(amount) + 1;
    else {
      const [first, last] = amount.replace('两', '二').split('十');
      count += last === undefined ? ZH_PAPER_DIGITS.indexOf(first) :
        (first ? ZH_PAPER_DIGITS.indexOf(first) : 1) * 10 + ZH_PAPER_DIGITS.indexOf(last);
    }
  }
  for (const [, index, q, zone, ccf] of clause.matchAll(PUBLICATION_RANK)) {
    if (ccf) facets.add(`ccf-${ccf.toLowerCase()}`);
    else {
      const rank = index.toLowerCase();
      facets.add(rank);
      if (q || zone) facets.add(`${rank}q${q ?? (/[1-4]/.test(zone) ? zone : '一二三四'.indexOf(zone) + 1)}`);
    }
  }
  let roleText = clause;
  for (const [role, pattern] of PUBLICATION_ROLES) {
    roleText = roleText.replace(pattern, () => { facets.add(role); return ' '; });
  }
  for (const [venue] of clause.matchAll(venuePattern)) facets.add(`venue:${venue.toLowerCase().replace(/\s+/g, ' ')}`);
  return { clause, facets: [...facets].sort(), count: count || 1 };
}

function publicationAchieved(clause: string): boolean {
  return PUBLICATION_ACHIEVED.test(clause.replace(NEGATED_PUBLICATION_ACHIEVEMENT, ' '));
}

function credentialKeys(clause: string): Map<string, string> {
  const keys = new Map<string, string>();
  for (const pattern of CREDENTIAL_PATTERNS) {
    for (const [claim] of clause.matchAll(pattern)) {
      const key = claim.toLowerCase().replace(/\s+/g, '')
        .replace(/^(?:执业医师(?:资格证?)?|医师(?:执业证|资格证))$/, '执业医师资格')
        .replace(/^注册会计师$/, 'cpa').replace(/^特许金融分析师$/, 'cfa')
        .replace(/([一二三四1-4])区$/, (_, rank: string) => `q${'一二三四'.includes(rank) ? '一二三四'.indexOf(rank) + 1 : rank}`);
      if (!keys.has(key)) keys.set(key, claim);
    }
  }
  return keys;
}

function credentialAchieved(clause: string): boolean {
  return !CREDENTIAL_TRAILING_STATUS.test(clause) && CREDENTIAL_ACHIEVED.test(clause.replace(NEGATED_CREDENTIAL_ACHIEVEMENT, ' '));
}
const CLINICAL_OWNERSHIP = /(?:独立|独自|单独)(?:主刀|开展|实施|操作|完成)|主刀/gi;

function detectCredentialAndStatusRisks(input: BulletRiskAuditInput, factsText: string): AiRiskWarning[] {
  const { originalText, rewrittenText, doc } = input;
  if (originalText === rewrittenText) return [];
  const warnings: AiRiskWarning[] = [];
  const rewrittenClauses = splitStatusClauses(rewrittenText);
  const warn = (claim: string, message: string) => {
    warnings.push({ code: 'UNVERIFIED_SKILL_ADDED', severity: 'high', claim, message });
  };

  const grounded = [originalText, factsText, input.extraGroundedSkillText, ...(input.techStack ?? []),
    ...(input.extraNumericSources ?? []).map(({ text }) => text)];
  const held = new Set<string>();
  const pending = new Set<string>();
  const candidateKeys = rewrittenClauses.map(credentialKeys);
  const publicationCandidates = rewrittenClauses.filter(publicationAchieved);
  const unnamedCredentialCandidates = rewrittenClauses.filter((clause, index) =>
    candidateKeys[index].size === 0 && CREDENTIAL_ENTITY.test(clause) && credentialAchieved(clause));

  if (candidateKeys.some((keys) => keys.size) || publicationCandidates.length || unnamedCredentialCandidates.length) {
    const sources = new Set((doc ? [...grounded, buildFullResumeSkillEvidenceText(doc)] : grounded)
      .flatMap((source) => source ? splitStatusClauses(source) : []));
    const publishedClauses: string[] = [];
    const submittedClauses: string[] = [];
    let hasPendingCredential = false;
    let unnamedCredentials = 0;
    for (const clause of sources) {
      const keys = credentialKeys(clause);
      const published = publicationAchieved(clause);
      const pendingPublication = !published && PENDING_PUBLICATION.test(clause);
      const pendingCredential = !credentialAchieved(clause) && PENDING_CREDENTIAL.test(clause);
      hasPendingCredential ||= pendingCredential && (keys.size > 0 || CREDENTIAL_ENTITY.test(clause));
      for (const key of keys.keys()) (pendingCredential || pendingPublication ? pending : held).add(key);
      if (published) publishedClauses.push(clause);
      else if (pendingPublication) submittedClauses.push(clause);
      if (keys.size === 0 && CREDENTIAL_ENTITY.test(clause) && credentialAchieved(clause)) unnamedCredentials++;
    }
    const warned = new Set<string>();
    for (const [index, clause] of rewrittenClauses.entries()) {
      const unfinished = (!credentialAchieved(clause) && PENDING_CREDENTIAL.test(clause)) ||
        (!publicationAchieved(clause) && PENDING_PUBLICATION.test(clause));
      for (const [key, claim] of candidateKeys[index]) {
        if (held.has(key) || warned.has(key)) continue;
        if (!pending.has(key)) {
          warn(claim, `改写新增了简历和已核实事实中未出现的资格、认证或标准「${claim}」，请核实后再采纳。`);
        } else if (!unfinished) {
          warn(claim, `简历中「${claim}」的依据仍为未取得或正在报考，请核实后再采纳。`);
        } else continue;
        warned.add(key);
      }
    }

    if (submittedClauses.length && publicationCandidates.length) {
      // Learn explicitly cited venues from both statuses, but only published clauses supply evidence.
      const venuePattern = publicationVenuePattern([...publishedClauses, ...submittedClauses, ...publicationCandidates]);
      const uniquePublications = new Map<string, PublicationClaim>();
      for (const clause of publishedClauses) {
        const claim = publicationClaim(clause, venuePattern);
        const key = JSON.stringify(claim.facets);
        if (claim.count > (uniquePublications.get(key)?.count ?? 0)) uniquePublications.set(key, claim);
      }
      const publications = [...uniquePublications.values()].sort((a, b) => a.facets.length - b.facets.length);
      const originalClauses = splitStatusClauses(originalText);
      const originalOnlyPending = originalClauses.some((clause) => PENDING_PUBLICATION.test(clause)) &&
        !originalClauses.some(publicationAchieved);
      const candidates = publicationCandidates.map((clause) => publicationClaim(clause, venuePattern));
      // Spend each publication once, reserving more specific evidence for more specific claims.
      for (const candidate of candidates.sort((a, b) => b.facets.length - a.facets.length)) {
        let remaining = candidate.count;
        for (const source of publications) {
          if (!source.count || !candidate.facets.every((facet) => source.facets.includes(facet))) continue;
          const used = Math.min(remaining, source.count);
          source.count -= used;
          remaining -= used;
          if (remaining === 0) break;
        }
        if (remaining > 0 || (!candidate.facets.length && originalOnlyPending)) {
          warn(candidate.clause, '改写将投稿或审稿状态升级为发表或录用，请核实后再采纳。');
          break;
        }
      }
    }
    if (hasPendingCredential && unnamedCredentialCandidates.length > unnamedCredentials) {
      warn(unnamedCredentialCandidates[unnamedCredentials], '改写将未取得或正在报考的资质写成已取得，请核实后再采纳。');
    }
  }

  const clinical = /手术|临床操作|诊疗操作|内镜|主刀/;
  if (clinical.test(`${originalText} ${rewrittenText}`) && /协助|跟台|参与|配合|带教|指导下/.test(originalText)) {
    const hasAuthority = (clause: string) => ownershipClaims(clause, CLINICAL_OWNERSHIP).filter((claim) =>
      claim.includes('主刀') || clinical.test(clause) || clause === claim);
    const originalCount = splitOwnershipClauses(originalText).reduce((count, clause) => count + hasAuthority(clause).length, 0);
    const proposalClaims = splitOwnershipClauses(rewrittenText).flatMap(hasAuthority);
    if (proposalClaims.length > originalCount) {
      const claim = proposalClaims[originalCount];
      warnings.push({ code: 'OWNERSHIP_ESCALATION', severity: 'high', claim, message: `改写将手术或临床操作的协作职责升级为「${claim}」，请保留真实授权范围。` });
    }
  }
  return warnings;
}

/**
 * Checks claims against the original wording and user-verified figures, for both bullets and summaries.
 */
export function auditAiBulletProposal(input: BulletRiskAuditInput): BulletRiskAuditResult {
  const factsText = resolveInputFactsText(input);
  const extraSources = input.extraNumericSources ?? [];
  const allNumericSourceText = [
    input.originalText,
    factsText,
    ...extraSources.map((s) => s.text),
  ]
    .filter(Boolean)
    .join('\n');

  const exemptZeroToOne = ZERO_TO_ONE_VARIANT_REGEX.test(allNumericSourceText.normalize('NFKC'));
  ZERO_TO_ONE_VARIANT_REGEX.lastIndex = 0;

  const scopedTechPatterns = buildScopedTechExemptionPatterns(
    input.originalText,
    input.techStack,
    factsText
  );
  const maskOptions: MaskOptions = {
    exemptZeroToOne,
    scopedTechPatterns,
    useGlobalTechVersionRegex: true,
  };

  const origContextual = extractContextualNumericClaims(input.originalText, maskOptions);
  const rewrittenContextual = extractContextualNumericClaims(input.rewrittenText, maskOptions);

  const originalNumbers = Array.from(new Set(origContextual.map((c) => c.raw)));
  const rewrittenNumbers = Array.from(new Set(rewrittenContextual.map((c) => c.raw)));

  const groundedMap = new Map<string, GroundedEntry>();
  addClaimsToGroundedMap(groundedMap, origContextual, 'original');
  if (factsText.trim()) {
    addClaimsToGroundedMap(groundedMap, extractContextualNumericClaims(factsText, maskOptions), 'verifiedFacts');
  }
  for (const src of extraSources) {
    if (src.text && src.text.trim()) {
      addClaimsToGroundedMap(groundedMap, extractContextualNumericClaims(src.text, maskOptions), src.label);
    }
  }

  const baselinePairs = extractExactNonPercentBaselinePairs(input.originalText, maskOptions);
  const rewrittenMaskedForDerived = maskExemptSpans(input.rewrittenText, maskOptions);

  const unverifiedNumbers: string[] = [];
  const unverifiedSeen = new Set<string>();
  const warnings: AiRiskWarning[] = [];
  const provenanceTraces: NumericProvenanceTrace[] = [];

  for (const item of rewrittenContextual) {
    const matchedEntries = item.sigs
      .map((sig) => groundedMap.get(sig))
      .filter((e): e is GroundedEntry => Boolean(e));

    if (matchedEntries.length === 0) {
      // Check if it is an exact arithmetic derivation from a grounded, homologous non-percent baseline pair
      const derived = findMatchingDerivedRatioBaseline(
        item,
        baselinePairs,
        rewrittenMaskedForDerived
      );
      const key = normalizeClaimKey(item.raw);
      if (derived) {
        if (!unverifiedSeen.has(`derived:${key}`)) {
          unverifiedSeen.add(`derived:${key}`);
          const label = derived.kind === 'multiplier' ? '倍数' : '百分比';
          warnings.push({
            code: 'DERIVED_RATIO',
            claim: item.raw,
            severity: 'medium',
            message: `由原文 ${derived.pair.rawFrom} 与 ${derived.pair.rawTo} 推导，原文未出现该${label}，请核对口径后确认写入。`,
          });
        }
        continue;
      }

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
    const sources = new Set<string>();
    const context = `${ctxKey}|${item.direction ?? ''}`;
    for (const entry of matchedEntries) {
      for (const source of entry.contexts.get(context) ?? []) sources.add(source);
    }
    if (sources.size === 0) {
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
          message: `AI 改写改变了数字「${item.raw}」的涨跌方向、统计口径或比较边界，请人工核实后再决定是否采纳。`,
        });
      }
      continue;
    }

    // Record provenance trace when grounded from extended sources (e.g. summary quoting experience bullets or YoE)
    if (!sources.has('original')) {
      const externalLabel = [...sources][0];
      if (externalLabel) {
        provenanceTraces.push({ claim: item.raw, source: externalLabel });
      }
    }
  }

  // Multi-number object-to-metric swap detection (METRIC_OBJECT_SWAPPED)
  const swapWarnings = detectMetricObjectSwaps(
    input.originalText,
    input.rewrittenText,
    origContextual,
    rewrittenContextual,
    maskOptions
  );
  warnings.push(...swapWarnings);

  // Strict sentence-level ownership verification (NEVER exempted by "highest ownership across resume"!)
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

  // Clause-level ownership-to-object binding guard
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
      if (
        bestLowerOverlap > 0 &&
        bestLowerOverlap > bestSupportedOverlap &&
        !flaggedSwaps.has(rwClause.raw)
      ) {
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

  // Unverified JD proprietary tool / hard-skill stuffing guard (UNVERIFIED_SKILL_ADDED)
  const skillWarnings = detectUnverifiedJdSkillsAdded({
    originalText: input.originalText,
    rewrittenText: input.rewrittenText,
    techStack: input.techStack,
    factsText,
    extraGroundedSkillText: input.extraGroundedSkillText,
    targetJd: input.targetJd,
    jdKeywords: input.jdKeywords,
    roleCategory: input.roleCategory,
  });
  warnings.push(...skillWarnings);
  warnings.push(...detectCredentialAndStatusRisks(input, factsText));

  for (const claim of new Set(input.rewrittenText.match(METRIC_PLACEHOLDER_REGEX) ?? [])) {
    warnings.push({
      code: 'UNFILLED_PLACEHOLDER',
      claim,
      severity: 'high',
      message: `正文仍有未填写的占位「${claim}」，请删除或替换为已核实的数据。`,
    });
  }

  const hasAnyWarning = warnings.length > 0;
  const hasHardRisk = warnings.some((w) => w.severity === 'high');
  return {
    passed: !hasAnyWarning,
    hasHardRisk,
    defaultChecked: !hasAnyWarning,
    unverifiedNumbers,
    warnings,
    originalNumbers,
    rewrittenNumbers,
    provenanceTraces: provenanceTraces.length > 0 ? provenanceTraces : undefined,
  };
}

export function verifyEditedCandidate(
  originalText: string,
  editedText: string,
  verifiedFacts?: string[] | VerifiedFact[],
  options?: Omit<BulletRiskAuditInput, 'originalText' | 'rewrittenText' | 'verifiedFacts'>
): BulletRiskAuditResult {
  return auditAiBulletProposal({
    originalText,
    rewrittenText: editedText,
    verifiedFacts,
    ...options,
  });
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

function buildFullResumeSkillEvidenceText(doc: ResumeDocument): string {
  return [
    doc.basics.headline,
    doc.basics.summary,
    ...doc.experience.flatMap((e) => [e.role, ...e.techStack, ...e.bullets.map((b) => b.text)]),
    ...doc.projects.flatMap((p) => [p.name, p.summary, ...p.techStack, ...p.bullets.map((b) => b.text)]),
    ...doc.skills.flatMap((s) => [s.category, ...s.items]),
    ...collectEducationAndCredentialSources(doc).map(({ text }) => text),
  ].join(' \n ');
}

/**
 * Full-document Post-LLM Risk Guard:
 * Hard-blocks identity/contact/link changes, company/role/date tampering, and experience loss or reordering;
 * audits summary & every rewritten bullet with strict scope isolation and JD skill stuffing protection.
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
  if (
    normText(beforeDoc.basics.email).toLowerCase() !==
    normText(afterDoc.basics.email).toLowerCase()
  ) {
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
        after: afterExp.company === beforeExp.company ? afterExp.role : afterExp.role,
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

  const effectiveFacts = input.verifiedFacts ?? beforeDoc.verifiedFacts;
  const roleCategory = beforeDoc.targetProfile?.roleCategory;
  const targetJd = beforeDoc.targetJd;
  const summaryExtraSources = buildSummaryExtraNumericSources(beforeDoc);
  const fullResumeSkillsText = buildFullResumeSkillEvidenceText(beforeDoc);

  const summaryCheck = auditAiBulletProposal({
    originalText: beforeDoc.basics.summary,
    rewrittenText: afterDoc.basics.summary,
    verifiedFacts: effectiveFacts,
    targetScope: { section: 'basics' },
    doc: beforeDoc,
    extraNumericSources: summaryExtraSources,
    extraGroundedSkillText: fullResumeSkillsText,
    targetJd,
    roleCategory,
  });
  for (const w of summaryCheck.warnings) {
    warnings.push({ ...w, targetPath: 'basics.summary' });
  }

  const beforeExpById = new Map(beforeDoc.experience.map((e) => [e.id, e]));
  const beforeBulletMap = new Map<string, { text: string; techStack: string[] }>();
  for (const exp of beforeDoc.experience) {
    for (const b of exp.bullets) {
      beforeBulletMap.set(b.id, { text: b.text, techStack: exp.techStack });
    }
  }
  const beforeProjById = new Map(beforeDoc.projects.map((p) => [p.id, p]));
  for (const proj of beforeDoc.projects) {
    for (const b of proj.bullets) {
      beforeBulletMap.set(b.id, { text: b.text, techStack: proj.techStack });
    }
  }

  for (const exp of afterDoc.experience) {
    const beforeExp = beforeExpById.get(exp.id);
    for (const b of exp.bullets) {
      const origInfo = beforeBulletMap.get(b.id);
      const res = auditAiBulletProposal({
        originalText: origInfo?.text ?? '',
        rewrittenText: b.text,
        verifiedFacts: effectiveFacts,
        techStack: origInfo?.techStack ?? beforeExp?.techStack ?? [],
        targetScope: { section: 'experience', itemId: exp.id, bulletId: b.id },
        doc: beforeDoc,
        targetJd,
        roleCategory,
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
    const beforeProj = beforeProjById.get(proj.id);
    const summary = auditAiBulletProposal({
      originalText: beforeProj?.summary ?? '',
      rewrittenText: proj.summary,
      verifiedFacts: effectiveFacts,
      techStack: beforeProj?.techStack ?? [],
      targetScope: { section: 'projects', itemId: proj.id },
      doc: beforeDoc,
      targetJd,
      roleCategory,
    });
    for (const w of summary.warnings) {
      warnings.push({ ...w, targetPath: `projects.${proj.id}.summary` });
    }

    for (const b of proj.bullets) {
      const origInfo = beforeBulletMap.get(b.id);
      const res = auditAiBulletProposal({
        originalText: origInfo?.text ?? '',
        rewrittenText: b.text,
        verifiedFacts: effectiveFacts,
        techStack: origInfo?.techStack ?? beforeProj?.techStack ?? [],
        targetScope: { section: 'projects', itemId: proj.id, bulletId: b.id },
        doc: beforeDoc,
        targetJd,
        roleCategory,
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
