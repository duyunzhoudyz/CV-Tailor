import {
  CareerStage,
  DEFAULT_TARGET_PROFILE,
  ResumeDocument,
  RoleCategory,
  normalizeResumeDocument,
  parseDateToMonthIndex,
} from '../core/resumeSchema';
import {
  PRESENT_END_DATE_REGEX,
  ROLE_CATEGORY_PROFILES,
  getCareerStageProfile,
  getRoleCategoryProfile,
} from './careerProfiles';
import { parseTieredJdRequirements } from './jdGapAnalyzer';
import { isPredominantlyChinese, resolveLocalizedResumeView } from './localizedView';
import {
  BANNED_AI_BUZZWORDS,
  CONTRACT_METRIC_REGEX,
  CONTRACT_STRONG_ACTION_VERBS,
  CONTRACT_VAGUE_FILLER_WORDS,
  CONTRACT_WEAK_OPENING_PATTERNS,
  getContractColumnLengthPolicy,
  isMostlyEnglishBullet,
  stripBulletOpeningContextPrefix,
} from './methodologyContract';
import {
  extractTechTermsFromText,
  matchTechTermWithDetail,
  matchesTechTerm,
  type TechMatchKind,
} from './techLexicon';

export type MethodologyFramework = 'XYZ' | 'STAR' | 'CAR' | 'ATS';

export interface MethodologySpec {
  id: MethodologyFramework;
  name: string;
  formula: string;
  origin: string;
  whenToUse: string;
  antiPatterns: string[];
  beforeExample: string;
  afterExample: string;
  coachingQuestions: Array<{
    key: string;
    label: string;
    placeholder: string;
  }>;
}

export const METHODOLOGY_SPECS: Record<MethodologyFramework, MethodologySpec> = {
  XYZ: {
    id: 'XYZ',
    name: 'Google XYZ 量化成果法则',
    formula: '完成了 [X 核心产出/业务结果]，通过 [Y 关键技术/工程手段]，实现了 [Z 可度量的相对/绝对提升]',
    origin: 'Google 前人力运营高级副总裁 Laszlo Bock 提出的黄金技术简历公式',
    whenToUse: '最适合研发性能调优、转化率增长、成本压降、稳定性治理等有明确前后基线对比的条目。',
    antiPatterns: [
      '只写“负责某某模块日常开发与维护”，没有动作抓手也没有结果指标',
      '使用“大幅提升”“显著降低”等主观形容词代替真实百分比或耗时对比',
    ],
    beforeExample: '负责订单查询接口性能优化工作，改了缓存逻辑，查询速度变快了很多。',
    afterExample:
      '重构高并发订单查询链路（X），引入 Redis 多级本地缓存与读写分离索引优化（Y），使核心接口 P99 延迟由 420ms 降至 38ms，大促数据库 CPU 峰值下降 54%（Z）。',
    coachingQuestions: [
      { key: 'x', label: 'X · 核心交付或达成的目标是什么？', placeholder: '例如：重构多维经营看板首屏渲染链路…' },
      { key: 'y', label: 'Y · 采取了什么具体技术方案或关键动作？', placeholder: '例如：实施路由级分包、预取与增量虚拟滚动…' },
      { key: 'z', label: 'Z · 可量化的前后对比指标是多少？', placeholder: '例如：LCP 由 3.4s 降至 1.2s，崩溃率下降 92%…' },
    ],
  },
  STAR: {
    id: 'STAR',
    name: 'STAR 情境与跨团队闭环法则',
    formula: '针对 [S/T 复杂业务背景与目标挑战]，主导执行 [A 系统性拆解动作]，最终交付 [R 可验证的业务/组织价值]',
    origin: '世界 500 强结构化行为面试与履历评估标准框架',
    whenToUse: '最适合从 0 到 1 新项目立项、跨部门协同推进、工程体系规范建设及校招实习经历阐述。',
    antiPatterns: [
      '背景铺垫占去三分之二篇幅，个人实际承担的 Action 却一笔带过',
      '混用“我们团队完成了……”，面试官无法分辨候选人的独立贡献边界',
    ],
    beforeExample: '参与公司跨业务线前端组件库建设，和设计师一起制定规范并推广给其他团队使用。',
    afterExample:
      '针对 6 条业务线交互碎片化与重复造轮子痛点（S/T），主导搭建基于 pnpm Monorepo 的 46 个 WCAG 无障碍组件与自动化视觉回归流水线（A），覆盖 90+ 研发成员并将新页面交付周期缩短 35%（R）。',
    coachingQuestions: [
      { key: 'st', label: 'S/T · 当时面临什么业务痛点或硬性目标？', placeholder: '例如：6 条产品线重复开发且交互不一致…' },
      { key: 'a', label: 'A · 你个人主导的关键设计与落地动作？', placeholder: '例如：设计 Token 架构并编写 46 个核心组件与文档…' },
      { key: 'r', label: 'R · 最终覆盖范围、效率提升或业务结果？', placeholder: '例如：支撑 6 条产品线，交付周期缩短 35%…' },
    ],
  },
  CAR: {
    id: 'CAR',
    name: 'CAR 疑难攻坚与架构破局法则',
    formula: '面对 [Challenge 线上瓶颈/极端故障挑战]，实施 [Action 根因定位与架构级改造]，达成 [Result 稳定性与长期收益]',
    origin: '高阶架构师、Tech Lead 与高管履历常用的高密度叙事模型',
    whenToUse: '最适合高并发瓶颈攻关、历史技术债重构、复杂线上故障止血与商业模式转型。',
    antiPatterns: [
      '把常规 CRUD 需求包装成“架构攻坚”，缺乏真实约束条件（QPS、数据量、SLA）',
      '只写修复了 Bug，未体现根因治理机制或长期防复发收益',
    ],
    beforeExample: '解决大模型返回 JSON 经常解析报错的问题，提高了系统稳定性。',
    afterExample:
      '针对异构大模型流式输出截断与格式漂移导致生产报错的瓶颈（C），自研容错状态机解析器与 Zod 确定性归一化管线（A），将结构化输出一次解析成功率由 83.4% 提升至 99.6%（R）。',
    coachingQuestions: [
      { key: 'c', label: 'C · 具体的极端约束、故障或瓶颈是什么？', placeholder: '例如：十万实例全量推送引发服务端内存尖峰…' },
      { key: 'a', label: 'A · 如何定位根因并实施了怎样的破局方案？', placeholder: '例如：基于 pprof 定位热点并改造增量分片推送…' },
      { key: 'r', label: 'R · 改造后的核心稳定性/吞吐收益？', placeholder: '例如：P99 下降 46%，连续 180 天零故障…' },
    ],
  },
  ATS: {
    id: 'ATS',
    name: 'ATS 机器解析与 JD 语义对齐规范',
    formula: '标准分区标题 + 原生可检索矢量文本 + 目标 JD 核心硬技能自然融入',
    origin: '基于 Greenhouse、Lever、北森与 Moka 等主流招聘解析系统的结构化提取规则',
    whenToUse: '投递任意中大型企业网申通道前的必检基线，防止因花哨双栏表格、图标乱码或术语错位被机器误筛。',
    antiPatterns: [
      '使用进度条/星星图表示“精通程度”（ATS 机器解析后只剩空白或乱码）',
      '将简历导出为截图拼接型图片 PDF，导致全文无法复制和检索',
      '在页脚塞白色隐藏字体刷关键词（现代 ATS 会直接判定作弊降权）',
    ],
    beforeExample: '熟悉主流前端框架和工程化工具，做过相关 AI 页面。',
    afterExample:
      '精通 TypeScript 与 React 19 复杂工作台架构，具备 Vite 工程化体系、SSE 流式交互及 Zod Schema 结构化校验实战经验。',
    coachingQuestions: [
      { key: 'role', label: '目标岗位标准名称', placeholder: '例如：高级前端架构师…' },
      { key: 'keywords', label: '目标 JD 必须命中的 3–5 个核心硬技能', placeholder: '例如：TypeScript, React 19, LCP 优化, Zod…' },
      { key: 'proof', label: '你在哪段经历中真实用过这些能力？', placeholder: '例如：在 AI 文档工作台中用于流式返回校验…' },
    ],
  },
};

export const METHODOLOGY_SPECS_EN: Record<MethodologyFramework, MethodologySpec> = {
  XYZ: {
    id: 'XYZ',
    name: 'Google XYZ Quantified Impact Formula',
    formula: 'Accomplished [X core outcome], as measured by [Z concrete delta/metric], by doing [Y specific approach]',
    origin: 'Resume impact formula popularized by former Google SVP of People Operations Laszlo Bock',
    whenToUse: 'Best for latency/throughput tuning, conversion lift, cost reduction, and reliability work with clear before/after baselines.',
    antiPatterns: [
      'Listing passive duties ("Responsible for daily module maintenance") with neither concrete approach nor measurable outcome',
      'Using vague intensifiers ("significantly improved", "greatly reduced") instead of verifiable percentages or baselines',
    ],
    beforeExample: 'Worked on order query API performance tuning and updated caching so queries became much faster.',
    afterExample:
      'Refactored the high-concurrency order query path (X) using multi-tier Redis caching and read-replica indexing (Y), cutting P99 latency from 420ms to 38ms and peak DB CPU by 54% (Z).',
    coachingQuestions: [
      { key: 'x', label: 'X · What core deliverable or objective did you achieve?', placeholder: 'e.g. Refactored the executive analytics dashboard rendering pipeline…' },
      { key: 'y', label: 'Y · What specific technical approach or key actions did you take?', placeholder: 'e.g. Implemented route-level code splitting, prefetching, and virtualized tables…' },
      { key: 'z', label: 'Z · What measurable before/after metric proves the impact?', placeholder: 'e.g. Reduced LCP from 3.4s to 1.2s and cut crash rate by 92%…' },
    ],
  },
  STAR: {
    id: 'STAR',
    name: 'STAR Situation-Action-Result Framework',
    formula: 'Given [S/T business constraint & goal], drove [A structured execution], delivering [R verifiable outcome]',
    origin: 'Standard Fortune 500 behavioral evaluation and structured résumé narrative model',
    whenToUse: 'Best for 0-to-1 product launches, cross-functional alignment, platform standardization, and early-career internships.',
    antiPatterns: [
      'Spending two-thirds of the bullet on background context while glossing over your personal actions',
      'Hiding behind "our team built..." so hiring managers cannot tell what you personally owned',
    ],
    beforeExample: 'Participated in building a cross-product UI component library with designers and rolled it out to other teams.',
    afterExample:
      'Addressed fragmented UI patterns across 6 product lines (S/T) by building a 46-component WCAG-compliant pnpm monorepo and visual regression pipeline (A), serving 90+ engineers and shortening page delivery time by 35% (R).',
    coachingQuestions: [
      { key: 'st', label: 'S/T · What business pain point or hard goal did you face?', placeholder: 'e.g. Duplicate UI implementation and inconsistent UX across 6 product lines…' },
      { key: 'a', label: 'A · What key design and execution steps did you personally drive?', placeholder: 'e.g. Designed the token architecture and shipped 46 accessible components…' },
      { key: 'r', label: 'R · What adoption scope, velocity gain, or business outcome followed?', placeholder: 'e.g. Adopted across 6 product lines, cutting feature delivery cycle by 35%…' },
    ],
  },
  CAR: {
    id: 'CAR',
    name: 'CAR Challenge-Action-Result Turnaround Model',
    formula: 'Confronted with [Challenge / bottleneck], executed [Action / root-cause fix], achieving [Result / lasting stability]',
    origin: 'High-density narrative structure favored for Staff+, Architect, and Leadership résumés',
    whenToUse: 'Best for high-concurrency bottlenecks, legacy debt overhauls, production incident remediation, and business turnarounds.',
    antiPatterns: [
      'Framing routine CRUD work as architectural heroics without stating real constraints (QPS, data volume, SLA)',
      'Describing only a one-off bug fix without root-cause prevention or durable reliability gains',
    ],
    beforeExample: 'Fixed frequent JSON parsing errors from LLM responses and improved system stability.',
    afterExample:
      'Faced with truncated streaming LLM outputs causing production parse failures (C), engineered a fault-tolerant state-machine parser and deterministic Zod normalization pipeline (A), lifting first-pass parse success from 83.4% to 99.6% (R).',
    coachingQuestions: [
      { key: 'c', label: 'C · What extreme constraint, incident, or bottleneck occurred?', placeholder: 'e.g. Full-cluster broadcast triggered severe memory spikes across 100k instances…' },
      { key: 'a', label: 'A · How did you isolate the root cause and re-architect the system?', placeholder: 'e.g. Profiled hotspots with pprof and redesigned sharded delta streaming…' },
      { key: 'r', label: 'R · What durability, latency, or throughput gain did you achieve?', placeholder: 'e.g. Cut P99 latency by 46% with zero Sev-1 incidents over 180 days…' },
    ],
  },
  ATS: {
    id: 'ATS',
    name: 'ATS Parseability & Semantic JD Alignment',
    formula: 'Standard section headings + searchable vector text + natural integration of must-have JD skills',
    origin: 'Grounded in parsing rules used by Greenhouse, Lever, Workday, Beisen, and Moka',
    whenToUse: 'Essential baseline before submitting to any enterprise portal so multi-column gimmicks or missing keywords do not filter you out.',
    antiPatterns: [
      'Replacing proficiency text with skill progress bars or star icons that parse into blank noise',
      'Exporting rasterized screenshot PDFs with zero selectable or searchable text',
      'Stuffing invisible white keywords into page footers (flagged and penalized by modern ATS)',
    ],
    beforeExample: 'Familiar with mainstream frontend frameworks, build tooling, and AI interfaces.',
    afterExample:
      'Experienced in TypeScript and React 19 workbench architecture, with production delivery across Vite tooling, SSE streaming UIs, and Zod schema validation.',
    coachingQuestions: [
      { key: 'role', label: 'Standard Target Role Title', placeholder: 'e.g. Senior Frontend Architect…' },
      { key: 'keywords', label: '3–5 Must-Have Hard Skills from the Target JD', placeholder: 'e.g. TypeScript, React 19, LCP optimization, Zod…' },
      { key: 'proof', label: 'Where did you apply these skills in real production work?', placeholder: 'e.g. Validated streaming multi-model outputs in our AI document studio…' },
    ],
  },
};

