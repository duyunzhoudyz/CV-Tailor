import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { EditionFeatureMatrix } from '../core/editionManager';
import { ResumeDocument, ResumeLocale, ResumeSectionKey } from '../core/resumeSchema';
import {
  CURATED_COLOR_PALETTES,
  CURATED_FONT_PAIRINGS,
  PALETTE_GROUPS,
  RESUME_FONT_OPTIONS,
} from '../templates/designTokens';
import {
  RESUME_TEMPLATES,
  ResumeTemplateMeta,
  TEMPLATE_CATEGORIES,
  TemplateCategory,
  getTemplateById,
} from '../templates/templateCatalog';
import {
  R2_FONT_PACKS,
  R2_FONT_TIMEOUT_MS,
  normalizeR2FontBaseUrl,
  type R2FontLoadResult,
  type R2FontPackId,
} from '../templates/r2FontLoader';
import {
  ResumeSheetRenderer,
  selectR2FontPack,
  setR2FontEnabled,
  updateR2FontBaseUrl,
  useR2FontRuntime,
} from '../templates/ResumeSheetRenderer';
import type { PhysicalPageMetrics } from '../templates/renderer/paginationEngine';
import { useDragReorder } from '../utils/listReorder';
import {
  RiArrowDownLine,
  RiArrowDownSLine,
  RiArrowUpLine,
  RiAwardLine,
  RiCheckLine,
  RiContractUpDownLine,
  RiDraggable,
  RiEqualizerLine,
  RiEyeLine,
  RiFontSize2,
  RiGlobalLine,
  RiLayoutGridLine,
  RiLockLine,
  RiPaletteLine,
  RiRestartLine,
  RiRulerLine,
  RiSparkling2Line,
} from '@remixicon/react';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Chip } from '@/components/base/badges/chip';
import { Input } from '@/components/base/input/input';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Tabs, TabList, Tab, TabPanel } from '@/components/base/tabs/tabs';
import { Select, SelectItem } from '@/components/base/select/select';
import { Switch } from '@/components/base/switch/switch';
import { ColorWell } from '@/components/base/color-picker/color-picker';
import { Label } from '@/components/base/input/label';
import { cx } from '@/utils/cx';

export type TemplateGallerySubTab = 'gallery' | 'typography';

export interface TemplateGalleryPanelProps {
  document: ResumeDocument;
  capabilities: EditionFeatureMatrix;
  previewTemplateId?: string | null;
  previewAccentColor?: string | null;
  physicalMetrics?: PhysicalPageMetrics | null;
  defaultSubTab?: TemplateGallerySubTab;
  uiLanguage?: UiLocale;
  onSelectTemplate: (template: ResumeTemplateMeta) => void;
  onPreviewProTemplate?: (template: ResumeTemplateMeta) => void;
  onChangeLayout: (patch: Partial<ResumeDocument['layout']>) => void;
  /** Retained for caller backwards compatibility; language switching is centralized in the left Bilingual panel. */
  onChangeLocale?: (locale: ResumeLocale) => void;
  /** Optional jump callback from the Typography tab directly to the left Bilingual panel. */
  onJumpToBilingual?: () => void;
  onAutoFitOnePage?: () => void;
  onResetCompactLevel?: () => void;
  onOpenUpgradeModal: (template?: ResumeTemplateMeta) => void;
}

const FLAGSHIP_CRAFT_BADGES: Record<string, { zh: string; en: string }> = {
  'executive-ivory-pro': {
    zh: '象牙双线权威眉栏 · 纯黑量化排版',
    en: 'Ivory Double-Rule Header · Optional Ink-Safe Print',
  },
  'kinetic-tech-pro': {
    zh: '深空工程师横幅 · 自适应技能矩阵',
    en: 'Deep-Space Banner · Adaptive Skill Matrix',
  },
  'editorial-monograph-pro': {
    zh: '出版双横线 · 24mm 轻墨导览',
    en: 'Editorial Double Rules · 24mm Guide',
  },
  'atelier-swiss-pro': {
    zh: '瑞士三栏头 · 28mm 实色 01–06 网格',
    en: '3-Col Swiss Header · 28mm 01–06 Grid',
  },
  'deedy-modern-pro': {
    zh: '30/70 智能配重双栏 · 等宽斜杠栈',
    en: '30/70 Balanced Split · Mono Tech Stack',
  },
};

const FLAGSHIP_DISPLAY_ORDER = [
  'executive-ivory-pro',
  'kinetic-tech-pro',
  'editorial-monograph-pro',
  'atelier-swiss-pro',
  'deedy-modern-pro',
];

const SECTION_NAME_MAP: Record<ResumeSectionKey, string> = {
  summary: '个人优势',
  experience: '工作经历',
  projects: '核心项目',
  skills: '专业技能',
  education: '教育背景',
  certifications: '证书荣誉',
};

const SECTION_NAME_EN_MAP: Record<ResumeSectionKey, string> = {
  summary: 'Summary',
  experience: 'Experience',
  projects: 'Projects',
  skills: 'Skills',
  education: 'Education',
  certifications: 'Certifications',
};

const FONT_STYLE_TAG_EN: Record<string, string> = {
  auto: 'Recommended',
  'modern-sans': 'Versatile',
  'classic-serif': 'Authoritative',
  'editorial-display': 'Editorial',
  'humanist-sans': 'Warm & Clear',
  'kaiti-scholar': 'Scholarly',
  'neo-grotesk': 'Swiss Grid',
  'mono-tech': 'Technical',
};

const FONT_PAIRING_DESC_EN: Record<string, string> = {
  'wallstreet-modern':
    'Authoritative serif headings paired with clean modern sans body copy for finance, consulting, and senior roles.',
  'silicon-swiss':
    'Crisp geometric headings paired with legible sans body text for engineering and AI architecture roles.',
  'academic-serif':
    'Full editorial serif typography suited for graduate research, faculty CVs, and executive dossiers.',
  'editorial-contrast':
    'High-contrast magazine display headings paired with warm humanist sans body text.',
  'scholar-humanist':
    'Scholarly calligraphic headings paired with refined humanist body text for education, culture, and brand roles.',
};

const PALETTE_GROUP_EN: Record<string, { label: string; subtitle: string }> = {
  executive: { label: 'Executive', subtitle: 'Senior / Leadership / Consulting & Finance' },
  tech: { label: 'Tech', subtitle: 'Engineering / AI / Infrastructure' },
  editorial: { label: 'Editorial', subtitle: 'Publishing / Academia / Design' },
  avantgarde: { label: 'Bold', subtitle: 'Flagship / Growth / Brand & Creative' },
};

const formatPaletteEnglishName = (id: string): string =>
  id
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

const HEADING_FONT_OPTIONS = RESUME_FONT_OPTIONS.filter(
  (opt) => opt.role === 'both' || opt.role === 'heading'
);

const BODY_FONT_OPTIONS = RESUME_FONT_OPTIONS.filter(
  (opt) => opt.role === 'both' || opt.role === 'body'
);

const PALETTES_BY_GROUP = PALETTE_GROUPS.map((group) => ({
  ...group,
  palettes: CURATED_COLOR_PALETTES.filter((palette) => palette.group === group.id),
}));

const COLOR_WELL_SWATCHES = CURATED_COLOR_PALETTES.map((c) => c.accent);

