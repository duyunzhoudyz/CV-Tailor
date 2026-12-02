import { normalizeDateToken, parseDateToMonthIndex, type ResumeDocument } from '../../core/resumeSchema';
import { anonymizePublicSectorPitchText } from '../interviewPrepEngine';
import { parseTieredJdRequirements, stripNonHeldCredentialClauses } from '../jdGapAnalyzer';
import { resolveLocalizedResumeView } from '../localizedView';
import type { ChannelDraftCard, DossierField, ExtensionBlock, ExtensionBlockEntry, HardGateCheck, HardGateReadinessReport, HardGateStatus, InstitutionalPdfField, PolicyResumeDocument, ResolvedPolicy, ResumeProjectedView, ResumeViewPurpose, SectionPriority, SectionSlot } from './types';

const coreSections = ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'] as const;
const eeoKey = /^(?:birth(?:date|day|year|month|place)?|dateofbirth|dob|age|gender|sex|sexualorientation|pronouns|race|ethnic(?:ity|origin)?|religion|nationality|citizenship|marital(?:status)?|familystatus|pregnan(?:t|cy)|children|political(?:status|affiliation)?|nativeplace|disability|photo\w*|avatar\w*|headshot)$/i;
const eeoText = /(?:年龄|性别|出生(?:日期|年月|于)?|生日|民族|籍贯|国籍|宗教信仰|政治面貌|婚(?:姻状况|育|否)|(?:已|未)婚|(?:已|未)育|中共(?:预备)?党员|共青团员|\d{1,3}\s*岁|\b(?:male|female|married|unmarried|divorced|pregnant|date\s+of\s+birth|born\s+(?:on|in)|\d{1,3}[ -]year[s -]+old)\b|\b(?:age|gender|sex|citizenship|nationality|race|religion|ethnicity|native place|marital status|political (?:status|affiliation)|photo|headshot|dob|disability)\s*[:：])/i;
const domesticSensitive = /(?:政治面貌|中共(?:预备)?党员|共青团员|籍贯|出生(?:年月|日期)|民族\s*[:：]|性别\s*[:：]|婚育|婚姻状况|(?:已|未)婚|(?:已|未)育|身份证号|期望(?:薪资|工资|年薪|月薪)|当前(?:薪资|工资)|现薪|证(?:照|书|件)编号|执业(?:证)?编号|\b(?:expected|current|desired)\s+(?:annual\s+)?(?:salary|compensation)\b|\b(?:licen[cs]e|certificate)\s*(?:no\.?|number|#)|\blicenseNo\b)/i;
const privateKey = /^(?:expectedSalary|currentSalary|desiredSalary|earliestStartDate|idNumber|licenseNo|certificateNumber|workAuthorization|linkedinUrl)$/i;
const dossierIdentifiers: readonly DossierField[] = ['politicalStatus', 'nativePlace', 'ethnicity', 'maritalStatus', 'expectedSalary', 'currentSalary'];
const publicationFields = ['title', 'venue', 'year', 'status', 'authorRole', 'link', 'note'];
const credentialFields = ['name', 'category', 'issuer', 'jurisdiction', 'status', 'issueDate', 'validUntil'];
const publicExam = /公考|国考|省考|选调|公务员|匿名面试|匿名材料/;
const localOnly: Partial<Record<ResumeViewPurpose, true>> = { editor: true, audit: true };
const han = /\p{Script=Han}/u;

function fieldText(value: ExtensionBlockEntry['fields'][string]): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function legacyDoc(doc: PolicyResumeDocument): ResumeDocument {
  const targetProfile = { ...doc.targetProfile, preferredPageLimit: doc.targetProfile.preferredPageLimit === 'unlimited-cv' ? 'auto' as const : doc.targetProfile.preferredPageLimit };
  return { ...doc, targetProfile };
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

export function buildResumeView(doc: PolicyResumeDocument, policy: ResolvedPolicy, purpose: ResumeViewPurpose): ResumeProjectedView {
  const local = localOnly[purpose] === true;
  const english = policy.track.enforceEeo;
  const source = english && !local && doc.enTranslation
    ? resolveLocalizedResumeView({ ...legacyDoc(doc), locale: 'en-US' }) : doc;
  const anonymous = policy.track.anonymousPublicExam && (purpose === 'byok' || (purpose === 'a4-pdf' && publicExam.test(`${doc.targetRole}\n${policy.jd ?? doc.targetJd}`)));
  const anonymousDoc = anonymous ? legacyDoc(doc) : undefined;
  const authorizedFields: readonly (DossierField | InstitutionalPdfField)[] = purpose === 'channel-draft' ? policy.track.draftDossierFields
    : purpose === 'a4-pdf' && policy.track.id === 'cn-institutional' && !anonymous ? policy.institutionalPdfFields : [];
  const hiddenTokens = new Set<string>();
  if (!local || english) for (const { kind, entries } of doc.extensionBlocks ?? []) {
    for (const { fields } of entries) {
      if (kind === 'credentials') {
        const licenseNo = fieldText(fields.licenseNo);
        if (licenseNo) hiddenTokens.add(licenseNo);
      } else if (kind === 'channel-dossier') {
        for (const key of dossierIdentifiers) {
          const value = fieldText(fields[key]);
          if (value.length >= 2) hiddenTokens.add(value);
        }
      }
    }
  }
  if (anonymous) {
    for (const value of [doc.basics.email, doc.basics.phone, doc.basics.github, doc.basics.website, ...doc.experience.map(({ company }) => company)]) {
      if (value.trim().length >= 2) hiddenTokens.add(value.trim());
    }
  }
  function sensitiveText(value: string): boolean {
    if (domesticSensitive.test(value) || (english && eeoText.test(value))) return true;
    for (const token of hiddenTokens) if (value.includes(token)) return true;
    return false;
  }
  function clean(value: string): string {
    if (local && !english) return value;
    const trimmed = value.trim();
    if (english && purpose === 'channel-draft' && han.test(trimmed)) return '';
    if (sensitiveText(trimmed)) return '';
    return anonymousDoc && trimmed ? anonymizePublicSectorPitchText(trimmed, anonymousDoc) : trimmed;
  }
  function cleanFields(fields: ExtensionBlockEntry['fields'], allow?: readonly string[]): ExtensionBlockEntry['fields'] {
    const filtered: ExtensionBlockEntry['fields'] = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || (allow && !allow.includes(key)) || privateKey.test(key) || eeoKey.test(key) || sensitiveText(key) || key === '__proto__') continue;
      const sanitized = Array.isArray(value) ? value.map(clean).filter(Boolean) : typeof value === 'string' ? clean(value) : value;
      if (typeof sanitized === 'number' && sensitiveText(String(sanitized))) continue;
      if (sanitized !== '' && (!Array.isArray(sanitized) || sanitized.length)) filtered[key] = sanitized;
    }
    return filtered;
  }

  const blocks: ExtensionBlock[] = [];
  for (const block of doc.extensionBlocks ?? []) {
    if (local && !english) {
      blocks.push(block);
      continue;
    }
    if (block.kind === 'channel-dossier' && !authorizedFields.length) continue;
    if (block.kind !== 'channel-dossier' && !local && block.visibility && block.visibility !== 'shareable') continue;
    const entries: ExtensionBlockEntry[] = [];
    for (const entry of block.entries) {
      if (block.kind !== 'channel-dossier' && !local && entry.visibility && entry.visibility !== 'shareable') continue;
      let fields: ExtensionBlockEntry['fields'];
      if (block.kind === 'channel-dossier') {
        fields = {};
        for (const key of authorizedFields) {
          if (key === 'licenseNo' || (english && eeoKey.test(key))) continue;
          const value = fieldText(entry.fields[key]);
          if (value && (!english || (!han.test(value) && !sensitiveText(value)))) fields[key] = value;
        }
      } else {
        fields = cleanFields(entry.fields, block.kind === 'credentials' ? credentialFields : block.kind === 'publications' ? publicationFields : undefined);
        if (block.kind === 'credentials' && authorizedFields.includes('licenseNo')) {
          const licenseNo = fieldText(entry.fields.licenseNo);
          if (licenseNo) fields.licenseNo = licenseNo;
        }
      }
      if (Object.keys(fields).length) entries.push({ id: entry.id, fields });
    }
    if (entries.length) blocks.push({ id: block.id, kind: block.kind, kindVersion: block.kindVersion, title: clean(block.title), entries });
  }

  const hasAvatar = !english && !anonymous && !!source.basics.hasAvatar;
  const basics: ResumeProjectedView['basics'] = {
    fullName: anonymous ? '' : clean(source.basics.fullName), headline: clean(source.basics.headline),
    email: clean(source.basics.email), phone: clean(source.basics.phone), location: clean(source.basics.location),
    website: clean(source.basics.website), github: clean(source.basics.github), yearsOfExperience: clean(source.basics.yearsOfExperience),
    summary: clean(source.basics.summary), hasAvatar,
  };
  const view: ResumeProjectedView = {
    purpose, track: policy.track.id, locale: english ? 'en-US' : doc.locale,
    targetRole: clean(doc.targetRole) || (english ? basics.headline : ''), basics, sectionSlots: [], extensionBlocks: blocks,
    showAvatar: hasAvatar && policy.showAvatar && doc.layout.showAvatar !== false,
    paper: policy.paper,
    evidenceRecords: (doc.evidenceRecords ?? []).flatMap((record) => {
      if (local && !english) return [record];
      if (record.visibility !== 'shareable') return [];
      const label = clean(record.label);
      if (!label) return [];
      const value = Object.fromEntries(Object.entries(cleanFields(record.value)).filter((entry): entry is [string, string | number | boolean] => !Array.isArray(entry[1]) && entry[1] !== undefined));
      return [{ id: record.id, kind: record.kind, label, value, state: record.state, visibility: record.visibility }];
    }),
    experience: source.experience.map(({ id, company, role, department, location, employmentType, startDate, endDate, techStack, bullets }) => ({
      id, company: clean(company), role: clean(role), department: clean(department), location: clean(location), employmentType,
      startDate: clean(startDate), endDate: clean(endDate), techStack: techStack.map(clean).filter(Boolean),
      bullets: bullets.flatMap(({ id, text, methodologyTag }) => {
        const safe = clean(text);
        return safe ? [{ id, text: safe, methodologyTag }] : [];
      }),
    })),
    projects: source.projects.map(({ id, name, role, projectType, link, startDate, endDate, summary, techStack, bullets }) => ({
      id, name: clean(name), role: clean(role), projectType, link: clean(link), startDate: clean(startDate), endDate: clean(endDate),
      summary: clean(summary), techStack: techStack.map(clean).filter(Boolean),
      bullets: bullets.flatMap(({ id, text, methodologyTag }) => {
        const safe = clean(text);
        return safe ? [{ id, text: safe, methodologyTag }] : [];
      }),
    })),
    skills: source.skills.map(({ id, category, items }) => ({ id, category: clean(category), items: items.map(clean).filter(Boolean) })),
    education: source.education.map(({ id, school, degree, major, location, startDate, endDate, gpa, honors }) => ({
      id, school: anonymous ? '' : clean(school), degree: clean(degree), major: clean(major), location: clean(location),
      startDate: clean(startDate), endDate: clean(endDate), gpa: clean(gpa), honors: clean(honors),
    })),
    certifications: source.certifications.map(clean).filter(Boolean),
    customSections: (source.customSections ?? []).flatMap(({ id, title, items }) => {
      const safeTitle = clean(title);
      return (title.trim() && !safeTitle) ? [] : [{ id, title: safeTitle, items: items.map(clean).filter(Boolean) }];
    }),
  };
  view.sectionSlots = orderSectionSlots(doc, policy, view, local);
  if (!local) {
    const visible = new Set(view.sectionSlots.map(({ ref }) => ref));
    for (const key of coreSections) {
      if (!visible.has(`core:${key}`)) {
        if (key === 'summary') basics.summary = '';
        else view[key] = [];
      }
    }
    view.customSections = view.customSections.filter(({ id }) => visible.has(`custom:${id}`));
    view.extensionBlocks = view.extensionBlocks.filter(({ id }) => visible.has(`block:${id}`));
  }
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
const majorGate = /(?:所学)?专业\s*[:：]\s*([^\n，,；;。]+)|([\p{Script=Han}][\p{Script=Han}、/或与和及 ]{1,44}?)\s*(?:等(?:相关)?|或相关)?专业|\b(?:major|degree)\s+in\s+([a-z][a-z /,&-]{1,60})/giu;
const explicitFullTimeYears = /(?:至少|满|不低于)?\s*(\d{1,2}(?:\.\d+)?)\s*年(?:及?以上|起)?\s*(?:全职|正式)(?:相关)?(?:工作)?(?:经历|经验)|\b(\d{1,2}(?:\.\d+)?)\+?\s*years?\s+(?:of\s+)?full[- ]time(?:\s+work)?\s+experience\b/gi;
const degreeMode = /全日制|统招|985|211/;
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

function credentialMatches(requirement: string, name: string): boolean {
  const req = requirement.trim().toLowerCase();
  const candidate = name.trim().toLowerCase();
  if (!req || !candidate) return false;
  if (req === '执业医师' && /医师执业证|执业医师注册证/.test(candidate)) return true;
  if (credentialAliases.some((aliases) => aliases.test(req) && aliases.test(candidate))) return true;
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
  const certEntries = (doc.extensionBlocks ?? []).filter(({ kind }) => kind === 'credentials').flatMap(({ entries }) => entries);
  const legacyCertificates = doc.certifications;
  const heldLegacy = legacyCertificates.map((text) => stripNonHeldCredentialClauses(text, true)).filter(Boolean);
  const validCredentials = certEntries.filter((entry) => credentialState(entry) === 'ready').map(({ fields }) => fieldText(fields.name));
  const education = doc.education.map((entry) => ({ ...entry, school: '', major: '', degree: /在读|未获|未取得|肄业|expected|candidate/i.test(entry.degree) ? '' : entry.degree }));
  const parsed = parseTieredJdRequirements(jd, undefined, { ...legacyDoc(doc), education, certifications: [...heldLegacy, ...validCredentials] });
  const checks: HardGateCheck[] = [];
  const coverage = fullTimeCoverage(doc.experience);
  const add = (kind: HardGateCheck['kind'], status: HardGateStatus, requirement: string, note: string) => checks.push({ kind, status, requirement, note });
  const yearRequirements = new Map<number, string>();
  const credentialRequirements = new Set<string>();
  for (const gate of parsed.hardGates) {
    const requirement = gate.rawRequirement;
    if (gate.kind === 'degree') {
      const modifiers = requirement.match(/全日制|统招|985|211/g) ?? [];
      const verified = education.some(({ degree }) => modifiers.every((modifier) => degree.includes(modifier)) && degree.includes(requirement.replace(/(?:全日制|统招|985|211|[\s/、])+/g, '').replace(/(?:及)?以上(?:学历)?$/, '')));
      const qualified = degreeMode.test(requirement) && !verified;
      add('degree', qualified && gate.resumeStatus === 'matched' ? 'warning' : hardGateStatus[gate.resumeStatus], requirement, qualified ? '请按公告核验全日制、统招或院校条件。' : gate.note);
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
      const choices = raw.split(/(?:\s+or\s+|\s+and\s+|[、/,或])/i).map((item) => item.replace(/^.*?(?:以上学历|学历|须为|必须为|要求|限|具有)\s*/, '').replace(/(?:等(?:相关)?|或相关|相关)?专业$/, '').trim().toLowerCase()).filter(Boolean);
      if (!choices.length || choices.every((choice) => /^(?:相关|对应|所学|匹配|本)$/.test(choice))) continue;
      const supplied = doc.education.map(({ major }) => major.trim().replace(/专业$/, '').toLowerCase()).filter(Boolean);
      const matched = choices.some((choice) => supplied.includes(choice));
      const ambiguous = /相关|related|equivalent|等/.test(phrase);
      add('major', matched ? 'ready' : supplied.length && !ambiguous ? 'blocked' : 'warning', phrase, matched ? '教育经历包含公告列出的专业。' : '请按公告认可的专业名称或专业目录核对。');
    }
    for (const { 0: title } of line.matchAll(specialCredentials)) {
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
    const structured = certEntries.filter(({ fields }) => credentialMatches(requirement, fieldText(fields.name))).map(credentialState);
    const explicitlyHeld = heldLegacy.some((text) => !negativeCredential.test(text) && /^(?:已(?:取得|获得|持有|通过)|持有|取得|获得)\s*[:：]?/.test(text) && credentialMatches(requirement, text));
    const explicitlyNotHeld = legacyCertificates.some((text) => credentialMatches(requirement, text) && (negativeCredential.test(text) || !stripNonHeldCredentialClauses(text, true)));
    const onlyResidency = /执业医师|医师(?:资格证|执业证)/.test(requirement) && [...certEntries.map(({ fields }) => fieldText(fields.name)), ...legacyCertificates].some((text) => /规培证|住院医师规范化培训/.test(text));
    const status = structured.includes('ready') ? 'ready' : structured.includes('blocked') ? 'blocked' : structured.length ? 'warning' : explicitlyNotHeld ? 'blocked' : explicitlyHeld ? 'ready' : onlyResidency ? 'blocked' : 'warning';
    add('credential', status, requirement, status === 'ready' ? '简历提供已取得且无失效标记的匹配证照。' : onlyResidency && !structured.length ? '规培合格证不能替代执业资格。' : status === 'blocked' ? '现有记录未持有、在办、过期或已撤销。' : '请核验正式证照名称、取得状态和有效期。');
  }

  if (policy.track.id === 'cn-institutional') {
    const requiredParty = parsed.mustHaveText.split(/\n|[；;]/).find((line) => partyRequirement.test(line) && !/党员不限|不限(?:政治面貌|党员)|党员非必需|无需(?:为)?(?:中共)?党员|党员优先/.test(line));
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
    const publicSource = doc.enTranslation ? resolveLocalizedResumeView({ ...legacyDoc(doc), locale: 'en-US' }) : doc;
    const publicText = [publicSource.targetRole, ...Object.values(publicSource.basics).filter((value): value is string => typeof value === 'string'),
      ...publicSource.experience.flatMap(({ company, role, department, location, bullets }) => [company, role, department, location, ...bullets.map(({ text }) => text)]),
      ...publicSource.projects.flatMap(({ name, role, summary, bullets }) => [name, role, summary, ...bullets.map(({ text }) => text)]),
      ...publicSource.education.flatMap(({ school, degree, major, location, honors }) => [school, degree, major, location, honors]),
      ...publicSource.skills.flatMap(({ category, items }) => [category, ...items]),
      ...(publicSource.customSections ?? []).flatMap(({ title, items }) => [title, ...items]), ...publicSource.certifications];
    const sensitiveBlock = (doc.extensionBlocks ?? []).some((block) => block.kind !== 'channel-dossier' && (!block.visibility || block.visibility === 'shareable') &&
      block.entries.some(({ fields, visibility }) => (!visibility || visibility === 'shareable') && Object.entries(fields).some(([key, value]) =>
        eeoKey.test(key) && !!value || eeoText.test(Array.isArray(value) ? value.join('\n') : fieldText(value)))));
    const hasSensitive = sensitiveBlock || publicText.some((text) => eeoText.test(text) || domesticSensitive.test(text));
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

export function buildChannelDraftCard(doc: PolicyResumeDocument, policy: ResolvedPolicy): ChannelDraftCard {
  const view = buildResumeView(doc, policy, 'channel-draft');
  const fields: Record<string, string> = {};
  const put = (key: string, value?: string) => { if (value?.trim()) fields[key] = value.trim(); };
  const hints = [...policy.track.hints];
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
      const evidence = [...tags, ...brief].find((text) => text.trim() && text.length <= 78);
      const greeting = boundedText(120, [policy.pack.greeting.intro, job ? `希望应聘「${job}」` : '', evidence ? `${policy.pack.greeting.evidenceLabel}：${evidence}` : '', '方便时期待沟通']);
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
