import type React from 'react';
import type { LayoutPreferences, ResumeDocument } from '../../core/resumeSchema';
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

export type TechStackDisplayStyle = 'hidden' | 'inline-slash' | 'compact-pills';

export interface TemplateRenderTokens {
  defaultAccent: string;
  pagePadXMm: number;
  pagePadYMm: number;
  accentSoftHexAlpha: string;
  accentBorderHexAlpha: string;
  techStackStyle: TechStackDisplayStyle;
  swissLabelWidthMm?: number;
  lineHeightOverride?: number;
  numberedBullets?: boolean;
  academicPublicationNumbering?: boolean;
  timelineRail?: boolean;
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

export interface ElasticExpandAdjustments {
  level: number;
  /** 维度 1（0..65 主力）：板块间距倍率 1 -> 2.15（硬上限 24px） */
  sectionGapMultiplier: number;
  sectionGapCeilingPx: number;
  /** 条目间距倍率 1 -> 1.85（硬上限 15px） */
  itemGapMultiplier: number;
  itemGapCeilingPx: number;
  /** 要点间距倍率 1 -> 2.25（硬上限 7px） */
  bulletGapMultiplier: number;
  bulletGapCeilingPx: number;
  /** 上下对称出版天头地脚增量 0 -> +4.0mm（硬上限 15.5mm） */
  padYDeltaMm: number;
  padYCeilingMm: number;
  /** 维度 2（15..85 协同）：阅读行高增量 0 -> +0.22（通用 <= 1.62，MBB <= 1.54） */
  lineHeightDelta: number;
  lineHeightCeiling: number;
  mbbLineHeightCeiling: number;
  /** 维度 3（35..100 温和托底）：光学微幅抬字，严格保持 6 级秩序铁律 */
  bodyDeltaPx: number;
  headlineDeltaPx: number;
  sectionDeltaPx: number;
  metaDeltaPx: number;
  nameDeltaPx: number;
  /** 维度 4：侧栏/双栏独立舒展间距（10px -> 22px）与页眉下方呼吸（0px -> 8px） */
  sidebarSectionGapPx: number;
  headerPadBottomExtraPx: number;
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
  pagePadXMm: 14,
  pagePadYMm: 11,
  accentSoftHexAlpha: '14',
  accentBorderHexAlpha: '35',
  techStackStyle: 'inline-slash',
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
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#1E40AF', techStackStyle: 'inline-slash' },
  },
  {
    id: 'campus-scholar',
    layoutVariant: 'scholar-ruled',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'standard',
    sectionTitleStyle: 'scholar-ruled',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#0F766E', techStackStyle: 'inline-slash' },
  },
  {
    id: 'silicon-architect',
    layoutVariant: 'tech-modular',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'standard',
    sectionTitleStyle: 'tech-modular',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#0F172A', techStackStyle: 'compact-pills' },
  },
  {
    id: 'bilingual-modern',
    layoutVariant: 'bilingual-dual',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'standard',
    sectionTitleStyle: 'bilingual-bold',
    tokens: { ...DEFAULT_TOKENS, defaultAccent: '#0369A1', techStackStyle: 'inline-slash' },
  },
  {
    id: 'sidebar-ink-pro',
    layoutVariant: 'sidebar-ink',
    shell: 'sidebar',
    sidebarWidthMm: 48,
    sidebarSide: 'left',
    sidebarBgMode: 'accent',
    fontFamily: 'sans',
    headerStyle: 'sidebar-card',
    sectionTitleStyle: 'underline',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#1E3A8A',
      pagePadXMm: 11,
      pagePadYMm: 10,
      techStackStyle: 'inline-slash',
    },
  },
  {
    id: 'geek-sample-programmer',
    layoutVariant: 'geek-ribbon',
    shell: 'banner',
    fontFamily: 'sans',
    headerStyle: 'ribbon',
    sectionTitleStyle: 'geek-pill',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#0F766E',
      pagePadXMm: 14,
      pagePadYMm: 10.5,
      techStackStyle: 'compact-pills',
    },
  },
  {
    id: 'product-growth-pro',
    layoutVariant: 'metric-split',
    shell: 'split',
    sidebarWidthMm: 46,
    sidebarSide: 'right',
    sidebarBgMode: 'tinted',
    fontFamily: 'sans',
    headerStyle: 'standard',
    sectionTitleStyle: 'underline',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#1D4ED8',
      pagePadXMm: 13,
      pagePadYMm: 10.5,
      techStackStyle: 'inline-slash',
    },
  },
  {
    id: 'swiss-minimal',
    layoutVariant: 'swiss-grid',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'standard',
    sectionTitleStyle: 'swiss-rail',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#1E293B',
      pagePadXMm: 13.5,
      pagePadYMm: 10.5,
      swissLabelWidthMm: 28,
      techStackStyle: 'inline-slash',
    },
  },
  {
    id: 'executive-slate-pro',
    layoutVariant: 'executive-serif',
    shell: 'single',
    fontFamily: 'serif',
    headerStyle: 'centered',
    sectionTitleStyle: 'executive-double',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#1E293B',
      pagePadXMm: 14,
      pagePadYMm: 11,
      techStackStyle: 'hidden',
    },
  },
  {
    id: 'chinese-latex-clean',
    layoutVariant: 'timeline-dot',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'standard',
    sectionTitleStyle: 'timeline-dot',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#1E293B',
      pagePadXMm: 13.5,
      pagePadYMm: 10.5,
      timelineRail: true,
      techStackStyle: 'inline-slash',
    },
  },
  {
    id: 'academic-research-pro',
    layoutVariant: 'academic-cv',
    shell: 'single',
    fontFamily: 'serif',
    headerStyle: 'centered',
    sectionTitleStyle: 'underline',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#7C2D12',
      pagePadXMm: 14,
      pagePadYMm: 10.5,
      defaultHeadingFont: 'classic-serif',
      defaultBodyFont: 'classic-serif',
      numberedBullets: false,
      academicPublicationNumbering: true,
      techStackStyle: 'hidden',
    },
  },
  {
    id: 'global-bilingual-pro',
    layoutVariant: 'global-hybrid',
    shell: 'banner',
    fontFamily: 'sans',
    headerStyle: 'global-banner',
    sectionTitleStyle: 'bilingual-bold',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#0369A1',
      pagePadXMm: 14,
      pagePadYMm: 10.5,
      techStackStyle: 'inline-slash',
    },
  },
  {
    id: 'ai-architect-pro',
    layoutVariant: 'ai-matrix',
    shell: 'single',
    fontFamily: 'sans',
    headerStyle: 'ai-accent',
    sectionTitleStyle: 'ai-bar',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#4338CA',
      pagePadXMm: 14,
      pagePadYMm: 10.5,
      techStackStyle: 'compact-pills',
    },
  },
  {
    id: 'geek-pm-classic',
    layoutVariant: 'biz-card',
    shell: 'sidebar',
    sidebarWidthMm: 48,
    sidebarSide: 'left',
    sidebarBgMode: 'neutral',
    fontFamily: 'sans',
    headerStyle: 'sidebar-card',
    sectionTitleStyle: 'underline',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#0F172A',
      pagePadXMm: 11,
      pagePadYMm: 10,
      techStackStyle: 'inline-slash',
    },
  },
  {
    id: 'finance-consulting-pro',
    layoutVariant: 'mbb-classic',
    shell: 'single',
    fontFamily: 'serif',
    headerStyle: 'mbb-centered',
    sectionTitleStyle: 'mbb-caps',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#000000',
      pagePadXMm: 12.5,
      pagePadYMm: 10,
      lineHeightOverride: 1.34,
      defaultHeadingFont: 'classic-serif',
      defaultBodyFont: 'classic-serif',
      techStackStyle: 'hidden',
    },
  },
  {
    id: 'campus-honors-pro',
    layoutVariant: 'campus-accent',
    shell: 'banner',
    fontFamily: 'sans',
    headerStyle: 'campus-bar',
    sectionTitleStyle: 'campus-dot',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#047857',
      pagePadXMm: 14,
      pagePadYMm: 10.5,
      techStackStyle: 'inline-slash',
    },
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
      pagePadXMm: 13.5,
      pagePadYMm: 10.5,
      swissLabelWidthMm: 24,
      defaultHeadingFont: 'editorial-display',
      defaultBodyFont: 'humanist-sans',
      techStackStyle: 'inline-slash',
    },
  },
  {
    id: 'deedy-modern-pro',
    layoutVariant: 'deedy-modern',
    shell: 'split',
    sidebarWidthMm: 56,
    sidebarSide: 'left',
    sidebarBgMode: 'tinted',
    fontFamily: 'sans',
    headerStyle: 'deedy-split-weight',
    sectionTitleStyle: 'deedy-caps',
    tokens: {
      ...DEFAULT_TOKENS,
      defaultAccent: '#0F172A',
      pagePadXMm: 12.5,
      pagePadYMm: 10,
      defaultHeadingFont: 'neo-grotesk',
      defaultBodyFont: 'modern-sans',
      techStackStyle: 'inline-slash',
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
      pagePadXMm: 13.5,
      pagePadYMm: 10.5,
      swissLabelWidthMm: 28,
      defaultHeadingFont: 'neo-grotesk',
      defaultBodyFont: 'modern-sans',
      techStackStyle: 'inline-slash',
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
      pagePadXMm: 14,
      pagePadYMm: 10.5,
      defaultHeadingFont: 'classic-serif',
      defaultBodyFont: 'humanist-sans',
      techStackStyle: 'hidden',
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
      pagePadXMm: 13.5,
      pagePadYMm: 10.5,
      defaultHeadingFont: 'neo-grotesk',
      defaultBodyFont: 'modern-sans',
      timelineRail: true,
      techStackStyle: 'compact-pills',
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
        padXMm: 12.5,
        padYMm: 9.5,
        pagePadding: '9.5mm 12.5mm',
        sectionGapPx: 7.5,
        itemGapPx: 5,
        bulletGapPx: 2,
        lineHeight: 1.34,
      };
    case 'comfortable':
      return {
        padXMm: 15.5,
        padYMm: 13,
        pagePadding: '13mm 15.5mm',
        sectionGapPx: 12,
        itemGapPx: 8.5,
        bulletGapPx: 3.5,
        lineHeight: 1.5,
      };
    case 'standard':
    default:
      return {
        padXMm: 14,
        padYMm: 11,
        pagePadding: '11mm 14mm',
        sectionGapPx: 9,
        itemGapPx: 6.5,
        bulletGapPx: 2.5,
        lineHeight: 1.4,
      };
  }
}