function TemplateMiniSvg({
  variant,
  accent,
}: {
  variant: ResumeTemplateMeta['layoutVariant'];
  accent: string;
}) {
  const gradId = useId();

  return (
    <svg
      viewBox="0 0 84 118"
      className="aspect-[210/297] w-full rounded-lg border border-separator-border bg-background-primary-default shadow-2xs"
      aria-hidden
    >
      {variant === 'editorial-monograph' ? (
        <>
          {/* 出版级双横线编辑部大标 + 左 24mm 轻墨章节导览 */}
          <line x1="7" y1="8" x2="77" y2="8" stroke={accent} strokeWidth="1.8" />
          <line x1="7" y1="10.8" x2="77" y2="10.8" stroke={accent} strokeWidth="0.6" />
          <rect x="7" y="14.5" width="44" height="6" rx="0.8" fill="#0f172a" />
          <rect x="7" y="23" width="56" height="2" rx="0.8" fill={accent} opacity="0.75" />
          <line x1="7" y1="28.5" x2="77" y2="28.5" stroke="#cbd5e1" strokeWidth="0.8" />
          {/* 左 24mm 轻墨导览列 */}
          <rect x="7" y="34" width="16" height="2.4" rx="0.8" fill={accent} />
          <rect x="7" y="39" width="13" height="1.8" rx="0.6" fill="#94a3b8" />
          <rect x="27" y="34" width="50" height="2.4" rx="0.8" fill="#1e293b" />
          <rect x="27" y="39" width="46" height="1.8" rx="0.6" fill="#64748b" />
          <rect x="27" y="43.5" width="48" height="1.8" rx="0.6" fill="#94a3b8" />
          <line x1="7" y1="50" x2="77" y2="50" stroke="#e2e8f0" strokeWidth="0.6" />
          <rect x="7" y="55" width="16" height="2.4" rx="0.8" fill={accent} />
          <rect x="27" y="55" width="48" height="2.4" rx="0.8" fill="#1e293b" />
          <rect x="27" y="60" width="50" height="1.8" rx="0.6" fill="#64748b" />
          <rect x="27" y="64.5" width="44" height="1.8" rx="0.6" fill="#94a3b8" />
          <line x1="7" y1="71.5" x2="77" y2="71.5" stroke="#e2e8f0" strokeWidth="0.6" />
          <rect x="7" y="76.5" width="15" height="2.4" rx="0.8" fill={accent} />
          <rect x="27" y="76.5" width="45" height="2.2" rx="0.8" fill="#475569" />
          <rect x="27" y="81.5" width="40" height="1.8" rx="0.6" fill="#94a3b8" />
        </>
      ) : variant === 'deedy-modern' ? (
        <>
          {/* 纯墨居中大标 + 30%/70% 智能配重非对称双栏 */}
          <rect x="22" y="8" width="40" height="5" rx="0.8" fill="#0f172a" />
          <rect x="16" y="15.5" width="52" height="1.8" rx="0.6" fill={accent} opacity="0.8" />
          <line x1="7" y1="20.5" x2="77" y2="20.5" stroke="#0f172a" strokeWidth="1" />
          {/* 左侧 30% 栏 */}
          <rect x="7" y="25" width="16" height="2.6" rx="0.6" fill={accent} />
          <rect x="7" y="30" width="18" height="2" rx="0.6" fill="#334155" />
          <rect x="7" y="34" width="16" height="1.8" rx="0.6" fill="#94a3b8" />
          <rect x="7" y="42" width="14" height="2.6" rx="0.6" fill={accent} />
          <rect x="7" y="47" width="8.5" height="3" rx="1" fill={accent} opacity="0.16" />
          <rect x="17" y="47" width="8.5" height="3" rx="1" fill={accent} opacity="0.16" />
          <rect x="7" y="52" width="11" height="3" rx="1" fill={accent} opacity="0.16" />
          <rect x="7" y="61" width="15" height="2.6" rx="0.6" fill={accent} />
          <rect x="7" y="66" width="18" height="1.8" rx="0.6" fill="#64748b" />
          <rect x="7" y="70" width="16" height="1.8" rx="0.6" fill="#94a3b8" />
          {/* 中间细分割线 */}
          <line x1="27.5" y1="24" x2="27.5" y2="108" stroke="#e2e8f0" strokeWidth="0.7" />
          {/* 右侧 70% 主叙事栏 */}
          <rect x="31" y="25" width="22" height="2.6" rx="0.6" fill={accent} />
          <rect x="31" y="30" width="46" height="2.2" rx="0.6" fill="#0f172a" />
          <rect x="31" y="34.5" width="44" height="1.8" rx="0.6" fill="#64748b" />
          <rect x="31" y="38.5" width="41" height="1.8" rx="0.6" fill="#94a3b8" />
          <rect x="31" y="46" width="46" height="2.2" rx="0.6" fill="#0f172a" />
          <rect x="31" y="50.5" width="43" height="1.8" rx="0.6" fill="#64748b" />
          <rect x="31" y="54.5" width="40" height="1.8" rx="0.6" fill="#94a3b8" />
          <rect x="31" y="63" width="20" height="2.6" rx="0.6" fill={accent} />
          <rect x="31" y="68" width="45" height="2" rx="0.6" fill="#334155" />
          <rect x="31" y="72" width="42" height="1.8" rx="0.6" fill="#94a3b8" />
        </>
      ) : variant === 'atelier-swiss' ? (
        <>
          {/* 瑞士三栏紧凑信息头 + 28mm 实色 01/02/03 建筑网格 */}
          <rect x="7" y="9" width="38" height="6" rx="0.6" fill="#0f172a" />
          <rect x="7" y="17.5" width="32" height="2" rx="0.6" fill={accent} />
          <rect x="55" y="9" width="22" height="2" rx="0.6" fill="#64748b" />
          <rect x="55" y="13.5" width="20" height="2" rx="0.6" fill="#94a3b8" />
          <rect x="55" y="18" width="18" height="2" rx="0.6" fill="#94a3b8" />
          <line x1="7" y1="24.5" x2="77" y2="24.5" stroke="#0f172a" strokeWidth="1.2" />
          {/* 01 网格行 */}
          <text x="7" y="38" fontSize="10" fontWeight="700" fill={accent} opacity="0.28">
            01
          </text>
          <rect x="25" y="30" width="22" height="2.4" rx="0.6" fill={accent} />
          <rect x="25" y="35" width="52" height="2" rx="0.6" fill="#334155" />
          <rect x="25" y="39.5" width="46" height="1.8" rx="0.6" fill="#94a3b8" />
          <line x1="7" y1="47" x2="77" y2="47" stroke="#e2e8f0" strokeWidth="0.7" />
          {/* 02 网格行 */}
          <text x="7" y="60.5" fontSize="10" fontWeight="700" fill={accent} opacity="0.28">
            02
          </text>
          <rect x="25" y="52.5" width="24" height="2.4" rx="0.6" fill={accent} />
          <rect x="25" y="57.5" width="52" height="2" rx="0.6" fill="#334155" />
          <rect x="25" y="62" width="48" height="1.8" rx="0.6" fill="#94a3b8" />
          <line x1="7" y1="69.5" x2="77" y2="69.5" stroke="#e2e8f0" strokeWidth="0.7" />
          {/* 03 网格行 */}
          <text x="7" y="83" fontSize="10" fontWeight="700" fill={accent} opacity="0.28">
            03
          </text>
          <rect x="25" y="75" width="20" height="2.4" rx="0.6" fill={accent} />
          <rect x="25" y="80" width="49" height="2" rx="0.6" fill="#475569" />
          <rect x="25" y="84.5" width="42" height="1.8" rx="0.6" fill="#94a3b8" />
        </>
      ) : variant === 'executive-ivory' ? (
        <>
          {/* 克制象牙双线权威眉栏 + 纯黑量化正文排版 */}
          <rect x="0" y="0" width="84" height="25" fill="#fbf8f3" />
          <rect x="21" y="7" width="42" height="5" rx="0.8" fill="#0f172a" />
          <rect x="25" y="14" width="34" height="2" rx="0.6" fill={accent} />
          <rect x="17" y="18.5" width="50" height="1.6" rx="0.5" fill="#64748b" />
          <line x1="0" y1="23.5" x2="84" y2="23.5" stroke={accent} strokeWidth="0.8" />
          <line x1="0" y1="25.5" x2="84" y2="25.5" stroke={accent} strokeWidth="0.8" />
          {/* 高管正文章节 */}
          <rect x="7" y="33" width="24" height="2.8" rx="0.8" fill={accent} />
          <line x1="34" y1="34.4" x2="77" y2="34.4" stroke="#e2e8f0" strokeWidth="0.8" />
          <rect x="7" y="39" width="70" height="2" rx="0.6" fill="#0f172a" />
          <rect x="7" y="43.5" width="64" height="1.8" rx="0.6" fill="#64748b" />
          <rect x="7" y="48" width="66" height="1.8" rx="0.6" fill="#94a3b8" />
          <rect x="7" y="56.5" width="26" height="2.8" rx="0.8" fill={accent} />
          <line x1="36" y1="57.9" x2="77" y2="57.9" stroke="#e2e8f0" strokeWidth="0.8" />
          <rect x="7" y="62.5" width="68" height="2" rx="0.6" fill="#0f172a" />
          <rect x="7" y="67" width="62" height="1.8" rx="0.6" fill="#64748b" />
          <rect x="7" y="71.5" width="60" height="1.8" rx="0.6" fill="#94a3b8" />
          <rect x="7" y="80" width="22" height="2.8" rx="0.8" fill={accent} />
          <line x1="32" y1="81.4" x2="77" y2="81.4" stroke="#e2e8f0" strokeWidth="0.8" />
          <rect x="7" y="86" width="64" height="2" rx="0.6" fill="#334155" />
          <rect x="7" y="90.5" width="54" height="1.8" rx="0.6" fill="#94a3b8" />
        </>
      ) : variant === 'kinetic-tech' ? (
        <>
          {/* 深空微光渐变顶带 + 竖向指标轴线 + 技能矩阵卡 */}
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#0f172a" />
              <stop offset="65%" stopColor="#1e293b" />
              <stop offset="100%" stopColor={accent} />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="84" height="25" fill={`url(#${gradId})`} />
          <rect x="0" y="24" width="84" height="1.6" fill={accent} />
          <rect x="8" y="6.5" width="32" height="4.8" rx="1" fill="#ffffff" />
          <rect x="8" y="13.5" width="46" height="2" rx="0.8" fill="#ffffff" opacity="0.72" />
          <rect x="58" y="6.5" width="18" height="5" rx="2.5" fill={accent} opacity="0.85" />
          {/* 技能矩阵胶囊带 */}
          <rect x="8" y="30" width="15" height="4.5" rx="2" fill={accent} opacity="0.14" />
          <rect x="25" y="30" width="18" height="4.5" rx="2" fill={accent} opacity="0.14" />
          <rect x="45" y="30" width="14" height="4.5" rx="2" fill={accent} opacity="0.14" />
          <rect x="61" y="30" width="15" height="4.5" rx="2" fill={accent} opacity="0.14" />
          {/* 竖向指标轴线 */}
          <rect x="8" y="40" width="2.2" height="24" rx="1" fill={accent} />
          <rect x="13" y="40" width="24" height="2.8" rx="0.8" fill={accent} />
          <rect x="13" y="46" width="63" height="2" rx="0.6" fill="#334155" />
          <rect x="13" y="50.5" width="58" height="1.8" rx="0.6" fill="#64748b" />
          <rect x="13" y="55" width="60" height="1.8" rx="0.6" fill="#94a3b8" />
          <rect x="8" y="70" width="2.2" height="22" rx="1" fill={accent} opacity="0.55" />
          <rect x="13" y="70" width="22" height="2.8" rx="0.8" fill="#0f172a" />
          <rect x="13" y="76" width="62" height="2" rx="0.6" fill="#475569" />
          <rect x="13" y="80.5" width="54" height="1.8" rx="0.6" fill="#94a3b8" />
        </>
      ) : variant === 'sidebar-ink' ? (
        <>
          {/* 48mm 省墨浅蓝灰侧栏 + 3.5mm 深蓝书脊竖条 */}
          <rect x="0" y="0" width="21" height="118" fill="#f4f7fb" />
          <rect x="0" y="0" width="2.2" height="118" fill={accent} />
          <line x1="21" y1="0" x2="21" y2="118" stroke="#e2e8f0" strokeWidth="0.8" />
          <rect x="4.5" y="10" width="13.5" height="3.8" rx="0.8" fill="#0f172a" />
          <rect x="4.5" y="16.5" width="14" height="2" rx="0.8" fill={accent} opacity="0.85" />
          <line x1="4.5" y1="22.5" x2="18.5" y2="22.5" stroke={accent} strokeOpacity="0.35" strokeWidth="0.7" />
          <rect x="4.5" y="30" width="11" height="2.4" rx="0.8" fill={accent} />
          <rect x="4.5" y="35.5" width="14" height="1.8" rx="0.6" fill="#475569" />
          <rect x="4.5" y="40" width="12" height="1.8" rx="0.6" fill="#94a3b8" />
          <rect x="4.5" y="50" width="11" height="2.4" rx="0.8" fill={accent} />
          <rect x="4.5" y="55.5" width="13" height="1.8" rx="0.6" fill="#64748b" />
          <rect x="26.5" y="12" width="24" height="3.2" rx="0.8" fill={accent} />
          <rect x="26.5" y="18.5" width="51" height="2" rx="0.8" fill="#334155" />
          <rect x="26.5" y="23.5" width="46" height="2" rx="0.8" fill="#94a3b8" />
          <rect x="26.5" y="37" width="26" height="3.2" rx="0.8" fill={accent} />
          <rect x="26.5" y="43.5" width="51" height="2" rx="0.8" fill="#334155" />
          <rect x="26.5" y="48.5" width="48" height="2" rx="0.8" fill="#94a3b8" />
          <rect x="26.5" y="62" width="22" height="3.2" rx="0.8" fill={accent} />
          <rect x="26.5" y="68.5" width="46" height="2" rx="0.8" fill="#94a3b8" />
        </>
      ) : variant === 'biz-card' ? (
        <>
          <rect x="0" y="0" width="25" height="118" fill="#f1f5f9" />
          <line x1="25" y1="0" x2="25" y2="118" stroke="#cbd5e1" strokeWidth="0.8" />
          <rect x="4" y="9" width="16" height="4" rx="1" fill="#0f172a" />
          <rect x="4" y="16" width="14" height="2" rx="1" fill={accent} />
          <line x1="4" y1="22" x2="21" y2="22" stroke={accent} strokeWidth="1.2" />
          <rect x="4" y="28" width="15" height="2" rx="1" fill="#64748b" />
          <rect x="4" y="34" width="13" height="2" rx="1" fill="#94a3b8" />
          <rect x="30" y="9" width="48" height="16" rx="3" fill={accent} opacity="0.1" />
          <rect x="34" y="13" width="18" height="2.5" rx="1" fill={accent} />
          <rect x="34" y="18" width="38" height="2" rx="1" fill="#475569" />
          <rect x="30" y="32" width="24" height="3" rx="1" fill={accent} />
          <rect x="30" y="39" width="48" height="2" rx="1" fill="#475569" />
          <rect x="30" y="44" width="42" height="2" rx="1" fill="#94a3b8" />
          <rect x="30" y="56" width="22" height="3" rx="1" fill={accent} />
          <rect x="30" y="63" width="46" height="2" rx="1" fill="#475569" />
        </>
      ) : variant === 'geek-ribbon' ? (
        <>
          <rect x="0" y="0" width="84" height="24" fill={accent} />
          <rect x="8" y="7" width="32" height="4.5" rx="1" fill="#ffffff" />
          <rect x="8" y="14" width="48" height="2.2" rx="1" fill="#ffffff" opacity="0.75" />
          <rect x="8" y="31" width="20" height="4" rx="1.5" fill={accent} />
          <rect x="8" y="39" width="68" height="2" rx="1" fill="#475569" />
          <rect x="8" y="44" width="60" height="2" rx="1" fill="#94a3b8" />
          <rect x="8" y="55" width="22" height="4" rx="1.5" fill={accent} />
          <rect x="8" y="63" width="66" height="2" rx="1" fill="#475569" />
          <rect x="8" y="68" width="58" height="2" rx="1" fill="#94a3b8" />
        </>
      ) : variant === 'ai-matrix' ? (
        <>
          <rect x="8" y="9" width="3" height="14" rx="1" fill={accent} />
          <rect x="14" y="9" width="34" height="4.5" rx="1" fill="#0f172a" />
          <rect x="14" y="17" width="44" height="2.2" rx="1" fill={accent} opacity="0.8" />
          <rect x="8" y="28" width="68" height="11" rx="2.5" fill={accent} opacity="0.09" />
          <rect x="11" y="31.5" width="12" height="4" rx="1.5" fill="#ffffff" />
          <rect x="26" y="31.5" width="14" height="4" rx="1.5" fill="#ffffff" />
          <rect x="43" y="31.5" width="12" height="4" rx="1.5" fill="#ffffff" />
          <rect x="58" y="31.5" width="14" height="4" rx="1.5" fill="#ffffff" />
          <rect x="8" y="46" width="22" height="3" rx="1" fill={accent} />
          <rect x="8" y="53" width="68" height="2" rx="1" fill="#475569" />
          <rect x="8" y="58" width="62" height="2" rx="1" fill="#94a3b8" />
          <rect x="8" y="69" width="24" height="3" rx="1" fill={accent} />
          <rect x="8" y="76" width="64" height="2" rx="1" fill="#475569" />
        </>
      ) : variant === 'campus-accent' ? (
        <>
          <rect x="0" y="0" width="84" height="4.5" fill={accent} />
          <rect x="8" y="10" width="34" height="4.5" rx="1" fill="#0f172a" />
          <rect x="8" y="17" width="48" height="2" rx="1" fill="#64748b" />
          <rect x="8" y="24" width="68" height="10" rx="2.5" fill={accent} opacity="0.12" />
          <rect x="12" y="27.5" width="36" height="3" rx="1" fill="#0f172a" />
          <rect x="56" y="27" width="16" height="4" rx="2" fill={accent} />
          <rect x="8" y="41" width="22" height="3" rx="1" fill={accent} />
          <rect x="8" y="48" width="68" height="2" rx="1" fill="#475569" />
          <rect x="8" y="53" width="60" height="2" rx="1" fill="#94a3b8" />
          <rect x="8" y="64" width="24" height="3" rx="1" fill={accent} />
          <rect x="8" y="71" width="64" height="2" rx="1" fill="#475569" />
        </>
      ) : variant === 'mbb-classic' ? (
        <>
          <rect x="22" y="9" width="40" height="4.5" rx="1" fill="#0f172a" />
          <rect x="16" y="16" width="52" height="2" rx="1" fill="#64748b" />
          <line x1="8" y1="22" x2="76" y2="22" stroke="#0f172a" strokeWidth="1.6" />
          <rect x="8" y="27" width="20" height="2.5" rx="0.5" fill="#0f172a" />
          <line x1="8" y1="31.5" x2="76" y2="31.5" stroke="#0f172a" strokeWidth="0.7" />
          <rect x="8" y="35" width="68" height="2" rx="0.5" fill="#334155" />
          <rect x="8" y="39.5" width="64" height="2" rx="0.5" fill="#64748b" />
          <rect x="8" y="47" width="24" height="2.5" rx="0.5" fill="#0f172a" />
          <line x1="8" y1="51.5" x2="76" y2="51.5" stroke="#0f172a" strokeWidth="0.7" />
          <rect x="8" y="55" width="68" height="2" rx="0.5" fill="#334155" />
          <rect x="8" y="59.5" width="62" height="2" rx="0.5" fill="#64748b" />
          <rect x="8" y="64" width="66" height="2" rx="0.5" fill="#64748b" />
        </>
      ) : variant === 'timeline-dot' ? (
        <>
          <rect x="8" y="9" width="36" height="5" rx="1" fill="#0f172a" />
          <rect x="8" y="17" width="52" height="2.2" rx="1" fill={accent} opacity="0.75" />
          <line x1="11" y1="28" x2="11" y2="96" stroke={accent} strokeWidth="1.2" opacity="0.4" />
          <circle cx="11" cy="32" r="2.2" fill={accent} />
          <rect x="17" y="30" width="26" height="3.2" rx="1" fill={accent} />
          <rect x="17" y="37" width="58" height="2" rx="1" fill="#475569" />
          <rect x="17" y="42" width="52" height="2" rx="1" fill="#94a3b8" />
          <circle cx="11" cy="56" r="2.2" fill={accent} />
          <rect x="17" y="54" width="28" height="3.2" rx="1" fill={accent} />
          <rect x="17" y="61" width="56" height="2" rx="1" fill="#475569" />
          <rect x="17" y="66" width="50" height="2" rx="1" fill="#94a3b8" />
        </>
      ) : variant === 'executive-serif' || variant === 'academic-cv' ? (
        <>
          <rect x="20" y="9" width="44" height="5" rx="1" fill={accent} />
          <rect x="26" y="17" width="32" height="2.5" rx="1" fill="#94a3b8" />
          <line x1="8" y1="24" x2="76" y2="24" stroke={accent} strokeWidth="1.5" />
          <line x1="8" y1="26.5" x2="76" y2="26.5" stroke={accent} strokeWidth="0.6" />
          <rect x="8" y="33" width="24" height="3.5" rx="1" fill={accent} />
          <rect x="8" y="40" width="68" height="2" rx="1" fill="#475569" />
          <rect x="8" y="45" width="62" height="2" rx="1" fill="#94a3b8" />
          <rect x="8" y="56" width="28" height="3.5" rx="1" fill={accent} />
          <rect x="8" y="63" width="66" height="2" rx="1" fill="#475569" />
        </>
      ) : variant === 'swiss-grid' ? (
        <>
          <rect x="8" y="9" width="38" height="5" rx="1" fill="#0f172a" />
          <line x1="8" y1="22" x2="76" y2="22" stroke="#e2e8f0" strokeWidth="1" />
          <rect x="8" y="29" width="16" height="3" rx="1" fill={accent} />
          <rect x="28" y="29" width="48" height="3" rx="1" fill="#334155" />
          <rect x="28" y="35" width="44" height="2" rx="1" fill="#94a3b8" />
          <rect x="8" y="50" width="16" height="3" rx="1" fill={accent} />
          <rect x="28" y="50" width="46" height="3" rx="1" fill="#334155" />
          <rect x="28" y="56" width="42" height="2" rx="1" fill="#94a3b8" />
          <rect x="8" y="70" width="16" height="3" rx="1" fill={accent} />
          <rect x="28" y="70" width="45" height="2" rx="1" fill="#94a3b8" />
        </>
      ) : variant === 'metric-split' ? (
        <>
          <rect x="8" y="9" width="38" height="5" rx="1" fill="#0f172a" />
          <line x1="8" y1="22" x2="76" y2="22" stroke="#e2e8f0" strokeWidth="1" />
          <rect x="8" y="29" width="44" height="3.5" rx="1" fill={accent} />
          <rect x="8" y="36" width="42" height="2" rx="1" fill="#64748b" />
          <rect x="8" y="41" width="40" height="2" rx="1" fill="#64748b" />
          <rect x="8" y="51" width="44" height="3.5" rx="1" fill={accent} />
          <rect x="8" y="58" width="42" height="2" rx="1" fill="#64748b" />
          <rect x="56" y="29" width="20" height="72" rx="3" fill="#f1f5f9" />
          <rect x="59" y="34" width="14" height="2.5" rx="1" fill={accent} />
          <rect x="59" y="40" width="12" height="2" rx="1" fill="#94a3b8" />
        </>
      ) : variant === 'global-hybrid' ? (
        <>
          <rect x="0" y="0" width="84" height="3.5" fill={accent} />
          <rect x="0" y="3.5" width="84" height="19" fill="#f8fafc" />
          <rect x="8" y="8" width="34" height="4.5" rx="1" fill="#0f172a" />
          <rect x="8" y="15" width="46" height="2" rx="1" fill={accent} />
          <line x1="0" y1="22.5" x2="84" y2="22.5" stroke="#e2e8f0" strokeWidth="1" />
          <rect x="8" y="30" width="26" height="3" rx="1" fill={accent} />
          <rect x="8" y="37" width="68" height="2" rx="1" fill="#475569" />
          <rect x="8" y="42" width="60" height="2" rx="1" fill="#94a3b8" />
          <rect x="8" y="54" width="28" height="3" rx="1" fill={accent} />
          <rect x="8" y="61" width="64" height="2" rx="1" fill="#475569" />
        </>
      ) : variant === 'scholar-ruled' ? (
        <>
          <rect x="8" y="9" width="36" height="5" rx="1" fill="#0f172a" />
          <line x1="8" y1="21" x2="76" y2="21" stroke={accent} strokeWidth="1.5" />
          <rect x="8" y="27" width="68" height="6" rx="1" fill={accent} opacity="0.12" />
          <rect x="8" y="27" width="2.5" height="6" fill={accent} />
          <rect x="8" y="37" width="66" height="2" rx="1" fill="#475569" />
          <rect x="8" y="42" width="58" height="2" rx="1" fill="#94a3b8" />
          <rect x="8" y="51" width="68" height="6" rx="1" fill={accent} opacity="0.12" />
          <rect x="8" y="51" width="2.5" height="6" fill={accent} />
          <rect x="8" y="61" width="64" height="2" rx="1" fill="#475569" />
        </>
      ) : variant === 'tech-modular' ? (
        <>
          <rect x="8" y="9" width="38" height="5" rx="1" fill="#0f172a" />
          <line x1="8" y1="21" x2="76" y2="21" stroke="#0f172a" strokeWidth="1.2" />
          <rect x="8" y="28" width="4" height="4" rx="0.8" fill={accent} />
          <rect x="15" y="28.5" width="20" height="3" rx="1" fill="#0f172a" />
          <line x1="38" y1="30" x2="76" y2="30" stroke="#e2e8f0" strokeWidth="1" />
          <rect x="8" y="37" width="68" height="2" rx="1" fill="#475569" />
          <rect x="8" y="42" width="56" height="2" rx="1" fill="#94a3b8" />
          <rect x="8" y="52" width="4" height="4" rx="0.8" fill={accent} />
          <rect x="15" y="52.5" width="22" height="3" rx="1" fill="#0f172a" />
          <line x1="40" y1="54" x2="76" y2="54" stroke="#e2e8f0" strokeWidth="1" />
          <rect x="8" y="61" width="64" height="2" rx="1" fill="#475569" />
        </>
      ) : (
        <>
          <rect x="8" y="9" width="38" height="5" rx="1" fill="#0f172a" />
          <rect x="8" y="17" width="54" height="2.5" rx="1" fill={accent} opacity="0.7" />
          <line x1="8" y1="24" x2="76" y2="24" stroke="#e2e8f0" strokeWidth="1" />
          <rect x="8" y="30" width="24" height="3.5" rx="1" fill={accent} />
          <rect x="8" y="37" width="68" height="2.2" rx="1" fill="#475569" />
          <rect x="8" y="42" width="60" height="2.2" rx="1" fill="#94a3b8" />
          <rect x="8" y="52" width="28" height="3.5" rx="1" fill={accent} />
          <rect x="8" y="59" width="66" height="2.2" rx="1" fill="#475569" />
          <rect x="8" y="64" width="62" height="2.2" rx="1" fill="#94a3b8" />
          <rect x="8" y="74" width="22" height="3.5" rx="1" fill={accent} />
          <rect x="8" y="81" width="58" height="2.2" rx="1" fill="#94a3b8" />
        </>
      )}
    </svg>
  );
}

