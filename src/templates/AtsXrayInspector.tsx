import React, { useMemo, useState } from 'react';
import {
  ResumeDocument,
  type ResumeSectionKey,
} from '../core/resumeSchema';
import { ResumeAuditReport } from '../methodology/resumeAuditEngine';
import { resolveLocalizedResumeView } from '../methodology/localizedView';
import {
  getTemplateManifest,
  type TemplateRenderManifest,
} from './renderer/templateManifest';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import {
  RiAlertLine,
  RiCheckboxCircleLine,
  RiCloseCircleLine,
  RiFileCopy2Line,
  RiFileSearchLine,
  RiFocus3Line,
  RiLayoutColumnLine,
  RiShieldCheckLine,
  RiUploadCloud2Line,
} from '@remixicon/react';
import { Chip, type ChipColor } from '@/components/base/badges/chip';
import { Button } from '@/components/base/buttons/button';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { cx } from '@/utils/cx';

export type AtsCheckStatus = 'pass' | 'warn' | 'fail';

export type AtsPortalTrack = 'domestic' | 'global';

export interface AtsTrackCheckItem {
  id:
    | 'domestic-edu-four-elements'
    | 'domestic-tenure-separation'
    | 'domestic-portal-fields'
    | 'global-anti-discrimination'
    | 'global-english-headings-dates'
    | 'global-multicolumn-weight';
  label: string;
  status: AtsCheckStatus;
  badge: string;
  detail: string;
}

export interface AtsDualTrackReport {
  track: AtsPortalTrack;
  score: number;
  checks: AtsTrackCheckItem[];
}

export interface AtsStructuralCheckItem {
  id:
    | 'layout-columns'
    | 'contact-completeness'
    | 'date-consistency'
    | 'core-sections'
    | 'text-purity';
  label: string;
  status: AtsCheckStatus;
  badge: string;
  detail: string;
}

export interface AtsStructuralReadabilityReport {
  score: number;
  atsDimensionScore: number;
  isMultiColumn: boolean;
  templateId: string;
  shell: TemplateRenderManifest['shell'];
  layoutVariant: TemplateRenderManifest['layoutVariant'];
  checks: AtsStructuralCheckItem[];
}

export interface EvaluateAtsStructuralOptions {
  activeTemplateId?: string;
  locale?: UiLocale;
}

const STANDARD_DATE_TOKEN_REGEX = /^\d{4}\.(0[1-9]|1[0-2])$/;
const HIDDEN_OR_CONTROL_CHAR_REGEX =
  /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uE000-\uF8FF]/;
const EXCESSIVE_WHITESPACE_REGEX = /\n{3,}|[ \t]{5,}/;

const DEFAULT_SECTION_ORDER: readonly ResumeSectionKey[] = [
  'summary',
  'experience',
  'projects',
  'skills',
  'education',
  'certifications',
];

function isStandardAtsDate(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return (
    STANDARD_DATE_TOKEN_REGEX.test(trimmed) ||
    trimmed === '至今' ||
    /^present$/i.test(trimmed)
  );
}

/**
 * Strictly mirrors ResumeSheetRenderer's active section list: preserves the exact user-configured
 * doc.layout.sectionOrder without re-injecting sections omitted from sectionOrder.
 */
export function getEffectiveSectionOrder(doc: ResumeDocument): ResumeSectionKey[] {
  const sourceOrder = Array.isArray(doc.layout.sectionOrder)
    ? doc.layout.sectionOrder
    : DEFAULT_SECTION_ORDER;
  const seen = new Set<ResumeSectionKey>();
  const ordered: ResumeSectionKey[] = [];
  for (const key of sourceOrder) {
    if (DEFAULT_SECTION_ORDER.includes(key) && !seen.has(key)) {
      seen.add(key);
      ordered.push(key);
    }
  }
  return ordered;
}

export interface MultiColumnSplitSpec {
  leftSections: ResumeSectionKey[];
  rightSections: ResumeSectionKey[];
  leftIncludesContact: boolean;
  rightIncludesContact: boolean;
  leftIncludesCustom: boolean;
  rightIncludesCustom: boolean;
}

/**
 * Resolves effective rendered content across `zh-CN`, `en-US`, and `bilingual` modes,
 * mirroring ResumeSheetRenderer's exact fallback rules (`cleanZh || cleanEn`) so bilingual
 * documents with an empty Chinese base summary and non-empty `enTranslation.basics.summary`
 * accurately activate multi-column partitions and interleaved stream simulation.
 */
export function resolveAtsEffectiveDoc(rawDoc: ResumeDocument): ResumeDocument {
  if (rawDoc.locale === 'en-US') {
    return resolveLocalizedResumeView(rawDoc);
  }
  const en = rawDoc.enTranslation;
  if (rawDoc.locale !== 'bilingual' || !en) {
    return rawDoc;
  }

  const fallbackStr = (zh: string | undefined, enVal: string | undefined): string => {
    const cleanZh = (zh || '').trim();
    if (cleanZh) return zh || '';
    const cleanEn = (enVal || '').trim();
    return cleanEn ? enVal || '' : zh || '';
  };

  const fallbackList = (zh: string[], enList: string[] | undefined): string[] => {
    if (zh.some((item) => item.trim().length > 0)) return zh;
    const nonEmptyEn = (enList || []).filter((item) => item.trim().length > 0);
    return nonEmptyEn.length > 0 ? nonEmptyEn : zh;
  };

  return {
    ...rawDoc,
    basics: {
      ...rawDoc.basics,
      fullName: fallbackStr(rawDoc.basics.fullName, en.basics?.fullName),
      headline: fallbackStr(rawDoc.basics.headline, en.basics?.headline),
      location: fallbackStr(rawDoc.basics.location, en.basics?.location),
      yearsOfExperience: fallbackStr(
        rawDoc.basics.yearsOfExperience,
        en.basics?.yearsOfExperience,
      ),
      summary: fallbackStr(rawDoc.basics.summary, en.basics?.summary),
    },
    experience: rawDoc.experience.map((entry) => {
      const tr = en.experience?.[entry.id];
      if (!tr) return entry;
      return {
        ...entry,
        company: fallbackStr(entry.company, tr.company),
        role: fallbackStr(entry.role, tr.role),
        department: fallbackStr(entry.department, tr.department),
        location: fallbackStr(entry.location, tr.location),
        techStack: fallbackList(entry.techStack, tr.techStack),
        bullets: entry.bullets.map((b) => ({
          ...b,
          text: fallbackStr(b.text, tr.bullets?.[b.id]),
        })),
      };
    }),
    projects: rawDoc.projects.map((entry) => {
      const tr = en.projects?.[entry.id];
      if (!tr) return entry;
      return {
        ...entry,
        name: fallbackStr(entry.name, tr.name),
        role: fallbackStr(entry.role, tr.role),
        summary: fallbackStr(entry.summary, tr.summary),
        techStack: fallbackList(entry.techStack, tr.techStack),
        bullets: entry.bullets.map((b) => ({
          ...b,
          text: fallbackStr(b.text, tr.bullets?.[b.id]),
        })),
      };
    }),
    skills: rawDoc.skills.map((group) => {
      const tr = en.skills?.[group.id];
      if (!tr) return group;
      return {
        ...group,
        category: fallbackStr(group.category, tr.category),
        items: fallbackList(group.items, tr.items),
      };
    }),
    education: rawDoc.education.map((edu) => {
      const tr = en.education?.[edu.id];
      if (!tr) return edu;
      return {
        ...edu,
        school: fallbackStr(edu.school, tr.school),
        degree: fallbackStr(edu.degree, tr.degree),
        major: fallbackStr(edu.major, tr.major),
        location: fallbackStr(edu.location, tr.location),
        gpa: fallbackStr(edu.gpa, tr.gpa),
        honors: fallbackStr(edu.honors, tr.honors),
      };
    }),
    certifications: fallbackList(rawDoc.certifications, en.certifications),
    customSections: (rawDoc.customSections || []).map((cs) => {
      const tr = en.customSections?.[cs.id];
      if (!tr) return cs;
      return {
        ...cs,
        title: fallbackStr(cs.title, tr.title),
        items: fallbackList(cs.items, tr.items),
      };
    }),
  };
}

function formatAtsDateToken(raw: string, docLocale: ResumeDocument['locale']): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed === '至今') {
    if (docLocale === 'en-US') return 'Present';
    if (docLocale === 'bilingual') return '至今 / Present';
  }
  return trimmed;
}

function hasSectionDataInDoc(doc: ResumeDocument, key: ResumeSectionKey): boolean {
  switch (key) {
    case 'summary':
      return Boolean(doc.basics.summary.trim());
    case 'experience':
      return doc.experience.length > 0;
    case 'projects':
      return doc.projects.length > 0;
    case 'skills':
      return doc.skills.some((s) => s.items.some((item) => item.trim().length > 0));
    case 'education':
      return doc.education.length > 0;
    case 'certifications':
      return doc.certifications.length > 0;
  }
}

/**
 * Mirrors ResumeSheetRenderer's exact column partition for each multi-column manifest so X-Ray's
 * interleaving sketch matches the active template's real left/right columns and section order.
 */
export function resolveMultiColumnSplitSpec(
  manifest: TemplateRenderManifest,
  orderedSections: ResumeSectionKey[],
  doc?: ResumeDocument,
): MultiColumnSplitSpec {
  const asideKeys = new Set<ResumeSectionKey>(['skills', 'education', 'certifications']);
  const mainKeys = new Set<ResumeSectionKey>(['summary', 'experience', 'projects']);

  if (manifest.layoutVariant === 'deedy-modern') {
    const localizedDoc = doc ? resolveAtsEffectiveDoc(doc) : undefined;
    const summaryText = localizedDoc ? localizedDoc.basics.summary.trim() : '';
    const shouldBalanceSummaryLeft =
      orderedSections.includes('summary') &&
      Boolean(localizedDoc) &&
      summaryText.length > 0 &&
      localizedDoc!.education.length <= 2 &&
      summaryText.length <= 280;
    const baseLeft = orderedSections.filter((k) => asideKeys.has(k));
    return {
      leftSections: shouldBalanceSummaryLeft
        ? (['summary', ...baseLeft] as ResumeSectionKey[])
        : baseLeft,
      rightSections: orderedSections.filter(
        (k) =>
          k === 'experience' ||
          k === 'projects' ||
          (!shouldBalanceSummaryLeft && k === 'summary'),
      ),
      leftIncludesContact: false,
      rightIncludesContact: false,
      leftIncludesCustom: false,
      rightIncludesCustom: true,
    };
  }

  if (manifest.shell === 'sidebar') {
    const isInkSidebar = manifest.sidebarBgMode === 'accent';
    const rightMain: ResumeSectionKey[] = [];
    if (!isInkSidebar && orderedSections.includes('summary')) {
      rightMain.push('summary');
    }
    for (const k of orderedSections) {
      if (k === 'experience' || k === 'projects' || (isInkSidebar && k === 'summary')) {
        rightMain.push(k);
      }
    }
    return {
      leftSections: orderedSections.filter((k) => asideKeys.has(k)),
      rightSections: rightMain,
      leftIncludesContact: true,
      rightIncludesContact: false,
      leftIncludesCustom: false,
      rightIncludesCustom: true,
    };
  }

  // shell === 'split' (e.g. product-growth-pro with sidebarSide === 'right'): main on LEFT, sidebar on RIGHT
  const isRightSidebar = manifest.sidebarSide === 'right';
  const mainSec = orderedSections.filter((k) => mainKeys.has(k));
  const sideSec = orderedSections.filter((k) => asideKeys.has(k));
  return isRightSidebar
    ? {
        leftSections: mainSec,
        rightSections: sideSec,
        leftIncludesContact: false,
        rightIncludesContact: false,
        leftIncludesCustom: true,
        rightIncludesCustom: false,
      }
    : {
        leftSections: sideSec,
        rightSections: mainSec,
        leftIncludesContact: false,
        rightIncludesContact: false,
        leftIncludesCustom: false,
        rightIncludesCustom: true,
      };
}

/**
 * Pure deterministic ATS structural readability evaluator shared by the UI and regression tests.
 */
