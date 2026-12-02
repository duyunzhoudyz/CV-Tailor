import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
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
import { StatusDot } from '@/components/base/badges/status-dot';
import { Kbd } from '@/components/base/kbd/kbd';
import { type UiLocale } from '@/core/i18n';
import { createStableId, type ResumeDocument } from '@/core/resumeSchema';
import { SAMPLE_PRESETS } from '@/core/sampleResumes';
import { verifyEditedCandidate } from '@/methodology/aiRiskGuard';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';
import { ResumeSheetRenderer } from '@/templates/ResumeSheetRenderer';
import { CURATED_COLOR_PALETTES } from '@/templates/designTokens';
import { getTemplateById } from '@/templates/templateCatalog';
import { formatPaletteName } from '@/components/landing/landingCopy';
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
  'executive-ivory-pro': { zh: '象牙双线权威眉栏', en: 'Ivory Double-Rule Header' },
  'deedy-modern-pro': { zh: '30/70 智能配重双栏', en: '30/70 Balanced Dual-Col' },
  'kinetic-tech-pro': { zh: '深空横幅 · 科技轴线', en: 'Deep-Space · Tech Rail' },
  'editorial-monograph-pro': { zh: '24mm 出版导览', en: '24mm Editorial Guide' },
  'atelier-swiss-pro': { zh: '三栏头 · 01–06 网格', en: '3-Col · 01–06 Swiss Grid' },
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
const INITIAL_SPLIT_PERCENT = 46;

type SplitPresetKey = 'before' | 'split' | 'after';

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function resolveSplitPreset(pct: number): SplitPresetKey | null {
  if (pct >= 96) return 'before';
  if (pct <= 4) return 'after';
  if (Math.abs(pct - INITIAL_SPLIT_PERCENT) <= 8) return 'split';
  return null;
}

const COLLABORATIVE_BEFORE_ZH_RE = /^\s*(?:协助|参与|配合|帮助|辅助)/;
const COLLABORATIVE_BEFORE_EN_RE =
  /^\s*(?:(?:Responsible\s+for\s+)?(?:helping|assisting|participating)|Assisted|Participated|Helped|Supported)\b/i;
const COLLABORATIVE_AFTER_ZH_RE = /(?:协助|协作|协同|配合|参与|共同|联合|一起)/;
const COLLABORATIVE_AFTER_EN_RE =
  /\b(?:co-?built|co-?led|co-?developed|co-?authored|assisted|collaborated|helped|participated|partnered|supported|together\s+with)\b/i;
const UNILATERAL_AFTER_ZH_RE =
  /^\s*(?:主导|独立负责|独立搭建|独立完成|独自|牵头|全面负责|搭建|落地|构建|自研|主持)/;
const UNILATERAL_AFTER_EN_RE =
  /^\s*(?:Built|Implemented|Led|Architected|Engineered|Spearheaded|Owned|Directed|Founded)\b/i;

const MID_SENTENCE_UNILATERAL_ZH_TERMS = [
  '独立负责',
  '独立搭建',
  '独立完成',
  '独自',
  '主导',
  '牵头',
  '全面负责',
  '搭建',
  '落地',
  '构建',
  '自研',
  '主持',
] as const;

const MID_SENTENCE_UNILATERAL_EN_TERMS = [
  'Built',
  'Implemented',
  'Led',
  'Architected',
  'Engineered',
  'Spearheaded',
  'Owned',
  'Directed',
  'Founded',
] as const;

