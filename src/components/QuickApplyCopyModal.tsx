import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RiAlertLine,
  RiBriefcase4Line,
  RiCheckLine,
  RiClipboardLine,
  RiFileCopy2Line,
  RiFolder3Line,
  RiGraduationCapLine,
  RiImage2Line,
  RiLock2Line,
  RiShieldCheckLine,
  RiTimeLine,
  RiUser3Line,
} from '@remixicon/react';
import { Modal, ModalFooter, ModalHeader } from '@/components/base/modal/modal';
import { Tab, TabList, TabPanel, Tabs } from '@/components/base/tabs/tabs';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { Checkbox } from '@/components/base/checkbox/checkbox';
import { Radio, RadioGroup } from '@/components/base/radio/radio';
import { toast } from '@/components/base/toast/toast';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { getDomainDisplayLabel, getTrackDisplayLabel } from '@/components/HardGateReadinessCard';
import { useOptionalI18n } from '@/core/i18n';
import {
  channelDossierFields,
  normalizeDateToken,
  type ExperienceItem,
  type ResumeDocument,
  type ResumeLocale,
  type SubmissionTrackId,
} from '@/core/resumeSchema';
import { CONTRACT_METRIC_REGEX, METRIC_PLACEHOLDER_REGEX } from '@/methodology/methodologyContract';
import {
  buildChannelDraftCard,
  inferAudienceCoordinates,
  preloadDomainPack,
  resolvePolicySync,
} from '@/methodology/policy';
import { cx } from '@/utils/cx';

export interface QuickApplyCopyModalProps {
  isOpen: boolean;
  document: ResumeDocument;
  onClose: () => void;
}

const CLIPBOARD_ERROR_MESSAGE = {
  'zh-CN': '复制失败，当前浏览器限制了剪贴板权限，请手动选中复制',
  'en-US': 'Clipboard access was blocked. Select the text and copy it manually.',
};
const HAN_TEXT = /\p{Script=Han}/u;
const GREETING_LIMIT = 120;
const INSTITUTIONAL_SUMMARY_LIMIT = 300;
type QuickApplyChannel = 'domestic' | 'platform-card' | 'institutional' | 'overseas';
type QuickApplyTabKey = 'basics' | 'experience' | 'projects' | 'education-skills';
// The overseas pack is stricter than the existing plain-text export: missing translations
// leave fields empty instead of silently passing Chinese or bilingual values to the form.
type CopyLocale = ResumeLocale | 'overseas';

const INSTITUTIONAL_DOSSIER_META: ReadonlyArray<{
  key: (typeof channelDossierFields)['cn-institutional'][number];
  zh: string;
  en: string;
  ltr?: boolean;
}> = [
  { key: 'politicalStatus', zh: '政治面貌', en: 'Political status' },
  { key: 'nativePlace', zh: '籍贯 / 生源地', en: 'Native place' },
  { key: 'ethnicity', zh: '民族', en: 'Ethnicity' },
  { key: 'birthDate', zh: '出生年月', en: 'Date of birth', ltr: true },
  { key: 'gender', zh: '性别', en: 'Gender' },
  { key: 'maritalStatus', zh: '婚育状况', en: 'Marital status' },
  { key: 'photoSpecNote', zh: '证件照备注', en: 'ID photo note' },
];

const EMPLOYMENT_TYPE_LABELS: Record<
  NonNullable<ExperienceItem['employmentType']>,
  { zh: string; en: string }
> = {
  'full-time': { zh: '全职', en: 'Full-time' },
  internship: { zh: '实习', en: 'Internship' },
  'part-time': { zh: '兼职', en: 'Part-time' },
  freelance: { zh: '自由职业', en: 'Freelance' },
};

function englishReady(value: string): boolean {
  return !HAN_TEXT.test(value);
}

function resolveLocalizedStr(
  zh: string | undefined,
  en: string | undefined,
  locale: CopyLocale
): string {
  const cZh = (zh || '').trim();
  const cEn = (en || '').trim();
  if (locale === 'overseas') return englishReady(cEn) && cEn ? cEn : englishReady(cZh) ? cZh : '';
  if (locale === 'en-US') return cEn || cZh;
  if (locale === 'bilingual') {
    if (cZh && cEn && cEn.toLowerCase() !== cZh.toLowerCase()) {
      return `${cZh} / ${cEn}`;
    }
    return cZh || cEn;
  }
  return cZh;
}

function resolveLocalizedParagraph(
  zh: string | undefined,
  en: string | undefined,
  locale: CopyLocale
): string {
  const cZh = (zh || '').trim();
  const cEn = (en || '').trim();
  if (locale === 'overseas') return englishReady(cEn) && cEn ? cEn : englishReady(cZh) ? cZh : '';
  if (locale === 'en-US') return cEn || cZh;
  if (locale === 'bilingual') {
    if (cZh && cEn && cEn.toLowerCase() !== cZh.toLowerCase()) {
      return `${cZh}\n${cEn}`;
    }
    return cZh || cEn;
  }
  return cZh;
}

function resolveLocalizedStack(
  zh: string[] | undefined,
  en: string[] | undefined,
  locale: CopyLocale
): string[] {
  const zhItems = (zh || []).map((s) => s.trim()).filter(Boolean);
  const enItems = (en || []).map((s) => s.trim()).filter(Boolean);
  if (locale === 'overseas') {
    const englishItems = enItems.filter(englishReady);
    return englishItems.length ? englishItems : zhItems.filter(englishReady);
  }
  if (locale === 'en-US') return enItems.length > 0 ? enItems : zhItems;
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

function resolveLocalizedListByIndex(
  zh: string[] | undefined,
  en: string[] | undefined,
  locale: CopyLocale
): string[] {
  const zhItems = zh || [];
  const enItems = en || [];
  const count = locale === 'zh-CN' ? zhItems.length : Math.max(zhItems.length, enItems.length);
  const result: string[] = [];
  for (let idx = 0; idx < count; idx += 1) {
    const resolved = resolveLocalizedStr(zhItems[idx], enItems[idx], locale);
    if (resolved) result.push(resolved);
  }
  return result;
}

function resolveLocalizedDate(raw: string | undefined, locale: CopyLocale): string {
  const trimmed = (raw || '').trim();
  const canonical = normalizeDateToken(trimmed);
  if (canonical === '至今') {
    if (locale === 'en-US' || locale === 'overseas') return 'Present';
    if (locale === 'bilingual') return '至今 / Present';
    return trimmed === '至今' ? '至今' : trimmed;
  }
  if (locale === 'overseas') return englishReady(canonical) ? canonical : '';
  return trimmed;
}

function formatLocalizedDateRange(
  startDate: string | undefined,
  endDate: string | undefined,
  locale: CopyLocale
): string {
  const start = resolveLocalizedDate(startDate, locale);
  const end = resolveLocalizedDate(endDate, locale);
  if (start && end) return `${start} - ${end}`;
  return start || end;
}

function sanitizeSingleLineProjectUrl(raw: string | undefined, locale: CopyLocale): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/[\r\n\u0000-\u001F\u007F\s]/.test(trimmed)) return '';
  if (locale === 'overseas' && !englishReady(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    if (!parsed.hostname) return '';
    return trimmed;
  } catch {
    return '';
  }
}

function resolveTargetHeadline(doc: ResumeDocument, locale: CopyLocale): string {
  const zhHeadline = (doc.targetRole || doc.basics.headline || '').trim();
  const enHeadline = (doc.enTranslation?.basics?.headline || '').trim();
  if (locale === 'en-US') return enHeadline || zhHeadline;
  return resolveLocalizedStr(zhHeadline, enHeadline, locale);
}

function getDefaultSkillCategory(locale: ResumeLocale): string {
  if (locale === 'en-US') return 'Skills';
  if (locale === 'bilingual') return '专业技能 / Skills';
  return '专业技能';
}

function getDefaultCustomSectionTitle(locale: ResumeLocale): string {
  if (locale === 'en-US') return 'Additional Information';
  if (locale === 'bilingual') return '扩展模块 / Additional Information';
  return '扩展模块';
}

interface ResolvedQuickApplyData {
  locale: ResumeLocale;
  basics: {
    fullName: string;
    targetHeadline: string;
    phone: string;
    email: string;
    location: string;
    yearsOfExperience: string;
    github: string;
    website: string;
    summary: string;
  };
  experience: Array<{
    id: string;
    company: string;
    role: string;
    department: string;
    location: string;
    employmentType: NonNullable<ExperienceItem['employmentType']>;
    dateRange: string;
    techStack: string[];
    bullets: string[];
    responsibilities: string;
  }>;
  projects: Array<{
    id: string;
    name: string;
    role: string;
    dateRange: string;
    link: string;
    summary: string;
    techStack: string[];
    bullets: string[];
    fullDescription: string;
  }>;
  education: Array<{
    id: string;
    school: string;
    degree: string;
    major: string;
    location: string;
    dateRange: string;
    gpa: string;
    honors: string;
  }>;
  skills: Array<{
    id: string;
    category: string;
    items: string[];
    line: string;
  }>;
  certifications: string[];
  customSections: Array<{
    id: string;
    title: string;
    items: string[];
    body: string;
  }>;
}