export function getMethodologySpecs(
  uiLocale: 'zh-CN' | 'en-US' = 'zh-CN',
): Record<MethodologyFramework, MethodologySpec> {
  return uiLocale === 'en-US' ? METHODOLOGY_SPECS_EN : METHODOLOGY_SPECS;
}

export interface BulletDiagnosticItem {
  bulletId: string;
  section: 'experience' | 'projects';
  parentTitle: string;
  text: string;
  score: number;
  hasMetric: boolean;
  startsWithWeakVerb: boolean;
  weakVerbMatched?: string;
  hasActionVerb: boolean;
  lengthStatus: 'too-short' | 'optimal' | 'too-long';
  issues: string[];
  suggestion: string;
}

export interface JdKeywordDetail {
  keyword: string;
  tier: 'must-have' | 'nice-to-have';
  evidenceLevel: 'experience-proven' | 'skills-only' | 'missing';
  matchKind?: TechMatchKind;
  atsBracketHint?: string;
}

export interface JdMatchReport {
  hasTargetJd: boolean;
  hasRawTargetJd?: boolean;
  isLowCoverage?: boolean;
  extractedKeywords: string[];
  matchedKeywords: string[];
  missingKeywords: string[];
  mustHaveKeywords: string[];
  niceToHaveKeywords: string[];
  evidenceDetails: JdKeywordDetail[];
  coverageRate: number;
}

export interface AuditTargetRef {
  section: 'target' | 'basics' | 'experience' | 'projects' | 'skills' | 'education' | 'layout';
  itemId?: string;
  bulletId?: string;
}

export interface DimensionScore {
  key: 'ats' | 'methodology' | 'quantification' | 'verbs' | 'layout' | 'jdAlignment';
  label: string;
  score: number;
  weight: number;
  summary: string;
  /** Optional raw ratio metadata (0–100) for percentage-backed dimensions such as quantification. */
  rawPercent?: number;
  targetPercent?: number;
  quantifiedCount?: number;
  totalCount?: number;
}

export interface ResumeAuditReport {
  overallScore: number;
  grade: 'S' | 'A' | 'B' | 'C';
  estimatedPageFillPercent: number;
  pageFitStatus: 'underfilled' | 'ideal-one-page' | 'overflow-risk';
  appliedStrategySummary: string;
  recommendedMethodology: 'XYZ' | 'STAR' | 'CAR';
  dimensions: DimensionScore[];
  bulletDiagnostics: BulletDiagnosticItem[];
  jdMatch: JdMatchReport;
  actionableChecklist: Array<{
    id: string;
    severity: 'high' | 'medium' | 'low';
    module: string;
    message: string;
    fixHint: string;
    targetRef?: AuditTargetRef;
  }>;
}

const WEAK_OPENING_PATTERNS: readonly string[] = CONTRACT_WEAK_OPENING_PATTERNS;

const STRONG_ACTION_VERBS: readonly string[] = CONTRACT_STRONG_ACTION_VERBS;

export type OwnershipTier = 0 | 1 | 2;

const VERBS_BY_TIER = [
  [
    ...WEAK_OPENING_PATTERNS,
    ...STRONG_ACTION_VERBS,
    ...Object.values(ROLE_CATEGORY_PROFILES).flatMap(({ extraStrongVerbs }) => extraStrongVerbs),
    '承担', '协同构建', '协同落地', '配合落地', '联合攻坚', '开发', '交付', '维护', '部署', '修复', '升级',
    '复盘', '分析', '对接', '执行', '完成', '实现', '提升', '缩短', '减少', '突破', '保障',
    'refactored', 'implemented', 'designed', 'deployed', 'maintained',
    'analyzed', 'assessed', 'automated', 'advanced', 'participated in', 'supported',
    '改造', '研发', '实施', '整治', '维持', '自主研发', '解决',
    'devised', 'put in place', 'restructured', 'provided', 'rolled out', 'launched', 'scaled', 'migrated',
    'expanded', 'downsized', 'adjusted the scale of', 'transitioned', 'decreased',
    'collaborated on', 'contributed to',
  ],
  ['主导', '牵头', '统筹', '带领', '领导', '总负责', '掌舵', 'led', 'spearheaded', 'headed', 'drove', 'owned'],
  [
    ...['独立', '独自', '单独'].flatMap((qualifier) =>
      ['负责', '承担', '完成', '交付', '主导', '设计', '开发', '落地', '推进'].map((verb) => qualifier + verb)),
    '全权负责', 'independently', 'solely', 'sole owner',
  ],
] as const;

const verbTiers = new Map<string, OwnershipTier>(VERBS_BY_TIER.flatMap((verbs, index) =>
  verbs.map((verb) => [verb, index as OwnershipTier] as const)
));
const openingVerbs = [...verbTiers.keys()].sort((a, b) => b.length - a.length);
const zhOpening = new RegExp(`^(?:${openingVerbs.filter((verb) => !/^[a-z]/.test(verb)).join('|')})(?!器|师)`, 'u');
const enOpening = new RegExp(`^(?:${openingVerbs.filter((verb) => /^[a-z]/.test(verb)).join('|')})(?=\\s|$|[,.;:!?])`, 'i');
const openingPrefix = /^\s*[•·\-*●▪■◆▸➢➤▶–—]*\s*(?:(?:\d{1,2}[.)、]|\(\d{1,2}\)|[①②③④⑤⑥⑦⑧⑨⑩])\s*)?(?:(?:在[^，,；;。\r\n]{1,48}?(?:过程中|期间)|在(?:本?项目|团队)中)[，,]?\s*)?(?:(?:主要|曾经?|日常)\s*|(?:successfully|effectively)\s+)?/i;

export interface OpeningVerb {
  verb: string;
  ownershipTier: OwnershipTier;
  start: number;
  end: number;
}

export function readOpeningVerb(text: string): OpeningVerb | undefined {
  const start = text.match(openingPrefix)?.[0].length ?? 0;
  const lead = text.slice(start);
  if (/^领导(?:力|交办)/.test(lead)) return;
  const match = lead.match(zhOpening)?.[0] ?? lead.match(enOpening)?.[0];
  if (!match || match === 'LED') return;
  const verb = match.toLowerCase().replace(/^optimised$/, 'optimized');
  return { verb, ownershipTier: verbTiers.get(verb) ?? 0, start, end: start + match.length };
}

export function findRepeatedOpeningVerbs<T extends { text: string }>(bullets: readonly T[]) {
  if (bullets.length < 4) return [];
  const groups = new Map<string, Array<{ bullet: T; opening: OpeningVerb }>>();
  for (const bullet of bullets) {
    const opening = readOpeningVerb(bullet.text);
    if (!opening) continue;
    const group = groups.get(opening.verb);
    if (group) group.push({ bullet, opening });
    else groups.set(opening.verb, [{ bullet, opening }]);
  }
  return [...groups.values()]
    .filter((group) => group.length >= 3)
    .sort((a, b) => b.length - a.length);
}

const VAGUE_FILLER_WORDS: readonly string[] = CONTRACT_VAGUE_FILLER_WORDS;

// Exclude non-achievement numbers like "2025年", "2个模块", "3人小组" unless paired with strong KPI or comparison.
export const METRIC_REGEX = CONTRACT_METRIC_REGEX;

const PUBLIC_SECTOR_EXEMPT_PERSONAL_PATTERNS = [
  /政治面貌[:：\s]*(中共党员|预备党员|共青团员|团员|群众|民主党派)/,
  /籍贯[:：\s]*[\u4e00-\u9fa5]{2,10}/,
];

const ALWAYS_REDUNDANT_PERSONAL_PATTERNS = [
  /婚育状况|已婚|未婚|已育|未育/,
  /民族[:：\s]*(汉族|回族|满族|维吾尔族|藏族)/,
  /身高[:：\s]*\d{3}|体重[:：\s]*\d{2,3}/,
  /身份证[号号码]/,
  /期望薪资[:：\s]*\d/,
];

const PUBLIC_SECTOR_ORG_OR_ROLE_REGEX =
  /(?:党建|党务|选调生?|公务员|考公|省考|国考|事业编|事业单位|国企|央企|国有企业|国资|党委|党支部|支部书记|街道办?|社区居委|乡镇|机关|政务|纪检|纪委|组织部|宣传部|公立医院|三甲医院|三级甲等|人民医院|中医院|附属医院|卫生院|公办教师|公办学校|公立学校|公立中学|公立小学|在编教师|高校辅导员|体制内)/i;

const PUBLIC_SECTOR_JD_PARTY_REGEX = /(?:中共党员|党员|预备党员)/;

const CLICHE_SELF_EVAL_PATTERNS = [
  '性格开朗',
  '吃苦耐劳',
  '抗压能力强',
  '具有良好的团队精神',
  '学习能力强',
  '为人诚恳',
  '积极向上',
  '认真负责',
];

const STOPWORDS = new Set([
  '岗位职责',
  '任职要求',
  '岗位要求',
  '优先',
  '以上',
  '熟悉',
  '精通',
  '具备',
  '良好',
  '能力',
  '经验',
  '相关',
  '负责',
  '参与',
  '工作',
  '完成',
  '以及',
  '或者',
  '进行',
  '能够',
  '具有',
  '团队',
  '开发',
  '研发',
  '建设',
  '设计',
  '支持',
  '推进',
  '推动',
  '方案',
  '系统',
  '平台',
  '业务',
  '产品',
  '技术',
  '使用',
  '理解',
  '掌握',
  '至少',
  '一门',
  '以上学历',
  'and',
  'the',
  'with',
  'for',
  'from',
  'that',
  'this',
  'have',
  'years',
  'experience',
  'work',
  'team',
]);

const EXPANDED_C_LANGUAGE_PROSE_REGEX =
  /(?<![A-Za-z0-9.#+-])(?<!维生素\s*|法考\s*|安全员\s*)C(?![A-Za-z0-9+#.-]|\s*(?:端|轮|证|照|类份额|反应蛋白))(?=\s*(?:语言|编程|开发|程序|代码|固件|驱动|指针|内存|标准库|编写))/u;

function matchesKeywordWithSynonyms(
  corpus: string,
  keyword: string,
  roleCategory?: RoleCategory,
  sourceType?: string
): boolean {
  if (
    matchesTechTerm(corpus, keyword, {
      roleCategory,
      sourceType,
      allowSynonyms: true,
    })
  ) {
    return true;
  }
  return keyword.trim() === 'C' && EXPANDED_C_LANGUAGE_PROSE_REGEX.test(corpus);
}

function matchKeywordWithDetail(
  corpus: string,
  keyword: string,
  options: { roleCategory?: RoleCategory; sourceType?: string; uiLocale?: 'zh-CN' | 'en-US' }
) {
  const detail = matchTechTermWithDetail(corpus, keyword, options);
  if (detail.matched) return detail;
  if (keyword.trim() === 'C' && EXPANDED_C_LANGUAGE_PROSE_REGEX.test(corpus)) {
    return {
      matched: true,
      matchKind: 'exact' as const,
      matchedVariant: 'C',
    };
  }
  return detail;
}

const NON_HELD_CREDENTIAL_ENTITY_REGEX =
  /(?:证书|资格|执业|规培|规范化培训|培训|职称|执照|考取|持证|认证|合格证|结业证|\b(?:CPA|CFA|PMP|FRM|ACCA|CKA|AWS|CISSP|JLPT|IELTS|TOEFL|CET|TEM|CATTI|GCP)\b|会计师|审计师|税务师|精算师|医师|护师|药师|技师|建造师|建筑师|结构师|消防工程师|律师|教师|导游|安全员|焊工|电工|驾照)/i;

const NON_HELD_CREDENTIAL_BRACKET_INNER_REGEX =
  /(?:在培|规培中|备考(?:中)?|报考中|尚在报考|申请中|考试中|认定中|审核中|待取得|待考取|预计\s*\d{0,4}\s*年?(?:\d{1,2}月?)?[^）)\]】］]{0,12}(?:取得|获得|拿到|考取|通过|获证|拿证|颁证|发证|完成)|尚?未(?:取得|获得|持有|通过|拿到|考取|注册)|已过期|已失效|\b(?:pending|in\s+progress|candidate|expired|not\s+(?:yet\s+)?(?:certified|licensed|obtained))\b)/i;

const NON_HELD_CREDENTIAL_SUFFIX_REGEX =
  /(?:在培|规培中|备考(?:中)?|报考中|尚在报考|申请中|考试中|认定中|审核中|待取得|待考取|尚?未(?:取得|获得|持有|通过|拿到|考取|注册)|已过期|已失效|预计\s*\d{2,4}\s*年?(?:\d{1,2}月?)?\s*(?:取得|获得|拿到|考取|通过|获证|拿证|颁证|发证)|\b(?:pending|in\s+progress|expired|candidate)\b)\s*[）)\]】］]?$/i;

const NON_HELD_CREDENTIAL_STANDALONE_STATUS_REGEX =
  /^(?:目前|现|正|正在|尚|仍)?(?:在培|规培中|备考(?:中)?|报考中|尚在报考|申请中|考试中|认定中|审核中|待取得|待考取|尚?未(?:取得|获得|持有|通过|拿到|考取|注册)|已过期|已失效|预计\s*\d{2,4}\s*年?(?:\d{1,2}月?)?\s*(?:取得|获得|拿到|考取|通过|获证|拿证|颁证|发证)|\b(?:pending|in\s+progress|expired|candidate|not\s+(?:yet\s+)?(?:certified|licensed|obtained))\b)\s*$/i;

const AFFIRMATIVE_HELD_CREDENTIAL_REGEX =
  /(?:已通过|已取得|已获得|已持有|持有|持证|通过了|拿到|取得.*证|\b(?:certified|licensed|obtained|passed|holder)\b)/i;