const FLAGSHIP_THUMB_A4_WIDTH_PX = 794;

const FlagshipLiveMiniPreview = React.memo<{
  template: ResumeTemplateMeta;
  document: ResumeDocument;
}>(({ template, document: resumeDoc }) => {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [boxWidth, setBoxWidth] = useState<number>(172);

  useEffect(() => {
    const node = boxRef.current;
    if (!node) return;
    const update = () => {
      const w = Math.round(node.getBoundingClientRect().width);
      if (w > 0) setBoxWidth(w);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const scale = Math.max(0.16, Math.min(0.36, boxWidth / FLAGSHIP_THUMB_A4_WIDTH_PX));

  return (
    <div
      ref={boxRef}
      aria-hidden="true"
      data-testid={`flagship-live-thumb-${template.id}`}
      className="relative aspect-[210/297] w-full overflow-hidden rounded-lg border border-separator-border bg-background-primary-default shadow-2xs"
      style={{ colorScheme: 'only light' }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none origin-top-left select-none"
        style={{
          width: `${FLAGSHIP_THUMB_A4_WIDTH_PX}px`,
          transform: `scale(${scale})`,
        }}
      >
        <ResumeSheetRenderer
          document={resumeDoc}
          previewTemplateId={template.id}
          previewAccentColor={template.defaultAccent}
          highlightMetrics={false}
          thumbnailMode
        />
      </div>
    </div>
  );
});

FlagshipLiveMiniPreview.displayName = 'FlagshipLiveMiniPreview';

export const TemplateGalleryPanel: React.FC<TemplateGalleryPanelProps> = ({
  document: doc,
  capabilities,
  previewTemplateId,
  previewAccentColor,
  physicalMetrics,
  defaultSubTab = 'gallery',
  uiLanguage,
  onSelectTemplate,
  onPreviewProTemplate,
  onChangeLayout,
  onJumpToBilingual,
  onAutoFitOnePage,
  onResetCompactLevel,
  onOpenUpgradeModal,
}) => {
  const i18n = useOptionalI18n();
  const isEnUi = (uiLanguage ?? i18n?.locale) === 'en-US';
  const [activeSubTab, setActiveSubTab] = useState<TemplateGallerySubTab>(defaultSubTab);
  const [tierFilter, setTierFilter] = useState<'all' | 'community' | 'pro'>('all');
  const [categoryFilter, setCategoryFilter] = useState<TemplateCategory>('all');
  const [orderOpen, setOrderOpen] = useState(false);
  const [r2PanelOpen, setR2PanelOpen] = useState(false);
  const r2Runtime = useR2FontRuntime();
  const [r2UrlDraft, setR2UrlDraft] = useState(r2Runtime.baseUrl);
  const [r2UrlError, setR2UrlError] = useState<string | null>(null);

  // Cache stable document reference for the 5 flagship miniature previews so UI filter/tab changes stay crisp.
  const flagshipThumbnailDoc = useMemo<ResumeDocument>(
    () => doc,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      doc.id,
      doc.locale,
      doc.basics,
      doc.experience,
      doc.projects,
      doc.skills,
      doc.education,
      doc.certifications,
      doc.customSections,
      doc.enTranslation,
      doc.layout.density,
      doc.layout.fontScale,
      doc.layout.headingFont,
      doc.layout.bodyFont,
      doc.layout.sectionOrder,
      doc.layout.autoBalanceOnePage,
      doc.layout.compactLevel,
    ]
  );

  const activeR2Pack = R2_FONT_PACKS.find((p) => p.id === r2Runtime.packId) ?? null;

  const describeR2LoadStatus = (result: R2FontLoadResult | null): string => {
    if (!r2Runtime.enabled) {
      return isEnUi
        ? 'Disabled: 100% offline system font stack, zero external requests.'
        : '当前关闭：100% 离线系统稳态字体栈，零外网请求。';
    }
    if (r2Runtime.loading) {
      return isEnUi
        ? `Loading sliced web fonts (${R2_FONT_TIMEOUT_MS}ms timeout fallback)…`
        : `正在按需加载切片字体（${R2_FONT_TIMEOUT_MS}ms 超时自动回退）…`;
    }
    if (!result) {
      return isEnUi
        ? 'Sliced font packs enabled. Pick a typeface above to load on demand.'
        : '已开启切片字体包，选择上方字族即可按需加载。';
    }
    if (result.status === 'loaded') {
      return isEnUi
        ? `Loaded "${activeR2Pack?.labelEn ?? result.packId}" sliced font and synced to the A4 canvas.`
        : `已加载「${activeR2Pack?.labelZh ?? result.packId}」切片字体并实时同步至 A4 画布。`;
    }
    switch (result.reason) {
      case 'unconfigured':
        return isEnUi
          ? 'No R2 font domain configured; staying on the 100% offline system font stack.'
          : '尚未配置 R2 字体域名，当前自动保持 100% 离线系统稳态栈。';
      case 'invalid-base-url':
        return isEnUi
          ? 'Invalid R2 domain (must be a valid HTTPS origin prefix); fell back to system fonts.'
          : 'R2 域名格式无效（需为合法 HTTPS 域名前缀），已自动回退系统栈。';
      case 'timeout':
        return isEnUi
          ? `Sliced font load exceeded ${R2_FONT_TIMEOUT_MS}ms and fell back safely to system fonts.`
          : `切片字体加载超过 ${R2_FONT_TIMEOUT_MS}ms 已自动熔断，安全回退系统稳态栈。`;
      case 'offline':
        return isEnUi
          ? 'Offline network detected; safely fell back to the system font stack.'
          : '当前处于离线网络环境，已安全回退系统稳态字体栈。';
      case 'stylesheet-error':
      case 'font-unavailable':
        return isEnUi
          ? 'Remote sliced fonts unavailable; seamlessly fell back to system fonts.'
          : '远端切片字体暂不可用，已无缝回退系统稳态字体栈。';
      default:
        return isEnUi
          ? 'Safely fell back to the local system font stack.'
          : '已安全回退至本地系统稳态字体栈。';
    }
  };

  const handleSaveR2BaseUrl = async () => {
    const trimmed = r2UrlDraft.trim();
    if (trimmed && !normalizeR2FontBaseUrl(trimmed)) {
      setR2UrlError(
        isEnUi
          ? 'Enter a valid HTTPS origin (e.g. https://fonts.example.com) with no spaces or query params.'
          : '请输入合法 HTTPS 域名（如 https://fonts.example.com），不能含空格或查询参数。'
      );
      return;
    }
    setR2UrlError(null);
    const res = await updateR2FontBaseUrl(trimmed);
    if (!res.ok) {
      setR2UrlError(
        isEnUi
          ? 'R2 domain validation failed; kept existing system font settings.'
          : 'R2 域名校验未通过，已保留原有系统字体配置。'
      );
      return;
    }
    setR2UrlDraft(res.normalized);
  };

  const handleClearR2BaseUrl = async () => {
    setR2UrlError(null);
    setR2UrlDraft('');
    await updateR2FontBaseUrl('');
  };

  const currentTpl = getTemplateById(previewTemplateId || doc.layout.templateId);
  const isTwoColumnTpl =
    currentTpl.layoutVariant === 'sidebar-ink' ||
    currentTpl.layoutVariant === 'metric-split' ||
    currentTpl.layoutVariant === 'biz-card' ||
    currentTpl.layoutVariant === 'deedy-modern';

  const freeCount = RESUME_TEMPLATES.filter((t) => t.tier === 'community').length;
  const proCount = RESUME_TEMPLATES.filter((t) => t.tier === 'pro').length;

  const displayedAccent = (
    previewTemplateId
      ? previewAccentColor || currentTpl.defaultAccent
      : doc.layout.accentColor
  ).toUpperCase();
  const isDefaultAccent = displayedAccent === currentTpl.defaultAccent.toUpperCase();

  const currentHeadingFont = doc.layout.headingFont || 'auto';
  const currentBodyFont = doc.layout.bodyFont || 'auto';
  const compactLevel = Math.max(0, Math.min(100, Math.round(doc.layout.compactLevel ?? 0)));
  const autoBalanceOnePage = doc.layout.autoBalanceOnePage !== false;

  const { dragIndex, overIndex, getItemDragProps } = useDragReorder(
    doc.layout.sectionOrder,
    (next) => onChangeLayout({ sectionOrder: next })
  );

  const moveSection = (index: number, direction: -1 | 1) => {
    const nextOrder = [...doc.layout.sectionOrder];
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= nextOrder.length) return;
    const temp = nextOrder[index];
    nextOrder[index] = nextOrder[targetIdx];
    nextOrder[targetIdx] = temp;
    onChangeLayout({ sectionOrder: nextOrder });
  };

  const visibleTemplates = RESUME_TEMPLATES.filter((t) => {
    if (tierFilter !== 'all' && t.tier !== tierFilter) return false;
    if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
    return true;
  });

  const visibleFlagships = visibleTemplates
    .filter((t) => t.category === 'signature')
    .sort((a, b) => {
      const idxA = FLAGSHIP_DISPLAY_ORDER.indexOf(a.id);
      const idxB = FLAGSHIP_DISPLAY_ORDER.indexOf(b.id);
      return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
    });

  const visibleRegularTemplates = visibleTemplates.filter((t) => t.category !== 'signature');

  const handleResetCompact = () => {
    if (onResetCompactLevel) {
      onResetCompactLevel();
    } else {
      onChangeLayout({ compactLevel: 0 });
    }
  };

  const hasValidPhysicalMetrics = Boolean(
    physicalMetrics &&
      physicalMetrics.measured !== false &&
      physicalMetrics.contentHeightPx > 0 &&
      physicalMetrics.pageHeightPx > 0 &&
      physicalMetrics.actualPageCount > 0
  );

  const isOverflowingOnePage =
    hasValidPhysicalMetrics &&
    ((physicalMetrics?.actualPageCount ?? 1) > 1 || (physicalMetrics?.overflowMm ?? 0) > 0.5);

  const renderTemplateCard = (tpl: ResumeTemplateMeta, isFlagshipCard: boolean) => {
    const isSelected = !previewTemplateId && doc.layout.templateId === tpl.id;
    const isPreviewing = previewTemplateId === tpl.id;
    const isLocked = tpl.tier === 'pro' && !capabilities.allowProTemplates;
    const craftBadge = FLAGSHIP_CRAFT_BADGES[tpl.id];
    const thumbAriaLabel = isEnUi
      ? isLocked
        ? `Try on Pro template "${tpl.englishCode}"`
        : `Use template "${tpl.englishCode}"`
      : isLocked
        ? `试穿预览 Pro 模板「${tpl.name}」`
        : `选用模板「${tpl.name}」`;
    const thumbTitleLabel = isEnUi
      ? isLocked
        ? `Try on "${tpl.englishCode}"`
        : `Apply "${tpl.englishCode}"`
      : isLocked
        ? `试穿预览「${tpl.name}」`
        : `应用「${tpl.name}」`;

    return (
      <div
        key={tpl.id}
        className={cx(
          'group flex flex-col gap-2 rounded-2xl border p-2.5 transition-[background-color,border-color,box-shadow]',
          isSelected || isPreviewing
            ? 'border-accent-500 bg-status-blue-background/25 ring-1 ring-accent-500/40'
            : isFlagshipCard
              ? 'border-border-button-default bg-background-primary-default hover:border-border-button-hover hover:bg-background-primary-hover'
              : 'border-separator-border bg-background-primary-default hover:border-border-button-hover hover:bg-background-primary-hover'
        )}
      >
        <div className="relative w-full overflow-hidden rounded-lg">
          <div aria-hidden="true" className="template-card-preview-zoom">
            {isFlagshipCard ? (
              <FlagshipLiveMiniPreview template={tpl} document={flagshipThumbnailDoc} />
            ) : (
              <TemplateMiniSvg variant={tpl.layoutVariant} accent={tpl.defaultAccent} />
            )}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1.5 end-1.5 flex items-center gap-1"
          >
            {tpl.category === 'signature' && tpl.tier === 'pro' ? (
              <Chip color="purple" variant="caption">
                {isEnUi ? 'Flagship Pro' : '旗舰 Pro'}
              </Chip>
            ) : (
              <Chip color={tpl.tier === 'pro' ? 'orange' : 'lime'} variant="caption">
                {tpl.tier === 'pro' ? 'Pro' : isEnUi ? 'Free' : '免费'}
              </Chip>
            )}
          </div>
          <button
            type="button"
            aria-label={thumbAriaLabel}
            aria-pressed={isSelected || isPreviewing}
            onClick={() => {
              if (isLocked && onPreviewProTemplate) {
                onPreviewProTemplate(tpl);
              } else if (!isLocked) {
                onSelectTemplate(tpl);
              }
            }}
            className="absolute inset-0 z-10 block size-full cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-border-focus-ring"
            title={thumbTitleLabel}
          >
            <span className="sr-only">{thumbAriaLabel}</span>
          </button>
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <h4 className="truncate text-body-2-medium text-text-primary">
            {isEnUi ? tpl.englishCode : tpl.name}
          </h4>
          {craftBadge ? (
            <div className="truncate text-caption-2-regular text-text-secondary">
              {isEnUi ? craftBadge.en : craftBadge.zh}
            </div>
          ) : (
            <div className="truncate text-caption-2-regular text-text-secondary">
              {isEnUi ? tpl.sourceInspiration : tpl.targetPersonas}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1">
          {isLocked ? (
            <>
              {onPreviewProTemplate ? (
                <Button
                  variant={isPreviewing ? 'primary' : 'ghost'}
                  size="xs"
                  aria-pressed={isPreviewing}
                  leadingIcon={RiEyeLine}
                  className={cx(
                    'flex-1 px-1.5',
                    !isPreviewing &&
                      'border border-separator-border bg-transparent text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary active:bg-background-secondary-active'
                  )}
                  onClick={() => onPreviewProTemplate(tpl)}
                >
                  {isPreviewing
                    ? isEnUi
                      ? 'Previewing'
                      : '试穿中'
                    : isEnUi
                      ? 'Try On'
                      : '试穿'}
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={RiLockLine}
                className="flex-1 px-1.5"
                onClick={() => onOpenUpgradeModal(tpl)}
              >
                {isEnUi ? 'Unlock Pro' : '解锁 Pro'}
              </Button>
            </>
          ) : (
            <Button
              variant={isSelected ? 'primary' : 'secondary'}
              size="xs"
              className="w-full"
              leadingIcon={isSelected ? RiCheckLine : undefined}
              onClick={() => onSelectTemplate(tpl)}
            >
              {isSelected ? (isEnUi ? 'Active' : '已选用') : isEnUi ? 'Use' : '选用'}
            </Button>
          )}
        </div>
      </div>
    );
  };

  return (
    <Tabs
      selectedKey={activeSubTab}
      onSelectionChange={(key) => {
        if (key === 'gallery' || key === 'typography') {
          setActiveSubTab(key);
        }
      }}
      className="gap-3"
    >
      <TabList aria-label={isEnUi ? 'Template gallery and typography tabs' : '模板画廊与排版微调切换'}>
        <Tab id="gallery" icon={RiLayoutGridLine} className="flex-1 justify-center px-2">
          {isEnUi
            ? `Template Gallery (${RESUME_TEMPLATES.length})`
            : `模板画廊 (${RESUME_TEMPLATES.length})`}
        </Tab>
        <Tab id="typography" icon={RiEqualizerLine} className="flex-1 justify-center px-2">
          {isEnUi ? 'Layout, Color & Typography' : '版式、色板与字体微调'}
        </Tab>
      </TabList>

      {/* Sub-Tab 1 (Default First Screen): Visual-First Template Gallery with 5 Editorial Flagships */}
      <TabPanel id="gallery" className="space-y-3">
        {/* Compact Filter Bar */}
        <div className="space-y-2 rounded-2xl border border-border-button-default bg-background-primary-default p-3 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-caption-1-semibold text-text-secondary">
              {isEnUi
                ? 'Click any template to preview with your real résumé'
                : '点击任意模板即刻真简历试穿'}
            </span>
            <SegmentedControl
              aria-label={isEnUi ? 'Filter template tier' : '筛选模板版本'}
              selectedKeys={[tierFilter]}
              onSelectionChange={(keys) => {
                const first = Array.from(keys)[0];
                if (first) setTierFilter(String(first) as 'all' | 'community' | 'pro');
              }}
            >
              <SegmentedControlItem id="all">
                {isEnUi ? `All ${RESUME_TEMPLATES.length}` : `全部 ${RESUME_TEMPLATES.length}`}
              </SegmentedControlItem>
              <SegmentedControlItem id="community">
                {isEnUi ? `Free ${freeCount}` : `免费 ${freeCount}`}
              </SegmentedControlItem>
              <SegmentedControlItem id="pro">Pro {proCount}</SegmentedControlItem>
            </SegmentedControl>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {TEMPLATE_CATEGORIES.map((cat) => {
              const active = categoryFilter === cat.id;
              return (
                <Button
                  key={cat.id}
                  variant="ghost"
                  size="xs"
                  aria-pressed={active}
                  className={cx(
                    'rounded-full border',
                    active
                      ? 'border-accent-500/50 bg-status-blue-background text-accent-600 hover:bg-status-blue-background active:bg-status-blue-background'
                      : 'border-border-button-default bg-background-primary-default text-text-secondary hover:border-border-button-hover hover:bg-background-secondary-hover hover:text-text-primary active:bg-background-secondary-active'
                  )}
                  onClick={() => setCategoryFilter(cat.id)}
                >
                  {isEnUi ? cat.englishLabel : cat.label}
                </Button>
              );
            })}
          </div>
        </div>

        {/* 5 Editorial Flagship Showcase (Top of Gallery, 0-Scroll First Impression) */}
        {visibleFlagships.length > 0 ? (
          <section
            aria-label={isEnUi ? '5 Editorial Flagship Series' : '5 套出版级旗舰系列'}
            className="space-y-2.5 rounded-2xl border border-accent-500/25 bg-background-secondary-default/75 p-3.5 shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <RiAwardLine className="size-4 shrink-0 text-accent-600" aria-hidden />
                <h3 className="text-body-medium text-text-primary">
                  {isEnUi
                    ? '5 Editorial Flagship Series (Live Try-On)'
                    : '5 套出版级旗舰系列（支持真简历免费试穿）'}
                </h3>
              </div>
              <Chip color="purple" variant="caption">
                Signature Craft
              </Chip>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {visibleFlagships.map((tpl) => renderTemplateCard(tpl, true))}
            </div>
          </section>
        ) : null}

        {/* Remaining Industry & Classic Templates (No Duplicates, Total = 21) */}
        {visibleRegularTemplates.length > 0 ? (
          <section className="space-y-2.5 rounded-2xl border border-border-button-default bg-background-primary-default p-3.5 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-body-medium text-text-primary">
                {isEnUi
                  ? `Industry & Classic Templates (${visibleRegularTemplates.length})`
                  : `精排行业与经典模板（${visibleRegularTemplates.length}）`}
              </h3>
              <span className="text-caption-2-regular text-text-tertiary">
                {isEnUi ? 'Vector ATS-Friendly' : '矢量 ATS 友好'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {visibleRegularTemplates.map((tpl) => renderTemplateCard(tpl, false))}
            </div>
          </section>
        ) : null}

        {visibleTemplates.length === 0 ? (
          <div className="rounded-2xl border border-separator-border bg-background-primary-default p-6 text-center text-body-2-regular text-text-secondary">
            {isEnUi
              ? 'No templates match the current filter. Try switching category or tier above.'
              : '当前筛选条件下暂无匹配模板，请切换上方分类或版本筛选。'}
          </div>
        ) : null}
      </TabPanel>

      {/* Sub-Tab 2: Typography, 24 Editorial Palettes, R2 Fonts, 1-Page Fit & Section Order */}
      <TabPanel id="typography" className="space-y-4">
        <section className="space-y-3 rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
          <div className="flex items-center gap-2">
            <RiRulerLine className="size-4 text-accent-600" />
            <h3 className="text-body-medium text-text-primary">
              {isEnUi ? 'Layout & Colors' : '排版与配色'}
            </h3>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 rounded-xl border border-separator-border bg-background-secondary-default/75 px-3 py-2">
              <div className="flex min-w-0 items-center gap-1.5 text-caption-1-regular text-text-secondary">
                <RiGlobalLine
                  className="size-3.5 shrink-0 text-foreground-icon-secondary"
                  aria-hidden
                />
                <span className="truncate">
                  {isEnUi
                    ? 'Switch resume output language and bilingual translation in the Bilingual panel on the left.'
                    : '简历输出语言与双语翻译请在左侧「双语」面板统一切换'}
                </span>
              </div>
              {onJumpToBilingual ? (
                <Button
                  variant="ghost"
                  size="xs"
                  className="shrink-0"
                  onClick={onJumpToBilingual}
                >
                  {isEnUi ? 'Open Bilingual' : '前往双语'}
                </Button>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>{isEnUi ? 'Line Density' : '行距密度'}</Label>
                <SegmentedControl
                  aria-label={isEnUi ? 'Layout line density' : '版面行距密度'}
                  selectedKeys={[doc.layout.density]}
                  onSelectionChange={(keys) => {
                    const first = Array.from(keys)[0];
                    if (first) {
                      onChangeLayout({
                        density: String(first) as ResumeDocument['layout']['density'],
                      });
                    }
                  }}
                  className="w-full"
                >
                  <SegmentedControlItem id="compact" className="flex-1 px-1">
                    {isEnUi ? 'Tight' : '紧凑'}
                  </SegmentedControlItem>
                  <SegmentedControlItem id="standard" className="flex-1 px-1">
                    {isEnUi ? 'Standard' : '标准'}
                  </SegmentedControlItem>
                  <SegmentedControlItem id="comfortable" className="flex-1 px-1">
                    {isEnUi ? 'Relaxed' : '舒展'}
                  </SegmentedControlItem>
                </SegmentedControl>
              </div>

              <div className="space-y-1">
                <Label>{isEnUi ? 'Font Size' : '正文字号'}</Label>
                <SegmentedControl
                  aria-label={isEnUi ? 'Body font size scale' : '正文字号阶梯'}
                  selectedKeys={[doc.layout.fontScale]}
                  onSelectionChange={(keys) => {
                    const first = Array.from(keys)[0];
                    if (first) {
                      onChangeLayout({
                        fontScale: String(first) as ResumeDocument['layout']['fontScale'],
                      });
                    }
                  }}
                  className="w-full"
                >
                  <SegmentedControlItem id="sm" className="flex-1 px-1">
                    {isEnUi ? 'S' : '小'}
                  </SegmentedControlItem>
                  <SegmentedControlItem id="md" className="flex-1 px-1">
                    {isEnUi ? 'M' : '中'}
                  </SegmentedControlItem>
                  <SegmentedControlItem id="lg" className="flex-1 px-1">
                    {isEnUi ? 'L' : '大'}
                  </SegmentedControlItem>
                </SegmentedControl>
              </div>
            </div>
          </div>

          {/* One-Click Smart Compress to 1-Page Control Strip */}
          <div className="space-y-2 rounded-xl border border-separator-border bg-background-secondary-default p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-caption-1-semibold text-text-primary">
                  {isEnUi ? 'Smart 1-Page Fit' : '一页纸智能排版'}
                </span>
                {hasValidPhysicalMetrics && physicalMetrics ? (
                  <Chip
                    color={isOverflowingOnePage ? 'orange' : 'lime'}
                    variant="caption"
                    className="tabular-nums"
                  >
                    {isOverflowingOnePage
                      ? isEnUi
                        ? `${physicalMetrics.actualPageCount}p · ${physicalMetrics.actualFillPercent}% fill (+${physicalMetrics.overflowMm}mm)`
                        : `${physicalMetrics.actualPageCount} 页 · 填充 ${physicalMetrics.actualFillPercent}%（溢出 ${physicalMetrics.overflowMm}mm）`
                      : isEnUi
                        ? `${physicalMetrics.actualPageCount}p · ${physicalMetrics.actualFillPercent}% fill`
                        : `${physicalMetrics.actualPageCount} 页 · 填充 ${physicalMetrics.actualFillPercent}%`}
                  </Chip>
                ) : (
                  <Chip color="neutral" variant="caption">
                    {isEnUi ? 'Measuring height…' : '待测算页高'}
                  </Chip>
                )}
                {compactLevel > 0 ? (
                  <Chip color="blue" variant="caption" className="tabular-nums">
                    {isEnUi ? `Compact ${compactLevel}%` : `已压缩 ${compactLevel}%`}
                  </Chip>
                ) : null}
              </div>

              <div className="flex items-center gap-1.5">
                {compactLevel > 0 ? (
                  <Button
                    size="xs"
                    variant="ghost"
                    leadingIcon={RiRestartLine}
                    onClick={handleResetCompact}
                  >
                    {isEnUi ? 'Reset' : '重置'}
                  </Button>
                ) : null}
                <Button
                  size="xs"
                  variant={isOverflowingOnePage ? 'primary' : 'secondary'}
                  leadingIcon={RiContractUpDownLine}
                  disabled={!onAutoFitOnePage}
                  onClick={() => onAutoFitOnePage?.()}
                >
                  {isEnUi ? 'Fit to 1 Page' : '一键压缩至一页'}
                </Button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-separator-border/60 pt-2">
              <div className="min-w-0">
                <div className="text-caption-1-medium text-text-primary">
                  {isEnUi ? 'Adaptive One-Page Fill' : '自适应黄金满版（单页自动平衡留白）'}
                </div>
                <p
                  id="auto-balance-one-page-desc"
                  className="text-caption-2-regular text-text-tertiary"
                >
                  {!autoBalanceOnePage
                    ? compactLevel > 0
                      ? isEnUi
                        ? 'Adaptive fill is off; your manual compaction setting remains active.'
                        : '已关闭自动满版，当前仍保持手动压页压缩设置。'
                      : isEnUi
                        ? 'Auto-fill is off; keeping the template’s default spacing.'
                        : '已关闭自动满版，将保持模板默认原始间距'
                    : compactLevel > 0
                      ? isEnUi
                        ? 'Paused while 1-page compression is active; reset compression to resume.'
                        : '当前已启用压页压缩，自动满版已暂停；重置压缩后将自动恢复'
                      : isEnUi
                        ? 'Balances spacing within single-page and readability limits to minimize bottom whitespace.'
                        : '在单页与可读性上限内智能微调留白，让版面更饱满均衡'}
                </p>
              </div>
              <Switch
                size="sm"
                aria-describedby="auto-balance-one-page-desc"
                aria-label={
                  autoBalanceOnePage && compactLevel > 0
                    ? isEnUi
                      ? 'Adaptive One-Page Fill (Paused while compacting)'
                      : '自适应黄金满版（压缩态已暂停）'
                    : isEnUi
                      ? 'Adaptive One-Page Fill'
                      : '自适应黄金满版（单页自动平衡留白）'
                }
                isSelected={autoBalanceOnePage}
                onChange={(checked) => onChangeLayout({ autoBalanceOnePage: checked })}
              />
            </div>
          </div>

          {/* Independent Heading / Body Font Pickers + 5 Master Pairings */}
          <div className="space-y-2.5 border-t border-separator-border pt-3">
            <div className="flex items-center gap-1.5">
              <RiFontSize2 className="size-4 text-foreground-icon-secondary" aria-hidden />
              <span className="text-body-2-medium text-text-primary">
                {isEnUi ? 'Typography' : '字体搭配'}
              </span>
              <span className="text-caption-2-regular text-text-tertiary">
                {isEnUi ? 'Independent heading & body fonts' : '标题 / 正文独立切换'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Select
                size="sm"
                label={isEnUi ? 'Heading Font' : '标题字体'}
                triggerClassName="h-8"
                selectedKey={currentHeadingFont}
                renderValue={() => {
                  const selectedOpt = HEADING_FONT_OPTIONS.find(
                    (opt) => opt.id === currentHeadingFont
                  );
                  return (
                    <span className="truncate">
                      {isEnUi
                        ? selectedOpt?.englishName || 'Template Auto'
                        : selectedOpt?.name || '跟随模板原配'}
                    </span>
                  );
                }}
                onSelectionChange={(key) => {
                  if (key !== null) {
                    onChangeLayout({ headingFont: String(key) });
                  }
                }}
                className="w-full"
              >
                {HEADING_FONT_OPTIONS.map((opt) => (
                  <SelectItem
                    key={opt.id}
                    id={opt.id}
                    textValue={isEnUi ? opt.englishName : opt.name}
                  >
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="truncate">{isEnUi ? opt.englishName : opt.name}</span>
                      <span className="shrink-0 text-caption-2-regular text-text-tertiary">
                        {isEnUi ? (FONT_STYLE_TAG_EN[opt.id] ?? opt.role) : opt.styleTag}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </Select>

              <Select
                size="sm"
                label={isEnUi ? 'Body Font' : '正文字体'}
                triggerClassName="h-8"
                selectedKey={currentBodyFont}
                renderValue={() => {
                  const selectedOpt = BODY_FONT_OPTIONS.find((opt) => opt.id === currentBodyFont);
                  return (
                    <span className="truncate">
                      {isEnUi
                        ? selectedOpt?.englishName || 'Template Auto'
                        : selectedOpt?.name || '跟随模板原配'}
                    </span>
                  );
                }}
                onSelectionChange={(key) => {
                  if (key !== null) {
                    onChangeLayout({ bodyFont: String(key) });
                  }
                }}
                className="w-full"
              >
                {BODY_FONT_OPTIONS.map((opt) => (
                  <SelectItem
                    key={opt.id}
                    id={opt.id}
                    textValue={isEnUi ? opt.englishName : opt.name}
                  >
                    <span className="flex w-full items-center justify-between gap-2">
                      <span className="truncate">{isEnUi ? opt.englishName : opt.name}</span>
                      <span className="shrink-0 text-caption-2-regular text-text-tertiary">
                        {isEnUi ? (FONT_STYLE_TAG_EN[opt.id] ?? opt.role) : opt.styleTag}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1 text-caption-2-medium text-text-tertiary">
                <RiSparkling2Line className="size-3.5 text-accent-600" aria-hidden />
                <span>{isEnUi ? 'Curated Font Pairings' : '大师推荐字体配对'}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {CURATED_FONT_PAIRINGS.map((pairing) => {
                  const isActivePairing =
                    currentHeadingFont === pairing.headingFont &&
                    currentBodyFont === pairing.bodyFont;
                  return (
                    <Button
                      key={pairing.id}
                      size="xs"
                      variant={isActivePairing ? 'primary' : 'secondary'}
                      aria-pressed={isActivePairing}
                      title={
                        isEnUi
                          ? (FONT_PAIRING_DESC_EN[pairing.id] ?? pairing.englishName)
                          : pairing.description
                      }
                      className="rounded-full"
                      onClick={() =>
                        onChangeLayout({
                          headingFont: pairing.headingFont,
                          bodyFont: pairing.bodyFont,
                        })
                      }
                    >
                      {isEnUi ? pairing.englishName : pairing.name}
                    </Button>
                  );
                })}
              </div>
            </div>

            {/* Optional R2 cn-font-split Publication Font Pack Config (Default OFF -> 0 network requests) */}
            <div className="rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
              <Button
                variant="ghost"
                size="xs"
                aria-expanded={r2PanelOpen}
                contentClassName="min-w-0 flex-1 shrink justify-between gap-2"
                className="h-auto w-full justify-between bg-transparent px-0 py-0.5 text-start text-text-primary hover:bg-transparent active:bg-transparent"
                onClick={() => setR2PanelOpen((open) => !open)}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <RiGlobalLine
                    className="size-3.5 shrink-0 text-foreground-icon-secondary"
                    aria-hidden
                  />
                  <span className="truncate text-caption-1-semibold text-text-primary">
                    {isEnUi ? 'Publication R2 Sliced Font Packs' : '出版级 R2 切片字体包'}
                  </span>
                  <Chip
                    color={
                      !r2Runtime.enabled
                        ? 'neutral'
                        : r2Runtime.loading
                          ? 'blue'
                          : r2Runtime.result?.status === 'loaded'
                            ? 'lime'
                            : 'orange'
                    }
                    variant="caption"
                  >
                    {!r2Runtime.enabled
                      ? isEnUi
                        ? 'Offline System Stack'
                        : '离线系统稳态'
                      : r2Runtime.loading
                        ? isEnUi
                          ? 'Loading…'
                          : '加载中…'
                        : r2Runtime.result?.status === 'loaded'
                          ? isEnUi
                            ? `Loaded · ${activeR2Pack?.labelEn ?? ''}`
                            : `已加载 · ${activeR2Pack?.labelZh ?? ''}`
                          : isEnUi
                            ? 'System Fallback'
                            : '已回退系统栈'}
                  </Chip>
                </span>
                <RiArrowDownSLine
                  className={cx(
                    'size-4 shrink-0 text-text-secondary transition-transform duration-150',
                    r2PanelOpen && 'rotate-180'
                  )}
                  aria-hidden
                />
              </Button>

              {r2PanelOpen ? (
                <div className="mt-2.5 space-y-2.5 border-t border-separator-border pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-caption-1-medium text-text-primary">
                        {isEnUi ? 'Enable R2 Sliced Fonts on Demand' : '按需启用 R2 切片出版字体'}
                      </div>
                      <p className="text-caption-2-regular text-text-tertiary">
                        {isEnUi
                          ? `Off by default (zero external requests); falls back to system fonts after ${R2_FONT_TIMEOUT_MS}ms.`
                          : `默认关闭（零外网请求）；开启后 ${R2_FONT_TIMEOUT_MS}ms 超时自动熔断回退系统栈`}
                      </p>
                    </div>
                    <Switch
                      size="sm"
                      aria-label={isEnUi ? 'Enable R2 sliced font packs' : '启用 R2 切片字体包'}
                      isSelected={r2Runtime.enabled}
                      onChange={(checked) => {
                        void setR2FontEnabled(checked);
                      }}
                    />
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {R2_FONT_PACKS.map((pack) => {
                      const isActivePack = r2Runtime.enabled && r2Runtime.packId === pack.id;
                      return (
                        <Button
                          key={pack.id}
                          size="xs"
                          variant={isActivePack ? 'primary' : 'secondary'}
                          aria-pressed={isActivePack}
                          disabled={!r2Runtime.enabled || r2Runtime.loading}
                          onClick={() => {
                            void selectR2FontPack(pack.id as R2FontPackId);
                          }}
                        >
                          {isEnUi ? pack.labelEn : pack.labelZh}
                        </Button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-end gap-1.5">
                    <div className="min-w-[180px] flex-1">
                      <Input
                        label={
                          isEnUi
                            ? 'Custom Cloudflare R2 Domain (Optional)'
                            : '自有 Cloudflare R2 域名（可选）'
                        }
                        size="small"
                        type="url"
                        spellCheck={false}
                        value={r2UrlDraft}
                        onChange={(val) => {
                          setR2UrlDraft(val);
                          if (r2UrlError) setR2UrlError(null);
                        }}
                        isInvalid={Boolean(r2UrlError)}
                        errorMessage={r2UrlError ?? undefined}
                        placeholder="https://fonts.yourdomain.com"
                        inputClassName="font-mono text-caption-1-regular"
                      />
                    </div>
                    <Button
                      variant="secondary"
                      size="small"
                      disabled={r2Runtime.loading}
                      onClick={() => {
                        void handleSaveR2BaseUrl();
                      }}
                    >
                      {isEnUi ? 'Save Domain' : '保存域名'}
                    </Button>
                    {r2Runtime.baseUrl || r2UrlDraft ? (
                      <Button
                        variant="ghost"
                        size="small"
                        disabled={r2Runtime.loading}
                        onClick={() => {
                          void handleClearR2BaseUrl();
                        }}
                      >
                        {isEnUi ? 'Clear' : '清空'}
                      </Button>
                    ) : null}
                  </div>

                  <p className="text-caption-2-regular text-text-secondary">
                    {describeR2LoadStatus(r2Runtime.result)}
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          {/* 24 Curated Editorial Color Palettes (4 Groups × 6 Swatches) + Reset & Custom Picker */}
          <div className="space-y-2.5 border-t border-separator-border pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <RiPaletteLine className="size-4 text-foreground-icon-secondary" aria-hidden />
                <span className="text-body-2-medium text-text-primary">
                  {isEnUi ? 'Editorial Color Palettes (24)' : '出版级色板（24）'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="xs"
                  variant="ghost"
                  leadingIcon={RiRestartLine}
                  disabled={isDefaultAccent}
                  title={
                    isEnUi
                      ? `Reset to template default accent (${currentTpl.defaultAccent})`
                      : `恢复当前模板原配主色（${currentTpl.defaultAccent}）`
                  }
                  className={cx(
                    isDefaultAccent &&
                      'disabled:bg-transparent disabled:text-text-tertiary disabled:opacity-60'
                  )}
                  onClick={() => onChangeLayout({ accentColor: currentTpl.defaultAccent })}
                >
                  {isEnUi ? 'Reset Default' : '恢复原配'}
                </Button>
                {capabilities.allowCustomBrandAccent ? (
                  <ColorWell
                    aria-label={isEnUi ? 'Custom accent color' : '自定义主题色'}
                    value={doc.layout.accentColor}
                    swatches={COLOR_WELL_SWATCHES}
                    onChange={(color) => onChangeLayout({ accentColor: color.toString('hex') })}
                  />
                ) : null}
              </div>
            </div>

            <div className="space-y-2">
              {PALETTES_BY_GROUP.map((group) => {
                const groupEn = PALETTE_GROUP_EN[group.id];
                return (
                  <div
                    key={group.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <span
                      className="w-16 shrink-0 text-caption-2-medium text-text-secondary"
                      title={isEnUi ? (groupEn?.subtitle ?? group.id) : group.subtitle}
                    >
                      {isEnUi ? (groupEn?.label ?? group.id) : group.label}
                    </span>
                    <div className="flex flex-1 flex-wrap items-center gap-1.5">
                      {group.palettes.map((c) => {
                        const hexUpper = c.accent.toUpperCase();
                        const active = displayedAccent === hexUpper;
                        const isProLockedColor =
                          c.tier === 'pro' &&
                          !capabilities.allowCustomBrandAccent &&
                          !previewTemplateId;
                        const enPaletteName = formatPaletteEnglishName(c.id);

                        return (
                          <Button
                            key={c.id}
                            iconOnly
                            size="xs"
                            variant="ghost"
                            leadingIcon={
                              active ? RiCheckLine : isProLockedColor ? RiLockLine : undefined
                            }
                            title={
                              isEnUi
                                ? `${enPaletteName} · ${c.accent}${isProLockedColor ? ' (Pro only)' : ''}`
                                : `${c.name} · ${c.description}${isProLockedColor ? '（Pro 专属）' : ''}`
                            }
                            aria-label={
                              isEnUi ? `Select accent color: ${enPaletteName}` : `选择主题色：${c.name}`
                            }
                            aria-pressed={active}
                            onClick={() => {
                              if (isProLockedColor) {
                                onOpenUpgradeModal();
                                return;
                              }
                              onChangeLayout({ accentColor: c.accent });
                            }}
                            className={cx(
                              'palette-swatch-hover rounded-full border p-0 text-text-white active:opacity-90',
                              active
                                ? 'border-text-primary ring-2 ring-accent-500/40 ring-offset-1'
                                : 'border-border-button-default',
                              isProLockedColor && 'opacity-80'
                            )}
                            style={{ backgroundColor: c.accent }}
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-separator-border/60 pt-2.5">
              <div className="min-w-0">
                <div className="text-caption-1-medium text-text-primary">
                  {isEnUi ? 'Preview Methodology Badges' : '预览方法论徽章'}
                </div>
                <p className="text-caption-2-regular text-text-tertiary">
                  {isEnUi
                    ? 'Show XYZ / STAR / CAR tags on screen only; automatically hidden when exporting or printing.'
                    : '仅在屏幕预览标注 XYZ / STAR / CAR 标签，导出打印自动隐藏'}
                </p>
              </div>
              <Switch
                size="sm"
                aria-label={
                  isEnUi ? 'Show methodology badges in preview' : '预览显示方法论徽章'
                }
                isSelected={doc.layout.showMethodologyBadgesInPreview}
                onChange={(checked) =>
                  onChangeLayout({ showMethodologyBadgesInPreview: checked })
                }
              />
            </div>
          </div>
        </section>

        {/* Collapsible Section Order Sorter */}
        <section className="rounded-2xl border border-border-button-default bg-background-primary-default p-3.5 shadow-2xs">
          <Button
            variant="ghost"
            onClick={() => setOrderOpen((o) => !o)}
            contentClassName="min-w-0 flex-1 shrink justify-between gap-2"
            className="flex h-auto w-full justify-between gap-2 bg-transparent px-0 py-0 text-start text-text-primary hover:bg-transparent active:bg-transparent"
            aria-expanded={orderOpen}
          >
            <div className="flex items-center gap-2">
              <span className="text-body-2-medium text-text-primary">
                {isEnUi ? 'Section Order' : '分区顺序'}
              </span>
              {isTwoColumnTpl ? (
                <span className="text-caption-1-regular text-text-tertiary">
                  {isEnUi ? 'Within column' : '栏内生效'}
                </span>
              ) : null}
            </div>
            <RiArrowDownSLine
              className={cx(
                'size-4 text-text-secondary transition-transform duration-150',
                orderOpen && 'rotate-180'
              )}
            />
          </Button>

          {orderOpen ? (
            <div className="mt-2.5 space-y-1.5">
              <p className="text-caption-2-regular text-text-tertiary">
                {isEnUi
                  ? 'Drag handles or focus and press Alt+↑ / ↓ to reorder sections.'
                  : '支持拖拽手柄或聚焦后按 Alt+↑ / ↓ 调整模块顺序'}
              </p>
              <div className="divide-y divide-separator-border rounded-xl border border-separator-border bg-background-secondary-default">
                {doc.layout.sectionOrder.map((secKey, idx) => {
                  const isAsideSec =
                    secKey === 'skills' || secKey === 'education' || secKey === 'certifications';
                  const isDragging = dragIndex === idx;
                  const isDragOver = overIndex === idx && dragIndex !== null && dragIndex !== idx;
                  const sectionLabel = isEnUi
                    ? SECTION_NAME_EN_MAP[secKey]
                    : SECTION_NAME_MAP[secKey];
                  return (
                    <div
                      key={secKey}
                      {...getItemDragProps(idx)}
                      tabIndex={0}
                      aria-label={
                        isEnUi
                          ? `${sectionLabel}, item ${idx + 1}, drag or press Alt + arrow keys to reorder`
                          : `${sectionLabel}，第 ${idx + 1} 项，可拖拽或按 Alt 加方向键重排`
                      }
                      className={cx(
                        'flex items-center justify-between px-2.5 py-1.5 text-body-2-medium text-text-primary transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                        isDragging && 'opacity-50',
                        isDragOver && 'bg-status-blue-background/30 ring-1 ring-accent-500/40'
                      )}
                    >
                      <span className="flex items-center gap-1.5">
                        <RiDraggable
                          className="size-3.5 shrink-0 cursor-grab text-foreground-icon-tertiary active:cursor-grabbing"
                          aria-hidden
                        />
                        <span>
                          {idx + 1}. {sectionLabel}
                        </span>
                        {isTwoColumnTpl ? (
                          <Chip color={isAsideSec ? 'neutral' : 'blue'} variant="caption">
                            {isEnUi
                              ? isAsideSec
                                ? 'Sidebar'
                                : 'Main'
                              : isAsideSec
                                ? '侧栏'
                                : '主栏'}
                          </Chip>
                        ) : null}
                      </span>
                      <div className="flex items-center gap-1">
                        <IconButton
                          size="small"
                          icon={RiArrowUpLine}
                          disabled={idx === 0}
                          aria-label={isEnUi ? `Move ${sectionLabel} up` : `上移${sectionLabel}`}
                          onClick={() => moveSection(idx, -1)}
                        />
                        <IconButton
                          size="small"
                          icon={RiArrowDownLine}
                          disabled={idx === doc.layout.sectionOrder.length - 1}
                          aria-label={
                            isEnUi ? `Move ${sectionLabel} down` : `下移${sectionLabel}`
                          }
                          onClick={() => moveSection(idx, 1)}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </section>
      </TabPanel>
    </Tabs>
  );
};
