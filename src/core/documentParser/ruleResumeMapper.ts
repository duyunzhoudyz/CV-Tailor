import { CHINA_REGION_TREE } from '../chinaRegions';
import { stripUntrustedFenceTags } from '../../byok/promptSecurity';
import {
  DEFAULT_TARGET_PROFILE,
  EducationItem,
  ExperienceItem,
  ProjectItem,
  ResumeDocument,
  SkillGroup,
  createStableId,
  normalizeBulletText,
  normalizeDateToken,
  normalizeResumeDocument,
} from '../resumeSchema';
import {
  getCareerStageProfile,
  inferTargetProfileFromContent,
} from '../../methodology/careerProfiles';

export interface RuleMappingResult {
  document: ResumeDocument;
  mappedCoverageRate: number;
  extractedAnchors: {
    email: string;
    phone: string;
    github: string;
    website: string;
  };
  warnings: string[];
}

type SectionKind =
  | 'header'
  | 'summary'
  | 'experience'
  | 'projects'
  | 'skills'
  | 'education'
  | 'certifications'
  | 'custom';

const SECTION_HEADER_RULES: Array<{ kind: SectionKind; pattern: RegExp }> = [
  { kind: 'header', pattern: /^(基本信息|个人信息|联系方式|求职意向|personal\s*info|contact)$/i },
  { kind: 'summary', pattern: /^(个人总结|个人优势|自我评价|个人简介|职业概要|核心优势|executive\s*summary|summary|profile|about\s*me)(?:\s*[/|·\-—]\s*(?:summary|profile|about\s*me|个人总结|个人优势))?$/i },
  { kind: 'experience', pattern: /^(工作经历|工作经验|实习经历|工作与实习经历|职业履历|任职经历|work\s*experience|professional\s*experience|experience|employment)(?:\s*[/|·\-—]\s*(?:work\s*experience|experience|工作经历|实习经历))?$/i },
  { kind: 'projects', pattern: /^(项目经历|项目经验|核心项目|代表项目|开源项目|科研项目|projects|selected\s*projects|project\s*experience)(?:\s*[/|·\-—]\s*(?:projects|project\s*experience|项目经历))?$/i },
  { kind: 'skills', pattern: /^(专业技能|个人技能|技术栈|核心技能|技能清单|技能特长|专业能力|skills|technical\s*skills|core\s*skills)(?:\s*[/|·\-—]\s*(?:skills|technical\s*skills|专业技能))?$/i },
  { kind: 'education', pattern: /^(教育背景|教育经历|学历背景|学术背景|education)(?:\s*[/|·\-—]\s*(?:education|教育背景|教育经历))?$/i },
  { kind: 'certifications', pattern: /^(证书与荣誉|执业资格|执业注册|资格证书|技能证书|职称证书|所获证书|职称评定|荣誉奖项|荣誉奖励|获奖情况|获奖经历|表彰情况|语言与证书|certifications|awards|honors|certifications\s*&\s*honors)(?:\s*[/|·\-—]\s*(?:certifications|awards|honors|证书与荣誉))?$|^证书$/i },
  { kind: 'custom', pattern: /^(发表论文|科研论文|代表性论著|代表性学术论文|主持课题|论文与专利|专利成果|专利|临床轮转|规培经历|医疗专长|校园经历|社团经历|党团经历|社会实践|志愿服务|志愿经历|作品集|代表作品|展览经历|主修课程|核心课程|班组实绩|安全记录|工程业绩|开源贡献|兴趣爱好|培训经历|publications|volunteer|interests)(?:\s*[/|·\-—]\s*(?:publications|volunteer|interests|portfolio))?$/i },
];

const KNOWN_CITY_NAMES: string[] = Array.from(
  new Set(
    CHINA_REGION_TREE.flatMap((prov) => {
      if (prov.value === '远程与海外') return [];
      const names = [prov.label.replace(/(省|市|壮族自治区|维吾尔自治区|回族自治区|自治区|特别行政区)$/, '')];
      for (const city of prov.children || []) {
        names.push(city.label.replace(/市$/, ''));
      }
      return names;
    }).filter((n) => n.length >= 2)
  )
);

