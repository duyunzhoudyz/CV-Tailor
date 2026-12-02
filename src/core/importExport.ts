import {
  DEFAULT_TARGET_PROFILE,
  LayoutPreferencesSchema,
  type ExtensionBlock,
  type ExtensionBlockEntry,
  ResumeDocument,
  type channelDossierFields,
  type ResumeSectionKey,
  ResumeLocale,
  RoleLevelSchema,
  createStableId,
  createPortfolioPasswordScrubber,
  migrateResumeDocument,
  normalizeResumeDocument,
  sanitizeResumeForVisibility,
} from './resumeSchema';
import { inferTargetProfileFromContent } from '../methodology/careerProfiles';
import {
  getTemplateManifest,
  resolveAccentPalette,
  type TemplateRenderManifest,
} from '../templates/renderer/templateManifest';
import { resolvePaletteByHex } from '../templates/designTokens';
import { enforceExtractedTextBudget, enforceResumeImportBudget } from './documentParser/pdfExtractor';
import { inferAudienceCoordinates, resolvePolicySync } from '../methodology/policy/policyResolver';
import { buildResumeView } from '../methodology/policy/resumeViewProjector';
import type { ResolvedPolicy } from '../methodology/policy/types';

function resolveLocalizedStr(zh: string, en: string | undefined, locale: ResumeLocale): string {
  const cZh = (zh || '').trim();
  const cEn = (en || '').trim();
  if (locale === 'en-US') return cEn || cZh;
  if (locale === 'bilingual' && cEn && cEn.toLowerCase() !== cZh.toLowerCase()) {
    return cZh ? `${cZh} / ${cEn}` : cEn;
  }
  return cZh;
}

function resolveLocalizedStack(
  zh: string[],
  en: string[] | undefined,
  locale: ResumeLocale
): string[] {
  const zhItems = zh.map((s) => s.trim()).filter(Boolean);
  const enItems = (en || []).map((s) => s.trim()).filter(Boolean);
  if (locale === 'en-US') return enItems.length ? enItems : zhItems;
  if (locale !== 'bilingual' || enItems.length === 0) return zhItems;
  const seen = new Set(zhItems.map((s) => s.toLowerCase()));
  const merged = [...zhItems];
  for (const item of enItems) {
    if (!seen.has(item.toLowerCase())) {
      seen.add(item.toLowerCase());
      merged.push(item);
    }
  }
  return merged;
}

function resolveLocalizedDate(raw: string, locale: ResumeLocale): string {
  if (raw === '至今') {
    if (locale === 'en-US') return 'Present';
    if (locale === 'bilingual') return '至今 / Present';
  }
  return raw;
}

/**
 * Interoperability with the open JSON Resume standard (https://jsonresume.org/schema/)
 * borrowed from Reactive Resume & JSON Resume best practices so users are never locked in.
 */
export interface JsonResumeStandard {
  $schema?: string;
  basics: {
    name: string;
    label: string;
    email: string;
    phone: string;
    url?: string;
    summary: string;
    location?: {
      city?: string;
      region?: string;
    };
    profiles?: Array<{
      network: string;
      username?: string;
      url?: string;
    }>;
  };
  work?: Array<{
    name: string;
    position: string;
    location?: string;
    startDate: string;
    endDate?: string;
    summary?: string;
    highlights?: string[];
  }>;
  projects?: Array<{
    name: string;
    roles?: string[];
    url?: string;
    startDate?: string;
    endDate?: string;
    description?: string;
    highlights?: string[];
    keywords?: string[];
  }>;
  education?: Array<{
    institution: string;
    area: string;
    studyType: string;
    startDate: string;
    endDate?: string;
    score?: string;
  }>;
  skills?: Array<{
    name: string;
    keywords: string[];
  }>;
  certificates?: Array<{
    name: string;
    issuer?: string;
    date?: string;
  }>;
  publications?: Array<{
    name: string;
    publisher?: string;
    releaseDate?: string;
    url?: string;
    summary?: string;
  }>;
}

export function resolveResumeOutputPolicy(doc: ResumeDocument): ResolvedPolicy | undefined {
  const coordinates = inferAudienceCoordinates(doc);
  const track = coordinates.submissionTrack;
  if (!doc.audienceProfile && !doc.extensionBlocks?.length &&
      track !== 'international-en' && track !== 'cn-platform-card' && track !== 'academic-clinical-cv') return;
  return resolvePolicySync({ ...coordinates, ...doc.audienceProfile, userOverrides: { showAvatar: doc.layout.showAvatar } });
}

export function projectResumeForOutput(doc: ResumeDocument, policy: ResolvedPolicy | undefined, purpose: 'a4-pdf' | 'public-export'): ResumeDocument {
  if (!policy?.track.enforceEeo) return sanitizeResumeForVisibility(doc, { purpose, track: policy?.track.id });
  const { purpose: _purpose, track: _track, paper: _paper, sectionSlots: _slots, showAvatar: _avatar, ...view } = buildResumeView(doc, policy, purpose);
  // The projected text already contains the English translation, with sensitive clauses removed.
  const scrubPassword = createPortfolioPasswordScrubber(doc);
  if (scrubPassword) view.basics.summary = scrubPassword(view.basics.summary);
  return { ...doc, ...view, extensionBlocks: [...view.extensionBlocks], evidenceRecords: [...view.evidenceRecords], enTranslation: undefined };
}

const EXTENSION_FIELD_LABELS: Record<string, readonly [string, string]> = {
  venue: ['期刊／会议', 'Venue'], year: ['年份', 'Year'], status: ['状态', 'Status'],
  authorRole: ['作者角色', 'Author role'], link: ['链接', 'Link'], note: ['备注', 'Note'],
  category: ['类别', 'Category'], issuer: ['颁发机构', 'Issuer'], jurisdiction: ['地区／范围', 'Jurisdiction'],
  issueDate: ['签发日期', 'Issue date'], validUntil: ['有效期至', 'Valid until'],
  department: ['科室', 'Department'], role: ['角色', 'Role'], scope: ['范围', 'Scope'], period: ['期间', 'Period'],
  contribution: ['个人贡献', 'Contribution'], teamSize: ['团队规模', 'Team size'],
  procedureCount: ['操作例数', 'Procedure count'], caseCount: ['病例数', 'Case count'],
  budget: ['预算', 'Budget'], budgetRange: ['预算范围', 'Budget range'],
  politicalStatus: ['政治面貌', 'Political affiliation'], nativePlace: ['籍贯／生源地', 'Place of origin'],
  ethnicity: ['民族', 'Ethnicity'], birthDate: ['出生年月', 'Date of birth'], gender: ['性别', 'Gender'],
  maritalStatus: ['婚育状况', 'Marital and parental status'], expectedSalary: ['期望薪资', 'Expected salary'],
  earliestStartDate: ['最快到岗时间', 'Earliest start date'], photoSpecNote: ['证件照规格', 'Photo requirements'],
  linkedinUrl: ['LinkedIn', 'LinkedIn'], workAuthorization: ['工作许可', 'Work authorization'],
};

const EXTENSION_TITLES: Partial<Record<ExtensionBlock['kind'], readonly [string, string]>> = {
  publications: ['论文与代表作', 'Publications'], credentials: ['执业资格与认证', 'Credentials'],
  'clinical-practice': ['临床实践', 'Clinical Practice'], portfolio: ['作品集', 'Portfolio'],
  'leadership-scope': ['管理幅度', 'Leadership Scope'],
};

const EXTENSION_STATUS_LABELS: Record<string, readonly [string, string]> = {
  submitted: ['投稿中', 'Submitted'], 'under-review': ['审稿中', 'Under review'], accepted: ['已录用', 'Accepted'],
  published: ['已发表', 'Published'], 'patent-filed': ['专利申请', 'Patent filed'],
  'patent-granted': ['专利授权', 'Patent granted'], 'grant-awarded': ['基金获批', 'Grant awarded'],
  active: ['有效', 'Active'], claimed: ['待核验', 'Unverified'], 'in-progress': ['进行中', 'In progress'],
  expired: ['已过期', 'Expired'], revoked: ['已吊销', 'Revoked'], '在培': ['在培', 'In residency'],
  '已完成': ['已完成', 'Completed'], '已结业（含规培合格证）': ['已结业（含规培合格证）', 'Completed (residency certified)'],
  '已完成临床轮转': ['已完成临床轮转', 'Rotation completed'], '进修完成': ['进修完成', 'Fellowship completed'],
};

const EXTENSION_CATEGORY_LABELS: Record<string, readonly [string, string]> = {
  '执业资格': ['执业资格', 'Practice license'], '职称': ['职称', 'Professional title'],
  '专业技术职称': ['专业技术职称', 'Professional title'], '语言': ['语言', 'Language'],
  '行业认证': ['行业认证', 'Industry certification'], '特种作业': ['特种作业', 'Special operation permit'],
  '特种作业证': ['特种作业证', 'Special operation permit'],
};

export function resolveExtensionSectionTitle(block: ExtensionBlock, locale: ResumeLocale): string {
  return block.title.trim() || EXTENSION_TITLES[block.kind]?.[locale === 'en-US' ? 1 : 0] || block.kind;
}

export function formatExtensionField(key: string, value: ExtensionBlockEntry['fields'][string], locale: ResumeLocale) {
  if (value === undefined || /^(?:licenseNo|accessPassword)$/i.test(key)) return;
  const language = locale === 'en-US' ? 1 : 0;
  const values = key === 'status' ? EXTENSION_STATUS_LABELS : key === 'category' ? EXTENSION_CATEGORY_LABELS : undefined;
  const localize = (raw: string) => {
    const text = raw.trim();
    if (!values) return text;
    const normalized = text.toLowerCase();
    if (Object.hasOwn(values, normalized)) return values[normalized][language];
    return Object.values(values).find(([, en]) => en.toLowerCase() === normalized)?.[language] ?? text;
  };
  const text = Array.isArray(value) ? value.map(localize).filter(Boolean).join(' / ') : localize(String(value));
  if (!text) return;
  const label = Object.hasOwn(EXTENSION_FIELD_LABELS, key) ? EXTENSION_FIELD_LABELS[key][language] : undefined;
  return { text, label };
}

function formatExtensionEntry(fields: ExtensionBlockEntry['fields'], locale: ResumeLocale, omitted: readonly string[] = []): string {
  const lines: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (omitted.includes(key)) continue;
    const field = formatExtensionField(key, value, locale);
    if (!field) continue;
    const label = field.label ?? key.replace(/([a-z])([A-Z])/g, '$1 $2');
    lines.push(key === 'title' || key === 'name' ? field.text : `${label}: ${field.text}`);
  }
  return lines.join(' · ');
}

type ExtraExportSection = { kind: 'extra'; title: string; items: string[] };
type ExportSection = { kind: 'core'; key: ResumeSectionKey } | ExtraExportSection;
const CORE_EXPORT_SECTIONS: readonly ResumeSectionKey[] = ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'];

export function orderResumeOutputSectionRefs(doc: ResumeDocument): string[] {
  const ordered = new Set<string>();
  const hidden = new Set<string>();
  for (const { ref, visible } of doc.layout.sectionSlots ?? []) {
    if (ordered.has(ref) || hidden.has(ref)) continue;
    if (visible) ordered.add(ref);
    else hidden.add(ref);
  }
  for (const key of doc.layout.sectionOrder) if (!hidden.has(`core:${key}`)) ordered.add(`core:${key}`);
  for (const { id } of doc.customSections) if (!hidden.has(`custom:${id}`)) ordered.add(`custom:${id}`);
  for (const { id } of doc.extensionBlocks ?? []) if (!hidden.has(`block:${id}`)) ordered.add(`block:${id}`);
  return [...ordered];
}

function buildExportSections(doc: ResumeDocument): ExportSection[] {
  const sections = new Map<string, ExportSection>();
  for (const key of doc.layout.sectionOrder) sections.set(`core:${key}`, { kind: 'core', key });
  for (const { id, title, items } of doc.customSections) {
    const en = doc.enTranslation?.customSections?.[id];
    if (items.length) sections.set(`custom:${id}`, {
      kind: 'extra', title: resolveLocalizedStr(title || '扩展模块', en?.title, doc.locale),
      items: items.map((item, index) => resolveLocalizedStr(item, en?.items?.[index], doc.locale)),
    });
  }
  for (const block of doc.extensionBlocks ?? []) {
    const items = block.entries.map(({ fields }) => formatExtensionEntry(fields, doc.locale)).filter(Boolean);
    if (items.length) sections.set(`block:${block.id}`, { kind: 'extra', title: resolveExtensionSectionTitle(block, doc.locale), items });
  }
  const ordered: ExportSection[] = [];
  for (const ref of orderResumeOutputSectionRefs(doc)) {
    const section = sections.get(ref);
    if (section) ordered.push(section);
    else {
      const key = CORE_EXPORT_SECTIONS.find((key) => ref === `core:${key}`);
      if (key) ordered.push({ kind: 'core', key });
    }
  }
  return ordered;
}

function jsonResumeExtensionEntries(block: ExtensionBlock, locale: ResumeLocale) {
  const certificates: NonNullable<JsonResumeStandard['certificates']> = [];
  const publications: NonNullable<JsonResumeStandard['publications']> = [];
  const projects: NonNullable<JsonResumeStandard['projects']> = [];
  for (const { fields } of block.entries) {
    const text = (key: string) => typeof fields[key] === 'string' ? fields[key].trim() || undefined : undefined;
    const name = text('title') ?? text('name') ?? block.title;
    switch (block.kind) {
      case 'credentials':
        certificates.push({ name: name || formatExtensionEntry(fields, locale), issuer: text('issuer'), date: text('issueDate') });
        break;
      case 'publications':
        publications.push({
          name, publisher: text('venue'), releaseDate: fields.year === undefined ? undefined : String(fields.year), url: text('link'),
          summary: [text('summary'), formatExtensionEntry(fields, locale, ['title', 'name', 'venue', 'year', 'link', 'summary'])].filter(Boolean).join(' · ') || undefined,
        });
        break;
      case 'portfolio':
      case 'clinical-practice':
      case 'leadership-scope':
        projects.push({
          name, url: text('link') ?? text('url'), roles: text('role') ? [text('role')!] : undefined,
          description: formatExtensionEntry(fields, locale, ['title', 'name', 'link', 'url', 'role']) || undefined,
        });
        break;
    }
  }
  return { certificates, publications, projects };
}

