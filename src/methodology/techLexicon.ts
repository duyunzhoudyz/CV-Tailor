import type { RoleCategory } from '../core/resumeSchema';
import { ROLE_CATEGORY_PROFILES, getRoleCategoryProfile } from './careerProfiles';

/**
 * Symbol-Aware Technical Lexicon & Domestic/International ATS Synonym Graph (Wave 2).
 *
 * Solves CJK + ASCII mixed tokenization & boundary false-positives:
 * - Preserves leading dot (`.NET`), trailing symbols (`C++`, `C#`, `F#`), internal symbols (`Node.js`, `CI/CD`, `HTTP/2`),
 *   and glued/spaced versions (`Vue3 <-> Vue`, `Python3 <-> Python`, `React 19 <-> React`, `C++17 <-> C++`, `ES6`, `HTTP2`).
 * - Prevents false matches:
 *   - `"C"` never matches `"C++"`, `"C#"`, `"C端"`, `"C轮"`, `"B2C"`, `"Objective-C"`
 *   - `"Go"` never matches `"good"`, `"category"`, `"mongodb"`, `"ready to go"`, `"go-to"`, `"go live"`
 *   - `"TS"` never matches `"projects"`, `"components"`, `"results"`
 *   - `".NET"` never matches URL/email TLDs like `"example.net"`
 * - Distinguishes `'exact'` vs `'version-equivalent'` vs `'synonym'` hits and emits ATS bracket hints.
 */

export type TechMatchKind = 'exact' | 'version-equivalent' | 'synonym' | 'none';

export interface TechTermMatchOptions {
  roleCategory?: RoleCategory;
  sourceType?: 'experience' | 'project' | 'skill' | 'summary' | 'certification' | 'education' | 'custom' | string;
  allowSynonyms?: boolean;
  uiLocale?: 'zh-CN' | 'en-US';
}

export interface TechTermMatchResult {
  matched: boolean;
  matchKind: TechMatchKind;
  matchedVariant?: string;
  atsBracketHint?: string;
}

const CJK_CHAR_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/;
const ASCII_ALNUM_REGEX = /[A-Za-z0-9]/;
const SHORT_UPPERCASE_SENSITIVE_ASCII = /^[A-Za-z]{1,2}$/;

const VERSIONABLE_TECH_BASES = new Set([
  'vue',
  'vue.js',
  'vuejs',
  'react',
  'react.js',
  'reactjs',
  'python',
  'angular',
  'nuxt',
  'nuxt.js',
  'next',
  'next.js',
  'nextjs',
  'node',
  'node.js',
  'nodejs',
  'java',
  'jdk',
  'c++',
  '.net',
  'dotnet',
  'swift',
  'kotlin',
  'php',
  'ruby',
  'scala',
  'webpack',
  'vite',
  'tailwind',
  'tailwindcss',
  'echarts',
  'antd',
  'mysql',
  'postgresql',
  'postgres',
  'redis',
  'kafka',
  'rocketmq',
  'spark',
  'flink',
  'http',
  'html',
  'css',
  'ipv',
  'tls',
  'oauth',
  'wcag',
  'es',
  'ecmascript',
]);

/**
 * Curated bidirectional ATS equivalence groups covering high-frequency domestic & international JDs.
 */
export const ATS_SYNONYM_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  ['Kubernetes', 'K8s'],
  ['PostgreSQL', 'Postgres', 'PG'],
  ['JavaScript', 'JS'],
  ['TypeScript', 'TS'],
  ['Go', 'Golang', 'Go语言'],
  ['Node.js', 'NodeJS', 'Node'],
  ['Next.js', 'NextJS'],
  ['Nuxt.js', 'NuxtJS', 'Nuxt'],
  ['Vue', 'Vue.js', 'VueJS'],
  ['React', 'React.js', 'ReactJS'],
  ['.NET', 'DotNet', '.NET Core', 'ASP.NET', 'ASP.NET Core'],
  ['C#', 'CSharp'],
  ['C++', 'CPP'],
  ['MongoDB', 'Mongo'],
  ['Elasticsearch', 'ES'],
  ['LLM', '大模型', '大语言模型', 'Large Language Model'],
  ['RAG', '检索增强生成', '检索增强', '向量检索', 'Retrieval-Augmented Generation'],
  ['Agent', 'AI Agent', '智能体'],
  ['CI/CD', 'CICD', '持续集成', '持续交付', '持续集成与持续交付'],
  ['Microservices', '微服务', '微服务架构'],
  ['Distributed Systems', '分布式系统', '分布式架构'],
  ['High Concurrency', '高并发'],
  ['WebAssembly', 'Wasm'],
  ['WebSocket', 'WebSockets'],
  ['SSE', 'Server-Sent Events', '流式交互', '流式渲染'],
  ['WCAG', 'a11y', 'Accessibility', '无障碍', '可访问性'],
  ['Prompt Engineering', 'Prompt', '提示工程', '提示词'],
  ['SFT', '微调', '模型微调', 'Supervised Fine-Tuning'],
  ['A/B Testing', 'A/B', 'AB实验', 'A/B实验', '实验设计'],
  ['PLG', '产品驱动增长', '自助增长'],
  ['NDR', 'NRR', '净收入留存'],
  ['ARR', '年度经常性收入'],
  ['SOP', '标准化流程', '作业规范'],
  ['Design System', '设计系统', '组件规范', 'Design Token'],
  ['HTTP2', 'HTTP/2', 'HTTP 2'],
  ['ES6', 'ECMAScript 6', 'ES2015'],
  ['CPA', '注册会计师'],
  ['PMP', '项目管理专业人士'],
  ['CFA', '特许金融分析师'],
  ['CKA', 'Certified Kubernetes Administrator'],
];

