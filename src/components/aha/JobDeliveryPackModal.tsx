import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RiArchiveLine,
  RiCheckLine,
  RiFileCopy2Line,
  RiFileList3Line,
  RiFileWord2Line,
  RiInformationLine,
  RiMailSendLine,
  RiPrinterLine,
  RiQuestionAnswerLine,
  RiShieldCheckLine,
  RiVipCrownLine,
} from '@remixicon/react';
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/base/modal/modal';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { Switch } from '@/components/base/switch/switch';
import { Tab, TabList, TabPanel, Tabs } from '@/components/base/tabs/tabs';
import { toast } from '@/components/base/toast/toast';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import {
  buildJobDeliveryPackPreview,
  exportJobDeliveryPackZip,
} from '@/core/jobDeliveryPack';
import type { ResumeDocument } from '@/core/resumeSchema';
import { analyzeJdGapWithMaster } from '@/methodology/jdGapAnalyzer';
import type { ResumeAuditReport } from '@/methodology/resumeAuditEngine';

export type JobDeliveryPackTab = 'receipt' | 'cover-letter' | 'interview';

export interface DeliveryPackAutoExportTask {
  requestId: string;
  docId: string;
  redacted: boolean;
  templateId: string;
}

export interface JobDeliveryPackModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentDoc: ResumeDocument;
  baselineDoc?: ResumeDocument | null;
  masterDoc?: ResumeDocument | null;
  activeTemplateId: string;
  activeTemplateName: string;
  audit: ResumeAuditReport;
  allowJobDeliveryPack: boolean;
  initialRedacted?: boolean;
  initialTab?: JobDeliveryPackTab;
  /** Atomic one-shot post-upgrade auto-export task; consumed and cleared by App on claim. */
  autoExportTask?: DeliveryPackAutoExportTask | null;
  onConsumeAutoExportTask?: (requestId: string) => void;
  onTriggerPrintPdf: (redacted: boolean) => void;
  onExportFreeDocx: (redacted: boolean) => void;
  onOpenUpgrade: (context: { redacted: boolean; activeTab: JobDeliveryPackTab }) => void;
}

function triggerZipDownload(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

/**
 * Renders plain markdown lines with visual hierarchy and highlights unfilled `[待填...]` placeholders
 * so users spot them immediately before applying.
 */
const StructuredMarkdownPreview: React.FC<{
  markdown: string;
  highlightPlaceholders?: boolean;
}> = ({ markdown, highlightPlaceholders = false }) => {
  const lines = useMemo(() => markdown.split('\n'), [markdown]);

  const renderInlineWithPlaceholders = (text: string) => {
    if (!highlightPlaceholders) return text;
    const parts = text.split(/(\[待填[^\]]*\])/g);
    return parts.map((part, idx) =>
      part.startsWith('[待填') ? (
        <mark
          key={idx}
          className="rounded-md bg-status-orange-background px-1.5 py-0.5 font-medium text-status-orange-text"
        >
          {part}
        </mark>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  };

  return (
    <div className="space-y-1.5 text-body-2-regular leading-relaxed text-text-primary">
      {lines.map((line, index) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={index} className="h-1.5" aria-hidden />;
        }
        if (trimmed.startsWith('### ')) {
          return (
            <h5
              key={index}
              className="pt-2 text-body-2-semibold text-text-primary"
            >
              {renderInlineWithPlaceholders(trimmed.slice(4))}
            </h5>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h4
              key={index}
              className="border-b border-separator-border pt-2 pb-1 text-body-semibold text-text-primary"
            >
              {renderInlineWithPlaceholders(trimmed.slice(3))}
            </h4>
          );
        }
        if (trimmed.startsWith('# ')) {
          return (
            <h3 key={index} className="text-headline-medium text-text-primary">
              {renderInlineWithPlaceholders(trimmed.slice(2))}
            </h3>
          );
        }
        if (trimmed.startsWith('- ')) {
          return (
            <div key={index} className="flex items-start gap-2 ps-1 text-text-secondary">
              <span
                className="mt-2 size-1.5 shrink-0 rounded-full bg-accent-600"
                aria-hidden
              />
              <span className="min-w-0 flex-1 break-words text-text-primary">
                {renderInlineWithPlaceholders(trimmed.slice(2))}
              </span>
            </div>
          );
        }
        return (
          <p key={index} className="break-words text-text-primary">
            {renderInlineWithPlaceholders(trimmed)}
          </p>
        );
      })}
    </div>
  );
};