export function hasOwnershipEscalation(beforeText: string, afterText: string): boolean {
  const beforeIsCollaborative =
    COLLABORATIVE_BEFORE_ZH_RE.test(beforeText) || COLLABORATIVE_BEFORE_EN_RE.test(beforeText);
  if (!beforeIsCollaborative) return false;
  if (UNILATERAL_AFTER_ZH_RE.test(afterText) || UNILATERAL_AFTER_EN_RE.test(afterText)) {
    return true;
  }
  const afterRetainsCollab =
    COLLABORATIVE_AFTER_ZH_RE.test(afterText) || COLLABORATIVE_AFTER_EN_RE.test(afterText);
  for (const term of MID_SENTENCE_UNILATERAL_ZH_TERMS) {
    if (afterText.includes(term) && !(beforeText.includes(term) && afterRetainsCollab)) {
      return true;
    }
  }
  for (const term of MID_SENTENCE_UNILATERAL_EN_TERMS) {
    const standaloneTermRe = new RegExp(`(?<!co-)\\b${term}\\b`, 'i');
    if (
      standaloneTermRe.test(afterText) &&
      !(standaloneTermRe.test(beforeText) && afterRetainsCollab)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Builds the grounded "Before" plain-draft document for the exact same candidate (林知远 / Zhiyuan Lin).
 * Every numeric fact, tool name, and ownership boundary matches the paired "After" rewrite so both
 * verifyEditedCandidate and ownership-escalation checks pass 100%, while honestly reflecting real
 * weak-draft pain points: passive openings, vague fillers, cliche self-eval, redundant legacy personal
 * notes, unaligned generic terms, and oversized comfortable/lg spacing causing overflow risk.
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
    unmappedNotes: '籍贯：江苏 · 政治面貌：群众 · 期望薪资：35k',
    basics: {
      ...base.basics,
      summary:
        '性格开朗，学习能力强，认真负责，5 年 TypeScript 与 React 19 前端页面开发与日常维护经验，参与日活 18 万研发协同平台与多模型 AI 工作台建设，做过首屏 LCP 优化（3.4s 降到 1.2s），参与覆盖 90+ 团队的前端质量门禁体系，具有良好的团队精神。',
    },
    experience: [
      {
        ...base.experience[0],
        techStack: ['前端页面', '接口联调'],
        bullets: [
          {
            id: 'before-e1-b1',
            text: '负责公司 AI 文档工作台的前端页面和日常维护工作，用 TypeScript、React 19 和 Zod 写了不少表单和流式校验代码，配合后端联调多模型流式接口，把多模型切换报错率压到 0.4% 以下并按时上线。',
            methodologyTag: 'RAW',
          },
          {
            id: 'before-e1-b2',
            text: '日常维护并主导做了富文本和双栏预览渲染改造，改了很多底层逻辑，引入增量虚拟化和 Web Worker 异步排版，把万字长文档键入延迟（INP）从 280ms 降到了 42ms，崩溃率降了 92%。',
            methodologyTag: 'RAW',
          },
          {
            id: 'before-e1-b3',
            text: '参与团队前端自动化测试（Vitest / Playwright）和 CI/CD 流水线建设，写了不少核心组件单元测试，覆盖核心模块 85%，较好地提高了代码质量和发版效率。',
            methodologyTag: 'RAW',
          },
        ],
      },
      {
        ...base.experience[1],
        techStack: ['前端开发', '组件封装'],
        bullets: [
          {
            id: 'before-e2-b1',
            text: '负责供应链经营看板首屏加载优化，改了很多路由级代码分割、请求瀑布流预取和静态资源预压缩配置，让首屏 LCP 从 3.4s 降到 1.2s，周留存提升了 14.5%。',
            methodologyTag: 'RAW',
          },
          {
            id: 'before-e2-b2',
            text: '协助搭建基于 pnpm Workspace 的跨业务线组件库，做了 46 个各种 WCAG 无障碍基础组件，覆盖 6 条产品线，新页面交付周期缩短 35%。',
            methodologyTag: 'RAW',
          },
        ],
      },
    ],
    projects: [
      {
        ...base.projects[0],
        techStack: ['状态机', '接口解析'],
        bullets: [
          {
            id: 'before-p1-b1',
            text: '负责大模型返回流式 JSON 截断和各种格式问题处理，写了容错状态机解析和 Zod 字段归一化，把结构化解析成功率从 83.4% 提到 99.6%。',
            methodologyTag: 'RAW',
          },
          {
            id: 'before-p1-b2',
            text: '负责开源仓库 BYOK 与 Prompt 接入文档编写和社区推广，做了不少最小集成示例，帮助很多开发者在 10 分钟内接入多模型应用。',
            methodologyTag: 'RAW',
          },
        ],
      },
    ],
    skills: [
      {
        id: 'before-sk-1',
        category: '常用技能',
        items: ['HTML/CSS', 'JavaScript', '页面切图与接口联调', '日常运维脚本'],
      },
    ],
    enTranslation: base.enTranslation
      ? {
          ...base.enTranslation,
          basics: {
            ...base.enTranslation.basics,
            summary:
              'Hardworking quick learner with strong communication skills and 5 years of TypeScript and React 19 frontend maintenance experience. Contributed to a 180K-DAU collaboration suite and multi-model AI workbench, cutting LCP from 3.4s to 1.2s and supporting quality gates across 90+ teams.',
          },
          experience: {
            ...(base.enTranslation.experience ?? {}),
            [base.experience[0].id]: {
              ...(enExp1 ?? {}),
              techStack: ['Frontend Pages', 'API Integration'],
              bullets: {
                'before-e1-b1':
                  'Responsible for frontend page development and routine maintenance of the AI document workbench using TypeScript, React 19, and Zod, collaborating with backend to keep multi-model switch errors below 0.4% on schedule.',
                'before-e1-b2':
                  'Worked on and led rich-text and split-pane preview rendering updates using incremental virtualization and Web Worker async layout, reducing 10k-word typing INP from 280ms to 42ms and cutting crashes by 92%.',
                'before-e1-b3':
                  'Responsible for helping with Vitest and Playwright automated testing and CI/CD pipelines, writing component unit tests to reach 85% core module coverage.',
              },
            },
            [base.experience[1].id]: {
              ...(enExp2 ?? {}),
              techStack: ['Frontend Dev', 'UI Components'],
              bullets: {
                'before-e2-b1':
                  'Responsible for supply-chain dashboard loading optimization with route-level code splitting, request prefetching, and asset precompression, cutting LCP from 3.4s to 1.2s and lifting weekly retention by 14.5%.',
                'before-e2-b2':
                  'Assisted with a pnpm Workspace cross-team UI library with 46 WCAG-compliant primitives across 6 product lines, shortening new feature delivery cycles by 35%.',
              },
            },
          },
          projects: {
            ...(base.enTranslation.projects ?? {}),
            [base.projects[0].id]: {
              ...(enProj1 ?? {}),
              techStack: ['State Machine', 'JSON Parsing'],
              bullets: {
                'before-p1-b1':
                  'Worked on truncated LLM JSON stream parsing with a state-machine parser and Zod field normalizer, raising structured parse success from 83.4% to 99.6%.',
                'before-p1-b2':
                  'Responsible for open-source BYOK and Prompt integration documentation and minimal examples helping developers connect multi-model workflows within 10 minutes.',
              },
            },
          },
          skills: {
            ...(base.enTranslation.skills ?? {}),
            'before-sk-1': {
              category: 'General Skills',
              items: [
                'HTML/CSS',
                'JavaScript',
                'Page Slicing & API Integration',
                'Routine Ops Scripts',
              ],
            },
          },
        }
      : undefined,
    layout: {
      ...base.layout,
      templateId: 'ats-standard',
      accentColor: '#475569',
      density: 'comfortable',
      fontScale: 'lg',
      compactLevel: 0,
    },
  };
}

/**
 * Builds the grounded "After" flagship edition for the exact same candidate (林知远 / Zhiyuan Lin).
 * Strictly preserves each bullet's own original facts, tools, and ownership level without metric
 * transplantation or ownership escalation, while upgrading action verbs, clarity, and ISO A4 density.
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
    unmappedNotes: '',
    basics: {
      ...base.basics,
      summary:
        '5 年 Web 应用与工程化研发经验，专注 TypeScript 与 React 19 复杂工作台与多模型 AI 应用开发；参与日活 18 万研发协同平台建设，将首屏 LCP 从 3.4s 降至 1.2s，参与完善覆盖 90+ 团队的前端质量门禁体系。',
    },
    experience: [
      {
        ...base.experience[0],
        bullets: [
          {
            id: 'after-e1-b1',
            text: '重构 AI 文档工作台 TypeScript / React 19 前端页面与 Zod 流式校验层，配合后端完成多模型流式接口联调并按期上线，将多模型切换报错率控制在 0.4% 以下。',
            methodologyTag: 'XYZ',
          },
          base.experience[0].bullets[1],
          {
            id: 'after-e1-b3',
            text: '协同完善团队前端自动化测试（Vitest / Playwright）与 CI/CD 流水线，编写核心组件单元测试使核心模块覆盖率达 85%，稳定提升代码质量与发版效率。',
            methodologyTag: 'STAR',
          },
        ],
      },
      {
        ...base.experience[1],
        bullets: [
          base.experience[1].bullets[0],
          {
            id: 'after-e2-b2',
            text: '协作搭建基于 pnpm Workspace 的跨业务线组件库（46 个 WCAG 无障碍基础组件），统一 6 条产品线交互规范，使新页面交付周期缩短 35%。',
            methodologyTag: 'STAR',
          },
        ],
      },
    ],
    projects: [
      {
        ...base.projects[0],
        bullets: [
          {
            id: 'after-p1-b1',
            text: '攻克大模型流式 JSON 截断与格式异常痛点，实现容错状态机解析器与 Zod 字段归一化管线，将结构化解析成功率从 83.4% 提升至 99.6%。',
            methodologyTag: 'CAR',
          },
          {
            id: 'after-p1-b2',
            text: '编写开源仓库 BYOK 与 Prompt 接入文档及最小集成示例，将开发者接入多模型应用的上手耗时缩短至 10 分钟内。',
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
              '5 years of experience developing TypeScript and React 19 web workbenches and multi-model AI applications. Contributed to a 180K-DAU collaboration suite, cutting LCP from 3.4s to 1.2s and supporting frontend quality gates across 90+ teams.',
          },
          experience: {
            ...(base.enTranslation.experience ?? {}),
            [base.experience[0].id]: {
              ...(enExp1 ?? {}),
              bullets: {
                'after-e1-b1':
                  'Streamlined TypeScript, React 19, and Zod streaming validation views for the AI document workbench, partnering with backend engineers to keep multi-model switch errors below 0.4% on schedule.',
                'exp-1-b2':
                  'Led rich-text and split-pane preview rendering pipeline overhaul via incremental virtualization and Web Worker async layout, reducing 10k-word typing INP from 280ms to 42ms and crash rate by 92%.',
                'after-e1-b3':
                  'Co-developed Vitest and Playwright automated testing and CI/CD pipelines, authoring core component unit tests to achieve 85% core module coverage.',
              },
            },
            [base.experience[1].id]: {
              ...(enExp2 ?? {}),
              bullets: {
                'exp-2-b1':
                  'Refactored supply-chain dashboard startup loading via route-level code splitting, request prefetching, and asset precompression, cutting LCP from 3.4s to 1.2s and lifting weekly retention by 14.5%.',
                'after-e2-b2':
                  'Co-built a pnpm Workspace cross-team UI library of 46 WCAG-compliant primitives across 6 product lines, shortening new feature delivery cycles by 35%.',
              },
            },
          },
          projects: {
            ...(base.enTranslation.projects ?? {}),
            [base.projects[0].id]: {
              ...(enProj1 ?? {}),
              bullets: {
                'after-p1-b1':
                  'Developed a fault-tolerant state-machine parser and Zod field normalizer for truncated LLM JSON streams, raising structured parse success from 83.4% to 99.6%.',
                'after-p1-b2':
                  'Authored open-source BYOK and Prompt integration guides and minimal client samples so developers connect multi-model workflows within 10 minutes.',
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
    pairs.every(
      ([beforeText, afterText]) =>
        verifyEditedCandidate(beforeText, afterText).passed &&
        !hasOwnershipEscalation(beforeText, afterText),
    );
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
      thumbnailMode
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
  const prefersReducedMotion = useReducedMotion();
  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const paperFrameRef = useRef<HTMLDivElement | null>(null);
  const sliderRef = useRef<HTMLDivElement | null>(null);
  const splitValueRef = useRef<number>(INITIAL_SPLIT_PERCENT);
  const hasInteractedRef = useRef(false);
  const draggingPointerIdRef = useRef<number | null>(null);

  const [stageWidth, setStageWidth] = useState<number>(760);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [activePreset, setActivePreset] = useState<SplitPresetKey | null>('split');

  const beforeDoc = useMemo(() => buildBeforeDraftDocument(locale), [locale]);
  const afterDoc = useMemo(
    () => buildAfterFlagshipDocument(locale, activeTemplateId, activeAccentHex),
    [locale, activeTemplateId, activeAccentHex],
  );

  const riskGuardCheck = useMemo(
    () => verifyCurtainBeforeAfterPairs(beforeDoc, afterDoc, locale),
    [beforeDoc, afterDoc, locale],
  );

  // Exact raw audit metrics from auditResumeDocument without artificial clamping
  const beforeAudit = useMemo(() => auditResumeDocument(beforeDoc), [beforeDoc]);
  const afterAudit = useMemo(() => auditResumeDocument(afterDoc), [afterDoc]);
  const beforeScore = Math.round(beforeAudit.overallScore);
  const afterScore = Math.round(afterAudit.overallScore);
  const scoreDelta = Math.max(0, afterScore - beforeScore);

  const scoreDeltaChipColor: ChipColor =
    afterScore >= 90 ? 'lime' : afterScore >= 80 ? 'blue' : 'yellow';

  const formatAriaValueText = useCallback(
    (pct: number) => {
      const rounded = Math.round(pct);
      const revealedAfter = 100 - rounded;
      return isEn
        ? `Divider at ${rounded}% (${revealedAfter}% flagship edition revealed; score ${beforeScore} to ${afterScore})`
        : `分割线位于 ${rounded}%（已展开 ${revealedAfter}% 旗舰成稿，体检由 ${beforeScore} 分跃升至 ${afterScore} 分）`;
    },
    [isEn, beforeScore, afterScore],
  );

  /**
   * 60fps zero-rerender DOM sync: updates CSS custom property `--split-pct` on the frame
   * (driving clip-path & vertical hairline) and syncs slider ARIA + handle position 1:1 (0%–100%).
   */
  const applySplitToDom = useCallback(
    (rawPct: number, syncPresetState = false) => {
      const next = clampPercent(Number(rawPct.toFixed(1)));
      splitValueRef.current = next;

      const frame = paperFrameRef.current;
      if (frame) {
        frame.style.setProperty('--split-pct', `${next}%`);
      }

      const slider = sliderRef.current;
      if (slider) {
        slider.style.left = `${next}%`;
        slider.setAttribute('aria-valuenow', String(Math.round(next)));
        slider.setAttribute('aria-valuetext', formatAriaValueText(next));
      }

      if (syncPresetState) {
        const preset = resolveSplitPreset(next);
        setActivePreset((prev) => (prev === preset ? prev : preset));
      }
    },
    [formatAriaValueText],
  );

  // Keep ARIA text synchronized if locale or scores change
  useEffect(() => {
    applySplitToDom(splitValueRef.current, false);
  }, [applySplitToDom]);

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

  // Restrained 1.15s entrance nudge driven purely by DOM CSS custom properties (0 React re-renders)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let rafId = 0;
    const delayTimer = window.setTimeout(() => {
      if (hasInteractedRef.current) return;
      const startTime = performance.now();
      const durationMs = 1150;
      const startVal = 50;
      const dipVal = 26;
      const settleVal = INITIAL_SPLIT_PERCENT;

      const step = (now: number) => {
        if (hasInteractedRef.current) return;
        const t = Math.min(1, (now - startTime) / durationMs);
        const next =
          t < 0.52
            ? startVal + (dipVal - startVal) * (0.5 - 0.5 * Math.cos(Math.PI * (t / 0.52)))
            : dipVal +
              (settleVal - dipVal) * (0.5 - 0.5 * Math.cos(Math.PI * ((t - 0.52) / 0.48)));
        applySplitToDom(next, false);
        if (t < 1) {
          rafId = window.requestAnimationFrame(step);
        } else {
          applySplitToDom(settleVal, true);
        }
      };

      rafId = window.requestAnimationFrame(step);
    }, 300);

    return () => {
      window.clearTimeout(delayTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [applySplitToDom]);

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
    const usableWidth = Math.max(250, stageWidth - 48);
    return Math.min(0.86, Math.max(0.32, usableWidth / A4_BASE_WIDTH_PX));
  }, [stageWidth]);

  const scaledWidthPx = Math.round(A4_BASE_WIDTH_PX * paperScale);
  const scaledHeightPx = Math.round(
    Math.min(580, Math.max(380, A4_BASE_HEIGHT_PX * 0.72 * paperScale)),
  );

  const updateSplitFromClientX = useCallback(
    (clientX: number, syncPreset = false) => {
      const rect = paperFrameRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const pct = ((clientX - rect.left) / rect.width) * 100;
      applySplitToDom(pct, syncPreset);
    },
    [applySplitToDom],
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    hasInteractedRef.current = true;
    draggingPointerIdRef.current = event.pointerId;
    setIsDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    updateSplitFromClientX(event.clientX, false);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (draggingPointerIdRef.current !== event.pointerId) return;
    updateSplitFromClientX(event.clientX, false);
  };

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    if (draggingPointerIdRef.current !== event.pointerId) return;
    draggingPointerIdRef.current = null;
    setIsDragging(false);
    applySplitToDom(splitValueRef.current, true);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleSliderKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 15 : 5;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      hasInteractedRef.current = true;
      applySplitToDom(splitValueRef.current - step, true);
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      hasInteractedRef.current = true;
      applySplitToDom(splitValueRef.current + step, true);
    } else if (event.key === 'Home') {
      event.preventDefault();
      hasInteractedRef.current = true;
      applySplitToDom(0, true);
    } else if (event.key === 'End') {
      event.preventDefault();
      hasInteractedRef.current = true;
      applySplitToDom(100, true);
    }
  };

  const handleJumpPreset = (targetPct: number) => {
    hasInteractedRef.current = true;
    applySplitToDom(targetPct, true);
  };

  const beforeDiagnostics = useMemo(() => {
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
        tone: 'yellow' as const,
      },
    ];
  }, [beforeAudit, afterAudit, beforeScore, afterScore, isEn]);

  return (
    <figure
      aria-label={
        isEn
          ? 'Interactive Before and After live A4 curtain comparison stage'
          : '交互式 Before / After 实时 A4 卷帘对比剧场'
      }
      className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-separator-border bg-background-primary-default shadow-sm"
    >
      {/* Editorial Atelier Top Ruler & Controls Bar */}
      <div className="flex flex-col gap-2 border-b border-separator-border bg-background-primary-default px-4 py-2.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-separator-border bg-background-secondary-default px-2.5 py-1 font-mono text-caption-2-semibold text-text-secondary tabular-nums">
              <StatusDot color="green" />
              <span>{isEn ? 'ISO 210 × 297mm · Live Curtain' : 'ISO 210 × 297mm · 实景卷帘对比'}</span>
            </span>

            <Chip
              color={scoreDeltaChipColor}
              variant="caption"
              className="gap-1.5 rounded-full px-2.5 tabular-nums"
              data-testid="hero-curtain-score"
            >
              <RiSparkling2Line className="size-3" aria-hidden="true" />
              <span className="text-caption-1-semibold">
                {beforeScore} → {afterScore}
              </span>
              {scoreDelta > 0 ? (
                <>
                  <span aria-hidden="true" className="opacity-60">
                    ·
                  </span>
                  <span className="text-caption-1-semibold">
                    {isEn ? `+${scoreDelta} pts` : `+${scoreDelta} 分跃升`}
                  </span>
                </>
              ) : null}
            </Chip>

            {riskGuardCheck.passed ? (
              <Chip
                color="lime"
                variant="caption"
                className="gap-1 rounded-full px-2.5"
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
            className="flex items-center gap-2 rounded-full border border-separator-border bg-background-secondary-default/80 px-2.5 py-1"
          >
            <span className="hidden ps-0.5 font-mono text-caption-2-medium text-text-tertiary sm:inline">
              {isEn ? 'Ink' : '印色'}
            </span>
            {showcasePalettes.map((palette) => {
              const selected = palette.accent.toUpperCase() === activeAccentHex.toUpperCase();
              return (
                <button
                  key={palette.id}
                  type="button"
                  onClick={() => onSelectAccent(palette.accent)}
                  aria-label={formatPaletteName(palette, locale)}
                  aria-pressed={selected}
                  className={cx(
                    'flex size-6 cursor-pointer items-center justify-center rounded-full border transition-transform duration-150 motion-reduce:transition-none outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-1',
                    selected
                      ? 'scale-110 border-text-primary ring-2 ring-accent-500/35'
                      : 'border-border-button-default [@media(hover:hover)_and_(pointer:fine)]:hover:scale-105',
                  )}
                  style={{ backgroundColor: palette.accent }}
                >
                  {selected ? (
                    <RiCheckLine className="size-3.5 text-text-white" aria-hidden="true" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* 5 Flagship Template Segmented Switcher with Motion layoutId Slider */}
        <div
          role="group"
          aria-label={isEn ? 'Flagship layouts' : '旗舰出版版式切换'}
          className="grid grid-cols-2 gap-1 rounded-2xl border border-separator-border bg-background-secondary-default/80 p-1 sm:grid-cols-5"
        >
          {flagshipTemplates.map((tpl, idx) => {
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
                  'relative flex min-w-0 cursor-pointer flex-col items-start rounded-xl px-3 py-1.5 text-start transition-colors duration-150 motion-reduce:transition-none outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                  selected
                    ? 'text-text-primary'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                {selected ? (
                  <motion.span
                    layoutId={prefersReducedMotion ? undefined : 'hero-flagship-active-pill'}
                    transition={{ type: 'spring', stiffness: 420, damping: 34, mass: 0.75 }}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-xl border border-accent-500/45 bg-background-primary-default shadow-xs"
                  />
                ) : null}
                <div className="relative z-10 flex w-full items-center justify-between gap-1">
                  <span className="truncate text-caption-1-semibold text-text-primary">
                    {isEn ? tpl.englishCode.replace(' Pro', '') : tpl.name.split(' · ')[0]}
                  </span>
                  <span className="shrink-0 font-mono text-caption-2-medium text-text-tertiary tabular-nums">
                    0{idx + 1}
                  </span>
                </div>
                <span
                  className={cx(
                    'relative z-10 mt-0.5 w-full truncate',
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

      {/* Interactive Split-Curtain A4 Viewport (Zero On-Paper Obstruction) */}
      <div
        ref={stageWrapRef}
        className="editorial-dot-surface relative flex flex-col items-center px-4 pt-3 pb-4 sm:px-8 sm:pt-3.5 sm:pb-5"
      >
        {/* Top Clean Rail: Before vs After Score Comparison + Real Audit Diagnostics (Never overlaid on white A4 paper) */}
        <div
          className="mb-2 flex flex-col gap-1.5"
          style={{ width: `${scaledWidthPx}px` }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-caption-2-semibold">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-separator-border bg-background-primary-default px-2.5 py-0.5 text-text-secondary shadow-2xs tabular-nums">
              <span className="size-1.5 rounded-full bg-status-orange-text" aria-hidden="true" />
              {isEn
                ? `Before · Plain Draft (${beforeScore})`
                : `改前原稿 · ${beforeScore} 分`}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-500/35 bg-status-blue-background/70 px-2.5 py-0.5 text-status-blue-text shadow-2xs tabular-nums">
              <span className="size-1.5 rounded-full bg-status-lime-text" aria-hidden="true" />
              {isEn
                ? `After · Flagship A4 (${afterScore})`
                : `改后旗舰 · ${afterScore} 分`}
            </span>
          </div>

          {/* Grounded Before-Side Diagnostic Strip — clean outside the paper edge so dark mode never pastes black pills on white paper */}
          <div
            data-testid="hero-curtain-before-diagnostics"
            className="flex flex-wrap items-center gap-1.5"
          >
            {beforeDiagnostics.map((note) => (
              <span
                key={note.id}
                className={cx(
                  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-caption-2-medium',
                  note.tone === 'rose'
                    ? 'border-status-rose-text/20 bg-status-rose-background/60 text-status-rose-text'
                    : note.tone === 'orange'
                      ? 'border-status-orange-text/20 bg-status-orange-background/60 text-status-orange-text'
                      : 'border-status-yellow-text/20 bg-status-yellow-background/60 text-status-yellow-text',
                )}
              >
                <RiAlertLine className="size-3 shrink-0" aria-hidden="true" />
                <span>{note.label}</span>
              </span>
            ))}
          </div>
        </div>

        {/* Curtain Comparison Frame (Physical LTR geometry preserved, 100% pure unobstructed paper surface) */}
        <div
          ref={paperFrameRef}
          dir="ltr"
          data-testid="hero-curtain-viewport"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          className={cx(
            'relative overflow-visible rounded-xl shadow-xl ring-1 ring-border-button-default select-none touch-none',
            isDragging ? 'cursor-grabbing' : 'cursor-ew-resize',
          )}
          style={
            {
              width: `${scaledWidthPx}px`,
              height: `${scaledHeightPx}px`,
              colorScheme: 'only light',
              '--split-pct': `${INITIAL_SPLIT_PERCENT}%`,
            } as React.CSSProperties
          }
        >
          {/* Clipped paper sheet container so the draggable handle knob is never clipped at 0%/100% */}
          <div
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl"
            style={{ backgroundColor: '#ffffff' }}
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

            {/* Clipped Top Layer: Before (Plain Single-Column Draft — Driven by CSS var --split-pct for 60fps zero re-render) */}
            <div
              aria-hidden="true"
              data-testid="hero-curtain-before-layer"
              className="pointer-events-none absolute inset-0 overflow-hidden"
              style={{
                backgroundColor: '#ffffff',
                clipPath: 'inset(0 calc(100% - var(--split-pct, 46%)) 0 0)',
                willChange: isDragging ? 'clip-path' : 'auto',
              }}
            >
              <div
                className="origin-top-left saturate-50"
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
            </div>

            {/* Soft bottom paper fade-out veil so clipped A4 prose finishes cleanly instead of a hard crop */}
            <div
              aria-hidden="true"
              data-testid="hero-curtain-bottom-fade"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-20"
              style={{
                background:
                  'linear-gradient(to bottom, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, 0.72) 58%, rgba(255, 255, 255, 0.98) 100%)',
              }}
            />
          </div>

          {/* 2px precision vertical line tracking --split-pct directly on compositor */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-accent-600 shadow-xs"
            style={{ left: 'var(--split-pct, 46%)' }}
          />

          {/* Accessible Drag Handle (ArrowLeft decreases aria-valuenow; ArrowRight increases; 1:1 synced 0%–100% with --split-pct) */}
          <div
            ref={sliderRef}
            role="slider"
            tabIndex={0}
            aria-label={
              isEn
                ? 'Drag to compare plain draft and flagship A4 résumé'
                : '左右拖动对比普通草稿与旗舰成稿'
            }
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(INITIAL_SPLIT_PERCENT)}
            aria-valuetext={formatAriaValueText(INITIAL_SPLIT_PERCENT)}
            onKeyDown={handleSliderKeyDown}
            className="group/handle absolute inset-y-0 z-20 flex w-8 -translate-x-1/2 items-center justify-center outline-none focus-visible:[&_[data-curtain-knob]]:ring-2 focus-visible:[&_[data-curtain-knob]]:ring-border-focus-ring focus-visible:[&_[data-curtain-knob]]:ring-offset-2"
            style={{ left: `${INITIAL_SPLIT_PERCENT}%` }}
          >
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

        {/* Bottom Precision Control Rail: Keyboard Kbd Hint + Quick Position Switcher */}
        <div
          className="mt-3.5 flex flex-wrap items-center justify-between gap-2"
          style={{ width: `${scaledWidthPx}px` }}
        >
          <span className="inline-flex flex-wrap items-center gap-1.5 text-caption-2-regular text-text-secondary">
            <span>{isEn ? 'Drag divider or press' : '左右拖动卷帘或按'}</span>
            <Kbd className="px-1.5 py-0 text-caption-2-semibold">←</Kbd>
            <Kbd className="px-1.5 py-0 text-caption-2-semibold">→</Kbd>
            <span>
              {isEn
                ? '· Same candidate, zero fabrication'
                : '· 同一真实履历，零编造前后对比'}
            </span>
          </span>

          <div
            role="group"
            aria-label={isEn ? 'Quick comparison view' : '快捷切换对比视角'}
            className="inline-flex items-center rounded-xl border border-separator-border bg-segmented-control-background p-0.5"
          >
            {(
              [
                { key: 'before', pct: 100, label: isEn ? 'Before' : '看改前' },
                { key: 'split', pct: INITIAL_SPLIT_PERCENT, label: isEn ? 'Split' : '对比' },
                { key: 'after', pct: 0, label: isEn ? 'After' : '看成稿' },
              ] as const
            ).map((opt) => {
              const selected = activePreset === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => handleJumpPreset(opt.pct)}
                  className={cx(
                    'inline-flex min-h-6 max-sm:min-h-8 cursor-pointer items-center justify-center rounded-lg px-2.5 py-1 text-caption-2-semibold transition-colors duration-150 motion-reduce:transition-none outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                    selected
                      ? 'bg-segmented-control-selected-background text-text-primary shadow-2xs'
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Stage Footer Caption & Direct Studio CTA */}
      <figcaption className="flex flex-wrap items-center justify-between gap-3 border-t border-separator-border bg-background-primary-default px-4 py-3 sm:px-5">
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
