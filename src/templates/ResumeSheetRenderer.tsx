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
  sanitizeResumeForVisibility,
  type ExtensionBlock,
} from '../core/resumeSchema';
import {
  createResumePrivacyRedactor,
  createResumePrivacyRedactorWithOptions,
  maskEmployerName,
} from '../core/importExport';
import { resolvePolicySync } from '../methodology/policy';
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
  estimateStaticExpandLevel,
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
  convergeRef?: React.MutableRefObject<(() => PhysicalPageMetrics | null) | null>;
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
  /** 开启办公黑白激光省墨打印模式（在画布根节点写入 data-print-ink-safe="true"）；默认 false 保留电子投递原彩。 */
  inkSafePrint?: boolean;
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

const SECTION_ENGLISH_SUBTITLES: Record<ResumeSectionKey, string> = {
  summary: 'SUMMARY',
  experience: 'EXPERIENCE',
  projects: 'PROJECTS',
  skills: 'SKILLS',
  education: 'EDUCATION',
  certifications: 'CERTIFICATIONS',
};

const ACADEMIC_PUBLICATION_TITLE_RE = /论文|发表|专利|出版|著作|Publication|Paper|Patent/i;

function isPureLatinText(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 0 && !/[\u4e00-\u9fff\u3400-\u4dbf]/.test(trimmed);
}

function formatShortUrl(raw: string): string {
  return cleanText(raw)
    .trim()
    .replace(/^https?:\/\/(?:www\.)?/i, '')
    .replace(/\/+$/, '');
}

function formatDegreeDisplay(raw: string): string {
  return cleanText(raw)
    .trim()
    .replace(/\s*·\s*/g, ' / ');
}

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

/**
 * Delegates directly to importExport's unified privacy redactor so university negative lookaheads
 * (e.g. 上海交通大学), multi-word Latin word boundaries, NFKC full-width normalization, and
 * locale-aware placeholders ([Redacted] / [已脱敏]) stay 100% consistent across preview & exports.
 */
function buildSheetPrivacyRedactor(doc: ResumeDocument): (raw: string) => string {
  return createResumePrivacyRedactor(doc);
}

/**
 * Contact/identity/email/link-only redactor for structured skills and techStack tokens so
 * short employer names (e.g. "Go") never corrupt technical stack tags like "Go1.22".
 */
function buildSheetContactPrivacyRedactor(doc: ResumeDocument): (raw: string) => string {
  const baseContactRedactor = createResumePrivacyRedactorWithOptions([doc], {
    includeEmployers: false,
    includeLocations: false,
  });
  const replacement = doc.locale === 'en-US' ? '[Redacted]' : '[已脱敏]';
  const genericUrlRegex = /\b(?:https?:\/\/|www\.)[^\s,;，；)]+/gi;
  const genericCnPhoneRegex =
    /(?<!\d)(?:(?:\+|00)\s*86[\s\-().–—]*)?0?1[3-9]\d[\s\-().–—]*\d{4}[\s\-().–—]*\d{4}(?!\d)/g;

  return (raw: string): string => {
    if (!raw) return raw;
    return baseContactRedactor(raw)
      .replace(genericUrlRegex, replacement)
      .replace(genericCnPhoneRegex, replacement);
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

const METRIC_HIGHLIGHT_SPLIT_RE =
  /(\[待补充[^\]]*\]|(?<![A-Za-z0-9_$¥￥])(?:(?<![\d%％])[+\-±])?[$¥￥]\d+(?:,\d{3})*(?:\.\d+)?(?:\s*(?:万|亿|k|K|M|B))?(?![A-Za-z0-9_])|(?<![A-Za-z0-9_])(?:(?<![\d%％])[+\-±])?\d+(?:,\d{3})*(?:\.\d+)?\s*(?:%|％|ms|s|秒|倍|x|X|万|亿|k|K|M|B|QPS|TPS|Stars)(?![A-Za-z0-9_])|(?<![A-Za-z0-9_])P9[059](?![A-Za-z0-9_]))/g;

function renderFormattedBulletText(
  rawText: string,
  highlightColor: string,
  highlightMetrics: boolean
): React.ReactNode {
  const text = cleanText(rawText);
  if (!highlightMetrics) return text;

  const parts = text.split(METRIC_HIGHLIGHT_SPLIT_RE);

  return parts.map((part, idx) => {
    if (!part) return null;
    const isMatchedToken = idx % 2 === 1;
    if (!isMatchedToken) {
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    }
    if (part.startsWith('[待补充')) {
      return (
        <span
          key={idx}
          className="resume-metric-placeholder rounded px-1 py-0.5 font-medium"
        >
          {part}
        </span>
      );
    }
    return (
      <strong key={idx} className="font-semibold tabular-nums" style={{ color: highlightColor }}>
        {part}
      </strong>
    );
  });
}

function joinStack(items: string[]): string {
  return items.map((item) => cleanText(item).trim()).filter(Boolean).join(' / ');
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

function resolveLocalizedDisplayText(
  zh: string | undefined,
  enText: string | undefined,
  locale: ResumeLocale
): string {
  const cleanZh = cleanText(zh || '').trim();
  const cleanEn = cleanText(enText || '').trim();
  if (locale === 'en-US') return cleanEn || cleanZh;
  if (locale === 'bilingual') return cleanZh || cleanEn;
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
  thumbnailMode: boolean;
  redactText: (raw: string) => string;
  redactContactText: (raw: string) => string;
  avatarUrl: string | null;
  avatarShape: AvatarShape;
  isMonochromeMbb: boolean;
  metricHighlightColor: string;
  onSelectCanvasBlock?: (target: CanvasSelectTarget) => void;
}

const HEADING_FONT_STYLE: React.CSSProperties = {
  fontFamily: 'var(--rs-font-heading, var(--rs-font-body, var(--font-resume-sans)))',
};

const PAGE_PADDING_VAR = 'var(--rs-pad-y) var(--rs-pad-x)';
const BANNER_BODY_PADDING_VAR = '11px var(--rs-pad-x) var(--rs-pad-y)';
const LINE_HEIGHT_VAR = 'var(--rs-lh)';
const SECTION_TITLE_MB_VAR = 'calc(6px + var(--rs-header-pb-extra, 0px) * 0.45)';
const INVERTED_SECTION_TITLE_MB_VAR = 'calc(var(--rs-header-pb-extra, 0px) * 0.45)';
const MBB_SECTION_TITLE_MB_VAR = 'calc(4px + var(--rs-header-pb-extra, 0px) * 0.35)';
const HEADER_BOTTOM_BREATH_VAR = 'calc(10px + var(--rs-header-pb-extra, 0px))';
const FLOW_TOP_MT12_VAR = 'calc(12px + var(--rs-header-pb-extra, 0px))';
const FLOW_TOP_MT10_VAR = 'calc(10px + var(--rs-header-pb-extra, 0px))';
const RAIL_ROW_PT_VAR = 'calc(8px + var(--rs-elastic-rail-pt-extra, 0px))';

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

/** 仅对多词纯拉丁英文名施加克制的同深色系字重反差；中文姓名一律深墨纯黑粗体，杜绝淡灰姓氏 */
function splitNameForDeedy(fullName: string): { lightPart: string; boldPart: string } {
  const trimmed = fullName.trim();
  if (!trimmed) return { lightPart: '', boldPart: 'Candidate' };
  if (!isPureLatinText(trimmed)) {
    return { lightPart: '', boldPart: trimmed };
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return { lightPart: `${parts[0]} `, boldPart: parts.slice(1).join(' ') };
  }
  return { lightPart: '', boldPart: trimmed };
}

const InlineSlashItems: React.FC<{
  items: string[];
  separatorColor?: string;
}> = ({ items, separatorColor = '#CBD5E1' }) => {
  if (items.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap items-baseline">
      {items.map((item, idx) => (
        <span key={`${item}-${idx}`} className="inline">
          {item}
          {idx < items.length - 1 ? (
            <span
              className="mx-1.5 select-none"
              style={{ color: separatorColor }}
              aria-hidden="true"
            >
              /
            </span>
          ) : null}
        </span>
      ))}
    </span>
  );
};

const LocalizedParagraph: React.FC<{
  zh: string;
  enText?: string;
  ctx: RenderContext;
}> = ({ zh, enText, ctx }) => {
  const cleanZh = ctx.redactText(cleanText(zh || '').trim());
  const cleanEn = ctx.redactText(cleanText(enText || '').trim());
  const bodySize = 'var(--rs-fs)';
  const metaSize = 'var(--rs-fs-meta)';
  const inkColor = ctx.isMonochromeMbb ? '#000000' : '#1E293B';

  if (ctx.locale === 'en-US') {
    return (
      <p className="text-left" style={{ fontSize: bodySize, color: inkColor }}>
        {renderFormattedBulletText(
          cleanEn || cleanZh,
          ctx.metricHighlightColor,
          ctx.highlightMetrics
        )}
      </p>
    );
  }
  if (ctx.locale === 'bilingual') {
    return (
      <div className="space-y-1">
        {cleanZh ? (
          <p className="text-left" style={{ fontSize: bodySize, color: inkColor }}>
            {renderFormattedBulletText(cleanZh, ctx.metricHighlightColor, ctx.highlightMetrics)}
          </p>
        ) : null}
        {cleanEn ? (
          <p
            className="text-left"
            style={{
              fontSize: cleanZh ? metaSize : bodySize,
              color: cleanZh ? '#475569' : inkColor,
            }}
          >
            {renderFormattedBulletText(cleanEn, ctx.metricHighlightColor, ctx.highlightMetrics)}
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <p className="text-left" style={{ fontSize: bodySize, color: inkColor }}>
      {renderFormattedBulletText(cleanZh, ctx.metricHighlightColor, ctx.highlightMetrics)}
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
          ctx.metricHighlightColor,
          ctx.highlightMetrics
        )}
      </>
    );
  }
  if (ctx.locale === 'bilingual' && cleanEn) {
    if (!cleanZh) {
      return (
        <>
          {renderFormattedBulletText(cleanEn, ctx.metricHighlightColor, ctx.highlightMetrics)}
        </>
      );
    }
    return (
      <span className="inline-block w-full">
        <span className="block">
          {renderFormattedBulletText(cleanZh, ctx.metricHighlightColor, ctx.highlightMetrics)}
        </span>
        <span className="mt-0.5 block" style={{ fontSize: 'var(--rs-fs-meta)', color: '#475569' }}>
          {renderFormattedBulletText(cleanEn, ctx.metricHighlightColor, ctx.highlightMetrics)}
        </span>
      </span>
    );
  }
  return (
    <>
      {renderFormattedBulletText(cleanZh, ctx.metricHighlightColor, ctx.highlightMetrics)}
    </>
  );
};

const SectionHeading: React.FC<{
  title: string;
  sectionKey?: ResumeSectionKey;
  ctx: RenderContext;
  inverted?: boolean;
}> = ({ title, sectionKey, ctx, inverted = false }) => {
  const { accent, textOnAccent, dividerOnAccent } = ctx.palette;
  const sectionFs = 'var(--rs-fs-sec)';
  const metaFs = 'var(--rs-fs-meta)';
  const latinTitle = isPureLatinText(title);
  const HeadingTag = ctx.thumbnailMode ? 'div' : 'h2';
  const headingAttr = ctx.thumbnailMode ? 'true' : undefined;

  if (inverted) {
    return (
      <HeadingTag
        data-resume-section-title="true"
        data-resume-heading={headingAttr}
        className="border-b pb-1 font-bold"
        style={{
          fontSize: metaFs,
          color: textOnAccent,
          borderColor: dividerOnAccent,
          letterSpacing: latinTitle ? '0.06em' : '0',
          marginBottom: INVERTED_SECTION_TITLE_MB_VAR,
          ...HEADING_FONT_STYLE,
        }}
      >
        {title}
      </HeadingTag>
    );
  }

  switch (ctx.manifest.sectionTitleStyle) {
    case 'scholar-ruled':
      return (
        <HeadingTag
          data-resume-section-title="true"
          data-resume-heading={headingAttr}
          className="flex items-center justify-between border-l-[3px] px-2.5 py-0.5 font-semibold"
          style={{
            borderColor: accent,
            backgroundColor: `${accent}10`,
            color: accent,
            fontSize: sectionFs,
            letterSpacing: latinTitle ? '0.04em' : '0',
            marginBottom: SECTION_TITLE_MB_VAR,
            ...HEADING_FONT_STYLE,
          }}
        >
          <span>{title}</span>
        </HeadingTag>
      );

    case 'executive-double':
      return (
        <div
          data-resume-section-title="true"
          className="flex items-center gap-3"
          style={{ marginBottom: SECTION_TITLE_MB_VAR }}
        >
          <div
            className="h-[3px] flex-1 border-t border-b"
            style={{ borderColor: `${accent}48` }}
          />
          <HeadingTag
            data-resume-heading={headingAttr}
            className={latinTitle ? 'shrink-0 font-bold uppercase' : 'shrink-0 font-bold'}
            style={{
              color: accent,
              fontSize: sectionFs,
              letterSpacing: latinTitle ? '0.08em' : '0',
              ...HEADING_FONT_STYLE,
            }}
          >
            {title}
          </HeadingTag>
          <div
            className="h-[3px] flex-1 border-t border-b"
            style={{ borderColor: `${accent}48` }}
          />
        </div>
      );

    case 'tech-modular':
      return (
        <div
          data-resume-section-title="true"
          className="flex items-center gap-2"
          style={{ marginBottom: SECTION_TITLE_MB_VAR }}
        >
          <span
            className="inline-block h-2 w-2 shrink-0 rounded-[2px]"
            style={{ backgroundColor: accent }}
          />
          <HeadingTag
            data-resume-heading={headingAttr}
            className="shrink-0 font-bold"
            style={{
              color: '#0F172A',
              fontSize: sectionFs,
              letterSpacing: '0',
              ...HEADING_FONT_STYLE,
            }}
          >
            {title}
          </HeadingTag>
          <div className="h-[1px] flex-1" style={{ backgroundColor: '#E2E8F0' }} />
        </div>
      );

    case 'geek-pill':
      return (
        <div
          data-resume-section-title="true"
          className="flex items-center gap-2"
          style={{ marginBottom: SECTION_TITLE_MB_VAR }}
        >
          <HeadingTag
            data-resume-heading={headingAttr}
            className="flex shrink-0 items-baseline gap-1 font-bold"
            style={{
              color: '#0F172A',
              fontSize: sectionFs,
              letterSpacing: latinTitle ? '0.04em' : '0',
              ...HEADING_FONT_STYLE,
            }}
          >
            <span className="font-mono font-bold" style={{ color: accent }} aria-hidden="true">
              //
            </span>
            <span>{title}</span>
          </HeadingTag>
          <div className="h-[1px] flex-1" style={{ backgroundColor: `${accent}35` }} />
        </div>
      );

    case 'timeline-dot':
      return (
        <div
          data-resume-section-title="true"
          className="flex items-center gap-2 pb-1"
          style={{ borderBottom: '0.75px solid #CBD5E1', marginBottom: SECTION_TITLE_MB_VAR }}
        >
          <span
            className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: accent }}
          />
          <HeadingTag
            data-resume-heading={headingAttr}
            className="font-bold"
            style={{
              color: accent,
              fontSize: sectionFs,
              letterSpacing: latinTitle ? '0.04em' : '0',
              ...HEADING_FONT_STYLE,
            }}
          >
            {title}
          </HeadingTag>
        </div>
      );

    case 'ai-bar':
      return (
        <div
          data-resume-section-title="true"
          className="flex items-center gap-2"
          style={{ marginBottom: SECTION_TITLE_MB_VAR }}
        >
          <span
            className="h-3 w-[2.5px] shrink-0 rounded-full"
            style={{ backgroundColor: accent }}
          />
          <HeadingTag
            data-resume-heading={headingAttr}
            className="shrink-0 font-bold"
            style={{
              color: accent,
              fontSize: sectionFs,
              letterSpacing: '0',
              ...HEADING_FONT_STYLE,
            }}
          >
            {title}
          </HeadingTag>
          <div className="h-[1px] flex-1" style={{ backgroundColor: `${accent}28` }} />
        </div>
      );

    case 'mbb-caps':
      return (
        <div
          data-resume-section-title="true"
          className="pb-0.5"
          style={{ borderBottom: '1px solid #000000', marginBottom: MBB_SECTION_TITLE_MB_VAR }}
        >
          <HeadingTag
            data-resume-heading={headingAttr}
            className={latinTitle ? 'font-bold uppercase' : 'font-bold'}
            style={{
              fontSize: sectionFs,
              color: '#000000',
              letterSpacing: latinTitle ? '0.08em' : '0',
              ...HEADING_FONT_STYLE,
            }}
          >
            {title}
          </HeadingTag>
        </div>
      );

    case 'campus-dot':
      return (
        <div
          data-resume-section-title="true"
          className="flex items-center justify-between pb-1"
          style={{ borderBottom: `0.75px solid ${accent}40`, marginBottom: SECTION_TITLE_MB_VAR }}
        >
          <HeadingTag
            data-resume-heading={headingAttr}
            className="flex items-center gap-1.5 font-bold"
            style={{
              color: accent,
              fontSize: sectionFs,
              letterSpacing: '0',
              ...HEADING_FONT_STYLE,
            }}
          >
            <span
              className="inline-block size-1.5 rounded-full"
              style={{ backgroundColor: accent }}
            />
            <span>{title}</span>
          </HeadingTag>
        </div>
      );

    case 'bilingual-bold': {
      if (ctx.manifest.layoutVariant === 'global-hybrid') {
        let primaryLabel = title;
        let englishSub = '';
        if (ctx.locale === 'bilingual' && title.includes(' · ')) {
          const [zhPart, enPart] = title.split(' · ');
          primaryLabel = zhPart.trim();
          englishSub = (enPart || '').trim().toUpperCase();
        } else if (ctx.locale === 'zh-CN' && sectionKey) {
          englishSub = SECTION_ENGLISH_SUBTITLES[sectionKey] || '';
        }
        const primaryIsLatin = isPureLatinText(primaryLabel);
        return (
          <div
            data-resume-section-title="true"
            className="flex items-baseline justify-between gap-2 pb-1"
            style={{ borderBottom: `1.25px solid ${accent}`, marginBottom: SECTION_TITLE_MB_VAR }}
          >
            <HeadingTag
              data-resume-heading={headingAttr}
              className={primaryIsLatin ? 'font-bold uppercase' : 'font-bold'}
              style={{
                color: accent,
                fontSize: sectionFs,
                letterSpacing: primaryIsLatin ? '0.06em' : '0',
                ...HEADING_FONT_STYLE,
              }}
            >
              {primaryLabel}
            </HeadingTag>
            {englishSub ? (
              <span
                data-global-bilingual-subtitle="true"
                className="shrink-0 font-mono font-semibold uppercase"
                style={{
                  fontSize: '10.5px',
                  color: '#64748B',
                  letterSpacing: '0.08em',
                }}
              >
                {englishSub}
              </span>
            ) : null}
          </div>
        );
      }

      return (
        <div
          data-resume-section-title="true"
          className="flex items-baseline justify-between pb-1"
          style={{ borderBottom: `1.5px solid ${accent}`, marginBottom: SECTION_TITLE_MB_VAR }}
        >
          <HeadingTag
            data-resume-heading={headingAttr}
            className={latinTitle ? 'font-bold uppercase' : 'font-bold'}
            style={{
              color: accent,
              fontSize: sectionFs,
              letterSpacing: latinTitle ? '0.05em' : '0',
              ...HEADING_FONT_STYLE,
            }}
          >
            {title}
          </HeadingTag>
        </div>
      );
    }

    case 'deedy-caps':
      return (
        <div
          data-resume-section-title="true"
          className="flex items-center gap-2 pb-0.5"
          style={{ borderBottom: `0.75px solid ${accent}38`, marginBottom: SECTION_TITLE_MB_VAR }}
        >
          <HeadingTag
            data-resume-heading={headingAttr}
            className={latinTitle ? 'font-bold uppercase' : 'font-bold'}
            style={{
              color: accent,
              fontSize: sectionFs,
              letterSpacing: latinTitle ? '0.1em' : '0',
              ...HEADING_FONT_STYLE,
            }}
          >
            {title}
          </HeadingTag>
        </div>
      );

    case 'ivory-ruled':
      return (
        <div
          data-resume-section-title="true"
          className="flex items-center gap-2.5"
          style={{ marginBottom: SECTION_TITLE_MB_VAR }}
        >
          <HeadingTag
            data-resume-heading={headingAttr}
            className="shrink-0 font-bold"
            style={{
              color: ctx.paletteTokens.ink,
              fontSize: sectionFs,
              letterSpacing: latinTitle ? '0.06em' : '0',
              ...HEADING_FONT_STYLE,
            }}
          >
            {title}
          </HeadingTag>
          <div
            className="h-[1px] flex-1"
            style={{ backgroundColor: `${accent}42` }}
          />
        </div>
      );

    case 'kinetic-axis':
      return (
        <div
          data-resume-section-title="true"
          className="flex items-center gap-2"
          style={{ marginBottom: SECTION_TITLE_MB_VAR }}
        >
          <span
            className="inline-block size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: accent }}
          />
          <HeadingTag
            data-resume-heading={headingAttr}
            className="shrink-0 font-bold"
            style={{
              color: ctx.paletteTokens.ink,
              fontSize: sectionFs,
              letterSpacing: '0',
              ...HEADING_FONT_STYLE,
            }}
          >
            {title}
          </HeadingTag>
          <div
            className="h-[1px] flex-1"
            style={{
              backgroundImage: `linear-gradient(to right, ${accent}48, transparent)`,
            }}
          />
        </div>
      );

    case 'underline':
    default:
      return (
        <div
          data-resume-section-title="true"
          className="pb-0.5"
          style={{ borderBottom: `0.75px solid ${accent}45`, marginBottom: SECTION_TITLE_MB_VAR }}
        >
          <HeadingTag
            data-resume-heading={headingAttr}
            className="font-bold"
            style={{
              color: accent,
              fontSize: sectionFs,
              letterSpacing: latinTitle ? '0.04em' : '0',
              ...HEADING_FONT_STYLE,
            }}
          >
            {title}
          </HeadingTag>
        </div>
      );
  }
};