export function exportToJsonResume(doc: ResumeDocument): JsonResumeStandard {
  const normalized = sanitizeResumeForVisibility(doc, { purpose: 'public-export' });
  const locale = normalized.locale || 'zh-CN';
  const en = normalized.enTranslation;
  const extras = (normalized.extensionBlocks ?? []).map((block) => jsonResumeExtensionEntries(block, locale));
  return {
    $schema: 'https://raw.githubusercontent.com/jsonresume/resume-schema/v1.0.0/schema.json',
    basics: {
      name: resolveLocalizedStr(normalized.basics.fullName, en?.basics?.fullName, locale),
      label: resolveLocalizedStr(normalized.basics.headline, en?.basics?.headline, locale),
      email: normalized.basics.email,
      phone: normalized.basics.phone,
      url: normalized.basics.website || undefined,
      summary: resolveLocalizedStr(normalized.basics.summary, en?.basics?.summary, locale),
      location: {
        city: resolveLocalizedStr(normalized.basics.location, en?.basics?.location, locale),
      },
      profiles: normalized.basics.github
        ? [
            {
              network: 'GitHub',
              url: normalized.basics.github.startsWith('http')
                ? normalized.basics.github
                : `https://${normalized.basics.github}`,
            },
          ]
        : [],
    },
    work: normalized.experience.map((exp) => {
      const enExp = en?.experience?.[exp.id];
      return {
        name: resolveLocalizedStr(exp.company, enExp?.company, locale),
        position: resolveLocalizedStr(exp.role, enExp?.role, locale),
        location: resolveLocalizedStr(exp.location || '', enExp?.location, locale) || undefined,
        startDate: resolveLocalizedDate(exp.startDate, locale),
        endDate: resolveLocalizedDate(exp.endDate, locale),
        highlights: exp.bullets.map((b) =>
          resolveLocalizedStr(b.text, enExp?.bullets?.[b.id], locale)
        ),
      };
    }),
    projects: [...normalized.projects.map((proj) => {
      const enProj = en?.projects?.[proj.id];
      return {
        name: resolveLocalizedStr(proj.name, enProj?.name, locale),
        roles: proj.role ? [resolveLocalizedStr(proj.role, enProj?.role, locale)] : [],
        url: proj.link || undefined,
        startDate: resolveLocalizedDate(proj.startDate, locale),
        endDate: resolveLocalizedDate(proj.endDate, locale),
        description: resolveLocalizedStr(proj.summary || '', enProj?.summary, locale) || undefined,
        highlights: proj.bullets.map((b) =>
          resolveLocalizedStr(b.text, enProj?.bullets?.[b.id], locale)
        ),
        keywords:
          locale === 'en-US' && enProj?.techStack?.length ? enProj.techStack : proj.techStack,
      };
    }), ...extras.flatMap(({ projects }) => projects)],
    education: normalized.education.map((edu) => {
      const enEdu = en?.education?.[edu.id];
      return {
        institution: resolveLocalizedStr(edu.school, enEdu?.school, locale),
        area: resolveLocalizedStr(edu.major, enEdu?.major, locale),
        studyType: resolveLocalizedStr(edu.degree, enEdu?.degree, locale),
        startDate: resolveLocalizedDate(edu.startDate, locale),
        endDate: resolveLocalizedDate(edu.endDate, locale),
        score: resolveLocalizedStr(edu.gpa || '', enEdu?.gpa, locale) || undefined,
      };
    }),
    skills: normalized.skills.map((group) => {
      const enSk = en?.skills?.[group.id];
      return {
        name: resolveLocalizedStr(group.category, enSk?.category, locale),
        keywords: locale === 'en-US' && enSk?.items?.length ? enSk.items : group.items,
      };
    }),
    certificates: [...normalized.certifications.map((c, idx) => ({
      name: resolveLocalizedStr(c, en?.certifications?.[idx], locale),
    })), ...extras.flatMap(({ certificates }) => certificates)],
    publications: [...normalized.customSections.flatMap((cs) => {
      const enCs = en?.customSections?.[cs.id];
      const csTitle = resolveLocalizedStr(cs.title, enCs?.title, locale);
      return cs.items.map((item, idx) => ({
        name: `[${csTitle}] ${resolveLocalizedStr(item, enCs?.items?.[idx], locale)}`,
      }));
    }), ...extras.flatMap(({ publications }) => publications)],
  };
}

function markdownInline(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\`*_\[\]|~]/g, '\\$&')
    .replace(/^([#=+!:-])|(?<=^\d{1,9})[.)](?=\s)/g, '\\$&');
}

function markdownLink(value: string): string {
  const label = markdownInline(value);
  try {
    const url = new URL(value.trim());
    if (/^(?:https?|mailto):$/.test(url.protocol)) {
      const destination = url.href.replace(/[<>]/g, (char) => char === '<' ? '%3C' : '%3E');
      return `[${label}](<${destination}>)`;
    }
  } catch {
    // Retain non-URLs as plain text, never as Markdown destinations.
  }
  return label;
}

export function exportToMarkdown(doc: ResumeDocument): string {
  return renderResumeMarkdown(sanitizeResumeForVisibility(doc, { purpose: 'public-export' }));
}

/** Only opted-in, non-private dossier entries can expose the selected channel's allowed fields. */
export function exportChannelDraftMarkdown(
  doc: ResumeDocument,
  track: keyof typeof channelDossierFields,
  allowOptInIds?: readonly string[],
): string {
  return renderResumeMarkdown(sanitizeResumeForVisibility(doc, { purpose: 'channel-draft', track, allowOptInIds }));
}

function renderResumeMarkdown(normalized: ResumeDocument): string {
  const locale = normalized.locale || 'zh-CN';
  const en = normalized.enTranslation;
  const lines: string[] = [];
  const localized = (zh: string, translated: string | undefined) => markdownInline(resolveLocalizedStr(zh, translated, locale));
  const date = (value: string) => markdownInline(resolveLocalizedDate(value, locale));

  const headingMap =
    locale === 'en-US'
      ? {
          summary: 'Executive Summary',
          experience: 'Professional Experience',
          projects: 'Selected Projects',
          skills: 'Technical & Core Skills',
          education: 'Education',
          certifications: 'Certifications & Honors',
          techLabel: 'Tech Stack: ',
        }
      : locale === 'bilingual'
        ? {
            summary: '个人优势 · Executive Summary',
            experience: '工作与实习经历 · Experience',
            projects: '核心项目 · Projects',
            skills: '专业技能 · Skills',
            education: '教育背景 · Education',
            certifications: '证书与荣誉 · Certifications & Honors',
            techLabel: '技术关键词 / Tech: ',
          }
        : {
            summary: '个人优势与总结',
            experience: '工作与实习经历',
            projects: '核心项目经历',
            skills: '专业技能矩阵',
            education: '教育背景',
            certifications: '证书与荣誉',
            techLabel: '技术关键词：',
          };

  lines.push(`# ${localized(normalized.basics.fullName, en?.basics?.fullName)}`);
  lines.push(`**${localized(normalized.basics.headline, en?.basics?.headline)}**`);

  const contacts = [
    markdownInline(normalized.basics.phone),
    markdownInline(normalized.basics.email),
    localized(normalized.basics.location, en?.basics?.location),
    localized(normalized.basics.yearsOfExperience || '', en?.basics?.yearsOfExperience),
    markdownLink(normalized.basics.github),
    markdownLink(normalized.basics.website),
  ].filter(Boolean);
  if (contacts.length > 0) {
    lines.push(contacts.join(' | '));
  }
  lines.push('');

  const renderSection = (section: ResumeDocument['layout']['sectionOrder'][number]) => {
    switch (section) {
      case 'summary':
        if (!localized(normalized.basics.summary, en?.basics?.summary)) return;
        lines.push(`## ${headingMap.summary}`);
        if (locale === 'bilingual' && en?.basics?.summary) {
          if (normalized.basics.summary) lines.push(markdownInline(normalized.basics.summary));
          lines.push(markdownInline(en.basics.summary));
        } else {
          lines.push(localized(normalized.basics.summary, en?.basics?.summary));
        }
        lines.push('');
        break;
      case 'experience':
        if (normalized.experience.length === 0) return;
        lines.push(`## ${headingMap.experience}`);
        for (const exp of normalized.experience) {
          const enExp = en?.experience?.[exp.id];
          const comp = localized(exp.company, enExp?.company);
          const role = localized(exp.role, enExp?.role);
          const meta = [
            localized(exp.department || '', enExp?.department),
            localized(exp.location || '', enExp?.location),
          ]
            .filter(Boolean)
            .join(' · ');
          lines.push(
            `### ${comp} — ${role} (${date(exp.startDate)} - ${date(exp.endDate)})${meta ? ` · ${meta}` : ''}`
          );
          const stack = resolveLocalizedStack(exp.techStack, enExp?.techStack, locale);
          if (stack.length > 0) {
            lines.push(`*${headingMap.techLabel}${stack.map(markdownInline).join(' / ')}*`);
          }
          for (const bullet of exp.bullets) {
            const bEn = enExp?.bullets?.[bullet.id];
            if (locale === 'bilingual' && bEn) {
              lines.push(`- ${markdownInline(bullet.text)}\n  ${markdownInline(bEn)}`);
            } else {
              lines.push(`- ${localized(bullet.text, bEn)}`);
            }
          }
          lines.push('');
        }
        break;
      case 'projects':
        if (normalized.projects.length === 0) return;
        lines.push(`## ${headingMap.projects}`);
        for (const proj of normalized.projects) {
          const enProj = en?.projects?.[proj.id];
          lines.push(
            `### ${localized(proj.name, enProj?.name)} — ${localized(proj.role, enProj?.role)} (${date(proj.startDate)} - ${date(proj.endDate)})`
          );
          const summary = localized(proj.summary, enProj?.summary);
          if (summary) lines.push(summary);
          if (proj.link) lines.push(markdownLink(proj.link));
          const projStack = resolveLocalizedStack(proj.techStack, enProj?.techStack, locale);
          if (projStack.length > 0) {
            lines.push(`*${headingMap.techLabel}${projStack.map(markdownInline).join(' / ')}*`);
          }
          for (const bullet of proj.bullets) {
            const bEn = enProj?.bullets?.[bullet.id];
            if (locale === 'bilingual' && bEn) {
              lines.push(`- ${markdownInline(bullet.text)}\n  ${markdownInline(bEn)}`);
            } else {
              lines.push(`- ${localized(bullet.text, bEn)}`);
            }
          }
          lines.push('');
        }
        break;
      case 'skills':
        if (normalized.skills.length === 0) return;
        lines.push(`## ${headingMap.skills}`);
        for (const group of normalized.skills) {
          const enSk = en?.skills?.[group.id];
          const cat = localized(group.category, enSk?.category);
          const sep = locale === 'en-US' ? ', ' : '、';
          const itemsStr =
            locale === 'en-US' && enSk?.items?.length
              ? enSk.items.map(markdownInline).join(sep)
              : locale === 'bilingual' && enSk?.items?.length
                ? `${group.items.map(markdownInline).join('、')} / ${enSk.items.map(markdownInline).join(', ')}`
                : group.items.map(markdownInline).join(sep);
          lines.push(`- **${cat}**${locale === 'en-US' ? ': ' : '：'}${itemsStr}`);
        }
        lines.push('');
        break;
      case 'education':
        if (normalized.education.length === 0) return;
        lines.push(`## ${headingMap.education}`);
        for (const edu of normalized.education) {
          const enEdu = en?.education?.[edu.id];
          const gpa = localized(edu.gpa || '', enEdu?.gpa);
          const honors = localized(edu.honors || '', enEdu?.honors);
          const location = localized(edu.location, enEdu?.location);
          const extras = [location, gpa ? `GPA: ${gpa}` : '', honors].filter(Boolean).join(' | ');
          lines.push(
            `- **${localized(edu.school, enEdu?.school)}** · ${localized(edu.degree, enEdu?.degree)} · ${localized(edu.major, enEdu?.major)} (${date(edu.startDate)} - ${date(edu.endDate)})${extras ? ` — ${extras}` : ''}`
          );
        }
        lines.push('');
        break;
      case 'certifications':
        if (normalized.certifications.length === 0) return;
        lines.push(`## ${headingMap.certifications}`);
        for (let i = 0; i < normalized.certifications.length; i++) {
          lines.push(`- ${localized(normalized.certifications[i], en?.certifications?.[i])}`);
        }
        lines.push('');
        break;
    }
  };

  for (const section of buildExportSections(normalized)) {
    if (section.kind === 'core') {
      renderSection(section.key);
    } else {
      lines.push(`## ${markdownInline(section.title)}`);
      for (const item of section.items) lines.push(`- ${markdownInline(item)}`);
      lines.push('');
    }
  }

  return lines.join('\n').trim() + '\n';
}

