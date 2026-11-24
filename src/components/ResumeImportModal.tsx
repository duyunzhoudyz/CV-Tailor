import React, { useEffect, useMemo, useState } from 'react';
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
import type { ResumeDocument } from '@/core/resumeSchema';
import {
  parseResumeFile,
  parseResumeRawText,
  type ParsedResumeImportPreview,
} from '@/core/documentParser';
import { extractJobMetadataFromJd } from '@/methodology/jdGapAnalyzer';

interface ResumeImportModalProps {
  isOpen: boolean;
  fallbackDoc: ResumeDocument;
  masterDoc?: ResumeDocument | null;
  initialTargetJd?: string;
  byokConfig: ByokConfig;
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
  onConfirmImport,
  onOpenByokModal,
  onClose,
}) => {
  const hasKey = isByokConfigUsable(byokConfig);
  const [useAiRefinement, setUseAiRefinement] = useState(() => hasKey);
  const [pastedText, setPastedText] = useState('');
  const [targetJdText, setTargetJdText] = useState(initialTargetJd);
  const [parsing, setParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<ParsedResumeImportPreview | null>(null);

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
      setErrorMsg(err instanceof Error ? err.message : '解析文件失败，请尝试粘贴全文。');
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
      setErrorMsg(err instanceof Error ? err.message : '解析文本失败');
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
        title="导入老简历并初诊"
        description="支持 PDF / Word (.docx) / JSON / 文本，解析后自动锁定原始基线"
        closeLabel="关闭导入弹窗"
      />

      <ModalBody className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-separator-border bg-background-secondary-default px-3.5 py-2.5">
          <Switch
            size="sm"
            isSelected={useAiRefinement && hasKey}
            isDisabled={!hasKey}
            onChange={setUseAiRefinement}
          >
            <span className="text-body-2-medium text-text-primary">
              BYOK 语义精解析（保真不改原句，支持扫描件直读）
            </span>
          </Switch>
          <div className="flex items-center gap-1.5">
            <Chip color={hasKey ? 'lime' : 'neutral'} variant="caption">
              {hasKey ? byokConfig.model : '离线规则引擎'}
            </Chip>
            {!hasKey && onOpenByokModal ? (
              <Button variant="secondary" size="xs" onClick={onOpenByokModal}>
                配置模型
              </Button>
            ) : null}
          </div>
        </div>

        {!preview ? (
          <div className="space-y-4">
            <Tabs defaultSelectedKey="upload">
              <TabList aria-label="导入方式" className="grid grid-cols-2 gap-1">
                <Tab
                  id="upload"
                  icon={RiUploadCloud2Line}
                  aria-label="上传文件（PDF / Word / JSON）"
                  className="min-w-0 justify-center px-2 text-center whitespace-normal"
                >
                  上传文件
                </Tab>
                <Tab
                  id="paste"
                  icon={RiFileTextLine}
                  className="min-w-0 justify-center px-2 text-center whitespace-normal"
                >
                  粘贴文本
                </Tab>
              </TabList>

              <TabPanel id="upload" className="space-y-3 pt-1">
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
                  label="粘贴老简历原始文本"
                  rows={7}
                  value={pastedText}
                  onChange={setPastedText}
                  placeholder="直接从 Word、WPS、PDF 或招聘网站复制整份老简历粘贴到此处…"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="secondary"
                    size="small"
                    onClick={() => setPastedText(SAMPLE_OLD_RESUME_TEXT)}
                  >
                    填入示例
                  </Button>
                  <Button
                    variant="primary"
                    size="small"
                    leadingIcon={RiSparkling2Line}
                    disabled={parsing || pastedText.trim().length < 20}
                    onClick={handleParsePasted}
                  >
                    解析并生成诊断报告
                  </Button>
                </div>
              </TabPanel>
            </Tabs>

            {/* 同屏折叠目标岗位 JD 输入区（0-LLM 实时提取岗位/公司元数据） */}
            <Accordion variant="separated" defaultExpandedKeys={targetJdText.trim() ? ['target-jd'] : []}>
              <AccordionItem
                id="target-jd"
                icon={RiBriefcase4Line}
                title="目标岗位 JD（强烈推荐，可跳过）"
                description="粘贴拟投递岗位 JD，导入瞬间联合输出通用硬伤 + 定向关键词差距，自动补全目标岗位"
              >
                <div className="space-y-2.5 pt-1">
                  <Textarea
                    label="粘贴目标岗位 JD"
                    rows={4}
                    value={targetJdText}
                    onChange={setTargetJdText}
                    placeholder="例如：岗位：高级后端工程师 | 公司：字节跳动&#10;任职要求：精通 Java、Redis、Kubernetes、高并发架构设计…"
                  />
                  {inferredJdMeta.role || inferredJdMeta.company || inferredJdMeta.jobId ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-caption-1-medium text-text-tertiary">
                        0-LLM 识别：
                      </span>
                      {inferredJdMeta.role ? (
                        <Chip color="blue" variant="caption">
                          岗位：{inferredJdMeta.role}
                        </Chip>
                      ) : null}
                      {inferredJdMeta.company ? (
                        <Chip color="purple" variant="caption">
                          公司：{inferredJdMeta.company}
                        </Chip>
                      ) : null}
                      {inferredJdMeta.jobId ? (
                        <Chip color="neutral" variant="caption">
                          编号：{inferredJdMeta.jobId}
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
            <ProgressBar
              label="正在本地解析老简历结构并运行差异化健康度诊断…"
              isIndeterminate
            />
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
                      老简历初诊完成（评级 {preview.initialAudit.grade}）
                    </span>
                    <Chip color="blue" variant="caption">
                      引擎：{preview.parserEngine}
                    </Chip>
                    <Chip color="lime" variant="caption">
                      字段覆盖率 {preview.mappedCoverageRate}%
                    </Chip>
                  </div>
                  <p className="mt-0.5 text-caption-1-regular text-text-secondary">
                    自动推断画像：{preview.initialAudit.appliedStrategySummary} · 发现{' '}
                    {preview.initialAudit.actionableChecklist.length} 项待优化问题
                  </p>
                </div>
              </div>
              <Button variant="secondary" size="small" onClick={resetModalState}>
                重新选择文件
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
                  <span className="text-headline-medium text-text-primary">通用硬伤诊断</span>
                  <Chip color="orange" variant="caption">
                    {generalIssues.length} 项待优化
                  </Chip>
                </div>

                <div className="mt-2.5 rounded-xl bg-background-secondary-default p-2.5">
                  <div className="text-body-2-medium text-text-primary">
                    {preview.document.basics.fullName} ·{' '}
                    {preview.document.basics.headline || preview.document.targetRole || '待补充头衔'}
                  </div>
                  <div className="mt-1 text-caption-1-regular text-text-secondary">
                    工作经历 {preview.document.experience.length} 段 · 项目{' '}
                    {preview.document.projects.length} 段 · 技能组{' '}
                    {preview.document.skills.length} 组 · 教育{' '}
                    {preview.document.education.length} 段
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
                      面向目标 JD 定向差距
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
                      匹配率 {preview.jdGapReport.matchRate}%
                    </Chip>
                  ) : (
                    <Chip color="neutral" variant="caption">
                      未提供 JD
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
                              目标岗位：{preview.jdGapReport.inferredMeta.role}
                            </Chip>
                          ) : null}
                          {preview.jdGapReport.inferredMeta.company ? (
                            <Chip color="purple" variant="caption">
                              目标公司：{preview.jdGapReport.inferredMeta.company}
                            </Chip>
                          ) : null}
                        </div>
                      ) : null}

                      {/* 1. 已命中（经历实证） */}
                      <div className="space-y-1.5">
                        <div className="text-caption-1-semibold text-text-secondary">
                          已命中（经历实证 · {preview.jdGapReport.provenKeywords.length}）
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
                              暂无经历正文实证词
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 2. 仅技能栏未实证 */}
                      <div className="space-y-1.5">
                        <div className="text-caption-1-semibold text-text-secondary">
                          仅技能栏未实证（{preview.jdGapReport.buriedKeywords.length}）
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
                              无仅停留在技能栏的关键词
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 3. 母版可零编造补回（如有） */}
                      {preview.jdGapReport.injectableFromMaster.length > 0 ? (
                        <div className="space-y-1.5">
                          <div className="text-caption-1-semibold text-text-secondary">
                            母版可零编造补回（{preview.jdGapReport.injectableFromMaster.length}，潜力匹配率{' '}
                            {preview.jdGapReport.potentialMatchRate}%）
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
                          真实缺失词（{preview.jdGapReport.trueMissingKeywords.length}）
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
                              当前 JD 核心关键词已全部覆盖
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
                      本次未粘贴目标岗位 JD，因此仅完成了通用结构与方法论初诊。返回补填目标 JD
                      即可立即识别「已命中 / 仅技能栏未实证 / 真实缺失词」。
                    </p>
                    <div>
                      <Button variant="secondary" size="small" onClick={resetModalState}>
                        返回补充目标 JD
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
                title={`提取的原始文本对照（${preview.sourceFileName}）`}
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
            取消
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
            确认导入并体检
          </Button>
        </ModalFooter>
      ) : null}
    </Modal>
  );
};
