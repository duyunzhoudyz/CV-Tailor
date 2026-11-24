import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AuditTargetRef,
  METHODOLOGY_SPECS,
  MethodologyFramework,
  ResumeAuditReport,
  composeCoachingDraft,
} from '../methodology/resumeAuditEngine';
import {
  createStableId,
  type InterviewPrepPack,
  type ResumeDocument,
  type VerifiedFact,
} from '@/core/resumeSchema';
import { ByokClientError, type ByokConfig } from '@/byok/byokClient';
import {
  analyzeJdGapWithMaster,
  buildHighlightedSegments,
} from '@/methodology/jdGapAnalyzer';
import {
  buildContextualFollowUpQuestions,
  buildLocalInterviewPrepPack,
  generateInterviewPrepPackWithByok,
  runAdvisoryConsultWithByok,
  type AdvisoryConsultResult,
  type InterviewPrepPack as EngineInterviewPrepPack,
} from '@/methodology/interviewPrepEngine';
import {
  RiAddLine,
  RiAlertLine,
  RiArrowDownSLine,
  RiArrowRightLine,
  RiArrowRightSLine,
  RiArrowRightUpLine,
  RiArrowUpSLine,
  RiBookOpenLine,
  RiCheckboxCircleLine,
  RiCompass3Line,
  RiDeleteBinLine,
  RiDownloadLine,
  RiLockLine,
  RiMagicLine,
  RiMessage3Line,
  RiPulseLine,
  RiQuestionAnswerLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiStopCircleLine,
  RiUserVoiceLine,
  RiVipCrownLine,
} from '@remixicon/react';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { Meter } from '@/components/base/meter/meter';
import { Tabs, Tab, TabList, TabPanel } from '@/components/base/tabs/tabs';
import { Textarea } from '@/components/base/textarea/textarea';
import { Select, SelectItem } from '@/components/base/select/select';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { cx } from '@/utils/cx';

interface MethodologyClinicPanelProps {
  document: ResumeDocument;
  audit: ResumeAuditReport;
  baselineScore?: number | null;
  canUseBatchRewrite: boolean;
  canExportAuditReport: boolean;
  isBatchRunning: boolean;
  onRunBatchRewrite: (mode: 'full' | 'low-score-trial') => void;
  onExportAuditReport: () => void;
  onOpenUpgradeModal: () => void;
  onLocateIssue?: (ref: AuditTargetRef) => void;
  onInsertCoachedBullet: (
    target: { section: 'experience' | 'projects'; id: string },
    bulletText: string,
    tag: 'XYZ' | 'STAR' | 'CAR'
  ) => void;
  masterDocument?: ResumeDocument | null;
  byokConfig?: ByokConfig;
  canUseInterviewPrep?: boolean;
  onUpdateVerifiedFacts?: (facts: VerifiedFact[]) => void;
  onAdoptKeyword?: (keyword: string) => void;
  onUpdateInterviewPrep?: (pack: InterviewPrepPack) => void;
  onOpenByokModal?: () => void;
}

type ClinicTabKey = 'audit' | 'coach' | 'advisory' | 'interview';

const COACH_TAB_LABELS: Record<MethodologyFramework, string> = {
  XYZ: 'XYZ 量化',
  STAR: 'STAR 行为',
  CAR: 'CAR 排障',
  ATS: 'ATS 匹配',
};

const INTERVIEW_CATEGORY_LABELS: Record<string, { label: string; color: 'blue' | 'orange' | 'rose' | 'purple' | 'cyan' }> = {
  'resume-change': { label: '履历改动深挖', color: 'blue' },
  weakness: { label: '薄弱项拷打', color: 'orange' },
  'forced-keyword': { label: '强插词验真', color: 'rose' },
  'architecture-depth': { label: '架构与取舍', color: 'purple' },
  behavioral: { label: '行为与协作', color: 'cyan' },
};

function hasUsableByok(config?: ByokConfig): boolean {
  if (!config) return false;
  return (
    Boolean(config.apiKey.trim()) ||
    config.protocol === 'ollama' ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(config.baseUrl.trim())
  );
}

function adaptEnginePackToSchemaPack(
  enginePack: EngineInterviewPrepPack,
  targetRole: string
): InterviewPrepPack {
  return {
    generatedAt: new Date().toISOString(),
    targetRole: targetRole || '目标岗位',
    intro1Min: enginePack.pitch1Min,
    intro3Min: enginePack.pitch3Min,
    questions: enginePack.pressureQuestions.map((q) => {
      const parts = [
        `【S/T 背景目标】${q.starAnswerFramework.situationTask}`,
        `【A 关键动作】${q.starAnswerFramework.action}`,
        `【R 量化结果】${q.starAnswerFramework.result}`,
      ];
      if (q.redFlagsToAvoid.length > 0) {
        parts.push(`【避坑红线】${q.redFlagsToAvoid.join('；')}`);
      }
      return {
        id: q.id,
        category: q.category,
        question: q.question,
        intent: q.whyAsked,
        starAnswer: parts.join('\n'),
        followUps: q.followUpProbes,
        relatedKeyword: q.linkedSource || undefined,
      };
    }),
    forcedKeywordNotes: enginePack.keywordDefenseNotes.map(
      (n) => `[${n.riskLevel === 'high' ? '高风险' : '中风险'}] ${n.keyword}：${n.talkingPoint}`
    ),
  };
}

function buildInterviewPrepMarkdown(pack: InterviewPrepPack, candidateName: string): string {
  const lines: string[] = [
    `# ${candidateName || '候选人'} · ${pack.targetRole} 面试弹药库`,
    '',
    `> 生成时间：${pack.generatedAt}`,
    '',
    '## 一、1 分钟电梯自我介绍',
    '',
    pack.intro1Min,
    '',
    '## 二、3 分钟深度自我介绍',
    '',
    pack.intro3Min,
    '',
    '## 三、分类 STAR 压力追问题库',
    '',
  ];

  pack.questions.forEach((q, idx) => {
    const cat = INTERVIEW_CATEGORY_LABELS[q.category]?.label || q.category;
    lines.push(`### ${idx + 1}. [${cat}] ${q.question}`);
    if (q.relatedKeyword) {
      lines.push(`- **关联来源**：${q.relatedKeyword}`);
    }
    lines.push(`- **面试官考察意图**：${q.intent}`);
    lines.push('');
    lines.push('**STAR 答题逐字稿骨架**：');
    lines.push('');
    lines.push(q.starAnswer);
    lines.push('');
    if (q.followUps.length > 0) {
      lines.push('**连环追问方向**：');
      q.followUps.forEach((f) => lines.push(`- ${f}`));
      lines.push('');
    }
  });

  if (pack.forcedKeywordNotes.length > 0) {
    lines.push('## 四、强插关键词防御提示');
    lines.push('');
    pack.forcedKeywordNotes.forEach((note) => lines.push(`- ${note}`));
    lines.push('');
  }

  return lines.join('\n');
}

function downloadMarkdownFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  window.document.body.appendChild(anchor);
  anchor.click();
  window.document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export const MethodologyClinicPanel: React.FC<MethodologyClinicPanelProps> = ({
  document: doc,
  audit,
  baselineScore,
  canUseBatchRewrite,
  canExportAuditReport,
  isBatchRunning,
  onRunBatchRewrite,
  onExportAuditReport,
  onOpenUpgradeModal,
  onLocateIssue,
  onInsertCoachedBullet,
  masterDocument,
  byokConfig,
  canUseInterviewPrep = false,
  onUpdateVerifiedFacts,
  onAdoptKeyword,
  onUpdateInterviewPrep,
  onOpenByokModal,
}) => {
  const [clinicView, setClinicView] = useState<ClinicTabKey>('audit');
  const [showExamples, setShowExamples] = useState(false);
  const [selectedFramework, setSelectedFramework] = useState<MethodologyFramework>(
    audit.recommendedMethodology || 'XYZ'
  );
  const [coachInputs, setCoachInputs] = useState<Record<string, string>>({});
  const [insertedToast, setInsertedToast] = useState<string>('');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tab 1: JD gap highlighter & 3-question fact elicitation state
  const [jdGapExpanded, setJdGapExpanded] = useState(true);
  const [adoptedKeywords, setAdoptedKeywords] = useState<string[]>([]);
  const [followUpAnswers, setFollowUpAnswers] = useState<Record<string, string>>({});
  const [skippedQuestionIds, setSkippedQuestionIds] = useState<string[]>([]);
  const [localVerifiedFacts, setLocalVerifiedFacts] = useState<VerifiedFact[]>(
    () => doc.verifiedFacts || []
  );
  const jdHighlightFade = useScrollFade();
  const evidencePreviewFade = useScrollFade();

  // Tab 3: Read-only advisory consult state
  const [advisoryQuestion, setAdvisoryQuestion] = useState('');
  const [advisoryLoading, setAdvisoryLoading] = useState(false);
  const [advisoryError, setAdvisoryError] = useState<string | null>(null);
  const [advisoryResult, setAdvisoryResult] = useState<AdvisoryConsultResult | null>(null);
  const advisoryAbortRef = useRef<AbortController | null>(null);

  // Tab 4: Interview prep pack state
  const [localInterviewPack, setLocalInterviewPack] = useState<InterviewPrepPack | null>(
    () => doc.interviewPrep || null
  );
  const [interviewLoading, setInterviewLoading] = useState(false);
  const [interviewError, setInterviewError] = useState<string | null>(null);
  const [interviewSourceTag, setInterviewSourceTag] = useState<'byok' | 'local' | null>(null);
  const interviewAbortRef = useRef<AbortController | null>(null);
  const activeDocIdRef = useRef<string>(doc.id);
  activeDocIdRef.current = doc.id;

  useEffect(() => {
    setSelectedFramework(audit.recommendedMethodology || 'XYZ');
  }, [audit.recommendedMethodology]);

  useEffect(() => {
    advisoryAbortRef.current?.abort();
    advisoryAbortRef.current = null;
    interviewAbortRef.current?.abort();
    interviewAbortRef.current = null;
    setAdvisoryLoading(false);
    setInterviewLoading(false);
    setAdoptedKeywords([]);
    setFollowUpAnswers({});
    setSkippedQuestionIds([]);
    setLocalVerifiedFacts(doc.verifiedFacts || []);
    setLocalInterviewPack(doc.interviewPrep || null);
    setAdvisoryResult(null);
    setAdvisoryError(null);
    setInterviewError(null);
    setInterviewSourceTag(null);
    jdHighlightFade.reset();
    evidencePreviewFade.reset();
  }, [doc.id, jdHighlightFade.reset, evidencePreviewFade.reset]);

  const verifiedFacts = onUpdateVerifiedFacts ? doc.verifiedFacts || [] : localVerifiedFacts;
  const activeInterviewPack = onUpdateInterviewPrep
    ? doc.interviewPrep || localInterviewPack
    : localInterviewPack;

  const targetChoices = useMemo(
    () => [
      ...doc.experience.map((e, i) => ({
        key: `experience:${e.id}`,
        section: 'experience' as const,
        id: e.id,
        label: `工作经历 #${i + 1} · ${e.company || '未命名公司'}`,
      })),
      ...doc.projects.map((p, i) => ({
        key: `projects:${p.id}`,
        section: 'projects' as const,
        id: p.id,
        label: `项目经历 #${i + 1} · ${p.name || '未命名项目'}`,
      })),
    ],
    [doc.experience, doc.projects]
  );

  const [selectedTargetKey, setSelectedTargetKey] = useState<string>(
    () => targetChoices[0]?.key || ''
  );

  useEffect(() => {
    if (!targetChoices.some((c) => c.key === selectedTargetKey)) {
      setSelectedTargetKey(targetChoices[0]?.key || '');
    }
  }, [targetChoices, selectedTargetKey]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      advisoryAbortRef.current?.abort();
      interviewAbortRef.current?.abort();
    };
  }, []);

  const jdGapReport = useMemo(() => {
    if (!doc.targetJd.trim()) return null;
    return analyzeJdGapWithMaster({ currentDoc: doc, masterDoc: masterDocument });
  }, [doc, masterDocument]);

  const jdHighlightSegments = useMemo(() => {
    if (!jdGapReport || !jdGapReport.hasTargetJd) return [];
    return buildHighlightedSegments(
      jdGapReport.targetJd,
      jdGapReport.matchedKeywords,
      jdGapReport.injectableFromMaster
    );
  }, [jdGapReport]);

  const resumeEvidencePreviewSegments = useMemo(() => {
    if (!jdGapReport || !jdGapReport.hasTargetJd) return [];
    const snippetParts: string[] = [];
    if (doc.basics.summary.trim()) {
      snippetParts.push(doc.basics.summary.trim());
    }
    doc.experience.slice(0, 2).forEach((exp) => {
      exp.bullets.slice(0, 2).forEach((b) => {
        if (b.text.trim()) snippetParts.push(b.text.trim());
      });
    });
    const combined = snippetParts.join(' ');
    return buildHighlightedSegments(combined, jdGapReport.matchedKeywords);
  }, [doc, jdGapReport]);

  const followUpQuestions = useMemo(
    () => buildContextualFollowUpQuestions(doc, audit),
    [doc, audit]
  );

  const visibleFollowUpQuestions = useMemo(() => {
    const savedQuestionSet = new Set(verifiedFacts.map((f) => f.question));
    const skippedSet = new Set(skippedQuestionIds);
    return followUpQuestions.filter(
      (q) => !skippedSet.has(q.id) && !savedQuestionSet.has(q.question)
    );
  }, [followUpQuestions, skippedQuestionIds, verifiedFacts]);

  const hasAnyCoachInput = Object.values(coachInputs).some((v) => v.trim().length > 0);
  const liveDraft = composeCoachingDraft(selectedFramework, coachInputs, doc.locale);

  const handleInsertDraft = () => {
    const target = targetChoices.find((c) => c.key === selectedTargetKey);
    if (!target || !hasAnyCoachInput) return;
    const tag: 'XYZ' | 'STAR' | 'CAR' =
      selectedFramework === 'ATS' ? 'XYZ' : selectedFramework;
    onInsertCoachedBullet({ section: target.section, id: target.id }, liveDraft, tag);
    setCoachInputs({});
    setInsertedToast(`已追加至「${target.label}」末尾，可前往编辑微调。`);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setInsertedToast(''), 3500);
  };

  const commitVerifiedFacts = (nextFacts: VerifiedFact[]) => {
    setLocalVerifiedFacts(nextFacts);
    onUpdateVerifiedFacts?.(nextFacts);
  };

  const handleSaveFollowUpFact = (questionId: string, questionText: string, refStr: string) => {
    const answer = (followUpAnswers[questionId] || '').trim();
    if (!answer) return;
    const nextFact: VerifiedFact = {
      id: createStableId('fact'),
      question: questionText,
      answer,
      targetRef: refStr,
      createdAt: new Date().toISOString(),
    };
    commitVerifiedFacts([...verifiedFacts, nextFact]);
    setFollowUpAnswers((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
  };

  const handleDeleteVerifiedFact = (factId: string) => {
    commitVerifiedFacts(verifiedFacts.filter((f) => f.id !== factId));
  };

  const handleAdoptMasterKeyword = (keyword: string) => {
    onAdoptKeyword?.(keyword);
    setAdoptedKeywords((prev) => (prev.includes(keyword) ? prev : [...prev, keyword]));
  };

  const handleRunAdvisoryConsult = async (customPrompt?: string) => {
    const query = (customPrompt ?? advisoryQuestion).trim();
    if (!hasUsableByok(byokConfig)) {
      setAdvisoryError('尚未配置可用的 BYOK 模型 Key，请先打开模型配置后再发起只读咨询。');
      return;
    }
    advisoryAbortRef.current?.abort();
    const controller = new AbortController();
    advisoryAbortRef.current = controller;
    const startDocId = doc.id;
    setAdvisoryLoading(true);
    setAdvisoryError(null);
    try {
      const result = await runAdvisoryConsultWithByok({
        config: byokConfig!,
        doc,
        audit,
        question: query || undefined,
        signal: controller.signal,
      });
      if (controller.signal.aborted || activeDocIdRef.current !== startDocId) {
        return;
      }
      setAdvisoryResult(result);
    } catch (err) {
      if (activeDocIdRef.current !== startDocId) {
        return;
      }
      if (controller.signal.aborted) {
        setAdvisoryError('已中止本次只读咨询请求。');
      } else if (err instanceof ByokClientError) {
        setAdvisoryError(`${err.message} ${err.actionableFix}`);
      } else {
        setAdvisoryError(err instanceof Error ? err.message : '只读咨询调用失败，请稍后重试。');
      }
    } finally {
      if (advisoryAbortRef.current === controller) {
        advisoryAbortRef.current = null;
        setAdvisoryLoading(false);
      }
    }
  };

  const handleAbortAdvisory = () => {
    advisoryAbortRef.current?.abort();
    advisoryAbortRef.current = null;
    setAdvisoryLoading(false);
  };

  const commitInterviewPack = (pack: InterviewPrepPack, source: 'byok' | 'local') => {
    setLocalInterviewPack(pack);
    setInterviewSourceTag(source);
    onUpdateInterviewPrep?.(pack);
  };

  const handleGenerateOfflineInterviewPack = () => {
    setInterviewError(null);
    const forcedList = Array.from(
      new Set([...adoptedKeywords, ...(jdGapReport?.buriedKeywords.slice(0, 3) || [])])
    );
    const enginePack = buildLocalInterviewPrepPack(doc, audit, forcedList);
    const targetRole = doc.targetRole.trim() || doc.basics.headline.trim() || '目标岗位';
    commitInterviewPack(adaptEnginePackToSchemaPack(enginePack, targetRole), 'local');
  };

  const handleGenerateByokInterviewPack = async () => {
    if (!canUseInterviewPrep) {
      onOpenUpgradeModal();
      return;
    }
    if (!hasUsableByok(byokConfig)) {
      handleGenerateOfflineInterviewPack();
      return;
    }
    interviewAbortRef.current?.abort();
    const controller = new AbortController();
    interviewAbortRef.current = controller;
    const startDocId = doc.id;
    setInterviewLoading(true);
    setInterviewError(null);
    try {
      const forcedList = Array.from(
        new Set([...adoptedKeywords, ...(jdGapReport?.buriedKeywords.slice(0, 4) || [])])
      );
      const enginePack = await generateInterviewPrepPackWithByok({
        config: byokConfig!,
        doc,
        audit,
        verifiedFacts: verifiedFacts.map((f) => f.answer),
        forcedKeywords: forcedList,
        signal: controller.signal,
      });
      if (controller.signal.aborted || activeDocIdRef.current !== startDocId) {
        return;
      }
      const targetRole = doc.targetRole.trim() || doc.basics.headline.trim() || '目标岗位';
      commitInterviewPack(adaptEnginePackToSchemaPack(enginePack, targetRole), 'byok');
    } catch (err) {
      if (activeDocIdRef.current !== startDocId) {
        return;
      }
      if (controller.signal.aborted) {
        setInterviewError('已中止面试弹药库生成请求。');
      } else if (err instanceof ByokClientError) {
        setInterviewError(`${err.message} ${err.actionableFix}`);
      } else {
        setInterviewError(err instanceof Error ? err.message : '面试弹药库生成失败，请稍后重试。');
      }
    } finally {
      if (interviewAbortRef.current === controller) {
        interviewAbortRef.current = null;
        setInterviewLoading(false);
      }
    }
  };

  const handleAbortInterview = () => {
    interviewAbortRef.current?.abort();
    interviewAbortRef.current = null;
    setInterviewLoading(false);
  };

  const scoreDelta =
    typeof baselineScore === 'number' ? audit.overallScore - baselineScore : null;

  const tabButtonClass = (active: boolean) =>
    cx(
      'h-8 rounded-xl px-2',
      active
        ? 'bg-background-primary-default text-text-primary shadow-xs ring-1 ring-border-button-default hover:bg-background-primary-default active:bg-background-primary-default'
        : 'bg-transparent text-text-secondary hover:bg-background-primary-default/60 hover:text-text-primary active:bg-background-primary-default/80'
    );

  return (
    <div className="space-y-3">
      {/* Top 4-Tab Navigation: 6D Audit / Methodology Coach / Read-only Advisory / Pro Interview Prep */}
      <div className="grid grid-cols-2 gap-1 rounded-2xl border border-separator-border bg-background-tertiary-default/65 p-1 sm:grid-cols-4">
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={clinicView === 'audit'}
          leadingIcon={RiPulseLine}
          onClick={() => setClinicView('audit')}
          className={tabButtonClass(clinicView === 'audit')}
        >
          6 维体检（{audit.overallScore}）
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={clinicView === 'coach'}
          leadingIcon={RiBookOpenLine}
          onClick={() => setClinicView('coach')}
          className={tabButtonClass(clinicView === 'coach')}
        >
          造句工坊
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={clinicView === 'advisory'}
          leadingIcon={RiMessage3Line}
          onClick={() => setClinicView('advisory')}
          className={tabButtonClass(clinicView === 'advisory')}
        >
          只读咨询
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={clinicView === 'interview'}
          leadingIcon={RiUserVoiceLine}
          onClick={() => setClinicView('interview')}
          className={tabButtonClass(clinicView === 'interview')}
        >
          面试弹药库
        </Button>
      </div>

      {clinicView === 'audit' ? (
        <div className="space-y-3">
          <section className="rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator-border pb-3">
              <div className="flex items-center gap-3">
                <div
                  className={cx(
                    'flex size-11 items-center justify-center rounded-2xl font-mono text-title-3-semibold tabular-nums',
                    audit.overallScore >= 85
                      ? 'bg-status-lime-background text-status-lime-text'
                      : audit.overallScore >= 72
                        ? 'bg-status-blue-background text-status-blue-text'
                        : 'bg-status-orange-background text-status-orange-text'
                  )}
                >
                  {audit.overallScore}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-body-medium text-text-primary">
                      简历体检（{audit.grade} 级）
                    </h3>
                    {scoreDelta !== null ? (
                      <Chip
                        color={scoreDelta >= 0 ? 'lime' : 'orange'}
                        variant="caption"
                      >
                        较基线 {baselineScore} 分 {scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta}
                      </Chip>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-caption-1-regular text-text-tertiary">
                    {audit.appliedStrategySummary}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiDownloadLine}
                  onClick={() => {
                    if (canExportAuditReport) onExportAuditReport();
                    else onOpenUpgradeModal();
                  }}
                >
                  {canExportAuditReport ? '导出报告' : '报告 Pro'}
                </Button>
                {canUseBatchRewrite ? (
                  <Button
                    variant="primary"
                    size="xs"
                    disabled={isBatchRunning}
                    leadingIcon={RiSparkling2Line}
                    onClick={() => onRunBatchRewrite('full')}
                  >
                    {isBatchRunning ? '精修中…' : '全篇精修'}
                  </Button>
                ) : (
                  <>
                    <Button
                      variant="primary"
                      size="xs"
                      disabled={isBatchRunning}
                      leadingIcon={RiSparkling2Line}
                      onClick={() => onRunBatchRewrite('low-score-trial')}
                    >
                      {isBatchRunning ? '精修中…' : '试修 3 条'}
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiVipCrownLine}
                      onClick={onOpenUpgradeModal}
                    >
                      升级 Pro
                    </Button>
                  </>
                )}
              </div>
            </div>

            {/* 6 Dimension Compact Meters */}
            <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {audit.dimensions.map((dim) => (
                <div
                  key={dim.key}
                  title={dim.summary}
                  className="rounded-xl border border-separator-border bg-background-secondary-default/70 px-3 py-2.5"
                >
                  <Meter
                    label={dim.label}
                    value={dim.score}
                    minValue={0}
                    maxValue={100}
                    valueLabel={`${dim.score}`}
                    size="sm"
                    tone={
                      dim.score >= 85
                        ? 'success'
                        : dim.score >= 70
                          ? 'accent'
                          : 'warning'
                    }
                    description={dim.score < 85 ? dim.summary : undefined}
                  />
                </div>
              ))}
            </div>

            {/* Clickable Actionable Checklist with Direct Navigation */}
            {audit.actionableChecklist.length > 0 ? (
              <div className="mt-4 space-y-2">
                <h4 className="text-caption-1-semibold text-text-tertiary">
                  待优化项（{audit.actionableChecklist.length}）
                </h4>
                {audit.actionableChecklist.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-start justify-between gap-2 rounded-2xl border border-separator-border bg-background-secondary-default/70 p-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-body-2-medium text-text-primary">
                        <RiAlertLine
                          className={cx(
                            'size-4 shrink-0',
                            item.severity === 'high'
                              ? 'text-status-rose-text'
                              : item.severity === 'medium'
                                ? 'text-status-orange-text'
                                : 'text-text-tertiary'
                          )}
                        />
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
                          {item.module}
                        </Chip>
                        <span>{item.message}</span>
                      </div>
                      <p className="ps-6 text-caption-1-regular text-text-secondary">
                        {item.fixHint}
                      </p>
                    </div>

                    {item.targetRef && onLocateIssue ? (
                      <Button
                        variant="secondary"
                        size="xs"
                        trailingIcon={RiArrowRightUpLine}
                        onClick={() => onLocateIssue(item.targetRef!)}
                      >
                        定位修复
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-4 flex items-center gap-2 rounded-2xl border border-status-lime-text/25 bg-status-lime-background/50 p-3 text-body-2-medium text-status-lime-text">
                <RiCheckboxCircleLine className="size-4 shrink-0" />
                当前简历结构与表达健康度极佳，可直接导出投递。
              </div>
            )}
          </section>

          {/* JD Side-by-Side Bidirectional Highlight & Master Keyword Backfill */}
          {jdGapReport && jdGapReport.hasTargetJd ? (
            <section className="rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-body-medium text-text-primary">
                    JD 并排双向高亮与母版补词
                  </h4>
                  <Chip color={jdGapReport.matchRate >= 70 ? 'lime' : 'orange'} variant="caption">
                    匹配度 {jdGapReport.matchRate}%
                  </Chip>
                  {jdGapReport.injectableFromMaster.length > 0 ? (
                    <Chip color="blue" variant="caption">
                      母版补回可达 {jdGapReport.potentialMatchRate}%
                    </Chip>
                  ) : null}
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  trailingIcon={jdGapExpanded ? RiArrowUpSLine : RiArrowDownSLine}
                  onClick={() => setJdGapExpanded((prev) => !prev)}
                >
                  {jdGapExpanded ? '收起详情' : '展开详情'}
                </Button>
              </div>

              {jdGapExpanded ? (
                <div className="mt-3 space-y-3 border-t border-separator-border pt-3">
                  {/* 4-tier keyword breakdown */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
                      <div className="text-caption-1-semibold text-status-lime-text">
                        已实证（{jdGapReport.provenKeywords.length}）
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {jdGapReport.provenKeywords.length > 0 ? (
                          jdGapReport.provenKeywords.map((kw) => (
                            <Chip key={kw} color="lime" variant="caption">
                              {kw}
                            </Chip>
                          ))
                        ) : (
                          <span className="text-caption-1-regular text-text-tertiary">暂无</span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
                      <div className="text-caption-1-semibold text-status-orange-text">
                        仅技能栏未实证（{jdGapReport.buriedKeywords.length}）
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {jdGapReport.buriedKeywords.length > 0 ? (
                          jdGapReport.buriedKeywords.map((kw) => (
                            <Chip key={kw} color="orange" variant="caption">
                              {kw}
                            </Chip>
                          ))
                        ) : (
                          <span className="text-caption-1-regular text-text-tertiary">暂无</span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
                      <div className="text-caption-1-semibold text-status-blue-text">
                        母版已有可零编造补回（{jdGapReport.injectableFromMaster.length}）
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {jdGapReport.injectableFromMaster.length > 0 ? (
                          jdGapReport.injectableFromMaster.map((kw) => {
                            const isAdopted = adoptedKeywords.includes(kw);
                            return (
                              <span
                                key={kw}
                                className="inline-flex items-center gap-1 rounded-md bg-status-blue-background px-1.5 py-0.5 text-caption-1-medium text-status-blue-text"
                              >
                                <span>{kw}</span>
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  disabled={isAdopted || !onAdoptKeyword}
                                  leadingIcon={isAdopted ? RiCheckboxCircleLine : RiAddLine}
                                  onClick={() => handleAdoptMasterKeyword(kw)}
                                  className="h-5 px-1 text-caption-1-medium text-status-blue-text"
                                >
                                  {isAdopted ? '已补回' : '+补回'}
                                </Button>
                              </span>
                            );
                          })
                        ) : (
                          <span className="text-caption-1-regular text-text-tertiary">
                            {masterDocument ? '当前版已覆盖母版相关词' : '未关联母版简历'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
                      <div className="text-caption-1-semibold text-status-rose-text">
                        真缺失词（{jdGapReport.trueMissingKeywords.length}）
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {jdGapReport.trueMissingKeywords.length > 0 ? (
                          jdGapReport.trueMissingKeywords.map((kw) => (
                            <Chip key={kw} color="rose" variant="caption">
                              {kw}
                            </Chip>
                          ))
                        ) : (
                          <span className="text-caption-1-regular text-text-tertiary">无真缺口</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Side-by-side Highlighted JD & Resume Evidence */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="flex flex-col gap-1 rounded-xl border border-separator-border bg-background-secondary-default/50 p-3">
                      <div className="shrink-0 text-caption-1-semibold text-text-secondary">
                        目标 JD 关键词高亮
                      </div>
                      <div className="relative">
                        <p
                          onScroll={jdHighlightFade.onScroll}
                          className="max-h-36 overflow-y-auto overscroll-contain whitespace-pre-wrap text-caption-1-regular leading-relaxed text-text-secondary"
                        >
                          {jdHighlightSegments.map((seg, idx) => (
                            <span
                              key={idx}
                              className={cx(
                                seg.kind === 'matched' &&
                                  'rounded-sm bg-status-lime-background px-0.5 text-status-lime-text',
                                seg.kind === 'forced' &&
                                  'rounded-sm bg-status-blue-background px-0.5 text-status-blue-text'
                              )}
                            >
                              {seg.text}
                            </span>
                          ))}
                        </p>
                        <ScrollFade
                          progress={jdHighlightFade.progress}
                          surfaceClassName="from-background-secondary-default"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-1 rounded-xl border border-separator-border bg-background-secondary-default/50 p-3">
                      <div className="shrink-0 text-caption-1-semibold text-text-secondary">
                        当前简历实证双向呼应
                      </div>
                      <div className="relative">
                        <p
                          onScroll={evidencePreviewFade.onScroll}
                          className="max-h-36 overflow-y-auto overscroll-contain whitespace-pre-wrap text-caption-1-regular leading-relaxed text-text-secondary"
                        >
                          {resumeEvidencePreviewSegments.length > 0 ? (
                            resumeEvidencePreviewSegments.map((seg, idx) => (
                              <span
                                key={idx}
                                className={cx(
                                  seg.kind === 'matched' &&
                                    'rounded-sm bg-status-lime-background px-0.5 text-status-lime-text'
                                )}
                              >
                                {seg.text}
                              </span>
                            ))
                          ) : (
                            <span className="text-text-tertiary">暂无经历正文可供对照。</span>
                          )}
                        </p>
                        <ScrollFade
                          progress={evidencePreviewFade.progress}
                          surfaceClassName="from-background-secondary-default"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {/* 3-Question Contextual Fact Elicitation Card */}
          <section className="rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator-border pb-2.5">
              <div className="flex items-center gap-2">
                <RiQuestionAnswerLine className="size-4 text-accent-600" aria-hidden />
                <h4 className="text-body-medium text-text-primary">
                  3 问情景深挖（补全真实事实，消除编造）
                </h4>
              </div>
              <Chip color="blue" variant="caption">
                已核实事实 {verifiedFacts.length} 条
              </Chip>
            </div>

            <p className="mt-2 text-caption-1-regular text-text-secondary">
              用口语补充真实量化变化与个人主导边界，保存后将自动注入 AI 单条改写与全篇精修的已核实事实池，避免模型凭空造数。
            </p>

            {visibleFollowUpQuestions.length > 0 ? (
              <div className="mt-3 space-y-3">
                {visibleFollowUpQuestions.map((q, index) => {
                  const draft = followUpAnswers[q.id] || '';
                  const refString = q.targetRef.bulletId
                    ? `${q.targetRef.section}:${q.targetRef.bulletId}`
                    : q.targetRef.section;
                  return (
                    <div
                      key={q.id}
                      className="space-y-2 rounded-2xl border border-separator-border bg-background-secondary-default/70 p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="min-w-0 flex-1 text-body-2-medium text-text-primary">
                          Q{index + 1}. {q.question}
                        </p>
                        <Button
                          variant="ghost"
                          size="xs"
                          className="shrink-0 whitespace-nowrap"
                          onClick={() =>
                            setSkippedQuestionIds((prev) =>
                              prev.includes(q.id) ? prev : [...prev, q.id]
                            )
                          }
                        >
                          跳过
                        </Button>
                      </div>
                      <Textarea
                        aria-label={`追问回答 ${index + 1}`}
                        rows={2}
                        autoResize
                        value={draft}
                        onChange={(val) =>
                          setFollowUpAnswers((prev) => ({ ...prev, [q.id]: val }))
                        }
                        placeholder={q.placeholder}
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-caption-1-regular text-text-tertiary">{q.hint}</span>
                        <Button
                          variant="primary"
                          size="xs"
                          disabled={!draft.trim()}
                          leadingIcon={RiShieldCheckLine}
                          onClick={() => handleSaveFollowUpFact(q.id, q.question, refString)}
                        >
                          保存为已核实事实
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mt-3 rounded-xl border border-dashed border-border-button-default px-3 py-2.5 text-caption-1-regular text-text-tertiary">
                当前待深挖追问已全部处理。后续修改经历后会自动生成新的高价值追问。
              </div>
            )}

            {verifiedFacts.length > 0 ? (
              <div className="mt-3 space-y-2 border-t border-separator-border pt-3">
                <div className="text-caption-1-semibold text-text-tertiary">
                  已保存的真实事实（AI 改写与精修将自动引用）
                </div>
                {verifiedFacts.map((fact) => (
                  <div
                    key={fact.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-separator-border bg-background-secondary-default px-3 py-2"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-caption-1-regular text-text-tertiary">{fact.question}</p>
                      <p className="text-body-2-medium text-text-primary">{fact.answer}</p>
                    </div>
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label="删除已核实事实"
                      leadingIcon={RiDeleteBinLine}
                      className="shrink-0 whitespace-nowrap"
                      onClick={() => handleDeleteVerifiedFact(fact.id)}
                    >
                      删除
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
        </div>
      ) : clinicView === 'coach' ? (
        <section className="rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2 border-b border-separator-border pb-2.5">
            <div className="flex items-center gap-2">
              <RiCompass3Line className="size-4 text-accent-600" />
              <h3 className="text-body-medium text-text-primary">方法论造句工坊</h3>
            </div>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => setShowExamples((s) => !s)}
            >
              {showExamples ? '收起示范' : '看示范'}
            </Button>
          </div>

          <Tabs
            selectedKey={selectedFramework}
            onSelectionChange={(k) => {
              setSelectedFramework(String(k) as MethodologyFramework);
              setCoachInputs({});
            }}
            className="mt-3"
          >
            <TabList aria-label="简历方法论选择" className="grid grid-cols-4 gap-0">
              {(Object.keys(METHODOLOGY_SPECS) as MethodologyFramework[]).map((key) => (
                <Tab
                  key={key}
                  id={key}
                  className="justify-center px-1.5"
                >
                  {COACH_TAB_LABELS[key]}
                </Tab>
              ))}
            </TabList>

            {(Object.keys(METHODOLOGY_SPECS) as MethodologyFramework[]).map((key) => {
              const currentSpec = METHODOLOGY_SPECS[key];
              return (
                <TabPanel key={key} id={key} className="space-y-3.5">
                  <div className="rounded-xl bg-background-secondary-default px-3 py-2 text-caption-1-medium text-accent-600">
                    {currentSpec.formula}
                  </div>

                  {showExamples ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="rounded-xl border border-status-rose-text/20 bg-background-secondary-default p-2.5">
                        <span className="text-caption-1-semibold text-status-rose-text">反例</span>
                        <p className="mt-1 text-caption-1-regular text-text-secondary">
                          {currentSpec.beforeExample}
                        </p>
                      </div>
                      <div className="rounded-xl border border-status-lime-text/20 bg-background-secondary-default p-2.5">
                        <span className="text-caption-1-semibold text-status-lime-text">重构示范</span>
                        <p className="mt-1 text-caption-1-regular text-text-primary">
                          {currentSpec.afterExample}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  <div className="space-y-3">
                    {currentSpec.coachingQuestions.map((q) => (
                      <Textarea
                        key={q.key}
                        label={q.label}
                        rows={2}
                        autoResize
                        value={coachInputs[q.key] || ''}
                        onChange={(val) =>
                          setCoachInputs((prev) => ({ ...prev, [q.key]: val }))
                        }
                        placeholder={q.placeholder}
                      />
                    ))}

                    <div className="space-y-2.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                      <div className="text-caption-1-semibold text-text-tertiary">实时预览</div>
                      <p className="text-body-medium text-text-primary">{liveDraft}</p>

                      <div className="flex flex-wrap items-end justify-between gap-2 pt-1">
                        <div className="min-w-[200px] flex-1">
                          <Select
                            label="写入位置"
                            size="sm"
                            triggerClassName="h-8"
                            placeholder={
                              targetChoices.length > 0 ? '选择经历或项目' : '请先新增经历'
                            }
                            isDisabled={targetChoices.length === 0}
                            selectedKey={selectedTargetKey || null}
                            onSelectionChange={(tk) => setSelectedTargetKey(String(tk))}
                          >
                            {targetChoices.map((c) => (
                              <SelectItem key={c.key} id={c.key}>
                                {c.label}
                              </SelectItem>
                            ))}
                          </Select>
                        </div>

                        <Button
                          variant="primary"
                          size="small"
                          leadingIcon={RiMagicLine}
                          disabled={targetChoices.length === 0 || !hasAnyCoachInput}
                          onClick={handleInsertDraft}
                        >
                          写入简历
                        </Button>
                      </div>

                      {insertedToast ? (
                        <div className="inline-flex items-center gap-1 text-caption-1-medium text-status-lime-text">
                          <RiCheckboxCircleLine className="size-4" />
                          {insertedToast}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </TabPanel>
              );
            })}
          </Tabs>
        </section>
      ) : clinicView === 'advisory' ? (
        <section className="space-y-3.5 rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator-border pb-3">
            <div className="flex items-center gap-2">
              <RiMessage3Line className="size-4 text-accent-600" aria-hidden />
              <h3 className="text-body-medium text-text-primary">只读战略咨询顾问</h3>
            </div>
            <Chip color="cyan" variant="caption">
              只读模式 · 不修改简历 / 不进撤销栈
            </Chip>
          </div>

          <p className="text-caption-1-regular text-text-secondary">
            咨询与编辑严格分离：你可以围绕当前简历、目标 JD 与目标职级自由发问，模型仅输出诊断与改写策略，绝不触碰简历正文。
          </p>

          <Textarea
            label="输入咨询问题（可选，留空将自动分析 JD 差距与职级策略）"
            rows={3}
            autoResize
            value={advisoryQuestion}
            onChange={setAdvisoryQuestion}
            placeholder="例如：我想冲刺大厂高级/资深岗，目前经历里哪些最该前置，JD 缺失项怎么在不造假的前提下弥补？"
          />

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="xs"
              disabled={advisoryLoading}
              leadingIcon={RiSparkling2Line}
              onClick={() => handleRunAdvisoryConsult()}
            >
              {advisoryLoading ? '正在分析…' : '发起只读咨询'}
            </Button>
            <Button
              variant="secondary"
              size="xs"
              disabled={advisoryLoading}
              onClick={() =>
                handleRunAdvisoryConsult('请结合当前简历与目标 JD，系统分析核心差距与职级升维策略。')
              }
            >
              分析当前 JD 差距与职级策略
            </Button>
            {advisoryLoading ? (
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={RiStopCircleLine}
                onClick={handleAbortAdvisory}
              >
                中止请求
              </Button>
            ) : null}
            {!hasUsableByok(byokConfig) && onOpenByokModal ? (
              <Button variant="ghost" size="xs" onClick={onOpenByokModal}>
                配置 BYOK 模型
              </Button>
            ) : null}
          </div>

          {advisoryError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-status-rose-text/30 bg-status-rose-background/40 p-3 text-caption-1-regular text-status-rose-text"
            >
              <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{advisoryError}</span>
            </div>
          ) : null}

          {advisoryResult ? (
            <div className="space-y-3 border-t border-separator-border pt-3">
              <div className="space-y-1 rounded-2xl border border-separator-border bg-background-secondary-default p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-caption-1-semibold text-text-tertiary">核心短板诊断</span>
                  <Chip color="neutral" variant="caption">
                    {advisoryResult.modelUsed} · {advisoryResult.latencyMs}ms
                  </Chip>
                </div>
                <p className="text-body-2-regular text-text-primary">
                  {advisoryResult.diagnosisSummary}
                </p>
                {advisoryResult.directAnswer ? (
                  <p className="mt-2 border-t border-separator-border pt-2 text-body-2-regular text-text-secondary">
                    {advisoryResult.directAnswer}
                  </p>
                ) : null}
              </div>

              {advisoryResult.jdGapBreakdown.length > 0 ? (
                <div className="space-y-2">
                  <h4 className="text-caption-1-semibold text-text-tertiary">JD 能力缺口拆解</h4>
                  {advisoryResult.jdGapBreakdown.map((item, idx) => (
                    <div
                      key={`${item.gap}-${idx}`}
                      className="space-y-1 rounded-xl border border-separator-border bg-background-secondary-default/70 p-3"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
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
                          {item.severity === 'high'
                            ? '高优先'
                            : item.severity === 'medium'
                              ? '中优先'
                              : '补充项'}
                        </Chip>
                        <span className="text-body-2-medium text-text-primary">{item.gap}</span>
                      </div>
                      <p className="text-caption-1-regular text-text-secondary">
                        {item.actionPlan}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="space-y-1.5 rounded-2xl border border-separator-border bg-background-secondary-default/70 p-3">
                <h4 className="text-caption-1-semibold text-text-tertiary">职级升维策略</h4>
                <ul className="space-y-1 text-body-2-regular text-text-primary">
                  {advisoryResult.roleLevelUpgradeStrategy.map((tip, idx) => (
                    <li key={idx} className="flex items-start gap-1.5">
                      <RiArrowRightSLine
                        className="mt-0.5 size-3.5 shrink-0 text-foreground-icon-tertiary"
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">{tip}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {advisoryResult.rewritePriorities.length > 0 ? (
                <div className="space-y-2">
                  <h4 className="text-caption-1-semibold text-text-tertiary">优先级行动清单</h4>
                  {advisoryResult.rewritePriorities.map((prio, idx) => (
                    <div
                      key={`${prio.target}-${idx}`}
                      className="space-y-1 rounded-xl border border-separator-border bg-background-secondary-default/70 p-3"
                    >
                      <div className="text-body-2-medium text-text-primary">
                        {idx + 1}. {prio.target}
                      </div>
                      <p className="text-caption-1-regular text-text-secondary">
                        原因：{prio.why}
                      </p>
                      <p className="text-caption-1-regular text-text-primary">
                        方向：{prio.direction}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : (
        <section className="space-y-3.5 rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator-border pb-3">
            <div className="flex items-center gap-2">
              <RiUserVoiceLine className="size-4 text-accent-600" aria-hidden />
              <h3 className="text-body-medium text-text-primary">面试弹药库</h3>
              <Chip color={canUseInterviewPrep ? 'purple' : 'orange'} variant="caption">
                {canUseInterviewPrep ? 'Pro 已解锁' : 'Pro 专属'}
              </Chip>
              {interviewSourceTag ? (
                <Chip color={interviewSourceTag === 'byok' ? 'lime' : 'neutral'} variant="caption">
                  {interviewSourceTag === 'byok' ? 'BYOK 深度定制' : '离线基础提纲'}
                </Chip>
              ) : null}
            </div>

            {activeInterviewPack ? (
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={RiDownloadLine}
                onClick={() =>
                  downloadMarkdownFile(
                    `${doc.basics.fullName || 'resume'}-interview-prep.md`,
                    buildInterviewPrepMarkdown(activeInterviewPack, doc.basics.fullName)
                  )
                }
              >
                导出 Markdown
              </Button>
            ) : null}
          </div>

          {!canUseInterviewPrep ? (
            <div className="space-y-2.5 rounded-2xl border border-border-button-default bg-background-secondary-default p-3.5">
              <div className="flex items-start gap-2">
                <RiLockLine className="mt-0.5 size-4 shrink-0 text-accent-600" aria-hidden />
                <div className="space-y-1">
                  <p className="text-body-2-medium text-text-primary">
                    升级 Pro 解锁 BYOK 定制「面试弹药库」
                  </p>
                  <p className="text-caption-1-regular text-text-secondary">
                    基于你的履历改动点、薄弱项、已核实事实与强插 JD 关键词，自动生成 1 分钟 / 3 分钟自我介绍、分类 STAR 压力追问逐字稿与防露馅防御策略。
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="xs"
                  leadingIcon={RiVipCrownLine}
                  onClick={onOpenUpgradeModal}
                >
                  升级 Pro 解锁
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiSparkling2Line}
                  onClick={handleGenerateOfflineInterviewPack}
                >
                  生成离线基础提纲
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="xs"
                disabled={interviewLoading}
                leadingIcon={RiSparkling2Line}
                onClick={handleGenerateByokInterviewPack}
              >
                {interviewLoading
                  ? '正在生成弹药库…'
                  : hasUsableByok(byokConfig)
                    ? 'BYOK 生成专属面试弹药库'
                    : '生成本地面试弹药库（未配 Key 兜底）'}
              </Button>
              <Button
                variant="secondary"
                size="xs"
                disabled={interviewLoading}
                onClick={handleGenerateOfflineInterviewPack}
              >
                离线快速生成
              </Button>
              {interviewLoading ? (
                <Button
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiStopCircleLine}
                  onClick={handleAbortInterview}
                >
                  中止生成
                </Button>
              ) : null}
              {!hasUsableByok(byokConfig) && onOpenByokModal ? (
                <Button variant="ghost" size="xs" onClick={onOpenByokModal}>
                  配置 BYOK 解锁深度版
                </Button>
              ) : null}
            </div>
          )}

          {interviewError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-status-rose-text/30 bg-status-rose-background/40 p-3 text-caption-1-regular text-status-rose-text"
            >
              <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{interviewError}</span>
            </div>
          ) : null}

          {activeInterviewPack ? (
            <div className="space-y-3">
              {/* 1-Min & 3-Min Elevator Pitches */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-caption-1-semibold text-accent-600">
                      1 分钟电梯自我介绍
                    </span>
                    <Chip color="blue" variant="caption">
                      速览版
                    </Chip>
                  </div>
                  <p className="whitespace-pre-wrap text-body-2-regular leading-relaxed text-text-primary">
                    {activeInterviewPack.intro1Min}
                  </p>
                </div>

                <div className="space-y-1.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-caption-1-semibold text-accent-600">
                      3 分钟深度自我介绍
                    </span>
                    <Chip color="purple" variant="caption">
                      深度版
                    </Chip>
                  </div>
                  <p className="whitespace-pre-wrap text-body-2-regular leading-relaxed text-text-primary">
                    {activeInterviewPack.intro3Min}
                  </p>
                </div>
              </div>

              {/* Forced Keyword Defense Notes */}
              {activeInterviewPack.forcedKeywordNotes.length > 0 ? (
                <div className="space-y-1.5 rounded-2xl border border-status-orange-text/25 bg-status-orange-background/35 p-3">
                  <div className="text-caption-1-semibold text-status-orange-text">
                    强插关键词防御提示（防止深挖露馅）
                  </div>
                  <ul className="space-y-1 text-caption-1-regular text-text-primary">
                    {activeInterviewPack.forcedKeywordNotes.map((note, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <RiArrowRightSLine
                          className="mt-0.5 size-3.5 shrink-0 text-status-orange-text"
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1">{note}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {/* Categorized STAR Pressure Questions */}
              <div className="space-y-2.5">
                <h4 className="text-caption-1-semibold text-text-tertiary">
                  分类 STAR 压力追问题（{activeInterviewPack.questions.length} 道）
                </h4>
                {activeInterviewPack.questions.map((q, idx) => {
                  const meta = INTERVIEW_CATEGORY_LABELS[q.category] || {
                    label: q.category,
                    color: 'neutral' as const,
                  };
                  return (
                    <div
                      key={q.id}
                      className="space-y-2 rounded-2xl border border-separator-border bg-background-secondary-default/70 p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Chip color={meta.color} variant="caption">
                            {meta.label}
                          </Chip>
                          {q.relatedKeyword ? (
                            <Chip color="soft" variant="caption">
                              {q.relatedKeyword}
                            </Chip>
                          ) : null}
                        </div>
                        <span className="text-caption-1-medium text-text-tertiary">
                          Q{idx + 1}
                        </span>
                      </div>

                      <p className="text-body-medium text-text-primary">{q.question}</p>

                      <p className="text-caption-1-regular text-text-secondary">
                        考察意图：{q.intent}
                      </p>

                      <div className="whitespace-pre-wrap rounded-xl bg-background-primary-default p-3 text-caption-1-regular leading-relaxed text-text-primary">
                        {q.starAnswer}
                      </div>

                      {q.followUps.length > 0 ? (
                        <div className="space-y-1 pt-0.5">
                          <div className="text-caption-1-semibold text-text-tertiary">
                            连环追问方向
                          </div>
                          <ul className="space-y-0.5 text-caption-1-regular text-text-secondary">
                            {q.followUps.map((f, fIdx) => (
                              <li key={fIdx} className="flex items-start gap-1.5">
                                <RiArrowRightLine
                                  className="mt-0.5 size-3.5 shrink-0 text-foreground-icon-tertiary"
                                  aria-hidden
                                />
                                <span className="min-w-0 flex-1">{f}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </section>
      )}
    </div>
  );
};