/** 剔除 XML 1.0 非法控制字符，避免 Word / WPS 打开时报错 */
function sanitizeXmlText(str: string): string {
  // eslint-disable-next-line no-control-regex
  return (str || '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '');
}

function escapeXml(str: string): string {
  return sanitizeXmlText(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface ParsedImageDimensions {
  mimeType: 'image/png' | 'image/jpeg';
  ext: 'png' | 'jpg';
  width: number;
  height: number;
  bytes: Uint8Array;
}

export interface DocxExportOptions {
  avatarDataUrl?: string | null;
  privacyMask?: boolean;
  showAvatar?: boolean;
}

export function buildSafeExportBasename(doc: ResumeDocument, redacted = false): string {
  if (redacted) return 'CV-Tailor-Anonymous-Resume';
  const cleaned = doc.basics.fullName.normalize('NFKC')
    .replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, '-')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  const basename = Array.from(cleaned).slice(0, 55).join('').replace(/[.\s]+$/g, '');
  return !basename || /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(basename)
    ? 'CV-Tailor-Resume' : basename;
}

export interface PrivacyRedactorOptions {
  includeEmployers?: boolean;
  includeLocations?: boolean;
  includeLinks?: boolean;
}

const KNOWN_2_DIGIT_COUNTRY_CODES = new Set([
  '20', '27', '30', '31', '32', '33', '34', '36', '39',
  '40', '41', '43', '44', '45', '46', '47', '48', '49',
  '51', '52', '53', '54', '55', '56', '57', '58',
  '60', '61', '62', '63', '64', '65', '66',
  '81', '82', '84', '86', '90', '91', '92', '93', '94', '95', '98',
]);

const GENERIC_COMPANY_STEMS = new Set([
  '科技', '数据', '智能', '信息', '网络', '软件', '系统', '平台', '技术', '集团', '公司', '企业',
  'tech', 'technology', 'technologies', 'data', 'cloud', 'digital', 'software', 'systems', 'group', 'labs', 'corp',
]);

const GENERIC_LOCATION_TOKENS = new Set([
  'remote', 'hybrid', 'onsite', 'online', 'china', 'usa', 'uk', 'us',
  '远程', '远程办公', '中国', '海外', '线上',
]);

const MASKED_PLACEHOLDER_PATTERNS = [
  /^某知名互联网企业\s+[A-Z0-9]+$/i,
  /^Company\s+[A-Z0-9]+$/i,
  /^\[已脱敏\]$/,
  /^(?:某同学|Candidate\s+A|\*{3,}|.{1}\*{2,})$/i,
];

function isAlreadyMaskedToken(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes('***') || /^\[Redacted\]$/i.test(trimmed)) return true;
  return MASKED_PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function normalizeWithOriginMap(text: string): { normalized: string; starts: number[]; ends: number[] } {
  let normalized = '';
  const starts: number[] = [];
  const ends: number[] = [];
  const chars = Array.from(text);
  let offset = 0;

  for (let i = 0; i < chars.length; ) {
    const start = offset;
    let cluster = chars[i];
    offset += chars[i].length;
    i += 1;
    while (i < chars.length && /\p{M}/u.test(chars[i])) {
      cluster += chars[i];
      offset += chars[i].length;
      i += 1;
    }
    const end = offset;
    const normCluster = cluster.normalize('NFKC');
    for (let j = 0; j < normCluster.length; j += 1) {
      starts.push(start);
      ends.push(end);
    }
    normalized += normCluster;
  }

  return { normalized, starts, ends };
}

function buildPhoneRedactionPatterns(rawPhone: string): string[] {
  const normalizedPhone = (rawPhone || '').normalize('NFKC').trim();
  if (!normalizedPhone || isAlreadyMaskedToken(normalizedPhone)) return [];

  const hasIntlPrefix = /^(?:\+|00)/.test(normalizedPhone);
  const rawDigits = normalizedPhone.replace(/\D/g, '');
  const compactDigits = normalizedPhone.replace(/\(\s*0\s*\)/g, '').replace(/\D/g, '');
  const digitCandidates = [...new Set([rawDigits, compactDigits].filter((d) => d.length >= 7))];
  if (digitCandidates.length === 0) return [];

  const nsnSet = new Set<string>();
  const addNsn = (candidate: string) => {
    if (candidate.length >= 7) {
      nsnSet.add(candidate);
      if (candidate.startsWith('0') && candidate.length >= 8) {
        nsnSet.add(candidate.slice(1));
      }
    }
  };

  for (const digits of digitCandidates) {
    nsnSet.add(digits);
    const intlBody = digits.startsWith('00') && digits.length >= 9 ? digits.slice(2) : digits;
    const treatAsIntl = hasIntlPrefix || digits.startsWith('00');

    if (treatAsIntl) {
      if ((intlBody.startsWith('1') || intlBody.startsWith('7')) && intlBody.length - 1 >= 7) {
        addNsn(intlBody.slice(1));
      } else if (KNOWN_2_DIGIT_COUNTRY_CODES.has(intlBody.slice(0, 2)) && intlBody.length - 2 >= 7) {
        addNsn(intlBody.slice(2));
      } else if (intlBody.length - 3 >= 7) {
        addNsn(intlBody.slice(3));
      }
      if (intlBody !== digits) {
        nsnSet.add(intlBody);
      }
    } else {
      // Also support bare numbers stored with leading country code without '+' (e.g. 8613800138000 or 14155550198)
      if (/^86(?=1\d{10}$)/.test(digits)) {
        addNsn(digits.slice(2));
      } else if (/^1(?=\d{10}$)/.test(digits)) {
        addNsn(digits.slice(1));
      } else if (KNOWN_2_DIGIT_COUNTRY_CODES.has(digits.slice(0, 2)) && digits.length >= 11) {
        addNsn(digits.slice(2));
      }
      if (digits.startsWith('0') && digits.length >= 8) {
        addNsn(digits.slice(1));
      }
    }
  }

  const sep = '[\\s().–—\\-·•/]*';
  const sortedNumbers = [...nsnSet].sort((a, b) => b.length - a.length);
  return sortedNumbers.map((number) => {
    const body = number.split('').join(sep);
    return `(?<!\\d)(?:(?:\\+|00)${sep}\\d{1,3}${sep}(?:\\(${sep}0${sep}\\)${sep})?|0${sep})?${body}(?!\\d)`;
  });
}

function collectUrlVariants(rawUrl: string | undefined): string[] {
  const normalized = (rawUrl || '').normalize('NFKC').trim();
  if (!normalized || isAlreadyMaskedToken(normalized)) return [];
  const results = [normalized];
  const stripped = normalized
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/+$/, '');
  if (stripped.length >= 4 && stripped !== normalized) {
    results.push(stripped);
  }
  return results;
}

function collectEmployerVariants(rawCompany: string | undefined): string[] {
  const normalized = (rawCompany || '').normalize('NFKC').trim();
  if (!normalized || isAlreadyMaskedToken(normalized)) return [];
  const results = [normalized];
  const strippedZh = normalized
    .replace(/(?:信息技术|网络科技|智能科技|数据科技|电子科技|科技|信息|网络|软件|控股|有限)?(?:责任)?(?:股份)?有限公司$/, '')
    .replace(/集团$/, '')
    .trim();
  if (
    strippedZh &&
    strippedZh !== normalized &&
    Array.from(strippedZh).length >= 2 &&
    !GENERIC_COMPANY_STEMS.has(strippedZh.toLowerCase())
  ) {
    results.push(strippedZh);
  }
  const strippedEn = normalized
    .replace(/[,\s]+(?:inc\.?|ltd\.?|llc\.?|corp\.?|corporation|co\.?,?\s*ltd\.?|technologies|technology|limited)$/i, '')
    .trim();
  if (
    strippedEn &&
    strippedEn !== normalized &&
    strippedEn.length >= 4 &&
    !GENERIC_COMPANY_STEMS.has(strippedEn.toLowerCase())
  ) {
    results.push(strippedEn);
  }
  return results;
}

function collectLocationVariants(rawLocation: string | undefined): string[] {
  const normalized = (rawLocation || '').normalize('NFKC').trim();
  if (!normalized || isAlreadyMaskedToken(normalized)) return [];
  const results = [normalized];
  const parts = normalized
    .replace(/•/g, '·')
    .replace(/\\/g, '/')
    .split(/[,，/·|-]+/)
    .map((part) => part.trim())
    .flatMap((part) => {
      // Keep compact Han address components when older records use spaces as separators.
      const hanParts = part.split(/\s+/).filter((word) => word !== part && /\p{Script=Han}/u.test(word));
      return [part, ...hanParts];
    });
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (GENERIC_LOCATION_TOKENS.has(lower)) continue;
    const isCjk = /\p{Script=Han}/u.test(part);
    if ((isCjk && Array.from(part).length >= 2) || (!isCjk && part.length >= 4)) {
      results.push(part);
    }
  }
  return results;
}

export function createResumePrivacyRedactorWithOptions(
  docs: ResumeDocument[],
  options: PrivacyRedactorOptions = {}
): (text: string) => string {
  const includeEmployers = options.includeEmployers !== false;
  const includeLocations = options.includeLocations !== false;
  const replacement = docs[0]?.locale === 'en-US' ? '[Redacted]' : '[已脱敏]';
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const literalEntries = new Map<string, { raw: string; isLocation: boolean }>();
  const addLiteral = (raw: string | undefined, isLocation = false) => {
    const cleaned = (raw || '').normalize('NFKC').trim();
    if (!cleaned || isAlreadyMaskedToken(cleaned)) return;
    // A name or employer can equal a location and still needs its own rule.
    const key = `${isLocation ? 'location' : 'literal'}:${cleaned.toLowerCase()}`;
    literalEntries.set(key, { raw: cleaned, isLocation });
  };

  for (const doc of docs) {
    addLiteral(doc.basics.fullName);
    addLiteral(doc.enTranslation?.basics?.fullName);
    addLiteral(doc.basics.email);
    addLiteral(doc.basics.phone);
    if (options.includeLinks !== false) {
      for (const v of collectUrlVariants(doc.basics.website)) addLiteral(v);
      for (const v of collectUrlVariants(doc.basics.github)) addLiteral(v);
      for (const proj of doc.projects) for (const v of collectUrlVariants(proj.link)) addLiteral(v);
    }
    for (const block of doc.extensionBlocks ?? []) for (const { fields } of block.entries) {
      for (const [key, value] of Object.entries(fields)) {
        if (!/^(?:link|url|linkedinUrl|nativePlace)$/i.test(key)) continue;
        for (const text of Array.isArray(value) ? value : [value]) {
          if (typeof text !== 'string') continue;
          if (/^nativePlace$/i.test(key)) {
            if (includeLocations) for (const variant of collectLocationVariants(text)) addLiteral(variant, true);
          } else if (options.includeLinks !== false) {
            for (const variant of collectUrlVariants(text)) addLiteral(variant);
          }
        }
      }
    }

    if (includeEmployers) {
      for (const exp of doc.experience) {
        for (const v of collectEmployerVariants(exp.company)) addLiteral(v);
      }
      if (doc.enTranslation?.experience) {
        for (const expEn of Object.values(doc.enTranslation.experience)) {
          for (const v of collectEmployerVariants(expEn.company)) addLiteral(v);
        }
      }
    }

    if (includeLocations) {
      for (const v of collectLocationVariants(doc.basics.location)) addLiteral(v, true);
      for (const v of collectLocationVariants(doc.enTranslation?.basics?.location)) addLiteral(v, true);
      for (const exp of doc.experience) {
        for (const v of collectLocationVariants(exp.location)) addLiteral(v, true);
      }
      if (doc.enTranslation?.experience) {
        for (const expEn of Object.values(doc.enTranslation.experience)) {
          for (const v of collectLocationVariants(expEn.location)) addLiteral(v, true);
        }
      }
      for (const edu of doc.education) {
        for (const v of collectLocationVariants(edu.location)) addLiteral(v, true);
      }
      if (doc.enTranslation?.education) {
        for (const eduEn of Object.values(doc.enTranslation.education)) {
          for (const v of collectLocationVariants(eduEn.location)) addLiteral(v, true);
        }
      }
    }
  }

  const sortedLiterals = [...literalEntries.values()].sort((a, b) => b.raw.length - a.raw.length);
  const literalPatterns = sortedLiterals.map(({ raw, isLocation }) => {
    const parts = raw.split(isLocation ? /[\s·•,，/|\\-]+/ : /\s+/).filter(Boolean);
    if (parts.length === 0) return '';
    const pattern = parts.map(escape).join(isLocation ? '[\\s·•,，/|\\\\-]*' : '\\s+');
    if (parts.every((part) => /^[\p{Script=Latin}\p{M}]+$/u.test(part))) {
      const latinLetter = '[\\p{Script=Latin}\\p{M}]';
      return `(?<!${latinLetter})${pattern}(?!${latinLetter})`;
    }
    if (isLocation && /\p{Script=Han}$/u.test(parts[parts.length - 1])) {
      return `${pattern}(?!大学|学院|交通大学|理工大学|师范|医科大学|中学)`;
    }
    return pattern;
  }).filter(Boolean);

  const phonePatterns = [...new Set(docs.flatMap(({ basics }) => buildPhoneRedactionPatterns(basics.phone)))];
  const emailPattern = '(?<![a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9-]+(?:\\.[a-z0-9-]+)+';
  const placeholderPattern = '(\\[(?:已脱敏|Redacted)\\])';
  const combinedParts = [placeholderPattern, emailPattern, ...phonePatterns, ...literalPatterns];
  const combinedRegex = new RegExp(combinedParts.join('|'), 'giu');

  return (text: string) => {
    if (!text) return text;
    const { normalized, starts, ends } = normalizeWithOriginMap(text);
    const spans: Array<{ start: number; end: number }> = [];
    combinedRegex.lastIndex = 0;

    let match: RegExpExecArray | null;
    while ((match = combinedRegex.exec(normalized)) !== null) {
      if (match[1]) continue;
      if (match[0].length === 0) {
        combinedRegex.lastIndex += 1;
        continue;
      }
      const origStart = starts[match.index];
      const origEnd = ends[match.index + match[0].length - 1];
      if (origStart !== undefined && origEnd !== undefined && origEnd > origStart) {
        spans.push({ start: origStart, end: origEnd });
      }
    }

    if (spans.length === 0) return text;
    spans.sort((a, b) => a.start - b.start || b.end - a.end);

    const merged: Array<{ start: number; end: number }> = [];
    for (const span of spans) {
      const prev = merged[merged.length - 1];
      if (prev && span.start <= prev.end) {
        prev.end = Math.max(prev.end, span.end);
      } else {
        merged.push({ ...span });
      }
    }

    let result = '';
    let cursor = 0;
    for (const span of merged) {
      result += text.slice(cursor, span.start) + replacement;
      cursor = span.end;
    }
    result += text.slice(cursor);
    return result;
  };
}

