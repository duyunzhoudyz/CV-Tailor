import React, { useSyncExternalStore } from 'react';
import { cx } from '@/utils/cx';
import {
  AvatarShape,
  EducationItem,
  ExperienceItem,
  ProjectItem,
  ResumeDocument,
  ResumeLocale,
  ResumeSectionKey,
  SkillGroup,
} from '../core/resumeSchema';
import { createResumePrivacyRedactor } from '../core/importExport';
import { getTemplateById } from './templateCatalog';
import {
  resolveFontStack,
  resolvePaletteByHex,
  type ResolvedPaletteTokens,
} from './designTokens';
import {
  R2_FONT_PACKS,
  getR2FontBaseUrl,
  loadR2FontPack,
  resolveEffectiveFontFamily,
  setR2FontBaseUrl,
  unloadAllR2FontPacks,
  type R2FontLoadResult,
  type R2FontPackId,
} from './r2FontLoader';
import { A4PageCanvas } from './renderer/A4PageCanvas';
import { sanitizePrintableText, type PhysicalPageMetrics } from './renderer/paginationEngine';
import {
  getTemplateManifest,
  resolveAccentPalette,
  type AccentContrastPalette,
  type TemplateRenderManifest,
} from './renderer/templateManifest';

export interface R2FontRuntimeSnapshot {
  enabled: boolean;
  packId: R2FontPackId | null;
  baseUrl: string;
  loading: boolean;
  result: R2FontLoadResult | null;
}

let r2RuntimeState: R2FontRuntimeSnapshot = {
  enabled: false,
  packId: null,
  baseUrl: getR2FontBaseUrl(),
  loading: false,
  result: null,
};
let r2RequestSeq = 0;
const r2Listeners = new Set<() => void>();

function emitR2Runtime(): void {
  for (const listener of r2Listeners) listener();
}

function subscribeR2Runtime(listener: () => void): () => void {
  r2Listeners.add(listener);
  return () => {
    r2Listeners.delete(listener);
  };
}

function getR2RuntimeSnapshot(): R2FontRuntimeSnapshot {
  return r2RuntimeState;
}

export function useR2FontRuntime(): R2FontRuntimeSnapshot {
  return useSyncExternalStore(
    subscribeR2Runtime,
    getR2RuntimeSnapshot,
    getR2RuntimeSnapshot
  );
}

export async function selectR2FontPack(packId: R2FontPackId): Promise<R2FontLoadResult> {
  const baseUrl = getR2FontBaseUrl();
  const seq = ++r2RequestSeq;
  if (r2RuntimeState.packId && r2RuntimeState.packId !== packId) {
    unloadAllR2FontPacks();
  }
  r2RuntimeState = {
    ...r2RuntimeState,
    enabled: true,
    packId,
    baseUrl,
    loading: Boolean(baseUrl),
    result: null,
  };
  emitR2Runtime();

  const result = await loadR2FontPack(packId, baseUrl);
  if (seq === r2RequestSeq && r2RuntimeState.enabled) {
    r2RuntimeState = {
      ...r2RuntimeState,
      loading: false,
      result,
    };
    emitR2Runtime();
  }
  return result;
}

export async function setR2FontEnabled(enabled: boolean): Promise<void> {
  if (!enabled) {
    r2RequestSeq += 1;
    unloadAllR2FontPacks();
    r2RuntimeState = {
      ...r2RuntimeState,
      enabled: false,
      loading: false,
      result: null,
      baseUrl: getR2FontBaseUrl(),
    };
    emitR2Runtime();
    return;
  }

  const targetPack: R2FontPackId = r2RuntimeState.packId ?? R2_FONT_PACKS[0].id;
  await selectR2FontPack(targetPack);
}

export async function updateR2FontBaseUrl(
  rawBaseUrl: string
): Promise<{ ok: boolean; normalized: string }> {
  const previousBaseUrl = r2RuntimeState.baseUrl;
  const ok = setR2FontBaseUrl(rawBaseUrl);
  const normalized = getR2FontBaseUrl();
  if (!ok) {
    return { ok: false, normalized };
  }
  const baseChanged = normalized !== previousBaseUrl;
  if (!normalized || baseChanged) {
    r2RequestSeq += 1;
    unloadAllR2FontPacks();
  }
  r2RuntimeState = {
    ...r2RuntimeState,
    baseUrl: normalized,
    loading: false,
    result: normalized && !baseChanged ? r2RuntimeState.result : null,
  };
  emitR2Runtime();

  if (r2RuntimeState.enabled && r2RuntimeState.packId && normalized) {
    await selectR2FontPack(r2RuntimeState.packId);
  }
  return { ok: true, normalized };
}

export function resetR2FontRuntime(): void {
  r2RequestSeq += 1;
  unloadAllR2FontPacks();
  r2RuntimeState = {
    enabled: false,
    packId: null,
    baseUrl: getR2FontBaseUrl(),
    loading: false,
    result: null,
  };
  emitR2Runtime();
}

export type CanvasTargetSection = 'basics' | 'experience' | 'projects' | 'skills' | 'education';

export interface CanvasSelectTarget {
  section: CanvasTargetSection;
  itemId?: string;
}

export interface ResumeSheetRendererProps {
  document: ResumeDocument;
  sheetRef?: React.RefObject<HTMLDivElement | null>;
  highlightMetrics?: boolean;
  privacyMask?: boolean;
  previewTemplateId?: string | null;
  previewAccentColor?: string | null;
  avatarUrl?: string | null;
  r2FontPackId?: R2FontPackId | null;
  r2FontLoadState?: R2FontLoadResult | null;
  transitionKey?: string;
  overflowMm?: number;
  onOnePageFit?: () => void;
  isOnePageFitting?: boolean;
  justConvergedOnePage?: boolean;
  /** Lightweight thumbnail mode: omits #resume-a4-sheet ID and disables ResizeObserver / DOM pagination passes. */
  thumbnailMode?: boolean;
  onSelectCanvasBlock?: (target: CanvasSelectTarget) => void;
  onPhysicalMetricsChange?: (metrics: PhysicalPageMetrics) => void;
}

const SECTION_LABELS: Record<ResumeLocale, Record<ResumeSectionKey, string>> = {
  'zh-CN': {
    summary: '个人优势',
    experience: '工作与实习经历',
    projects: '核心项目',
    skills: '专业技能',
    education: '教育背景',
    certifications: '证书与荣誉',
  },
  'en-US': {
    summary: 'Executive Summary',
    experience: 'Professional Experience',
    projects: 'Selected Projects',
    skills: 'Technical & Core Skills',
    education: 'Education',
    certifications: 'Certifications & Honors',
  },
  bilingual: {
    summary: '个人优势 · Summary',
    experience: '工作与实习经历 · Experience',
    projects: '核心项目 · Projects',
    skills: '专业技能 · Skills',
    education: '教育背景 · Education',
    certifications: '证书与荣誉 · Certifications & Honors',
  },
};

function cleanText(raw: string): string {
  return sanitizePrintableText(raw);
}

function maskPrivateName(name: string, locale: ResumeLocale): string {
  const clean = cleanText(name).trim();
  if (!clean) return locale === 'en-US' ? 'Candidate A' : '某同学';
  if (/^\*\*\*|^[\u4e00-\u9fa5]\*\*$|^Candidate A$|^某同学$/.test(clean)) return clean;
  if (/^[\u4e00-\u9fa5]/.test(clean)) return `${clean[0]}**`;
  const parts = clean.split(/\s+/);
  return `${parts[0][0]}. ${parts.length > 1 ? '***' : ''}`.trim();
}

function maskPrivatePhone(phone: string): string {
  const clean = cleanText(phone).trim();
  if (!clean) return '';
  if (clean.includes('****') || clean === '***') return clean;
  if (/(\d{3})\D?(\d{4})\D?(\d{4})/.test(clean)) {
    return clean.replace(/(\d{3})\D?(\d{4})\D?(\d{4})/, '$1-****-$3');
  }
  const masked = clean.replace(/(\d{3})\d+(\d{4})/, '$1-****-$2');
  return masked === clean ? '***' : masked;
}

function maskPrivateEmail(email: string): string {
  const clean = cleanText(email).trim();
  if (!clean.includes('@')) return clean;
  const [u, d] = clean.split('@');
  if (u.endsWith('***')) return clean;
  return `${u.slice(0, 2)}***@${d}`;
}

function maskCompanyName(company: string, idx: number, locale: ResumeLocale): string {
  const trimmed = company.trim();
  if (!trimmed) return company;
  if (/^(?:某知名互联网企业|某科技企业|Tech Company|Company)\s+[A-Z0-9]+$/.test(trimmed)) {
    return trimmed;
  }
  return locale === 'en-US'
    ? `Tech Company ${String.fromCharCode(65 + idx)}`
    : `某科技企业 ${String.fromCharCode(65 + idx)}`;
}

/**
 * Normalizes full-width/Unicode variants and redacts identity, contact, employer, and location
 * spans inside body prose (summary, bullets, projects, custom sections, translations) when
 * privacyMask is enabled, seamlessly complementing maskDocumentForPrivacy.
 */
