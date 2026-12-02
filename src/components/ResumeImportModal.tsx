import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  RiAlertLine,
  RiBriefcase4Line,
  RiCheckboxCircleLine,
  RiCloseLine,
  RiEyeLine,
  RiFileTextLine,
  RiFocus3Line,
  RiRefreshLine,
  RiSparkling2Line,
  RiUploadCloud2Line,
} from '@remixicon/react';
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/base/modal/modal';
import { Tabs, Tab, TabList, TabPanel } from '@/components/base/tabs/tabs';
import { Accordion, AccordionItem } from '@/components/base/accordion/accordion';
import { FileUpload, formatFileSize } from '@/components/base/file-upload/file-upload';
import { Textarea } from '@/components/base/textarea/textarea';
import { Switch } from '@/components/base/switch/switch';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { ProgressBar } from '@/components/base/progress/progress';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { isByokConfigUsable, type ByokConfig } from '@/byok/byokClient';
import { translateUi, useOptionalI18n, type UiLocale } from '@/core/i18n';
import type { ResumeDocument } from '@/core/resumeSchema';
import {
  parseResumeFile,
  parseResumeRawText,
  ResumeImportError,
  type ParsedResumeImportPreview,
} from '@/core/documentParser';
import { extractJobMetadataFromJd } from '@/methodology/jdGapAnalyzer';
import { findTopInstantCoachingCandidate } from '@/methodology/resumeOptimizer';

export type ResumeImportTab = 'upload' | 'paste';

interface ResumeImportModalProps {
  isOpen: boolean;
  fallbackDoc: ResumeDocument;
  masterDoc?: ResumeDocument | null;
  initialTargetJd?: string;
  byokConfig: ByokConfig;
  activeTab?: ResumeImportTab;
  onActiveTabChange?: (tab: ResumeImportTab) => void;
  byokReturnFocusTick?: number;
  onConfirmImport: (preview: ParsedResumeImportPreview) => void;
  onOpenByokModal?: () => void;
  onClose: () => void;
}

const SAMPLE_OLD_RESUME_TEXT = `张明轩
高级后端工程师 | 北京 · 朝阳区
138-1234-5678 | mingxuan.zhang@example.com | github.com/zhangmingxuan
政治面貌：中共党员 | 身高 178cm

个人总结
5年后端开发经验，性格开朗，吃苦耐劳，学习能力强，负责过多个公司核心系统开发。

工作经历
2022.05 - 2025.10 | 星云互动科技有限公司 | 后端开发工程师
- 负责公司核心订单和支付系统的日常开发和维护，配合前端和产品按时完成需求上线。
- 参与微服务拆分改造，写了不少接口文档和单元测试，提升了系统稳定性。

2020.07 - 2021.11 | 启航数据技术有限公司 | Java 开发工程师
- 协助团队完成数据看板接口查询优化，查询速度变快了很多。

教育背景
2016.09 - 2020.06 | 武汉理工大学 | 本科 | 软件工程`;

function getHumanParserEngineLabel(
  engine: ParsedResumeImportPreview['parserEngine'],
  locale: UiLocale,
): string {
  const isEn = locale === 'en-US';
  switch (engine) {
    case 'rule':
      return isEn ? 'Fast local rule parser' : '本地规则高速解析';
    case 'byok-text':
      return isEn ? 'AI structured parser' : 'AI 结构化精解析';
    case 'byok-vision':
      return isEn ? 'AI multimodal vision parser' : 'AI 多模态视觉直读';
    case 'json':
      return isEn ? 'JSON structured import' : 'JSON 标准结构导入';
  }
}

function isGarbledOrLowCoveragePreview(preview: ParsedResumeImportPreview): boolean {
  if (preview.sourceFormat === 'json') return false;
  if (preview.mappedCoverageRate < 45) return true;
  return preview.warnings.some((w) =>
    /乱码|字体映射|CMap|熔断|扫描件|截图|可提取文字极少|garbled|scanned|encoding/i.test(w),
  );
}