const NON_HELD_CREDENTIAL_TAIL_REGEX =
  /(?:尚?未(?:取得|获得|持有|通过|拿到|考取|注册)|(?:拟|准备|计划|正在|预计)\s*(?:\d{2,4}\s*年?(?:\d{1,2}月?)?\s*)?(?:报考|考取|考|申请|参加|取得|获得|拿到|通过|获证|拿证)|备考(?:中)?|报考中|尚在报考|在培|规培中|认定中|待取得|待考取|(?:^|[\s:：(（]|本人|目前|尚|现|仍)(?:无(?=\s*(?:相关)?(?:证书|资格|执业|执照|职称|认证|规培|CPA|CFA|PMP|FRM|ACCA|CKA|注册|一级|二级|四级|六级|雅思|托福|日语|驾照))|非(?!全日制|线性|结构化|关系型|对称|接触|侵入|标))|\b(?:not\s+(?:yet\s+)?(?:certified|licensed|obtained)|preparing\s+for|studying\s+for|no\s+(?:valid\s+|active\s+)?(?:license|licensure|certif\w*|qualification|cpa|cfa|pmp|frm|acca))\b).*$/i;

function splitClausesRespectingBrackets(text: string): string[] {
  const clauses: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(' || ch === '（' || ch === '[' || ch === '【' || ch === '［') {
      depth += 1;
      continue;
    }
    if (ch === ')' || ch === '）' || ch === ']' || ch === '】' || ch === '］') {
      depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth === 0 && /[，,；;。！？!\n但]/.test(ch)) {
      const piece = text.slice(start, i).trim();
      if (piece) clauses.push(piece);
      start = i + 1;
    }
  }
  const tail = text.slice(start).trim();
  if (tail) clauses.push(tail);
  return clauses;
}

function stripNonHeldCredentialClauses(text: string, isCertificationField = false): string {
  const raw = (text || '').trim();
  if (!raw) return '';
  const rawClauses = splitClausesRespectingBrackets(raw);
  const mergedClauses: string[] = [];

  for (const clause of rawClauses) {
    if (
      mergedClauses.length > 0 &&
      NON_HELD_CREDENTIAL_STANDALONE_STATUS_REGEX.test(clause) &&
      !AFFIRMATIVE_HELD_CREDENTIAL_REGEX.test(mergedClauses[mergedClauses.length - 1])
    ) {
      mergedClauses[mergedClauses.length - 1] = `${mergedClauses[mergedClauses.length - 1]}，${clause}`;
    } else {
      mergedClauses.push(clause);
    }
  }

  const kept: string[] = [];
  for (const clause of mergedClauses) {
    const hasBracketNonHeld =
      (isCertificationField || NON_HELD_CREDENTIAL_ENTITY_REGEX.test(clause)) &&
      /[（(\[【［]([^）)\]】］]+)[）)\]】］]/g.test(clause) &&
      Array.from(clause.matchAll(/[（(\[【［]([^）)\]】］]+)[）)\]】］]/g)).some((m) =>
        NON_HELD_CREDENTIAL_BRACKET_INNER_REGEX.test(m[1])
      );
    if (hasBracketNonHeld) {
      continue;
    }
    if (NON_HELD_CREDENTIAL_SUFFIX_REGEX.test(clause)) {
      continue;
    }
    const stripped = clause.replace(NON_HELD_CREDENTIAL_TAIL_REGEX, '').trim();
    if (stripped) {
      kept.push(stripped);
    }
  }

  return kept.join('，');
}

export function extractJdKeywords(jdText: string, roleCategory?: RoleCategory): string[] {
  return extractTechTermsFromText(jdText, {
    roleCategory,
    maxTerms: 20,
    extraStopwords: STOPWORDS,
  });
}

export function buildEvidenceCorporaFromResume(doc: ResumeDocument): {
  fullCorpus: string;
  experienceCorpus: string;
  experienceTechStackCorpus: string;
  skillsSummaryCorpus: string;
  skillListCorpus: string;
  summaryProseCorpus: string;
} {
  const experienceProseParts = [
    ...doc.experience.flatMap((e) => [
      e.company,
      e.role,
      e.department,
      ...e.bullets.map((b) => stripNonHeldCredentialClauses(b.text)),
    ]),
    ...doc.projects.flatMap((p) => [
      p.name,
      p.role,
      stripNonHeldCredentialClauses(p.summary),
      ...p.bullets.map((b) => stripNonHeldCredentialClauses(b.text)),
    ]),
  ].filter(Boolean);

  const experienceTechStackParts = [
    ...doc.experience.flatMap((e) => e.techStack),
    ...doc.projects.flatMap((p) => p.techStack),
  ]
    .map((item) => stripNonHeldCredentialClauses(item))
    .filter(Boolean);

  const skillListParts = [
    ...doc.skills.flatMap((s) => [s.category, ...s.items.map((item) => stripNonHeldCredentialClauses(item, true))]),
    ...doc.certifications.map((cert) => stripNonHeldCredentialClauses(cert, true)),
  ].filter(Boolean);

  const summaryProseParts = [
    doc.basics.fullName,
    stripNonHeldCredentialClauses(doc.basics.headline),
    stripNonHeldCredentialClauses(doc.basics.summary),
    ...doc.education.flatMap((ed) => [
      ed.school,
      ed.degree,
      ed.major,
      stripNonHeldCredentialClauses(ed.honors),
    ]),
    ...(doc.customSections || []).flatMap((cs) => [
      cs.title,
      ...cs.items.map((item) => stripNonHeldCredentialClauses(item)),
    ]),
  ].filter(Boolean);

  const experienceCorpus = [...experienceProseParts, ...experienceTechStackParts].join(' \n ');
  const experienceTechStackCorpus = experienceTechStackParts.join(' \n ');
  const skillListCorpus = skillListParts.join(' \n ');
  const summaryProseCorpus = summaryProseParts.join(' \n ');
  const skillsSummaryCorpus = [...summaryProseParts, ...skillListParts].join(' \n ');
  return {
    fullCorpus: `${experienceCorpus} \n ${skillsSummaryCorpus}`,
    experienceCorpus,
    experienceTechStackCorpus,
    skillsSummaryCorpus,
    skillListCorpus,
    summaryProseCorpus,
  };
}

export function buildCorpusFromResume(doc: ResumeDocument): string {
  return buildEvidenceCorporaFromResume(doc).fullCorpus;
}

export type CoachingOwnershipLevel = 'lead' | 'execute' | 'collaborate' | 'auto';

const ZH_COACHING_COLLAB_LEAD_RE = /^(?:协助|参与|配合|协同|支持)/;
const ZH_COACHING_ACTION_LEAD_RE =
  /^(?:主导|牵头|统筹|带领|负责|独立|承担|完成|推进|开展|执行|组织|起草|编写|排版|整理|调研|分析|设计|开发|优化|重构|构建|搭建|测试|排查|核算|审计|诊疗|护理|讲授|交付|落地|推动|维护|运营)/;
const EN_COACHING_COLLAB_LEAD_RE =
  /^(?:assisted|participated|collaborated|contributed|supported|helped)\b/i;
const EN_COACHING_ACTION_LEAD_RE =
  /^(?:spearheaded|led|drove|owned|directed|built|designed|developed|engineered|implemented|executed|delivered|completed|coordinated|organized|drafted|edited|analyzed|optimized|refactored|maintained|audited|taught)\b/i;

function applyZhCoachingOwnership(
  phrase: string,
  ownershipLevel: CoachingOwnershipLevel | undefined,
  defaultVerb: '主导' | '推进' = '主导'
): string {
  const clean = phrase.trim();
  if (!clean) return clean;
  if (ownershipLevel === 'collaborate') {
    if (ZH_COACHING_COLLAB_LEAD_RE.test(clean)) return clean;
    return `参与${clean.replace(/^(?:主导|牵头|统筹)/, '')}`;
  }
  if (ownershipLevel === 'execute') {
    if (ZH_COACHING_COLLAB_LEAD_RE.test(clean) || ZH_COACHING_ACTION_LEAD_RE.test(clean)) {
      return clean;
    }
    return `推进${clean}`;
  }
  if (ownershipLevel === 'auto') {
    if (ZH_COACHING_COLLAB_LEAD_RE.test(clean) || ZH_COACHING_ACTION_LEAD_RE.test(clean)) {
      return clean;
    }
    return `推进${clean}`;
  }
  if (ownershipLevel === 'lead') {
    return `主导${clean.replace(/^主导/, '')}`;
  }
  // Backward-compatible default: preserve explicit collaborative/action verbs already written by the user
  // so interns/club members writing "协助.../参与.../完成..." are never escalated to "主导...".
  if (ZH_COACHING_COLLAB_LEAD_RE.test(clean) || ZH_COACHING_ACTION_LEAD_RE.test(clean)) {
    return clean;
  }
  return `${defaultVerb}${clean.replace(new RegExp(`^${defaultVerb}`), '')}`;
}

function applyEnCoachingOwnership(
  phrase: string,
  ownershipLevel: CoachingOwnershipLevel | undefined,
  mode: 'xyz' | 'star'
): string {
  const clean = phrase.trim();
  if (!clean) return clean;
  if (mode === 'star') {
    if (ownershipLevel === 'collaborate') {
      return EN_COACHING_COLLAB_LEAD_RE.test(clean)
        ? `through ${clean}`
        : `by contributing to ${clean}`;
    }
    if (ownershipLevel === 'execute' || ownershipLevel === 'auto') {
      return EN_COACHING_COLLAB_LEAD_RE.test(clean) || EN_COACHING_ACTION_LEAD_RE.test(clean)
        ? `through ${clean}`
        : `by executing ${clean}`;
    }
    if (ownershipLevel === 'lead') {
      return `by leading ${clean}`;
    }
    return EN_COACHING_COLLAB_LEAD_RE.test(clean) ? `through ${clean}` : `by leading ${clean}`;
  }
  if (ownershipLevel === 'collaborate') {
    return EN_COACHING_COLLAB_LEAD_RE.test(clean) ? clean : `Contributed to ${clean}`;
  }
  if (ownershipLevel === 'execute' || ownershipLevel === 'auto') {
    return EN_COACHING_COLLAB_LEAD_RE.test(clean) || EN_COACHING_ACTION_LEAD_RE.test(clean)
      ? clean
      : `Delivered ${clean}`;
  }
  if (ownershipLevel === 'lead') {
    return `Spearheaded ${clean}`;
  }
  return EN_COACHING_COLLAB_LEAD_RE.test(clean) || EN_COACHING_ACTION_LEAD_RE.test(clean)
    ? clean
    : `Spearheaded ${clean}`;
}

export function composeCoachingDraft(
  framework: MethodologyFramework,
  inputs: Record<string, string>,
  locale: 'zh-CN' | 'en-US' | 'bilingual' = 'zh-CN',
  ownershipLevel?: CoachingOwnershipLevel
): string {
  const effectiveOwnership =
    ownershipLevel ??
    ((inputs.ownership as CoachingOwnershipLevel | undefined) || undefined);

  if (locale === 'en-US') {
    if (framework === 'XYZ') {
      const x = (inputs.x || '').trim() || '[Core objective]';
      const y = (inputs.y || '').trim() || '[Concrete approach]';
      const z = (inputs.z || '').trim() || '[Measurable metric, e.g. -40% latency]';
      return `${applyEnCoachingOwnership(x, effectiveOwnership, 'xyz')} by implementing ${y}, achieving ${z}.`;
    }
    if (framework === 'STAR') {
      const st = (inputs.st || '').trim() || '[Business bottleneck]';
      const a = (inputs.a || '').trim() || '[Key actions]';
      const r = (inputs.r || '').trim() || '[Quantified outcome]';
      return `Addressed ${st} ${applyEnCoachingOwnership(a, effectiveOwnership, 'star')}, delivering ${r}.`;
    }
    if (framework === 'CAR') {
      const c = (inputs.c || '').trim() || '[Core constraint]';
      const a = (inputs.a || '').trim() || '[Targeted action]';
      const r = (inputs.r || '').trim() || '[Verifiable gain]';
      return `Overcame ${c} through ${a}, resulting in ${r}.`;
    }
    const role = (inputs.role || '').trim() || '[Target role]';
    const keywords = (inputs.keywords || '').trim() || '[Core stack]';
    const proof = (inputs.proof || '').trim() || '[Production impact]';
    return `Applied ${keywords} for ${role} initiatives, delivering ${proof}.`;
  }
  if (framework === 'XYZ') {
    const x = (inputs.x || '').trim() || '[核心交付目标]';
    const y = (inputs.y || '').trim() || '[关键方案与执行手段]';
    const z = (inputs.z || '').trim() || '[待补充量化指标: 如耗时降低 X% / 转化提升 Y%]';
    const ownedX = applyZhCoachingOwnership(x, effectiveOwnership, '主导');
    return `${ownedX}，通过${y.replace(/^通过/, '')}，实现${z.replace(/^实现/, '')}。`;
  }
  if (framework === 'STAR') {
    const st = (inputs.st || '').trim() || '[业务痛点与目标]';
    const a = (inputs.a || '').trim() || '[个人核心执行动作]';
    const r = (inputs.r || '').trim() || '[待补充量化结果: 如效率提升 X%]';
    const ownedA = applyZhCoachingOwnership(a, effectiveOwnership, '主导');
    return `针对${st.replace(/^针对/, '')}，${ownedA}，最终${r}。`;
  }
  if (framework === 'CAR') {
    const c = (inputs.c || '').trim() || '[核心瓶颈或挑战]';
    const a = (inputs.a || '').trim() || '[根因分析与改进动作]';
    const r = (inputs.r || '').trim() || '[待补充稳定性/质量收益指标]';
    return `面对${c.replace(/^面对/, '')}，实施${a.replace(/^实施/, '')}，达成${r}。`;
  }
  const role = (inputs.role || '').trim() || '[目标岗位]';
  const keywords = (inputs.keywords || '').trim() || '[核心硬技能关键词]';
  const proof = (inputs.proof || '').trim() || '[核心落地场景与业务成果]';
  return `面向${role}方向，深入应用 ${keywords}，${proof}。`;
}

const STAGE_SHORT_LABEL_EN: Record<CareerStage, string> = {
  'campus-intern': 'Internship',
  'campus-grad': 'Campus Grad',
  'employed-passive': 'Open to Offers',
  'employed-active': 'Active Job Search',
  'unemployed-immediate': 'Immediately Available',
  'career-gap': 'Career Returner',
  'career-switch': 'Career Pivot',
  'management-upgrade': 'Leadership / Exec',
};