export function getFontScaleMetrics(fontScale: LayoutPreferences['fontScale']): FontScaleMetrics {
  switch (fontScale) {
    case 'sm':
      return { namePx: 20, headlinePx: 11.8, sectionPx: 11.5, bodyPx: 11.5, metaPx: 10.5 };
    case 'lg':
      return { namePx: 24, headlinePx: 13.4, sectionPx: 12.2, bodyPx: 12.6, metaPx: 11.2 };
    case 'md':
    default:
      return { namePx: 22, headlinePx: 12.6, sectionPx: 11.8, bodyPx: 11.9, metaPx: 10.6 };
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
  if (manifest.layoutVariant === 'sidebar-ink') {
    return { backgroundColor: '#F4F7FB', borderColor: '#E2E8F0', borderWidthPx: 1 };
  }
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
    headlinePx: Number(Math.max(11, base.headlinePx * effectiveRatio).toFixed(2)),
    sectionPx: Number(Math.max(11, base.sectionPx * effectiveRatio).toFixed(2)),
    bodyPx,
    metaPx: Number(Math.max(10.5, base.metaPx * effectiveRatio).toFixed(2)),
  };
}

export type TemplateLayoutCssInput = Pick<
  LayoutPreferences,
  | 'density'
  | 'fontScale'
  | 'accentColor'
  | 'headingFont'
  | 'bodyFont'
  | 'compactLevel'
  | 'autoBalanceOnePage'
