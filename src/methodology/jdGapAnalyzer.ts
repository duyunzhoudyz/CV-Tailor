import {
  PRESENT_END_DATE_REGEX,
  parseDateToMonthIndex,
  type ResumeDocument,
  type RoleCategory,
} from '../core/resumeSchema';
import { METRIC_PLACEHOLDER_REGEX } from './methodologyContract';
import { resolveLocalizedResumeView } from './localizedView';
import { METRIC_REGEX, extractJdKeywords } from './resumeAuditEngine';
import {
  buildTechBoundaryRegex,
  findGoHighlightSpans,
  matchTechTermWithDetail,
  matchesTechTerm,
  type TechMatchKind,
} from './techLexicon';

export interface JobMetadata {
  role: string;
  company: string;
  jobId: string;
}

export interface HighlightSegment {
  text: string;
  kind: 'plain' | 'matched' | 'forced';
}

export interface JdGapKeywordDetail {
  keyword: string;
  status: 'proven' | 'buried' | 'injectable' | 'missing';
  provenSources?: MasterEvidenceMatch[];
  masterSources?: MasterEvidenceMatch[];
  masterHasExperienceEvidence?: boolean;
  matchKind?: TechMatchKind;
  atsBracketHint?: string;
}

export interface MasterEvidenceMatch {
  sourceType: 'experience' | 'project' | 'skill' | 'summary';
  sourceId: string;
  entryTitle: string;
  bulletIndex?: number;
  snippet: string;
}

export interface TieredJdHardGate {
  kind: 'degree' | 'years' | 'language-cert';
  subKind?: 'degree' | 'years' | 'language' | 'certification';
  rawRequirement: string;
  resumeStatus: 'matched' | 'unverified' | 'gap';
  note: string;
}

export interface TieredJdParseResult {
  mustHaveText: string;
  niceToHaveText: string;
  mustHaveKeywords: string[];
  niceToHaveKeywords: string[];
  hardGates: TieredJdHardGate[];
}

export interface ProjectRelevanceOrderItem {
  projectId: string;
  projectName: string;
  currentIndex: number;
  recommendedIndex: number;
  relevanceScore: number;
  matchedMustKeywords: string[];
  matchedNiceKeywords: string[];
}

export interface ExperienceBulletPinSuggestion {
  experienceId: string;
  companyAndRole: string;
  recommendedTopBulletId: string;
  currentBulletIndex: number;
  reason: string;
  recommendedBulletBudget: number;
}

export interface RelevanceReorderPlan {
  hasRecommendedChange: boolean;
  recommendedProjectOrder: ProjectRelevanceOrderItem[];
  experienceBulletPinSuggestions: ExperienceBulletPinSuggestion[];
}

export interface JdGapAnalysisReport {
  hasTargetJd: boolean;
  jdCoverageStatus?: 'no-jd' | 'normal' | 'low-coverage';
  targetJd: string;
  inferredMeta: JobMetadata;
  extractedKeywords: string[];
  /** 当前版命中（含经历正文实证与仅技能栏提及） */
  matchedKeywords: string[];
  /** 当前版经历/项目正文已实证 */
  provenKeywords: string[];
  /** 仅在技能栏/摘要出现，未在经历正文实证 */
  buriedKeywords: string[];
  /** 当前版缺失但母版已有，可零编造补回 */
  injectableFromMaster: string[];
  /** 母版与当前版均无，属真实缺口 */
  trueMissingKeywords: string[];
  matchRate: number;
  potentialMatchRate: number;
  details: JdGapKeywordDetail[];
  injectableDetails?: Array<{ keyword: string; hasExperienceEvidence: boolean; sources: MasterEvidenceMatch[] }>;
  /** 块级硬门槛（Must-Have）关键词列表 */
  mustHaveKeywords?: string[];
  /** 块级加分项（Nice-to-Have）关键词列表 */
  niceToHaveKeywords?: string[];
  /** 分层加权匹配率：round(mustHaveRate * 0.78 + niceToHaveRate * 0.22) */
  weightedMatchRate?: number;
  /** 完整块级分层与硬门槛核对明细 */
  tieredJd?: TieredJdParseResult;
}

const SECTION_HEADER_LINE_REGEX =
  /^(?:岗位职责|职位职责|工作职责|职位描述|岗位描述|工作内容|任职要求|岗位要求|职位要求|加分项|优先条件|关于我们|团队介绍|福利待遇|job\s*description|responsibilities|requirements|qualifications|what\s+you(?:'ll| will)\s+do|who\s+you\s+are|about\s+(?:us|the\s+role))[:：\s]*$/i;
const ROLE_TITLE_HINT = /工程师|架构师|经理|总监|专家|研究员|科学家|分析师|设计师|专员|负责人|实习|顾问|医师|医生|护士|护师|药师|教师|讲师|教授|博后|博士后|律师|法务|会计|审计|出纳|税务|编导|记者|编辑|销售|商务|店长|督导|科员|干事|技师|技工|电工|焊工|普工|班组长|厨师|司机|客服|采购|质量|品控|监理|造价|(?:前端|后端|软件|算法|应用|系统|游戏|研发)开发|\b(?:BD|engineer|architect|developer|manager|director|specialist|researcher|scientist|analyst|designer|intern|consultant|lead)\b/i;

function cleanMetadataValue(raw: string): string {
  return raw
    .replace(/^[\s:：\-–—|/【】[\]()（）]+/, '')
    .replace(/[\s:：\-–—|/]+$/, '')
    // 去掉行尾薪资/招录性质括号标注，如 "（25-40K·16薪）" "(Urgent)"
    .replace(/\s*[（(](?:[^()（）]*(?:\d+\s*[kK万薪]|社招|校招|急招|实习|全职|远程|remote|hybrid|onsite)[^()（）]*)[）)]\s*$/gi, '')
    .replace(/\s+\d{1,3}\s*[-~～]\s*\d{1,3}\s*[kKwW万](?:\s*[·•*×]\s*\d{1,2}薪)?$/g, '')
    .trim();
}

/**
 * 零 LLM、纯确定性抽取 JD 中的岗位名称、公司/团队名与职位编号。
 * 支持中英文显式字段以及常见首行标题启发式。
 */
export function extractJobMetadataFromJd(jd: string): JobMetadata {
  const cleaned = jd.replace(/\r\n/g, '\n').trim();
  if (!cleaned) {
    return { role: '', company: '', jobId: '' };
  }

  const lines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let role = '';
  let company = '';
  let jobId = '';

  const roleLabelRegex =
    /^(?:招聘岗位|目标岗位|招聘职位|职位名称|岗位名称|职位|岗位|Job\s*Title|Position|Role|Title)\s*[:：]\s*(.+)$/i;
  const companyLabelRegex =
    /^(?:招聘公司|公司名称|所属公司|公司|招聘团队|所属团队|团队|部门|Company|Organization|Org|Team|Employer)\s*[:：]\s*(.+)$/i;
  const jobIdLabelRegex =
    /(?:职位编号|岗位编号|招聘编号|编号|Job\s*ID|Req(?:uisition)?\s*ID|Job\s*Code|ID)\s*[:：#]\s*([A-Za-z0-9][A-Za-z0-9_-]{1,31})/i;

  for (const line of lines.slice(0, 20)) {
    // 同一行可能用 | / · 拼接多个标签，例如 "公司：字节跳动 | 岗位：高级前端 | 编号：BD-2026"
    const segments = line.split(/\s*[|｜]\s*/).filter(Boolean);
    for (const seg of segments) {
      if (!jobId) {
        const idMatch = seg.match(jobIdLabelRegex);
        if (idMatch?.[1]) {
          jobId = idMatch[1].trim();
        }
      }
      if (!role) {
        const roleMatch = seg.match(roleLabelRegex);
        if (roleMatch?.[1]) {
          role = cleanMetadataValue(roleMatch[1]);
        }
      }
      if (!company) {
        const companyMatch = seg.match(companyLabelRegex);
        if (companyMatch?.[1]) {
          company = cleanMetadataValue(companyMatch[1]);
        }
      }
    }
  }

  // 全文补扫一次 Job ID（可能出现在 JD 底部）
  if (!jobId) {
    const fallbackId = cleaned.match(jobIdLabelRegex);
    if (fallbackId?.[1]) {
      jobId = fallbackId[1].trim();
    }
  }

  // 首行启发式：仅当显式标签未命中 role 或 company 时启用
  if (!role || !company) {
    const candidateLine = lines.slice(0, 4).find((line) => {
      if (line.length < 2 || line.length > 90) return false;
      if (SECTION_HEADER_LINE_REGEX.test(line)) return false;
      if (/^[\d一二三四五六七八九十]+[、.)]/.test(line)) return false;
      if (/^[-•·*]/.test(line)) return false;
      if (roleLabelRegex.test(line) || companyLabelRegex.test(line)) return false;
      if (/^(?:岗位职责|工作内容|任职要求|岗位要求|职位要求|responsibilities|requirements|qualifications|about us)\s*[:：]/i.test(line)) return false;
      return true;
    });

    if (candidateLine) {
      const stripped = candidateLine.replace(/^(?:招聘|热招|急聘|诚聘)\s*[:：]?\s*/, '').trim();

      // 模式 1：【公司名】职位名 或 [Company] Role
      const bracketMatch = stripped.match(/^[【\[]([^】\]]{2,30})[】\]]\s*(.+)$/);
      if (bracketMatch) {
        if (!company) company = cleanMetadataValue(bracketMatch[1]);
        if (!role) role = cleanMetadataValue(bracketMatch[2]);
      }

      // 模式 2：Role @ Company 或 Role at Company
      if (!role || !company) {
        const atMatch = stripped.match(/^(.{2,50}?)\s*(?:@|\bat\b)\s*(.{2,40})$/i);
        if (atMatch && ROLE_TITLE_HINT.test(atMatch[1])) {
          if (!role) role = cleanMetadataValue(atMatch[1]);
          if (!company) company = cleanMetadataValue(atMatch[2]);
        }
      }

      // 模式 3：分隔符切分 "公司 - 职位" 或 "职位 - 公司"
      if (!role || !company) {
        const dashParts = stripped.split(/\s*(?:-|—|–|\||｜)\s*/).filter(Boolean);
        if (dashParts.length === 2) {
          const [first, second] = dashParts.map(cleanMetadataValue);
          if (ROLE_TITLE_HINT.test(first) && !ROLE_TITLE_HINT.test(second)) {
            if (!role) role = first;
            if (!company) company = second;
          } else if (ROLE_TITLE_HINT.test(second) && !ROLE_TITLE_HINT.test(first)) {
            if (!company) company = first;
            if (!role) role = second;
          }
        }
      }

      // 模式 4：单行简短职位标题（如 "Senior Backend Engineer"、"高级前端架构师"）
      if (!role && stripped.length <= 50 && ROLE_TITLE_HINT.test(stripped) && !/[。；;！!]/.test(stripped)) {
        const pureTitle = cleanMetadataValue(stripped);
        if (pureTitle && !SECTION_HEADER_LINE_REGEX.test(pureTitle)) {
          role = pureTitle;
        }
      }
    }
  }

  return { role, company, jobId };
}

/**
 * 构建边界感知匹配正则：
 * - 纯 CJK 词直接匹配（不设词边界）
 * - 含 ASCII 字母/数字/技术符号（如 React、Java、C++、C#、Node.js、CI/CD）的词：
 *   左侧/右侧仅阻断相邻的 ASCII 字母数字（右侧同时阻断 +/# 防止 C 误中 C++/C#），
 *   因此能阻止 "java" 误中 "javascript"，同时天然兼容中英紧贴（"熟练使用React开发"）。
 */
function buildBoundaryAwareRegex(keyword: string, global = false): RegExp | null {
  return buildTechBoundaryRegex(keyword, { global });
}

/**
 * 统一委托给 techLexicon 符号与版本感知词法边界匹配（不展开同义词图谱）。
 * 原生保留 `.NET`、`C++`、`C#`、`Vue3 ↔ Vue`、`C++17 ↔ C++` 并阻断 `"C"` 误中 `"C++"`/`"C端"`、`"Go"` 误中 `"good"`/`"ready to go"`。
 */
export function containsBoundaryAwareKeyword(text: string, keyword: string): boolean {
  const kw = keyword.trim();
  if (!text || !kw) return false;
  return matchesTechTerm(text, kw, { allowSynonyms: false });
}

/**
 * 按词长降序切分高亮段，用于 JD 与简历正文并排双向高亮。
 * 保证拼接所有 segment.text 后严格等于原始 text，不丢字符、不截断重叠词。
 */
export function buildHighlightedSegments(
  text: string,
  keywords: string[],
  forcedKeywords: string[] = []
): HighlightSegment[] {
  if (!text) return [];

  const forcedLowerSet = new Set(
    forcedKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean)
  );
  const candidateMap = new Map<string, { keyword: string; kind: 'matched' | 'forced' }>();

  for (const raw of forcedKeywords) {
    const kw = raw.trim();
    if (!kw) continue;
    candidateMap.set(kw.toLowerCase(), { keyword: kw, kind: 'forced' });
  }
  for (const raw of keywords) {
    const kw = raw.trim();
    if (!kw) continue;
    const lower = kw.toLowerCase();
    if (!candidateMap.has(lower)) {
      candidateMap.set(lower, {
        keyword: kw,
        kind: forcedLowerSet.has(lower) ? 'forced' : 'matched',
      });
    }
  }

  const orderedCandidates = Array.from(candidateMap.values()).sort((a, b) => {
    if (b.keyword.length !== a.keyword.length) {
      return b.keyword.length - a.keyword.length;
    }
    if (a.kind !== b.kind) {
      return a.kind === 'forced' ? -1 : 1;
    }
    return a.keyword.localeCompare(b.keyword);
  });

  if (orderedCandidates.length === 0) {
    return [{ text, kind: 'plain' }];
  }

  interface Span {
    start: number;
    end: number;
    kind: 'matched' | 'forced';
  }

  const chosenSpans: Span[] = [];
  const overlapsExisting = (start: number, end: number): boolean =>
    chosenSpans.some((s) => start < s.end && end > s.start);

  for (const cand of orderedCandidates) {
    if (cand.keyword.trim().toLowerCase() === 'go') {
      for (const span of findGoHighlightSpans(text)) {
        if (span.end > span.start && !overlapsExisting(span.start, span.end)) {
          chosenSpans.push({ start: span.start, end: span.end, kind: cand.kind });
        }
      }
      continue;
    }
    const regex = buildBoundaryAwareRegex(cand.keyword, true);
    if (!regex) continue;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      if (end > start && !overlapsExisting(start, end)) {
        chosenSpans.push({ start, end, kind: cand.kind });
      }
      if (match[0].length === 0) {
        regex.lastIndex += 1;
      }
    }
  }

  if (chosenSpans.length === 0) {
    return [{ text, kind: 'plain' }];
  }

  chosenSpans.sort((a, b) => a.start - b.start);

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const span of chosenSpans) {
    if (span.start > cursor) {
      segments.push({ text: text.slice(cursor, span.start), kind: 'plain' });
    }
    segments.push({ text: text.slice(span.start, span.end), kind: span.kind });
    cursor = span.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), kind: 'plain' });
  }

  return segments;
}