function resolveQuickApplyData(
  doc: ResumeDocument,
  channel?: QuickApplyChannel | null,
  preferEnglishInCard = false,
): ResolvedQuickApplyData {
  const locale: ResumeLocale =
    channel === 'overseas'
      ? 'en-US'
      : channel === 'domestic'
        ? 'zh-CN'
        : channel === 'platform-card' || channel === 'institutional'
          ? preferEnglishInCard
            ? 'en-US'
            : 'zh-CN'
          : doc.locale || 'zh-CN';
  const contentLocale: CopyLocale =
    channel === 'overseas' || (preferEnglishInCard && (channel === 'platform-card' || channel === 'institutional'))
      ? 'overseas'
      : locale;
  const en = doc.enTranslation;
  const defaultSkillCat = getDefaultSkillCategory(locale);
  const defaultCustomTitle = getDefaultCustomSectionTitle(locale);

  const basics = {
    fullName: resolveLocalizedStr(doc.basics.fullName, en?.basics?.fullName, contentLocale),
    targetHeadline: resolveTargetHeadline(doc, contentLocale),
    phone: (doc.basics.phone || '').trim(),
    email: (doc.basics.email || '').trim(),
    location: resolveLocalizedStr(doc.basics.location, en?.basics?.location, contentLocale),
    yearsOfExperience: resolveLocalizedStr(
      doc.basics.yearsOfExperience,
      en?.basics?.yearsOfExperience,
      contentLocale
    ),
    github: (doc.basics.github || '').trim(),
    website: (doc.basics.website || '').trim(),
    summary: resolveLocalizedParagraph(doc.basics.summary, en?.basics?.summary, contentLocale),
  };

  const experience = doc.experience.map((exp) => {
    const enExp = en?.experience?.[exp.id];
    const bullets = exp.bullets
      .map((b) => resolveLocalizedParagraph(b.text, enExp?.bullets?.[b.id], contentLocale))
      .filter(Boolean);
    const responsibilities = bullets.map((text, idx) => `${idx + 1}. ${text}`).join('\n');
    return {
      id: exp.id,
      company: resolveLocalizedStr(exp.company, enExp?.company, contentLocale),
      role: resolveLocalizedStr(exp.role, enExp?.role, contentLocale),
      department: resolveLocalizedStr(exp.department, enExp?.department, contentLocale),
      location: resolveLocalizedStr(exp.location, enExp?.location, contentLocale),
      employmentType: exp.employmentType || 'full-time',
      dateRange: formatLocalizedDateRange(exp.startDate, exp.endDate, contentLocale),
      techStack: resolveLocalizedStack(exp.techStack, enExp?.techStack, contentLocale),
      bullets,
      responsibilities,
    };
  });

  const projects = doc.projects.map((proj) => {
    const enProj = en?.projects?.[proj.id];
    const summary = resolveLocalizedParagraph(proj.summary, enProj?.summary, contentLocale);
    const bullets = proj.bullets
      .map((b) => resolveLocalizedParagraph(b.text, enProj?.bullets?.[b.id], contentLocale))
      .filter(Boolean);
    const fullDescription = [
      summary,
      ...bullets.map((text, idx) => `${idx + 1}. ${text}`),
    ]
      .filter(Boolean)
      .join('\n');
    return {
      id: proj.id,
      name: resolveLocalizedStr(proj.name, enProj?.name, contentLocale),
      role: resolveLocalizedStr(proj.role, enProj?.role, contentLocale),
      dateRange: formatLocalizedDateRange(proj.startDate, proj.endDate, contentLocale),
      link: sanitizeSingleLineProjectUrl(proj.link, contentLocale),
      summary,
      techStack: resolveLocalizedStack(proj.techStack, enProj?.techStack, contentLocale),
      bullets,
      fullDescription,
    };
  });

  const education = doc.education.map((edu) => {
    const enEdu = en?.education?.[edu.id];
    return {
      id: edu.id,
      school: resolveLocalizedStr(edu.school, enEdu?.school, contentLocale),
      degree: resolveLocalizedStr(edu.degree, enEdu?.degree, contentLocale),
      major: resolveLocalizedStr(edu.major, enEdu?.major, contentLocale),
      location: resolveLocalizedStr(edu.location, enEdu?.location, contentLocale),
      dateRange: formatLocalizedDateRange(edu.startDate, edu.endDate, contentLocale),
      gpa: resolveLocalizedStr(edu.gpa, enEdu?.gpa, contentLocale),
      honors: resolveLocalizedStr(edu.honors, enEdu?.honors, contentLocale),
    };
  });

  const skills = doc.skills
    .map((group) => {
      const enSkill = en?.skills?.[group.id];
      const category = resolveLocalizedStr(group.category, enSkill?.category, contentLocale);
      const items = resolveLocalizedStack(group.items, enSkill?.items, contentLocale);
      const displayCategory = category || defaultSkillCat;
      return {
        id: group.id,
        category: displayCategory,
        items,
        line: `${displayCategory}: ${items.join(', ')}`,
      };
    })
    .filter((group) => contentLocale !== 'overseas' || group.items.length > 0);

  const certifications = resolveLocalizedListByIndex(
    doc.certifications,
    en?.certifications,
    contentLocale
  );

  const customSections = (doc.customSections || [])
    .map((section) => {
      const enSection = en?.customSections?.[section.id];
      const title =
        resolveLocalizedStr(section.title, enSection?.title, contentLocale) || defaultCustomTitle;
      const items = resolveLocalizedListByIndex(section.items, enSection?.items, contentLocale);
      return {
        id: section.id,
        title,
        items,
        body: items.join('\n'),
      };
    })
    .filter((section) =>
      contentLocale === 'overseas'
        ? section.items.length > 0
        : section.items.length > 0 || Boolean(section.title.trim())
    );

  return {
    locale,
    basics,
    experience,
    projects,
    education,
    skills,
    certifications,
    customSections,
  };
}

function buildDomesticGreeting(resolved: ResolvedQuickApplyData): string {
  const skills = [...new Set([
    ...resolved.skills.flatMap((group) => group.items),
    ...resolved.experience.flatMap((entry) => entry.techStack),
    ...resolved.projects.flatMap((entry) => entry.techStack),
  ])].slice(0, 3);
  const statelessPlaceholderRegex = new RegExp(METRIC_PLACEHOLDER_REGEX.source);
  const evidence = [...resolved.experience, ...resolved.projects]
    .flatMap((entry) => entry.bullets)
    .filter((bullet) => !statelessPlaceholderRegex.test(bullet))
    .flatMap((bullet) => bullet.split(/(?<=[。！？!?])|(?<=\.)\s+|[\r\n]+/))
    .map((sentence) => sentence.trim())
    .filter((sentence) => /\d/.test(sentence) && CONTRACT_METRIC_REGEX.test(sentence));

  // Prefer an intact evidence sentence. Cutting a number or its context can change the claim.
  let skillsOnly = '';
  for (let count = skills.length; count >= 0; count -= 1) {
    const intro = count ? `您好！我的核心技能：${skills.slice(0, count).join('、')}。` : '您好！';
    if (intro.length > GREETING_LIMIT) continue;
    const result = evidence.find((sentence) => intro.length + sentence.length <= GREETING_LIMIT);
    if (result) return intro + result;
    if (count && !skillsOnly) skillsOnly = intro;
  }
  return skillsOnly;
}

function buildEnglishBoundedText(limit: number, sentences: readonly string[]): string {
  let result = '';
  for (const raw of sentences) {
    const text = raw.trim();
    if (!text || HAN_TEXT.test(text)) continue;
    const complete = /[.!?]$/.test(text) ? text : `${text}.`;
    const candidate = result ? `${result} ${complete}` : complete;
    if (candidate.length <= limit) result = candidate;
  }
  return result;
}

function buildEnglishPlatformGreeting(resolved: ResolvedQuickApplyData): string {
  const role = resolved.basics.targetHeadline.trim();
  const intro = role && englishReady(role)
    ? `Hi, I am interested in the ${role} role.`
    : 'Hi, I am interested in this role.';
  const evidence = [...resolved.experience, ...resolved.projects]
    .flatMap((entry) => entry.bullets)
    .filter((bullet) => englishReady(bullet) && /\d/.test(bullet))
    .map((bullet) => bullet.trim());
  const bestEvidence = evidence.find((sentence) => `${intro} ${sentence}`.length <= GREETING_LIMIT);
  if (bestEvidence) return `${intro} ${bestEvidence}`;
  const closing = 'Happy to connect when convenient.';
  return buildEnglishBoundedText(GREETING_LIMIT, [intro, closing]) || intro.slice(0, GREETING_LIMIT);
}

function buildEnglishInstitutionalSummary(resolved: ResolvedQuickApplyData): string {
  const role = resolved.basics.targetHeadline.trim();
  const intro = role && englishReady(role)
    ? `Submitting application materials for ${role}.`
    : 'Submitting application materials for review.';
  const bullets = resolved.experience
    .flatMap((entry) => entry.bullets)
    .filter(englishReady)
    .slice(0, 3);
  return buildEnglishBoundedText(INSTITUTIONAL_SUMMARY_LIMIT, [
    intro,
    englishReady(resolved.basics.summary) ? resolved.basics.summary : '',
    ...bullets,
  ]);
}

function localizeTenureValue(raw: string | undefined, isEn: boolean): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (!isEn) return trimmed;
  const match = trimmed.match(/^(\d+)\s*个月全职经历$/);
  if (match) return `${match[1]} months full-time`;
  return englishReady(trimmed) ? trimmed : '';
}

function localizeCredentialList(raw: string | undefined, isEn: boolean): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (!isEn) return trimmed;
  const cleaned = trimmed.replace(/（[^）]*请核验）/g, ' (verify status)');
  return englishReady(cleaned) ? cleaned : '';
}