function splitHeaderColumns(raw: string): string[] {
  const normalized = raw.replace(/[|｜\t]+/g, ' | ').replace(/\s{2,}/g, ' | ').trim();
  return normalized
    .split(/\s*(?:\||—|–|·)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const YEAR = String.raw`(?:19|20)\d{2}`;
const MONTH = String.raw`(?:1[0-2]|0?[1-9])(?!\d)`;
const DAY = String.raw`(?:3[01]|[12]\d|0?[1-9])(?!\d)`;
const DATE_TOKEN = String.raw`(?:${YEAR}\s*年\s*${MONTH}\s*月(?:\s*${DAY}\s*日)?|${YEAR}\s*[-/.]\s*${MONTH}(?:[-/.]${DAY})?|\d{2}[./]${MONTH}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+${YEAR}|${YEAR}年?)`;
const CURRENT_DATE = String.raw`(?:至\s*今|迄今|截至目前|现在|目前|在职|\b(?:present|current|now|ongoing|to\s+date)\b)`;
const DATE_RANGE_REGEX = new RegExp(
  String.raw`(?<![\d.])(${DATE_TOKEN})\s*(?:[-–—~～－−]+|至|到|\bto\b|(?=至\s*今|截至目前))\s*(${DATE_TOKEN}|${CURRENT_DATE})(?!\d)`,
  'i'
);
const NUMBERED_BULLET = /^\d{1,2}(?:[、．)]\s*|\.(?!\d)\s*)/;
const BULLET_PREFIX = /^(?:[•·\-*●▪■◆▸➢➤]|\d{1,2}(?:[、．)]|\.(?!\d)))/;
const FREELANCE_EMPLOYMENT = /自由职业|独立顾问|项目制|\b(?:freelanc(?:e[rs]?|ing)|self[- ]employed|independent consultant|project[- ]based)\b/i;
const PHONE_PATTERN = /(?<![\d+])(?:\+(?:[1-9]\d{0,2})(?:[(). -]*\d){7,14}|(?:86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4})(?!\d)/;
const PHONE_REPLACE = new RegExp(PHONE_PATTERN.source, 'g');

function normalizeImportedDate(value: string): string {
  if (/^(?:至\s*今|迄今|截至目前)$/.test(value)) return '至今';
  return normalizeDateToken(/^\d/.test(value) ? value.replace(/\s+/g, '') : value);
}

export function stripHeadlinePrefix(value: string): string {
  return value.trim().replace(/^(?:(?:求职意向|期望职位|目标岗位|应聘岗位|应聘职位)\s*[:：]\s*)+/, '');
}

export function inferImportedRoleLevel(
  stage: ResumeDocument['targetProfile']['careerStage'],
  headline: string,
  latestRole: string | undefined,
  inferredLevel: ResumeDocument['targetProfile']['roleLevel'],
): ResumeDocument['targetProfile']['roleLevel'] {
  if (stage === 'campus-intern') return 'intern';
  if (stage === 'campus-grad') return 'junior';
  for (const title of [headline, latestRole || '']) {
    if (/(总监|副总裁|业务负责人|首席执行官|\b(?:director|vp|cto|ceo|chief executive)\b)/i.test(title)) return 'director-exec';
    if (/(架构师|技术负责人|主管|\b(?:staff|principal|architect|lead)\b)/i.test(title)) return 'staff-lead';
    if (/(高级|资深|\b(?:senior|sr\.?)\b)/i.test(title)) return 'senior';
    if (/(中级|\bmid(?:-level)?\b)/i.test(title)) return 'mid';
    if (/(初级|助理|应届|\b(?:junior|associate|entry-level)\b)/i.test(title)) return 'junior';
    if (/(实习|\bintern(?:ship)?\b)/i.test(title)) return 'intern';
  }
  return inferredLevel;
}

type CoreResumeContent = Pick<ResumeDocument, 'experience' | 'projects' | 'skills' | 'education' | 'certifications'> & {
  basics: Omit<ResumeDocument['basics'], 'hasAvatar'>;
};

export function collectCoreResumeFields({ basics, experience, projects, skills, education, certifications }: CoreResumeContent) {
  return {
    name: [basics.fullName],
    contact: [basics.email, basics.phone, basics.github, basics.website],
    experience: [
      ...experience.flatMap((e) => [e.company, e.role, e.department, e.location, ...e.techStack, ...e.bullets.map((b) => b.text)]),
      ...projects.flatMap((p) => [p.name, p.role, p.link, p.summary, ...p.techStack, ...p.bullets.map((b) => b.text)]),
    ],
    education: education.flatMap((e) => [e.school, e.degree, e.major, e.location, e.gpa, e.honors]),
    skills: skills.flatMap((s) => [s.category, ...s.items]),
    certifications,
    dates: [...experience, ...projects, ...education].flatMap((e) => [e.startDate, e.endDate]),
  };
}