export function matchesKeywordOrSynonyms(
  corpus: string,
  keyword: string,
  roleCategory?: RoleCategory,
  sourceType?: MasterEvidenceMatch['sourceType']
): boolean {
  return matchesTechTerm(corpus, keyword, {
    roleCategory,
    sourceType,
    allowSynonyms: true,
  });
}

function collectEvidenceSources(rawDoc: ResumeDocument): MasterEvidenceMatch[] {
  const doc = resolveLocalizedResumeView(rawDoc);
  const sources: MasterEvidenceMatch[] = [
    ...doc.experience.flatMap((entry) => {
      const title = [entry.company, entry.role].filter(Boolean).join(' · ');
      return [
        ...entry.bullets.map((bullet, bulletIndex) => ({
          sourceType: 'experience' as const, sourceId: entry.id, entryTitle: title, bulletIndex, snippet: bullet.text,
        })),
        ...entry.techStack.map((snippet) => ({
          sourceType: 'skill' as const, sourceId: entry.id, entryTitle: `${title} · 技术栈`, snippet,
        })),
      ];
    }),
    ...doc.projects.flatMap((entry) => [
      { sourceType: 'project' as const, sourceId: entry.id, entryTitle: entry.name, snippet: entry.summary },
      ...entry.bullets.map((bullet, bulletIndex) => ({
        sourceType: 'project' as const, sourceId: entry.id, entryTitle: entry.name, bulletIndex, snippet: bullet.text,
      })),
      ...entry.techStack.map((snippet) => ({
        sourceType: 'skill' as const, sourceId: entry.id, entryTitle: `${entry.name} · 技术栈`, snippet,
      })),
    ]),
    ...doc.skills.flatMap((group) => [group.category, ...group.items].map((snippet) => ({
      sourceType: 'skill' as const, sourceId: group.id, entryTitle: group.category, snippet,
    }))),
    ...doc.certifications.map((cert, idx) => ({
      sourceType: 'skill' as const, sourceId: `cert-${idx}`, entryTitle: '证书与荣誉',
      snippet: stripNonHeldCredentialClauses(cert, true),
    })),
    ...doc.education.flatMap((ed) => {
      const eduText = [ed.school, ed.degree, ed.major, ed.honors || ''].filter(Boolean).join(' · ');
      return eduText
        ? [{ sourceType: 'summary' as const, sourceId: ed.id, entryTitle: ed.school || '教育背景', snippet: eduText }]
        : [];
    }),
    ...(doc.customSections || []).flatMap((cs) =>
      [cs.title, ...cs.items]
        .filter((item) => item && item.trim().length > 0)
        .map((snippet) => ({
          sourceType: 'summary' as const,
          sourceId: cs.id,
          entryTitle: cs.title || '扩展模块',
          snippet,
        })),
    ),
  ];

  if (doc.basics.headline && doc.basics.headline.trim().length > 0) {
    sources.push({
      sourceType: 'summary',
      sourceId: doc.id,
      entryTitle: '职业头衔',
      snippet: doc.basics.headline,
    });
  }
  sources.push({
    sourceType: 'summary',
    sourceId: doc.id,
    entryTitle: '个人总结',
    snippet: doc.basics.summary,
  });
  return sources.flatMap((source) => {
    const snippet = stripNonHeldCredentialClauses(source.snippet);
    return snippet.trim() ? [snippet === source.snippet ? source : { ...source, snippet }] : [];
  });
}

export function isExperienceEvidence(source: MasterEvidenceMatch): boolean {
  return source.sourceType === 'experience' || source.sourceType === 'project';
}