const ROLE_LABEL_EN: Record<RoleCategory, string> = {
  backend: 'Backend & Infrastructure',
  frontend: 'Frontend & Full-Stack',
  'ai-algorithm': 'AI / ML & Data Science',
  product: 'Product Management',
  design: 'UI / UX & Design',
  operations: 'Growth, Ops & Marketing',
  management: 'Engineering & Business Leadership',
  'general-function': 'Finance, Consulting & Ops',
  'general-business': 'General Professional & Cross-Industry',
};

const ROLE_KPI_HINT_EN: Record<RoleCategory, string> = {
  backend: 'e.g. QPS +X%, P99 latency cut from A ms to B ms, 99.99% SLA, or X% infra cost savings',
  frontend: 'e.g. LCP reduced from A s to B s, INP under X ms, bundle size -X%, or delivery cycle -Y%',
  'ai-algorithm': 'e.g. Recall@K / AUC +X pt, hallucination rate down to Y%, TTFT -Z%, or VRAM -W%',
  product: 'e.g. ARR grown to $XM, paid conversion +X%, D7 retention +Y pp, or NDR at Z%',
  design: 'e.g. task completion +X%, interaction steps reduced by Y, or Z% design-system reuse',
  operations: 'e.g. GMV at $XM, ROI lifted to Y, CAC reduced by Z%, or repeat purchase +W%',
  management: 'e.g. led X-person cross-functional org, owned $YM P&L, or improved throughput by Z%',
  'general-function': 'e.g. approval cycle shortened by X days, procurement cost -Y%, or zero audit findings',
  'general-business': 'e.g. served X+ clients/patients/learners, shortened cycle by Y%, or Z% pass/compliance rate',
};

const ROLE_STRONG_VERBS_EN: Record<RoleCategory, string[]> = {
  backend: ['architected', 'decoupled', 'scaled', 'optimized', 'engineered'],
  frontend: ['engineered', 'refactored', 'streamlined', 'accelerated', 'shipped'],
  'ai-algorithm': ['fine-tuned', 'distilled', 'benchmarked', 'optimized', 'aligned'],
  product: ['spearheaded', 'launched', 'validated', 'drove', 'defined'],
  design: ['redesigned', 'standardized', 'prototyped', 'validated', 'unified'],
  operations: ['orchestrated', 'scaled', 'expanded', 'accelerated', 'boosted'],
  management: ['spearheaded', 'directed', 'restructured', 'scaled', 'drove'],
  'general-function': ['established', 'streamlined', 'audited', 'reduced', 'delivered'],
  'general-business': ['delivered', 'standardized', 'streamlined', 'coordinated', 'improved'],
};

const EN_PRESENT_TO_PAST_MAP: Record<string, string> = {
  build: 'Built',
  builds: 'Built',
  manage: 'Managed',
  manages: 'Managed',
  lead: 'Led',
  leads: 'Led',
  design: 'Designed',
  designs: 'Designed',
  develop: 'Developed',
  develops: 'Developed',
  architect: 'Architected',
  architects: 'Architected',
  implement: 'Implemented',
  implements: 'Implemented',
  optimize: 'Optimized',
  optimizes: 'Optimized',
  optimise: 'Optimised',
  optimises: 'Optimised',
  create: 'Created',
  creates: 'Created',
  drive: 'Drove',
  drives: 'Drove',
  deliver: 'Delivered',
  delivers: 'Delivered',
  launch: 'Launched',
  launches: 'Launched',
  deploy: 'Deployed',
  deploys: 'Deployed',
  migrate: 'Migrated',
  migrates: 'Migrated',
  refactor: 'Refactored',
  refactors: 'Refactored',
  scale: 'Scaled',
  scales: 'Scaled',
  maintain: 'Maintained',
  maintains: 'Maintained',
  coordinate: 'Coordinated',
  coordinates: 'Coordinated',
  spearhead: 'Spearheaded',
  spearheads: 'Spearheaded',
  engineer: 'Engineered',
  engineers: 'Engineered',
  establish: 'Established',
  establishes: 'Established',
  streamline: 'Streamlined',
  streamlines: 'Streamlined',
  automate: 'Automated',
  automates: 'Automated',
  reduce: 'Reduced',
  reduces: 'Reduced',
  improve: 'Improved',
  improves: 'Improved',
  increase: 'Increased',
  increases: 'Increased',
  analyze: 'Analyzed',
  analyzes: 'Analyzed',
  resolve: 'Resolved',
  resolves: 'Resolved',
  overhaul: 'Overhauled',
  overhauls: 'Overhauled',
  run: 'Ran',
  runs: 'Ran',
  write: 'Wrote',
  writes: 'Wrote',
};

const EN_NOUN_PHRASE_OPENING_REGEX =
  /^(?:lead\s+(?:times?|engineers?|developers?|architects?|designers?|analysts?|researchers?|scientists?|managers?|roles?|positions?|authors?|generation)|design\s+(?:systems?|tokens?|patterns?|specs?|specifications?|docs?|documents?|reviews?|language)|build\s+(?:pipelines?|times?|tools?|tooling|caches?|artifacts?|scripts?|systems?|duration|speed)|run\s+(?:times?|books?|rates?))\b/i;

const EN_COMPOUND_SUBJECT_PAST_VERB_REGEX =
  /^[A-Za-z]+\s+[A-Za-z-]+\s+(?:dropped|fell|rose|grew|increased|decreased|reduced|improved|reached|achieved|exceeded|surpassed|doubled|tripled|halved|was|were)\b/i;

function detectPresentTenseLeadInPastBullet(text: string): { presentVerb: string; suggestedPast: string } | null {
  const cleaned = text
    .trim()
    .replace(/^(?:successfully|effectively|actively|independently|solely)\s+/i, '');
  if (
    EN_NOUN_PHRASE_OPENING_REGEX.test(cleaned) ||
    EN_COMPOUND_SUBJECT_PAST_VERB_REGEX.test(cleaned)
  ) {
    return null;
  }
  const firstToken = cleaned.match(/^([A-Za-z]+)\b/)?.[1];
  if (!firstToken || firstToken.length < 3) return null;
  // Ignore all-uppercase technical acronyms such as API, LED, SQL, AWS
  if (firstToken === firstToken.toUpperCase()) return null;
  const lowerFirst = firstToken.toLowerCase();
  const past = Object.hasOwn(EN_PRESENT_TO_PAST_MAP, lowerFirst)
    ? EN_PRESENT_TO_PAST_MAP[lowerFirst]
    : undefined;
  if (!past) return null;
  return { presentVerb: firstToken, suggestedPast: past };
}

export interface AuditResumeOptions {
  uiLocale?: 'zh-CN' | 'en-US';
}

/**
 * Pure deterministic 6-dimension audit engine, differentiated by CareerStage x RoleCategory.
 * Guaranteed 100% reproducible output for identical ResumeDocument inputs.
 */