export function evaluateAtsStructuralReadability(
  rawDoc: ResumeDocument,
  audit: ResumeAuditReport,
  options?: EvaluateAtsStructuralOptions,
): AtsStructuralReadabilityReport {
  const doc = resolveAtsEffectiveDoc(rawDoc);
  const locale: UiLocale = options?.locale ?? 'zh-CN';
  const isEn = locale === 'en-US';
  const resolvedTemplateId = options?.activeTemplateId || doc.layout.templateId;
  const manifest = getTemplateManifest(resolvedTemplateId);
  const orderedSections = getEffectiveSectionOrder(doc);
  const orderedSet = new Set<ResumeSectionKey>(orderedSections);
  const splitSpec = resolveMultiColumnSplitSpec(manifest, orderedSections, doc);
  const hasCustomContent = (doc.customSections || []).some((cs) => cs.items.length > 0);
  const isMultiColumnTemplate =
    manifest.shell === 'sidebar' ||
    manifest.shell === 'split' ||
    manifest.layoutVariant === 'deedy-modern';
  const leftColumnActive =
    splitSpec.leftIncludesContact ||
    splitSpec.leftSections.some((k) => hasSectionDataInDoc(doc, k)) ||
    (splitSpec.leftIncludesCustom && hasCustomContent);
  const rightColumnActive =
    splitSpec.rightIncludesContact ||
    splitSpec.rightSections.some((k) => hasSectionDataInDoc(doc, k)) ||
    (splitSpec.rightIncludesCustom && hasCustomContent);
  const isMultiColumn = isMultiColumnTemplate && leftColumnActive && rightColumnActive;

  let score = 100;
  const checks: AtsStructuralCheckItem[] = [];

  // 1. Single-column vs multi-column layout risk
  if (isMultiColumn) {
    score -= 14;
    checks.push({
      id: 'layout-columns',
      label: isEn ? 'Column flow & linear parsing' : '版式流向与单双栏解析',
      status: 'warn',
      badge: isEn ? 'Multi-column risk' : '双栏风险',
      detail: isEn
        ? `Layout structure simulation: "${manifest.id}" uses a sidebar/split grid. Legacy row-scanning parsers may interleave left and right columns; prefer a single-column layout for strict portals.`
        : `版式结构模拟：当前模板（${manifest.id}）为双栏/侧栏版式，老旧线性抽取器按行扫描时可能出现跨栏串行风险；严格网申机筛建议优先切换单栏模板。`,
    });
  } else {
    checks.push({
      id: 'layout-columns',
      label: isEn ? 'Column flow & linear parsing' : '版式流向与单双栏解析',
      status: 'pass',
      badge: isEn ? 'Single-column safe' : '零串栏',
      detail: isEn
        ? `Layout structure simulation: "${manifest.id}" follows a strict top-to-bottom single-column DOM flow with zero cross-column interleaving.`
        : `版式结构模拟：当前模板（${manifest.id}）为单栏线性流排版，自上而下按阅读顺序抽取，无跨栏串行风险。`,
    });
  }

  // 2. Contact completeness (email + phone)
  const email = (doc.basics.email || '').trim();
  const phone = (doc.basics.phone || '').trim();
  const hasEmail = Boolean(email);
  const hasValidEmail = hasEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const hasPhone = Boolean(phone);

  if (!hasEmail || !hasPhone) {
    const missing: string[] = [];
    if (!hasEmail) missing.push(isEn ? 'email address' : '电子邮箱');
    if (!hasPhone) missing.push(isEn ? 'phone number' : '联系电话');
    score -= missing.length === 2 ? 32 : 24;
    checks.push({
      id: 'contact-completeness',
      label: isEn ? 'Contact field completeness' : '联系方式字段完整度',
      status: 'fail',
      badge: isEn ? 'Missing (high risk)' : '缺失高风险',
      detail: isEn
        ? `Missing ${missing.join(' and ')}; recruiting parsers cannot reliably index candidate profiles or trigger interview invites.`
        : `缺少${missing.join('与')}，招聘系统无法建立唯一候选人主档案或触发面试通知。`,
    });
  } else if (!hasValidEmail) {
    score -= 10;
    checks.push({
      id: 'contact-completeness',
      label: isEn ? 'Contact field completeness' : '联系方式字段完整度',
      status: 'warn',
      badge: isEn ? 'Invalid email format' : '邮箱格式异常',
      detail: isEn
        ? `Both phone and email were found, but "${email}" looks malformed and may break deduplication or automated replies.`
        : `已检测到手机与邮箱，但邮箱「${email}」格式不规范，可能导致自动去重与回信失败。`,
    });
  } else {
    checks.push({
      id: 'contact-completeness',
      label: isEn ? 'Contact field completeness' : '联系方式字段完整度',
      status: 'pass',
      badge: isEn ? 'Complete & indexable' : '完整可索引',
      detail: isEn
        ? 'Valid email and phone number are present in plain text for reliable candidate profile indexing.'
        : '电子邮箱与联系电话齐全且格式规范，可稳定完成 ATS 主索引建档。',
    });
  }

  // 3. Date format consistency (YYYY.MM / 至今 / Present ratio) — only active sections in sectionOrder
  const dateTokens = [
    ...(orderedSet.has('experience') ? doc.experience.flatMap((e) => [e.startDate, e.endDate]) : []),
    ...(orderedSet.has('projects') ? doc.projects.flatMap((p) => [p.startDate, p.endDate]) : []),
    ...(orderedSet.has('education') ? doc.education.flatMap((ed) => [ed.startDate, ed.endDate]) : []),
  ]
    .map((t) => (t || '').trim())
    .filter(Boolean);

  if (dateTokens.length === 0) {
    score -= 10;
    checks.push({
      id: 'date-consistency',
      label: isEn ? 'Timeline date consistency' : '时间轴日期格式一致性',
      status: 'warn',
      badge: isEn ? 'Dates missing' : '待补充日期',
      detail: isEn
        ? 'No start/end dates detected; ATS parsers will not be able to compute tenure or timeline continuity.'
        : '尚未检测到起止年月字段，ATS 将无法自动计算工作年限与时间连续性。',
    });
  } else {
    const validCount = dateTokens.filter(isStandardAtsDate).length;
    const ratio = validCount / dateTokens.length;
    const pct = Math.round(ratio * 100);
    if (ratio === 1) {
      checks.push({
        id: 'date-consistency',
        label: isEn ? 'Timeline date consistency' : '时间轴日期格式一致性',
        status: 'pass',
        badge: isEn ? '100% standard' : '100% 规范',
        detail: isEn
          ? `All ${dateTokens.length} date tokens match YYYY.MM / Present for clean tenure calculation.`
          : `共 ${dateTokens.length} 个时间标记，全部符合 YYYY.MM / 至今 标准，机筛工龄计算精准。`,
      });
    } else if (ratio >= 0.75) {
      score -= 8;
      checks.push({
        id: 'date-consistency',
        label: isEn ? 'Timeline date consistency' : '时间轴日期格式一致性',
        status: 'warn',
        badge: isEn ? `${pct}% standard` : `${pct}% 规范`,
        detail: isEn
          ? `${validCount}/${dateTokens.length} dates follow YYYY.MM / Present; standardize the rest to avoid tenure miscalculation.`
          : `${validCount}/${dateTokens.length} 个时间符合 YYYY.MM / 至今，建议统一其余日期格式避免年限误判。`,
      });
    } else {
      score -= 16;
      checks.push({
        id: 'date-consistency',
        label: isEn ? 'Timeline date consistency' : '时间轴日期格式一致性',
        status: 'fail',
        badge: isEn ? `${pct}% standard` : `${pct}% 规范`,
        detail: isEn
          ? `Only ${validCount}/${dateTokens.length} dates match YYYY.MM / Present; inconsistent dates can scramble ATS timelines.`
          : `仅 ${validCount}/${dateTokens.length} 个时间符合 YYYY.MM / 至今，非标准日期易导致 ATS 时间轴解析错乱。`,
      });
    }
  }

  // 4. Required core sections & standard heading recognition — strictly honors getEffectiveSectionOrder(doc)
  const hasName = Boolean((doc.basics.fullName || '').trim());
  const hasExpOrProj =
    (orderedSet.has('experience') && doc.experience.length > 0) ||
    (orderedSet.has('projects') && doc.projects.length > 0);
  const hasEdu = orderedSet.has('education') && doc.education.length > 0;
  const hasSkills =
    orderedSet.has('skills') &&
    doc.skills.some((s) => s.items.some((item) => item.trim().length > 0));
  const coreSectionFlags = [
    { label: isEn ? 'Name' : '姓名', ok: hasName },
    { label: isEn ? 'Experience / Projects' : '工作/项目经历', ok: hasExpOrProj },
    { label: isEn ? 'Education' : '教育背景', ok: hasEdu },
    { label: isEn ? 'Skills' : '专业技能', ok: hasSkills },
  ];
  const presentCoreCount = coreSectionFlags.filter((item) => item.ok).length;
  const missingCoreLabels = coreSectionFlags
    .filter((item) => !item.ok)
    .map((item) => item.label);

  if (presentCoreCount === 4) {
    checks.push({
      id: 'core-sections',
      label: isEn ? 'Core sections & standard headings' : '核心章节与标题识别',
      status: 'pass',
      badge: isEn ? '4/4 complete' : '4/4 完整',
      detail: isEn
        ? 'Name, experience/projects, education, and skills are all present under standard ATS-recognizable headings.'
        : '姓名、经历/项目、教育背景、专业技能四大核心区块齐全，均采用标准 ATS 章节标题。',
    });
  } else if (!hasName || !hasExpOrProj || missingCoreLabels.length >= 2) {
    score -= 24;
    checks.push({
      id: 'core-sections',
      label: isEn ? 'Core sections & standard headings' : '核心章节与标题识别',
      status: 'fail',
      badge: isEn ? `${presentCoreCount}/4 missing` : `${presentCoreCount}/4 缺项`,
      detail: isEn
        ? `Missing core blocks: ${missingCoreLabels.join(', ')}. Structured archiving will be incomplete.`
        : `缺少关键区块：${missingCoreLabels.join('、')}，招聘系统将无法完成基础结构化归档。`,
    });
  } else {
    score -= 10;
    checks.push({
      id: 'core-sections',
      label: isEn ? 'Core sections & standard headings' : '核心章节与标题识别',
      status: 'warn',
      badge: isEn ? `${presentCoreCount}/4 complete` : `${presentCoreCount}/4 完整`,
      detail: isEn
        ? `Missing "${missingCoreLabels.join(', ')}"; add this section to improve standard section indexing.`
        : `缺少「${missingCoreLabels.join('、')}」区块，建议补全以提升标准章节标题识别率。`,
    });
  }

  // 5. Text purity (zero-width/hidden chars & excessive blank lines) — scoped to rendered sections
  const allTextFragments: string[] = [
    doc.basics.fullName,
    doc.basics.headline,
    doc.basics.email,
    doc.basics.phone,
    doc.basics.location,
    doc.basics.website || '',
    doc.basics.github || '',
    ...(orderedSet.has('summary') ? [doc.basics.summary] : []),
    ...(orderedSet.has('experience')
      ? doc.experience.flatMap((e) => [
          e.company,
          e.role,
          e.department || '',
          ...e.techStack,
          ...e.bullets.map((b) => b.text),
        ])
      : []),
    ...(orderedSet.has('projects')
      ? doc.projects.flatMap((p) => [
          p.name,
          p.role,
          p.summary || '',
          ...p.techStack,
          ...p.bullets.map((b) => b.text),
        ])
      : []),
    ...(orderedSet.has('skills') ? doc.skills.flatMap((s) => [s.category, ...s.items]) : []),
    ...(orderedSet.has('education')
      ? doc.education.flatMap((ed) => [ed.school, ed.degree, ed.major, ed.gpa || '', ed.honors || ''])
      : []),
    ...(orderedSet.has('certifications') ? doc.certifications : []),
    ...(doc.customSections || []).flatMap((cs) => [cs.title, ...cs.items]),
  ];

  const hasHiddenChars = allTextFragments.some((text) => HIDDEN_OR_CONTROL_CHAR_REGEX.test(text));
  const hasExcessiveWhitespace = allTextFragments.some((text) =>
    EXCESSIVE_WHITESPACE_REGEX.test(text),
  );

  if (hasHiddenChars) {
    score -= 18;
    checks.push({
      id: 'text-purity',
      label: isEn ? 'Text stream purity' : '文本流纯净度检测',
      status: 'fail',
      badge: isEn ? 'Hidden chars' : '含异常字符',
      detail: isEn
        ? 'Detected zero-width characters, control codes, or private-use glyphs that can break tokenization.'
        : '检测到零宽字符、控制符或私有区图标字符，可能导致 ATS 分词中断或触发防作弊降权。',
    });
  } else if (hasExcessiveWhitespace) {
    score -= 8;
    checks.push({
      id: 'text-purity',
      label: isEn ? 'Text stream purity' : '文本流纯净度检测',
      status: 'warn',
      badge: isEn ? 'Excessive whitespace' : '含超长空白',
      detail: isEn
        ? 'Detected 3+ consecutive blank lines or wide spaces that may split paragraphs unexpectedly.'
        : '检测到连续 3 行以上空行或超长空格缩进，建议清理以防止机筛段落错误切分。',
    });
  } else {
    checks.push({
      id: 'text-purity',
      label: isEn ? 'Text stream purity' : '文本流纯净度检测',
      status: 'pass',
      badge: isEn ? 'Clean UTF-8' : '纯净文本',
      detail: isEn
        ? 'Zero hidden characters, control bytes, or excessive blank runs detected—clean copyable UTF-8 text.'
        : '未检出隐藏字符、控制符或异常超长空行，纯矢量 UTF-8 文本可直接无损复制。',
    });
  }

  const atsDimensionScore = audit.dimensions.find((d) => d.key === 'ats')?.score ?? 100;

  return {
    score: Math.max(0, Math.min(100, score)),
    atsDimensionScore,
    isMultiColumn,
    templateId: manifest.id,
    shell: manifest.shell,
    layoutVariant: manifest.layoutVariant,
    checks,
  };
}