const NICE_SECTION_HEADER_REGEX =
  /^(?:[#*•·\-\s]*)(?:[一二三四五六七八九十\d]+[、.)）]\s*)?(?:加分(?:项|条件|技能|与优先)?|优先项|优先条件|优先考虑|优先技能|选修要求|nice[\s-]*to[\s-]*have(?:s)?|preferred(?:\s+(?:qualifications?|skills?|requirements?|experience))?|bonus(?:\s+(?:points?|skills?|qualifications?))?|plus(?:\s+(?:points?|skills?))?|good[\s-]*to[\s-]*have|optional(?:\s+(?:qualifications?|skills?))?)(?:\s*[（(][^）)]{0,28}[）)])?\s*(?:[:：]\s*(.*))?$/i;

const MUST_SECTION_HEADER_REGEX =
  /^(?:[#*•·\-\s]*)(?:[一二三四五六七八九十\d]+[、.)）]\s*)?(?:岗位职责|职位职责|工作职责|工作内容|职位描述|岗位描述|任职要求|岗位要求|职位要求|任职资格|基本要求|硬性要求|必备要求|核心要求|必备技能|核心技能|岗位需求|招聘要求|job\s*description|key\s*responsibilities|responsibilities|requirements|required(?:\s+(?:qualifications?|skills?|experience))?|minimum\s+qualifications?|basic\s+qualifications?|qualifications|must[\s-]*have(?:s)?|what\s+you(?:'ll| will)\s+do|who\s+you\s+are)(?:\s*[（(][^）)]{0,28}[）)])?\s*(?:[:：]\s*(.*))?$/i;

const NEUTRAL_SECTION_HEADER_REGEX =
  /^(?:[#*•·\-\s]*)(?:[一二三四五六七八九十\d]+[、.)）]\s*)?(?:关于我们|公司简介|团队介绍|福利待遇|薪资福利|工作地点|投递方式|about\s+(?:us|the\s+(?:company|team|role))|benefits|perks|compensation|what\s+we\s+offer)(?:\s*[（(][^）)]{0,28}[）)])?\s*(?:[:：]\s*(.*))?$/i;

const BRACKETED_SECTION_HEADER_REGEX = /^(?:【([^】]+)】|\[([^\]]+)\])(?=\s*(?:[:：]|$))/;
const OTHER_SECTION_HEADER_REGEX = /^(?:[\p{L}][\p{L} ]{0,19}[:：]|[\u4e00-\u9fff]{1,4}(?:说明|事项|信息))$/u;

const INLINE_MUST_LOCK_REGEX =
  /(?:必须|精通|熟练掌握|硬性(?:要求|条件)|必备|深入理解|扎实掌握|\b(?:required|must(?:\s+have)?|mandatory|essential)\b)/i;

const INLINE_NICE_MODALITY_REGEX =
  /(?:优先(?!级|队列|调度)|加分|更佳|尤佳|亦可|\b(?:preferred|bonus|nice\s*to\s*have|good\s*to\s*have|a\s+plus|is\s+a\s+plus|plus)\b)/i;

const DEGREE_MINIMUM_REGEX =
  /(?:博士后|博后|博士|硕士|研究生|本科|大专|中专|技校|职高|高中)\s*(?:及)?以上|\b(?:postdoc(?:toral)?|ph\.?\s*d|doctorate|master(?:'s)?|bachelor(?:'s)?)\b(?:\s+degree)?\s+or\s+(?:higher|above|equivalent)\b/i;
const YEARS_MINIMUM_REGEX = /\d\s*年(?:及)?以上|\d\s*\+\s*(?:年|years?\b)/i;

function hasExplicitMustRequirement(text: string): boolean {
  return (
    INLINE_MUST_LOCK_REGEX.test(text) ||
    DEGREE_MINIMUM_REGEX.test(text) ||
    YEARS_MINIMUM_REGEX.test(text) ||
    /(?:需要|需|须|应当)\s*持有/.test(text)
  );
}

const TIERED_META_STOPWORDS = new Set([
  'nice',
  'bonus',
  'preferred',
  'required',
  'mandatory',
  'optional',
  'qualifications',
  'qualification',
  'responsibilities',
  'responsibility',
  'requirements',
  'requirement',
  'description',
  'overview',
  'benefits',
  'perks',
  'about',
  'must',
  'have',
  'should',
  'would',
  'could',
  'strong',
  'solid',
  'familiar',
  'familiarity',
  'proficient',
  'proficiency',
  'fluent',
  'fluency',
  'native',
  'bachelor',
  'master',
  'phd',
  'degree',
  'university',
  'college',
  'minimum',
  'basic',
  'key',
  'job',
  'position',
  'title',
  'company',
  'team',
  'summary',
  'what',
  'who',
  'you',
  'your',
  'our',
  'are',
  'will',
  'able',
  'using',
  'based',
  'related',
  'etc',
  'plus',
  'good',
  'great',
  'well',
  'hands',
  'hands-on',
  'excellent',
  'understanding',
  'knowledge',
  'skills',
  'skill',
  'ability',
  'working',
  'written',
  'spoken',
  'english',
  'chinese',
  'communication',
  'collaborate',
  'collaboration',
  'production',
  'build',
  'building',
  'develop',
  'developing',
  'development',
  'design',
  'designing',
  'system',
  'systems',
  'platform',
  'product',
  'products',
  'service',
  'services',
  'application',
  'applications',
  'software',
  'engineer',
  'engineering',
  'developer',
  'senior',
  'staff',
  'lead',
  'principal',
  'manager',
  'architect',
  'experience',
  'years',
  'year',
  'work',
  'role',
  'candidate',
  'ideal',
  'including',
  'across',
  'large',
  'scale',
  'complex',
  'modern',
  'best',
  'practices',
  'high-throughput',
  'throughput',
  'backend',
  'frontend',
  'fullstack',
  'full-stack',
  'global',
  'fintech',
  'automation',
  'cross-functional',
  'fast-paced',
  'end-to-end',
  'world-class',
  // Common English prepositions, conjunctions, pronouns, auxiliaries & generic verbs
  'in',
  'of',
  'on',
  'to',
  'at',
  'is',
  'as',
  'by',
  'or',
  'an',
  'be',
  'do',
  'if',
  'it',
  'no',
  'so',
  'up',
  'we',
  'us',
  'my',
  'me',
  'he',
  'hi',
  'am',
  'via',
  'per',
  'not',
  'but',
  'all',
  'any',
  'can',
  'may',
  'has',
  'had',
  'was',
  'are',
  'out',
  'off',
  'own',
  'new',
  'non',
  'one',
  'two',
  'top',
  'day',
  'end',
  'set',
  'use',
  'get',
  'run',
  'into',
  'onto',
  'over',
  'also',
  'both',
  'each',
  'more',
  'most',
  'some',
  'such',
  'than',
  'then',
  'them',
  'they',
  'their',
  'there',
  'these',
  'those',
  'been',
  'being',
  'were',
  'does',
  'done',
  'make',
  'made',
  'take',
  'give',
  'keep',
  'help',
  'drive',
  'deliver',
  'ensure',
  'maintain',
  'support',
  'improve',
  'optimize',
  'create',
  'implement',
  'write',
  'deploy',
  'mentor',
  'partner',
  'within',
  'without',
  'through',
  'between',
  'during',
  'around',
  'under',
  'above',
  'below',
  'degree',
  'cet-6',
  'cet-4',
]);

function normalizeLinesForKeywordExtraction(rawText: string): string {
  // Normalize each line: strip leading list numbering/bullets and join with ' ; '
  // so extractJdKeywords' "(?:\s+\d+)?" never stitches an item's trailing token with the next line's index (e.g. "Rust\n2"),
  // while keeping inline English phrasing intact so `Go` context & idiom filters ("Proficient in Go" vs "Good to go") work accurately.
  return rawText
    .replace(/'s\b/gi, ' ')
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^(?:\d{1,2}[.、)）]|[一二三四五六七八九十]+[、.)）]|[-•·*●▪◆])\s*/, '')
        .trim()
    )
    .filter(Boolean)
    .join(' ; ');
}

function extractTieredCleanKeywords(
  text: string,
  roleCategory?: RoleCategory,
  limit = 16
): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  const prepared = normalizeLinesForKeywordExtraction(cleaned);
  const raw = extractJdKeywords(prepared, roleCategory);
  const seen = new Set<string>();
  const prelim: string[] = [];
  for (const kw of raw) {
    const trimmed = kw.replace(/\s*\n\s*\d+$/, '').trim();
    const lower = trimmed.toLowerCase();
    const isStopwordWithNumber =
      /^[a-z-]+\s+\d+(?:\.\d+)*$/.test(lower) && TIERED_META_STOPWORDS.has(lower.split(/\s+/)[0]);
    if (!trimmed || TIERED_META_STOPWORDS.has(lower) || isStopwordWithNumber || seen.has(lower)) {
      continue;
    }
    seen.add(lower);
    prelim.push(trimmed);
  }

  // Drop redundant sub-tokens (e.g. "Web" when "Web Worker" is already extracted and "Web" never appears independently)
  const sortedByLenDesc = [...prelim].sort((a, b) => b.length - a.length);
  const dedupedLower = new Set<string>();
  let residual = prepared;
  for (const kw of sortedByLenDesc) {
    const rx = buildBoundaryAwareRegex(kw, true);
    if (!rx) continue;
    if (rx.test(residual)) {
      dedupedLower.add(kw.toLowerCase());
      residual = residual.replace(rx, ' ');
    }
  }

  return prelim.filter((kw) => dedupedLower.has(kw.toLowerCase())).slice(0, limit);
}

function splitMixedModalityLine(line: string): { mustPart: string; nicePart: string } {
  const clauses = line.split(/(?<=[；;。])/).map((c) => c.trim()).filter(Boolean);
  if (clauses.length > 1) {
    const mustClauses: string[] = [];
    const niceClauses: string[] = [];
    for (const clause of clauses) {
      const hasNice = INLINE_NICE_MODALITY_REGEX.test(clause);
      const hasMust = hasExplicitMustRequirement(clause);
      if (hasNice && !hasMust) {
        niceClauses.push(clause);
      } else {
        mustClauses.push(clause);
      }
    }
    if (niceClauses.length > 0 && mustClauses.length > 0) {
      return { mustPart: mustClauses.join(' '), nicePart: niceClauses.join(' ') };
    }
  }

  // Handle single-sentence comma split like "精通 TypeScript，有 Rust 经验优先"
  const commaParts = line.split(/[，,]/).map((c) => c.trim()).filter(Boolean);
  if (commaParts.length >= 2) {
    const mustParts: string[] = [];
    const niceParts: string[] = [];
    for (const part of commaParts) {
      const hasNice = INLINE_NICE_MODALITY_REGEX.test(part);
      const hasMust = hasExplicitMustRequirement(part);
      if (hasNice && !hasMust) {
        niceParts.push(part);
      } else {
        mustParts.push(part);
      }
    }
    if (niceParts.length > 0 && mustParts.length > 0) {
      return { mustPart: mustParts.join('，'), nicePart: niceParts.join('，') };
    }
  }

  return { mustPart: line, nicePart: '' };
}

function inferDegreeRank(text: string): number {
  const lower = text.toLowerCase();
  if (/博士后|博后|\bpost[ -]?doc(?:toral)?\b/i.test(lower)) return 6;
  if (/博士|ph\.?\s*d|doctorate/i.test(lower)) return 5;
  if (/硕士|研究生|master(?:'s)?|\bm\.?\s*(?:s|a|eng|sc|ba)\b/i.test(lower)) return 4;
  if (/本科|学士|bachelor(?:'s)?|\bb\.?\s*(?:s|a|e|eng|sc)\b/i.test(lower)) return 3;
  if (/大专|专科|associate/i.test(lower)) return 2;
  if (/中专|中等专业学校|技校|技工学校|职高|职业高中|高中|\bhigh school\b/i.test(lower)) return 1;
  return 0;
}

function getDegreeLabel(rank: number): string {
  switch (rank) {
    case 6:
      return '博士后';
    case 5:
      return '博士';
    case 4:
      return '硕士';
    case 3:
      return '本科';
    case 2:
      return '大专';
    case 1:
      return '高中/中职';
    default:
      return '未识别';
  }
}

export function mergeMonthIntervals(intervals: ReadonlyArray<readonly [number, number]>): Array<[number, number]> {
  if (intervals.length === 0) return [];
  const sorted = [...intervals]
    .map(([s, e]): [number, number] => [s, e])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const current = merged[merged.length - 1];
    const next = sorted[i];
    if (next[0] <= current[1]) {
      current[1] = Math.max(current[1], next[1]);
    } else {
      merged.push(next);
    }
  }
  return merged;
}

function isNonFullTimeExperience(exp: ResumeDocument['experience'][number]): boolean {
  if (
    exp.employmentType === 'internship' ||
    exp.employmentType === 'part-time' ||
    exp.employmentType === 'freelance'
  ) {
    return true;
  }
  return /(?:实习|兼职|自由职业|\bintern(?:ship)?\b|\bpart[- ]time\b|\bfreelance\b)/i.test(exp.role || '');
}

function getDaysInCalendarMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

function getCurrentMonthCoord(now: Date = new Date()): number {
  const year = now.getFullYear();
  const month1To12 = now.getMonth() + 1;
  const day = now.getDate();
  const dim = getDaysInCalendarMonth(year, month1To12);
  return year * 12 + (month1To12 - 1) + day / dim;
}

/**
 * Maps a start/end date token onto a continuous half-open month coordinate `[startCoord, endCoord)`
 * while preserving exact day-level precision for `YYYY-MM-DD` / `MM/DD/YYYY` dates.
 */
function parseExperienceBoundaryMonthCoord(
  raw: string,
  boundary: 'start' | 'end',
  nowCoord: number,
): number | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (PRESENT_END_DATE_REGEX.test(trimmed)) {
    return nowCoord;
  }

  const ymd = trimmed.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (month < 1 || month > 12) return null;
    const dim = getDaysInCalendarMonth(year, month);
    if (day < 1 || day > dim) return null;
    const base = year * 12 + (month - 1);
    return boundary === 'start' ? base + (day - 1) / dim : base + day / dim;
  }

  const mdy = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (mdy) {
    const month = Number(mdy[1]);
    const day = Number(mdy[2]);
    const year = Number(mdy[3]);
    if (month >= 1 && month <= 12) {
      const dim = getDaysInCalendarMonth(year, month);
      if (day >= 1 && day <= dim) {
        const base = year * 12 + (month - 1);
        return boundary === 'start' ? base + (day - 1) / dim : base + day / dim;
      }
    }
  }

  const monthIdx = parseDateToMonthIndex(trimmed);
  if (monthIdx === null) return null;
  return boundary === 'start' ? monthIdx - 1 : monthIdx;
}

function mergeContinuousIntervals(
  intervals: ReadonlyArray<readonly [number, number]>,
): Array<[number, number]> {
  if (intervals.length === 0) return [];
  const sorted = [...intervals]
    .map(([s, e]): [number, number] => [s, e])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const current = merged[merged.length - 1];
    const next = sorted[i];
    if (next[0] <= current[1]) {
      current[1] = Math.max(current[1], next[1]);
    } else {
      merged.push(next);
    }
  }
  return merged;
}

function formatUnroundedYearsDisplay(rawYears: number): string {
  const floored = Math.floor((rawYears + 1e-7) * 10) / 10;
  return String(Number(floored.toFixed(1)));
}

function estimateResumeYears(doc: ResumeDocument): {
  years: number | null;
  displayYears: string | null;
  sourceNote: string;
} {
  const rawYoe = (doc.basics.yearsOfExperience || '').trim();
  const explicitYears = parseResumeYears(rawYoe);

  const nowCoord = getCurrentMonthCoord();
  const fullTimeIntervals: Array<[number, number]> = [];
  let sawFutureFullTimeRange = false;

  for (const exp of doc.experience) {
    if (isNonFullTimeExperience(exp)) continue;
    const startCoord = parseExperienceBoundaryMonthCoord(exp.startDate, 'start', nowCoord);
    const rawEndCoord = parseExperienceBoundaryMonthCoord(exp.endDate, 'end', nowCoord);
    if (startCoord === null || rawEndCoord === null || rawEndCoord <= startCoord) continue;

    // Exclude future stints that have not yet started as of verification time
    if (startCoord > nowCoord) {
      sawFutureFullTimeRange = true;
      continue;
    }

    // Clamp future end dates to the current verification date
    const effectiveEndCoord = Math.min(rawEndCoord, nowCoord);
    if (effectiveEndCoord > startCoord) {
      fullTimeIntervals.push([startCoord, effectiveEndCoord]);
    }
  }

  const mergedIntervals = mergeContinuousIntervals(fullTimeIntervals);
  const totalMonths = mergedIntervals.reduce((sum, [s, e]) => sum + Math.max(0, e - s), 0);
  // Keep exact unrounded floating-point tenure so < 1 yr (`0.84` / `0.97`) never rounds up to `1.0`!
  const timelineYears = totalMonths > 0 ? totalMonths / 12 : null;
  const timelineDisplay = timelineYears !== null ? formatUnroundedYearsDisplay(timelineYears) : null;

  if (explicitYears !== null && timelineYears !== null) {
    const chosen = Math.max(explicitYears, timelineYears);
    return {
      years: chosen,
      displayYears: formatUnroundedYearsDisplay(chosen),
      sourceNote: `简历标注「${rawYoe}」/ 全职合并时间轴约 ${timelineDisplay} 年`,
    };
  }
  if (explicitYears !== null) {
    return {
      years: explicitYears,
      displayYears: formatUnroundedYearsDisplay(explicitYears),
      sourceNote: `简历标注「${rawYoe}」`,
    };
  }
  if (timelineYears !== null) {
    return {
      years: timelineYears,
      displayYears: timelineDisplay,
      sourceNote: `全职工作时间轴合并约 ${timelineDisplay} 年`,
    };
  }
  if (sawFutureFullTimeRange) {
    return {
      years: 0,
      displayYears: '0',
      sourceNote: '全职工作时间轴仅含尚未到达的未来日期区间（有效工龄 0 年）',
    };
  }
  return {
    years: null,
    displayYears: null,
    sourceNote: '简历未标注工作年限且缺少完整全职起止时间',
  };
}

function parseResumeYears(text: string): number | null {
  const arabic = /^(\d+(?:\.\d+)?)\+?$|(?<![\d.])(\d+(?:\.\d+)?)\s*\+?\s*(?:余?\s*(?:年|载)(\s*半)?|years?\b|yrs?\b)/i.exec(text);
  if (arabic) {
    const years = Number(arabic[1] ?? arabic[2]) + (arabic[3] ? 0.5 : 0);
    return years <= 50 ? years : null;
  }
  const chinese = /(?<![零〇一二两三四五六七八九十])((?:[一二两三四五]?十[一二三四五六七八九]?|[一二两三四五六七八九]))\s*余?\s*(?:年|载)(\s*半)?/.exec(text);
  if (chinese) {
    const digits = '零一二三四五六七八九';
    const [tens, ones] = chinese[1].replace('两', '二').split('十');
    const whole = ones === undefined
      ? digits.indexOf(tens)
      : (tens ? digits.indexOf(tens) : 1) * 10 + (ones ? digits.indexOf(ones) : 0);
    const years = whole + (chinese[2] ? 0.5 : 0);
    return years <= 50 ? years : null;
  }
  return /半年|半载/.test(text) ? 0.5 : null;
}

const TECHNICAL_CREDENTIAL_PREFIX = String.raw`(?:\b(?:OAuth2?(?:\.0)?|JWT|SSO|m?TLS|SSL|X\.509|HTTPS|CA)\b|身份|实名|统一|双向|数字)\s*`;
const GENERIC_CREDENTIAL_ENTITY = String.raw`(?:证书|认证|\bcertificat(?:es?|ions?)\b)`;
const TECHNICAL_CREDENTIAL_ENTITY = new RegExp(`${TECHNICAL_CREDENTIAL_PREFIX}${GENERIC_CREDENTIAL_ENTITY}`, 'i');
const CREDENTIAL_ENTITY = String.raw`(?:(?<!${TECHNICAL_CREDENTIAL_PREFIX})${GENERIC_CREDENTIAL_ENTITY}|资格(?:证(?:书)?)?|执业|规培证?|规范化培训|职称|执照|持证|合格证|结业证|法考|司法考试|(?:注册)?会计师|审计师|税务师|精算师|(?:特许)?金融分析师|医师|护师|药师|技师|(?:[一二]级)?建造师|(?:注册)?(?:建筑师|结构工程师|电气工程师)|消防工程师|律师|教师|导游|安全员|焊工|电工|驾照|雅思|托福|英语[四六]级|日语能力(?:考试|测试)|项目管理专业人士|\b(?:CPA|CFA|PMP|FRM|ACCA|CKA|CKAD|CKS|CISSP|CISP|JLPT|IELTS|TOEFL|CET|TEM|CATTI|(?:AWS|GCP)\s+Certified|certified|qualifications?|licen[cs]e[ds]?|licensure)\b)`;
const NON_HELD_CREDENTIAL_ENTITY_REGEX = new RegExp(CREDENTIAL_ENTITY, 'i');
const NON_HELD_STATUS = String.raw`(?:尚?未(?:取得|获得|持有|通过|拿到|考取|注册)|(?:尚在|正在)?(?:报考|备考)|在考(?!虑|察|勤|量|查)|(?:在培|规培中)|(?:认定|申请|审核|考试)中|待(?:取得|考取)|已(?:过期|失效)|拟(?:于|在)[^()（）]{0,12}取得|(?:拟|准备|计划|正在|预计)\s*(?:\d{2,4}\s*年?(?:\d{1,2}月?)?\s*)?(?:考取|考(?!虑|察|勤|量|查)|申请|参加|取得|获得|拿到|通过|获证|拿证)|\b(?:not\s+(?:yet\s+)?(?:certified|licensed|obtained)|preparing\s+for|studying\s+for|sitting|candidate|pending|in\s+progress|expired)\b)`;
const NEGATED_CREDENTIAL = String.raw`(?:(?:没有|暂无|并非|无|非)\s*(?:相关\s*)?(?=${CREDENTIAL_ENTITY})|${CREDENTIAL_ENTITY}\s*[:：（(\[【［]?\s*(?:在读|(?:无|非)(?=\s*(?:[)）\]】］]|$)))|\b(?:no|not\s+an?)\s+(?:(?:valid|active)\s+)?(?=${CREDENTIAL_ENTITY}))`;
const NON_HELD_CREDENTIAL_REGEX = new RegExp(`${NON_HELD_STATUS}|${NEGATED_CREDENTIAL}`, 'i');
const STANDALONE_NON_HELD_STATUS = new RegExp(`^(?:目前|现|正|正在|尚|仍)?(?:${NON_HELD_STATUS}|在读|没有|暂无|并非|无|非)\\s*中?$`, 'i');

export function stripNonHeldCredentialClauses(text: string, isCertificationField = false): string {
  const raw = (text || '').trim();
  if (!NON_HELD_CREDENTIAL_REGEX.test(raw) && !/(?:[，,]\s*[(（]?\s*(?:没有|暂无|并非|无|非|在读))/.test(raw)) return raw;

  const kept: string[] = [];
  let start = 0;
  let depth = 0;
  let followsComma = false;
  let changed = false;
  const hasCredential = (clause: string) => NON_HELD_CREDENTIAL_ENTITY_REGEX.test(clause) ||
    (isCertificationField && !TECHNICAL_CREDENTIAL_ENTITY.test(clause));
  const append = (end: number) => {
    const clause = raw.slice(start, end).trim();
    if (followsComma && kept.length > 0 &&
        hasCredential(kept[kept.length - 1]) &&
        STANDALONE_NON_HELD_STATUS.test(clause.replace(/^[（(\[【［]|[）)\]】］]$/g, '').trim())) {
      kept[kept.length - 1] = '';
      changed = true;
      return;
    }
    if (!hasCredential(clause)) {
      kept.push(clause);
      return;
    }
    const status = NON_HELD_CREDENTIAL_REGEX.exec(clause);
    if (!status) {
      kept.push(clause);
      return;
    }
    changed = true;
    const prefix = clause.slice(0, status.index).replace(/[（(\[【［][^）)\]】］]*$/, '').trim();
    // Preserve prose before a negative credential, but never leave the credential before its own modifier.
    kept.push(isCertificationField || NON_HELD_CREDENTIAL_ENTITY_REGEX.test(prefix) ? '' : prefix);
  };
  for (const { 0: token, index } of raw.matchAll(/[()（）\[\]【】［］，,；;。！？!?\n]|但/g)) {
    if (/[（(\[【［]/.test(token)) depth++;
    else if (/[）)\]】］]/.test(token)) depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      append(index);
      start = index + token.length;
      followsComma = token === '，' || token === ',';
    }
  }
  append(raw.length);
  return changed ? kept.filter(Boolean).join('，') : raw;
}

function extractHardGates(mustHaveText: string, doc?: ResumeDocument): TieredJdHardGate[] {
  const gates: TieredJdHardGate[] = [];
  const text = mustHaveText.trim();
  if (!text) return gates;

  // 1. Degree hard gate
  const degreeMatch = text.match(
    /(?:统招|全日制|985\s*[/、]?\s*211\s*)?(?:博士后|博后|博士|硕士|研究生|本科|大专)(?:\s*(?:及)?以上(?:学历)?)?|(?:中专|技校|职高|高中)(?=\s*(?:及?以上|学历|[，,。；;\n]|$))(?:\s*(?:及)?以上(?:学历)?)?|(?:\b(?:postdoc(?:toral)?|ph\.?\s*d|doctorate|master(?:'s)?|bachelor(?:'s)?|high school)\b(?:\s+degree)?(?:\s+or\s+(?:higher|above|equivalent))?)/i
  );
  if (degreeMatch) {
    const rawRequirement = degreeMatch[0].trim();
    const requiredRank = inferDegreeRank(rawRequirement);
    if (!doc) {
      gates.push({
        kind: 'degree',
        rawRequirement,
        resumeStatus: 'unverified',
        note: '提供简历后可自动核对教育背景学历层级。',
      });
    } else if (doc.education.length === 0) {
      gates.push({
        kind: 'degree',
        rawRequirement,
        resumeStatus: 'unverified',
        note: '简历尚未填写教育背景，请补充院校与学位信息。',
      });
    } else {
      const highestRank = doc.education.reduce(
        (max, ed) => Math.max(max, inferDegreeRank(`${ed.degree} ${ed.major} ${ed.school}`)),
        0
      );
      if (highestRank === 0) {
        gates.push({
          kind: 'degree',
          rawRequirement,
          resumeStatus: 'unverified',
          note: '教育背景未明确标出标准学位（本科/硕士/博士），建议规范填写。',
        });
      } else if (highestRank >= requiredRank) {
        gates.push({
          kind: 'degree',
          rawRequirement,
          resumeStatus: 'matched',
          note: `最高学历为${getDegreeLabel(highestRank)}，满足要求。`,
        });
      } else {
        gates.push({
          kind: 'degree',
          rawRequirement,
          resumeStatus: 'gap',
          note: `简历最高学历为${getDegreeLabel(highestRank)}，低于 JD 要求的${getDegreeLabel(requiredRank)}门槛。`,
        });
      }
    }
  }

  // 2. Years of experience hard gate
  const yearsMatch = text.match(
    /(\d{1,2})\s*(?:[-~～]\s*\d{1,2}\s*)?(?:\+|年及以上|年以上|年以上相关|年(?:以上)?(?:前端|后端|全栈|研发|开发|工作|相关|算法|产品|设计|运营|管理|测试|运维|项目|实战)?经验)|(\d{1,2})\+?\s*(?:-\s*\d{1,2}\s*)?years?(?:\s+of)?(?:\s+[A-Za-z/+-]+){0,3}\s+experience/i
  );
  if (yearsMatch) {
    const rawRequirement = yearsMatch[0].trim();
    const reqYears = Number(yearsMatch[1] || yearsMatch[2] || 0);
    if (reqYears > 0) {
      if (!doc) {
        gates.push({
          kind: 'years',
          rawRequirement,
          resumeStatus: 'unverified',
          note: '提供简历后可自动核对工作年限。',
        });
      } else {
        const est = estimateResumeYears(doc);
        if (est.years === null) {
          gates.push({
            kind: 'years',
            rawRequirement,
            resumeStatus: 'unverified',
            note: `${est.sourceNote}，建议在基础信息补全工作年限。`,
          });
        } else if (est.years + 1e-7 >= reqYears) {
          gates.push({
            kind: 'years',
            rawRequirement,
            resumeStatus: 'matched',
            note: `${est.sourceNote}，满足 ${reqYears} 年门槛。`,
          });
        } else {
          gates.push({
            kind: 'years',
            rawRequirement,
            resumeStatus: 'gap',
            note: `${est.sourceNote}，低于 JD 要求的 ${reqYears} 年，建议在首屏强化等价高密度项目成果。`,
          });
        }
      }
    }
  }

  // 3a. Independent Language Capability Hard Gates (never early-break across distinct language exams)
  const resumeCertCorpus = doc
    ? [
        doc.basics.headline,
        doc.basics.summary,
        ...doc.certifications.map((cert) => stripNonHeldCredentialClauses(cert, true)),
        ...doc.skills.flatMap((s) => [s.category, ...s.items]),
        ...doc.education.flatMap((ed) => [ed.school, ed.degree, ed.honors || '']),
        ...(doc.customSections || []).flatMap((cs) => [cs.title, ...cs.items]),
      ].map((text) => stripNonHeldCredentialClauses(text)).join('\n')
    : '';

  const parseZhJlptLevel = (zhDigit?: string): number | null => {
    const map: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5 };
    return zhDigit && Object.hasOwn(map, zhDigit) ? map[zhDigit] : null;
  };

  const extractBestResumeJlptLevel = (corpus: string): number | null => {
    let best: number | null = null;
    const consider = (lv: number | null) => {
      if (lv !== null && lv >= 1 && lv <= 5) {
        best = best === null ? lv : Math.min(best, lv);
      }
    };
    const directRx =
      /(?:JLPT[\s/-]*N([1-5])|(?:日语|日本语)(?:能力(?:考试|测试|考)?)?[\s:：/-]*(?:N([1-5])|(一|二|三|四|五)级))/gi;
    let m: RegExpExecArray | null;
    while ((m = directRx.exec(corpus)) !== null) {
      consider(m[1] ? Number(m[1]) : m[2] ? Number(m[2]) : parseZhJlptLevel(m[3]));
    }
    for (const line of corpus.split('\n')) {
      if (/(?:JLPT|日语|日本语|Japanese)/i.test(line)) {
        const lineMatches = line.matchAll(/\bN([1-5])\b/gi);
        for (const lm of lineMatches) {
          consider(Number(lm[1]));
        }
      }
    }
    return best;
  };

  const extractBestExamScore = (
    corpus: string,
    scoreRegex: RegExp,
    minValid: number,
    maxValid: number,
  ): number | null => {
    let best: number | null = null;
    let m: RegExpExecArray | null;
    while ((m = scoreRegex.exec(corpus)) !== null) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val >= minValid && val <= maxValid) {
        best = best === null ? val : Math.max(best, val);
      }
    }
    return best;
  };

  const languageGateSpecs: Array<{
    key: string;
    regex: RegExp;
    suppressGeneralEnglish?: boolean;
    verify: (
      corpus: string,
      match: RegExpMatchArray,
      d: ResumeDocument,
    ) => { status: 'matched' | 'unverified' | 'gap'; note: string };
  }> = [
    {
      key: 'cet-6',
      regex: /(?:CET-?6|大学英语六级|英语六级)/i,
      suppressGeneralEnglish: true,
      verify: (corpus) => {
        if (/(?:CET-?6|英语六级|大学英语六级|IELTS|雅思|TOEFL|托福|TEM-?8|专八)/i.test(corpus)) {
          return { status: 'matched', note: '简历已注明英语六级或更高级别英文能力证明。' };
        }
        if (/(?:CET-?4|英语四级|大学英语四级)/i.test(corpus)) {
          return { status: 'gap', note: '简历目前仅标注 CET-4，低于 JD 要求的 CET-6。' };
        }
        return { status: 'unverified', note: '简历未标注 CET-6 / 英语水平，如已通过请在证书栏补充。' };
      },
    },
    {
      key: 'cet-4',
      regex: /(?:CET-?4|大学英语四级|英语四级)/i,
      suppressGeneralEnglish: true,
      verify: (corpus) => {
        if (/(?:CET-?4|英语四级|大学英语四级|CET-?6|英语六级|大学英语六级|IELTS|雅思|TOEFL|托福|TEM-?8|专八)/i.test(corpus)) {
          return { status: 'matched', note: '简历已注明英语四级或更高级别英文能力证明。' };
        }
        return { status: 'unverified', note: '简历未标注 CET-4 / 英语水平，如已通过请在证书栏补充。' };
      },
    },
    {
      key: 'tem-8',
      regex: /(?:TEM-?8|英语专业八级|专八)/i,
      suppressGeneralEnglish: true,
      verify: (corpus) => {
        if (/(?:TEM-?8|英语专业八级|专八)/i.test(corpus)) {
          return { status: 'matched', note: '简历已包含英语专八证明。' };
        }
        return { status: 'unverified', note: '简历未检出英语专八证明，如持有请补充至证书荣誉。' };
      },
    },
    {
      key: 'ielts',
      regex: /(?:IELTS|雅思)(?:\s*(?:>=|≥|不低于|达到|至少)?\s*(\d(?:\.\d)?)\s*(?:\+|分)?(?:及以上|以上)?)?/i,
      suppressGeneralEnglish: true,
      verify: (corpus, match) => {
        const rawReq = match[0].trim();
        const parsedReq = match[1] ? Number(match[1]) : NaN;
        const reqScore = parsedReq >= 4 && parsedReq <= 9 ? parsedReq : null;
        if (!/(?:IELTS|雅思)/i.test(corpus)) {
          return { status: 'unverified', note: `简历未检出雅思（IELTS）成绩，如持有请补充至证书荣誉。` };
        }
        const bestScore = extractBestExamScore(
          corpus,
          /(?:IELTS|雅思)\s*(?:成绩|总分|分数|overall|score|band)?\s*[:：]?\s*(\d(?:\.\d)?)/gi,
          1,
          9,
        );
        if (reqScore !== null) {
          if (bestScore === null) {
            return {
              status: 'unverified',
              note: `简历已提及雅思但未注明具体分数，请核实是否达到「${rawReq}」。`,
            };
          }
          if (bestScore >= reqScore) {
            return {
              status: 'matched',
              note: `简历雅思成绩 ${bestScore}，满足「${rawReq}」门槛。`,
            };
          }
          return {
            status: 'gap',
            note: `简历雅思成绩 ${bestScore}，低于 JD 要求的「${rawReq}」门槛。`,
          };
        }
        return { status: 'matched', note: '简历已包含雅思（IELTS）成绩记录。' };
      },
    },
    {
      key: 'toefl',
      regex: /(?:TOEFL|托福)(?:\s*(?:iBT)?\s*(?:>=|≥|不低于|达到|至少)?\s*(\d{2,3})\s*(?:\+|分)?(?:及以上|以上)?)?/i,
      suppressGeneralEnglish: true,
      verify: (corpus, match) => {
        const rawReq = match[0].trim();
        const parsedReq = match[1] ? Number(match[1]) : NaN;
        const reqScore = parsedReq >= 60 && parsedReq <= 120 ? parsedReq : null;
        if (!/(?:TOEFL|托福)/i.test(corpus)) {
          return { status: 'unverified', note: `简历未检出托福（TOEFL）成绩，如持有请补充至证书荣誉。` };
        }
        const bestScore = extractBestExamScore(
          corpus,
          /(?:TOEFL|托福)(?:\s*iBT)?\s*(?:成绩|总分|分数|score)?\s*[:：]?\s*(\d{2,3})/gi,
          40,
          120,
        );
        if (reqScore !== null) {
          if (bestScore === null) {
            return {
              status: 'unverified',
              note: `简历已提及托福但未注明具体分数，请核实是否达到「${rawReq}」。`,
            };
          }
          if (bestScore >= reqScore) {
            return {
              status: 'matched',
              note: `简历托福成绩 ${bestScore}，满足「${rawReq}」门槛。`,
            };
          }
          return {
            status: 'gap',
            note: `简历托福成绩 ${bestScore}，低于 JD 要求的「${rawReq}」门槛。`,
          };
        }
        return { status: 'matched', note: '简历已包含托福（TOEFL）成绩记录。' };
      },
    },
    {
      key: 'jlpt',
      regex: /(?:JLPT[\s/-]*N([1-5])|(?:日语|日本语)(?:能力(?:考试|测试|考)?)?\s*N([1-5])|(?:日语|日本语)(一|二|三|四|五)级)(?:及以上|以上)?/i,
      verify: (corpus, match) => {
        const rawReq = match[0].trim();
        const reqLevel =
          (match[1] ? Number(match[1]) : match[2] ? Number(match[2]) : parseZhJlptLevel(match[3])) ?? 2;
        const bestResumeLevel = extractBestResumeJlptLevel(corpus);
        if (bestResumeLevel === null) {
          return {
            status: 'unverified',
            note: `简历未检出日语等级证明（要求 ${rawReq}），如持有请补充至证书荣誉。`,
          };
        }
        if (bestResumeLevel <= reqLevel) {
          return {
            status: 'matched',
            note: `简历已包含日语 N${bestResumeLevel} 等级证明，满足「${rawReq}」要求。`,
          };
        }
        return {
          status: 'gap',
          note: `简历目前仅标注日语 N${bestResumeLevel}，未达到 JD 要求的「${rawReq}」。`,
        };
      },
    },
  ];

  const seenLanguageKeys = new Set<string>();
  let matchedSpecificEnglishExam = false;
  for (const spec of languageGateSpecs) {
    if (spec.key === 'cet-4' && seenLanguageKeys.has('cet-6')) continue;
    const m = text.match(spec.regex);
    if (!m) continue;
    seenLanguageKeys.add(spec.key);
    if (spec.suppressGeneralEnglish) matchedSpecificEnglishExam = true;
    const rawRequirement = m[0].trim();
    if (!doc) {
      gates.push({
        kind: 'language-cert',
        subKind: 'language',
        rawRequirement,
        resumeStatus: 'unverified',
        note: '提供简历后可自动核对语言条件。',
      });
    } else {
      const verified = spec.verify(resumeCertCorpus, m, doc);
      gates.push({
        kind: 'language-cert',
        subKind: 'language',
        rawRequirement,
        resumeStatus: verified.status,
        note: verified.note,
      });
    }
  }

  if (!matchedSpecificEnglishExam) {
    const generalEnglishMatch = text.match(
      /(?:(?:流利|无障碍|熟练|良好).{0,6}(?:英文|英语)(?:读写|沟通|交流|阅读)?|(?:英文|英语)(?:流利|读写熟练|作为工作语言)|\b(?:fluent|proficient)\s+(?:in\s+)?english\b|\benglish\s+(?:proficiency|fluency)\b)/i,
    );
    if (generalEnglishMatch) {
      const rawRequirement = generalEnglishMatch[0].trim();
      if (!doc) {
        gates.push({
          kind: 'language-cert',
          subKind: 'language',
          rawRequirement,
          resumeStatus: 'unverified',
          note: '提供简历后可自动核对语言条件。',
        });
      } else {
        const hasEnglishEvidence =
          /(?:CET-?6|英语六级|IELTS|雅思|TOEFL|托福|TEM-?8|专八|英文文档|英文\s*RFC|英文沟通|流利英语|bilingual|fluent\s+english)/i.test(
            resumeCertCorpus,
          ) ||
          doc.locale === 'en-US' ||
          doc.locale === 'bilingual';
        gates.push({
          kind: 'language-cert',
          subKind: 'language',
          rawRequirement,
          resumeStatus: hasEnglishEvidence ? 'matched' : 'unverified',
          note: hasEnglishEvidence
            ? '简历具备英文证书、英文工作证明或双语版本支撑。'
            : '简历未显式体现英文读写/沟通证明，建议在证书或技能栏补充。',
        });
      }
    }
  }

  // 3b. Independent Professional Qualification & License Hard Gates (collect ALL distinct certificates, never break!)
  const certGateSpecs: Array<{
    key: string;
    label: string;
    jdRegex: RegExp;
    guardExclude?: RegExp;
    resumeRegex: RegExp;
  }> = [
    {
      key: 'PMP',
      label: 'PMP',
      jdRegex: /\bPMP\b|项目管理专业人士(?:认证|证书)?/i,
      resumeRegex: /\bPMP\b|项目管理专业人士|Project\s+Management\s+Professional/i,
    },
    {
      key: 'CPA',
      label: 'CPA',
      jdRegex: /\bCPA\b|注册会计师(?:证书|资格)?/i,
      guardExclude: /\bCPA\s*(?:\/|\s*、\s*)?(?:CPC|CPM|ROI|ROAS|投放|买量)/i,
      resumeRegex: /\bCPA\b|注册会计师/i,
    },
    {
      key: 'CFA',
      label: 'CFA',
      jdRegex: /\bCFA\b|特许金融分析师/i,
      resumeRegex: /\bCFA\b|特许金融分析师/i,
    },
    {
      key: 'ACCA',
      label: 'ACCA',
      jdRegex: /\bACCA\b/i,
      resumeRegex: /\bACCA\b/i,
    },
    {
      key: 'FRM',
      label: 'FRM',
      jdRegex: /\bFRM\b/i,
      resumeRegex: /\bFRM\b/i,
    },
    {
      key: 'CKA',
      label: 'CKA',
      jdRegex: /\bCKA\b|Certified\s+Kubernetes\s+Administrator/i,
      resumeRegex: /\bCKA\b|Certified\s+Kubernetes\s+Administrator/i,
    },
    {
      key: 'CKAD',
      label: 'CKAD',
      jdRegex: /\bCKAD\b|Certified\s+Kubernetes\s+Application\s+Developer/i,
      resumeRegex: /\bCKAD\b|Certified\s+Kubernetes\s+Application\s+Developer/i,
    },
    {
      key: 'CKS',
      label: 'CKS',
      jdRegex: /\bCKS\b|Certified\s+Kubernetes\s+Security\s+Specialist/i,
      resumeRegex: /\bCKS\b|Certified\s+Kubernetes\s+Security\s+Specialist/i,
    },
    {
      key: 'AWS-CERTIFIED',
      label: 'AWS Certified',
      jdRegex: /\bAWS\s+Certified(?:\s+[A-Za-z-]+){0,3}\b/i,
      resumeRegex: /\bAWS\s+Certified\b/i,
    },
    {
      key: 'CISSP',
      label: 'CISSP/CISP',
      jdRegex: /\b(?:CISSP|CISP)\b/i,
      resumeRegex: /\b(?:CISSP|CISP)\b/i,
    },
    {
      key: 'LEGAL-BAR',
      label: '法律职业资格/法考',
      jdRegex: /(?:法律职业资格(?:证[书A-C]?)?|通过法考|司法考试|法考(?:\s*A\s*证)?|律师执业证)/i,
      resumeRegex: /(?:法律职业资格|法考|司法考试|律师执业证)/i,
    },
    {
      key: 'MEDICAL-LICENSE',
      label: '执业医师资格',
      jdRegex: /(?:执业医师(?:资格证?)?|医师(?:执业证|资格证))/i,
      resumeRegex: /(?:执业医师(?:资格证?)?|医师(?:执业证|资格证))/i,
    },
    {
      key: 'MEDICAL-RESIDENCY',
      label: '住院医师规范化培训合格证',
      jdRegex: /(?:住院医师规范化培训(?:合格证)?|规培证)/i,
      resumeRegex: /(?:住院医师规范化培训合格证|完成住院医师规范化培训|规培证)/i,
    },
    {
      key: 'TEACHER-CERT',
      label: '教师资格证',
      jdRegex: /教师资格证/i,
      resumeRegex: /教师资格证/i,
    },
    {
      key: 'CONSTRUCTOR-CERT',
      label: '注册执业建造/工程资格',
      jdRegex: /(?:一级建造师|二级建造师|注册建筑师|注册结构工程师|注册电气工程师)/i,
      resumeRegex: /(?:一级建造师|二级建造师|注册建筑师|注册结构工程师|注册电气工程师)/i,
    },
  ];

  const seenCertKeys = new Set<string>();
  for (const certSpec of certGateSpecs) {
    if (seenCertKeys.has(certSpec.key)) continue;
    if (certSpec.guardExclude && certSpec.guardExclude.test(text) && !/证书|资格|持证|持有/.test(text)) {
      continue;
    }
    const m = text.match(certSpec.jdRegex);
    if (!m) continue;
    seenCertKeys.add(certSpec.key);
    const rawRequirement = m[0].trim();
    if (!doc) {
      gates.push({
        kind: 'language-cert',
        subKind: 'certification',
        rawRequirement,
        resumeStatus: 'unverified',
        note: `提供简历后可自动核对 ${certSpec.label} 职业资格证书。`,
      });
    } else if (certSpec.resumeRegex.test(resumeCertCorpus)) {
      gates.push({
        kind: 'language-cert',
        subKind: 'certification',
        rawRequirement,
        resumeStatus: 'matched',
        note: `简历证书栏已命中 ${certSpec.label} 认证。`,
      });
    } else {
      gates.push({
        kind: 'language-cert',
        subKind: 'certification',
        rawRequirement,
        resumeStatus: 'unverified',
        note: `简历未检出 ${certSpec.label} 认证，如已持有建议在证书荣誉中显式列出。`,
      });
    }
  }

  return gates;
}

