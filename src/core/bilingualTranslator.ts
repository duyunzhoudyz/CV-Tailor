import {
  EnglishTranslationBlockMeta,
  EnglishTranslationOverlay,
  EnglishTranslationOverlaySchema,
  ResumeDocument,
  computeDeterministicHash,
  createStableId,
  getResumeContentFingerprint,
  normalizeDateToken,
} from './resumeSchema';
import { ByokClientError, ByokConfig, invokeByokModel, isOfficialDeepSeekEndpoint } from '../byok/byokClient';
import { extractBalancedJsonObject } from '../byok/jsonExtractor';
import { buildUntrustedDataGuardEn, sanitizeUntrustedText, stripUntrustedFenceTags, wrapUntrustedData } from '../byok/promptSecurity';

export interface EnglishTranslationStatus {
  hasOverlay: boolean;
  isComplete: boolean;
  isStale: boolean;
  staleBlockIds: string[];
  lockedBlockIds: string[];
  totalBlockCount: number;
  coveredBlockCount: number;
}

export interface IncrementalTranslationResult {
  overlay: EnglishTranslationOverlay;
  translatedBlockIds: string[];
  pendingBlockIds: string[];
  skippedLockedBlockIds: string[];
  reusedBlockIds: string[];
  warnings: string[];
  didInvokeModel: boolean;
  interruptedBy?: ByokClientError['code'];
}

const PREFIX = { experience: 'exp', projects: 'proj', skills: 'skill', education: 'edu', customSections: 'custom' } as const;
type Section = keyof typeof PREFIX;
type Bullet = { id: string; text: string };
const OFFICIAL_TERM_FIELDS = ['company', 'role', 'headline'] as const;
type SourceFields = Record<string, string | string[] | Bullet[] | null>;
type TranslationBlock =
  | { blockId: 'basics'; section: 'basics'; fields: SourceFields }
  | { blockId: 'certifications'; section: 'certifications'; fields: string[] }
  | { blockId: string; section: Section; id: string; fields: SourceFields };
type TranslatedFields = Record<string, string | string[] | Record<string, string>> | string[];

const READ_ONLY_FIELDS = new Set(['dateRange', 'employmentType', 'projectType']);
const HAN_SCRIPT = /\p{Script=Han}/u;
const own = (entry: Record<string, unknown> | undefined, key: string): unknown =>
  entry && Object.hasOwn(entry, key) ? entry[key] : undefined;
const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

function normalizedText(value: string): string {
  return stripUntrustedFenceTags(value).replace(/\s+/g, ' ').trim();
}

function collectTranslationBlocks(doc: ResumeDocument): TranslationBlock[] {
  const list = (items: string[]) => items.map(normalizedText).filter(Boolean);
  const bullets = (items: Bullet[]) => items.map(({ id, text }) => ({ id, text: normalizedText(text) })).filter((b) => b.text);
  const dateRange = (item: { startDate: string; endDate: string }) =>
    `${normalizedText(item.startDate)} - ${normalizedText(item.endDate)}`;
  const entries = {
    experience: doc.experience.map((exp) => ({
      id: exp.id,
      company: normalizedText(exp.company),
      role: normalizedText(exp.role),
      department: normalizedText(exp.department),
      location: normalizedText(exp.location),
      dateRange: dateRange(exp),
      employmentType: exp.employmentType,
      techStack: list(exp.techStack),
      bullets: bullets(exp.bullets),
    })),
    projects: doc.projects.map((project) => ({
      id: project.id,
      name: normalizedText(project.name),
      role: normalizedText(project.role),
      summary: normalizedText(project.summary),
      dateRange: dateRange(project),
      employmentType: null,
      projectType: project.projectType,
      techStack: list(project.techStack),
      bullets: bullets(project.bullets),
    })),
    skills: doc.skills.map((skill) => ({ id: skill.id, category: normalizedText(skill.category), items: list(skill.items) })),
    education: doc.education.map((edu) => ({
      id: edu.id,
      school: normalizedText(edu.school),
      degree: normalizedText(edu.degree),
      major: normalizedText(edu.major),
      location: normalizedText(edu.location),
      gpa: normalizedText(edu.gpa),
      honors: normalizedText(edu.honors),
    })),
  };
  const blocks: TranslationBlock[] = [{
    blockId: 'basics',
    section: 'basics',
    fields: {
      fullName: normalizedText(doc.basics.fullName),
      headline: normalizedText(doc.basics.headline),
      location: normalizedText(doc.basics.location),
      yearsOfExperience: normalizedText(doc.basics.yearsOfExperience),
      summary: normalizedText(doc.basics.summary),
    },
  }];
  for (const section of Object.keys(entries) as Array<keyof typeof entries>) {
    for (const { id, ...fields } of entries[section]) {
      blocks.push({ blockId: `${PREFIX[section]}:${id}`, section, id, fields });
    }
  }
  const certifications = list(doc.certifications);
  if (certifications.length) blocks.push({ blockId: 'certifications', section: 'certifications', fields: certifications });
  for (const section of doc.customSections ?? []) {
    blocks.push({
      blockId: `custom:${section.id}`, section: 'customSections', id: section.id,
      fields: { title: normalizedText(section.title), items: list(section.items) },
    });
  }
  return blocks;
}

function serializeTranslationBlocks(blocks: TranslationBlock[], fieldCaps?: [number, number, number]): string {
  const trimmed = (value: string, key: string) => {
    if (!fieldCaps || READ_ONLY_FIELDS.has(key)) return value;
    const [summary, bullet, item] = fieldCaps;
    return sanitizeUntrustedText(value, key === 'summary' ? summary : key === 'bullets' ? bullet : item);
  };
  const payload: Record<string, unknown> = {};
  const groups: Partial<Record<Section, unknown[]>> = {};
  for (const block of blocks) {
    if (block.section === 'certifications') {
      payload.certifications = block.fields.map((item) => trimmed(item, 'items'));
      continue;
    }
    const fields = fieldCaps ? Object.fromEntries(Object.entries(block.fields).map(([key, value]) => [key,
      typeof value === 'string' ? trimmed(value, key) : Array.isArray(value)
        ? value.map((item) => typeof item === 'string' ? trimmed(item, key) : { ...item, text: trimmed(item.text, key) })
        : value,
    ])) : block.fields;
    if ('id' in block) {
      const group = groups[block.section] ?? (groups[block.section] = []);
      group.push({ id: block.id, ...fields });
      payload[block.section] = group;
    } else {
      payload.basics = fields;
    }
  }
  return JSON.stringify(payload, null, 2);
}

/** Builds a bounded, syntactically complete payload for callers that need a text preview. */
export function buildBilingualTranslationPayloadJson(doc: ResumeDocument, maxJsonChars = 28000): string {
  const blocks = collectTranslationBlocks(doc);
  const tiers: Array<[number, number, number]> = [[2000, 1000, 200], [1000, 480, 120], [600, 240, 80], [320, 120, 60]];
  let json = serializeTranslationBlocks(blocks, tiers[0]);
  for (const caps of tiers.slice(1)) {
    if (json.length <= maxJsonChars) break;
    json = serializeTranslationBlocks(blocks, caps);
  }
  return json;
}

const MEASURE_UNITS: Array<[string, RegExp]> = [
  ['pp', /^(?:个百分点|百分点|percentage\s+points?\b|pp\b)/i],
  ['%', /^(?:%|percent\b|per\s+cent\b)/i],
  ['‰', /^(?:‰|per\s+mille\b)/i],
  ['ms', /^(?:毫秒|ms\b|milliseconds?\b)/i],
  ['µs', /^(?:微秒|[μµu]s\b|microseconds?\b)/i],
  ['s', /^(?:秒|s\b|secs?\b|seconds?\b)/i],
  ['min', /^(?:分钟|min(?:ute)?s?\b)/i],
  ['h', /^(?:小时|hrs?\b|hours?\b|h\b)/i],
  ['y', /^(?:年|years?\b|yrs?\b)/i],
  ['month', /^(?:个?月|months?\b)/i],
  ['d', /^(?:天|days?\b)/i],
  ['x', /^(?:倍|[x×](?![a-z])|times\b)/i],
  ['QPS', /^(?:QPS\b|queries\s+per\s+second\b)/i],
  ['RPS', /^(?:RPS\b|requests\s+per\s+second\b)/i],
  ['TPS', /^(?:TPS\b|transactions\s+per\s+second\b)/i],
  ['CNY', /^(?:元|人民币|[¥￥]|CNY\b|RMB\b)/i],
  ['USD', /^(?:美元|美金|\$|USD\b|(?:US\s+)?dollars?\b)/i],
  ['EUR', /^(?:欧元|€|EUR\b|euros?\b)/i],
  ['GBP', /^(?:英镑|£|GBP\b|pounds?\s+sterling\b)/i],
  ['bp', /^(?:基点|bps?\b|basis\s+points?\b)/i],
];
const SCALES: Array<[number, RegExp]> = [
  [9, /^(?:十亿|billion\b|bn\b)/i], [8, /^亿/], [7, /^千万/],
  [6, /^(?:百万|million\b|m\b)/i], [4, /^万/], [3, /^(?:thousand\b|k\b)/i],
];
const PREFIX_UNITS: Record<string, string> = { '$': 'USD', '¥': 'CNY', '€': 'EUR', '£': 'GBP', RMB: 'CNY', '百分之': '%' };

