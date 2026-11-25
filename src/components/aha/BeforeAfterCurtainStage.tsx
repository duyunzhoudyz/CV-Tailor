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
import { createStableId, type ResumeDocument } from '@/core/resumeSchema';
import { SAMPLE_PRESETS } from '@/core/sampleResumes';
import { verifyEditedCandidate } from '@/methodology/aiRiskGuard';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';
import { ResumeSheetRenderer } from '@/templates/ResumeSheetRenderer';
import { CURATED_COLOR_PALETTES } from '@/templates/designTokens';
import { getTemplateById } from '@/templates/templateCatalog';
import { cx } from '@/utils/cx';

export interface PendingAtsFileHandoff {
  handoffId: string;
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

const activeAtsHandoffMounts = new Set<string>();

export function setPendingAtsFileHandoff(
  payload: Omit<PendingAtsFileHandoff, 'timestamp' | 'handoffId'>,
): string {
  const handoffId = createStableId('ats-handoff');
  if (typeof window === 'undefined') return handoffId;
  window.__TAILORCV_PENDING_FILE__ = {
    ...payload,
    handoffId,
    timestamp: Date.now(),
  };
  return handoffId;
}

export function peekPendingAtsFileHandoff(): PendingAtsFileHandoff | null {
  if (typeof window === 'undefined') return null;
  return window.__TAILORCV_PENDING_FILE__ ?? null;
}

export function clearPendingAtsFileHandoff(expectedHandoffId?: string | number): void {
  if (typeof window === 'undefined') return;
  const current = window.__TAILORCV_PENDING_FILE__;
  if (!current) return;
  if (typeof expectedHandoffId === 'string' && current.handoffId !== expectedHandoffId) {
    return;
  }
  if (typeof expectedHandoffId === 'number' && current.timestamp !== expectedHandoffId) {
    return;
  }
  delete window.__TAILORCV_PENDING_FILE__;
}

/**
 * Registers an active StandaloneAtsPage mount for a specific handoffId so StrictMode's
 * synchronous mount->cleanup->remount cycle does not drop the file while real unmount/navigation
 * clears it immediately in a microtask.
 */
export function registerAtsHandoffMount(handoffId: string): () => void {
  activeAtsHandoffMounts.add(handoffId);
  return () => {
    activeAtsHandoffMounts.delete(handoffId);
    queueMicrotask(() => {
      if (!activeAtsHandoffMounts.has(handoffId)) {
        clearPendingAtsFileHandoff(handoffId);
      }
    });
  };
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
 * Builds the grounded "Before" plain-draft document for the exact same candidate (林知远 / Zhiyuan Lin).
 * Every numeric fact and ownership boundary matches the paired "After" rewrite so verifyEditedCandidate passes 100%.
 */
export function buildBeforeDraftDocument(locale: UiLocale): ResumeDocument {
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
        '性格开朗，学习能力强，5 年前端开发与日常维护经验，参与日活 18 万研发协同平台与多模型 AI 编程工作台建设，做过核心首屏 LCP 优化（3.4s 降到 1.2s），参与覆盖 90+ 团队的质量门禁体系，具备良好的团队协作和沟通能力。',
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
            text: '主导做了富文本和双栏预览渲染改造，用了虚拟化和 Web Worker，把万字长文档键入延迟从 280ms 降到了 42ms，崩溃率降了 92%。',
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
            text: '负责供应链经营看板首屏加载优化，做了代码分割、请求预取和资源预压缩，让首屏 LCP 从 3.4s 降到 1.2s，周留存提升了 14.5%。',
            methodologyTag: 'RAW',
          },
          {
            id: 'before-e2-b2',
            text: '负责搭建基于 pnpm Workspace 的跨业务线组件库，做了 46 个无障碍基础组件，覆盖 6 条产品线，新页面交付周期缩短 35%。',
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
            text: '负责大模型返回 JSON 截断和格式问题处理，写了状态机解析和字段归一化，把结构化解析成功率从 83.4% 提到 99.6%。',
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
              'Quick learner with strong communication skills and 5 years of frontend development experience. Contributed to a 180K-DAU collaboration suite and multi-model AI coding workbench, cutting core LCP from 3.4s to 1.2s and supporting quality gates across 90+ teams.',
          },
          experience: {
            ...(base.enTranslation.experience ?? {}),
            [base.experience[0].id]: {
              ...(enExp1 ?? {}),
              bullets: {
                'before-e1-b1':
                  'Responsible for frontend page development and routine maintenance of the AI document workbench, helping backend integrate multi-model streaming APIs on schedule.',
                'before-e1-b2':
                  'Led rich-text and split-pane preview rendering updates using virtualization and Web Workers, reducing 10k-word typing latency from 280ms to 42ms and cutting crashes by 92%.',
                'before-e1-b3':
                  'Participated in automated testing and CI/CD pipelines, writing component unit tests to improve code quality and release efficiency.',
              },
            },
            [base.experience[1].id]: {
              ...(enExp2 ?? {}),
              bullets: {
                'before-e2-b1':
                  'Responsible for supply-chain dashboard loading optimization with code splitting, prefetching, and pre-compression, cutting LCP from 3.4s to 1.2s and lifting weekly retention by 14.5%.',
                'before-e2-b2':
                  'Built a pnpm Workspace shared UI library with 46 accessible primitives across 6 product lines, shortening new feature delivery cycles by 35%.',
              },
            },
          },
          projects: {
            ...(base.enTranslation.projects ?? {}),
            [base.projects[0].id]: {
              ...(enProj1 ?? {}),
              bullets: {
                'before-p1-b1':
                  'Worked on LLM truncated JSON parsing and field normalization with a state-machine parser, raising structured parse success from 83.4% to 99.6%.',
                'before-p1-b2':
                  'Responsible for open-source documentation and community sharing to help developers integrate multi-model workflows.',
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
 * Builds the grounded "After" flagship edition for the exact same candidate (林知远 / Zhiyuan Lin).
 * Strictly preserves each bullet's own original facts and ownership level without cross-experience metric transplantation.
 */
export function buildAfterFlagshipDocument(
  locale: UiLocale,
  templateId: string,
  accentColor: string,
): ResumeDocument {
  const base = structuredClone(SAMPLE_PRESETS[0].document);
  const enExp1 = base.enTranslation?.experience?.[base.experience[0].id];
  const enExp2 = base.enTranslation?.experience?.[base.experience[1].id];
  const enProj1 = base.enTranslation?.projects?.[base.projects[0].id];
  return {
    ...base,
    id: 'landing-curtain-after',
    locale: locale === 'en-US' ? 'en-US' : 'zh-CN',
    basics: {
      ...base.basics,
      summary:
        '5 年大型 Web 应用与工程化研发经验，专注 TypeScript + React 复杂工作台架构与大模型工程落地；参与日活 18 万研发协同平台与多模型 AI 辅助编程工作台建设，将核心首屏 LCP 从 3.4s 降至 1.2s，参与构建覆盖 90+ 团队的前端质量门禁体系。',
    },
    experience: [
      {
        ...base.experience[0],
        bullets: [
          {
            id: 'after-e1-b1',
            text: '负责公司 AI 智能文档工作台前端页面开发与维护，基于 TypeScript 与 Zod 配合后端联调多模型流式接口并按期上线。',
            methodologyTag: 'XYZ',
          },
          base.experience[0].bullets[1],
          {
            id: 'after-e1-b3',
            text: '参与团队前端自动化测试与 CI/CD 流程建设，编写核心组件 Vitest 单元测试与回归校验，提升代码质量与发版效率。',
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
            text: '负责开源仓库多协议接入文档编写与客户端集成示例整理，帮助开发者接入多模型流式应用。',
            methodologyTag: 'XYZ',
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
              '5 years of experience building large-scale TypeScript/React web workbenches and production LLM applications. Contributed to a 180K-DAU engineering collaboration suite and multi-model AI coding workbench, cutting core LCP from 3.4s to 1.2s and supporting quality gates across 90+ teams.',
          },
          experience: {
            ...(base.enTranslation.experience ?? {}),
            [base.experience[0].id]: {
              ...(enExp1 ?? {}),
              bullets: {
                'after-e1-b1':
                  'Responsible for TypeScript and Zod frontend modules of the AI document workbench, collaborating with backend engineers to integrate multi-model streaming APIs on schedule.',
                'exp-1-b2':
                  'Led rich-text and split-pane preview rendering pipeline overhaul via incremental virtualization and Web Worker async layout, reducing 10k-word typing INP from 280ms to 42ms and crash rate by 92%.',
                'after-e1-b3':
                  'Participated in frontend automated testing and CI/CD pipelines, authoring core Vitest component unit tests to improve code quality and release efficiency.',
              },
            },
            [base.experience[1].id]: {
              ...(enExp2 ?? {}),
              bullets: {
                'exp-2-b1': enExp2?.bullets?.['exp-2-b1'] ?? '',
                'exp-2-b2': enExp2?.bullets?.['exp-2-b2'] ?? '',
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
                  'Authored multi-protocol integration guides and client samples to help developers integrate multi-model workflows.',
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

/**
 * Runs real pairwise verifyEditedCandidate checks on every summary, experience, and project bullet pair
 * between Before and After documents for the active locale.
 */
export function verifyCurtainBeforeAfterPairs(
  beforeDoc: ResumeDocument,
  afterDoc: ResumeDocument,
  locale: UiLocale,
): { passed: boolean; checkedCount: number } {
  const pairs: Array<[string, string]> = [];
  const isEn = locale === 'en-US';

  if (isEn && beforeDoc.enTranslation && afterDoc.enTranslation) {
    pairs.push([
      beforeDoc.enTranslation.basics?.summary ?? beforeDoc.basics.summary,
      afterDoc.enTranslation.basics?.summary ?? afterDoc.basics.summary,
    ]);
    for (let i = 0; i < Math.min(beforeDoc.experience.length, afterDoc.experience.length); i++) {
      const bExp = beforeDoc.experience[i];
      const aExp = afterDoc.experience[i];
      const bMap = beforeDoc.enTranslation.experience?.[bExp.id]?.bullets ?? {};
      const aMap = afterDoc.enTranslation.experience?.[aExp.id]?.bullets ?? {};
      for (let j = 0; j < Math.min(bExp.bullets.length, aExp.bullets.length); j++) {
        const beforeText = bMap[bExp.bullets[j].id] ?? bExp.bullets[j].text;
        const afterText = aMap[aExp.bullets[j].id] ?? aExp.bullets[j].text;
        pairs.push([beforeText, afterText]);
      }
    }
    for (let i = 0; i < Math.min(beforeDoc.projects.length, afterDoc.projects.length); i++) {
      const bProj = beforeDoc.projects[i];
      const aProj = afterDoc.projects[i];
      const bMap = beforeDoc.enTranslation.projects?.[bProj.id]?.bullets ?? {};
      const aMap = afterDoc.enTranslation.projects?.[aProj.id]?.bullets ?? {};
      for (let j = 0; j < Math.min(bProj.bullets.length, aProj.bullets.length); j++) {
        const beforeText = bMap[bProj.bullets[j].id] ?? bProj.bullets[j].text;
        const afterText = aMap[aProj.bullets[j].id] ?? aProj.bullets[j].text;
        pairs.push([beforeText, afterText]);
      }
    }
  } else {
    pairs.push([beforeDoc.basics.summary, afterDoc.basics.summary]);
    for (let i = 0; i < Math.min(beforeDoc.experience.length, afterDoc.experience.length); i++) {
      const bExp = beforeDoc.experience[i];
      const aExp = afterDoc.experience[i];
      for (let j = 0; j < Math.min(bExp.bullets.length, aExp.bullets.length); j++) {
        pairs.push([bExp.bullets[j].text, aExp.bullets[j].text]);
      }
    }
    for (let i = 0; i < Math.min(beforeDoc.projects.length, afterDoc.projects.length); i++) {
      const bProj = beforeDoc.projects[i];
      const aProj = afterDoc.projects[i];
      for (let j = 0; j < Math.min(bProj.bullets.length, aProj.bullets.length); j++) {
        pairs.push([bProj.bullets[j].text, aProj.bullets[j].text]);
      }
    }
  }

  const passed =
    pairs.length > 0 &&
    pairs.every(([beforeText, afterText]) => verifyEditedCandidate(beforeText, afterText).passed);
  return { passed, checkedCount: pairs.length };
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

  const riskGuardCheck = useMemo(
    () => verifyCurtainBeforeAfterPairs(beforeDoc, afterDoc, locale),
    [beforeDoc, afterDoc, locale],
  );

  // Display exact raw audit metrics from auditResumeDocument without artificial clamping
  const beforeAudit = useMemo(() => auditResumeDocument(beforeDoc), [beforeDoc]);
  const afterAudit = useMemo(() => auditResumeDocument(afterDoc), [afterDoc]);
  const beforeScore = Math.round(beforeAudit.overallScore);
  const afterScore = Math.round(afterAudit.overallScore);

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

  const beforeAnnotations = useMemo(() => {
    const weakVerbCount = beforeAudit.bulletDiagnostics.filter((b) => b.startsWithWeakVerb).length;
    const beforeMethodScore = Math.round(
      beforeAudit.dimensions.find((dim) => dim.key === 'methodology')?.score ?? beforeScore,
    );
    const afterMethodScore = Math.round(
      afterAudit.dimensions.find((dim) => dim.key === 'methodology')?.score ?? afterScore,
    );
    const methodGap = Math.max(0, afterMethodScore - beforeMethodScore);
    const fillPct = beforeAudit.estimatedPageFillPercent;
    const isOverflowRisk = beforeAudit.pageFitStatus === 'overflow-risk';

    return [
      {
        id: 'weak',
        label:
          weakVerbCount > 0
            ? isEn
              ? `Weak openings ×${weakVerbCount}`
              : `弱动词起笔 ×${weakVerbCount}`
            : isEn
              ? `${beforeAudit.actionableChecklist.length} audit findings`
              : `待修诊断 ×${beforeAudit.actionableChecklist.length}`,
        top: '26%',
        tone: 'rose' as const,
      },
      {
        id: 'methodology',
        label:
          methodGap > 0
            ? isEn
              ? `Structure ${beforeMethodScore} (−${methodGap} pts)`
              : `方法论 ${beforeMethodScore} 分（低 ${methodGap} 分）`
            : isEn
              ? `Audit score ${beforeScore}`
              : `综合体检 ${beforeScore} 分`,
        top: '53%',
        tone: 'orange' as const,
      },
      {
        id: 'density',
        label: isOverflowRisk
          ? isEn
            ? `1-col fill ${fillPct}% · Overflow risk`
            : `单栏篇幅 ${fillPct}% · 超页风险`
          : isEn
            ? `Plain 1-col · ${fillPct}% fill`
            : `单栏朴素排版 · 密度 ${fillPct}%`,
        top: '80%',
        tone: 'yellow' as const,
      },
    ];
  }, [beforeAudit, afterAudit, beforeScore, afterScore, isEn]);

  const splitRoundedPct = Math.round(splitPercent);
  const revealedAfterPct = 100 - splitRoundedPct;
  const clampedKnobLeftPct = Math.max(6, Math.min(94, splitPercent));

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

            {riskGuardCheck.passed ? (
              <Chip
                color="lime"
                variant="caption"
                className="gap-1"
                data-testid="hero-curtain-risk-guard-badge"
              >
                <RiShieldCheckLine className="size-3" aria-hidden="true" />
                {isEn ? 'Risk Guard · 0 Fabrication' : 'Risk Guard · 0 虚构核验'}
              </Chip>
            ) : null}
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
                    ? 'border-accent-500 bg-status-blue-background/70 text-text-primary'
                    : 'border-separator-border bg-background-secondary-default/75 text-text-secondary hover:border-border-button-hover hover:bg-background-primary-hover',
                )}
              >
                <span className="w-full truncate text-caption-1-semibold text-text-primary">
                  {isEn ? tpl.englishCode.replace(' Pro', '') : tpl.name.split(' · ')[0]}
                </span>
                <span
                  className={cx(
                    'mt-0.5 w-full truncate',
                    selected
                      ? 'text-caption-2-medium text-status-blue-text'
                      : 'text-caption-2-regular text-text-secondary',
                  )}
                >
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
            'relative overflow-visible rounded-xl shadow-lg ring-1 ring-border-button-default select-none touch-none',
            isDragging ? 'cursor-grabbing' : 'cursor-ew-resize',
          )}
          style={{
            width: `${scaledWidthPx}px`,
            height: `${scaledHeightPx}px`,
            colorScheme: 'only light',
          }}
        >
          {/* Clipped paper sheet container so the draggable handle knob is never clipped at 0%/100% */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl">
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
          </div>

          {/* 2px precision vertical line tracking exact splitPercent */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-accent-600 shadow-xs"
            style={{ left: `${splitPercent}%` }}
          />

          {/* Accessible Drag Handle (ArrowLeft decreases splitPercent & aria-valuenow; ArrowRight increases both) */}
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
            aria-valuenow={splitRoundedPct}
            aria-valuetext={
              isEn
                ? `Divider at ${splitRoundedPct}% (${revealedAfterPct}% flagship edition revealed, score ${liveScore})`
                : `分割线位于 ${splitRoundedPct}%（已展开 ${revealedAfterPct}% 旗舰成稿，当前评分 ${liveScore} 分）`
            }
            onKeyDown={handleSliderKeyDown}
            className="group/handle absolute inset-y-0 z-20 flex w-8 -translate-x-1/2 items-center justify-center outline-none focus-visible:[&_[data-curtain-knob]]:ring-2 focus-visible:[&_[data-curtain-knob]]:ring-border-focus-ring focus-visible:[&_[data-curtain-knob]]:ring-offset-2"
            style={{ left: `${clampedKnobLeftPct}%` }}
          >
            {/* Precision floating pill handle clamped within 6%-94% */}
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
