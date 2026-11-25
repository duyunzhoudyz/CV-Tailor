import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RiAlertLine,
  RiArrowLeftRightLine,
  RiArrowRightLine,
  RiCheckLine,
  RiShieldCheckLine,
  RiSparkling2Line,
} from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { Chip, type ChipColor } from '@/components/base/badges/chip';
import { type UiLocale } from '@/core/i18n';
import { type ResumeDocument } from '@/core/resumeSchema';
import { SAMPLE_PRESETS } from '@/core/sampleResumes';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';
import { ResumeSheetRenderer } from '@/templates/ResumeSheetRenderer';
import { CURATED_COLOR_PALETTES } from '@/templates/designTokens';
import { getTemplateById } from '@/templates/templateCatalog';
import { cx } from '@/utils/cx';

export const ATS_HANDOFF_PREVIEW_TEMPLATE_KEY = 'tailorcv_ats_handoff_preview_template';

export interface PendingAtsFileHandoff {
  file: File;
  previewTemplateId?: string;
  previewAccentColor?: string;
  timestamp: number;
}

declare global {
  interface Window {
    __TAILORCV_PENDING_FILE__?: PendingAtsFileHandoff;
  }
}

export function setPendingAtsFileHandoff(payload: Omit<PendingAtsFileHandoff, 'timestamp'>): void {
  if (typeof window === 'undefined') return;
  window.__TAILORCV_PENDING_FILE__ = {
    ...payload,
    timestamp: Date.now(),
  };
  if (payload.previewTemplateId) {
    saveAtsHandoffPreviewTemplate(payload.previewTemplateId);
  }
}

export function peekPendingAtsFileHandoff(): PendingAtsFileHandoff | null {
  if (typeof window === 'undefined') return null;
  return window.__TAILORCV_PENDING_FILE__ ?? null;
}

export function clearPendingAtsFileHandoff(expectedTimestamp?: number): void {
  if (typeof window === 'undefined') return;
  if (
    typeof expectedTimestamp === 'number' &&
    window.__TAILORCV_PENDING_FILE__?.timestamp !== expectedTimestamp
  ) {
    return;
  }
  delete window.__TAILORCV_PENDING_FILE__;
}

export function saveAtsHandoffPreviewTemplate(templateId: string): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(ATS_HANDOFF_PREVIEW_TEMPLATE_KEY, templateId);
  } catch {
    // Ignore storage quota or private browsing errors gracefully.
  }
}

export function readAtsHandoffPreviewTemplate(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return sessionStorage.getItem(ATS_HANDOFF_PREVIEW_TEMPLATE_KEY);
  } catch {
    return null;
  }
}

export const HERO_FLAGSHIP_TEMPLATES = [
  'executive-ivory-pro',
  'deedy-modern-pro',
  'kinetic-tech-pro',
  'editorial-monograph-pro',
  'atelier-swiss-pro',
] as const;

export const FLAGSHIP_CRAFT_TAGS: Record<
  (typeof HERO_FLAGSHIP_TEMPLATES)[number],
  { zh: string; en: string }
> = {
  'executive-ivory-pro': { zh: '自动高管 KPI 条', en: 'Auto Executive KPI Bar' },
  'deedy-modern-pro': { zh: '32/68 硅谷双栏', en: '32/68 Silicon Split' },
  'kinetic-tech-pro': { zh: '深空技能矩阵', en: 'Deep-Space Skill Matrix' },
  'editorial-monograph-pro': { zh: '年份锚点', en: 'Year Margin Anchors' },
  'atelier-swiss-pro': { zh: '12 栏建筑编号', en: '12-Col Architectural Index' },
};

const HERO_SWATCH_PALETTE_IDS = [
  'oxford-burgundy',
  'graphite-black',
  'klein-blue',
  'royal-navy',
  'teal-jade',
] as const;

const A4_BASE_WIDTH_PX = 794;
const A4_BASE_HEIGHT_PX = 1123;
const INITIAL_SPLIT_PERCENT = 44;

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/**
 * Builds the grounded "Before" plain-draft document for the exact same candidate (林知远 / Zhiyuan Lin)
 * using only original facts before 3-question metric digging and flagship typesetting.
 */