function matchedUnit(text: string): string | undefined {
  if (text[0] === '#') return text.match(/^#[a-z-]+/)?.[0];
  return MEASURE_UNITS.find(([, pattern]) => pattern.test(text))?.[0] ??
    text.match(/^(?:[KMGT]?B(?:\/s)?|[KMGT]bps)\b/)?.[0];
}

const ZH_DIGITS = '零一二三四五六七八九';
const toArabicDigit = (digit: string) => String(ZH_DIGITS.indexOf(digit));
const ZH_SMALL_UNITS: Record<string, number> = { 十: 10, 百: 100, 千: 1000 };
const CHINESE_SCALE = /^(?:十亿|亿|千万|百万|万)/;
const CHINESE_COUNT_UNIT = /^(?:次|个|名|位|人|户|件|条|项|笔|份|台|套|组|家|单|字|用户|客户|请求|事件|记录|订单)/;
const MONEY_CONTEXT = /美元|美金|营收|收入|销售额|融资|估值|预算|金额|成本|支出|利润|经费|回款|交易额|\b(?:GMV|ARR)\b/i;
const CLAUSE_BREAK = /[，,。；;！？!?\r\n]/;
const ORDINALS: Record<string, string> = { first: '1', second: '2', third: '3', secondary: '2', tertiary: '3', i: '1', ii: '2', iii: '3' };
const rankNumber = (rank: string) => ORDINALS[rank.toLowerCase()] ?? (/^\d/.test(rank) ? rank[0] : toArabicDigit(rank));
const CREDENTIALS = [
  ['constructor', '建造师', 'constructor|construction engineer'],
  ['architect', '建筑师', 'architect'],
  ['structural-engineer', '结构工程师', 'structural engineer'],
  ['teacher', '教师', 'teacher'],
  ['technician', '技师', 'technician'],
].map(([unit, zh, en]) => ({
  unit,
  zh: new RegExp(`([一二12])\\s*[级級]\\s*(?:注册\\s*)?${zh}`, 'g'),
  en: new RegExp(`\\b(?:(first|second)[ -]class|(?:class|level|grade)[ -]*(II?|[12]))\\s+(?:registered\\s+)?(?:${en})\\b`, 'gi'),
}));
const METRIC_LABELS: ReadonlyArray<readonly [string, RegExp]> = [
  ['net-margin', /净利(?:润)?率|\bnet (?:profit )?margin\b/gi],
  ['npl', /不良(?:贷款)?率|\b(?:NPL(?:\s+(?:ratio|rate))?|non[- ]performing loans?\s+(?:ratio|rate))\b/gi],
  ['gross-margin', /毛利(?:润)?率|\bgross (?:profit )?margin\b/gi],
  ['conversion', /转化率|\bconversion rate\b/gi],
];
const METRIC_LIST_JOIN = /^(?:\s*[,，、]\s*(?:(?:and|or)\s+)?|\s*(?:与|和|及|以及)\s*|\s+(?:and|or)\s+)$/i;
const FACT_NUMBER = String.raw`[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const COMPARISON_VALUE = String.raw`${FACT_NUMBER}(?:\s*(?:[a-zµμ]+\b|[%‰]|毫秒|秒|分钟|小时|天|年|倍|个百分点|元))?`;
const FORWARD_COMPARISON = new RegExp(String.raw`(?:从|由)\s*${COMPARISON_VALUE}\s*(?:(?:下?降|上?升|减|降低|增加|提升|缩短|延长|减少)?[到至])\s*${FACT_NUMBER}`);
const REVERSED_COMPARISON = new RegExp(String.raw`\bto\s+${COMPARISON_VALUE}\s+from\s+${FACT_NUMBER}`, 'i');
const HOSPITAL_TIER = String.raw`tertiary|secondary|top[ -]tier|(?:grade|tier|level)[ -]*(?:III|II|[23])`;
const HOSPITAL_GRADE = String.raw`(?:class|grade)[ -]+[ABC]`;
const HOSPITAL_LEVEL_FIRST = new RegExp(String.raw`\b(${HOSPITAL_TIER})[ -]*(?:class[ -]+|grade[ -]+)?([ABC])\b`, 'gi');
const HOSPITAL_GRADE_FIRST = new RegExp(String.raw`\b(${HOSPITAL_GRADE})[ -]+(${HOSPITAL_TIER})\b`, 'gi');
// Keep broad synonyms for identifying a source qualification, but require an explicit title to flag an unrelated addition.
const CREDENTIAL_IDENTITIES: ReadonlyArray<readonly [RegExp, RegExp, RegExp]> = [
  [/注册会计师|\bCPA\b(?!\s*(?:成本|投放|出价|低于|下降|[=<>\d]))/i, /\b(?:CPAs?|(?:(?:certified\s+)?public\s+|certified\s+)?accountants?)\b/gi, /\b(?:CPA\s+(?:certification|licen[cs]e)|certified\s+(?:public\s+)?accountants?)\b/i],
  [/教师资格|(?:特|[高一二三123])级教师/, /\b(?:certified\s+teachers?|teachers?|teaching|educators?)\b/gi, /\b(?:certified teachers?|teaching certificates?)\b/i],
  [/护士(?:执业|资格)|(?:注册|执业)护士|护师/, /\b(?:(?:registered\s+)?nurses?|nursing)\b/gi, /\b(?:registered|licensed) nurses?\b/i],
  [/执业医师(?!助理)|医师(?:执业|资格)|(?:主任|副主任|主治|住院)医师/, /\b(?:(?:licensed\s+)?physicians?(?!\s+assistants?\b)|medical practitioners?|doctors?)\b/gi, /\blicensed\s+(?:physicians?(?!\s+assistants?\b)|medical practitioners?|doctors?)\b/i],
  [/药师/, /\b(?:(?:licensed\s+)?pharmacists?)\b/gi, /\b(?:licensed|registered) pharmacists?\b/i],
  [/法律职业资格|法考|司法考试|律师/, /\b(?:bar|(?:licensed\s+)?lawyers?|(?:licensed\s+)?attorneys?|legal)\b/gi, /\b(?:licensed (?:lawyers?|attorneys?)|bar admission)\b/i],
  [/建造师|(?<!第)[一二]建(?![设設筑築造])/, /\b(?:(?:certified|licensed|registered)\s+)?(?:constructors?|construction engineers?)\b/gi, /\b(?:certified|licensed|registered) (?:constructors?|construction engineers?)\b/i],
  [/医师助理|医生助理/, /\bphysician assistants?\b/gi, /\bphysician assistants?\b/i],
];
const NEGATED_CREDENTIAL_PREFIX = /\b(?:not|without|no|non)\s+(?:an?\s+)?$/i;
const CURRENCY_CODE = /^(?:CNY|USD|EUR|GBP)$/;
type NumericFact = { value: string; unit: string; label?: string };

function normalizeRankTerms(text: string): string {
  const hospitalRank = (tier: string, grade: string) => {
    const level = tier.match(/(?:III|II|[23])$/i)?.[0] ?? (/^top/i.test(tier) ? '3' : tier);
    return `${rankNumber(level)}#hospital-${/甲|a/i.test(grade) ? 'a' : /乙|b/i.test(grade) ? 'b' : 'c'} `;
  };
  let normalized = text
    .replace(/([二三23])\s*[级級]\s*([甲乙丙])\s*等|([二三])\s*([甲乙丙])(?=\s*(?:综合|专科|教学|附属|中医|妇幼|儿童|肿瘤|口腔|人民医院|医院|医疗|临床|$|[),，。；;]))/g,
      (_, level, grade, shortLevel, shortGrade) => hospitalRank(level ?? shortLevel, grade ?? shortGrade))
    .replace(HOSPITAL_GRADE_FIRST, (_, grade, tier) => hospitalRank(tier, grade.at(-1)))
    .replace(HOSPITAL_LEVEL_FIRST, (_, tier, grade) => hospitalRank(tier, grade))
    .replace(/\b([23])([ABC])(?=\s+(?:[a-z-]+\s+){0,3}hospital\b)/gi, (_, tier, grade) => hospitalRank(tier, grade))
    .replace(/(?<!第)([一二])建(?![设設筑築造])/g, (_, rank: string) => `${rankNumber(rank)}#constructor `)
    .replace(/([一二三123特])等奖(?:学金)?/g, (_, rank: string) => `${rank === '特' ? '0' : rankNumber(rank)}#award `)
    .replace(/\b(first|second|third|1st|2nd|3rd)(?:[ -]+class)?[ -]+(?:prize|award|scholarship)\b/gi,
      (_, rank: string) => `${rankNumber(rank)}#award `)
    .replace(/\b(?:special|grand)[ -]+(?:prize|award|scholarship)\b/gi, '0#award ');
  for (const { unit, zh, en } of CREDENTIALS) {
    normalized = normalized
      .replace(zh, (_, rank: string) => `${rankNumber(rank)}#${unit} `)
      .replace(en, (_, ordinal, level) => `${rankNumber(ordinal ?? level)}#${unit} `);
  }
  return normalized;
}
const EXTRA_METRIC_UNIT = /^(?:[+℃℉°]|千克|公斤|千米|公里|米|秒钟|毫升|升|瓦|赫兹|[kcmµu]?g\b|(?:cm|mm|km|kg|ml|hz|khz|rpm|dpi|px)\b|(?:user|request|event|character|record|order|customer)s?\b)/i;

