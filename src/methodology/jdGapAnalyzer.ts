import type { ResumeDocument, RoleCategory } from '../core/resumeSchema';
import { getRoleCategoryProfile } from './careerProfiles';
import { METRIC_PLACEHOLDER_REGEX } from './aiRiskGuard';
import { extractJdKeywords } from './resumeAuditEngine';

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
}

export interface MasterEvidenceMatch {
  sourceType: 'experience' | 'project' | 'skill' | 'summary';
  sourceId: string;
  entryTitle: string;
  bulletIndex?: number;
  snippet: string;
}

export interface JdGapAnalysisReport {
  hasTargetJd: boolean;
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
}

const CJK_CHAR_REGEX = /[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/;
const ASCII_ALNUM_REGEX = /[A-Za-z0-9]/;
const SECTION_HEADER_LINE_REGEX =
  /^(?:岗位职责|职位职责|工作职责|职位描述|岗位描述|工作内容|任职要求|岗位要求|职位要求|加分项|优先条件|关于我们|团队介绍|福利待遇|job\s*description|responsibilities|requirements|qualifications|what\s+you(?:'ll| will)\s+do|who\s+you\s+are|about\s+(?:us|the\s+role))[:：\s]*$/i;
const ROLE_TITLE_HINT = /工程师|架构师|经理|总监|专家|研究员|科学家|分析师|设计师|专员|负责人|实习|顾问|(?:前端|后端|软件|算法|应用|系统|游戏|研发)开发|\b(?:engineer|architect|developer|manager|director|specialist|researcher|scientist|analyst|designer|intern|consultant|lead)\b/i;

function escapeRegexLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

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
  const trimmed = keyword.trim();
  if (!trimmed) return null;

  const flags = global ? 'gi' : 'i';
  const hasCjk = CJK_CHAR_REGEX.test(trimmed);

  // 将多词短语中的连续空白替换为 \s+，兼顾换行与多空格
  const patternBody = escapeRegexLiteral(trimmed).replace(/\s+/g, '\\s+');

  if (hasCjk) {
    const firstChar = trimmed[0];
    const lastChar = trimmed[trimmed.length - 1];
    const leftGuard = ASCII_ALNUM_REGEX.test(firstChar) ? '(?<![A-Za-z0-9])' : '';
    const rightGuard = ASCII_ALNUM_REGEX.test(lastChar) ? '(?![A-Za-z0-9+#])' : '';
    return new RegExp(`${leftGuard}${patternBody}${rightGuard}`, flags);
  }

  const firstChar = trimmed[0];
  const lastChar = trimmed[trimmed.length - 1];
  const leftGuard = ASCII_ALNUM_REGEX.test(firstChar)
    ? '(?<![A-Za-z0-9])'
    : '(?<![A-Za-z0-9+#])';
  const rightGuard = ASCII_ALNUM_REGEX.test(lastChar)
    ? '(?![A-Za-z0-9+#])'
    : '(?![A-Za-z0-9+#])';

  return new RegExp(`${leftGuard}${patternBody}${rightGuard}`, flags);
}

/**
 * 吸收 Resume-Matcher text_match.py 的 CJK + ASCII 边界感知关键词匹配。
 */
export function containsBoundaryAwareKeyword(text: string, keyword: string): boolean {
  const kw = keyword.trim();
  if (!text || !kw) return false;
  const regex = buildBoundaryAwareRegex(kw, false);
  if (!regex) return false;
  return regex.test(text);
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

const PURE_ASCII_SHORT_TERM_REGEX = /^[A-Za-z]{1,2}$/;

const GO_COMMON_ENGLISH_PHRASE_REGEX =
  /\b(?:ready\s+to\s+go|good\s+to\s+go|on\s+the\s+go|way\s+to\s+go|let\s+go|go\s*-\s*to|go\s+to|go\s+live|go\s+through|go\s+beyond|go\s+ahead|go\s+back|go\s+on|go\s+out|go\s+into|go\s+over|go\s+with|go\s+from|go\s+up|go\s+down|go\s*\/\s*no\s*-\s*go|no\s*-\s*go)\b/gi;

const GO_TECH_CONTEXT_PATTERNS: readonly RegExp[] = [
  /(?<![A-Za-z0-9])Go\s*(?:语言|协程|微服务|服务|后端|开发|框架|生态|工程|代码|项目|程序|SDK|runtime|module|mod|1\.\d+)(?![A-Za-z0-9])/i,
  /(?<![A-Za-z0-9-])Go(?=\s*[/+]|(?:\s+(?:and|&|with)\s+(?:Gin|Echo|Fiber|Kratos|gRPC|Protobuf|Kubernetes|K8s|Docker|Redis|Kafka|MySQL|PostgreSQL|Rust|Java|Python|C\+\+|TypeScript|Node\.js)\b))/,
  /(?:基于|使用|采用|精通|熟悉|熟练|掌握|用)\s*Go(?![A-Za-z0-9+#-])/,
  /\b(?:[Ww]ritten\s+in|[Bb]uilt\s+(?:in|with)|[Dd]eveloped\s+(?:in|with)|[Ss]ervices?\s+in|[Mm]icroservices?\s+in|[Bb]ackend\s+in|[Uu]sing)\s+Go(?![A-Za-z0-9+#-])/,
  /(?<=[\u4e00-\u9fff、，,/+(（\s])Go(?=[\u4e00-\u9fff、，,/+)）])/,
  /(?<=[\u4e00-\u9fff])Go(?=\s+(?:与|和|及|开发|构建|实现|重构|服务|后端))/,
  /(?<![A-Za-z0-9-])Go(?=\s*\((?:1\.\d+|Gin|gRPC|Protobuf|Golang))/,
];

function matchesGoTechContext(corpus: string, isSkillToken: boolean): boolean {
  const trimmed = corpus.trim();
  if (!trimmed) return false;
  if (isSkillToken && /^Go(?:\s+\d+(?:\.\d+)*)?$/i.test(trimmed)) {
    return true;
  }
  const stripped = trimmed.replace(GO_COMMON_ENGLISH_PHRASE_REGEX, (m) => ' '.repeat(m.length));
  return GO_TECH_CONTEXT_PATTERNS.some((pattern) => pattern.test(stripped));
}

function matchesStrictShortUppercaseAscii(corpus: string, term: string): boolean {
  const upper = term.trim().toUpperCase();
  const escaped = escapeRegexLiteral(upper);
  return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9+#])`).test(corpus);
}

function matchesKeywordOrSynonyms(
  corpus: string,
  keyword: string,
  roleCategory?: RoleCategory,
  sourceType?: MasterEvidenceMatch['sourceType']
): boolean {
  const trimmedKw = keyword.trim();
  const lowerKw = trimmedKw.toLowerCase();
  const isSkillSource = sourceType === 'skill';
  const isProseEvidence = sourceType === 'experience' || sourceType === 'project';

  if (lowerKw === 'go') {
    if (matchesGoTechContext(corpus, isSkillSource)) return true;
  } else if (containsBoundaryAwareKeyword(corpus, trimmedKw)) {
    return true;
  }

  if (!roleCategory) return false;
  const profile = getRoleCategoryProfile(roleCategory);
  const aliases = profile.synonyms[lowerKw] || profile.synonyms[trimmedKw] || [];
  return aliases.some((alias) => {
    const cleanAlias = alias.trim();
    const lowerAlias = cleanAlias.toLowerCase();
    if (!cleanAlias || lowerAlias === lowerKw) return false;

    if (lowerAlias === 'go') {
      // Never treat casual English phrases ("ready to go", "go-to") as Golang evidence.
      return matchesGoTechContext(corpus, isSkillSource);
    }

    if (PURE_ASCII_SHORT_TERM_REGEX.test(cleanAlias) && isProseEvidence) {
      // Short (< 3) ASCII synonyms require explicit uppercase technical token in prose evidence.
      return matchesStrictShortUppercaseAscii(corpus, cleanAlias);
    }

    return containsBoundaryAwareKeyword(corpus, cleanAlias);
  });
}

function collectEvidenceSources(doc: ResumeDocument): MasterEvidenceMatch[] {
  return [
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
    { sourceType: 'summary', sourceId: doc.id, entryTitle: '个人总结', snippet: doc.basics.summary },
  ];
}

export function isExperienceEvidence(source: MasterEvidenceMatch): boolean {
  return source.sourceType === 'experience' || source.sourceType === 'project';
}

/**
 * 结合当前定向版与全量母版分析目标 JD 缺口：
 * - matchedKeywords：当前版已命中
 * - provenKeywords：当前版经历/项目正文已实证
 * - buriedKeywords：仅在技能栏/摘要出现、未在经历正文实证
 * - injectableFromMaster：当前版缺失但母版已有，可零编造补回
 * - trueMissingKeywords：母版与当前版均无，属真实缺口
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
    };
  }

  const extractedKeywords = extractJdKeywords(effectiveJd, roleCategory);
  if (extractedKeywords.length === 0) {
    return {
      hasTargetJd: true,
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
    const sourceDetail = { keyword: kw, provenSources, masterSources: masterMatches, masterHasExperienceEvidence };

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

  return {
    hasTargetJd: true,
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
  };
}