export function createResumePrivacyRedactor(...docs: ResumeDocument[]): (text: string) => string {
  return createResumePrivacyRedactorWithOptions(docs, {
    includeEmployers: true,
    includeLocations: true,
  });
}

function maskPrivateName(name: string, locale: ResumeLocale): string {
  const clean = (name || '').normalize('NFKC').trim();
  if (Array.from(clean).length < 2) return locale === 'en-US' ? 'Candidate A' : '某同学';
  if (/^[\u4e00-\u9fa5]/.test(clean)) return `${clean[0]}**`;
  const firstChar = clean[0] || 'C';
  return `${firstChar}***`;
}

function maskPrivatePhone(phone: string): string {
  const clean = (phone || '').normalize('NFKC').trim();
  if (!clean) return '';
  if (/(\d{3})\D?(\d{4})\D?(\d{4})/.test(clean)) {
    return clean.replace(/(\d{3})\D?(\d{4})\D?(\d{4})/, '$1-****-$3');
  }
  const masked = clean.replace(/(\d{3})\d+(\d{4})/, '$1-****-$2');
  return masked === clean ? '***' : masked;
}

function maskPrivateEmail(email: string): string {
  const clean = (email || '').normalize('NFKC').trim();
  if (!clean) return '';
  if (!clean.includes('@')) return '***';
  const [user, ...domainParts] = clean.split('@');
  const domain = domainParts.join('@');
  const prefix = user.length > 2 ? user.slice(0, 2) : '';
  return `${prefix}***@${domain}`;
}

const EMPLOYER_ALIASES: ReadonlyArray<readonly [RegExp, string, string]> = [
  [/三甲|三[级級]甲等|\b(?:Tier-1 Hospital|Class A Tertiary Hospital)\b/i, '某三甲医院', 'Tier-1 Hospital'],
  [/二甲|二[级級]甲等|\b(?:class|grade)[ -]+A[ -]+secondary\b|\bsecondary[ -]+(?:class|grade)[ -]+A\b|\b2A\s+hospital\b/i, '某二甲医院', 'Class A Secondary Hospital'],
  [/医院|卫生院|诊所|医疗中心|\b(?:hospital|clinic|medical cent(?:er|re))\b/i, '某医疗机构', 'Healthcare Institution'],
  [/研究所|研究院|实验室|\bresearch (?:institute|cent(?:er|re)|lab(?:oratory)?)\b/i, '某科研院所', 'Research Institute'],
  [/大学|学院|\b(?:university|college)\b/i, '某高校', 'Higher Education Institution'],
  [/中学|小学|幼儿园|\b(?:school|kindergarten)\b/i, '某学校', 'School'],
  [/政府|街道|机关|党委|(?:局|委|厅)(?:$|直属|机关)|\b(?:government|bureau|municipal office)\b/i, '某党政事业单位', 'Public Institution'],
  [/会计师事务所|律师事务所|律所|\b(?:law firm|accounting firm|attorneys at law)\b/i, '某专业服务机构', 'Professional Services Firm'],
  [/银行|证券|保险|基金|\b(?:bank|securities|insurance|investment fund)\b/i, '某金融机构', 'Financial Institution'],
  [/国有|央企|电力|电网|石油|石化|铁路|烟草|航天|航空|\b(?:state[- ]owned|power grid|railway|petroleum|aerospace|airline)\b/i, '某国有企业', 'State-Owned Enterprise'],
  [/医药|生物|\b(?:pharma(?:ceuticals?)?|biotech(?:nology)?)\b/i, '某医药企业', 'Life Sciences Company'],
  [/建设|建工|工程|\b(?:construction|engineering)\b/i, '某工程企业', 'Engineering Company'],
  [/制造|工业|汽车|机电|重工|电子|芯片|半导体|\b(?:manufacturing|industrial|automotive|electronics|semiconductor)\b/i, '某制造企业', 'Manufacturing Company'],
  [/互联网|网络科技|软件|科技|\b(?:tech(?:nologies|nology)?|software|internet|SaaS)\b/i, '某知名互联网企业', 'Tech Company'],
];
const MASKED_EMPLOYER_LABELS = new Set(['某科技企业', '某知名企业', 'Company', ...EMPLOYER_ALIASES.flatMap(([, zh, en]) => [zh, en])]);

export function maskEmployerName(company: string, index: number, locale: ResumeLocale, translatedCompany = ''): string {
  const raw = company.trim();
  const translated = translatedCompany.trim();
  const display = locale === 'en-US' ? translated || raw : raw || translated;
  if (!display) return '';
  const existingLabel = display.replace(/ (?:[A-Z]|\d{2,})$/, '');
  if (existingLabel !== display && MASKED_EMPLOYER_LABELS.has(existingLabel)) return display;
  const alias = EMPLOYER_ALIASES.find(([pattern]) => pattern.test(raw)) ??
    EMPLOYER_ALIASES.find(([pattern]) => pattern.test(translated));
  const suffix = index < 26 ? String.fromCharCode(65 + index) : `${index + 1}`;
  return `${locale === 'en-US' ? alias?.[2] ?? 'Company' : alias?.[1] ?? '某知名企业'} ${suffix}`;
}

/**
 * 与预览画布「已脱敏」口径一致的全文档脱敏投影：
 * 姓名、手机、邮箱、个人链接、雇主公司名、居住地/工作地/学校所在地与头像统一脱敏，
 * 并对摘要、经历要点、项目、技能、自定义章节及英文翻译做全正文递归擦除。
 */
export function maskDocumentForPrivacy(doc: ResumeDocument): ResumeDocument {
  return maskPublicResume(doc, createResumePrivacyRedactor(doc));
}

function maskPublicResume(doc: ResumeDocument, redact: (text: string) => string, normalized = sanitizeResumeForVisibility(doc, { purpose: 'public-export' })): ResumeDocument {
  const maskedExpIdToIndex = new Map(doc.experience.map(({ id }, index) => [id, index]));
  const locale = normalized.locale || 'zh-CN';
  const redactOpt = (value: string | undefined) => (value === undefined ? undefined : redact(value));

  const maskedExperience = normalized.experience.map((exp, idx) => {
    return {
      ...exp,
      company: maskEmployerName(exp.company, maskedExpIdToIndex.get(exp.id) ?? idx, locale, normalized.enTranslation?.experience?.[exp.id]?.company),
      role: redact(exp.role),
      department: redact(exp.department || ''),
      location: '',
      techStack: exp.techStack.map(redact),
      bullets: exp.bullets.map((bullet) => ({
        ...bullet,
        text: redact(bullet.text),
      })),
    };
  });

  const maskedProjects = normalized.projects.map((proj) => ({
    ...proj,
    name: redact(proj.name),
    role: redact(proj.role),
    link: '',
    summary: redact(proj.summary || ''),
    techStack: proj.techStack.map(redact),
    bullets: proj.bullets.map((bullet) => ({
      ...bullet,
      text: redact(bullet.text),
    })),
  }));

  const maskedSkills = normalized.skills.map((group) => ({
    ...group,
    category: redact(group.category),
    items: group.items.map(redact),
  }));

  const maskedEducation = normalized.education.map((edu) => ({
    ...edu,
    school: redact(edu.school),
    degree: redact(edu.degree),
    major: redact(edu.major),
    location: '',
    gpa: redact(edu.gpa || ''),
    honors: redact(edu.honors || ''),
  }));

  const maskedCertifications = normalized.certifications.map(redact);
  const maskedCustomSections = (normalized.customSections || []).map((section) => ({
    ...section,
    title: redact(section.title),
    items: section.items.map(redact),
  }));

  const en = normalized.enTranslation;
  const maskedEnTranslation = en
    ? {
        ...en,
        basics: en.basics
          ? {
              ...en.basics,
              fullName: en.basics.fullName
                ? maskPrivateName(en.basics.fullName, 'en-US')
                : en.basics.fullName,
              headline: redactOpt(en.basics.headline),
              location: '',
              yearsOfExperience: redactOpt(en.basics.yearsOfExperience),
              summary: redactOpt(en.basics.summary),
            }
          : undefined,
        experience: en.experience
          ? Object.fromEntries(
              Object.entries(en.experience).map(([expId, expEn]) => {
                const idx = maskedExpIdToIndex.get(expId) ?? 0;
                return [
                  expId,
                  {
                    ...expEn,
                    company: expEn.company
                      ? maskEmployerName(normalized.experience[idx]?.company ?? '', idx, 'en-US', expEn.company)
                      : expEn.company,
                    role: redactOpt(expEn.role),
                    department: redactOpt(expEn.department),
                    location: '',
                    techStack: expEn.techStack?.map(redact),
                    bullets: expEn.bullets
                      ? Object.fromEntries(
                          Object.entries(expEn.bullets).map(([bId, text]) => [bId, redact(text)])
                        )
                      : undefined,
                  },
                ];
              })
            )
          : undefined,
        projects: en.projects
          ? Object.fromEntries(
              Object.entries(en.projects).map(([projId, projEn]) => [
                projId,
                {
                  ...projEn,
                  name: redactOpt(projEn.name),
                  role: redactOpt(projEn.role),
                  summary: redactOpt(projEn.summary),
                  techStack: projEn.techStack?.map(redact),
                  bullets: projEn.bullets
                    ? Object.fromEntries(
                        Object.entries(projEn.bullets).map(([bId, text]) => [bId, redact(text)])
                      )
                    : undefined,
                },
              ])
            )
          : undefined,
        skills: en.skills
          ? Object.fromEntries(
              Object.entries(en.skills).map(([skId, skEn]) => [
                skId,
                {
                  ...skEn,
                  category: redactOpt(skEn.category),
                  items: skEn.items?.map(redact),
                },
              ])
            )
          : undefined,
        education: en.education
          ? Object.fromEntries(
              Object.entries(en.education).map(([eduId, eduEn]) => [
                eduId,
                {
                  ...eduEn,
                  school: redactOpt(eduEn.school),
                  degree: redactOpt(eduEn.degree),
                  major: redactOpt(eduEn.major),
                  location: '',
                  gpa: redactOpt(eduEn.gpa),
                  honors: redactOpt(eduEn.honors),
                },
              ])
            )
          : undefined,
        certifications: en.certifications?.map(redact),
        customSections: en.customSections
          ? Object.fromEntries(
              Object.entries(en.customSections).map(([csId, csEn]) => [
                csId,
                {
                  ...csEn,
                  title: redactOpt(csEn.title),
                  items: csEn.items?.map(redact),
                },
              ])
            )
          : undefined,
      }
    : undefined;

  return {
    ...normalized,
    title: redact(normalized.title),
    targetRole: redact(normalized.targetRole),
    unmappedNotes: redact(normalized.unmappedNotes || ''),
    importMeta: undefined,
    verifiedFacts: normalized.verifiedFacts?.map((fact) => ({
      ...fact,
      question: redact(fact.question),
      answer: redact(fact.answer),
    })),
    interviewPrep: normalized.interviewPrep
      ? {
          ...normalized.interviewPrep,
          targetRole: redact(normalized.interviewPrep.targetRole),
          intro1Min: redact(normalized.interviewPrep.intro1Min),
          intro3Min: redact(normalized.interviewPrep.intro3Min),
          questions: normalized.interviewPrep.questions.map((q) => ({
            ...q,
            question: redact(q.question),
            intent: redact(q.intent),
            starAnswer: redact(q.starAnswer),
            followUps: q.followUps.map(redact),
          })),
          forcedKeywordNotes: normalized.interviewPrep.forcedKeywordNotes.map(redact),
        }
      : undefined,
    basics: {
      ...normalized.basics,
      fullName: maskPrivateName(normalized.basics.fullName, locale),
      headline: redact(normalized.basics.headline),
      phone: maskPrivatePhone(normalized.basics.phone),
      email: maskPrivateEmail(normalized.basics.email),
      location: '',
      github: '',
      website: '',
      yearsOfExperience: redact(normalized.basics.yearsOfExperience || ''),
      summary: redact(normalized.basics.summary),
      hasAvatar: false,
    },
    experience: maskedExperience,
    projects: maskedProjects,
    skills: maskedSkills,
    education: maskedEducation,
    certifications: maskedCertifications,
    customSections: maskedCustomSections,
    enTranslation: maskedEnTranslation,
    extensionBlocks: normalized.extensionBlocks?.map((block) => ({
      ...block, title: redact(block.title), entries: block.entries.map((entry) => ({
        ...entry, fields: Object.fromEntries(Object.entries(entry.fields).map(([key, value]) => [key,
          /^(?:link|url|linkedinUrl)$/i.test(key) ? '' : Array.isArray(value) ? value.map(redact) : typeof value === 'string' ? redact(value) : value,
        ])),
      })),
    })),
    evidenceRecords: normalized.evidenceRecords?.map((record) => ({
      ...record, label: redact(record.label), value: Object.fromEntries(Object.entries(record.value)
        .map(([key, value]) => [key, typeof value === 'string' ? redact(value) : value])),
    })),
    layout: {
      ...normalized.layout,
      showAvatar: false,
    },
  };
}

function decodeBase64ToBytes(base64: string): Uint8Array | null {
  const cleaned = base64.replace(/\s+/g, '');
  if (!cleaned) return null;
  try {
    if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
      const buf = Buffer.from(cleaned, 'base64');
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    if (typeof atob === 'function') {
      const binary = atob(cleaned);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes;
    }
    return null;
  } catch {
    return null;
  }
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 8) | bytes[offset + 1]) >>> 0;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

