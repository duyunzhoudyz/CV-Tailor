import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RiAlertLine,
  RiArrowLeftLine,
  RiArrowRightLine,
  RiBriefcase4Line,
  RiCheckboxCircleLine,
  RiCloseCircleLine,
  RiFileSearchLine,
  RiFileTextLine,
  RiFileUploadLine,
  RiLock2Line,
  RiMoonLine,
  RiRefreshLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiSunLine,
  RiTranslate2,
} from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { IconButton } from '@/components/base/buttons/icon-button';
import { Chip, type ChipColor } from '@/components/base/badges/chip';
import { FileUpload } from '@/components/base/file-upload/file-upload';
import { Meter, type MeterTone } from '@/components/base/meter/meter';
import { ProgressBar } from '@/components/base/progress/progress';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/base/segmented-control/segmented-control';
import { Tab, TabList, TabPanel, Tabs } from '@/components/base/tabs/tabs';
import { Textarea } from '@/components/base/textarea/textarea';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { BrandLogoMark, BrandWordmark } from '@/components/BrandMark';
import {
  parseResumeFile,
  parseResumeRawText,
  type ParsedResumeImportPreview,
} from '@/core/documentParser';
import { useI18n, type UiLocale } from '@/core/i18n';
import { createStableId, type ResumeDocument } from '@/core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT, SAMPLE_PRESETS } from '@/core/sampleResumes';
import { analyzeJdGapWithMaster, extractJobMetadataFromJd } from '@/methodology/jdGapAnalyzer';
import {
  auditResumeDocument,
  type DimensionScore,
  type ResumeAuditReport,
} from '@/methodology/resumeAuditEngine';
import {
  evaluateAtsStructuralReadability,
  type AtsCheckStatus,
} from '@/templates/AtsXrayInspector';

export interface StandaloneAtsPageProps {
  onBackLanding: () => void;
  onOpenStudio: () => void;
  onImportToStudio: (payload: { resume: ResumeDocument; jdText?: string }) => void;
  isDark?: boolean;
  onToggleDark?: () => void;
}

interface AtsCopy {
  backHome: string;
  openStudioDirect: string;
  toggleDarkLabel: string;
  toggleLightLabel: string;
  privacyBadges: readonly [string, string, string];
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
  importPrimaryCta: string;
  importPreservesHint: string;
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
  xrayTitle: string;
  xrayDesc: string;
  xrayModeStructured: string;
  xrayModeRaw: string;
  xrayStructuralChecks: string;
  xrayNoRawText: string;
  severityLabels: Record<'high' | 'medium' | 'low', string>;
  sectionLabels: {
    contact: string;
    summary: string;
    experience: string;
    projects: string;
    skills: string;
    education: string;
  };
  missingField: string;
  sourceLabel: string;
}