function expandChineseScaleNumber(value: string): string {
  let total = 0;
  let digit = 0;
  for (const char of value) {
    if (ZH_SMALL_UNITS[char]) {
      total += (digit || 1) * ZH_SMALL_UNITS[char];
      digit = 0;
    } else digit = digit * 10 + (char === '两' ? 2 : ZH_DIGITS.indexOf(char));
  }
  return String(total + digit);
}

const ENGLISH_YEAR_NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const ENGLISH_DECADES = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ENGLISH_YEARS = new RegExp(String.raw`\b(${ENGLISH_YEAR_NUMBERS.join('|')}|${ENGLISH_DECADES.join('|')})(?:[- ](${ENGLISH_YEAR_NUMBERS.slice(1, 10).join('|')}))?( and a half)?([ -]+years?\b)`, 'gi');

function normalizeYearCounts(text: string): string {
  return text
    .replace(/(?<![\d〇零一二两三四五六七八九十百千万亿])([〇零一二两三四五六七八九十百]+)\s*年(半)?(?!级|級|龄|度|纪|限|轻)/g,
      (_, count: string, half) => `${expandChineseScaleNumber(count.replaceAll('〇', '零'))}${half ? '.5' : ''}年`)
    .replace(/(?<![\d.])(\d+)\s*年半|半年/g, (_, count) => `${count ?? '0'}.5年`)
    .replace(ENGLISH_YEARS, (_, count: string, ones?: string, half?: string, unit?: string) => {
      const decade = ENGLISH_DECADES.indexOf(count.toLowerCase());
      if (ones && decade === -1) return `${count}-${ones}${half ?? ''}${unit}`;
      const years = decade === -1 ? ENGLISH_YEAR_NUMBERS.indexOf(count.toLowerCase()) : (decade + 2) * 10;
      return `${years + (ones ? ENGLISH_YEAR_NUMBERS.indexOf(ones.toLowerCase()) : 0) + (half ? 0.5 : 0)} years`;
    })
    .replace(/\bhalf a year\b/gi, '0.5 years');
}

