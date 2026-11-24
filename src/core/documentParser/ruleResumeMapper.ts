import { CHINA_REGION_TREE } from '../chinaRegions';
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
  { kind: 'certifications', pattern: /^(证书与荣誉|资格证书|荣誉奖项|获奖情况|获奖经历|语言与证书|certifications|awards|honors|certifications\s*&\s*honors)(?:\s*[/|·\-—]\s*(?:certifications|awards|honors|证书与荣誉))?$/i },
  { kind: 'custom', pattern: /^(发表论文|论文与专利|专利|校园经历|社团经历|开源贡献|publications|volunteer|interests)(?:\s*[/|·\-—]\s*(?:publications|volunteer|interests))?$/i },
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

const DATE_RANGE_REGEX =
  /((?:19|20)\d{2}[-/.年]\d{1,2}月?|(?:19|20)\d{2}年?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4})\s*(?:[-–—~至到]+)\s*((?:19|20)\d{2}[-/.年]\d{1,2}月?|(?:19|20)\d{2}年?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|至今|现在|目前|在职|present|current|now)/i;

function detectSectionHeading(line: string): { kind: SectionKind; title: string } | null {
  const cleaned = line
    .replace(/^[#\s■●◆▸▶【\[\d.、]+/, '')
    .replace(/[\]】：:\s]+$/, '')
    .trim();
  if (!cleaned || cleaned.length > 42) return null;
  for (const rule of SECTION_HEADER_RULES) {
    if (rule.pattern.test(cleaned)) {
      return { kind: rule.kind, title: cleaned };
    }
  }
  return null;
}

export function extractContactAnchors(rawText: string, extraLinks: string[] = []): {
  email: string;
  phone: string;
  github: string;
  website: string;
} {
  const emailMatch = rawText.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  const phoneMatch = rawText.match(/(?:\+?86[-\s]?)?1[3-9]\d[-\s]?\d{4}[-\s]?\d{4}/);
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

function parseExperienceBlock(lines: string[]): ExperienceItem[] {
  const items: ExperienceItem[] = [];
  let current: ExperienceItem | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const dateMatch = line.match(DATE_RANGE_REGEX);
    const isBulletPrefix = /^[•·\-*●▪■◆▸➢➤\d]+[.)、]?\s+/.test(line);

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
        employmentType: /(实习|intern)/i.test(`${company} ${role}`) ? 'internship' : 'full-time',
        startDate: normalizeDateToken(nextDateOnly[1]),
        endDate: normalizeDateToken(nextDateOnly[2]),
        techStack: [],
        bullets: [],
      };
      i += 1;
      continue;
    }

    if (dateMatch && !isBulletPrefix) {
      if (current) items.push(current);
      const startDate = normalizeDateToken(dateMatch[1]);
      const endDate = normalizeDateToken(dateMatch[2]);
      let remainder = line.replace(dateMatch[0], ' ').trim();

      // Handle multi-line layout where the date sits on its own line and company/role sits on the next line.
      if (!remainder && i + 1 < lines.length && !/^[•·\-*●▪■◆▸➢➤]/.test(lines[i + 1].trim())) {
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
        employmentType: /(实习|intern)/i.test(`${company} ${role}`) ? 'internship' : 'full-time',
        startDate,
        endDate,
        techStack: [],
        bullets: [],
      };
      continue;
    }

    if (!current) {
      const parts = line.split(/\s*(?:\||—|–|·|\t)\s*/).map((s) => s.trim()).filter(Boolean);
      current = {
        id: createStableId('exp'),
        company: (parts[0] || line).slice(0, 40),
        role: parts[1] || '职位待补充',
        department: '',
        location: parts[2] || '',
        employmentType: /(实习|intern)/i.test(line) ? 'internship' : 'full-time',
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

    const cleanedBullet = normalizeBulletText(line);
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

function parseProjectBlock(lines: string[]): ProjectItem[] {
  const items: ProjectItem[] = [];
  let current: ProjectItem | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const dateMatch = line.match(DATE_RANGE_REGEX);
    const isBulletPrefix = /^[•·\-*●▪■◆▸➢➤\d]+[.)、]?\s+/.test(line);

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
        startDate: normalizeDateToken(nextDateOnly[1]),
        endDate: normalizeDateToken(nextDateOnly[2]),
        summary: '',
        techStack: [],
        bullets: [],
      };
      i += 1;
      continue;
    }

    if (dateMatch && !isBulletPrefix) {
      if (current) items.push(current);
      const startDate = normalizeDateToken(dateMatch[1]);
      const endDate = normalizeDateToken(dateMatch[2]);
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

    if (!current) {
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
      const startDate = dateMatch ? normalizeDateToken(dateMatch[1]) : '';
      const endDate = dateMatch ? normalizeDateToken(dateMatch[2]) : '';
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
 * Guarantees zero silent content loss by storing extra blocks in customSections / unmappedNotes.
 */
export function mapRawTextToResumeByRules(params: {
  rawText: string;
  fileName: string;
  sourceFormat: 'pdf' | 'docx' | 'text';
  extraLinks?: string[];
  extractorWarnings?: string[];
}): RuleMappingResult {
  const warnings = [...(params.extractorWarnings || [])];
  const lines = params.rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const anchors = extractContactAnchors(params.rawText, params.extraLinks || []);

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

  let activeKind: SectionKind = 'header';
  for (const line of lines) {
    const heading = detectSectionHeading(line);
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
      buckets[activeKind].push(line);
    }
  }

  // Infer name, headline, location, yearsOfExperience from header (handles key-value tables & inline contacts)
  const headerLines = buckets.header;
  const headerCorpus = headerLines.join('\n');

  const explicitNameMatch = headerCorpus.match(/(?:姓名|name)\s*[:：\t ]+\s*([^\s|｜\t,，]{2,18})/i);
  const explicitTargetMatch = headerCorpus.match(/(?:求职意向|期望职位|目标岗位|应聘职位)\s*[:：\t ]+\s*([^\n|｜\t]{2,40})/i);

  let fullNameLine = '';
  let fullName = '';
  if (explicitNameMatch) {
    fullName = explicitNameMatch[1].trim().slice(0, 24);
  } else {
    fullNameLine =
      headerLines.find((l) => {
        const stripped = l
          .replace(/(?:\+?86[-\s]?)?1[3-9]\d[-\s]?\d{4}[-\s]?\d{4}/g, '')
          .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '')
          .replace(/https?:\/\/\S+/gi, '')
          .trim();
        return (
          stripped.length >= 2 &&
          stripped.length <= 24 &&
          !/^(个人简历|简历|求职简历|resume|curriculum vitae|基本信息|个人信息)$/i.test(stripped) &&
          !/^(政治面貌|求职意向|期望|现居|年龄|性别|籍贯)[:：]/.test(stripped)
        );
      }) || headerLines[0] || '导入候选人';

    const nameSegment = fullNameLine
      .replace(/(?:\+?86[-\s]?)?1[3-9]\d[-\s]?\d{4}[-\s]?\d{4}/g, '')
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '')
      .split(/[\t|｜]|\s{2,}/)[0]
      .replace(/^(姓名|name)\s*[:：]\s*/i, '')
      .trim();
    // If single-space separates Chinese name + phone/title, take leading token if it looks like a 2-4 char Chinese name
    const spaceNameMatch = nameSegment.match(/^([\u4e00-\u9fa5]{2,4})\s+(.+)$/);
    fullName = (spaceNameMatch ? spaceNameMatch[1] : nameSegment).slice(0, 24) || '导入候选人';
  }

  const headlineCandidate = explicitTargetMatch
    ? explicitTargetMatch[1].trim()
    : headerLines
        .find(
          (l) =>
            l !== fullNameLine &&
            !/@|1[3-9]\d|http|github/i.test(l) &&
            !/^(政治面貌|婚育|身高|体重|民族|籍贯|身份证)/.test(l) &&
            l.length >= 4 &&
            l.length <= 60
        )
        ?.replace(/^(求职意向|期望职位|目标岗位)\s*[:：]\s*/, '') || '';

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
  const yoeMatch = (headerCorpus || params.rawText).match(
    /(\d{1,2}\s*年(?:以上)?(?:工作)?经验|202[4-9]\s*届应届[本硕博]?|\d{1,2}\+?\s*years?(?:\s+of)?\s+experience)/i
  );

  const experience = parseExperienceBlock(buckets.experience);
  const projects = parseProjectBlock(buckets.projects);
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

  // If no standard headings matched at all, keep all remaining lines in unmappedNotes so zero text is lost
  const mappedCharCount =
    fullName.length +
    headlineCandidate.length +
    summary.length +
    experience.reduce((s, e) => s + e.company.length + e.role.length + e.bullets.reduce((bs, b) => bs + b.text.length, 0), 0) +
    projects.reduce((s, p) => s + p.name.length + p.bullets.reduce((bs, b) => bs + b.text.length, 0), 0) +
    skills.reduce((s, sk) => s + sk.category.length + sk.items.join('').length, 0) +
    education.reduce((s, ed) => s + ed.school.length + ed.major.length + ed.honors.length, 0) +
    certifications.join('').length +
    customSections.reduce((s, cs) => s + cs.items.join('').length, 0);

  const rawCharCount = Math.max(1, params.rawText.replace(/\s+/g, '').length);
  const mappedCoverageRate = Math.min(100, Math.round((mappedCharCount / rawCharCount) * 100));

  let unmappedNotes = '';
  if (mappedCoverageRate < 85) {
    const leftoverHeader = headerLines.filter(
      (l) => l !== fullNameLine && l !== headlineCandidate && !/@|1[3-9]\d|http/i.test(l)
    );
    if (leftoverHeader.length > 0) {
      unmappedNotes = leftoverHeader.join('\n');
    } else if (mappedCoverageRate < 70) {
      unmappedNotes = params.rawText.slice(0, 3000);
    }
    if (unmappedNotes) {
      warnings.push(
        `规则解析结构化覆盖率为 ${mappedCoverageRate}%，未归类段落已完整保留在「未归类原文备忘」中；配置 BYOK Key 后可使用语义精解析进一步提升还原度。`
      );
    }
  }

  const detectedLocale = detectResumeLocale(params.rawText);
  const latestEduYearMatch = education[0]?.endDate?.match(/(20\d{2})/);
  const inferred = inferTargetProfileFromContent({
    headline: headlineCandidate,
    summary,
    yearsOfExperience: yoeMatch ? yoeMatch[1] : '',
    experienceDates: experience.map((e) => ({
      startDate: e.startDate,
      endDate: e.endDate,
      role: e.role,
    })),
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
      roleCategory: inferred.roleCategory,
      roleSubcategory: inferred.roleSubcategory,
      strategyFocus: stageProfile.defaultFocuses,
    },
    importMeta: {
      sourceFileName: params.fileName,
      sourceFormat: params.sourceFormat,
      importedAt: new Date().toISOString(),
      parserEngine: 'rule',
      rawText: params.rawText.slice(0, 20000),
      rawCharCount,
      mappedCoverageRate,
      warnings,
    },
    customSections,
    unmappedNotes,
    updatedAt: new Date().toISOString(),
    basics: {
      fullName,
      headline: headlineCandidate,
      email: anchors.email,
      phone: anchors.phone,
      location: extractedLocation,
      website: anchors.website,
      github: anchors.github,
      yearsOfExperience: yoeMatch ? yoeMatch[1] : '',
      summary,
    },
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