const ATS_COPY: Record<UiLocale, AtsCopy> = {
  'zh-CN': {
    backHome: '返回首页',
    openStudioDirect: '进入完整工作台',
    toggleDarkLabel: '切换至暗色外观',
    toggleLightLabel: '切换至亮色外观',
    privacyBadges: ['零登录立即可测', '无需任何 API Key', '100% 本地浏览器解析'],
    loadSampleButton: '一键加载示例简历 + JD 体验',
    resetButton: '重新检测另一份',
    resumeCardTitle: '1. 输入你的简历',
    resumeCardDesc: '支持 PDF、Word (.docx)、JSON 或直接粘贴纯文本，文件绝不上传服务器。',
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
      '点击下方「一键带入工作台」后，可使用你自带的多模态视觉模型直读扫描件并重建标准矢量 PDF。',
    ],
    cmapSwitchToPaste: '切换到粘贴文本重测',
    warningsTitle: '解析器提示与结构预警',
    gradeLabel: '综合评级',
    structuralScoreLabel: 'ATS 结构可读性',
    coverageLabel: '字段映射率',
    engineLabel: '解析引擎',
    importPrimaryCta: '一键带入工作台深度精修',
    importPreservesHint: '完整保留当前解析简历与目标 JD，进入工作台直接改写并导出矢量 PDF / Word',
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
    xrayTitle: 'ATS 机器纯文本解析顺序透视',
    xrayDesc: '模拟北森、Moka、Greenhouse 按阅读流抽取的结果，帮你在投递前一眼发现双栏错行或漏检字段。',
    xrayModeStructured: '结构化阅读流',
    xrayModeRaw: '原始提取纯文本',
    xrayStructuralChecks: '5 项 ATS 结构自检',
    xrayNoRawText: '当前简历来自结构化预设，可切换「结构化阅读流」查看机器读取顺序。',
    severityLabels: { high: '高优先', medium: '建议修', low: '可优化' },
    sectionLabels: {
      contact: '候选人基础字段',
      summary: '个人总结',
      experience: '工作与实习经历',
      projects: '核心项目',
      skills: '专业技能',
      education: '教育背景',
    },
    missingField: '缺失（高风险）',
    sourceLabel: '来源文件',
  },
  'en-US': {
    backHome: 'Back to home',
    openStudioDirect: 'Open full studio',
    toggleDarkLabel: 'Switch to dark mode',
    toggleLightLabel: 'Switch to light mode',
    privacyBadges: ['No sign-in needed', 'No API key required', '100% in-browser parsing'],
    loadSampleButton: 'Load sample résumé + JD',
    resetButton: 'Check another résumé',
    resumeCardTitle: '1. Provide your résumé',
    resumeCardDesc: 'Drop a PDF, Word (.docx), or JSON file, or paste plain text. Nothing leaves your browser.',
    tabUpload: 'Upload file (PDF / DOCX / JSON)',
    tabUploadShort: 'Upload file',
    tabPaste: 'Paste résumé text',
    tabPasteShort: 'Paste text',
    uploadPromptPrefix: 'Drag a PDF, DOCX, or JSON here, or',
    uploadSelectAction: 'choose a file',
    uploadSupportedPrefix: 'Supported formats: ',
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
    importPrimaryCta: 'Import into Studio to refine',
    importPreservesHint: 'Carries over your parsed résumé and target JD directly into the A4 studio',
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
    xrayTitle: 'ATS machine reading-order preview',
    xrayDesc: 'Inspect the linearized stream seen by Greenhouse, Lever, Moka, and Beisen to spot column scrambling or missing contact fields.',
    xrayModeStructured: 'Structured stream',
    xrayModeRaw: 'Raw extracted text',
    xrayStructuralChecks: 'Five ATS structural checks',
    xrayNoRawText: 'Loaded from a structured sample; inspect the linearized order in Structured stream.',
    severityLabels: { high: 'High', medium: 'Medium', low: 'Low' },
    sectionLabels: {
      contact: 'Candidate contact fields',
      summary: 'Summary',
      experience: 'Experience',
      projects: 'Projects',
      skills: 'Skills',
      education: 'Education',
    },
    missingField: 'Missing (high risk)',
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

const STATUS_CHIP_COLOR: Record<AtsCheckStatus, ChipColor> = {
  pass: 'lime',
  warn: 'yellow',
  fail: 'rose',
};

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

export const StandaloneAtsPage: React.FC<StandaloneAtsPageProps> = ({
  onBackLanding,
  onOpenStudio,
  onImportToStudio,
  isDark = false,
  onToggleDark,
}) => {
  const { locale, toggleLocale, t } = useI18n();
  const copy = ATS_COPY[locale];

  const [inputTab, setInputTab] = useState<'upload' | 'paste'>('upload');
  const [pastedText, setPastedText] = useState('');
  const [jdText, setJdText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<ParsedResumeImportPreview | null>(null);
  const [xrayMode, setXrayMode] = useState<'structured' | 'raw'>('structured');

  const parseRequestSeqRef = useRef(0);
  const streamScrollFade = useScrollFade();

  useEffect(() => {
    return () => {
      parseRequestSeqRef.current += 1;
    };
  }, []);

  const inferredJdMeta = useMemo(() => extractJobMetadataFromJd(jdText), [jdText]);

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

  const effectiveAudit = useMemo<ResumeAuditReport | null>(() => {
    if (!effectiveDocument) return null;
    return auditResumeDocument(effectiveDocument);
  }, [effectiveDocument]);

  const effectiveJdGap = useMemo(() => {
    if (!effectiveDocument) return null;
    return analyzeJdGapWithMaster({
      currentDoc: effectiveDocument,
      targetJd: jdText.trim(),
    });
  }, [effectiveDocument, jdText]);

  const structuralReport = useMemo(() => {
    if (!effectiveDocument || !effectiveAudit) return null;
    return evaluateAtsStructuralReadability(effectiveDocument, effectiveAudit);
  }, [effectiveDocument, effectiveAudit]);

  const hasCmapCircuitBreak = useMemo(
    () => (preview ? detectCmapCircuitBreak(preview.warnings) : false),
    [preview],
  );

  const topFiveChecklist = useMemo(() => {
    if (!effectiveAudit) return [];
    return [...effectiveAudit.actionableChecklist]
      .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])
      .slice(0, 5);
  }, [effectiveAudit]);

  const handleFileUpload = async (file: File) => {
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
      setPreview(result);
      streamScrollFade.reset();
    } catch (error) {
      if (parseRequestSeqRef.current !== seq) return;
      setErrorMsg(error instanceof Error ? error.message : t('ats.parseError'));
    } finally {
      if (parseRequestSeqRef.current === seq) {
        setParsing(false);
      }
    }
  };

  const handleAnalyzePastedText = async () => {
    if (pastedText.trim().length < 20) {
      setErrorMsg(t('ats.empty'));
      return;
    }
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
      streamScrollFade.reset();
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
    streamScrollFade.reset();
  };

  const handleReset = () => {
    parseRequestSeqRef.current += 1;
    setParsing(false);
    setPreview(null);
    setErrorMsg(null);
    streamScrollFade.reset();
  };

  const handleImportCurrent = () => {
    if (!effectiveDocument) return;
    onImportToStudio({
      resume: structuredClone(effectiveDocument),
      jdText: jdText.trim() || undefined,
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
              onClick={onBackLanding}
              className="inline-flex shrink-0 cursor-pointer items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-2"
              aria-label={copy.backHome}
            >
              <BrandLogoMark className="size-7 shrink-0 sm:hidden" />
              <BrandWordmark
                showChineseBadge={locale === 'zh-CN'}
                size="sm"
                className="hidden sm:inline-flex"
              />
            </button>
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiArrowLeftLine}
              onClick={onBackLanding}
              className="hidden sm:inline-flex"
            >
              {copy.backHome}
            </Button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <IconButton
              size="small"
              icon={RiTranslate2}
              onClick={toggleLocale}
              aria-label={t('common.switchLanguage')}
              className="sm:hidden"
            />
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiTranslate2}
              onClick={toggleLocale}
              aria-label={t('common.switchLanguage')}
              className="hidden sm:inline-flex"
            >
              {locale === 'zh-CN' ? 'EN' : '中文'}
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
              variant="primary"
              size="small"
              trailingIcon={RiArrowRightLine}
              onClick={onOpenStudio}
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

        {/* Dual-Column Input Area */}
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
              {preview ? (
                <Chip color="blue" variant="caption" className="shrink-0">
                  {preview.sourceFileName}
                </Chip>
              ) : null}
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
                    placeholder={`${t('ats.pastePlaceholder')}…`}
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      variant="primary"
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
                  label={t('ats.jd')}
                  rows={8}
                  value={jdText}
                  onChange={setJdText}
                  placeholder={`${t('ats.jdPlaceholder')}…`}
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

        {/* Deterministic Diagnostic Report */}
        {preview && effectiveDocument && effectiveAudit && structuralReport ? (
          <section aria-label={t('ats.result.title')} className="mt-8 space-y-6">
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
                    onClick={() => setInputTab('paste')}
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

            {/* Overall Score Banner + High-Conversion Studio Import CTA */}
            <div className="flex flex-col justify-between gap-5 rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-card lg:flex-row lg:items-center">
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
                  {copy.importPrimaryCta}
                </Button>
                <span className="text-caption-1-regular text-text-secondary">
                  {copy.importPreservesHint}
                </span>
              </div>
            </div>

            {/* 6-Dimension Breakdown + JD Keyword Recall Grid */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* 6 Dimensions */}
              <div className="rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card lg:col-span-7">
                <h3 className="text-headline-semibold text-text-primary">
                  {copy.dimensionsTitle}
                </h3>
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
                    <h3 className="text-headline-semibold text-text-primary">
                      {copy.keywordsTitle}
                    </h3>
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
                      <p className="text-body-2-regular text-text-secondary">{copy.keywordsNoJd}</p>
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

            {/* Top 5 Priority Fixes + ATS Reading Order X-Ray */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Top 5 Priority Fixes */}
              <div className="rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card lg:col-span-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-headline-semibold text-text-primary">{copy.top5Title}</h3>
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

              {/* ATS Machine Reading-Order Plain Text Stream */}
              <div className="flex flex-col rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card lg:col-span-7">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-headline-semibold text-text-primary">{copy.xrayTitle}</h3>
                    <p className="mt-0.5 text-caption-1-regular text-text-secondary">
                      {copy.xrayDesc}
                    </p>
                  </div>
                  <SegmentedControl
                    aria-label={copy.xrayTitle}
                    selectedKeys={new Set([xrayMode])}
                    onSelectionChange={(keys) => {
                      const next = Array.from(keys)[0];
                      if (next === 'structured' || next === 'raw') {
                        setXrayMode(next);
                        streamScrollFade.reset();
                      }
                    }}
                  >
                    <SegmentedControlItem id="structured">
                      {copy.xrayModeStructured}
                    </SegmentedControlItem>
                    <SegmentedControlItem id="raw">{copy.xrayModeRaw}</SegmentedControlItem>
                  </SegmentedControl>
                </div>

                {/* 5 Structural Check Badges */}
                <div className="mt-3 flex flex-wrap gap-1.5 border-b border-separator-border pb-3">
                  {structuralReport.checks.map((check) => (
                    <Chip
                      key={check.id}
                      color={STATUS_CHIP_COLOR[check.status]}
                      variant="caption"
                      className="gap-1"
                    >
                      {check.status === 'pass' ? (
                        <RiCheckboxCircleLine className="size-3" aria-hidden="true" />
                      ) : check.status === 'warn' ? (
                        <RiAlertLine className="size-3" aria-hidden="true" />
                      ) : (
                        <RiCloseCircleLine className="size-3" aria-hidden="true" />
                      )}
                      {check.label}: {check.badge}
                    </Chip>
                  ))}
                </div>

                {/* Scrollable Machine Reading Stream with BoardUI ScrollFade */}
                <div className="relative mt-3 min-h-0 flex-1">
                  <div
                    onScroll={streamScrollFade.onScroll}
                    className="max-h-[360px] overflow-y-auto pe-1"
                  >
                    {xrayMode === 'raw' ? (
                      <pre className="rounded-2xl border border-separator-border bg-background-secondary-default p-4 font-mono text-caption-1-regular whitespace-pre-wrap text-text-primary">
                        {preview.rawText.trim() || copy.xrayNoRawText}
                      </pre>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                          <div className="text-caption-1-semibold text-text-tertiary">
                            {copy.sectionLabels.contact}
                          </div>
                          <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div>
                              <span className="text-body-2-semibold text-text-primary">
                                {effectiveDocument.basics.fullName || (
                                  <span className="text-text-error-primary">
                                    {copy.missingField}
                                  </span>
                                )}
                              </span>
                              {effectiveDocument.basics.headline ? (
                                <span className="ms-2 text-caption-1-regular text-text-secondary">
                                  {effectiveDocument.basics.headline}
                                </span>
                              ) : null}
                            </div>
                            <div dir="ltr" className="font-mono text-caption-1-regular text-text-secondary">
                              {[effectiveDocument.basics.email, effectiveDocument.basics.phone]
                                .filter(Boolean)
                                .join(' · ') || (
                                <span className="text-text-error-primary">{copy.missingField}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        {effectiveDocument.basics.summary ? (
                          <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                            <div className="text-caption-1-semibold text-text-tertiary">
                              {copy.sectionLabels.summary}
                            </div>
                            <p className="mt-1 text-caption-1-regular text-text-primary">
                              {effectiveDocument.basics.summary}
                            </p>
                          </div>
                        ) : null}

                        {effectiveDocument.experience.map((exp, index) => (
                          <div
                            key={exp.id}
                            className="rounded-2xl border border-separator-border bg-background-secondary-default p-3.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-body-2-semibold text-text-primary">
                                #{index + 1} {exp.company} · {exp.role}
                              </span>
                              <span
                                dir="ltr"
                                className="font-mono text-caption-1-medium text-text-tertiary tabular-nums"
                              >
                                {exp.startDate} – {exp.endDate}
                              </span>
                            </div>
                            <ol className="mt-1.5 list-decimal space-y-1 ps-5 text-caption-1-regular text-text-secondary">
                              {exp.bullets.map((bullet) => (
                                <li key={bullet.id}>{bullet.text}</li>
                              ))}
                            </ol>
                          </div>
                        ))}

                        {effectiveDocument.projects.map((proj, index) => (
                          <div
                            key={proj.id}
                            className="rounded-2xl border border-separator-border bg-background-secondary-default p-3.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-body-2-semibold text-text-primary">
                                {copy.sectionLabels.projects} #{index + 1} · {proj.name}
                              </span>
                              <span
                                dir="ltr"
                                className="font-mono text-caption-1-medium text-text-tertiary tabular-nums"
                              >
                                {proj.startDate} – {proj.endDate}
                              </span>
                            </div>
                            <ol className="mt-1.5 list-decimal space-y-1 ps-5 text-caption-1-regular text-text-secondary">
                              {proj.bullets.map((bullet) => (
                                <li key={bullet.id}>{bullet.text}</li>
                              ))}
                            </ol>
                          </div>
                        ))}

                        {effectiveDocument.skills.length > 0 ? (
                          <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                            <div className="text-caption-1-semibold text-text-tertiary">
                              {copy.sectionLabels.skills}
                            </div>
                            <div className="mt-1 space-y-1 text-caption-1-regular text-text-secondary">
                              {effectiveDocument.skills.map((group) => (
                                <div key={group.id}>
                                  <span className="text-caption-1-semibold text-text-primary">
                                    {group.category}:{' '}
                                  </span>
                                  {group.items.join(', ')}
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : null}

                        {effectiveDocument.education.length > 0 ? (
                          <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                            <div className="text-caption-1-semibold text-text-tertiary">
                              {copy.sectionLabels.education}
                            </div>
                            <div className="mt-1 space-y-1 text-caption-1-regular text-text-secondary">
                              {effectiveDocument.education.map((edu) => (
                                <div key={edu.id} className="flex flex-wrap justify-between gap-2">
                                  <span className="text-text-primary">
                                    {edu.school} · {edu.degree} · {edu.major}
                                  </span>
                                  <span dir="ltr" className="font-mono text-text-tertiary tabular-nums">
                                    {edu.startDate} – {edu.endDate}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                  <ScrollFade
                    progress={streamScrollFade.progress}
                    surfaceClassName="from-background-primary-default"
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
                    {copy.importPreservesHint}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="medium" onClick={handleReset}>
                  {copy.resetButton}
                </Button>
                <Button
                  variant="primary"
                  size="medium"
                  trailingIcon={RiArrowRightLine}
                  disabled={!effectiveDocument}
                  onClick={handleImportCurrent}
                >
                  {copy.importPrimaryCta}
                </Button>
              </div>
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
};