/**
 * 块级状态机 + 行内情态词分层解析 JD 要求：
 * - 独立加分标题（加分项 / 优先条件 / Nice to have / Preferred Qualifications / Bonus 等）
 *   将下方子行归入加分项，显式必备与硬门槛仍归入必备要求，直到遇到下一章节标题；
 * - 行内情态词：单行含 优先/加分/更佳/preferred/bonus/plus 降级为加分项，
 *   含 必须/精通/熟练掌握/required/must 锁定为硬门槛；
 * - 抽取学历 / 年限 / 语言证书硬门槛并与简历客观核对。
 */
export function parseTieredJdRequirements(
  jdText: string,
  roleCategory?: RoleCategory,
  doc?: ResumeDocument
): TieredJdParseResult {
  const cleaned = (jdText || '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) {
    return {
      mustHaveText: '',
      niceToHaveText: '',
      mustHaveKeywords: [],
      niceToHaveKeywords: [],
      hardGates: [],
    };
  }

  const lines = cleaned.split('\n');
  const mustLines: string[] = [];
  const niceLines: string[] = [];
  let sectionMode: 'must' | 'nice' | 'neutral' = 'must';

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const bracketedHeader = trimmed.match(BRACKETED_SECTION_HEADER_REGEX);
    const heading = bracketedHeader
      ? `${(bracketedHeader[1] ?? bracketedHeader[2]).trim()}${trimmed.slice(bracketedHeader[0].length)}`
      : trimmed;
    const mustHeaderMatch = heading.match(MUST_SECTION_HEADER_REGEX);
    if (mustHeaderMatch) {
      sectionMode = 'must';
      const inlineRemainder = (mustHeaderMatch[1] || '').trim();
      if (inlineRemainder) {
        mustLines.push(inlineRemainder);
      }
      continue;
    }

    const niceHeaderMatch = heading.match(NICE_SECTION_HEADER_REGEX);
    const neutralHeaderMatch = heading.match(NEUTRAL_SECTION_HEADER_REGEX);
    if (niceHeaderMatch) sectionMode = 'nice';
    if (neutralHeaderMatch) sectionMode = 'neutral';

    const headerMatch = niceHeaderMatch ?? neutralHeaderMatch;
    const line = headerMatch ? (headerMatch[1] || '').trim() : trimmed;
    if (!line) continue;

    const hasMustRequirement = hasExplicitMustRequirement(line);
    if (sectionMode === 'nice') {
      const isOtherSectionHeader = OTHER_SECTION_HEADER_REGEX.test(heading) || bracketedHeader?.[0] === trimmed;
      if (hasMustRequirement) {
        mustLines.push(line);
      } else if (!niceHeaderMatch && isOtherSectionHeader) {
        sectionMode = 'neutral';
      } else {
        niceLines.push(line);
      }
      continue;
    }

    if (sectionMode === 'neutral') {
      if (hasMustRequirement) mustLines.push(line);
      continue;
    }

    const hasInlineNice = INLINE_NICE_MODALITY_REGEX.test(line);
    if (hasInlineNice && !hasMustRequirement) {
      niceLines.push(line);
    } else if (hasInlineNice && hasMustRequirement) {
      const { mustPart, nicePart } = splitMixedModalityLine(line);
      if (mustPart) mustLines.push(mustPart);
      if (nicePart) niceLines.push(nicePart);
    } else {
      mustLines.push(line);
    }
  }

  const mustHaveText = mustLines.join('\n');
  const niceToHaveText = niceLines.join('\n');

  const mustHaveKeywords = extractTieredCleanKeywords(mustHaveText, roleCategory, 16);
  const mustLowerSet = new Set(mustHaveKeywords.map((k) => k.toLowerCase()));
  const niceRawKeywords = extractTieredCleanKeywords(niceToHaveText, roleCategory, 12);
  const niceToHaveKeywords = niceRawKeywords.filter((k) => !mustLowerSet.has(k.toLowerCase()));
  const hardGates = extractHardGates(mustHaveText, doc);

  return {
    mustHaveText,
    niceToHaveText,
    mustHaveKeywords,
    niceToHaveKeywords,
    hardGates,
  };
}

