import type React from 'react';
import type { LayoutPreferences } from '../../core/resumeSchema';
import { getTemplateById, type TemplateLayoutVariant } from '../templateCatalog';
import { resolveFontStack, resolvePaletteByHex } from '../designTokens';

export type TemplateShellKind = 'single' | 'sidebar' | 'banner' | 'split';

export type SidebarBgMode = 'accent' | 'tinted' | 'neutral';

export type TemplateFontFamily = 'sans' | 'serif';

export type HeaderStyleKind =
  | 'standard'
  | 'centered'
  | 'ribbon'
  | 'global-banner'
  | 'campus-bar'
  | 'ai-accent'
  | 'mbb-centered'
  | 'sidebar-card'
  | 'editorial-monograph'
  | 'deedy-split-weight'
  | 'atelier-asymmetric'
  | 'ivory-boardroom'
  | 'kinetic-banner';

export type SectionTitleStyleKind =
  | 'underline'
  | 'scholar-ruled'
  | 'executive-double'
  | 'tech-modular'
  | 'geek-pill'
  | 'timeline-dot'
  | 'ai-bar'
  | 'mbb-caps'
  | 'campus-dot'
  | 'bilingual-bold'
  | 'swiss-rail'
  | 'editorial-rail'
  | 'deedy-caps'
  | 'atelier-numbered'
  | 'ivory-ruled'
  | 'kinetic-axis';

export interface TemplateRenderTokens {
  defaultAccent: string;
  pagePadXMm: number;
  pagePadYMm: number;
  accentSoftHexAlpha: string;
  accentBorderHexAlpha: string;
  swissLabelWidthMm?: number;
  numberedBullets?: boolean;
  timelineRail?: boolean;
  showSkillRibbon?: boolean;
  showCampusEducationHighlight?: boolean;
  defaultHeadingFont?: string;
  defaultBodyFont?: string;
}

export interface TemplateRenderManifest {
  id: string;
  layoutVariant: TemplateLayoutVariant;
  shell: TemplateShellKind;
  sidebarWidthMm?: number;
  sidebarSide?: 'left' | 'right';
  sidebarBgMode?: SidebarBgMode;
  fontFamily: TemplateFontFamily;
  headerStyle: HeaderStyleKind;
  sectionTitleStyle: SectionTitleStyleKind;
  tokens: TemplateRenderTokens;
}

export interface CompactAdjustments {
  level: number;
  /** 0..30: 渐进压缩上下页边距倍率（1.0 -> 0.65，底线 9.5mm） */
  padYMultiplier: number;
  padYFloorMm: number;
  /** 31..60: 渐进压缩板块与条目间距倍率（1.0 -> 0.60） */
  gapMultiplier: number;
  /** 61..85: 渐进收敛行高进度（0 -> 1，目标底线 1.28） */
  lineHeightProgress: number;
  lineHeightFloor: number;
  /** 86..100: 渐进微调正文字号倍率（1.0 -> 0.87，中文不低于 8.5pt ≈ 11.33px） */
  fontMultiplier: number;
  bodyFontFloorPx: number;
}

export interface DensityMetrics {
  padXMm: number;
  padYMm: number;
  pagePadding: string;
  sectionGapPx: number;
  itemGapPx: number;
  bulletGapPx: number;
  lineHeight: number;
}

export interface FontScaleMetrics {
  namePx: number;
  headlinePx: number;
  sectionPx: number;
  bodyPx: number;
  metaPx: number;
}

export interface AccentContrastPalette {
  accent: string;
  isLight: boolean;
  textOnAccent: string;
  subtleOnAccent: string;
  mutedOnAccent: string;
  dividerOnAccent: string;
}

const DEFAULT_TOKENS: TemplateRenderTokens = {
  defaultAccent: '#1E40AF',
  pagePadXMm: 15,
  pagePadYMm: 13.5,
  accentSoftHexAlpha: '14',
  accentBorderHexAlpha: '35',
};

/**
 * Layer 1 声明式模板渲染清单：与 RESUME_TEMPLATES 21 套模板 1:1 严格对齐，
 * 为 24 套出版色板、双字体切换、一键压缩一页及 5 套旗舰惊艳模板提供统一数据驱动契约。
 */