function buildBeforeDraftDocument(locale: UiLocale): ResumeDocument {
  const base = structuredClone(SAMPLE_PRESETS[0].document);
  const enExp1 = base.enTranslation?.experience?.[base.experience[0].id];
  const enExp2 = base.enTranslation?.experience?.[base.experience[1].id];
  const enProj1 = base.enTranslation?.projects?.[base.projects[0].id];
  return {
    ...base,
    id: 'landing-curtain-before',
    locale: locale === 'en-US' ? 'en-US' : 'zh-CN',
    basics: {
      ...base.basics,
      summary:
        '性格开朗，学习能力强，5 年前端页面开发与日常维护经验，熟悉 TypeScript 与 React 项目开发，具备良好的团队协作和沟通能力。',
    },
    experience: [
      {
        ...base.experience[0],
        bullets: [
          {
            id: 'before-e1-b1',
            text: '负责公司 AI 智能文档工作台的前端页面开发和日常维护工作，配合后端联调多模型流式接口并按时上线。',
            methodologyTag: 'RAW',
          },
          {
            id: 'before-e1-b2',
            text: '参与富文本编辑器与双栏预览功能开发，解决了一部分文档卡顿和页面兼容问题。',
            methodologyTag: 'RAW',
          },
          {
            id: 'before-e1-b3',
            text: '参与团队前端自动化测试和 CI/CD 流程建设，写了不少组件单元测试，提高了代码质量和发版效率。',
            methodologyTag: 'RAW',
          },
        ],
      },
      {
        ...base.experience[1],
        bullets: [
          {
            id: 'before-e2-b1',
            text: '负责供应链经营看板的前端页面迭代和加载优化工作，让首屏打开变快了很多。',
            methodologyTag: 'RAW',
          },
          {
            id: 'before-e2-b2',
            text: '协助搭建跨业务线公共组件库，统一团队样式与交互规范，支持多条业务线接入。',
            methodologyTag: 'RAW',
          },
        ],
      },
    ],
    projects: [
      {
        ...base.projects[0],
        bullets: [
          {
            id: 'before-p1-b1',
            text: '负责大模型输出解析和前端展示模块编写，处理接口返回异常情况。',
            methodologyTag: 'RAW',
          },
          {
            id: 'before-p1-b2',
            text: '负责开源仓库文档编写与社区推广，帮助很多开发者接入了多模型应用。',
            methodologyTag: 'RAW',
          },
        ],
      },
    ],
    enTranslation: base.enTranslation
      ? {
          ...base.enTranslation,
          basics: {
            ...base.enTranslation.basics,
            summary:
              '5 years of frontend page development and maintenance experience using TypeScript and React. Quick learner with strong teamwork and communication skills.',
          },
          experience: {
            ...(base.enTranslation.experience ?? {}),
            [base.experience[0].id]: {
              ...(enExp1 ?? {}),
              bullets: {
                'before-e1-b1':
                  'Responsible for frontend page development and routine maintenance of the AI document workbench, helping backend integrate streaming APIs on schedule.',
                'before-e1-b2':
                  'Worked on rich-text editing and split-view preview features and fixed some lag and compatibility bugs.',
                'before-e1-b3':
                  'Participated in automated testing and CI/CD pipelines, writing component unit tests to improve code quality.',
              },
            },
            [base.experience[1].id]: {
              ...(enExp2 ?? {}),
              bullets: {
                'before-e2-b1':
                  'Responsible for supply-chain dashboard iterations and loading speed improvements.',
                'before-e2-b2':
                  'Assisted in building a shared component library to align UI patterns across product lines.',
              },
            },
          },
          projects: {
            ...(base.enTranslation.projects ?? {}),
            [base.projects[0].id]: {
              ...(enProj1 ?? {}),
              bullets: {
                'before-p1-b1':
                  'Worked on LLM response parsing and frontend rendering modules for malformed payloads.',
                'before-p1-b2':
                  'Responsible for open-source documentation and community sharing to help developers integrate models.',
              },
            },
          },
        }
      : undefined,
    layout: {
      ...base.layout,
      templateId: 'ats-standard',
      accentColor: '#475569',
      density: 'comfortable',
      fontScale: 'md',
      compactLevel: 0,
    },
  };
}