function extractSectionPreviewLines(
  doc: ResumeDocument,
  sectionKey: ResumeSectionKey,
  isEn: boolean,
): string[] {
  switch (sectionKey) {
    case 'summary':
      return doc.basics.summary.trim()
        ? [`[${isEn ? 'Summary' : '个人优势'}] ${doc.basics.summary.trim().slice(0, 64)}`]
        : [];
    case 'experience':
      return doc.experience.flatMap((exp) => [
        `${exp.company} — ${exp.role} (${formatAtsDateToken(exp.startDate, doc.locale)}-${formatAtsDateToken(exp.endDate, doc.locale)})`,
        ...exp.bullets.slice(0, 2).map((b) => `• ${b.text}`),
      ]);
    case 'projects':
      return doc.projects.slice(0, 2).flatMap((proj) => [
        `${proj.name}${proj.role ? ` — ${proj.role}` : ''}`,
        ...proj.bullets.slice(0, 1).map((b) => `• ${b.text}`),
      ]);
    case 'skills':
      return doc.skills
        .slice(0, 3)
        .map((s) => `${s.category}: ${s.items.slice(0, 4).join(', ')}`);
    case 'education':
      return doc.education
        .slice(0, 2)
        .map((ed) => `${ed.school} · ${ed.degree} (${formatAtsDateToken(ed.startDate, doc.locale)}-${formatAtsDateToken(ed.endDate, doc.locale)})`);
    case 'certifications':
      return doc.certifications.length > 0
        ? [`[${isEn ? 'Certifications' : '证书荣誉'}] ${doc.certifications.slice(0, 2).join(' · ')}`]
        : [];
  }
}

/**
 * Deterministically simulates how a naive horizontal row-scanning PDF parser can interleave
 * left and right columns according to the active template's real manifest partition and active sections.
 */
export function buildSimulatedInterleavedLines(
  rawDoc: ResumeDocument,
  manifest: TemplateRenderManifest,
  orderedSections: ResumeSectionKey[],
  isEn: boolean,
): string[] {
  const doc = resolveAtsEffectiveDoc(rawDoc);
  const split = resolveMultiColumnSplitSpec(manifest, orderedSections, doc);
  const contactLines = [doc.basics.email, doc.basics.phone, doc.basics.location].filter(Boolean);
  const customLines = (doc.customSections || [])
    .filter((cs) => cs.items.length > 0)
    .flatMap((cs) => [`[${cs.title}] ${cs.items[0]}`]);

  const leftLines: string[] = [
    ...(split.leftIncludesContact ? contactLines : []),
    ...split.leftSections.flatMap((key) => extractSectionPreviewLines(doc, key, isEn)),
    ...(split.leftIncludesCustom ? customLines : []),
  ];

  const rightLines: string[] = [
    ...(split.rightIncludesContact ? contactLines : []),
    ...split.rightSections.flatMap((key) => extractSectionPreviewLines(doc, key, isEn)),
    ...(split.rightIncludesCustom ? customLines : []),
  ];

  const count = Math.min(8, Math.max(leftLines.length, rightLines.length));
  const lines: string[] = [];
  for (let i = 0; i < count; i++) {
    const left = leftLines[i];
    const right = rightLines[i];
    if (left && right) {
      lines.push(`${left}   ${isEn ? '[COL-MERGE]' : '[跨栏拼接]'}   ${right}`);
    } else if (right) {
      lines.push(right);
    } else if (left) {
      lines.push(left);
    }
  }
  return lines;
}

const PRODUCT_DEMOGRAPHIC_ZH_CONTEXT_REGEX =
  /(?:用户|目标|受众|客群|人群|群体|消费者|客户|患者|儿童|青少年|少儿|幼儿|老人|长者|老年|学生|学员|受访|样本|画像|面向|针对|覆盖|触达|服务|洞察|调研|统计|平均|主力)/;

const PRODUCT_AGE_SUFFIX_ZH_REGEX =
  /^\s*(?:[-~～—–至到]\s*\d|(?:以上|以下|左右)?\s*(?:用户|受众|客群|人群|群体|消费者|客户|患者|儿童|青少年|少儿|幼儿|老人|长者|老年|学生|学员|女性|男性|家庭|样本|群体|阶段|区间|占比|转化))/;

const PRODUCT_DEMOGRAPHIC_EN_PREFIX_REGEX =
  /\b(?:user|users|target|customer|customers|client|clients|audience|audiences|demographic|demographics|patient|patients|student|students|child|children|kid|kids|teen|teens|adult|adults|senior|seniors|population|cohort|segment|group|groups|average|avg|median|mean|minimum|maximum|min|max|under|over|below|above|between|of|school|legal|working|voting|retirement)\s*$/i;