/**
 * 结合目标 JD 块级分层，对项目经历进行确定性相关性打分与重排规划，
 * 同时为每段工作经历生成段内王牌要点置顶建议与一页纸预算条数。
 * 合规红线：永不建议打乱工作经历（doc.experience）的时间倒序！
 */
export function computeRelevanceReorderPlan(
  doc: ResumeDocument,
  targetJd?: string
): RelevanceReorderPlan {
  const effectiveJd = (targetJd ?? doc.targetJd ?? '').trim();
  const roleCategory = doc.targetProfile?.roleCategory;
  const tiered = parseTieredJdRequirements(effectiveJd, roleCategory, doc);
  const hasKeywords = tiered.mustHaveKeywords.length > 0 || tiered.niceToHaveKeywords.length > 0;

  if (!hasKeywords) {
    return {
      hasRecommendedChange: false,
      recommendedProjectOrder: doc.projects.map((proj, index) => ({
        projectId: proj.id,
        projectName: proj.name,
        currentIndex: index,
        recommendedIndex: index,
        relevanceScore: 0,
        matchedMustKeywords: [],
        matchedNiceKeywords: [],
      })),
      experienceBulletPinSuggestions: [],
    };
  }

  // 1. Project relevance scoring:
  // S_p = 3.5 * |MustHits| + 1.2 * |NiceHits| + 0.8 * QuantifiedBullets + 0.5 * TechStackHits
  const scoredProjects = doc.projects.map((proj, currentIndex) => {
    const proseCorpus = [
      proj.name,
      proj.role,
      proj.summary || '',
      ...proj.bullets.map((b) => b.text.replace(METRIC_PLACEHOLDER_REGEX, '')),
    ].join(' \n ');

    const matchesProject = (kw: string): boolean => {
      if (matchesKeywordOrSynonyms(proseCorpus, kw, roleCategory, 'project')) return true;
      return proj.techStack.some((t) => matchesKeywordOrSynonyms(t, kw, roleCategory, 'skill'));
    };

    const matchedMustKeywords = tiered.mustHaveKeywords.filter(matchesProject);
    const matchedNiceKeywords = tiered.niceToHaveKeywords.filter(matchesProject);
    const quantifiedBullets = proj.bullets.filter((b) =>
      METRIC_REGEX.test(b.text.replace(METRIC_PLACEHOLDER_REGEX, ''))
    ).length;

    const allTierKeywords = [...tiered.mustHaveKeywords, ...tiered.niceToHaveKeywords];
    const techStackHits = proj.techStack.filter((tech) =>
      allTierKeywords.some((kw) => matchesKeywordOrSynonyms(tech, kw, roleCategory, 'skill'))
    ).length;

    const relevanceScore = Number(
      (
        3.5 * matchedMustKeywords.length +
        1.2 * matchedNiceKeywords.length +
        0.8 * quantifiedBullets +
        0.5 * techStackHits
      ).toFixed(2)
    );

    return {
      projectId: proj.id,
      projectName: proj.name,
      currentIndex,
      relevanceScore,
      matchedMustKeywords,
      matchedNiceKeywords,
    };
  });

  const sortedProjects = [...scoredProjects].sort((a, b) => {
    if (b.relevanceScore !== a.relevanceScore) return b.relevanceScore - a.relevanceScore;
    if (b.matchedMustKeywords.length !== a.matchedMustKeywords.length) {
      return b.matchedMustKeywords.length - a.matchedMustKeywords.length;
    }
    return a.currentIndex - b.currentIndex;
  });

  const recommendedProjectOrder: ProjectRelevanceOrderItem[] = sortedProjects.map(
    (item, recommendedIndex) => ({
      ...item,
      recommendedIndex,
    })
  );

  // 2. Intra-experience top bullet pin suggestions + 1-page bullet budget
  const experienceBulletPinSuggestions: ExperienceBulletPinSuggestion[] = [];

  doc.experience.forEach((exp, expIdx) => {
    const expCorpus = [
      exp.role,
      exp.department || '',
      ...exp.techStack,
      ...exp.bullets.map((b) => b.text.replace(METRIC_PLACEHOLDER_REGEX, '')),
    ].join(' \n ');
    const expMustHits = tiered.mustHaveKeywords.filter((kw) =>
      matchesKeywordOrSynonyms(expCorpus, kw, roleCategory, 'experience')
    ).length;
    const expNiceHits = tiered.niceToHaveKeywords.filter((kw) =>
      matchesKeywordOrSynonyms(expCorpus, kw, roleCategory, 'experience')
    ).length;

    const recommendedBulletBudget =
      expIdx === 0 || expMustHits >= 2 ? 4 : expIdx === 1 || expMustHits === 1 || expNiceHits >= 2 ? 3 : 2;

    if (exp.bullets.length < 2) return;

    const scoredBullets = exp.bullets.map((bullet, idx) => {
      const cleanText = bullet.text.replace(METRIC_PLACEHOLDER_REGEX, '');
      const mustHits = tiered.mustHaveKeywords.filter((kw) =>
        matchesKeywordOrSynonyms(cleanText, kw, roleCategory, 'experience')
      );
      const niceHits = tiered.niceToHaveKeywords.filter((kw) =>
        matchesKeywordOrSynonyms(cleanText, kw, roleCategory, 'experience')
      );
      const hasMetric = METRIC_REGEX.test(cleanText);
      const score = 3.5 * mustHits.length + 1.2 * niceHits.length + (hasMetric ? 1.5 : 0);
      return { bullet, idx, mustHits, niceHits, hasMetric, score };
    });

    const first = scoredBullets[0];
    let best = first;
    for (const candidate of scoredBullets.slice(1)) {
      if (
        candidate.score > best.score ||
        (candidate.score === best.score &&
          candidate.mustHits.length > best.mustHits.length)
      ) {
        best = candidate;
      }
    }

    if (
      best.idx > 0 &&
      best.score >= first.score + 1.0 &&
      (best.mustHits.length > 0 || (best.hasMetric && !first.hasMetric))
    ) {
      const reasonParts: string[] = [];
      if (best.mustHits.length > 0) {
        reasonParts.push(`命中硬门槛词 ${best.mustHits.slice(0, 3).join(' / ')}`);
      }
      if (best.hasMetric) {
        reasonParts.push('含可验证量化战绩');
      }
      if (best.niceHits.length > 0 && best.mustHits.length === 0) {
        reasonParts.push(`命中加分词 ${best.niceHits.slice(0, 2).join(' / ')}`);
      }

      experienceBulletPinSuggestions.push({
        experienceId: exp.id,
        companyAndRole: [exp.company, exp.role].filter(Boolean).join(' · '),
        recommendedTopBulletId: best.bullet.id,
        currentBulletIndex: best.idx,
        reason: `第 ${best.idx + 1} 条要点${reasonParts.join('且')}，建议置顶为本段首条以抢占首屏视线。`,
        recommendedBulletBudget,
      });
    }
  });

  const projectOrderChanged = recommendedProjectOrder.some(
    (p) => p.currentIndex !== p.recommendedIndex
  );
  const hasRecommendedChange = projectOrderChanged || experienceBulletPinSuggestions.length > 0;

  return {
    hasRecommendedChange,
    recommendedProjectOrder,
    experienceBulletPinSuggestions,
  };
}