function formatDossierValueForLocale(raw: string | undefined, isEn: boolean): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (!isEn) return trimmed;
  if (englishReady(trimmed)) return trimmed;
  const knownEnMap: Record<string, string> = {
    中共党员: 'CPC Member',
    中共正式党员: 'CPC Member',
    中共预备党员: 'CPC Probationary Member',
    共青团员: 'Youth League Member',
    群众: 'Non-affiliated',
    男: 'Male',
    女: 'Female',
    汉族: 'Han',
    已婚: 'Married',
    未婚: 'Single',
    已婚已育: 'Married with children',
    已婚未育: 'Married',
  };
  return knownEnMap[trimmed] ?? '';
}

/**
 * Copies text with Clipboard API first and falls back to execCommand for restricted contexts.
 */
async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback to execCommand below when clipboard permissions are denied
    }
  }
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return ok;
}

export function buildSkillsPlainText(doc: ResumeDocument): string {
  const resolved = resolveQuickApplyData(doc);
  return resolved.skills.map((s) => s.line).join('\n');
}

export function buildFullPlainTextResume(doc: ResumeDocument): string {
  return formatFullPlainTextResume(resolveQuickApplyData(doc));
}

function formatFullPlainTextResume(resolved: ResolvedQuickApplyData): string {
  const { locale } = resolved;
  const sections: string[] = [];

  const labels =
    locale === 'en-US'
      ? {
          basicSection: '[Basic Info]',
          name: 'Name',
          targetRole: 'Target Role',
          phone: 'Phone',
          email: 'Email',
          location: 'Location',
          years: 'Experience',
          website: 'Website',
          summarySection: '[Summary]',
          experienceSection: '[Experience]',
          projectsSection: '[Projects]',
          techStack: 'Tech Stack',
          educationSection: '[Education]',
          honors: 'Honors',
          skillsSection: '[Skills]',
          certificationsSection: '[Certifications]',
          formatCustomHeading: (title: string) => `[${title}]`,
        }
      : locale === 'bilingual'
        ? {
            basicSection: '【基本信息 / Basic Info】',
            name: '姓名 / Name',
            targetRole: '求职意向 / Target Role',
            phone: '手机 / Phone',
            email: '邮箱 / Email',
            location: '城市 / Location',
            years: '年限/届别 / Experience',
            website: '个人主页 / Website',
            summarySection: '【个人优势 / Summary】',
            experienceSection: '【工作经历 / Experience】',
            projectsSection: '【项目经历 / Projects】',
            techStack: '技术栈 / Tech Stack',
            educationSection: '【教育背景 / Education】',
            honors: '荣誉 / Honors',
            skillsSection: '【专业技能 / Skills】',
            certificationsSection: '【证书荣誉 / Certifications】',
            formatCustomHeading: (title: string) => `【${title}】`,
          }
        : {
            basicSection: '【基本信息】',
            name: '姓名',
            targetRole: '求职意向',
            phone: '手机',
            email: '邮箱',
            location: '城市',
            years: '年限/届别',
            website: '个人主页',
            summarySection: '【个人优势】',
            experienceSection: '【工作经历】',
            projectsSection: '【项目经历】',
            techStack: '技术栈',
            educationSection: '【教育背景】',
            honors: '荣誉',
            skillsSection: '【专业技能】',
            certificationsSection: '【证书荣誉】',
            formatCustomHeading: (title: string) => `【${title}】`,
          };

  const basicLines = [
    resolved.basics.fullName ? `${labels.name}: ${resolved.basics.fullName}` : '',
    resolved.basics.targetHeadline ? `${labels.targetRole}: ${resolved.basics.targetHeadline}` : '',
    resolved.basics.phone ? `${labels.phone}: ${resolved.basics.phone}` : '',
    resolved.basics.email ? `${labels.email}: ${resolved.basics.email}` : '',
    resolved.basics.location ? `${labels.location}: ${resolved.basics.location}` : '',
    resolved.basics.yearsOfExperience ? `${labels.years}: ${resolved.basics.yearsOfExperience}` : '',
    resolved.basics.github ? `GitHub: ${resolved.basics.github}` : '',
    resolved.basics.website ? `${labels.website}: ${resolved.basics.website}` : '',
  ].filter(Boolean);
  if (basicLines.length > 0) {
    sections.push(`${labels.basicSection}\n${basicLines.join('\n')}`);
  }

  if (resolved.basics.summary) {
    sections.push(`${labels.summarySection}\n${resolved.basics.summary}`);
  }

  if (resolved.experience.length > 0) {
    const expBlocks = resolved.experience.map((exp) => {
      const header = [exp.company, exp.role, exp.department, exp.location, exp.dateRange]
        .filter(Boolean)
        .join(' | ');
      const stack =
        exp.techStack.length > 0 ? `${labels.techStack}: ${exp.techStack.join(', ')}` : '';
      return [header, stack, exp.responsibilities].filter(Boolean).join('\n');
    });
    sections.push(`${labels.experienceSection}\n${expBlocks.join('\n\n')}`);
  }

  if (resolved.projects.length > 0) {
    const projBlocks = resolved.projects.map((proj) => {
      const header = [proj.name, proj.role, proj.dateRange].filter(Boolean).join(' | ');
      const stack =
        proj.techStack.length > 0 ? `${labels.techStack}: ${proj.techStack.join(', ')}` : '';
      return [header, proj.link, stack, proj.fullDescription].filter(Boolean).join('\n');
    });
    sections.push(`${labels.projectsSection}\n${projBlocks.join('\n\n')}`);
  }

  if (resolved.education.length > 0) {
    const eduLines = resolved.education.map((edu) =>
      [
        edu.school,
        edu.degree,
        edu.major,
        edu.location,
        edu.dateRange,
        edu.gpa ? `GPA: ${edu.gpa}` : '',
        edu.honors ? `${labels.honors}: ${edu.honors}` : '',
      ]
        .filter(Boolean)
        .join(' | ')
    );
    sections.push(`${labels.educationSection}\n${eduLines.join('\n')}`);
  }

  const skillsText = resolved.skills.map((s) => s.line).join('\n');
  if (skillsText) {
    sections.push(`${labels.skillsSection}\n${skillsText}`);
  }

  if (resolved.certifications.length > 0) {
    sections.push(`${labels.certificationsSection}\n${resolved.certifications.join('\n')}`);
  }

  for (const custom of resolved.customSections) {
    if (custom.items.length === 0) continue;
    sections.push(`${labels.formatCustomHeading(custom.title)}\n${custom.items.join('\n')}`);
  }

  return sections.join('\n\n');
}

interface CopyFieldRowProps {
  fieldKey: string;
  label: string;
  value: string;
  multiline?: boolean;
  ltr?: boolean;
  isCopied: boolean;
  onCopy: (key: string, value: string) => void;
  isEn: boolean;
  englishFields?: boolean;
  scope?: string;
  copyName?: string;
  valueLanguage?: ResumeLocale;
}

function formatCopyButtonAriaLabel(params: {
  action: string;
  scope?: string;
  copyName: string;
  isEn: boolean;
  englishFields: boolean;
}): string {
  const { action, scope, copyName, isEn, englishFields } = params;
  if (isEn) {
    return `${action} ${scope ? `${scope}: ` : ''}${copyName}`;
  }
  if (englishFields) {
    return `${action} ${scope ? `${scope} · ` : ''}${copyName}`;
  }
  const prefix = `${action}${scope ?? ''}`;
  if (/[A-Za-z0-9]$/.test(prefix) && /^[A-Za-z0-9]/.test(copyName)) {
    return `${prefix} ${copyName}`;
  }
  return `${prefix}${copyName}`;
}

const CopyFieldRow: React.FC<CopyFieldRowProps> = ({
  fieldKey,
  label,
  value,
  multiline = false,
  ltr = false,
  isCopied,
  onCopy,
  isEn,
  englishFields = false,
  scope,
  copyName = label,
  valueLanguage,
}) => {
  const trimmed = value.trim();
  const isEmpty = !trimmed;
  const action = isEn ? (isCopied ? 'Copied' : 'Copy') : (isCopied ? '已复制' : '复制');
  const ariaLabel = formatCopyButtonAriaLabel({
    action,
    scope,
    copyName,
    isEn,
    englishFields,
  });
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-separator-border bg-background-primary-default p-3">
      <div className="min-w-0 flex-1">
        <div className="text-caption-1-medium text-text-tertiary">{label}</div>
        <div
          lang={!isEmpty ? valueLanguage : undefined}
          dir={ltr ? 'ltr' : undefined}
          className={cx(
            'mt-1 text-body-2-regular',
            multiline ? 'whitespace-pre-wrap break-words' : 'truncate',
            isEmpty ? 'text-text-placeholder' : 'text-text-primary'
          )}
        >
          {isEmpty ? (isEn ? 'Not provided' : '未填写') : trimmed}
        </div>
      </div>
      <Button
        variant={isCopied ? 'primary' : 'secondary'}
        size="xs"
        leadingIcon={isCopied ? RiCheckLine : RiFileCopy2Line}
        disabled={isEmpty}
        aria-label={ariaLabel}
        onClick={() => onCopy(fieldKey, trimmed)}
        className="shrink-0"
      >
        {action}
      </Button>
    </div>
  );
};

/**
 * Structured 4-channel copy workbench with explicit opt-in consent for private dossier fields.
 */