function numericFacts(text: string, source = false): NumericFact[] {
  const normalized = normalizeRankTerms(normalizeYearCounts(text.normalize('NFKC').replace(/[‐‑]/g, '-').replace(/−/g, '-')))
    .replace(/一对一|第三方|第一方|\b(?:1-on-1|one-on-one|3rd[- ]party|third[- ]party|first[- ]party|24\s*\/\s*7|7\s*[x×]\s*24)\b/gi, ' ')
    .replace(/从\s*0\s*到\s*1|\bfrom\s+0\s+to\s+1/gi, (phrase, offset: number, full: string) => {
      const tail = full.slice(offset + phrase.length);
      const unit = tail.trimStart();
      return /^(?:[\da-z_]|[.,]\d)/i.test(tail) || matchedUnit(unit) || CHINESE_COUNT_UNIT.test(unit) ||
        EXTRA_METRIC_UNIT.test(unit) || SCALES.some(([, pattern]) => pattern.test(unit)) ? phrase : '';
    })
    .replace(/第[一二三四五](?![十百千万亿])/g, '')
    .replace(/(?<![〇零一二两三四五六七八九十百千万亿])([一二三四五六七八九])(?=[级級])/g, toArabicDigit)
    .replace(/(?<!\d\s*)([零一二两三四五六七八九十百千]+)(?=[万亿])/g, expandChineseScaleNumber)
    .replace(/^([一二三四五六七八九])$/g, toArabicDigit)
    .replace(/(英语\s*)([四六])(?=\s*(?:\(|$))/g, (_, label: string, digit: string) => label + toArabicDigit(digit))
    .replace(/\bCET\s*[-‐‑–—]?\s*([46])\b/gi, 'CET-$1')
    .replace(/\bTEM\s*[-‐‑–—]?\s*([48])\b/gi, 'TEM-$1')
    .replace(/\bJLPT\s*N\s*([1-5])\b/gi, 'JLPT N$1')
    // Equivalent certificate labels must count their level only once, in either order.
    .replace(/((?:英语\s*|English Test\s+(?:Band|Level)\s+)([46])\s*[级級]?)\s*(?:\(\s*CET-\2\s*\)|CET-\2\b)/gi, '$1')
    .replace(/(\b(?:CET|TEM)-([468]))\s*\(\s*(?:英语(?:专业)?\s*\2\s*[级級]|(?:College English Test|Test for English Majors)(?:,?\s*(?:Band|Level))?\s*\2)\s*\)/gi, '$1')
    .replace(/((?:英语专业|Test for English Majors\s+(?:Band|Level)\s+)([48])\s*[级級]?)\s*\(\s*TEM-\2\s*\)/gi, '$1')
    .replace(/((?:日本[语語]能力[测測][试試]\s*|Japanese[- ]Language Proficiency Test\s+(?:Level\s+)?N?)([1-5])\s*[级級]?)\s*\(\s*JLPT N\2\s*\)/gi, '$1')
    .replace(/(\bJLPT N([1-5]))\s*\(\s*(?:日本[语語]能力[测測][试試]\s*\2\s*[级級]|Japanese[- ]Language Proficiency Test(?:,?\s*(?:Level\s*)?)?N?\2)\s*\)/gi, '$1');
  const facts: NumericFact[] = [];
  let previousEnd = 0;
  const numbers = [...normalized.matchAll(new RegExp(FACT_NUMBER, 'g'))];
  let pairedLabels: string[] = [];
  for (const [index, match] of numbers.entries()) {
    const before = normalized.slice(0, match.index);
    const rawAfter = normalized.slice(match.index + match[0].length).trimStart();
    const plus = rawAfter.startsWith('+');
    const after = plus ? rawAfter.slice(1).trimStart() : rawAfter;
    const scale = SCALES.find(([, pattern]) => pattern.test(after));
    const unitText = scale ? after.replace(scale[1], '').trimStart() : after;
    const rangeUnit = unitText.match(/^(?:[-–—~～→]|(?:降|增|升)?[至到]|to\b)\s*\d+(?:,\d{3})*(?:\.\d+)?\s*(.+)/i)?.[1];
    const trailingUnit = matchedUnit(unitText) ?? (rangeUnit ? matchedUnit(rangeUnit) : undefined);
    const prefix = before.match(/(?:[$¥€£]|\b(?:CNY|RMB|USD|EUR|GBP|QPS|RPS|TPS)|人民币|美元|欧元|英镑|百分之)\s*$/i)?.[0].trim().toUpperCase();
    const prefixUnit = prefix && (PREFIX_UNITS[prefix] ?? matchedUnit(prefix));
    const unit = prefixUnit && trailingUnit && CURRENCY_CODE.test(prefixUnit) && CURRENCY_CODE.test(trailingUnit) && prefixUnit !== trailingUnit
      ? `${prefixUnit}/${trailingUnit}` : trailingUnit ?? prefixUnit ?? '';
    const sign = match[0][0] === '-' && !/[a-z0-9]$/i.test(before) ? '-' : '';
    const [integer, fraction = ''] = match[0].replace(/[,+-]/g, '').split('.');
    const digits = integer + fraction;
    const point = integer.length + (scale?.[0] ?? 0);
    const whole = digits.slice(0, point).padEnd(point, '0').replace(/^0+(?=\d)/, '');
    const decimal = digits.slice(point).replace(/0+$/, '');
    const unspecifiedCurrency = source && !unit && scale && CHINESE_SCALE.test(after) && !CHINESE_COUNT_UNIT.test(unitText) &&
      MONEY_CONTEXT.test(`${before.split(CLAUSE_BREAK).at(-1)} ${unitText.split(CLAUSE_BREAK, 1)[0]}`);
    const localText = normalized.slice(previousEnd, match.index);
    const labels = METRIC_LABELS.flatMap(([label, pattern]) => [...localText.matchAll(pattern)]
      .map(({ index, 0: name }) => ({ label, start: index, end: index + name.length })))
      .sort((a, b) => a.start - b.start);
    if (labels.length) {
      pairedLabels = [];
      const nearest = labels.at(-1)!;
      let first = labels.length - 1;
      while (first > 0 && METRIC_LIST_JOIN.test(localText.slice(labels[first - 1].end, labels[first].start))) first--;
      const group = labels.slice(first);
      if (group.length > 1) {
        let consecutive = 1;
        while (index + consecutive < numbers.length) {
          const prev = numbers[index + consecutive - 1];
          const gap = normalized.slice(prev.index + prev[0].length, numbers[index + consecutive].index);
          if (!METRIC_LIST_JOIN.test(gap.replace(/^\s*(?:%|‰|percent\b)/i, ''))) break;
          consecutive++;
        }
        if (consecutive === group.length) pairedLabels = group.map(({ label }) => label);
      }
      if (!pairedLabels.length) pairedLabels = [nearest.label];
    }
    const label = pairedLabels.shift();
    facts.push({ value: `${sign}${whole}${decimal ? `.${decimal}` : ''}${plus ? '+' : ''}`, unit: unspecifiedCurrency ? '~' : unit, label });
    previousEnd = match.index + match[0].length;
  }
  return facts;
}

type FactMismatch = 'numeric values or units' | 'currency' | 'metric-to-value alignment' | 'formal rank' | 'publication or certification status' | 'credential identity';
type ReportFactMismatch = (mismatch: FactMismatch) => void;

function numericFactMismatch(source: string, translation: string): FactMismatch | undefined {
  const translated = numericFacts(translation);
  const matches = (facts: NumericFact[]) => {
    if (facts.length !== translated.length) return false;
    const hasUnspecifiedCurrency = facts.some(({ unit }) => unit === '~');
    const group = (unit: string) => hasUnspecifiedCurrency && (unit === 'CNY' || unit === '~') ? '' : unit;
    const units = new Set(facts.map(({ unit }) => group(unit)));
    for (const unit of units) {
      const original = facts.filter((fact) => group(fact.unit) === unit);
      const candidates = translated.filter((fact) => group(fact.unit) === unit);
      if (original.length !== candidates.length) return false;
      // Use labels where both sides uniquely identify the same metrics; otherwise preserve order within the unit.
      const labels = new Set(original.map((fact) => fact.label));
      const byLabel = new Map(candidates.map((fact) => [fact.label, fact]));
      const useLabels = !labels.has(undefined) && labels.size === original.length &&
        [...labels].every((label) => byLabel.has(label));
      if (!original.every((fact, index) => {
        const candidate = useLabels ? byLabel.get(fact.label)! : candidates[index];
        if (fact.label && candidate.label && fact.label !== candidate.label) return false;
        return fact.value === candidate.value && (fact.unit === candidate.unit ||
          (fact.unit === '~' && (candidate.unit === '' || candidate.unit === 'CNY')));
      })) return false;
    }
    return true;
  };
  const original = numericFacts(source, true);
  if (original.length === 2 && translated.length === 2 &&
      FORWARD_COMPARISON.test(source.normalize('NFKC')) && REVERSED_COMPARISON.test(translation.normalize('NFKC'))) {
    translated.reverse();
  }
  if (matches(original)) return;
  // 万字 is also used as a qualitative length descriptor; preserve its magnitude when quantified.
  const explicitLength = source.replace(/(?<![\d.〇零一二两三四五六七八九十百千万亿]\s*)万(?=字)/g, '10000');
  if (explicitLength !== source && /\b(?:10,?000|10\s*k)[\s\-‐‑–]+characters?\b/i.test(translation) &&
      matches(numericFacts(explicitLength, true))) return;
  if (translated.some((fact) => CURRENCY_CODE.test(fact.unit) &&
      (!original.some(({ unit }) => unit === fact.unit) ||
       original.some(({ unit, value }) => unit === '~' && value === fact.value && fact.unit !== 'CNY')))) return 'currency';
  if (original.some(({ unit }) => unit.startsWith('#')) || translated.some(({ unit }) => unit.startsWith('#'))) return 'formal rank';
  const quantityKey = ({ unit, value }: NumericFact) => `${value}:${unit}`;
  if (original.length > 1 && original.map(quantityKey).sort().join() === translated.map(quantityKey).sort().join()) {
    return 'metric-to-value alignment';
  }
  return 'numeric values or units';
}

function preservesCompletionStatus(source: string, translation: string): boolean {
  const academicPending = /已投稿|投稿中|已提交投稿|在投|待发表|投稿(?:至|于)|返修|在审(?!计|核|批|理)|审稿中|送审|待审(?!核|批)|待录用/.test(source);
  const credentialPending = /报考中|已报考|备考|待考|准备考试|在培|未取得|尚未通过/.test(source);
  if (!academicPending && !credentialPending) return true;
  const positive = translation
    .replace(/\b(?:not(?:\s+yet)?|never)\s+(?:been\s+)?(?:published|accepted|certified|licensed)\b/gi, '')
    .replace(/\baccepted\s+for\s+review\b/gi, '')
    .replace(/\bcertified\b(?=[^,.;\n]{0,65}\bexam(?:ination)?\b)/gi, '');
  if (academicPending &&
      (positive.match(/\b(?:published|accepted|in press)\b/gi)?.length ?? 0) >
      (source.match(/已发表|已出版|已录用|已接收|已刊登/g)?.length ?? 0)) return false;
  if (!credentialPending) return true;
  if (CREDENTIAL_IDENTITIES.some(([zh]) => zh.test(source)) &&
      !/\b(?:not|never|without|pending|prepar(?:e|ing|ation)|study(?:ing)?|candidate|training|awaiting|applying|exam(?:ination)?)\b/i.test(translation)) return false;
  return (positive.match(/\b(?:certified|licen[sc]ed|(?:holds?|obtained|earned) (?:the |a )?(?:certification|licen[sc]e))\b/gi)?.length ?? 0) <=
    (source.match(/已获(?:证|得.{0,15}(?:证|资格))|已持证|已认证|已取得.{0,15}(?:证|资格)/g)?.length ?? 0);
}

function translationFactMismatch(source: string, translation: string): FactMismatch | undefined {
  if (!preservesCompletionStatus(source, translation)) return 'publication or certification status';
  for (const [zh, en, explicitTitle] of CREDENTIAL_IDENTITIES) {
    if (zh.test(source)) {
      if (![...translation.matchAll(en)].some(({ index }) => !NEGATED_CREDENTIAL_PREFIX.test(translation.slice(0, index)))) {
        return 'credential identity';
      }
    } else if (explicitTitle.test(translation)) {
      return 'credential identity';
    }
  }
  return numericFactMismatch(source, translation);
}

function sanitizeGlossary(entries: Record<string, string> | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(entries ?? {}).flatMap(([rawKey, rawValue]) => {
    const key = stripUntrustedFenceTags(rawKey).trim();
    const value = stripUntrustedFenceTags(rawValue).trim();
    if (!key || !value || key.length > 80 || value.length > 120 || /[\r\n\t]/.test(key + value)) return [];
    return [[key, value]];
  }));
}

