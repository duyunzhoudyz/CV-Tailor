import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  RiAlertLine,
  RiArrowLeftLine,
  RiArrowRightLine,
  RiBriefcase4Line,
  RiCheckLine,
  RiCheckboxCircleLine,
  RiFileSearchLine,
  RiFileTextLine,
  RiFileUploadLine,
  RiGlobalLine,
  RiLock2Line,
  RiMoonLine,
  RiRefreshLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiSunLine,
} from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Chip, type ChipColor } from '@/components/base/badges/chip';
import { FileUpload } from '@/components/base/file-upload/file-upload';
import { Meter, type MeterTone } from '@/components/base/meter/meter';
import { ProgressBar } from '@/components/base/progress/progress';
import { Tab, TabList, TabPanel, Tabs } from '@/components/base/tabs/tabs';
import { Textarea } from '@/components/base/textarea/textarea';
import {
  FLAGSHIP_CRAFT_TAGS,
  HERO_FLAGSHIP_TEMPLATES,
  clearPendingAtsFileHandoff,
  peekPendingAtsFileHandoff,
  registerAtsHandoffMount,
} from '@/components/aha/BeforeAfterCurtainStage';
import { BrandLogoMark, BrandWordmark } from '@/components/BrandMark';
import {
  HardGateReadinessCard,
  getDomainDisplayLabel,
  getTrackDisplayLabel,
} from '@/components/HardGateReadinessCard';
import {
  parseResumeFile,
  parseResumeRawText,
  type ParsedResumeImportPreview,
} from '@/core/documentParser';
import { useI18n, type UiLocale } from '@/core/i18n';
import { createStableId, type ResumeDocument } from '@/core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT, SAMPLE_PRESETS } from '@/core/sampleResumes';
import { analyzeJdGapWithMaster, extractJobMetadataFromJd } from '@/methodology/jdGapAnalyzer';
import { inferAudienceCoordinates } from '@/methodology/policy';
import {
  auditResumeDocument,
  type DimensionScore,
  type ResumeAuditReport,
} from '@/methodology/resumeAuditEngine';
import {
  buildLocalBatchPolishProposal,
  type BatchBulletDiffItem,
} from '@/methodology/resumeOptimizer';
import {
  AtsXrayInspector,
  evaluateAtsStructuralReadability,
} from '@/templates/AtsXrayInspector';
import { ResumeSheetRenderer } from '@/templates/ResumeSheetRenderer';
import { getTemplateById, type ResumeTemplateMeta } from '@/templates/templateCatalog';
import { cx } from '@/utils/cx';

export interface StandaloneAtsPageProps {
  onBackLanding: () => void;
  onOpenStudio: () => void;
  onImportToStudio: (payload: {
    resume: ResumeDocument;
    jdText?: string;
    previewTemplateId?: string;
    previewAccentColor?: string;
  }) => void;
  initialPreviewTemplateId?: string;
  isDark?: boolean;
  onToggleDark?: () => void;
}

const DEFAULT_TRYON_FLAGSHIPS = [
  'executive-ivory-pro',
  'deedy-modern-pro',
  'kinetic-tech-pro',
] as const;

const A4_BASE_WIDTH_PX = 794;
const A4_ASPECT_RATIO = 297 / 210;

interface TryOnFlagshipCardProps {
  template: ResumeTemplateMeta;
  document: ResumeDocument;
  craftTag: string;
  selected: boolean;
  locale: UiLocale;
  onSelect: () => void;
}