export function auditResumeDocument(
  rawDoc: ResumeDocument,
  options?: AuditResumeOptions
): ResumeAuditReport {
  const isEnUi = options?.uiLocale === 'en-US';
  const doc = normalizeResumeDocument(resolveLocalizedResumeView(rawDoc));
  const profile = doc.targetProfile || DEFAULT_TARGET_PROFILE;
  const stageProfile = getCareerStageProfile(profile.careerStage);
  const roleProfile = getRoleCategoryProfile(profile.roleCategory);
  const columnPolicy = getContractColumnLengthPolicy(doc.layout.templateId);

  const stageDisplayLabel = isEnUi
    ? stageProfile.shortLabelEn || STAGE_SHORT_LABEL_EN[profile.careerStage]
    : stageProfile.shortLabel;
  const roleDisplayLabel = isEnUi
    ? roleProfile.labelEn || ROLE_LABEL_EN[profile.roleCategory]
    : roleProfile.label;
  const roleKpiHint = isEnUi
    ? roleProfile.kpiPlaceholderHintEn || ROLE_KPI_HINT_EN[profile.roleCategory]
    : roleProfile.kpiPlaceholderHint;
  const roleStrongVerbsSample = isEnUi
    ? roleProfile.extraStrongVerbsEn || ROLE_STRONG_VERBS_EN[profile.roleCategory]
    : roleProfile.extraStrongVerbs;

  const combinedStrongVerbs = Array.from(
    new Set([...STRONG_ACTION_VERBS, ...roleProfile.extraStrongVerbs])
  );
  // Adjust quantification threshold by careerStage + roleCategory + roleLevel + strategyFocus
  const levelQuantDelta =
    profile.roleLevel === 'director-exec' || profile.roleLevel === 'staff-lead'
      ? 0.06
      : profile.roleLevel === 'intern' || profile.roleLevel === 'junior'
        ? -0.06
        : 0;
  const focusQuantDelta = profile.strategyFocus.includes('quantify-impact') ? 0.05 : 0;
  const effectiveQuantTarget = Math.max(
    0.4,
    Math.min(
      0.78,
      stageProfile.quantificationTargetRatio +
        roleProfile.quantificationTargetAdjust +
        levelQuantDelta +
        focusQuantDelta
    )
  );
  // Stage methodology takes precedence for strong narrative stages (campus / career-switch / management / gap)
  const stageHasStrongMethod =
    profile.careerStage === 'campus-intern' ||
    profile.careerStage === 'campus-grad' ||
    profile.careerStage === 'career-switch' ||
    profile.careerStage === 'management-upgrade' ||
    profile.careerStage === 'career-gap';
  const recommendedMethodology: 'XYZ' | 'STAR' | 'CAR' =
    profile.preferredMethodology !== 'auto'
      ? profile.preferredMethodology
      : stageHasStrongMethod
        ? stageProfile.defaultMethodology
        : roleProfile.defaultMethodology;

  const nowIdx = new Date().getFullYear() * 12 + (new Date().getMonth() + 1);
  const endedExperienceIds = new Set(
    doc.experience
      .filter((exp) => {
        if (!exp.endDate || PRESENT_END_DATE_REGEX.test(exp.endDate.trim())) return false;
        const endIdx = parseDateToMonthIndex(exp.endDate);
        return endIdx !== null && endIdx < nowIdx;
      })
      .map((exp) => exp.id)
  );

  const bulletDiagnostics: BulletDiagnosticItem[] = [];
  const presentTenseHits: Array<{
    expId: string;
    bulletId: string;
    company: string;
    presentVerb: string;
    suggestedPast: string;
  }> = [];

  const allBullets: Array<{
    id: string;
    parentId: string;
    section: 'experience' | 'projects';
    parentTitle: string;
    text: string;
  }> = [
    ...doc.experience.flatMap((exp) =>
      exp.bullets.map((b) => ({
        id: b.id,
        parentId: exp.id,
        section: 'experience' as const,
        parentTitle: `${exp.company} · ${exp.role}`,
        text: b.text,
      }))
    ),
    ...doc.projects.flatMap((proj) =>
      proj.bullets.map((b) => ({
        id: b.id,
        parentId: proj.id,
        section: 'projects' as const,
        parentTitle: proj.name,
        text: b.text,
      }))
    ),
  ];

  for (const item of allBullets) {
    const trimmed = item.text.trim();
    const lowerTrimmed = trimmed.toLowerCase();
    // Match weak verbs strictly at sentence start (allowing optional context/adverb prefix like "在日常项目开发过程中主要")
    const openingLead = stripBulletOpeningContextPrefix(lowerTrimmed);
    const hasMetric = METRIC_REGEX.test(trimmed);
    const weakVerbMatched = WEAK_OPENING_PATTERNS.find((w) => {
      const lw = w.toLowerCase();
      return lowerTrimmed.startsWith(lw) || openingLead.startsWith(lw);
    });
    const startsWithWeakVerb = Boolean(weakVerbMatched);
    const hasActionVerb = combinedStrongVerbs.some((v) => {
      const lv = v.toLowerCase();
      if (BANNED_AI_BUZZWORDS.includes(lv as (typeof BANNED_AI_BUZZWORDS)[number])) return false;
      if (/^[a-z]/.test(lv)) {
        return new RegExp(`\\b${lv.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(lowerTrimmed);
      }
      return lowerTrimmed.includes(lv);
    });
    const vagueMatched = VAGUE_FILLER_WORDS.filter((w) => trimmed.includes(w));

    let lengthStatus: BulletDiagnosticItem['lengthStatus'] = 'optimal';
    const isZhBullet = isPredominantlyChinese(trimmed) || (doc.locale === 'zh-CN' && !isMostlyEnglishBullet(trimmed));
    const isEnglishBullet = !isZhBullet && (isMostlyEnglishBullet(trimmed) || doc.locale === 'en-US');
    if (isEnglishBullet) {
      const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
      lengthStatus =
        wordCount < columnPolicy.auditOptimalMinEnWords
          ? 'too-short'
          : wordCount > columnPolicy.auditOptimalMaxEnWords
            ? 'too-long'
            : 'optimal';
    } else {
      const charLen = trimmed.length;
      lengthStatus =
        charLen < columnPolicy.auditOptimalMinZhChars
          ? 'too-short'
          : charLen > columnPolicy.auditOptimalMaxZhChars
            ? 'too-long'
            : 'optimal';
    }

    const issues: string[] = [];
    let bulletScore = 100;

    if (startsWithWeakVerb) {
      bulletScore -= 24;
      issues.push(
        isEnUi
          ? `Opens with passive phrasing "${weakVerbMatched}"; replace with concrete execution verbs (refactored, built, optimized, streamlined) without inflating non-leadership scope.`
          : `以被动弱动词「${weakVerbMatched}」起笔，建议替换为具体专业执行动词（重构、构建、优化、拆解、推进等）；原句无带队证据时严禁升级为「主导/统筹」`
      );
    } else if (!hasActionVerb) {
      bulletScore -= 12;
      issues.push(
        isEnUi
          ? `Missing a crisp action verb (common for ${roleDisplayLabel}: ${roleStrongVerbsSample.slice(0, 4).join(', ')})`
          : `缺少高力度行动动词（${roleProfile.label}常用：${roleProfile.extraStrongVerbs.slice(0, 4).join('、')}）`
      );
    }

    if (!hasMetric) {
      bulletScore -= profile.roleCategory === 'design' ? 18 : 28;
      issues.push(
        isEnUi
          ? `Missing verifiable outcome metrics (${roleKpiHint})`
          : `缺少可验证成果指标（${roleProfile.kpiPlaceholderHint}）`
      );
    }

    if (vagueMatched.length > 0) {
      bulletScore -= 12;
      issues.push(
        isEnUi
          ? `Contains vague qualifiers (${vagueMatched.join(', ')}); replace with exact baseline figures.`
          : `含主观模糊词（${vagueMatched.join('、')}），建议替换为精确数据基线`
      );
    }

    if (lengthStatus === 'too-short') {
      bulletScore -= 15;
      issues.push(
        isEnUi
          ? 'Low information density; include both your concrete approach (Action) and measurable result (Result).'
          : '信息密度偏低，未完整交代「手段（Y/Action）+ 结果（Z/Result）」'
      );
    } else if (lengthStatus === 'too-long') {
      bulletScore -= 10;
      issues.push(
        isEnUi
          ? 'Overly dense single bullet creates a wall of text; split into two focused bullets.'
          : '单条偏长易形成阅读视觉墙，建议拆分为两条独立要点'
      );
    }

    if (item.section === 'experience' && endedExperienceIds.has(item.parentId) && isEnglishBullet) {
      const tenseMismatch = detectPresentTenseLeadInPastBullet(trimmed);
      if (tenseMismatch) {
        presentTenseHits.push({
          expId: item.parentId,
          bulletId: item.id,
          company: item.parentTitle,
          presentVerb: tenseMismatch.presentVerb,
          suggestedPast: tenseMismatch.suggestedPast,
        });
        issues.push(
          isEnUi
            ? `Past role opens with present-tense verb "${tenseMismatch.presentVerb}"; switch to past tense "${tenseMismatch.suggestedPast}" for chronology consistency.`
            : `已离职历史经历使用了现在时起笔词「${tenseMismatch.presentVerb}」，建议统一改为过去式「${tenseMismatch.suggestedPast}」`
        );
      }
    }

    const suggestion =
      issues.length === 0
        ? isEnUi
          ? `Well-structured bullet aligned with ${recommendedMethodology} standards for ${roleDisplayLabel}.`
          : `结构扎实，符合${roleProfile.label}的 ${recommendedMethodology} 表达规范。`
        : isEnUi
          ? `Apply the ${recommendedMethodology} framework: lead with a strong verb and add concrete metrics (${roleKpiHint}).`
          : `建议改用 ${recommendedMethodology} 法则：替换弱动词并补充「${roleProfile.kpiPlaceholderHint}」。`;

    bulletDiagnostics.push({
      bulletId: item.id,
      section: item.section,
      parentTitle: item.parentTitle,
      text: trimmed,
      score: Math.max(20, bulletScore),
      hasMetric,
      startsWithWeakVerb,
      weakVerbMatched,
      hasActionVerb,
      lengthStatus,
      issues,
      suggestion,
    });
  }

  // 1. ATS & Old-Resume Structural Integrity Score
  let atsScore = 100;
  const checklist: ResumeAuditReport['actionableChecklist'] = [];

  if (!doc.basics.fullName || !doc.basics.email || !doc.basics.phone) {
    atsScore -= 30;
    checklist.push({
      id: 'ats-contact',
      severity: 'high',
      module: isEnUi ? 'Basics & Contact' : '基础信息',
      message: isEnUi
        ? 'Missing full name, email, or phone number—ATS parsers cannot index a candidate record without contact details.'
        : '姓名、邮箱或电话缺失，ATS 解析器将无法建立候选人主档案',
      fixHint: isEnUi
        ? 'Complete your full name, active email, and phone number under Basics & Summary.'
        : '在「基础信息与总结」模块补全真实姓名、常用邮箱与手机号。',
      targetRef: { section: 'basics' },
    });
  }
  if (doc.basics.summary.length < 35) {
    atsScore -= 12;
    checklist.push({
      id: 'ats-summary',
      severity: 'medium',
      module: isEnUi ? 'Executive Summary' : '个人总结',
      message: isEnUi
        ? 'Executive summary is too brief to establish seniority and domain positioning within a 6-second skim.'
        : '个人优势总结过短，不利于首屏 6 秒建立职级与方向定位',
      fixHint: isEnUi
        ? `Summarize "${stageDisplayLabel} positioning + core strengths + 1–2 quantified milestones" in 2–3 crisp sentences.`
        : `用 2–3 句话概括「${stageProfile.shortLabel}定位 + 核心专长 + 1–2 个量化里程碑」。`,
      targetRef: { section: 'basics' },
    });
  }
  if (doc.experience.length === 0 && doc.projects.length === 0) {
    atsScore -= 35;
    checklist.push({
      id: 'ats-exp-empty',
      severity: 'high',
      module: isEnUi ? 'Core Experience' : '核心经历',
      message: isEnUi
        ? 'Both work experience and project sections are empty.'
        : '工作经历与项目经历均为空',
      fixHint: isEnUi
        ? 'Add at least 1–2 core work, internship, or representative project entries.'
        : '至少添加 1–2 段核心工作/实习或代表性项目经历。',
      targetRef: { section: 'experience' },
    });
  }
  if (doc.skills.length === 0) {
    atsScore -= 12;
    checklist.push({
      id: 'ats-skills-empty',
      severity: 'medium',
      module: isEnUi ? 'Skills Matrix' : '专业技能',
      message: isEnUi
        ? 'Missing structured skill groups lowers ATS hard-skill recall.'
        : '缺少结构化技能分类矩阵，降低 ATS 硬技能检索召回率',
      fixHint: isEnUi
        ? 'Group canonical domain skills cleanly using the skill taxonomy selector.'
        : '使用技能树选择器按领域分组列出标准专业名词。',
      targetRef: { section: 'skills' },
    });
  }
  if (doc.education.length === 0) {
    atsScore -= 10;
    if (profile.careerStage === 'campus-grad' || profile.careerStage === 'campus-intern') {
      checklist.push({
        id: 'campus-edu-missing',
        severity: 'high',
        module: isEnUi ? 'Campus Education' : '校招教育背景',
        message: isEnUi
          ? 'Education section and graduation cohort are missing for a campus/internship profile.'
          : '校招/实习求职状态下缺少教育背景与毕业届别',
        fixHint: isEnUi
          ? 'Add your university, degree, major, dates, and GPA/honors.'
          : '尽快补齐院校、学历、专业、起止年月与 GPA/荣誉。',
        targetRef: { section: 'education' },
      });
    }
  }

  // Role-specific portfolio check (e.g., UI/UX Designer)
  if (roleProfile.requiresPortfolioLink && !doc.basics.website && !doc.basics.github) {
    atsScore -= 10;
    checklist.push({
      id: 'role-portfolio-missing',
      severity: 'high',
      module: isEnUi ? 'Portfolio Link' : '作品集链接',
      message: isEnUi
        ? `${roleDisplayLabel} roles strongly expect a portfolio URL; omitting it hurts initial screening.`
        : `${roleProfile.label}岗位缺少个人作品集链接，初筛通过率会显著受损`,
      fixHint: isEnUi
        ? 'Add a portfolio URL (Figma, Behance, or personal site) under Basics.'
        : '在基础信息补充作品集 URL（如 Figma/Behance/个人站点）。',
      targetRef: { section: 'basics' },
    });
  }

  // Old-resume redundant personal info & cliché self-evaluation check
  const basicsText = `${doc.basics.summary} ${doc.basics.headline}`;
  const notesText = `${doc.unmappedNotes || ''} ${(doc.customSections || []).flatMap((c) => c.items).join(' ')}`;
  const rawAllText = `${basicsText} ${notesText}`;
  const institutionalContextText = [
    doc.targetRole,
    doc.targetJd,
    profile.targetIndustry,
    doc.basics.headline,
    doc.basics.summary,
    ...doc.experience.flatMap((e) => [e.company, e.role, e.department, ...e.bullets.map((b) => b.text)]),
    ...doc.projects.flatMap((p) => [p.name, p.role, p.summary]),
    ...(doc.customSections || []).flatMap((cs) => [cs.title, ...cs.items]),
  ].join(' ');
  const isPublicSectorContext =
    PUBLIC_SECTOR_ORG_OR_ROLE_REGEX.test(institutionalContextText) ||
    PUBLIC_SECTOR_JD_PARTY_REGEX.test(`${doc.targetRole} ${doc.targetJd}`);
  const activeRedundantPatterns = isPublicSectorContext
    ? ALWAYS_REDUNDANT_PERSONAL_PATTERNS
    : [...PUBLIC_SECTOR_EXEMPT_PERSONAL_PATTERNS, ...ALWAYS_REDUNDANT_PERSONAL_PATTERNS];

  if (activeRedundantPatterns.some((rx) => rx.test(rawAllText))) {
    const inBasics = activeRedundantPatterns.some((rx) => rx.test(basicsText));
    atsScore -= 6;
    checklist.push({
      id: 'old-resume-redundant-personal',
      severity: 'medium',
      module: isEnUi ? 'Redundant Personal Info' : '老简历冗余项',
      message: isEnUi
        ? 'Detected low-value personal attributes (marital status, ethnicity, height/weight, ID number, or salary expectation).'
        : isPublicSectorContext
          ? '检测到婚育、身高体重、身份证号或期望薪资等冗余个人属性'
          : '检测到政治面貌、婚育、民族、籍贯或期望薪资等低价值个人信息',
      fixHint: isEnUi
        ? inBasics
          ? 'Remove non-job-related personal attributes from your summary/headline to preserve top-fold space.'
          : 'Located under Education & Extras -> Unmapped Notes; review and delete.'
        : inBasics
          ? '建议从个人优势/头衔中剔除无关个人属性，把黄金篇幅留给核心成果。'
          : '该信息位于「教育·扩展 → 未归类原文备忘」中，建议核对后删除。',
      targetRef: { section: inBasics ? 'basics' : 'education' },
    });
  }
  const matchedCliches = CLICHE_SELF_EVAL_PATTERNS.filter((p) => rawAllText.includes(p));
  if (matchedCliches.length > 0) {
    atsScore -= 5;
    checklist.push({
      id: 'old-resume-cliche',
      severity: 'medium',
      module: isEnUi ? 'Generic Self-Evaluation' : '空洞自我评价',
      message: isEnUi
        ? `Summary contains generic filler clichés (${matchedCliches.slice(0, 3).join(', ')}) without factual proof.`
        : `个人总结含套话（${matchedCliches.slice(0, 3).join('、')}），缺乏事实证据支撑`,
      fixHint: isEnUi
        ? 'Replace generic adjectives with "years of experience + domain specialization + quantified project milestones".'
        : '删除空泛形容词，改为「年限 + 领域 + 代表性量化项目产出」。',
      targetRef: { section: 'basics' },
    });
  }

  // Timeline audit: gaps, reversed dates, overlapping full-time stints, non-chronological ordering, short stints
  const parsedTimeline = doc.experience.map((exp) => ({
    exp,
    startIdx: parseDateToMonthIndex(exp.startDate),
    endIdx: parseDateToMonthIndex(exp.endDate),
  }));

  for (const item of parsedTimeline) {
    if (item.startIdx !== null && item.endIdx !== null && item.startIdx > item.endIdx) {
      atsScore -= 6;
      checklist.push({
        id: `timeline-inverted-${item.exp.id}`,
        severity: 'high',
        module: isEnUi ? 'Timeline Anomaly' : '时间轴异常',
        message: isEnUi
          ? `"${item.exp.company}" has an inverted date range (${item.exp.startDate} > ${item.exp.endDate}).`
          : `「${item.exp.company}」起止时间倒挂（${item.exp.startDate} > ${item.exp.endDate}）`,
        fixHint: isEnUi
          ? 'Fix the start and end dates for this experience entry.'
          : '修正该段经历的开始与结束年月。',
        targetRef: { section: 'experience', itemId: item.exp.id },
      });
    }
  }

  for (const proj of doc.projects) {
    const pStart = parseDateToMonthIndex(proj.startDate);
    const pEnd = parseDateToMonthIndex(proj.endDate);
    if (pStart !== null && pEnd !== null && pStart > pEnd) {
      atsScore -= 6;
      checklist.push({
        id: `timeline-inverted-proj-${proj.id}`,
        severity: 'high',
        module: isEnUi ? 'Timeline Anomaly' : '时间轴异常',
        message: isEnUi
          ? `Project "${proj.name}" has an inverted date range (${proj.startDate} > ${proj.endDate}).`
          : `项目「${proj.name}」起止时间倒挂（${proj.startDate} > ${proj.endDate}）`,
        fixHint: isEnUi
          ? 'Fix the start and end dates for this project entry.'
          : '修正该项目的开始与结束年月。',
        targetRef: { section: 'projects', itemId: proj.id },
      });
    }
  }

  for (const edu of doc.education) {
    const eStart = parseDateToMonthIndex(edu.startDate);
    const eEnd = parseDateToMonthIndex(edu.endDate);
    if (eStart !== null && eEnd !== null && eStart > eEnd) {
      atsScore -= 6;
      checklist.push({
        id: `timeline-inverted-edu-${edu.id}`,
        severity: 'high',
        module: isEnUi ? 'Timeline Anomaly' : '时间轴异常',
        message: isEnUi
          ? `Education "${edu.school}" has an inverted date range (${edu.startDate} > ${edu.endDate}).`
          : `教育经历「${edu.school}」起止时间倒挂（${edu.startDate} > ${edu.endDate}）`,
        fixHint: isEnUi
          ? 'Fix the enrollment and graduation dates.'
          : '修正该段教育经历的入学与毕业年月。',
        targetRef: { section: 'education', itemId: edu.id },
      });
    }
  }

  // Detect clearly overlapping full-time stints (> 1 handover month) without breaking baseline scores
  const fullTimeDatedEntries = parsedTimeline.filter(
    (t) =>
      t.exp.employmentType !== 'internship' &&
      t.exp.employmentType !== 'part-time' &&
      t.exp.employmentType !== 'freelance' &&
      !/(?:实习|兼职|自由职业|\bintern(?:ship)?\b|\bpart[- ]time\b|\bfreelance\b)/i.test(t.exp.role || '') &&
      t.startIdx !== null &&
      t.endIdx !== null &&
      t.startIdx <= t.endIdx
  );
  for (let i = 0; i < fullTimeDatedEntries.length; i += 1) {
    for (let j = i + 1; j < fullTimeDatedEntries.length; j += 1) {
      const a = fullTimeDatedEntries[i];
      const b = fullTimeDatedEntries[j];
      const overlapStart = Math.max(a.startIdx!, b.startIdx!);
      const overlapEnd = Math.min(a.endIdx!, b.endIdx!);
      if (overlapEnd > overlapStart) {
        const overlapMonths = overlapEnd - overlapStart + 1;
        checklist.push({
          id: `timeline-overlap-${a.exp.id}-${b.exp.id}`,
          severity: 'medium',
          module: isEnUi ? 'Timeline Overlap' : '时间线重叠提示',
          message: isEnUi
            ? `Full-time roles "${a.exp.company}" and "${b.exp.company}" overlap by ~${overlapMonths} months.`
            : `全职经历「${a.exp.company}」与「${b.exp.company}」存在约 ${overlapMonths} 个月时间重叠`,
          fixHint: isEnUi
            ? 'Verify start/end dates, or mark internal transfers / part-time / advisory roles explicitly so background checks do not flag dual employment.'
            : '若属集团内部晋升转岗建议注明同集团关系，若属兼职/顾问请将用工性质切换为兼职/自由职业，避免背调误判。',
          targetRef: { section: 'experience', itemId: a.exp.id },
        });
      }
    }
  }

  if (presentTenseHits.length > 0) {
    const firstTense = presentTenseHits[0];
    checklist.push({
      id: 'en-past-tense-consistency',
      severity: 'low',
      module: isEnUi ? 'Verb Tense Consistency' : '英文时态一致性',
      message: isEnUi
        ? `${presentTenseHits.length} bullet(s) in past role(s) open with present-tense verbs (e.g. "${firstTense.presentVerb}" -> "${firstTense.suggestedPast}").`
        : `检测到 ${presentTenseHits.length} 条已离职历史经历使用现在时动词起笔（如「${firstTense.presentVerb}」建议改为「${firstTense.suggestedPast}」）`,
      fixHint: isEnUi
        ? 'Use past-tense action verbs (Built, Managed, Led) for completed roles and reserve present tense for current roles.'
        : '英文简历规范中，已结束的历史工作经历应统一使用过去式行动动词（Built / Managed / Led）。',
      targetRef: {
        section: 'experience',
        itemId: firstTense.expId,
        bulletId: firstTense.bulletId,
      },
    });
  }

  for (let i = 0; i < parsedTimeline.length - 1; i++) {
    const newer = parsedTimeline[i];
    const older = parsedTimeline[i + 1];
    if (newer.startIdx !== null && older.startIdx !== null && older.endIdx !== null) {
      if (newer.startIdx < older.startIdx) {
        checklist.push({
          id: `timeline-order-${newer.exp.id}`,
          severity: 'medium',
          module: isEnUi ? 'Reverse-Chronological Order' : '时间倒序规范',
          message: isEnUi
            ? `Experience entries are not in reverse-chronological order ("${newer.exp.company}" starts earlier than "${older.exp.company}").`
            : `经历排序未严格按时间倒序（${newer.exp.company} 早于 ${older.exp.company}）`,
          fixHint: isEnUi
            ? 'Place your most recent role first—recruiters scan top-down.'
            : '招聘官默认自上而下阅读最近经历，请将最新工作调整至最前。',
          targetRef: { section: 'experience', itemId: newer.exp.id },
        });
      }
      const gapMonths = newer.startIdx - older.endIdx;
      if (gapMonths > 4) {
        checklist.push({
          id: `timeline-gap-${newer.exp.id}`,
          severity: profile.careerStage === 'career-gap' ? 'high' : 'medium',
          module: isEnUi ? 'Employment Gap Alert' : '时间断层预警',
          message: isEnUi
            ? `Detected a ~${gapMonths}-month gap between "${older.exp.company}" and "${newer.exp.company}".`
            : `「${older.exp.company}」与「${newer.exp.company}」之间存在约 ${gapMonths} 个月空窗断层`,
          fixHint: isEnUi
            ? 'Surface independent projects, open-source work, or certifications during the gap to demonstrate continuous momentum.'
            : '建议在项目经历或技能认证中补充空窗期独立项目/开源/进修产出，正面证明持续成长。',
          targetRef: { section: 'projects' },
        });
      }
    }
  }

  // Career-stage specific alerts
  if (parsedTimeline.length > 0) {
    const latest = parsedTimeline[0];
    const hasAnyOngoingExperience = parsedTimeline.some(
      (item) =>
        item.exp.endDate === '至今' ||
        /^(?:present|current|now|至今|现在|目前|在职)$/i.test((item.exp.endDate || '').trim()) ||
        (item.endIdx !== null && item.endIdx > nowIdx)
    );
    const validEndIndices = parsedTimeline
      .map((item) => item.endIdx)
      .filter((idx): idx is number => idx !== null);
    const latestEndedIdx =
      !hasAnyOngoingExperience && validEndIndices.length > 0
        ? Math.max(...validEndIndices)
        : latest.endIdx;
    const isLatestCurrent = hasAnyOngoingExperience || latest.exp.endDate === '至今';

    if (
      (profile.careerStage === 'employed-active' || profile.careerStage === 'employed-passive') &&
      !isLatestCurrent &&
      latestEndedIdx !== null &&
      nowIdx - latestEndedIdx >= 3
    ) {
      checklist.push({
        id: 'stage-employed-date-mismatch',
        severity: 'medium',
        module: isEnUi ? 'Career Stage Consistency' : '求职状态一致性',
        message: isEnUi
          ? `Career stage is set to "${stageDisplayLabel}", but your latest role ended in ${latest.exp.endDate}.`
          : `当前求职状态为「${stageProfile.shortLabel}」，但最近一段经历结束于 ${latest.exp.endDate}`,
        fixHint: isEnUi
          ? 'Set the end date to "Present" if still employed, or switch your career stage to Immediately Available / Career Returner.'
          : '若仍在职请将结束时间设为「至今」；若已离职请将求职状态切换为「已离职 / 空窗期复出」以启用对应策略。',
        targetRef: { section: 'target' },
      });
    }

    if (
      (profile.careerStage === 'career-gap' ||
        profile.careerStage === 'unemployed-immediate' ||
        profile.strategyFocus.includes('gap-mitigation')) &&
      latestEndedIdx !== null &&
      !isLatestCurrent &&
      nowIdx - latestEndedIdx >= 3
    ) {
      const hasRecentProject = doc.projects.some((p) => {
        const pEnd = parseDateToMonthIndex(p.endDate);
        return pEnd !== null && pEnd >= latestEndedIdx;
      });
      const hasGapCertification = doc.certifications.some((rawCert) => {
        const cert = rawCert.trim();
        if (!cert) return false;
        const certDateIdx = parseDateToMonthIndex(cert);
        if (certDateIdx !== null) return certDateIdx >= latestEndedIdx;
        const yearMatch = cert.match(/\b((?:19|20)\d{2})\b/);
        if (yearMatch) {
          return Number(yearMatch[1]) * 12 + 12 >= latestEndedIdx;
        }
        return true;
      });
      const hasGapEducation = doc.education.some((edu) => {
        const eStart = parseDateToMonthIndex(edu.startDate);
        const eEnd = parseDateToMonthIndex(edu.endDate);
        return (
          (eEnd !== null && eEnd >= latestEndedIdx) ||
          (eStart !== null && eStart >= latestEndedIdx)
        );
      });
      const isTechRoleForGap =
        profile.roleCategory === 'backend' ||
        profile.roleCategory === 'frontend' ||
        profile.roleCategory === 'ai-algorithm';
      if (!hasRecentProject && !hasGapCertification && !hasGapEducation) {
        checklist.push({
          id: 'gap-no-recent-output',
          severity: 'high',
          module: isEnUi ? 'Career Gap Mitigation' : '空窗期对冲策略',
          message: isEnUi
            ? `~${nowIdx - latestEndedIdx} months since your last role ended, with no recent project, certification, or continuing education shown.`
            : `距上一段经历结束已约 ${nowIdx - latestEndedIdx} 个月，尚未展示空窗期间的独立项目、专业认证或进修成果`,
          fixHint: isEnUi
            ? isTechRoleForGap
              ? 'Add a recent project, open-source work, certification, or coursework covering the gap window, and note immediate availability.'
              : 'Add a recent certification, continuing education, portfolio deliverable, or independent project covering the gap window, and note immediate availability.'
            : isTechRoleForGap
              ? '新增 1 段独立/开源项目、专业认证或进修记录（时间覆盖空窗期），并在摘要注明「可随时到岗」。'
              : '新增 1 项专业资格认证、进修/学历提升或独立实践成果（覆盖空窗期），并在摘要注明「可随时到岗」。',
          targetRef: { section: 'projects' },
        });
      }
    }

    // Consecutive short stints warning for experienced hires (strictly full-time only: exclude internship, freelance & part-time)
    const shortFullTimeStints = parsedTimeline.filter(
      (t) =>
        t.exp.employmentType !== 'internship' &&
        t.exp.employmentType !== 'freelance' &&
        t.exp.employmentType !== 'part-time' &&
        !/(?:实习|兼职|自由职业|\bintern(?:ship)?\b|\bpart[- ]time\b|\bfreelance\b)/i.test(
          t.exp.role || ''
        ) &&
        t.startIdx !== null &&
        t.endIdx !== null &&
        t.endIdx - t.startIdx > 0 &&
        t.endIdx - t.startIdx < 12
    );
    if (
      shortFullTimeStints.length >= 2 &&
      profile.careerStage !== 'campus-intern' &&
      profile.careerStage !== 'campus-grad'
    ) {
      checklist.push({
        id: 'short-stint-risk',
        severity: 'medium',
        module: isEnUi ? 'Tenure Stability Risk' : '稳定性风险提示',
        message: isEnUi
          ? `Detected ${shortFullTimeStints.length} full-time stints under 12 months—interviewers will likely probe tenure stability.`
          : `检测到 ${shortFullTimeStints.length} 段不足 12 个月的全职经历，面试官大概率追问稳定性`,
        fixHint: isEnUi
          ? 'Highlight complete delivery milestones in each short stint, or consolidate internal group transfers.'
          : '强化每段短经历的独立里程碑与完整交付闭环，或合并同集团内部转岗经历。',
        targetRef: { section: 'experience', itemId: shortFullTimeStints[0].exp.id },
      });
    }
  }

  // Section ordering mismatch vs career stage
  const eduPos = doc.layout.sectionOrder.indexOf('education');
  const expPos = doc.layout.sectionOrder.indexOf('experience');
  if (
    (profile.careerStage === 'campus-grad' || profile.careerStage === 'campus-intern') &&
    eduPos > expPos &&
    eduPos > 1
  ) {
    checklist.push({
      id: 'order-campus-edu',
      severity: 'medium',
      module: isEnUi ? 'Section Order Strategy' : '模块顺序策略',
      message: isEnUi
        ? 'Education is placed below experience despite targeting campus/internship roles.'
        : '当前为校招/实习状态，但「教育背景」排在靠后位置',
      fixHint: isEnUi
        ? 'Sync the recommended campus section order under Target Role & Strategy to surface Education at the top.'
        : '建议在「求职定位」点击一键同步校招模块顺序，将教育背景置顶。',
      targetRef: { section: 'layout' },
    });
  } else if (
    (profile.careerStage === 'employed-active' ||
      profile.careerStage === 'employed-passive' ||
      profile.careerStage === 'management-upgrade') &&
    eduPos === 0
  ) {
    checklist.push({
      id: 'order-social-edu',
      severity: 'low',
      module: isEnUi ? 'Section Order Strategy' : '模块顺序策略',
      message: isEnUi
        ? 'Experienced/leadership profiles should lead with Summary & Experience rather than Education.'
        : '社招/管理状态建议将「个人总结与工作经历」置顶，教育背景放至后半段',
      fixHint: isEnUi
        ? 'Reorder sections under Templates & Layout so core accomplishments appear above the fold.'
        : '在「模板与印前」调整分区顺序，首屏优先展示核心战功。',
      targetRef: { section: 'layout' },
    });
  }

  // Employed-passive confidentiality reminder
  if (
    (profile.careerStage === 'employed-passive' ||
      profile.strategyFocus.includes('confidential-mask')) &&
    /(?:年营收|净利润|流水|合同额)\s*[¥$]?\s*\d{3,}/.test(
      allBullets.map((b) => b.text).join(' ')
    )
  ) {
    checklist.push({
      id: 'employed-confidential-tip',
      severity: 'low',
      module: isEnUi ? 'Confidentiality Masking' : '在职信息脱敏',
      message: isEnUi
        ? 'Detected raw financial figures while in confidential job-search mode.'
        : '在职看机会模式下检测到敏感绝对财务数字，存在泄露雇主商业机密风险',
      fixHint: isEnUi
        ? 'Replace sensitive absolute revenue figures with relative growth percentages (+X% YoY) or order-of-magnitude tiers.'
        : '建议将具体绝对营收/客户金额脱敏为相对增长比例（如同比提升 X%）或量级区间（千万级）。',
      targetRef: { section: 'experience' },
    });
  }

  // Career-switch dedicated check: skills/projects should surface ahead of legacy experience
  if (
    profile.careerStage === 'career-switch' ||
    profile.strategyFocus.includes('transferable-skills')
  ) {
    const skillsPos = doc.layout.sectionOrder.indexOf('skills');
    const projPos = doc.layout.sectionOrder.indexOf('projects');
    if (expPos < skillsPos && expPos < projPos && doc.projects.length > 0) {
      checklist.push({
        id: 'switch-section-order',
        severity: 'medium',
        module: isEnUi ? 'Career Pivot Ordering' : '转岗模块前置',
        message: isEnUi
          ? 'For career pivots, surface Skills or target-aligned Projects ahead of legacy-industry experience.'
          : '跨行/转岗策略下建议将「专业技能」或「目标岗实战项目」前置到旧行业经历之前',
        fixHint: isEnUi
          ? 'Apply the recommended Career Pivot section order to highlight transferable proof first.'
          : '在「求职定位」点击「一键同步推荐模板与模块顺序」，强化可迁移能力首屏呈现。',
        targetRef: { section: 'layout' },
      });
    }
  }

  // Availability signal check for unemployed / immediate-join candidates
  if (
    profile.careerStage === 'unemployed-immediate' ||
    profile.careerStage === 'career-gap'
  ) {
    const availText = `${profile.availabilityStatus || ''} ${doc.basics.headline} ${doc.basics.summary}`;
    if (!/(随时到岗|立即可到|一周内|即刻到岗|immediate)/i.test(availText)) {
      checklist.push({
        id: 'unemployed-availability-tip',
        severity: 'low',
        module: isEnUi ? 'Immediate Availability' : '到岗优势提示',
        message: isEnUi
          ? 'Immediate availability is not stated—missing a key speed advantage for urgent openings.'
          : '离职求职状态下未明示「可随时到岗」，错失急招岗位的速度加分项',
        fixHint: isEnUi
          ? 'Note "Immediately available" concisely in your headline, summary, or availability field.'
          : '在职业头衔、个人总结或到岗状态中简洁注明「可随时到岗」。',
        targetRef: { section: 'target' },
      });
    }
  }

  // Architecture depth check: strictly scoped to tech/engineering roles (never penalize finance/clinical/ops supervisors)
  const isTechArchRole =
    profile.roleCategory === 'backend' ||
    profile.roleCategory === 'frontend' ||
    profile.roleCategory === 'ai-algorithm' ||
    (profile.roleCategory === 'management' &&
      (profile.roleSubcategory === 'eng-director' ||
        /(?:研发|技术|架构|前端|后端|算法|工程|\bcto\b|\bengineering\b|\barchitect\b|tech\s*lead)/i.test(
          `${doc.targetRole} ${doc.basics.headline}`
        )));
  if (
    isTechArchRole &&
    (profile.strategyFocus.includes('architecture-depth') ||
      profile.roleLevel === 'staff-lead')
  ) {
    const corp = buildCorpusFromResume(doc);
    if (!/(架构|重构|并发|延迟|p99|吞吐|瓶颈|容灾|治理|规范|组件库|解耦|高可用|qps|lcp|inp|architecture|scalability|throughput|latency|reliability|decoupl)/i.test(corp)) {
      checklist.push({
        id: 'focus-architecture-depth',
        severity: 'medium',
        module: isEnUi ? 'Architectural Depth' : '架构与深度证据',
        message: isEnUi
          ? 'Targeting Staff/Lead or architectural depth, but bullets lack system bottleneck and governance evidence.'
          : '当前定位强调「技术/架构深度」或 Staff/Lead 职级，但正文缺少系统瓶颈与架构治理词',
        fixHint: isEnUi
          ? 'Use the CAR framework to add 1–2 bullets detailing root-cause analysis and architectural trade-offs under scale.'
          : '使用 CAR 法则补写 1–2 条复杂约束下的根因剖析与架构演进成果。',
        targetRef: { section: 'experience' },
      });
    }
  }

  // Campus potential check (GPA / honors / competition)
  if (
    (profile.careerStage === 'campus-grad' ||
      profile.careerStage === 'campus-intern' ||
      profile.strategyFocus.includes('campus-potential')) &&
    doc.education.length > 0 &&
    doc.education.every((ed) => !ed.gpa && !ed.honors)
  ) {
    checklist.push({
      id: 'campus-gpa-honors-missing',
      severity: 'medium',
      module: isEnUi ? 'Campus Highlights' : '校招亮点缺失',
      message: isEnUi
        ? 'Education entries omit GPA/ranking, scholarships, and academic honors in campus mode.'
        : '校招/实习模式下教育背景未填写 GPA/排名或奖学金/竞赛荣誉',
      fixHint: isEnUi
        ? 'Include top-30% GPA/rank, scholarships, or competition awards under Education.'
        : '若成绩在专业前 30% 或有竞赛/奖学金经历，请补充至教育背景增强首屏竞争力。',
      targetRef: { section: 'education' },
    });
  }

  // Management scope check: require real span-of-control or budget/P&L evidence (never bypass via bare title words alone)
  if (
    profile.careerStage === 'management-upgrade' ||
    profile.roleCategory === 'management' ||
    profile.roleLevel === 'director-exec' ||
    profile.strategyFocus.includes('leadership-scope')
  ) {
    const corp = buildCorpusFromResume(doc);
    const hasManagementScopeEvidence =
      /(?:人团队|带队|\d+\s*\+?\s*(?:人|名|位)(?:团队|小组|成员|工程师|研发|员工|护士|护师|医师|教师|技工|工人|销售|顾问)?|\d+\s*个?(?:班组|科室|病区|病床|张床|床位|班级|年级|教研组|产线|车间|门店|业务线|部门|小组)|(?:病床|床位|班组|班级|门店|产线)\s*\d+|管理\s*\d+|统筹\s*\d+|辖下\s*\d+|汇报线|p&l|损益|预算|营收盘子|梯队建设|人才梯队|\b\d+[- ]person\b|\bteam\s+of\s+\d+|\b\d+\+?\s*(?:engineers?|members?|reports?|staff|nurses?|teachers?|beds?|classes?|lines?|stores?)\b|\bheadcount\b|\bbudget\b|\bdirect\s+reports?\b)/i.test(
        corp
      );
    if (!hasManagementScopeEvidence) {
      const isNonCommercialManager =
        profile.roleCategory === 'general-business' ||
        /(?:护士长|护理部|科室主任|科主任|医务|教研组长|教导主任|年级组长|校长|院长|车间主任|班组长|工段长|厂长|处长|科长|主任科员|支部书记)/i.test(
          `${doc.targetRole} ${doc.basics.headline} ${corp}`
        );
      checklist.push({
        id: 'mgmt-scope-missing',
        severity: 'high',
        module: isEnUi ? 'Leadership Scope' : '管理半径缺失',
        message: isEnUi
          ? isNonCommercialManager
            ? 'Leadership profile lacks explicit team headcount or operational scope (unit, shift, ward, or class coverage).'
            : 'Leadership/executive profile lacks explicit team headcount, cross-org scope, or P&L/budget accountability.'
          : isNonCommercialManager
            ? '管理定位下未检出带队人数、管辖班组/科室/床位/班级或统筹规模描述'
            : '管理/高管定位下未检出团队规模、跨线统筹范围或预算/商业损益（P&L）描述',
        fixHint: isEnUi
          ? isNonCommercialManager
            ? 'State team size, reporting scope, and unit coverage (shifts, beds, classes, or lines) in your summary and latest role.'
            : 'State team size, reporting scope, and budget / P&L business scale in your summary and latest role.'
          : isNonCommercialManager
            ? '在个人总结和最近一段经历明确写清带队人数、管辖范围（如班组、科室/床位、年级/班级或产线规模）与核心统筹成果。'
            : '在个人总结和最近一段经历明确写清管理人数、汇报线与所负责业务的预算/商业盘子。',
        targetRef: { section: 'basics' },
      });
    }
  }

  // 2. Quantification Score (adapted to stage + role threshold)
  const totalBulletsCount = bulletDiagnostics.length;
  const quantifiedCount = bulletDiagnostics.filter((b) => b.hasMetric).length;
  const quantificationRatio = totalBulletsCount > 0 ? quantifiedCount / totalBulletsCount : 0;
  const quantificationScore =
    totalBulletsCount === 0
      ? 25
      : Math.min(100, Math.round((quantificationRatio / Math.max(0.45, effectiveQuantTarget + 0.08)) * 92 + 8));

  const targetPercent = Math.round(effectiveQuantTarget * 100);
  if (totalBulletsCount > 0 && quantificationRatio < effectiveQuantTarget) {
    const firstUnquantified = bulletDiagnostics.find((b) => !b.hasMetric);
    checklist.push({
      id: 'quant-low',
      severity: 'high',
      module: isEnUi ? 'Quantified Outcomes' : '量化成果',
      message: isEnUi
        ? `Only ${quantifiedCount}/${totalBulletsCount} bullets (${Math.round(quantificationRatio * 100)}%) contain verifiable metrics, below the ${targetPercent}% target for "${stageDisplayLabel} · ${roleDisplayLabel}".`
        : `当前仅 ${quantifiedCount}/${totalBulletsCount} 条经历含有效量化指标（${Math.round(quantificationRatio * 100)}%），低于「${stageProfile.shortLabel} · ${roleProfile.label}」建议线 ${targetPercent}%`,
      fixHint: isEnUi
        ? `Jump to unquantified bullets and add concrete proof (${roleKpiHint}).`
        : `点击定位待优化条目，补充「${roleProfile.kpiPlaceholderHint}」。`,
      targetRef: firstUnquantified
        ? { section: firstUnquantified.section, bulletId: firstUnquantified.bulletId }
        : { section: 'experience' },
    });
  }

  // 3. Action Verb Score
  const weakVerbBullets = bulletDiagnostics.filter((b) => b.startsWithWeakVerb);
  const strongVerbCount = bulletDiagnostics.filter((b) => b.hasActionVerb && !b.startsWithWeakVerb).length;
  const dominantOpening = findRepeatedOpeningVerbs(allBullets)[0];
  const repeatedVerbPenalty = dominantOpening
    ? Math.max(2, Math.round((dominantOpening.length / totalBulletsCount) * 8))
    : 0;
  const verbScore =
    totalBulletsCount === 0
      ? 30
      : Math.max(
          25,
          Math.min(
            100,
            Math.round(
              ((totalBulletsCount - weakVerbBullets.length) / totalBulletsCount) * 70 +
                (strongVerbCount / totalBulletsCount) * 30 - repeatedVerbPenalty
            )
          )
        );

  if (weakVerbBullets.length > 0) {
    checklist.push({
      id: 'weak-verbs',
      severity: 'high',
      module: isEnUi ? 'Action Verb Strength' : '动词力度',
      message: isEnUi
        ? `Detected ${weakVerbBullets.length} bullet(s) opening with passive phrasing such as "${weakVerbBullets[0].weakVerbMatched}".`
        : `检测到 ${weakVerbBullets.length} 条经历以「${weakVerbBullets[0].weakVerbMatched}」等被动流水账词汇起笔`,
      fixHint: isEnUi
        ? `Replace with concrete execution verbs (${roleStrongVerbsSample.slice(0, 5).join(', ')}) that clarify your contribution.`
        : `替换为「${roleProfile.extraStrongVerbs.slice(0, 5).join('/')}」，直接体现个人贡献边界。`,
      targetRef: {
        section: weakVerbBullets[0].section,
        bulletId: weakVerbBullets[0].bulletId,
      },
    });
  }

  let repeatedOpeningMessage: string | undefined;
  if (dominantOpening) {
    const { bullet, opening } = dominantOpening[0];
    const isEn = isEnUi || doc.locale === 'en-US';
    repeatedOpeningMessage = isEn
      ? `The opening verb “${opening.verb}” repeats across ${dominantOpening.length} of ${totalBulletsCount} bullets.`
      : `起笔动词高度重复。「${opening.verb}」用于 ${totalBulletsCount} 条要点中的 ${dominantOpening.length} 条。`;
    checklist.push({
      id: 'repeated-opening-verbs',
      severity: 'medium',
      module: isEn ? 'Action verbs' : '动词多样性',
      message: repeatedOpeningMessage,
      fixHint: isEn
        ? 'Open Prose Tightening to find alternatives that match each bullet’s scope of ownership.'
        : '在文风精炼卡片中按要点选用符合原职责范围的替代动词。',
      targetRef: { section: bullet.section, bulletId: bullet.id },
    });
  }

  // 4. Methodology Completeness Score
  const avgBulletScore =
    totalBulletsCount === 0
      ? 30
      : Math.round(bulletDiagnostics.reduce((acc, cur) => acc + cur.score, 0) / totalBulletsCount);

  // 5. Layout & Page Fit Estimation (respects stage, fontScale, bilingual expansion & user page limit preference)
  const densityMultiplier =
    doc.layout.density === 'compact' ? 0.86 : doc.layout.density === 'comfortable' ? 1.14 : 1.0;
  const fontScaleMultiplier =
    doc.layout.fontScale === 'sm' ? 0.92 : doc.layout.fontScale === 'lg' ? 1.1 : 1.0;
  const bilingualMultiplier = doc.locale === 'bilingual' ? 1.55 : 1.0;
  const rawUnits =
    14 +
    (doc.basics.summary ? Math.ceil(doc.basics.summary.length / 44) * 2.2 + 4 : 0) +
    doc.experience.reduce(
      (sum, e) =>
        sum + 5.5 + e.bullets.reduce((bSum, b) => bSum + Math.max(2.2, Math.ceil(b.text.length / 42) * 2.1), 0),
      0
    ) +
    doc.projects.reduce(
      (sum, p) =>
        sum +
        5 +
        (p.summary ? 2.2 : 0) +
        p.bullets.reduce((bSum, b) => bSum + Math.max(2.2, Math.ceil(b.text.length / 42) * 2.1), 0),
      0
    ) +
    doc.skills.length * 2.8 +
    doc.education.length * 4.2 +
    (doc.certifications.length > 0 ? 4 + doc.certifications.length * 1.6 : 0) +
    (doc.customSections || []).reduce((sum, cs) => sum + 3 + cs.items.length * 1.8, 0);

  const estimatedPageFillPercent = Math.round(
    rawUnits * densityMultiplier * fontScaleMultiplier * bilingualMultiplier
  );
  const maxAllowedFill =
    profile.preferredPageLimit === '2-page'
      ? 198
      : profile.preferredPageLimit === '1-page'
        ? 105
        : stageProfile.maxRecommendedPageFill;

  let pageFitStatus: ResumeAuditReport['pageFitStatus'] = 'ideal-one-page';
  let layoutScore = 96;

  if (estimatedPageFillPercent < 62) {
    pageFitStatus = 'underfilled';
    layoutScore = 74;
    checklist.push({
      id: 'layout-underfill',
      severity: 'low',
      module: isEnUi ? 'A4 Layout Balance' : 'A4 篇幅均衡',
      message: isEnUi
        ? `Estimated A4 single-page fill is ~${estimatedPageFillPercent}%, leaving noticeable bottom whitespace.`
        : `预计 A4 单页填充率约 ${estimatedPageFillPercent}%，下半页留白偏多`,
      fixHint: isEnUi
        ? 'Expand key project accomplishments or switch density to Comfortable under Templates & Layout.'
        : '可补充核心项目细节要点，或在「模板与印前」切换为「舒展行距」。',
      targetRef: { section: 'layout' },
    });
  } else if (estimatedPageFillPercent > maxAllowedFill) {
    pageFitStatus = 'overflow-risk';
    layoutScore = 72;
    checklist.push({
      id: 'layout-overflow',
      severity: profile.careerStage.startsWith('campus') ? 'high' : 'medium',
      module: isEnUi ? 'A4 Layout Balance' : 'A4 篇幅均衡',
      message: isEnUi
        ? `Estimated page fill (${estimatedPageFillPercent}%) exceeds the recommended ${maxAllowedFill}% ceiling.`
        : `预计篇幅占比 ${estimatedPageFillPercent}%，超出当前策略建议上限（${maxAllowedFill}%）`,
      fixHint: isEnUi
        ? 'Switch to Compact density or tighten older secondary bullets.'
        : '建议在排版中切换「紧凑一页纸」或精简早期次要经历要点。',
      targetRef: { section: 'layout' },
    });
  }

  // 6. 3-Layer Differentiated JD Alignment Score (block-level tiered parsing aligned with jdGapAnalyzer)
  const tieredJd = parseTieredJdRequirements(doc.targetJd, profile.roleCategory, doc);
  const mustHaveKeywords = tieredJd.mustHaveKeywords.slice(0, 14);
  const mustLowerSet = new Set(mustHaveKeywords.map((k) => k.toLowerCase()));
  const niceToHaveKeywords = tieredJd.niceToHaveKeywords
    .filter((k) => !mustLowerSet.has(k.toLowerCase()))
    .slice(0, 6);

  const extractedKeywords = [...mustHaveKeywords, ...niceToHaveKeywords];
  const {
    experienceCorpus,
    experienceTechStackCorpus,
    skillListCorpus,
    summaryProseCorpus,
  } = buildEvidenceCorporaFromResume(doc);

  const evidenceDetails: JdKeywordDetail[] = extractedKeywords.map((kw) => {
    const tier = mustLowerSet.has(kw.toLowerCase()) ? 'must-have' : 'nice-to-have';
    const inExpProse = matchesKeywordWithSynonyms(experienceCorpus, kw, profile.roleCategory, 'experience');
    const inExpStack =
      !inExpProse &&
      matchesKeywordWithSynonyms(experienceTechStackCorpus, kw, profile.roleCategory, 'skill');
    const inExp = inExpProse || inExpStack;
    const inSkillList =
      !inExp && matchesKeywordWithSynonyms(skillListCorpus, kw, profile.roleCategory, 'skill');
    const inSummaryProse =
      !inExp &&
      !inSkillList &&
      matchesKeywordWithSynonyms(summaryProseCorpus, kw, profile.roleCategory, 'experience');
    const inAny = inExp || inSkillList || inSummaryProse;

    const matchedCorpus = inExpProse
      ? experienceCorpus
      : inExpStack
        ? experienceTechStackCorpus
        : inSkillList
          ? skillListCorpus
          : summaryProseCorpus;
    const matchedSourceType = inExpProse
      ? 'experience'
      : inExpStack || inSkillList
        ? 'skill'
        : 'experience';

    const detailMatch = inAny
      ? matchKeywordWithDetail(matchedCorpus, kw, {
          roleCategory: profile.roleCategory,
          sourceType: matchedSourceType,
          uiLocale: options?.uiLocale,
        })
      : undefined;
    return {
      keyword: kw,
      tier,
      evidenceLevel: inExp ? 'experience-proven' : inAny ? 'skills-only' : 'missing',
      ...(detailMatch?.matched
        ? {
            matchKind: detailMatch.matchKind,
            ...(detailMatch.atsBracketHint ? { atsBracketHint: detailMatch.atsBracketHint } : {}),
          }
        : {}),
    };
  });

  const matchedKeywords = evidenceDetails
    .filter((d) => d.evidenceLevel !== 'missing')
    .map((d) => d.keyword);
  const missingKeywords = evidenceDetails
    .filter((d) => d.evidenceLevel === 'missing')
    .map((d) => d.keyword);

  const trimmedTargetJd = doc.targetJd.trim();
  const hasRawTargetJd = trimmedTargetJd.length > 0;
  const hasTargetJd = extractedKeywords.length > 0;
  const isLowCoverageJd = !hasTargetJd && hasRawTargetJd;
  const coverageRate = hasTargetJd
    ? Math.round((matchedKeywords.length / extractedKeywords.length) * 100)
    : 0;

  let jdScore = isLowCoverageJd ? 50 : 78;
  if (hasTargetJd) {
    const mustDetails = evidenceDetails.filter((d) => d.tier === 'must-have');
    const niceDetails = evidenceDetails.filter((d) => d.tier === 'nice-to-have');

    const scoreList = (list: JdKeywordDetail[]): number => {
      if (list.length === 0) return 1;
      const pts = list.reduce(
        (sum, d) =>
          sum + (d.evidenceLevel === 'experience-proven' ? 1 : d.evidenceLevel === 'skills-only' ? 0.65 : 0),
        0
      );
      return pts / list.length;
    };

    const mustScore = scoreList(mustDetails);
    const niceScore = scoreList(niceDetails);
    const weightedMatch =
      mustDetails.length === 0
        ? niceScore
        : niceDetails.length > 0
          ? mustScore * 0.78 + niceScore * 0.22
          : mustScore;
    jdScore = Math.min(100, Math.round(weightedMatch * 90 + 10));
  }

  const missingMustHave = evidenceDetails
    .filter((d) => d.tier === 'must-have' && d.evidenceLevel === 'missing')
    .map((d) => d.keyword);

  if (hasTargetJd && missingMustHave.length > 0) {
    checklist.push({
      id: 'jd-missing-kw',
      severity: missingMustHave.length >= 3 ? 'high' : 'medium',
      module: isEnUi ? 'JD Must-Have Gaps' : '目标 JD 必备缺口',
      message: isEnUi
        ? `Missing ${missingMustHave.length} must-have JD requirement(s): ${missingMustHave.slice(0, 5).join(', ')}`
        : `目标 JD 必备能力中缺失 ${missingMustHave.length} 项：${missingMustHave.slice(0, 5).join('、')}`,
      fixHint: isEnUi
        ? 'If backed by real project work, weave proof into Experience/Project bullets (prose proof scores higher than skill-list tags).'
        : '若确实具备真实项目经验，请优先写入工作/项目经历正文（正文实证得分高于仅堆在技能栏）。',
      targetRef: { section: 'target' },
    });
  } else if (hasTargetJd && missingKeywords.length > 0) {
    checklist.push({
      id: 'jd-missing-nice',
      severity: 'low',
      module: isEnUi ? 'JD Bonus Skills' : '目标 JD 加分项',
      message: isEnUi
        ? `Bonus JD keywords not yet reflected: ${missingKeywords.slice(0, 4).join(', ')}`
        : `加分能力词尚未体现：${missingKeywords.slice(0, 4).join('、')}`,
      fixHint: isEnUi
        ? 'Add genuine project proof or skill tags where applicable to stand out.'
        : '可在对应项目或技能矩阵中补充相关真实经历以拉高区分度。',
      targetRef: { section: 'skills' },
    });
  } else if (isLowCoverageJd) {
    checklist.push({
      id: 'jd-low-coverage',
      severity: 'medium',
      module: isEnUi ? 'Target JD Partial Check' : '目标 JD 部分核对',
      message: isEnUi
        ? 'Target JD was read, but the offline lexicon could not extract enough hard keywords; treated as a partial check—please review core requirements manually.'
        : '已读取目标 JD，但离线词库未能抽出足够硬关键词，当前按部分核对处理，请人工核对岗位核心要求',
      fixHint: isEnUi
        ? 'Manually verify domain qualifications, responsibilities, and credentials against the job posting.'
        : '请人工对照招聘公告逐条核对必备资质、专业术语与核心职责要求。',
      targetRef: { section: 'target' },
    });
  } else if (!hasTargetJd) {
    checklist.push({
      id: 'jd-empty',
      severity: 'low',
      module: isEnUi ? 'Target JD Alignment' : '目标 JD 匹配',
      message: isEnUi
        ? 'No target JD pasted yet—currently running role-baseline audit only.'
        : '尚未粘贴目标岗位 JD，当前仅按岗位画像执行通用体检',
      fixHint: isEnUi
        ? 'Paste a full job description under Target Role & JD to unlock must-have vs. bonus gap analysis.'
        : '在「求职定位 & JD 对齐」粘贴完整招聘 JD，即可开启必备/加分三层精准诊断。',
      targetRef: { section: 'target' },
    });
  }

  const rawQuantPercent = Math.round(quantificationRatio * 100);
  const weights = stageProfile.dimensionWeights;
  const dimensions: DimensionScore[] = [
    {
      key: 'ats',
      label: isEnUi ? 'ATS Readability & Structure' : 'ATS 与结构完整度',
      score: Math.max(0, atsScore),
      weight: weights.ats,
      summary: isEnUi
        ? atsScore >= 90
          ? 'Core sections complete with clean chronology and zero structural blockers'
          : 'Some core sections, timeline dates, or legacy redundant fields need cleanup'
        : atsScore >= 90
          ? '核心分区齐全，无时间轴/冗余硬伤'
          : '部分关键分区、时间轴或老简历冗余项待清理',
    },
    {
      key: 'methodology',
      label: isEnUi ? `${recommendedMethodology} Narrative Depth` : `${recommendedMethodology} 结构深度`,
      score: avgBulletScore,
      weight: weights.methodology,
      summary: isEnUi
        ? `Scanned ${totalBulletsCount} bullet(s), averaging ${avgBulletScore}/100 in structural rigor`
        : `共扫描 ${totalBulletsCount} 条经历要点，结构均分 ${avgBulletScore} 分`,
    },
    {
      key: 'quantification',
      label: isEnUi ? 'Quantified Outcome Density' : '量化指标密度',
      score: quantificationScore,
      weight: weights.quantification,
      summary: isEnUi
        ? totalBulletsCount === 0
          ? `No bullets yet · Target >= ${targetPercent}% · Score ${quantificationScore}`
          : `Quantified ${rawQuantPercent}% (${quantifiedCount}/${totalBulletsCount} bullets) · Target >= ${targetPercent}% · Score ${quantificationScore}`
        : totalBulletsCount === 0
          ? `暂无经历要点 · 目标 ≥ ${targetPercent}% · 折合 ${quantificationScore} 分`
          : `原始量化率 ${rawQuantPercent}%（${quantifiedCount}/${totalBulletsCount} 条）· 目标 ≥ ${targetPercent}% · 折合 ${quantificationScore} 分`,
      rawPercent: rawQuantPercent,
      targetPercent,
      quantifiedCount,
      totalCount: totalBulletsCount,
    },
    {
      key: 'verbs',
      label: isEnUi ? 'Action Verb Strength' : '行动动词力度',
      score: verbScore,
      weight: weights.verbs,
      summary:
        repeatedOpeningMessage ??
        (isEnUi
          ? weakVerbBullets.length === 0
            ? 'All bullets lead with active, high-agency execution verbs'
            : `Found ${weakVerbBullets.length} passive opening(s) ("responsible for / assisted")`
          : weakVerbBullets.length === 0
            ? '全部要点均采用主动高价值动词起笔'
            : `发现 ${weakVerbBullets.length} 处「负责/参与」等弱起笔表达`),
    },
    {
      key: 'layout',
      label: isEnUi ? 'A4 Layout Balance' : 'A4 版面均衡度',
      score: layoutScore,
      weight: weights.layout,
      summary: isEnUi
        ? `Estimated A4 capacity ${estimatedPageFillPercent}% (ceiling ${maxAllowedFill}%)`
        : `预计容量占比 ${estimatedPageFillPercent}%（上限 ${maxAllowedFill}%）`,
    },
    {
      key: 'jdAlignment',
      label: isEnUi ? 'Target JD Fit' : '岗位 JD 契合度',
      score: jdScore,
      weight: weights.jdAlignment,
      summary: isEnUi
        ? hasTargetJd
          ? `Matched ${matchedKeywords.length}/${extractedKeywords.length} keywords (${missingMustHave.length} must-have gap(s))`
          : isLowCoverageJd
            ? 'Target JD read, but offline lexicon extracted 0 hard keywords (partial check — manual review required)'
            : `No JD pasted (evaluated against ${roleDisplayLabel} baseline)`
        : hasTargetJd
          ? `命中 ${matchedKeywords.length}/${extractedKeywords.length} 词（必备缺口 ${missingMustHave.length} 项）`
          : isLowCoverageJd
            ? '已读取目标 JD，但离线词库未抽出足够硬关键词（部分核对 / 待核对）'
            : `未粘贴 JD（按 ${roleProfile.label} 基准评估）`,
    },
  ];

  const overallScore = Math.round(
    dimensions.reduce((sum, dim) => sum + dim.score * dim.weight, 0)
  );

  const grade: ResumeAuditReport['grade'] =
    overallScore >= 90 ? 'S' : overallScore >= 80 ? 'A' : overallScore >= 68 ? 'B' : 'C';

  return {
    overallScore,
    grade,
    estimatedPageFillPercent,
    pageFitStatus,
    appliedStrategySummary: isEnUi
      ? `${stageDisplayLabel} × ${roleDisplayLabel}${
          profile.targetIndustry ? ` (${profile.targetIndustry})` : ''
        } · Recommended ${recommendedMethodology} · Quantification Target ${targetPercent}%`
      : `${stageProfile.shortLabel} × ${roleProfile.label}${
          profile.targetIndustry ? `（${profile.targetIndustry}）` : ''
        } · 推荐 ${recommendedMethodology} · 量化达标线 ${targetPercent}%`,
    recommendedMethodology,
    dimensions,
    bulletDiagnostics,
    jdMatch: {
      hasTargetJd,
      hasRawTargetJd,
      isLowCoverage: isLowCoverageJd,
      extractedKeywords,
      matchedKeywords,
      missingKeywords,
      mustHaveKeywords,
      niceToHaveKeywords,
      evidenceDetails,
      coverageRate,
    },
    actionableChecklist: checklist,
  };
}