function effectiveGlossary(doc: ResumeDocument, entries: Record<string, string>): Record<string, string> {
  const employerNames = doc.experience.map((exp) => normalizedText(exp.company).toLowerCase()).filter(Boolean);
  const wholeTerms = new Set([...employerNames, ...[doc.basics.headline, ...doc.experience.map((exp) => exp.role),
    ...doc.projects.map((project) => project.role)].map((value) => normalizedText(value).toLowerCase())]);
  const person = normalizedText(doc.basics.fullName).toLowerCase();
  return Object.fromEntries(Object.entries(entries).filter(([key, value]) => {
    const lowerKey = normalizedText(key).toLowerCase();
    return lowerKey !== person && (wholeTerms.has(lowerKey) || key.length < 3 || !employerNames.some((name) => name.includes(lowerKey))) &&
      !translationFactMismatch(key, value);
  }));
}

function glossaryVersion(glossary: Record<string, string>): string {
  return JSON.stringify(Object.entries(glossary).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
}

function hashBlocks(blocks: TranslationBlock[], glossary: Record<string, string>): Record<string, string> {
  const version = glossaryVersion(glossary);
  return Object.fromEntries(blocks.map(({ blockId, fields }) => [blockId,
    `${blockId}:${computeDeterministicHash(JSON.stringify([version, fields])).toString(16).padStart(8, '0')}`,
  ]));
}

export function computeTranslationBlockHashes(doc: ResumeDocument): Record<string, string> {
  return hashBlocks(collectTranslationBlocks(doc), effectiveGlossary(doc, sanitizeGlossary(doc.enTranslation?.glossary)));
}

function validateText(source: string, value: unknown, verifyFacts: boolean, onMismatch?: ReportFactMismatch): string | undefined {
  if (!source) return '';
  const translated = typeof value === 'string' ? stripUntrustedFenceTags(value).trim() : '';
  if (!translated) return undefined;
  if (!verifyFacts) return translated;
  const mismatch = translationFactMismatch(source, translated);
  if (!mismatch) return translated;
  onMismatch?.(mismatch);
  return undefined;
}

function validateList(source: string[], value: unknown, verifyFacts: boolean, onMismatch?: ReportFactMismatch): string[] | undefined {
  if (!source.length) return [];
  if (!Array.isArray(value) || value.length !== source.length) return undefined;
  const items = source.map((item, index) => validateText(item, value[index], verifyFacts, onMismatch));
  if (!items.every((item): item is string => Boolean(item))) return undefined;
  if (new Set(items.map((item) => item.toLowerCase())).size < new Set(source.map((item) => item.toLowerCase())).size) return undefined;
  return items;
}

function validateBullets(source: Bullet[], value: unknown, verifyFacts: boolean, onMismatch?: ReportFactMismatch): Record<string, string> | undefined {
  const wanted = new Set(source.map(({ id }) => id));
  if (wanted.size !== source.length || wanted.has('__proto__')) return undefined;
  const translations = new Map<string, unknown>();
  if (verifyFacts && Array.isArray(value)) {
    for (const entry of value) {
      const bullet = record(entry);
      const id = bullet?.id;
      if (typeof id === 'string' && wanted.has(id) && !translations.has(id)) translations.set(id, bullet?.text);
    }
  } else if (!verifyFacts) {
    const map = record(value);
    for (const id of wanted) translations.set(id, own(map, id));
  }
  const bullets: Array<[string, string]> = [];
  for (const { id, text } of source) {
    const translation = validateText(text, translations.get(id), verifyFacts, onMismatch);
    if (!translation) return undefined;
    bullets.push([id, translation]);
  }
  return Object.fromEntries(bullets);
}

function validateBlock(
  block: TranslationBlock,
  value: unknown,
  verifyFacts: boolean,
  restoredTechStacks?: Set<string>,
  onMismatch?: ReportFactMismatch,
  officialTerms?: ReadonlyMap<string, string>,
): TranslatedFields | undefined {
  if (block.section === 'certifications') return validateList(block.fields, value, verifyFacts, onMismatch);
  const candidate = record(value);
  if (!candidate || ('id' in block && block.id === '__proto__')) return undefined;
  const translated: Record<string, string | string[] | Record<string, string>> = {};
  let restoredTechStack = false;
  for (const [field, source] of Object.entries(block.fields)) {
    if (READ_ONLY_FIELDS.has(field) || source === null) continue;
    const officialTerm = typeof source === 'string' && (field === 'role' || field === 'company' || field === 'headline')
      ? officialTerms?.get(source.toLowerCase()) : undefined;
    const item = officialTerm ?? own(candidate, field);
    // Older overlays may omit these auxiliary fields when the source was kept as-is.
    if (!verifyFacts && item === undefined && (
      (block.section === 'basics' && (field === 'location' || field === 'yearsOfExperience')) ||
      (field === 'techStack' && (source as string[]).every((token) => !HAN_SCRIPT.test(token)))
    )) continue;
    const checked = typeof source === 'string' ? validateText(source, item, verifyFacts, onMismatch)
      : field === 'bullets' ? validateBullets(source as Bullet[], item, verifyFacts, onMismatch)
        : validateList(source as string[], item, verifyFacts, onMismatch);
    if (checked !== undefined && (field !== 'techStack' || !(checked as string[]).some((token) => HAN_SCRIPT.test(token)))) {
      translated[field] = checked;
    } else if (verifyFacts && field === 'techStack') {
      const tokens = source as string[];
      const canRepair = Array.isArray(item) && item.length === tokens.length;
      const repaired: string[] = [];
      for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index];
        const translation = canRepair ? validateText(token, item[index], true) : undefined;
        if (translation && !HAN_SCRIPT.test(translation)) repaired.push(translation);
        else if (!HAN_SCRIPT.test(token)) repaired.push(token);
        else return undefined;
      }
      const checkedRepair = validateList(tokens, repaired, false);
      if (!checkedRepair && tokens.some((token) => HAN_SCRIPT.test(token))) return undefined;
      translated[field] = checkedRepair ?? tokens;
      restoredTechStack = true;
    } else {
      return undefined;
    }
  }
  if (restoredTechStack) restoredTechStacks?.add(block.blockId);
  return translated;
}

function lookupBlock(overlay: EnglishTranslationOverlay | undefined, block: TranslationBlock): unknown {
  return 'id' in block ? own(overlay?.[block.section], block.id) : overlay?.[block.section];
}

/** Drops translations and locks whose source entry no longer exists. */
export function pruneTranslationOrphans(doc: ResumeDocument): ResumeDocument {
  const en = doc.enTranslation;
  if (!en) return doc;
  const validBlocks = new Set<string>(['basics']);
  const keepEntries = <T, S extends { id: string }>(
    section: Section, entries: Record<string, T> | undefined, source: S[], prune?: (value: T, item: S) => T,
  ) => {
    for (const { id } of source) validBlocks.add(`${PREFIX[section]}:${id}`);
    if (!entries) return undefined;
    return Object.fromEntries(source.flatMap((item) => {
      if (!Object.hasOwn(entries, item.id)) return [];
      const value = entries[item.id];
      return [[item.id, prune ? prune(value, item) : value] as const];
    }));
  };
  const keepBullets = <T extends { bullets?: Record<string, string> }>(value: T, item: { bullets: Bullet[] }): T => {
    const bullets = value.bullets;
    if (!bullets) return value;
    return { ...value, bullets: Object.fromEntries(item.bullets.flatMap(({ id }) =>
      Object.hasOwn(bullets, id) ? [[id, bullets[id]]] : [])) };
  };
  if (doc.certifications.length) validBlocks.add('certifications');
  const experience = keepEntries('experience', en.experience, doc.experience, keepBullets);
  const projects = keepEntries('projects', en.projects, doc.projects, keepBullets);
  const skills = keepEntries('skills', en.skills, doc.skills,
    (value, item) => ({ ...value, items: value.items?.slice(0, item.items.length) }));
  const education = keepEntries('education', en.education, doc.education);
  const customSections = keepEntries('customSections', en.customSections, doc.customSections ?? [],
    (value, item) => ({ ...value, items: value.items?.slice(0, item.items.length) }));
  return { ...doc, enTranslation: {
    ...en, experience, projects, skills, education, customSections,
    certifications: en.certifications?.slice(0, doc.certifications.length),
    blockMeta: en.blockMeta && Object.fromEntries(Object.entries(en.blockMeta).filter(([id]) => validBlocks.has(id))),
  } };
}

