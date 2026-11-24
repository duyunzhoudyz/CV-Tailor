import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RiAlertLine,
  RiBriefcase4Line,
  RiCheckboxCircleLine,
  RiFileTextLine,
  RiFocus3Line,
  RiSparkling2Line,
  RiUploadCloud2Line,
} from '@remixicon/react';
import { Modal, ModalBody, ModalFooter, ModalHeader } from '@/components/base/modal/modal';
import { Tabs, Tab, TabList, TabPanel } from '@/components/base/tabs/tabs';
import { Accordion, AccordionItem } from '@/components/base/accordion/accordion';
import { FileUpload } from '@/components/base/file-upload/file-upload';
import { Textarea } from '@/components/base/textarea/textarea';
import { Switch } from '@/components/base/switch/switch';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { ProgressBar } from '@/components/base/progress/progress';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { isByokConfigUsable, type ByokConfig } from '@/byok/byokClient';
import { translateUi, useOptionalI18n } from '@/core/i18n';
import type { ResumeDocument } from '@/core/resumeSchema';
import {
  parseResumeFile,
  parseResumeRawText,
  type ParsedResumeImportPreview,
} from '@/core/documentParser';
import { extractJobMetadataFromJd } from '@/methodology/jdGapAnalyzer';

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
  const uiLocale = i18n?.locale ?? 'zh-CN';
  const t = useCallback(
    (key: string, params?: Readonly<Record<string, string | number>>) =>
      i18n ? i18n.t(key, params) : translateUi('zh-CN', key, params),
    [i18n]
  );

  const hasKey = isByokConfigUsable(byokConfig);
  const [internalTab, setInternalTab] = useState<ResumeImportTab>('upload');
  const [useAiRefinement, setUseAiRefinement] = useState(() => hasKey);
  const [pastedText, setPastedText] = useState('');
  const [targetJdText, setTargetJdText] = useState(initialTargetJd);
  const [parsing, setParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<ParsedResumeImportPreview | null>(null);

  const byokConfigButtonRef = useRef<HTMLButtonElement | null>(null);
  const aiSwitchWrapRef = useRef<HTMLDivElement | null>(null);
  const handledByokReturnTickRef = useRef(byokReturnFocusTick);

  const selectedTab: ResumeImportTab = activeTab ?? internalTab;
  const handleSelectTab = (nextTab: ResumeImportTab) => {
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
        'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'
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

  const resetModalState = () => {
    setErrorMsg(null);
    setPreview(null);
    setParsing(false);
    generalScrollFade.reset();
    jdGapScrollFade.reset();
    rawScrollFade.reset();
  };

  const handleFileReady = async (file: File) => {
    setParsing(true);
    setErrorMsg(null);
    setPreview(null);
    try {
      const result = await parseResumeFile({
        file,
        fallbackBase: fallbackDoc,
        masterDoc,
        byokConfig,
        useAiRefinement: useAiRefinement && hasKey,
        targetJd: targetJdText.trim() || undefined,
        targetRole: inferredJdMeta.role || undefined,
      });
      setPreview(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('import.modal.parseFileError'));
    } finally {
      setParsing(false);
    }
  };

  const handleParsePasted = async () => {
    setParsing(true);
    setErrorMsg(null);
    setPreview(null);
    try {
      const result = await parseResumeRawText({
        rawText: pastedText,
        label: 'pasted-old-resume.txt',
        masterDoc,
        byokConfig,
        useAiRefinement: useAiRefinement && hasKey,
        targetJd: targetJdText.trim() || undefined,
        targetRole: inferredJdMeta.role || undefined,
      });
      setPreview(result);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('import.modal.parseTextError'));
    } finally {
      setParsing(false);
    }
  };

  const generalIssues = useMemo(() => {
    if (!preview) return [];
    const nonJd = preview.initialAudit.actionableChecklist.filter(
      (issue) => !issue.id.startsWith('jd-') && !issue.module.includes('JD')
    );
    return nonJd.length > 0 ? nonJd : preview.initialAudit.actionableChecklist;
  }, [preview]);

  return (
    <Modal
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          resetModalState();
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
                <FileUpload
                  immediate
                  isBusy={parsing}
                  allowedExtensions={['pdf', 'docx', 'doc', 'json', 'md', 'txt']}
                  maxBytes={10 * 1024 * 1024}
                  promptPrefix={t('import.modal.uploadPromptPrefix')}
                  selectActionLabel={t('import.modal.uploadSelectAction')}
                  supportedHintPrefix={t('import.modal.uploadSupportedPrefix')}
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
                    disabled={parsing || pastedText.trim().length < 20}
                    onClick={handleParsePasted}
                  >
                    {t('import.modal.parseAndDiagnose')}
                  </Button>
                </div>
              </TabPanel>
            </Tabs>

            {/* 同屏折叠目标岗位 JD 输入区（0-LLM 实时提取岗位/公司元数据） */}
            <Accordion
              variant="separated"
              defaultExpandedKeys={targetJdText.trim() ? ['target-jd'] : []}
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

        {errorMsg ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-2xl border border-status-rose-text/25 bg-status-rose-background p-3.5 text-body-2-medium text-status-rose-text"
          >
            <RiAlertLine className="mt-0.5 size-4 shrink-0" />
            <span>{errorMsg}</span>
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
                      {t('import.modal.engineChip', { engine: preview.parserEngine })}
                    </Chip>
                    <Chip color="lime" variant="caption">
                      {t('import.modal.coverageChip', { rate: preview.mappedCoverageRate })}
                    </Chip>
                  </div>
                  <p className="mt-0.5 text-caption-1-regular text-text-secondary">
                    {uiLocale === 'en-US'
                      ? `${preview.initialAudit.appliedStrategySummary} · ${preview.initialAudit.actionableChecklist.length} items to review`
                      : `自动推断画像：${preview.initialAudit.appliedStrategySummary} · 发现 ${preview.initialAudit.actionableChecklist.length} 项待优化问题`}
                  </p>
                </div>
              </div>
              <Button variant="secondary" size="small" onClick={resetModalState}>
                {t('import.modal.reselectFile')}
              </Button>
            </div>

            {preview.warnings.length > 0 ? (
              <div className="space-y-1 rounded-2xl border border-status-yellow-text/20 bg-status-yellow-background/50 p-3 text-caption-1-medium text-status-yellow-text">
                {preview.warnings.map((w, idx) => (
                  <div key={idx} className="flex items-start gap-1.5">
                    <RiAlertLine className="mt-0.5 size-3.5 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            ) : null}

            {/* 双卡初诊结果：通用硬伤 + 面向目标 JD 定向差距 */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {/* 卡 1：通用硬伤 */}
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
                      (uiLocale === 'en-US' ? 'Headline pending' : '待补充头衔')}
                  </div>
                  <div className="mt-1 text-caption-1-regular text-text-secondary">
                    {uiLocale === 'en-US'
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

              {/* 卡 2：面向目标 JD 定向差距 */}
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

                      {/* 1. 已命中（经历实证） */}
                      <div className="space-y-1.5">
                        <div className="text-caption-1-semibold text-text-secondary">
                          {uiLocale === 'en-US'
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
                              {uiLocale === 'en-US'
                                ? 'No experience-backed keywords yet'
                                : '暂无经历正文实证词'}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 2. 仅技能栏未实证 */}
                      <div className="space-y-1.5">
                        <div className="text-caption-1-semibold text-text-secondary">
                          {uiLocale === 'en-US'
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
                              {uiLocale === 'en-US'
                                ? 'No skills-only keywords'
                                : '无仅停留在技能栏的关键词'}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 3. 母版可零编造补回（如有） */}
                      {preview.jdGapReport.injectableFromMaster.length > 0 ? (
                        <div className="space-y-1.5">
                          <div className="text-caption-1-semibold text-text-secondary">
                            {uiLocale === 'en-US'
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

                      {/* 4. 真实缺失词 */}
                      <div className="space-y-1.5">
                        <div className="text-caption-1-semibold text-text-secondary">
                          {uiLocale === 'en-US'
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
                              {uiLocale === 'en-US'
                                ? 'All core JD keywords covered'
                                : '当前 JD 核心关键词已全部覆盖'}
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
                      <Button variant="secondary" size="small" onClick={resetModalState}>
                        {t('import.modal.backAddJd')}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* 可折叠原始文本对照 */}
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
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            leadingIcon={RiCheckboxCircleLine}
            onClick={() => {
              onConfirmImport(preview);
              resetModalState();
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