>;

/** 弹性满版求解器专属增量更新的 CSS 变量键，避免覆写外部 R2 字体栈等无关变量 */
export const ELASTIC_CSS_VAR_KEYS = [
  '--rs-pad-x',
  '--rs-pad-y',
  '--rs-fs',
  '--rs-fs-body',
  '--rs-fs-meta',
  '--rs-fs-sec',
  '--rs-fs-name',
  '--rs-fs-headline',
  '--rs-lh',
  '--rs-snug-lh',
  '--rs-gap-sec',
  '--rs-section-gap',
  '--rs-gap-item',
  '--rs-item-gap',
  '--rs-gap-bullet',
  '--rs-bullet-gap',
  '--rs-sidebar-section-gap',
  '--rs-sidebar-gap',
  '--rs-sidebar-w',
  '--rs-header-pb-extra',
  '--rs-elastic-rail-pt-extra',
  '--rs-elastic-bullet-mt-extra',
  '--rs-elastic-bullet-gap-extra',
  '--rs-elastic-item-gap-extra',
  '--rs-elastic-sidebar-main-px-extra',
  '--rs-deedy-left-col',
  '--rs-split-align',
  '--rs-expand-level',
] as const;

/**
 * 四维和谐弹性满版映射函数（expandLevel ∈ [0, 100]，与 resolveCompactAdjustments 完美对称）：
 * - 维度 1（0..65 主力）：平滑舒展板块/条目/要点垂直节奏与天头地脚留白；
 * - 维度 2（15..85 协同）：温和放宽阅读行高（通用上限 1.62，MBB 上限 1.54）；
 * - 维度 3（35..100 托底）：光学微幅抬字（正文最多 +1.15px，严守 6 级排版秩序）；
 * - 维度 4（全区间联动）：侧栏板块间距（10px -> 22px）与页眉下方呼吸（0px -> 8px）。
 */