const GO_COMMON_ENGLISH_PHRASE_REGEX =
  /\b(?:ready\s+to\s+go|good\s+to\s+go|on\s+the\s+go|way\s+to\s+go|let\s+go|go\s*-\s*to|go\s+to|go\s+live|go\s+through|go\s+beyond|go\s+ahead|go\s+back|go\s+on|go\s+out|go\s+into|go\s+over|go\s+with|go\s+from|go\s+up|go\s+down|go\s*\/\s*no\s*-\s*go|no\s*-\s*go|give\s+it\s+a\s+go)\b/gi;

const GO_TECH_PEER_TOKEN =
  '(?:\\.NET|ASP\\.NET|DotNet|Spring|Gin|Echo|Fiber|Kratos|gRPC|Protobuf|Kubernetes|K8s|Docker|Redis|Kafka|MySQL|PostgreSQL|Postgres|MongoDB|Rust|Java|Python|C\\+\\+|C#|C(?![A-Za-z0-9+#.-])|TypeScript|TS|JavaScript|JS|Node(?:\\.js|JS)?|Ruby|PHP|Scala|Kotlin|Swift|Elixir|SQL|Linux)';

const GO_TECH_CONTEXT_PATTERNS: readonly RegExp[] = [
  /(?<![A-Za-z0-9])Go\s*(?:语言|协程|微服务|服务|后端|开发|框架|生态|工程|代码|项目|程序|网关|并发|SDK|runtime|module|mod|1\.\d+)(?![A-Za-z0-9])/i,
  /\bGo\s+(?:engineer(?:ing|s)?|developer(?:s)?|architect(?:s|ure)?|programmer(?:s)?|backend|back-end|microservices?|services?|apis?|sdk|grpc|runtime|modules?|goroutines?|channels?|concurrency|codebase)\b/i,
  new RegExp(
    `(?<![A-Za-z0-9-])Go(?=\\s*(?:[,，、/+&]|\\band\\b|\\bor\\b|\\bwith\\b)\\s*(?<![A-Za-z0-9])${GO_TECH_PEER_TOKEN}(?![A-Za-z0-9+#]))`,
    'i',
  ),
  new RegExp(
    `(?<![A-Za-z0-9])${GO_TECH_PEER_TOKEN}\\s*(?:[,，、/+&]|,\\s*(?:and|or)\\s+|\\s+(?:and|or)\\s+)\\s*Go(?![A-Za-z0-9+#-])`,
    'i',
  ),
  /(?:基于|使用|采用|精通|熟悉|熟练|掌握|编写|用)\s*Go(?![A-Za-z0-9+#-])/i,
  /\b(?:written\s+in|built\s+(?:in|with)|developed\s+(?:in|with)|services?\s+in|microservices?\s+in|backend\s+in|using|proficient\s+in|experience\s+(?:in|with)|migrated\s+to|ported\s+to)\s+Go(?![A-Za-z0-9+#-])/i,
  /(?<=[\u4e00-\u9fff、，])Go(?=[\u4e00-\u9fff、，,/+)）]|$)/i,
  /(?<=[\u4e00-\u9fff、，,/+(（\s])Go(?=[\u4e00-\u9fff、，,/+)）]|$)/,
  /(?<=[\u4e00-\u9fff])Go(?=\s*(?:与|和|及|开发|构建|实现|重构|服务|后端))/i,
  /(?<![A-Za-z0-9-])Go(?=\s*\((?:1\.\d+|Gin|gRPC|Protobuf|Golang))/i,
];

const LEXICON_EN_STOPWORDS = new Set([
  'and', 'the', 'with', 'for', 'from', 'that', 'this', 'have', 'has', 'had', 'are', 'was', 'were',
  'been', 'being', 'will', 'would', 'could', 'should', 'must', 'may', 'can', 'not', 'but', 'all',
  'any', 'our', 'your', 'you', 'who', 'what', 'when', 'where', 'how', 'why', 'into', 'onto', 'over',
  'under', 'above', 'below', 'between', 'through', 'during', 'within', 'without', 'across', 'about',
  'around', 'per', 'via', 'etc', 'including', 'based', 'related', 'using', 'used', 'use',
  'years', 'year', 'experience', 'experienced', 'work', 'working', 'team', 'teams', 'company',
  'role', 'job', 'position', 'title', 'candidate', 'ideal', 'minimum', 'basic', 'key', 'core',
  'app', 'application', 'applications', 'pro', 'dev', 'plus', 'good', 'great', 'well', 'high',
  'full', 'time', 'part', 'new', 'own', 'one', 'two', 'top', 'day', 'end', 'set', 'get', 'run',
  'make', 'made', 'take', 'give', 'keep', 'help', 'drive', 'deliver', 'ensure', 'maintain',
  'support', 'improve', 'optimize', 'create', 'implement', 'write', 'deploy', 'build', 'building',
  'develop', 'developing', 'development', 'design', 'designing', 'system', 'systems', 'platform',
  'product', 'products', 'service', 'services', 'software', 'engineer', 'engineering', 'developer',
  'senior', 'junior', 'staff', 'lead', 'principal', 'manager', 'management', 'director', 'head',
  'architect', 'specialist', 'intern', 'analyst', 'consultant', 'researcher', 'scientist',
  'strong', 'solid', 'familiar', 'familiarity', 'proficient', 'proficiency', 'fluent', 'fluency',
  'native', 'bachelor', 'master', 'phd', 'doctorate', 'degree', 'university', 'college', 'english',
  'chinese', 'communication', 'collaborate', 'collaboration', 'production', 'large', 'scale',
  'complex', 'modern', 'best', 'practices', 'global', 'fintech', 'responsibilities', 'responsibility',
  'requirements', 'requirement', 'qualifications', 'qualification', 'preferred', 'required',
  'mandatory', 'optional', 'bonus', 'nice', 'benefits', 'perks', 'summary', 'description', 'overview',
  'category', 'categories', 'projects', 'project', 'components', 'component', 'results', 'result',
]);

export function escapeTechRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface SplitTechVersion {
  base: string;
  displayBase: string;
  majorVersion: string | null;
  fullVersion: string | null;
}

/**
 * Splits glued or space/slash-separated version suffixes from known versionable tech identifiers.
 * Examples:
 * - `"Vue3"` -> `{ base: "vue", majorVersion: "3" }`
 * - `"React 19"` -> `{ base: "react", majorVersion: "19" }`
 * - `"Python 3.11"` -> `{ base: "python", majorVersion: "3", fullVersion: "3.11" }`
 * - `"C++17"` -> `{ base: "c++", majorVersion: "17" }`
 * - `".NET 8"` -> `{ base: ".net", majorVersion: "8" }`
 * - `"HTTP/2"` / `"HTTP2"` -> `{ base: "http", majorVersion: "2" }`
 */
export function splitTechBaseAndVersion(rawTerm: string): SplitTechVersion {
  const trimmed = rawTerm.trim();
  const match = trimmed.match(
    /^(\.[A-Za-z][A-Za-z0-9+#.-]*?|C\+\+|[A-Za-z][A-Za-z.]*?)(?:[\s/vV-]+|(?=\d))(\d+(?:\.\d+)*)$/i,
  );
  if (match) {
    const displayBase = match[1];
    const lowerBase = displayBase.toLowerCase();
    const fullVersion = match[2];
    const majorVersion = fullVersion.split('.')[0] || null;
    if (VERSIONABLE_TECH_BASES.has(lowerBase)) {
      return {
        base: lowerBase,
        displayBase,
        majorVersion,
        fullVersion,
      };
    }
  }
  return {
    base: trimmed.toLowerCase(),
    displayBase: trimmed,
    majorVersion: null,
    fullVersion: null,
  };
}

function splitSkillListTokens(raw: string): string[] {
  return raw
    .split(/[,，、;/|｜\n]+/)
    .map((part) =>
      part
        .replace(/^[^:：]{1,24}[:：]\s*/, '')
        .replace(/\s*[（(][^）)]*[）)]\s*$/, '')
        .trim(),
    )
    .filter(Boolean);
}

export function matchesGoLanguageInText(corpus: string, isSkillToken = false): boolean {
  const trimmed = corpus.trim();
  if (!trimmed) return false;
  if (isSkillToken) {
    if (/^Go(?:\s+v?\d+(?:\.\d+)*)?$/i.test(trimmed)) {
      return true;
    }
    if (splitSkillListTokens(trimmed).some((tok) => /^Go(?:\s+v?\d+(?:\.\d+)*)?$/i.test(tok))) {
      return true;
    }
  }
  if (/^Go$/i.test(trimmed)) {
    return true;
  }
  const stripped = trimmed.replace(GO_COMMON_ENGLISH_PHRASE_REGEX, (m) => ' '.repeat(m.length));
  return GO_TECH_CONTEXT_PATTERNS.some((pattern) => pattern.test(stripped));
}

/**
 * Finds highlight spans for the `"Go"` language keyword while masking common English idioms
 * (`ready to go`, `good to go`, `go-to`, `go live`, etc.) identically to `matchesTechTerm`.
 */
export function findGoHighlightSpans(text: string): Array<{ start: number; end: number }> {
  if (!text) return [];
  const masked = text.replace(GO_COMMON_ENGLISH_PHRASE_REGEX, (m) => ' '.repeat(m.length));
  if (!matchesGoLanguageInText(masked, true)) {
    return [];
  }

  const spans: Array<{ start: number; end: number }> = [];
  const rx = /(?<![A-Za-z0-9-])Go(?![A-Za-z0-9+#-])/gi;
  let match: RegExpExecArray | null;
  while ((match = rx.exec(masked)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    const leftChar = start > 0 ? masked[start - 1] : '';
    const rightChar = end < masked.length ? masked[end] : '';
    const isDelimitedSkillItem =
      (leftChar === '' || /[,，、;/|｜:：(\[（【\n]/.test(leftChar) || (/\s/.test(leftChar) && /[,，、;/|｜:：\n]/.test(masked.slice(Math.max(0, start - 3), start)))) &&
      (rightChar === '' || /[,，、;/|｜)\]）】\n]/.test(rightChar) || (/\s/.test(rightChar) && /^(?:\s*v?\d+(?:\.\d+)*|\s*[（(][^）)]*[）)])\s*(?:[,，、;/|｜\n]|$)/.test(masked.slice(end))));

    const windowStart = Math.max(0, start - 40);
    const windowEnd = Math.min(masked.length, end + 40);
    const localWindow = masked.slice(windowStart, windowEnd);

    if (isDelimitedSkillItem || matchesGoLanguageInText(localWindow, false)) {
      spans.push({ start, end });
    }
  }
  return spans;
}

const C_LANGUAGE_PEER = String.raw`(?:C\+\+(?:\d{2})?|C#|Java(?:Script)?|Python|Rust|Go(?:lang)?|Kotlin|Swift|TypeScript|Ruby|PHP|Fortran|汇编)`;
const C_LANGUAGE_SEPARATOR = String.raw`\s*(?:[,，、/+&]|与|和|及|\band\b|\bor\b)\s*`;
const C_LANGUAGE_PATTERN = String.raw`(?<![A-Za-z0-9.#+-])(?<!维生素\s*|法考\s*|安全员\s*)C(?![A-Za-z0-9+#.-]|\s*(?:端|轮|证|照|类份额|反应蛋白))(?:(?=\s*(?:语言|编程|开发|程序|代码|固件|驱动|指针|内存|标准库|编写)|${C_LANGUAGE_SEPARATOR}${C_LANGUAGE_PEER}(?![A-Za-z0-9+#]))|(?<=嵌入式\s*C|\bLinux\s+C|(?<![A-Za-z0-9])${C_LANGUAGE_PEER}${C_LANGUAGE_SEPARATOR}C))`;
const C_LANGUAGE_REGEX = new RegExp(C_LANGUAGE_PATTERN, 'u');

function matchesCLanguageInText(corpus: string, isSkillToken = false): boolean {
  if (isSkillToken && splitSkillListTokens(corpus).some((tok) => /^C(?:\s*(?:99|11|17|23|语言))?$/i.test(tok))) {
    return true;
  }
  return C_LANGUAGE_REGEX.test(corpus);
}

const AMBIGUOUS_SOFTWARE_TERMS: Readonly<Partial<Record<string, readonly [RegExp, RegExp]>>> = {
  sse: [/上交所|上海证券交易所|证券|股票|stock exchange|equities/i, /server.sent events|流式(?:交互|推送|渲染|响应)|EventSource|text\/event-stream/i],
  es: [/样机|硬件|板级|汽车|试制|engineering samples?/i, /elasticsearch|检索引擎|全文检索|倒排索引|Kibana|搜索集群/i],
  微调: [/\bPID\b|控制环|工艺|参数|临床|政策/i, /大(?:语言)?模型|模型微调|模型.{0,8}(?:训练|微调)|\b(?:LLM|SFT|LoRA|fine.tuning)\b/i],
  agent: [/外贸|房产|保险|销售|客服|sales|real estate|insurance|customer service/i, /\b(?:AI|LLM|RAG|multi-agent)\b|智能体|大(?:语言)?模型|工具调用/i],
};

function isNonSoftwareSense(corpus: string, term: string, start: number, end: number): boolean {
  const context = Object.hasOwn(AMBIGUOUS_SOFTWARE_TERMS, term.toLowerCase()) ? AMBIGUOUS_SOFTWARE_TERMS[term.toLowerCase()] : undefined;
  if (!context) return false;
  const left = corpus.slice(Math.max(0, start - 40), start).split(/[。；;！？!?\n]/).at(-1) ?? '';
  const right = corpus.slice(end, end + 40).split(/[。；;！？!?\n]/, 1)[0];
  const local = `${left}${term}${right}`;
  if (!context[0].test(local)) return false;
  if (term.toLowerCase() === 'agent' && /\b(?:sales|insurance|real estate)\s*$/i.test(left)) return true;
  if (term.toLowerCase() === 'es' && /^\s*(?:工程)?样机/.test(right)) return true;
  return !context[1].test(local);
}

function matchesNodeRuntimeInProse(corpus: string, isSkillToken = false): boolean {
  const trimmed = corpus.trim();
  if (!trimmed) return false;
  if (isSkillToken && /^Node(?:\.js|JS)?(?:\s+v?\d+(?:\.\d+)*)?$/i.test(trimmed)) {
    return true;
  }
  if (/(?<![A-Za-z0-9])Node(?:\.js|JS)(?![A-Za-z0-9+#])/i.test(trimmed)) {
    return true;
  }
  // Bare "Node" in prose: must be capitalized singular "Node" and not preceded by cluster/DOM qualifiers
  return /(?<!\b(?:cluster|worker|master|data|storage|compute|edge|leaf|root|parent|child|dom|vdom|tree|graph|single)\s+)(?<![A-Za-z0-9-])Node(?![a-z0-9+#.-]|\s*s\b)/.test(
    trimmed,
  );
}

/**
 * Builds a symbol-aware boundary regex for literal matching (used for highlighting & exact boundary checks).
 */
export function buildTechBoundaryRegex(
  keyword: string,
  options?: { global?: boolean; caseSensitive?: boolean },
): RegExp | null {
  const trimmed = keyword.trim();
  if (!trimmed) return null;
  const flags = `${options?.global ? 'g' : ''}${options?.caseSensitive ? '' : 'i'}`;

  if (trimmed.toUpperCase() === 'C') {
    return options?.global ? new RegExp(C_LANGUAGE_PATTERN, 'gu') : C_LANGUAGE_REGEX;
  }

  const hasCjk = CJK_CHAR_REGEX.test(trimmed);
  const patternBody = escapeTechRegex(trimmed).replace(/\s+/g, '\\s+');
  const firstChar = trimmed[0];
  const lastChar = trimmed[trimmed.length - 1];

  if (hasCjk) {
    const leftGuard =
      ASCII_ALNUM_REGEX.test(firstChar) || firstChar === '.' ? '(?<![A-Za-z0-9])' : '';
    const rightGuard = ASCII_ALNUM_REGEX.test(lastChar) ? '(?![A-Za-z0-9+#])' : '';
    return new RegExp(`${leftGuard}${patternBody}${rightGuard}`, flags);
  }

  // Leading dot (e.g. `.NET`): block `example.net` (`(?<![A-Za-z0-9])`), allow CJK/space/slash/start (`精通.NET`)
  const leftGuard =
    firstChar === '.'
      ? '(?<![A-Za-z0-9])'
      : ASCII_ALNUM_REGEX.test(firstChar)
        ? '(?<![A-Za-z0-9])'
        : '(?<![A-Za-z0-9+#])';

  const rightGuard = '(?![A-Za-z0-9+#])';
  return new RegExp(`${leftGuard}${patternBody}${rightGuard}`, flags);
}

function matchesLiteralVariant(
  corpus: string,
  variant: string,
  options?: { isSkillSource?: boolean; isProseEvidence?: boolean; strictShortUppercase?: boolean },
): string | null {
  const clean = variant.trim();
  if (!clean || !corpus) return null;
  const lower = clean.toLowerCase();

  if (lower === 'go') {
    return matchesGoLanguageInText(corpus, Boolean(options?.isSkillSource)) ? 'Go' : null;
  }
  if (lower === 'c') {
    return matchesCLanguageInText(corpus, Boolean(options?.isSkillSource)) ? 'C' : null;
  }
  if (lower === 'node') {
    return matchesNodeRuntimeInProse(corpus, Boolean(options?.isSkillSource)) ? 'Node' : null;
  }
  if (Object.hasOwn(AMBIGUOUS_SOFTWARE_TERMS, lower)) {
    const rx = buildTechBoundaryRegex(clean, {
      global: true,
      caseSensitive: Boolean(options?.strictShortUppercase && options.isProseEvidence && SHORT_UPPERCASE_SENSITIVE_ASCII.test(clean)),
    });
    if (rx) {
      for (const match of corpus.matchAll(rx)) {
        if (!isNonSoftwareSense(corpus, match[0], match.index, match.index + match[0].length)) return match[0];
      }
    }
    return null;
  }
  if (
    options?.strictShortUppercase &&
    options?.isProseEvidence &&
    SHORT_UPPERCASE_SENSITIVE_ASCII.test(clean)
  ) {
    const upper = clean.toUpperCase();
    const rx = buildTechBoundaryRegex(upper, { caseSensitive: true });
    const m = rx?.exec(corpus);
    return m ? m[0] : null;
  }

  const rx = buildTechBoundaryRegex(clean);
  const m = rx?.exec(corpus);
  return m ? m[0] : null;
}

const WEAK_CONTEXT_VERSION_CHECK = new Map<string, readonly string[]>(
  ATS_SYNONYM_GROUPS.flatMap((group) =>
    group.map((item) => [item.toLowerCase(), group] as const),
  ),
);

function checkCorpusVersionConflict(corpus: string, split: SplitTechVersion): 'same-major' | 'conflict' | 'none' {
  if (split.majorVersion === null) return 'none';
  const baseAliases = WEAK_CONTEXT_VERSION_CHECK.get(split.base) ?? [split.displayBase];
  let sawSameMajor = false;
  let sawConflict = false;

  for (const alias of baseAliases) {
    const escapedBase = escapeTechRegex(alias);
    const anyVerRx = new RegExp(
      `(?<![A-Za-z0-9])${escapedBase}[\\s/vV-]*(\\d+)(?:\\.\\d+)*(?![A-Za-z0-9+#])`,
      'gi',
    );
    let m: RegExpExecArray | null;
    while ((m = anyVerRx.exec(corpus)) !== null) {
      if (m[1] === split.majorVersion) {
        sawSameMajor = true;
      } else {
        sawConflict = true;
      }
    }
  }
  if (sawSameMajor) return 'same-major';
  if (sawConflict) return 'conflict';
  return 'none';
}

function matchesVersionedVariant(corpus: string, term: string): { kind: 'exact' | 'version-equivalent'; matchedText: string } | null {
  const split = splitTechBaseAndVersion(term);
  if (split.majorVersion !== null) {
    const escapedBase = escapeTechRegex(split.displayBase);
    const escapedFullVer = escapeTechRegex(split.fullVersion!);
    // 1. Same version with optional glue/space/slash/v (`Vue3` <-> `Vue 3`, `HTTP2` <-> `HTTP/2`, `React 19` <-> `React19`)
    const sameVerRx = new RegExp(
      `(?<![A-Za-z0-9])${escapedBase}[\\s/vV-]*${escapedFullVer}(?:\\.\\d+)*(?![A-Za-z0-9+#])`,
      'i',
    );
    const sameMatch = sameVerRx.exec(corpus);
    if (sameMatch) {
      const isExactText = sameMatch[0].replace(/\s+/g, ' ').toLowerCase() === term.trim().replace(/\s+/g, ' ').toLowerCase();
      return { kind: isExactText ? 'exact' : 'version-equivalent', matchedText: sameMatch[0] };
    }

    // 2. Check major version across base + base aliases
    const conflictState = checkCorpusVersionConflict(corpus, split);
    if (conflictState === 'same-major') {
      const majorRx = new RegExp(
        `(?<![A-Za-z0-9])${escapedBase}[\\s/vV-]*${escapeTechRegex(split.majorVersion)}(?:\\.\\d+)*(?![A-Za-z0-9+#])`,
        'i',
      );
      const majorHit = majorRx.exec(corpus);
      return { kind: 'version-equivalent', matchedText: majorHit ? majorHit[0] : `${split.displayBase} ${split.majorVersion}` };
    }
    if (conflictState === 'conflict') {
      return null;
    }

    // 3. Unversioned base present in corpus (e.g. JD asks `React 19` or `Vue3`, resume lists `React` or `Vue` without conflicting major)
    if (split.base !== 'es' && split.base !== 'http' && split.base !== 'html' && split.base !== 'css') {
      const baseHit = matchesLiteralVariant(corpus, split.displayBase);
      if (baseHit) {
        return { kind: 'version-equivalent', matchedText: baseHit };
      }
    }
    return null;
  }

  // Term is unversioned (e.g. `Vue`, `Python`, `React`, `C++`, `.NET`), check if corpus has glued/spaced version (`Vue3`, `C++17`, `Python3.11`)
  if (VERSIONABLE_TECH_BASES.has(split.base) && split.base !== 'es') {
    const escapedBase = escapeTechRegex(split.displayBase);
    const withVerRx = new RegExp(
      `(?<![A-Za-z0-9])${escapedBase}[\\s/vV-]*\\d+(?:\\.\\d+)*(?![A-Za-z0-9+#])`,
      'i',
    );
    const m = withVerRx.exec(corpus);
    if (m) {
      return { kind: 'version-equivalent', matchedText: m[0] };
    }
  }
  return null;
}

/**
 * Resolves all canonical ATS synonyms for a technical term, combining the global ATS graph
 * with optional role-specific synonym tables.
 */
export function resolveTechSynonyms(term: string, roleCategory?: RoleCategory): string[] {
  const trimmed = term.trim();
  if (!trimmed) return [];
  const lower = trimmed.toLowerCase();
  const split = splitTechBaseAndVersion(trimmed);
  const result = new Set<string>([trimmed]);

  for (const group of ATS_SYNONYM_GROUPS) {
    const lowerGroup = group.map((g) => g.toLowerCase());
    if (lowerGroup.includes(lower)) {
      for (const item of group) {
        result.add(item);
      }
    } else if (split.majorVersion !== null && lowerGroup.includes(split.base)) {
      for (const item of group) {
        result.add(`${item} ${split.majorVersion}`);
      }
    }
  }

  const profiles = roleCategory
    ? [getRoleCategoryProfile(roleCategory)]
    : Object.values(ROLE_CATEGORY_PROFILES);

  for (const profile of profiles) {
    const direct =
      Object.hasOwn(profile.synonyms, lower) && Array.isArray(profile.synonyms[lower])
        ? profile.synonyms[lower]
        : Object.hasOwn(profile.synonyms, trimmed) && Array.isArray(profile.synonyms[trimmed])
          ? profile.synonyms[trimmed]
          : undefined;
    if (direct) {
      for (const alias of direct) result.add(alias);
    }
    if (roleCategory) {
      for (const [k, list] of Object.entries(profile.synonyms)) {
        if (Array.isArray(list) && list.some((item) => item.toLowerCase() === lower)) {
          result.add(k);
          for (const item of list) result.add(item);
        }
      }
    }
  }

  return Array.from(result);
}

/**
 * Symbol-aware, version-aware, and synonym-aware technical term matcher with provenance detail.
 */
export function matchTechTermWithDetail(
  corpus: string,
  term: string,
  options?: TechTermMatchOptions,
): TechTermMatchResult {
  const trimmedTerm = term.trim();
  if (!corpus || !trimmedTerm) {
    return { matched: false, matchKind: 'none' };
  }

  const isSkillSource = options?.sourceType === 'skill' || options?.sourceType === 'certification';
  const isProseEvidence = options?.sourceType === 'experience' || options?.sourceType === 'project';
  const isEn = options?.uiLocale === 'en-US';

  // 1. Direct literal match
  const exactHit = matchesLiteralVariant(corpus, trimmedTerm, {
    isSkillSource,
    isProseEvidence,
    strictShortUppercase: false,
  });
  if (exactHit) {
    return {
      matched: true,
      matchKind: 'exact',
      matchedVariant: exactHit,
    };
  }

  // 2. Glued / spaced version equivalence (`Vue3 <-> Vue`, `C++17 <-> C++`, `Python3 <-> Python`, `React 19 <-> React`)
  const versionHit = matchesVersionedVariant(corpus, trimmedTerm);
  if (versionHit) {
    return {
      matched: true,
      matchKind: versionHit.kind,
      matchedVariant: versionHit.matchedText,
    };
  }

  if (options?.allowSynonyms === false) {
    return { matched: false, matchKind: 'none' };
  }

  const split = splitTechBaseAndVersion(trimmedTerm);
  if (split.majorVersion !== null && checkCorpusVersionConflict(corpus, split) === 'conflict') {
    return { matched: false, matchKind: 'none' };
  }

  // 3. Domestic & international ATS synonym graph
  const synonyms = resolveTechSynonyms(trimmedTerm, options?.roleCategory);
  const lowerTerm = trimmedTerm.toLowerCase();

  for (const alias of synonyms) {
    const cleanAlias = alias.trim();
    if (!cleanAlias || cleanAlias.toLowerCase() === lowerTerm) continue;

    const aliasLiteral = matchesLiteralVariant(corpus, cleanAlias, {
      isSkillSource,
      isProseEvidence,
      strictShortUppercase: true,
    });
    const aliasVersion = !aliasLiteral ? matchesVersionedVariant(corpus, cleanAlias) : null;
    const matchedVariant = aliasLiteral || aliasVersion?.matchedText;

    if (matchedVariant) {
      const atsBracketHint = isEn
        ? `Matched via equivalent "${matchedVariant}"; consider writing "${matchedVariant} (${trimmedTerm})" for strict keyword-only ATS filters.`
        : `已通过等价词「${matchedVariant}」命中；建议写作「${matchedVariant}（${trimmedTerm}）」以兼顾机械检索型 ATS。`;
      return {
        matched: true,
        matchKind: 'synonym',
        matchedVariant,
        atsBracketHint,
      };
    }
  }

  return { matched: false, matchKind: 'none' };
}

export function matchesTechTerm(
  corpus: string,
  term: string,
  options?: TechTermMatchOptions,
): boolean {
  return matchTechTermWithDetail(corpus, term, options).matched;
}

const TECH_TOKEN_SCAN_REGEX =
  /(?<![A-Za-z0-9])(?:\.[A-Za-z][A-Za-z0-9+#.-]*(?:\s+(?:Core|Framework|\d+(?:\.\d+)*))?|C\+\+(?:\d{2})?|C#|F#|C(?=\s*\/\s*C\+\+)|[A-Za-z][A-Za-z0-9+#./@-]*(?:\s+\d+(?:\.\d+)*)?)(?![A-Za-z0-9+#])/g;

let cachedAllRoleZhKeywords: string[] | null = null;

function getAllRoleZhKeywords(): string[] {
  if (!cachedAllRoleZhKeywords) {
    cachedAllRoleZhKeywords = Array.from(
      new Set(Object.values(ROLE_CATEGORY_PROFILES).flatMap((p) => p.domainKeywordsZh)),
    );
  }
  return cachedAllRoleZhKeywords;
}

const CHINESE_REQUIREMENT_SLOT = /(?<!不|无需|无须|不需要)(?:熟练掌握|熟悉|精通|掌握|具备|具有|持有|独立完成|擅长|负责|参与|协助|从事|开展|主导|推动|组织)\s*([\u4e00-\u9fff][\u4e00-\u9fff、]{1,55})/g;
const GENERIC_CHINESE_REQUIREMENT = /相关|一定|较强|良好|优秀|出色|扎实|丰富|高度|熟练|团队合作|团队协作|学习能力|沟通|执行力|责任心|抗压|吃苦|敬业|职业素养|职业道德|不限|优先|以上|以下|经验|能力|要求|条件|技能|知识|其它|其他|交办|临时|基本|日常|^工作$|^基础$|^证书$|^资格$/;

function extractChineseRequirementPhrases(text: string): string[] {
  const phrases: string[] = [];
  for (const match of text.matchAll(CHINESE_REQUIREMENT_SLOT)) {
    const requirement = match[1].split(/(?:的人员|者优先|优先考虑|等(?:相关)?(?:能力|经验)|并(?:能|可|具备|具有)|能够)/, 1)[0];
    for (const part of requirement.split(/、|以及|和|及(?!时)|与/)) {
      const phrase = part.replace(/^(?:使用|运用|进行|从事|开展|独立完成)*/, '')
        .replace(/^[\u4e00-\u9fff]{2,8}?(?:病房|病区|科室)(?:内|的)?(?=[\u4e00-\u9fff]{2})/, '')
        .replace(/(?:等|的)?(?:相关)?(?:工作经验|岗位经验|经验|专业知识|实务能力|能力|技能|流程|要求|工作|知识|操作|基础|执行|者|等)+$/, '')
        .replace(/(?<=[\u4e00-\u9fff]{4})(?:识读|编程|维护)$/, '')
        .replace(/(?<=[\u4e00-\u9fff]{6})规范$/, '');
      if (phrase.length >= 2 && phrase.length <= 16 && !GENERIC_CHINESE_REQUIREMENT.test(phrase)) {
        phrases.push(phrase);
      }
    }
  }
  return phrases;
}

/**
 * Extracts symbol-preserved technical terms and domain phrases from Chinese/English mixed text.
 * Preserves `.NET`, `C++`, `C++17`, `C#`, `Vue3`, `Python3`, `React 19`, `ES6`, `HTTP2`, `CI/CD`,
 * and zero-space mixed strings such as `"精通Go与C++17"`.
 */
export function extractTechTermsFromText(
  text: string,
  options?: {
    roleCategory?: RoleCategory;
    maxTerms?: number;
    extraStopwords?: ReadonlySet<string>;
  },
): string[] {
  const cleaned = (text || '').trim();
  if (!cleaned) return [];

  const maxTerms = options?.maxTerms ?? 20;
  const roleCategory = options?.roleCategory;
  const candidates: string[] = [];

  // 1. Multi-word & canonical English domain phrases for the selected role (e.g. Design System, Spring Boot, Prompt Engineering)
  const roleEnPhrases = roleCategory ? getRoleCategoryProfile(roleCategory).domainKeywordsEn : [];
  for (const enPhrase of roleEnPhrases) {
    if (matchesLiteralVariant(cleaned, enPhrase, { isSkillSource: false, isProseEvidence: false })) {
      candidates.push(enPhrase);
    }
  }

  // 2. Symbol-aware Latin/alphanumeric technical token scan
  const rawMatches = cleaned.matchAll(TECH_TOKEN_SCAN_REGEX);
  for (const match of rawMatches) {
    const raw = match[0];
    const matchStart = match.index;
    const matchEnd = matchStart + raw.length;

    // Preserve leading '.' ONLY for legitimate dot-prefixed tech (e.g. `.NET`), strip trailing punctuation
    const preserveLeadingDot = /^\.net\b/i.test(raw.trim());
    const token = (preserveLeadingDot
      ? raw.trim().replace(/[.,;:()/]+$/g, '')
      : raw.trim().replace(/^[./-]+|[.,;:()/]+$/g, '')
    ).trim();

    if (!token) continue;
    const lower = token.toLowerCase();

    if (lower === 'c') {
      if (token === 'C' && matchesCLanguageInText(cleaned)) candidates.push('C');
      continue;
    }
    if (isNonSoftwareSense(cleaned, token, matchStart, matchEnd)) continue;

    if (lower === 'go') {
      if (matchesGoLanguageInText(cleaned, false)) {
        candidates.push('Go');
      }
      continue;
    }

    if (token.length < 2) continue;
    if (
      LEXICON_EN_STOPWORDS.has(lower) ||
      options?.extraStopwords?.has(lower) ||
      /^\d+$/.test(lower)
    ) {
      continue;
    }

    candidates.push(token);
  }

  // 3. Role-specific Chinese phrases first, then global domain dictionary
  const rolePhrases = roleCategory ? getRoleCategoryProfile(roleCategory).domainKeywordsZh : [];
  const orderedZhPhrases = Array.from(new Set([...rolePhrases, ...getAllRoleZhKeywords()]));
  for (const phrase of orderedZhPhrases) {
    if (Object.hasOwn(AMBIGUOUS_SOFTWARE_TERMS, phrase.toLowerCase())
      ? matchesLiteralVariant(cleaned, phrase)
      : cleaned.includes(phrase)) {
      candidates.push(phrase);
    }
  }
  if (candidates.filter((term) => /[\u4e00-\u9fff]/.test(term)).length < 3) {
    candidates.push(...extractChineseRequirementPhrases(cleaned));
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

  return unique.slice(0, maxTerms);
}