function translationStatus(
  doc: ResumeDocument,
  blocks: TranslationBlock[],
  hashes: Record<string, string>,
  glossary: Record<string, string>,
): EnglishTranslationStatus {
  const overlay = doc.enTranslation;
  const hasMeta = Object.keys(overlay?.blockMeta ?? {}).length > 0;
  const legacyStale = !hasMeta && (Boolean(overlay?.sourceFingerprint &&
    overlay.sourceFingerprint !== getResumeContentFingerprint({ ...doc, locale: 'zh-CN' })) || Object.keys(glossary).length > 0);
  let coveredBlockCount = 0;
  const staleBlockIds: string[] = [];
  const lockedBlockIds: string[] = [];
  for (const block of blocks) {
    const id = block.blockId;
    const covered = Boolean(validateBlock(block, lookupBlock(overlay, block), false));
    if (covered) coveredBlockCount++;
    const meta = overlay?.blockMeta?.[id];
    if (meta?.editedByUser) lockedBlockIds.push(id);
    if (!covered || (hasMeta ? meta?.sourceHash !== hashes[id] : legacyStale)) staleBlockIds.push(id);
  }
  return {
    hasOverlay: Boolean(overlay),
    isComplete: Boolean(overlay) && coveredBlockCount === blocks.length,
    isStale: Boolean(overlay) && staleBlockIds.length > 0,
    staleBlockIds,
    lockedBlockIds,
    totalBlockCount: blocks.length,
    coveredBlockCount,
  };
}

export function getEnglishTranslationStatus(doc: ResumeDocument): EnglishTranslationStatus {
  const blocks = collectTranslationBlocks(doc);
  const glossary = effectiveGlossary(doc, sanitizeGlossary(doc.enTranslation?.glossary));
  return translationStatus(doc, blocks, hashBlocks(blocks, glossary), glossary);
}

export function hasEnglishTranslationCoverage(doc: ResumeDocument): boolean {
  const status = getEnglishTranslationStatus(doc);
  return status.isComplete && !status.isStale;
}

const TRANSLATION_PROMPT = `Translate the supplied resume blocks into concise, idiomatic English. Return only one JSON object in the input structure, with the same IDs and the same list order. Return every supplied bullet and list item. Omit read-only dateRange, employmentType, and projectType from the output.
Use standard Pinyin for Chinese names (given name followed by family name), and preserve any existing English or romanized name.
Start each bullet with a strong action verb grounded in the source. For ended roles and projects use the simple past. For ongoing roles and projects use the present for continuing responsibilities and the past for completed achievements. Do not guess dates or status from missing context. Never open a bullet with "Responsible for", "Handled", or an adverb such as "Independently". Omit first-person pronouns (I, my, we, our) and literal idioms such as "eat bitterness". Use natural English without adding accomplishments.
Keep all employers, role levels, names, technical acronyms, exact quantities and units faithful to the source. Use digits for exact quantities; translate formal ranks by semantic equivalence. Preserve which metric each value describes and do not infer a foreign currency or score denominator. Never upgrade a submission in review or an exam in progress to publication or certification. Preserve metric units and qualifiers even when they appear in lists. When a Chinese document length is given in characters, do not express it as a word count. Keep technology names and version numbers verbatim. Use glossary entries for technical and domain terms, and for official employer names or job titles only when the whole source field matches. Never let a glossary rename people, change seniority, invent metrics, or alter dates or employment context.`;

function planTranslationShards(blocks: TranslationBlock[]): TranslationBlock[][] {
  // Seven blocks cannot be split into 4–6-block groups; prefer one request to a 3-block tail.
  const count = blocks.length === 7 ? 1 : Math.ceil(blocks.length / 6);
  const shards: TranslationBlock[][] = [];
  const baseSize = Math.floor(blocks.length / count);
  const extra = blocks.length % count;
  let offset = 0;
  for (let index = 0; index < count; index++) {
    const size = baseSize + Number(index < extra);
    const group = blocks.slice(offset, offset + size);
    offset += size;
    let shard: TranslationBlock[] = [];
    let chars = 0;
    for (const block of group) {
      const blockChars = JSON.stringify(block.fields).length;
      if (shard.length && chars + blockChars > 12000) {
        shards.push(shard);
        shard = [];
        chars = 0;
      }
      shard.push(block);
      chars += blockChars;
    }
    if (shard.length) shards.push(shard);
  }
  return shards;
}

type BlockUpdate = { block: TranslationBlock; value: unknown; meta: EnglishTranslationBlockMeta };

function mergeTranslationBlocks(
  overlay: EnglishTranslationOverlay,
  updates: BlockUpdate[],
  now: string,
): EnglishTranslationOverlay {
  const blockMeta = { ...overlay.blockMeta };
  const next: Record<string, unknown> = { ...overlay, blockMeta, translatedAt: now };
  for (const { block, value, meta } of updates) {
    if ('id' in block) {
      next[block.section] = { ...record(next[block.section]), [block.id]: value };
    } else {
      next[block.section] = value;
    }
    blockMeta[block.blockId] = meta;
  }
  return EnglishTranslationOverlaySchema.parse(next);
}