export const TEMPLATE_MANIFEST_LIST: TemplateRenderManifest[] = [
  {
    id: 'ats-standard',
    layoutVariant: 'classic-single',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'standard',
    sectionTitleStyle: 'underline',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#1E40AF' },
  },
  {
    id: 'campus-scholar',
    layoutVariant: 'scholar-ruled',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'standard',
    sectionTitleStyle: 'scholar-ruled',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#0F766E' },
  },
  {
    id: 'silicon-architect',
    layoutVariant: 'tech-modular',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'standard',
    sectionTitleStyle: 'tech-modular',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#0F172A' },
  },
  {
    id: 'bilingual-modern',
    layoutVariant: 'bilingual-dual',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'standard',
    sectionTitleStyle: 'bilingual-bold',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#0369A1' },
  },
  {
    id: 'sidebar-ink-pro',
    layoutVariant: 'sidebar-ink',
    shell: 'sidebar',
    sidebarWidthMm: 58,
    sidebarSide: 'left',
    sidebarBgMode: 'accent',
    fontFamily: 'sans',
    headerStyle: 'sidebar-card',
    sectionTitleStyle: 'underline',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#1E3A8A', pagePadXMm: 6, pagePadYMm: 6 },
  },
  {
    id: 'geek-sample-programmer',
    layoutVariant: 'geek-ribbon',
    shell: 'banner',
    fontFamily: 'sans',
    headerStyle: 'ribbon',
    sectionTitleStyle: 'geek-pill',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#0F766E' },
  },
  {
    id: 'product-growth-pro',
    layoutVariant: 'metric-split',
    shell: 'split',
    sidebarWidthMm: 58,
    sidebarSide: 'right',
    sidebarBgMode: 'tinted',
    fontFamily: 'sans',
    headerStyle: 'standard',
    sectionTitleStyle: 'underline',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#1D4ED8' },
  },
  {
    id: 'swiss-minimal',
    layoutVariant: 'swiss-grid',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'standard',
    sectionTitleStyle: 'swiss-rail',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#334155', swissLabelWidthMm: 36 },
  },
  {
    id: 'executive-slate-pro',
    layoutVariant: 'executive-serif',
    shell: 'single',
    fontFamily: 'serif',
    headerStyle: 'centered',
    sectionTitleStyle: 'executive-double',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#1E293B' },
  },
  {
    id: 'chinese-latex-clean',
    layoutVariant: 'timeline-dot',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'standard',
    sectionTitleStyle: 'timeline-dot',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#1D4ED8', timelineRail: true },
  },
  {
    id: 'academic-research-pro',
    layoutVariant: 'academic-cv',
    shell: 'single',
    fontFamily: 'serif',
    headerStyle: 'centered',
    sectionTitleStyle: 'underline',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#7C2D12', numberedBullets: true },
  },
  {
    id: 'global-bilingual-pro',
    layoutVariant: 'global-hybrid',
    shell: 'banner',
    fontFamily: 'sans',
    headerStyle: 'global-banner',
    sectionTitleStyle: 'bilingual-bold',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#0369A1' },
  },
  {
    id: 'ai-architect-pro',
    layoutVariant: 'ai-matrix',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'ai-accent',
    sectionTitleStyle: 'ai-bar',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#4338CA', showSkillRibbon: true },
  },
  {
    id: 'geek-pm-classic',
    layoutVariant: 'biz-card',
    shell: 'sidebar',
    sidebarWidthMm: 56,
    sidebarSide: 'left',
    sidebarBgMode: 'neutral',
    fontFamily: 'sans',
    headerStyle: 'sidebar-card',
    sectionTitleStyle: 'underline',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#0F172A', pagePadXMm: 6, pagePadYMm: 6 },
  },
  {
    id: 'finance-consulting-pro',
    layoutVariant: 'mbb-classic',
    shell: 'single',
    fontFamily: 'serif',
    headerStyle: 'mbb-centered',
    sectionTitleStyle: 'mbb-caps',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#111827' },
  },
  {
    id: 'campus-honors-pro',
    layoutVariant: 'campus-accent',
    shell: 'banner',
    fontFamily: 'sans',
    headerStyle: 'campus-bar',
    sectionTitleStyle: 'campus-dot',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#047857', showCampusEducationHighlight: true },
  },

  // ================= 5 套旗舰惊艳系列 Manifest =================
  {
    id: 'editorial-monograph-pro',
    layoutVariant: 'editorial-monograph',
    shell: 'single',
    fontFamily: 'serif',
    headerStyle: 'editorial-monograph',
    sectionTitleStyle: 'editorial-rail',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#1B365D',
      defaultHeadingFont: 'editorial-display',
      defaultBodyFont: 'humanist-sans',
    },
  },
  {
    id: 'deedy-modern-pro',
    layoutVariant: 'deedy-modern',
    shell: 'split',
    sidebarWidthMm: 58,
    sidebarSide: 'left',
    sidebarBgMode: 'tinted',
    fontFamily: 'sans',
    headerStyle: 'deedy-split-weight',
    sectionTitleStyle: 'deedy-caps',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#0F172A',
      pagePadXMm: 13.5,
      pagePadYMm: 12,
      defaultHeadingFont: 'neo-grotesk',
      defaultBodyFont: 'modern-sans',
    },
  },
  {
    id: 'atelier-swiss-pro',
    layoutVariant: 'atelier-swiss',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'atelier-asymmetric',
    sectionTitleStyle: 'atelier-numbered',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#334155',
      defaultHeadingFont: 'neo-grotesk',
      defaultBodyFont: 'modern-sans',
    },
  },
  {
    id: 'executive-ivory-pro',
    layoutVariant: 'executive-ivory',
    shell: 'banner',
    fontFamily: 'serif',
    headerStyle: 'ivory-boardroom',
    sectionTitleStyle: 'ivory-ruled',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#7F1D1D',
      defaultHeadingFont: 'classic-serif',
      defaultBodyFont: 'humanist-sans',
    },
  },
  {
    id: 'kinetic-tech-pro',
    layoutVariant: 'kinetic-tech',
    shell: 'banner',
    fontFamily: 'sans',
    headerStyle: 'kinetic-banner',
    sectionTitleStyle: 'kinetic-axis',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#1D4ED8',
      defaultHeadingFont: 'neo-grotesk',
      defaultBodyFont: 'modern-sans',
      timelineRail: true,
    },
  },
];

