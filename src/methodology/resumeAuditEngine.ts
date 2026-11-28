import {
  DEFAULT_TARGET_PROFILE,
  ResumeDocument,
  RoleCategory,
  normalizeResumeDocument,
  parseDateToMonthIndex,
} from '../core/resumeSchema';
import {
  ROLE_CATEGORY_PROFILES,
  getCareerStageProfile,
  getRoleCategoryProfile,
} from './careerProfiles';
import { isPredominantlyChinese, resolveLocalizedResumeView } from './localizedView';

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
}

export interface JdMatchReport {
  hasTargetJd: boolean;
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

const WEAK_OPENING_PATTERNS = [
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
];

const STRONG_ACTION_VERBS = [
  '主导',
  '重构',
  '设计',
  '构建',
  '自研',
  '搭建',
  '攻克',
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
  'accelerated',
  'delivered',
  'built',
  'developed',
  'created',
  'led',
];

export type OwnershipTier = 0 | 1 | 2;

const VERBS_BY_TIER = [
  [
    ...WEAK_OPENING_PATTERNS,
    ...STRONG_ACTION_VERBS,
    ...Object.values(ROLE_CATEGORY_PROFILES).flatMap(({ extraStrongVerbs }) => extraStrongVerbs),
    '承担', '协同构建', '配合落地', '联合攻坚', '开发', '交付', '维护', '部署', '修复', '升级',
    '复盘', '分析', '对接', '执行', '完成', '实现', '提升', '缩短', '减少',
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

const VAGUE_FILLER_WORDS = ['很多', '不少', '大幅', '显著', '一定程度', '较好地', '各种', '等等'];

// Exclude non-achievement numbers like "2025年", "2个模块", "3人小组" unless paired with strong KPI or comparison.
export const METRIC_REGEX =
  /([¥$€]\s*\d+(\.\d+)?\s*[kKmMwW万亿]?)|(\d+(\.\d+)?\s*(%|％|pp|pt|ms|s|秒|分钟|小时|倍|x|X|万|亿|k|K|w|W|M|G|TB|QPS|TPS|RPS|FPS|Stars|次|元|万\+?))|(\bP9[059]\s*(?:延迟|耗时)?\s*(?:<|<=|≤|降至|降到|约|为|达)?\s*\d|\bSLA\s*\d|\bNPS\s*\d|\bROI\s*\d|\bAUC\s*(?:达|提升|为)?\s*\d|\bTop\s*\d+%?|\b前\s*\d+%|零故障|零事故|零差错|CCF-[ABC]|CVPR|NeurIPS|ACL|ICML)|(\d+(\.\d+)?\s*(?:ms|s|%|％|万|k|K|M)?\s*(?:->|→|至|到|降到|降至|提至|提升至)\s*\d+(\.\d+)?)/i;

const REDUNDANT_PERSONAL_PATTERNS = [
  /政治面貌[:：\s]*(中共党员|团员|群众)/,
  /婚育状况|已婚|未婚|已育|未育/,
  /民族[:：\s]*(汉族|回族|满族|维吾尔族|藏族)/,
  /身高[:：\s]*\d{3}|体重[:：\s]*\d{2,3}/,
  /籍贯[:：\s]*[\u4e00-\u9fa5]{2,8}/,
  /身份证[号号码]/,
  /期望薪资[:：\s]*\d/,
];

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

const ALL_DOMAIN_ZH_PHRASES: string[] = Array.from(
  new Set(
    Object.values(ROLE_CATEGORY_PROFILES).flatMap((p) => p.domainKeywordsZh)
  )
);

function escapeRegexLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKeywordWithBoundary(corpus: string, keyword: string): boolean {
  const lower = keyword.trim().toLowerCase();
  if (!lower) return false;
  // Pure ASCII short tokens need word boundaries so "go" does not match "mongodb" or "rag" match "storage"
  if (/^[a-z0-9+#./-]+$/i.test(lower)) {
    const escaped = escapeRegexLiteral(lower);
    const pattern = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
    return pattern.test(corpus);
  }
  return corpus.includes(lower);
}

function matchesKeywordWithSynonyms(
  corpus: string,
  keyword: string,
  roleCategory?: RoleCategory
): boolean {
  if (matchesKeywordWithBoundary(corpus, keyword)) return true;
  if (!roleCategory) return false;
  const profile = getRoleCategoryProfile(roleCategory);
  const synList = profile.synonyms[keyword.toLowerCase()] || profile.synonyms[keyword] || [];
  return synList.some((alias) => matchesKeywordWithBoundary(corpus, alias));
}

function splitJdPrioritySegments(jdText: string): { mustText: string; niceText: string } {
  const lines = jdText.split(/\r?\n/);
  const mustLines: string[] = [];
  const niceLines: string[] = [];
  for (const line of lines) {
    if (/(优先|加分|nice\s*to\s*have|bonus|preferred)/i.test(line)) {
      niceLines.push(line);
    } else {
      mustLines.push(line);
    }
  }
  return {
    mustText: mustLines.join('\n'),
    niceText: niceLines.join('\n'),
  };
}

export function extractJdKeywords(jdText: string, roleCategory?: RoleCategory): string[] {
  const cleaned = jdText.trim();
  if (!cleaned) return [];

  const candidates: string[] = [];

  // 1. Canonical multi-word & domain English phrases for the selected role (e.g. Design System, Spring Boot, Prompt Engineering)
  const roleEnPhrases = roleCategory ? getRoleCategoryProfile(roleCategory).domainKeywordsEn : [];
  const lowerCleaned = cleaned.toLowerCase();
  for (const enPhrase of roleEnPhrases) {
    if (matchesKeywordWithBoundary(lowerCleaned, enPhrase)) {
      candidates.push(enPhrase);
    }
  }

  // 2. General Latin/alphanumeric tokens (e.g. TypeScript, React 19, CI/CD, A/B, LCP, Go, C++, SaaS, PLG)
  const GENERIC_EN_WORDS = new Set([
    'engineering',
    'core',
    'app',
    'pro',
    'dev',
    'role',
    'job',
    'plus',
    'good',
    'high',
    'full',
    'time',
  ]);
  const techMatches = cleaned.match(/[A-Za-z][A-Za-z0-9+#.-]*(?:\s+\d+)?/g) || [];
  for (const raw of techMatches) {
    const token = raw.replace(/^[./-]+|[.,;:()/]+$/g, '').trim();
    const lower = token.toLowerCase();
    if (token.length >= 2 && !STOPWORDS.has(lower) && !GENERIC_EN_WORDS.has(lower)) {
      candidates.push(token);
    }
  }

  // Prioritize role-specific Chinese phrases first, then global domain dictionary
  const rolePhrases = roleCategory ? getRoleCategoryProfile(roleCategory).domainKeywordsZh : [];
  const orderedPhrases = Array.from(new Set([...rolePhrases, ...ALL_DOMAIN_ZH_PHRASES]));
  for (const phrase of orderedPhrases) {
    if (cleaned.includes(phrase)) {
      candidates.push(phrase);
    }
  }

  // Deduplicate case-insensitively while preserving canonical display casing
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const item of candidates) {
    const lower = item.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      unique.push(item);
    }
  }
  return unique.slice(0, 20);
}

export function buildEvidenceCorporaFromResume(doc: ResumeDocument): {
  fullCorpus: string;
  experienceCorpus: string;
  skillsSummaryCorpus: string;
} {
  const experienceParts = [
    ...doc.experience.flatMap((e) => [
      e.company,
      e.role,
      e.department,
      ...e.techStack,
      ...e.bullets.map((b) => b.text),
    ]),
    ...doc.projects.flatMap((p) => [
      p.name,
      p.role,
      p.summary,
      ...p.techStack,
      ...p.bullets.map((b) => b.text),
    ]),
  ];
  const skillsSummaryParts = [
    doc.basics.fullName,
    doc.basics.headline,
    doc.basics.summary,
    ...doc.skills.flatMap((s) => [s.category, ...s.items]),
    ...doc.education.flatMap((ed) => [ed.school, ed.degree, ed.major, ed.honors]),
    ...doc.certifications,
    ...(doc.customSections || []).flatMap((cs) => [cs.title, ...cs.items]),
  ];
  const experienceCorpus = experienceParts.join(' \n ').toLowerCase();
  const skillsSummaryCorpus = skillsSummaryParts.join(' \n ').toLowerCase();
  return {
    fullCorpus: `${experienceCorpus} \n ${skillsSummaryCorpus}`,
    experienceCorpus,
    skillsSummaryCorpus,
  };
}

export function buildCorpusFromResume(doc: ResumeDocument): string {
  return buildEvidenceCorporaFromResume(doc).fullCorpus;
}

export function composeCoachingDraft(
  framework: MethodologyFramework,
  inputs: Record<string, string>,
  locale: 'zh-CN' | 'en-US' | 'bilingual' = 'zh-CN'
): string {
  if (locale === 'en-US') {
    if (framework === 'XYZ') {
      const x = (inputs.x || '').trim() || '[Core objective]';
      const y = (inputs.y || '').trim() || '[Technical approach]';
      const z = (inputs.z || '').trim() || '[Measurable metric, e.g. -40% latency]';
      return `Spearheaded ${x} by implementing ${y}, achieving ${z}.`;
    }
    if (framework === 'STAR') {
      const st = (inputs.st || '').trim() || '[Business bottleneck]';
      const a = (inputs.a || '').trim() || '[Key actions led]';
      const r = (inputs.r || '').trim() || '[Quantified outcome]';
      return `Addressed ${st} by leading ${a}, delivering ${r}.`;
    }
    if (framework === 'CAR') {
      const c = (inputs.c || '').trim() || '[System constraint]';
      const a = (inputs.a || '').trim() || '[Architectural overhaul]';
      const r = (inputs.r || '').trim() || '[Reliability/perf gain]';
      return `Overcame ${c} through ${a}, resulting in ${r}.`;
    }
    const role = (inputs.role || '').trim() || '[Target role]';
    const keywords = (inputs.keywords || '').trim() || '[Core stack]';
    const proof = (inputs.proof || '').trim() || '[Production impact]';
    return `Applied ${keywords} for ${role} initiatives, delivering ${proof}.`;
  }
  if (framework === 'XYZ') {
    const x = (inputs.x || '').trim() || '[核心交付目标]';
    const y = (inputs.y || '').trim() || '[关键技术方案与手段]';
    const z = (inputs.z || '').trim() || '[待补充量化指标: 如耗时降低 X% / 转化提升 Y%]';
    return `主导${x.replace(/^主导/, '')}，通过${y.replace(/^通过/, '')}，实现${z.replace(/^实现/, '')}。`;
  }
  if (framework === 'STAR') {
    const st = (inputs.st || '').trim() || '[业务痛点与目标]';
    const a = (inputs.a || '').trim() || '[个人主导的核心动作]';
    const r = (inputs.r || '').trim() || '[待补充量化结果: 如效率提升 X%]';
    return `针对${st.replace(/^针对/, '')}，主导${a.replace(/^主导/, '')}，最终${r}。`;
  }
  if (framework === 'CAR') {
    const c = (inputs.c || '').trim() || '[核心瓶颈或线上挑战]';
    const a = (inputs.a || '').trim() || '[根因分析与架构改造动作]';
    const r = (inputs.r || '').trim() || '[待补充稳定性/性能收益指标]';
    return `面对${c.replace(/^面对/, '')}，实施${a.replace(/^实施/, '')}，达成${r}。`;
  }
  const role = (inputs.role || '').trim() || '[目标岗位]';
  const keywords = (inputs.keywords || '').trim() || '[核心硬技能关键词]';
  const proof = (inputs.proof || '').trim() || '[核心落地场景与业务成果]';
  return `面向${role}方向，深入应用 ${keywords}，${proof}。`;
}

/**
 * Pure deterministic 6-dimension audit engine, differentiated by CareerStage x RoleCategory.
 * Guaranteed 100% reproducible output for identical ResumeDocument inputs.
 */
export function auditResumeDocument(rawDoc: ResumeDocument): ResumeAuditReport {
  const doc = normalizeResumeDocument(resolveLocalizedResumeView(rawDoc));
  const profile = doc.targetProfile || DEFAULT_TARGET_PROFILE;
  const stageProfile = getCareerStageProfile(profile.careerStage);
  const roleProfile = getRoleCategoryProfile(profile.roleCategory);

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

  const bulletDiagnostics: BulletDiagnosticItem[] = [];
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

  const isMostlyEnglish = (text: string): boolean => {
    const latin = (text.match(/[A-Za-z]/g) || []).length;
    const cjk = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
    return latin > cjk * 2 && latin >= 20;
  };

  for (const item of allBullets) {
    const trimmed = item.text.trim();
    const lowerTrimmed = trimmed.toLowerCase();
    // Match weak verbs strictly at sentence start (allowing optional prefix like "主要/日常/独立/在团队中")
    const openingLead = lowerTrimmed.replace(/^(?:主要|日常|独立|在项目[中内]|在团队[中内])\s*/, '');
    const hasMetric = METRIC_REGEX.test(trimmed);
    const weakVerbMatched = WEAK_OPENING_PATTERNS.find((w) => {
      const lw = w.toLowerCase();
      return lowerTrimmed.startsWith(lw) || openingLead.startsWith(lw);
    });
    const startsWithWeakVerb = Boolean(weakVerbMatched);
    const hasActionVerb = combinedStrongVerbs.some((v) =>
      lowerTrimmed.includes(v.toLowerCase())
    );
    const vagueMatched = VAGUE_FILLER_WORDS.filter((w) => trimmed.includes(w));

    let lengthStatus: BulletDiagnosticItem['lengthStatus'] = 'optimal';
    const isZhBullet = isPredominantlyChinese(trimmed) || doc.locale === 'zh-CN';
    if (!isZhBullet && (isMostlyEnglish(trimmed) || doc.locale === 'en-US')) {
      const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
      lengthStatus = wordCount < 10 ? 'too-short' : wordCount > 48 ? 'too-long' : 'optimal';
    } else {
      const charLen = trimmed.length;
      lengthStatus = charLen < 26 ? 'too-short' : charLen > 125 ? 'too-long' : 'optimal';
    }

    const issues: string[] = [];
    let bulletScore = 100;

    if (startsWithWeakVerb) {
      bulletScore -= 24;
      issues.push(
        `以被动弱动词「${weakVerbMatched}」起笔，建议替换为具体专业执行动词（重构、构建、优化、拆解、推进等）；原句无带队证据时严禁升级为「主导/统筹」`
      );
    } else if (!hasActionVerb) {
      bulletScore -= 12;
      issues.push(
        `缺少高力度行动动词（${roleProfile.label}常用：${roleProfile.extraStrongVerbs.slice(0, 4).join('、')}）`
      );
    }

    if (!hasMetric) {
      bulletScore -= profile.roleCategory === 'design' ? 18 : 28;
      issues.push(`缺少可验证成果指标（${roleProfile.kpiPlaceholderHint}）`);
    }

    if (vagueMatched.length > 0) {
      bulletScore -= 12;
      issues.push(`含主观模糊词（${vagueMatched.join('、')}），建议替换为精确数据基线`);
    }

    if (lengthStatus === 'too-short') {
      bulletScore -= 15;
      issues.push('信息密度偏低，未完整交代「手段（Y/Action）+ 结果（Z/Result）」');
    } else if (lengthStatus === 'too-long') {
      bulletScore -= 10;
      issues.push('单条偏长易形成阅读视觉墙，建议拆分为两条独立要点');
    }

    const suggestion =
      issues.length === 0
        ? `结构扎实，符合${roleProfile.label}的 ${recommendedMethodology} 表达规范。`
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
      module: '基础信息',
      message: '姓名、邮箱或电话缺失，ATS 解析器将无法建立候选人主档案',
      fixHint: '在「基础信息与总结」模块补全真实姓名、常用邮箱与手机号。',
      targetRef: { section: 'basics' },
    });
  }
  if (doc.basics.summary.length < 35) {
    atsScore -= 12;
    checklist.push({
      id: 'ats-summary',
      severity: 'medium',
      module: '个人总结',
      message: '个人优势总结过短，不利于首屏 6 秒建立职级与方向定位',
      fixHint: `用 2–3 句话概括「${stageProfile.shortLabel}定位 + 核心专长 + 1–2 个量化里程碑」。`,
      targetRef: { section: 'basics' },
    });
  }
  if (doc.experience.length === 0 && doc.projects.length === 0) {
    atsScore -= 35;
    checklist.push({
      id: 'ats-exp-empty',
      severity: 'high',
      module: '核心经历',
      message: '工作经历与项目经历均为空',
      fixHint: '至少添加 1–2 段核心工作/实习或代表性项目经历。',
      targetRef: { section: 'experience' },
    });
  }
  if (doc.skills.length === 0) {
    atsScore -= 12;
    checklist.push({
      id: 'ats-skills-empty',
      severity: 'medium',
      module: '专业技能',
      message: '缺少结构化技能分类矩阵，降低 ATS 硬技能检索召回率',
      fixHint: '使用技能树选择器按领域分组列出标准专业名词。',
      targetRef: { section: 'skills' },
    });
  }
  if (doc.education.length === 0) {
    atsScore -= 10;
    if (profile.careerStage === 'campus-grad' || profile.careerStage === 'campus-intern') {
      checklist.push({
        id: 'campus-edu-missing',
        severity: 'high',
        module: '校招教育背景',
        message: '校招/实习求职状态下缺少教育背景与毕业届别',
        fixHint: '尽快补齐院校、学历、专业、起止年月与 GPA/荣誉。',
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
      module: '作品集链接',
      message: `${roleProfile.label}岗位缺少个人作品集链接，初筛通过率会显著受损`,
      fixHint: '在基础信息补充作品集 URL（如 Figma/Behance/个人站点）。',
      targetRef: { section: 'basics' },
    });
  }

  // Old-resume redundant personal info & cliché self-evaluation check
  const basicsText = `${doc.basics.summary} ${doc.basics.headline}`;
  const notesText = `${doc.unmappedNotes || ''} ${(doc.customSections || []).flatMap((c) => c.items).join(' ')}`;
  const rawAllText = `${basicsText} ${notesText}`;
  if (REDUNDANT_PERSONAL_PATTERNS.some((rx) => rx.test(rawAllText))) {
    const inBasics = REDUNDANT_PERSONAL_PATTERNS.some((rx) => rx.test(basicsText));
    atsScore -= 6;
    checklist.push({
      id: 'old-resume-redundant-personal',
      severity: 'medium',
      module: '老简历冗余项',
      message: '检测到政治面貌、婚育、民族、籍贯或期望薪资等低价值个人信息',
      fixHint: inBasics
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
      module: '空洞自我评价',
      message: `个人总结含套话（${matchedCliches.slice(0, 3).join('、')}），缺乏事实证据支撑`,
      fixHint: '删除空泛形容词，改为「年限 + 领域 + 代表性量化项目产出」。',
      targetRef: { section: 'basics' },
    });
  }

  // Timeline audit: gaps, reversed dates, non-chronological ordering, short stints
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
        module: '时间轴异常',
        message: `「${item.exp.company}」起止时间倒挂（${item.exp.startDate} > ${item.exp.endDate}）`,
        fixHint: '修正该段经历的开始与结束年月。',
        targetRef: { section: 'experience', itemId: item.exp.id },
      });
    }
  }

  for (let i = 0; i < parsedTimeline.length - 1; i++) {
    const newer = parsedTimeline[i];
    const older = parsedTimeline[i + 1];
    if (newer.startIdx !== null && older.startIdx !== null && older.endIdx !== null) {
      if (newer.startIdx < older.startIdx) {
        checklist.push({
          id: `timeline-order-${newer.exp.id}`,
          severity: 'medium',
          module: '时间倒序规范',
          message: `经历排序未严格按时间倒序（${newer.exp.company} 早于 ${older.exp.company}）`,
          fixHint: '招聘官默认自上而下阅读最近经历，请将最新工作调整至最前。',
          targetRef: { section: 'experience', itemId: newer.exp.id },
        });
      }
      const gapMonths = newer.startIdx - older.endIdx;
      if (gapMonths > 4) {
        checklist.push({
          id: `timeline-gap-${newer.exp.id}`,
          severity: profile.careerStage === 'career-gap' ? 'high' : 'medium',
          module: '时间断层预警',
          message: `「${older.exp.company}」与「${newer.exp.company}」之间存在约 ${gapMonths} 个月空窗断层`,
          fixHint: '建议在项目经历或技能认证中补充空窗期独立项目/开源/进修产出，正面证明持续成长。',
          targetRef: { section: 'projects' },
        });
      }
    }
  }

  // Career-stage specific alerts
  if (parsedTimeline.length > 0) {
    const latest = parsedTimeline[0];
    const nowIdx = new Date().getFullYear() * 12 + (new Date().getMonth() + 1);
    const isLatestCurrent = latest.exp.endDate === '至今';

    if (
      (profile.careerStage === 'employed-active' || profile.careerStage === 'employed-passive') &&
      !isLatestCurrent &&
      latest.endIdx !== null &&
      nowIdx - latest.endIdx >= 3
    ) {
      checklist.push({
        id: 'stage-employed-date-mismatch',
        severity: 'medium',
        module: '求职状态一致性',
        message: `当前求职状态为「${stageProfile.shortLabel}」，但最近一段经历结束于 ${latest.exp.endDate}`,
        fixHint: '若仍在职请将结束时间设为「至今」；若已离职请将求职状态切换为「已离职 / 空窗期复出」以启用对应策略。',
        targetRef: { section: 'target' },
      });
    }

    if (
      (profile.careerStage === 'career-gap' ||
        profile.careerStage === 'unemployed-immediate' ||
        profile.strategyFocus.includes('gap-mitigation')) &&
      latest.endIdx !== null &&
      !isLatestCurrent &&
      nowIdx - latest.endIdx >= 3
    ) {
      const hasRecentProject = doc.projects.some((p) => {
        const pEnd = parseDateToMonthIndex(p.endDate);
        return pEnd !== null && pEnd >= latest.endIdx!;
      });
      if (!hasRecentProject) {
        checklist.push({
          id: 'gap-no-recent-output',
          severity: 'high',
          module: '空窗期对冲策略',
          message: `距上一段经历结束已约 ${nowIdx - latest.endIdx} 个月，尚未展示空窗期间的独立项目/开源或认证`,
          fixHint: '新增 1 段开源项目、作品集或专业认证（时间覆盖空窗期），并在摘要注明「可随时到岗」。',
          targetRef: { section: 'projects' },
        });
      }
    }

    // Consecutive short stints warning for experienced hires
    const shortFullTimeStints = parsedTimeline.filter(
      (t) =>
        t.exp.employmentType !== 'internship' &&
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
        module: '稳定性风险提示',
        message: `检测到 ${shortFullTimeStints.length} 段不足 12 个月的全职经历，面试官大概率追问稳定性`,
        fixHint: '强化每段短经历的独立里程碑与完整交付闭环，或合并同集团内部转岗经历。',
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
      module: '模块顺序策略',
      message: '当前为校招/实习状态，但「教育背景」排在靠后位置',
      fixHint: '建议在「求职定位」点击一键同步校招模块顺序，将教育背景置顶。',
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
      module: '模块顺序策略',
      message: '社招/管理状态建议将「个人总结与工作经历」置顶，教育背景放至后半段',
      fixHint: '在「模板与印前」调整分区顺序，首屏优先展示核心战功。',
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
      module: '在职信息脱敏',
      message: '在职看机会模式下检测到敏感绝对财务数字，存在泄露雇主商业机密风险',
      fixHint: '建议将具体绝对营收/客户金额脱敏为相对增长比例（如同比提升 X%）或量级区间（千万级）。',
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
        module: '转岗模块前置',
        message: '跨行/转岗策略下建议将「专业技能」或「目标岗实战项目」前置到旧行业经历之前',
        fixHint: '在「求职定位」点击「一键同步推荐模板与模块顺序」，强化可迁移能力首屏呈现。',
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
        module: '到岗优势提示',
        message: '离职求职状态下未明示「可随时到岗」，错失急招岗位的速度加分项',
        fixHint: '在职业头衔、个人总结或到岗状态中简洁注明「可随时到岗」。',
        targetRef: { section: 'target' },
      });
    }
  }

  // Architecture depth check when focused or targeting Staff/Lead
  if (
    profile.strategyFocus.includes('architecture-depth') ||
    profile.roleLevel === 'staff-lead'
  ) {
    const corp = buildCorpusFromResume(doc);
    if (!/(架构|重构|并发|延迟|p99|吞吐|瓶颈|容灾|治理|规范|组件库|解耦|高可用|qps|lcp|inp)/i.test(corp)) {
      checklist.push({
        id: 'focus-architecture-depth',
        severity: 'medium',
        module: '架构与深度证据',
        message: '当前定位强调「技术/架构深度」或 Staff/Lead 职级，但正文缺少系统瓶颈与架构治理词',
        fixHint: '使用 CAR 法则补写 1–2 条复杂约束下的根因剖析与架构演进成果。',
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
      module: '校招亮点缺失',
      message: '校招/实习模式下教育背景未填写 GPA/排名或奖学金/竞赛荣誉',
      fixHint: '若成绩在专业前 30% 或有竞赛/奖学金经历，请补充至教育背景增强首屏竞争力。',
      targetRef: { section: 'education' },
    });
  }

  // Management scope check (also triggered by director-exec roleLevel or leadership-scope focus)
  if (
    profile.careerStage === 'management-upgrade' ||
    profile.roleCategory === 'management' ||
    profile.roleLevel === 'director-exec' ||
    profile.strategyFocus.includes('leadership-scope')
  ) {
    const corp = buildCorpusFromResume(doc);
    if (!/(人团队|带队|\d+\s*人|产线|业务线|p&l|损益|预算|梯队|总监|负责人)/i.test(corp)) {
      checklist.push({
        id: 'mgmt-scope-missing',
        severity: 'high',
        module: '管理半径缺失',
        message: '管理/高管定位下未检出团队规模、跨线统筹范围或商业损益（P&L）描述',
        fixHint: '在个人总结和最近一段经历明确写清管理人数、汇报线与所负责业务的商业盘子。',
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
      module: '量化成果',
      message: `当前仅 ${quantifiedCount}/${totalBulletsCount} 条经历含有效量化指标（${Math.round(quantificationRatio * 100)}%），低于「${stageProfile.shortLabel} · ${roleProfile.label}」建议线 ${targetPercent}%`,
      fixHint: `点击定位待优化条目，补充「${roleProfile.kpiPlaceholderHint}」。`,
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
      module: '动词力度',
      message: `检测到 ${weakVerbBullets.length} 条经历以「${weakVerbBullets[0].weakVerbMatched}」等被动流水账词汇起笔`,
      fixHint: `替换为「${roleProfile.extraStrongVerbs.slice(0, 5).join('/')}」，直接体现个人贡献边界。`,
      targetRef: {
        section: weakVerbBullets[0].section,
        bulletId: weakVerbBullets[0].bulletId,
      },
    });
  }

  let repeatedOpeningMessage: string | undefined;
  if (dominantOpening) {
    const { bullet, opening } = dominantOpening[0];
    const isEn = doc.locale === 'en-US';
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
      module: 'A4 篇幅均衡',
      message: `预计 A4 单页填充率约 ${estimatedPageFillPercent}%，下半页留白偏多`,
      fixHint: '可补充核心项目细节要点，或在「模板与印前」切换为「舒展行距」。',
      targetRef: { section: 'layout' },
    });
  } else if (estimatedPageFillPercent > maxAllowedFill) {
    pageFitStatus = 'overflow-risk';
    layoutScore = 72;
    checklist.push({
      id: 'layout-overflow',
      severity: profile.careerStage.startsWith('campus') ? 'high' : 'medium',
      module: 'A4 篇幅均衡',
      message: `预计篇幅占比 ${estimatedPageFillPercent}%，超出当前策略建议上限（${maxAllowedFill}%）`,
      fixHint: '建议在排版中切换「紧凑一页纸」或精简早期次要经历要点。',
      targetRef: { section: 'layout' },
    });
  }

  // 6. 3-Layer Differentiated JD Alignment Score
  const { mustText, niceText } = splitJdPrioritySegments(doc.targetJd);
  const mustHaveKeywords = extractJdKeywords(mustText, profile.roleCategory).slice(0, 14);
  const niceRaw = extractJdKeywords(niceText, profile.roleCategory);
  const mustLowerSet = new Set(mustHaveKeywords.map((k) => k.toLowerCase()));
  const niceToHaveKeywords = niceRaw
    .filter((k) => !mustLowerSet.has(k.toLowerCase()))
    .slice(0, 6);

  const extractedKeywords = [...mustHaveKeywords, ...niceToHaveKeywords];
  const { fullCorpus, experienceCorpus } = buildEvidenceCorporaFromResume(doc);

  const evidenceDetails: JdKeywordDetail[] = extractedKeywords.map((kw) => {
    const tier = mustLowerSet.has(kw.toLowerCase()) ? 'must-have' : 'nice-to-have';
    const inExp = matchesKeywordWithSynonyms(experienceCorpus, kw, profile.roleCategory);
    const inAny = inExp || matchesKeywordWithSynonyms(fullCorpus, kw, profile.roleCategory);
    return {
      keyword: kw,
      tier,
      evidenceLevel: inExp ? 'experience-proven' : inAny ? 'skills-only' : 'missing',
    };
  });

  const matchedKeywords = evidenceDetails
    .filter((d) => d.evidenceLevel !== 'missing')
    .map((d) => d.keyword);
  const missingKeywords = evidenceDetails
    .filter((d) => d.evidenceLevel === 'missing')
    .map((d) => d.keyword);

  const hasTargetJd = extractedKeywords.length > 0;
  const coverageRate = hasTargetJd
    ? Math.round((matchedKeywords.length / extractedKeywords.length) * 100)
    : 0;

  let jdScore = 78;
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
      module: '目标 JD 必备缺口',
      message: `目标 JD 必备能力中缺失 ${missingMustHave.length} 项：${missingMustHave.slice(0, 5).join('、')}`,
      fixHint: '若确实具备真实项目经验，请优先写入工作/项目经历正文（正文实证得分高于仅堆在技能栏）。',
      targetRef: { section: 'target' },
    });
  } else if (hasTargetJd && missingKeywords.length > 0) {
    checklist.push({
      id: 'jd-missing-nice',
      severity: 'low',
      module: '目标 JD 加分项',
      message: `加分能力词尚未体现：${missingKeywords.slice(0, 4).join('、')}`,
      fixHint: '可在对应项目或技能矩阵中补充相关真实经历以拉高区分度。',
      targetRef: { section: 'skills' },
    });
  } else if (!hasTargetJd) {
    checklist.push({
      id: 'jd-empty',
      severity: 'low',
      module: '目标 JD 匹配',
      message: '尚未粘贴目标岗位 JD，当前仅按岗位画像执行通用体检',
      fixHint: '在「求职定位 & JD 对齐」粘贴完整招聘 JD，即可开启必备/加分三层精准诊断。',
      targetRef: { section: 'target' },
    });
  }

  const rawQuantPercent = Math.round(quantificationRatio * 100);
  const weights = stageProfile.dimensionWeights;
  const dimensions: DimensionScore[] = [
    {
      key: 'ats',
      label: 'ATS 与结构完整度',
      score: Math.max(0, atsScore),
      weight: weights.ats,
      summary: atsScore >= 90 ? '核心分区齐全，无时间轴/冗余硬伤' : '部分关键分区、时间轴或老简历冗余项待清理',
    },
    {
      key: 'methodology',
      label: `${recommendedMethodology} 结构深度`,
      score: avgBulletScore,
      weight: weights.methodology,
      summary: `共扫描 ${totalBulletsCount} 条经历要点，结构均分 ${avgBulletScore} 分`,
    },
    {
      key: 'quantification',
      label: '量化指标密度',
      score: quantificationScore,
      weight: weights.quantification,
      summary:
        totalBulletsCount === 0
          ? `暂无经历要点 · 目标 ≥ ${targetPercent}% · 折合 ${quantificationScore} 分`
          : `原始量化率 ${rawQuantPercent}%（${quantifiedCount}/${totalBulletsCount} 条）· 目标 ≥ ${targetPercent}% · 折合 ${quantificationScore} 分`,
      rawPercent: rawQuantPercent,
      targetPercent,
      quantifiedCount,
      totalCount: totalBulletsCount,
    },
    {
      key: 'verbs',
      label: '行动动词力度',
      score: verbScore,
      weight: weights.verbs,
      summary: repeatedOpeningMessage ?? (
        weakVerbBullets.length === 0
          ? '全部要点均采用主动高价值动词起笔'
          : `发现 ${weakVerbBullets.length} 处「负责/参与」等弱起笔表达`
      ),
    },
    {
      key: 'layout',
      label: 'A4 版面均衡度',
      score: layoutScore,
      weight: weights.layout,
      summary: `预计容量占比 ${estimatedPageFillPercent}%（上限 ${maxAllowedFill}%）`,
    },
    {
      key: 'jdAlignment',
      label: '岗位 JD 契合度',
      score: jdScore,
      weight: weights.jdAlignment,
      summary: hasTargetJd
        ? `命中 ${matchedKeywords.length}/${extractedKeywords.length} 词（必备缺口 ${missingMustHave.length} 项）`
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
    appliedStrategySummary: `${stageProfile.shortLabel} × ${roleProfile.label}${
      profile.targetIndustry ? `（${profile.targetIndustry}）` : ''
    } · 推荐 ${recommendedMethodology} · 量化达标线 ${targetPercent}%`,
    recommendedMethodology,
    dimensions,
    bulletDiagnostics,
    jdMatch: {
      hasTargetJd,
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