/**
 * Zero-Key Pro "One-Role Job Delivery Pack" preview & ZIP bundler.
 * Free users get 100% readable, non-blurred access to all 3 previews (Change Receipt,
 * Zero-Fabrication Cover Letter, Interview Prep) and can copy text freely; Pro unlocks
 * single-click ZIP bundling of the tailored DOCX + 3 Markdown deliverables.
 */
export const JobDeliveryPackModal: React.FC<JobDeliveryPackModalProps> = ({
  isOpen,
  onClose,
  currentDoc,
  baselineDoc,
  masterDoc,
  activeTemplateId,
  activeTemplateName,
  audit,
  allowJobDeliveryPack,
  initialRedacted = false,
  initialTab = 'receipt',
  autoExportTask = null,
  onConsumeAutoExportTask,
  onTriggerPrintPdf,
  onExportFreeDocx,
  onOpenUpgrade,
}) => {
  const i18n = useOptionalI18n();
  const locale: UiLocale = i18n?.locale ?? 'zh-CN';
  const isEn = locale === 'en-US';

  const [activeTab, setActiveTab] = useState<JobDeliveryPackTab>(initialTab);
  const [redacted, setRedacted] = useState<boolean>(
    autoExportTask && autoExportTask.docId === currentDoc.id
      ? autoExportTask.redacted
      : initialRedacted
  );
  const [exportingZip, setExportingZip] = useState(false);
  const [copiedTab, setCopiedTab] = useState<JobDeliveryPackTab | null>(null);

  const receiptFade = useScrollFade();
  const coverLetterFade = useScrollFade();
  const interviewFade = useScrollFade();
  const handledAutoExportRequestIdRef = useRef<string | null>(null);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const currentDocIdRef = useRef(currentDoc.id);
  const exportSeqRef = useRef(0);

  // Invalidate any in-flight ZIP bundle if modal closes or active document switches
  useEffect(() => {
    if (!isOpen || currentDocIdRef.current !== currentDoc.id) {
      exportSeqRef.current += 1;
      setExportingZip(false);
    }
    currentDocIdRef.current = currentDoc.id;
  }, [isOpen, currentDoc.id]);

  useEffect(() => {
    return () => {
      isOpenRef.current = false;
      exportSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      const effectiveInitialRedacted =
        autoExportTask && autoExportTask.docId === currentDoc.id
          ? autoExportTask.redacted
          : initialRedacted;
      setRedacted(effectiveInitialRedacted);
      setCopiedTab(null);
      receiptFade.reset();
      coverLetterFade.reset();
      interviewFade.reset();
    }
  }, [
    isOpen,
    initialTab,
    initialRedacted,
    autoExportTask,
    currentDoc.id,
    receiptFade.reset,
    coverLetterFade.reset,
    interviewFade.reset,
  ]);

  const jdGap = useMemo(
    () =>
      analyzeJdGapWithMaster({
        currentDoc,
        masterDoc,
        targetJd: currentDoc.targetJd,
      }),
    [currentDoc, masterDoc]
  );

  const pack = useMemo(
    () =>
      buildJobDeliveryPackPreview({
        currentDoc,
        baselineDoc,
        masterDoc,
        activeTemplateId,
        activeTemplateName,
        audit,
        jdGap,
        redacted,
      }),
    [
      currentDoc,
      baselineDoc,
      masterDoc,
      activeTemplateId,
      activeTemplateName,
      audit,
      jdGap,
      redacted,
    ]
  );

  const handleCopyMarkdown = useCallback(
    async (tab: JobDeliveryPackTab, text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopiedTab(tab);
        toast.success(isEn ? 'Copied to clipboard' : '已复制到剪贴板');
        setTimeout(() => {
          setCopiedTab((prev) => (prev === tab ? null : prev));
        }, 2000);
      } catch {
        toast.error(isEn ? 'Copy failed; please select and copy manually' : '复制失败，请手动选中复制');
      }
    },
    [isEn]
  );

  const handleDownloadZip = useCallback(
    async (overrides?: {
      redacted?: boolean;
      templateId?: string;
      doc?: ResumeDocument;
    }) => {
      if (!allowJobDeliveryPack || exportingZip) return;
      const seq = ++exportSeqRef.current;
      const frozenDoc = overrides?.doc ?? currentDoc;
      const frozenDocId = frozenDoc.id;
      const frozenRedacted = overrides?.redacted ?? redacted;
      const frozenTemplateId = overrides?.templateId ?? activeTemplateId;
      const packToExport =
        frozenDoc === currentDoc &&
        frozenRedacted === redacted &&
        frozenTemplateId === activeTemplateId
          ? pack
          : buildJobDeliveryPackPreview({
              currentDoc: frozenDoc,
              baselineDoc,
              masterDoc,
              activeTemplateId: frozenTemplateId,
              activeTemplateName,
              audit,
              jdGap,
              redacted: frozenRedacted,
            });

      setExportingZip(true);
      try {
        const result = await exportJobDeliveryPackZip(packToExport, frozenDoc, {
          redacted: frozenRedacted,
          templateId: frozenTemplateId,
        });
        // Cancel download silently if modal was closed or user switched documents while bundling
        if (
          exportSeqRef.current !== seq ||
          !isOpenRef.current ||
          currentDocIdRef.current !== frozenDocId
        ) {
          return;
        }
        triggerZipDownload(result.filename, result.blob);
        toast.success(
          isEn
            ? `Downloaded ${result.filename}`
            : `已打包下载岗位投递包：${result.filename}`
        );
      } catch {
        if (
          exportSeqRef.current !== seq ||
          !isOpenRef.current ||
          currentDocIdRef.current !== frozenDocId
        ) {
          return;
        }
        toast.error(isEn ? 'Failed to bundle ZIP; please retry' : '打包投递包失败，请重试');
      } finally {
        if (exportSeqRef.current === seq) {
          setExportingZip(false);
        }
      }
    },
    [
      activeTemplateId,
      activeTemplateName,
      allowJobDeliveryPack,
      audit,
      baselineDoc,
      currentDoc,
      exportingZip,
      isEn,
      jdGap,
      masterDoc,
      pack,
      redacted,
    ]
  );

  useEffect(() => {
    if (
      isOpen &&
      allowJobDeliveryPack &&
      autoExportTask &&
      autoExportTask.docId === currentDoc.id &&
      handledAutoExportRequestIdRef.current !== autoExportTask.requestId
    ) {
      handledAutoExportRequestIdRef.current = autoExportTask.requestId;
      setRedacted(autoExportTask.redacted);
      onConsumeAutoExportTask?.(autoExportTask.requestId);
      void handleDownloadZip({
        redacted: autoExportTask.redacted,
        templateId: autoExportTask.templateId,
        doc: currentDoc,
      });
    }
  }, [
    allowJobDeliveryPack,
    autoExportTask,
    currentDoc,
    handleDownloadZip,
    isOpen,
    onConsumeAutoExportTask,
  ]);

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      size="xl"
    >
      <ModalHeader
        icon={RiArchiveLine}
        title={isEn ? 'One-Role Job Delivery Pack (No API Key)' : '一岗一投递包（无需 API Key）'}
        description={
          isEn
            ? 'Built locally from your real résumé and target JD. Preview all 3 deliverables in full before bundling into a ZIP.'
            : '基于你当前简历与目标 JD 在本地零编造生成，全部内容免费完整预览；Pro 一键打包下载完整投递包。'
        }
        closeLabel={isEn ? 'Close Job Delivery Pack dialog' : '关闭岗位投递包弹窗'}
      />

      <ModalBody className="space-y-4">
        {/* Top Status Strip: Target Role, Active/Try-on Template, Redaction Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-separator-border bg-background-secondary-default px-3.5 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Chip color="blue" variant="caption">
              {pack.targetLabel}
            </Chip>
            <Chip color="neutral" variant="caption">
              {isEn ? `Layout: ${pack.activeTemplateName}` : `版式：${pack.activeTemplateName}`}
            </Chip>
            <Chip color="lime" variant="caption">
              {isEn ? '0 Key · Local' : '无需 API Key · 纯本地'}
            </Chip>
          </div>

          <Switch
            size="sm"
            isSelected={redacted}
            onChange={setRedacted}
          >
            <span className="text-caption-1-medium text-text-secondary">
              {isEn ? 'Privacy redaction' : '脱敏导出'}
            </span>
          </Switch>
        </div>

        {/* Honest Readiness Warnings */}
        {pack.readinessWarnings.length > 0 ? (
          <div
            data-testid="delivery-pack-warnings"
            className="rounded-2xl border border-status-yellow-text/20 bg-status-yellow-background/45 px-3.5 py-2.5"
          >
            <div className="mb-1 flex items-center gap-1.5 text-caption-1-semibold text-status-yellow-text">
              <RiInformationLine className="size-4 shrink-0" aria-hidden />
              <span>{isEn ? 'Pre-send checklist' : '投递前诚实核对提醒'}</span>
            </div>
            <ul className="space-y-0.5 ps-5 text-caption-1-regular text-text-secondary list-disc">
              {pack.readinessWarnings.map((warning, idx) => (
                <li key={idx}>{warning}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {/* 3 Full-Readability Preview Tabs with ScrollFade */}
        <div className="rounded-3xl border border-border-button-default bg-background-primary-default p-4">
          <Tabs
            selectedKey={activeTab}
            onSelectionChange={(k) => setActiveTab(String(k) as JobDeliveryPackTab)}
          >
            <TabList aria-label={isEn ? 'Delivery pack contents' : '投递包预览内容'}>
              <Tab id="receipt" icon={RiFileList3Line}>
                {isEn ? 'Change receipt' : '定制变更回执'}
              </Tab>
              <Tab id="cover-letter" icon={RiMailSendLine}>
                {isEn ? 'Cover letter (0-fabrication)' : '求职信草稿（零编造）'}
              </Tab>
              <Tab id="interview" icon={RiQuestionAnswerLine}>
                {isEn ? 'Interview prep' : '本岗面试追问提纲'}
              </Tab>
            </TabList>

            {/* Tab 1: Change Receipt */}
            <TabPanel id="receipt" className="space-y-3 pt-1">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-xl border border-separator-border bg-background-secondary-default px-3 py-2">
                  <div className="text-caption-2-medium text-text-tertiary">
                    {isEn ? 'Total changes' : '版本总变更'}
                  </div>
                  <div className="mt-0.5 font-mono text-title-3-semibold text-text-primary tabular-nums">
                    {pack.changeSummary.hasComparison ? pack.changeSummary.totalChanges : '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-separator-border bg-background-secondary-default px-3 py-2">
                  <div className="text-caption-2-medium text-text-tertiary">
                    {isEn ? 'Edited bullets' : '要点改写'}
                  </div>
                  <div className="mt-0.5 font-mono text-title-3-semibold text-text-primary tabular-nums">
                    {pack.changeSummary.hasComparison ? pack.changeSummary.changedBulletCount : '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-separator-border bg-background-secondary-default px-3 py-2">
                  <div className="text-caption-2-medium text-text-tertiary">
                    {isEn ? 'Matched JD keywords' : '命中 JD 词'}
                  </div>
                  <div className="mt-0.5 font-mono text-title-3-semibold text-accent-600 tabular-nums">
                    {pack.changeSummary.matchedKeywordCount}
                  </div>
                </div>
                <div className="rounded-xl border border-separator-border bg-background-secondary-default px-3 py-2">
                  <div className="text-caption-2-medium text-text-tertiary">
                    {isEn ? 'Recovered evidence' : '召回母版实证'}
                  </div>
                  <div className="mt-0.5 font-mono text-title-3-semibold text-status-lime-text tabular-nums">
                    {pack.changeSummary.recoveredEvidenceCount}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-caption-1-medium text-text-secondary">
                  {isEn ? '01-change-receipt.md · Full preview' : '01-change-receipt.md · 完整可读预览'}
                </span>
                <Button
                  variant="ghost"
                  size="xs"
                  leadingIcon={copiedTab === 'receipt' ? RiCheckLine : RiFileCopy2Line}
                  onClick={() => void handleCopyMarkdown('receipt', pack.changeReceiptMarkdown)}
                >
                  {copiedTab === 'receipt'
                    ? isEn ? 'Copied' : '已复制'
                    : isEn ? 'Copy receipt' : '复制回执'}
                </Button>
              </div>

              <div className="relative overflow-hidden rounded-2xl border border-separator-border bg-background-secondary-default/55">
                <div
                  onScroll={receiptFade.onScroll}
                  className="max-h-[240px] overflow-y-auto p-3.5"
                >
                  <StructuredMarkdownPreview markdown={pack.changeReceiptMarkdown} />
                </div>
                <ScrollFade
                  progress={receiptFade.progress}
                  surfaceClassName="from-background-secondary-default"
                />
              </div>
            </TabPanel>

            {/* Tab 2: Zero-Fabrication Cover Letter */}
            <TabPanel id="cover-letter" className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip color="orange" variant="caption">
                    {isEn ? '[Placeholder] highlighted' : '已高亮 [待填] 占位'}
                  </Chip>
                  <span className="text-caption-1-regular text-text-secondary">
                    {isEn
                      ? 'Quotes only verified bullets from your résumé—zero fabricated claims.'
                      : '仅引用你简历中的实证经历，绝不代编动机或虚构成绩。'}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="xs"
                  leadingIcon={copiedTab === 'cover-letter' ? RiCheckLine : RiFileCopy2Line}
                  onClick={() =>
                    void handleCopyMarkdown('cover-letter', pack.coverLetterMarkdown)
                  }
                >
                  {copiedTab === 'cover-letter'
                    ? isEn ? 'Copied' : '已复制'
                    : isEn ? 'Copy draft' : '复制草稿'}
                </Button>
              </div>

              <div className="relative overflow-hidden rounded-2xl border border-separator-border bg-background-secondary-default/55">
                <div
                  onScroll={coverLetterFade.onScroll}
                  className="max-h-[260px] overflow-y-auto p-3.5"
                >
                  <StructuredMarkdownPreview
                    markdown={pack.coverLetterMarkdown}
                    highlightPlaceholders
                  />
                </div>
                <ScrollFade
                  progress={coverLetterFade.progress}
                  surfaceClassName="from-background-secondary-default"
                />
              </div>
            </TabPanel>

            {/* Tab 3: Interview Prep Outline */}
            <TabPanel id="interview" className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Chip color="lime" variant="caption">
                    {isEn ? 'Free full preview' : '免费完整可读'}
                  </Chip>
                  <span className="text-caption-1-regular text-text-secondary">
                    {isEn
                      ? 'Targeted follow-up probes grounded in your edited bullets and STAR structure.'
                      : '针对你刚改动的经历要点与实证关键词生成，离线即可复盘。'}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="xs"
                  leadingIcon={copiedTab === 'interview' ? RiCheckLine : RiFileCopy2Line}
                  onClick={() =>
                    void handleCopyMarkdown('interview', pack.interviewPrepMarkdown)
                  }
                >
                  {copiedTab === 'interview'
                    ? isEn ? 'Copied' : '已复制'
                    : isEn ? 'Copy outline' : '复制提纲'}
                </Button>
              </div>

              <div className="relative overflow-hidden rounded-2xl border border-separator-border bg-background-secondary-default/55">
                <div
                  onScroll={interviewFade.onScroll}
                  className="max-h-[260px] overflow-y-auto p-3.5"
                >
                  <StructuredMarkdownPreview markdown={pack.interviewPrepMarkdown} />
                </div>
                <ScrollFade
                  progress={interviewFade.progress}
                  surfaceClassName="from-background-secondary-default"
                />
              </div>
            </TabPanel>
          </Tabs>
        </div>

        {/* Included 4-File Manifest + Honest PDF Channel Clarification */}
        <div className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default/75 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-caption-1-semibold text-text-primary">
              {isEn ? 'ZIP bundle manifest (4 files)' : '将打包的文件清单（共 4 份）'}
            </span>
            <span className="inline-flex items-center gap-1 text-caption-2-medium text-text-tertiary">
              <RiShieldCheckLine className="size-3.5 text-status-lime-text" aria-hidden />
              {isEn ? 'Generated 100% locally' : '100% 浏览器本地生成'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {pack.includedFiles.map((file) => (
              <div
                key={file.filename}
                className="flex items-center justify-between gap-2 rounded-xl border border-separator-border bg-background-primary-default px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {file.format === 'docx' ? (
                    <RiFileWord2Line className="size-4 shrink-0 text-accent-600" aria-hidden />
                  ) : (
                    <RiFileList3Line
                      className="size-4 shrink-0 text-foreground-icon-secondary"
                      aria-hidden
                    />
                  )}
                  <div className="min-w-0">
                    <div className="truncate font-mono text-caption-1-medium text-text-primary">
                      {file.filename}
                    </div>
                    <div className="truncate text-caption-2-regular text-text-tertiary">
                      {file.description}
                    </div>
                  </div>
                </div>
                <Chip color={file.format === 'docx' ? 'blue' : 'neutral'} variant="caption">
                  .{file.format}
                </Chip>
              </div>
            ))}
          </div>

          <p className="text-caption-1-regular text-text-secondary">
            {isEn
              ? 'Note: Vector PDF must be exported separately via your browser print channel; this ZIP bundles the editable Word (.docx) résumé and 3 Markdown notes only.'
              : `诚实说明：${pack.pdfExportNote}`}
          </p>
        </div>
      </ModalBody>

      <ModalFooter className="flex-col-reverse gap-2.5 sm:flex-row sm:items-start sm:justify-between">
        {allowJobDeliveryPack ? (
          <>
            <Button
              variant="secondary"
              size="medium"
              leadingIcon={RiPrinterLine}
              onClick={() => {
                onClose();
                onTriggerPrintPdf(redacted);
              }}
              className="w-full sm:w-auto"
            >
              {isEn ? 'Also print vector PDF' : '同步打印矢量 PDF'}
            </Button>
            <Button
              variant="primary"
              size="medium"
              leadingIcon={RiArchiveLine}
              disabled={exportingZip}
              onClick={() => void handleDownloadZip()}
              className="w-full sm:w-auto"
            >
              {exportingZip
                ? isEn ? 'Bundling ZIP…' : '正在打包 ZIP…'
                : isEn ? 'Download Job Delivery Pack (.zip)' : '打包下载岗位投递包 (.zip)'}
            </Button>
          </>
        ) : (
          <>
            <Button
              variant="secondary"
              size="medium"
              leadingIcon={RiFileWord2Line}
              onClick={() => {
                onClose();
                onExportFreeDocx(redacted);
              }}
              className="w-full sm:w-auto"
            >
              {isEn
                ? 'Continue free basic résumé (.docx)'
                : '继续免费单导基础简历 (.docx)'}
            </Button>
            <div className="flex w-full flex-col items-stretch gap-1 sm:w-auto sm:items-end">
              <Button
                variant="primary"
                size="medium"
                leadingIcon={RiVipCrownLine}
                onClick={() => onOpenUpgrade({ redacted, activeTab })}
                className="w-full sm:w-auto"
              >
                {isEn ? 'Unlock Pro & bundle ZIP' : '解锁 Pro 打包下载'}
              </Button>
              <span className="text-center text-caption-2-regular text-text-tertiary sm:text-end">
                {isEn
                  ? '¥8.8/mo · ¥28.8 lifetime · No auto-renewal'
                  : '¥8.8/月 · ¥28.8 永久买断 · 无自动续费'}
              </span>
            </div>
          </>
        )}
      </ModalFooter>
    </Modal>
  );
};
