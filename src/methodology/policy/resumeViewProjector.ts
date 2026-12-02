import { HIGH_ENTROPY_IDENTIFIER, normalizeDateToken, parseDateToMonthIndex, sanitizeResumeForVisibility, type ResumeVisibilityOptions } from '../../core/resumeSchema';
import { anonymizePublicSectorPitchText } from '../interviewPrepEngine';
import { parseTieredJdRequirements, stripNonHeldCredentialClauses } from '../jdGapAnalyzer';
import { resolveLocalizedResumeView } from '../localizedView';
import type { ChannelDraftCard, ExtensionBlockEntry, HardGateCheck, HardGateReadinessReport, HardGateStatus, PolicyResumeDocument, ResolvedPolicy, ResumeProjectedView, ResumeViewPurpose, SectionPriority, SectionSlot } from './types';

const coreSections = ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'] as const;
const eeoKey = /^(?:birth(?:date|day|year|month|place)?|dateofbirth|dob|age|gender|sex|sexualorientation|pronouns|race|ethnic(?:ity|origin)?|religion|nationality|citizenship|marital(?:status)?|familystatus|pregnan(?:t|cy)|children|political(?:status|affiliation)?|nativeplace|disability|photo\w*|avatar\w*|headshot)$/i;
const domesticLabel = /(?:政治面貌|籍贯(?:\/生源地)?|出生(?:年月|日期)|民族|性别|婚育(?:状况)?|婚姻状况|身份证号|(?:期望|当前|现有)(?:薪资|工资|年薪|月薪)|现薪|证(?:照|书|件)编号|执业(?:证)?编号|\b(?:expected|current|desired)\s+(?:annual\s+)?(?:salary|compensation)\b|\b(?:licen[cs]e|certificate)\s*(?:no\.?|number|#)|\b(?:licenseNo|idNumber|certificateNumber)\b)\s*[:：=]\s*\S/i;
const domesticStandalone = /^(?:中共(?:预备)?党员|共青团员|(?:已|未)婚(?:(?:已|未)育)?|(?:已|未)育|(?:期望|当前)(?:薪资|工资)\s+\d[\d.kK万–—~-]*(?:元)?)[。.!！]?$/;
const eeoLabel = /(?:^|\s)(?:年龄|生日|国籍|宗教信仰|\b(?:age|gender|sex|citizenship|nationality|race|religion|ethnicity|native place|marital status|political (?:status|affiliation)|photo|headshot|dob|date of birth|disability))\s*[:：=]\s*\S/i;
const eeoSelf = /^(?:(?:i\s+am|i['’]m)\s+(?:an?\s+)?|(?:本人|我)(?:是|为|系)?\s*)?(?:male|female|married|unmarried|divorced|pregnant|男|女|\d{1,3}\s*岁|\d{1,3}[ -]years?[ -]+old)(?:[。.!！])?$|^(?:(?:i\s+was\s+)?born\s+(?:on|in)\s+|(?:(?:本人|我)\s*)?出生(?:于)?\s*)\d/i;
const professionalContext = /\b(?:patients?|participants?|subjects?|users?|cohorts?|trials?)\b|患者|受试者|用户|出生率|出生缺陷/i;
const bareBirthMonth = /^(?:19|20)\d{2}\s*[-./年]\s*(?:0?[1-9]|1[0-2])\s*月?[。.!！]?$/;
const personalSection = /^(?:个人(?:信息|资料|属性|简介|概况)|基本信息|自我介绍|关于我|(?:additional|personal|basic) (?:information|details|profile)|profile|about me)$/i;
const clauseSeparator = /[\n，；;。！？]+|,(?!\d)|[.!?](?=\s|$)/g;

function sensitiveClauseStart(text: string, english: boolean, personal: boolean): number {
  const clause = text.trim();
  if (domesticStandalone.test(clause)) return 0;
  const labeled = domesticLabel.exec(text) ?? (english ? eeoLabel.exec(text) : null);
  if (labeled) {
    const attribute = labeled[0].trimStart();
    if (!/^(?:民族|性别|出生|age\b|gender\b|sex\b|ethnicity\b)/i.test(attribute) ||
        !professionalContext.test(text.slice(labeled.index))) return labeled.index;
  }
  if (english && !professionalContext.test(clause) && (eeoSelf.test(clause) || personal && bareBirthMonth.test(clause))) return 0;
  return -1;
}

function withoutSensitiveClauses(text: string, english: boolean, personal: boolean): string {
  let result = '';
  let start = 0;
  let changed = false;
  for (const { 0: separator, index } of text.matchAll(clauseSeparator)) {
    const clause = text.slice(start, index);
    const sensitive = sensitiveClauseStart(clause, english, personal);
    if (sensitive < 0) result += clause + separator;
    else {
      changed = true;
      const prefix = clause.slice(0, sensitive).trimEnd();
      if (prefix.trim()) result += prefix + separator;
    }
    start = index + separator.length;
  }
  const tail = text.slice(start);
  const sensitive = sensitiveClauseStart(tail, english, personal);
  if (sensitive < 0) result += tail;
  else {
    changed = true;
    result += tail.slice(0, sensitive);
  }
  return changed ? result.trim().replace(/[，,；;]+$/, '') : text;
}
const publicExam = /公考|国考|省考|选调|公务员|匿名面试|匿名材料/;
const han = /\p{Script=Han}/u;

function fieldText(value: ExtensionBlockEntry['fields'][string]): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function orderSectionSlots(doc: PolicyResumeDocument, policy: ResolvedPolicy, sections: ResumeProjectedView, local: boolean): SectionSlot[] {
  const customRefs = sections.customSections.map(({ id }) => `custom:${id}`);
  const blockRefs = sections.extensionBlocks.map(({ id }) => `block:${id}`);
  const coreRefs = coreSections.map((key) => `core:${key}`);
  const available = new Set([...coreRefs, ...customRefs, ...blockRefs]);
  const blockKinds = new Map<string, SectionPriority>(sections.extensionBlocks.map(({ id, kind }) => [`block:${id}`, `block:${kind}`]));
  const priorities = new Map<SectionPriority, number>(policy.sectionPriority.map((key, index) => [key, index]));
  const legacyOrder = [...new Set([...doc.layout.sectionOrder.map((key) => `core:${key}`), ...coreRefs, ...customRefs, ...blockRefs])];
  // Explicit sectionSlots retain their order. A legacy CV layout promotes representative material.
  if (policy.track.mode === 'cv') {
    const rank = (ref: string) => priorities.get((blockKinds.get(ref) ?? ref) as SectionPriority) ?? Infinity;
    legacyOrder.sort((a, b) => rank(a) - rank(b));
  }
  const slots = new Map<string, SectionSlot>();
  for (const { ref, visible } of doc.layout.sectionSlots ?? []) {
    if (available.has(ref) && !slots.has(ref)) slots.set(ref, { ref, visible });
  }
  for (const ref of legacyOrder) if (!slots.has(ref)) slots.set(ref, { ref, visible: true });
  return [...slots.values()].filter(({ visible }) => local || visible);
}

export function buildResumeView(
  doc: PolicyResumeDocument,
  policy: ResolvedPolicy,
  purpose: ResumeViewPurpose,
  { allowOptInIds }: Pick<ResumeVisibilityOptions, 'allowOptInIds'> = {},
): ResumeProjectedView {
  const metadata = { purpose, track: policy.track.id, paper: policy.paper };
  if (purpose === 'editor' || purpose === 'audit') {
    const view: ResumeProjectedView = {
      ...metadata, locale: doc.locale, targetRole: doc.targetRole, basics: doc.basics,
      experience: doc.experience, projects: doc.projects, skills: doc.skills, education: doc.education,
      certifications: doc.certifications, customSections: doc.customSections,
      extensionBlocks: doc.extensionBlocks ?? [], evidenceRecords: doc.evidenceRecords ?? [], sectionSlots: [],
      showAvatar: !!doc.basics.hasAvatar && doc.layout.showAvatar !== false,
    };
    view.sectionSlots = orderSectionSlots(doc, policy, view, true);
    return view;
  }

  const english = policy.track.enforceEeo;
  const localized = english && doc.enTranslation ? resolveLocalizedResumeView({ ...doc, locale: 'en-US' }) : doc;
  const source = sanitizeResumeForVisibility(localized, { purpose, track: policy.track.id, allowOptInIds });
  const anonymous = policy.track.anonymousPublicExam && (purpose === 'byok' || (purpose === 'a4-pdf' && publicExam.test(doc.targetRole + '\n' + (policy.jd ?? doc.targetJd))));
  const hiddenTokens = new Set<string>();
  for (const block of doc.extensionBlocks ?? []) {
    if (block.kind !== 'credentials') continue;
    for (const { fields } of block.entries) for (const [key, value] of Object.entries(fields)) {
      if (!/^licenseNo$/i.test(key)) continue;
      for (const raw of Array.isArray(value) ? value : [value]) {
        const token = fieldText(raw);
        if (HIGH_ENTROPY_IDENTIFIER.test(token)) hiddenTokens.add(token);
      }
    }
  }
  const anonymousTokens = anonymous
    ? [doc.basics.email, doc.basics.phone, doc.basics.github, doc.basics.website, ...doc.experience.map(({ company }) => company)]
        .map((value) => value.trim()).filter((value) => value.length >= 2).sort((a, b) => b.length - a.length)
    : [];
  const numberPattern = hiddenTokens.size ? new RegExp([...hiddenTokens].sort((a, b) => b.length - a.length)
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, (character) => '\\' + character)).join('|'), 'gi') : undefined;
  function clean(value: string, personal = false, timeline = false): string {
    const trimmed = value.trim();
    if (english && purpose === 'channel-draft' && han.test(trimmed)) return '';
    let safe = timeline ? trimmed : withoutSensitiveClauses(trimmed, english, personal);
    if (numberPattern) safe = safe.replace(numberPattern, '[已隐藏]');
    if (!anonymous || !safe) return safe;
    for (const token of anonymousTokens) safe = safe.replaceAll(token, '[已隐藏]');
    return anonymizePublicSectorPitchText(safe, doc);
  }
  const cleanText = (value: string) => clean(value);
  const blocks = (source.extensionBlocks ?? []).flatMap((block) => {
    if (block.kind === 'channel-dossier') return [block];
    const entries = block.entries.flatMap((entry) => {
      const fields = Object.fromEntries(Object.entries(entry.fields).flatMap(([key, value]) => {
        if (value === undefined || (english && eeoKey.test(key))) return [];
        const safe = Array.isArray(value) ? value.map(cleanText).filter(Boolean) : typeof value === 'string' ? clean(value) : value;
        return safe === '' || (Array.isArray(safe) && !safe.length) ? [] : [[key, safe] as const];
      }));
      return Object.keys(fields).length ? [{ ...entry, fields }] : [];
    });
    return entries.length ? [{ ...block, title: clean(block.title), entries }] : [];
  });

  const hasAvatar = !english && !anonymous && !!source.basics.hasAvatar;
  const basics: ResumeProjectedView['basics'] = {
    fullName: anonymous ? '' : clean(source.basics.fullName), headline: clean(source.basics.headline, true),
    email: clean(source.basics.email), phone: clean(source.basics.phone), location: clean(source.basics.location),
    website: clean(source.basics.website), github: clean(source.basics.github), yearsOfExperience: clean(source.basics.yearsOfExperience),
    summary: clean(source.layout.sectionSlots?.some(({ ref, visible }) => ref === 'core:summary' && !visible)
      ? '' : localized.basics.summary, true), hasAvatar,
  };
  const view: ResumeProjectedView = {
    ...metadata, locale: english ? 'en-US' : doc.locale,
    targetRole: clean(doc.targetRole) || (english ? basics.headline : ''), basics, sectionSlots: [], extensionBlocks: blocks,
    showAvatar: hasAvatar && policy.showAvatar && doc.layout.showAvatar !== false,
    evidenceRecords: (source.evidenceRecords ?? []).flatMap(({ sourceRef, ...record }) => {
      const label = clean(record.label);
      const value = Object.fromEntries(Object.entries(record.value).flatMap(([key, field]) => {
        if (english && eeoKey.test(key)) return [];
        const safe = typeof field === 'string' ? clean(field) : field;
        return safe === '' || safe === undefined ? [] : [[key, safe] as const];
      }));
      if (!label || !Object.keys(value).length) return [];
      return [{ ...record, label, value, ...(anonymous ? {} : { sourceRef }) }];
    }),
    experience: source.experience.map(({ id, company, role, department, location, employmentType, startDate, endDate, techStack, bullets }) => ({
      id, company: clean(company), role: clean(role), department: clean(department), location: clean(location), employmentType,
      startDate: clean(startDate, false, true), endDate: clean(endDate, false, true), techStack: techStack.map(cleanText).filter(Boolean),
      bullets: bullets.flatMap(({ id, text, methodologyTag }) => {
        const safe = clean(text);
        return safe ? [{ id, text: safe, methodologyTag }] : [];
      }),
    })),
    projects: source.projects.map(({ id, name, role, projectType, link, startDate, endDate, summary, techStack, bullets }) => ({
      id, name: clean(name), role: clean(role), projectType, link: clean(link), startDate: clean(startDate, false, true), endDate: clean(endDate, false, true),
      summary: clean(summary), techStack: techStack.map(cleanText).filter(Boolean),
      bullets: bullets.flatMap(({ id, text, methodologyTag }) => {
        const safe = clean(text);
        return safe ? [{ id, text: safe, methodologyTag }] : [];
      }),
    })),
    skills: source.skills.map(({ id, category, items }) => ({ id, category: clean(category), items: items.map(cleanText).filter(Boolean) })),
    education: source.education.map(({ id, school, degree, major, location, startDate, endDate, gpa, honors }) => ({
      id, school: anonymous ? '' : clean(school), degree: clean(degree), major: clean(major), location: clean(location),
      startDate: clean(startDate, false, true), endDate: clean(endDate, false, true), gpa: clean(gpa), honors: clean(honors),
    })),
    certifications: source.certifications.map(cleanText).filter(Boolean),
    customSections: (source.customSections ?? []).flatMap(({ id, title, items }) => {
      const safeTitle = clean(title);
      return (title.trim() && !safeTitle) ? [] : [{ id, title: safeTitle, items: items.map((item) => clean(item, personalSection.test(title.trim()))).filter(Boolean) }];
    }),
  };
  view.sectionSlots = orderSectionSlots(doc, policy, view, false);
  return view;
}

function exactMonth(value: string): number | null {
  const normalized = normalizeDateToken(value);
  return /^\d{4}\.\d{2}$|^至今$/.test(normalized) ? parseDateToMonthIndex(normalized) : null;
}

const internshipRole = /实习生|\bintern\b/i;
const internshipTransition = /转正|转全职|converted to full[ -]time/i;

function fullTimeCoverage(experience: PolicyResumeDocument['experience']): { months: number | null; incomplete: boolean } {
  const ranges: [number, number][] = [];
  const now = exactMonth('至今')!;
  let incomplete = false;
  for (const entry of experience) {
    if (!entry.employmentType || (entry.employmentType === 'full-time' && internshipRole.test(entry.role))) {
      incomplete = true;
      continue;
    }
    if (entry.employmentType !== 'full-time') continue;
    const start = exactMonth(entry.startDate);
    const end = exactMonth(entry.endDate);
    if (start === null || end === null || end < start || start > now) {
      incomplete = true;
      continue;
    }
    ranges.push([start, Math.min(end, now)]);
  }
  let months = 0;
  let through = -Infinity;
  for (const [start, end] of ranges.sort((a, b) => a[0] - b[0])) {
    months += Math.max(0, end - Math.max(start, through + 1) + 1);
    through = Math.max(through, end);
  }
  return { months: ranges.length || (experience.length && !incomplete) ? months : null, incomplete };
}

const hardGateStatus = { matched: 'ready', unverified: 'warning', gap: 'blocked' } as const;
const majorGate = /(?:所学)?专业\s*[:：]\s*([^\n，,；;。]+)|(?:^|[\n，,；;。:：])\s*(?:\d+[.)、]\s*)?([\p{Script=Han}][\p{Script=Han}、/（）()或与和及 ]{1,44}?)\s*专业(?!基础|知识|能力|技能|素养|精神|服务|水准|团队|技术|报告)(?=\s*(?:毕业|背景|出身|[，,；;。]|$))|\b(?:major|degree)\s+in\s+([a-z][a-z /,&-]{1,60})/giu;
const explicitFullTimeYears = /(?:至少|满|不低于)?\s*(\d{1,2}(?:\.\d+)?)\s*年(?:及?以上|起)?\s*(?:全职|正式|临床|教学|科研|审计|财务|法务|销售|工程|相关|工作)?(?:相关)?(?:工作)?(?:经历|经验)|\b(\d{1,2}(?:\.\d+)?)\+?\s*years?\s+(?:of\s+)?full[- ]time(?:\s+work)?\s+experience\b/gi;
const degreeMode = /全日制|统招/g;
const universityTier = /\b(?:985|211)\b/g;
const titleLadders = [
  ['主治医师', '副主任医师', '主任医师'], ['主管护师', '副主任护师', '主任护师'],
  ['中级会计职称', '高级会计师'], ['中级工程师', '高级工程师'],
];
const specialCredentials = /(?:副主任医师|主任医师|主治医师|主管护师|副主任护师|主任护师|执业助理医师|护士执业证(?:书)?|执业护士资格(?:证)?|执业药师(?:资格证)?|低压电工证|高压电工证|特种作业(?:操作)?证|叉车证|焊工证|一级建造师|二级建造师|注册建筑师|注册结构工程师|注册电气工程师|医师执业证(?:书)?|执业医师注册证(?:书)?|律师执业证(?:书)?|高级会计师|中级会计职称|高级工程师|中级工程师)/g;
const credentialAliases = [
  /执业医师资格|医师资格证|^执业医师$/,
  /医师执业证|执业医师注册证/,
  /住院医师规范化培训|规培证/,
  /注册会计师|\bCPA\b/i,
  /特许金融分析师|\bCFA\b/i,
  /法律职业资格|通过法考|^法考$|司法考试/,
  /护士执业证|执业护士资格/,
  /项目管理专业人士|\bPMP\b|project management professional/i,
  /\bCKA\b|certified kubernetes administrator/i,
  /\bCKAD\b|certified kubernetes application developer/i,
  /\bCKS\b|certified kubernetes security specialist/i,
];
const negativeCredential = /计划|准备(?:考|报考)|备考|尚未|未取得|未持有|未注册|未通过|没有|(?:^|[，,：:\s])无(?:证|执业)|在培|在考|在办理|过期|已失效|失效|吊销|注销|in[ -]progress|expired|revoked/i;

function credentialMatches(requirement: string, name: string, allowHigher = false): boolean {
  const req = requirement.trim().toLowerCase();
  const candidate = name.trim().toLowerCase();
  if (!req || !candidate) return false;
  if (req === '执业医师' && /医师执业证|执业医师注册证/.test(candidate)) return true;
  if (credentialAliases.some((aliases) => aliases.test(req) && aliases.test(candidate))) return true;
  if (allowHigher) for (const ladder of titleLadders) {
    const rank = ladder.indexOf(req);
    if (rank >= 0) return ladder.slice(rank).some((title) => credentialMatches(title, candidate));
  }
  if (/^[\w -]+$/.test(req)) {
    const escaped = req.replaceAll('-', '\\-');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(candidate);
  }
  const index = candidate.indexOf(req);
  return index >= 0 && !(req.startsWith('主任') && candidate[index - 1] === '副') &&
    !(req === '执业医师' && candidate.slice(index + req.length).startsWith('注册'));
}

function credentialState(entry: ExtensionBlockEntry): HardGateStatus {
  const { status, validUntil } = entry.fields;
  const expires = fieldText(validUntil);
  if (status === 'in-progress' || status === 'expired' || status === 'revoked') return 'blocked';
  if (status !== 'active') return 'warning';
  if (!expires) return 'ready';
  const current = exactMonth('至今')!;
  const normalized = normalizeDateToken(expires.replace(/T.*$/, ''));
  if (/^\d{4}$/.test(normalized)) return Number(normalized) < Math.floor((current - 1) / 12) ? 'blocked' : 'warning';
  const expiry = exactMonth(normalized);
  if (expiry === null) return 'warning';
  if (expiry < current) return 'blocked';
  const day = expires.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:$|T)/);
  if (day && expiry === current && Number(day[3]) < new Date().getDate()) return 'blocked';
  return 'ready';
}