const TechStackBadges: React.FC<{ stack: string[]; ctx: RenderContext }> = ({ stack, ctx }) => {
  const mode = ctx.manifest.tokens.techStackStyle;
  const displayStack = stack.map((tech) => ctx.redactContactText(tech)).filter(Boolean);
  if (displayStack.length === 0 || mode === 'hidden') return null;

  if (mode === 'inline-slash') {
    return (
      <div
        data-tech-stack-style="inline-slash"
        className="mt-0.5 font-mono"
        style={{ fontSize: '10.5px', lineHeight: 1.35, color: '#64748B' }}
      >
        <InlineSlashItems items={displayStack} separatorColor="#CBD5E1" />
      </div>
    );
  }

  return (
    <div data-tech-stack-style="compact-pills" className="mt-1 flex flex-wrap gap-1">
      {displayStack.map((tech, techIdx) => (
        <span
          key={`${tech}-${techIdx}`}
          className="inline-flex items-center rounded-[3px] px-1.5 font-mono font-medium"
          style={{
            fontSize: '10.5px',
            lineHeight: '14px',
            height: '16px',
            border: `0.5px solid ${ctx.palette.accent}2E`,
            backgroundColor: ctx.paletteTokens.softBg,
            color: '#334155',
          }}
        >
          {tech}
        </span>
      ))}
    </div>
  );
};

function resolveFontStackCategory(stack: string): 'sans' | 'serif' | 'mono' {
  const trimmed = stack.trim().toLowerCase();
  if (/(?:^|,\s*)monospace\s*$/.test(trimmed)) return 'mono';
  if (/(?:^|,\s*)sans-serif\s*$/.test(trimmed)) return 'sans';
  if (/(?:^|,\s*)serif\s*$/.test(trimmed)) return 'serif';
  return 'sans';
}

function matchesR2FontCategory(
  packCategory: (typeof R2_FONT_PACKS)[number]['category'],
  slotCategory: 'sans' | 'serif' | 'mono'
): boolean {
  if (packCategory === 'serif') return slotCategory === 'serif';
  // sans 与 latin（如 Inter）仅作用于无衬线角色，绝不覆盖衬线大标或等宽字栈
  return slotCategory === 'sans';
}

const RailSectionLabel: React.FC<{
  label: string;
  locale: ResumeLocale;
}> = ({ label, locale }) => {
  if (locale === 'bilingual') {
    const separator = label.includes(' · ') ? ' · ' : label.includes(' / ') ? ' / ' : null;
    if (separator) {
      const splitIdx = label.indexOf(separator);
      const zhPart = label.slice(0, splitIdx).trim();
      const enPart = label.slice(splitIdx + separator.length).trim();
      if (zhPart && enPart) {
        return (
          <>
            <span className="block">{zhPart}</span>
            <span
              data-bilingual-rail-sub="true"
              className="mt-0.5 block font-medium"
              style={{ fontSize: '10.5px', color: '#64748B', letterSpacing: '0.02em' }}
            >
              {enPart}
            </span>
          </>
        );
      }
    }
  }
  return <>{label}</>;
};