export const QuickApplyCopyModal: React.FC<QuickApplyCopyModalProps> = ({
  isOpen,
  document: doc,
  onClose,
}) => {
  const uiLocale = useOptionalI18n()?.locale;
  const isEn = uiLocale === 'en-US';
  const [selectedChannel, setSelectedChannel] = useState<QuickApplyChannel | null>(null);
  const [activeTab, setActiveTab] = useState<QuickApplyTabKey>('basics');
  const [allowPlatformDossier, setAllowPlatformDossier] = useState(false);
  const [allowInstitutionalDossier, setAllowInstitutionalDossier] = useState(false);
  const [allowOverseasDossier, setAllowOverseasDossier] = useState(false);
  const [packLoadVersion, setPackLoadVersion] = useState(0);

  // Standalone callers without an app locale continue using the résumé's locale for values.
  const channel: QuickApplyChannel | null =
    selectedChannel ?? (uiLocale ? (isEn ? 'overseas' : 'domestic') : null);
  const englishFields = channel === 'overseas';
  // Keep Chinese field labels on Domestic Enterprise even in EN UI (for CN web forms),
  // while keeping EN UI chrome 100% English on Overseas, BOSS/Liepin Card, and Institutional forms.
  const useEnglishFieldLabels = englishFields || (isEn && channel !== 'domestic');
  const preferEnglishCardContent = isEn && (channel === 'platform-card' || channel === 'institutional');

  const [copyStatus, setCopyStatus] = useState<{ key: string; channel: QuickApplyChannel | null } | null>(null);
  const copiedKey = copyStatus?.channel === channel ? copyStatus.key : null;
  const isMountedRef = useRef(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollFade = useScrollFade();

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  // Reset one-time private dossier authorizations whenever modal closes or document switches.
  useEffect(() => {
    if (!isOpen) {
      setAllowPlatformDossier(false);
      setAllowInstitutionalDossier(false);
      setAllowOverseasDossier(false);
    }
  }, [isOpen]);

  useEffect(() => {
    setAllowPlatformDossier(false);
    setAllowInstitutionalDossier(false);
    setAllowOverseasDossier(false);
    setCopyStatus(null);
  }, [doc.id]);

  const audience = useMemo(() => inferAudienceCoordinates(doc), [doc]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void preloadDomainPack(audience.domainFamily).then(() => {
      if (!cancelled) {
        setPackLoadVersion((v) => v + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, audience.domainFamily]);

  const dossierOptInIds = useMemo(
    () =>
      (doc.extensionBlocks ?? [])
        .filter((block) => block.kind === 'channel-dossier')
        .flatMap((block) => [block.id, ...block.entries.map((entry) => entry.id)]),
    [doc.extensionBlocks],
  );

  const hasStrictlyPrivateDossier = useMemo(
    () =>
      (doc.extensionBlocks ?? []).some(
        (block) =>
          block.kind === 'channel-dossier' &&
          (block.visibility === 'private' ||
            block.entries.some((entry) => entry.visibility === 'private')),
      ),
    [doc.extensionBlocks],
  );

  const activeTrackId: SubmissionTrackId =
    channel === 'platform-card'
      ? 'cn-platform-card'
      : channel === 'institutional'
        ? 'cn-institutional'
        : channel === 'overseas'
          ? 'international-en'
          : 'cn-ats-resume';

  const activePolicy = useMemo(() => {
    void packLoadVersion;
    return resolvePolicySync({
      domainFamily: audience.domainFamily,
      secondaryDomainFamily: audience.secondaryDomainFamily,
      careerStage: audience.careerStage,
      submissionTrack: activeTrackId,
      states: audience.states,
      postingPolicy: doc.targetJd.trim() ? { jd: doc.targetJd } : undefined,
    });
  }, [audience, activeTrackId, doc.targetJd, packLoadVersion]);

  const activeAllowOptInIds = useMemo<readonly string[] | undefined>(() => {
    if (channel === 'platform-card' && allowPlatformDossier) return dossierOptInIds;
    if (channel === 'institutional' && allowInstitutionalDossier) return dossierOptInIds;
    if (channel === 'overseas' && allowOverseasDossier) return dossierOptInIds;
    return undefined;
  }, [
    channel,
    allowPlatformDossier,
    allowInstitutionalDossier,
    allowOverseasDossier,
    dossierOptInIds,
  ]);

  const channelCard = useMemo(
    () =>
      buildChannelDraftCard(
        doc,
        activePolicy,
        activeAllowOptInIds ? { allowOptInIds: activeAllowOptInIds } : undefined,
      ),
    [doc, activePolicy, activeAllowOptInIds],
  );

  const handleCopy = useCallback(async (key: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    if (!isMountedRef.current) return;
    if (!ok) {
      toast.error(CLIPBOARD_ERROR_MESSAGE[uiLocale ?? 'zh-CN']);
      return;
    }
    setCopyStatus({ key, channel });
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      if (!isMountedRef.current) return;
      setCopyStatus(null);
    }, 2000);
  }, [channel, uiLocale]);

  const resetScroll = () => {
    if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
    scrollFade.reset();
  };

  const resolved = useMemo(
    () => resolveQuickApplyData(doc, channel, preferEnglishCardContent),
    [doc, channel, preferEnglishCardContent],
  );
  const domesticGreeting = useMemo(
    () => (channel === 'domestic' ? buildDomesticGreeting(resolved) : ''),
    [channel, resolved],
  );
  const platformGreeting = useMemo(() => {
    if (channel !== 'platform-card') return '';
    if (isEn) {
      return buildEnglishPlatformGreeting(resolved);
    }
    return channelCard.greeting || buildDomesticGreeting(resolved);
  }, [channel, channelCard.greeting, isEn, resolved]);

  const institutionalSummary = useMemo(() => {
    if (channel !== 'institutional') return '';
    if (isEn) {
      return buildEnglishInstitutionalSummary(resolved);
    }
    return channelCard.summary || '';
  }, [channel, channelCard.summary, isEn, resolved]);

  const institutionalTimelineState = useMemo(() => {
    if (channel !== 'institutional') return null;
    const joinedHints = channelCard.hints.join(' ');
    if (joinedHints.includes('补齐学习与工作经历')) {
      return {
        status: 'incomplete' as const,
        chipColor: 'orange' as const,
        chipLabel: isEn ? 'Dates incomplete' : '起止年月待补齐',
        hint: isEn
          ? 'Complete start and end months across education and work history to verify timeline continuity.'
          : '请补齐学习与工作经历的起止年月，核对时间轴。',
      };
    }
    if (joinedHints.includes('时间轴有空档')) {
      return {
        status: 'gap' as const,
        chipColor: 'orange' as const,
        chipLabel: isEn ? 'Timeline gap detected' : '检出时间轴空档',
        hint: isEn
          ? 'A gap was detected in your education/work timeline. Verify dates against the official posting and explain truthfully.'
          : '学习与工作时间轴有空档，请按公告核对并据实补充。',
      };
    }
    return {
      status: 'contiguous' as const,
      chipColor: 'lime' as const,
      chipLabel: isEn ? 'Timeline contiguous' : '时间轴连贯',
      hint: isEn
        ? 'Verify education and work timeline continuity and confirm any overlapping periods.'
        : '请核对学习与工作时间轴的连贯性，并确认并行经历的实际情况。',
    };
  }, [channel, channelCard.hints, isEn]);

  const institutionalTimelineEntries = useMemo(() => {
    if (channel !== 'institutional') return [];
    if (!isEn) return channelCard.timeline ?? [];
    return [
      ...resolved.education.map((edu) => ({
        label: edu.school || 'Education',
        dateRange: edu.dateRange,
      })),
      ...resolved.experience.map((exp) => ({
        label: [exp.company, exp.role].filter(Boolean).join(' / ') || 'Experience',
        dateRange: exp.dateRange,
      })),
    ].filter((entry) => entry.label || entry.dateRange);
  }, [channel, channelCard.timeline, isEn, resolved.education, resolved.experience]);

  const fullPlainText = useMemo(() => formatFullPlainTextResume(resolved), [resolved]);
  const allSkillsPlainText = useMemo(
    () => resolved.skills.map((s) => s.line).join('\n'),
    [resolved.skills]
  );
  const allCertificationsPlainText = useMemo(
    () => resolved.certifications.join('\n'),
    [resolved.certifications]
  );

  const basicFields = useMemo(
    () => [
      { key: 'basics-fullName', label: useEnglishFieldLabels ? 'Full name' : '姓名', value: resolved.basics.fullName, ltr: false },
      { key: 'basics-phone', label: useEnglishFieldLabels ? 'Phone number' : '手机号', value: resolved.basics.phone, ltr: true },
      { key: 'basics-email', label: useEnglishFieldLabels ? 'Email' : '电子邮箱', value: resolved.basics.email, ltr: true },
      { key: 'basics-location', label: useEnglishFieldLabels ? 'Current location' : '现居城市', value: resolved.basics.location, ltr: false },
      {
        key: 'basics-years',
        label: useEnglishFieldLabels ? 'Years of experience' : '工作年限/届别',
        value: resolved.basics.yearsOfExperience,
        ltr: false,
      },
      {
        key: 'basics-target',
        label: useEnglishFieldLabels ? 'Target role' : '求职意向',
        value: resolved.basics.targetHeadline,
        ltr: false,
      },
      { key: 'basics-github', label: 'GitHub', value: resolved.basics.github, ltr: true },
      { key: 'basics-website', label: useEnglishFieldLabels ? 'Website' : '个人主页', value: resolved.basics.website, ltr: true },
    ],
    [useEnglishFieldLabels, resolved.basics]
  );

  const educationSkillsCount =
    resolved.education.length +
    resolved.skills.length +
    (resolved.certifications.length > 0 ? 1 : 0) +
    resolved.customSections.filter((s) => s.items.length > 0).length;

  const platformOptInFields = useMemo(() => {
    if (channel !== 'platform-card' || !allowPlatformDossier) return [];
    const items: Array<{ key: string; label: string; value: string; ltr?: boolean }> = [];
    const expectedSalary = formatDossierValueForLocale(channelCard.fields.expectedSalary, isEn);
    const earliestStartDate = formatDossierValueForLocale(channelCard.fields.earliestStartDate, isEn);
    if (expectedSalary) {
      items.push({
        key: 'platform-expected-salary',
        label: isEn ? 'Expected salary' : '期望薪资',
        value: expectedSalary,
        ltr: true,
      });
    }
    if (earliestStartDate) {
      items.push({
        key: 'platform-earliest-start',
        label: isEn ? 'Earliest start date' : '最快到岗时间',
        value: earliestStartDate,
        ltr: true,
      });
    }
    return items;
  }, [channel, allowPlatformDossier, channelCard.fields.expectedSalary, channelCard.fields.earliestStartDate, isEn]);

  const institutionalOptInFields = useMemo(() => {
    if (channel !== 'institutional' || !allowInstitutionalDossier) return [];
    return INSTITUTIONAL_DOSSIER_META.flatMap((meta) => {
      const value = formatDossierValueForLocale(channelCard.fields[meta.key], isEn);
      if (!value) return [];
      return [
        {
          key: `inst-dossier-${meta.key}`,
          label: isEn ? meta.en : meta.zh,
          value,
          ltr: meta.ltr,
        },
      ];
    });
  }, [channel, allowInstitutionalDossier, channelCard.fields, isEn]);

  const overseasOptInFields = useMemo(() => {
    if (channel !== 'overseas' || !allowOverseasDossier) return [];
    const items: Array<{ key: string; label: string; value: string; ltr?: boolean }> = [];
    const linkedinUrl = (channelCard.fields.linkedinUrl || '').trim();
    const workAuth = (channelCard.fields.workAuthorization || '').trim();
    if (linkedinUrl && englishReady(linkedinUrl)) {
      items.push({
        key: 'overseas-linkedin',
        label: 'LinkedIn',
        value: linkedinUrl,
        ltr: true,
      });
    }
    if (workAuth && englishReady(workAuth)) {
      items.push({
        key: 'overseas-work-auth',
        label: 'Work authorization',
        value: workAuth,
        ltr: true,
      });
    }
    return items;
  }, [channel, allowOverseasDossier, channelCard.fields.linkedinUrl, channelCard.fields.workAuthorization]);

  const channelTags = useMemo(() => {
    if (!isEn) return channelCard.tags;
    return channelCard.tags.filter(englishReady);
  }, [channelCard.tags, isEn]);

  const uiLocaleResolved: 'zh-CN' | 'en-US' = isEn ? 'en-US' : 'zh-CN';
  const activeDomainLabel = getDomainDisplayLabel(audience.domainFamily, uiLocaleResolved);
  const activeTrackLabel = getTrackDisplayLabel(activeTrackId, uiLocaleResolved);

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="xl"
      className="max-h-[88vh]"
    >
      <ModalHeader
        title={isEn ? 'Quick apply copy' : '网申字段一键复制'}
        description={isEn
          ? 'Switch across 4 submission channels to copy tailored form fields, greetings, or plain-text résumés.'
          : '切换 4 大实用投递通道，一键复制对应渠道字段卡、打招呼语、报名表草稿或整份纯文本简历。'}
        icon={RiClipboardLine}
        closeLabel={isEn ? 'Close quick apply copy' : '关闭网申复制面板'}
      >
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-separator-border bg-background-secondary-default px-3 py-2.5">
          <RadioGroup
            aria-label={isEn ? 'Application form pack' : '网申投递通道'}
            orientation="horizontal"
            value={channel ?? ''}
            onChange={(value) => {
              const nextChannel: QuickApplyChannel =
                value === 'platform-card' ||
                value === 'institutional' ||
                value === 'overseas' ||
                value === 'domestic'
                  ? value
                  : 'domestic';
              setSelectedChannel(nextChannel);
              if (nextChannel === 'platform-card' || nextChannel === 'institutional') {
                setActiveTab('basics');
              }
              setCopyStatus(null);
              resetScroll();
            }}
            className="flex-row flex-wrap gap-x-4 gap-y-2"
          >
            <Radio value="domestic" size="sm">
              {isEn ? 'Domestic Enterprise (Beisen, Moka)' : '企业网申（北森·Moka）'}
            </Radio>
            <Radio value="platform-card" size="sm">
              {isEn ? 'BOSS / Liepin Card' : 'BOSS・猎聘卡片'}
            </Radio>
            <Radio value="institutional" size="sm">
              {isEn ? 'Public / SOE / Hospital Form' : '体制・国企・医院报名表'}
            </Radio>
            <Radio value="overseas" size="sm">
              {isEn ? 'Overseas (Workday, Greenhouse)' : '外企・海外网申（Workday·Greenhouse）'}
            </Radio>
          </RadioGroup>
          <Button
            variant={copiedKey === 'full-plain-resume' ? 'primary' : 'secondary'}
            size="small"
            leadingIcon={copiedKey === 'full-plain-resume' ? RiCheckLine : RiFileCopy2Line}
            disabled={!fullPlainText}
            onClick={() => handleCopy('full-plain-resume', fullPlainText)}
          >
            {copiedKey === 'full-plain-resume'
              ? (isEn ? 'Copied' : '已复制')
              : (isEn ? 'Copy full plain-text résumé' : '一键复制整份纯文本简历')}
          </Button>
        </div>

        {channel === 'overseas' ? (
          <p className="mt-2 text-caption-1-regular text-text-secondary">
            {isEn
              ? 'Only English-ready values are shown. Leave photos and EEO-sensitive fields out; add missing translations in your résumé.'
              : '仅显示可用于英文表单的纯英内容；请勿填写照片或 EEO 敏感字段，缺失字段请先在简历中补充英文翻译。'}
          </p>
        ) : channel === 'domestic' ? (
          <p className="mt-2 text-caption-1-regular text-text-secondary">
            {isEn
              ? 'Enterprise ATS form pack: check school, degree, major, and dates, and keep internships separated from full-time roles.'
              : '北森 / Moka 等企业网申建议核对教育四要素（院校、学历/学位、专业、起止时间），并按全职与实习分列填写。'}
          </p>
        ) : null}
      </ModalHeader>

      <Tabs
        selectedKey={activeTab}
        onSelectionChange={(key) => {
          setActiveTab(String(key) as QuickApplyTabKey);
          resetScroll();
        }}
        className="min-h-0 flex-1 gap-0 overflow-hidden"
      >
        <div className="shrink-0 px-4">
          <TabList aria-label={isEn ? 'Application fields' : '网申表单字段分组'}>
            <Tab id="basics" icon={RiUser3Line}>
              {isEn ? 'Personal details' : '基本信息'}
            </Tab>
            <Tab id="experience" icon={RiBriefcase4Line} count={resolved.experience.length}>
              {isEn ? 'Experience' : '工作经历'}
            </Tab>
            <Tab id="projects" icon={RiFolder3Line} count={resolved.projects.length}>
              {isEn ? 'Projects' : '项目经历'}
            </Tab>
            <Tab
              id="education-skills"
              icon={RiGraduationCapLine}
              count={educationSkillsCount}
            >
              {isEn ? 'Education & skills' : '教育与技能'}
            </Tab>
          </TabList>
        </div>

        <div className="relative min-h-0 flex-1">
          <div
            ref={scrollContainerRef}
            onScroll={scrollFade.onScroll}
            className="h-full max-h-[52vh] overflow-y-auto overscroll-contain px-4 py-3"
          >
            <TabPanel id="basics" className="space-y-3">
              {/* Channel 2: BOSS / Liepin Online Card */}
              {channel === 'platform-card' ? (
                <div
                  data-testid="quick-apply-platform-card"
                  className="space-y-3 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-body-semibold text-text-primary">
                        {isEn ? 'BOSS / Liepin Online Profile Card' : 'BOSS・猎聘在线简历字段卡'}
                      </span>
                      <Chip color="purple" variant="caption">
                        {activeDomainLabel}
                      </Chip>
                      <Chip color="blue" variant="caption">
                        {activeTrackLabel}
                      </Chip>
                    </div>
                    <Chip color="lime" variant="caption" className="tabular-nums">
                      {isEn
                        ? `${platformGreeting.length} / ${GREETING_LIMIT} chars`
                        : `${platformGreeting.length} / ${GREETING_LIMIT} 字`}
                    </Chip>
                  </div>

                  {channelTags.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-caption-1-medium text-text-tertiary">
                        {isEn ? 'Verified tags:' : '已核验标签：'}
                      </span>
                      {channelTags.map((tag) => (
                        <Chip key={tag} color="blue" variant="caption">
                          {tag}
                        </Chip>
                      ))}
                    </div>
                  ) : null}

                  {/* Industry-tailored zero-fabrication <= 120 char greeting */}
                  <div data-testid="platform-greeting-card">
                    <CopyFieldRow
                      fieldKey="platform-greeting"
                      label={
                        isEn
                          ? `Industry-tailored greeting (zero fabrication, ≤ ${GREETING_LIMIT} chars)`
                          : `行业定制零编造打招呼语（≤ ${GREETING_LIMIT} 字，绝不腰斩数字）`
                      }
                      value={platformGreeting}
                      valueLanguage={isEn ? 'en-US' : 'zh-CN'}
                      multiline
                      isCopied={copiedKey === 'platform-greeting'}
                      isEn={isEn}
                      englishFields={useEnglishFieldLabels}
                      onCopy={handleCopy}
                    />
                  </div>

                  {/* Explicit Opt-in Consent Box for Expected Salary & Start Date */}
                  <div
                    data-testid="platform-dossier-consent"
                    className="space-y-2 rounded-xl border border-border-button-default bg-background-primary-default p-3"
                  >
                    <Checkbox
                      size="sm"
                      isSelected={allowPlatformDossier}
                      onChange={setAllowPlatformDossier}
                    >
                      {isEn
                        ? 'Authorize expected salary and earliest start date for this copy'
                        : '本次授权带入期望薪资与到岗时间'}
                    </Checkbox>
                    <p className="flex items-center gap-1.5 ps-6 text-caption-1-regular text-text-secondary">
                      <RiLock2Line className="size-3.5 shrink-0 text-foreground-icon-tertiary" aria-hidden="true" />
                      <span>
                        {isEn
                          ? 'Off by default. Used only for this copy draft and never written into your résumé PDF.'
                          : '默认关闭；仅本次草稿带入，绝不写入简历 PDF 或外部 AI 提示词。'}
                      </span>
                    </p>

                    {allowPlatformDossier ? (
                      platformOptInFields.length > 0 ? (
                        <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                          {platformOptInFields.map((field) => (
                            <CopyFieldRow
                              key={field.key}
                              fieldKey={field.key}
                              label={field.label}
                              value={field.value}
                              ltr={field.ltr}
                              isCopied={copiedKey === field.key}
                              isEn={isEn}
                              englishFields={useEnglishFieldLabels}
                              onCopy={handleCopy}
                            />
                          ))}
                        </div>
                      ) : (
                        <p className="ps-6 text-caption-1-regular text-text-tertiary">
                          {hasStrictlyPrivateDossier
                            ? isEn
                              ? 'Your channel dossier is currently marked strictly private; switch its visibility to review-before-share to authorize copying.'
                              : '当前私密资料已设为仅本地留档（private），系统按隐私红线拒绝导出。'
                            : isEn
                              ? 'No expected salary or start date recorded in your channel dossier yet.'
                              : '当前简历档案中暂未填写期望薪资或最快到岗时间。'}
                        </p>
                      )
                    ) : null}
                  </div>

                  {/* Core platform fields */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <CopyFieldRow
                      fieldKey="platform-tenure"
                      label={isEn ? 'Verified full-time tenure' : '核验有效全职经历'}
                      value={
                        localizeTenureValue(channelCard.fields.fullTimeExperience, isEn) ||
                        (isEn
                          ? formatDossierValueForLocale(channelCard.fields.statedExperience, true)
                          : channelCard.fields.statedExperience || '') ||
                        resolved.basics.yearsOfExperience
                      }
                      isCopied={copiedKey === 'platform-tenure'}
                      isEn={isEn}
                      englishFields={useEnglishFieldLabels}
                      onCopy={handleCopy}
                    />
                    <CopyFieldRow
                      fieldKey="platform-education"
                      label={isEn ? 'Education summary' : '教育背景摘要'}
                      value={
                        isEn
                          ? resolved.education
                              .map((edu) => [edu.school, edu.degree, edu.major].filter(Boolean).join(' / '))
                              .filter(Boolean)
                              .join(' | ')
                          : channelCard.fields.education || ''
                      }
                      isCopied={copiedKey === 'platform-education'}
                      isEn={isEn}
                      englishFields={useEnglishFieldLabels}
                      onCopy={handleCopy}
                    />
                  </div>
                </div>
              ) : null}

              {/* Channel 3: Public / SOE / Hospital Registration Form */}
              {channel === 'institutional' ? (
                <div
                  data-testid="quick-apply-institutional-card"
                  className="space-y-3 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-body-semibold text-text-primary">
                        {isEn
                          ? 'Public / SOE / Hospital Registration Form Draft'
                          : '体制・国企・医院报名表草稿'}
                      </span>
                      <Chip color="purple" variant="caption">
                        {activeDomainLabel}
                      </Chip>
                      <Chip color="blue" variant="caption">
                        {activeTrackLabel}
                      </Chip>
                    </div>
                  </div>

                  {/* Explicit Opt-in Consent Box with Prominent Privacy Guarantee */}
                  <div
                    data-testid="institutional-dossier-consent"
                    className="space-y-2 rounded-xl border border-status-orange-text/35 bg-status-orange-background/25 p-3"
                  >
                    <Checkbox
                      size="sm"
                      isSelected={allowInstitutionalDossier}
                      onChange={setAllowInstitutionalDossier}
                    >
                      {isEn
                        ? 'Authorize political status, native place & personal dossier fields for this form draft only'
                        : '仅本次报名表草稿授权带入政治面貌/籍贯等私密项'}
                    </Checkbox>
                    <div className="flex flex-wrap items-center gap-1.5 ps-6">
                      <Chip color="orange" variant="caption" className="gap-1">
                        <RiShieldCheckLine className="size-3" aria-hidden="true" />
                        {isEn
                          ? 'Used for this copy only — never written to your résumé PDF!'
                          : '授权仅用于本次复制，绝不写入简历 PDF！'}
                      </Chip>
                    </div>

                    {allowInstitutionalDossier ? (
                      institutionalOptInFields.length > 0 ? (
                        <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                          {institutionalOptInFields.map((field) => (
                            <CopyFieldRow
                              key={field.key}
                              fieldKey={field.key}
                              label={field.label}
                              value={field.value}
                              ltr={field.ltr}
                              isCopied={copiedKey === field.key}
                              isEn={isEn}
                              englishFields={useEnglishFieldLabels}
                              onCopy={handleCopy}
                            />
                          ))}
                        </div>
                      ) : (
                        <p className="ps-6 text-caption-1-regular text-text-secondary">
                          {hasStrictlyPrivateDossier
                            ? isEn
                              ? 'Your dossier block is marked strictly private and cannot be projected into copy drafts.'
                              : '当前私密资料已设为仅本地留档（private），不会被投影到任何复制草稿。'
                            : isEn
                              ? 'No political status, native place, or personal registration fields recorded yet.'
                              : '当前简历档案中暂未填写政治面貌、籍贯或基础政审项。'}
                        </p>
                      )
                    ) : null}
                  </div>

                  {/* Institutional base fields (degree, major, titles, practice qualifications) */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <CopyFieldRow
                      fieldKey="inst-degree"
                      label={isEn ? 'Degree / Education level' : '学历 / 学位'}
                      value={
                        isEn
                          ? [...new Set(resolved.education.map((e) => e.degree).filter(Boolean))].join(' / ')
                          : channelCard.fields.degree || ''
                      }
                      isCopied={copiedKey === 'inst-degree'}
                      isEn={isEn}
                      englishFields={useEnglishFieldLabels}
                      onCopy={handleCopy}
                    />
                    <CopyFieldRow
                      fieldKey="inst-major"
                      label={isEn ? 'Academic major' : '所学专业'}
                      value={
                        isEn
                          ? [...new Set(resolved.education.map((e) => e.major).filter(Boolean))].join(' / ')
                          : channelCard.fields.major || ''
                      }
                      isCopied={copiedKey === 'inst-major'}
                      isEn={isEn}
                      englishFields={useEnglishFieldLabels}
                      onCopy={handleCopy}
                    />
                    <CopyFieldRow
                      fieldKey="inst-titles"
                      label={isEn ? 'Professional titles' : '专业技术职称'}
                      value={localizeCredentialList(channelCard.fields.professionalTitles, isEn)}
                      isCopied={copiedKey === 'inst-titles'}
                      isEn={isEn}
                      englishFields={useEnglishFieldLabels}
                      onCopy={handleCopy}
                    />
                    <CopyFieldRow
                      fieldKey="inst-licenses"
                      label={isEn ? 'Practice qualifications' : '执业资格证照'}
                      value={localizeCredentialList(channelCard.fields.practiceQualifications, isEn)}
                      isCopied={copiedKey === 'inst-licenses'}
                      isEn={isEn}
                      englishFields={useEnglishFieldLabels}
                      onCopy={handleCopy}
                    />
                  </div>

                  {/* ID Photo 295x413 Spec + Timeline Continuity Check */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div
                      data-testid="institutional-photo-spec"
                      className="flex items-start gap-2 rounded-xl border border-separator-border bg-background-primary-default p-3"
                    >
                      <RiImage2Line
                        className="mt-0.5 size-4 shrink-0 text-accent-600"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-caption-1-semibold text-text-primary">
                          {isEn ? 'ID photo spec (295×413 px)' : '证件照 295×413 规格提示'}
                        </div>
                        <p className="text-caption-1-regular text-text-secondary">
                          {isEn
                            ? 'Standard 1-inch portrait: 295×413 px (25 × 35 mm, 300 DPI). Confirm background color and file size with the official posting.'
                            : '一寸标准证件照 295×413 像素（25mm × 35mm，300 DPI）；底色（白/蓝/红）及格式大小请以招考公告为准。'}
                        </p>
                      </div>
                    </div>

                    {institutionalTimelineState ? (
                      <div
                        data-testid="institutional-timeline-check"
                        className="flex items-start gap-2 rounded-xl border border-separator-border bg-background-primary-default p-3"
                      >
                        <RiTimeLine
                          className="mt-0.5 size-4 shrink-0 text-accent-600"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-caption-1-semibold text-text-primary">
                              {isEn ? 'Timeline continuity check' : '时间轴连贯性核查'}
                            </span>
                            <Chip color={institutionalTimelineState.chipColor} variant="caption">
                              {institutionalTimelineState.chipLabel}
                            </Chip>
                          </div>
                          <p className="text-caption-1-regular text-text-secondary">
                            {institutionalTimelineState.hint}
                          </p>
                          {institutionalTimelineEntries.length > 0 ? (
                            <ul className="space-y-0.5 pt-0.5 font-mono text-caption-2-medium text-text-tertiary tabular-nums">
                              {institutionalTimelineEntries.slice(0, 5).map((item, idx) => (
                                <li key={`${item.label}-${idx}`} className="truncate">
                                  {'dateRange' in item
                                    ? `${item.dateRange} · ${item.label}`
                                    : `${item.startDate || '?'} - ${item.endDate || '?'} · ${item.label}`}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {/* 300-char Self-Recommendation Summary */}
                  <div data-testid="institutional-summary-card" className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-caption-1-semibold text-text-secondary">
                        {isEn
                          ? '300-char self-recommendation summary (anonymized)'
                          : '300 字自荐摘要（自动脱敏防泄露）'}
                      </span>
                      <Chip color="blue" variant="caption" className="tabular-nums">
                        {isEn
                          ? `${institutionalSummary.length} / ${INSTITUTIONAL_SUMMARY_LIMIT} chars`
                          : `${institutionalSummary.length} / ${INSTITUTIONAL_SUMMARY_LIMIT} 字`}
                      </Chip>
                    </div>
                    <CopyFieldRow
                      fieldKey="institutional-summary"
                      label={isEn ? 'Self-recommendation summary' : '300 字自荐摘要'}
                      value={institutionalSummary}
                      valueLanguage={isEn ? 'en-US' : 'zh-CN'}
                      multiline
                      isCopied={copiedKey === 'institutional-summary'}
                      isEn={isEn}
                      englishFields={useEnglishFieldLabels}
                      onCopy={handleCopy}
                    />
                  </div>
                </div>
              ) : null}

              {/* Channel 4: Overseas (Workday / Greenhouse) Opt-in LinkedIn & Work Authorization */}
              {channel === 'overseas' ? (
                <div
                  data-testid="overseas-dossier-consent"
                  className="space-y-2 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Checkbox
                      size="sm"
                      isSelected={allowOverseasDossier}
                      onChange={setAllowOverseasDossier}
                    >
                      {isEn
                        ? 'Include LinkedIn URL & work authorization from dossier'
                        : '本次授权带入 LinkedIn 与工作签证状态（Work Authorization）'}
                    </Checkbox>
                    <Chip color="soft" variant="caption">
                      {isEn ? 'A4 / Letter · EEO safe' : 'A4 / Letter · EEO 合规'}
                    </Chip>
                  </div>
                  {allowOverseasDossier ? (
                    overseasOptInFields.length > 0 ? (
                      <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                        {overseasOptInFields.map((field) => (
                          <CopyFieldRow
                            key={field.key}
                            fieldKey={field.key}
                            label={field.label}
                            value={field.value}
                            ltr={field.ltr}
                            isCopied={copiedKey === field.key}
                            isEn={isEn}
                            englishFields={englishFields}
                            onCopy={handleCopy}
                          />
                        ))}
                      </div>
                    ) : (
                      <p className="flex items-center gap-1.5 ps-6 text-caption-1-regular text-text-tertiary">
                        <RiAlertLine className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {isEn
                            ? 'No English-ready LinkedIn URL or work authorization recorded in your dossier yet.'
                            : '当前资料中暂未填写可用于海外表单的 LinkedIn 链接或工作签证状态。'}
                        </span>
                      </p>
                    )
                  ) : null}
                </div>
              ) : null}

              {/* Channel 1 (Domestic Enterprise) preserves the existing greeting row */}
              {channel === 'domestic' ? (
                <CopyFieldRow
                  fieldKey="domestic-greeting"
                  label={isEn ? 'BOSS Zhipin / Lagou greeting (up to 120 characters)' : 'BOSS直聘 / 拉勾打招呼（120 字以内）'}
                  value={domesticGreeting}
                  valueLanguage="zh-CN"
                  multiline
                  isCopied={copiedKey === 'domestic-greeting'}
                  isEn={isEn}
                  englishFields={englishFields}
                  onCopy={handleCopy}
                />
              ) : null}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {basicFields.map((field) => (
                  <CopyFieldRow
                    key={field.key}
                    fieldKey={field.key}
                    label={field.label}
                    value={field.value}
                    ltr={field.ltr}
                    isCopied={copiedKey === field.key}
                    isEn={isEn}
                    englishFields={useEnglishFieldLabels}
                    onCopy={handleCopy}
                  />
                ))}
              </div>
              <CopyFieldRow
                fieldKey="basics-summary"
                label={useEnglishFieldLabels ? 'Professional summary' : '个人优势'}
                value={resolved.basics.summary}
                multiline
                isCopied={copiedKey === 'basics-summary'}
                isEn={isEn}
                englishFields={useEnglishFieldLabels}
                onCopy={handleCopy}
              />
            </TabPanel>

            <TabPanel id="experience" className="space-y-3">
              {resolved.experience.length === 0 ? (
                <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-6 text-center text-body-2-regular text-text-tertiary">
                  {isEn ? 'No work experience yet. Add a role in the editor.' : '当前简历暂无工作经历，请先在编辑区补充。'}
                </div>
              ) : (
                resolved.experience.map((exp, idx) => {
                  const tagPrefix = isEn ? `Experience #${idx + 1}` : `工作经历${idx + 1}`;
                  const empMeta = EMPLOYMENT_TYPE_LABELS[exp.employmentType] ?? EMPLOYMENT_TYPE_LABELS['full-time'];
                  return (
                    <div
                      key={exp.id}
                      className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Chip color="blue" variant="caption">
                            {isEn ? 'Role' : '工作'} #{idx + 1}
                          </Chip>
                          <Chip
                            color={exp.employmentType === 'internship' ? 'orange' : 'soft'}
                            variant="caption"
                          >
                            {isEn ? empMeta.en : empMeta.zh}
                          </Chip>
                          <span className="text-body-medium text-text-primary">
                            {exp.company || (isEn ? 'Unnamed employer' : '未命名公司')}
                          </span>
                        </div>
                        <span
                          dir="ltr"
                          className="font-mono text-caption-1-medium text-text-tertiary tabular-nums"
                        >
                          {exp.dateRange}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <CopyFieldRow
                          fieldKey={`exp-${exp.id}-company`}
                          label={useEnglishFieldLabels ? 'Employer' : '公司名'}
                          value={exp.company}
                          isCopied={copiedKey === `exp-${exp.id}-company`}
                          isEn={isEn}
                          englishFields={useEnglishFieldLabels}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        <CopyFieldRow
                          fieldKey={`exp-${exp.id}-role`}
                          label={useEnglishFieldLabels ? 'Job title' : '职位'}
                          value={exp.role}
                          isCopied={copiedKey === `exp-${exp.id}-role`}
                          isEn={isEn}
                          englishFields={useEnglishFieldLabels}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        <CopyFieldRow
                          fieldKey={`exp-${exp.id}-date`}
                          label={useEnglishFieldLabels ? 'Dates' : '起止时间'}
                          value={exp.dateRange}
                          ltr
                          isCopied={copiedKey === `exp-${exp.id}-date`}
                          isEn={isEn}
                          englishFields={useEnglishFieldLabels}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        {exp.department ? (
                          <CopyFieldRow
                            fieldKey={`exp-${exp.id}-dept`}
                            label={useEnglishFieldLabels ? 'Department' : '部门'}
                            value={exp.department}
                            isCopied={copiedKey === `exp-${exp.id}-dept`}
                            isEn={isEn}
                            englishFields={useEnglishFieldLabels}
                            onCopy={handleCopy}
                            scope={tagPrefix}
                          />
                        ) : null}
                        {exp.location ? (
                          <CopyFieldRow
                            fieldKey={`exp-${exp.id}-location`}
                            label={useEnglishFieldLabels ? 'Work location' : '工作城市'}
                            value={exp.location}
                            isCopied={copiedKey === `exp-${exp.id}-location`}
                            isEn={isEn}
                            englishFields={useEnglishFieldLabels}
                            onCopy={handleCopy}
                            scope={tagPrefix}
                          />
                        ) : null}
                      </div>
                      <CopyFieldRow
                        fieldKey={`exp-${exp.id}-duties`}
                        label={useEnglishFieldLabels ? 'Responsibilities (plain-text bullets)' : '整段工作职责（纯文本要点，可直接粘贴至网申大文本框）'}
                        value={exp.responsibilities}
                        multiline
                        isCopied={copiedKey === `exp-${exp.id}-duties`}
                        isEn={isEn}
                        englishFields={useEnglishFieldLabels}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                        copyName={useEnglishFieldLabels ? 'Responsibilities' : '整段工作职责'}
                      />
                    </div>
                  );
                })
              )}
            </TabPanel>

            <TabPanel id="projects" className="space-y-3">
              {resolved.projects.length === 0 ? (
                <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-6 text-center text-body-2-regular text-text-tertiary">
                  {isEn ? 'No projects yet. Add a project in the editor.' : '当前简历暂无项目经历，请先在编辑区补充。'}
                </div>
              ) : (
                resolved.projects.map((proj, idx) => {
                  const techStackText = proj.techStack.join(', ');
                  const tagPrefix = isEn ? `Project #${idx + 1}` : `项目经历${idx + 1}`;

                  return (
                    <div
                      key={proj.id}
                      className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Chip color="purple" variant="caption">
                            {isEn ? 'Project' : '项目'} #{idx + 1}
                          </Chip>
                          <span className="text-body-medium text-text-primary">
                            {proj.name || (isEn ? 'Unnamed project' : '未命名项目')}
                          </span>
                        </div>
                        <span
                          dir="ltr"
                          className="font-mono text-caption-1-medium text-text-tertiary tabular-nums"
                        >
                          {proj.dateRange}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <CopyFieldRow
                          fieldKey={`proj-${proj.id}-name`}
                          label={useEnglishFieldLabels ? 'Project name' : '项目名'}
                          value={proj.name}
                          isCopied={copiedKey === `proj-${proj.id}-name`}
                          isEn={isEn}
                          englishFields={useEnglishFieldLabels}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        <CopyFieldRow
                          fieldKey={`proj-${proj.id}-role`}
                          label={useEnglishFieldLabels ? 'Role' : '角色'}
                          value={proj.role}
                          isCopied={copiedKey === `proj-${proj.id}-role`}
                          isEn={isEn}
                          englishFields={useEnglishFieldLabels}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        <CopyFieldRow
                          fieldKey={`proj-${proj.id}-date`}
                          label={useEnglishFieldLabels ? 'Dates' : '起止时间'}
                          value={proj.dateRange}
                          ltr
                          isCopied={copiedKey === `proj-${proj.id}-date`}
                          isEn={isEn}
                          englishFields={useEnglishFieldLabels}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        <CopyFieldRow
                          fieldKey={`proj-${proj.id}-stack`}
                          label={useEnglishFieldLabels ? 'Tech stack' : '技术栈'}
                          value={techStackText}
                          ltr
                          isCopied={copiedKey === `proj-${proj.id}-stack`}
                          isEn={isEn}
                          englishFields={useEnglishFieldLabels}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        {proj.link ? (
                          <CopyFieldRow
                            fieldKey={`proj-${proj.id}-link`}
                            label={useEnglishFieldLabels ? 'Project link' : '项目链接'}
                            value={proj.link}
                            ltr
                            isCopied={copiedKey === `proj-${proj.id}-link`}
                            isEn={isEn}
                            englishFields={useEnglishFieldLabels}
                            onCopy={handleCopy}
                            scope={tagPrefix}
                          />
                        ) : null}
                      </div>
                      <CopyFieldRow
                        fieldKey={`proj-${proj.id}-desc`}
                        label={useEnglishFieldLabels ? 'Project description' : '整段项目描述'}
                        value={proj.fullDescription}
                        multiline
                        isCopied={copiedKey === `proj-${proj.id}-desc`}
                        isEn={isEn}
                        englishFields={useEnglishFieldLabels}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                      />
                    </div>
                  );
                })
              )}
            </TabPanel>

            <TabPanel id="education-skills" className="space-y-3">
              {resolved.education.map((edu, idx) => {
                const tagPrefix = isEn ? `Education #${idx + 1}` : `教育背景${idx + 1}`;
                return (
                  <div
                    key={edu.id}
                    className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Chip color="lime" variant="caption">
                          {isEn ? 'Education' : '教育'} #{idx + 1}
                        </Chip>
                        <span className="text-body-medium text-text-primary">
                          {edu.school || (isEn ? 'Unnamed institution' : '未填写院校')}
                        </span>
                      </div>
                      <span
                        dir="ltr"
                        className="font-mono text-caption-1-medium text-text-tertiary tabular-nums"
                      >
                        {edu.dateRange}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <CopyFieldRow
                        fieldKey={`edu-${edu.id}-school`}
                        label={useEnglishFieldLabels ? 'Institution' : '院校'}
                        value={edu.school}
                        isCopied={copiedKey === `edu-${edu.id}-school`}
                        isEn={isEn}
                        englishFields={useEnglishFieldLabels}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                      />
                      <CopyFieldRow
                        fieldKey={`edu-${edu.id}-degree`}
                        label={useEnglishFieldLabels ? 'Degree' : '学位'}
                        value={edu.degree}
                        isCopied={copiedKey === `edu-${edu.id}-degree`}
                        isEn={isEn}
                        englishFields={useEnglishFieldLabels}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                      />
                      <CopyFieldRow
                        fieldKey={`edu-${edu.id}-major`}
                        label={useEnglishFieldLabels ? 'Field of study' : '专业'}
                        value={edu.major}
                        isCopied={copiedKey === `edu-${edu.id}-major`}
                        isEn={isEn}
                        englishFields={useEnglishFieldLabels}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                      />
                      <CopyFieldRow
                        fieldKey={`edu-${edu.id}-date`}
                        label={useEnglishFieldLabels ? 'Dates' : '时间'}
                        value={edu.dateRange}
                        ltr
                        isCopied={copiedKey === `edu-${edu.id}-date`}
                        isEn={isEn}
                        englishFields={useEnglishFieldLabels}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                      />
                      {edu.location ? (
                        <CopyFieldRow
                          fieldKey={`edu-${edu.id}-location`}
                          label={useEnglishFieldLabels ? 'Location' : '所在城市'}
                          value={edu.location}
                          isCopied={copiedKey === `edu-${edu.id}-location`}
                          isEn={isEn}
                          englishFields={useEnglishFieldLabels}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                      ) : null}
                      <CopyFieldRow
                        fieldKey={`edu-${edu.id}-gpa`}
                        label="GPA"
                        value={edu.gpa}
                        ltr
                        isCopied={copiedKey === `edu-${edu.id}-gpa`}
                        isEn={isEn}
                        englishFields={useEnglishFieldLabels}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                      />
                      <CopyFieldRow
                        fieldKey={`edu-${edu.id}-honors`}
                        label={useEnglishFieldLabels ? 'Honors' : '荣誉'}
                        value={edu.honors}
                        isCopied={copiedKey === `edu-${edu.id}-honors`}
                        isEn={isEn}
                        englishFields={useEnglishFieldLabels}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                      />
                    </div>
                  </div>
                );
              })}

              <div className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Chip color="neutral" variant="caption">{isEn ? 'Skill groups' : '专业技能纯文本分组'}</Chip>
                    <span className="text-caption-1-regular text-text-secondary">
                      {isEn ? `${resolved.skills.length} groups` : `共 ${resolved.skills.length} 组`}
                    </span>
                  </div>
                  <Button
                    variant={copiedKey === 'skills-all' ? 'primary' : 'secondary'}
                    size="xs"
                    leadingIcon={copiedKey === 'skills-all' ? RiCheckLine : RiFileCopy2Line}
                    disabled={!allSkillsPlainText}
                    onClick={() => handleCopy('skills-all', allSkillsPlainText)}
                  >
                    {copiedKey === 'skills-all' ? (isEn ? 'Copied' : '已复制') : (isEn ? 'Copy all skills' : '一键复制全部技能')}
                  </Button>
                </div>
                {resolved.skills.length === 0 ? (
                  <p className="text-body-2-regular text-text-tertiary">{isEn ? 'No skill groups yet' : '暂无技能分组'}</p>
                ) : (
                  <div className="space-y-2">
                    {resolved.skills.map((group) => (
                      <CopyFieldRow
                        key={group.id}
                        fieldKey={`skill-${group.id}`}
                        label={group.category}
                        value={group.line}
                        isCopied={copiedKey === `skill-${group.id}`}
                        isEn={isEn}
                        englishFields={useEnglishFieldLabels}
                        onCopy={handleCopy}
                        scope={isEn ? 'Skill group' : '技能分组'}
                      />
                    ))}
                  </div>
                )}
              </div>

              {resolved.certifications.length > 0 ? (
                <div className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Chip color="orange" variant="caption">{isEn ? 'Certifications & honors' : '证书与荣誉'}</Chip>
                      <span className="text-caption-1-regular text-text-secondary">
                        {isEn ? `${resolved.certifications.length} items` : `共 ${resolved.certifications.length} 项`}
                      </span>
                    </div>
                    <Button
                      variant={copiedKey === 'certifications-all' ? 'primary' : 'secondary'}
                      size="xs"
                      leadingIcon={
                        copiedKey === 'certifications-all' ? RiCheckLine : RiFileCopy2Line
                      }
                      onClick={() => handleCopy('certifications-all', allCertificationsPlainText)}
                    >
                      {copiedKey === 'certifications-all' ? (isEn ? 'Copied' : '已复制') : (isEn ? 'Copy all certifications' : '一键复制全部证书')}
                    </Button>
                  </div>
                  <CopyFieldRow
                    fieldKey="certifications-body"
                    label={useEnglishFieldLabels ? 'Certification list' : '证书列表'}
                    value={allCertificationsPlainText}
                    multiline
                    isCopied={copiedKey === 'certifications-body'}
                    isEn={isEn}
                    englishFields={useEnglishFieldLabels}
                    onCopy={handleCopy}
                  />
                </div>
              ) : null}

              {resolved.customSections
                .filter((section) => section.items.length > 0)
                .map((section, idx) => (
                  <div
                    key={section.id}
                    className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Chip color="neutral" variant="caption">
                          {isEn ? 'Additional section' : '扩展分节'} #{idx + 1}
                        </Chip>
                        <span className="text-body-medium text-text-primary">
                          {section.title}
                        </span>
                      </div>
                    </div>
                    <CopyFieldRow
                      fieldKey={`custom-${section.id}`}
                      label={section.title}
                      value={section.body}
                      multiline
                      isCopied={copiedKey === `custom-${section.id}`}
                      isEn={isEn}
                      englishFields={useEnglishFieldLabels}
                      onCopy={handleCopy}
                      scope={isEn ? 'Additional section' : '自定义分节'}
                    />
                  </div>
                ))}
            </TabPanel>
          </div>
          <ScrollFade progress={scrollFade.progress} surfaceClassName="from-background-full" />
        </div>
      </Tabs>

      <ModalFooter>
        <Button variant="secondary" onClick={onClose}>
          {isEn ? 'Done' : '完成关闭'}
        </Button>
      </ModalFooter>
    </Modal>
  );
};