const fullPartyMember = /^(?:政治面貌\s*[:：]\s*)?(?:中共正式党员|中共党员|中国共产党党员|正式党员|党员)(?:\s*[（(]正式[）)])?$/;
const partyRequirement = /(?:^\s*(?:中共)?(?:正式|预备)?党员(?=[。，、\s（(]|$)|(?:必须|须|应|要求|限|仅限|需|政治面貌\s*[:：])\s*(?:为|是|具备)?\s*(?:中共)?(?:正式|预备)?党员)/;

export function evaluateHardGateReadiness(doc: PolicyResumeDocument, policy: ResolvedPolicy): HardGateReadinessReport {
  const jd = policy.jd ?? doc.targetJd;
  const certEntries = (doc.extensionBlocks ?? []).filter(({ kind }) => kind === 'credentials').flatMap(({ entries }) => entries)
    .map((entry) => ({ name: fieldText(entry.fields.name), status: credentialState(entry) }));
  const legacyCertificates = doc.certifications;
  const heldLegacy = legacyCertificates.map((text) => stripNonHeldCredentialClauses(text, true)).filter(Boolean);
  const validCredentials = certEntries.filter(({ status }) => status === 'ready').map(({ name }) => name);
  // Use the JD parser's existing degree rank comparison with attained degree text only.
  const degreeOnly = doc.education.map((entry) => ({ ...entry, school: '', major: '',
    degree: /在读|未获|未取得|肄业|expected|candidate/i.test(entry.degree) ? '' : entry.degree }));
  const parsed = parseTieredJdRequirements(jd, undefined, { ...doc, education: degreeOnly, certifications: [...heldLegacy, ...validCredentials] });
  const checks: HardGateCheck[] = [];
  const coverage = fullTimeCoverage(doc.experience);
  const add = (kind: HardGateCheck['kind'], status: HardGateStatus, requirement: string, note: string) => checks.push({ kind, status, requirement, note });
  const yearRequirements = new Map<number, string>();
  const credentialRequirements = new Set<string>();
  const higherTitles = new Set<string>();
  const reviewedCredentials = new Set<string>();
  const suppliedMajors = doc.education.map(({ major }) => major.trim().replace(/专业$/, '').toLowerCase()).filter(Boolean);
  for (const gate of parsed.hardGates) {
    const requirement = gate.rawRequirement;
    if (gate.kind === 'degree') {
      const modifiers = requirement.match(degreeMode) ?? [];
      const tiers = [...new Set(parsed.mustHaveText.match(universityTier) ?? [])];
      let status = hardGateStatus[gate.resumeStatus];
      let note = gate.note;
      if (status === 'ready' && (modifiers.length || tiers.length)) {
        const qualifying = degreeOnly.filter(({ degree }, index) => {
          const { school, honors } = doc.education[index];
          return degree && modifiers.every((mode) => degree.includes(mode) && !degree.includes('非' + mode)) &&
            (!tiers.length || tiers.some((tier) => (school + ' ' + honors).includes(tier)));
        });
        const ranked = qualifying.length && parseTieredJdRequirements(requirement, undefined, { ...doc, education: qualifying })
          .hardGates.find(({ kind }) => kind === 'degree')?.resumeStatus === 'matched';
        if (!ranked) {
          status = 'warning';
          note = '学历层级符合，请按公告核验全日制、统招或 985/211 院校条件。';
        } else if (tiers.length) {
          note += ' 已从院校或荣誉字段核对公告列出的院校层级。';
        }
      }
      add('degree', status, requirement, note);
    } else if (gate.kind === 'years') {
      const minimum = Number(requirement.match(/\d+/)?.[0]);
      if (minimum > 0) yearRequirements.set(minimum * 12, requirement);
    } else if (gate.subKind === 'certification') {
      credentialRequirements.add(requirement);
    } else {
      add('language', hardGateStatus[gate.resumeStatus], requirement, gate.note);
    }
  }

  for (const line of parsed.mustHaveText.split('\n')) {
    for (const [phrase, cn, en] of line.matchAll(explicitFullTimeYears)) {
      yearRequirements.set(Math.ceil(Number(cn || en) * 12), phrase.trim());
    }
    for (const [, label] of line.matchAll(/(?:须|需|必须)(?:持有|取得|具备)\s*《([^》]+)》/g)) {
      if (/证|资格|职称|认证/.test(label)) credentialRequirements.add(label);
    }
    const match = line.matchAll(majorGate);
    for (const [phrase, labeled, chinese, englishMajor] of match) {
      const raw = labeled || chinese || englishMajor;
      const primary = raw.replace(/^(?:(?:博士|硕士|研究生|本科|大专)(?:及以上)?(?:学历)?\s*)/, '')
        .replace(/^(?:熟悉|掌握|具备|具有|须为|必须为|要求|限)\s*/, '').split(/(?:\s+or\s+|[、/,或])/i);
      const choices = [...primary, ...primary.flatMap((item) => item.split(/(?:\s+and\s+|[与和]|及(?!其))/i))]
        .map((item) => item.trim().replace(/(?:等(?:相关)?|相关)?专业$|(?:等(?:相关)?|相关)$/, '').trim().toLowerCase()).filter(Boolean);
      if (!choices.length || choices.every((choice) => /^(?:相关|对应|所学|匹配|本)$/.test(choice))) continue;
      const matched = choices.some((choice) => suppliedMajors.some((major) => major === choice ||
        [major, choice].some((value) => /[（(]/.test(value)) &&
        (major.split(/[（(]/, 1)[0].trim() === choice || choice.split(/[（(]/, 1)[0].trim() === major)));
      const ambiguous = /相关|related|equivalent|等/.test(phrase);
      add('major', matched ? 'ready' : suppliedMajors.length && !ambiguous ? 'blocked' : 'warning', phrase.trim(), matched ? '教育经历包含公告列出的专业。' : '请按公告认可的专业名称或专业目录核对。');
    }
    for (const { 0: title, index } of line.matchAll(specialCredentials)) {
      if (/^(?:职称)?\s*(?:及)?以上/.test(line.slice(index + title.length))) higherTitles.add(title);
      for (const req of credentialRequirements) if (title.includes(req)) credentialRequirements.delete(req);
      credentialRequirements.add(title);
    }
  }
  for (const [requiredMonths, requirement] of yearRequirements) {
    const { months, incomplete } = coverage;
    const status = months === null ? 'warning' : months >= requiredMonths ? 'ready' : incomplete ? 'warning' : 'blocked';
    add('years', status, requirement, months === null ? '请补齐全职起止月份。' : `已核对 ${months} 个月全职经历，实习、兼职、自由职业及重叠月份未重复计入。${incomplete ? ' 仍有未核实的全职日期。' : ''}`);
  }
  for (const requirement of credentialRequirements) {
    const allowHigher = higherTitles.has(requirement);
    const matched = certEntries.filter(({ name }) => credentialMatches(requirement, name, allowHigher));
    for (const { name } of matched) reviewedCredentials.add(name);
    const structured = matched.map(({ status }) => status);
    const explicitlyHeld = heldLegacy.some((text) => !negativeCredential.test(text) && /^(?:已(?:取得|获得|持有|通过)|持有|取得|获得)\s*[:：]?/.test(text) && credentialMatches(requirement, text, allowHigher));
    const explicitlyNotHeld = legacyCertificates.some((text) => credentialMatches(requirement, text) && (negativeCredential.test(text) || !stripNonHeldCredentialClauses(text, true)));
    const onlyResidency = /执业医师|医师(?:资格证|执业证)/.test(requirement) && [...certEntries.map(({ name }) => name), ...legacyCertificates].some((text) => /规培证|住院医师规范化培训/.test(text));
    const status = structured.includes('ready') ? 'ready' : structured.includes('blocked') ? 'blocked' : structured.length ? 'warning' : explicitlyNotHeld ? 'blocked' : explicitlyHeld ? 'ready' : onlyResidency ? 'blocked' : 'warning';
    add('credential', status, requirement, status === 'ready' ? '简历提供已取得且无失效标记的匹配证照。' : onlyResidency && !structured.length ? '规培合格证不能替代执业资格。' : status === 'blocked' ? '现有记录未持有、在办、过期或已撤销。' : structured.includes('warning') ? '匹配证书的取得状态或有效期待核实，未计入已取得证照。' : '请核验正式证照名称、取得状态和有效期。');
  }
  for (const { name, status } of certEntries) {
    if (!name || status !== 'warning' || reviewedCredentials.has(name)) continue;
    reviewedCredentials.add(name);
    add('credential', 'warning', name, '证书取得状态或有效期待核实，未计入已取得证照。');
  }

  if (policy.track.id === 'cn-institutional') {
    const requiredParty = parsed.mustHaveText.split(/\n|[；;]/).map((line) =>
      line.replace(/^\s*(?:(?:\d+|[一二三四五六七八九十]+)[.．、)]|[（(]\d+[)）]|[-*•])\s*/, ''))
      .find((line) => partyRequirement.test(line) && !/党员不限|不限(?:政治面貌|党员)|党员非必需|无需(?:为)?(?:中共)?党员|党员优先/.test(line));
    if (requiredParty) {
      const dossier = (doc.extensionBlocks ?? []).filter(({ kind }) => kind === 'channel-dossier').flatMap(({ entries }) => entries.map(({ fields }) => fieldText(fields.politicalStatus))).filter(Boolean);
      const prose = [doc.basics.headline, doc.basics.summary, ...(doc.customSections ?? []).flatMap(({ title, items }) => /政治面貌/.test(title) ? items : items.filter((item) => /政治面貌/.test(item)))];
      const statuses = dossier.length ? dossier : prose.flatMap((text) => text.split(/[\n，,；;。]/)).filter((text) => /^(?:政治面貌\s*[:：]\s*)?(?:(?:中共)?(?:预备)?党员|中共正式党员|中国共产党党员|群众|团员|共青团员|非党员)$/.test(text.trim()));
      const allowProbationary = /(?:含|或|及|、)\s*(?:中共)?预备党员/.test(requiredParty) || /预备党员/.test(requiredParty) && !/中共党员|正式党员/.test(requiredParty);
      const matching = statuses.filter((value) => fullPartyMember.test(value) || (allowProbationary && /^(?:政治面貌\s*[:：]\s*)?(?:中共)?预备党员$/.test(value)));
      add('political-status', matching.length && matching.length === statuses.length ? 'ready' : matching.length || !statuses.length ? 'warning' : 'blocked', '公告要求党员身份', '仅在体制轨核验公告明确要求的政治面貌。');
    }
  }

  if (policy.track.checkEducation) {
    const complete = doc.education.length > 0 && doc.education.every((item) => item.school.trim() && item.degree.trim() && item.major.trim() && item.startDate.trim() && item.endDate.trim());
    add('education', complete ? 'ready' : 'warning', '教育经历四要素', complete ? '已填写院校、学历/学位、专业和起止时间。' : '请补齐院校、学历/学位、专业和起止时间。');
  }
  if (policy.track.checkInternshipSeparation && doc.experience.length) {
    const unsplit = doc.experience.some((entry) => !entry.employmentType || (entry.employmentType !== 'internship' && internshipRole.test(entry.role)) || (entry.employmentType === 'internship' && internshipTransition.test(entry.role)));
    add('internship', unsplit ? 'warning' : 'ready', '实习与全职分列', unsplit ? '请按用工性质拆分经历，不把实习计入全职年限。' : '已按用工性质区分实习与全职。');
  }
  if (policy.track.enforceEeo) {
    const localized = doc.enTranslation ? resolveLocalizedResumeView({ ...doc, locale: 'en-US' }) : doc;
    const publicSource = sanitizeResumeForVisibility(localized, { purpose: 'a4-pdf', track: policy.track.id });
    const publicText = [publicSource.targetRole, ...Object.values(publicSource.basics).filter((value): value is string => typeof value === 'string'),
      ...publicSource.experience.flatMap(({ company, role, department, location, bullets }) => [company, role, department, location, ...bullets.map(({ text }) => text)]),
      ...publicSource.projects.flatMap(({ name, role, summary, bullets }) => [name, role, summary, ...bullets.map(({ text }) => text)]),
      ...publicSource.education.flatMap(({ school, degree, major, location, honors }) => [school, degree, major, location, honors]),
      ...publicSource.skills.flatMap(({ category, items }) => [category, ...items]),
      ...(publicSource.customSections ?? []).flatMap(({ title, items }) => [title, ...items]), ...publicSource.certifications];
    const sensitiveBlock = (doc.extensionBlocks ?? []).some((block) => block.kind !== 'channel-dossier' && (!block.visibility || block.visibility === 'shareable') &&
      !doc.layout.sectionSlots?.some(({ ref, visible }) => !visible && ref === 'block:' + block.id) &&
      block.entries.some(({ fields, visibility }) => (!visibility || visibility === 'shareable') && Object.entries(fields).some(([key, value]) =>
        (eeoKey.test(key) && !!value) || (Array.isArray(value) ? value : [fieldText(value)]).some((text) => withoutSensitiveClauses(text, true, false) !== text))));
    const personalSummary = publicSource.layout.sectionSlots?.some(({ ref, visible }) => ref === 'core:summary' && !visible) ? '' : localized.basics.summary;
    const personalText = [personalSummary, publicSource.basics.headline, ...publicSource.customSections
      .filter(({ title }) => personalSection.test(title.trim())).flatMap(({ items }) => items)];
    const hasSensitive = sensitiveBlock || publicText.some((text) => withoutSensitiveClauses(text, true, false) !== text) ||
      personalText.some((text) => withoutSensitiveClauses(text, true, true) !== text);
    const hasPhoto = doc.basics.hasAvatar && doc.layout.showAvatar !== false;
    add('eeo', hasPhoto || hasSensitive ? 'blocked' : 'ready', '海外英文投递 EEO', hasPhoto || hasSensitive ? '移除母版中已显示的照片及年龄、婚育、政治面貌等敏感信息，再核对英文投影。' : '投递文本未检出常见 EEO 敏感项。');
  }
  if (policy.track.checkRepresentativeWorks) {
    const works = buildResumeView(doc, policy, 'channel-draft').extensionBlocks.some(({ kind, entries }) => kind === 'publications' && entries.some(({ fields }) => fieldText(fields.title) && /^(?:accepted|published|patent-granted|grant-awarded)$/.test(fieldText(fields.status))));
    add('representative-works', works ? 'ready' : 'warning', '代表性成果与取得状态', works ? '已提供带状态的代表作。' : '请补充已录用、已发表、已授权或获批的代表作；在审稿件单列。');
  }
  const status = checks.some((check) => check.status === 'blocked') ? 'blocked' : checks.some((check) => check.status === 'warning') ? 'warning' : 'ready';
  return { status, checks, effectiveFullTimeMonths: coverage.months };
}

function boundedText(limit: number, sentences: readonly string[]): string {
  let result = '';
  for (const sentence of sentences) {
    const text = sentence.trim();
    if (!text) continue;
    const complete = /[。！？.!?]$/.test(text) ? text : `${text}。`;
    if (result.length + complete.length <= limit) result += complete;
  }
  return result;
}

export function buildChannelDraftCard(
  doc: PolicyResumeDocument,
  policy: ResolvedPolicy,
  options?: Pick<ResumeVisibilityOptions, 'allowOptInIds'>,
): ChannelDraftCard {
  const view = buildResumeView(doc, policy, 'channel-draft', options);
  const fields: Record<string, string> = {};
  const put = (key: string, value?: string) => { if (value?.trim()) fields[key] = value.trim(); };
  const hints = [...policy.track.hints];
  if (!policy.packLoaded && policy.domainFamily !== 'general') {
    hints.push(policy.track.enforceEeo ? 'Using the general industry template until the domain pack loads.' : '当前使用通用行业模板（领域包加载后将切换专属表达）');
  }
  for (const block of view.extensionBlocks) {
    if (block.kind !== 'channel-dossier') continue;
    for (const { fields: dossier } of block.entries) for (const key of policy.track.draftDossierFields) {
      const candidate = fieldText(dossier[key]);
      if (!fields[key] && candidate) fields[key] = candidate;
      else if (candidate && fields[key] !== candidate) {
        const hint = `Multiple values for ${key}. Verify before submitting.`;
        const notice = policy.track.enforceEeo ? hint : `报名资料中的 ${key} 有多个值，投递前请核对。`;
        if (!hints.includes(notice)) hints.push(notice);
      }
    }
  }
  const credentials = view.extensionBlocks.filter(({ kind }) => kind === 'credentials').flatMap(({ entries }) => entries);
  const active = credentials.filter((entry) => credentialState(entry) === 'ready').map(({ fields: cert }) => fieldText(cert.name)).filter(Boolean);
  const tags = [...new Set([...active, ...view.evidenceRecords.filter(({ state }) => state === 'user-confirmed' || state === 'document-checked').map(({ label }) => label)])].slice(0, 6);
  const card = { track: policy.track.id, locale: policy.track.enforceEeo ? 'en-US' as const : 'zh-CN' as const, fields, tags, hints };
  const edu = view.education.filter(({ degree, major, school }) => degree || major || school).map(({ degree, major, school }) => [school, degree, major].filter(Boolean).join(' / '));
  put('fullName', view.basics.fullName);
  put('targetRole', view.targetRole || view.basics.headline);
  put('education', edu.join(' | '));
  const job = fields.targetRole;
  const brief = [view.basics.summary, ...(view.experience.find(({ bullets }) => bullets.length)?.bullets.map(({ text }) => text) ?? [])];
  const years = fullTimeCoverage(view.experience);
  if (years.months !== null && !years.incomplete) {
    put('fullTimeExperience', policy.track.enforceEeo ? `${years.months} months full-time` : `${years.months} 个月全职经历`);
  } else if (view.basics.yearsOfExperience) {
    put('statedExperience', view.basics.yearsOfExperience);
  }

  switch (policy.track.id) {
    case 'cn-platform-card': {
      const intro = [policy.pack.greeting.intro, job ? '希望应聘「' + job + '」' : ''];
      const label = policy.pack.greeting.evidenceLabel + '：';
      const bullets = view.experience.flatMap(({ bullets }) => bullets.map(({ text }) => text));
      const evidence = [...bullets.filter((text) => /\d/.test(text)), ...brief.filter((text) => /\d/.test(text)), ...active, ...tags, ...brief]
        .find((text) => text.trim() && text.length <= 78 && boundedText(120, [...intro, label + text]).includes(label));
      const greeting = boundedText(120, [...intro, evidence ? label + evidence : '', '方便时期待沟通']);
      return { ...card, title: 'BOSS 直聘 / 猎聘在线简历字段卡', greeting };
    }
    case 'cn-institutional': {
      put('degree', [...new Set(view.education.map(({ degree }) => degree).filter(Boolean))].join(' / '));
      put('major', [...new Set(view.education.map(({ major }) => major).filter(Boolean))].join(' / '));
      const titles: string[] = [];
      const licenses: string[] = [];
      for (const entry of credentials) {
        const { name, category, status } = entry.fields;
        const label = fieldText(name);
        if (!label) continue;
        const state = credentialState(entry);
        const description = state === 'ready' ? label : `${label}（${fieldText(status) || '状态待核验'}，请核验）`;
        (fieldText(category).includes('职称') ? titles : licenses).push(description);
      }
      put('professionalTitles', titles.join(' / '));
      put('practiceQualifications', licenses.join(' / '));
      const timeline = [...view.education.map(({ school, startDate, endDate }) => ({ label: school, startDate, endDate })),
        ...view.experience.map(({ company, role, startDate, endDate }) => ({ label: [company, role].filter(Boolean).join(' / '), startDate, endDate }))]
        .filter(({ label, startDate, endDate }) => label || startDate || endDate)
        .sort((a, b) => (exactMonth(a.startDate) ?? Infinity) - (exactMonth(b.startDate) ?? Infinity));
      let through = -Infinity;
      let gap = false;
      let incomplete = false;
      for (const { startDate, endDate } of timeline) {
        const start = exactMonth(startDate);
        const end = exactMonth(endDate);
        if (start === null || end === null || end < start) { incomplete = true; continue; }
        if (Number.isFinite(through) && start > through + 1) gap = true;
        through = Math.max(through, end);
      }
      hints.push(!timeline.length || incomplete ? '请补齐学习与工作经历的起止年月，核对时间轴。' : gap ? '学习与工作时间轴有空档，请按公告核对并据实补充。' : '请核对学习与工作时间轴的连贯性，并确认并行经历的实际情况。');
      const anonymous = buildResumeView(doc, policy, 'byok');
      const anonymizedJob = anonymous.targetRole ? `拟申请「${anonymous.targetRole}」` : '';
      const summary = boundedText(300, ['您好，谨提交报名材料。', anonymizedJob, anonymous.basics.summary, ...anonymous.experience.flatMap(({ bullets }) => bullets.map(({ text }) => text)).slice(0, 3)]);
      return { ...card, title: '体制 / 国央企 / 医院报名表草稿', summary, timeline };
    }
    case 'international-en': {
      put('email', view.basics.email);
      put('location', view.basics.location);
      put('summary', view.basics.summary);
      if (!fields.targetRole || !fields.fullName) hints.push('Add missing English application fields in the resume or its English translation.');
      return { ...card, title: 'English application draft' };
    }
    case 'academic-clinical-cv': {
      const statedDirection = view.basics.summary.match(/(?:研究方向|研究领域)\s*[:：]\s*([^\n；。]+)/)?.[1];
      put('researchDirection', statedDirection || view.basics.headline);
      put('researchProjects', view.projects.filter(({ projectType }) => projectType === 'academic').map(({ name }) => name).filter(Boolean).join(' / '));
      const representativeWorks = view.extensionBlocks.filter(({ kind }) => kind === 'publications').flatMap(({ entries }) => entries.flatMap(({ fields: record }) => {
        const title = fieldText(record.title);
        return title ? [{ title, venue: fieldText(record.venue) || undefined, year: fieldText(record.year) || undefined,
          status: fieldText(record.status) || undefined, authorRole: fieldText(record.authorRole) || undefined, link: fieldText(record.link) || undefined }] : [];
      }));
      return { ...card, title: '学术 / 临床 CV 投递摘要', representativeWorks };
    }
    case 'cn-ats-resume': {
      put('email', view.basics.email);
      return { ...card, title: '企业附件投递摘要', summary: boundedText(300, brief) };
    }
  }
}