/** Translates stale blocks in bounded requests and publishes only complete, source-matched blocks. */
export async function translateResumeIncrementalWithByok(params: {
  config: ByokConfig;
  doc: ResumeDocument;
  forceAll?: boolean;
  glossary?: Record<string, string>;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  getCurrentDocument?: () => ResumeDocument;
  onChunkCommitted?: (result: IncrementalTranslationResult) => void;
}): Promise<IncrementalTranslationResult> {
  const { doc, forceAll = false, signal } = params;
  const blocks = collectTranslationBlocks(doc);
  const previous = pruneTranslationOrphans(doc).enTranslation;
  const storedGlossary = sanitizeGlossary(previous?.glossary);
  let observedGlossaryVersion = glossaryVersion(storedGlossary);
  let configuredGlossary = { ...storedGlossary, ...sanitizeGlossary(params.glossary) };
  const glossary = effectiveGlossary(doc, configuredGlossary);
  const requestGlossaryVersion = glossaryVersion(glossary);
  const normalizedGlossary = new Map(Object.entries(glossary).map(([key, value]) => [normalizedText(key).toLowerCase(), value]));
  const officialTerms = new Map<string, string>();
  for (const block of blocks) {
    if (block.section === 'certifications') continue;
    for (const field of OFFICIAL_TERM_FIELDS) {
      const source = block.fields[field];
      if (typeof source !== 'string') continue;
      const key = source.toLowerCase();
      const term = normalizedGlossary.get(key);
      if (term) officialTerms.set(key, term);
    }
  }
  const hashes = hashBlocks(blocks, glossary);
  const fingerprint = getResumeContentFingerprint({ ...doc, locale: 'zh-CN' });
  const { staleBlockIds, lockedBlockIds } = translationStatus(doc, blocks, hashes, glossary);
  const locked = new Set(lockedBlockIds);
  const stale = new Set(staleBlockIds);
  const targetBlockIds = new Set(blocks.filter(({ blockId }) => forceAll || (stale.has(blockId) && !locked.has(blockId)))
    .map(({ blockId }) => blockId));
  const skippedLocked = new Set(forceAll ? [] : lockedBlockIds);
  const reusedBlockIds = blocks.map(({ blockId }) => blockId).filter((id) => !targetBlockIds.has(id) && !locked.has(id));
  const now = new Date().toISOString();
  let overlay = EnglishTranslationOverlaySchema.parse({
    ...previous,
    sourceFingerprint: previous?.sourceFingerprint ?? fingerprint,
    translatedAt: previous?.translatedAt ?? now,
    glossary: Object.keys(configuredGlossary).length ? configuredGlossary : undefined,
    certifications: blocks.some((block) => block.section === 'certifications') ? previous?.certifications : [],
    blockMeta: Object.fromEntries(blocks.flatMap(({ blockId }) => {
      const meta = previous?.blockMeta?.[blockId];
      if (meta) return [[blockId, meta]];
      return targetBlockIds.has(blockId) ? [] : [[blockId, { sourceHash: hashes[blockId], editedByUser: false, updatedAt: now }]];
    })),
  });
  const blockWarnings = new Map<string, string>();

  const committed = new Set<string>();
  const restoredTechStacks = new Set<string>();
  const deferredLocked: BlockUpdate[] = [];
  let didInvokeModel = false;
  let interruptedBy: IncrementalTranslationResult['interruptedBy'];
  const result = (final = false): IncrementalTranslationResult => {
    const pendingBlockIds = [...targetBlockIds].filter((id) => !committed.has(id) && !skippedLocked.has(id));
    return {
      overlay,
      translatedBlockIds: [...targetBlockIds].filter((id) => committed.has(id)),
      pendingBlockIds,
      skippedLockedBlockIds: [...skippedLocked],
      reusedBlockIds,
      warnings: [
        ...pendingBlockIds.flatMap((id) => {
          const warning = blockWarnings.get(id);
          if (warning) return [warning];
          if (!final) return [];
          return [`${id}: Left the translation pending review because ${interruptedBy ?? 'the source changed before publication'}.`];
        }),
        ...[...restoredTechStacks].filter((id) => committed.has(id))
          .map((id) => `${id}.techStack: Preserved original items after translation failed validation.`),
      ],
      didInvokeModel,
      interruptedBy,
    };
  };
  if (!targetBlockIds.size) return result();

  const publish = (updates: BlockUpdate[]) => {
    if (!updates.length) return;
    overlay = mergeTranslationBlocks(overlay, updates, new Date().toISOString());
    for (const { block } of updates) committed.add(block.blockId);
    params.onChunkCommitted?.(result());
  };
  // Exact employer/title overrides are local so they cannot leak into unrelated prose in the same shard.
  const promptTerms = Object.fromEntries(Object.entries(glossary)
    .filter(([key]) => !officialTerms.has(normalizedText(key).toLowerCase())));
  const glossaryFence = Object.keys(promptTerms).length > 0
    ? wrapUntrustedData('translation_glossary', JSON.stringify(promptTerms, null, 2)) : undefined;
  const readCurrentGlossary = () => {
    const current = params.getCurrentDocument?.() ?? doc;
    const glossaryEntries = sanitizeGlossary(current.enTranslation?.glossary);
    const version = glossaryVersion(glossaryEntries);
    if (current.id === doc.id && version !== observedGlossaryVersion) {
      observedGlossaryVersion = version;
      configuredGlossary = glossaryEntries;
      overlay = { ...overlay, glossary: Object.keys(glossaryEntries).length ? glossaryEntries : undefined };
    }
    const currentGlossary = effectiveGlossary(current, configuredGlossary);
    return { current, currentGlossary, glossaryChanged: glossaryVersion(currentGlossary) !== requestGlossaryVersion };
  };
  const currentHashes = () => {
    const state = readCurrentGlossary();
    const currentBlocks = state.current.id === doc.id ? collectTranslationBlocks(state.current) : [];
    return { ...state, currentBlocks, hashes: hashBlocks(currentBlocks, state.currentGlossary) };
  };
  const preserveNewLocks = (current: ResumeDocument) => {
    if (current.id !== doc.id) return;
    const updates: BlockUpdate[] = [];
    for (const block of blocks) {
      const id = block.blockId;
      const meta = current.enTranslation?.blockMeta?.[id];
      if (!meta?.editedByUser) continue;
      const prior = previous?.blockMeta?.[id];
      const value = lookupBlock(current.enTranslation, block);
      if (prior?.editedByUser && prior.updatedAt === meta.updatedAt && prior.sourceHash === meta.sourceHash &&
        JSON.stringify(lookupBlock(previous, block)) === JSON.stringify(value)) continue;
      skippedLocked.add(id);
      committed.delete(id);
      updates.push({ block, value, meta });
    }
    if (updates.length) overlay = mergeTranslationBlocks(overlay, updates, overlay.translatedAt ?? now);
  };

  const translateShard = async (shard: TranslationBlock[], canRetry: boolean): Promise<boolean> => {
    signal?.throwIfAborted();
    const beforeRequest = readCurrentGlossary();
    if (beforeRequest.glossaryChanged || beforeRequest.current.id !== doc.id) return false;
    const wrapped = wrapUntrustedData('resume_blocks', serializeTranslationBlocks(shard));
    const systemPrompt = [TRANSLATION_PROMPT, buildUntrustedDataGuardEn(wrapped.nonce, 'resume_blocks'),
      ...(glossaryFence ? [buildUntrustedDataGuardEn(glossaryFence.nonce, 'translation_glossary')] : []),
    ].join('\n\n');
    const userPrompt = `Translate the following blocks.\n${wrapped.wrapped}${glossaryFence ? `\n\n${glossaryFence.wrapped}` : ''}`;
    let response: Record<string, unknown> | null;
    try {
      didInvokeModel = true;
      const reply = await invokeByokModel(params.config, {
        systemPrompt,
        userPrompt,
        deterministicSeedInput: `en-translate-v3:${fingerprint}:${shard.map(({ blockId }) => hashes[blockId]).join('|')}`,
        maxTokens: 8192,
        jsonMode: true,
        timeoutMs: 90000,
        signal,
      }, params.fetchImpl);
      response = extractBalancedJsonObject(reply.rawText, {
        allowDeepSeekControlTokenStrip: isOfficialDeepSeekEndpoint(params.config.baseUrl),
      });
    } catch (error) {
      if (error instanceof ByokClientError && error.code === 'OUTPUT_TRUNCATED') {
        if (canRetry && shard.length > 1) {
          const middle = Math.ceil(shard.length / 2);
          return await translateShard(shard.slice(0, middle), false) && await translateShard(shard.slice(middle), false);
        } else {
          interruptedBy ??= error.code;
        }
        return true;
      }
      if (error instanceof ByokClientError && error.code === 'INVALID_JSON') {
        interruptedBy ??= error.code;
        return true;
      }
      throw error;
    }
    if (!response) {
      interruptedBy ??= 'INVALID_JSON';
      return true;
    }

    const latest = currentHashes();
    preserveNewLocks(latest.current);
    if (latest.glossaryChanged || latest.current.id !== doc.id) return false;
    const updates: BlockUpdate[] = [];
    for (const block of shard) {
      const sourceHash = hashes[block.blockId];
      if (sourceHash !== latest.hashes[block.blockId] || skippedLocked.has(block.blockId)) continue;
      const section = own(response, block.section);
      const candidate = 'id' in block && Array.isArray(section)
        ? section.find((item) => record(item)?.id === block.id) : section;
      let factMismatch: FactMismatch | undefined;
      const value = validateBlock(block, candidate, true, restoredTechStacks, (issue) => { factMismatch = issue; }, officialTerms);
      if (!value) {
        const action = lookupBlock(overlay, block) !== undefined ? 'Preserved the existing translation' : 'Left the translation pending review';
        const reason = factMismatch ? `${factMismatch} did not match the source` : 'the response was incomplete or invalid';
        blockWarnings.set(block.blockId, `${block.blockId}: ${action} because ${reason}.`);
        continue;
      }
      const update = { block, value, meta: { sourceHash, editedByUser: false, updatedAt: new Date().toISOString() } };
      if (locked.has(block.blockId)) deferredLocked.push(update);
      else updates.push(update);
    }
    overlay = pruneTranslationOrphans({ ...latest.current, enTranslation: overlay }).enTranslation!;
    publish(updates);
    return true;
  };

  try {
    for (const shard of planTranslationShards(blocks.filter(({ blockId }) => targetBlockIds.has(blockId)))) {
      if (!await translateShard(shard, true)) break;
    }
  } catch (error) {
    if (!committed.size) throw error;
    if (signal?.aborted) interruptedBy = 'CANCELLED';
    else if (error instanceof ByokClientError) interruptedBy = error.code;
    else throw error;
  }
  const latest = currentHashes();
  preserveNewLocks(latest.current);
  // Keep published shards on glossary-only edits; their old metadata lets the next sync refresh them.
  const publishedHashes = latest.glossaryChanged ? hashBlocks(latest.currentBlocks, glossary) : latest.hashes;
  for (const id of committed) {
    if (overlay.blockMeta?.[id]?.sourceHash !== publishedHashes[id]) committed.delete(id);
  }
  if (deferredLocked.length && committed.size + deferredLocked.length === targetBlockIds.size) {
    const stillValid = deferredLocked.every(({ block, meta }) =>
      latest.hashes[block.blockId] === meta.sourceHash && !skippedLocked.has(block.blockId));
    if (stillValid && !signal?.aborted) publish(deferredLocked);
  }
  if (latest.current.id === doc.id) overlay = pruneTranslationOrphans({ ...latest.current, enTranslation: overlay }).enTranslation!;
  return result(true);
}

