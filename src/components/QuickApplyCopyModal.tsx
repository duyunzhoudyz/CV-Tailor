import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RiBriefcase4Line,
  RiCheckLine,
  RiClipboardLine,
  RiFileCopy2Line,
  RiFolder3Line,
  RiGraduationCapLine,
  RiUser3Line,
} from '@remixicon/react';
import { Modal, ModalFooter, ModalHeader } from '@/components/base/modal/modal';
import { Tab, TabList, TabPanel, Tabs } from '@/components/base/tabs/tabs';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { Radio, RadioGroup } from '@/components/base/radio/radio';
import { toast } from '@/components/base/toast/toast';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { useOptionalI18n } from '@/core/i18n';
import { normalizeDateToken, type ResumeDocument, type ResumeLocale } from '@/core/resumeSchema';
import { CONTRACT_METRIC_REGEX, METRIC_PLACEHOLDER_REGEX } from '@/methodology/methodologyContract';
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
type QuickApplyMode = 'domestic' | 'overseas';
// The overseas pack is stricter than the existing plain-text export: missing translations
// leave fields empty instead of silently passing Chinese or bilingual values to the form.
type CopyLocale = ResumeLocale | 'overseas';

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
  mode?: QuickApplyMode | null,
): ResolvedQuickApplyData {
  const locale: ResumeLocale =
    mode === 'overseas' ? 'en-US' : mode === 'domestic' ? 'zh-CN' : doc.locale || 'zh-CN';
  const contentLocale = mode === 'overseas' ? 'overseas' : locale;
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
    .filter((group) => mode !== 'overseas' || group.items.length > 0);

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
      mode === 'overseas'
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
 * Structured copy with independent UI and application-form languages.
 */
export const QuickApplyCopyModal: React.FC<QuickApplyCopyModalProps> = ({
  isOpen,
  document: doc,
  onClose,
}) => {
  const uiLocale = useOptionalI18n()?.locale;
  const isEn = uiLocale === 'en-US';
  const [selectedMode, setSelectedMode] = useState<QuickApplyMode | null>(null);
  // Standalone callers without an app locale continue using the résumé's locale for values.
  const mode = selectedMode ?? (uiLocale ? (isEn ? 'overseas' : 'domestic') : null);
  const englishFields = mode === 'overseas';
  const [copyStatus, setCopyStatus] = useState<{ key: string; mode: QuickApplyMode | null } | null>(null);
  const copiedKey = copyStatus?.mode === mode ? copyStatus.key : null;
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

  const handleCopy = useCallback(async (key: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    if (!isMountedRef.current) return;
    if (!ok) {
      toast.error(CLIPBOARD_ERROR_MESSAGE[uiLocale ?? 'zh-CN']);
      return;
    }
    setCopyStatus({ key, mode });
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      if (!isMountedRef.current) return;
      setCopyStatus(null);
    }, 2000);
  }, [mode, uiLocale]);

  const resetScroll = () => {
    if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
    scrollFade.reset();
  };

  const resolved = useMemo(() => resolveQuickApplyData(doc, mode), [doc, mode]);
  const greeting = useMemo(
    () => mode === 'domestic' ? buildDomesticGreeting(resolved) : '',
    [mode, resolved],
  );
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
      { key: 'basics-fullName', label: englishFields ? 'Full name' : '姓名', value: resolved.basics.fullName, ltr: false },
      { key: 'basics-phone', label: englishFields ? 'Phone number' : '手机号', value: resolved.basics.phone, ltr: true },
      { key: 'basics-email', label: englishFields ? 'Email' : '电子邮箱', value: resolved.basics.email, ltr: true },
      { key: 'basics-location', label: englishFields ? 'Current location' : '现居城市', value: resolved.basics.location, ltr: false },
      {
        key: 'basics-years',
        label: englishFields ? 'Years of experience' : '工作年限/届别',
        value: resolved.basics.yearsOfExperience,
        ltr: false,
      },
      {
        key: 'basics-target',
        label: englishFields ? 'Target role' : '求职意向',
        value: resolved.basics.targetHeadline,
        ltr: false,
      },
      { key: 'basics-github', label: 'GitHub', value: resolved.basics.github, ltr: true },
      { key: 'basics-website', label: englishFields ? 'Website' : '个人主页', value: resolved.basics.website, ltr: true },
    ],
    [englishFields, resolved.basics]
  );

  const educationSkillsCount =
    resolved.education.length +
    resolved.skills.length +
    (resolved.certifications.length > 0 ? 1 : 0) +
    resolved.customSections.filter((s) => s.items.length > 0).length;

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
          ? 'Choose an application form pack, then copy individual fields or the entire résumé as plain text.'
          : '选择网申表单语言包，一键复制单项字段或整份纯文本简历。'}
        icon={RiClipboardLine}
        closeLabel={isEn ? 'Close quick apply copy' : '关闭网申复制面板'}
      >
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-separator-border bg-background-secondary-default px-3 py-2">
          <RadioGroup
            aria-label={isEn ? 'Application form pack' : '网申表单语言包'}
            orientation="horizontal"
            value={mode ?? ''}
            onChange={(value) => {
              setSelectedMode(value === 'overseas' ? 'overseas' : 'domestic');
              setCopyStatus(null);
              resetScroll();
            }}
            className="flex-row flex-wrap gap-x-4 gap-y-2"
          >
            <Radio value="domestic" size="sm">
              {isEn ? 'Domestic (Beisen, Moka, BOSS Zhipin)' : '国内网申（北森、Moka、BOSS直聘）'}
            </Radio>
            <Radio value="overseas" size="sm">
              {isEn ? 'Overseas (Workday, Greenhouse, Lever)' : '海外网申（Workday、Greenhouse、Lever）'}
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
        {mode === 'overseas' ? (
          <p className="mt-2 text-caption-1-regular text-text-secondary">
            {isEn
              ? 'Only English-ready values are shown. Add missing translations in your résumé.'
              : '仅显示可用于英文表单的值；未显示的内容请先在简历中补充英文翻译。'}
          </p>
        ) : null}
      </ModalHeader>

      <Tabs
        defaultSelectedKey="basics"
        onSelectionChange={resetScroll}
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
            <TabPanel id="basics" className="space-y-2.5">
              {mode === 'domestic' ? (
                <CopyFieldRow
                  fieldKey="domestic-greeting"
                  label={isEn ? 'BOSS Zhipin / Lagou greeting (up to 120 characters)' : 'BOSS直聘 / 拉勾打招呼（120 字以内）'}
                  value={greeting}
                  valueLanguage="zh-CN"
                  multiline
                  isCopied={copiedKey === 'domestic-greeting'}
                  isEn={isEn} englishFields={englishFields}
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
                    isEn={isEn} englishFields={englishFields}
                    onCopy={handleCopy}
                  />
                ))}
              </div>
              <CopyFieldRow
                fieldKey="basics-summary"
                label={englishFields ? 'Professional summary' : '个人优势'}
                value={resolved.basics.summary}
                multiline
                isCopied={copiedKey === 'basics-summary'}
                isEn={isEn} englishFields={englishFields}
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
                          label={englishFields ? 'Employer' : '公司名'}
                          value={exp.company}
                          isCopied={copiedKey === `exp-${exp.id}-company`}
                          isEn={isEn} englishFields={englishFields}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        <CopyFieldRow
                          fieldKey={`exp-${exp.id}-role`}
                          label={englishFields ? 'Job title' : '职位'}
                          value={exp.role}
                          isCopied={copiedKey === `exp-${exp.id}-role`}
                          isEn={isEn} englishFields={englishFields}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        <CopyFieldRow
                          fieldKey={`exp-${exp.id}-date`}
                          label={englishFields ? 'Dates' : '起止时间'}
                          value={exp.dateRange}
                          ltr
                          isCopied={copiedKey === `exp-${exp.id}-date`}
                          isEn={isEn} englishFields={englishFields}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        {exp.department ? (
                          <CopyFieldRow
                            fieldKey={`exp-${exp.id}-dept`}
                            label={englishFields ? 'Department' : '部门'}
                            value={exp.department}
                            isCopied={copiedKey === `exp-${exp.id}-dept`}
                            isEn={isEn} englishFields={englishFields}
                            onCopy={handleCopy}
                            scope={tagPrefix}
                          />
                        ) : null}
                        {exp.location ? (
                          <CopyFieldRow
                            fieldKey={`exp-${exp.id}-location`}
                            label={englishFields ? 'Work location' : '工作城市'}
                            value={exp.location}
                            isCopied={copiedKey === `exp-${exp.id}-location`}
                            isEn={isEn} englishFields={englishFields}
                            onCopy={handleCopy}
                            scope={tagPrefix}
                          />
                        ) : null}
                      </div>
                      <CopyFieldRow
                        fieldKey={`exp-${exp.id}-duties`}
                        label={englishFields ? 'Responsibilities (plain-text bullets)' : '整段工作职责（纯文本要点，可直接粘贴至网申大文本框）'}
                        value={exp.responsibilities}
                        multiline
                        isCopied={copiedKey === `exp-${exp.id}-duties`}
                        isEn={isEn} englishFields={englishFields}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                        copyName={englishFields ? 'Responsibilities' : '整段工作职责'}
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
                          label={englishFields ? 'Project name' : '项目名'}
                          value={proj.name}
                          isCopied={copiedKey === `proj-${proj.id}-name`}
                          isEn={isEn} englishFields={englishFields}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        <CopyFieldRow
                          fieldKey={`proj-${proj.id}-role`}
                          label={englishFields ? 'Role' : '角色'}
                          value={proj.role}
                          isCopied={copiedKey === `proj-${proj.id}-role`}
                          isEn={isEn} englishFields={englishFields}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        <CopyFieldRow
                          fieldKey={`proj-${proj.id}-date`}
                          label={englishFields ? 'Dates' : '起止时间'}
                          value={proj.dateRange}
                          ltr
                          isCopied={copiedKey === `proj-${proj.id}-date`}
                          isEn={isEn} englishFields={englishFields}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        <CopyFieldRow
                          fieldKey={`proj-${proj.id}-stack`}
                          label={englishFields ? 'Tech stack' : '技术栈'}
                          value={techStackText}
                          ltr
                          isCopied={copiedKey === `proj-${proj.id}-stack`}
                          isEn={isEn} englishFields={englishFields}
                          onCopy={handleCopy}
                          scope={tagPrefix}
                        />
                        {proj.link ? (
                          <CopyFieldRow
                            fieldKey={`proj-${proj.id}-link`}
                            label={englishFields ? 'Project link' : '项目链接'}
                            value={proj.link}
                            ltr
                            isCopied={copiedKey === `proj-${proj.id}-link`}
                            isEn={isEn} englishFields={englishFields}
                            onCopy={handleCopy}
                            scope={tagPrefix}
                          />
                        ) : null}
                      </div>
                      <CopyFieldRow
                        fieldKey={`proj-${proj.id}-desc`}
                        label={englishFields ? 'Project description' : '整段项目描述'}
                        value={proj.fullDescription}
                        multiline
                        isCopied={copiedKey === `proj-${proj.id}-desc`}
                        isEn={isEn} englishFields={englishFields}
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
                        label={englishFields ? 'Institution' : '院校'}
                        value={edu.school}
                        isCopied={copiedKey === `edu-${edu.id}-school`}
                        isEn={isEn} englishFields={englishFields}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                      />
                      <CopyFieldRow
                        fieldKey={`edu-${edu.id}-degree`}
                        label={englishFields ? 'Degree' : '学位'}
                        value={edu.degree}
                        isCopied={copiedKey === `edu-${edu.id}-degree`}
                        isEn={isEn} englishFields={englishFields}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                      />
                      <CopyFieldRow
                        fieldKey={`edu-${edu.id}-major`}
                        label={englishFields ? 'Field of study' : '专业'}
                        value={edu.major}
                        isCopied={copiedKey === `edu-${edu.id}-major`}
                        isEn={isEn} englishFields={englishFields}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                      />
                      <CopyFieldRow
                        fieldKey={`edu-${edu.id}-date`}
                        label={englishFields ? 'Dates' : '时间'}
                        value={edu.dateRange}
                        ltr
                        isCopied={copiedKey === `edu-${edu.id}-date`}
                        isEn={isEn} englishFields={englishFields}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                      />
                      {edu.location ? (
                        <CopyFieldRow
                          fieldKey={`edu-${edu.id}-location`}
                          label={englishFields ? 'Location' : '所在城市'}
                          value={edu.location}
                          isCopied={copiedKey === `edu-${edu.id}-location`}
                          isEn={isEn} englishFields={englishFields}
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
                        isEn={isEn} englishFields={englishFields}
                        onCopy={handleCopy}
                        scope={tagPrefix}
                      />
                      <CopyFieldRow
                        fieldKey={`edu-${edu.id}-honors`}
                        label={englishFields ? 'Honors' : '荣誉'}
                        value={edu.honors}
                        isCopied={copiedKey === `edu-${edu.id}-honors`}
                        isEn={isEn} englishFields={englishFields}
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
                        isEn={isEn} englishFields={englishFields}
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
                    label={englishFields ? 'Certification list' : '证书列表'}
                    value={allCertificationsPlainText}
                    multiline
                    isCopied={copiedKey === 'certifications-body'}
                    isEn={isEn} englishFields={englishFields}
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
                      isEn={isEn} englishFields={englishFields}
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