/**
 * 纯 JS 解析 PNG IHDR / JPEG SOF0-SOF2 二进制头提取真实像素宽高，用于 Word DrawingML 等比缩放。
 */
export function parseImageDimensionsFromDataUrl(dataUrl: string): ParsedImageDimensions | null {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.trim().match(/^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;

  const rawSubtype = match[1].toLowerCase();
  const bytes = decodeBase64ToBytes(match[2]);
  if (!bytes || bytes.length < 12) return null;

  // PNG: 8-byte signature + IHDR chunk (length 4 + "IHDR" 4 + width 4 + height 4)
  if (rawSubtype === 'png') {
    const isPngSig =
      bytes.length >= 24 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a;
    const isIhdr =
      isPngSig &&
      bytes[12] === 0x49 &&
      bytes[13] === 0x48 &&
      bytes[14] === 0x44 &&
      bytes[15] === 0x52;
    if (!isIhdr) return null;
    const width = readUint32BE(bytes, 16);
    const height = readUint32BE(bytes, 20);
    if (width <= 0 || height <= 0 || width > 20000 || height > 20000) return null;
    return { mimeType: 'image/png', ext: 'png', width, height, bytes };
  }

  // JPEG: SOI (FF D8) followed by marker segments until SOF0/SOF1/SOF2 (FF C0/C1/C2)
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 3 < bytes.length) {
    while (offset < bytes.length && bytes[offset] !== 0xff) {
      offset++;
    }
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset++;
    }
    if (offset >= bytes.length) break;

    const marker = bytes[offset++];
    if (marker === 0x00) continue; // byte stuffing
    if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;

    if (offset + 1 >= bytes.length) break;
    const segmentLength = readUint16BE(bytes, offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break;

    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (segmentLength < 7 || offset + 6 >= bytes.length) return null;
      const height = readUint16BE(bytes, offset + 3);
      const width = readUint16BE(bytes, offset + 5);
      if (width <= 0 || height <= 0 || width > 20000 || height > 20000) return null;
      return { mimeType: 'image/jpeg', ext: 'jpg', width, height, bytes };
    }
    offset += segmentLength;
  }

  return null;
}

interface DocxFontPair {
  ascii: string;
  eastAsia: string;
}

function resolveDocxFontPair(fontId: string | undefined, fallbackKind: 'sans' | 'serif'): DocxFontPair {
  const effective = !fontId || fontId === 'auto' ? fallbackKind : fontId;
  switch (effective) {
    case 'serif':
    case 'classic-serif':
    case 'editorial-display':
      return { ascii: 'Georgia', eastAsia: 'SimSun' };
    case 'kaiti-scholar':
      return { ascii: 'Georgia', eastAsia: 'KaiTi' };
    case 'mono-tech':
      return { ascii: 'Consolas', eastAsia: 'Microsoft YaHei' };
    case 'modern-sans':
    case 'humanist-sans':
    case 'neo-grotesk':
    case 'sans':
    default:
      return { ascii: 'Calibri', eastAsia: 'Microsoft YaHei' };
  }
}

function toOoxmlHex(hex: string | undefined, fallback: string): string {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
  return fallback;
}

interface DocxRunSpec {
  text?: string;
  tab?: boolean;
  bold?: boolean;
  italic?: boolean;
  sizeHalfPt?: number;
  color?: string;
  font?: DocxFontPair;
}

interface DocxParagraphOptions {
  align?: 'left' | 'center' | 'right';
  spaceBefore?: number;
  spaceAfter?: number;
  lineSpacing?: number;
  borderBottomColor?: string;
  borderBottomSize?: number;
  indentLeft?: number;
  hanging?: number;
  tabRightPos?: number;
  keepNext?: boolean;
}

interface DocxHeadingLabels {
  summary: string;
  experience: string;
  projects: string;
  skills: string;
  education: string;
  certifications: string;
  techLabel: string;
  contactTitle: string;
}

function getDocxHeadingLabels(locale: ResumeLocale): DocxHeadingLabels {
  if (locale === 'en-US') {
    return {
      summary: 'EXECUTIVE SUMMARY',
      experience: 'PROFESSIONAL EXPERIENCE',
      projects: 'SELECTED PROJECTS',
      skills: 'TECHNICAL SKILLS',
      education: 'EDUCATION',
      certifications: 'CERTIFICATIONS & HONORS',
      techLabel: 'Tech Stack: ',
      contactTitle: 'CONTACT',
    };
  }
  if (locale === 'bilingual') {
    return {
      summary: '个人优势 · Executive Summary',
      experience: '工作与实习经历 · Experience',
      projects: '核心项目 · Projects',
      skills: '专业技能 · Skills',
      education: '教育背景 · Education',
      certifications: '证书与荣誉 · Certifications',
      techLabel: '技术栈 / Tech: ',
      contactTitle: '联系方式 · Contact',
    };
  }
  return {
    summary: '个人优势与总结',
    experience: '工作与实习经历',
    projects: '核心项目经历',
    skills: '专业技能矩阵',
    education: '教育背景',
    certifications: '证书与荣誉',
    techLabel: '技术栈：',
    contactTitle: '联系方式',
  };
}

function buildAvatarDrawingRun(
  img: ParsedImageDimensions,
  relId: string,
  maxCx: number,
  maxCy: number,
  shape: ResumeDocument['layout']['avatarShape']
): string {
  const scale = Math.min(maxCx / img.width, maxCy / img.height);
  const cx = Math.max(1, Math.round(img.width * scale));
  const cy = Math.max(1, Math.round(img.height * scale));
  const prst = shape === 'circle' ? 'ellipse' : shape === 'square' ? 'rect' : 'roundRect';

  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="1" name="Avatar" descr="Resume Avatar"/><wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="avatar.${img.ext}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
}

function resolveDocxSkeleton(manifest: TemplateRenderManifest): 'single' | 'banner' | 'two-column' {
  if (
    manifest.shell === 'sidebar' ||
    manifest.shell === 'split' ||
    manifest.layoutVariant === 'deedy-modern'
  ) {
    return 'two-column';
  }
  if (manifest.shell === 'banner') {
    return 'banner';
  }
  return 'single';
}

const DOCX_NO_BORDERS_XML =
  '<w:tblBorders><w:top w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:left w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:bottom w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:right w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:insideH w:val="none" w:sz="0" w:space="0" w:color="auto"/><w:insideV w:val="none" w:sz="0" w:space="0" w:color="auto"/></w:tblBorders>';

/**
 * 原生 OOXML 三骨架 Word (.docx) 生成器（零新增依赖，复用已装 JSZip）。
 * 从公开可见投影渲染经典单栏 / 顶部主题色块 / 无边框双栏 Table 骨架，
 * 支持主题色三联同步、ASCII+东亚显式双字体、原生右对齐 TabStop、纯 JS 等比头像嵌入与 XML 消毒。
 */