export const TEMPLATE_MANIFESTS: Record<string, TemplateRenderManifest> = Object.fromEntries(
  TEMPLATE_MANIFEST_LIST.map((manifest) => [manifest.id, manifest])
);

export function getTemplateManifest(templateId: string): TemplateRenderManifest {
  const direct = TEMPLATE_MANIFESTS[templateId];
  if (direct) return direct;
  const fallbackMeta = getTemplateById(templateId);
  return TEMPLATE_MANIFESTS[fallbackMeta.id] || TEMPLATE_MANIFEST_LIST[0];
}

export function getDensityMetrics(density: LayoutPreferences['density']): DensityMetrics {
  switch (density) {
    case 'compact':
      return {
        padXMm: 13,
        padYMm: 11,
        pagePadding: '11mm 13mm',
        sectionGapPx: 9,
        itemGapPx: 6,
        bulletGapPx: 2.5,
        lineHeight: 1.46,
      };
    case 'comfortable':
      return {
        padXMm: 16.5,
        padYMm: 15.5,
        pagePadding: '15.5mm 16.5mm',
        sectionGapPx: 15,
        itemGapPx: 11,
        bulletGapPx: 4.5,
        lineHeight: 1.62,
      };
    case 'standard':
    default:
      return {
        padXMm: 15,
        padYMm: 13.5,
        pagePadding: '13.5mm 15mm',
        sectionGapPx: 12,
        itemGapPx: 8.5,
        bulletGapPx: 3.5,
        lineHeight: 1.54,
      };
  }
}

export function getFontScaleMetrics(fontScale: LayoutPreferences['fontScale']): FontScaleMetrics {
  switch (fontScale) {
    case 'sm':
      return { namePx: 20, headlinePx: 12, sectionPx: 12.5, bodyPx: 11.5, metaPx: 10.8 };
    case 'lg':
      return { namePx: 24, headlinePx: 13.8, sectionPx: 13.8, bodyPx: 12.8, metaPx: 11.8 };
    case 'md':
    default:
      return { namePx: 22, headlinePx: 13, sectionPx: 13, bodyPx: 12, metaPx: 11.2 };
  }
}