const BulletList: React.FC<{
  bullets: ExperienceItem['bullets'] | ProjectItem['bullets'];
  enBullets?: Record<string, string>;
  ctx: RenderContext;
  splittable?: boolean;
}> = ({ bullets, enBullets, ctx, splittable = false }) => {
  const visibleBullets = bullets.filter(
    (b) => resolveLocalizedDisplayText(b.text, enBullets?.[b.id], ctx.locale).length > 0
  );
  if (visibleBullets.length === 0) return null;
  const inkColor = ctx.isMonochromeMbb ? '#000000' : '#1E293B';

  return (
    <ul
      className="flex flex-col pl-4 list-disc marker:text-slate-400"
      style={{
        marginTop: 'calc(4px + var(--rs-elastic-bullet-mt-extra, 0px))',
        gap: 'var(--rs-gap-bullet)',
      }}
    >
      {visibleBullets.map((b, bulletIdx) => (
        <li
          key={b.id}
          data-resume-bullet={splittable ? (bulletIdx === 0 ? 'head' : 'avoid') : undefined}
          className="text-left"
          style={{ fontSize: 'var(--rs-fs)', color: inkColor }}
        >
          <LocalizedBulletContent zh={b.text} enText={enBullets?.[b.id]} ctx={ctx} />
          {ctx.doc.layout.showMethodologyBadgesInPreview &&
          b.methodologyTag &&
          b.methodologyTag !== 'RAW' ? (
            <span
              className="ml-1.5 inline-block rounded px-1 py-0 text-[10.5px] font-semibold print:hidden"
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
  const entityFs = 'calc(var(--rs-fs) * 1.05)';
  const bodyFs = 'var(--rs-fs)';
  const metaFs = 'var(--rs-fs-meta)';
  const isTimeline = ctx.manifest.layoutVariant === 'timeline-dot';
  const isMbb = ctx.isMonochromeMbb;

  return (
    <div className="flex flex-col" style={{ gap: 'var(--rs-gap-item)' }}>
      {items.map((exp, expIndex) => {
        const enExp = en?.experience?.[exp.id];
        const comp = ctx.privacyMask
          ? maskEmployerName(exp.company, expIndex, ctx.locale, enExp?.company)
          : pickInlineText(exp.company, enExp?.company, ctx.locale);
        const role = ctx.redactText(pickInlineText(exp.role, enExp?.role, ctx.locale));
        const dept = ctx.redactText(pickInlineText(exp.department || '', enExp?.department, ctx.locale));
        const loc = ctx.privacyMask
          ? ''
          : pickInlineText(exp.location || '', enExp?.location, ctx.locale);
        const stack = pickStack(exp.techStack, enExp?.techStack, ctx.locale);
        const dateLabel = `${formatDisplayDate(exp.startDate, ctx.locale)} – ${formatDisplayDate(exp.endDate, ctx.locale)}`;
        const isSplittable = exp.bullets.length >= 4;
        const clickProps = getCanvasClickProps(ctx, 'experience', exp.id);

        if (isTimeline) {
          return (
            <article
              key={exp.id}
              data-resume-item={isSplittable ? 'split' : 'avoid'}
              data-timeline-entry="true"
              {...clickProps}
              className={`grid grid-cols-[24mm_1fr] gap-x-3 ${isSplittable ? '' : 'resume-print-block break-inside-avoid'} ${clickProps.className || ''}`.trim()}
            >
              <time
                className="pt-[1px] text-right font-mono font-medium tabular-nums leading-snug"
                style={{ fontSize: metaFs, color: '#475569' }}
              >
                {dateLabel}
              </time>
              <div
                className="relative min-w-0 pl-3.5"
                style={{ borderLeft: '0.75px solid #CBD5E1' }}
              >
                <span
                  aria-hidden="true"
                  className="absolute block size-[5px] rounded-full"
                  style={{
                    left: '-3px',
                    top: '6px',
                    backgroundColor: ctx.palette.accent,
                  }}
                />
                <div data-resume-item-head="true">
                  <div
                    data-resume-heading="true"
                    className="font-bold leading-snug"
                    style={{ fontSize: entityFs, color: '#111827', ...HEADING_FONT_STYLE }}
                  >
                    {comp}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span
                      className="font-semibold"
                      style={{ color: ctx.palette.accent, fontSize: bodyFs }}
                    >
                      {role}
                    </span>
                    {dept ? (
                      <span
                        className="pl-2"
                        style={{
                          borderLeft: '1px solid #CBD5E1',
                          fontSize: metaFs,
                          color: '#475569',
                        }}
                      >
                        {dept}
                      </span>
                    ) : null}
                    {loc ? (
                      <span
                        className="pl-2"
                        style={{
                          borderLeft: '1px solid #CBD5E1',
                          fontSize: metaFs,
                          color: '#475569',
                        }}
                      >
                        {loc}
                      </span>
                    ) : null}
                  </div>
                  <TechStackBadges stack={stack} ctx={ctx} />
                </div>
                <BulletList bullets={exp.bullets} enBullets={enExp?.bullets} ctx={ctx} splittable={isSplittable} />
              </div>
            </article>
          );
        }

        if (isMbb) {
          return (
            <article
              key={exp.id}
              data-resume-item={isSplittable ? 'split' : 'avoid'}
              data-wso-quadrant="true"
              {...clickProps}
              className={`${isSplittable ? '' : 'resume-print-block break-inside-avoid'} ${clickProps.className || ''}`.trim() || undefined}
            >
              <div data-resume-item-head="true">
                <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-3">
                  <div
                    data-resume-heading="true"
                    className="min-w-0 font-bold"
                    style={{ fontSize: entityFs, color: '#000000', ...HEADING_FONT_STYLE }}
                  >
                    {comp}
                  </div>
                  {loc ? (
                    <span
                      className="shrink-0 text-right font-semibold"
                      style={{ fontSize: metaFs, color: '#000000' }}
                    >
                      {loc}
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 grid grid-cols-[1fr_auto] items-baseline gap-x-3">
                  <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span
                      className={isPureLatinText(role) ? 'italic font-semibold' : 'font-semibold'}
                      style={{ fontSize: bodyFs, color: '#111111' }}
                    >
                      {role}
                    </span>
                    {dept ? (
                      <span
                        className="pl-2"
                        style={{
                          borderLeft: '1px solid #94A3B8',
                          fontSize: metaFs,
                          color: '#111111',
                        }}
                      >
                        {dept}
                      </span>
                    ) : null}
                  </div>
                  <time
                    className="shrink-0 text-right font-mono font-medium tabular-nums"
                    style={{ fontSize: metaFs, color: '#000000' }}
                  >
                    {dateLabel}
                  </time>
                </div>
                <TechStackBadges stack={stack} ctx={ctx} />
              </div>
              <BulletList bullets={exp.bullets} enBullets={enExp?.bullets} ctx={ctx} splittable={isSplittable} />
            </article>
          );
        }

        return (
          <article
            key={exp.id}
            data-resume-item={isSplittable ? 'split' : 'avoid'}
            {...clickProps}
            className={`${isSplittable ? '' : 'resume-print-block break-inside-avoid'} ${clickProps.className || ''}`.trim() || undefined}
          >
            <div data-resume-item-head="true">
              <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-3">
                <div
                  data-resume-heading="true"
                  className="min-w-0 font-bold"
                  style={{ fontSize: entityFs, color: '#111827', ...HEADING_FONT_STYLE }}
                >
                  {comp}
                </div>
                <time
                  className="shrink-0 text-right font-mono font-medium tabular-nums"
                  style={{ fontSize: metaFs, color: '#475569' }}
                >
                  {dateLabel}
                </time>
              </div>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span
                  className="font-semibold"
                  style={{ color: ctx.palette.accent, fontSize: bodyFs }}
                >
                  {role}
                </span>
                {dept ? (
                  <span
                    className="pl-2"
                    style={{
                      borderLeft: '1px solid #CBD5E1',
                      fontSize: metaFs,
                      color: '#475569',
                    }}
                  >
                    {dept}
                  </span>
                ) : null}
                {loc ? (
                  <span
                    className="pl-2"
                    style={{
                      borderLeft: '1px solid #CBD5E1',
                      fontSize: metaFs,
                      color: '#475569',
                    }}
                  >
                    {loc}
                  </span>
                ) : null}
              </div>
              <TechStackBadges stack={stack} ctx={ctx} />
            </div>
            <BulletList bullets={exp.bullets} enBullets={enExp?.bullets} ctx={ctx} splittable={isSplittable} />
          </article>
        );
      })}
    </div>
  );
};

const ProjectsSectionBody: React.FC<{ items: ProjectItem[]; ctx: RenderContext }> = ({ items, ctx }) => {
  if (items.length === 0) return null;
  const en = ctx.doc.enTranslation;
  const entityFs = 'calc(var(--rs-fs) * 1.05)';
  const bodyFs = 'var(--rs-fs)';
  const metaFs = 'var(--rs-fs-meta)';
  const isTimeline = ctx.manifest.layoutVariant === 'timeline-dot';
  const isMbb = ctx.isMonochromeMbb;

  return (
    <div className="flex flex-col" style={{ gap: 'var(--rs-gap-item)' }}>
      {items.map((proj) => {
        const enProj = en?.projects?.[proj.id];
        const pName = ctx.redactText(pickInlineText(proj.name, enProj?.name, ctx.locale));
        const pRole = ctx.redactText(pickInlineText(proj.role, enProj?.role, ctx.locale));
        const pSummary = ctx.redactText(pickInlineText(proj.summary || '', enProj?.summary, ctx.locale));
        const shortLink = proj.link && !ctx.privacyMask ? formatShortUrl(proj.link) : '';
        const stack = pickStack(proj.techStack, enProj?.techStack, ctx.locale);
        const hasDate = Boolean(proj.startDate || proj.endDate);
        const dateLabel = hasDate
          ? `${formatDisplayDate(proj.startDate, ctx.locale)} – ${formatDisplayDate(proj.endDate, ctx.locale)}`
          : '';
        const isSplittable = proj.bullets.length >= 4;
        const clickProps = getCanvasClickProps(ctx, 'projects', proj.id);

        if (isTimeline) {
          return (
            <article
              key={proj.id}
              data-resume-item={isSplittable ? 'split' : 'avoid'}
              data-timeline-entry="true"
              {...clickProps}
              className={`grid grid-cols-[24mm_1fr] gap-x-3 ${isSplittable ? '' : 'resume-print-block break-inside-avoid'} ${clickProps.className || ''}`.trim()}
            >
              <time
                className="pt-[1px] text-right font-mono font-medium tabular-nums leading-snug"
                style={{ fontSize: metaFs, color: '#475569' }}
              >
                {dateLabel}
              </time>
              <div
                className="relative min-w-0 pl-3.5"
                style={{ borderLeft: '0.75px solid #CBD5E1' }}
              >
                <span
                  aria-hidden="true"
                  className="absolute block size-[5px] rounded-full"
                  style={{
                    left: '-3px',
                    top: '6px',
                    backgroundColor: ctx.palette.accent,
                  }}
                />
                <div data-resume-item-head="true">
                  <div
                    data-resume-heading="true"
                    className="font-bold leading-snug"
                    style={{ fontSize: entityFs, color: '#111827', ...HEADING_FONT_STYLE }}
                  >
                    {pName}
                  </div>
                  {(pRole || shortLink) && (
                    <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      {pRole ? (
                        <span
                          className="font-semibold"
                          style={{ color: ctx.palette.accent, fontSize: bodyFs }}
                        >
                          {pRole}
                        </span>
                      ) : null}
                      {shortLink ? (
                        <span
                          className={pRole ? 'pl-2 font-mono' : 'font-mono'}
                          style={{
                            ...(pRole ? { borderLeft: '1px solid #CBD5E1' } : {}),
                            fontSize: metaFs,
                            color: '#475569',
                          }}
                        >
                          {shortLink}
                        </span>
                      ) : null}
                    </div>
                  )}
                  {pSummary && (
                    <p className="mt-0.5" style={{ fontSize: metaFs, color: '#475569' }}>
                      {pSummary}
                    </p>
                  )}
                  <TechStackBadges stack={stack} ctx={ctx} />
                </div>
                <BulletList bullets={proj.bullets} enBullets={enProj?.bullets} ctx={ctx} splittable={isSplittable} />
              </div>
            </article>
          );
        }

        if (isMbb) {
          return (
            <article
              key={proj.id}
              data-resume-item={isSplittable ? 'split' : 'avoid'}
              data-wso-quadrant="true"
              {...clickProps}
              className={`${isSplittable ? '' : 'resume-print-block break-inside-avoid'} ${clickProps.className || ''}`.trim() || undefined}
            >
              <div data-resume-item-head="true">
                <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-3">
                  <div
                    data-resume-heading="true"
                    className="min-w-0 font-bold"
                    style={{ fontSize: entityFs, color: '#000000', ...HEADING_FONT_STYLE }}
                  >
                    {pName}
                  </div>
                  {shortLink ? (
                    <span
                      className="shrink-0 text-right font-mono"
                      style={{ fontSize: metaFs, color: '#111111' }}
                    >
                      {shortLink}
                    </span>
                  ) : null}
                </div>
                {(pRole || hasDate) && (
                  <div className="mt-0.5 grid grid-cols-[1fr_auto] items-baseline gap-x-3">
                    <span
                      className={isPureLatinText(pRole) ? 'min-w-0 italic font-semibold' : 'min-w-0 font-semibold'}
                      style={{ fontSize: bodyFs, color: '#111111' }}
                    >
                      {pRole}
                    </span>
                    {hasDate ? (
                      <time
                        className="shrink-0 text-right font-mono font-medium tabular-nums"
                        style={{ fontSize: metaFs, color: '#000000' }}
                      >
                        {dateLabel}
                      </time>
                    ) : null}
                  </div>
                )}
                {pSummary && (
                  <p className="mt-0.5" style={{ fontSize: metaFs, color: '#1F2937' }}>
                    {pSummary}
                  </p>
                )}
                <TechStackBadges stack={stack} ctx={ctx} />
              </div>
              <BulletList bullets={proj.bullets} enBullets={enProj?.bullets} ctx={ctx} splittable={isSplittable} />
            </article>
          );
        }

        return (
          <article
            key={proj.id}
            data-resume-item={isSplittable ? 'split' : 'avoid'}
            {...clickProps}
            className={`${isSplittable ? '' : 'resume-print-block break-inside-avoid'} ${clickProps.className || ''}`.trim() || undefined}
          >
            <div data-resume-item-head="true">
              <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-3">
                <div
                  data-resume-heading="true"
                  className="min-w-0 font-bold"
                  style={{ fontSize: entityFs, color: '#111827', ...HEADING_FONT_STYLE }}
                >
                  {pName}
                </div>
                {hasDate && (
                  <time
                    className="shrink-0 text-right font-mono font-medium tabular-nums"
                    style={{ fontSize: metaFs, color: '#475569' }}
                  >
                    {dateLabel}
                  </time>
                )}
              </div>
              {(pRole || shortLink) && (
                <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  {pRole ? (
                    <span
                      className="font-semibold"
                      style={{ color: ctx.palette.accent, fontSize: bodyFs }}
                    >
                      {pRole}
                    </span>
                  ) : null}
                  {shortLink ? (
                    <span
                      className={pRole ? 'pl-2 font-mono' : 'font-mono'}
                      style={{
                        ...(pRole ? { borderLeft: '1px solid #CBD5E1' } : {}),
                        fontSize: metaFs,
                        color: '#475569',
                      }}
                    >
                      {shortLink}
                    </span>
                  ) : null}
                </div>
              )}
              {pSummary && (
                <p className="mt-0.5" style={{ fontSize: metaFs, color: '#475569' }}>
                  {pSummary}
                </p>
              )}
              <TechStackBadges stack={stack} ctx={ctx} />
            </div>
            <BulletList bullets={proj.bullets} enBullets={enProj?.bullets} ctx={ctx} splittable={isSplittable} />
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
  borderlessMatrix?: boolean;
}> = ({
  groups,
  ctx,
  compact = false,
  inverted = false,
  matrixCards = false,
  borderlessMatrix = false,
}) => {
  if (groups.length === 0) return null;
  const en = ctx.doc.enTranslation;
  const visibleGroups = groups
    .map((group) => {
      const enSk = en?.skills?.[group.id];
      const catLabel = ctx.redactContactText(pickInlineText(group.category, enSk?.category, ctx.locale));
      const items = pickStack(group.items, enSk?.items, ctx.locale)
        .map((skill) => ctx.redactContactText(skill))
        .filter(Boolean);
      return { id: group.id, catLabel, items };
    })
    .filter((group) => group.items.length > 0);
  if (visibleGroups.length === 0) return null;

  const bodyFs = 'var(--rs-fs)';
  const metaFs = 'var(--rs-fs-meta)';
  const colon = ctx.locale === 'en-US' ? ': ' : '：';
  const inkColor = ctx.isMonochromeMbb ? '#000000' : '#1E293B';

  if (matrixCards) {
    const isSingle = visibleGroups.length === 1;
    return (
      <div
        className={isSingle ? 'grid grid-cols-1' : 'grid grid-cols-2'}
        style={{ gap: 'calc(8px + var(--rs-elastic-item-gap-extra, 0px))' }}
      >
        {visibleGroups.map((group, groupIdx) => {
          const { catLabel, items: skills } = group;
          const spanFull =
            !isSingle && visibleGroups.length % 2 === 1 && groupIdx === visibleGroups.length - 1;
          return (
            <div
              key={group.id}
              data-resume-item="avoid"
              data-skill-card-span={spanFull ? 'full' : 'half'}
              className={`resume-print-block break-inside-avoid rounded-md border${
                spanFull ? ' col-span-2' : ''
              }`}
              style={{
                padding: 'calc(8px + var(--rs-header-pb-extra, 0px) * 0.35)',
                borderColor: `${ctx.palette.accent}24`,
                backgroundColor: `${ctx.paletteTokens.softBg}95`,
              }}
            >
              <div
                data-resume-heading="true"
                className="mb-1 flex items-center gap-1.5 font-bold"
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
                    className="rounded border px-1.5 py-[1px] font-mono"
                    style={{
                      fontSize: '10.5px',
                      lineHeight: 1.35,
                      backgroundColor: '#FFFFFF',
                      borderColor: `${ctx.palette.accent}28`,
                      color: '#1E293B',
                    }}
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

  if (borderlessMatrix) {
    const isSingle = visibleGroups.length === 1;
    return (
      <div
        data-ai-skill-matrix="true"
        className={isSingle ? 'grid grid-cols-1' : 'grid grid-cols-2 gap-x-5'}
        style={{ rowGap: 'calc(8px + var(--rs-elastic-item-gap-extra, 0px))' }}
      >
        {visibleGroups.map((group, groupIdx) => {
          const { catLabel, items: skills } = group;
          const spanFull =
            !isSingle && visibleGroups.length % 2 === 1 && groupIdx === visibleGroups.length - 1;
          return (
            <div
              key={group.id}
              data-resume-item="avoid"
              className={`resume-print-block break-inside-avoid${spanFull ? ' col-span-2' : ''}`}
            >
              <div
                data-resume-heading="true"
                className="mb-0.5 flex items-center gap-1.5 font-bold"
                style={{ fontSize: metaFs, color: '#111827', ...HEADING_FONT_STYLE }}
              >
                <span
                  className="inline-block h-2.5 w-[2px] rounded-full"
                  style={{ backgroundColor: ctx.palette.accent }}
                />
                <span>{catLabel}</span>
              </div>
              <div
                style={{
                  fontSize: metaFs,
                  color: '#334155',
                  lineHeight: 'var(--rs-snug-lh, 1.375)',
                }}
              >
                <InlineSlashItems items={skills} />
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className="flex flex-col"
      style={{
        gap: compact
          ? 'calc(5px + var(--rs-elastic-item-gap-extra, 0px) * 0.85)'
          : 'calc(var(--rs-gap-item) * 0.72 + var(--rs-elastic-item-gap-extra, 0px) * 0.1)',
      }}
    >
      {visibleGroups.map((group) => {
        const { catLabel, items: itemsList } = group;

        if (inverted) {
          return (
            <div key={group.id} data-resume-item="avoid" className="resume-print-block break-inside-avoid">
              <div className="font-semibold" style={{ fontSize: metaFs, color: ctx.palette.textOnAccent }}>
                {catLabel}
              </div>
              <div style={{ fontSize: metaFs, color: ctx.palette.subtleOnAccent }}>
                <InlineSlashItems items={itemsList} separatorColor={ctx.palette.dividerOnAccent} />
              </div>
            </div>
          );
        }

        if (compact) {
          return (
            <div key={group.id} data-resume-item="avoid" className="resume-print-block break-inside-avoid">
              <div
                data-resume-heading="true"
                className="font-bold"
                style={{ fontSize: metaFs, color: '#0F172A', ...HEADING_FONT_STYLE }}
              >
                {catLabel}
              </div>
              <div
                className="mt-0.5"
                style={{
                  fontSize: metaFs,
                  color: '#334155',
                  lineHeight: 'var(--rs-snug-lh, 1.375)',
                }}
              >
                <InlineSlashItems items={itemsList} />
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
            <span className="font-bold" style={{ color: '#0F172A', ...HEADING_FONT_STYLE }}>
              {catLabel}
              {colon}
            </span>
            <span style={{ color: inkColor }}>
              <InlineSlashItems items={itemsList} />
            </span>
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
  const entityFs = 'calc(var(--rs-fs) * 1.05)';
  const bodyFs = 'var(--rs-fs)';
  const metaFs = 'var(--rs-fs-meta)';
  const isTimeline = ctx.manifest.layoutVariant === 'timeline-dot';
  const isMbb = ctx.isMonochromeMbb;
  const isCampusAccent = ctx.manifest.layoutVariant === 'campus-accent';
  const gpaPrefix =
    ctx.locale === 'en-US' ? 'GPA: ' : ctx.locale === 'bilingual' ? 'GPA: ' : '学业成绩：';
  const honorPrefix =
    ctx.locale === 'en-US' ? 'Honors: ' : ctx.locale === 'bilingual' ? '荣誉 / Honors: ' : '荣誉奖项：';

  return (
    <div className="flex flex-col" style={{ gap: 'var(--rs-gap-item)' }}>
      {items.map((edu) => {
        const enEdu = en?.education?.[edu.id];
        const school = ctx.redactText(pickInlineText(edu.school, enEdu?.school, ctx.locale));
        const degree = ctx.redactText(
          formatDegreeDisplay(pickInlineText(edu.degree, enEdu?.degree, ctx.locale))
        );
        const major = ctx.redactText(pickInlineText(edu.major, enEdu?.major, ctx.locale));
        const loc = ctx.privacyMask
          ? ''
          : pickInlineText(edu.location || '', enEdu?.location, ctx.locale);
        const gpaVal = ctx.redactText(pickInlineText(edu.gpa || '', enEdu?.gpa, ctx.locale));
        const honorsVal = ctx.redactText(
          pickInlineText(edu.honors || '', enEdu?.honors, ctx.locale)
        );
        const dateLabel = `${formatDisplayDate(edu.startDate, ctx.locale)} – ${formatDisplayDate(edu.endDate, ctx.locale)}`;
        const degreeMajorCombined = [degree, major].filter(Boolean).join(ctx.locale === 'en-US' ? ', ' : '，');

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
              <div style={{ color: ctx.palette.subtleOnAccent }}>{degreeMajorCombined}</div>
              <div
                className="flex flex-wrap items-baseline gap-x-2"
                style={{ color: ctx.palette.mutedOnAccent }}
              >
                <span className="font-mono tabular-nums">{dateLabel}</span>
                {loc ? (
                  <span
                    data-edu-location="true"
                    className="pl-2"
                    style={{ borderLeft: `1px solid ${ctx.palette.dividerOnAccent}` }}
                  >
                    {loc}
                  </span>
                ) : null}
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
                className="font-bold"
                style={{ fontSize: bodyFs, color: '#0F172A', ...HEADING_FONT_STYLE }}
              >
                {school}
              </div>
              {degreeMajorCombined ? (
                <div
                  className="font-medium"
                  style={{
                    marginTop: 'calc(2px + var(--rs-elastic-bullet-gap-extra, 0px) * 0.45)',
                    fontSize: metaFs,
                    color: '#1E293B',
                  }}
                >
                  {degreeMajorCombined}
                </div>
              ) : null}
              <div
                className="flex flex-wrap items-baseline gap-x-2"
                style={{
                  marginTop: 'calc(var(--rs-elastic-bullet-gap-extra, 0px) * 0.35)',
                  fontSize: metaFs,
                  color: '#64748B',
                }}
              >
                <span className="font-mono tabular-nums">{dateLabel}</span>
                {loc ? (
                  <span
                    data-edu-location="true"
                    className="pl-2"
                    style={{ borderLeft: '1px solid #CBD5E1' }}
                  >
                    {loc}
                  </span>
                ) : null}
              </div>
              {gpaVal ? (
                <div
                  style={{
                    marginTop: 'calc(2px + var(--rs-elastic-bullet-gap-extra, 0px) * 0.45)',
                    fontSize: metaFs,
                    color: '#475569',
                  }}
                >
                  {gpaPrefix}
                  {gpaVal}
                </div>
              ) : null}
              {honorsVal ? (
                <div
                  style={{
                    marginTop: 'calc(2px + var(--rs-elastic-bullet-gap-extra, 0px) * 0.45)',
                    fontSize: metaFs,
                    color: '#475569',
                  }}
                >
                  {honorsVal}
                </div>
              ) : null}
            </div>
          );
        }

        if (isTimeline) {
          return (
            <div
              key={edu.id}
              data-resume-item="avoid"
              data-timeline-entry="true"
              className="resume-print-block grid grid-cols-[24mm_1fr] gap-x-3 break-inside-avoid"
            >
              <time
                className="pt-[1px] text-right font-mono font-medium tabular-nums leading-snug"
                style={{ fontSize: metaFs, color: '#475569' }}
              >
                {dateLabel}
              </time>
              <div
                className="relative min-w-0 pl-3.5"
                style={{ borderLeft: '0.75px solid #CBD5E1' }}
              >
                <span
                  aria-hidden="true"
                  className="absolute block size-[5px] rounded-full"
                  style={{
                    left: '-3px',
                    top: '6px',
                    backgroundColor: ctx.palette.accent,
                  }}
                />
                <div
                  data-resume-heading="true"
                  className="font-bold"
                  style={{ fontSize: entityFs, color: '#111827', ...HEADING_FONT_STYLE }}
                >
                  {school}
                </div>
                <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  {major ? (
                    <span className="font-semibold" style={{ fontSize: bodyFs, color: '#1E293B' }}>
                      {major}
                    </span>
                  ) : null}
                  {degree ? (
                    <span
                      className={major ? 'pl-2' : undefined}
                      style={{
                        ...(major ? { borderLeft: '1px solid #CBD5E1' } : {}),
                        fontSize: metaFs,
                        color: '#475569',
                      }}
                    >
                      {degree}
                    </span>
                  ) : null}
                  {loc ? (
                    <span
                      data-edu-location="true"
                      className={major || degree ? 'pl-2' : undefined}
                      style={{
                        ...(major || degree ? { borderLeft: '1px solid #CBD5E1' } : {}),
                        fontSize: metaFs,
                        color: '#475569',
                      }}
                    >
                      {loc}
                    </span>
                  ) : null}
                </div>
                {(gpaVal || honorsVal) && (
                  <div className="mt-0.5" style={{ fontSize: metaFs, color: '#475569' }}>
                    {[gpaVal ? `${gpaPrefix}${gpaVal}` : '', honorsVal ? `${honorPrefix}${honorsVal}` : '']
                      .filter(Boolean)
                      .join('  |  ')}
                  </div>
                )}
              </div>
            </div>
          );
        }

        if (isMbb) {
          return (
            <div
              key={edu.id}
              data-resume-item="avoid"
              data-wso-quadrant="true"
              className="resume-print-block break-inside-avoid"
            >
              <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-3">
                <span
                  data-resume-heading="true"
                  className="font-bold"
                  style={{ fontSize: entityFs, color: '#000000', ...HEADING_FONT_STYLE }}
                >
                  {school}
                </span>
                {loc ? (
                  <span
                    data-edu-location="true"
                    className="shrink-0 text-right font-semibold"
                    style={{ fontSize: metaFs, color: '#000000' }}
                  >
                    {loc}
                  </span>
                ) : null}
              </div>
              <div className="mt-0.5 grid grid-cols-[1fr_auto] items-baseline gap-x-3">
                <span
                  className={isPureLatinText(degreeMajorCombined) ? 'italic font-semibold' : 'font-semibold'}
                  style={{ fontSize: bodyFs, color: '#111111' }}
                >
                  {degreeMajorCombined}
                </span>
                <time
                  className="shrink-0 text-right font-mono font-medium tabular-nums"
                  style={{ fontSize: metaFs, color: '#000000' }}
                >
                  {dateLabel}
                </time>
              </div>
              {(gpaVal || honorsVal) && (
                <div className="mt-0.5" style={{ fontSize: metaFs, color: '#111111' }}>
                  {[gpaVal ? `${gpaPrefix}${gpaVal}` : '', honorsVal ? `${honorPrefix}${honorsVal}` : '']
                    .filter(Boolean)
                    .join('  |  ')}
                </div>
              )}
            </div>
          );
        }

        if (isCampusAccent) {
          return (
            <div
              key={edu.id}
              data-resume-item="avoid"
              data-campus-education-enhanced="true"
              className="resume-print-block break-inside-avoid"
            >
              <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-3">
                <span
                  data-resume-heading="true"
                  className="font-bold"
                  style={{ fontSize: entityFs, color: '#111827', ...HEADING_FONT_STYLE }}
                >
                  {school}
                </span>
                <time
                  className="shrink-0 text-right font-mono font-medium tabular-nums"
                  style={{ fontSize: metaFs, color: '#475569' }}
                >
                  {dateLabel}
                </time>
              </div>
              <div className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  {major ? (
                    <span className="font-semibold" style={{ fontSize: bodyFs, color: '#1E293B' }}>
                      {major}
                    </span>
                  ) : null}
                  {degree ? (
                    <span
                      className={major ? 'pl-2' : undefined}
                      style={{
                        ...(major ? { borderLeft: '1px solid #CBD5E1' } : {}),
                        fontSize: metaFs,
                        color: '#475569',
                      }}
                    >
                      {degree}
                    </span>
                  ) : null}
                  {loc ? (
                    <span
                      data-edu-location="true"
                      className={major || degree ? 'pl-2' : undefined}
                      style={{
                        ...(major || degree ? { borderLeft: '1px solid #CBD5E1' } : {}),
                        fontSize: metaFs,
                        color: '#475569',
                      }}
                    >
                      {loc}
                    </span>
                  ) : null}
                </div>
                {gpaVal ? (
                  <span
                    data-campus-gpa-highlight="true"
                    className="shrink-0 rounded px-1.5 py-[0.5px] font-mono font-semibold tabular-nums"
                    style={{
                      fontSize: '10.5px',
                      color: ctx.palette.accent,
                      backgroundColor: ctx.paletteTokens.softBg,
                      border: `0.5px solid ${ctx.palette.accent}38`,
                    }}
                  >
                    GPA {gpaVal}
                  </span>
                ) : null}
              </div>
              {honorsVal ? (
                <div className="mt-0.5" style={{ fontSize: metaFs, color: '#334155' }}>
                  <span className="font-semibold" style={{ color: ctx.palette.accent }}>
                    {honorPrefix}
                  </span>
                  <span>{honorsVal}</span>
                </div>
              ) : null}
            </div>
          );
        }

        return (
          <div key={edu.id} data-resume-item="avoid" className="resume-print-block break-inside-avoid">
            <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-3">
              <span
                data-resume-heading="true"
                className="font-bold"
                style={{ fontSize: entityFs, color: '#111827', ...HEADING_FONT_STYLE }}
              >
                {school}
              </span>
              <time
                className="shrink-0 text-right font-mono font-medium tabular-nums"
                style={{ fontSize: metaFs, color: '#475569' }}
              >
                {dateLabel}
              </time>
            </div>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              {major ? (
                <span className="font-semibold" style={{ fontSize: bodyFs, color: '#1E293B' }}>
                  {major}
                </span>
              ) : null}
              {degree ? (
                <span
                  className={major ? 'pl-2' : undefined}
                  style={{
                    ...(major ? { borderLeft: '1px solid #CBD5E1' } : {}),
                    fontSize: metaFs,
                    color: '#475569',
                  }}
                >
                  {degree}
                </span>
              ) : null}
              {loc ? (
                <span
                  data-edu-location="true"
                  className={major || degree ? 'pl-2' : undefined}
                  style={{
                    ...(major || degree ? { borderLeft: '1px solid #CBD5E1' } : {}),
                    fontSize: metaFs,
                    color: '#475569',
                  }}
                >
                  {loc}
                </span>
              ) : null}
              {gpaVal ? (
                <span
                  className={major || degree || loc ? 'pl-2 font-mono tabular-nums' : 'font-mono tabular-nums'}
                  style={{
                    ...(major || degree || loc ? { borderLeft: '1px solid #CBD5E1' } : {}),
                    fontSize: metaFs,
                    color: '#475569',
                  }}
                >
                  GPA {gpaVal}
                </span>
              ) : null}
            </div>
            {honorsVal && (
              <div className="mt-0.5" style={{ fontSize: metaFs, color: '#475569' }}>
                {honorPrefix}
                {honorsVal}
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
  const inkColor = ctx.isMonochromeMbb ? '#000000' : '#1E293B';

  if (inverted) {
    return (
      <ul
        data-resume-item="avoid"
        className="flex flex-col"
        style={{
          gap: 'var(--rs-gap-bullet)',
          fontSize: 'var(--rs-fs-meta)',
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
        <li key={i} style={{ fontSize: 'var(--rs-fs)', color: inkColor }}>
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
  borderlessSkills?: boolean;
}> = ({
  sectionKey,
  ctx,
  compact = false,
  inverted = false,
  matrixSkills = false,
  borderlessSkills = false,
}) => {
  switch (sectionKey) {
    case 'summary':
      if (
        !resolveLocalizedDisplayText(
          ctx.doc.basics.summary,
          ctx.doc.enTranslation?.basics?.summary,
          ctx.locale
        )
      ) {
        return null;
      }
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
          borderlessMatrix={borderlessSkills}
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

const EXTENSION_TITLES = {
  publications: ['论文与代表作', 'Publications'],
  credentials: ['执业资格与认证', 'Credentials'],
  'clinical-practice': ['临床实践', 'Clinical Practice'],
  portfolio: ['作品集', 'Portfolio'],
  'leadership-scope': ['管理幅度', 'Leadership Scope'],
} as const;

const EXTENSION_METADATA = {
  venue: ['期刊／会议', 'Venue'], year: ['年份', 'Year'], authorRole: ['作者角色', 'Author role'],
  status: ['状态', 'Status'], issuer: ['颁发机构', 'Issuer'], issueDate: ['签发日期', 'Issue date'],
  validUntil: ['有效期至', 'Valid until'], scope: ['范围', 'Scope'], department: ['科室', 'Department'],
  role: ['角色', 'Role'], procedureCount: ['操作例数', 'Procedure count'], caseCount: ['病例数', 'Case count'],
  teamSize: ['团队规模', 'Team size'], budget: ['预算', 'Budget'], budgetRange: ['预算范围', 'Budget range'],
  contribution: ['个人贡献', 'Contribution'], category: ['类别', 'Category'],
} as const satisfies Record<string, readonly [string, string]>;

const ExtensionSection: React.FC<{ block: ExtensionBlock; ctx: RenderContext }> = ({ block, ctx }) => {
  if (block.kind === 'channel-dossier') return null;
  const language = ctx.locale === 'en-US' ? 1 : 0;
  const entries = block.entries.flatMap(({ id, fields }) => {
    const anchorText = fields.title ?? fields.name;
    const title = typeof anchorText === 'string' ? ctx.redactText(cleanText(anchorText)).trim() : '';
    const metadata: Array<{ key: string; value: string; label?: string }> = [];
    let link: string | undefined;
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined || key === 'title' || key === 'name') continue;
      if (key === 'link' || key === 'url') {
        if (!ctx.privacyMask && typeof value === 'string' && URL.canParse(value) && /^https?:\/\//i.test(value.trim())) link ??= value.trim();
        continue;
      }
      const text = ctx.redactText(cleanText(Array.isArray(value) ? value.join(' / ') : String(value))).trim();
      if (!text) continue;
      const labels = EXTENSION_METADATA[key as keyof typeof EXTENSION_METADATA];
      metadata.push({ key, value: text, label: (Object.hasOwn(EXTENSION_METADATA, key) ? labels[language] : undefined) });
    }
    return title || metadata.length || link ? [{ id, title, metadata, link }] : [];
  });
  if (!entries.length) return null;
  const title = ctx.redactText(cleanText(block.title)).trim() || EXTENSION_TITLES[block.kind][language];
  return (
    <section data-resume-section={`block-${block.id}`}>
      <SectionHeading title={title} ctx={ctx} />
      <ul role="list" className="flex flex-col" style={{ gap: 'var(--rs-gap-item)' }}>
        {entries.map(({ id, title, metadata, link }) => (
          <li key={id} className="break-inside-avoid wrap-anywhere" data-resume-item="avoid" style={{ fontSize: 'var(--rs-fs-body)' }}>
            {title && <strong>{title}</strong>}
            {metadata.length > 0 && (
              <p className={cx(title && 'mt-0.5')} style={{ color: 'var(--sheet-muted)', fontSize: 'var(--rs-fs-meta)' }}>
                {metadata.map(({ key, value, label }, index) => (
                  <React.Fragment key={key}>
                    {index > 0 ? ' · ' : null}{label ? `${label}: ` : null}{value}
                  </React.Fragment>
                ))}
              </p>
            )}
            {link && <a href={link} className="underline focus-visible:ring-2 focus-visible:ring-border-focus-ring"
              style={{ color: ctx.metricHighlightColor, fontSize: 'var(--rs-fs-meta)' }}>{link}</a>}
          </li>
        ))}
      </ul>
    </section>
  );
};

const CustomSectionsList: React.FC<{
  ctx: RenderContext;
  customId?: string;
  swissMode?: boolean;
  layoutMode?: 'default' | 'swiss' | 'editorial' | 'atelier';
  startNumber?: number;
}> = ({ ctx, customId, swissMode = false, layoutMode, startNumber = 1 }) => {
  const en = ctx.doc.enTranslation;
  const active = (ctx.doc.customSections || []).filter((cs) => cs.items.length > 0 && (customId === undefined || cs.id === customId));
  const effectiveMode = layoutMode ?? (swissMode ? 'swiss' : 'default');
  const inkColor = ctx.isMonochromeMbb ? '#000000' : '#1E293B';
  const HeadingTag = ctx.thumbnailMode ? 'div' : 'h2';
  const headingAttr = ctx.thumbnailMode ? 'true' : undefined;

  const renderCustomItems = (
    items: string[],
    enItems: string[] | undefined,
    title: string,
    isShortCustom: boolean,
    isRowMode: boolean
  ) => {
    const isAcademicPub =
      Boolean(ctx.manifest.tokens.academicPublicationNumbering) &&
      ACADEMIC_PUBLICATION_TITLE_RE.test(title);
    const dataItemAttr = isRowMode ? (isShortCustom ? undefined : 'split') : isShortCustom ? 'avoid' : 'split';
    const splittableBullets = !isShortCustom;

    if (isAcademicPub) {
      return (
        <ol
          data-resume-item={dataItemAttr}
          data-academic-publications="true"
          className="flex flex-col list-none pl-0"
          style={{ gap: 'var(--rs-gap-bullet)' }}
        >
          {items.map((item, idx) => (
            <li
              key={idx}
              data-resume-bullet={splittableBullets ? (idx === 0 ? 'head' : 'avoid') : undefined}
              className="grid grid-cols-[24px_1fr] items-baseline gap-x-1.5 text-left"
              style={{ fontSize: 'var(--rs-fs)', color: inkColor }}
            >
              <span
                className="font-mono font-medium tabular-nums"
                style={{ fontSize: '10.5px', color: '#475569' }}
              >
                [{idx + 1}]
              </span>
              <span>
                <LocalizedBulletContent zh={item} enText={enItems?.[idx]} ctx={ctx} />
              </span>
            </li>
          ))}
        </ol>
      );
    }

    return (
      <ul
        data-resume-item={dataItemAttr}
        className="flex flex-col list-disc pl-4 marker:text-slate-400"
        style={{ gap: 'var(--rs-gap-bullet)' }}
      >
        {items.map((item, idx) => (
          <li
            key={idx}
            data-resume-bullet={splittableBullets ? (idx === 0 ? 'head' : 'avoid') : undefined}
            style={{ fontSize: 'var(--rs-fs)', color: inkColor }}
          >
            <LocalizedBulletContent zh={item} enText={enItems?.[idx]} ctx={ctx} />
          </li>
        ))}
      </ul>
    );
  };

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
        const secClick = getCanvasClickProps(ctx, 'education', cs.id);

        if (effectiveMode === 'editorial') {
          return (
            <section
              key={cs.id}
              data-resume-section={`custom-${cs.id}`}
              data-resume-section-row="true"
              data-resume-item={isShortCustom ? 'avoid' : undefined}
              data-canvas-custom-section={cs.id}
              {...secClick}
              className={`grid grid-cols-[24mm_1fr] items-start gap-4 border-t${
                isShortCustom ? ' resume-print-block break-inside-avoid' : ''
              } ${secClick.className || ''}`.trim()}
              style={{ borderColor: `${ctx.palette.accent}24`, paddingTop: RAIL_ROW_PT_VAR }}
            >
              <div className="pr-1">
                <div className="mb-1 h-[1.5px] w-5" style={{ backgroundColor: ctx.palette.accent }} />
                <HeadingTag
                  data-resume-section-title="true"
                  data-resume-heading={headingAttr}
                  className="font-bold leading-snug"
                  style={{
                    fontSize: 'var(--rs-fs-sec)',
                    color: ctx.paletteTokens.ink,
                    letterSpacing: isPureLatinText(title) ? '0.03em' : '0',
                    ...HEADING_FONT_STYLE,
                  }}
                >
                  <RailSectionLabel label={title} locale={ctx.locale} />
                </HeadingTag>
              </div>
              <div className="min-w-0">
                {renderCustomItems(cs.items, enCs?.items, title, isShortCustom, true)}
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
              data-canvas-custom-section={cs.id}
              {...secClick}
              className={`grid grid-cols-[28mm_1fr] items-baseline gap-4 border-t${
                isShortCustom ? ' resume-print-block break-inside-avoid' : ''
              } ${secClick.className || ''}`.trim()}
              style={{ borderColor: '#E2E8F0', paddingTop: RAIL_ROW_PT_VAR }}
            >
              <div className="flex items-start gap-1.5 pr-1">
                <span
                  className="mt-[2px] shrink-0 font-mono font-semibold leading-none tabular-nums select-none"
                  style={{ fontSize: '10.5px', color: '#64748B' }}
                  aria-hidden="true"
                >
                  {numLabel}
                </span>
                <HeadingTag
                  data-resume-section-title="true"
                  data-resume-heading={headingAttr}
                  className="font-bold leading-snug"
                  style={{
                    fontSize: 'var(--rs-fs-sec)',
                    color: ctx.paletteTokens.ink,
                    letterSpacing: '0',
                    ...HEADING_FONT_STYLE,
                  }}
                >
                  <RailSectionLabel label={title} locale={ctx.locale} />
                </HeadingTag>
              </div>
              <div className="min-w-0">
                {renderCustomItems(cs.items, enCs?.items, title, isShortCustom, true)}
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
              data-canvas-custom-section={cs.id}
              {...secClick}
              className={`grid grid-cols-[28mm_1fr] items-baseline gap-4 border-t${
                isShortCustom ? ' resume-print-block break-inside-avoid' : ''
              } ${secClick.className || ''}`.trim()}
              style={{ borderColor: '#E2E8F0', paddingTop: RAIL_ROW_PT_VAR }}
            >
              <HeadingTag
                data-resume-heading={headingAttr}
                className="font-bold leading-snug"
                style={{
                  color: '#111827',
                  fontSize: 'var(--rs-fs-sec)',
                  letterSpacing: '0',
                  ...HEADING_FONT_STYLE,
                }}
              >
                <RailSectionLabel label={title} locale={ctx.locale} />
              </HeadingTag>
              <div className="min-w-0">
                {renderCustomItems(cs.items, enCs?.items, title, isShortCustom, true)}
              </div>
            </section>
          );
        }

        const isSplittable = cs.items.length >= 4;
        return (
          <section
            key={cs.id}
            data-resume-section={`custom-${cs.id}`}
            data-canvas-custom-section={cs.id}
            {...secClick}
            className={`${isSplittable ? '' : 'resume-print-block break-inside-avoid'} ${secClick.className || ''}`.trim() || undefined}
          >
            <SectionHeading title={title} ctx={ctx} />
            {renderCustomItems(cs.items, enCs?.items, title, isShortCustom, false)}
          </section>
        );
      })}
      {customId === undefined && ctx.doc.extensionBlocks?.map((block) => (
        <ExtensionSection key={block.id} block={block} ctx={ctx} />
      ))}
    </>
  );
};

export const ResumeSheetRenderer = React.memo(function ResumeSheetRenderer({
  document: rawDoc,
  sheetRef,
  convergeRef,
  highlightMetrics = true,
  privacyMask = false,
  previewTemplateId,
  previewAccentColor,
  avatarUrl: candidateAvatarUrl = null,
  r2FontPackId,
  r2FontLoadState,
  transitionKey,
  overflowMm,
  onOnePageFit,
  isOnePageFitting,
  justConvergedOnePage,
  thumbnailMode = false,
  inkSafePrint = false,
  onSelectCanvasBlock,
  onPhysicalMetricsChange,
}: ResumeSheetRendererProps) {
  const r2Runtime = useR2FontRuntime();
  const track = rawDoc.audienceProfile?.submissionTrack;
  const hasSlots = Boolean(rawDoc.layout.sectionSlots?.length);
  const doc = React.useMemo(() => {
    const projected = hasSlots || rawDoc.extensionBlocks?.length
      ? sanitizeResumeForVisibility(rawDoc, { purpose: 'a4-pdf', track }) : rawDoc;
    if (rawDoc.layout.preferredPageLimit !== 'unlimited-cv' && track !== 'academic-clinical-cv') return projected;
    return { ...projected, layout: { ...projected.layout, autoBalanceOnePage: false } };
  }, [rawDoc, hasSlots, track]);
  const avatarUrl = track === 'international-en' && !resolvePolicySync({ submissionTrack: track }).showAvatar
    ? null : candidateAvatarUrl;
  const effectiveTemplateId = previewTemplateId || doc.layout.templateId;
  const template = getTemplateById(effectiveTemplateId);
  const templateManifest = getTemplateManifest(template.id);
  // A sidebar gives two independent reading flows and cannot honor arbitrary slot order.
  const manifest = React.useMemo(() => hasSlots && (templateManifest.shell === 'sidebar' || templateManifest.shell === 'split')
    ? { ...templateManifest, shell: 'single' as const } : templateManifest, [hasSlots, templateManifest]);
  const staticExpandLevel = React.useMemo(
    () => (thumbnailMode ? estimateStaticExpandLevel(doc, manifest) : 0),
    [doc, manifest, thumbnailMode]
  );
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

  const internalSheetRef = React.useRef<HTMLDivElement | null>(null);
  const inkSafePrintRef = React.useRef(inkSafePrint);
  inkSafePrintRef.current = inkSafePrint;
  const resolvedSheetRef = React.useMemo<React.RefObject<HTMLDivElement | null>>(
    () => ({
      get current() {
        return internalSheetRef.current;
      },
      set current(node: HTMLDivElement | null) {
        internalSheetRef.current = node;
        if (node) {
          node.setAttribute('data-print-ink-safe', inkSafePrintRef.current ? 'true' : 'false');
        }
        if (sheetRef && 'current' in sheetRef) {
          (sheetRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
        }
      },
    }),
    [sheetRef]
  );

  React.useLayoutEffect(() => {
    const node = internalSheetRef.current;
    if (node) {
      node.setAttribute('data-print-ink-safe', inkSafePrint ? 'true' : 'false');
    }
  }, [inkSafePrint, effectiveTemplateId]);

  const activeR2PackId =
    r2FontPackId !== undefined ? r2FontPackId : r2Runtime.enabled ? r2Runtime.packId : null;
  const activeR2LoadState =
    r2FontLoadState !== undefined ? r2FontLoadState : r2Runtime.enabled ? r2Runtime.result : null;
  const activeR2Pack = activeR2PackId
    ? R2_FONT_PACKS.find((pack) => pack.id === activeR2PackId) ?? null
    : null;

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
  const headingCategory = resolveFontStackCategory(baseHeadingStack);
  const bodyCategory = resolveFontStackCategory(baseBodyStack);

  // R2 字体角色隔离：在双字体模板（如衬线大标 + 无衬线正文）中仅作用于匹配其 category（sans / serif）的槽位，
  // 绝不把衬线标题模板的标题强刷成黑体；若双槽同属另一字体家族（如全黑体模板主动切思源宋体），则尊重用户显式选择。
  const headingMatchesR2 = Boolean(
    activeR2Pack && matchesR2FontCategory(activeR2Pack.category, headingCategory)
  );
  const bodyMatchesR2 = Boolean(
    activeR2Pack && matchesR2FontCategory(activeR2Pack.category, bodyCategory)
  );
  const neitherSlotMatchesR2 = Boolean(activeR2Pack && !headingMatchesR2 && !bodyMatchesR2);
  const effectiveHeadingFont =
    headingMatchesR2 || neitherSlotMatchesR2
      ? resolveEffectiveFontFamily(baseHeadingStack, activeR2PackId, activeR2LoadState)
      : baseHeadingStack;
  const effectiveBodyFont =
    bodyMatchesR2 || neitherSlotMatchesR2
      ? resolveEffectiveFontFamily(baseBodyStack, activeR2PackId, activeR2LoadState)
      : baseBodyStack;
  const r2FontStyleVars: React.CSSProperties = {};
  if (effectiveHeadingFont !== baseHeadingStack) {
    (r2FontStyleVars as Record<string, string>)['--rs-font-heading'] = effectiveHeadingFont;
  }
  if (effectiveBodyFont !== baseBodyStack) {
    (r2FontStyleVars as Record<string, string>)['--rs-font-body'] = effectiveBodyFont;
    (r2FontStyleVars as Record<string, string>)['--rs-font-family'] = effectiveBodyFont;
  }

  // 结构/排版配置指纹（不含纯文本内容），供 A4PageCanvas 区分模板/版式切换与逐字打字编辑
  const structuralKey = React.useMemo(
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
        autoBalanceOnePage: doc.layout.autoBalanceOnePage ?? true,
        showAvatar: doc.layout.showAvatar ?? true,
        avatarShape,
        hasAvatarUrl: Boolean(avatarUrl),
        sectionOrder: doc.layout.sectionOrder,
        sectionSlots: doc.layout.sectionSlots,
        showBadges: Boolean(doc.layout.showMethodologyBadgesInPreview),
        highlightMetrics,
        privacyMask,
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
      doc.layout.autoBalanceOnePage,
      doc.layout.showAvatar,
      avatarShape,
      avatarUrl,
      doc.layout.sectionOrder,
      doc.layout.sectionSlots,
      doc.layout.showMethodologyBadgesInPreview,
      highlightMetrics,
      privacyMask,
    ]
  );

  const a4CanvasExtraProps = {
    structuralKey,
    convergeRef,
    transitionKey,
    overflowMm,
    onOnePageFit,
    isOnePageFitting,
    justConvergedOnePage,
    thumbnailMode,
    privacyMask,
    initialStaticExpandLevel: staticExpandLevel,
  };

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
        autoBalanceOnePage: doc.layout.autoBalanceOnePage ?? true,
        showAvatar: doc.layout.showAvatar ?? true,
        avatarShape,
        hasAvatarUrl: Boolean(avatarUrl),
        sectionOrder: doc.layout.sectionOrder,
        sectionSlots: doc.layout.sectionSlots,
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
        extensionBlocks: doc.extensionBlocks,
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
      doc.layout.autoBalanceOnePage,
      doc.layout.showAvatar,
      avatarShape,
      avatarUrl,
      doc.layout.sectionOrder,
      doc.layout.sectionSlots,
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
      doc.extensionBlocks,
      doc.enTranslation,
    ]
  );

  const redactText = React.useMemo(
    () => (privacyMask ? buildSheetPrivacyRedactor(doc) : (raw: string) => raw),
    [doc, privacyMask]
  );
  const redactContactText = React.useMemo(
    () => (privacyMask ? buildSheetContactPrivacyRedactor(doc) : (raw: string) => raw),
    [doc, privacyMask]
  );

  const isMonochromeMbb = manifest.layoutVariant === 'mbb-classic';
  const metricHighlightColor = isMonochromeMbb
    ? '#000000'
    : manifest.layoutVariant === 'executive-ivory' ||
        manifest.layoutVariant === 'editorial-monograph'
      ? '#111827'
      : accent;

  const ctx: RenderContext = {
    doc,
    manifest,
    locale: effectiveLocale,
    labels,
    palette: isMonochromeMbb ? resolveAccentPalette('#000000') : palette,
    paletteTokens: isMonochromeMbb ? resolvePaletteByHex('#000000') : paletteTokens,
    highlightMetrics,
    privacyMask,
    thumbnailMode,
    redactText,
    redactContactText,
    avatarUrl: avatarUrl || null,
    avatarShape,
    isMonochromeMbb,
    metricHighlightColor,
    onSelectCanvasBlock,
  };

  const NameTag = thumbnailMode ? 'div' : 'h1';
  const SectionTitleTag = thumbnailMode ? 'div' : 'h2';
  const thumbHeadingAttr = thumbnailMode ? 'true' : undefined;

  const zhFullName = cleanText(doc.basics.fullName || '').trim();
  const enFullName = cleanText(en?.basics?.fullName || '').trim();
  const rawFullName =
    effectiveLocale === 'en-US'
      ? enFullName || zhFullName || 'Candidate Name'
      : effectiveLocale === 'bilingual'
        ? zhFullName && enFullName && zhFullName.toLowerCase() !== enFullName.toLowerCase()
          ? `${zhFullName} (${enFullName})`
          : zhFullName || enFullName || '候选人姓名'
        : zhFullName || '候选人姓名';
  const displayFullName = privacyMask
    ? maskPrivateName(doc.basics.fullName || rawFullName, effectiveLocale)
    : rawFullName;
  const isLatinName = isPureLatinText(displayFullName);

  const displayHeadline = redactText(pickInlineText(doc.basics.headline, en?.basics?.headline, effectiveLocale));
  const displayLocation = privacyMask
    ? ''
    : pickInlineText(doc.basics.location, en?.basics?.location, effectiveLocale);
  const displayYoe = pickInlineText(
    doc.basics.yearsOfExperience || '',
    en?.basics?.yearsOfExperience,
    effectiveLocale
  );

  const phoneDisplay = privacyMask ? maskPrivatePhone(doc.basics.phone) : cleanText(doc.basics.phone);
  const emailDisplay = privacyMask ? maskPrivateEmail(doc.basics.email) : cleanText(doc.basics.email);

  const primaryContactItems = [
    phoneDisplay,
    emailDisplay,
    displayLocation,
    displayYoe,
  ].filter(Boolean);

  const linkContactItems = privacyMask
    ? []
    : [formatShortUrl(doc.basics.github || ''), formatShortUrl(doc.basics.website || '')].filter(Boolean);

  const contactItems = [...primaryContactItems, ...linkContactItems];

  const effectiveSummaryText = resolveLocalizedDisplayText(
    doc.basics.summary,
    en?.basics?.summary,
    effectiveLocale
  );
  const hasSummaryText = effectiveSummaryText.length > 0;

  const hasVisibleSkills = doc.skills.some(
    (group) => pickStack(group.items, en?.skills?.[group.id]?.items, effectiveLocale).length > 0
  );

  const hasSectionContent = (key: string): key is ResumeSectionKey => {
    if (key === 'summary') return hasSummaryText;
    if (key === 'experience') return doc.experience.length > 0;
    if (key === 'projects') return doc.projects.length > 0;
    if (key === 'skills') return hasVisibleSkills;
    if (key === 'education') return doc.education.length > 0;
    if (key === 'certifications') return doc.certifications.length > 0;
    return false;
  };
  const orderedActiveSections = doc.layout.sectionOrder.filter(hasSectionContent);

  const hasSectionData = (key: ResumeSectionKey): boolean => orderedActiveSections.includes(key);
  const headerClickProps = getCanvasClickProps(ctx, 'basics');
  const showAvatarNow = Boolean(avatarUrl && doc.layout.showAvatar !== false && !privacyMask);

  // ================= 旗舰 1：编辑部典藏（editorial-monograph） =================
  if (!hasSlots && manifest.layoutVariant === 'editorial-monograph') {
    return (
      <A4PageCanvas
        manifest={manifest}
        docId={doc.id}
        layout={doc.layout}
        accentColor={accent}
        contentKey={contentKey}
        sheetRef={resolvedSheetRef}
        onPhysicalMetricsChange={onPhysicalMetricsChange}
        {...a4CanvasExtraProps}
        style={{ padding: PAGE_PADDING_VAR, lineHeight: LINE_HEIGHT_VAR, ...r2FontStyleVars }}
      >
        <header
          {...headerClickProps}
          className={headerClickProps.className}
          style={{
            borderTop: `0.75pt solid ${accent}`,
            borderBottom: `1.5pt solid ${accent}`,
            paddingTop: '8px',
            paddingBottom: HEADER_BOTTOM_BREATH_VAR,
          }}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <NameTag
                data-resume-heading={thumbHeadingAttr}
                className="font-bold"
                style={{
                  fontSize: 'calc(var(--rs-fs-name) * 1.136)',
                  lineHeight: 1.15,
                  letterSpacing: isLatinName ? '0.04em' : '0',
                  color: paletteTokens.ink,
                  ...HEADING_FONT_STYLE,
                }}
              >
                {displayFullName}
              </NameTag>
              {displayHeadline && (
                <p
                  className="mt-1 font-medium"
                  style={{
                    fontSize: 'var(--rs-fs-headline)',
                    color: accent,
                    letterSpacing: isPureLatinText(displayHeadline) ? '0.02em' : '0',
                  }}
                >
                  {displayHeadline}
                </p>
              )}
              {contactItems.length > 0 && (
                <div
                  className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums"
                  style={{ fontSize: 'var(--rs-fs-meta)', color: '#475569' }}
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
              <ResumeAvatar ctx={ctx} alt={displayFullName} sizePx={64} />
            ) : null}
          </div>
        </header>

        <div
          data-resume-flow-column="main"
          className="flex flex-col"
          style={{ marginTop: FLOW_TOP_MT12_VAR, gap: 'var(--rs-gap-sec)' }}
        >
          {orderedActiveSections.map((sectionKey, sectionIndex) => {
            const rawLabel = labels[sectionKey];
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
                className={`grid grid-cols-[24mm_1fr] items-start gap-4 border-t first:border-t-0 ${
                  isShortRow ? 'resume-print-block break-inside-avoid ' : ''
                }${secClick.className || ''}`.trim()}
                style={{
                  borderColor: `${accent}24`,
                  paddingTop: sectionIndex === 0 ? 0 : RAIL_ROW_PT_VAR,
                }}
              >
                <div className="pr-1">
                  <div className="mb-1 h-[1.5px] w-5" style={{ backgroundColor: accent }} />
                  <SectionTitleTag
                    data-resume-section-title="true"
                    data-resume-heading={thumbHeadingAttr}
                    className="font-bold leading-snug"
                    style={{
                      fontSize: 'var(--rs-fs-sec)',
                      color: paletteTokens.ink,
                      letterSpacing: isPureLatinText(rawLabel) ? '0.03em' : '0',
                      ...HEADING_FONT_STYLE,
                    }}
                  >
                    <RailSectionLabel label={rawLabel} locale={effectiveLocale} />
                  </SectionTitleTag>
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
  if (!hasSlots && manifest.layoutVariant === 'deedy-modern') {
    const { lightPart, boldPart } = splitNameForDeedy(displayFullName);
    const shouldBalanceSummaryLeft =
      hasSectionData('summary') &&
      doc.education.length <= 2 &&
      effectiveSummaryText.length <= 280;
    const baseLeftSections = orderedActiveSections.filter(
      (k) => k === 'education' || k === 'skills' || k === 'certifications'
    );
    const leftSections = shouldBalanceSummaryLeft
      ? (['summary', ...baseLeftSections] as ResumeSectionKey[])
      : baseLeftSections;
    const rightSections = orderedActiveSections.filter(
      (k) =>
        k === 'experience' ||
        k === 'projects' ||
        (!shouldBalanceSummaryLeft && k === 'summary')
    );

    return (
      <A4PageCanvas
        manifest={manifest}
        docId={doc.id}
        layout={doc.layout}
        accentColor={accent}
        contentKey={contentKey}
        sheetRef={resolvedSheetRef}
        onPhysicalMetricsChange={onPhysicalMetricsChange}
        {...a4CanvasExtraProps}
        style={{ padding: PAGE_PADDING_VAR, lineHeight: LINE_HEIGHT_VAR, ...r2FontStyleVars }}
      >
        <header
          {...headerClickProps}
          className={`border-b ${headerClickProps.className || ''}`.trim()}
          style={{
            borderColor: `${accent}35`,
            paddingBottom: 'calc(8px + var(--rs-header-pb-extra, 0px))',
          }}
        >
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <NameTag
                data-resume-heading={thumbHeadingAttr}
                style={{
                  fontSize: 'calc(var(--rs-fs-name) * 1.09)',
                  lineHeight: 1.15,
                  letterSpacing: '0',
                  ...HEADING_FONT_STYLE,
                }}
              >
                {lightPart ? (
                  <span className="font-normal" style={{ color: '#1E293B' }}>
                    {lightPart}
                  </span>
                ) : null}
                <span className="font-bold" style={{ color: '#0F172A' }}>
                  {boldPart}
                </span>
              </NameTag>
              {displayHeadline && (
                <p
                  className="mt-0.5 font-medium"
                  style={{ fontSize: 'var(--rs-fs-meta)', color: accent }}
                >
                  {displayHeadline}
                </p>
              )}
              {contactItems.length > 0 && (
                <div
                  className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono tabular-nums"
                  style={{ fontSize: 'var(--rs-fs-meta)', color: '#475569' }}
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
              <ResumeAvatar ctx={ctx} alt={displayFullName} sizePx={58} />
            ) : null}
          </div>
        </header>

        <div
          className="grid gap-5"
          style={{
            marginTop: FLOW_TOP_MT10_VAR,
            gridTemplateColumns: 'var(--rs-deedy-left-col, 30%) 1fr',
            alignItems: 'var(--rs-split-align, start)',
          }}
        >
          <aside
            data-resume-flow-column="sidebar"
            className="flex flex-col border-r pr-4"
            style={{
              gap: 'var(--rs-sidebar-section-gap, var(--rs-gap-sec))',
              borderColor: `${accent}20`,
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
                  <SectionHeading title={labels[sectionKey]} sectionKey={sectionKey} ctx={ctx} />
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
                  <SectionHeading title={labels[sectionKey]} sectionKey={sectionKey} ctx={ctx} />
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
  if (!hasSlots && manifest.layoutVariant === 'atelier-swiss') {
    const hasSummarySection = orderedActiveSections.includes('summary') && hasSummaryText;
    const tagline = ctx.redactText(effectiveSummaryText).trim();
    const conciseTagline =
      !hasSummarySection && tagline
        ? tagline.length > 88
          ? `${tagline.slice(0, 88)}…`
          : tagline
        : '';

    const swissColTwo = [phoneDisplay, emailDisplay].filter(Boolean);
    const swissColThree = [displayLocation, displayYoe, ...linkContactItems].filter(Boolean);

    return (
      <A4PageCanvas
        manifest={manifest}
        docId={doc.id}
        layout={doc.layout}
        accentColor={accent}
        contentKey={contentKey}
        sheetRef={resolvedSheetRef}
        onPhysicalMetricsChange={onPhysicalMetricsChange}
        {...a4CanvasExtraProps}
        style={{ padding: PAGE_PADDING_VAR, lineHeight: LINE_HEIGHT_VAR, ...r2FontStyleVars }}
      >
        <header
          {...headerClickProps}
          data-atelier-swiss-header="3col"
          className={`grid grid-cols-[1fr_auto_auto] items-start gap-x-4 border-t-[2.5px] border-b ${headerClickProps.className || ''}`.trim()}
          style={{
            borderTopColor: accent,
            borderBottomColor: '#CBD5E1',
            paddingTop: 'calc(10px + var(--rs-header-pb-extra, 0px) * 0.35)',
            paddingBottom: 'calc(10px + var(--rs-header-pb-extra, 0px) * 0.65)',
          }}
        >
          <div className="min-w-0 pr-1">
            <NameTag
              data-resume-heading={thumbHeadingAttr}
              className="font-bold"
              style={{
                fontSize: 'calc(var(--rs-fs-name) * 1.136)',
                lineHeight: 1.12,
                letterSpacing: '0',
                color: paletteTokens.ink,
                ...HEADING_FONT_STYLE,
              }}
            >
              {displayFullName}
            </NameTag>
            {displayHeadline && (
              <p
                className="mt-0.5 font-semibold"
                style={{ fontSize: 'var(--rs-fs-headline)', color: accent }}
              >
                {displayHeadline}
              </p>
            )}
            {conciseTagline && (
              <p
                data-atelier-header-tagline="true"
                className="mt-1.5 border-l-2 pl-2"
                style={{
                  fontSize: 'var(--rs-fs-meta)',
                  borderColor: `${accent}45`,
                  color: '#475569',
                }}
              >
                {conciseTagline}
              </p>
            )}
          </div>

          {swissColTwo.length > 0 ? (
            <div
              className="space-y-0.5 border-l pl-3 font-mono tabular-nums"
              style={{
                borderColor: '#E2E8F0',
                fontSize: 'var(--rs-fs-meta)',
                color: '#475569',
              }}
            >
              {swissColTwo.map((item, idx) => (
                <div key={idx} className="whitespace-nowrap">
                  {item}
                </div>
              ))}
            </div>
          ) : (
            <div />
          )}

          <div className="flex items-start justify-end gap-2.5 border-l pl-3" style={{ borderColor: '#E2E8F0' }}>
            {swissColThree.length > 0 ? (
              <div
                className="space-y-0.5 text-right font-mono tabular-nums"
                style={{ fontSize: 'var(--rs-fs-meta)', color: '#475569' }}
              >
                {swissColThree.map((item, idx) => (
                  <div key={idx} className="whitespace-nowrap">
                    {item}
                  </div>
                ))}
              </div>
            ) : null}
            {showAvatarNow ? (
              <ResumeAvatar ctx={ctx} alt={displayFullName} sizePx={56} />
            ) : null}
          </div>
        </header>

        <div
          data-resume-flow-column="main"
          className="flex flex-col"
          style={{ marginTop: FLOW_TOP_MT12_VAR, gap: 'var(--rs-gap-sec)' }}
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
                className={`grid grid-cols-[28mm_1fr] items-baseline gap-4 border-t first:border-t-0 ${
                  isShortRow ? 'resume-print-block break-inside-avoid ' : ''
                }${secClick.className || ''}`.trim()}
                style={{
                  borderColor: '#E2E8F0',
                  paddingTop: index === 0 ? 0 : RAIL_ROW_PT_VAR,
                }}
              >
                <div className="flex items-start gap-1.5 pr-1">
                  <span
                    className="mt-[2px] shrink-0 font-mono font-semibold leading-none tabular-nums select-none"
                    style={{ fontSize: '10.5px', color: '#64748B' }}
                    aria-hidden="true"
                  >
                    {numLabel}
                  </span>
                  <SectionTitleTag
                    data-resume-section-title="true"
                    data-resume-heading={thumbHeadingAttr}
                    className="font-bold leading-snug"
                    style={{
                      fontSize: 'var(--rs-fs-sec)',
                      color: paletteTokens.ink,
                      letterSpacing: '0',
                      ...HEADING_FONT_STYLE,
                    }}
                  >
                    <RailSectionLabel label={labels[sectionKey]} locale={effectiveLocale} />
                  </SectionTitleTag>
                </div>
                <div className="min-w-0">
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
  if (!hasSlots && manifest.layoutVariant === 'executive-ivory') {
    return (
      <A4PageCanvas
        manifest={manifest}
        docId={doc.id}
        layout={doc.layout}
        accentColor={accent}
        contentKey={contentKey}
        sheetRef={resolvedSheetRef}
        onPhysicalMetricsChange={onPhysicalMetricsChange}
        {...a4CanvasExtraProps}
        style={{ padding: '0', lineHeight: LINE_HEIGHT_VAR, ...r2FontStyleVars }}
      >
        <header
          {...headerClickProps}
          className={`resume-print-ink-safe-banner px-8 ${headerClickProps.className || ''}`.trim()}
          style={{
            backgroundColor: '#FBF8F3',
            backgroundImage: `linear-gradient(180deg, ${paletteTokens.softBg} 0%, #FBF8F3 100%)`,
            borderBottom: `3px double ${accent}`,
            paddingTop: 'calc(16px + var(--rs-header-pb-extra, 0px) * 0.75)',
            paddingBottom: 'calc(12px + var(--rs-header-pb-extra, 0px))',
          }}
        >
          <div className="flex items-center justify-between gap-4">
            {showAvatarNow ? <div className="w-[62px] shrink-0" aria-hidden="true" /> : null}
            <div className="min-w-0 flex-1 text-center">
              <NameTag
                data-resume-heading={thumbHeadingAttr}
                className="font-bold"
                style={{
                  fontSize: 'calc(var(--rs-fs-name) * 1.136)',
                  lineHeight: 1.16,
                  letterSpacing: isLatinName ? '0.06em' : '0',
                  color: paletteTokens.ink,
                  ...HEADING_FONT_STYLE,
                }}
              >
                {displayFullName}
              </NameTag>
              {displayHeadline && (
                <p
                  className="mt-1 font-semibold"
                  style={{
                    fontSize: 'var(--rs-fs-headline)',
                    color: accent,
                    letterSpacing: isPureLatinText(displayHeadline) ? '0.03em' : '0',
                  }}
                >
                  {displayHeadline}
                </p>
              )}
              {contactItems.length > 0 && (
                <div
                  className="mt-1.5 flex flex-wrap justify-center gap-x-3 gap-y-0.5 tabular-nums"
                  style={{ fontSize: 'var(--rs-fs-meta)', color: '#475569' }}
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

        <div style={{ padding: BANNER_BODY_PADDING_VAR }}>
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
                  <SectionHeading title={labels[sectionKey]} sectionKey={sectionKey} ctx={ctx} />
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
  if (!hasSlots && manifest.layoutVariant === 'kinetic-tech') {
    return (
      <A4PageCanvas
        manifest={manifest}
        docId={doc.id}
        layout={doc.layout}
        accentColor={accent}
        contentKey={contentKey}
        sheetRef={resolvedSheetRef}
        onPhysicalMetricsChange={onPhysicalMetricsChange}
        {...a4CanvasExtraProps}
        style={{ padding: '0', lineHeight: LINE_HEIGHT_VAR, ...r2FontStyleVars }}
      >
        <header
          {...headerClickProps}
          className={`resume-print-ink-safe-banner px-7 ${headerClickProps.className || ''}`.trim()}
          style={{
            backgroundColor: paletteTokens.ink,
            backgroundImage: `linear-gradient(125deg, #090F1D 0%, ${paletteTokens.ink} 68%, ${accent} 145%)`,
            borderBottom: `2.5px solid ${accent}`,
            color: '#FFFFFF',
            paddingTop: 'calc(12px + var(--rs-header-pb-extra, 0px) * 0.6)',
            paddingBottom: 'calc(12px + var(--rs-header-pb-extra, 0px) * 0.9)',
          }}
        >
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <NameTag
                  data-resume-heading={thumbHeadingAttr}
                  className="font-bold text-white"
                  style={{
                    fontSize: 'calc(var(--rs-fs-name) * 1.09)',
                    lineHeight: 1.16,
                    letterSpacing: '0',
                    ...HEADING_FONT_STYLE,
                  }}
                >
                  {displayFullName}
                </NameTag>
                {displayHeadline && (
                  <span
                    className="font-medium"
                    style={{
                      fontSize: 'var(--rs-fs-headline)',
                      color: 'rgba(255,255,255,0.86)',
                    }}
                  >
                    {displayHeadline}
                  </span>
                )}
              </div>

              {contactItems.length > 0 && (
                <div
                  className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums"
                  style={{ fontSize: 'var(--rs-fs-meta)', color: 'rgba(255,255,255,0.82)' }}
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
              <ResumeAvatar ctx={ctx} alt={displayFullName} sizePx={56} inverted />
            ) : null}
          </div>
        </header>

        <div style={{ padding: BANNER_BODY_PADDING_VAR }}>
          <div
            data-resume-flow-column="main"
            className="flex flex-col"
            style={{ gap: 'var(--rs-gap-sec)' }}
          >
            {orderedActiveSections.map((sectionKey) => {
              const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));
              const showTechAxis = sectionKey === 'experience' || sectionKey === 'projects';
              return (
                <section
                  key={sectionKey}
                  data-resume-section={sectionKey}
                  {...secClick}
                  className={secClick.className}
                >
                  <SectionHeading title={labels[sectionKey]} sectionKey={sectionKey} ctx={ctx} />
                  <div
                    data-kinetic-axis-body={showTechAxis ? 'true' : undefined}
                    className={showTechAxis ? 'border-l-[1.5px] pl-3' : undefined}
                    style={showTechAxis ? { borderColor: `${accent}35` } : undefined}
                  >
                    <SectionBody
                      sectionKey={sectionKey}
                      ctx={ctx}
                      matrixSkills={sectionKey === 'skills'}
                    />
                  </div>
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
    const isInkSidebar = manifest.layoutVariant === 'sidebar-ink';
    const sidebarWidth = `var(--rs-sidebar-w, ${manifest.sidebarWidthMm || 48}mm)`;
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
        sheetRef={resolvedSheetRef}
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
          data-sidebar-side={manifest.sidebarSide || 'left'}
          className="resume-print-ink-safe-sidebar flex flex-col border-r"
          style={
            isInkSidebar
              ? {
                  backgroundColor: '#F4F7FB',
                  borderLeft: `3.5mm solid ${accent}`,
                  borderRightColor: '#E2E8F0',
                  color: '#0F172A',
                  gap: 'var(--rs-sidebar-section-gap, var(--rs-gap-sec))',
                  paddingTop: 'var(--rs-pad-y)',
                  paddingBottom: 'var(--rs-pad-y)',
                  paddingLeft: '14px',
                  paddingRight: '14px',
                }
              : {
                  backgroundColor: '#F8FAFC',
                  borderRightColor: '#E2E8F0',
                  color: '#0F172A',
                  gap: 'var(--rs-sidebar-section-gap, var(--rs-gap-sec))',
                  paddingTop: 'var(--rs-pad-y)',
                  paddingBottom: 'var(--rs-pad-y)',
                  paddingLeft: '14px',
                  paddingRight: '14px',
                }
          }
        >
          <header
            {...headerClickProps}
            className={`border-b ${headerClickProps.className || ''}`.trim()}
            style={{
              borderColor: isInkSidebar ? `${accent}45` : '#CBD5E1',
              paddingBottom: HEADER_BOTTOM_BREATH_VAR,
            }}
          >
            {showAvatarNow ? (
              <div className="mb-2">
                <ResumeAvatar ctx={ctx} alt={displayFullName} sizePx={56} />
              </div>
            ) : null}
            <NameTag
              data-resume-heading={thumbHeadingAttr}
              className="font-bold"
              style={{
                fontSize: 'calc(var(--rs-fs-name) * 0.955)',
                lineHeight: 1.2,
                letterSpacing: '0',
                color: '#0F172A',
                ...HEADING_FONT_STYLE,
              }}
            >
              {displayFullName}
            </NameTag>
            {displayHeadline && (
              <p
                className="mt-1 font-semibold"
                style={{
                  fontSize: 'var(--rs-fs-meta)',
                  lineHeight: 'var(--rs-snug-lh, 1.375)',
                  color: accent,
                }}
              >
                {displayHeadline}
              </p>
            )}
            <div
              className="mt-2 flex flex-col tabular-nums"
              style={{
                gap: 'calc(2px + var(--rs-elastic-bullet-gap-extra, 0px) * 0.65)',
                fontSize: 'var(--rs-fs-meta)',
                lineHeight: 'var(--rs-snug-lh, 1.375)',
                color: '#475569',
              }}
            >
              {contactItems.map((item, idx) => (
                <div key={idx} className="break-words">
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
                className={secClick.className}
              >
                <SectionHeading title={labels[sectionKey]} sectionKey={sectionKey} ctx={ctx} />
                <SectionBody sectionKey={sectionKey} ctx={ctx} compact />
              </section>
            );
          })}
        </aside>

        <div
          data-resume-flow-column="main"
          className="flex min-w-0 flex-col"
          style={{
            gap: 'var(--rs-gap-sec)',
            paddingTop: 'var(--rs-pad-y)',
            paddingBottom: 'var(--rs-pad-y)',
            paddingLeft: 'calc(20px + var(--rs-elastic-sidebar-main-px-extra, 0px))',
            paddingRight: 'calc(20px + var(--rs-elastic-sidebar-main-px-extra, 0px))',
          }}
        >
          {!isInkSidebar && hasSectionData('summary') && hasSummaryText ? (
            <section
              data-resume-section="summary"
              data-biz-summary-bar="true"
              {...getCanvasClickProps(ctx, 'basics')}
              className={`border-l-[2.5px] pl-3 py-0.5 ${onSelectCanvasBlock ? 'canvas-interactive-block' : ''}`.trim()}
              style={{ borderColor: accent }}
            >
              <div
                data-resume-section-title="true"
                className="mb-0.5 font-bold"
                style={{
                  fontSize: 'var(--rs-fs-sec)',
                  color: accent,
                  letterSpacing: isPureLatinText(labels.summary) ? '0.06em' : '0',
                  ...HEADING_FONT_STYLE,
                }}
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
                <SectionHeading title={labels[sectionKey]} sectionKey={sectionKey} ctx={ctx} />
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
  const isSwissGrid = manifest.layoutVariant === 'swiss-grid';
  const isExecSerif = manifest.layoutVariant === 'executive-serif';
  const isAcademicCv = manifest.layoutVariant === 'academic-cv';
  const isBannerShell = manifest.shell === 'banner';

  const headerNameFontSize = isMbbHeader
    ? 'calc(var(--rs-fs-name) * 0.955)'
    : isSwissGrid
      ? 'calc(var(--rs-fs-name) * 1.136)'
      : isRibbonHeader || isExecSerif || isAiHeader
        ? 'calc(var(--rs-fs-name) * 1.09)'
        : isCampusBar || isAcademicCv
          ? 'calc(var(--rs-fs-name) * 1.045)'
          : 'var(--rs-fs-name)';

  const globalTaggedContacts = [
    phoneDisplay ? { tag: 'TEL', val: phoneDisplay } : null,
    emailDisplay ? { tag: 'EMAIL', val: emailDisplay } : null,
    displayLocation ? { tag: 'LOC', val: displayLocation } : null,
    displayYoe ? { tag: 'EXP', val: displayYoe } : null,
    ...linkContactItems.map((link) => ({ tag: 'WEB', val: link })),
  ].filter((item): item is { tag: string; val: string } => Boolean(item));

  const splitRightSections = orderedActiveSections.filter(
    (k) => k === 'skills' || k === 'education' || k === 'certifications'
  );

  return (
    <A4PageCanvas
      manifest={manifest}
      docId={doc.id}
      layout={doc.layout}
      accentColor={accent}
      contentKey={contentKey}
      sheetRef={resolvedSheetRef}
      onPhysicalMetricsChange={onPhysicalMetricsChange}
      {...a4CanvasExtraProps}
      style={{
        padding: isBannerShell ? '0' : PAGE_PADDING_VAR,
        lineHeight: LINE_HEIGHT_VAR,
        ...r2FontStyleVars,
      }}
    >
      {isCampusBar ? (
        <div className="w-full" style={{ height: '2.5px', backgroundColor: accent }} />
      ) : null}

      <header
        {...headerClickProps}
        className={`${
          isRibbonHeader
            ? 'border-b px-7'
            : isGlobalBanner
              ? 'border-b px-7'
              : isCampusBar
                ? 'border-b px-7'
                : isAiHeader
                  ? 'border-b pl-3'
                  : isMbbHeader
                    ? 'text-center'
                    : isSwissGrid
                      ? ''
                      : isCenteredHeader
                        ? 'text-center border-b'
                        : 'border-b-[1.5px]'
        } ${headerClickProps.className || ''}`.trim()}
        style={
          isRibbonHeader
            ? {
                borderTop: `3px solid ${accent}`,
                borderBottomColor: '#CBD5E1',
                backgroundColor: '#FFFFFF',
                paddingTop: 'calc(14px + var(--rs-header-pb-extra, 0px) * 0.5)',
                paddingBottom: HEADER_BOTTOM_BREATH_VAR,
              }
            : isGlobalBanner
              ? {
                  borderTop: `3px solid ${accent}`,
                  borderBottomColor: '#CBD5E1',
                  backgroundColor: '#FFFFFF',
                  paddingTop: 'calc(14px + var(--rs-header-pb-extra, 0px) * 0.5)',
                  paddingBottom: HEADER_BOTTOM_BREATH_VAR,
                }
              : isCampusBar
                ? {
                    borderBottomColor: '#CBD5E1',
                    paddingTop: 'calc(12px + var(--rs-header-pb-extra, 0px) * 0.5)',
                    paddingBottom: HEADER_BOTTOM_BREATH_VAR,
                  }
                : isAiHeader
                  ? {
                      borderLeft: `2.5px solid ${accent}`,
                      borderBottomColor: '#E2E8F0',
                      paddingBottom: HEADER_BOTTOM_BREATH_VAR,
                    }
                  : isMbbHeader
                    ? {
                        borderBottom: '1.5px solid #000000',
                        paddingBottom: 'calc(8px + var(--rs-header-pb-extra, 0px) * 0.75)',
                      }
                    : isSwissGrid
                      ? {
                          borderBottom: '2px solid #111827',
                          paddingBottom: HEADER_BOTTOM_BREATH_VAR,
                        }
                      : {
                          borderColor: accent,
                          paddingBottom: HEADER_BOTTOM_BREATH_VAR,
                        }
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
                <NameTag
                  data-resume-heading={thumbHeadingAttr}
                  className={isSwissGrid ? 'font-extrabold' : 'font-bold'}
                  style={{
                    fontSize: headerNameFontSize,
                    lineHeight: 1.18,
                    letterSpacing: isLatinName && isCenteredHeader ? '0.04em' : '0',
                    color: isMbbHeader ? '#000000' : '#0F172A',
                    ...HEADING_FONT_STYLE,
                  }}
                >
                  {displayFullName}
                </NameTag>
                {displayHeadline && (
                  <p
                    className="mt-0.5 font-semibold"
                    style={{
                      color: isMbbHeader ? '#111111' : isSwissGrid ? '#334155' : accent,
                      fontSize: 'var(--rs-fs-headline)',
                    }}
                  >
                    {displayHeadline}
                  </p>
                )}
              </div>

              {!isCenteredHeader && !isGlobalBanner && contactItems.length > 0 && (
                <div
                  className={cx(
                    'flex max-w-[64%] flex-col items-end gap-y-0.5 text-end tabular-nums'
                  )}
                  style={{
                    fontSize: 'var(--rs-fs-meta)',
                    color: 'var(--sheet-muted)',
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
                    <div className="flex flex-wrap justify-end gap-x-3 gap-y-0.5 font-mono">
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

            {isGlobalBanner && globalTaggedContacts.length > 0 && (
              <div
                className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-0.5 tabular-nums"
                style={{ fontSize: 'var(--rs-fs-meta)', color: '#334155' }}
              >
                {globalTaggedContacts.map((item, idx) => (
                  <span key={idx} className="inline-flex items-baseline gap-1 whitespace-nowrap">
                    <span
                      className="font-mono font-semibold"
                      style={{ fontSize: '10.5px', color: '#64748B', letterSpacing: '0.04em' }}
                    >
                      {item.tag}
                    </span>
                    <span>{item.val}</span>
                  </span>
                ))}
              </div>
            )}

            {isCenteredHeader && contactItems.length > 0 && (
              <div
                className="mt-1.5 flex flex-wrap justify-center gap-x-3 gap-y-0.5 tabular-nums"
                style={{
                  fontSize: 'var(--rs-fs-meta)',
                  color: isMbbHeader ? '#000000' : '#475569',
                }}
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
            <ResumeAvatar ctx={ctx} alt={displayFullName} sizePx={58} />
          ) : null}
        </div>
      </header>

      <div style={isBannerShell ? { padding: BANNER_BODY_PADDING_VAR } : undefined}>
        {hasSlots ? (
          <div data-resume-flow-column="main" className="flex flex-col" style={{ marginTop: FLOW_TOP_MT10_VAR, gap: 'var(--rs-gap-sec)' }}>
            {doc.layout.sectionSlots?.map(({ ref, visible }) => {
              if (!visible) return null;
              const id = ref.slice(ref.indexOf(':') + 1);
              if (ref.startsWith('block:')) {
                const block = doc.extensionBlocks?.find((candidate) => candidate.id === id);
                return block ? <ExtensionSection key={ref} block={block} ctx={ctx} /> : null;
              }
              if (ref.startsWith('custom:')) return <CustomSectionsList key={ref} ctx={ctx} customId={id} />;
              if (!ref.startsWith('core:') || !hasSectionContent(id)) return null;
              return (
                <section key={ref} data-resume-section={id} {...getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(id))}>
                  <SectionHeading title={labels[id]} sectionKey={id} ctx={ctx} />
                  <SectionBody sectionKey={id} ctx={ctx} />
                </section>
              );
            })}
          </div>
        ) : isSwissGrid ? (
          <div
            data-resume-flow-column="main"
            className="flex flex-col"
            style={{ marginTop: FLOW_TOP_MT12_VAR, gap: 'var(--rs-gap-sec)' }}
          >
            {orderedActiveSections.map((sectionKey, sectionIndex) => {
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
                  className={`grid grid-cols-[28mm_1fr] items-baseline gap-4 border-t first:border-t-0${
                    isShortSwissRow ? ' resume-print-block break-inside-avoid' : ''
                  } ${secClick.className || ''}`.trim()}
                  style={{
                    borderColor: '#E2E8F0',
                    paddingTop: sectionIndex === 0 ? 0 : RAIL_ROW_PT_VAR,
                  }}
                >
                  <SectionTitleTag
                    data-resume-heading={thumbHeadingAttr}
                    className="font-bold leading-snug"
                    style={{
                      color: '#111827',
                      fontSize: 'var(--rs-fs-sec)',
                      letterSpacing: '0',
                      ...HEADING_FONT_STYLE,
                    }}
                  >
                    <RailSectionLabel label={labels[sectionKey]} locale={effectiveLocale} />
                  </SectionTitleTag>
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
            className={splitRightSections.length > 0 ? 'grid gap-4' : undefined}
            style={{
              marginTop: 'calc(12px + var(--rs-header-pb-extra, 0px) * 1.5)',
              ...(splitRightSections.length > 0
                ? {
                    gridTemplateColumns: `1fr var(--rs-sidebar-w, ${manifest.sidebarWidthMm || 46}mm)`,
                    alignItems: 'var(--rs-split-align, start)',
                  }
                : {}),
            }}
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
                      <SectionHeading title={labels[sectionKey]} sectionKey={sectionKey} ctx={ctx} />
                      <SectionBody sectionKey={sectionKey} ctx={ctx} />
                    </section>
                  );
                })}
              <CustomSectionsList ctx={ctx} />
            </div>
            {splitRightSections.length > 0 ? (
              <aside
                data-resume-flow-column="sidebar"
                data-sidebar-side={manifest.sidebarSide || 'right'}
                className="resume-print-ink-safe-sidebar flex flex-col rounded-md border"
                style={{
                  gap: 'var(--rs-sidebar-section-gap, var(--rs-gap-sec))',
                  padding: 'calc(10px + var(--rs-header-pb-extra, 0px) * 0.5)',
                  borderColor: '#E2E8F0',
                  backgroundColor: '#F8FAFC',
                }}
              >
                {splitRightSections.map((sectionKey) => {
                  if (!hasSectionData(sectionKey)) return null;
                  const secClick = getCanvasClickProps(ctx, mapSectionKeyToCanvasTarget(sectionKey));
                  return (
                    <section
                      key={sectionKey}
                      data-resume-section={sectionKey}
                      {...secClick}
                      className={secClick.className}
                    >
                      <SectionHeading title={labels[sectionKey]} sectionKey={sectionKey} ctx={ctx} />
                      <SectionBody sectionKey={sectionKey} ctx={ctx} compact />
                    </section>
                  );
                })}
              </aside>
            ) : null}
          </div>
        ) : (
          <div
            data-resume-flow-column="main"
            className="flex flex-col"
            style={{
              marginTop: isBannerShell ? undefined : FLOW_TOP_MT10_VAR,
              gap: 'var(--rs-gap-sec)',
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
                  <SectionHeading title={labels[sectionKey]} sectionKey={sectionKey} ctx={ctx} />
                  <SectionBody
                    sectionKey={sectionKey}
                    ctx={ctx}
                    borderlessSkills={
                      manifest.layoutVariant === 'ai-matrix' && sectionKey === 'skills'
                    }
                  />
                </section>
              );
            })}
            <CustomSectionsList ctx={ctx} />
          </div>
        )}
      </div>
    </A4PageCanvas>
  );
});

ResumeSheetRenderer.displayName = 'ResumeSheetRenderer';