export function resolveElasticExpandAdjustments(expandLevel: number): ElasticExpandAdjustments {
  const level = Number.isFinite(expandLevel)
    ? Math.max(0, Math.min(100, expandLevel))
    : 0;

  if (level <= 0) {
    return {
      level: 0,
      sectionGapMultiplier: 1,
      sectionGapCeilingPx: 24,
      itemGapMultiplier: 1,
      itemGapCeilingPx: 15,
      bulletGapMultiplier: 1,
      bulletGapCeilingPx: 7,
      padYDeltaMm: 0,
      padYCeilingMm: 15.5,
      lineHeightDelta: 0,
      lineHeightCeiling: 1.62,
      mbbLineHeightCeiling: 1.54,
      bodyDeltaPx: 0,
      headlineDeltaPx: 0,
      sectionDeltaPx: 0,
      metaDeltaPx: 0,
      nameDeltaPx: 0,
      sidebarSectionGapPx: 10,
      headerPadBottomExtraPx: 0,
    };
  }

  const rhythmProgress = Math.min(1, level / 65);
  const lhProgress = level <= 15 ? 0 : Math.min(1, (level - 15) / 70);
  const fontProgress = level <= 35 ? 0 : Math.min(1, (level - 35) / 65);
  const fullProgress = level / 100;

  return {
    level,
    sectionGapMultiplier: Number((1 + 1.15 * rhythmProgress).toFixed(4)),
    sectionGapCeilingPx: 24,
    itemGapMultiplier: Number((1 + 0.85 * rhythmProgress).toFixed(4)),
    itemGapCeilingPx: 15,
    bulletGapMultiplier: Number((1 + 1.25 * rhythmProgress).toFixed(4)),
    bulletGapCeilingPx: 7,
    padYDeltaMm: Number((4.0 * rhythmProgress).toFixed(3)),
    padYCeilingMm: 15.5,
    lineHeightDelta: Number((0.22 * lhProgress).toFixed(4)),
    lineHeightCeiling: 1.62,
    mbbLineHeightCeiling: 1.54,
    bodyDeltaPx: Number((1.15 * fontProgress).toFixed(3)),
    headlineDeltaPx: Number((1.1 * fontProgress).toFixed(3)),
    sectionDeltaPx: Number((0.8 * fontProgress).toFixed(3)),
    metaDeltaPx: Number((0.65 * fontProgress).toFixed(3)),
    nameDeltaPx: Number((2.0 * fontProgress).toFixed(3)),
    sidebarSectionGapPx: Number((10 + 12 * fullProgress).toFixed(2)),
    headerPadBottomExtraPx: Number((8 * fullProgress).toFixed(2)),
  };
}

function measureWeightedCharUnits(text: string): number {
  let units = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    // 全角 CJK / 标点按 1.0 单位计宽，半角 ASCII / 拉丁字符按 0.52 单位计宽
    units += code > 0x024f ? 1 : 0.52;
  }
  return units;
}

/**
 * 缩略图模式（thumbnailMode）轻量确定性启发式估算：
 * 不执行 DOM 循环测量，根据文档体量与模板壳型估算适度的满版扩展级别，
 * 让 Landing / ATS / 模板画廊缩略图同样饱满美观且不溢页。
 */