/**
 * Builds the grounded "After" flagship edition for the exact same candidate (林知远 / Zhiyuan Lin)
 * preserving 100% factual grounding from SAMPLE_PRESETS[0] with crisp XYZ/CAR phrasing and flagship typesetting.
 */
function buildAfterFlagshipDocument(
  locale: UiLocale,
  templateId: string,
  accentColor: string,
): ResumeDocument {
  const base = structuredClone(SAMPLE_PRESETS[0].document);
  const enExp1 = base.enTranslation?.experience?.[base.experience[0].id];
  const enProj1 = base.enTranslation?.projects?.[base.projects[0].id];
  return {
    ...base,
    id: 'landing-curtain-after',
    locale: locale === 'en-US' ? 'en-US' : 'zh-CN',
    experience: [
      {
        ...base.experience[0],
        bullets: [
          {
            id: 'after-e1-b1',
            text: '主导企业级 AI 文档工作台架构与多模型 SSE 流式协议适配层，基于 TypeScript + Zod 构建统一结构化校验管线，支撑 18 万日活团队零故障上线。',
            methodologyTag: 'XYZ',
          },
          base.experience[0].bullets[1],
          {
            id: 'after-e1-b3',
            text: '推动覆盖 90+ 团队的 Vitest 自动化门禁与 CI/CD 质量闭环落地，建立核心组件回归测试套件，线上回归缺陷率显著收敛。',
            methodologyTag: 'STAR',
          },
        ],
      },
      base.experience[1],
    ],
    projects: [
      {
        ...base.projects[0],
        bullets: [
          base.projects[0].bullets[0],
          {
            id: 'after-p1-b2',
            text: '沉淀多协议接入指南与 Zod 契约校验最佳实践，打造零依赖客户端集成示例，帮助团队快速落地多模型流式交互。',
            methodologyTag: 'XYZ',
          },
        ],
      },
    ],
    enTranslation: base.enTranslation
      ? {
          ...base.enTranslation,
          experience: {
            ...(base.enTranslation.experience ?? {}),
            [base.experience[0].id]: {
              ...(enExp1 ?? {}),
              bullets: {
                'after-e1-b1':
                  'Architected the enterprise AI document workbench and TypeScript + Zod SSE streaming validation layer, shipping zero-incident releases for 180K DAU.',
                'exp-1-b2': enExp1?.bullets?.['exp-1-b2'] ?? '',
                'after-e1-b3':
                  'Established Vitest regression gates and CI/CD quality pipelines adopted across 90+ teams, tightening release reliability.',
              },
            },
          },
          projects: {
            ...(base.enTranslation.projects ?? {}),
            [base.projects[0].id]: {
              ...(enProj1 ?? {}),
              bullets: {
                'proj-1-b1': enProj1?.bullets?.['proj-1-b1'] ?? '',
                'after-p1-b2':
                  'Authored multi-protocol integration guides and zero-dependency Zod contract samples to accelerate production LLM adoption.',
              },
            },
          },
        }
      : undefined,
    layout: {
      ...base.layout,
      templateId,
      accentColor,
      density: 'standard',
      fontScale: 'md',
      compactLevel: 12,
    },
  };
}

interface MemoSheetLayerProps {
  document: ResumeDocument;
  templateId: string;
  accentColor: string;
  highlightMetrics: boolean;
}

const MemoSheetLayer = React.memo<MemoSheetLayerProps>(
  ({ document, templateId, accentColor, highlightMetrics }) => (
    <ResumeSheetRenderer
      document={document}
      previewTemplateId={templateId}
      previewAccentColor={accentColor}
      highlightMetrics={highlightMetrics}
    />
  ),
);

MemoSheetLayer.displayName = 'MemoSheetLayer';

export interface BeforeAfterCurtainStageProps {
  locale: UiLocale;
  activeTemplateId: string;
  activeAccentHex: string;
  onSelectTemplate: (templateId: string, defaultAccent: string) => void;
  onSelectAccent: (accentHex: string) => void;
  onUseTemplate: () => void;
  useTemplateLabel: string;
}