const COVERAGE_DATE_REGEX = new RegExp(`${DATE_TOKEN}|${CURRENT_DATE}`, 'gi');

export function resumeCoverageText(value: string): string {
  return value.normalize('NFKC').replace(COVERAGE_DATE_REGEX, normalizeImportedDate)
    .toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

export function measureMappedTextCoverage(rawText: string, fields: string[], visibleText = rawText): number {
  const visible = resumeCoverageText(visibleText);
  const total = visibleText === rawText ? visible.length : resumeCoverageText(rawText).length;
  if (!total) return 0;

  const covered = new Uint8Array(visible.length);
  const nextOffsets = new Map<string, number>();
  const keys = fields.map(resumeCoverageText).filter(Boolean).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    let index = visible.indexOf(key, nextOffsets.get(key) ?? 0);
    while (index >= 0) {
      const end = index + key.length;
      if (covered.subarray(index, end).every((value) => value === 0)) {
        covered.fill(1, index, end);
        break;
      }
      index = visible.indexOf(key, index + 1);
    }
    nextOffsets.set(key, index < 0 ? visible.length : index + key.length);
  }
  return covered.reduce((sum, value) => sum + value, 0) / total;
}

function detectSectionHeading(line: string): { kind: SectionKind; title: string } | null {
  const cleaned = line
    .replace(/^[#\s■●◆▸▶【\[\d.．、]+/, '')
    .replace(/[\]】：:\s]+$/, '')
    .replace(/\s*[（(]\s*(?:续|continued)\s*[）)]$/i, '')
    .trim();
  if (!cleaned || cleaned.length > 42) return null;
  for (const rule of SECTION_HEADER_RULES) {
    if (rule.pattern.test(cleaned)) {
      return { kind: rule.kind, title: cleaned };
    }
  }
  return null;
}

const ACTION_LINE = /^(?:参与|负责|协助|完成|获得|取得|主导|主持|担任|维护|开展|推动|组织|支持)/;

function isShortHeading(title: string): boolean {
  return /^[\p{Script=Han}]{2,16}$/u.test(title) ||
    (title.length <= 32 && /^[A-Z][a-zA-Z]*(?:[ &-]+[a-zA-Z]+)*$/.test(title));
}

function detectSupplementHeading(line: string, next: string): string | undefined {
  if (!next || detectSectionHeading(next) || /^[#【]/.test(next) || FREELANCE_EMPLOYMENT.test(line)) return;
  const nextDate = next.match(DATE_RANGE_REGEX);
  if (nextDate?.[0] === next) return;
  const title = line.replace(/^(?:#{1,6}\s*|【|\[)/, '').replace(/[】\]:：]+$/, '').trim();
  if (!isShortHeading(title) || ACTION_LINE.test(title) ||
      /(?:公司|集团|科技|医院|卫生院|诊所|学校|大学|学院|研究[所院]|实验室|事务所|工厂|工程师|经理|主任|总监|顾问|教师|技术栈|技术选型|核心技术|关键词)$|\b(?:Inc|Ltd|LLC|Corp|Company|Hospital|University|School|Engineer|Manager|Director|Consultant|Technician|Tech Stack)$/i.test(title)) return;
  const marked = /^[#【\[]/.test(line) || /[:：]$/.test(line);
  const named = /(?:成果|经历|业绩|实绩|记录|履历|论著|方向|贡献|荣誉|活动|实践|课题|概况|专长|案例|作品|论文|表彰|培训)$/u.test(title) ||
    /\b(?:Research|Activities|Achievements|Awards|Training|Portfolio|Publications|Interests|Projects|Experience|Memberships|Service|References)$/i.test(title);
  if (marked || named) return title;
}

export function extractContactAnchors(rawText: string, extraLinks: string[] = []): {
  email: string;
  phone: string;
  github: string;
  website: string;
} {
  const emailMatch = rawText.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  const phoneMatch = rawText.match(PHONE_PATTERN);
  const githubMatch =
    rawText.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9_.-]+/i) ||
    extraLinks.find((l) => /github\.com/i.test(l));

  const urlMatches = rawText.match(/https?:\/\/[^\s)）>]+/gi) || [];
  const allUrls = Array.from(new Set([...extraLinks, ...urlMatches]));
  const website =
    allUrls.find((u) => !/github\.com/i.test(u)) || '';

  return {
    email: emailMatch ? emailMatch[0] : '',
    phone: phoneMatch ? phoneMatch[0].replace(/\s+/g, '-') : '',
    github: typeof githubMatch === 'string' ? githubMatch : githubMatch ? githubMatch[0] : '',
    website,
  };
}

function detectResumeLocale(rawText: string): 'zh-CN' | 'en-US' {
  const cjkCount = (rawText.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latinCount = (rawText.match(/[A-Za-z]/g) || []).length;
  return latinCount > cjkCount * 3 && cjkCount < 25 ? 'en-US' : 'zh-CN';
}

function inferExperienceEmploymentType(title: string, entryHeader: string): ExperienceItem['employmentType'] {
  if (FREELANCE_EMPLOYMENT.test(entryHeader)) return 'freelance';
  if (/(?:实习|\bintern(?:ship)?\b)/i.test(title)) return 'internship';
  if (/(?:兼职|\bpart[- ]time\b)/i.test(title)) return 'part-time';
  return 'full-time';
}

function parseExperienceBlock(lines: string[], undatedHeadings: Set<number>): ExperienceItem[] {
  const items: ExperienceItem[] = [];
  let current: ExperienceItem | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const dateMatch = line.match(DATE_RANGE_REGEX);
    const isBulletPrefix = BULLET_PREFIX.test(line);

    // Lookahead: "Company + Role" on current line and pure date range on the immediately following line
    const nextLine = i + 1 < lines.length ? lines[i + 1].trim() : '';
    const nextDateOnly = !dateMatch && !isBulletPrefix && nextLine.match(DATE_RANGE_REGEX);
    const nextRemainder = nextDateOnly ? nextLine.replace(nextDateOnly[0], '').trim() : '';
    if (!dateMatch && nextDateOnly && !nextRemainder && line.length <= 64) {
      if (current) items.push(current);
      const parts = splitHeaderColumns(line);
      const company = parts[0] || line;
      const role = parts[1] || '待核对职位';
      const location = parts[2] || '';
      current = {
        id: createStableId('exp'),
        company,
        role,
        department: '',
        location,
        employmentType: inferExperienceEmploymentType(role, line),
        startDate: normalizeImportedDate(nextDateOnly[1]),
        endDate: normalizeImportedDate(nextDateOnly[2]),
        techStack: [],
        bullets: [],
      };
      i += 1;
      continue;
    }

    if (dateMatch && !isBulletPrefix) {
      if (current) items.push(current);
      const startDate = normalizeImportedDate(dateMatch[1]);
      const endDate = normalizeImportedDate(dateMatch[2]);
      let remainder = line.replace(dateMatch[0], ' ').trim();

      // Handle multi-line layout where the date sits on its own line and company/role sits on the next line.
      if (!remainder && i + 1 < lines.length && !BULLET_PREFIX.test(lines[i + 1].trim())) {
        remainder = lines[i + 1].trim();
        i += 1;
      }

      let parts = splitHeaderColumns(remainder);
      // Fallback: single-space separated Chinese company + role (e.g. "星云科技 高级后端工程师")
      if (parts.length === 1 && /\s+/.test(parts[0])) {
        const spaceParts = parts[0].split(/\s+/).filter(Boolean);
        if (spaceParts.length >= 2 && spaceParts.length <= 4) {
          parts = spaceParts;
        }
      }

      const company = parts[0] || '待核对公司名称';
      const role = parts[1] || '待核对职位';
      const location = parts[2] || '';
      current = {
        id: createStableId('exp'),
        company,
        role,
        department: '',
        location,
        employmentType: inferExperienceEmploymentType(role, remainder),
        startDate,
        endDate,
        techStack: [],
        bullets: [],
      };
      continue;
    }

    if (!current || undatedHeadings.has(i)) {
      if (current) items.push(current);
      const parts = line.split(/\s*(?:\||—|–|·|\t)\s*/).map((s) => s.trim()).filter(Boolean);
      const role = parts[1] || '职位待补充';
      current = {
        id: createStableId('exp'),
        company: (parts[0] || line).slice(0, 40),
        role,
        department: '',
        location: parts[2] || '',
        employmentType: inferExperienceEmploymentType(role, line),
        startDate: '',
        endDate: '',
        techStack: [],
        bullets: [],
      };
      continue;
    }

    if (/^(技术栈|核心技术|关键词|tech\s*stack)[:：]/i.test(line)) {
      const stackText = line.replace(/^(技术栈|核心技术|关键词|tech\s*stack)[:：]/i, '');
      current.techStack = stackText
        .split(/[,，、/|]/)
        .map((s) => s.trim())
        .filter(Boolean);
      continue;
    }

    const cleanedBullet = normalizeBulletText(line.replace(NUMBERED_BULLET, ''));
    if (cleanedBullet.length >= 2) {
      current.bullets.push({
        id: createStableId('b'),
        text: cleanedBullet,
        methodologyTag: 'RAW',
      });
    }
  }

  if (current) items.push(current);
  return items;
}

function parseProjectBlock(lines: string[], undatedHeadings: Set<number>): ProjectItem[] {
  const items: ProjectItem[] = [];
  let current: ProjectItem | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const dateMatch = line.match(DATE_RANGE_REGEX);
    const isBulletPrefix = BULLET_PREFIX.test(line);

    // Lookahead: project title on current line + date range on next line
    const nextLine = i + 1 < lines.length ? lines[i + 1].trim() : '';
    const nextDateOnly = !dateMatch && !isBulletPrefix && nextLine.match(DATE_RANGE_REGEX);
    const nextRemainder = nextDateOnly ? nextLine.replace(nextDateOnly[0], '').trim() : '';
    if (!dateMatch && nextDateOnly && !nextRemainder && line.length <= 64) {
      if (current) items.push(current);
      const parts = splitHeaderColumns(line);
      current = {
        id: createStableId('proj'),
        name: parts[0] || line,
        role: parts[1] || '核心成员',
        projectType: /(开源|github|open\s*source)/i.test(line) ? 'open-source' : 'work',
        link: '',
        startDate: normalizeImportedDate(nextDateOnly[1]),
        endDate: normalizeImportedDate(nextDateOnly[2]),
        summary: '',
        techStack: [],
        bullets: [],
      };
      i += 1;
      continue;
    }

    if (dateMatch && !isBulletPrefix) {
      if (current) items.push(current);
      const startDate = normalizeImportedDate(dateMatch[1]);
      const endDate = normalizeImportedDate(dateMatch[2]);
      let remainder = line.replace(dateMatch[0], ' ').trim();

      // Handle multi-line layout where the project date sits on its own line
      if (!remainder && i + 1 < lines.length && !/^[•·\-*●▪■◆▸➢➤]/.test(lines[i + 1].trim())) {
        remainder = lines[i + 1].trim();
        i += 1;
      }

      let parts = splitHeaderColumns(remainder);
      if (parts.length === 1 && /\s+/.test(parts[0])) {
        const spaceParts = parts[0].split(/\s+/).filter(Boolean);
        if (spaceParts.length >= 2 && spaceParts.length <= 3) {
          parts = spaceParts;
        }
      }

      current = {
        id: createStableId('proj'),
        name: parts[0] || '待核对项目名称',
        role: parts[1] || '核心成员',
        projectType: /(开源|github|open\s*source)/i.test(`${line} ${remainder}`) ? 'open-source' : 'work',
        link: '',
        startDate,
        endDate,
        summary: '',
        techStack: [],
        bullets: [],
      };
      continue;
    }

    if (!current || undatedHeadings.has(i)) {
      if (current) items.push(current);
      current = {
        id: createStableId('proj'),
        name: line.slice(0, 40),
        role: '核心成员',
        projectType: 'work',
        link: '',
        startDate: '',
        endDate: '',
        summary: '',
        techStack: [],
        bullets: [],
      };
      continue;
    }

    if (/^(技术栈|技术选型|tech\s*stack)[:：]/i.test(line)) {
      current.techStack = line
        .replace(/^(技术栈|技术选型|tech\s*stack)[:：]/i, '')
        .split(/[,，、/|]/)
        .map((s) => s.trim())
        .filter(Boolean);
      continue;
    }

    const cleanedBullet = normalizeBulletText(line);
    if (cleanedBullet.length >= 2) {
      current.bullets.push({
        id: createStableId('pb'),
        text: cleanedBullet,
        methodologyTag: 'RAW',
      });
    }
  }

  if (current) items.push(current);
  return items;
}

function parseSkillsBlock(lines: string[]): SkillGroup[] {
  const groups: SkillGroup[] = [];
  const looseItems: string[] = [];

  for (const rawLine of lines) {
    const line = normalizeBulletText(rawLine);
    if (!line) continue;
    const colonMatch = line.match(/^([^:：]{2,18})[:：]\s*(.+)$/);
    if (colonMatch) {
      const items = colonMatch[2]
        .split(/[,，、;；/|]/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (items.length > 0) {
        groups.push({
          id: createStableId('sk'),
          category: colonMatch[1].trim(),
          items,
        });
      }
    } else {
      const parts = line
        .split(/[,，、;；/|]/)
        .map((s) => s.trim())
        .filter(Boolean);
      looseItems.push(...parts);
    }
  }

  if (looseItems.length > 0) {
    groups.push({
      id: createStableId('sk'),
      category: '核心技能与工具',
      items: Array.from(new Set(looseItems)).slice(0, 24),
    });
  }
  return groups;
}

function parseEducationBlock(lines: string[]): EducationItem[] {
  const items: EducationItem[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const dateMatch = line.match(DATE_RANGE_REGEX);
    const hasSchoolCue = /(大学|学院|University|Institute|College|硕士|本科|博士|学士)/i.test(line);

    if (dateMatch || hasSchoolCue) {
      const startDate = dateMatch ? normalizeImportedDate(dateMatch[1]) : '';
      const endDate = dateMatch ? normalizeImportedDate(dateMatch[2]) : '';
      const remainder = dateMatch ? line.replace(dateMatch[0], ' ').trim() : line;
      let parts = remainder
        .split(/(?:[\t|｜·,，/]+|\s{2,})/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length === 1 && /\s+/.test(parts[0])) {
        parts = parts[0].split(/\s+/).filter(Boolean);
      }

      const degree = parts.find((p) => /(博士|硕士|本科|专科|MBA|学士|Master|Bachelor|PhD)/i.test(p)) || '';
      const school =
        parts.find((p) => /(大学|学院|University|Institute|College)/i.test(p)) || parts[0] || '';
      const major =
        parts.find((p) => p !== school && p !== degree && !/gpa|排名前|奖学金/i.test(p)) || '';
      const gpaMatch = line.match(
        /(?:(?:GPA|绩点|均分)[:：\s]*\d{1,3}(?:\.\d{1,2})?(?:\s*\/\s*(?:4\.0|5\.0|100))?|\d{1,3}(?:\.\d{1,2})?\s*\/\s*(?:4\.0|5\.0|100))(?:\s*[（(][^）)]+[）)])?/i
      );

      items.push({
        id: createStableId('edu'),
        school,
        degree,
        major,
        location: '',
        startDate,
        endDate,
        gpa: gpaMatch ? gpaMatch[0] : '',
        honors: '',
      });
    } else if (items.length > 0) {
      const last = items[items.length - 1];
      if (/gpa|绩点|排名/i.test(line) && !last.gpa) {
        last.gpa = line;
      } else {
        last.honors = last.honors ? `${last.honors}；${line}` : line;
      }
    }
  }
  return items;
}

/**
 * Deterministic offline mapper from raw extracted text -> ResumeDocument.
 * Keeps recognized supplemental sections and extra profile lines for review.
 */
export function mapRawTextToResumeByRules(params: {
  rawText: string;
  fileName: string;
  sourceFormat: 'pdf' | 'docx' | 'text';
  extraLinks?: string[];
  extractorWarnings?: string[];
}): RuleMappingResult {
  const warnings = [...(params.extractorWarnings || [])];
  const rawText = stripUntrustedFenceTags(params.rawText);
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim());

  const anchors = extractContactAnchors(rawText, (params.extraLinks || []).map(stripUntrustedFenceTags));

  const buckets: Record<Exclude<SectionKind, 'custom'>, string[]> = {
    header: [],
    summary: [],
    experience: [],
    projects: [],
    skills: [],
    education: [],
    certifications: [],
  };
  const customBuckets: Array<{ title: string; lines: string[] }> = [];
  const undatedHeadings = { experience: new Set<number>(), projects: new Set<number>() };

  let activeKind: SectionKind = 'header';
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!line) continue;
    const heading = detectSectionHeading(line);
    let next = index + 1;
    while (next < lines.length && !lines[next]) next++;
    const customTitle = heading ? undefined : detectSupplementHeading(line, lines[next]);
    if (customTitle) {
      activeKind = 'custom';
      customBuckets.push({ title: customTitle, lines: [] });
      continue;
    }
    if (heading) {
      activeKind = heading.kind;
      if (heading.kind === 'custom') {
        customBuckets.push({ title: heading.title, lines: [] });
      }
      continue;
    }

    if (activeKind === 'custom' && customBuckets.length > 0) {
      customBuckets[customBuckets.length - 1].lines.push(line);
    } else if (activeKind !== 'custom') {
      if ((activeKind === 'experience' || activeKind === 'projects') && lines[index - 1] === '' &&
          BULLET_PREFIX.test(lines[next] ?? '') && isShortHeading(line) && !ACTION_LINE.test(line)) {
        undatedHeadings[activeKind].add(buckets[activeKind].length);
      }
      buckets[activeKind].push(line);
    }
  }

  // Infer name, headline, location, yearsOfExperience from header (handles key-value tables & inline contacts)
  const headerLines = buckets.header;
  const headerCorpus = headerLines.join('\n');

  const explicitNameMatch = headerCorpus.match(/(?:姓名|name)\s*[:：\t ]+\s*([^\s|｜\t,，]{2,18})/i);
  const explicitTargetMatch = headerCorpus.match(/(?:求职意向|期望职位|目标岗位|应聘岗位|应聘职位)\s*[:：\t ]+\s*([^\n|｜\t]{2,40})/i);

  let fullNameLine = '';
  let fullName = '';
  if (explicitNameMatch) {
    fullName = explicitNameMatch[1].trim().slice(0, 24);
  } else {
    fullNameLine =
      headerLines.find((l) => {
        const stripped = l
          .replace(PHONE_REPLACE, '')
          .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '')
          .replace(/https?:\/\/\S+/gi, '')
          .trim();
        return (
          stripped.length >= 2 &&
          stripped.length <= 24 &&
          !/^(个人简历|简历|求职简历|resume|curriculum vitae|基本信息|个人信息)$/i.test(stripped) &&
          !/^(政治面貌|求职意向|应聘岗位|应聘职位|目标岗位|期望职位|现居|年龄|性别|籍贯)[:：]/.test(stripped)
        );
      }) || headerLines[0] || '导入候选人';

    const nameSegment = fullNameLine
      .replace(PHONE_REPLACE, '')
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '')
      .split(/[\t|｜]|\s{2,}/)[0]
      .replace(/^(姓名|name)\s*[:：]\s*/i, '')
      .trim();
    // If single-space separates Chinese name + phone/title, take leading token if it looks like a 2-4 char Chinese name
    const spaceNameMatch = nameSegment.match(/^([\u4e00-\u9fa5]{2,4})\s+(.+)$/);
    fullName = (spaceNameMatch ? spaceNameMatch[1] : nameSegment).slice(0, 24) || '导入候选人';
  }

  const headlineCandidate = stripHeadlinePrefix(explicitTargetMatch?.[1] ?? headerLines.find(
    (l) =>
      l !== fullNameLine &&
      !/@|http|github/i.test(l) && !PHONE_PATTERN.test(l) &&
      !/^(?:姓名|name|政治面貌|婚育|身高|体重|民族|籍贯|身份证)/i.test(l) &&
      l.length >= 4 &&
      l.length <= 60
  ) ?? '');

  // Match location strictly within header area first (prevents mistaking university city for current city)
  const explicitLocMatch = headerCorpus.match(
    /(?:现居|所在城市|所在地|期望城市|地点|城市)\s*[:：\t ]+\s*([\u4e00-\u9fa5A-Za-z·\-\s]{2,18})/
  );
  let extractedLocation = explicitLocMatch ? explicitLocMatch[1].trim().split(/[|｜\t,，]/)[0].trim() : '';
  if (!extractedLocation) {
    for (const cityName of KNOWN_CITY_NAMES) {
      const cityRx = new RegExp(`(${cityName})(?:\\s*[·\\-]?\\s*[\\u4e00-\\u9fa5]{2,5}(?:区|县|市))?`);
      const m = headerCorpus.match(cityRx);
      if (m) {
        extractedLocation = m[0];
        break;
      }
    }
  }
  const profileCorpus = headerCorpus || rawText;
  const cohort = profileCorpus.match(/(?<!\d)20\d{2}\s*届(?:应届[本硕博]?)?/);
  const yearsCorpus = [headerCorpus, ...buckets.summary].filter(Boolean).join('\n') || rawText;
  const duration = String.raw`(?:(?:\d{1,2}(?:\.\d+)?|[零〇一二两三四五六七八九十]{1,3})\s*年(?:\s*半)?|半年)`;
  const explicitYears = new RegExp(String.raw`(?<![\d.零〇一二两三四五六七八九十百千万亿])${duration}\s*(?:以上\s*)?(?:工作|临床|护理|教学|研发|财务|法务|工程)?\s*经验|(?<![\d.])\d{1,2}(?:\.\d+)?\+?\s*years?(?:\s+of)?\s+experience`, 'i');
  const bareYears = new RegExp(String.raw`^[ \t]*(?:(?:工龄|工作年限|从业年限)\s*[:：]\s*|(?:工作|从业)\s*)?(${duration})[ \t]*[。.]?[ \t]*$`, 'm');
  const yearsOfExperience = yearsCorpus.match(explicitYears)?.[0] ?? yearsCorpus.match(bareYears)?.[1] ?? cohort?.[0] ?? '';

  const experience = parseExperienceBlock(buckets.experience, undatedHeadings.experience);
  const projects = parseProjectBlock(buckets.projects, undatedHeadings.projects);
  const skills = parseSkillsBlock(buckets.skills);
  const education = parseEducationBlock(buckets.education);
  const certifications = buckets.certifications.map(normalizeBulletText).filter(Boolean);
  const summary = buckets.summary.join(' ').trim();

  const customSections = customBuckets
    .map((cb) => ({
      id: createStableId('cs'),
      title: cb.title,
      items: cb.lines.map(normalizeBulletText).filter(Boolean),
    }))
    .filter((cb) => cb.items.length > 0);

  const basics = {
    fullName,
    headline: headlineCandidate,
    ...anchors,
    location: extractedLocation,
    yearsOfExperience,
    summary,
  };
  const core = collectCoreResumeFields({ basics, experience, projects, skills, education, certifications });
  const structuredText = [
    ...Object.values(core).flat(), basics.headline, basics.location, basics.yearsOfExperience, basics.summary,
    ...customSections.flatMap((section) => [section.title, ...section.items]),
  ];
  const rawCharCount = rawText.replace(/\s+/g, '').length;
  const mappedCoverageRate = Math.floor(measureMappedTextCoverage(rawText, structuredText) * 100);

  const unmappedNotes = headerLines.filter((line) =>
    line !== fullNameLine && measureMappedTextCoverage(
      stripHeadlinePrefix(line).replace(/^(?:姓名|name|现居|所在城市|所在地|地点|城市)\s*[:：]\s*/i, ''),
      structuredText,
    ) < 1 && !/(?:@|1[3-9]\d|http)/i.test(line)
  ).join('\n');
  if (rawCharCount > 0 && mappedCoverageRate < 85) {
    warnings.push(`规则解析匹配了 ${mappedCoverageRate}% 的可比字符（忽略空白和标点），请对照原文复核未映射内容。`);
  }
  if (rawText.length > 20000) {
    warnings.push('导入备忘的原文预览最多保存 20000 字符，超出的尾段请查阅原文件。');
  }

  const detectedLocale = detectResumeLocale(rawText);
  const latestEduYearMatch = education[0]?.endDate?.match(/(20\d{2})/);
  const inferred = inferTargetProfileFromContent({
    headline: headlineCandidate,
    summary: cohort ? `${summary} ${cohort[0]}` : summary,
    yearsOfExperience,
    experienceDates: experience,
    educationEndYear: latestEduYearMatch ? Number(latestEduYearMatch[1]) : null,
  });

  const stageProfile = getCareerStageProfile(inferred.careerStage);

  const doc = normalizeResumeDocument({
    schemaVersion: '1.1',
    id: createStableId('imported'),
    title: `${fullName} 的导入简历`,
    locale: detectedLocale,
    targetRole: headlineCandidate,
    targetJd: '',
    targetProfile: {
      ...DEFAULT_TARGET_PROFILE,
      careerStage: inferred.careerStage,
      roleLevel: inferImportedRoleLevel(inferred.careerStage, basics.headline, experience[0]?.role, inferred.roleLevel),
      roleCategory: inferred.roleCategory,
      roleSubcategory: inferred.roleSubcategory,
      strategyFocus: stageProfile.defaultFocuses,
    },
    importMeta: {
      sourceFileName: params.fileName,
      sourceFormat: params.sourceFormat,
      importedAt: new Date().toISOString(),
      parserEngine: 'rule',
      rawText: rawText.slice(0, 20000),
      rawCharCount,
      mappedCoverageRate,
      warnings,
    },
    customSections,
    unmappedNotes,
    updatedAt: new Date().toISOString(),
    basics,
    experience,
    projects,
    skills,
    education,
    certifications,
    layout: {
      templateId: stageProfile.recommendedTemplateFallback,
      density: 'standard',
      accentColor: '#1E40AF',
      fontScale: 'md',
      sectionOrder: stageProfile.recommendedSectionOrder,
      showMethodologyBadgesInPreview: false,
    },
  });

  return {
    document: doc,
    mappedCoverageRate,
    extractedAnchors: anchors,
    warnings,
  };
}