export function estimateStaticExpandLevel(
  doc: Pick<
    ResumeDocument,
    | 'locale'
    | 'basics'
    | 'experience'
    | 'projects'
    | 'skills'
    | 'education'
    | 'certifications'
    | 'customSections'
    | 'layout'
    | 'enTranslation'
  >,
  manifest: TemplateRenderManifest
): number {
  if (doc.layout.autoBalanceOnePage === false || (doc.layout.compactLevel ?? 0) > 0) {
    return 0;
  }
  if (doc.locale === 'bilingual') {
    return 0;
  }

  const isEnLocale = doc.locale === 'en-US';
  const en = isEnLocale ? doc.enTranslation : undefined;
  const pickText = (zh: string | undefined, enVal: string | undefined): string => {
    const cleanEn = (enVal || '').trim();
    if (isEnLocale && cleanEn) return cleanEn;
    return (zh || '').trim();
  };
  const pickItems = (zh: string[] | undefined, enVal: string[] | undefined): string[] => {
    if (isEnLocale && enVal && enVal.some((item) => item.trim().length > 0)) {
      return enVal.map((item) => item.trim()).filter(Boolean);
    }
    return (zh || []).map((item) => item.trim()).filter(Boolean);
  };

  const expCount = doc.experience.length;
  const projCount = doc.projects.length;
  const skillGroupCount = doc.skills.length;
  const eduCount = doc.education.length;
  const certCount = doc.certifications.length;
  const customCount = (doc.customSections || []).reduce((acc, cs) => acc + cs.items.length, 0);
  const expBullets = doc.experience.reduce((acc, item) => acc + item.bullets.length, 0);
  const projBullets = doc.projects.reduce((acc, item) => acc + item.bullets.length, 0);
  const totalBullets = expBullets + projBullets;

  const isDualColumn = manifest.shell === 'split' || manifest.shell === 'sidebar';
  // 英文按单词折行且右缘留白更多，有效行宽较中文略保守
  const charsPerLine = isDualColumn ? (isEnLocale ? 25 : 28) : isEnLocale ? 38 : 42;
  const sidebarUnitsPerLine = isEnLocale ? 12 : 13.5;

  const summaryUnits = measureWeightedCharUnits(pickText(doc.basics.summary, en?.basics?.summary));
  const headlineUnits = measureWeightedCharUnits(
    pickText(doc.basics.headline, en?.basics?.headline)
  );
  const headlineExtraLines = Math.max(0, Math.ceil(headlineUnits / (charsPerLine * 1.15)) - 1);

  let bulletUnits = 0;
  let extraHeaderAndStackLines = 0;
  for (const item of doc.experience) {
    const enExp = en?.experience?.[item.id];
    const headerUnits = measureWeightedCharUnits(
      [
        pickText(item.company, enExp?.company),
        pickText(item.role, enExp?.role),
        pickText(item.department, enExp?.department),
        pickText(item.location, enExp?.location),
      ]
        .filter(Boolean)
        .join(' ')
    );
    extraHeaderAndStackLines += Math.max(0, Math.ceil(headerUnits / charsPerLine) - 2);
    const stackItems = pickItems(item.techStack, enExp?.techStack);
    if (stackItems.length > 0) {
      const stackUnits = stackItems.reduce((s, t) => s + measureWeightedCharUnits(t) + 1.4, 0);
      extraHeaderAndStackLines += Math.ceil(stackUnits / (charsPerLine * 1.2)) * 0.7;
    }
    for (const b of item.bullets) {
      bulletUnits += measureWeightedCharUnits(pickText(b.text, enExp?.bullets?.[b.id]));
    }
  }
  for (const item of doc.projects) {
    const enProj = en?.projects?.[item.id];
    const headerUnits = measureWeightedCharUnits(
      [pickText(item.name, enProj?.name), pickText(item.role, enProj?.role)]
        .filter(Boolean)
        .join(' ')
    );
    extraHeaderAndStackLines += Math.max(0, Math.ceil(headerUnits / charsPerLine) - 2);
    const projSummaryUnits = measureWeightedCharUnits(pickText(item.summary, enProj?.summary));
    if (projSummaryUnits > 0) {
      extraHeaderAndStackLines += Math.ceil(projSummaryUnits / charsPerLine);
    }
    const stackItems = pickItems(item.techStack, enProj?.techStack);
    if (stackItems.length > 0) {
      const stackUnits = stackItems.reduce((s, t) => s + measureWeightedCharUnits(t) + 1.4, 0);
      extraHeaderAndStackLines += Math.ceil(stackUnits / (charsPerLine * 1.2)) * 0.7;
    }
    for (const b of item.bullets) {
      bulletUnits += measureWeightedCharUnits(pickText(b.text, enProj?.bullets?.[b.id]));
    }
  }

  const skillUnits = doc.skills.reduce((acc, group) => {
    const enSk = en?.skills?.[group.id];
    const category = pickText(group.category, enSk?.category);
    const items = pickItems(group.items, enSk?.items);
    return (
      acc +
      measureWeightedCharUnits(category) +
      items.reduce((s, item) => s + measureWeightedCharUnits(item) + 1.1, 0)
    );
  }, 0);

  const eduUnits = doc.education.reduce((acc, edu) => {
    const enEdu = en?.education?.[edu.id];
    return (
      acc +
      measureWeightedCharUnits(pickText(edu.school, enEdu?.school)) +
      measureWeightedCharUnits(pickText(edu.degree, enEdu?.degree)) +
      measureWeightedCharUnits(pickText(edu.major, enEdu?.major)) +
      measureWeightedCharUnits(pickText(edu.gpa, enEdu?.gpa)) +
      measureWeightedCharUnits(pickText(edu.honors, enEdu?.honors))
    );
  }, 0);

  const certUnits = doc.certifications.reduce((acc, cert, idx) => {
    const rawCert = typeof cert === 'string' ? cert : '';
    return acc + measureWeightedCharUnits(pickText(rawCert, en?.certifications?.[idx]));
  }, 0);

  const customUnits = (doc.customSections || []).reduce((acc, cs) => {
    const enCs = en?.customSections?.[cs.id];
    return (
      acc +
      measureWeightedCharUnits(pickText(cs.title, enCs?.title)) +
      cs.items.reduce(
        (s, item, idx) => s + measureWeightedCharUnits(pickText(item, enCs?.items?.[idx])),
        0
      )
    );
  }, 0);

  // 估算等效单页内容占比（双栏/侧栏模板独立估算主栏与侧栏高度，任一栏接近饱和或跨页立即返回 0）
  let estimatedLines: number;
  if (isDualColumn) {
    const isSplitShell = manifest.shell === 'split';
    const mainHeaderLines = (isSplitShell ? 4 : 0) + (isSplitShell ? headlineExtraLines : 0);
    const sidebarHeaderLines = (isSplitShell ? 4 : 7) + (isSplitShell ? 0 : headlineExtraLines);
    const summaryInMain = isSplitShell || manifest.layoutVariant === 'sidebar-ink';

    const mainLines =
      mainHeaderLines +
      (summaryInMain && summaryUnits > 0 ? Math.ceil(summaryUnits / charsPerLine) + 1.5 : 0) +
      expCount * 2.5 +
      projCount * 2.6 +
      extraHeaderAndStackLines +
      totalBullets * 0.55 +
      bulletUnits / charsPerLine +
      customCount * 1.4 +
      customUnits / charsPerLine;

    const sidebarLines =
      sidebarHeaderLines +
      (!summaryInMain && summaryUnits > 0 ? Math.ceil(summaryUnits / sidebarUnitsPerLine) + 1.5 : 0) +
      (skillGroupCount > 0 ? 1.6 : 0) +
      skillGroupCount * 1.25 +
      skillUnits / sidebarUnitsPerLine +
      (eduCount > 0 ? 1.6 : 0) +
      eduCount * 2.4 +
      eduUnits / sidebarUnitsPerLine +
      (certCount > 0 ? 1.4 : 0) +
      certCount * 1.1 +
      certUnits / sidebarUnitsPerLine;

    estimatedLines = Math.max(mainLines, sidebarLines);
  } else {
    estimatedLines =
      4 + // header
      headlineExtraLines +
      (summaryUnits > 0 ? Math.ceil(summaryUnits / charsPerLine) + 1.5 : 0) +
      expCount * 2.5 +
      projCount * 2.6 +
      extraHeaderAndStackLines +
      totalBullets * 0.55 +
      bulletUnits / charsPerLine +
      skillGroupCount * 1.15 +
      skillUnits / charsPerLine +
      eduCount * 1.8 +
      eduUnits / charsPerLine +
      certCount * 0.9 +
      certUnits / charsPerLine +
      customCount * 1.4 +
      customUnits / charsPerLine;
  }

  const densityScale =
    doc.layout.density === 'compact' ? 0.92 : doc.layout.density === 'comfortable' ? 1.12 : 1;
  const fontScaleFactor =
    doc.layout.fontScale === 'sm' ? 0.94 : doc.layout.fontScale === 'lg' ? 1.08 : 1;
  const baseFill = (estimatedLines / 46) * densityScale * fontScaleFactor;

  // 英文模式双栏缩略图缺少实时单页 DOM 度量时更保守，接近单页即归零防 2 页舒展成 3 页
  const singlePageCutoff = isEnLocale && isDualColumn ? 0.84 : 0.905;
  if (baseFill >= singlePageCutoff) return 0;
  if (baseFill < 0.38) {
    return Math.round(Math.min(35, Math.max(12, baseFill * 80)));
  }

  // 线性映射到安全满版区间：双栏模板默认偏短适当多给 8 级呼吸，始终保留安全余量
  const deficit = 0.925 - baseFill;
  const rawEstimate = deficit * 240 + (isDualColumn ? 8 : 0);
  return Math.max(10, Math.min(78, Math.round(rawEstimate)));
}