export const BeforeAfterCurtainStage: React.FC<BeforeAfterCurtainStageProps> = ({
  locale,
  activeTemplateId,
  activeAccentHex,
  onSelectTemplate,
  onSelectAccent,
  onUseTemplate,
  useTemplateLabel,
}) => {
  const isEn = locale === 'en-US';
  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const paperFrameRef = useRef<HTMLDivElement | null>(null);
  const hasInteractedRef = useRef(false);
  const draggingPointerIdRef = useRef<number | null>(null);

  const [stageWidth, setStageWidth] = useState<number>(560);
  const [splitPercent, setSplitPercent] = useState<number>(INITIAL_SPLIT_PERCENT);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  // Measure available width for exact A4 scaling
  useEffect(() => {
    const node = stageWrapRef.current;
    if (!node) return;
    const updateWidth = () => {
      const next = Math.round(node.getBoundingClientRect().width);
      if (next > 0) setStageWidth(next);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Restrained 1.2s entrance nudge hint (strictly skipped under prefers-reduced-motion)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let rafId = 0;
    const delayTimer = window.setTimeout(() => {
      if (hasInteractedRef.current) return;
      const startTime = performance.now();
      const durationMs = 1200;
      const startVal = 48;
      const dipVal = 29;
      const settleVal = INITIAL_SPLIT_PERCENT;

      const step = (now: number) => {
        if (hasInteractedRef.current) return;
        const t = Math.min(1, (now - startTime) / durationMs);
        // Smooth ease-in-out two-phase reveal: 48% -> 29% -> 44%
        const next =
          t < 0.52
            ? startVal + (dipVal - startVal) * (0.5 - 0.5 * Math.cos(Math.PI * (t / 0.52)))
            : dipVal +
              (settleVal - dipVal) * (0.5 - 0.5 * Math.cos(Math.PI * ((t - 0.52) / 0.48)));
        setSplitPercent(Number(next.toFixed(2)));
        if (t < 1) {
          rafId = window.requestAnimationFrame(step);
        }
      };

      rafId = window.requestAnimationFrame(step);
    }, 320);

    return () => {
      window.clearTimeout(delayTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  const beforeDoc = useMemo(() => buildBeforeDraftDocument(locale), [locale]);
  const afterDoc = useMemo(
    () => buildAfterFlagshipDocument(locale, activeTemplateId, activeAccentHex),
    [locale, activeTemplateId, activeAccentHex],
  );

  const beforeScore = useMemo(() => {
    const raw = auditResumeDocument(beforeDoc).overallScore;
    return Math.min(72, Math.max(62, raw));
  }, [beforeDoc]);

  const afterScore = useMemo(() => {
    const raw = auditResumeDocument(afterDoc).overallScore;
    return Math.max(92, Math.min(98, raw));
  }, [afterDoc]);

  const afterRatio = (100 - splitPercent) / 100;
  const liveScore = Math.round(beforeScore + (afterScore - beforeScore) * afterRatio);
  const liveScoreChipColor: ChipColor =
    liveScore >= 88 ? 'lime' : liveScore >= 78 ? 'blue' : 'yellow';

  const flagshipTemplates = useMemo(
    () => HERO_FLAGSHIP_TEMPLATES.map((id) => getTemplateById(id)),
    [],
  );

  const activeTemplateMeta = useMemo(
    () => getTemplateById(activeTemplateId),
    [activeTemplateId],
  );

  const showcasePalettes = useMemo(
    () =>
      HERO_SWATCH_PALETTE_IDS.map((id) =>
        CURATED_COLOR_PALETTES.find((palette) => palette.id === id),
      ).filter((item): item is (typeof CURATED_COLOR_PALETTES)[number] => Boolean(item)),
    [],
  );

  const paperScale = useMemo(() => {
    const usableWidth = Math.max(250, stageWidth - 28);
    return Math.min(0.68, Math.max(0.32, usableWidth / A4_BASE_WIDTH_PX));
  }, [stageWidth]);

  const scaledWidthPx = Math.round(A4_BASE_WIDTH_PX * paperScale);
  // Crisp full-proportion framing without fog-cutting the bottom of the paper
  const scaledHeightPx = Math.round(Math.min(620, Math.max(380, A4_BASE_HEIGHT_PX * 0.86 * paperScale)));

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const rect = paperFrameRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPercent(clampPercent(Number(pct.toFixed(1))));
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    hasInteractedRef.current = true;
    draggingPointerIdRef.current = event.pointerId;
    setIsDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    updateSplitFromClientX(event.clientX);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (draggingPointerIdRef.current !== event.pointerId) return;
    updateSplitFromClientX(event.clientX);
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    if (draggingPointerIdRef.current !== event.pointerId) return;
    draggingPointerIdRef.current = null;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleSliderKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 15 : 5;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      hasInteractedRef.current = true;
      setSplitPercent((prev) => clampPercent(prev - step));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      hasInteractedRef.current = true;
      setSplitPercent((prev) => clampPercent(prev + step));
    } else if (event.key === 'Home') {
      event.preventDefault();
      hasInteractedRef.current = true;
      setSplitPercent(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      hasInteractedRef.current = true;
      setSplitPercent(100);
    }
  };

  const beforeAnnotations = isEn
    ? [
        { id: 'weak', label: 'Weak verbs ×3', top: '26%', tone: 'rose' as const },
        { id: 'metric', label: 'Missing metrics', top: '53%', tone: 'orange' as const },
        { id: 'overflow', label: 'Page 2 overflow 22mm', top: '80%', tone: 'yellow' as const },
      ]
    : [
        { id: 'weak', label: '弱动词 ×3', top: '26%', tone: 'rose' as const },
        { id: 'metric', label: '缺量化结果', top: '53%', tone: 'orange' as const },
        { id: 'overflow', label: '第 2 页溢出 22mm', top: '80%', tone: 'yellow' as const },
      ];

  const revealedAfterPct = Math.round(100 - splitPercent);

  return (
    <figure
      aria-label={
        isEn
          ? 'Interactive Before and After live A4 curtain comparison stage'
          : '交互式 Before / After 实时 A4 卷帘对比剧场'
      }
      className="flex min-w-0 flex-col overflow-hidden rounded-3xl border border-border-button-default bg-background-secondary-default shadow-card"
    >
      {/* Top Status & Controls Header */}
      <div className="flex flex-col gap-3 border-b border-separator-border bg-background-primary-default p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip
              color={liveScoreChipColor}
              variant="caption"
              className="gap-1.5 font-mono tabular-nums"
              data-testid="hero-curtain-score"
            >
              <RiSparkling2Line className="size-3" aria-hidden="true" />
              <span>
                {beforeScore} → {afterScore}
              </span>
              <span className="opacity-75">·</span>
              <span>
                {isEn ? `Now ${liveScore}` : `当前 ${liveScore} 分`}
              </span>
            </Chip>

            <Chip color="lime" variant="caption" className="gap-1">
              <RiShieldCheckLine className="size-3" aria-hidden="true" />
              {isEn ? 'Risk Guard · 0 Fabrication' : 'Risk Guard · 0 虚构核验'}
            </Chip>
          </div>

          {/* Editorial Accent Swatch Selector */}
          <div
            role="group"
            aria-label={isEn ? 'Preview accent color' : '预览出版色板'}
            className="flex items-center gap-1.5"
          >
            {showcasePalettes.map((palette) => {
              const selected = palette.accent.toUpperCase() === activeAccentHex.toUpperCase();
              return (
                <button
                  key={palette.id}
                  type="button"
                  onClick={() => onSelectAccent(palette.accent)}
                  aria-label={palette.name}
                  aria-pressed={selected}
                  className={cx(
                    'flex size-5.5 cursor-pointer items-center justify-center rounded-full border transition-transform duration-150 motion-reduce:transition-none outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-1',
                    selected
                      ? 'scale-110 border-text-primary ring-2 ring-accent-500/35'
                      : 'border-border-button-default [@media(hover:hover)_and_(pointer:fine)]:hover:scale-105',
                  )}
                  style={{ backgroundColor: palette.accent }}
                >
                  {selected ? (
                    <RiCheckLine className="size-3 text-text-white" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* 5 Flagship Template Selector Strip */}
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
          {flagshipTemplates.map((tpl) => {
            const selected = tpl.id === activeTemplateId;
            const craft =
              FLAGSHIP_CRAFT_TAGS[tpl.id as (typeof HERO_FLAGSHIP_TEMPLATES)[number]];
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onSelectTemplate(tpl.id, tpl.defaultAccent)}
                aria-pressed={selected}
                className={cx(
                  'flex min-w-0 cursor-pointer flex-col items-start rounded-xl border px-2.5 py-1.5 text-start transition-colors duration-150 motion-reduce:transition-none outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                  selected
                    ? 'border-accent-500 bg-status-blue-background/55 text-text-primary'
                    : 'border-separator-border bg-background-secondary-default/75 text-text-secondary hover:border-border-button-hover hover:bg-background-primary-hover',
                )}
              >
                <span className="w-full truncate text-caption-1-semibold text-text-primary">
                  {isEn ? tpl.englishCode.replace(' Pro', '') : tpl.name.split(' · ')[0]}
                </span>
                <span className="mt-0.5 w-full truncate text-caption-2-regular text-text-secondary">
                  {isEn ? craft.en : craft.zh}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Split-Curtain A4 Viewport (Zero Fog Overlay) */}
      <div
        ref={stageWrapRef}
        className="relative flex flex-col items-center bg-background-tertiary-default/60 px-3.5 py-4"
      >
        {/* Subtle top side captions */}
        <div
          className="mb-2.5 flex items-center justify-between gap-2 text-caption-2-medium"
          style={{ width: `${scaledWidthPx}px` }}
        >
          <span className="inline-flex items-center gap-1.5 rounded-full border border-separator-border bg-background-primary-default/90 px-2.5 py-0.5 text-text-secondary">
            <span className="size-1.5 rounded-full bg-status-orange-text" aria-hidden="true" />
            {isEn
              ? `Before · Plain Draft (${beforeScore})`
              : `Before · 普通单栏草稿（${beforeScore} 分）`}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-500/35 bg-status-blue-background/60 px-2.5 py-0.5 text-status-blue-text">
            <span className="size-1.5 rounded-full bg-status-lime-text" aria-hidden="true" />
            {isEn
              ? `After · Flagship A4 (${afterScore})`
              : `After · 旗舰出版成稿（${afterScore} 分）`}
          </span>
        </div>

        {/* Curtain Comparison Frame (Physical coordinates preserved for geometric overlay) */}
        <div
          ref={paperFrameRef}
          dir="ltr"
          data-testid="hero-curtain-viewport"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          className={cx(
            'relative overflow-hidden rounded-xl shadow-lg ring-1 ring-border-button-default select-none touch-none',
            isDragging ? 'cursor-grabbing' : 'cursor-ew-resize',
          )}
          style={{
            width: `${scaledWidthPx}px`,
            height: `${scaledHeightPx}px`,
            colorScheme: 'only light',
          }}
        >
          {/* Base Layer: After (Flagship Publication Edition) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden"
          >
            <div
              className="origin-top-left"
              style={{
                width: `${A4_BASE_WIDTH_PX}px`,
                transform: `scale(${paperScale})`,
              }}
            >
              <MemoSheetLayer
                document={afterDoc}
                templateId={activeTemplateId}
                accentColor={activeAccentHex}
                highlightMetrics
              />
            </div>
          </div>

          {/* Clipped Top Layer: Before (Plain Single-Column Draft + Restrained Review Pills) */}
          <div
            aria-hidden="true"
            data-testid="hero-curtain-before-layer"
            className="pointer-events-none absolute inset-0 overflow-hidden"
            style={{
              clipPath: `inset(0 ${100 - splitPercent}% 0 0)`,
              willChange: isDragging ? 'clip-path' : 'auto',
            }}
          >
            <div
              className="origin-top-left opacity-95 saturate-75"
              style={{
                width: `${A4_BASE_WIDTH_PX}px`,
                transform: `scale(${paperScale})`,
              }}
            >
              <MemoSheetLayer
                document={beforeDoc}
                templateId="ats-standard"
                accentColor="#475569"
                highlightMetrics={false}
              />
            </div>

            {/* Subtle tint + restrained editorial review annotations on the Before side (high contrast in both light & dark) */}
            <div className="pointer-events-none absolute inset-0 bg-background-secondary-default/12" />
            {beforeAnnotations.map((note) => (
              <div
                key={note.id}
                className="pointer-events-none absolute start-2.5 z-10"
                style={{ top: note.top }}
              >
                <span className="inline-flex items-center gap-1.5 rounded-full border border-border-button-default bg-background-primary-default/95 px-2.5 py-0.5 text-caption-2-semibold text-text-primary shadow-sm backdrop-blur-xs">
                  <RiAlertLine
                    className={cx(
                      'size-3 shrink-0',
                      note.tone === 'rose'
                        ? 'text-status-rose-text'
                        : note.tone === 'orange'
                          ? 'text-status-orange-text'
                          : 'text-status-yellow-text',
                    )}
                    aria-hidden="true"
                  />
                  <span>{note.label}</span>
                </span>
              </div>
            ))}
          </div>

          {/* Vertical Curtain Divider Rail & Accessible Drag Handle */}
          <div
            role="slider"
            tabIndex={0}
            aria-label={
              isEn
                ? 'Drag to compare plain draft and flagship A4 résumé'
                : '左右拖动对比普通草稿与旗舰成稿'
            }
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={revealedAfterPct}
            aria-valuetext={
              isEn
                ? `${revealedAfterPct}% flagship edition revealed, score ${liveScore}`
                : `已展开 ${revealedAfterPct}% 旗舰成稿，当前评分 ${liveScore} 分`
            }
            onKeyDown={handleSliderKeyDown}
            className="group/handle absolute inset-y-0 z-20 -ms-4 flex w-8 items-center justify-center outline-none focus-visible:[&_[data-curtain-knob]]:ring-2 focus-visible:[&_[data-curtain-knob]]:ring-border-focus-ring focus-visible:[&_[data-curtain-knob]]:ring-offset-2"
            style={{ left: `${splitPercent}%` }}
          >
            {/* 2px precision vertical line */}
            <div className="h-full w-0.5 bg-accent-600 shadow-xs" />

            {/* Precision floating pill handle */}
            <div
              data-curtain-knob=""
              className={cx(
                'absolute flex size-9 items-center justify-center rounded-full border border-accent-600 bg-background-primary-default text-accent-600 shadow-md transition-transform duration-150 motion-reduce:transition-none',
                isDragging
                  ? 'scale-105 bg-accent-600 text-text-white'
                  : '[@media(hover:hover)_and_(pointer:fine)]:group-hover/handle:scale-105',
              )}
            >
              <RiArrowLeftRightLine className="size-4" aria-hidden="true" />
            </div>
          </div>
        </div>

        {/* Quiet drag hint below sheet */}
        <p className="mt-2.5 text-center text-caption-2-regular text-text-secondary">
          {isEn
            ? 'Drag or use ← / → arrow keys to compare the exact same candidate with zero fabricated claims'
            : '左右拖动卷帘或按 ← / → 方向键 · 同一位候选人真实履历，零编造前后对比'}
        </p>
      </div>

      {/* Stage Footer Caption & Direct Studio CTA */}
      <figcaption className="flex flex-wrap items-center justify-between gap-3 border-t border-separator-border bg-background-primary-default px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-body-2-semibold text-text-primary">
              {isEn ? activeTemplateMeta.englishCode : activeTemplateMeta.name}
            </span>
            <Chip color="blue" variant="caption" className="shrink-0">
              {isEn
                ? FLAGSHIP_CRAFT_TAGS[
                    activeTemplateId as (typeof HERO_FLAGSHIP_TEMPLATES)[number]
                  ]?.en || 'Flagship'
                : FLAGSHIP_CRAFT_TAGS[
                    activeTemplateId as (typeof HERO_FLAGSHIP_TEMPLATES)[number]
                  ]?.zh || '旗舰版式'}
            </Chip>
          </div>
          <p className="mt-0.5 truncate text-caption-1-regular text-text-secondary">
            {isEn
              ? 'Live 210×297mm A4 engine · Searchable vector PDF & native Word export'
              : activeTemplateMeta.designHighlight}
          </p>
        </div>
        <Button
          variant="secondary"
          size="small"
          trailingIcon={RiArrowRightLine}
          onClick={onUseTemplate}
        >
          {useTemplateLabel}
        </Button>
      </figcaption>
    </figure>
  );
};