/**
 * 纯函数执行相关性重排：
 * - 铁律：doc.experience 数组顺序 100% 保持原样不变（绝不破坏工作经历时间倒序）；
 * - 仅按计划重排 doc.projects，以及可选将单段经历内王牌要点置顶至该段 bullets[0]。
 */
export function applyRelevanceReorderToDocument(
  doc: ResumeDocument,
  plan: RelevanceReorderPlan,
  options?: { reorderProjects?: boolean; pinTopExperienceBullets?: boolean }
): ResumeDocument {
  const shouldReorderProjects = options?.reorderProjects !== false;
  const shouldPinBullets = options?.pinTopExperienceBullets !== false;

  let nextProjects = doc.projects.map((proj) => ({
    ...proj,
    techStack: [...proj.techStack],
    bullets: proj.bullets.map((b) => ({ ...b })),
  }));

  if (shouldReorderProjects && plan.recommendedProjectOrder.length > 0) {
    const projectById = new Map(nextProjects.map((p) => [p.id, p]));
    const orderedIds = [...plan.recommendedProjectOrder]
      .sort((a, b) => a.recommendedIndex - b.recommendedIndex)
      .map((item) => item.projectId);

    const reordered: typeof nextProjects = [];
    const placed = new Set<string>();
    for (const id of orderedIds) {
      const found = projectById.get(id);
      if (found && !placed.has(id)) {
        reordered.push(found);
        placed.add(id);
      }
    }
    for (const proj of nextProjects) {
      if (!placed.has(proj.id)) {
        reordered.push(proj);
      }
    }
    nextProjects = reordered;
  }

  const pinMap = new Map(
    plan.experienceBulletPinSuggestions.map((s) => [s.experienceId, s.recommendedTopBulletId])
  );

  // Strictly preserve doc.experience order 100% unchanged!
  const nextExperience = doc.experience.map((exp) => {
    const clonedBullets = exp.bullets.map((b) => ({ ...b }));
    if (shouldPinBullets) {
      const topBulletId = pinMap.get(exp.id);
      if (topBulletId) {
        const targetIdx = clonedBullets.findIndex((b) => b.id === topBulletId);
        if (targetIdx > 0) {
          const [pinned] = clonedBullets.splice(targetIdx, 1);
          clonedBullets.unshift(pinned);
        }
      }
    }
    return {
      ...exp,
      techStack: [...exp.techStack],
      bullets: clonedBullets,
    };
  });

  return {
    ...doc,
    updatedAt: new Date().toISOString(),
    experience: nextExperience,
    projects: nextProjects,
  };
}