function buildSheetPrivacyRedactor(doc: ResumeDocument): (raw: string) => string {
  const baseRedactor = createResumePrivacyRedactor(doc);
  const escapeRe = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rawTokens = [
    doc.basics.fullName,
    doc.enTranslation?.basics?.fullName,
    doc.basics.email,
    doc.basics.website,
    doc.basics.github,
    doc.basics.location,
    doc.enTranslation?.basics?.location,
    ...doc.experience.flatMap((exp) => [
      exp.company,
      exp.location,
      doc.enTranslation?.experience?.[exp.id]?.company,
      doc.enTranslation?.experience?.[exp.id]?.location,
    ]),
    ...doc.education.flatMap((edu) => [
      edu.location,
      doc.enTranslation?.education?.[edu.id]?.location,
    ]),
  ]
    .map((v) => (v || '').normalize('NFKC').trim())
    .filter(
      (v) =>
        v.length >= 2 &&
        !/^(?:某知名互联网企业|某科技企业|Tech Company|Company)\s+[A-Z0-9]+$/i.test(v) &&
        !/^\*+$|^[\u4e00-\u9fa5]\*\*$|^Candidate A$|^某同学$/.test(v)
    );
  const uniqueTokens = [...new Set(rawTokens)].sort((a, b) => b.length - a.length);
  const tokenPatterns = uniqueTokens.map((token) => {
    const pattern = token.split(/\s+/).map(escapeRe).join('\\s+');
    return /^[a-z]+$/i.test(token) ? `(?<![a-z])${pattern}(?![a-z])` : pattern;
  });

  const phoneDigits = (doc.basics.phone || '').normalize('NFKC').replace(/\D/g, '');
  const phonePatterns: string[] = [];
  if (phoneDigits.length >= 7) {
    const variants = new Set<string>([phoneDigits]);
    // Strip 1-3 digit international country prefix and also match optional trunk leading '0'
    for (let ccLen = 1; ccLen <= 3; ccLen++) {
      if (phoneDigits.length - ccLen >= 7) {
        const local = phoneDigits.slice(ccLen);
        variants.add(local);
        if (!local.startsWith('0')) variants.add(`0${local}`);
      }
    }
    if (phoneDigits.startsWith('0') && phoneDigits.length >= 8) {
      variants.add(phoneDigits.slice(1));
    }
    for (const digits of variants) {
      phonePatterns.push(`(?<!\\d)\\+?${digits.split('').join('[\\s().–—-]*')}(?!\\d)`);
    }
  }

  const allPatterns = [...phonePatterns, ...tokenPatterns];
  const combinedRegex = allPatterns.length > 0 ? new RegExp(allPatterns.join('|'), 'gi') : null;
  const emailRegex = /[\w.%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;

  return (raw: string): string => {
    if (!raw) return raw;
    const nfkc = raw.normalize('NFKC');
    let next = baseRedactor(nfkc).replace(emailRegex, '[已脱敏]');
    if (combinedRegex) {
      next = next.replace(combinedRegex, '[已脱敏]');
    }
    return next;
  };
}

function formatDisplayDate(raw: string, locale: ResumeLocale): string {
  const clean = cleanText(raw);
  if (!clean) return '';
  if (clean === '至今') {
    if (locale === 'en-US') return 'Present';
    if (locale === 'bilingual') return '至今 / Present';
  }
  return clean;
}

function renderFormattedBulletText(
  rawText: string,
  accentColor: string,
  highlightMetrics: boolean,
  badgeTone: 'plain' | 'editorial' = 'plain'
): React.ReactNode {
  const text = cleanText(rawText);
  if (!highlightMetrics) return text;

  const parts = text.split(
    /(\[待补充[^\]]*\]|\d+(?:\.\d+)?\s*(?:%|％|ms|s|秒|倍|x|X|万|亿|k|K|M|QPS|TPS|Stars|\$[\d.]+M?)|\$[\d.]+[kKmM]?|P9[059])/g
  );

  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('[待补充')) {
      return (
        <span
          key={idx}
          className="rounded px-1 py-0.5 font-medium print:bg-transparent"
          style={{ backgroundColor: '#FEF3C7', color: '#92400E' }}
        >
          {part}
        </span>
      );
    }
    if (/^(\d|\$|P9)/.test(part)) {
      if (badgeTone === 'editorial') {
        return (
          <strong
            key={idx}
            className="rounded-[3px] px-1 py-[0.5px] font-semibold tabular-nums"
            style={{
              color: accentColor,
              backgroundColor: '#FAF5EB',
              border: '0.5px solid #E7D8BE',
            }}
          >
            {part}
          </strong>
        );
      }
      return (
        <strong key={idx} className="font-semibold tabular-nums" style={{ color: accentColor }}>
          {part}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function joinStack(items: string[]): string {
  return items.map((item) => cleanText(item).trim()).filter(Boolean).join(' · ');
}

/** 英文模式取译文；双语模式大小写不敏感去重合并，避免重复标签与 React key 冲突 */
function pickStack(zh: string[], en: string[] | undefined, locale: ResumeLocale): string[] {
  const zhItems = zh.map((item) => cleanText(item).trim()).filter(Boolean);
  const enItems = (en || []).map((item) => cleanText(item).trim()).filter(Boolean);
  if (locale === 'en-US') return enItems.length ? enItems : zhItems;
  if (locale !== 'bilingual' || enItems.length === 0) return zhItems;
  if (joinStack(enItems).toLowerCase() === joinStack(zhItems).toLowerCase()) return zhItems;
  const seen = new Set(zhItems.map((item) => item.toLowerCase()));
  const merged = [...zhItems];
  for (const item of enItems) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

function pickInlineText(zh: string, en: string | undefined, locale: ResumeLocale): string {
  const cleanZh = cleanText(zh || '').trim();
  const cleanEn = cleanText(en || '').trim();
  if (locale === 'en-US') return cleanEn || cleanZh;
  if (locale === 'bilingual') {
    if (cleanEn && cleanEn.toLowerCase() !== cleanZh.toLowerCase()) {
      return `${cleanZh} / ${cleanEn}`;
    }
    return cleanZh;
  }
  return cleanZh;
}

interface RenderContext {
  doc: ResumeDocument;
  manifest: TemplateRenderManifest;
  locale: ResumeLocale;
  labels: Record<ResumeSectionKey, string>;
  palette: AccentContrastPalette;
  paletteTokens: ResolvedPaletteTokens;
  highlightMetrics: boolean;
  privacyMask: boolean;
  redactText: (raw: string) => string;
  avatarUrl: string | null;
  avatarShape: AvatarShape;
  metricBadgeTone: 'plain' | 'editorial';
  onSelectCanvasBlock?: (target: CanvasSelectTarget) => void;
}

const HEADING_FONT_STYLE: React.CSSProperties = {
  fontFamily: 'var(--rs-font-heading, var(--rs-font-body, var(--font-resume-sans)))',
};

const PAGE_PADDING_VAR = 'var(--rs-pad-y) var(--rs-pad-x)';
const LINE_HEIGHT_VAR = 'var(--rs-lh)';

function mapSectionKeyToCanvasTarget(key: ResumeSectionKey): CanvasTargetSection {
  if (key === 'summary') return 'basics';
  if (key === 'certifications') return 'education';
  return key;
}

function getCanvasClickProps(
  ctx: RenderContext,
  section: CanvasTargetSection,
  itemId?: string
): {
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
  'data-canvas-section'?: CanvasTargetSection;
  'data-canvas-item-id'?: string;
} {
  if (!ctx.onSelectCanvasBlock) return {};
  return {
    className: 'canvas-interactive-block',
    'data-canvas-section': section,
    ...(itemId ? { 'data-canvas-item-id': itemId } : {}),
    onClick: (e: React.MouseEvent) => {
      if (typeof window !== 'undefined' && window.getSelection?.()?.toString().trim()) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('a, button, input, textarea')) return;
      e.stopPropagation();
      ctx.onSelectCanvasBlock?.(itemId ? { section, itemId } : { section });
    },
  };
}

function getAvatarRadiusClass(shape: AvatarShape): string {
  if (shape === 'circle') return 'rounded-full';
  if (shape === 'square') return 'rounded-none';
  return 'rounded-lg';
}

const ResumeAvatar: React.FC<{
  ctx: RenderContext;
  alt: string;
  sizePx?: number;
  inverted?: boolean;
  className?: string;
}> = ({ ctx, alt, sizePx = 68, inverted = false, className = '' }) => {
  if (!ctx.avatarUrl || ctx.doc.layout.showAvatar === false || ctx.privacyMask) {
    return null;
  }
  const radiusClass = getAvatarRadiusClass(ctx.avatarShape);
  const borderColor = inverted ? ctx.palette.dividerOnAccent : `${ctx.palette.accent}35`;
  return (
    <img
      src={ctx.avatarUrl}
      alt={alt}
      data-resume-avatar="true"
      data-avatar-shape={ctx.avatarShape}
      className={`shrink-0 object-cover object-top ${radiusClass} ${className}`.trim()}
      style={{
        width: `${sizePx}px`,
        height: `${ctx.avatarShape === 'circle' ? sizePx : Math.round(sizePx * 1.4)}px`,
        border: `1.5px solid ${borderColor}`,
        boxShadow: inverted ? '0 2px 8px rgba(0,0,0,0.28)' : '0 1px 4px rgba(15,23,42,0.1)',
      }}
    />
  );
};

/** 拆分姓与名，供现代 Deedy 模板呈现「姓轻名重」印刷反差 */
function splitNameForDeedy(fullName: string): { lightPart: string; boldPart: string } {
  const trimmed = fullName.trim();
  if (!trimmed) return { lightPart: '', boldPart: 'Candidate' };
  if (/^[\u4e00-\u9fa5]{2,4}$/.test(trimmed)) {
    return { lightPart: trimmed.slice(0, 1), boldPart: trimmed.slice(1) };
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return { lightPart: `${parts[0]} `, boldPart: parts.slice(1).join(' ') };
  }
  return { lightPart: '', boldPart: trimmed };
}

/** 汇总板块时间跨度，用于编辑部典藏左导览年份锚点 */
function getSectionDateAnchor(sectionKey: ResumeSectionKey, ctx: RenderContext): string {
  const collectDates = (rows: Array<{ startDate?: string; endDate?: string }>): string => {
    const starts = rows.map((r) => cleanText(r.startDate || '').trim()).filter(Boolean);
    const ends = rows.map((r) => formatDisplayDate(r.endDate || '', ctx.locale)).filter(Boolean);
    if (starts.length === 0 && ends.length === 0) return '';
    const earliest = starts[starts.length - 1] || starts[0] || '';
    const latest = ends[0] || '';
    if (earliest && latest && earliest !== latest) return `${earliest} — ${latest}`;
    return latest || earliest;
  };
  if (sectionKey === 'experience') return collectDates(ctx.doc.experience);
  if (sectionKey === 'projects') return collectDates(ctx.doc.projects);
  if (sectionKey === 'education') return collectDates(ctx.doc.education);
  if (sectionKey === 'skills') return `${ctx.doc.skills.length} ${ctx.locale === 'en-US' ? 'Domains' : '核心域'}`;
  if (sectionKey === 'certifications') return `${ctx.doc.certifications.length} ${ctx.locale === 'en-US' ? 'Items' : '项荣誉'}`;
  return ctx.doc.basics.yearsOfExperience ? cleanText(ctx.doc.basics.yearsOfExperience) : '';
}

interface ExecutiveKpiItem {
  value: string;
  label: string;
}

/** 从摘要、经历与基础信息中无幻觉抽取最多 3 条高光量化 KPI（供典藏象牙旗舰首屏速览） */
function extractExecutiveKpis(doc: ResumeDocument, locale: ResumeLocale): ExecutiveKpiItem[] {
  const en = doc.enTranslation;
  const kpis: ExecutiveKpiItem[] = [];
  const seenValues = new Set<string>();

  const pushUnique = (value: string, label: string) => {
    const cleanVal = value.trim();
    const cleanLbl = label.trim();
    if (!cleanVal || seenValues.has(cleanVal.toLowerCase()) || kpis.length >= 3) return;
    seenValues.add(cleanVal.toLowerCase());
    kpis.push({ value: cleanVal, label: cleanLbl });
  };

  const sources: string[] = [];
  if (locale === 'en-US') {
    if (en?.basics?.summary) sources.push(en.basics.summary);
    doc.experience.forEach((e) => {
      const enExp = en?.experience?.[e.id];
      e.bullets.forEach((b) => sources.push(enExp?.bullets?.[b.id] || b.text));
    });
  } else {
    if (doc.basics.summary) sources.push(doc.basics.summary);
    doc.experience.forEach((e) => e.bullets.forEach((b) => sources.push(b.text)));
    doc.projects.forEach((p) => p.bullets.forEach((b) => sources.push(b.text)));
  }

  const metricRegex =
    /([\u4e00-\u9fa5A-Za-z]{2,8})\s*(?:提升|降低|缩短|增长|下降|降至|达|超过|突破|覆盖|支撑|to|by|of)?\s*(\d+(?:\.\d+)?\s*(?:%|％|倍|万|亿|ms|s|K|M|QPS|TPS|\+))/gi;

  for (const text of sources) {
    if (kpis.length >= 3) break;
    const cleaned = cleanText(text);
    let match: RegExpExecArray | null;
    metricRegex.lastIndex = 0;
    while ((match = metricRegex.exec(cleaned)) !== null && kpis.length < 3) {
      const ctxLabel = match[1].replace(/^(通过|实现|并将|从而|累计|使|将|让)/, '').trim();
      const metricVal = match[2].replace(/\s+/g, '');
      if (ctxLabel.length >= 2) {
        pushUnique(metricVal, ctxLabel.slice(0, 10));
      }
    }
  }

  // 不足 3 条时用确定性档案锚点兜底，绝不编造数字
  const yoe = pickInlineText(doc.basics.yearsOfExperience || '', en?.basics?.yearsOfExperience, locale);
  if (kpis.length < 3 && yoe) {
    pushUnique(yoe, locale === 'en-US' ? 'Track Record' : '核心从业年限');
  }
  if (kpis.length < 3 && doc.experience.length > 0) {
    pushUnique(
      `${doc.experience.length}${locale === 'en-US' ? ' Roles' : ' 段经历'}`,
      locale === 'en-US' ? 'Career Milestones' : '关键履历节点'
    );
  }
  if (kpis.length < 3 && doc.education[0]) {
    const edu = doc.education[0];
    const deg = pickInlineText(edu.degree || edu.school, en?.education?.[edu.id]?.degree, locale);
    const school = pickInlineText(edu.school, en?.education?.[edu.id]?.school, locale);
    if (deg) pushUnique(deg, school.slice(0, 12) || (locale === 'en-US' ? 'Education' : '最高学历'));
  }

  return kpis.slice(0, 3);
}

const LocalizedParagraph: React.FC<{
  zh: string;
  enText?: string;
  ctx: RenderContext;
}> = ({ zh, enText, ctx }) => {
  const cleanZh = ctx.redactText(cleanText(zh || '').trim());
  const cleanEn = ctx.redactText(cleanText(enText || '').trim());
  const bodySize = 'var(--rs-fs)';
  const metaSize = 'var(--rs-fs-meta)';

  if (ctx.locale === 'en-US') {
    return (
      <p className="text-left text-slate-800" style={{ fontSize: bodySize }}>
        {renderFormattedBulletText(
          cleanEn || cleanZh,
          ctx.palette.accent,
          ctx.highlightMetrics,
          ctx.metricBadgeTone
        )}
      </p>
    );
  }
  if (ctx.locale === 'bilingual') {
    return (
      <div className="space-y-1">
        <p className="text-left text-slate-800" style={{ fontSize: bodySize }}>
          {renderFormattedBulletText(cleanZh, ctx.palette.accent, ctx.highlightMetrics, ctx.metricBadgeTone)}
        </p>
        {cleanEn ? (
          <p className="text-left text-slate-600" style={{ fontSize: metaSize }}>
            {renderFormattedBulletText(cleanEn, ctx.palette.accent, ctx.highlightMetrics, ctx.metricBadgeTone)}
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <p className="text-left text-slate-800" style={{ fontSize: bodySize }}>
      {renderFormattedBulletText(cleanZh, ctx.palette.accent, ctx.highlightMetrics, ctx.metricBadgeTone)}
    </p>
  );
};

const LocalizedBulletContent: React.FC<{
  zh: string;
  enText?: string;
  ctx: RenderContext;
}> = ({ zh, enText, ctx }) => {
  const cleanZh = ctx.redactText(cleanText(zh || '').trim());
  const cleanEn = ctx.redactText(cleanText(enText || '').trim());
  if (ctx.locale === 'en-US') {
    return (
      <>
        {renderFormattedBulletText(
          cleanEn || cleanZh,
          ctx.palette.accent,
          ctx.highlightMetrics,
          ctx.metricBadgeTone
        )}
      </>
    );
  }
  if (ctx.locale === 'bilingual' && cleanEn) {
    return (
      <span className="inline-block w-full">
        <span className="block">
          {renderFormattedBulletText(cleanZh, ctx.palette.accent, ctx.highlightMetrics, ctx.metricBadgeTone)}
        </span>
        <span className="mt-0.5 block text-slate-600" style={{ fontSize: 'var(--rs-fs-meta)' }}>
          {renderFormattedBulletText(cleanEn, ctx.palette.accent, ctx.highlightMetrics, ctx.metricBadgeTone)}
        </span>
      </span>
    );
  }
  return (
    <>
      {renderFormattedBulletText(cleanZh, ctx.palette.accent, ctx.highlightMetrics, ctx.metricBadgeTone)}
    </>
  );
};

const SectionHeading: React.FC<{
  title: string;
  ctx: RenderContext;
  inverted?: boolean;
}> = ({ title, ctx, inverted = false }) => {
  const { accent, textOnAccent, dividerOnAccent } = ctx.palette;
  const sectionFs = 'var(--rs-fs-sec)';
  const metaFs = 'var(--rs-fs-meta)';

  if (inverted) {
    return (
      <h2
        data-resume-section-title="true"
        className="border-b pb-1 font-bold tracking-wide"
        style={{ fontSize: metaFs, color: textOnAccent, borderColor: dividerOnAccent }}
      >
        {title}
      </h2>
    );
  }

  switch (ctx.manifest.sectionTitleStyle) {
    case 'scholar-ruled':
      return (
        <h2
          data-resume-section-title="true"
          className="mb-2 flex items-center justify-between border-l-[3.5px] px-2.5 py-1 font-semibold tracking-wide"
          style={{
            borderColor: accent,
            backgroundColor: `${accent}10`,
            color: accent,
            fontSize: sectionFs,
          }}
        >
          <span>{title}</span>
        </h2>
      );

    case 'executive-double':
      return (
        <div
          data-resume-section-title="true"
          className="mb-2 border-b border-double pb-1"
          style={{ borderColor: accent }}
        >
          <h2 className="font-bold tracking-wider" style={{ color: accent, fontSize: sectionFs }}>
            {title}
          </h2>
        </div>
      );

    case 'tech-modular':
      return (
        <div data-resume-section-title="true" className="mb-2 flex items-center gap-2.5">
          <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ backgroundColor: accent }} />
          <h2 className="shrink-0 font-bold tracking-tight" style={{ color: '#0F172A', fontSize: sectionFs }}>
            {title}
          </h2>
          <div className="h-[1px] flex-1 bg-slate-200" />
        </div>
      );

    case 'geek-pill':
      return (
        <div data-resume-section-title="true" className="mb-2 flex items-center gap-2">
          <h2
            className="shrink-0 rounded px-2 py-0.5 font-bold tracking-wide"
            style={{ backgroundColor: accent, color: textOnAccent, fontSize: metaFs }}
          >
            {title}
          </h2>
          <div className="h-[1.5px] flex-1" style={{ backgroundColor: `${accent}35` }} />
        </div>
      );

    case 'timeline-dot':
      return (
        <div
          data-resume-section-title="true"
          className="mb-2 flex items-center gap-2 border-b pb-1"
          style={{ borderColor: '#e2e8f0' }}
        >
          <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: accent }} />
          <h2 className="font-bold tracking-wide" style={{ color: accent, fontSize: sectionFs }}>
            {title}
          </h2>
        </div>
      );

    case 'ai-bar':
      return (
        <div data-resume-section-title="true" className="mb-2 flex items-center gap-2">
          <span className="h-3.5 w-1 shrink-0 rounded-full" style={{ backgroundColor: accent }} />
          <h2 className="shrink-0 font-bold tracking-tight" style={{ color: accent, fontSize: sectionFs }}>
            {title}
          </h2>
          <div className="h-[1px] flex-1" style={{ backgroundColor: `${accent}25` }} />
        </div>
      );

    case 'mbb-caps':
      return (
        <div data-resume-section-title="true" className="mb-1.5 border-b border-slate-900 pb-0.5">
          <h2
            className="font-bold tracking-[0.08em] uppercase text-slate-950"
            style={{ fontSize: metaFs }}
          >
            {title}
          </h2>
        </div>
      );

    case 'campus-dot':
      return (
        <div
          data-resume-section-title="true"
          className="mb-2 flex items-center justify-between border-b pb-1"
          style={{ borderColor: `${accent}35` }}
        >
          <h2 className="flex items-center gap-1.5 font-bold tracking-tight" style={{ color: accent, fontSize: sectionFs }}>
            <span className="inline-block size-1.5 rounded-full" style={{ backgroundColor: accent }} />
            <span>{title}</span>
          </h2>
        </div>
      );

    case 'bilingual-bold':
      return (
        <div
          data-resume-section-title="true"
          className="mb-2 flex items-baseline justify-between border-b-2 pb-1"
          style={{ borderColor: accent }}
        >
          <h2 className="font-bold tracking-tight uppercase" style={{ color: accent, fontSize: sectionFs, ...HEADING_FONT_STYLE }}>
            {title}
          </h2>
        </div>
      );

    case 'deedy-caps':
      return (
        <div
          data-resume-section-title="true"
          className="mb-1.5 flex items-center gap-2 border-b pb-0.5"
          style={{ borderColor: `${accent}30` }}
        >
          <h2
            className="font-bold tracking-[0.12em] uppercase"
            style={{ color: accent, fontSize: metaFs, ...HEADING_FONT_STYLE }}
          >
            {title}
          </h2>
        </div>
      );

    case 'ivory-ruled':
      return (
        <div
          data-resume-section-title="true"
          className="mb-2 flex items-center gap-3"
        >
          <h2
            className="shrink-0 font-bold tracking-[0.06em]"
            style={{ color: ctx.paletteTokens.ink, fontSize: sectionFs, ...HEADING_FONT_STYLE }}
          >
            {title}
          </h2>
          <div
            className="h-[3px] flex-1 border-t border-b"
            style={{ borderColor: `${accent}45` }}
          />
        </div>
      );

    case 'kinetic-axis':
      return (
        <div data-resume-section-title="true" className="mb-2 flex items-center gap-2">
          <span
            className="inline-block size-2 shrink-0 rounded-full"
            style={{
              backgroundColor: accent,
              boxShadow: `0 0 0 3px ${ctx.paletteTokens.softBg}`,
            }}
          />
          <h2
            className="shrink-0 font-bold tracking-tight"
            style={{ color: ctx.paletteTokens.ink, fontSize: sectionFs, ...HEADING_FONT_STYLE }}
          >
            {title}
          </h2>
          <div
            className="h-[1px] flex-1"
            style={{
              backgroundImage: `linear-gradient(to right, ${accent}55, transparent)`,
            }}
          />
        </div>
      );

    case 'underline':
    default:
      return (
        <div
          data-resume-section-title="true"
          className="mb-2 border-b pb-1"
          style={{ borderColor: `${accent}45` }}
        >
          <h2 className="font-bold tracking-tight" style={{ color: accent, fontSize: sectionFs, ...HEADING_FONT_STYLE }}>
            {title}
          </h2>
        </div>
      );
  }
};

const TechStackBadges: React.FC<{ stack: string[]; variant?: 'default' | 'deedy' | 'kinetic'; accent?: string; softBg?: string }> = ({
  stack,
  variant = 'default',
  accent,
  softBg,
}) => {
  if (stack.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {stack.map((tech, techIdx) => (
        <span
          key={`${tech}-${techIdx}`}
          className={
            variant === 'deedy'
              ? 'rounded-[3px] border px-1.5 py-[0.5px] font-mono text-[10px] font-medium'
              : variant === 'kinetic'
                ? 'rounded-full border px-2 py-[0.5px] font-mono text-[10px] font-medium'
                : 'rounded border border-slate-200 bg-slate-50 px-1.5 py-[1px] font-mono text-[10.5px] text-slate-700'
          }
          style={
            variant === 'deedy'
              ? {
                  borderColor: `${accent || '#0F172A'}28`,
                  backgroundColor: softBg || '#F1F5F9',
                  color: accent || '#0F172A',
                }
              : variant === 'kinetic'
                ? {
                    borderColor: `${accent || '#1D4ED8'}30`,
                    backgroundColor: softBg || '#EFF6FF',
                    color: accent || '#1D4ED8',
                  }
                : undefined
          }
        >
          {tech}
        </span>
      ))}
    </div>
  );
};

const BulletList: React.FC<{
  bullets: ExperienceItem['bullets'] | ProjectItem['bullets'];
  enBullets?: Record<string, string>;
  ctx: RenderContext;
}> = ({ bullets, enBullets, ctx }) => {
  if (bullets.length === 0) return null;
  const numbered = Boolean(ctx.manifest.tokens.numberedBullets);

  return (
    <ul
      className="mt-1.5 flex flex-col pl-4 list-disc marker:text-slate-400"
      style={{ gap: 'var(--rs-gap-bullet)' }}
    >
      {bullets.map((b, idx) => (
        <li
          key={b.id}
          className="text-left text-slate-800"
          style={{ fontSize: 'var(--rs-fs)' }}
        >
          {numbered ? (
            <span className="mr-1 font-mono text-[10.5px] text-slate-500">[{idx + 1}]</span>
          ) : null}
          <LocalizedBulletContent zh={b.text} enText={enBullets?.[b.id]} ctx={ctx} />
          {ctx.doc.layout.showMethodologyBadgesInPreview &&
          b.methodologyTag &&
          b.methodologyTag !== 'RAW' ? (
            <span
              className="ml-1.5 inline-block rounded px-1 py-0 text-[10px] font-semibold print:hidden"
              style={{ backgroundColor: `${ctx.palette.accent}14`, color: ctx.palette.accent }}
            >
              {b.methodologyTag}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
};

const ExperienceSectionBody: React.FC<{ items: ExperienceItem[]; ctx: RenderContext }> = ({ items, ctx }) => {
  if (items.length === 0) return null;
  const en = ctx.doc.enTranslation;
  const bodyFs = 'var(--rs-fs)';
  const metaFs = 'var(--rs-fs-meta)';
  const stackVariant =
    ctx.manifest.layoutVariant === 'deedy-modern'
      ? 'deedy'
      : ctx.manifest.layoutVariant === 'kinetic-tech'
        ? 'kinetic'
        : 'default';

  return (
    <div className="flex flex-col" style={{ gap: 'var(--rs-gap-item)' }}>
      {items.map((exp, expIndex) => {
        const enExp = en?.experience?.[exp.id];
        const rawComp = pickInlineText(exp.company, enExp?.company, ctx.locale);
        const comp = ctx.privacyMask ? maskCompanyName(rawComp, expIndex, ctx.locale) : rawComp;
        const role = ctx.redactText(pickInlineText(exp.role, enExp?.role, ctx.locale));
        const dept = ctx.redactText(pickInlineText(exp.department || '', enExp?.department, ctx.locale));
        const loc = ctx.privacyMask
          ? ''
          : pickInlineText(exp.location || '', enExp?.location, ctx.locale);
        const stack = pickStack(exp.techStack, enExp?.techStack, ctx.locale);
        const isSplittable = exp.bullets.length >= 4;
        const clickProps = getCanvasClickProps(ctx, 'experience', exp.id);

        return (
          <article
            key={exp.id}
            data-resume-item={isSplittable ? 'split' : 'avoid'}
            {...clickProps}
            className={`${isSplittable ? '' : 'resume-print-block break-inside-avoid'} ${clickProps.className || ''}`.trim() || undefined}
          >
            <div className="grid grid-cols-[1fr_auto] items-baseline gap-3">
              <div className="min-w-0" style={{ textWrap: 'balance' }}>
                <span
                  data-resume-heading="true"
                  className="font-bold text-slate-900"
                  style={{ fontSize: bodyFs, ...HEADING_FONT_STYLE }}
                >
                  {comp}
                </span>
                <span className="mx-1.5 text-slate-400">·</span>
                <span
                  className="inline-block font-semibold"
                  style={{ color: ctx.palette.accent, fontSize: bodyFs }}
                >
                  {role}
                </span>
                {(dept || loc) && (
                  <span
                    className="ms-2 inline-flex flex-wrap items-baseline gap-x-1 text-slate-500"
                    style={{ fontSize: metaFs }}
                  >
                    {dept ? <span className="inline-block whitespace-nowrap">{dept}</span> : null}
                    {dept && loc ? <span className="text-slate-300">·</span> : null}
                    {loc ? <span className="inline-block whitespace-nowrap">{loc}</span> : null}
                  </span>
                )}
              </div>
              <time
                className="shrink-0 text-right font-mono font-medium tabular-nums text-slate-600"
                style={{ fontSize: metaFs }}
              >
                {formatDisplayDate(exp.startDate, ctx.locale)} – {formatDisplayDate(exp.endDate, ctx.locale)}
              </time>
            </div>
            <TechStackBadges
              stack={stack}
              variant={stackVariant}
              accent={ctx.palette.accent}
              softBg={ctx.paletteTokens.softBg}
            />
            <BulletList bullets={exp.bullets} enBullets={enExp?.bullets} ctx={ctx} />
          </article>
        );
      })}
    </div>
  );
};

const ProjectsSectionBody: React.FC<{ items: ProjectItem[]; ctx: RenderContext }> = ({ items, ctx }) => {
  if (items.length === 0) return null;
  const en = ctx.doc.enTranslation;
  const bodyFs = 'var(--rs-fs)';
  const metaFs = 'var(--rs-fs-meta)';
  const stackVariant =
    ctx.manifest.layoutVariant === 'deedy-modern'
      ? 'deedy'
      : ctx.manifest.layoutVariant === 'kinetic-tech'
        ? 'kinetic'
        : 'default';

  return (
    <div className="flex flex-col" style={{ gap: 'var(--rs-gap-item)' }}>
      {items.map((proj) => {
        const enProj = en?.projects?.[proj.id];
        const pName = ctx.redactText(pickInlineText(proj.name, enProj?.name, ctx.locale));
        const pRole = ctx.redactText(pickInlineText(proj.role, enProj?.role, ctx.locale));
        const pSummary = ctx.redactText(pickInlineText(proj.summary || '', enProj?.summary, ctx.locale));
        const stack = pickStack(proj.techStack, enProj?.techStack, ctx.locale);
        const isSplittable = proj.bullets.length >= 4;
        const clickProps = getCanvasClickProps(ctx, 'projects', proj.id);

        return (
          <article
            key={proj.id}
            data-resume-item={isSplittable ? 'split' : 'avoid'}
            {...clickProps}
            className={`${isSplittable ? '' : 'resume-print-block break-inside-avoid'} ${clickProps.className || ''}`.trim() || undefined}
          >
            <div className="grid grid-cols-[1fr_auto] items-baseline gap-3">
              <div className="min-w-0" style={{ textWrap: 'balance' }}>
                <span
                  data-resume-heading="true"
                  className="font-bold text-slate-900"
                  style={{ fontSize: bodyFs, ...HEADING_FONT_STYLE }}
                >
                  {pName}
                </span>
                {pRole && (
                  <>
                    <span className="mx-1.5 text-slate-400">·</span>
                    <span
                      className="inline-block font-medium"
                      style={{ color: ctx.palette.accent, fontSize: bodyFs }}
                    >
                      {pRole}
                    </span>
                  </>
                )}
                {proj.link && !ctx.privacyMask && (
                  <span className="ms-2 inline-block font-mono text-[10.5px] text-slate-500">
                    {cleanText(proj.link)}
                  </span>
                )}
              </div>
              {(proj.startDate || proj.endDate) && (
                <time
                  className="shrink-0 text-right font-mono font-medium tabular-nums text-slate-600"
                  style={{ fontSize: metaFs }}
                >
                  {formatDisplayDate(proj.startDate, ctx.locale)} – {formatDisplayDate(proj.endDate, ctx.locale)}
                </time>
              )}
            </div>
            {pSummary && (
              <p className="mt-0.5 text-slate-600" style={{ fontSize: metaFs }}>
                {pSummary}
              </p>
            )}
            <TechStackBadges
              stack={stack}
              variant={stackVariant}
              accent={ctx.palette.accent}
              softBg={ctx.paletteTokens.softBg}
            />
            <BulletList bullets={proj.bullets} enBullets={enProj?.bullets} ctx={ctx} />
          </article>
        );
      })}
    </div>
  );
};

const SkillsSectionBody: React.FC<{
  groups: SkillGroup[];
  ctx: RenderContext;
  compact?: boolean;
  inverted?: boolean;
  matrixCards?: boolean;
}> = ({ groups, ctx, compact = false, inverted = false, matrixCards = false }) => {
  if (groups.length === 0) return null;
  const en = ctx.doc.enTranslation;
  const bodyFs = 'var(--rs-fs)';
  const metaFs = 'var(--rs-fs-meta)';
  const colon = ctx.locale === 'en-US' ? ': ' : '：';

  if (matrixCards) {
    return (
      <div className="grid grid-cols-2 gap-2.5">
        {groups.map((group) => {
          const enSk = en?.skills?.[group.id];
          const catLabel = pickInlineText(group.category, enSk?.category, ctx.locale);
          const skills = pickStack(group.items, enSk?.items, ctx.locale);
          return (
            <div
              key={group.id}
              data-resume-item="avoid"
              className="resume-print-block break-inside-avoid rounded-md border p-2.5"
              style={{
                borderColor: `${ctx.palette.accent}24`,
                backgroundColor: `${ctx.paletteTokens.softBg}95`,
              }}
            >
              <div
                data-resume-heading="true"
                className="mb-1.5 flex items-center gap-1.5 font-bold tracking-wide"
                style={{ fontSize: metaFs, color: ctx.paletteTokens.ink, ...HEADING_FONT_STYLE }}
              >
                <span
                  className="inline-block h-2.5 w-0.5 rounded-full"
                  style={{ backgroundColor: ctx.palette.accent }}
                />
                <span>{catLabel}</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {skills.map((skill, idx) => (
                  <span
                    key={`${skill}-${idx}`}
                    className="rounded border bg-white px-1.5 py-[1px] font-mono text-[10px] text-slate-800"
                    style={{ borderColor: `${ctx.palette.accent}28` }}
                  >
                    {skill}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-col" style={{ gap: 'var(--rs-gap-item)' }}>
      {groups.map((group) => {
        const enSk = en?.skills?.[group.id];
        const catLabel = pickInlineText(group.category, enSk?.category, ctx.locale);
        const zhJoined = joinStack(group.items);
        const enJoined = enSk?.items?.length ? joinStack(enSk.items) : '';
        const itemsText =
          ctx.locale === 'en-US' && enJoined
            ? enJoined
            : ctx.locale === 'bilingual' && enJoined && enJoined.toLowerCase() !== zhJoined.toLowerCase()
              ? inverted
                ? `${zhJoined} / ${enJoined}`
                : `${zhJoined}  |  ${enJoined}`
              : zhJoined;

        if (inverted) {
          return (
            <div key={group.id} data-resume-item="avoid" className="resume-print-block break-inside-avoid">
              <div className="font-semibold" style={{ fontSize: metaFs, color: ctx.palette.textOnAccent }}>
                {catLabel}
              </div>
              <div style={{ fontSize: 'calc(var(--rs-fs-meta) - 0.5px)', color: ctx.palette.subtleOnAccent }}>
                {itemsText}
              </div>
            </div>
          );
        }

        if (compact) {
          return (
            <div key={group.id} data-resume-item="avoid" className="resume-print-block break-inside-avoid">
              <div
                data-resume-heading="true"
                className="font-bold text-slate-900"
                style={{ fontSize: metaFs, ...HEADING_FONT_STYLE }}
              >
                {catLabel}
              </div>
              <div className="mt-0.5 leading-snug text-slate-700" style={{ fontSize: metaFs }}>
                {itemsText}
              </div>
            </div>
          );
        }

        return (
          <div
            key={group.id}
            data-resume-item="avoid"
            className="resume-print-block grid grid-cols-[auto_1fr] items-baseline gap-1.5 break-inside-avoid"
            style={{ fontSize: bodyFs }}
          >
            <span className="font-bold text-slate-900" style={HEADING_FONT_STYLE}>
              {catLabel}
              {colon}
            </span>
            <span className="text-slate-800">{itemsText}</span>
          </div>
        );
      })}
    </div>
  );
};

const EducationSectionBody: React.FC<{
  items: EducationItem[];
  ctx: RenderContext;
  compact?: boolean;
  inverted?: boolean;
}> = ({ items, ctx, compact = false, inverted = false }) => {
  if (items.length === 0) return null;
  const en = ctx.doc.enTranslation;
  const bodyFs = 'var(--rs-fs)';
  const metaFs = 'var(--rs-fs-meta)';
  const gpaPrefix =
    ctx.locale === 'en-US' ? 'GPA: ' : ctx.locale === 'bilingual' ? 'GPA: ' : '学业成绩：';
  const honorPrefix =
    ctx.locale === 'en-US' ? 'Honors: ' : ctx.locale === 'bilingual' ? '荣誉 / Honors: ' : '荣誉奖项：';

  return (
    <div className="flex flex-col" style={{ gap: 'var(--rs-gap-item)' }}>
      {items.map((edu) => {
        const enEdu = en?.education?.[edu.id];
        const school = pickInlineText(edu.school, enEdu?.school, ctx.locale);
        const degree = pickInlineText(edu.degree, enEdu?.degree, ctx.locale);
        const major = pickInlineText(edu.major, enEdu?.major, ctx.locale);
        const gpaVal = pickInlineText(edu.gpa || '', enEdu?.gpa, ctx.locale);
        const honorsVal = pickInlineText(edu.honors || '', enEdu?.honors, ctx.locale);

        if (inverted) {
          return (
            <div
              key={edu.id}
              data-resume-item="avoid"
              className="resume-print-block break-inside-avoid"
              style={{ fontSize: metaFs }}
            >
              <div
                data-resume-heading="true"
                className="font-semibold"
                style={{ color: ctx.palette.textOnAccent, ...HEADING_FONT_STYLE }}
              >
                {school}
              </div>
              <div style={{ color: ctx.palette.subtleOnAccent }}>
                {degree} · {major}
              </div>
              <div className="font-mono" style={{ color: ctx.palette.mutedOnAccent }}>
                {formatDisplayDate(edu.startDate, ctx.locale)} – {formatDisplayDate(edu.endDate, ctx.locale)}
              </div>
              {gpaVal ? <div style={{ color: ctx.palette.subtleOnAccent }}>GPA: {gpaVal}</div> : null}
              {honorsVal ? <div style={{ color: ctx.palette.mutedOnAccent }}>{honorsVal}</div> : null}
            </div>
          );
        }

        if (compact) {
          return (
            <div key={edu.id} data-resume-item="avoid" className="resume-print-block break-inside-avoid">
              <div
                data-resume-heading="true"
                className="font-bold text-slate-900"
                style={{ fontSize: bodyFs, ...HEADING_FONT_STYLE }}
              >
                {school}
              </div>
              <div className="mt-0.5 font-medium text-slate-800" style={{ fontSize: metaFs }}>
                {degree} · {major}
              </div>
              <div className="font-mono text-slate-500 tabular-nums" style={{ fontSize: metaFs }}>
                {formatDisplayDate(edu.startDate, ctx.locale)} – {formatDisplayDate(edu.endDate, ctx.locale)}
              </div>
              {gpaVal ? (
                <div className="mt-0.5 text-slate-600" style={{ fontSize: metaFs }}>
                  {gpaPrefix}
                  {gpaVal}
                </div>
              ) : null}
            </div>
          );
        }

        return (
          <div key={edu.id} data-resume-item="avoid" className="resume-print-block break-inside-avoid">
            <div className="grid grid-cols-[1fr_auto] items-baseline gap-3">
              <div>
                <span
                  data-resume-heading="true"
                  className="font-bold text-slate-900"
                  style={{ fontSize: bodyFs, ...HEADING_FONT_STYLE }}
                >
                  {school}
                </span>
                {degree && (
                  <>
                    <span className="mx-1.5 text-slate-400">·</span>
                    <span className="font-semibold text-slate-800" style={{ fontSize: bodyFs }}>
                      {degree}
                    </span>
                  </>
                )}
                {major && (
                  <span className="ml-1.5 text-slate-700" style={{ fontSize: bodyFs }}>
                    {ctx.locale === 'en-US' ? `(${major})` : `（${major}）`}
                  </span>
                )}
              </div>
              <time
                className="shrink-0 text-right font-mono font-medium tabular-nums text-slate-600"
                style={{ fontSize: metaFs }}
              >
                {formatDisplayDate(edu.startDate, ctx.locale)} – {formatDisplayDate(edu.endDate, ctx.locale)}
              </time>
            </div>
            {(gpaVal || honorsVal) && (
              <div className="mt-0.5 text-slate-600" style={{ fontSize: metaFs }}>
                {[gpaVal ? `${gpaPrefix}${gpaVal}` : '', honorsVal ? `${honorPrefix}${honorsVal}` : '']
                  .filter(Boolean)
                  .join('  |  ')}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

const CertificationsSectionBody: React.FC<{
  certs: string[];
  ctx: RenderContext;
  inverted?: boolean;
}> = ({ certs, ctx, inverted = false }) => {
  if (certs.length === 0) return null;
  const en = ctx.doc.enTranslation;

  if (inverted) {
    return (
      <ul
        data-resume-item="avoid"
        className="flex flex-col"
        style={{
          gap: 'var(--rs-gap-bullet)',
          fontSize: 'calc(var(--rs-fs-meta) - 0.5px)',
          color: ctx.palette.subtleOnAccent,
        }}
      >
        {certs.map((c, i) => (
          <li key={i}>• {ctx.redactText(pickInlineText(c, en?.certifications?.[i], ctx.locale))}</li>
        ))}
      </ul>
    );
  }

  return (
    <ul
      data-resume-item="avoid"
      className="grid grid-cols-1 pl-4 list-disc marker:text-slate-400"
      style={{ gap: 'var(--rs-gap-bullet)' }}
    >
      {certs.map((cert, i) => (
        <li key={i} className="text-slate-800" style={{ fontSize: 'var(--rs-fs)' }}>
          <LocalizedBulletContent zh={cert} enText={en?.certifications?.[i]} ctx={ctx} />
        </li>
      ))}
    </ul>
  );
};

const SectionBody: React.FC<{
  sectionKey: ResumeSectionKey;
  ctx: RenderContext;
  compact?: boolean;
  inverted?: boolean;
  matrixSkills?: boolean;
}> = ({ sectionKey, ctx, compact = false, inverted = false, matrixSkills = false }) => {
  switch (sectionKey) {
    case 'summary':
      if (!ctx.doc.basics.summary) return null;
      return (
        <div data-resume-item="avoid" className="resume-print-block break-inside-avoid">
          <LocalizedParagraph
            zh={ctx.doc.basics.summary}
            enText={ctx.doc.enTranslation?.basics?.summary}
            ctx={ctx}
          />
        </div>
      );
    case 'experience':
      return <ExperienceSectionBody items={ctx.doc.experience} ctx={ctx} />;
    case 'projects':
      return <ProjectsSectionBody items={ctx.doc.projects} ctx={ctx} />;
    case 'skills':
      return (
        <SkillsSectionBody
          groups={ctx.doc.skills}
          ctx={ctx}
          compact={compact}
          inverted={inverted}
          matrixCards={matrixSkills}
        />
      );
    case 'education':
      return (
        <EducationSectionBody
          items={ctx.doc.education}
          ctx={ctx}
          compact={compact}
          inverted={inverted}
        />
      );
    case 'certifications':
      return (
        <CertificationsSectionBody certs={ctx.doc.certifications} ctx={ctx} inverted={inverted} />
      );
  }
};

const CustomSectionsList: React.FC<{
  ctx: RenderContext;
  swissMode?: boolean;
  layoutMode?: 'default' | 'swiss' | 'editorial' | 'atelier';
  startNumber?: number;
}> = ({ ctx, swissMode = false, layoutMode, startNumber = 1 }) => {
  const en = ctx.doc.enTranslation;
  const active = (ctx.doc.customSections || []).filter((cs) => cs.items.length > 0);
  if (active.length === 0) return null;
  const effectiveMode = layoutMode ?? (swissMode ? 'swiss' : 'default');

  return (
    <>
      {active.map((cs, csIndex) => {
        const enCs = en?.customSections?.[cs.id];
        const title = ctx.redactText(
          pickInlineText(
            cs.title || (ctx.locale === 'en-US' ? 'Additional' : '扩展模块'),
            enCs?.title,
            ctx.locale
          )
        );
        const isShortCustom = cs.items.length < 4;

        if (effectiveMode === 'editorial') {
          return (
            <section
              key={cs.id}
              data-resume-section={`custom-${cs.id}`}
              data-resume-section-row="true"
              data-resume-item={isShortCustom ? 'avoid' : undefined}
              className={`grid grid-cols-[26%_1fr] items-start gap-5 border-t pt-3${
                isShortCustom ? ' resume-print-block break-inside-avoid' : ''
              }`}
              style={{ borderColor: `${ctx.palette.accent}22` }}
            >
              <div className="pr-2">
                <div className="mb-1 h-[1.5px] w-6" style={{ backgroundColor: ctx.palette.accent }} />
                <h2
                  data-resume-section-title="true"
                  className="font-bold tracking-[0.04em]"
                  style={{
                    fontSize: 'var(--rs-fs-sec)',
                    color: ctx.paletteTokens.ink,
                    ...HEADING_FONT_STYLE,
                  }}
                >
                  {title}
                </h2>
              </div>
              <div className="min-w-0">
                <ul
                  data-resume-item={isShortCustom ? undefined : 'split'}
                  className="flex flex-col list-disc pl-4 marker:text-slate-400"
                  style={{ gap: 'var(--rs-gap-bullet)' }}
                >
                  {cs.items.map((item, idx) => (
                    <li key={idx} className="text-slate-800" style={{ fontSize: 'var(--rs-fs)' }}>
                      <LocalizedBulletContent zh={item} enText={enCs?.items?.[idx]} ctx={ctx} />
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          );
        }

        if (effectiveMode === 'atelier') {
          const numLabel = String(startNumber + csIndex).padStart(2, '0');
          return (
            <section
              key={cs.id}
              data-resume-section={`custom-${cs.id}`}
              data-resume-section-row="true"
              data-resume-item={isShortCustom ? 'avoid' : undefined}
              className={`grid grid-cols-12 items-start gap-4 border-t border-slate-200 pt-3${
                isShortCustom ? ' resume-print-block break-inside-avoid' : ''
              }`}
            >
              <div className="col-span-3 flex items-baseline gap-2 pr-1">
                <span
                  className="font-mono font-bold leading-none tabular-nums select-none"
                  style={{
                    fontSize: 'calc(var(--rs-fs-sec) * 1.65)',
                    color: `${ctx.palette.accent}26`,
                  }}
                  aria-hidden="true"
                >
                  {numLabel}
                </span>
                <h2
                  data-resume-section-title="true"
                  className="font-bold tracking-tight"
                  style={{
                    fontSize: 'var(--rs-fs-sec)',
                    color: ctx.paletteTokens.ink,
                    ...HEADING_FONT_STYLE,
                  }}
                >
                  {title}
                </h2>
              </div>
              <div className="col-span-9 min-w-0">
                <ul
                  data-resume-item={isShortCustom ? undefined : 'split'}
                  className="flex flex-col list-disc pl-4 marker:text-slate-400"
                  style={{ gap: 'var(--rs-gap-bullet)' }}
                >
                  {cs.items.map((item, idx) => (
                    <li key={idx} className="text-slate-800" style={{ fontSize: 'var(--rs-fs)' }}>
                      <LocalizedBulletContent zh={item} enText={enCs?.items?.[idx]} ctx={ctx} />
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          );
        }

        if (effectiveMode === 'swiss') {
          return (
            <section
              key={cs.id}
              data-resume-section={`custom-${cs.id}`}
              data-resume-section-row="true"
              data-resume-item={isShortCustom ? 'avoid' : undefined}
              className={`grid grid-cols-[36mm_1fr] items-start gap-4 border-t border-slate-200 pt-2.5${
                isShortCustom ? ' resume-print-block break-inside-avoid' : ''
              }`}
            >
              <h2
                className="font-bold tracking-tight"
                style={{ color: ctx.palette.accent, fontSize: 'var(--rs-fs-sec)', ...HEADING_FONT_STYLE }}
              >
                {title}
              </h2>
              <ul
                data-resume-item={isShortCustom ? undefined : 'split'}
                className="min-w-0 flex flex-col list-disc pl-4 marker:text-slate-400"
                style={{ gap: 'var(--rs-gap-bullet)' }}
              >
                {cs.items.map((item, idx) => (
                  <li key={idx} className="text-slate-800" style={{ fontSize: 'var(--rs-fs)' }}>
                    <LocalizedBulletContent zh={item} enText={enCs?.items?.[idx]} ctx={ctx} />
                  </li>
                ))}
              </ul>
            </section>
          );
        }

        const isSplittable = cs.items.length >= 4;
        return (
          <section
            key={cs.id}
            data-resume-section={`custom-${cs.id}`}
            className={isSplittable ? undefined : 'resume-print-block break-inside-avoid'}
          >
            <SectionHeading title={title} ctx={ctx} />
            <ul
              data-resume-item={isSplittable ? 'split' : 'avoid'}
              className="flex flex-col list-disc pl-4 marker:text-slate-400"
              style={{ gap: 'var(--rs-gap-bullet)' }}
            >
              {cs.items.map((item, idx) => (
                <li key={idx} className="text-slate-800" style={{ fontSize: 'var(--rs-fs)' }}>
                  <LocalizedBulletContent zh={item} enText={enCs?.items?.[idx]} ctx={ctx} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
};

export const ResumeSheetRenderer: React.FC<ResumeSheetRendererProps> = ({
  document: doc,
  sheetRef,
  highlightMetrics = true,
  privacyMask = false,
  previewTemplateId,
  previewAccentColor,
  avatarUrl = null,
  r2FontPackId,
  r2FontLoadState,
  transitionKey,
  overflowMm,
  onOnePageFit,
  isOnePageFitting,
  justConvergedOnePage,
  thumbnailMode = false,
  onSelectCanvasBlock,
  onPhysicalMetricsChange,
}) => {
  const a4CanvasExtraProps = {
    transitionKey,
    overflowMm,
    onOnePageFit,
    isOnePageFitting,
    justConvergedOnePage,
    thumbnailMode,
  };
  const r2Runtime = useR2FontRuntime();
  const effectiveTemplateId = previewTemplateId || doc.layout.templateId;
  const template = getTemplateById(effectiveTemplateId);
  const manifest = getTemplateManifest(template.id);
  const effectiveLocale: ResumeLocale = doc.locale || 'zh-CN';
  const labels = SECTION_LABELS[effectiveLocale] || SECTION_LABELS['zh-CN'];
  const rawAccent = previewTemplateId
    ? previewAccentColor || template.defaultAccent
    : doc.layout.accentColor || template.defaultAccent;
  const paletteTokens = resolvePaletteByHex(rawAccent);
  const accent = paletteTokens.accent;
  const palette = resolveAccentPalette(accent);
  const compactLevel = doc.layout.compactLevel ?? 0;
  const avatarShape: AvatarShape = doc.layout.avatarShape || 'rounded';
  const en = doc.enTranslation;

  const activeR2PackId =
    r2FontPackId !== undefined ? r2FontPackId : r2Runtime.enabled ? r2Runtime.packId : null;
  const activeR2LoadState =
    r2FontLoadState !== undefined ? r2FontLoadState : r2Runtime.enabled ? r2Runtime.result : null;

  const headingFontId =
    doc.layout.headingFont && doc.layout.headingFont !== 'auto'
      ? doc.layout.headingFont
      : manifest.tokens.defaultHeadingFont || 'auto';
  const bodyFontId =
    doc.layout.bodyFont && doc.layout.bodyFont !== 'auto'
      ? doc.layout.bodyFont
      : manifest.tokens.defaultBodyFont || 'auto';
  const baseHeadingStack = resolveFontStack(headingFontId, manifest.fontFamily);
  const baseBodyStack = resolveFontStack(bodyFontId, manifest.fontFamily);
  const effectiveHeadingFont = resolveEffectiveFontFamily(
    baseHeadingStack,
    activeR2PackId,
    activeR2LoadState
  );
  const effectiveBodyFont = resolveEffectiveFontFamily(
    baseBodyStack,
    activeR2PackId,
    activeR2LoadState
  );
  const r2FontStyleVars: React.CSSProperties =
    effectiveHeadingFont !== baseHeadingStack || effectiveBodyFont !== baseBodyStack
      ? ({
          '--rs-font-heading': effectiveHeadingFont,
          '--rs-font-body': effectiveBodyFont,
          '--rs-font-family': effectiveBodyFont,
        } as React.CSSProperties)
      : {};

  // 稳定的文档内容与排版配置指纹，供 A4PageCanvas 触发防抖重测而非重建 ResizeObserver
  const contentKey = React.useMemo(
    () =>
      JSON.stringify({
        templateId: effectiveTemplateId,
        locale: effectiveLocale,
        accent,
        density: doc.layout.density,
        fontScale: doc.layout.fontScale,
        headingFont: doc.layout.headingFont || 'auto',
        bodyFont: doc.layout.bodyFont || 'auto',
        effectiveHeadingFont,
        effectiveBodyFont,
        compactLevel,
        showAvatar: doc.layout.showAvatar ?? true,
        avatarShape,
        hasAvatarUrl: Boolean(avatarUrl),
        sectionOrder: doc.layout.sectionOrder,
        showBadges: Boolean(doc.layout.showMethodologyBadgesInPreview),
        highlightMetrics,
        privacyMask,
        basics: doc.basics,
        experience: doc.experience,
        projects: doc.projects,
        skills: doc.skills,
        education: doc.education,
        certifications: doc.certifications,
        customSections: doc.customSections,
        enTranslation: doc.enTranslation,
      }),
    [
      effectiveTemplateId,
      effectiveLocale,
      accent,
      doc.layout.density,
      doc.layout.fontScale,
      doc.layout.headingFont,
      doc.layout.bodyFont,
      effectiveHeadingFont,
      effectiveBodyFont,
      compactLevel,
      doc.layout.showAvatar,
      avatarShape,
      avatarUrl,
      doc.layout.sectionOrder,
      doc.layout.showMethodologyBadgesInPreview,
      highlightMetrics,
      privacyMask,
      doc.basics,
      doc.experience,
      doc.projects,
      doc.skills,
      doc.education,
      doc.certifications,
      doc.customSections,
      doc.enTranslation,
    ]
  );

  const redactText = React.useMemo(
    () => (privacyMask ? buildSheetPrivacyRedactor(doc) : (raw: string) => raw),
    [doc, privacyMask]
  );

  const ctx: RenderContext = {
    doc,
    manifest,
    locale: effectiveLocale,
    labels,
    palette,
    paletteTokens,
    highlightMetrics,
    privacyMask,
    redactText,
    avatarUrl: avatarUrl || null,
    avatarShape,
    metricBadgeTone: manifest.layoutVariant === 'editorial-monograph' ? 'editorial' : 'plain',
    onSelectCanvasBlock,
  };

  const rawFullName =
    effectiveLocale === 'en-US'
      ? cleanText(en?.basics?.fullName || doc.basics.fullName || 'Candidate Name')
      : effectiveLocale === 'bilingual' && en?.basics?.fullName
        ? `${cleanText(doc.basics.fullName)} (${cleanText(en.basics.fullName)})`
        : cleanText(doc.basics.fullName || '候选人姓名');
  const displayFullName = privacyMask
    ? maskPrivateName(doc.basics.fullName || rawFullName, effectiveLocale)
    : rawFullName;

  const displayHeadline = redactText(pickInlineText(doc.basics.headline, en?.basics?.headline, effectiveLocale));
  const displayLocation = privacyMask
    ? ''
    : pickInlineText(doc.basics.location, en?.basics?.location, effectiveLocale);
  const displayYoe = pickInlineText(
    doc.basics.yearsOfExperience || '',
    en?.basics?.yearsOfExperience,
    effectiveLocale
  );

  const primaryContactItems = [
    privacyMask ? maskPrivatePhone(doc.basics.phone) : cleanText(doc.basics.phone),
    privacyMask ? maskPrivateEmail(doc.basics.email) : cleanText(doc.basics.email),
    displayLocation,
    displayYoe,
  ].filter(Boolean);

  const linkContactItems = privacyMask
    ? []
    : [cleanText(doc.basics.github || ''), cleanText(doc.basics.website || '')].filter(Boolean);

  const contactItems = [...primaryContactItems, ...linkContactItems];

  const orderedActiveSections = doc.layout.sectionOrder.filter((key) => {
    if (key === 'summary') return Boolean(doc.basics.summary);
    if (key === 'experience') return doc.experience.length > 0;
    if (key === 'projects') return doc.projects.length > 0;
    if (key === 'skills') return doc.skills.length > 0;
    if (key === 'education') return doc.education.length > 0;
    if (key === 'certifications') return doc.certifications.length > 0;
    return false;
  });

  const hasSectionData = (key: ResumeSectionKey): boolean => orderedActiveSections.includes(key);
  const headerClickProps = getCanvasClickProps(ctx, 'basics');
  const showAvatarNow = Boolean(avatarUrl && doc.layout.showAvatar !== false && !privacyMask);

  // ================= 旗舰 1：编辑部典藏（editorial-monograph） =================
  if (manifest.layoutVariant === 'editorial-monograph') {
    return (
      <A4PageCanvas
        manifest={manifest}
        docId={doc.id}
        layout={doc.layout}
        accentColor={accent}
        contentKey={contentKey}
        sheetRef={sheetRef}
        onPhysicalMetricsChange={onPhysicalMetricsChange}
        {...a4CanvasExtraProps}
        style={{ padding: PAGE_PADDING_VAR, lineHeight: LINE_HEIGHT_VAR, ...r2FontStyleVars }}
      >
        <header
          {...headerClickProps}
          className={`pb-3.5 ${headerClickProps.className || ''}`.trim()}
          style={{
            borderTop: `0.75pt solid ${accent}`,
            borderBottom: `1.5pt solid ${accent}`,
            paddingTop: '10px',
          }}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div
                className="mb-1 text-[9.5px] font-medium tracking-[0.22em] uppercase"
                style={{ color: `${accent}B0` }}
              >
                {effectiveLocale === 'en-US' ? 'CURRICULUM VITAE · MONOGRAPH' : '个人履历 · MONOGRAPH'}
              </div>
              <h1
                className="font-bold tracking-[0.06em]"
                style={{
                  fontSize: 'calc(var(--rs-fs-name) * 1.42)',
                  lineHeight: 1.12,
                  color: paletteTokens.ink,
                  ...HEADING_FONT_STYLE,
                }}
              >
                {displayFullName}
              </h1>
              {displayHeadline && (
                <p
                  className="mt-1.5 font-medium tracking-[0.03em]"
                  style={{ fontSize: 'var(--rs-fs-headline)', color: accent }}
                >
                  {displayHeadline}
                </p>
              )}
              {contactItems.length > 0 && (
                <div
                  className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-600 tabular-nums"
                  style={{ fontSize: 'var(--rs-fs-meta)' }}
                >
                  {contactItems.map((item, idx) => (
                    <span key={idx} className="whitespace-nowrap">
                      {item}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {showAvatarNow ? (
              <ResumeAvatar ctx={ctx} alt={displayFullName} sizePx={70} />
            ) : null}
          </div>
          <div className="mt-3 h-[0.5pt] w-full" style={{ backgroundColor: `${accent}40` }} />
        </header>

        <div
          data-resume-flow-column="main"
          className="mt-4 flex flex-col"
          style={{ gap: 'calc(var(--rs-gap-sec) + 2px)' }}
        >
          {orderedActiveSections.map((sectionKey) => {
            const anchorText = getSectionDateAnchor(sectionKey, ctx);
            const isShortRow =
              sectionKey === 'summary' ||
              sectionKey === 'certifications' ||
              (sectionKey === 'education' && doc.education.length <= 2) ||
              (sectionKey === 'skills' && doc.skills.length <= 3);
            const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));
            return (
              <section
                key={sectionKey}
                data-resume-section={sectionKey}
                data-resume-section-row="true"
                data-resume-item={isShortRow ? 'avoid' : undefined}
                {...secClick}
                className={`grid grid-cols-[26%_1fr] items-start gap-5 border-t pt-3 first:border-t-0 first:pt-0 ${
                  isShortRow ? 'resume-print-block break-inside-avoid ' : ''
                }${secClick.className || ''}`.trim()}
                style={{ borderColor: `${accent}22` }}
              >
                <div className="pr-2">
                  <div className="mb-1 h-[1.5px] w-6" style={{ backgroundColor: accent }} />
                  <h2
                    data-resume-section-title="true"
                    className="font-bold tracking-[0.04em]"
                    style={{
                      fontSize: 'var(--rs-fs-sec)',
                      color: paletteTokens.ink,
                      ...HEADING_FONT_STYLE,
                    }}
                  >
                    {labels[sectionKey]}
                  </h2>
                  {anchorText && (
                    <div
                      className="mt-1 font-mono text-[9.5px] tabular-nums"
                      style={{ color: `${accent}99` }}
                    >
                      {anchorText}
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <SectionBody sectionKey={sectionKey} ctx={ctx} />
                </div>
              </section>
            );
          })}
          <CustomSectionsList ctx={ctx} layoutMode="editorial" />
        </div>
      </A4PageCanvas>
    );
  }

  // ================= 旗舰 2：现代 Deedy（deedy-modern） =================
  if (manifest.layoutVariant === 'deedy-modern') {
    const { lightPart, boldPart } = splitNameForDeedy(displayFullName);
    const leftSections = orderedActiveSections.filter(
      (k) => k === 'education' || k === 'skills' || k === 'certifications'
    );
    const rightSections = orderedActiveSections.filter(
      (k) => k === 'summary' || k === 'experience' || k === 'projects'
    );

    return (
      <A4PageCanvas
        manifest={manifest}
        docId={doc.id}
        layout={doc.layout}
        accentColor={accent}
        contentKey={contentKey}
        sheetRef={sheetRef}
        onPhysicalMetricsChange={onPhysicalMetricsChange}
        {...a4CanvasExtraProps}
        style={{ padding: PAGE_PADDING_VAR, lineHeight: LINE_HEIGHT_VAR, ...r2FontStyleVars }}
      >
        <header
          {...headerClickProps}
          className={`border-b pb-2.5 ${headerClickProps.className || ''}`.trim()}
          style={{ borderColor: `${accent}35` }}
        >
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <h1
                className="tracking-tight"
                style={{
                  fontSize: 'calc(var(--rs-fs-name) * 1.16)',
                  lineHeight: 1.15,
                  ...HEADING_FONT_STYLE,
                }}
              >
                {lightPart ? (
                  <span className="font-light text-slate-500">{lightPart}</span>
                ) : null}
                <span className="font-bold" style={{ color: paletteTokens.ink }}>
                  {boldPart}
                </span>
              </h1>
              {displayHeadline && (
                <p
                  className="mt-0.5 font-medium tracking-wide"
                  style={{ fontSize: 'var(--rs-fs-meta)', color: accent }}
                >
                  {displayHeadline}
                </p>
              )}
              {contactItems.length > 0 && (
                <div
                  className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-slate-600 tabular-nums"
                  style={{ fontSize: 'calc(var(--rs-fs-meta) - 0.6px)' }}
                >
                  {contactItems.map((item, idx) => (
                    <span key={idx} className="whitespace-nowrap">
                      {item}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {showAvatarNow ? (
              <ResumeAvatar ctx={ctx} alt={displayFullName} sizePx={62} />
            ) : null}
          </div>
        </header>

        <div className="mt-3 grid grid-cols-[32%_1fr] items-start gap-5">
          <aside
            data-resume-flow-column="sidebar"
            className="flex flex-col border-r pr-4"
            style={{
              gap: 'var(--rs-gap-sec)',
              borderColor: `${accent}1E`,
            }}
          >
            {leftSections.map((sectionKey) => {
              const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));
              return (
                <section
                  key={sectionKey}
                  data-resume-section={sectionKey}
                  {...secClick}
                  className={secClick.className}
                >
                  <SectionHeading title={labels[sectionKey]} ctx={ctx} />
                  <SectionBody sectionKey={sectionKey} ctx={ctx} compact />
                </section>
              );
            })}
          </aside>

          <div
            data-resume-flow-column="main"
            className="min-w-0 flex flex-col"
            style={{ gap: 'var(--rs-gap-sec)' }}
          >
            {rightSections.map((sectionKey) => {
              const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));
              return (
                <section
                  key={sectionKey}
                  data-resume-section={sectionKey}
                  {...secClick}
                  className={secClick.className}
                >
                  <SectionHeading title={labels[sectionKey]} ctx={ctx} />
                  <SectionBody sectionKey={sectionKey} ctx={ctx} />
                </section>
              );
            })}
            <CustomSectionsList ctx={ctx} />
          </div>
        </div>
      </A4PageCanvas>
    );
  }

  // ================= 旗舰 3：瑞士画廊（atelier-swiss） =================
  if (manifest.layoutVariant === 'atelier-swiss') {
    const hasSummarySection =
      orderedActiveSections.includes('summary') && Boolean(cleanText(doc.basics.summary || '').trim());
    const tagline =
      effectiveLocale === 'en-US'
        ? cleanText(en?.basics?.summary || doc.basics.summary || '')
        : cleanText(doc.basics.summary || '');
    const conciseTagline =
      !hasSummarySection && tagline
        ? tagline.length > 88
          ? `${tagline.slice(0, 88)}…`
          : tagline
        : '';

    return (
      <A4PageCanvas
        manifest={manifest}
        docId={doc.id}
        layout={doc.layout}
        accentColor={accent}
        contentKey={contentKey}
        sheetRef={sheetRef}
        onPhysicalMetricsChange={onPhysicalMetricsChange}
        {...a4CanvasExtraProps}
        style={{ padding: PAGE_PADDING_VAR, lineHeight: LINE_HEIGHT_VAR, ...r2FontStyleVars }}
      >
        <header
          {...headerClickProps}
          className={`grid grid-cols-12 items-start gap-4 border-t-[2.5px] border-b border-slate-300 py-3.5 ${headerClickProps.className || ''}`.trim()}
          style={{ borderTopColor: accent }}
        >
          <div className="col-span-8 min-w-0 pr-2">
            <h1
              className="font-bold tracking-tight"
              style={{
                fontSize: 'calc(var(--rs-fs-name) * 1.18)',
                lineHeight: 1.12,
                color: paletteTokens.ink,
                ...HEADING_FONT_STYLE,
              }}
            >
              {displayFullName}
            </h1>
            {displayHeadline && (
              <p
                className="mt-1 font-semibold tracking-wide"
                style={{ fontSize: 'var(--rs-fs-headline)', color: accent }}
              >
                {displayHeadline}
              </p>
            )}
            {conciseTagline && (
              <p
                data-atelier-header-tagline="true"
                className="mt-2 border-l-2 pl-2.5 text-slate-600"
                style={{ fontSize: 'var(--rs-fs-meta)', borderColor: `${accent}45` }}
              >
                {conciseTagline}
              </p>
            )}
          </div>

          <div className="col-span-4 flex items-start justify-end gap-3 border-l border-slate-200 pl-3">
            <div
              className="min-w-0 flex-1 space-y-0.5 text-right font-mono text-slate-600 tabular-nums"
              style={{ fontSize: 'calc(var(--rs-fs-meta) - 0.5px)' }}
            >
              {contactItems.map((item, idx) => (
                <div key={idx} className="break-all">
                  {item}
                </div>
              ))}
            </div>
            {showAvatarNow ? (
              <ResumeAvatar ctx={ctx} alt={displayFullName} sizePx={56} />
            ) : null}
          </div>
        </header>

        <div
          data-resume-flow-column="main"
          className="mt-4 flex flex-col"
          style={{ gap: 'calc(var(--rs-gap-sec) + 1px)' }}
        >
          {orderedActiveSections.map((sectionKey, index) => {
            const numLabel = String(index + 1).padStart(2, '0');
            const isShortRow =
              sectionKey === 'summary' ||
              sectionKey === 'certifications' ||
              (sectionKey === 'education' && doc.education.length <= 2) ||
              (sectionKey === 'skills' && doc.skills.length <= 3);
            const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));
            return (
              <section
                key={sectionKey}
                data-resume-section={sectionKey}
                data-resume-section-row="true"
                data-resume-item={isShortRow ? 'avoid' : undefined}
                {...secClick}
                className={`grid grid-cols-12 items-start gap-4 border-t border-slate-200 pt-3 first:border-t-0 first:pt-0 ${
                  isShortRow ? 'resume-print-block break-inside-avoid ' : ''
                }${secClick.className || ''}`.trim()}
              >
                <div className="col-span-3 flex items-baseline gap-2 pr-1">
                  <span
                    className="font-mono font-bold leading-none tabular-nums select-none"
                    style={{
                      fontSize: 'calc(var(--rs-fs-sec) * 1.65)',
                      color: `${accent}26`,
                    }}
                    aria-hidden="true"
                  >
                    {numLabel}
                  </span>
                  <h2
                    data-resume-section-title="true"
                    className="font-bold tracking-tight"
                    style={{
                      fontSize: 'var(--rs-fs-sec)',
                      color: paletteTokens.ink,
                      ...HEADING_FONT_STYLE,
                    }}
                  >
                    {labels[sectionKey]}
                  </h2>
                </div>
                <div className="col-span-9 min-w-0">
                  <SectionBody sectionKey={sectionKey} ctx={ctx} />
                </div>
              </section>
            );
          })}
          <CustomSectionsList
            ctx={ctx}
            layoutMode="atelier"
            startNumber={orderedActiveSections.length + 1}
          />
        </div>
      </A4PageCanvas>
    );
  }

  // ================= 旗舰 4：典藏象牙（executive-ivory） =================
  if (manifest.layoutVariant === 'executive-ivory') {
    const kpiAnchors = extractExecutiveKpis(doc, effectiveLocale);

    return (
      <A4PageCanvas
        manifest={manifest}
        docId={doc.id}
        layout={doc.layout}
        accentColor={accent}
        contentKey={contentKey}
        sheetRef={sheetRef}
        onPhysicalMetricsChange={onPhysicalMetricsChange}
        {...a4CanvasExtraProps}
        style={{ padding: '0', lineHeight: LINE_HEIGHT_VAR, ...r2FontStyleVars }}
      >
        <header
          {...headerClickProps}
          className={`px-9 pt-6 pb-4 ${headerClickProps.className || ''}`.trim()}
          style={{
            backgroundColor: '#FBF8F3',
            backgroundImage: `linear-gradient(180deg, ${paletteTokens.softBg} 0%, #FBF8F3 100%)`,
            borderBottom: `3px double ${accent}`,
          }}
        >
          <div className="flex items-center justify-between gap-4">
            {showAvatarNow ? <div className="w-[66px] shrink-0" aria-hidden="true" /> : null}
            <div className="min-w-0 flex-1 text-center">
              <h1
                className="font-bold tracking-[0.08em]"
                style={{
                  fontSize: 'calc(var(--rs-fs-name) * 1.18)',
                  lineHeight: 1.18,
                  color: paletteTokens.ink,
                  ...HEADING_FONT_STYLE,
                }}
              >
                {displayFullName}
              </h1>
              {displayHeadline && (
                <p
                  className="mt-1 font-semibold tracking-[0.04em]"
                  style={{ fontSize: 'var(--rs-fs-headline)', color: accent }}
                >
                  {displayHeadline}
                </p>
              )}
              {contactItems.length > 0 && (
                <div
                  className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-0.5 text-slate-600 tabular-nums"
                  style={{ fontSize: 'var(--rs-fs-meta)' }}
                >
                  {contactItems.map((item, idx) => (
                    <span key={idx} className="whitespace-nowrap">
                      {item}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {showAvatarNow ? (
              <ResumeAvatar ctx={ctx} alt={displayFullName} sizePx={66} />
            ) : null}
          </div>
        </header>

        <div style={{ padding: PAGE_PADDING_VAR }}>
          {kpiAnchors.length > 0 ? (
            <div
              data-resume-item="avoid"
              data-executive-kpi-bar="true"
              className="resume-print-block mb-3.5 grid break-inside-avoid rounded border px-3 py-2.5"
              style={{
                gridTemplateColumns: `repeat(${kpiAnchors.length}, minmax(0, 1fr))`,
                borderColor: `${accent}2E`,
                backgroundColor: '#FDFBF7',
              }}
            >
              {kpiAnchors.map((kpi, idx) => (
                <div
                  key={`${kpi.value}-${idx}`}
                  className="px-3 text-center"
                  style={
                    idx > 0
                      ? { borderLeft: `1px solid ${accent}26` }
                      : undefined
                  }
                >
                  <div
                    className="font-bold tabular-nums"
                    style={{
                      fontSize: 'calc(var(--rs-fs-sec) * 1.25)',
                      color: accent,
                      ...HEADING_FONT_STYLE,
                    }}
                  >
                    {kpi.value}
                  </div>
                  <div
                    className="mt-0.5 text-slate-600"
                    style={{ fontSize: 'calc(var(--rs-fs-meta) - 0.8px)' }}
                  >
                    {kpi.label}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          <div
            data-resume-flow-column="main"
            className="flex flex-col"
            style={{ gap: 'var(--rs-gap-sec)' }}
          >
            {orderedActiveSections.map((sectionKey) => {
              const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));
              return (
                <section
                  key={sectionKey}
                  data-resume-section={sectionKey}
                  {...secClick}
                  className={secClick.className}
                >
                  <SectionHeading title={labels[sectionKey]} ctx={ctx} />
                  <SectionBody sectionKey={sectionKey} ctx={ctx} />
                </section>
              );
            })}
            <CustomSectionsList ctx={ctx} />
          </div>
        </div>
      </A4PageCanvas>
    );
  }

  // ================= 旗舰 5：深空微光（kinetic-tech） =================
  if (manifest.layoutVariant === 'kinetic-tech') {
    const linkPills = privacyMask
      ? []
      : [cleanText(doc.basics.github || ''), cleanText(doc.basics.website || '')].filter(Boolean);
    const primaryContacts = [
      privacyMask ? maskPrivatePhone(doc.basics.phone) : cleanText(doc.basics.phone),
      privacyMask ? maskPrivateEmail(doc.basics.email) : cleanText(doc.basics.email),
      displayLocation,
      displayYoe,
    ].filter(Boolean);

    return (
      <A4PageCanvas
        manifest={manifest}
        docId={doc.id}
        layout={doc.layout}
        accentColor={accent}
        contentKey={contentKey}
        sheetRef={sheetRef}
        onPhysicalMetricsChange={onPhysicalMetricsChange}
        {...a4CanvasExtraProps}
        style={{ padding: '0', lineHeight: LINE_HEIGHT_VAR, ...r2FontStyleVars }}
      >
        <header
          {...headerClickProps}
          className={`px-8 py-5 ${headerClickProps.className || ''}`.trim()}
          style={{
            backgroundColor: paletteTokens.ink,
            backgroundImage: `linear-gradient(125deg, #090F1D 0%, ${paletteTokens.ink} 68%, ${accent} 145%)`,
            borderBottom: `3px solid ${accent}`,
            color: '#FFFFFF',
          }}
        >
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1
                  className="font-bold tracking-tight text-white"
                  style={{
                    fontSize: 'calc(var(--rs-fs-name) * 1.12)',
                    lineHeight: 1.18,
                    ...HEADING_FONT_STYLE,
                  }}
                >
                  {displayFullName}
                </h1>
                {displayHeadline && (
                  <span
                    className="font-medium text-white/85"
                    style={{ fontSize: 'var(--rs-fs-headline)' }}
                  >
                    {displayHeadline}
                  </span>
                )}
              </div>

              {primaryContacts.length > 0 && (
                <div
                  className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-white/80 tabular-nums"
                  style={{ fontSize: 'var(--rs-fs-meta)' }}
                >
                  {primaryContacts.map((item, idx) => (
                    <span key={idx} className="whitespace-nowrap">
                      {item}
                    </span>
                  ))}
                </div>
              )}

              {linkPills.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {linkPills.map((link, idx) => (
                    <span
                      key={idx}
                      className="rounded-full border border-white/25 bg-white/10 px-2.5 py-0.5 font-mono text-[10px] text-white/95"
                    >
                      {link}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {showAvatarNow ? (
              <ResumeAvatar ctx={ctx} alt={displayFullName} sizePx={68} inverted />
            ) : null}
          </div>
        </header>

        <div style={{ padding: PAGE_PADDING_VAR }}>
          <div
            data-resume-flow-column="main"
            className="flex flex-col border-l-[1.5px] pl-3.5"
            style={{
              gap: 'var(--rs-gap-sec)',
              borderColor: `${accent}30`,
            }}
          >
            {orderedActiveSections.map((sectionKey) => {
              const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));
              return (
                <section
                  key={sectionKey}
                  data-resume-section={sectionKey}
                  {...secClick}
                  className={secClick.className}
                >
                  <SectionHeading title={labels[sectionKey]} ctx={ctx} />
                  <SectionBody
                    sectionKey={sectionKey}
                    ctx={ctx}
                    matrixSkills={sectionKey === 'skills'}
                  />
                </section>
              );
            })}
            <CustomSectionsList ctx={ctx} />
          </div>
        </div>
      </A4PageCanvas>
    );
  }

  // ================= 侧栏壳（biz-card / sidebar-ink） =================
  if (manifest.shell === 'sidebar') {
    const isInkSidebar = manifest.sidebarBgMode === 'accent';
    const sidebarWidth = `${manifest.sidebarWidthMm || 58}mm`;
    const sidebarSections = orderedActiveSections.filter(
      (k) => k === 'skills' || k === 'education' || k === 'certifications'
    );
    const mainSections = orderedActiveSections.filter(
      (k) => k === 'experience' || k === 'projects' || (isInkSidebar && k === 'summary')
    );

    return (
      <A4PageCanvas
        manifest={manifest}
        docId={doc.id}
        layout={doc.layout}
        accentColor={accent}
        contentKey={contentKey}
        sheetRef={sheetRef}
        onPhysicalMetricsChange={onPhysicalMetricsChange}
        {...a4CanvasExtraProps}
        className="grid"
        style={{
          gridTemplateColumns: `${sidebarWidth} 1fr`,
          lineHeight: LINE_HEIGHT_VAR,
          ...r2FontStyleVars,
        }}
      >
        <aside
          data-resume-flow-column="sidebar"
          className={
            isInkSidebar
              ? 'flex flex-col px-6'
              : 'flex flex-col border-r border-slate-200 bg-slate-50/90 px-5'
          }
          style={
            isInkSidebar
              ? {
                  backgroundColor: accent,
                  color: palette.textOnAccent,
                  gap: 'var(--rs-gap-sec)',
                  paddingTop: 'var(--rs-pad-y)',
                  paddingBottom: 'var(--rs-pad-y)',
                }
              : {
                  gap: 'var(--rs-gap-sec)',
                  paddingTop: 'var(--rs-pad-y)',
                  paddingBottom: 'var(--rs-pad-y)',
                }
          }
        >
          <header
            {...headerClickProps}
            className={`${isInkSidebar ? 'border-b pb-4' : 'border-b-2 pb-3.5'} ${headerClickProps.className || ''}`.trim()}
            style={{ borderColor: isInkSidebar ? palette.dividerOnAccent : accent }}
          >
            {showAvatarNow ? (
              <div className="mb-3">
                <ResumeAvatar
                  ctx={ctx}
                  alt={displayFullName}
                  sizePx={64}
                  inverted={isInkSidebar}
                />
              </div>
            ) : null}
            <h1
              className={isInkSidebar ? 'font-bold tracking-tight' : 'font-bold tracking-tight text-slate-950'}
              style={{
                fontSize: 'var(--rs-fs-name)',
                lineHeight: 1.2,
                color: isInkSidebar ? palette.textOnAccent : undefined,
                ...HEADING_FONT_STYLE,
              }}
            >
              {displayFullName}
            </h1>
            {displayHeadline && (
              <p
                className={isInkSidebar ? 'mt-1.5 font-medium' : 'mt-1 font-semibold'}
                style={{
                  fontSize: 'var(--rs-fs-meta)',
                  color: isInkSidebar ? palette.subtleOnAccent : accent,
                }}
              >
                {displayHeadline}
              </p>
            )}
            <div
              className={isInkSidebar ? 'mt-3 space-y-1 tabular-nums' : 'mt-2.5 space-y-1 text-slate-600 tabular-nums'}
              style={{
                fontSize: 'var(--rs-fs-meta)',
                color: isInkSidebar ? palette.subtleOnAccent : undefined,
              }}
            >
              {contactItems.map((item, idx) => (
                <div key={idx} className="break-all">
                  {item}
                </div>
              ))}
            </div>
          </header>

          {sidebarSections.map((sectionKey) => {
            const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));
            return (
              <section
                key={sectionKey}
                data-resume-section={sectionKey}
                {...secClick}
                className={`${isInkSidebar ? 'space-y-2' : ''} ${secClick.className || ''}`.trim() || undefined}
              >
                <SectionHeading title={labels[sectionKey]} ctx={ctx} inverted={isInkSidebar} />
                <SectionBody
                  sectionKey={sectionKey}
                  ctx={ctx}
                  compact={!isInkSidebar}
                  inverted={isInkSidebar}
                />
              </section>
            );
          })}
        </aside>

        <div
          data-resume-flow-column="main"
          className="flex flex-col px-6"
          style={{
            gap: 'var(--rs-gap-sec)',
            paddingTop: 'var(--rs-pad-y)',
            paddingBottom: 'var(--rs-pad-y)',
          }}
        >
          {!isInkSidebar && hasSectionData('summary') && doc.basics.summary ? (
            <section
              data-resume-section="summary"
              {...getCanvasClickProps(ctx, 'basics')}
              className={`rounded-lg border p-3.5 ${onSelectCanvasBlock ? 'canvas-interactive-block' : ''}`.trim()}
              style={{ borderColor: `${accent}25`, backgroundColor: `${accent}08` }}
            >
              <div
                data-resume-section-title="true"
                className="mb-1 text-[11px] font-bold tracking-wide uppercase"
                style={{ color: accent, ...HEADING_FONT_STYLE }}
              >
                {labels.summary}
              </div>
              <div data-resume-item="avoid" className="resume-print-block break-inside-avoid">
                <LocalizedParagraph
                  zh={doc.basics.summary}
                  enText={en?.basics?.summary}
                  ctx={ctx}
                />
              </div>
            </section>
          ) : null}

          {mainSections.map((sectionKey) => {
            const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));
            return (
              <section
                key={sectionKey}
                data-resume-section={sectionKey}
                {...secClick}
                className={secClick.className}
              >
                <SectionHeading title={labels[sectionKey]} ctx={ctx} />
                <SectionBody sectionKey={sectionKey} ctx={ctx} />
              </section>
            );
          })}
          <CustomSectionsList ctx={ctx} />
        </div>
      </A4PageCanvas>
    );
  }

  // ================= 单栏 / 通栏 Banner / 商业分栏壳 =================
  const isCenteredHeader =
    manifest.headerStyle === 'centered' || manifest.headerStyle === 'mbb-centered';
  const isRibbonHeader = manifest.headerStyle === 'ribbon';
  const isGlobalBanner = manifest.headerStyle === 'global-banner';
  const isCampusBar = manifest.headerStyle === 'campus-bar';
  const isAiHeader = manifest.headerStyle === 'ai-accent';
  const isMbbHeader = manifest.headerStyle === 'mbb-centered';
  const isBannerShell = manifest.shell === 'banner';

  return (
    <A4PageCanvas
      manifest={manifest}
      docId={doc.id}
      layout={doc.layout}
      accentColor={accent}
      contentKey={contentKey}
      sheetRef={sheetRef}
      onPhysicalMetricsChange={onPhysicalMetricsChange}
      {...a4CanvasExtraProps}
      style={{
        padding: isBannerShell ? '0' : PAGE_PADDING_VAR,
        lineHeight: LINE_HEIGHT_VAR,
        ...r2FontStyleVars,
      }}
    >
      {isCampusBar ? <div className="h-2 w-full" style={{ backgroundColor: accent }} /> : null}

      <header
        {...headerClickProps}
        className={`${
          isRibbonHeader
            ? 'px-8 py-5'
            : isGlobalBanner
              ? 'border-t-4 border-b border-slate-200 bg-slate-50 px-8 py-5'
              : isCampusBar
                ? 'border-b border-slate-200 px-8 py-4'
                : isAiHeader
                  ? 'border-l-4 pl-3.5 pb-3 border-b border-slate-200'
                  : isMbbHeader
                    ? 'pb-2.5 text-center border-b-2 border-slate-950'
                    : `pb-3 ${isCenteredHeader ? 'text-center border-b-2' : 'border-b-[2px]'}`
        } ${headerClickProps.className || ''}`.trim()}
        style={
          isRibbonHeader
            ? { backgroundColor: accent, color: palette.textOnAccent }
            : isGlobalBanner
              ? { borderTopColor: accent }
              : isAiHeader
                ? { borderLeftColor: accent }
                : isCampusBar || isMbbHeader
                  ? undefined
                  : { borderColor: accent }
        }
      >
        <div
          className={`flex items-center gap-x-4 gap-y-1 ${
            isCenteredHeader ? 'justify-center' : 'justify-between'
          }`}
        >
          <div className="min-w-0 flex-1">
            <div
              className={`flex flex-wrap items-baseline gap-x-3 gap-y-1 ${
                isCenteredHeader ? 'justify-center' : 'justify-between'
              }`}
            >
              <div className={isCenteredHeader ? 'w-full' : ''}>
                <h1
                  className={`font-bold tracking-tight ${isRibbonHeader ? '' : 'text-slate-950'}`}
                  style={{
                    fontSize: 'var(--rs-fs-name)',
                    lineHeight: 1.2,
                    color: isRibbonHeader ? palette.textOnAccent : undefined,
                    ...HEADING_FONT_STYLE,
                  }}
                >
                  {displayFullName}
                </h1>
                {displayHeadline && (
                  <p
                    className="mt-1 font-semibold"
                    style={{
                      color: isRibbonHeader ? palette.subtleOnAccent : accent,
                      fontSize: 'var(--rs-fs-headline)',
                    }}
                  >
                    {displayHeadline}
                  </p>
                )}
              </div>

              {!isCenteredHeader && contactItems.length > 0 && (
                <div
                  className={cx(
                    'flex max-w-[64%] flex-col items-end gap-y-0.5 text-end tabular-nums'
                  )}
                  style={{
                    fontSize: 'var(--rs-fs-meta)',
                    color: isRibbonHeader ? palette.subtleOnAccent : 'var(--sheet-muted)',
                  }}
                >
                  {primaryContactItems.length > 0 ? (
                    <div className="flex flex-wrap justify-end gap-x-3 gap-y-0.5">
                      {primaryContactItems.map((item, idx) => (
                        <span key={idx} className="whitespace-nowrap">
                          {item}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {linkContactItems.length > 0 ? (
                    <div className="flex flex-wrap justify-end gap-x-3 gap-y-0.5">
                      {linkContactItems.map((item, idx) => (
                        <span key={idx} className="whitespace-nowrap">
                          {item}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              )}
            </div>

            {isCenteredHeader && contactItems.length > 0 && (
              <div
                className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-0.5 text-slate-600 tabular-nums"
                style={{ fontSize: 'var(--rs-fs-meta)' }}
              >
                {contactItems.map((item, idx) => (
                  <span key={idx} className="whitespace-nowrap">
                    {item}
                  </span>
                ))}
              </div>
            )}
          </div>

          {showAvatarNow ? (
            <ResumeAvatar
              ctx={ctx}
              alt={displayFullName}
              sizePx={64}
              inverted={isRibbonHeader}
            />
          ) : null}
        </div>
      </header>

      <div style={isBannerShell ? { padding: PAGE_PADDING_VAR } : undefined}>
        {manifest.tokens.showSkillRibbon && doc.skills.length > 0 ? (
          <div
            data-resume-item="avoid"
            className="mb-3 flex flex-wrap items-center gap-1.5 rounded-lg border px-3 py-2"
            style={{ borderColor: `${accent}25`, backgroundColor: `${accent}06` }}
          >
            {Array.from(
              new Set(
                doc.skills.flatMap((g) => {
                  const enSk = en?.skills?.[g.id];
                  const raw = effectiveLocale === 'en-US' && enSk?.items?.length ? enSk.items : g.items;
                  return raw.map((s) => cleanText(s).trim()).filter(Boolean);
                })
              )
            )
              .slice(0, 12)
              .map((skill) => (
                <span
                  key={skill}
                  className="rounded-md bg-white px-2 py-0.5 font-mono text-[10.5px] font-medium shadow-2xs ring-1 ring-slate-200"
                  style={{ color: accent }}
                >
                  {skill}
                </span>
              ))}
          </div>
        ) : null}

        {manifest.tokens.showCampusEducationHighlight && doc.education[0] ? (
          <div
            data-resume-item="avoid"
            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2"
            style={{ borderColor: `${accent}30`, backgroundColor: `${accent}0a` }}
          >
            <span className="font-semibold text-slate-900" style={{ fontSize: 'var(--rs-fs-meta)' }}>
              {pickInlineText(
                doc.education[0].school,
                en?.education?.[doc.education[0].id]?.school,
                effectiveLocale
              )}
              {' · '}
              {pickInlineText(
                doc.education[0].degree,
                en?.education?.[doc.education[0].id]?.degree,
                effectiveLocale
              )}
              {doc.education[0].major
                ? ` · ${pickInlineText(
                    doc.education[0].major,
                    en?.education?.[doc.education[0].id]?.major,
                    effectiveLocale
                  )}`
                : ''}
            </span>
            {doc.education[0].gpa ? (
              <span
                className="rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold"
                style={{ backgroundColor: accent, color: palette.textOnAccent }}
              >
                GPA{' '}
                {pickInlineText(
                  doc.education[0].gpa,
                  en?.education?.[doc.education[0].id]?.gpa,
                  effectiveLocale
                )}
              </span>
            ) : null}
          </div>
        ) : null}

        {manifest.layoutVariant === 'swiss-grid' ? (
          <div
            data-resume-flow-column="main"
            className="mt-3.5 flex flex-col"
            style={{ gap: 'var(--rs-gap-sec)' }}
          >
            {orderedActiveSections.map((sectionKey) => {
              const isShortSwissRow =
                sectionKey === 'summary' ||
                sectionKey === 'certifications' ||
                (sectionKey === 'education' && doc.education.length <= 2) ||
                (sectionKey === 'skills' && doc.skills.length <= 3);
              const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));

              return (
                <section
                  key={sectionKey}
                  data-resume-section={sectionKey}
                  data-resume-section-row="true"
                  data-resume-item={isShortSwissRow ? 'avoid' : undefined}
                  {...secClick}
                  className={`grid grid-cols-[36mm_1fr] items-start gap-4 border-t border-slate-200 pt-2.5 first:border-t-0 first:pt-0${
                    isShortSwissRow ? ' resume-print-block break-inside-avoid' : ''
                  } ${secClick.className || ''}`.trim()}
                >
                  <h2
                    className="font-bold tracking-tight"
                    style={{ color: accent, fontSize: 'var(--rs-fs-sec)', ...HEADING_FONT_STYLE }}
                  >
                    {labels[sectionKey]}
                  </h2>
                  <div className="min-w-0">
                    <SectionBody sectionKey={sectionKey} ctx={ctx} />
                  </div>
                </section>
              );
            })}
            <CustomSectionsList ctx={ctx} swissMode />
          </div>
        ) : manifest.shell === 'split' ? (
          <div
            className="mt-3.5 grid items-start gap-5"
            style={{ gridTemplateColumns: `1fr ${manifest.sidebarWidthMm || 58}mm` }}
          >
            <div
              data-resume-flow-column="main"
              className="min-w-0 flex flex-col"
              style={{ gap: 'var(--rs-gap-sec)' }}
            >
              {orderedActiveSections
                .filter((k) => k === 'summary' || k === 'experience' || k === 'projects')
                .map((sectionKey) => {
                  const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));
                  return (
                    <section
                      key={sectionKey}
                      data-resume-section={sectionKey}
                      {...secClick}
                      className={secClick.className}
                    >
                      <SectionHeading title={labels[sectionKey]} ctx={ctx} />
                      <SectionBody sectionKey={sectionKey} ctx={ctx} />
                    </section>
                  );
                })}
              <CustomSectionsList ctx={ctx} />
            </div>
            <aside
              data-resume-flow-column="sidebar"
              className="flex flex-col rounded-md border border-slate-200 bg-slate-50/70 p-3"
              style={{ gap: 'var(--rs-gap-sec)' }}
            >
              {orderedActiveSections
                .filter((k) => k === 'skills' || k === 'education' || k === 'certifications')
                .map((sectionKey) => {
                  if (!hasSectionData(sectionKey)) return null;
                  const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));
                  return (
                    <section
                      key={sectionKey}
                      data-resume-section={sectionKey}
                      {...secClick}
                      className={secClick.className}
                    >
                      <SectionHeading title={labels[sectionKey]} ctx={ctx} />
                      <SectionBody sectionKey={sectionKey} ctx={ctx} compact />
                    </section>
                  );
                })}
            </aside>
          </div>
        ) : (
          <div
            data-resume-flow-column="main"
            className="mt-3.5 flex flex-col"
            style={{ gap: 'var(--rs-gap-sec)' }}
          >
            {orderedActiveSections.map((sectionKey) => {
              const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));
              return (
                <section
                  key={sectionKey}
                  data-resume-section={sectionKey}
                  {...secClick}
                  className={`${manifest.tokens.timelineRail ? 'border-l-2 pl-3' : ''} ${secClick.className || ''}`.trim() || undefined}
                  style={manifest.tokens.timelineRail ? { borderColor: `${accent}35` } : undefined}
                >
                  <SectionHeading title={labels[sectionKey]} ctx={ctx} />
                  <SectionBody sectionKey={sectionKey} ctx={ctx} />
                </section>
              );
            })}
            <CustomSectionsList ctx={ctx} />
          </div>
        )}
      </div>
    </A4PageCanvas>
  );
};