function hasEeoAgeOrDobRisk(corpus: string): boolean {
  if (!corpus) return false;
  const clauses = corpus.split(/[\r\n。！？；;]+/);

  for (const rawClause of clauses) {
    const clause = rawClause.trim();
    if (!clause) continue;

    // 1. Explicit birth date / DOB labels (CN & EN, including "Date of birth:" with or without trailing digits on same token)
    const zhDobMatch = clause.match(/出生(?:年月|日期)|生于\s*(?:19|20)\d{2}/);
    if (zhDobMatch && zhDobMatch.index !== undefined) {
      const before = clause.slice(0, zhDobMatch.index);
      if (!PRODUCT_DEMOGRAPHIC_ZH_CONTEXT_REGEX.test(before)) {
        return true;
      }
    }
    if (
      /\b(?:date\s+of\s+birth|birth\s*date)\s*[:：]/i.test(clause) ||
      /\b(?:date\s+of\s+birth|dob|birth\s*date)\s*(?:[:：=-]|\bis\b)\s*(?:\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b)/i.test(
        clause,
      )
    ) {
      return true;
    }

    // 2. Chinese explicit "年龄" label (excluding demographic/range phrases like "目标用户年龄25-35" / "用户年龄")
    const zhAgeLabelRe = /(?:个人|本人)?年龄\s*[:：]?\s*([1-6]\d)(?!\d)/g;
    let zhLabelMatch: RegExpExecArray | null;
    while ((zhLabelMatch = zhAgeLabelRe.exec(clause)) !== null) {
      const before = clause.slice(0, zhLabelMatch.index);
      const after = clause.slice(zhLabelMatch.index + zhLabelMatch[0].length);
      if (PRODUCT_DEMOGRAPHIC_ZH_CONTEXT_REGEX.test(before)) continue;
      if (PRODUCT_AGE_SUFFIX_ZH_REGEX.test(after)) continue;
      return true;
    }

    // 3. Chinese standalone personal age "27岁 / 前端工程师", "27岁，中共党员", "本人 26 岁" (no ASCII \b bug after 岁)
    const zhSuiRe = /(?:^|[｜|·/，,（(\s]|(?:本人|现年|今年)\s*)([1-6]\d)\s*岁/g;
    let suiMatch: RegExpExecArray | null;
    while ((suiMatch = zhSuiRe.exec(clause)) !== null) {
      const numStart = suiMatch.index;
      // Check sub-segment since last personal field delimiter (｜ | · /) or start of clause
      const subBefore = clause.slice(0, numStart);
      const localLeft = subBefore.split(/[｜|·/]/).pop() ?? subBefore;
      const after = clause.slice(suiMatch.index + suiMatch[0].length);
      if (/\d\s*[-~～—–至到]\s*$/.test(subBefore)) continue;
      if (PRODUCT_DEMOGRAPHIC_ZH_CONTEXT_REGEX.test(localLeft)) continue;
      if (PRODUCT_AGE_SUFFIX_ZH_REGEX.test(after)) continue;
      return true;
    }

    // 4. English "Age 27" / "Age: 27" (colon optional; excludes "target user age 25-35", "average age 28", etc.)
    const enAgeRe = /\bage\s*(?:[:：=-]\s*|\s+is\s+|\s+)([1-6]\d)\b/gi;
    let enMatch: RegExpExecArray | null;
    while ((enMatch = enAgeRe.exec(clause)) !== null) {
      const before = clause.slice(0, enMatch.index);
      const localLeft = before.split(/[｜|·/,()[\]]/).pop() ?? before;
      const after = clause.slice(enMatch.index + enMatch[0].length);
      if (PRODUCT_DEMOGRAPHIC_EN_PREFIX_REGEX.test(localLeft)) continue;
      if (/^\s*(?:[-–—~]|\bto\b)\s*\d/i.test(after)) continue;
      if (/^\s*(?:%|years?\s+old\s+(?:users?|customers?|patients?|children|adults|cohort|audience|segment))/i.test(after)) {
        continue;
      }
      return true;
    }
  }

  return false;
}

function hasEeoGenderRisk(corpus: string): boolean {
  if (!corpus) return false;
  if (
    /\b(?:gender|sex)\s*[:：]\s*(?:male|female|man|woman|non[- ]?binary|enby|nb|trans(?:gender)?|agender|genderqueer|genderfluid|fluid|intersex|other|prefer\s+not\s+to\s+(?:say|disclose)|[mf]\b)/i.test(
      corpus,
    )
  ) {
    return true;
  }
  const clauses = corpus.split(/[\r\n。！？；;]+/);
  for (const rawClause of clauses) {
    const clause = rawClause.trim();
    if (!clause) continue;
    const zhLabelMatch = clause.match(/性别\s*[:：]?\s*(?:男|女|非二元)/);
    if (zhLabelMatch && zhLabelMatch.index !== undefined) {
      const before = clause.slice(0, zhLabelMatch.index);
      const localLeft = before.split(/[｜|·/，,]/).pop() ?? before;
      if (!PRODUCT_DEMOGRAPHIC_ZH_CONTEXT_REGEX.test(localLeft)) {
        return true;
      }
    }
    if (
      /(?:^|[｜|·/，,（(])\s*(?:性别男|性别女|(?:男|女)\s*[/｜|·]\s*(?:[1-6]\d\s*岁|汉族|中共党员|预备党员|共青团员|群众|已婚|未婚|本科|硕士|博士))/.test(
        clause,
      )
    ) {
      return true;
    }
  }
  return false;
}

function hasEeoPoliticalMaritalRisk(corpus: string): boolean {
  if (!corpus) return false;
  // 1. Standalone sensitive party/league memberships & explicit personal status labels
  if (
    /(?:中共党员|中国共产党党员|中共预备党员|预备党员|共青团员|民主党派|政治面貌\s*[:：]?|婚姻状况\s*[:：]?|婚育状况\s*[:：]?|婚否\s*[:：]?|民族\s*[:：]\s*[\u4e00-\u9fff]+|\b(?:marital\s+status|political\s+(?:affiliation|status))\b)/i.test(
      corpus,
    )
  ) {
    return true;
  }

  // 2. "群众" ONLY in standalone personal-attribute slot context (never in "深入群众调研", "服务群众", "人民群众")
  if (/(?:^|[\r\n｜|·/，,；;（(])\s*群众\s*(?=$|[\r\n｜|·/，,；;）)])/.test(corpus)) {
    return true;
  }

  // 3. "已婚 | 未婚 | 已育 | 未育" ONLY in personal self-description/field context (never "已婚用户转化率", "未婚人群")
  const clauses = corpus.split(/[\r\n。！？；;]+/);
  for (const rawClause of clauses) {
    const clause = rawClause.trim();
    if (!clause) continue;
    if (/(?:(?:婚姻|婚育|婚否)\s*[:：]?\s*(?:已婚|未婚|离异|已育|未育)|本人\s*(?:已婚|未婚|已育|未育))/.test(clause)) {
      return true;
    }
    const fourCharMatch = clause.match(/(?:已婚已育|已婚未育|未婚未育)/);
    if (fourCharMatch && fourCharMatch.index !== undefined) {
      const before = clause.slice(0, fourCharMatch.index);
      const localLeft = before.split(/[｜|·/，,]/).pop() ?? before;
      const after = clause.slice(fourCharMatch.index + fourCharMatch[0].length);
      if (
        !PRODUCT_DEMOGRAPHIC_ZH_CONTEXT_REGEX.test(localLeft) &&
        !/^\s*(?:用户|人群|客群|群体|女性|男性|家庭|妈妈|宝妈|消费者|客户|样本|受访|占比|比例|转化)/.test(after)
      ) {
        return true;
      }
    }
    if (
      /(?:^|[｜|·/，,（(])\s*(?:已婚|未婚|已育|未育)(?:\s*[/｜|·]\s*(?:已育|未育))?\s*(?=$|[｜|·/，,）)])/.test(
        clause,
      )
    ) {
      return true;
    }
  }

  return false;
}

function collectVisibleRenderedTextsForEeo(
  rawDoc: ResumeDocument,
  effectiveDoc: ResumeDocument,
  orderedSet: Set<ResumeSectionKey>,
): string[] {
  const collectFromDocView = (view: ResumeDocument): string[] => [
    view.basics.fullName,
    view.basics.headline,
    view.basics.location,
    view.basics.yearsOfExperience || '',
    ...(orderedSet.has('summary') ? [view.basics.summary] : []),
    ...(orderedSet.has('experience')
      ? view.experience.flatMap((exp) => [
          exp.company,
          exp.role,
          exp.department || '',
          exp.location || '',
          ...exp.bullets.map((b) => b.text),
        ])
      : []),
    ...(orderedSet.has('projects')
      ? view.projects.flatMap((proj) => [
          proj.name,
          proj.role,
          proj.summary || '',
          ...proj.bullets.map((b) => b.text),
        ])
      : []),
    ...(orderedSet.has('education')
      ? view.education.flatMap((ed) => [
          ed.school,
          ed.degree,
          ed.major,
          ed.location || '',
          ed.gpa || '',
          ed.honors || '',
        ])
      : []),
    ...(orderedSet.has('skills')
      ? view.skills.flatMap((sk) => [sk.category, ...sk.items])
      : []),
    ...(orderedSet.has('certifications') ? view.certifications : []),
    ...(view.customSections || [])
      .filter((cs) => cs.items.some((item) => item.trim().length > 0))
      .flatMap((cs) => [cs.title, ...cs.items]),
  ];

  if (rawDoc.locale === 'en-US') {
    return collectFromDocView(effectiveDoc);
  }

  if (rawDoc.locale !== 'bilingual' || !rawDoc.enTranslation) {
    return collectFromDocView(rawDoc);
  }

  // Bilingual mode renders BOTH non-empty Chinese base text AND non-empty English overlay text simultaneously!
  const en = rawDoc.enTranslation;
  const bilingualOverlayFragments: string[] = [
    en.basics?.fullName || '',
    en.basics?.headline || '',
    en.basics?.location || '',
    en.basics?.yearsOfExperience || '',
    ...(orderedSet.has('summary') ? [en.basics?.summary || ''] : []),
    ...(orderedSet.has('experience')
      ? rawDoc.experience.flatMap((exp) => {
          const tr = en.experience?.[exp.id];
          if (!tr) return [];
          return [
            tr.company || '',
            tr.role || '',
            tr.department || '',
            tr.location || '',
            ...exp.bullets.map((b) => tr.bullets?.[b.id] || ''),
          ];
        })
      : []),
    ...(orderedSet.has('projects')
      ? rawDoc.projects.flatMap((proj) => {
          const tr = en.projects?.[proj.id];
          if (!tr) return [];
          return [
            tr.name || '',
            tr.role || '',
            tr.summary || '',
            ...proj.bullets.map((b) => tr.bullets?.[b.id] || ''),
          ];
        })
      : []),
    ...(orderedSet.has('education')
      ? rawDoc.education.flatMap((ed) => {
          const tr = en.education?.[ed.id];
          if (!tr) return [];
          return [
            tr.school || '',
            tr.degree || '',
            tr.major || '',
            tr.location || '',
            tr.gpa || '',
            tr.honors || '',
          ];
        })
      : []),
    ...(orderedSet.has('skills')
      ? rawDoc.skills.flatMap((sk) => {
          const tr = en.skills?.[sk.id];
          return tr ? [tr.category || '', ...(tr.items || [])] : [];
        })
      : []),
    ...(orderedSet.has('certifications') ? en.certifications || [] : []),
    ...(rawDoc.customSections || []).flatMap((cs) => {
      const tr = en.customSections?.[cs.id];
      const hasAnyVisibleItem =
        cs.items.some((item) => item.trim().length > 0) ||
        (tr?.items || []).some((item) => item.trim().length > 0);
      if (!hasAnyVisibleItem || !tr) return [];
      return [tr.title || '', ...(tr.items || [])];
    }),
  ];

  return [...collectFromDocView(rawDoc), ...bilingualOverlayFragments];
}

/**
 * Evaluates portal-specific ATS rules across Domestic (Beisen / Moka / Boss) vs.
 * Global/MNC (Workday / Greenhouse / Lever) tracks.
 */
export function evaluateAtsPortalTrack(
  rawDoc: ResumeDocument,
  structuralReport: AtsStructuralReadabilityReport,
  options?: { track?: AtsPortalTrack; locale?: UiLocale },
): AtsDualTrackReport {
  const track: AtsPortalTrack = options?.track ?? 'domestic';
  const isEn = (options?.locale ?? 'zh-CN') === 'en-US';
  const doc = resolveAtsEffectiveDoc(rawDoc);
  const orderedSections = getEffectiveSectionOrder(doc);
  const orderedSet = new Set<ResumeSectionKey>(orderedSections);

  if (track === 'domestic') {
    let trackScore = 100;
    const checks: AtsTrackCheckItem[] = [];

    // 1. Education 4-element completeness: school / degree / major / exact YYYY.MM dates
    if (!orderedSet.has('education') || doc.education.length === 0) {
      trackScore -= 28;
      checks.push({
        id: 'domestic-edu-four-elements',
        label: isEn
          ? 'Education 4-Element Completeness (School / Degree / Major / YYYY.MM)'
          : '教育四要素完整性（院校 / 学历 / 专业 / 精确年月）',
        status: 'fail',
        badge: isEn ? 'Education missing' : '缺教育四要素',
        detail: isEn
          ? 'Beisen/Moka portals require complete school, degree, major, and exact YYYY.MM enrollment/graduation dates for degree verification.'
          : '北森/Moka 网申强校验教育背景，当前未启用或未填写教育经历，建议补齐院校、学历、专业与精确到月的起止时间。',
      });
    } else {
      const missingCoreParts: string[] = [];
      let hasImpreciseDate = false;
      doc.education.forEach((edu, idx) => {
        const prefix = doc.education.length > 1 ? `#${idx + 1} ` : '';
        if (!edu.school.trim()) missingCoreParts.push(`${prefix}${isEn ? 'school' : '院校'}`);
        if (!edu.degree.trim()) missingCoreParts.push(`${prefix}${isEn ? 'degree' : '学历'}`);
        if (!edu.major.trim()) missingCoreParts.push(`${prefix}${isEn ? 'major' : '专业'}`);
        const startOk = STANDARD_DATE_TOKEN_REGEX.test((edu.startDate || '').trim());
        const endRaw = (edu.endDate || '').trim();
        const endOk =
          STANDARD_DATE_TOKEN_REGEX.test(endRaw) ||
          endRaw === '至今' ||
          /^present$/i.test(endRaw);
        if (!startOk || !endOk) {
          hasImpreciseDate = true;
        }
      });

      if (missingCoreParts.length > 0) {
        trackScore -= 24;
        checks.push({
          id: 'domestic-edu-four-elements',
          label: isEn
            ? 'Education 4-Element Completeness (School / Degree / Major / YYYY.MM)'
            : '教育四要素完整性（院校 / 学历 / 专业 / 精确年月）',
          status: 'fail',
          badge: isEn ? 'Missing core element' : '四要素缺项',
          detail: isEn
            ? `Missing ${missingCoreParts.join(', ')}. Domestic ATS forms auto-drop incomplete education records during degree screening.`
            : `教育经历缺失「${missingCoreParts.join('、')}」，北森/Moka 自动回填表单时易导致第一学历或专业硬筛误判。`,
        });
      } else if (hasImpreciseDate) {
        trackScore -= 12;
        checks.push({
          id: 'domestic-edu-four-elements',
          label: isEn
            ? 'Education 4-Element Completeness (School / Degree / Major / YYYY.MM)'
            : '教育四要素完整性（院校 / 学历 / 专业 / 精确年月）',
          status: 'warn',
          badge: isEn ? 'Month precision needed' : '需精确到年月',
          detail: isEn
            ? 'School, degree, and major are present, but enrollment/graduation dates should use exact YYYY.MM format for cohort verification.'
            : '院校、学历与专业已填，但起止日期未统一为精确 YYYY.MM 格式，可能影响届别与学制自动核验。',
        });
      } else {
        checks.push({
          id: 'domestic-edu-four-elements',
          label: isEn
            ? 'Education 4-Element Completeness (School / Degree / Major / YYYY.MM)'
            : '教育四要素完整性（院校 / 学历 / 专业 / 精确年月）',
          status: 'pass',
          badge: isEn ? '4/4 complete' : '4/4 要素齐全',
          detail: isEn
            ? 'All education entries include school, degree, major, and exact YYYY.MM dates for clean Beisen/Moka parsing.'
            : '院校、学历、专业与精确起止年月四要素完整，北森/Moka 可精准提取第一学历与毕业届别。',
        });
      }
    }

    // 2. Full-time vs. Internship vs. Part-Time/Freelance tenure separation (campus vs. social-hire layered check)
    const stage = doc.targetProfile?.careerStage || 'employed-active';
    const isCampus = stage === 'campus-intern' || stage === 'campus-grad';
    const internTitleRegex = /(?:实习|\bintern(?:ship)?\b)/i;
    let fullTimeCount = 0;
    let taggedInternCount = 0;
    let partTimeCount = 0;
    let freelanceCount = 0;
    const untaggedInternRoles: typeof doc.experience = [];

    for (const exp of doc.experience) {
      const empType = exp.employmentType ?? 'full-time';
      const looksInternByTitle = internTitleRegex.test(`${exp.role} ${exp.department || ''}`);
      if (empType === 'internship') {
        taggedInternCount += 1;
      } else if (looksInternByTitle) {
        untaggedInternRoles.push(exp);
        taggedInternCount += 1;
      } else if (empType === 'part-time') {
        partTimeCount += 1;
      } else if (empType === 'freelance') {
        freelanceCount += 1;
      } else {
        fullTimeCount += 1;
      }
    }

    const partTimeOrFreelanceCount = partTimeCount + freelanceCount;
    const campusHasFullTime = isCampus && fullTimeCount > 0;
    const socialMixedWithoutYoe =
      !isCampus &&
      fullTimeCount > 0 &&
      (taggedInternCount > 0 || partTimeOrFreelanceCount > 0) &&
      !(doc.basics.yearsOfExperience || '').trim();

    if (untaggedInternRoles.length > 0) {
      const mismatchedType = untaggedInternRoles[0].employmentType ?? 'full-time';
      const mismatchedLabelEn =
        mismatchedType === 'part-time'
          ? 'part-time'
          : mismatchedType === 'freelance'
            ? 'freelance'
            : 'full-time';
      const mismatchedLabelZh =
        mismatchedType === 'part-time'
          ? '兼职'
          : mismatchedType === 'freelance'
            ? '自由职业'
            : '全职';
      trackScore -= 16;
      checks.push({
        id: 'domestic-tenure-separation',
        label: isEn
          ? 'Full-Time vs. Internship Tenure Separation'
          : '全职与实习经历年限剥离（校招 / 社招分层）',
        status: 'warn',
        badge: isEn ? 'Untagged internship' : '实习/全职混标',
        detail: isEn
          ? `"${untaggedInternRoles[0].company}" mentions internship in title but is marked ${mismatchedLabelEn}; switch employmentType to Internship so social-hire tenure isn't miscalculated.`
          : `「${untaggedInternRoles[0].company}」头衔含实习字样但用工性质仍标为${mismatchedLabelZh}，建议切换为「实习」以防国内网申误算社招工龄或引发背调歧义。`,
      });
    } else if (campusHasFullTime) {
      trackScore -= 12;
      checks.push({
        id: 'domestic-tenure-separation',
        label: isEn
          ? 'Full-Time vs. Internship Tenure Separation'
          : '全职与实习经历年限剥离（校招 / 社招分层）',
        status: 'warn',
        badge: isEn ? 'Campus role tag check' : '校招身份提醒',
        detail: isEn
          ? 'Campus/internship profile contains entries marked full-time; mark pre-graduation roles as Internship to preserve fresh-graduate eligibility.'
          : '当前为校招/实习求职画像，但存在标记为「全职」的经历；在校期间实习建议明确标为实习，避免北森机筛误判丧失应届生资格。',
      });
    } else if (socialMixedWithoutYoe) {
      trackScore -= 10;
      const nonFullTimeEn = [
        ...(taggedInternCount > 0 ? [`internship (${taggedInternCount})`] : []),
        ...(partTimeCount > 0 ? [`part-time (${partTimeCount})`] : []),
        ...(freelanceCount > 0 ? [`freelance (${freelanceCount})`] : []),
      ].join(' / ');
      const nonFullTimeZh = [
        ...(taggedInternCount > 0 ? [`${taggedInternCount} 段实习`] : []),
        ...(partTimeCount > 0 ? [`${partTimeCount} 段兼职`] : []),
        ...(freelanceCount > 0 ? [`${freelanceCount} 段自由职业`] : []),
      ].join('、');
      checks.push({
        id: 'domestic-tenure-separation',
        label: isEn
          ? 'Full-Time vs. Internship Tenure Separation'
          : '全职与实习经历年限剥离（校招 / 社招分层）',
        status: 'warn',
        badge: isEn ? 'Clarify full-time YoE' : '建议明示全职年限',
        detail: isEn
          ? `Contains both full-time (${fullTimeCount}) and ${nonFullTimeEn} stints without explicit Years of Experience in Basics; add full-time YoE to prevent Moka/Boss tenure confusion.`
          : `同时包含 ${fullTimeCount} 段全职与 ${nonFullTimeZh}经历，建议在基础信息写明「全职 X 年经验」，防止社招机筛将非全职经历计入或漏算年限。`,
      });
    } else {
      const extraBreakdownEn =
        partTimeOrFreelanceCount > 0
          ? `, ${partTimeCount} part-time, and ${freelanceCount} freelance`
          : '';
      const extraBreakdownZh =
        partTimeOrFreelanceCount > 0
          ? `、${partTimeCount} 段兼职与 ${freelanceCount} 段自由职业`
          : '';
      checks.push({
        id: 'domestic-tenure-separation',
        label: isEn
          ? 'Full-Time vs. Internship Tenure Separation'
          : '全职与实习经历年限剥离（校招 / 社招分层）',
        status: 'pass',
        badge: isEn ? 'Cleanly separated' : '全职/实习清晰剥离',
        detail: isEn
          ? `${isCampus ? 'Campus track' : 'Experienced track'}: ${fullTimeCount} full-time${partTimeOrFreelanceCount > 0 ? `, ${taggedInternCount} internship${extraBreakdownEn}` : ` and ${taggedInternCount} internship`} role(s) cleanly typed for domestic ATS tenure calculation.`
          : `${isCampus ? '校招/实习分层' : '社招全职分层'}：已清晰区分 ${fullTimeCount} 段全职${partTimeOrFreelanceCount > 0 ? `、${taggedInternCount} 段实习${extraBreakdownZh}` : `与 ${taggedInternCount} 段实习`}经历，国内网申工龄核算无歧义。`,
      });
    }

    // 3. Domestic portal baseline fields & Boss/Beisen parser compatibility
    const missingPortalFields: string[] = [];
    if (!(doc.basics.phone || '').trim()) missingPortalFields.push(isEn ? 'phone' : '手机号');
    if (!(doc.basics.email || '').trim()) missingPortalFields.push(isEn ? 'email' : '邮箱');
    const missingSoftFields: string[] = [];
    if (!(doc.basics.location || '').trim()) missingSoftFields.push(isEn ? 'city' : '意向/所在城市');
    if (!(doc.basics.yearsOfExperience || '').trim()) {
      missingSoftFields.push(isEn ? 'YoE / cohort' : '工作年限/毕业届别');
    }

    if (missingPortalFields.length > 0) {
      trackScore -= 24;
      checks.push({
        id: 'domestic-portal-fields',
        label: isEn
          ? 'CN Portal Baseline & Parser Risks (Beisen · Moka · Boss)'
          : '国内网申基础信息与解析风险（北森 · Moka · Boss）',
        status: 'fail',
        badge: isEn ? 'Missing contact' : '缺少核心联系项',
        detail: isEn
          ? `Missing ${missingPortalFields.join(', ')}; domestic portals require phone + email for SMS/email interview scheduling.`
          : `缺少${missingPortalFields.join('、')}，北森/Moka/Boss 无法创建候选人联系卡片或下发笔面试通知。`,
      });
    } else if (structuralReport.isMultiColumn || missingSoftFields.length > 0) {
      trackScore -= structuralReport.isMultiColumn ? 10 : 6;
      checks.push({
        id: 'domestic-portal-fields',
        label: isEn
          ? 'CN Portal Baseline & Parser Risks (Beisen · Moka · Boss)'
          : '国内网申基础信息与解析风险（北森 · Moka · Boss）',
        status: 'warn',
        badge: structuralReport.isMultiColumn
          ? isEn
            ? 'Dual-col form risk'
            : '双栏回填留意'
          : isEn
            ? 'Add city / YoE'
            : '建议补齐城市/年限',
        detail: structuralReport.isMultiColumn
          ? isEn
            ? 'Multi-column PDFs may scramble field auto-fill on older Beisen web forms; verify parsed fields after upload or use Quick-apply copy.'
            : '双栏版式在部分传统国企/银行北森网申自动回填时可能跨栏错位，投递时建议配合右上角「网申字段一键复制」核对。'
          : isEn
            ? `Consider adding ${missingSoftFields.join(' & ')} so Boss/Moka filters match city and seniority tags immediately.`
            : `建议补充${missingSoftFields.join('与')}，提升 Boss 直聘与 Moka 城市/年限筛选命中率。`,
      });
    } else {
      checks.push({
        id: 'domestic-portal-fields',
        label: isEn
          ? 'CN Portal Baseline & Parser Risks (Beisen · Moka · Boss)'
          : '国内网申基础信息与解析风险（北森 · Moka · Boss）',
        status: 'pass',
        badge: isEn ? 'CN Portal Ready' : '国内网申就绪',
        detail: isEn
          ? 'Phone, email, city, YoE/cohort, and single-column linear stream are ready for Beisen, Moka, and Boss.'
          : '手机、邮箱、城市、年限/届别齐全且单栏线性流清晰，可直接投递北森、Moka 与 Boss 附件简历。',
      });
    }

    return {
      track,
      score: Math.max(0, Math.min(100, trackScore)),
      checks,
    };
  }

  // Global / MNC track (Workday / Greenhouse / Lever)
  let globalScore = 100;
  const globalChecks: AtsTrackCheckItem[] = [];

  // 1. Strict Anti-Discrimination / EEO Blocker (Avatar photo, age, gender, political/marital status)
  const hasVisibleAvatar = Boolean(
    rawDoc.basics.hasAvatar && rawDoc.layout.showAvatar !== false,
  );
  const personalScanCorpus = collectVisibleRenderedTextsForEeo(
    rawDoc,
    doc,
    orderedSet,
  ).join(' \n ');

  const eeoHits: string[] = [];
  if (hasVisibleAvatar) {
    eeoHits.push(isEn ? 'avatar photo (hasAvatar)' : '头像照片（hasAvatar）');
  }
  if (hasEeoAgeOrDobRisk(personalScanCorpus)) {
    eeoHits.push(isEn ? 'age / birth date' : '年龄/出生日期');
  }
  if (hasEeoGenderRisk(personalScanCorpus)) {
    eeoHits.push(isEn ? 'gender' : '性别');
  }
  if (hasEeoPoliticalMaritalRisk(personalScanCorpus)) {
    eeoHits.push(isEn ? 'political / marital / ethnicity info' : '政治面貌/婚育/民族');
  }

  if (eeoHits.length > 0) {
    globalScore -= 38;
    globalChecks.push({
      id: 'global-anti-discrimination',
      label: isEn
        ? 'EEO Anti-Discrimination Gate (Photo / Age / Gender / Political)'
        : '反歧视合规强拦截（头像照片 / 年龄 / 性别 / 政治面貌）',
      status: 'fail',
      badge: isEn ? 'Auto-Reject Risk (EEO)' : '高危标红 · 防自动拒信',
      detail: isEn
        ? `Detected ${eeoHits.join(', ')}. US/UK/AU/CA & MNC Workday/Greenhouse portals enforce strict anti-discrimination rules and frequently auto-reject résumés containing photos or protected attributes—disable Avatar and remove personal status fields immediately.`
        : `检测到「${eeoHits.join('、')}」！英美澳加及跨国外企（Workday / Greenhouse / Lever）严守反歧视合规红线，含头像照片、年龄、性别或政治面貌极易触发 HR 合规自动拒信，请立即关闭头像并删除敏感个人信息！`,
    });
  } else {
    globalChecks.push({
      id: 'global-anti-discrimination',
      label: isEn
        ? 'EEO Anti-Discrimination Gate (Photo / Age / Gender / Political)'
        : '反歧视合规强拦截（头像照片 / 年龄 / 性别 / 政治面貌）',
      status: 'pass',
      badge: isEn ? 'EEO Compliant' : '零敏感项 · EEO 合规',
      detail: isEn
        ? 'Zero avatar photo, age, gender, marital, or political attributes detected—compliant with US/UK/AU/CA & MNC screening rules.'
        : '未检出头像照片、年龄、性别、婚育或政治面貌等敏感个人信息，符合欧美澳加及外企 EEO 合规要求。',
    });
  }

  // 2. Standard English section headings & English date compatibility
  const rawDates = [
    ...doc.experience.flatMap((e) => [e.startDate, e.endDate]),
    ...doc.projects.flatMap((p) => [p.startDate, p.endDate]),
    ...doc.education.flatMap((ed) => [ed.startDate, ed.endDate]),
  ]
    .map((d) => (d || '').trim())
    .filter(Boolean);
  const hasChineseCustomTitle = (doc.customSections || []).some(
    (cs) => cs.items.length > 0 && /[\u4e00-\u9fff]/.test(cs.title),
  );
  const hasNonStandardGlobalDate = rawDates.some(
    (d) => !isStandardAtsDate(d) && !/^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}$/i.test(d),
  );

  if (rawDoc.locale === 'zh-CN') {
    globalScore -= 22;
    globalChecks.push({
      id: 'global-english-headings-dates',
      label: isEn
        ? 'Standard English Headings & Date Compatibility'
        : '标准英文章节名与英文日期解析兼容',
      status: 'fail',
      badge: isEn ? 'Chinese locale active' : '当前为中文简历模式',
      detail: isEn
        ? 'Résumé language is currently zh-CN. Switch résumé locale to English (en-US) so Workday/Greenhouse/Lever receive standard Experience / Education / Skills headings and "Present" date tokens.'
        : '当前简历语言为中文（zh-CN），海外 Workday / Greenhouse / Lever 英文解析器依赖 Experience / Education / Skills 标准英文标题与 Present 日期标记，建议切换为纯英文（EN）版本投递。',
    });
  } else if (rawDoc.locale === 'bilingual' || hasChineseCustomTitle || hasNonStandardGlobalDate) {
    globalScore -= 10;
    globalChecks.push({
      id: 'global-english-headings-dates',
      label: isEn
        ? 'Standard English Headings & Date Compatibility'
        : '标准英文章节名与英文日期解析兼容',
      status: 'warn',
      badge: isEn ? 'Prefer pure EN & YYYY.MM' : '建议纯英文与标准日期',
      detail: isEn
        ? 'For overseas portals, prefer pure en-US mode over bilingual headings and standardize all dates to YYYY.MM or Present.'
        : '投递海外本土岗位建议优先导出纯英文（EN）而非中英双语混排标题，并将所有日期统一为 YYYY.MM / Present。',
    });
  } else {
    globalChecks.push({
      id: 'global-english-headings-dates',
      label: isEn
        ? 'Standard English Headings & Date Compatibility'
        : '标准英文章节名与英文日期解析兼容',
      status: 'pass',
      badge: isEn ? 'EN Standard Ready' : '英文标题/日期兼容',
      detail: isEn
        ? 'Standard English section headings and YYYY.MM / Present date tokens are clean for Workday, Greenhouse, and Lever.'
        : '标准英文分区标题与 YYYY.MM / Present 日期格式完备，兼容 Workday、Greenhouse 与 Lever 时间轴解析。',
    });
  }

  // 3. Weighted multi-column interleaving warning for global linear ATS parsers
  if (structuralReport.isMultiColumn) {
    globalScore -= 22;
    globalChecks.push({
      id: 'global-multicolumn-weight',
      label: isEn
        ? 'Weighted Multi-Column Interleaving Risk (Workday / Taleo)'
        : '双栏串栏风险加权提示（Workday / Taleo 严苛权重）',
      status: 'warn',
      badge: isEn ? 'High Interleave Weight' : '海外双栏高权重预警',
      detail: isEn
        ? `Global ATS engines (especially Workday & legacy Taleo) apply strict linear row extraction where "${structuralReport.templateId}" carries elevated cross-column merge risk; strongly prefer single-column ats-standard.`
        : `海外主流系统（尤以 Workday、Taleo 为代表）对多栏 PDF 线性按行抽取极为敏感，当前双栏模板（${structuralReport.templateId}）串行风险权重更高，强烈建议切换单栏 ATS 标准模板导出。`,
    });
  } else {
    globalChecks.push({
      id: 'global-multicolumn-weight',
      label: isEn
        ? 'Weighted Multi-Column Interleaving Risk (Workday / Taleo)'
        : '双栏串栏风险加权提示（Workday / Taleo 严苛权重）',
      status: 'pass',
      badge: isEn ? 'Single-Column Optimal' : '单栏线性最优',
      detail: isEn
        ? 'Single-column top-down DOM flow carries zero cross-column corruption risk on Workday, Greenhouse, and Lever.'
        : '当前为严格自上而下单栏线性流，在 Workday、Greenhouse 与 Lever 中具备最佳抗串行稳定性。',
    });
  }

  return {
    track,
    score: Math.max(0, Math.min(100, globalScore)),
    checks: globalChecks,
  };
}

export interface AtsXrayInspectorProps {
  document: ResumeDocument;
  audit: ResumeAuditReport;
  activeTemplateId?: string;
  rawExtractedText?: string;
  onLocateSection?: (sectionKey: string) => void;
  onAdoptKeyword?: (keyword: string) => void;
  onOpenImportModal?: () => void;
  onOpenQuickApplyCopy?: () => void;
}

const STATUS_CHIP_COLOR: Record<AtsCheckStatus, ChipColor> = {
  pass: 'lime',
  warn: 'yellow',
  fail: 'rose',
};

function getAtsRecognitionChipColor(score: number): ChipColor {
  if (score >= 85) return 'lime';
  if (score >= 70) return 'orange';
  return 'rose';
}

function renderStatusIcon(status: AtsCheckStatus) {
  if (status === 'pass') {
    return <RiCheckboxCircleLine className="size-4 shrink-0 text-status-lime-text" aria-hidden />;
  }
  if (status === 'warn') {
    return <RiAlertLine className="size-4 shrink-0 text-status-yellow-text" aria-hidden />;
  }
  return <RiCloseCircleLine className="size-4 shrink-0 text-status-rose-text" aria-hidden />;
}

interface XrayCopy {
  title: string;
  subtitle: string;
  importExternalCta: string;
  quickApplyCta: string;
  recognitionLabel: (score: number) => string;
  checklistTitle: string;
  checklistSubtitle: string;
  multiColBadge: string;
  singleColBadge: string;
  readabilityScore: (score: number) => string;
  section1Title: string;
  section2Title: string;
  section3Title: string;
  section3Subtitle: (orderSummary: string) => string;
  section4Title: string;
  section4Subtitle: string;
  streamViewLabel: string;
  streamModeLinear: string;
  streamModeRawCompare: string;
  streamModeInterleave: string;
  rawPaneTitle: string;
  structuredPaneTitle: string;
  interleaveNoticeTitle: string;
  interleaveNoticeBody: string;
  interleaveBadge: string;
  locateButton: string;
  missingHighRisk: string;
  notFilled: string;
  provenTag: string;
  skillsOnlyTag: string;
  missingMust: string;
  missingNice: string;
  addSkillCta: string;
  noJdHint: string;
  fieldLabels: {
    name: string;
    headline: string;
    email: string;
    phone: string;
    location: string;
    github: string;
    website: string;
    years: string;
    profile: string;
  };
  sectionChipLabels: Record<ResumeSectionKey, string> & {
    workItem: (idx: number) => string;
    projectItem: (idx: number) => string;
    educationItem: (idx: number) => string;
    customFallback: string;
  };
  skillsToggleAria: string;
  skillsPlainTab: string;
  skillsPillsTab: string;
  skillsEmpty: string;
  skillsPlainBadge: string;
  skillsPlainHint: string;
  skillsPillsBadge: string;
  skillsPillsHint: string;
  skillsFallbackCategory: string;
  portalTrackAria: string;
  portalTrackTitle: string;
  portalTrackSubtitle: string;
  portalTrackDomestic: string;
  portalTrackGlobal: string;
  portalTrackScore: (score: number) => string;
}

const XRAY_COPY: Record<UiLocale, XrayCopy> = {
  'zh-CN': {
    title: 'ATS 机器解析透视图',
    subtitle: '版式结构线性化示意（非商业 ATS 实测）· 实时校验当前模板阅读流顺序、关键字段完整度与纯文本纯净度',
    importExternalCta: '导入外部 PDF/DOCX 验 ATS',
    quickApplyCta: '网申字段一键复制',
    recognitionLabel: (score) => `纯矢量原生文本 · 识别度 ${score}%`,
    checklistTitle: 'ATS 结构解析自检清单',
    checklistSubtitle: '针对单双栏流向、联系方式、日期规范度、章节标题识别与文本纯净度的确定性预检',
    multiColBadge: '双栏风险',
    singleColBadge: '零串栏',
    readabilityScore: (score) => `结构可读性 ${score}/100`,
    section1Title: '1. 候选人基础字段识别',
    section2Title: '2. 目标 JD 关键词三层召回',
    section3Title: '3. 机筛阅读顺序抽取结果',
    section3Subtitle: (orderSummary) => `严格遵循当前章节排序（${orderSummary}）`,
    section4Title: '4. 技能 ATS 视图对比（胶囊标签 vs 纯文本分组）',
    section4Subtitle: '直观对比简历视觉胶囊标签与招聘系统实际读出的 Category: Skill A, Skill B 纯文本',
    streamViewLabel: '阅读流对比模式',
    streamModeLinear: '结构化线性流',
    streamModeRawCompare: '原始提取 vs 结构化',
    streamModeInterleave: '双栏串栏模拟',
    rawPaneTitle: '原始文件提取纯文本',
    structuredPaneTitle: '当前结构化线性流',
    interleaveNoticeTitle: '版式结构模拟 · 双栏跨栏串行风险对照',
    interleaveNoticeBody:
      '此视图仅基于当前模板布局结构模拟老旧按行扫描解析器可能产生的跨栏拼接（非特定商业 ATS 实测）；如投递严苛网申系统，建议改用单栏模板导出。',
    interleaveBadge: '版式结构模拟',
    locateButton: '定位编辑',
    missingHighRisk: '缺失（高风险）',
    notFilled: '未填写',
    provenTag: '（正文实证）',
    skillsOnlyTag: '（仅技能栏）',
    missingMust: '必备缺失',
    missingNice: '加分缺失',
    addSkillCta: '+技能',
    noJdHint: '尚未配置目标岗位 JD；在左侧「编辑 → 定位·JD」填入招聘要求后可实时检验三层关键词召回。',
    fieldLabels: {
      name: '姓名',
      headline: '职业头衔',
      email: '电子邮箱',
      phone: '联系电话',
      location: '所在地区',
      github: 'GitHub',
      website: '个人主页',
      years: '年限 / 届别',
      profile: '求职画像',
    },
    sectionChipLabels: {
      summary: '个人优势',
      experience: '工作经历',
      projects: '核心项目',
      skills: '专业技能',
      education: '教育背景',
      certifications: '证书荣誉',
      workItem: (idx) => `工作 #${idx}`,
      projectItem: (idx) => `项目 #${idx}`,
      educationItem: (idx) => `教育 #${idx}`,
      customFallback: '扩展模块',
    },
    skillsToggleAria: '技能 ATS 视图切换',
    skillsPlainTab: '纯文本分组',
    skillsPillsTab: '胶囊标签',
    skillsEmpty: '尚未添加专业技能分组；添加后可在此对比胶囊标签与 ATS 纯文本流效果。',
    skillsPlainBadge: 'ATS 实际读取文本流',
    skillsPlainHint: '无装饰图标 · 逗号分隔易检索',
    skillsPillsBadge: '视觉胶囊标签视图',
    skillsPillsHint: '人类面试官快速扫读效果',
    skillsFallbackCategory: '专业技能',
    portalTrackAria: '切换国内外双轨 ATS 仿真模式',
    portalTrackTitle: '国内外双轨 ATS 渠道专项仿真',
    portalTrackSubtitle: '按投递渠道切换专项规则：国内严查教育四要素与全职/实习年限剥离；海外/外企严拦照片/年龄/性别等反歧视红线',
    portalTrackDomestic: '国内网申模式（北森 · Moka · Boss）',
    portalTrackGlobal: '海外 / 外企模式（Workday · Greenhouse · Lever）',
    portalTrackScore: (score) => `渠道就绪度 ${score}/100`,
  },
  'en-US': {
    title: 'ATS Machine X-Ray Inspector',
    subtitle:
      'Layout structure linearization sketch (not a commercial ATS benchmark) · Inspects active reading order, required fields, and UTF-8 purity',
    importExternalCta: 'Import PDF/DOCX for ATS check',
    quickApplyCta: 'Quick-apply field copy',
    recognitionLabel: (score) => `Vector native text · Readability ${score}%`,
    checklistTitle: 'ATS Structural Self-Check',
    checklistSubtitle: 'Deterministic check across column layout, contact fields, date format, headings, and text purity',
    multiColBadge: 'Multi-column risk',
    singleColBadge: 'Single-column safe',
    readabilityScore: (score) => `Structural score ${score}/100`,
    section1Title: '1. Candidate Identity Extraction',
    section2Title: '2. Target JD 3-Layer Keyword Recall',
    section3Title: '3. Linearized Machine Reading Order',
    section3Subtitle: (orderSummary) => `Strictly follows your active section order (${orderSummary})`,
    section4Title: '4. Skills Dual-View (Visual Pills vs. Plain-Text Groups)',
    section4Subtitle: 'Compare human-facing skill pills against the plain Category: Skill A, Skill B stream read by parsers',
    streamViewLabel: 'Reading stream mode',
    streamModeLinear: 'Structured stream',
    streamModeRawCompare: 'Raw vs. Structured',
    streamModeInterleave: 'Multi-col simulation',
    rawPaneTitle: 'Raw extracted file text',
    structuredPaneTitle: 'Structured linear stream',
    interleaveNoticeTitle: 'Layout Structure Simulation · Multi-Column Interleaving Risk',
    interleaveNoticeBody:
      'Simulated strictly from the active template geometry to illustrate how legacy row-based PDF extractors can merge sidebar and main text (not a live commercial ATS benchmark).',
    interleaveBadge: 'Layout simulation',
    locateButton: 'Locate',
    missingHighRisk: 'Missing (high risk)',
    notFilled: 'Not set',
    provenTag: ' (Proven)',
    skillsOnlyTag: ' (Skills only)',
    missingMust: 'Missing must-have',
    missingNice: 'Missing bonus',
    addSkillCta: '+Skill',
    noJdHint: 'No target JD configured yet. Paste a job description under Edit -> Target Role & JD to verify 3-layer recall.',
    fieldLabels: {
      name: 'Full name',
      headline: 'Headline',
      email: 'Email',
      phone: 'Phone',
      location: 'Location',
      github: 'GitHub',
      website: 'Website',
      years: 'Experience / Class',
      profile: 'Career profile',
    },
    sectionChipLabels: {
      summary: 'Summary',
      experience: 'Experience',
      projects: 'Projects',
      skills: 'Skills',
      education: 'Education',
      certifications: 'Certifications',
      workItem: (idx) => `Role #${idx}`,
      projectItem: (idx) => `Project #${idx}`,
      educationItem: (idx) => `Education #${idx}`,
      customFallback: 'Custom Section',
    },
    skillsToggleAria: 'Switch skills ATS view',
    skillsPlainTab: 'Plain text',
    skillsPillsTab: 'Visual pills',
    skillsEmpty: 'No skill groups added yet. Add skills to compare visual tags against plain-text ATS streams.',
    skillsPlainBadge: 'ATS plain-text stream',
    skillsPlainHint: 'No decorative glyphs · Comma-delimited',
    skillsPillsBadge: 'Visual pill tags view',
    skillsPillsHint: 'Optimized for human recruiter scanning',
    skillsFallbackCategory: 'Skills',
    portalTrackAria: 'Switch domestic vs. global ATS simulation track',
    portalTrackTitle: 'Dual-Track Portal ATS Simulator',
    portalTrackSubtitle: 'Switch between CN portals (4-element education & internship separation) and Global/MNC portals (EEO photo/age/gender gate & Workday linear flow)',
    portalTrackDomestic: 'CN Portals (Beisen · Moka · Boss)',
    portalTrackGlobal: 'Global ATS (Workday · Greenhouse · Lever)',
    portalTrackScore: (score) => `Track readiness ${score}/100`,
  },
};

/**
 * Deterministic ATS structural inspector & layout reading-order simulator.
 */
export const AtsXrayInspector: React.FC<AtsXrayInspectorProps> = ({
  document: doc,
  audit,
  activeTemplateId,
  rawExtractedText,
  onLocateSection,
  onAdoptKeyword,
  onOpenImportModal,
  onOpenQuickApplyCopy,
}) => {
  const i18n = useOptionalI18n();
  const locale: UiLocale = i18n?.locale ?? 'zh-CN';
  const isEn = locale === 'en-US';
  const copy = XRAY_COPY[locale];

  const [portalTrack, setPortalTrack] = useState<AtsPortalTrack>('domestic');
  const [skillViewMode, setSkillViewMode] = useState<'plain' | 'pills'>('plain');
  const [streamViewMode, setStreamViewMode] = useState<'linear' | 'raw-compare' | 'interleave'>('linear');

  const streamScrollFade = useScrollFade();
  const rawPaneScrollFade = useScrollFade();
  const interleaveLeftScrollFade = useScrollFade();
  const interleaveRightScrollFade = useScrollFade();

  const localizedDoc = useMemo(() => resolveAtsEffectiveDoc(doc), [doc]);
  const effectiveTemplateId = activeTemplateId || localizedDoc.layout.templateId;
  const hasRawText = Boolean(rawExtractedText?.trim());

  const structuralReport = useMemo(
    () =>
      evaluateAtsStructuralReadability(doc, audit, {
        activeTemplateId: effectiveTemplateId,
        locale,
      }),
    [doc, audit, effectiveTemplateId, locale],
  );

  const dualTrackReport = useMemo(
    () =>
      evaluateAtsPortalTrack(doc, structuralReport, {
        track: portalTrack,
        locale,
      }),
    [doc, structuralReport, portalTrack, locale],
  );

  const effectiveStreamMode: 'linear' | 'raw-compare' | 'interleave' =
    streamViewMode === 'raw-compare' && !hasRawText
      ? 'linear'
      : streamViewMode === 'interleave' && !structuralReport.isMultiColumn
        ? 'linear'
        : streamViewMode;

  const effectiveManifest = useMemo(
    () => getTemplateManifest(effectiveTemplateId),
    [effectiveTemplateId],
  );

  const orderedSections = useMemo(() => getEffectiveSectionOrder(localizedDoc), [localizedDoc]);

  const multiColumnSplit = useMemo(
    () => resolveMultiColumnSplitSpec(effectiveManifest, orderedSections, localizedDoc),
    [effectiveManifest, orderedSections, localizedDoc],
  );

  const orderSummaryText = useMemo(
    () =>
      orderedSections.length > 0
        ? orderedSections.map((key) => copy.sectionChipLabels[key]).join(' → ')
        : isEn
          ? 'No active sections'
          : '未启用正文模块',
    [orderedSections, copy.sectionChipLabels, isEn],
  );

  const columnPartitionCaption = useMemo(() => {
    const leftNames = [
      ...(multiColumnSplit.leftIncludesContact ? [isEn ? 'Contacts' : '联系方式'] : []),
      ...multiColumnSplit.leftSections.map((k) => copy.sectionChipLabels[k]),
    ].join(' / ');
    const rightNames = [
      ...(multiColumnSplit.rightIncludesContact ? [isEn ? 'Contacts' : '联系方式'] : []),
      ...multiColumnSplit.rightSections.map((k) => copy.sectionChipLabels[k]),
    ].join(' / ');
    return isEn
      ? `Left column (${leftNames || '—'}) ↔ Right column (${rightNames || '—'})`
      : `左栏（${leftNames || '—'}） ↔ 右栏（${rightNames || '—'}）`;
  }, [copy.sectionChipLabels, isEn, multiColumnSplit]);

  const simulatedInterleaveLines = useMemo(
    () =>
      structuralReport.isMultiColumn
        ? buildSimulatedInterleavedLines(localizedDoc, effectiveManifest, orderedSections, isEn)
        : [],
    [localizedDoc, effectiveManifest, orderedSections, structuralReport.isMultiColumn, isEn],
  );

  const skillPlainLines = useMemo(
    () =>
      localizedDoc.skills
        .filter((s) => s.category.trim() || s.items.length > 0)
        .map((s) => `${s.category || copy.skillsFallbackCategory}: ${s.items.join(', ')}`),
    [localizedDoc.skills, copy.skillsFallbackCategory],
  );

  const recognitionColor = getAtsRecognitionChipColor(structuralReport.atsDimensionScore);

  const renderSectionBlocks = () => {
    let stepIndex = 0;
    const nodes: React.ReactNode[] = [];

    const renderLocateAction = (sectionKey: string) =>
      onLocateSection ? (
        <Button
          variant="secondary"
          size="xs"
          leadingIcon={RiFocus3Line}
          onClick={() => onLocateSection(sectionKey)}
        >
          {copy.locateButton}
        </Button>
      ) : null;

    for (const sectionKey of orderedSections) {
      if (sectionKey === 'summary' && localizedDoc.basics.summary.trim()) {
        stepIndex += 1;
        nodes.push(
          <div
            key="sec-summary"
            data-xray-section="summary"
            className="rounded-xl border border-separator-border bg-background-secondary-default p-3"
          >
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-caption-2-semibold text-text-tertiary tabular-nums">
                  {String(stepIndex).padStart(2, '0')}
                </span>
                <Chip color="neutral" variant="caption">
                  {copy.sectionChipLabels.summary}
                </Chip>
              </div>
              {renderLocateAction('summary')}
            </div>
            <div className="text-text-secondary">{localizedDoc.basics.summary}</div>
          </div>,
        );
      } else if (sectionKey === 'experience' && localizedDoc.experience.length > 0) {
        stepIndex += 1;
        nodes.push(
          <div key="sec-experience" data-xray-section="experience" className="space-y-2">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-caption-2-semibold text-text-tertiary tabular-nums">
                  {String(stepIndex).padStart(2, '0')}
                </span>
                <span className="text-caption-1-semibold text-text-secondary">
                  {copy.sectionChipLabels.experience}
                </span>
              </div>
              {renderLocateAction('experience')}
            </div>
            {localizedDoc.experience.map((exp, idx) => (
              <div
                key={exp.id}
                className="rounded-xl border border-separator-border bg-background-secondary-default p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-body-2-medium text-text-primary">
                    <Chip color="blue" variant="caption">
                      {copy.sectionChipLabels.workItem(idx + 1)}
                    </Chip>
                    <span>
                      {exp.company} · {exp.role}
                    </span>
                  </div>
                  <span
                    dir="ltr"
                    className="font-mono text-caption-1-medium text-text-tertiary tabular-nums"
                  >
                    {formatAtsDateToken(exp.startDate, localizedDoc.locale)} – {formatAtsDateToken(exp.endDate, localizedDoc.locale)}
                  </span>
                </div>
                <ol className="mt-2 list-decimal space-y-1 ps-5 text-caption-1-regular text-text-secondary">
                  {exp.bullets.map((b) => (
                    <li key={b.id}>{b.text}</li>
                  ))}
                </ol>
              </div>
            ))}
          </div>,
        );
      } else if (sectionKey === 'projects' && localizedDoc.projects.length > 0) {
        stepIndex += 1;
        nodes.push(
          <div key="sec-projects" data-xray-section="projects" className="space-y-2">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-caption-2-semibold text-text-tertiary tabular-nums">
                  {String(stepIndex).padStart(2, '0')}
                </span>
                <span className="text-caption-1-semibold text-text-secondary">
                  {copy.sectionChipLabels.projects}
                </span>
              </div>
              {renderLocateAction('projects')}
            </div>
            {localizedDoc.projects.map((proj, idx) => (
              <div
                key={proj.id}
                className="rounded-xl border border-separator-border bg-background-secondary-default p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-body-2-medium text-text-primary">
                    <Chip color="purple" variant="caption">
                      {copy.sectionChipLabels.projectItem(idx + 1)}
                    </Chip>
                    <span>
                      {proj.name}
                      {proj.role ? ` · ${proj.role}` : ''}
                    </span>
                  </div>
                  <span
                    dir="ltr"
                    className="font-mono text-caption-1-medium text-text-tertiary tabular-nums"
                  >
                    {formatAtsDateToken(proj.startDate, localizedDoc.locale)} – {formatAtsDateToken(proj.endDate, localizedDoc.locale)}
                  </span>
                </div>
                <ol className="mt-2 list-decimal space-y-1 ps-5 text-caption-1-regular text-text-secondary">
                  {proj.bullets.map((b) => (
                    <li key={b.id}>{b.text}</li>
                  ))}
                </ol>
              </div>
            ))}
          </div>,
        );
      } else if (sectionKey === 'skills' && localizedDoc.skills.length > 0) {
        stepIndex += 1;
        nodes.push(
          <div
            key="sec-skills"
            data-xray-section="skills"
            className="rounded-xl border border-separator-border bg-background-secondary-default p-3"
          >
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-caption-2-semibold text-text-tertiary tabular-nums">
                  {String(stepIndex).padStart(2, '0')}
                </span>
                <Chip color="neutral" variant="caption">
                  {copy.sectionChipLabels.skills}
                </Chip>
              </div>
              {renderLocateAction('skills')}
            </div>
            <div className="space-y-1 text-caption-1-regular text-text-secondary">
              {localizedDoc.skills.map((s) => (
                <div key={s.id}>
                  <span className="text-caption-1-semibold text-text-primary">
                    {s.category}
                    {isEn || localizedDoc.locale === 'en-US' ? ': ' : '：'}
                  </span>
                  {s.items.join(' · ')}
                </div>
              ))}
            </div>
          </div>,
        );
      } else if (sectionKey === 'education' && localizedDoc.education.length > 0) {
        stepIndex += 1;
        nodes.push(
          <div key="sec-education" data-xray-section="education" className="space-y-2">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-caption-2-semibold text-text-tertiary tabular-nums">
                  {String(stepIndex).padStart(2, '0')}
                </span>
                <span className="text-caption-1-semibold text-text-secondary">
                  {copy.sectionChipLabels.education}
                </span>
              </div>
              {renderLocateAction('education')}
            </div>
            {localizedDoc.education.map((edu, idx) => (
              <div
                key={edu.id}
                className="rounded-xl border border-separator-border bg-background-secondary-default p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-body-2-medium text-text-primary">
                    <Chip color="lime" variant="caption">
                      {copy.sectionChipLabels.educationItem(idx + 1)}
                    </Chip>
                    <span>
                      {[edu.school, edu.degree, edu.major].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  <span
                    dir="ltr"
                    className="font-mono text-caption-1-medium text-text-tertiary tabular-nums"
                  >
                    {formatAtsDateToken(edu.startDate, localizedDoc.locale)} – {formatAtsDateToken(edu.endDate, localizedDoc.locale)}
                  </span>
                </div>
              </div>
            ))}
          </div>,
        );
      } else if (sectionKey === 'certifications' && localizedDoc.certifications.length > 0) {
        stepIndex += 1;
        nodes.push(
          <div
            key="sec-certifications"
            data-xray-section="certifications"
            className="rounded-xl border border-separator-border bg-background-secondary-default p-3"
          >
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-caption-2-semibold text-text-tertiary tabular-nums">
                  {String(stepIndex).padStart(2, '0')}
                </span>
                <Chip color="neutral" variant="caption">
                  {copy.sectionChipLabels.certifications}
                </Chip>
              </div>
              {renderLocateAction('certifications')}
            </div>
            <div className="text-caption-1-regular text-text-secondary">
              {localizedDoc.certifications.join(' · ')}
            </div>
          </div>,
        );
      }
    }

    for (const cs of (localizedDoc.customSections || []).filter((item) => item.items.length > 0)) {
      stepIndex += 1;
      nodes.push(
        <div
          key={cs.id}
          data-xray-section={`custom:${cs.id}`}
          className="rounded-xl border border-separator-border bg-background-secondary-default p-3"
        >
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-caption-2-semibold text-text-tertiary tabular-nums">
                {String(stepIndex).padStart(2, '0')}
              </span>
              <Chip color="neutral" variant="caption">
                {cs.title || copy.sectionChipLabels.customFallback}
              </Chip>
            </div>
            {renderLocateAction('customSections')}
          </div>
          <ul className="list-disc space-y-1 ps-5 text-caption-1-regular text-text-secondary">
            {cs.items.map((item, iIdx) => (
              <li key={iIdx}>{item}</li>
            ))}
          </ul>
        </div>,
      );
    }

    return nodes;
  };

  const showStreamControls = hasRawText || structuralReport.isMultiColumn;

  return (
    <div className="mx-auto w-full max-w-[210mm] rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator-border pb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-xl bg-status-blue-background text-status-blue-text">
            <RiFileSearchLine className="size-5" aria-hidden />
          </div>
          <div>
            <h2 className="text-headline-medium text-text-primary">{copy.title}</h2>
            <p className="text-caption-1-regular text-text-secondary">{copy.subtitle}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenImportModal ? (
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiUploadCloud2Line}
              onClick={onOpenImportModal}
            >
              {copy.importExternalCta}
            </Button>
          ) : null}
          {onOpenQuickApplyCopy ? (
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiFileCopy2Line}
              onClick={onOpenQuickApplyCopy}
            >
              {copy.quickApplyCta}
            </Button>
          ) : null}
          <Chip
            color={recognitionColor}
            variant="subtle"
            className="gap-1 tabular-nums"
            data-testid="ats-recognition-chip"
            data-score-color={recognitionColor}
          >
            <RiShieldCheckLine className="size-3.5" aria-hidden />
            {copy.recognitionLabel(structuralReport.atsDimensionScore)}
          </Chip>
        </div>
      </div>

      {/* Dual-Track Portal ATS Simulator (Domestic Beisen/Moka/Boss vs Global Workday/Greenhouse/Lever) */}
      <div
        data-testid="ats-dual-track-simulator"
        className="mt-4 rounded-2xl border border-separator-border bg-background-secondary-default p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-separator-border pb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-body-medium text-text-primary">{copy.portalTrackTitle}</h3>
              <Chip
                color={
                  dualTrackReport.score >= 90
                    ? 'lime'
                    : dualTrackReport.score >= 70
                      ? 'yellow'
                      : 'rose'
                }
                variant="subtle"
                className="tabular-nums"
              >
                {copy.portalTrackScore(dualTrackReport.score)}
              </Chip>
            </div>
            <p className="mt-0.5 text-caption-1-regular text-text-secondary">
              {copy.portalTrackSubtitle}
            </p>
          </div>

          <SegmentedControl
            aria-label={copy.portalTrackAria}
            selectedKeys={new Set([portalTrack])}
            onSelectionChange={(keys) => {
              const next = Array.from(keys)[0];
              if (next === 'domestic' || next === 'global') {
                setPortalTrack(next);
              }
            }}
          >
            <SegmentedControlItem id="domestic" className="px-2.5 py-1 text-caption-1-medium">
              {copy.portalTrackDomestic}
            </SegmentedControlItem>
            <SegmentedControlItem id="global" className="px-2.5 py-1 text-caption-1-medium">
              {copy.portalTrackGlobal}
            </SegmentedControlItem>
          </SegmentedControl>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-3">
          {dualTrackReport.checks.map((item) => (
            <div
              key={item.id}
              data-track-check-id={item.id}
              data-track-check-status={item.status}
              className={cx(
                'flex items-start gap-2.5 rounded-xl border p-3',
                item.status === 'fail'
                  ? 'border-border-error-default bg-status-rose-background/35'
                  : 'border-separator-border bg-background-primary-default',
              )}
            >
              <div className="mt-0.5">{renderStatusIcon(item.status)}</div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-body-2-medium text-text-primary">{item.label}</span>
                  <Chip color={STATUS_CHIP_COLOR[item.status]} variant="caption">
                    {item.badge}
                  </Chip>
                </div>
                <p className="mt-1 text-caption-1-regular text-text-secondary">{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Structural Readability Self-Check Card */}
      <div className="mt-4 rounded-2xl border border-separator-border bg-background-secondary-default p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator-border pb-3">
          <div>
            <h3 className="text-body-medium text-text-primary">{copy.checklistTitle}</h3>
            <p className="text-caption-1-regular text-text-secondary">{copy.checklistSubtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip color={structuralReport.isMultiColumn ? 'yellow' : 'lime'} variant="caption">
              {structuralReport.isMultiColumn ? copy.multiColBadge : copy.singleColBadge}
            </Chip>
            <Chip
              color={
                structuralReport.score >= 90
                  ? 'lime'
                  : structuralReport.score >= 70
                    ? 'yellow'
                    : 'rose'
              }
              variant="subtle"
              className="tabular-nums"
            >
              {copy.readabilityScore(structuralReport.score)}
            </Chip>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {structuralReport.checks.map((item, idx) => (
            <div
              key={item.id}
              className={cx(
                'flex items-start gap-2.5 rounded-xl border bg-background-primary-default p-3',
                item.status === 'fail' ? 'border-border-error-default' : 'border-separator-border',
                idx === structuralReport.checks.length - 1 &&
                  structuralReport.checks.length % 2 === 1 &&
                  'sm:col-span-2',
              )}
            >
              <div className="mt-0.5">{renderStatusIcon(item.status)}</div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-body-2-medium text-text-primary">{item.label}</span>
                  <Chip color={STATUS_CHIP_COLOR[item.status]} variant="caption">
                    {item.badge}
                  </Chip>
                </div>
                <p className="mt-1 text-caption-1-regular text-text-secondary">{item.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Extracted Identity KV Table */}
      <div className="mt-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-caption-1-semibold text-text-tertiary">{copy.section1Title}</h3>
          {onLocateSection ? (
            <Button
              variant="secondary"
              size="xs"
              leadingIcon={RiFocus3Line}
              onClick={() => onLocateSection('basics')}
            >
              {copy.locateButton}
            </Button>
          ) : null}
        </div>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {[
            { label: copy.fieldLabels.name, value: localizedDoc.basics.fullName, ltr: false },
            { label: copy.fieldLabels.headline, value: localizedDoc.basics.headline, ltr: false },
            { label: copy.fieldLabels.email, value: localizedDoc.basics.email, ltr: true },
            { label: copy.fieldLabels.phone, value: localizedDoc.basics.phone, ltr: true },
            { label: copy.fieldLabels.location, value: localizedDoc.basics.location, ltr: false },
            {
              label: copy.fieldLabels.github,
              value: localizedDoc.basics.github || copy.notFilled,
              ltr: true,
            },
            {
              label: copy.fieldLabels.website,
              value: localizedDoc.basics.website || copy.notFilled,
              ltr: true,
            },
            {
              label: copy.fieldLabels.years,
              value: localizedDoc.basics.yearsOfExperience || copy.notFilled,
              ltr: false,
            },
            { label: copy.fieldLabels.profile, value: audit.appliedStrategySummary, ltr: false },
          ].map((field) => (
            <div
              key={field.label}
              className="rounded-xl border border-separator-border bg-background-secondary-default p-2.5"
            >
              <div className="text-caption-1-medium text-text-tertiary">{field.label}</div>
              <div
                dir={field.ltr ? 'ltr' : undefined}
                title={field.value || copy.missingHighRisk}
                className="mt-0.5 truncate text-body-2-medium text-text-primary"
              >
                {field.value || (
                  <span className="text-text-error-primary">{copy.missingHighRisk}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 3-Layer JD Keyword Recall Matrix */}
      <div className="mt-5">
        <h3 className="text-caption-1-semibold text-text-tertiary">{copy.section2Title}</h3>
        {audit.jdMatch.hasTargetJd ? (
          <div className="mt-2 rounded-2xl border border-separator-border p-3">
            <div className="flex flex-wrap gap-1.5">
              {audit.jdMatch.evidenceDetails.map((item) => {
                if (item.evidenceLevel === 'experience-proven') {
                  return (
                    <Chip key={item.keyword} color="lime" variant="caption" className="gap-1">
                      <RiCheckboxCircleLine className="size-3" aria-hidden />
                      {item.keyword}
                      {copy.provenTag}
                    </Chip>
                  );
                }
                if (item.evidenceLevel === 'skills-only') {
                  return (
                    <Chip key={item.keyword} color="cyan" variant="caption" className="gap-1">
                      <RiCheckboxCircleLine className="size-3" aria-hidden />
                      {item.keyword}
                      {copy.skillsOnlyTag}
                    </Chip>
                  );
                }
                return (
                  <span key={item.keyword} className="inline-flex items-center gap-1">
                    <Chip
                      color={item.tier === 'must-have' ? 'orange' : 'yellow'}
                      variant="caption"
                      className="gap-1"
                    >
                      <RiAlertLine className="size-3" aria-hidden />
                      {item.tier === 'must-have' ? copy.missingMust : copy.missingNice}:{' '}
                      {item.keyword}
                    </Chip>
                    {onAdoptKeyword ? (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => onAdoptKeyword(item.keyword)}
                      >
                        {copy.addSkillCta}
                      </Button>
                    ) : null}
                  </span>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="mt-1.5 text-body-2-regular text-text-tertiary">{copy.noJdHint}</p>
        )}
      </div>

      {/* Linearized Full Stream strictly following doc.layout.sectionOrder + optional comparisons */}
      <div className="mt-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-caption-1-semibold text-text-tertiary">{copy.section3Title}</h3>
            <p className="mt-0.5 text-caption-1-regular text-text-secondary">
              {copy.section3Subtitle(orderSummaryText)}
            </p>
          </div>
          {showStreamControls ? (
            <SegmentedControl
              aria-label={copy.streamViewLabel}
              selectedKeys={new Set([effectiveStreamMode])}
              onSelectionChange={(keys) => {
                const next = Array.from(keys)[0];
                if (next === 'linear' || next === 'raw-compare' || next === 'interleave') {
                  setStreamViewMode(next);
                  streamScrollFade.reset();
                  rawPaneScrollFade.reset();
                  interleaveLeftScrollFade.reset();
                  interleaveRightScrollFade.reset();
                }
              }}
            >
              <SegmentedControlItem id="linear">{copy.streamModeLinear}</SegmentedControlItem>
              {hasRawText ? (
                <SegmentedControlItem id="raw-compare">
                  {copy.streamModeRawCompare}
                </SegmentedControlItem>
              ) : null}
              {structuralReport.isMultiColumn ? (
                <SegmentedControlItem id="interleave">
                  {copy.streamModeInterleave}
                </SegmentedControlItem>
              ) : null}
            </SegmentedControl>
          ) : null}
        </div>

        {/* Multi-column simulation banner when active template is sidebar/split */}
        {structuralReport.isMultiColumn && effectiveStreamMode === 'interleave' ? (
          <div
            data-testid="ats-multicolumn-simulation"
            className="mt-3 rounded-2xl border border-status-yellow-text/30 bg-status-yellow-background/45 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-body-2-semibold text-text-primary">
                <RiLayoutColumnLine className="size-4 text-status-yellow-text" aria-hidden />
                <span>{copy.interleaveNoticeTitle}</span>
              </div>
              <Chip color="yellow" variant="caption">
                {copy.interleaveBadge} · {structuralReport.templateId}
              </Chip>
            </div>
            <p className="mt-1 text-caption-1-regular text-text-secondary">
              {copy.interleaveNoticeBody}
            </p>
            <p
              data-testid="ats-column-partition-caption"
              className="mt-1.5 font-mono text-caption-2-medium text-text-primary"
            >
              {columnPartitionCaption}
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="flex flex-col rounded-xl border border-separator-border bg-background-primary-default p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <Chip color="orange" variant="caption">
                    {isEn ? 'Simulated row-scan interleaving' : '模拟按行跨栏串行'}
                  </Chip>
                </div>
                <div className="relative min-h-0 flex-1">
                  <pre
                    onScroll={interleaveLeftScrollFade.onScroll}
                    className="max-h-[260px] overflow-y-auto font-mono text-caption-2-regular whitespace-pre-wrap text-text-primary"
                  >
                    {simulatedInterleaveLines.join('\n')}
                  </pre>
                  <ScrollFade
                    progress={interleaveLeftScrollFade.progress}
                    surfaceClassName="from-background-primary-default"
                  />
                </div>
              </div>
              <div className="flex flex-col rounded-xl border border-separator-border bg-background-primary-default p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <Chip color="lime" variant="caption">
                    {isEn ? 'Single-column linear flow' : '单栏标准线性流对照'}
                  </Chip>
                </div>
                <div className="relative min-h-0 flex-1">
                  <div
                    onScroll={interleaveRightScrollFade.onScroll}
                    className="max-h-[260px] space-y-2 overflow-y-auto text-caption-1-regular"
                  >
                    {renderSectionBlocks()}
                  </div>
                  <ScrollFade
                    progress={interleaveRightScrollFade.progress}
                    surfaceClassName="from-background-primary-default"
                  />
                </div>
              </div>
            </div>
          </div>
        ) : effectiveStreamMode === 'raw-compare' && hasRawText ? (
          <div
            data-testid="ats-raw-compare-view"
            className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2"
          >
            <div className="flex flex-col rounded-2xl border border-separator-border bg-background-secondary-default p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <Chip color="neutral" variant="caption">
                  {copy.rawPaneTitle}
                </Chip>
              </div>
              <div className="relative min-h-0 flex-1">
                <div
                  onScroll={rawPaneScrollFade.onScroll}
                  className="max-h-[340px] overflow-y-auto rounded-xl border border-separator-border bg-background-primary-default p-3"
                >
                  <pre className="font-mono text-caption-2-regular whitespace-pre-wrap text-text-primary">
                    {rawExtractedText}
                  </pre>
                </div>
                <ScrollFade
                  progress={rawPaneScrollFade.progress}
                  surfaceClassName="from-background-primary-default"
                />
              </div>
            </div>

            <div className="flex flex-col rounded-2xl border border-separator-border bg-background-secondary-default p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <Chip color="blue" variant="caption">
                  {copy.structuredPaneTitle}
                </Chip>
              </div>
              <div className="relative min-h-0 flex-1">
                <div
                  onScroll={streamScrollFade.onScroll}
                  className="max-h-[340px] space-y-2.5 overflow-y-auto pe-1 text-body-2-regular"
                >
                  {renderSectionBlocks()}
                </div>
                <ScrollFade
                  progress={streamScrollFade.progress}
                  surfaceClassName="from-background-secondary-default"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="relative mt-2">
            <div
              onScroll={streamScrollFade.onScroll}
              data-testid="ats-linear-stream"
              className="max-h-[420px] space-y-2.5 overflow-y-auto pe-1 text-body-2-regular"
            >
              {renderSectionBlocks()}
            </div>
            <ScrollFade
              progress={streamScrollFade.progress}
              surfaceClassName="from-background-primary-default"
            />
          </div>
        )}
      </div>

      {/* 4. Skills ATS Dual-View Comparison (Pill Tags vs Plain Text Grouping) */}
      <div className="mt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-caption-1-semibold text-text-tertiary">{copy.section4Title}</h3>
            <p className="mt-0.5 text-caption-1-regular text-text-secondary">
              {copy.section4Subtitle}
            </p>
          </div>
          <SegmentedControl
            aria-label={copy.skillsToggleAria}
            selectedKeys={new Set([skillViewMode])}
            onSelectionChange={(keys) => {
              const next = Array.from(keys)[0];
              if (next === 'plain' || next === 'pills') {
                setSkillViewMode(next);
              }
            }}
          >
            <SegmentedControlItem id="plain">{copy.skillsPlainTab}</SegmentedControlItem>
            <SegmentedControlItem id="pills">{copy.skillsPillsTab}</SegmentedControlItem>
          </SegmentedControl>
        </div>

        <div className="mt-2 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
          {localizedDoc.skills.length === 0 ? (
            <p className="text-body-2-regular text-text-tertiary">{copy.skillsEmpty}</p>
          ) : skillViewMode === 'plain' ? (
            <div data-testid="ats-skills-plain-view" className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Chip color="blue" variant="caption">
                  {copy.skillsPlainBadge}
                </Chip>
                <span className="text-caption-1-regular text-text-tertiary">
                  {copy.skillsPlainHint}
                </span>
              </div>
              <pre className="overflow-x-auto rounded-xl border border-separator-border bg-background-primary-default p-3 font-mono text-caption-1-regular whitespace-pre-wrap text-text-primary">
                {skillPlainLines.join('\n')}
              </pre>
            </div>
          ) : (
            <div data-testid="ats-skills-pills-view" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Chip color="purple" variant="caption">
                  {copy.skillsPillsBadge}
                </Chip>
                <span className="text-caption-1-regular text-text-tertiary">
                  {copy.skillsPillsHint}
                </span>
              </div>
              <div className="space-y-2.5">
                {localizedDoc.skills.map((group) => (
                  <div
                    key={group.id}
                    className="rounded-xl border border-separator-border bg-background-primary-default p-3"
                  >
                    <div className="text-caption-1-semibold text-text-primary">
                      {group.category || copy.skillsFallbackCategory}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {group.items.map((item, idx) => (
                        <Chip key={`${group.id}-${idx}`} color="soft" variant="caption">
                          {item}
                        </Chip>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