/**
 * 输出模板级 CSS 变量对象，供 A4PageCanvas 与 24 套色板 / 双字体 / 一键压缩 / 弹性满版引擎统一消费。
 * 真正读取并消费 manifest.tokens.pagePadXMm / pagePadYMm / lineHeightOverride，
 * 仅在 density !== 'standard' 时按比例缩放；compactLevel > 0 或关闭自动满版时严格禁用弹性扩展。
 */
export function buildTemplateCssVars(
  manifest: TemplateRenderManifest,
  layout: TemplateLayoutCssInput,
  accentOverride?: string | null,
  expandLevel = 0
): Record<string, string> {
  const rawAccent = accentOverride || layout.accentColor || manifest.tokens.defaultAccent;
  const paletteTokens = resolvePaletteByHex(rawAccent);
  const accent = paletteTokens.accent;
  const compactLevel = layout.compactLevel ?? 0;
  const autoBalanceEnabled = layout.autoBalanceOnePage !== false;
  const effectiveExpandLevel =
    compactLevel > 0 || !autoBalanceEnabled
      ? 0
      : Number.isFinite(expandLevel)
        ? Math.max(0, Math.min(100, expandLevel))
        : 0;
  const expandAdj = resolveElasticExpandAdjustments(effectiveExpandLevel);

  const stdDensity = getDensityMetrics('standard');
  const baseDensity = getDensityMetrics(layout.density);
  const density = getEffectiveDensityMetrics(layout.density, compactLevel);
  const adj = resolveCompactAdjustments(compactLevel);
  const fontScale = getEffectiveFontScaleMetrics(layout.fontScale, compactLevel);
  const contrast = resolveAccentPalette(accent);
  const sidebarBackdrop = resolveSidebarBackdropStyle(manifest, accent);

  const isNonStandardDensity = layout.density !== 'standard';
  const padXRatio = isNonStandardDensity ? baseDensity.padXMm / stdDensity.padXMm : 1;
  const padYRatio = isNonStandardDensity ? baseDensity.padYMm / stdDensity.padYMm : 1;
  const isDualColumnShell = manifest.shell === 'split' || manifest.shell === 'sidebar';
  const fullProgress = effectiveExpandLevel > 0 ? effectiveExpandLevel / 100 : 0;
  const rhythmProgress = effectiveExpandLevel > 0 ? Math.min(1, effectiveExpandLevel / 65) : 0;
  const dualCeilingProgress =
    isDualColumnShell && effectiveExpandLevel > 65
      ? Math.min(1, (effectiveExpandLevel - 65) / 35)
      : 0;

  let tokenPadX = Number((manifest.tokens.pagePadXMm * padXRatio).toFixed(2));
  if (effectiveExpandLevel > 0 && manifest.layoutVariant === 'metric-split') {
    tokenPadX = Number((tokenPadX + 1.0 * fullProgress).toFixed(2));
  }

  const rawTokenPadY = manifest.tokens.pagePadYMm * padYRatio;
  const padYFloor = Math.min(rawTokenPadY, adj.padYFloorMm);
  let tokenPadY =
    adj.level > 0
      ? Number(Math.max(padYFloor, rawTokenPadY * adj.padYMultiplier).toFixed(2))
      : Number(rawTokenPadY.toFixed(2));
  if (effectiveExpandLevel > 0) {
    const padYCeiling = Math.max(tokenPadY, expandAdj.padYCeilingMm);
    const dualPadExtra = isDualColumnShell ? 1.0 * dualCeilingProgress : 0;
    tokenPadY = Number(
      Math.min(padYCeiling, tokenPadY + expandAdj.padYDeltaMm + dualPadExtra).toFixed(2)
    );
  }

  let effectiveLineHeight = density.lineHeight;
  if (typeof manifest.tokens.lineHeightOverride === 'number') {
    const lhRatio = isNonStandardDensity ? baseDensity.lineHeight / stdDensity.lineHeight : 1;
    const baseLh = manifest.tokens.lineHeightOverride * lhRatio;
    effectiveLineHeight =
      adj.level > 60
        ? Number(
            Math.max(
              adj.lineHeightFloor,
              baseLh - (baseLh - adj.lineHeightFloor) * adj.lineHeightProgress
            ).toFixed(3)
          )
        : Number(baseLh.toFixed(3));
  }
  if (effectiveExpandLevel > 0) {
    const isMbb =
      manifest.id === 'finance-consulting-pro' || manifest.layoutVariant === 'mbb-classic';
    const lhCeiling = Math.max(
      effectiveLineHeight,
      isMbb ? expandAdj.mbbLineHeightCeiling : expandAdj.lineHeightCeiling
    );
    effectiveLineHeight = Number(
      Math.min(lhCeiling, effectiveLineHeight + expandAdj.lineHeightDelta).toFixed(3)
    );
  }

  // 双栏/分栏模板单栏板块数仅约为单栏一半，高 expandLevel 下平滑利用全部四维硬上限（24px / 15px / 7px）
  const baseExpandedSecGap =
    effectiveExpandLevel > 0
      ? Math.min(
          Math.max(density.sectionGapPx, expandAdj.sectionGapCeilingPx),
          density.sectionGapPx * expandAdj.sectionGapMultiplier
        )
      : density.sectionGapPx;
  const finalSectionGapPx =
    effectiveExpandLevel > 0
      ? Number(
          (
            baseExpandedSecGap +
            Math.max(0, expandAdj.sectionGapCeilingPx - baseExpandedSecGap) * dualCeilingProgress
          ).toFixed(2)
        )
      : density.sectionGapPx;

  const baseExpandedItemGap =
    effectiveExpandLevel > 0
      ? Math.min(
          Math.max(density.itemGapPx, expandAdj.itemGapCeilingPx),
          density.itemGapPx * expandAdj.itemGapMultiplier
        )
      : density.itemGapPx;
  const finalItemGapPx =
    effectiveExpandLevel > 0
      ? Number(
          (
            baseExpandedItemGap +
            Math.max(0, expandAdj.itemGapCeilingPx - baseExpandedItemGap) * dualCeilingProgress
          ).toFixed(2)
        )
      : density.itemGapPx;

  const baseExpandedBulletGap =
    effectiveExpandLevel > 0
      ? Math.min(
          Math.max(density.bulletGapPx, expandAdj.bulletGapCeilingPx),
          density.bulletGapPx * expandAdj.bulletGapMultiplier
        )
      : density.bulletGapPx;
  const finalBulletGapPx =
    effectiveExpandLevel > 0
      ? Number(
          (
            baseExpandedBulletGap +
            Math.max(0, expandAdj.bulletGapCeilingPx - baseExpandedBulletGap) * dualCeilingProgress
          ).toFixed(2)
        )
      : density.bulletGapPx;

  const finalBodyPx =
    effectiveExpandLevel > 0
      ? Number((fontScale.bodyPx + expandAdj.bodyDeltaPx).toFixed(2))
      : fontScale.bodyPx;
  const finalHeadlinePx =
    effectiveExpandLevel > 0
      ? Number((fontScale.headlinePx + expandAdj.headlineDeltaPx).toFixed(2))
      : fontScale.headlinePx;
  // P2-02: 弹性扩展时严守板块标题 >= 正文字号（避免 sm 档扩展至 100 级后正文反超标题）
  const finalSectionPx =
    effectiveExpandLevel > 0
      ? Number(Math.max(fontScale.sectionPx + expandAdj.sectionDeltaPx, finalBodyPx).toFixed(2))
      : fontScale.sectionPx;
  const finalMetaPx =
    effectiveExpandLevel > 0
      ? Number((fontScale.metaPx + expandAdj.metaDeltaPx).toFixed(2))
      : fontScale.metaPx;
  const finalNamePx =
    effectiveExpandLevel > 0
      ? Number((fontScale.namePx + expandAdj.nameDeltaPx).toFixed(2))
      : fontScale.namePx;

  const finalSidebarSectionGapPx =
    effectiveExpandLevel > 0
      ? Number(Math.max(density.sectionGapPx, expandAdj.sidebarSectionGapPx).toFixed(2))
      : density.sectionGapPx;
  const finalHeaderPbExtraPx =
    effectiveExpandLevel > 0 ? expandAdj.headerPadBottomExtraPx : 0;

  // P1-01: 仅在 expandLevel > 0 时温和扩展侧栏宽度与弹性增量；expandLevel === 0 严格等价于 6abe38b 静态基线
  const baseSidebarWidthMm = manifest.sidebarWidthMm ?? 0;
  const sidebarWidthDeltaMm =
    effectiveExpandLevel > 0 && baseSidebarWidthMm > 0
      ? manifest.layoutVariant === 'metric-split'
        ? 6 * fullProgress
        : 3 * fullProgress
      : 0;
  const finalSidebarWidthMm = Number((baseSidebarWidthMm + sidebarWidthDeltaMm).toFixed(2));
  const finalRailPtExtraPx =
    effectiveExpandLevel > 0 ? Number((9 * rhythmProgress).toFixed(2)) : 0;
  const finalBulletGapExtraPx =
    effectiveExpandLevel > 0 ? Number(Math.max(0, finalBulletGapPx - density.bulletGapPx).toFixed(2)) : 0;
  const finalBulletMtExtraPx =
    effectiveExpandLevel > 0 ? Number((finalBulletGapExtraPx * 0.4).toFixed(2)) : 0;
  const finalItemGapExtraPx =
    effectiveExpandLevel > 0 ? Number(Math.max(0, finalItemGapPx - density.itemGapPx).toFixed(2)) : 0;
  const finalSidebarMainPxExtraPx =
    effectiveExpandLevel > 0 ? Number((4 * fullProgress).toFixed(2)) : 0;
  const finalDeedyLeftColPct =
    effectiveExpandLevel > 0 ? Number((30 + 1.5 * fullProgress).toFixed(2)) : 30;
  const finalSplitAlign = effectiveExpandLevel > 0 ? 'stretch' : 'start';
  const finalSnugLineHeight = effectiveExpandLevel > 0 ? String(effectiveLineHeight) : '1.375';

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
    '--rs-expand-level': String(Math.round(effectiveExpandLevel)),
    '--rs-pad-x': `${tokenPadX}mm`,
    '--rs-pad-y': `${tokenPadY}mm`,
    '--rs-fs': `${finalBodyPx}px`,
    '--rs-fs-body': `${finalBodyPx}px`,
    '--rs-fs-meta': `${finalMetaPx}px`,
    '--rs-fs-sec': `${finalSectionPx}px`,
    '--rs-fs-name': `${finalNamePx}px`,
    '--rs-fs-headline': `${finalHeadlinePx}px`,
    '--rs-lh': String(effectiveLineHeight),
    '--rs-snug-lh': finalSnugLineHeight,
    '--rs-gap-sec': `${finalSectionGapPx}px`,
    '--rs-section-gap': `${finalSectionGapPx}px`,
    '--rs-gap-item': `${finalItemGapPx}px`,
    '--rs-item-gap': `${finalItemGapPx}px`,
    '--rs-gap-bullet': `${finalBulletGapPx}px`,
    '--rs-bullet-gap': `${finalBulletGapPx}px`,
    '--rs-sidebar-section-gap': `${finalSidebarSectionGapPx}px`,
    '--rs-sidebar-gap': `${finalSidebarSectionGapPx}px`,
    '--rs-header-pb-extra': `${finalHeaderPbExtraPx}px`,
    '--rs-elastic-rail-pt-extra': `${finalRailPtExtraPx}px`,
    '--rs-elastic-bullet-mt-extra': `${finalBulletMtExtraPx}px`,
    '--rs-elastic-bullet-gap-extra': `${finalBulletGapExtraPx}px`,
    '--rs-elastic-item-gap-extra': `${finalItemGapExtraPx}px`,
    '--rs-elastic-sidebar-main-px-extra': `${finalSidebarMainPxExtraPx}px`,
    '--rs-deedy-left-col': `${finalDeedyLeftColPct}%`,
    '--rs-split-align': finalSplitAlign,
    '--rs-sidebar-w': `${finalSidebarWidthMm}mm`,
    '--rs-sidebar-bg': sidebarBackdrop.backgroundColor,
    '--rs-sidebar-border': sidebarBackdrop.borderColor,
    '--rs-sidebar-border-w': `${sidebarBackdrop.borderWidthPx}px`,
  };
}

export function buildTemplateInlineStyle(
  manifest: TemplateRenderManifest,
  layout: TemplateLayoutCssInput,
  accentOverride?: string | null,
  expandLevel = 0
): React.CSSProperties {
  return buildTemplateCssVars(manifest, layout, accentOverride, expandLevel) as React.CSSProperties;
}