const IMPORT_LIMIT_MESSAGES = {
  PDF_PAGE_PIXELS: ['PDF 页面尺寸过大。请缩小页面后重新上传，或粘贴简历原文。', 'A PDF page is too large to render. Resize the page or paste the résumé text instead.'],
  PDF_TOTAL_PIXELS: ['PDF 扫描页的总像素超出上限。请拆分文件，或粘贴简历原文。', 'The scanned PDF exceeds the total pixel limit. Split the file or paste the résumé text instead.'],
  PDF_TEXT_ITEMS: ['PDF 单页的文本项过多。请重新导出文件，或粘贴简历原文。', 'A PDF page contains too many text items. Re-export the file or paste the résumé text instead.'],
  TEXT_TOO_LONG: ['简历文本过长。请删除无关内容，或分段导入。', 'The résumé text is too long. Remove unrelated content or import it in smaller sections.'],
  TEXT_TOO_SHORT: ['粘贴内容太短。请粘贴至少 20 字的完整简历正文。', 'The pasted résumé is too short. Paste at least 20 characters.'],
} satisfies Record<ResumeImportError['code'], [string, string]>;

export const ResumeImportModal: React.FC<ResumeImportModalProps> = ({
  isOpen,
  fallbackDoc,
  masterDoc,
  initialTargetJd = '',
  byokConfig,
  activeTab,
  onActiveTabChange,
  byokReturnFocusTick = 0,
  onConfirmImport,
  onOpenByokModal,
  onClose,
}) => {
  const i18n = useOptionalI18n();
  const uiLocale: UiLocale = i18n?.locale ?? 'zh-CN';
  const isEn = uiLocale === 'en-US';
  const t = useCallback(
    (key: string, params?: Readonly<Record<string, string | number>>) =>
      i18n ? i18n.t(key, params) : translateUi('zh-CN', key, params),
    [i18n],
  );

  const hasKey = isByokConfigUsable(byokConfig);
  const [internalTab, setInternalTab] = useState<ResumeImportTab>('upload');
  const [useAiRefinement, setUseAiRefinement] = useState(() => hasKey);
  const [cachedFile, setCachedFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [targetJdText, setTargetJdText] = useState(initialTargetJd);
  const [jdExpandedKeys, setJdExpandedKeys] = useState<Set<string>>(
    () => new Set(initialTargetJd.trim() ? ['target-jd'] : []),
  );
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<{ message: string; detail: string } | null>(null);
  const [preview, setPreview] = useState<ParsedResumeImportPreview | null>(null);

  const byokConfigButtonRef = useRef<HTMLButtonElement | null>(null);
  const aiSwitchWrapRef = useRef<HTMLDivElement | null>(null);
  const handledByokReturnTickRef = useRef(byokReturnFocusTick);
  const parseControllerRef = useRef<AbortController | null>(null);
  const parseSeqRef = useRef(0);
  const cancelParse = useCallback(() => {
    parseSeqRef.current++;
    parseControllerRef.current?.abort();
    parseControllerRef.current = null;
  }, []);

  const selectedTab: ResumeImportTab = activeTab ?? internalTab;
  useLayoutEffect(() => {
    setParsing(false);
    setParseError(null);
    setPreview(null);
    return cancelParse;
  }, [isOpen, selectedTab, cancelParse]);

  const handleSelectTab = (nextTab: ResumeImportTab) => {
    if (nextTab === selectedTab) return;
    cancelParse();
    setInternalTab(nextTab);
    onActiveTabChange?.(nextTab);
  };

  const generalScrollFade = useScrollFade();
  const jdGapScrollFade = useScrollFade();
  const rawScrollFade = useScrollFade();

  const inferredJdMeta = useMemo(() => extractJobMetadataFromJd(targetJdText), [targetJdText]);

  useEffect(() => {
    if (isOpen) {
      setUseAiRefinement(hasKey);
      if (initialTargetJd) {
        setTargetJdText(initialTargetJd);
        setJdExpandedKeys(new Set(['target-jd']));
      }
    }
  }, [isOpen, hasKey, initialTargetJd]);

  // Restore focus to the BYOK trigger button (or adjacent enabled AI switch if a key was just saved) when returning from BYOK settings
  useEffect(() => {
    if (!isOpen || byokReturnFocusTick === handledByokReturnTickRef.current) {
      return;
    }
    handledByokReturnTickRef.current = byokReturnFocusTick;
    let cancelled = false;
    const focusRestoredControl = () => {
      if (cancelled) return;
      if (byokConfigButtonRef.current && byokConfigButtonRef.current.isConnected) {
        byokConfigButtonRef.current.focus();
        return;
      }
      const fallbackControl = aiSwitchWrapRef.current?.querySelector<HTMLElement>(
        'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (fallbackControl && fallbackControl.isConnected) {
        fallbackControl.focus();
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      const rafId = requestAnimationFrame(focusRestoredControl);
      return () => {
        cancelled = true;
        cancelAnimationFrame(rafId);
      };
    }
    const timerId = setTimeout(focusRestoredControl, 0);
    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [isOpen, byokReturnFocusTick]);

  const resetPreviewOnly = () => {
    cancelParse();
    setParseError(null);
    setPreview(null);
    setParsing(false);
    generalScrollFade.reset();
    jdGapScrollFade.reset();
    rawScrollFade.reset();
  };

  const resetFullModalState = () => {
    resetPreviewOnly();
    setCachedFile(null);
  };

  const handleBackToAddJd = () => {
    // Preserve cachedFile and pastedText so user never needs to re-upload after pasting a JD
    resetPreviewOnly();
    setJdExpandedKeys(new Set(['target-jd']));
  };

  const handleSwitchToPasteFallback = () => {
    resetPreviewOnly();
    handleSelectTab('paste');
  };

  const runParse = async (
    source: 'file' | 'text',
    parse: (signal: AbortSignal) => Promise<ParsedResumeImportPreview>,
  ) => {
    cancelParse();
    const sequence = parseSeqRef.current;
    const controller = new AbortController();
    parseControllerRef.current = controller;
    setParsing(true);
    setParseError(null);
    setPreview(null);
    try {
      const result = await parse(controller.signal);
      if (sequence === parseSeqRef.current) setPreview(result);
    } catch (error) {
      if (sequence !== parseSeqRef.current || controller.signal.aborted) return;
      setParseError({
        message: error instanceof ResumeImportError
          ? IMPORT_LIMIT_MESSAGES[error.code][isEn ? 1 : 0]
          : t(source === 'file' ? 'import.modal.parseFileError' : 'import.modal.parseTextError'),
        detail: error instanceof Error ? error.message : String(error),
      });
    } finally {
      if (sequence === parseSeqRef.current) {
        parseControllerRef.current = null;
        setParsing(false);
      }
    }
  };

  const parseOptions = {
    masterDoc, byokConfig,
    useAiRefinement: useAiRefinement && hasKey,
    targetJd: targetJdText.trim() || undefined,
    targetRole: inferredJdMeta.role || undefined,
  };

  const handleFileReady = (file: File) => {
    setCachedFile(file);
    return runParse('file', (signal) => parseResumeFile({ ...parseOptions, file, fallbackBase: fallbackDoc, signal }));
  };

  const handleParsePasted = () => runParse('text', (signal) => parseResumeRawText({
    ...parseOptions, rawText: pastedText, label: 'pasted-old-resume.txt', signal,
  }));

  const generalIssues = useMemo(() => {
    if (!preview) return [];
    const nonJd = preview.initialAudit.actionableChecklist.filter(
      (issue) => !issue.id.startsWith('jd-') && !issue.module.includes('JD'),
    );
    return nonJd.length > 0 ? nonJd : preview.initialAudit.actionableChecklist;
  }, [preview]);

  const instantCoachingCandidate = useMemo(() => {
    if (!preview) return null;
    return findTopInstantCoachingCandidate(preview.document, preview.initialAudit);
  }, [preview]);

  const showGarbledRecoveryCard = useMemo(
    () => (preview ? isGarbledOrLowCoveragePreview(preview) : false),
    [preview],
  );

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          resetFullModalState();
          onClose();
        }
      }}
      size="xl"
    >
      <ModalHeader
        icon={RiUploadCloud2Line}
        title={t('import.modal.title')}
        description={t('import.modal.description')}
        closeLabel={t('import.modal.closeLabel')}
      />

      <ModalBody className="space-y-4">
        <div
          ref={aiSwitchWrapRef}
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-separator-border bg-background-secondary-default px-3.5 py-2.5"
        >
          <Switch
            size="sm"
            isSelected={useAiRefinement && hasKey}
            isDisabled={!hasKey}
            onChange={setUseAiRefinement}
          >
            <span className="text-body-2-medium text-text-primary">
              {t('import.modal.aiRefineLabel')}
            </span>
          </Switch>
          <div className="flex items-center gap-1.5">
            <Chip color={hasKey ? 'lime' : 'neutral'} variant="caption">
              {hasKey ? byokConfig.model : t('import.modal.offlineEngine')}
            </Chip>
            {!hasKey && onOpenByokModal ? (
              <Button
                ref={byokConfigButtonRef}
                variant="secondary"
                size="xs"
                onClick={onOpenByokModal}
              >
                {t('import.modal.configureModel')}
              </Button>
            ) : null}
          </div>
        </div>

        {!preview ? (
          <div className="space-y-4">
            <Tabs
              selectedKey={selectedTab}
              onSelectionChange={(key) => handleSelectTab(String(key) as ResumeImportTab)}
            >
              <TabList aria-label={t('import.modal.methodAria')} className="grid grid-cols-2 gap-1">
                <Tab
                  id="upload"
                  icon={RiUploadCloud2Line}
                  aria-label={t('import.modal.tabUploadAria')}
                  className="min-w-0 justify-center px-2 text-center whitespace-normal"
                >
                  {t('import.modal.tabUpload')}
                </Tab>
                <Tab
                  id="paste"
                  icon={RiFileTextLine}
                  className="min-w-0 justify-center px-2 text-center whitespace-normal"
                >
                  {t('import.modal.tabPaste')}
                </Tab>
              </TabList>

              <TabPanel id="upload" className="space-y-3 pt-1">
                {/* Cached File Bar: re-parse instantly after supplementing JD without re-uploading */}
                {cachedFile ? (
                  <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-accent-500/40 bg-background-secondary-default px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <RiFileTextLine className="size-4 shrink-0 text-accent-600" aria-hidden />
                      <div className="min-w-0">
                        <div className="truncate text-body-2-medium text-text-primary">
                          {cachedFile.name}
                        </div>
                        <div className="text-caption-2-regular text-text-secondary">
                          {isEn
                            ? `Cached file (${formatFileSize(cachedFile.size)}) · ready to re-parse with your JD`
                            : `已保留文件（${formatFileSize(cachedFile.size)}）· 补完目标 JD 后可直接重新解析，无需重传`}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <Button
                        variant="primary"
                        size="xs"
                        leadingIcon={RiRefreshLine}
                        onClick={() => void handleFileReady(cachedFile)}
                      >
                        {isEn ? 'Re-parse selected file' : '直接重新解析已选文件'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={parsing}
                        leadingIcon={RiCloseLine}
                        onClick={() => setCachedFile(null)}
                      >
                        {isEn ? 'Clear' : '移除'}
                      </Button>
                    </div>
                  </div>
                ) : null}

                <FileUpload
                  immediate
                  isBusy={parsing}
                  allowedExtensions={['pdf', 'docx', 'doc', 'json', 'md', 'txt']}
                  maxBytes={10 * 1024 * 1024}
                  onUploadComplete={handleFileReady}
                />
              </TabPanel>

              <TabPanel id="paste" className="space-y-3 pt-1">
                <Textarea
                  label={t('import.modal.pasteLabel')}
                  rows={7}
                  value={pastedText}
                  onChange={setPastedText}
                  placeholder={t('import.modal.pastePlaceholder')}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="secondary"
                    size="small"
                    onClick={() => setPastedText(SAMPLE_OLD_RESUME_TEXT)}
                  >
                    {t('import.modal.fillSample')}
                  </Button>
                  <Button
                    variant="primary"
                    size="small"
                    leadingIcon={RiSparkling2Line}
                    disabled={pastedText.length < 20}
                    onClick={handleParsePasted}
                  >
                    {t('import.modal.parseAndDiagnose')}
                  </Button>
                </div>
              </TabPanel>
            </Tabs>

            {/* Collapsible Target JD Input (0-LLM metadata detection) */}
            <Accordion
              variant="separated"
              expandedKeys={jdExpandedKeys}
              onExpandedChange={(keys) =>
                setJdExpandedKeys(new Set(Array.from(keys, (k) => String(k))))
              }
            >
              <AccordionItem
                id="target-jd"
                icon={RiBriefcase4Line}
                title={t('import.modal.jdAccordionTitle')}
                description={t('import.modal.jdAccordionDesc')}
              >
                <div className="space-y-2.5 pt-1">
                  <Textarea
                    label={t('import.modal.jdTextareaLabel')}
                    rows={4}
                    value={targetJdText}
                    onChange={setTargetJdText}
                    placeholder={t('import.modal.jdTextareaPlaceholder')}
                  />
                  {inferredJdMeta.role || inferredJdMeta.company || inferredJdMeta.jobId ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-caption-1-medium text-text-tertiary">
                        {t('import.modal.jdInferredPrefix')}
                      </span>
                      {inferredJdMeta.role ? (
                        <Chip color="blue" variant="caption">
                          {t('import.modal.jdRoleChip', { value: inferredJdMeta.role })}
                        </Chip>
                      ) : null}
                      {inferredJdMeta.company ? (
                        <Chip color="purple" variant="caption">
                          {t('import.modal.jdCompanyChip', { value: inferredJdMeta.company })}
                        </Chip>
                      ) : null}
                      {inferredJdMeta.jobId ? (
                        <Chip color="neutral" variant="caption">
                          {t('import.modal.jdIdChip', { value: inferredJdMeta.jobId })}
                        </Chip>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </AccordionItem>
            </Accordion>
          </div>
        ) : null}

        {parsing ? (
          <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-4">
            <ProgressBar label={t('import.modal.parsingProgress')} isIndeterminate />
          </div>
        ) : null}

        {parseError ? (
          <div className="space-y-2 rounded-2xl border border-border-error-default bg-background-secondary-default p-3.5">
            <div role="alert" className="flex items-start gap-2 text-body-2-medium text-text-error-primary">
              <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{parseError.message}</span>
            </div>
            <Accordion variant="separated">
              <AccordionItem id="parse-error-details" title={isEn ? 'Technical details' : '技术详情'}>
                <p className="whitespace-pre-wrap break-words text-body-2-regular text-text-secondary">{parseError.detail}</p>
              </AccordionItem>
            </Accordion>
          </div>
        ) : null}

        {preview ? (
          <div className="space-y-3">
            {/* Initial Diagnosis Summary Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
              <div className="flex items-center gap-3">
                <div className="flex size-12 items-center justify-center rounded-2xl bg-status-orange-background font-mono text-title-3-semibold text-status-orange-text tabular-nums">
                  {preview.initialAudit.overallScore}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-headline-medium text-text-primary">
                      {t('import.modal.resultTitle', { grade: preview.initialAudit.grade })}
                    </span>
                    <Chip color="blue" variant="caption">
                      {getHumanParserEngineLabel(preview.parserEngine, uiLocale)}
                    </Chip>
                    <Chip
                      color={preview.mappedCoverageRate >= 70 ? 'lime' : 'orange'}
                      variant="caption"
                    >
                      {t('import.modal.coverageChip', { rate: preview.mappedCoverageRate })}
                    </Chip>
                  </div>
                  <p className="mt-0.5 text-caption-1-regular text-text-secondary">
                    {isEn
                      ? `${preview.initialAudit.appliedStrategySummary} · ${preview.initialAudit.actionableChecklist.length} items to review`
                      : `自动推断画像：${preview.initialAudit.appliedStrategySummary} · 发现 ${preview.initialAudit.actionableChecklist.length} 项待优化问题`}
                  </p>
                </div>
              </div>
              <Button variant="secondary" size="small" onClick={resetFullModalState}>
                {t('import.modal.reselectFile')}
              </Button>
            </div>

            {/* Interactive Circuit-Breaker Recovery Card for CMap Garbled / Low Coverage PDFs */}
            {showGarbledRecoveryCard ? (
              <div
                role="alert"
                className="space-y-3 rounded-2xl border border-status-rose-text/40 bg-status-rose-background/45 p-4"
              >
                <div className="flex items-start gap-2.5">
                  <RiAlertLine
                    className="mt-0.5 size-5 shrink-0 text-status-rose-text"
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <h3 className="text-body-semibold text-status-rose-text">
                      {isEn
                        ? 'PDF font encoding anomaly or low text coverage detected'
                        : '检测到 PDF 文本层乱码或有效文本覆盖偏低，已触发解析保护'}
                    </h3>
                    <p className="text-caption-1-regular text-text-secondary">
                      {isEn
                        ? 'This PDF may use custom font mapping (CMap) or scanned pages. To avoid importing broken text, switch to plain-text paste or enable a Vision AI model.'
                        : '该文件可能是扫描件、截图拼接或缺失 CMap 字体映射。为避免导入残缺乱码，建议改用纯文本粘贴，或配置多模态视觉模型直读原页。'}
                    </p>
                    {preview.warnings.length > 0 ? (
                      <ul className="space-y-0.5 pt-1 text-caption-1-medium text-status-rose-text">
                        {preview.warnings.map((w, idx) => (
                          <li key={idx}>· {w}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 ps-7">
                  <Button
                    variant="primary"
                    size="small"
                    leadingIcon={RiFileTextLine}
                    onClick={handleSwitchToPasteFallback}
                  >
                    {isEn ? 'Switch to plain-text paste' : '改用纯文本粘贴导入'}
                  </Button>
                  {onOpenByokModal ? (
                    <Button
                      variant="secondary"
                      size="small"
                      leadingIcon={RiEyeLine}
                      onClick={onOpenByokModal}
                    >
                      {isEn ? 'Configure Vision AI parsing' : '前往配置视觉直读'}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : preview.warnings.length > 0 ? (
              <div className="space-y-1 rounded-2xl border border-status-yellow-text/20 bg-status-yellow-background/50 p-3 text-caption-1-medium text-status-yellow-text">
                {preview.warnings.map((w, idx) => (
                  <div key={idx} className="flex items-start gap-1.5">
                    <RiAlertLine className="mt-0.5 size-3.5 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            ) : null}

            {/* First Verifiable Instant Coaching Aha Preview (0-Key) */}
            {instantCoachingCandidate && instantCoachingCandidate.hasImprovement ? (
              <section
                aria-label={isEn ? 'Instant 0-Key improvement preview' : '零 Key 首条改善预览'}
                className="space-y-2.5 rounded-3xl border border-accent-500/40 bg-background-secondary-default p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <RiSparkling2Line className="size-4 shrink-0 text-accent-600" aria-hidden />
                    <span className="text-body-semibold text-text-primary">
                      {isEn
                        ? 'Instant 0-Key preview · 1 high-priority improvement found'
                        : '零 Key 即刻发现 1 处高优改善'}
                    </span>
                    <Chip color="lime" variant="caption">
                      {isEn ? 'Zero-fabrication edit' : '零编造保守精炼'}
                    </Chip>
                    {instantCoachingCandidate.estimatedScoreGain > 0 ? (
                      <Chip color="blue" variant="caption" className="tabular-nums">
                        {isEn
                          ? `Est. +${instantCoachingCandidate.estimatedScoreGain} pts`
                          : `预计 +${instantCoachingCandidate.estimatedScoreGain} 分`}
                      </Chip>
                    ) : null}
                  </div>
                  {instantCoachingCandidate.entryTitle ? (
                    <Chip color="soft" variant="caption">
                      {instantCoachingCandidate.entryTitle}
                    </Chip>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-xl border border-status-rose-text/25 bg-background-primary-default p-2.5">
                    <div className="text-caption-2-semibold text-status-rose-text">
                      {isEn ? 'Original bullet' : '原句'}
                    </div>
                    <p className="mt-1 text-body-2-regular text-text-secondary">
                      {instantCoachingCandidate.originalText}
                    </p>
                  </div>
                  <div className="rounded-xl border border-status-lime-text/30 bg-background-primary-default p-2.5">
                    <div className="text-caption-2-semibold text-status-lime-text">
                      {isEn ? 'Conservative refinement' : '保守修订'}
                    </div>
                    <p className="mt-1 text-body-2-medium text-text-primary">
                      {instantCoachingCandidate.improvedText}
                    </p>
                  </div>
                </div>

                <div className="space-y-1 text-caption-1-regular text-text-secondary">
                  <p>
                    <span className="text-caption-1-semibold text-text-primary">
                      {isEn ? 'Why: ' : '修订说明：'}
                    </span>
                    {instantCoachingCandidate.reason}
                  </p>
                  {instantCoachingCandidate.coachingQuestion ? (
                    <p className="text-status-blue-text">
                      <span className="text-caption-1-semibold">
                        {isEn ? 'Missing metric prompt: ' : '缺指标提示：'}
                      </span>
                      {instantCoachingCandidate.coachingQuestion}
                    </p>
                  ) : null}
                </div>
              </section>
            ) : (
              <div className="flex items-center gap-2 rounded-2xl border border-status-lime-text/25 bg-status-lime-background/45 px-3.5 py-2.5 text-body-2-medium text-status-lime-text">
                <RiCheckboxCircleLine className="size-4 shrink-0" aria-hidden />
                <span>
                  {isEn
                    ? 'Your bullet phrasing is already solid — import to apply flagship A4 layouts right away.'
                    : '当前要点表述扎实，导入后可直接套用旗舰版式。'}
                </span>
              </div>
            )}

            {/* Dual Diagnosis Cards: General Issues + Target JD Gap */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {/* Card 1: General Issues */}
              <div className="flex flex-col rounded-3xl border border-border-button-default bg-background-primary-default p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-headline-medium text-text-primary">
                    {t('import.modal.generalIssuesTitle')}
                  </span>
                  <Chip color="orange" variant="caption">
                    {t('import.modal.issuesCount', { count: generalIssues.length })}
                  </Chip>
                </div>

                <div className="mt-2.5 rounded-xl bg-background-secondary-default p-2.5">
                  <div lang="zh-CN" className="text-body-2-medium text-text-primary">
                    {preview.document.basics.fullName} ·{' '}
                    {preview.document.basics.headline ||
                      preview.document.targetRole ||
                      (isEn ? 'Headline pending' : '待补充头衔')}
                  </div>
                  <div className="mt-1 text-caption-1-regular text-text-secondary">
                    {isEn
                      ? `${preview.document.experience.length} roles · ${preview.document.projects.length} projects · ${preview.document.skills.length} skill groups · ${preview.document.education.length} education`
                      : `工作经历 ${preview.document.experience.length} 段 · 项目 ${preview.document.projects.length} 段 · 技能组 ${preview.document.skills.length} 组 · 教育 ${preview.document.education.length} 段`}
                  </div>
                </div>

                <div className="relative mt-2.5 min-h-0 flex-1">
                  <div
                    onScroll={generalScrollFade.onScroll}
                    className="max-h-[220px] space-y-2 overflow-y-auto pe-1"
                  >
                    {generalIssues.slice(0, 6).map((issue) => (
                      <div
                        key={issue.id}
                        className="rounded-xl border border-separator-border p-2.5 text-caption-1-regular"
                      >
                        <div className="flex items-start gap-1.5 text-caption-1-semibold text-text-primary">
                          <Chip
                            color={
                              issue.severity === 'high'
                                ? 'rose'
                                : issue.severity === 'medium'
                                  ? 'orange'
                                  : 'neutral'
                            }
                            variant="caption"
                            className="shrink-0"
                          >
                            {issue.module}
                          </Chip>
                          <span className="min-w-0 flex-1 line-clamp-2" title={issue.message}>
                            {issue.message}
                          </span>
                        </div>
                        <p className="mt-1 text-text-secondary">{issue.fixHint}</p>
                      </div>
                    ))}
                  </div>
                  <ScrollFade
                    progress={generalScrollFade.progress}
                    surfaceClassName="from-background-primary-default"
                  />
                </div>
              </div>

              {/* Card 2: Target JD Gap */}
              <div className="flex flex-col rounded-3xl border border-border-button-default bg-background-primary-default p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <RiFocus3Line className="size-4 text-foreground-icon-secondary" aria-hidden />
                    <span className="text-headline-medium text-text-primary">
                      {t('import.modal.jdGapTitle')}
                    </span>
                  </div>
                  {preview.jdGapReport.hasTargetJd ? (
                    <Chip
                      color={
                        preview.jdGapReport.matchRate >= 70
                          ? 'lime'
                          : preview.jdGapReport.matchRate >= 40
                            ? 'orange'
                            : 'rose'
                      }
                      variant="caption"
                    >
                      {t('import.modal.matchRate', { rate: preview.jdGapReport.matchRate })}
                    </Chip>
                  ) : (
                    <Chip color="neutral" variant="caption">
                      {t('import.modal.noJdChip')}
                    </Chip>
                  )}
                </div>

                {preview.jdGapReport.hasTargetJd ? (
                  <div className="relative mt-2.5 min-h-0 flex-1">
                    <div
                      onScroll={jdGapScrollFade.onScroll}
                      className="max-h-[280px] space-y-3 overflow-y-auto pe-1"
                    >
                      {preview.jdGapReport.inferredMeta.role ||
                      preview.jdGapReport.inferredMeta.company ? (
                        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-background-secondary-default p-2.5">
                          {preview.jdGapReport.inferredMeta.role ? (
                            <Chip color="blue" variant="caption">
                              {t('import.modal.jdRoleChip', {
                                value: preview.jdGapReport.inferredMeta.role,
                              })}
                            </Chip>
                          ) : null}
                          {preview.jdGapReport.inferredMeta.company ? (
                            <Chip color="purple" variant="caption">
                              {t('import.modal.jdCompanyChip', {
                                value: preview.jdGapReport.inferredMeta.company,
                              })}
                            </Chip>
                          ) : null}
                        </div>
                      ) : null}

                      {/* 1. Proven in experience */}
                      <div className="space-y-1.5">
                        <div className="text-caption-1-semibold text-text-secondary">
                          {isEn
                            ? `Covered in experience (${preview.jdGapReport.provenKeywords.length})`
                            : `已命中（经历实证 · ${preview.jdGapReport.provenKeywords.length}）`}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {preview.jdGapReport.provenKeywords.length > 0 ? (
                            preview.jdGapReport.provenKeywords.map((kw) => (
                              <Chip key={`proven-${kw}`} color="lime" variant="caption">
                                {kw}
                              </Chip>
                            ))
                          ) : (
                            <span className="text-caption-1-regular text-text-tertiary">
                              {isEn
                                ? 'No experience-backed keywords yet'
                                : '暂无经历正文实证词'}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 2. Skills only */}
                      <div className="space-y-1.5">
                        <div className="text-caption-1-semibold text-text-secondary">
                          {isEn
                            ? `Skills only, unverified (${preview.jdGapReport.buriedKeywords.length})`
                            : `仅技能栏未实证（${preview.jdGapReport.buriedKeywords.length}）`}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {preview.jdGapReport.buriedKeywords.length > 0 ? (
                            preview.jdGapReport.buriedKeywords.map((kw) => (
                              <Chip key={`buried-${kw}`} color="yellow" variant="caption">
                                {kw}
                              </Chip>
                            ))
                          ) : (
                            <span className="text-caption-1-regular text-text-tertiary">
                              {isEn ? 'No skills-only keywords' : '无仅停留在技能栏的关键词'}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 3. Recoverable from master */}
                      {preview.jdGapReport.injectableFromMaster.length > 0 ? (
                        <div className="space-y-1.5">
                          <div className="text-caption-1-semibold text-text-secondary">
                            {isEn
                              ? `Recoverable from master (${preview.jdGapReport.injectableFromMaster.length}, potential ${preview.jdGapReport.potentialMatchRate}%)`
                              : `母版可零编造补回（${preview.jdGapReport.injectableFromMaster.length}，潜力匹配率 ${preview.jdGapReport.potentialMatchRate}%）`}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {preview.jdGapReport.injectableFromMaster.map((kw) => (
                              <Chip key={`inject-${kw}`} color="cyan" variant="caption">
                                {kw}
                              </Chip>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {/* 4. Missing */}
                      <div className="space-y-1.5">
                        <div className="text-caption-1-semibold text-text-secondary">
                          {isEn
                            ? `Missing keywords (${preview.jdGapReport.trueMissingKeywords.length})`
                            : `真实缺失词（${preview.jdGapReport.trueMissingKeywords.length}）`}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {preview.jdGapReport.trueMissingKeywords.length > 0 ? (
                            preview.jdGapReport.trueMissingKeywords.map((kw) => (
                              <Chip key={`missing-${kw}`} color="rose" variant="caption">
                                {kw}
                              </Chip>
                            ))
                          ) : (
                            <span className="text-caption-1-regular text-text-tertiary">
                              {isEn ? 'All core JD keywords covered' : '当前 JD 核心关键词已全部覆盖'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <ScrollFade
                      progress={jdGapScrollFade.progress}
                      surfaceClassName="from-background-primary-default"
                    />
                  </div>
                ) : (
                  <div className="mt-2.5 flex flex-1 flex-col justify-between gap-3 rounded-2xl bg-background-secondary-default p-3.5">
                    <p className="text-body-2-regular text-text-secondary">
                      {t('import.modal.noJdBody')}
                    </p>
                    <div>
                      <Button variant="secondary" size="small" onClick={handleBackToAddJd}>
                        {t('import.modal.backAddJd')}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Collapsible Raw Text Reference */}
            <Accordion variant="separated">
              <AccordionItem
                id="raw-text-preview"
                icon={RiFileTextLine}
                title={t('import.modal.rawTextTitle', { file: preview.sourceFileName })}
              >
                <div className="relative">
                  <pre
                    onScroll={rawScrollFade.onScroll}
                    className="max-h-[180px] overflow-y-auto whitespace-pre-wrap font-mono text-caption-1-regular text-text-secondary"
                  >
                    {preview.rawText.slice(0, 4000)}
                  </pre>
                  <ScrollFade
                    progress={rawScrollFade.progress}
                    surfaceClassName="from-background-full"
                  />
                </div>
              </AccordionItem>
            </Accordion>
          </div>
        ) : null}
      </ModalBody>

      {preview ? (
        <ModalFooter>
          <Button variant="secondary" onClick={() => { resetFullModalState(); onClose(); }}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            leadingIcon={RiCheckboxCircleLine}
            onClick={() => {
              onConfirmImport(preview);
              resetFullModalState();
              onClose();
            }}
          >
            {t('import.modal.confirmImport')}
          </Button>
        </ModalFooter>
      ) : null}
    </Modal>
  );
};