export async function exportToDocxBlob(
  doc: ResumeDocument,
  options?: DocxExportOptions
): Promise<Blob> {
  const redact = options?.privacyMask ? createResumePrivacyRedactor(doc) : undefined;
  const policy = resolveResumeOutputPolicy(doc);
  const projected = projectResumeForOutput(doc, policy, 'public-export');
  const normalized = redact ? maskPublicResume(doc, redact, projected) : projected;
  const locale = normalized.locale || 'zh-CN';
  const en = normalized.enTranslation;
  const manifest = getTemplateManifest(normalized.layout.templateId);
  const templateSkeleton = resolveDocxSkeleton(manifest);
  // A sidebar cannot honor a single arbitrary reading order across both columns.
  const skeleton = doc.layout.sectionSlots?.some(({ visible }) => visible) && templateSkeleton === 'two-column' ? 'single' : templateSkeleton;
  const sections = buildExportSections(normalized);
  const labels = getDocxHeadingLabels(locale);

  // 主题色三联同步（主色 accent / 柔和底纹 softBg / 深墨色 ink）
  const palette = resolvePaletteByHex(normalized.layout.accentColor || manifest.tokens.defaultAccent);
  const accentHex = toOoxmlHex(palette.accent, '1E40AF');
  const softBgHex = toOoxmlHex(palette.softBg, 'EFF6FF');
  const inkHex = toOoxmlHex(palette.ink, '0F172A');
  const accentContrast = resolveAccentPalette(palette.accent);
  const textOnAccentHex = accentContrast.isLight ? inkHex : 'FFFFFF';
  const subtleOnAccentHex = accentContrast.isLight ? '334155' : 'E2E8F0';
  const bodyHex = '1E293B';
  const mutedHex = '475569';

  // 显式双字体声明（ASCII + 东亚字体）
  const headingFontId =
    normalized.layout.headingFont && normalized.layout.headingFont !== 'auto'
      ? normalized.layout.headingFont
      : manifest.tokens.defaultHeadingFont || 'auto';
  const bodyFontId =
    normalized.layout.bodyFont && normalized.layout.bodyFont !== 'auto'
      ? normalized.layout.bodyFont
      : manifest.tokens.defaultBodyFont || 'auto';
  const headingFont = resolveDocxFontPair(headingFontId, manifest.fontFamily);
  const bodyFont = resolveDocxFontPair(bodyFontId, manifest.fontFamily);

  // 字号与行距随 fontScale / density 微调
  const baseSizeHalfPt =
    normalized.layout.fontScale === 'sm' ? 18 : normalized.layout.fontScale === 'lg' ? 21 : 20;
  const metaSizeHalfPt = Math.max(16, baseSizeHalfPt - 2);
  const sectionSizeHalfPt = baseSizeHalfPt + 3;
  const nameSizeHalfPt = baseSizeHalfPt + 16;
  const defaultLineSpacing =
    normalized.layout.density === 'compact'
      ? 255
      : normalized.layout.density === 'comfortable'
        ? 305
        : 276;

  // 等比头像解析（仅在未脱敏、未隐藏头像且传入有效 PNG/JPEG DataURL 时嵌入）
  const effectiveShowAvatar = policy?.showAvatar !== false && (options?.showAvatar ?? normalized.layout.showAvatar !== false);
  const avatarImage =
    !options?.privacyMask && effectiveShowAvatar && options?.avatarDataUrl
      ? parseImageDimensionsFromDataUrl(options.avatarDataUrl)
      : null;
  const avatarRelId = 'rIdAvatar';

  const makeRun = (spec: DocxRunSpec): string => {
    const font = spec.font || bodyFont;
    const size = spec.sizeHalfPt ?? baseSizeHalfPt;
    // ECMA-376 CT_RPr strict sequence: rFonts -> b -> bCs -> i -> iCs -> color -> sz -> szCs
    const rPrParts: string[] = [
      `<w:rFonts w:ascii="${escapeXml(font.ascii)}" w:hAnsi="${escapeXml(font.ascii)}" w:eastAsia="${escapeXml(font.eastAsia)}" w:cs="${escapeXml(font.ascii)}"/>`,
    ];
    if (spec.bold) rPrParts.push('<w:b/><w:bCs/>');
    if (spec.italic) rPrParts.push('<w:i/><w:iCs/>');
    if (spec.color) rPrParts.push(`<w:color w:val="${spec.color}"/>`);
    rPrParts.push(`<w:sz w:val="${size}"/>`, `<w:szCs w:val="${size}"/>`);
    if (spec.tab) {
      return `<w:r><w:rPr>${rPrParts.join('')}</w:rPr><w:tab/></w:r>`;
    }
    const text = spec.text || '';
    return `<w:r><w:rPr>${rPrParts.join('')}</w:rPr><w:t xml:space="preserve">${escapeXml(redact ? redact(text) : text)}</w:t></w:r>`;
  };

  const makeParagraph = (runs: DocxRunSpec[], opts?: DocxParagraphOptions): string => {
    // ECMA-376 CT_PPr strict sequence: keepNext -> pBdr -> tabs -> spacing -> ind -> jc
    const pPrParts: string[] = [];
    if (opts?.keepNext) pPrParts.push('<w:keepNext/>');
    if (opts?.borderBottomColor) {
      pPrParts.push(
        `<w:pBdr><w:bottom w:val="single" w:sz="${opts.borderBottomSize ?? 8}" w:space="3" w:color="${opts.borderBottomColor}"/></w:pBdr>`
      );
    }
    if (opts?.tabRightPos) {
      pPrParts.push(`<w:tabs><w:tab w:val="right" w:pos="${opts.tabRightPos}"/></w:tabs>`);
    }
    pPrParts.push(
      `<w:spacing w:before="${opts?.spaceBefore ?? 30}" w:after="${opts?.spaceAfter ?? 50}" w:line="${opts?.lineSpacing ?? defaultLineSpacing}" w:lineRule="auto"/>`
    );
    if (opts?.indentLeft || opts?.hanging) {
      const attrs = [
        opts.indentLeft ? `w:left="${opts.indentLeft}"` : '',
        opts.hanging ? `w:hanging="${opts.hanging}"` : '',
      ]
        .filter(Boolean)
        .join(' ');
      pPrParts.push(`<w:ind ${attrs}/>`);
    }
    if (opts?.align) pPrParts.push(`<w:jc w:val="${opts.align}"/>`);
    return `<w:p><w:pPr>${pPrParts.join('')}</w:pPr>${runs.map(makeRun).join('')}</w:p>`;
  };

  const makeSectionHeading = (title: string, colorHex = accentHex, borderHex = accentHex): string =>
    makeParagraph(
      [{ text: title, bold: true, sizeHalfPt: sectionSizeHalfPt, color: colorHex, font: headingFont }],
      {
        spaceBefore: 160,
        spaceAfter: 70,
        borderBottomColor: borderHex,
        borderBottomSize: 8,
        keepNext: true,
      }
    );

  const makeBulletParagraphs = (
    zhText: string,
    enText: string | undefined,
    bulletColor: string,
    textColor: string,
    subColor: string
  ): string[] => {
    const out: string[] = [];
    if (locale === 'bilingual' && enText && enText.trim() && enText.trim().toLowerCase() !== zhText.trim().toLowerCase()) {
      out.push(
        makeParagraph(
          [
            { text: '•  ', bold: true, color: bulletColor, sizeHalfPt: baseSizeHalfPt },
            { text: zhText, color: textColor, sizeHalfPt: baseSizeHalfPt },
          ],
          { indentLeft: 280, hanging: 180, spaceBefore: 20, spaceAfter: 16 }
        )
      );
      out.push(
        makeParagraph([{ text: enText.trim(), color: subColor, sizeHalfPt: metaSizeHalfPt }], {
          indentLeft: 280,
          spaceBefore: 0,
          spaceAfter: 44,
        })
      );
      return out;
    }
    const text = resolveLocalizedStr(zhText, enText, locale);
    out.push(
      makeParagraph(
        [
          { text: '•  ', bold: true, color: bulletColor, sizeHalfPt: baseSizeHalfPt },
          { text, color: textColor, sizeHalfPt: baseSizeHalfPt },
        ],
        { indentLeft: 280, hanging: 180, spaceBefore: 20, spaceAfter: 40 }
      )
    );
    return out;
  };

  const fullName = resolveLocalizedStr(normalized.basics.fullName, en?.basics?.fullName, locale);
  const headline = resolveLocalizedStr(normalized.basics.headline, en?.basics?.headline, locale);
  const contactItems = [
    normalized.basics.phone,
    normalized.basics.email,
    options?.privacyMask ? '' : resolveLocalizedStr(normalized.basics.location, en?.basics?.location, locale),
    resolveLocalizedStr(normalized.basics.yearsOfExperience || '', en?.basics?.yearsOfExperience, locale),
    normalized.basics.github,
    normalized.basics.website,
  ].filter(Boolean);

  const renderSectionBlocks = (
    section: ResumeDocument['layout']['sectionOrder'][number],
    ctx: {
      tabRightPos: number;
      compactSidebar?: boolean;
      headingColor?: string;
      borderColor?: string;
      primaryColor?: string;
      secondaryColor?: string;
      bulletColor?: string;
    }
  ): string[] => {
    const headingColor = ctx.headingColor ?? accentHex;
    const borderColor = ctx.borderColor ?? accentHex;
    const primaryColor = ctx.primaryColor ?? bodyHex;
    const secondaryColor = ctx.secondaryColor ?? mutedHex;
    const bulletColor = ctx.bulletColor ?? accentHex;
    const out: string[] = [];

    switch (section) {
      case 'summary': {
        const summary = resolveLocalizedStr(normalized.basics.summary, en?.basics?.summary, locale);
        if (!summary) break;
        out.push(makeSectionHeading(labels.summary, headingColor, borderColor));
        if (locale === 'bilingual' && normalized.basics.summary && en?.basics?.summary?.trim()) {
          out.push(
            makeParagraph([{ text: normalized.basics.summary, color: primaryColor }], {
              spaceBefore: 20,
              spaceAfter: 30,
            })
          );
          out.push(
            makeParagraph([{ text: en.basics.summary.trim(), color: secondaryColor, sizeHalfPt: metaSizeHalfPt }], {
              spaceBefore: 0,
              spaceAfter: 50,
            })
          );
        } else {
          out.push(
            makeParagraph(
              [{ text: summary, color: primaryColor }],
              { spaceBefore: 20, spaceAfter: 50 }
            )
          );
        }
        break;
      }

      case 'experience': {
        if (normalized.experience.length === 0) break;
        out.push(makeSectionHeading(labels.experience, headingColor, borderColor));
        for (const exp of normalized.experience) {
          const enExp = en?.experience?.[exp.id];
          const comp = resolveLocalizedStr(exp.company, enExp?.company, locale);
          const role = resolveLocalizedStr(exp.role, enExp?.role, locale);
          const dateRange = [
            resolveLocalizedDate(exp.startDate, locale),
            resolveLocalizedDate(exp.endDate, locale),
          ]
            .filter(Boolean)
            .join(' - ');
          const meta = [
            resolveLocalizedStr(exp.department || '', enExp?.department, locale),
            resolveLocalizedStr(exp.location || '', enExp?.location, locale),
          ]
            .filter(Boolean)
            .join(' · ');

          const headerRuns: DocxRunSpec[] = [
            { text: comp, bold: true, color: inkHex, sizeHalfPt: baseSizeHalfPt + 1, font: headingFont },
          ];
          if (role) {
            headerRuns.push({ text: `  |  ${role}`, bold: true, color: accentHex, sizeHalfPt: baseSizeHalfPt });
          }
          if (dateRange) {
            headerRuns.push({ tab: true, sizeHalfPt: metaSizeHalfPt, color: secondaryColor });
            headerRuns.push({ text: dateRange, color: secondaryColor, sizeHalfPt: metaSizeHalfPt });
          }
          out.push(
            makeParagraph(headerRuns, {
              tabRightPos: ctx.tabRightPos,
              spaceBefore: 90,
              spaceAfter: meta ? 18 : 34,
              keepNext: true,
            })
          );

          if (meta) {
            out.push(
              makeParagraph([{ text: meta, color: secondaryColor, sizeHalfPt: metaSizeHalfPt }], {
                spaceBefore: 0,
                spaceAfter: 30,
              })
            );
          }

          const stack = resolveLocalizedStack(exp.techStack, enExp?.techStack, locale);
          if (stack.length > 0) {
            out.push(
              makeParagraph(
                [
                  { text: labels.techLabel, bold: true, color: secondaryColor, sizeHalfPt: metaSizeHalfPt },
                  { text: stack.join(' / '), italic: true, color: secondaryColor, sizeHalfPt: metaSizeHalfPt },
                ],
                { spaceBefore: 0, spaceAfter: 36 }
              )
            );
          }

          for (const bullet of exp.bullets) {
            out.push(
              ...makeBulletParagraphs(
                bullet.text,
                enExp?.bullets?.[bullet.id],
                bulletColor,
                primaryColor,
                secondaryColor
              )
            );
          }
        }
        break;
      }

      case 'projects': {
        if (normalized.projects.length === 0) break;
        out.push(makeSectionHeading(labels.projects, headingColor, borderColor));
        for (const proj of normalized.projects) {
          const enProj = en?.projects?.[proj.id];
          const name = resolveLocalizedStr(proj.name, enProj?.name, locale);
          const role = resolveLocalizedStr(proj.role, enProj?.role, locale);
          const dateRange = [
            resolveLocalizedDate(proj.startDate, locale),
            resolveLocalizedDate(proj.endDate, locale),
          ]
            .filter(Boolean)
            .join(' - ');

          const headerRuns: DocxRunSpec[] = [
            { text: name, bold: true, color: inkHex, sizeHalfPt: baseSizeHalfPt + 1, font: headingFont },
          ];
          if (role) {
            headerRuns.push({ text: `  ·  ${role}`, bold: true, color: accentHex, sizeHalfPt: baseSizeHalfPt });
          }
          if (dateRange) {
            headerRuns.push({ tab: true, sizeHalfPt: metaSizeHalfPt, color: secondaryColor });
            headerRuns.push({ text: dateRange, color: secondaryColor, sizeHalfPt: metaSizeHalfPt });
          }
          out.push(
            makeParagraph(headerRuns, {
              tabRightPos: ctx.tabRightPos,
              spaceBefore: 90,
              spaceAfter: 30,
              keepNext: true,
            })
          );

          const summary = resolveLocalizedStr(proj.summary, enProj?.summary, locale);
          if (summary) {
            out.push(
              makeParagraph(
                [{ text: summary, color: primaryColor }],
                { spaceBefore: 0, spaceAfter: 30 }
              )
            );
          }
          if (proj.link) {
            out.push(makeParagraph([{ text: proj.link, color: secondaryColor, sizeHalfPt: metaSizeHalfPt }], {
              spaceBefore: 0, spaceAfter: 30,
            }));
          }

          const stack = resolveLocalizedStack(proj.techStack, enProj?.techStack, locale);
          if (stack.length > 0) {
            out.push(
              makeParagraph(
                [
                  { text: labels.techLabel, bold: true, color: secondaryColor, sizeHalfPt: metaSizeHalfPt },
                  { text: stack.join(' / '), italic: true, color: secondaryColor, sizeHalfPt: metaSizeHalfPt },
                ],
                { spaceBefore: 0, spaceAfter: 34 }
              )
            );
          }

          for (const bullet of proj.bullets) {
            out.push(
              ...makeBulletParagraphs(
                bullet.text,
                enProj?.bullets?.[bullet.id],
                bulletColor,
                primaryColor,
                secondaryColor
              )
            );
          }
        }
        break;
      }

      case 'skills': {
        if (normalized.skills.length === 0) break;
        out.push(makeSectionHeading(labels.skills, headingColor, borderColor));
        for (const group of normalized.skills) {
          const enSk = en?.skills?.[group.id];
          const cat = resolveLocalizedStr(group.category, enSk?.category, locale);
          const sep = locale === 'en-US' ? ', ' : '、';
          const itemsStr =
            locale === 'en-US' && enSk?.items?.length
              ? enSk.items.join(sep)
              : locale === 'bilingual' && enSk?.items?.length
                ? `${group.items.join('、')} / ${enSk.items.join(', ')}`
                : group.items.join(sep);

          if (ctx.compactSidebar) {
            out.push(
              makeParagraph([{ text: cat, bold: true, color: primaryColor, sizeHalfPt: metaSizeHalfPt + 1 }], {
                spaceBefore: 48,
                spaceAfter: 14,
              })
            );
            out.push(
              makeParagraph([{ text: itemsStr, color: secondaryColor, sizeHalfPt: metaSizeHalfPt }], {
                spaceBefore: 0,
                spaceAfter: 36,
              })
            );
          } else {
            out.push(
              makeParagraph(
                [
                  { text: '•  ', bold: true, color: bulletColor, sizeHalfPt: baseSizeHalfPt },
                  { text: `${cat}${locale === 'en-US' ? ': ' : '：'}`, bold: true, color: primaryColor },
                  { text: itemsStr, color: primaryColor },
                ],
                { indentLeft: 280, hanging: 180, spaceBefore: 22, spaceAfter: 38 }
              )
            );
          }
        }
        break;
      }

      case 'education': {
        if (normalized.education.length === 0) break;
        out.push(makeSectionHeading(labels.education, headingColor, borderColor));
        for (const edu of normalized.education) {
          const enEdu = en?.education?.[edu.id];
          const school = resolveLocalizedStr(edu.school, enEdu?.school, locale);
          const degree = resolveLocalizedStr(edu.degree, enEdu?.degree, locale);
          const major = resolveLocalizedStr(edu.major, enEdu?.major, locale);
          const dateRange = [
            resolveLocalizedDate(edu.startDate, locale),
            resolveLocalizedDate(edu.endDate, locale),
          ]
            .filter(Boolean)
            .join(' - ');
          const gpa = resolveLocalizedStr(edu.gpa || '', enEdu?.gpa, locale);
          const honors = resolveLocalizedStr(edu.honors || '', enEdu?.honors, locale);
          const location = resolveLocalizedStr(edu.location, enEdu?.location, locale);
          const extras = [location, gpa ? `GPA: ${gpa}` : '', honors].filter(Boolean).join(' · ');

          if (ctx.compactSidebar) {
            out.push(
              makeParagraph([{ text: school, bold: true, color: primaryColor, sizeHalfPt: metaSizeHalfPt + 1 }], {
                spaceBefore: 56,
                spaceAfter: 16,
              })
            );
            const subLine = [degree, major].filter(Boolean).join(' · ');
            if (subLine) {
              out.push(
                makeParagraph([{ text: subLine, color: secondaryColor, sizeHalfPt: metaSizeHalfPt }], {
                  spaceBefore: 0,
                  spaceAfter: 14,
                })
              );
            }
            if (dateRange) {
              out.push(
                makeParagraph([{ text: dateRange, color: secondaryColor, sizeHalfPt: metaSizeHalfPt }], {
                  spaceBefore: 0,
                  spaceAfter: extras ? 14 : 36,
                })
              );
            }
            if (extras) {
              out.push(
                makeParagraph([{ text: extras, color: secondaryColor, sizeHalfPt: metaSizeHalfPt }], {
                  spaceBefore: 0,
                  spaceAfter: 36,
                })
              );
            }
          } else {
            const runs: DocxRunSpec[] = [
              { text: school, bold: true, color: inkHex, sizeHalfPt: baseSizeHalfPt + 1, font: headingFont },
            ];
            const sub = [degree, major].filter(Boolean).join(' · ');
            if (sub) {
              runs.push({ text: `  ·  ${sub}`, color: primaryColor, sizeHalfPt: baseSizeHalfPt });
            }
            if (dateRange) {
              runs.push({ tab: true, sizeHalfPt: metaSizeHalfPt, color: secondaryColor });
              runs.push({ text: dateRange, color: secondaryColor, sizeHalfPt: metaSizeHalfPt });
            }
            out.push(
              makeParagraph(runs, {
                tabRightPos: ctx.tabRightPos,
                spaceBefore: 70,
                spaceAfter: extras ? 18 : 42,
              })
            );
            if (extras) {
              out.push(
                makeParagraph([{ text: extras, color: secondaryColor, sizeHalfPt: metaSizeHalfPt }], {
                  spaceBefore: 0,
                  spaceAfter: 42,
                })
              );
            }
          }
        }
        break;
      }

      case 'certifications': {
        if (normalized.certifications.length === 0) break;
        out.push(makeSectionHeading(labels.certifications, headingColor, borderColor));
        for (let i = 0; i < normalized.certifications.length; i++) {
          const text = resolveLocalizedStr(normalized.certifications[i], en?.certifications?.[i], locale);
          if (ctx.compactSidebar) {
            out.push(
              makeParagraph([{ text: `• ${text}`, color: secondaryColor, sizeHalfPt: metaSizeHalfPt }], {
                spaceBefore: 16,
                spaceAfter: 28,
              })
            );
          } else {
            out.push(
              makeParagraph(
                [
                  { text: '•  ', bold: true, color: bulletColor, sizeHalfPt: baseSizeHalfPt },
                  { text, color: primaryColor, sizeHalfPt: baseSizeHalfPt },
                ],
                { indentLeft: 280, hanging: 180, spaceBefore: 18, spaceAfter: 34 }
              )
            );
          }
        }
        break;
      }
    }

    return out;
  };

  const renderExtraSection = (section: ExtraExportSection): string[] => [
    makeSectionHeading(section.title, accentHex, accentHex),
    ...section.items.map((text) => makeParagraph(
      [
        { text: '•  ', bold: true, color: accentHex, sizeHalfPt: baseSizeHalfPt },
        { text, color: bodyHex },
      ],
      { indentLeft: 280, hanging: 180, spaceBefore: 18, spaceAfter: 34 }
    )),
  ];

  // A4 宽 11906 DXA，左右边距各 900 DXA，正文全宽 10106 DXA
  const FULL_CONTENT_WIDTH_DXA = 10106;
  const bodyBlocks: string[] = [];

  if (skeleton === 'two-column') {
    // 无边框双栏 Table 骨架（sidebar / split / deedy-modern）
    const LEFT_COL_DXA = 3250;
    const RIGHT_COL_DXA = 6856;
    const isAccentSidebar = manifest.sidebarBgMode === 'accent';
    const leftBgHex = isAccentSidebar ? accentHex : softBgHex;
    const leftTitleColor = isAccentSidebar ? textOnAccentHex : inkHex;
    const leftPrimaryColor = isAccentSidebar ? textOnAccentHex : inkHex;
    const leftSecondaryColor = isAccentSidebar ? subtleOnAccentHex : mutedHex;
    const leftHeadingColor = isAccentSidebar ? textOnAccentHex : accentHex;
    const leftBorderColor = isAccentSidebar ? subtleOnAccentHex : accentHex;

    const leftBlocks: string[] = [];
    if (avatarImage) {
      leftBlocks.push(
        `<w:p><w:pPr><w:spacing w:before="40" w:after="100"/><w:jc w:val="center"/></w:pPr>${buildAvatarDrawingRun(
          avatarImage,
          avatarRelId,
          820000,
          960000,
          normalized.layout.avatarShape
        )}</w:p>`
      );
    }
    leftBlocks.push(
      makeParagraph(
        [{ text: fullName || '未命名候选人', bold: true, sizeHalfPt: nameSizeHalfPt - 4, color: leftTitleColor, font: headingFont }],
        { spaceBefore: 20, spaceAfter: 40 }
      )
    );
    if (headline) {
      leftBlocks.push(
        makeParagraph([{ text: headline, bold: true, sizeHalfPt: baseSizeHalfPt, color: leftSecondaryColor }], {
          spaceBefore: 0,
          spaceAfter: 80,
        })
      );
    }
    if (contactItems.length > 0) {
      leftBlocks.push(makeSectionHeading(labels.contactTitle, leftHeadingColor, leftBorderColor));
      for (const item of contactItems) {
        leftBlocks.push(
          makeParagraph([{ text: item, color: leftSecondaryColor, sizeHalfPt: metaSizeHalfPt }], {
            spaceBefore: 16,
            spaceAfter: 24,
          })
        );
      }
    }

    const sidebarSectionSet = new Set<ResumeDocument['layout']['sectionOrder'][number]>([
      'skills',
      'education',
      'certifications',
    ]);
    const rightBlocks: string[] = [];
    // 右栏单元格左右内边距 220 + 140 = 360 DXA，右对齐 TabStop 对齐右栏内容右缘
    const rightTabPos = RIGHT_COL_DXA - 360;

    for (const section of sections) {
      if (section.kind === 'extra') {
        rightBlocks.push(...renderExtraSection(section));
      } else if (sidebarSectionSet.has(section.key)) {
        leftBlocks.push(
          ...renderSectionBlocks(section.key, {
            tabRightPos: LEFT_COL_DXA - 360,
            compactSidebar: true,
            headingColor: leftHeadingColor,
            borderColor: leftBorderColor,
            primaryColor: leftPrimaryColor,
            secondaryColor: leftSecondaryColor,
            bulletColor: leftHeadingColor,
          })
        );
      } else {
        rightBlocks.push(...renderSectionBlocks(section.key, { tabRightPos: rightTabPos }));
      }
    }

    if (leftBlocks.length === 0) leftBlocks.push('<w:p/>');
    if (rightBlocks.length === 0) rightBlocks.push('<w:p/>');

    const twoColTable = `<w:tbl>
      <w:tblPr>
        <w:tblW w:w="${FULL_CONTENT_WIDTH_DXA}" w:type="dxa"/>
        ${DOCX_NO_BORDERS_XML}
        <w:tblLayout w:type="fixed"/>
      </w:tblPr>
      <w:tblGrid>
        <w:gridCol w:w="${LEFT_COL_DXA}"/>
        <w:gridCol w:w="${RIGHT_COL_DXA}"/>
      </w:tblGrid>
      <w:tr>
        <w:tc>
          <w:tcPr>
            <w:tcW w:w="${LEFT_COL_DXA}" w:type="dxa"/>
            <w:shd w:val="clear" w:color="auto" w:fill="${leftBgHex}"/>
            <w:tcMar><w:top w:w="180" w:type="dxa"/><w:left w:w="180" w:type="dxa"/><w:bottom w:w="180" w:type="dxa"/><w:right w:w="180" w:type="dxa"/></w:tcMar>
            <w:vAlign w:val="top"/>
          </w:tcPr>
          ${leftBlocks.join('\n          ')}
        </w:tc>
        <w:tc>
          <w:tcPr>
            <w:tcW w:w="${RIGHT_COL_DXA}" w:type="dxa"/>
            <w:tcMar><w:top w:w="140" w:type="dxa"/><w:left w:w="220" w:type="dxa"/><w:bottom w:w="140" w:type="dxa"/><w:right w:w="140" w:type="dxa"/></w:tcMar>
            <w:vAlign w:val="top"/>
          </w:tcPr>
          ${rightBlocks.join('\n          ')}
        </w:tc>
      </w:tr>
    </w:tbl>`;

    bodyBlocks.push(twoColTable);
    bodyBlocks.push(
      '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>'
    );
  } else if (skeleton === 'banner') {
    // 顶部主题色块骨架（banner: geek-ribbon / executive-ivory / kinetic-tech / global-hybrid / campus-accent）
    const useSoftBanner = manifest.layoutVariant === 'executive-ivory';
    const bannerBgHex = useSoftBanner ? softBgHex : accentHex;
    const bannerNameColor = useSoftBanner ? inkHex : textOnAccentHex;
    const bannerSubColor = useSoftBanner ? accentHex : subtleOnAccentHex;
    const bannerMetaColor = useSoftBanner ? mutedHex : subtleOnAccentHex;

    const bannerLeftParas: string[] = [
      makeParagraph(
        [{ text: fullName || '未命名候选人', bold: true, sizeHalfPt: nameSizeHalfPt, color: bannerNameColor, font: headingFont }],
        { spaceBefore: 0, spaceAfter: 44 }
      ),
    ];
    if (headline) {
      bannerLeftParas.push(
        makeParagraph([{ text: headline, bold: true, sizeHalfPt: baseSizeHalfPt + 2, color: bannerSubColor }], {
          spaceBefore: 0,
          spaceAfter: 46,
        })
      );
    }
    if (contactItems.length > 0) {
      bannerLeftParas.push(
        makeParagraph([{ text: contactItems.join('  |  '), sizeHalfPt: metaSizeHalfPt, color: bannerMetaColor }], {
          spaceBefore: 0,
          spaceAfter: 0,
        })
      );
    }

    const bannerTable = avatarImage
      ? `<w:tbl>
      <w:tblPr>
        <w:tblW w:w="${FULL_CONTENT_WIDTH_DXA}" w:type="dxa"/>
        ${DOCX_NO_BORDERS_XML}
        <w:tblLayout w:type="fixed"/>
      </w:tblPr>
      <w:tblGrid>
        <w:gridCol w:w="8406"/>
        <w:gridCol w:w="1700"/>
      </w:tblGrid>
      <w:tr>
        <w:trPr><w:cantSplit/></w:trPr>
        <w:tc>
          <w:tcPr>
            <w:tcW w:w="8406" w:type="dxa"/>
            <w:shd w:val="clear" w:color="auto" w:fill="${bannerBgHex}"/>
            <w:tcMar><w:top w:w="220" w:type="dxa"/><w:left w:w="260" w:type="dxa"/><w:bottom w:w="220" w:type="dxa"/><w:right w:w="140" w:type="dxa"/></w:tcMar>
            <w:vAlign w:val="center"/>
          </w:tcPr>
          ${bannerLeftParas.join('\n          ')}
        </w:tc>
        <w:tc>
          <w:tcPr>
            <w:tcW w:w="1700" w:type="dxa"/>
            <w:shd w:val="clear" w:color="auto" w:fill="${bannerBgHex}"/>
            <w:tcMar><w:top w:w="160" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="160" w:type="dxa"/><w:right w:w="220" w:type="dxa"/></w:tcMar>
            <w:vAlign w:val="center"/>
          </w:tcPr>
          <w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="right"/></w:pPr>${buildAvatarDrawingRun(
            avatarImage,
            avatarRelId,
            760000,
            920000,
            normalized.layout.avatarShape
          )}</w:p>
        </w:tc>
      </w:tr>
    </w:tbl>`
      : `<w:tbl>
      <w:tblPr>
        <w:tblW w:w="${FULL_CONTENT_WIDTH_DXA}" w:type="dxa"/>
        ${DOCX_NO_BORDERS_XML}
        <w:tblLayout w:type="fixed"/>
      </w:tblPr>
      <w:tblGrid>
        <w:gridCol w:w="${FULL_CONTENT_WIDTH_DXA}"/>
      </w:tblGrid>
      <w:tr>
        <w:trPr><w:cantSplit/></w:trPr>
        <w:tc>
          <w:tcPr>
            <w:tcW w:w="${FULL_CONTENT_WIDTH_DXA}" w:type="dxa"/>
            <w:shd w:val="clear" w:color="auto" w:fill="${bannerBgHex}"/>
            <w:tcMar><w:top w:w="220" w:type="dxa"/><w:left w:w="260" w:type="dxa"/><w:bottom w:w="220" w:type="dxa"/><w:right w:w="260" w:type="dxa"/></w:tcMar>
            <w:vAlign w:val="center"/>
          </w:tcPr>
          ${bannerLeftParas.join('\n          ')}
        </w:tc>
      </w:tr>
    </w:tbl>`;

    bodyBlocks.push(bannerTable);
    for (const section of sections) {
      bodyBlocks.push(...(section.kind === 'extra' ? renderExtraSection(section)
        : renderSectionBlocks(section.key, { tabRightPos: FULL_CONTENT_WIDTH_DXA })));
    }
  } else {
    // 经典单栏骨架（single）
    const isCenteredHeader =
      !avatarImage && (manifest.headerStyle === 'centered' || manifest.headerStyle === 'mbb-centered');
    const headerAlign: 'left' | 'center' = isCenteredHeader ? 'center' : 'left';

    const headerParas: string[] = [
      makeParagraph(
        [{ text: fullName || '未命名候选人', bold: true, sizeHalfPt: nameSizeHalfPt, color: inkHex, font: headingFont }],
        { align: headerAlign, spaceBefore: 0, spaceAfter: 44 }
      ),
    ];
    if (headline) {
      headerParas.push(
        makeParagraph([{ text: headline, bold: true, sizeHalfPt: baseSizeHalfPt + 2, color: accentHex }], {
          align: headerAlign,
          spaceBefore: 0,
          spaceAfter: 44,
        })
      );
    }
    if (contactItems.length > 0) {
      headerParas.push(
        makeParagraph([{ text: contactItems.join('  |  '), sizeHalfPt: metaSizeHalfPt, color: mutedHex }], {
          align: headerAlign,
          spaceBefore: 0,
          spaceAfter: 70,
        })
      );
    }

    if (avatarImage) {
      bodyBlocks.push(`<w:tbl>
      <w:tblPr>
        <w:tblW w:w="${FULL_CONTENT_WIDTH_DXA}" w:type="dxa"/>
        ${DOCX_NO_BORDERS_XML}
        <w:tblLayout w:type="fixed"/>
      </w:tblPr>
      <w:tblGrid>
        <w:gridCol w:w="8406"/>
        <w:gridCol w:w="1700"/>
      </w:tblGrid>
      <w:tr>
        <w:trPr><w:cantSplit/></w:trPr>
        <w:tc>
          <w:tcPr>
            <w:tcW w:w="8406" w:type="dxa"/>
            <w:tcMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar>
            <w:vAlign w:val="center"/>
          </w:tcPr>
          ${headerParas.join('\n          ')}
        </w:tc>
        <w:tc>
          <w:tcPr>
            <w:tcW w:w="1700" w:type="dxa"/>
            <w:tcMar><w:top w:w="0" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tcMar>
            <w:vAlign w:val="center"/>
          </w:tcPr>
          <w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:jc w:val="right"/></w:pPr>${buildAvatarDrawingRun(
            avatarImage,
            avatarRelId,
            760000,
            920000,
            normalized.layout.avatarShape
          )}</w:p>
        </w:tc>
      </w:tr>
    </w:tbl>`);
    } else {
      bodyBlocks.push(...headerParas);
    }

    for (const section of sections) {
      bodyBlocks.push(...(section.kind === 'extra' ? renderExtraSection(section)
        : renderSectionBlocks(section.key, { tabRightPos: FULL_CONTENT_WIDTH_DXA })));
    }
  }

  // ECMA-376 要求 <w:body> 内 </w:tbl> 后必须有至少一个 <w:p> 再接 <w:sectPr>
  if (bodyBlocks.length === 0 || bodyBlocks[bodyBlocks.length - 1].trim().endsWith('</w:tbl>')) {
    bodyBlocks.push('<w:p/>');
  }

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    ${bodyBlocks.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="850" w:right="900" w:bottom="850" w:left="900" w:header="450" w:footer="450" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const imageContentTypeEntry = avatarImage
    ? `\n  <Default Extension="${avatarImage.ext}" ContentType="${avatarImage.mimeType}"/>`
    : '';
  const documentRelsXml = avatarImage
    ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="${avatarRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/avatar.${avatarImage.ext}"/>
</Relationships>`
    : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`;

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const fileOptions = { date: new Date('2000-01-01T00:00:00Z'), createFolders: false };
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>${imageContentTypeEntry}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`,
    fileOptions,
  );
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    fileOptions,
  );
  zip.file('word/_rels/document.xml.rels', documentRelsXml, fileOptions);
  zip.file('word/document.xml', documentXml, fileOptions);
  if (avatarImage) {
    zip.file(`word/media/avatar.${avatarImage.ext}`, avatarImage.bytes, fileOptions);
  }

  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

export function exportAuditReportToMarkdown(
  doc: ResumeDocument,
  audit: import('../methodology/resumeAuditEngine').ResumeAuditReport
): string {
  const lines: string[] = [
    `# 简历诊断与岗位精准匹配审计单`,
    ``,
    `- **候选人**：${markdownInline(doc.basics.fullName || '未命名')}`,
    `- **目标岗位**：${markdownInline(doc.targetRole || '未指定')}`,
    `- **差异化策略画像**：${markdownInline(audit.appliedStrategySummary)}`,
    `- **综合评分**：${audit.overallScore} / 100（评级 ${audit.grade}）`,
    `- **预计篇幅填充率**：${audit.estimatedPageFillPercent}%`,
    ``,
    `## 一、六维健康度明细`,
    ...audit.dimensions.map(
      (d) => `- **${markdownInline(d.label)}**（权重 ${Math.round(d.weight * 100)}%）：${d.score}/100 — ${markdownInline(d.summary)}`
    ),
    ``,
    `## 二、目标 JD 三层关键词召回`,
    audit.jdMatch.hasTargetJd
      ? [
          `- 总体覆盖率：${audit.jdMatch.coverageRate}%（命中 ${audit.jdMatch.matchedKeywords.length}/${audit.jdMatch.extractedKeywords.length}）`,
          `- 正文实证命中：${
            audit.jdMatch.evidenceDetails
              .filter((e) => e.evidenceLevel === 'experience-proven')
              .map((e) => markdownInline(e.keyword))
              .join('、') || '无'
          }`,
          `- 仅技能栏提及：${
            audit.jdMatch.evidenceDetails
              .filter((e) => e.evidenceLevel === 'skills-only')
              .map((e) => markdownInline(e.keyword))
              .join('、') || '无'
          }`,
          `- 必备缺失词：${
            audit.jdMatch.evidenceDetails
              .filter((e) => e.tier === 'must-have' && e.evidenceLevel === 'missing')
              .map((e) => markdownInline(e.keyword))
              .join('、') || '无'
          }`,
        ].join('\n')
      : '- 未配置目标岗位 JD',
    ``,
    `## 三、优先级整改清单`,
    ...(audit.actionableChecklist.length > 0
      ? audit.actionableChecklist.map(
          (item, i) =>
            `${i + 1}. [${item.severity.toUpperCase()}][${markdownInline(item.module)}] ${markdownInline(item.message)}\n   - 指导方案：${markdownInline(item.fixHint)}`
        )
      : ['- 无高优先级硬伤，建议结合目标 JD 微调重点经历。']),
    ``,
    `## 四、逐条履历诊断`,
    ...audit.bulletDiagnostics.map(
      (b, i) =>
        `${i + 1}. (${b.score}分) **${markdownInline(b.parentTitle)}**：${markdownInline(b.text)}${
          b.issues.length > 0 ? `\n   - 问题：${b.issues.map(markdownInline).join('；')}` : ''
        }`
    ),
  ];
  return lines.join('\n') + '\n';
}