/**
 * Applies a manual edit to the English translation overlay and locks the touched block
 * (`editedByUser: true`) so future incremental syncs never overwrite the user's phrasing.
 */
export function applyManualEnglishOverlayEdit(
  doc: ResumeDocument,
  blockId: string,
  updater: (overlay: EnglishTranslationOverlay) => EnglishTranslationOverlay
): ResumeDocument {
  const baseOverlay: EnglishTranslationOverlay = structuredClone(doc.enTranslation ?? {});
  const updatedOverlay = updater(baseOverlay);
  const hashes = computeTranslationBlockHashes(doc);
  const nowIso = new Date().toISOString();
  const prevMeta = updatedOverlay.blockMeta ?? {};

  const nextOverlay = EnglishTranslationOverlaySchema.parse({
    ...updatedOverlay,
    translatedAt: updatedOverlay.translatedAt ?? nowIso,
    sourceFingerprint:
      updatedOverlay.sourceFingerprint ?? getResumeContentFingerprint({ ...doc, locale: 'zh-CN' }),
    blockMeta: {
      ...prevMeta,
      [blockId]: {
        sourceHash: hashes[blockId] ?? prevMeta[blockId]?.sourceHash ?? '',
        editedByUser: true,
        updatedAt: nowIso,
      },
    },
  });

  return {
    ...doc,
    enTranslation: nextOverlay,
    updatedAt: nowIso,
  };
}

/**
 * Unlocks a manually edited English translation block so the next incremental sync
 * can update it if its Chinese source changes (or immediately on full re-translation).
 */
export function unlockEnglishBlock(doc: ResumeDocument, blockId: string): ResumeDocument {
  if (!doc.enTranslation) return doc;
  const nowIso = new Date().toISOString();
  const prevMeta = doc.enTranslation.blockMeta ?? {};
  const existing = prevMeta[blockId];
  const hashes = computeTranslationBlockHashes(doc);

  const nextOverlay = EnglishTranslationOverlaySchema.parse({
    ...doc.enTranslation,
    blockMeta: {
      ...prevMeta,
      [blockId]: {
        sourceHash: existing?.sourceHash ?? hashes[blockId] ?? '',
        editedByUser: false,
        updatedAt: nowIso,
      },
    },
  });

  return {
    ...doc,
    enTranslation: nextOverlay,
    updatedAt: nowIso,
  };
}

/**
 * Materializes the current resume + English translation overlay into a standalone `en-US`
 * ResumeDocument copy while preserving phone, email, dates, numeric metrics, and layout styling.
 */
export function deriveStandaloneEnglishDocument(doc: ResumeDocument): ResumeDocument {
  const en = doc.enTranslation;
  const nowIso = new Date().toISOString();
  const pick = (translated: string | undefined, fallback: string): string => {
    const cleaned = translated?.trim();
    return cleaned ? cleaned : fallback;
  };
  const pickList = (translated: string[] | undefined, fallback: string[], blockId: string): string[] => {
    const cleaned = (translated ?? []).map((item) => item.trim()).filter(Boolean);
    return cleaned.length > 0 && (cleaned.length === fallback.filter((item) => item.trim()).length ||
      en?.blockMeta?.[blockId]?.editedByUser) ? cleaned : [...fallback];
  };
  const englishDate = (value: string): string => normalizeDateToken(value) === '至今' ||
    /^(?:至\s*今|迄今|截至(?:目前|现在|今日)|目前在职|仍在职|至今\s*\((?:仍)?在职\)|up to now|today)$/i.test(value.normalize('NFKC').trim())
    ? 'Present' : value;

  const baseTitle = doc.title.trim() || 'Resume';
  const englishTitle = /(\(EN\)|\(English\)|English)$/i.test(baseTitle)
    ? baseTitle
    : `${baseTitle} (English)`;

  return {
    ...structuredClone(doc),
    id: createStableId('resume-en'),
    title: englishTitle,
    locale: 'en-US',
    updatedAt: nowIso,
    enTranslation: undefined,
    unmappedNotes: '',
    basics: {
      ...doc.basics,
      fullName: pick(en?.basics?.fullName, doc.basics.fullName),
      headline: pick(en?.basics?.headline, doc.basics.headline),
      location: pick(en?.basics?.location, doc.basics.location),
      yearsOfExperience: pick(en?.basics?.yearsOfExperience, doc.basics.yearsOfExperience),
      summary: pick(en?.basics?.summary, doc.basics.summary),
      // Keep contact identifiers and avatar flag verbatim
      email: doc.basics.email,
      phone: doc.basics.phone,
      website: doc.basics.website,
      github: doc.basics.github,
      hasAvatar: doc.basics.hasAvatar,
    },
    experience: doc.experience.map((exp) => {
      const enExp = en?.experience?.[exp.id];
      return {
        ...exp,
        company: pick(enExp?.company, exp.company),
        role: pick(enExp?.role, exp.role),
        department: pick(enExp?.department, exp.department),
        location: pick(enExp?.location, exp.location),
        startDate: englishDate(exp.startDate),
        endDate: englishDate(exp.endDate),
        techStack: pickList(enExp?.techStack, exp.techStack, `exp:${exp.id}`),
        bullets: exp.bullets.map((b) => ({
          ...b,
          text: pick(enExp?.bullets?.[b.id], b.text),
        })),
      };
    }),
    projects: doc.projects.map((proj) => {
      const enProj = en?.projects?.[proj.id];
      return {
        ...proj,
        name: pick(enProj?.name, proj.name),
        role: pick(enProj?.role, proj.role),
        summary: pick(enProj?.summary, proj.summary),
        link: proj.link,
        startDate: englishDate(proj.startDate),
        endDate: englishDate(proj.endDate),
        techStack: pickList(enProj?.techStack, proj.techStack, `proj:${proj.id}`),
        bullets: proj.bullets.map((b) => ({
          ...b,
          text: pick(enProj?.bullets?.[b.id], b.text),
        })),
      };
    }),
    skills: doc.skills.map((group) => {
      const enSkill = en?.skills?.[group.id];
      return {
        ...group,
        category: pick(enSkill?.category, group.category),
        items: pickList(enSkill?.items, group.items, `skill:${group.id}`),
      };
    }),
    education: doc.education.map((edu) => {
      const enEdu = en?.education?.[edu.id];
      return {
        ...edu,
        school: pick(enEdu?.school, edu.school),
        degree: pick(enEdu?.degree, edu.degree),
        major: pick(enEdu?.major, edu.major),
        location: pick(enEdu?.location, edu.location),
        startDate: englishDate(edu.startDate),
        endDate: englishDate(edu.endDate),
        gpa: pick(enEdu?.gpa, edu.gpa),
        honors: pick(enEdu?.honors, edu.honors),
      };
    }),
    certifications: pickList(en?.certifications, doc.certifications, 'certifications'),
    customSections: (doc.customSections || []).map((section) => {
      const enSection = en?.customSections?.[section.id];
      return {
        ...section,
        title: pick(enSection?.title, section.title),
        items: pickList(enSection?.items, section.items, `custom:${section.id}`),
      };
    }),
    layout: structuredClone(doc.layout),
  };
}

/**
 * Uses the configured BYOK model (with automatic overseas CORS proxy relay) to translate
 * the entire resume document into idiomatic US/Global hiring-manager English while preserving
 * all IDs, technical acronyms, and exact numerical metrics.
 */
export async function translateResumeToEnglishWithByok(params: {
  config: ByokConfig;
  doc: ResumeDocument;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<EnglishTranslationOverlay> {
  const result = await translateResumeIncrementalWithByok({
    config: params.config,
    doc: params.doc,
    forceAll: true,
    fetchImpl: params.fetchImpl,
    signal: params.signal,
  });
  if (result.interruptedBy && result.translatedBlockIds.length === 0) {
    throw new ByokClientError(result.interruptedBy, 'The model did not return any usable translation blocks.',
      'Retry the translation or switch to a model that returns one complete JSON object.');
  }
  return result.overlay;
}