const TryOnFlagshipCard = React.memo<TryOnFlagshipCardProps>(
  ({ template, document, craftTag, selected, locale, onSelect }) => {
    const isEn = locale === 'en-US';
    const previewRef = useRef<HTMLDivElement | null>(null);
    const [boxWidth, setBoxWidth] = useState<number>(280);

    useEffect(() => {
      const node = previewRef.current;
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

    const scale = Math.max(0.24, Math.min(0.48, boxWidth / A4_BASE_WIDTH_PX));
    const previewHeight = Math.round(boxWidth * A4_ASPECT_RATIO * 0.86);
    const templateLabel = isEn ? template.englishCode : template.name;
    const cardButtonLabel = isEn
      ? `${templateLabel} · ${craftTag}${selected ? ' (Selected)' : ''}`
      : `${templateLabel} · ${craftTag}${selected ? '（已选试穿）' : ''}`;

    return (
      <div
        className={cx(
          'group relative flex min-w-0 flex-col overflow-hidden rounded-3xl border-2 bg-background-primary-default text-start shadow-card transition-[border-color,box-shadow,transform] duration-200 motion-reduce:transition-none has-[>button:focus-visible]:ring-2 has-[>button:focus-visible]:ring-border-focus-ring',
          selected
            ? 'border-accent-500 ring-2 ring-accent-500/20'
            : 'border-border-button-default hover:border-border-button-hover [@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-0.5',
        )}
      >
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={selected}
          aria-label={cardButtonLabel}
          data-testid={`ats-tryon-card-${template.id}`}
          className="absolute inset-0 z-10 cursor-pointer rounded-3xl outline-none"
        >
          <span className="sr-only">{cardButtonLabel}</span>
        </button>

        {/* User's own real resume rendered live in this flagship template — 100% clean unobstructed paper */}
        <div
          ref={previewRef}
          aria-hidden="true"
          className="pointer-events-none relative w-full overflow-hidden border-b border-separator-border bg-background-tertiary-default/55"
          style={{ height: `${previewHeight}px`, colorScheme: 'only light' }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none origin-top-left select-none"
            style={{
              width: `${A4_BASE_WIDTH_PX}px`,
              transform: `scale(${scale})`,
            }}
          >
            <ResumeSheetRenderer
              document={document}
              previewTemplateId={template.id}
              previewAccentColor={template.defaultAccent}
              highlightMetrics
              thumbnailMode
            />
          </div>
        </div>

        <div className="pointer-events-none flex flex-1 flex-col justify-between gap-2 p-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-full ring-1 ring-border-button-default"
                  style={{ backgroundColor: template.defaultAccent }}
                />
                <span className="truncate text-body-semibold text-text-primary">
                  {templateLabel}
                </span>
              </div>
              {selected ? (
                <Chip color="blue" variant="caption" className="shrink-0 gap-1">
                  <RiCheckLine className="size-3" aria-hidden="true" />
                  {isEn ? 'Selected' : '已选试穿'}
                </Chip>
              ) : null}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Chip color="neutral" variant="caption">
                {craftTag}
              </Chip>
            </div>
            <p className="mt-1.5 text-caption-1-regular text-text-secondary">
              {isEn ? template.sourceInspiration : template.designHighlight}
            </p>
          </div>
          <div className="flex items-center justify-between border-t border-separator-border pt-2 text-caption-1-semibold">
            <span className={selected ? 'text-accent-600' : 'text-text-secondary'}>
              {selected
                ? isEn
                  ? 'Will carry into Studio'
                  : '将带入工作台试穿'
                : isEn
                  ? 'Click to select'
                  : '点击选中此旗舰版式'}
            </span>
            <Chip color={template.atsCompatibility === '极高' ? 'lime' : 'yellow'} variant="caption">
              ATS {isEn ? (template.atsCompatibility === '极高' ? 'Very High' : 'High') : template.atsCompatibility}
            </Chip>
          </div>
        </div>
      </div>
    );
  },
);

TryOnFlagshipCard.displayName = 'TryOnFlagshipCard';

interface AtsCopy {
  backHome: string;
  openStudioDirect: string;
  toggleDarkLabel: string;
  toggleLightLabel: string;
  privacyBadges: readonly [string, string, string];
  handoffBadge: string;
  loadSampleButton: string;
  resetButton: string;
  resumeCardTitle: string;
  resumeCardDesc: string;
  tabUpload: string;
  tabUploadShort: string;
  tabPaste: string;
  tabPasteShort: string;
  uploadPromptPrefix: string;
  uploadSelectAction: string;
  uploadSupportedPrefix: string;
  pasteLabel: string;
  pasteHint: string;
  jdCardTitle: string;
  jdCardDesc: string;
  jdMetaDetected: string;
  jdRoleLabel: string;
  jdCompanyLabel: string;
  jdIdLabel: string;
  jdEmptyHint: string;
  jdLiveRecalcHint: string;
  cmapGuidesTitle: string;
  cmapGuides: readonly [string, string, string];
  cmapSwitchToPaste: string;
  warningsTitle: string;
  gradeLabel: string;
  structuralScoreLabel: string;
  coverageLabel: string;
  engineLabel: string;
  importPrimaryCta: (templateShortName: string) => string;
  importTryOnCta: (templateShortName: string) => string;
  importPreservesHint: (templateFullName: string) => string;
  blockABadge: string;
  blockATitle: string;
  blockASubtitle: string;
  telemetryCmapSafe: string;
  telemetryCmapRisk: string;
  telemetryColumnSafe: string;
  telemetryColumnRisk: string;
  telemetryWeakVerbs: (count: number) => string;
  telemetryEntities: (expCount: number, skillCount: number) => string;
  blockBBadge: string;
  blockBTitle: string;
  blockBSubtitle: string;
  blockCBadge: string;
  blockCTitle: string;
  blockCSubtitle: string;
  diffZeroKeyBadge: string;
  diffOriginalLabel: string;
  diffEmptyTitle: string;
  diffEmptyBody: string;
  dimensionsTitle: string;
  dimensionsDesc: string;
  weightLabel: string;
  keywordsTitle: string;
  keywordsCoverage: string;
  keywordsProven: string;
  keywordsSkillsOnly: string;
  keywordsMissingMust: string;
  keywordsMissingNice: string;
  keywordsNoJd: string;
  keywordsLoadSampleJd: string;
  top5Title: string;
  top5Empty: string;
  severityLabels: Record<'high' | 'medium' | 'low', string>;
  sourceLabel: string;
}

const ATS_COPY: Record<UiLocale, AtsCopy> = {
  'zh-CN': {
    backHome: '返回首页',
    openStudioDirect: '进入完整工作台',
    toggleDarkLabel: '切换至暗色外观',
    toggleLightLabel: '切换至亮色外观',
    privacyBadges: ['零登录立即可测', '无需任何 API Key', '100% 本地浏览器解析'],
    handoffBadge: '首页直通解析 · 纯本地无上传',
    loadSampleButton: '一键加载示例简历 + JD 体验',
    resetButton: '重新检测另一份',
    resumeCardTitle: '1. 输入你的简历',
    resumeCardDesc: '支持 PDF、Word (.docx)、JSON 或直接粘贴纯文本（最大 10\u00A0MB），文件绝不上传服务器。',
    tabUpload: '上传文件（PDF / DOCX / JSON）',
    tabUploadShort: '上传文件',
    tabPaste: '粘贴简历文本',
    tabPasteShort: '粘贴文本',
    uploadPromptPrefix: '拖拽 PDF / DOCX / JSON 到此处，或',
    uploadSelectAction: '点击选择文件',
    uploadSupportedPrefix: '支持格式：',
    pasteLabel: '粘贴简历原文',
    pasteHint: '建议粘贴完整联系方式、工作/项目经历、技能与教育背景（至少 20 字）。',
    jdCardTitle: '2. 目标岗位 JD（选填）',
    jdCardDesc: '粘贴目标 JD 即时启用硬技能覆盖率、正文实证召回与缺口分析；修改 JD 实时重算。',
    jdMetaDetected: '0-LLM 自动识别',
    jdRoleLabel: '岗位',
    jdCompanyLabel: '公司',
    jdIdLabel: '编号',
    jdEmptyHint: '暂未填 JD 时仍会完成通用 6 维与 ATS 结构自检；补填 JD 后报告自动实时刷新。',
    jdLiveRecalcHint: '已关联报告：修改下方 JD 文本将实时重算关键词覆盖与岗位契合分。',
    cmapGuidesTitle: '推荐安全替代方案（确保 ATS 不把你的简历读成乱码）：',
    cmapGuides: [
      '优先上传原始 Word（.docx）文件，规避某些设计工具导出 PDF 缺失 Unicode CMap 的问题。',
      '打开原 PDF 按 Ctrl/Cmd+A 全选复制文字，切换到「粘贴简历文本」确认系统能读出正常文字。',
      '带入工作台后，可使用你自带的多模态视觉模型直读扫描件并重建标准矢量 PDF。',
    ],
    cmapSwitchToPaste: '切换到粘贴文本重测',
    warningsTitle: '解析器提示与结构预警',
    gradeLabel: '综合评级',
    structuralScoreLabel: 'ATS 结构可读性',
    coverageLabel: '字段映射率',
    engineLabel: '解析引擎',
    importPrimaryCta: (tpl) => `带着「${tpl}」试穿 · 一键带入工作台深度精修`,
    importTryOnCta: (tpl) => `带着「${tpl}」试穿与高优修复进入工作台`,
    importPreservesHint: (fullTpl) =>
      `完整保留你的解析简历、目标 JD 与高优修复清单，进入工作台立即试穿「${fullTpl}」`,
    blockABadge: '03 · 人眼 vs ATS 机器透视',
    blockATitle: '6 维诊断 + ATS 机器阅读流透视',
    blockASubtitle: '对照招聘系统实际读出的纯文本流与结构风险，定位乱码、串栏、弱动词与实体命中情况。',
    telemetryCmapSafe: 'CMap 编码安全',
    telemetryCmapRisk: '检出 CMap 乱码风险',
    telemetryColumnSafe: '单栏零串栏',
    telemetryColumnRisk: '双栏串栏模拟预警',
    telemetryWeakVerbs: (n) => (n > 0 ? `弱动词要点 ×${n}` : '起笔强动词达标'),
    telemetryEntities: (exp, skills) => `识别 ${exp} 段经历 · ${skills} 项技能`,
    blockBBadge: '01 · 旗舰版式试穿',
    blockBTitle: '你的简历 · 3 秒穿上旗舰版式',
    blockBSubtitle: '以下 3 张卡片全部使用你刚才上传的真实履历实时排版。点选最心仪的一套，进入工作台即刻试穿。',
    blockCBadge: '02 · 0 Key 离线精修样张',
    blockCTitle: '0 Key 立即预览：你的真实要点词级 Diff 改写',
    blockCSubtitle:
      '无需配置任何大模型 API Key，基于纯本地确定性规则对你的低分要点做零编造改写示范（缺数字处用占位符标出，绝不捏造）。',
    diffZeroKeyBadge: '0 Key · 0 编造',
    diffOriginalLabel: '改写依据',
    diffEmptyTitle: '你的经历要点已全部具备主动动词与量化表达',
    diffEmptyBody: '离线规则未检出明显弱动词流水账。带入工作台后，可对照目标 JD 做针对性高优补强与旗舰排版导出。',
    dimensionsTitle: '6 维确定性分项评分',
    dimensionsDesc: '每项按当前推断求职画像权重加权汇总，纯规则可复现、可解释。',
    weightLabel: '权重',
    keywordsTitle: '目标 JD 关键词命中与缺口',
    keywordsCoverage: '硬技能覆盖率',
    keywordsProven: '经历正文实证',
    keywordsSkillsOnly: '仅技能栏提及',
    keywordsMissingMust: '必备缺失',
    keywordsMissingNice: '加分缺失',
    keywordsNoJd: '你尚未粘贴目标岗位 JD，当前仅展示通用结构体检。在上方补填 JD 即可实时解锁关键词召回矩阵。',
    keywordsLoadSampleJd: '填入示例岗位 JD 体验匹配',
    top5Title: 'Top 5 最高优先级修改建议',
    top5Empty: '未发现明显硬伤，当前简历结构与表达非常扎实。',
    severityLabels: { high: '高优先', medium: '建议修', low: '可优化' },
    sourceLabel: '来源文件',
  },
  'en-US': {
    backHome: 'Back to home',
    openStudioDirect: 'Open full studio',
    toggleDarkLabel: 'Switch to dark mode',
    toggleLightLabel: 'Switch to light mode',
    privacyBadges: ['No sign-in needed', 'No API key required', '100% in-browser parsing'],
    handoffBadge: 'Direct from homepage · Parsed locally',
    loadSampleButton: 'Load sample résumé + JD',
    resetButton: 'Check another résumé',
    resumeCardTitle: '1. Provide your résumé',
    resumeCardDesc: 'Drop a PDF, Word (.docx), or JSON file (up to 10\u00A0MB), or paste plain text. Nothing leaves your browser.',
    tabUpload: 'Upload file (PDF / DOCX / JSON)',
    tabUploadShort: 'Upload file',
    tabPaste: 'Paste résumé text',
    tabPasteShort: 'Paste text',
    uploadPromptPrefix: 'Drag a PDF, DOCX, or JSON here, or',
    uploadSelectAction: 'choose a file',
    uploadSupportedPrefix: 'Supported formats:',
    pasteLabel: 'Paste résumé text',
    pasteHint: 'Include contact info, experience, skills, and education (at least 20 characters).',
    jdCardTitle: '2. Target job description (optional)',
    jdCardDesc: 'Paste a JD to unlock keyword coverage, experience-proven recall, and gap analysis in real time.',
    jdMetaDetected: 'Deterministic metadata',
    jdRoleLabel: 'Role',
    jdCompanyLabel: 'Company',
    jdIdLabel: 'Job ID',
    jdEmptyHint: 'You can run a general 6-dimension audit without a JD, or paste one anytime to refresh job-fit scoring.',
    jdLiveRecalcHint: 'Live-linked to your report: edits below recalculate keyword match and fit score immediately.',
    cmapGuidesTitle: 'Safe recovery options so ATS parsers do not read garbled text:',
    cmapGuides: [
      'Upload the source Word (.docx) file instead of a PDF exported without a proper Unicode CMap.',
      'Copy text directly from your PDF viewer and switch to "Paste résumé text" to verify readable text.',
      'Import into the Studio below and use your own vision-capable BYOK model to transcribe scanned pages into a clean vector PDF.',
    ],
    cmapSwitchToPaste: 'Switch to paste mode',
    warningsTitle: 'Parser notes & structural warnings',
    gradeLabel: 'Grade',
    structuralScoreLabel: 'ATS readability',
    coverageLabel: 'Field mapping',
    engineLabel: 'Engine',
    importPrimaryCta: (tpl) => `Enter Studio with "${tpl}" preview & fixes`,
    importTryOnCta: (tpl) => `Open Studio with "${tpl}" preview & top fixes`,
    importPreservesHint: (fullTpl) =>
      `Carries your parsed résumé, target JD, and priority fixes into the Studio with "${fullTpl}" ready to preview`,
    blockABadge: '03 · Human vs. ATS Machine X-Ray',
    blockATitle: '6-Dimension Score + ATS Machine Stream',
    blockASubtitle:
      'Compare how recruiting parsers linearize your text against CMap encoding health, multi-column risks, weak verbs, and entity hits.',
    telemetryCmapSafe: 'CMap encoding clean',
    telemetryCmapRisk: 'CMap garble risk detected',
    telemetryColumnSafe: 'Single-column safe',
    telemetryColumnRisk: 'Multi-column simulation active',
    telemetryWeakVerbs: (n) => (n > 0 ? `Weak-verb bullets ×${n}` : 'Action verbs strong'),
    telemetryEntities: (exp, skills) => `${exp} roles · ${skills} skills extracted`,
    blockBBadge: '01 · Flagship Layout Try-On',
    blockBTitle: 'Your résumé dressed in 3 flagship editions',
    blockBSubtitle:
      'Every card below renders your actual parsed résumé live. Pick your favorite layout to carry straight into the Studio.',
    blockCBadge: '02 · Zero-Key Offline Diff Sample',
    blockCTitle: 'Instant Zero-Key Preview: Word-Level Diff on Your Real Bullets',
    blockCSubtitle:
      'No AI API key required. Deterministic local rules tighten weak openers and mark missing metrics with honest placeholders—zero fabrication.',
    diffZeroKeyBadge: '0 Key · 0 Fabrication',
    diffOriginalLabel: 'Rationale',
    diffEmptyTitle: 'Your bullets already open with strong verbs and measurable outcomes',
    diffEmptyBody:
      'Local rules found no passive boilerplate openers. Bring this résumé into the Studio to tailor against your target JD and export.',
    dimensionsTitle: 'Six-dimension deterministic score breakdown',
    dimensionsDesc: 'Each dimension is weighted by your inferred career stage and role profile—reproducible with zero AI guesswork.',
    weightLabel: 'Weight',
    keywordsTitle: 'Target JD keyword recall & gaps',
    keywordsCoverage: 'Keyword coverage',
    keywordsProven: 'Experience-proven',
    keywordsSkillsOnly: 'Skills-only mention',
    keywordsMissingMust: 'Missing must-have',
    keywordsMissingNice: 'Missing bonus',
    keywordsNoJd: 'No job description added yet. Paste a JD above to see covered vs. missing hard skills immediately.',
    keywordsLoadSampleJd: 'Load a sample JD to test matching',
    top5Title: 'Top 5 highest-priority fixes',
    top5Empty: 'No major issues detected—your structure and phrasing are in solid shape.',
    severityLabels: { high: 'High', medium: 'Medium', low: 'Low' },
    sourceLabel: 'Source',
  },
};

const SEVERITY_RANK: Record<'high' | 'medium' | 'low', number> = {
  high: 0,
  medium: 1,
  low: 2,
};

const GRADE_CHIP_COLOR: Record<ResumeAuditReport['grade'], ChipColor> = {
  S: 'lime',
  A: 'blue',
  B: 'yellow',
  C: 'rose',
};

function formatPlaceholderEllipsis(raw: string): string {
  return `${raw.replace(/[。.…]+$/, '')}…`;
}

function getMeterTone(score: number): MeterTone {
  if (score >= 85) return 'success';
  if (score >= 70) return 'accent';
  if (score >= 55) return 'warning';
  return 'error';
}

function detectCmapCircuitBreak(warnings: readonly string[]): boolean {
  return warnings.some((warning) =>
    /CMap|乱码|熔断|扫描件|映射异常|garble|scanned/i.test(warning),
  );
}

function formatPlainStreamPreview(doc: ResumeDocument): string {
  const lines: string[] = [];
  lines.push(`${doc.basics.fullName || '[Name]'} | ${doc.basics.headline || ''}`.trim());
  const contact = [doc.basics.email, doc.basics.phone, doc.basics.location, doc.basics.github]
    .filter(Boolean)
    .join(' | ');
  if (contact) lines.push(contact);
  if (doc.basics.summary) {
    lines.push('', '[SUMMARY]', doc.basics.summary);
  }
  if (doc.experience.length > 0) {
    lines.push('', '[EXPERIENCE]');
    for (const exp of doc.experience) {
      lines.push(`${exp.company} — ${exp.role} (${exp.startDate} - ${exp.endDate})`);
      for (const bullet of exp.bullets) {
        lines.push(`  • ${bullet.text}`);
      }
    }
  }
  if (doc.projects.length > 0) {
    lines.push('', '[PROJECTS]');
    for (const proj of doc.projects) {
      lines.push(`${proj.name} — ${proj.role} (${proj.startDate} - ${proj.endDate})`);
      for (const bullet of proj.bullets) {
        lines.push(`  • ${bullet.text}`);
      }
    }
  }
  if (doc.skills.length > 0) {
    lines.push('', '[SKILLS]');
    for (const group of doc.skills) {
      lines.push(`${group.category}: ${group.items.join(', ')}`);
    }
  }
  if (doc.education.length > 0) {
    lines.push('', '[EDUCATION]');
    for (const edu of doc.education) {
      lines.push(`${edu.school} | ${edu.degree} | ${edu.major} (${edu.startDate} - ${edu.endDate})`);
    }
  }
  return lines.join('\n');
}

function resolveInitialFlagshipId(explicitProp?: string): string {
  const pending = peekPendingAtsFileHandoff();
  const candidate = explicitProp || pending?.previewTemplateId || '';
  if (
    HERO_FLAGSHIP_TEMPLATES.includes(candidate as (typeof HERO_FLAGSHIP_TEMPLATES)[number])
  ) {
    return candidate;
  }
  return DEFAULT_TRYON_FLAGSHIPS[0];
}

export const StandaloneAtsPage: React.FC<StandaloneAtsPageProps> = ({
  onBackLanding,
  onOpenStudio,
  onImportToStudio,
  initialPreviewTemplateId,
  isDark = false,
  onToggleDark,
}) => {
  const { locale, toggleLocale, t } = useI18n();
  const isEn = locale === 'en-US';
  const copy = ATS_COPY[locale];

  const [inputTab, setInputTab] = useState<'upload' | 'paste'>('upload');
  const [pastedText, setPastedText] = useState('');
  const [jdText, setJdText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<ParsedResumeImportPreview | null>(null);
  const [inputExpanded, setInputExpanded] = useState(false);
  const [fromLandingHandoff, setFromLandingHandoff] = useState(false);
  const [reportRevealed, setReportRevealed] = useState(false);

  const [selectedFlagshipId, setSelectedFlagshipId] = useState<string>(() =>
    resolveInitialFlagshipId(initialPreviewTemplateId),
  );

  const parseRequestSeqRef = useRef(0);

  const tryOnFlagshipIds = useMemo<string[]>(() => {
    const base: string[] = [...DEFAULT_TRYON_FLAGSHIPS];
    if (!base.includes(selectedFlagshipId)) {
      base[2] = selectedFlagshipId;
    }
    return base;
  }, [selectedFlagshipId]);

  const tryOnFlagshipMetas = useMemo(
    () => tryOnFlagshipIds.map((id) => getTemplateById(id)),
    [tryOnFlagshipIds],
  );

  const selectedFlagshipMeta = useMemo(
    () => getTemplateById(selectedFlagshipId),
    [selectedFlagshipId],
  );

  const selectedFlagshipShort = isEn
    ? selectedFlagshipMeta.englishCode.replace(' Pro', '')
    : selectedFlagshipMeta.name.split(' · ')[0];

  const selectedFlagshipFull = isEn
    ? selectedFlagshipMeta.englishCode
    : selectedFlagshipMeta.name;

  const handleSelectFlagship = useCallback((templateId: string) => {
    setSelectedFlagshipId(templateId);
  }, []);

  // Trigger restrained 600ms reveal whenever a new report appears
  useEffect(() => {
    if (!preview) {
      setReportRevealed(false);
      return;
    }
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setReportRevealed(true);
      return;
    }
    setReportRevealed(false);
    const rafId = window.requestAnimationFrame(() => {
      setReportRevealed(true);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [preview]);

  const inferredJdMeta = useMemo(() => extractJobMetadataFromJd(jdText), [jdText]);

  const activeHandoffIdRef = useRef<string | null>(null);

  const runFileParse = useCallback(
    async (file: File, handoffId?: string) => {
      const seq = ++parseRequestSeqRef.current;
      setParsing(true);
      setErrorMsg(null);
      try {
        const result = await parseResumeFile({
          file,
          fallbackBase: DEFAULT_RESUME_DOCUMENT,
          useAiRefinement: false,
          targetJd: jdText.trim() || undefined,
          targetRole: inferredJdMeta.role || undefined,
        });
        if (parseRequestSeqRef.current !== seq) return;
        if (handoffId) {
          clearPendingAtsFileHandoff(handoffId);
          if (activeHandoffIdRef.current === handoffId) {
            activeHandoffIdRef.current = null;
          }
        } else {
          clearPendingAtsFileHandoff();
          activeHandoffIdRef.current = null;
        }
        setPreview(result);
        setInputExpanded(false);
      } catch (error) {
        if (parseRequestSeqRef.current !== seq) return;
        if (handoffId) {
          clearPendingAtsFileHandoff(handoffId);
          if (activeHandoffIdRef.current === handoffId) {
            activeHandoffIdRef.current = null;
          }
        }
        setErrorMsg(error instanceof Error ? error.message : t('ats.parseError'));
      } finally {
        if (parseRequestSeqRef.current === seq) {
          setParsing(false);
        }
      }
    },
    [jdText, inferredJdMeta.role, t],
  );

  // Auto-consume direct file handoff from LandingPage (StrictMode-safe mount registry clears on real unmount/cancel)
  useEffect(() => {
    const pending = peekPendingAtsFileHandoff();
    let unregisterMount: (() => void) | null = null;
    if (pending) {
      activeHandoffIdRef.current = pending.handoffId;
      unregisterMount = registerAtsHandoffMount(pending.handoffId);
      if (pending.previewTemplateId) {
        setSelectedFlagshipId(resolveInitialFlagshipId(pending.previewTemplateId));
      }
      setFromLandingHandoff(true);
      void runFileParse(pending.file, pending.handoffId);
    }
    return () => {
      parseRequestSeqRef.current += 1;
      unregisterMount?.();
    };
    // Intentionally run on mount to pick up pending landing drop file
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deferredJdText = useDeferredValue(jdText);
  const deferredInferredJdMeta = useMemo(
    () => extractJobMetadataFromJd(deferredJdText),
    [deferredJdText],
  );

  // Live document reflects current keystrokes for immediate studio import
  const effectiveDocument = useMemo<ResumeDocument | null>(() => {
    if (!preview) return null;
    const trimmedJd = jdText.trim();
    if (trimmedJd === preview.document.targetJd.trim()) return preview.document;
    return {
      ...preview.document,
      targetJd: trimmedJd,
      targetRole:
        inferredJdMeta.role || preview.document.targetRole || preview.document.basics.headline,
    };
  }, [preview, jdText, inferredJdMeta.role]);

  // Deferred document isolates heavy diagnostic memos from JD typing keystrokes
  const deferredDocument = useMemo<ResumeDocument | null>(() => {
    if (!preview) return null;
    const trimmedJd = deferredJdText.trim();
    if (trimmedJd === preview.document.targetJd.trim()) return preview.document;
    return {
      ...preview.document,
      targetJd: trimmedJd,
      targetRole:
        deferredInferredJdMeta.role ||
        preview.document.targetRole ||
        preview.document.basics.headline,
    };
  }, [preview, deferredJdText, deferredInferredJdMeta.role]);

  const effectiveAudit = useMemo<ResumeAuditReport | null>(() => {
    if (!deferredDocument) return null;
    return auditResumeDocument(deferredDocument);
  }, [deferredDocument]);

  const detectedAudience = useMemo(() => {
    if (!deferredDocument) return null;
    return inferAudienceCoordinates(deferredDocument);
  }, [deferredDocument]);

  const effectiveJdGap = useMemo(() => {
    if (!deferredDocument) return null;
    return analyzeJdGapWithMaster({
      currentDoc: deferredDocument,
      targetJd: deferredJdText.trim(),
    });
  }, [deferredDocument, deferredJdText]);

  const structuralReport = useMemo(() => {
    if (!deferredDocument || !effectiveAudit) return null;
    return evaluateAtsStructuralReadability(deferredDocument, effectiveAudit, {
      activeTemplateId: selectedFlagshipId,
      locale,
    });
  }, [deferredDocument, effectiveAudit, selectedFlagshipId, locale]);

  // Block C: Offline Zero-Key Word-Level Diff samples from user's own real resume
  const offlineDiffSamples = useMemo<BatchBulletDiffItem[]>(() => {
    if (!deferredDocument) return [];
    const proposal = buildLocalBatchPolishProposal(deferredDocument, 2);
    return proposal.detailedUpdates.slice(0, 2);
  }, [deferredDocument]);

  const hasCmapCircuitBreak = useMemo(
    () => (preview ? detectCmapCircuitBreak(preview.warnings) : false),
    [preview],
  );

  const weakVerbCount = useMemo(() => {
    if (!effectiveAudit) return 0;
    return effectiveAudit.bulletDiagnostics.filter((d) => !d.hasActionVerb).length;
  }, [effectiveAudit]);

  const totalSkillItemCount = useMemo(() => {
    if (!effectiveDocument) return 0;
    return effectiveDocument.skills.reduce((sum, group) => sum + group.items.length, 0);
  }, [effectiveDocument]);

  const topFiveChecklist = useMemo(() => {
    if (!effectiveAudit) return [];
    return [...effectiveAudit.actionableChecklist]
      .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])
      .slice(0, 5);
  }, [effectiveAudit]);

  const handleFileUpload = async (file: File) => {
    setFromLandingHandoff(false);
    await runFileParse(file);
  };

  const handleAnalyzePastedText = async () => {
    if (pastedText.trim().length < 20) {
      setErrorMsg(t('ats.empty'));
      return;
    }
    clearPendingAtsFileHandoff();
    setFromLandingHandoff(false);
    const seq = ++parseRequestSeqRef.current;
    setParsing(true);
    setErrorMsg(null);
    try {
      const result = await parseResumeRawText({
        rawText: pastedText,
        label: 'pasted-resume.txt',
        useAiRefinement: false,
        targetJd: jdText.trim() || undefined,
        targetRole: inferredJdMeta.role || undefined,
      });
      if (parseRequestSeqRef.current !== seq) return;
      setPreview(result);
      setInputExpanded(false);
    } catch (error) {
      if (parseRequestSeqRef.current !== seq) return;
      setErrorMsg(error instanceof Error ? error.message : t('ats.parseError'));
    } finally {
      if (parseRequestSeqRef.current === seq) {
        setParsing(false);
      }
    }
  };

  const handleLoadSample = () => {
    clearPendingAtsFileHandoff();
    setFromLandingHandoff(false);
    parseRequestSeqRef.current += 1;
    setParsing(false);
    const sampleDoc: ResumeDocument = {
      ...structuredClone(SAMPLE_PRESETS[0].document),
      id: createStableId('ats-sample'),
    };
    const sampleJd = sampleDoc.targetJd;
    const rawPreviewText = formatPlainStreamPreview(sampleDoc);
    setErrorMsg(null);
    setJdText(sampleJd);
    setPastedText(rawPreviewText);
    setPreview({
      document: sampleDoc,
      initialAudit: auditResumeDocument(sampleDoc),
      jdGapReport: analyzeJdGapWithMaster({ currentDoc: sampleDoc, targetJd: sampleJd }),
      sourceFileName:
        locale === 'zh-CN' ? '示例-高级前端架构师简历.json' : 'sample-senior-frontend.json',
      sourceFormat: 'json',
      parserEngine: 'json',
      rawText: rawPreviewText,
      mappedCoverageRate: 100,
      warnings: [],
    });
    setInputExpanded(false);
  };

  const handleReset = () => {
    clearPendingAtsFileHandoff();
    setFromLandingHandoff(false);
    parseRequestSeqRef.current += 1;
    setParsing(false);
    setPreview(null);
    setInputExpanded(false);
    setErrorMsg(null);
  };

  const handleBackLandingSafe = () => {
    parseRequestSeqRef.current += 1;
    clearPendingAtsFileHandoff(activeHandoffIdRef.current ?? undefined);
    activeHandoffIdRef.current = null;
    onBackLanding();
  };

  const handleOpenStudioSafe = () => {
    parseRequestSeqRef.current += 1;
    clearPendingAtsFileHandoff(activeHandoffIdRef.current ?? undefined);
    activeHandoffIdRef.current = null;
    onOpenStudio();
  };

  const handleImportCurrent = () => {
    if (!effectiveDocument) return;
    clearPendingAtsFileHandoff(activeHandoffIdRef.current ?? undefined);
    activeHandoffIdRef.current = null;
    onImportToStudio({
      resume: structuredClone(effectiveDocument),
      jdText: jdText.trim() || undefined,
      previewTemplateId: selectedFlagshipId,
      previewAccentColor: selectedFlagshipMeta.defaultAccent,
    });
  };

  const renderDimensionLabel = (dim: DimensionScore): string => {
    const key = `ats.dimension.${dim.key}`;
    const translated = t(key);
    return translated === key ? dim.label : translated;
  };

  return (
    <div className="min-h-dvh bg-background-full text-text-primary">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 border-b border-separator-border bg-background-full/92 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={handleBackLandingSafe}
              className="inline-flex shrink-0 cursor-pointer items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-2"
              aria-label={copy.backHome}
            >
              <BrandLogoMark className="size-7 shrink-0 sm:hidden" />
              <BrandWordmark
                size="sm"
                className="hidden sm:inline-flex"
              />
            </button>
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiArrowLeftLine}
              onClick={handleBackLandingSafe}
              className="hidden sm:inline-flex"
            >
              {copy.backHome}
            </Button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <IconButton
              size="small"
              icon={RiGlobalLine}
              onClick={toggleLocale}
              aria-label={t('common.switchLanguage')}
              className="sm:hidden"
            />
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiGlobalLine}
              onClick={toggleLocale}
              aria-label={t('common.switchLanguage')}
              title={
                isEn
                  ? 'Switch software UI language (EN / 中)'
                  : '切换软件界面语言（中/EN）'
              }
              className="hidden shrink-0 whitespace-nowrap sm:inline-flex"
            >
              {isEn ? 'UI: EN' : '界面: 中'}
            </Button>

            {onToggleDark ? (
              <IconButton
                size="small"
                icon={isDark ? RiSunLine : RiMoonLine}
                onClick={onToggleDark}
                aria-label={isDark ? copy.toggleLightLabel : copy.toggleDarkLabel}
              />
            ) : null}

            <Button
              variant="secondary"
              size="small"
              trailingIcon={RiArrowRightLine}
              onClick={handleOpenStudioSafe}
            >
              {copy.openStudioDirect}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        {/* Hero Header */}
        <section className="flex flex-col justify-between gap-4 border-b border-separator-border pb-6 md:flex-row md:items-end">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              {copy.privacyBadges.map((badge) => (
                <Chip key={badge} color="lime" variant="caption" className="gap-1">
                  <RiLock2Line className="size-3" aria-hidden="true" />
                  {badge}
                </Chip>
              ))}
              {fromLandingHandoff ? (
                <Chip color="blue" variant="caption" className="gap-1">
                  <RiSparkling2Line className="size-3" aria-hidden="true" />
                  {copy.handoffBadge}
                </Chip>
              ) : null}
            </div>
            <h1 className="mt-3 text-title-1-semibold text-text-primary sm:text-display-4-semibold">
              {t('ats.title')}
            </h1>
            <p className="mt-2 text-body-regular text-text-secondary sm:text-headline-regular">
              {t('ats.description')}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiSparkling2Line}
              onClick={handleLoadSample}
            >
              {copy.loadSampleButton}
            </Button>
            {preview ? (
              <Button
                variant="secondary"
                size="small"
                leadingIcon={RiRefreshLine}
                onClick={handleReset}
              >
                {copy.resetButton}
              </Button>
            ) : null}
          </div>
        </section>

        {/* Compact Parsed File Summary Strip (after parsing) OR Full Dual-Column Input Area */}
        {preview && !inputExpanded ? (
          <section
            aria-label={isEn ? 'Parsed résumé summary' : '已解析简历摘要'}
            data-testid="ats-collapsed-input-bar"
            className="mt-6 flex flex-col justify-between gap-3 rounded-2xl border border-border-button-default bg-background-primary-default px-4 py-3 shadow-card sm:flex-row sm:items-center"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <RiCheckboxCircleLine
                className="size-4 shrink-0 text-status-lime-text"
                aria-hidden="true"
              />
              <span className="truncate text-body-2-semibold text-text-primary">
                {isEn ? 'Parsed: ' : '已解析：'}
                {preview.sourceFileName}
              </span>
              {effectiveDocument?.basics.fullName ? (
                <span className="text-caption-1-regular text-text-secondary">
                  · {effectiveDocument.basics.fullName}
                  {effectiveDocument.basics.headline
                    ? isEn
                      ? ` (${effectiveDocument.basics.headline})`
                      : `（${effectiveDocument.basics.headline}）`
                    : ''}
                </span>
              ) : null}
              {detectedAudience ? (
                <Chip
                  data-testid="ats-detected-audience-chip"
                  color="purple"
                  variant="caption"
                >
                  {`${getDomainDisplayLabel(detectedAudience.domainFamily, locale)} · ${getTrackDisplayLabel(detectedAudience.submissionTrack, locale)}`}
                </Chip>
              ) : null}
              <Chip color={jdText.trim() ? 'blue' : 'neutral'} variant="caption">
                {jdText.trim()
                  ? isEn
                    ? 'Target JD linked'
                    : '已关联目标 JD'
                  : isEn
                    ? 'No target JD yet'
                    : '未填目标 JD'}
              </Chip>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={RiFileUploadLine}
                onClick={() => setInputExpanded(true)}
              >
                {isEn ? 'Replace file / Paste text' : '更换文件 / 粘贴文本'}
              </Button>
              <Button
                variant="ghost"
                size="xs"
                leadingIcon={RiBriefcase4Line}
                onClick={() => setInputExpanded(true)}
              >
                {jdText.trim()
                  ? isEn
                    ? 'Edit target JD'
                    : '修改目标 JD'
                  : isEn
                    ? 'Add target JD'
                    : '补填目标 JD'}
              </Button>
            </div>
          </section>
        ) : (
          <section className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left: Resume File Upload or Raw Text Paste */}
            <div className="flex flex-col rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card lg:col-span-7">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-headline-semibold text-text-primary">
                    {copy.resumeCardTitle}
                  </h2>
                  <p className="mt-0.5 text-body-2-regular text-text-secondary">
                    {copy.resumeCardDesc}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {preview ? (
                    <>
                      <Chip color="blue" variant="caption">
                        {preview.sourceFileName}
                      </Chip>
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => setInputExpanded(false)}
                      >
                        {isEn ? 'Collapse' : '收起上传区'}
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="mt-4">
                <Tabs
                  selectedKey={inputTab}
                  onSelectionChange={(key) => setInputTab(String(key) as 'upload' | 'paste')}
                >
                  <TabList aria-label={t('ats.upload')} className="grid grid-cols-2 gap-1">
                    <Tab
                      id="upload"
                      icon={RiFileUploadLine}
                      aria-label={copy.tabUpload}
                      className="min-w-0 justify-center px-2 text-center whitespace-normal"
                    >
                      <span className="sm:hidden">{copy.tabUploadShort}</span>
                      <span className="hidden sm:inline">{copy.tabUpload}</span>
                    </Tab>
                    <Tab
                      id="paste"
                      icon={RiFileTextLine}
                      aria-label={copy.tabPaste}
                      className="min-w-0 justify-center px-2 text-center whitespace-normal"
                    >
                      <span className="sm:hidden">{copy.tabPasteShort}</span>
                      <span className="hidden sm:inline">{copy.tabPaste}</span>
                    </Tab>
                  </TabList>

                  <TabPanel id="upload" className="pt-1">
                    <FileUpload
                      immediate
                      isBusy={parsing}
                      allowedExtensions={['pdf', 'docx', 'json', 'txt', 'md']}
                      maxBytes={10 * 1024 * 1024}
                      promptPrefix={copy.uploadPromptPrefix}
                      selectActionLabel={copy.uploadSelectAction}
                      supportedHintPrefix={copy.uploadSupportedPrefix}
                      onUploadComplete={handleFileUpload}
                    />
                  </TabPanel>

                  <TabPanel id="paste" className="space-y-3 pt-1">
                    <Textarea
                      label={copy.pasteLabel}
                      hint={copy.pasteHint}
                      rows={7}
                      value={pastedText}
                      onChange={setPastedText}
                      fieldClassName="border border-border-button-default"
                      placeholder={formatPlaceholderEllipsis(t('ats.pastePlaceholder'))}
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Button
                        variant={preview ? 'secondary' : 'primary'}
                        size="small"
                        leadingIcon={RiFileSearchLine}
                        disabled={parsing || pastedText.trim().length < 20}
                        onClick={handleAnalyzePastedText}
                      >
                        {parsing ? t('ats.analyzing') : t('ats.analyze')}
                      </Button>
                    </div>
                  </TabPanel>
                </Tabs>
              </div>

              {parsing ? (
                <div className="mt-4 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                  <ProgressBar label={t('ats.analyzing')} isIndeterminate />
                </div>
              ) : null}

              {errorMsg ? (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2.5 rounded-2xl border border-border-error-default bg-status-rose-background/70 p-3.5 text-body-2-medium text-status-rose-text"
                >
                  <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              ) : null}
            </div>

            {/* Right: Optional Target JD */}
            <div className="flex flex-col justify-between rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card lg:col-span-5">
              <div>
                <div className="flex items-center gap-2">
                  <RiBriefcase4Line className="size-4 text-accent-600" aria-hidden="true" />
                  <h2 className="text-headline-semibold text-text-primary">{copy.jdCardTitle}</h2>
                </div>
                <p className="mt-0.5 text-body-2-regular text-text-secondary">{copy.jdCardDesc}</p>

                <div className="mt-4">
                  <Textarea
                    aria-label={t('ats.jd')}
                    rows={8}
                    value={jdText}
                    onChange={setJdText}
                    fieldClassName="border border-border-button-default"
                    placeholder={formatPlaceholderEllipsis(t('ats.jdPlaceholder'))}
                  />
                </div>

                {inferredJdMeta.role || inferredJdMeta.company || inferredJdMeta.jobId ? (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="text-caption-1-medium text-text-tertiary">
                      {copy.jdMetaDetected}:
                    </span>
                    {inferredJdMeta.role ? (
                      <Chip color="blue" variant="caption">
                        {copy.jdRoleLabel}: {inferredJdMeta.role}
                      </Chip>
                    ) : null}
                    {inferredJdMeta.company ? (
                      <Chip color="purple" variant="caption">
                        {copy.jdCompanyLabel}: {inferredJdMeta.company}
                      </Chip>
                    ) : null}
                    {inferredJdMeta.jobId ? (
                      <Chip color="neutral" variant="caption">
                        {copy.jdIdLabel}: {inferredJdMeta.jobId}
                      </Chip>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <p className="mt-4 rounded-2xl border border-separator-border bg-background-secondary-default px-3.5 py-2.5 text-caption-1-regular text-text-secondary">
                {preview ? copy.jdLiveRecalcHint : copy.jdEmptyHint}
              </p>
            </div>
          </section>
        )}

        {/* Three-Stage High-Impact Aha Moment Theater (600ms restrained entrance, reduced-motion safe) */}
        {preview && effectiveDocument && effectiveAudit && structuralReport ? (
          <section
            aria-label={t('ats.result.title')}
            className={cx(
              'mt-8 space-y-6 transition-[opacity,transform] duration-[600ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
              reportRevealed ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0',
            )}
          >
            {/* Dedicated PDF CMap Garble Circuit-Breaker Alert */}
            {hasCmapCircuitBreak ? (
              <div
                role="alert"
                className="rounded-3xl border-2 border-border-error-default bg-status-rose-background/55 p-5"
              >
                <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-2xl bg-notification-error-background text-notification-error-foreground">
                      <RiAlertLine className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-headline-semibold text-status-rose-text">
                        {t('ats.cmap.title')}
                      </h2>
                      <p className="mt-1 text-body-2-regular text-text-primary">
                        {t('ats.cmap.description')}
                      </p>
                      <div className="mt-3 text-caption-1-semibold text-text-primary">
                        {copy.cmapGuidesTitle}
                      </div>
                      <ol className="mt-1.5 list-decimal space-y-1 ps-5 text-caption-1-regular text-text-secondary">
                        {copy.cmapGuides.map((guide) => (
                          <li key={guide}>{guide}</li>
                        ))}
                      </ol>
                    </div>
                  </div>
                  <Button
                    variant="secondary"
                    size="small"
                    onClick={() => {
                      setInputExpanded(true);
                      setInputTab('paste');
                    }}
                    className="shrink-0"
                  >
                    {copy.cmapSwitchToPaste}
                  </Button>
                </div>
              </div>
            ) : null}

            {/* General Parser Warnings */}
            {preview.warnings.length > 0 ? (
              <div className="rounded-2xl border border-status-yellow-text/25 bg-status-yellow-background/55 p-4">
                <div className="text-caption-1-semibold text-status-yellow-text">
                  {copy.warningsTitle}
                </div>
                <ul className="mt-1.5 space-y-1 text-caption-1-regular text-text-primary">
                  {preview.warnings.map((warning, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <RiAlertLine
                        className="mt-0.5 size-3.5 shrink-0 text-status-yellow-text"
                        aria-hidden="true"
                      />
                      <span>{warning}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* First-screen Hard-Gate Eligibility Readiness + Auto-detected Industry & Channel */}
            <div data-testid="ats-hard-gate-section">
              <HardGateReadinessCard
                doc={deferredDocument ?? effectiveDocument}
                uiLocale={locale}
                showAudienceBadge
                className="rounded-3xl p-5 shadow-card"
              />
            </div>

            {/* Overall Score Banner + Upgraded Flagship Handoff Primary CTA */}
            <div
              data-testid="ats-overall-score-banner"
              className="flex flex-col justify-between gap-5 rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-card lg:flex-row lg:items-center"
            >
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex size-20 shrink-0 flex-col items-center justify-center rounded-2xl border border-separator-border bg-background-secondary-default">
                  <span className="font-mono text-title-1-bold text-text-primary tabular-nums">
                    {effectiveAudit.overallScore}
                  </span>
                  <span className="text-caption-2-medium text-text-tertiary">/ 100</span>
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-title-2-semibold text-text-primary">
                      {t('ats.result.title')}
                    </h2>
                    <Chip color={GRADE_CHIP_COLOR[effectiveAudit.grade]} variant="bold">
                      {copy.gradeLabel} {effectiveAudit.grade}
                    </Chip>
                    <Chip
                      color={
                        structuralReport.score >= 90
                          ? 'lime'
                          : structuralReport.score >= 70
                            ? 'yellow'
                            : 'rose'
                      }
                      variant="caption"
                      className="tabular-nums"
                    >
                      {copy.structuralScoreLabel} {structuralReport.score}/100
                    </Chip>
                  </div>
                  <p className="mt-1 text-body-2-regular text-text-secondary">
                    {effectiveAudit.appliedStrategySummary}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-caption-1-regular text-text-tertiary">
                    <span>
                      {copy.sourceLabel}: {preview.sourceFileName}
                    </span>
                    <span>·</span>
                    <span>
                      {copy.engineLabel}: {preview.parserEngine}
                    </span>
                    <span>·</span>
                    <span className="tabular-nums">
                      {copy.coverageLabel}: {preview.mappedCoverageRate}%
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-start gap-1.5 lg:items-end">
                <Button
                  variant="primary"
                  size="medium"
                  trailingIcon={RiArrowRightLine}
                  disabled={!effectiveDocument}
                  onClick={handleImportCurrent}
                  className="h-11 px-5"
                >
                  {copy.importPrimaryCta(selectedFlagshipShort)}
                </Button>
                <span className="text-caption-1-regular text-text-secondary">
                  {copy.importPreservesHint(selectedFlagshipFull)}
                </span>
              </div>
            </div>

            {/* ================= BLOCK B: Live 3-Second Flagship Try-On Strip (User's Real Resume!) ================= */}
            <div
              data-testid="ats-flagship-tryon-section"
              className="rounded-3xl border border-border-button-default bg-background-secondary-default/55 p-5 shadow-card sm:p-6"
            >
              <div className="flex flex-col justify-between gap-3 md:flex-row md:items-end">
                <div>
                  <Chip color="blue" variant="caption" className="gap-1">
                    <RiSparkling2Line className="size-3" aria-hidden="true" />
                    {copy.blockBBadge}
                  </Chip>
                  <h3 className="mt-2 text-title-2-semibold text-text-primary">
                    {copy.blockBTitle}
                  </h3>
                  <p className="mt-1 text-body-2-regular text-text-secondary">
                    {copy.blockBSubtitle}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="small"
                  trailingIcon={RiArrowRightLine}
                  onClick={handleImportCurrent}
                  className="shrink-0"
                >
                  {copy.importTryOnCta(selectedFlagshipShort)}
                </Button>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
                {tryOnFlagshipMetas.map((tpl) => {
                  const craft =
                    FLAGSHIP_CRAFT_TAGS[tpl.id as (typeof HERO_FLAGSHIP_TEMPLATES)[number]];
                  return (
                    <TryOnFlagshipCard
                      key={tpl.id}
                      template={tpl}
                      document={preview.document}
                      craftTag={isEn ? craft.en : craft.zh}
                      selected={tpl.id === selectedFlagshipId}
                      locale={locale}
                      onSelect={() => handleSelectFlagship(tpl.id)}
                    />
                  );
                })}
              </div>
            </div>

            {/* ================= BLOCK C: Zero-Key Instant Offline Word-Level Diff Sample ================= */}
            <div
              data-testid="ats-offline-diff-section"
              className="rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip color="purple" variant="caption">
                      {copy.blockCBadge}
                    </Chip>
                    <Chip color="lime" variant="caption" className="gap-1">
                      <RiShieldCheckLine className="size-3" aria-hidden="true" />
                      {copy.diffZeroKeyBadge}
                    </Chip>
                  </div>
                  <h3 className="mt-2 text-title-3-semibold text-text-primary">
                    {copy.blockCTitle}
                  </h3>
                  <p className="mt-1 text-body-2-regular text-text-secondary">
                    {copy.blockCSubtitle}
                  </p>
                </div>
              </div>

              {offlineDiffSamples.length > 0 ? (
                <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {offlineDiffSamples.map((item) => (
                    <div
                      key={item.bulletId}
                      data-testid="ats-offline-diff-card"
                      className="flex flex-col justify-between rounded-2xl border border-separator-border bg-background-secondary-default/70 p-4"
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="truncate text-caption-1-semibold text-text-primary">
                            {item.contextTitle}
                          </span>
                          <Chip color="blue" variant="caption">
                            {item.frameworkApplied}
                          </Chip>
                        </div>

                        {/* Red-removed / Green-added word-level Diff */}
                        <div className="mt-3 rounded-xl border border-separator-border bg-background-primary-default p-3.5 text-body-regular">
                          {item.diffTokens.map((tok, idx) => {
                            if (tok.type === 'removed') {
                              return (
                                <del
                                  key={idx}
                                  className="mx-0.5 rounded bg-status-rose-background px-1 text-status-rose-text line-through"
                                >
                                  {tok.value}
                                </del>
                              );
                            }
                            if (tok.type === 'added') {
                              return (
                                <ins
                                  key={idx}
                                  className="mx-0.5 rounded bg-status-lime-background px-1 text-body-medium text-status-lime-text no-underline"
                                >
                                  {tok.value}
                                </ins>
                              );
                            }
                            return (
                              <span key={idx} className="text-text-primary">
                                {tok.value}
                              </span>
                            );
                          })}
                        </div>
                      </div>

                      <p className="mt-3 text-caption-1-regular text-text-secondary">
                        <span className="text-caption-1-semibold text-text-primary">
                          {copy.diffOriginalLabel}
                          {isEn ? ': ' : '：'}
                        </span>
                        {item.rationale}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-4 flex items-start gap-3 rounded-2xl border border-separator-border bg-background-secondary-default p-4">
                  <RiCheckboxCircleLine
                    className="mt-0.5 size-5 shrink-0 text-status-lime-text"
                    aria-hidden="true"
                  />
                  <div>
                    <div className="text-body-2-semibold text-text-primary">
                      {copy.diffEmptyTitle}
                    </div>
                    <p className="mt-0.5 text-caption-1-regular text-text-secondary">
                      {copy.diffEmptyBody}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* ================= BLOCK A: Human vs. Machine ATS X-Ray + 6D Breakdown ================= */}
            <div className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <Chip color="neutral" variant="caption">
                    {copy.blockABadge}
                  </Chip>
                  <h3 className="mt-2 text-title-3-semibold text-text-primary">
                    {copy.blockATitle}
                  </h3>
                  <p className="mt-0.5 text-body-2-regular text-text-secondary">
                    {copy.blockASubtitle}
                  </p>
                </div>

                {/* High-signal telemetry pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip color={hasCmapCircuitBreak ? 'rose' : 'lime'} variant="caption">
                    {hasCmapCircuitBreak ? copy.telemetryCmapRisk : copy.telemetryCmapSafe}
                  </Chip>
                  <Chip color={structuralReport.isMultiColumn ? 'yellow' : 'lime'} variant="caption">
                    {structuralReport.isMultiColumn
                      ? copy.telemetryColumnRisk
                      : copy.telemetryColumnSafe}
                  </Chip>
                  <Chip color={weakVerbCount > 0 ? 'orange' : 'lime'} variant="caption" className="tabular-nums">
                    {copy.telemetryWeakVerbs(weakVerbCount)}
                  </Chip>
                  <Chip color="blue" variant="caption" className="tabular-nums">
                    {copy.telemetryEntities(effectiveDocument.experience.length, totalSkillItemCount)}
                  </Chip>
                </div>
              </div>

              {/* 6-Dimension Breakdown + JD Keyword Recall Grid */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* 6 Dimensions */}
                <div className="rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card lg:col-span-7">
                  <h4 className="text-headline-semibold text-text-primary">
                    {copy.dimensionsTitle}
                  </h4>
                  <p className="mt-0.5 text-caption-1-regular text-text-secondary">
                    {copy.dimensionsDesc}
                  </p>

                  <ul className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    {effectiveAudit.dimensions.map((dim) => (
                      <li
                        key={dim.key}
                        className="rounded-2xl border border-separator-border bg-background-secondary-default/70 p-3.5"
                      >
                        <Meter
                          label={renderDimensionLabel(dim)}
                          value={dim.score}
                          minValue={0}
                          maxValue={100}
                          valueLabel={`${dim.score} · ${copy.weightLabel} ${Math.round(dim.weight * 100)}%`}
                          tone={getMeterTone(dim.score)}
                          size="md"
                          description={dim.summary}
                        />
                      </li>
                    ))}
                  </ul>
                </div>

                {/* JD Keyword Coverage & Gap Matrix */}
                <div className="flex flex-col justify-between rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card lg:col-span-5">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-headline-semibold text-text-primary">
                        {copy.keywordsTitle}
                      </h4>
                      {effectiveAudit.jdMatch.hasTargetJd ? (
                        <Chip
                          color={
                            effectiveAudit.jdMatch.coverageRate >= 70
                              ? 'lime'
                              : effectiveAudit.jdMatch.coverageRate >= 45
                                ? 'yellow'
                                : 'rose'
                          }
                          variant="caption"
                          className="tabular-nums"
                        >
                          {copy.keywordsCoverage} {effectiveAudit.jdMatch.coverageRate}%
                        </Chip>
                      ) : null}
                    </div>

                    {effectiveAudit.jdMatch.hasTargetJd && effectiveJdGap ? (
                      <div className="mt-4 space-y-4">
                        <div>
                          <div className="text-caption-1-semibold text-text-secondary">
                            {t('ats.result.matched')} ({effectiveAudit.jdMatch.matchedKeywords.length})
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {effectiveAudit.jdMatch.evidenceDetails
                              .filter((item) => item.evidenceLevel !== 'missing')
                              .map((item) => (
                                <Chip
                                  key={`hit-${item.keyword}`}
                                  color={item.evidenceLevel === 'experience-proven' ? 'lime' : 'cyan'}
                                  variant="caption"
                                  className="gap-1"
                                >
                                  <RiCheckboxCircleLine className="size-3" aria-hidden="true" />
                                  {item.keyword}
                                  <span className="opacity-80">
                                    ·{' '}
                                    {item.evidenceLevel === 'experience-proven'
                                      ? copy.keywordsProven
                                      : copy.keywordsSkillsOnly}
                                  </span>
                                </Chip>
                              ))}
                          </div>
                        </div>

                        <div>
                          <div className="text-caption-1-semibold text-text-secondary">
                            {t('ats.result.missing')} ({effectiveAudit.jdMatch.missingKeywords.length})
                          </div>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {effectiveAudit.jdMatch.evidenceDetails
                              .filter((item) => item.evidenceLevel === 'missing')
                              .map((item) => (
                                <Chip
                                  key={`miss-${item.keyword}`}
                                  color={item.tier === 'must-have' ? 'rose' : 'orange'}
                                  variant="caption"
                                  className="gap-1"
                                >
                                  <RiAlertLine className="size-3" aria-hidden="true" />
                                  {item.keyword}
                                  <span className="opacity-80">
                                    ·{' '}
                                    {item.tier === 'must-have'
                                      ? copy.keywordsMissingMust
                                      : copy.keywordsMissingNice}
                                  </span>
                                </Chip>
                              ))}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-4 rounded-2xl border border-separator-border bg-background-secondary-default p-4">
                        <p className="text-body-2-regular text-text-secondary">
                          {copy.keywordsNoJd}
                        </p>
                        <Button
                          variant="secondary"
                          size="small"
                          onClick={() => setJdText(SAMPLE_PRESETS[0].document.targetJd)}
                          className="mt-3"
                        >
                          {copy.keywordsLoadSampleJd}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Top 5 Priority Fixes + Full Upgraded AtsXrayInspector */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Top 5 Priority Fixes */}
                <div className="rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card lg:col-span-5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-headline-semibold text-text-primary">{copy.top5Title}</h4>
                    <Chip color="orange" variant="caption" className="tabular-nums">
                      {topFiveChecklist.length}
                    </Chip>
                  </div>

                  {topFiveChecklist.length === 0 ? (
                    <p className="mt-4 rounded-2xl border border-separator-border bg-background-secondary-default p-4 text-body-2-regular text-text-secondary">
                      {copy.top5Empty}
                    </p>
                  ) : (
                    <ol className="mt-4 space-y-2.5">
                      {topFiveChecklist.map((item, idx) => (
                        <li
                          key={item.id}
                          className="rounded-2xl border border-separator-border bg-background-secondary-default/70 p-3.5"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-caption-1-semibold text-text-tertiary tabular-nums">
                              #{idx + 1}
                            </span>
                            <Chip
                              color={
                                item.severity === 'high'
                                  ? 'rose'
                                  : item.severity === 'medium'
                                    ? 'orange'
                                    : 'neutral'
                              }
                              variant="caption"
                            >
                              {copy.severityLabels[item.severity]}
                            </Chip>
                            <Chip color="soft" variant="caption">
                              {item.module}
                            </Chip>
                          </div>
                          <p className="mt-1.5 text-body-2-medium text-text-primary">
                            {item.message}
                          </p>
                          <p className="mt-1 text-caption-1-regular text-text-secondary">
                            {item.fixHint}
                          </p>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>

                {/* Live AtsXrayInspector reflecting selected flagship layout & raw extracted text comparison */}
                <div className="min-w-0 lg:col-span-7">
                  <AtsXrayInspector
                    document={effectiveDocument}
                    audit={effectiveAudit}
                    activeTemplateId={selectedFlagshipId}
                    rawExtractedText={preview.rawText}
                  />
                </div>
              </div>
            </div>

            {/* Bottom Conversion Banner */}
            <div className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-border-button-default bg-background-secondary-default p-6 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-2xl bg-status-blue-background text-status-blue-text">
                  <RiShieldCheckLine className="size-5" aria-hidden="true" />
                </span>
                <div>
                  <div className="text-headline-semibold text-text-primary">
                    {t('ats.importStudio')}
                  </div>
                  <p className="mt-0.5 text-body-2-regular text-text-secondary">
                    {copy.importPreservesHint(selectedFlagshipFull)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="medium" onClick={handleReset}>
                  {copy.resetButton}
                </Button>
                <Button
                  variant="secondary"
                  size="medium"
                  trailingIcon={RiArrowRightLine}
                  disabled={!effectiveDocument}
                  onClick={handleImportCurrent}
                >
                  {copy.importPrimaryCta(selectedFlagshipShort)}
                </Button>
              </div>
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
};