function enforceMappedJsonBudget(doc: ResumeDocument): void {
  let chars = 0;
  let items = 0;
  const count = (value: unknown, sourceFields: boolean): void => {
    if (value == null) return;
    if (typeof value === 'string') {
      items = enforceExtractedTextBudget(value, chars, items);
      chars += value.length;
      return;
    }
    enforceResumeImportBudget(chars, ++items);
    if (Array.isArray(value)) {
      for (const item of value) count(item, sourceFields);
    } else if (typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) {
        if (!sourceFields || (key !== 'id' && key !== 'methodologyTag')) count(item, sourceFields);
      }
    }
  };
  const en = doc.enTranslation;
  // The validated/mapped sections exclude binary inputs and duplicated import snapshots.
  count([doc.basics, doc.targetRole, doc.targetJd, doc.unmappedNotes, doc.experience, doc.projects,
    doc.education, doc.skills, doc.certifications, doc.customSections], true);
  count([doc.audienceProfile, doc.extensionBlocks, doc.evidenceRecords, doc.layout.sectionSlots, doc.preservedUnknownFields], false);
  count([en?.basics, en?.experience, en?.projects, en?.education, en?.skills, en?.certifications, en?.customSections], false);
  if (en?.glossary) for (const entry of Object.entries(en.glossary)) count(entry, false);
}