/**
 * 结合当前定向版与全量母版分析目标 JD 缺口：
 * - matchedKeywords：当前版已命中
 * - provenKeywords：当前版经历/项目正文已实证
 * - buriedKeywords：仅在技能栏/摘要出现、未在经历正文实证
 * - injectableFromMaster：当前版缺失但母版已有，可零编造补回
 * - trueMissingKeywords：母版与当前版均无，属真实缺口
 * - 同步补充块级 mustHaveKeywords / niceToHaveKeywords / weightedMatchRate / tieredJd
 */
export function analyzeJdGapWithMaster(params: {
  currentDoc: ResumeDocument;
  masterDoc?: ResumeDocument | null;
  targetJd?: string;
}): JdGapAnalysisReport {
  const effectiveJd = (params.targetJd ?? params.currentDoc.targetJd ?? '').trim();
  const inferredMeta = extractJobMetadataFromJd(effectiveJd);
  const roleCategory = params.currentDoc.targetProfile?.roleCategory;

  if (!effectiveJd) {
    return {
      hasTargetJd: false,
      jdCoverageStatus: 'no-jd',
      targetJd: '',
      inferredMeta,
      extractedKeywords: [],
      matchedKeywords: [],
      provenKeywords: [],
      buriedKeywords: [],
      injectableFromMaster: [],
      trueMissingKeywords: [],
      matchRate: 0,
      potentialMatchRate: 0,
      details: [],
      injectableDetails: [],
      mustHaveKeywords: [],
      niceToHaveKeywords: [],
      weightedMatchRate: 0,
      tieredJd: {
        mustHaveText: '',
        niceToHaveText: '',
        mustHaveKeywords: [],
        niceToHaveKeywords: [],
        hardGates: [],
      },
    };
  }

  const tieredJd = parseTieredJdRequirements(effectiveJd, roleCategory, params.currentDoc);
  const tieredKeywords = [...new Set([...tieredJd.mustHaveKeywords, ...tieredJd.niceToHaveKeywords])];
  const extractedKeywords = tieredKeywords.length > 0 ? tieredKeywords : extractJdKeywords(effectiveJd, roleCategory);
  if (extractedKeywords.length === 0) {
    return {
      hasTargetJd: true,
      jdCoverageStatus: 'low-coverage',
      targetJd: effectiveJd,
      inferredMeta,
      extractedKeywords: [],
      matchedKeywords: [],
      provenKeywords: [],
      buriedKeywords: [],
      injectableFromMaster: [],
      trueMissingKeywords: [],
      matchRate: 0,
      potentialMatchRate: 0,
      details: [],
      injectableDetails: [],
      mustHaveKeywords: tieredJd.mustHaveKeywords,
      niceToHaveKeywords: tieredJd.niceToHaveKeywords,
      weightedMatchRate: 0,
      tieredJd,
    };
  }

  const currentSources = collectEvidenceSources(params.currentDoc);
  const masterSources = params.masterDoc ? collectEvidenceSources(params.masterDoc) : [];

  const matchedKeywords: string[] = [];
  const provenKeywords: string[] = [];
  const buriedKeywords: string[] = [];
  const injectableFromMaster: string[] = [];
  const trueMissingKeywords: string[] = [];
  const details: JdGapKeywordDetail[] = [];
  const injectableDetails: NonNullable<JdGapAnalysisReport['injectableDetails']> = [];

  for (const kw of extractedKeywords) {
    const matches = (source: MasterEvidenceMatch) =>
      matchesKeywordOrSynonyms(
        source.snippet.replace(METRIC_PLACEHOLDER_REGEX, ''),
        kw,
        roleCategory,
        source.sourceType
      );
    const currentMatches = currentSources.filter(matches);
    const provenSources = currentMatches.filter(isExperienceEvidence);
    const masterMatches = masterSources.filter(matches);
    const masterHasExperienceEvidence = masterMatches.some(isExperienceEvidence);
    const primaryHitSource = provenSources[0] ?? currentMatches[0];
    const hitDetail = primaryHitSource
      ? matchTechTermWithDetail(
          primaryHitSource.snippet.replace(METRIC_PLACEHOLDER_REGEX, ''),
          kw,
          { roleCategory, sourceType: primaryHitSource.sourceType },
        )
      : undefined;
    const sourceDetail: Omit<JdGapKeywordDetail, 'status'> = {
      keyword: kw,
      provenSources,
      masterSources: masterMatches,
      masterHasExperienceEvidence,
      ...(hitDetail?.matched
        ? {
            matchKind: hitDetail.matchKind,
            ...(hitDetail.atsBracketHint ? { atsBracketHint: hitDetail.atsBracketHint } : {}),
          }
        : {}),
    };

    if (provenSources.length > 0) {
      matchedKeywords.push(kw);
      provenKeywords.push(kw);
      details.push({ ...sourceDetail, status: 'proven' });
      continue;
    }

    if (currentMatches.length > 0) {
      matchedKeywords.push(kw);
      buriedKeywords.push(kw);
      details.push({ ...sourceDetail, status: 'buried' });
      continue;
    }

    if (masterMatches.length > 0) {
      injectableFromMaster.push(kw);
      injectableDetails.push({ keyword: kw, hasExperienceEvidence: masterHasExperienceEvidence, sources: masterMatches });
      details.push({ ...sourceDetail, status: 'injectable' });
    } else {
      trueMissingKeywords.push(kw);
      details.push({ ...sourceDetail, status: 'missing' });
    }
  }

  const total = extractedKeywords.length;
  const matchRate = Math.round((matchedKeywords.length / total) * 100);
  const potentialMatchRate = Math.round(
    ((matchedKeywords.length + injectableFromMaster.length) / total) * 100
  );

  // Compute tiered weighted match rate: round(mustHaveRate * 0.78 + niceToHaveRate * 0.22)
  const matchedKeywordSet = new Set(matchedKeywords);

  const mustCount = tieredJd.mustHaveKeywords.length;
  const niceCount = tieredJd.niceToHaveKeywords.length;
  const mustMatchedCount = tieredJd.mustHaveKeywords.filter((keyword) => matchedKeywordSet.has(keyword)).length;
  const niceMatchedCount = tieredJd.niceToHaveKeywords.filter((keyword) => matchedKeywordSet.has(keyword)).length;
  const mustHaveRate = mustCount > 0 ? (mustMatchedCount / mustCount) * 100 : 0;
  const niceToHaveRate = niceCount > 0 ? (niceMatchedCount / niceCount) * 100 : 0;

  let weightedMatchRate = matchRate;
  if (mustCount > 0 && niceCount > 0) {
    weightedMatchRate = Math.round(mustHaveRate * 0.78 + niceToHaveRate * 0.22);
  } else if (mustCount > 0) {
    weightedMatchRate = Math.round(mustHaveRate);
  } else if (niceCount > 0) {
    weightedMatchRate = Math.round(niceToHaveRate);
  }

  return {
    hasTargetJd: true,
    jdCoverageStatus: 'normal',
    targetJd: effectiveJd,
    inferredMeta,
    extractedKeywords,
    matchedKeywords,
    provenKeywords,
    buriedKeywords,
    injectableFromMaster,
    trueMissingKeywords,
    matchRate,
    potentialMatchRate,
    details,
    injectableDetails,
    mustHaveKeywords: tieredJd.mustHaveKeywords,
    niceToHaveKeywords: tieredJd.niceToHaveKeywords,
    weightedMatchRate,
    tieredJd,
  };
}