/** 计算感知亮度，确保深浅主题色上的文字均满足高对比可读性 */
export function isLightAccentColor(hex: string): boolean {
  const clean = hex.replace(/^#/, '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.62;
}

export function resolveAccentPalette(accent: string): AccentContrastPalette {
  const isLight = isLightAccentColor(accent);
  return {
    accent,
    isLight,
    textOnAccent: isLight ? '#0F172A' : '#FFFFFF',
    subtleOnAccent: isLight ? 'rgba(15,23,42,0.78)' : 'rgba(255,255,255,0.84)',
    mutedOnAccent: isLight ? 'rgba(15,23,42,0.62)' : 'rgba(255,255,255,0.72)',
    dividerOnAccent: isLight ? 'rgba(15,23,42,0.16)' : 'rgba(255,255,255,0.22)',
  };
}

export function resolveSidebarBackdropStyle(
  manifest: TemplateRenderManifest,
  accent: string
): { backgroundColor: string; borderColor: string; borderWidthPx: number } {
  if (manifest.sidebarBgMode === 'accent') {
    return { backgroundColor: accent, borderColor: 'transparent', borderWidthPx: 0 };
  }
  if (manifest.sidebarBgMode === 'neutral') {
    return { backgroundColor: '#f8fafc', borderColor: '#e2e8f0', borderWidthPx: 1 };
  }
  if (manifest.sidebarBgMode === 'tinted') {
    return { backgroundColor: 'rgba(248, 250, 252, 0.72)', borderColor: '#e2e8f0', borderWidthPx: 1 };
  }
  return { backgroundColor: 'transparent', borderColor: 'transparent', borderWidthPx: 0 };
}

/**
 * 4 段可读底线压缩映射函数（compactLevel ∈ [0, 100]）：
 * - 0..30  ：渐进压缩上下页边距（padY 最多缩 35%，底线 9.5mm）
 * - 31..60 ：渐进压缩板块与条目间距（sectionGap / itemGap 最多缩 40%）
 * - 61..85 ：渐进微调行高（最低收敛至 1.28，绝不叠字）
 * - 86..100：渐进微调正文字号（倍率最低 0.87，保证中文不低于 8.5pt ≈ 11.33px）
 */
export function resolveCompactAdjustments(compactLevel: number): CompactAdjustments {
  const level = Number.isFinite(compactLevel)
    ? Math.max(0, Math.min(100, compactLevel))
    : 0;

  const padProgress = Math.min(1, level / 30);
  const gapProgress = level <= 30 ? 0 : Math.min(1, (level - 30) / 30);
  const lhProgress = level <= 60 ? 0 : Math.min(1, (level - 60) / 25);
  const fontProgress = level <= 85 ? 0 : Math.min(1, (level - 85) / 15);

  return {
    level,
    padYMultiplier: Number((1 - 0.35 * padProgress).toFixed(4)),
    padYFloorMm: 9.5,
    gapMultiplier: Number((1 - 0.4 * gapProgress).toFixed(4)),
    lineHeightProgress: Number(lhProgress.toFixed(4)),
    lineHeightFloor: 1.28,
    fontMultiplier: Number((1 - 0.13 * fontProgress).toFixed(4)),
    // 8.5pt at 96dpi = 8.5 * 96 / 72 = 11.333px
    bodyFontFloorPx: 11.33,
  };
}

export function getEffectiveDensityMetrics(
  density: LayoutPreferences['density'],
  compactLevel = 0
): DensityMetrics {
  const base = getDensityMetrics(density);
  const adj = resolveCompactAdjustments(compactLevel);
  if (adj.level <= 0) return base;

  const padYMm = Number(Math.max(adj.padYFloorMm, base.padYMm * adj.padYMultiplier).toFixed(2));
  const sectionGapPx = Number(Math.max(5, base.sectionGapPx * adj.gapMultiplier).toFixed(2));
  const itemGapPx = Number(Math.max(3.5, base.itemGapPx * adj.gapMultiplier).toFixed(2));
  const bulletGapPx = Number(Math.max(1.5, base.bulletGapPx * adj.gapMultiplier).toFixed(2));
  const lineHeight = Number(
    Math.max(
      adj.lineHeightFloor,
      base.lineHeight - (base.lineHeight - adj.lineHeightFloor) * adj.lineHeightProgress
    ).toFixed(3)
  );

  return {
    padXMm: base.padXMm,
    padYMm,
    pagePadding: `${padYMm}mm ${base.padXMm}mm`,
    sectionGapPx,
    itemGapPx,
    bulletGapPx,
    lineHeight,
  };
}

export function getEffectiveFontScaleMetrics(
  fontScale: LayoutPreferences['fontScale'],
  compactLevel = 0
): FontScaleMetrics {
  const base = getFontScaleMetrics(fontScale);
  const adj = resolveCompactAdjustments(compactLevel);
  if (adj.level <= 85) return base;

  const scale = adj.fontMultiplier;
  const bodyPx = Number(Math.max(adj.bodyFontFloorPx, base.bodyPx * scale).toFixed(2));
  const effectiveRatio = bodyPx / base.bodyPx;

  return {
    namePx: Number((base.namePx * effectiveRatio).toFixed(2)),
    headlinePx: Number((base.headlinePx * effectiveRatio).toFixed(2)),
    sectionPx: Number((base.sectionPx * effectiveRatio).toFixed(2)),
    bodyPx,
    metaPx: Number(Math.max(10, base.metaPx * effectiveRatio).toFixed(2)),
  };
}

export type TemplateLayoutCssInput = Pick<
  LayoutPreferences,
  'density' | 'fontScale' | 'accentColor' | 'headingFont' | 'bodyFont' | 'compactLevel'
>;

/**
 * 输出模板级 CSS 变量对象，供 A4PageCanvas 与 24 套色板 / 双字体 / 一键压缩引擎统一消费。
 */
export function buildTemplateCssVars(
  manifest: TemplateRenderManifest,
  layout: TemplateLayoutCssInput,
  accentOverride?: string | null
): Record<string, string> {
  const rawAccent = accentOverride || layout.accentColor || manifest.tokens.defaultAccent;
  const paletteTokens = resolvePaletteByHex(rawAccent);
  const accent = paletteTokens.accent;
  const compactLevel = layout.compactLevel ?? 0;
  const density = getEffectiveDensityMetrics(layout.density, compactLevel);
  const fontScale = getEffectiveFontScaleMetrics(layout.fontScale, compactLevel);
  const contrast = resolveAccentPalette(accent);
  const sidebarBackdrop = resolveSidebarBackdropStyle(manifest, accent);

  const headingFontId =
    layout.headingFont && layout.headingFont !== 'auto'
      ? layout.headingFont
      : manifest.tokens.defaultHeadingFont || 'auto';
  const bodyFontId =
    layout.bodyFont && layout.bodyFont !== 'auto'
      ? layout.bodyFont
      : manifest.tokens.defaultBodyFont || 'auto';

  const resolvedHeadingFont = resolveFontStack(headingFontId, manifest.fontFamily);
  const resolvedBodyFont = resolveFontStack(bodyFontId, manifest.fontFamily);

  return {
    '--rs-accent': accent,
    '--rs-accent-soft': paletteTokens.softBg,
    '--rs-ink': paletteTokens.ink,
    '--rs-accent-border': `${accent}${manifest.tokens.accentBorderHexAlpha}`,
    '--rs-accent-ink': contrast.textOnAccent,
    '--rs-font-heading': resolvedHeadingFont,
    '--rs-font-body': resolvedBodyFont,
    '--rs-font-family': resolvedBodyFont,
    '--rs-compact-level': String(Math.round(compactLevel)),
    '--rs-pad-x': `${density.padXMm}mm`,
    '--rs-pad-y': `${density.padYMm}mm`,
    '--rs-fs': `${fontScale.bodyPx}px`,
    '--rs-fs-meta': `${fontScale.metaPx}px`,
    '--rs-fs-sec': `${fontScale.sectionPx}px`,
    '--rs-fs-name': `${fontScale.namePx}px`,
    '--rs-fs-headline': `${fontScale.headlinePx}px`,
    '--rs-lh': String(density.lineHeight),
    '--rs-gap-sec': `${density.sectionGapPx}px`,
    '--rs-gap-item': `${density.itemGapPx}px`,
    '--rs-gap-bullet': `${density.bulletGapPx}px`,
    '--rs-sidebar-w': `${manifest.sidebarWidthMm ?? 0}mm`,
    '--rs-sidebar-bg': sidebarBackdrop.backgroundColor,
    '--rs-sidebar-border': sidebarBackdrop.borderColor,
    '--rs-sidebar-border-w': `${sidebarBackdrop.borderWidthPx}px`,
  };
}

export function buildTemplateInlineStyle(
  manifest: TemplateRenderManifest,
  layout: TemplateLayoutCssInput,
  accentOverride?: string | null
): React.CSSProperties {
  return buildTemplateCssVars(manifest, layout, accentOverride) as React.CSSProperties;
}