/** Private, complete application backup; never apply the sharing projection here. */
export function exportNativeResumeJson(doc: ResumeDocument): string {
  return JSON.stringify(migrateResumeDocument(doc), null, 2);
}

/**
 * Parses either a native resumemaker-pro JSON file or an open JSON Resume v1 file.
 * Avoids polluting imported resumes with stale targetRole / targetJd / headline from fallbackBase.
 */
export function importResumeJson(rawJsonText: string, fallbackBase?: ResumeDocument): ResumeDocument {
  const cleanedRaw = rawJsonText.replace(/^\uFEFF/, '').trim();
  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(cleanedRaw);
  } catch (err) {
    throw new Error(
      `JSON 文件格式无效，无法解析：${err instanceof Error ? err.message : '语法错误'}`
    );
  }

  const raw = parsedUnknown as Partial<ResumeDocument> | null;
  if (typeof raw?.basics?.fullName === 'string') {
    const native = migrateResumeDocument(parsedUnknown);
    enforceMappedJsonBudget(native);
    if (native.schemaVersion !== '2.0' && raw.targetProfile?.roleLevel === undefined) {
      const inferred = inferTargetProfileFromContent({
        headline: native.basics.headline, summary: native.basics.summary, experienceDates: native.experience,
      });
      native.targetProfile.roleLevel = raw.targetProfile?.careerStage === 'campus-intern' ? 'intern' : inferred.roleLevel;
    }
    return native;
  }

  // Fallback: detect open JSON Resume v1 structure
  if (
    typeof parsedUnknown === 'object' &&
    parsedUnknown !== null &&
    'basics' in parsedUnknown &&
    typeof (parsedUnknown as Record<string, unknown>).basics === 'object'
  ) {
    const jr = parsedUnknown as Partial<JsonResumeStandard>;
    const basicsObj = jr.basics;
    if (!basicsObj || typeof basicsObj.name !== 'string') {
      throw new Error('JSON 文件缺少 basics.name 或 basics.fullName 字段，无法识别为合法简历数据。');
    }
    const stringField = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback;
    const headline = stringField(basicsObj.label);
    const summary = stringField(basicsObj.summary);
    const rawRoleLevel = RoleLevelSchema.safeParse((parsedUnknown as Partial<ResumeDocument>).targetProfile?.roleLevel);

    const profiles = Array.isArray(basicsObj.profiles) ? basicsObj.profiles : [];
    const githubProfile = profiles.find((p) => /github/i.test(stringField(p?.network)));

    const workList = Array.isArray(jr.work) ? jr.work : [];
    const projectList = Array.isArray(jr.projects) ? jr.projects : [];
    const skillList = Array.isArray(jr.skills) ? jr.skills : [];
    const eduList = Array.isArray(jr.education) ? jr.education : [];
    const certList = Array.isArray(jr.certificates) ? jr.certificates : [];
    const pubList = Array.isArray(jr.publications) ? jr.publications : [];

    const customSectionMap = new Map<string, string[]>();
    const publicationEntries: ExtensionBlockEntry[] = [];
    for (const pub of pubList) {
      const rawName = stringField(pub?.name).trim();
      if (!rawName) continue;
      const venue = stringField(pub.publisher).trim();
      const year = stringField(pub.releaseDate).trim();
      const link = stringField(pub.url).trim();
      const summary = stringField(pub.summary).trim();
      const tagged = rawName.match(/^\[([^\]]+)\]\s*(.+)$/);
      if (tagged && !venue && !year && !link && !summary) {
        // Bracketed names without bibliographic details encode legacy custom sections.
        const title = tagged[1].trim();
        const list = customSectionMap.get(title) ?? [];
        list.push(tagged[2].trim());
        customSectionMap.set(title, list);
      } else {
        publicationEntries.push({ id: createStableId('imp-publication'), fields: {
          title: rawName, venue: venue || undefined, year: year || undefined, link: link || undefined, summary: summary || undefined,
        } });
      }
    }
    const customSections = Array.from(customSectionMap.entries()).map(([title, items]) => ({
      id: createStableId('imp-cs'),
      title,
      items,
    }));

    const experience = workList.map((w) => {
      const expId = createStableId('imp-exp');
      const rawHighlights = Array.isArray(w?.highlights) ? w.highlights.filter((x) => typeof x === 'string') : [];
      const summary = stringField(w?.summary);
      const position = stringField(w?.position, '职位');
      const bulletTexts =
        summary && !rawHighlights.includes(summary)
          ? [summary, ...rawHighlights]
          : rawHighlights;
      return {
        id: expId,
        company: stringField(w?.name, '未命名公司'),
        role: position,
        department: '',
        location: stringField(w?.location),
        employmentType: /(实习|intern)/i.test(position)
          ? ('internship' as const)
          : ('full-time' as const),
        startDate: stringField(w?.startDate),
        endDate: stringField(w?.endDate) || '至今',
        techStack: [],
        bullets: bulletTexts.map((text) => ({
          id: createStableId('imp-b'),
          text,
          methodologyTag: 'RAW' as const,
        })),
      };
    });

    const education = eduList.map((e) => ({
      id: createStableId('imp-edu'),
      school: stringField(e?.institution),
      degree: stringField(e?.studyType),
      major: stringField(e?.area),
      location: '',
      startDate: stringField(e?.startDate),
      endDate: stringField(e?.endDate),
      gpa: stringField(e?.score),
      honors: '',
    }));

    const converted: ResumeDocument = {
      schemaVersion: '1.1',
      id: createStableId('imported'),
      title: `${basicsObj.name} 的导入简历`,
      locale: fallbackBase?.locale ?? 'zh-CN',
      targetRole: headline,
      targetJd: '',
      targetProfile: DEFAULT_TARGET_PROFILE,
      importMeta: {
        sourceFileName: 'json-resume.json',
        sourceFormat: 'json',
        importedAt: new Date().toISOString(),
        parserEngine: 'json',
        rawText: cleanedRaw.slice(0, 12000),
        rawCharCount: cleanedRaw.length,
        mappedCoverageRate: 100,
        warnings: [],
      },
      customSections,
      extensionBlocks: publicationEntries.length ? [{
        id: createStableId('imp-publications'), kind: 'publications', kindVersion: 1, title: '发表论文与扩展成果', entries: publicationEntries,
      }] : [],
      unmappedNotes: '',
      updatedAt: new Date().toISOString(),
      basics: {
        fullName: basicsObj.name,
        headline,
        email: stringField(basicsObj.email),
        phone: stringField(basicsObj.phone),
        location: stringField(basicsObj.location?.city) || stringField(basicsObj.location?.region),
        website: stringField(basicsObj.url),
        github: stringField(githubProfile?.url) || stringField(githubProfile?.username),
        yearsOfExperience: '',
        summary,
      },
      experience,
      projects: projectList.map((p) => ({
        id: createStableId('imp-proj'),
        name: stringField(p?.name, '未命名项目'),
        role: Array.isArray(p?.roles) ? stringField(p.roles[0], '核心成员') : '核心成员',
        projectType: 'work' as const,
        link: stringField(p?.url),
        startDate: stringField(p?.startDate),
        endDate: stringField(p?.endDate),
        summary: stringField(p?.description),
        techStack: Array.isArray(p?.keywords) ? p.keywords.filter((k) => typeof k === 'string') : [],
        bullets: (Array.isArray(p?.highlights) ? p.highlights : [])
          .filter((t) => typeof t === 'string')
          .map((text) => ({
            id: createStableId('imp-pb'),
            text,
            methodologyTag: 'RAW' as const,
          })),
      })),
      skills: skillList.map((s) => ({
        id: createStableId('imp-sk'),
        category: stringField(s?.name, '技能分组'),
        items: Array.isArray(s?.keywords) ? s.keywords.filter((k) => typeof k === 'string') : [],
      })),
      education,
      certifications: certList.map((c) => stringField(c?.name)).filter(Boolean),
      layout: { ...(fallbackBase?.layout ?? LayoutPreferencesSchema.parse({})), sectionSlots: undefined },
    };

    enforceMappedJsonBudget(converted);
    const inferred = inferTargetProfileFromContent({ headline, summary, experienceDates: experience });
    return normalizeResumeDocument({
      ...converted,
      targetProfile: {
        ...DEFAULT_TARGET_PROFILE,
        careerStage: inferred.careerStage,
        roleCategory: inferred.roleCategory,
        roleSubcategory: inferred.roleSubcategory,
        roleLevel: rawRoleLevel.data ?? inferred.roleLevel,
      },
    });
  }

  throw new Error('不支持的 JSON 结构：请上传 resumemaker-pro 导出文件或标准 JSON Resume 文件。');
}

export const importFromJsonPayload = importResumeJson;
