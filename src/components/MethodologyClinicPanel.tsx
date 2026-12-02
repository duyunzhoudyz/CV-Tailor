import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AuditTargetRef,
  METHODOLOGY_SPECS,
  MethodologyFramework,
  ResumeAuditReport,
  auditResumeDocument,
  composeCoachingDraft,
  getMethodologySpecs,
} from '../methodology/resumeAuditEngine';
import {
  createStableId,
  type InterviewPrepPack,
  type ResumeDocument,
  type VerifiedFact,
} from '@/core/resumeSchema';
import { applyManualEnglishOverlayEdit } from '@/core/bilingualTranslator';
import { translateUi, useOptionalI18n, type UiLocale } from '@/core/i18n';
import {
  analyzeResumeProseTightening,
  replaceResumeOpeningVerb,
  type WidowLineCandidate,
} from '@/methodology/proseTightenerEngine';
import { ByokClientError, isByokConfigUsable, type ByokConfig } from '@/byok/byokClient';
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
  RiFocus3Line,
  RiLockLine,
  RiMagicLine,
  RiMessage3Line,
  RiPulseLine,
  RiQuestionAnswerLine,
  RiScissorsCutLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiStopCircleLine,
  RiUserVoiceLine,
  RiVipCrownLine,
} from '@remixicon/react';
import { Accordion, AccordionItem } from '@/components/base/accordion/accordion';
import { Button } from '@/components/base/buttons/button';
import { Chip } from '@/components/base/badges/chip';
import { Meter } from '@/components/base/meter/meter';
import { Tabs, Tab, TabList, TabPanel } from '@/components/base/tabs/tabs';
import { Textarea } from '@/components/base/textarea/textarea';
import { Select, SelectItem } from '@/components/base/select/select';
import { HardGateReadinessCard } from '@/components/HardGateReadinessCard';
import { cx } from '@/utils/cx';

// Persist consult reports & skipped questions per resumeDoc.id across left-tab unmount/remount cycles
const advisoryResultCache = new Map<string, AdvisoryConsultResult>();
const skippedQuestionsCache = new Map<string, string[]>();

export interface MethodologyClinicPanelProps {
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
  onChangeDocument?: (next: ResumeDocument) => void;
  /** Active try-on template ID (when previewing a Pro template) so widow-line estimation uses live column width. */
  previewTemplateId?: string | null;
  onInsertCoachedBullet: (
    target: { section: 'experience' | 'projects'; id: string },
    bulletText: string,
    tag: 'XYZ' | 'STAR' | 'CAR',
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

const COACH_TAB_LABELS: Record<UiLocale, Record<MethodologyFramework, string>> = {
  'zh-CN': {
    XYZ: 'XYZ 量化',
    STAR: 'STAR 行为',
    CAR: 'CAR 排障',
    ATS: 'ATS 匹配',
  },
  'en-US': {
    XYZ: 'XYZ Metrics',
    STAR: 'STAR Story',
    CAR: 'CAR Impact',
    ATS: 'ATS Fit',
  },
};

const INTERVIEW_CATEGORY_LABELS: Record<
  string,
  { zh: string; en: string; color: 'blue' | 'orange' | 'rose' | 'purple' | 'cyan' }
> = {
  'resume-change': { zh: '履历改动深挖', en: 'Résumé Change Probe', color: 'blue' },
  weakness: { zh: '薄弱项拷打', en: 'Weakness Probe', color: 'orange' },
  'forced-keyword': { zh: '强插词验真', en: 'Keyword Verification', color: 'rose' },
  'architecture-depth': { zh: '架构与取舍', en: 'Architecture & Trade-offs', color: 'purple' },
  behavioral: { zh: '行为与协作', en: 'Behavioral & Teamwork', color: 'cyan' },
};

function hasUsableByok(config?: ByokConfig): boolean {
  return config ? isByokConfigUsable(config) : false;
}

interface ClinicFormattedError {
  message: string;
  isMissingKey: boolean;
  canRetryOnline: boolean;
}

function stripNonExistentMaxTokensHint(text: string): string {
  return text
    .replace(/[，,；;。]?\s*(?:若达到输出上限[，,]?\s*)?(?:请)?(?:减少输入或)?调[整大高]\s*(?:最大输出|max[_ ]?tokens)[^。；;！!\n]*/gi, '')
    .trim();
}

function formatClinicOnlineError(
  err: unknown,
  mode: 'advisory' | 'interview',
  isEn: boolean,
): ClinicFormattedError {
  const retryGuidanceZh = '请重试或缩短问题。';
  const retryGuidanceEn = 'Please retry or shorten your question.';

  if (err instanceof ByokClientError) {
    if (err.code === 'MISSING_KEY') {
      return {
        message: isEn
          ? 'No usable BYOK model key configured. Please configure your BYOK key first.'
          : mode === 'interview'
            ? '尚未配置可用的 BYOK 模型 Key，请先前往配置 BYOK 模型密钥，或点击「使用离线保底题库」。'
            : '尚未配置可用的 BYOK 模型 Key，请先打开模型配置后再发起只读咨询。',
        isMissingKey: true,
        canRetryOnline: false,
      };
    }
    if (err.code === 'AUTH_FAILED' || err.code === 'HTTPS_REQUIRED') {
      if (isEn) {
        const enTitle = translateUi('en-US', `byok.modal.error.${err.code}`);
        const enHint = translateUi('en-US', `byok.modal.error.${err.code}.hint`);
        return {
          message: `${enTitle} ${enHint}`.trim(),
          isMissingKey: false,
          canRetryOnline: true,
        };
      }
      return {
        message: `${stripNonExistentMaxTokensHint(err.message)} ${stripNonExistentMaxTokensHint(err.actionableFix)}`.trim(),
        isMissingKey: false,
        canRetryOnline: true,
      };
    }
    if (err.code === 'INCOMPLETE_RESPONSE') {
      const reason = err.details?.incompleteReason || 'length';
      return {
        message: isEn
          ? `Model output was truncated or incomplete (${reason}). ${retryGuidanceEn}`
          : `${mode === 'interview' ? '面试题库' : '战略咨询'}生成被截断或未完整返回（${reason}）。${retryGuidanceZh}`,
        isMissingKey: false,
        canRetryOnline: true,
      };
    }
    if (
      err.code === 'CORS_OR_NETWORK' ||
      err.code === 'RATE_LIMIT' ||
      err.code === 'UPSTREAM_ERROR' ||
      err.code === 'CONTENT_BLOCKED' ||
      err.code === 'TIMEOUT' ||
      err.code === 'MODEL_INVALID' ||
      err.code === 'OUTPUT_TRUNCATED' ||
      err.code === 'EMPTY_RESPONSE' ||
      err.code === 'INVALID_JSON'
    ) {
      if (isEn) {
        const enTitle = translateUi('en-US', `byok.modal.error.${err.code}`);
        return {
          message: `${enTitle} ${retryGuidanceEn}`.trim(),
          isMissingKey: false,
          canRetryOnline: true,
        };
      }
      const cleanBase = stripNonExistentMaxTokensHint(err.message);
      return {
        message: `${cleanBase}。${retryGuidanceZh}`,
        isMissingKey: false,
        canRetryOnline: true,
      };
    }
  }

  if (err && typeof err === 'object' && 'name' in err && err.name === 'ZodError') {
    const message = mode === 'interview'
      ? isEn
        ? 'The model returned an incomplete interview prep pack. Please retry or use the offline fallback bank.'
        : '模型返回的面试题库结构不完整，请重试或改用离线保底题库。'
      : isEn
        ? `The model returned an incomplete advisory report. ${retryGuidanceEn}`
        : `模型返回的战略咨询报告结构不完整。${retryGuidanceZh}`;
    return { message, isMissingKey: false, canRetryOnline: true };
  }

  const rawMsg = err instanceof Error ? stripNonExistentMaxTokensHint(err.message) : '';
  if (isEn) {
    const safeEnMsg = rawMsg && !/[\u4e00-\u9fff]/.test(rawMsg) ? rawMsg : '';
    return {
      message: safeEnMsg
        ? `${safeEnMsg} (${retryGuidanceEn})`
        : `Request could not be completed. ${retryGuidanceEn}`,
      isMissingKey: false,
      canRetryOnline: true,
    };
  }
  const alreadyHasRetryHint = rawMsg.includes('请重试或缩短问题');
  return {
    message: rawMsg
      ? alreadyHasRetryHint
        ? rawMsg
        : `${rawMsg}（${retryGuidanceZh}）`
      : `${mode === 'interview' ? '在线面试弹药库生成未完成' : '只读咨询调用未完成'}，${retryGuidanceZh}`,
    isMissingKey: false,
    canRetryOnline: true,
  };
}

function resolveFactTargetRef(
  targetRefStr: string | undefined,
  doc: ResumeDocument,
): AuditTargetRef | null {
  if (!targetRefStr || !targetRefStr.trim()) return null;
  const parts = targetRefStr.split(':').filter(Boolean);
  const sectionCandidate = parts[0] as AuditTargetRef['section'] | undefined;
  const validSections: ReadonlyArray<AuditTargetRef['section']> = [
    'target',
    'basics',
    'experience',
    'projects',
    'skills',
    'education',
    'layout',
  ];
  if (!sectionCandidate || !validSections.includes(sectionCandidate)) {
    return null;
  }

  if (parts.length === 1) {
    return { section: sectionCandidate };
  }

  if (parts.length >= 3) {
    return {
      section: sectionCandidate,
      itemId: parts[1],
      bulletId: parts[2],
    };
  }

  const second = parts[1];
  if (sectionCandidate === 'experience') {
    const owner = doc.experience.find(
      (e) => e.id === second || e.bullets.some((b) => b.id === second),
    );
    if (owner) {
      const isBullet = owner.bullets.some((b) => b.id === second);
      return isBullet
        ? { section: 'experience', itemId: owner.id, bulletId: second }
        : { section: 'experience', itemId: owner.id };
    }
    return { section: 'experience', bulletId: second };
  }

  if (sectionCandidate === 'projects') {
    const owner = doc.projects.find(
      (p) => p.id === second || p.bullets.some((b) => b.id === second),
    );
    if (owner) {
      const isBullet = owner.bullets.some((b) => b.id === second);
      return isBullet
        ? { section: 'projects', itemId: owner.id, bulletId: second }
        : { section: 'projects', itemId: owner.id };
    }
    return { section: 'projects', bulletId: second };
  }

  return { section: sectionCandidate, itemId: second };
}

function resolveAdvisoryPriorityTarget(
  targetText: string,
  directionText: string,
  doc: ResumeDocument,
): AuditTargetRef {
  const combined = `${targetText} ${directionText}`.toLowerCase();

  for (const exp of doc.experience) {
    if (
      (exp.company && combined.includes(exp.company.toLowerCase())) ||
      (exp.role && combined.includes(exp.role.toLowerCase()))
    ) {
      return { section: 'experience', itemId: exp.id };
    }
  }
  for (const proj of doc.projects) {
    if (proj.name && combined.includes(proj.name.toLowerCase())) {
      return { section: 'projects', itemId: proj.id };
    }
  }

  if (/总结|优势|摘要|头衔|基本|基础|summary|headline|basics/i.test(combined)) {
    return { section: 'basics' };
  }
  if (/技能|技术栈|skill/i.test(combined)) {
    return { section: 'skills' };
  }
  if (/教育|学历|学校|education/i.test(combined)) {
    return { section: 'education' };
  }
  if (/jd|定位|目标岗位|target/i.test(combined)) {
    return { section: 'target' };
  }
  if (/排版|模板|版面|layout|template/i.test(combined)) {
    return { section: 'layout' };
  }
  if (/项目|project/i.test(combined) && doc.projects[0]) {
    return { section: 'projects', itemId: doc.projects[0].id };
  }
  if (doc.experience[0]) {
    return { section: 'experience', itemId: doc.experience[0].id };
  }
  return { section: 'basics' };
}

function adaptEnginePackToSchemaPack(
  enginePack: EngineInterviewPrepPack,
  targetRole: string,
  isEn = false,
): InterviewPrepPack {
  return {
    generatedAt: new Date().toISOString(),
    targetRole: targetRole || (isEn ? 'Target Role' : '目标岗位'),
    intro1Min: enginePack.pitch1Min,
    intro3Min: enginePack.pitch3Min,
    questions: enginePack.pressureQuestions.map((q) => {
      const parts = isEn
        ? [
            `[S/T Context & Goal] ${q.starAnswerFramework.situationTask}`,
            `[A Key Actions] ${q.starAnswerFramework.action}`,
            `[R Quantified Result] ${q.starAnswerFramework.result}`,
          ]
        : [
            `【S/T 背景目标】${q.starAnswerFramework.situationTask}`,
            `【A 关键动作】${q.starAnswerFramework.action}`,
            `【R 量化结果】${q.starAnswerFramework.result}`,
          ];
      if (q.redFlagsToAvoid.length > 0) {
        parts.push(
          isEn
            ? `[Red Flags] ${q.redFlagsToAvoid.join('; ')}`
            : `【避坑红线】${q.redFlagsToAvoid.join('；')}`,
        );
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
    forcedKeywordNotes: enginePack.keywordDefenseNotes.map((n) =>
      isEn
        ? `[${n.riskLevel === 'high' ? 'High Risk' : 'Medium Risk'}] ${n.keyword}: ${n.talkingPoint}`
        : `[${n.riskLevel === 'high' ? '高风险' : '中风险'}] ${n.keyword}：${n.talkingPoint}`,
    ),
  };
}

function buildInterviewPrepMarkdown(
  pack: InterviewPrepPack,
  candidateName: string,
  isEn = false,
): string {
  if (isEn) {
    const lines: string[] = [
      `# ${candidateName || 'Candidate'} · ${pack.targetRole} Interview Prep Pack`,
      '',
      `> Generated at: ${pack.generatedAt}`,
      '',
      '## 1. 1-Min Elevator Pitch',
      '',
      pack.intro1Min,
      '',
      '## 2. 3-Min Deep Pitch',
      '',
      pack.intro3Min,
      '',
      '## 3. Categorized STAR Pressure Questions',
      '',
    ];

    pack.questions.forEach((q, idx) => {
      const cat = INTERVIEW_CATEGORY_LABELS[q.category]?.en || q.category;
      lines.push(`### ${idx + 1}. [${cat}] ${q.question}`);
      if (q.relatedKeyword) {
        lines.push(`- **Linked Source**: ${q.relatedKeyword}`);
      }
      lines.push(`- **Interviewer Intent**: ${q.intent}`);
      lines.push('');
      lines.push('**STAR Answer Skeleton**:');
      lines.push('');
      lines.push(q.starAnswer);
      lines.push('');
      if (q.followUps.length > 0) {
        lines.push('**Follow-up Probes**:');
        q.followUps.forEach((f) => lines.push(`- ${f}`));
        lines.push('');
      }
    });

    if (pack.forcedKeywordNotes.length > 0) {
      lines.push('## 4. Keyword Defense Notes');
      lines.push('');
      pack.forcedKeywordNotes.forEach((note) => lines.push(`- ${note}`));
      lines.push('');
    }

    return lines.join('\n');
  }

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
    const cat = INTERVIEW_CATEGORY_LABELS[q.category]?.zh || q.category;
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

function ProseTighteningCard({
  doc,
  previewTemplateId,
  isEn,
  onChangeDocument,
  onLocateIssue,
}: {
  doc: ResumeDocument;
  previewTemplateId?: string | null;
  isEn: boolean;
  onChangeDocument?: MethodologyClinicPanelProps['onChangeDocument'];
  onLocateIssue?: MethodologyClinicPanelProps['onLocateIssue'];
}) {
  const analysisDoc = useMemo(
    () =>
      previewTemplateId && previewTemplateId !== doc.layout.templateId
        ? {
            ...doc,
            layout: {
              ...doc.layout,
              templateId: previewTemplateId,
            },
          }
        : doc,
    [doc, previewTemplateId],
  );
  const { repeatedVerbClusters, widowCandidates, skillPrefixPollutions, totalLinesSaveable } = useMemo(
    () => analyzeResumeProseTightening(analysisDoc),
    [analysisDoc],
  );
  const totalEstimatedScoreDelta = useMemo(() => {
    const widowGain = widowCandidates.reduce(
      (sum, c) => sum + Math.max(0, c.estimatedScoreDelta ?? 0),
      0,
    );
    const verbGain = repeatedVerbClusters.reduce(
      (sum, cl) =>
        sum +
        cl.occurrences.reduce(
          (s, occ) => s + Math.max(0, occ.estimatedScoreDelta ?? 0),
          0,
        ),
      0,
    );
    return widowGain + verbGain;
  }, [widowCandidates, repeatedVerbClusters]);
  const counts = [
    totalEstimatedScoreDelta > 0 &&
      (isEn ? `+${totalEstimatedScoreDelta} pts` : `+${totalEstimatedScoreDelta} 分`),
    repeatedVerbClusters.length && (isEn ? `${repeatedVerbClusters.length} repeated verbs` : `${repeatedVerbClusters.length} 个重复动词`),
    totalLinesSaveable && (isEn ? `Estimated to save ${totalLinesSaveable} ${totalLinesSaveable === 1 ? 'line' : 'lines'}` : `预计可省 ${totalLinesSaveable} 行`),
    skillPrefixPollutions.length && (isEn ? `${skillPrefixPollutions.length} skill prefixes` : `${skillPrefixPollutions.length} 项技能可清洗`),
  ].filter(Boolean).join(' · ');

  function resolveEffectiveBulletText(
    section: WidowLineCandidate['section'],
    parentId: string,
    bulletId: string,
    baseText: string,
  ): string {
    if (doc.locale === 'en-US') {
      const translated = doc.enTranslation?.[section]?.[parentId]?.bullets?.[bulletId];
      if (typeof translated === 'string' && translated.trim().length > 0) {
        return translated;
      }
    }
    return baseText;
  }

  const [tighteningNotice, setTighteningNotice] = useState<string | null>(null);

  useEffect(() => {
    setTighteningNotice(null);
  }, [doc.id]);

  function applyBulletEdit(
    section: WidowLineCandidate['section'],
    bulletId: string,
    originalText: string,
    nextText?: string,
  ) {
    if (!onChangeDocument) return;
    if (!nextText || nextText === originalText) {
      setTighteningNotice(
        isEn
          ? 'Could not apply tightening: no matching wording update available.'
          : '未能生成有效的精炼改动，请刷新或前往编辑器微调。',
      );
      return;
    }
    const nowIso = new Date().toISOString();

    // Preserve Chinese base bullets and lock the English block when editing an English overlay in en-US mode
    if (doc.locale === 'en-US' && doc.enTranslation) {
      const enParent = doc[section].find((item) => {
        const translated = doc.enTranslation?.[section]?.[item.id]?.bullets?.[bulletId];
        return (
          translated === originalText ||
          (typeof translated === 'string' && translated.trim() === originalText.trim())
        );
      });
      if (enParent) {
        setTighteningNotice(null);
        const blockPrefix = section === 'experience' ? 'exp' : 'proj';
        const nextDoc = applyManualEnglishOverlayEdit(
          doc,
          `${blockPrefix}:${enParent.id}`,
          (overlay) => {
            const existingSectionMap = overlay[section] ?? {};
            const existingParentEntry = existingSectionMap[enParent.id] ?? {};
            const existingBullets = existingParentEntry.bullets ?? {};
            return {
              ...overlay,
              [section]: {
                ...existingSectionMap,
                [enParent.id]: {
                  ...existingParentEntry,
                  bullets: {
                    ...existingBullets,
                    [bulletId]: nextText,
                  },
                },
              },
            };
          },
        );
        onChangeDocument(nextDoc);
        return;
      }

      // Only fall back to base bullet when the overlay truly has no translation for this bulletId
      const fallbackParent = doc[section].find((item) => {
        const hasOverlayBullet = Boolean(
          doc.enTranslation?.[section]?.[item.id]?.bullets?.[bulletId]?.trim(),
        );
        return (
          !hasOverlayBullet &&
          item.bullets.some((bullet) => bullet.id === bulletId && bullet.text === originalText)
        );
      });
      if (!fallbackParent) {
        setTighteningNotice(
          isEn
            ? 'Could not match the target English bullet (source may have changed). Please review in Editor.'
            : '未匹配到对应的英文要点文本（可能已被修改），请刷新或前往编辑器核对。',
        );
        return;
      }
      setTighteningNotice(null);
      const nextItems = doc[section].map((item) =>
        item === fallbackParent
          ? {
              ...item,
              bullets: item.bullets.map((bullet) =>
                bullet.id === bulletId && bullet.text === originalText
                  ? { ...bullet, text: nextText }
                  : bullet,
              ),
            }
          : item,
      );
      onChangeDocument({ ...doc, [section]: nextItems, updatedAt: nowIso });
      return;
    }

    const parent = doc[section].find(({ bullets }) => bullets.some(
      (bullet) => bullet.id === bulletId && bullet.text === originalText,
    ));
    if (!parent) {
      setTighteningNotice(
        isEn
          ? 'Could not match the target bullet (source may have changed).'
          : '未匹配到对应的要点原文（可能已被修改）。',
      );
      return;
    }
    setTighteningNotice(null);
    const nextItems = doc[section].map((item) => item === parent ? {
      ...item,
      bullets: item.bullets.map((bullet) => bullet.id === bulletId && bullet.text === originalText
        ? { ...bullet, text: nextText }
        : bullet),
    } : item);
    onChangeDocument({ ...doc, [section]: nextItems, updatedAt: nowIso });
  }

  function applySkillCleanup() {
    if (!onChangeDocument) return;
    if (doc.locale === 'en-US' && doc.enTranslation) {
      let nextDoc = doc;
      let didChange = false;
      let baseSkillsUpdated = false;
      const nextBaseSkills = [...doc.skills];

      doc.skills.forEach((group, idx) => {
        const replacements = new Map(
          skillPrefixPollutions
            .filter(({ groupId }) => groupId === group.id)
            .map(({ rawItem, cleanedItem }) => [rawItem, cleanedItem]),
        );
        if (!replacements.size) return;

        const enItems = nextDoc.enTranslation?.skills?.[group.id]?.items;
        const nonEmptyEnItems = enItems?.filter((item) => item.trim()) ?? [];
        if (nonEmptyEnItems.length > 0) {
          const cleanedEnItems = [
            ...new Set(nonEmptyEnItems.map((item) => replacements.get(item) ?? item)),
          ];
          if (
            cleanedEnItems.length !== nonEmptyEnItems.length ||
            cleanedEnItems.some((item, i) => item !== nonEmptyEnItems[i])
          ) {
            didChange = true;
            nextDoc = applyManualEnglishOverlayEdit(
              nextDoc,
              `skill:${group.id}`,
              (overlay) => {
                const existingSkillGroup = overlay.skills?.[group.id] ?? {};
                return {
                  ...overlay,
                  skills: {
                    ...overlay.skills,
                    [group.id]: {
                      ...existingSkillGroup,
                      category: existingSkillGroup.category?.trim()
                        ? existingSkillGroup.category
                        : group.category,
                      items: cleanedEnItems,
                    },
                  },
                };
              },
            );
          }
        } else {
          const cleanedBaseItems = [
            ...new Set(group.items.map((item) => replacements.get(item) ?? item)),
          ];
          if (
            cleanedBaseItems.length !== group.items.length ||
            cleanedBaseItems.some((item, i) => item !== group.items[i])
          ) {
            didChange = true;
            baseSkillsUpdated = true;
            nextBaseSkills[idx] = { ...group, items: cleanedBaseItems };
          }
        }
      });

      if (!didChange) {
        setTighteningNotice(
          isEn
            ? 'No matching English skill items found to clean.'
            : '未匹配到待清理的英文技能项。',
        );
        return;
      }
      setTighteningNotice(null);
      onChangeDocument(
        baseSkillsUpdated
          ? { ...nextDoc, skills: nextBaseSkills, updatedAt: new Date().toISOString() }
          : nextDoc,
      );
      return;
    }

    const skills = doc.skills.map((group) => {
      const replacements = new Map(skillPrefixPollutions
        .filter(({ groupId }) => groupId === group.id)
        .map(({ rawItem, cleanedItem }) => [rawItem, cleanedItem]));
      if (!replacements.size) return group;
      return { ...group, items: [...new Set(group.items.map((item) => replacements.get(item) ?? item))] };
    });
    setTighteningNotice(null);
    onChangeDocument({ ...doc, skills, updatedAt: new Date().toISOString() });
  }

  return (
    <Accordion variant="separated">
      <AccordionItem
        id="prose-tightening"
        title={isEn ? 'Prose tightening · Repeated verbs and widow lines' : '文风精炼 · 同质动词与孤行省行'}
        description={counts || (isEn ? 'No tightening suggestions' : '暂未发现可精炼的条目')}
        headingLevel={4}
        icon={RiScissorsCutLine}
        className="rounded-3xl bg-background-primary-default"
      >
        <div className="flex flex-col gap-4">
          {tighteningNotice ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-status-orange-text/30 bg-status-orange-background/40 px-3 py-2 text-caption-1-medium text-status-orange-text"
            >
              <RiAlertLine className="size-4 shrink-0" aria-hidden />
              <span>{tighteningNotice}</span>
            </div>
          ) : null}
          {widowCandidates.length > 0 && (
            <section className="flex flex-col gap-2">
              <h5 className="text-body-2-semibold text-text-primary">{isEn ? 'Widow lines' : '孤行省行猎手'}</h5>
              <ul className="flex flex-col gap-2">
                {widowCandidates.map((candidate) => (
                  <li key={`${candidate.section}:${candidate.bulletId}`} className="flex flex-col items-start gap-2 rounded-xl border border-separator-border bg-background-secondary-default p-3">
                    <div className="flex w-full flex-wrap items-center justify-between gap-1.5">
                      <p className="text-caption-1-medium text-text-secondary">{candidate.parentTitle}</p>
                      <div className="flex flex-wrap items-center gap-1">
                        <Chip color="cyan" variant="caption" className="tabular-nums">
                          {isEn
                            ? `-${candidate.linesSaved} ${candidate.linesSaved === 1 ? 'line' : 'lines'}`
                            : `省 ${candidate.linesSaved} 行`}
                        </Chip>
                        {(candidate.estimatedScoreDelta ?? 0) > 0 ? (
                          <Chip
                            color="lime"
                            variant="caption"
                            className="tabular-nums"
                            data-testid="prose-score-delta-badge"
                          >
                            {isEn
                              ? `+${candidate.estimatedScoreDelta} pts`
                              : `+${candidate.estimatedScoreDelta} 分`}
                          </Chip>
                        ) : null}
                      </div>
                    </div>
                    <p className="text-caption-1-semibold text-status-lime-text">
                      {isEn
                        ? `Last line ≈ ${candidate.excessCharsOnLastLine} character widths · Estimated savings ${candidate.linesSaved} ${candidate.linesSaved === 1 ? 'line' : 'lines'}`
                        : `末行仅余 ${candidate.excessCharsOnLastLine} 字 · 一键精简预计省 ${candidate.linesSaved} 整行`}
                    </p>
                    <p
                      title={
                        isEn
                          ? 'Diff = word-level before/after comparison; Risk Guard = anti-fabrication truthfulness guardrail'
                          : 'Diff = 修改前后逐词对照；Risk Guard = 真实性防编造护栏'
                      }
                      className="text-caption-2-medium text-text-tertiary"
                    >
                      {isEn
                        ? 'Before / after comparison (Diff · red removed, green added · Risk Guard verified)'
                        : '修改前后对照（Diff · 红删绿增，经真实性护栏 Risk Guard 核验）'}
                    </p>
                    <p dir="auto" lang={doc.locale} className="whitespace-pre-wrap break-words text-body-2-regular text-text-primary">
                      {candidate.diffTokens.map(({ type, value }, index) => type === 'removed' ? (
                        <del key={index} className="rounded-md bg-status-rose-background text-status-rose-text">{value}</del>
                      ) : type === 'added' ? (
                        <ins key={index} className="rounded-md bg-status-lime-background text-status-lime-text no-underline">{value}</ins>
                      ) : <React.Fragment key={index}>{value}</React.Fragment>)}
                    </p>
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiScissorsCutLine}
                      disabled={!onChangeDocument || !candidate.riskClean}
                      onClick={() => applyBulletEdit(candidate.section, candidate.bulletId, candidate.originalText, candidate.tightenedText)}
                    >
                      {isEn ? 'Apply tightening' : '一键精简'}
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {repeatedVerbClusters.length > 0 && (
            <section className="flex flex-col gap-2">
              <h5 className="text-body-2-semibold text-text-primary">{isEn ? 'Repeated verbs' : '重复动词热力分流'}</h5>
              {repeatedVerbClusters.map((cluster) => (
                <div key={cluster.verb} className="flex flex-col items-start gap-2 rounded-xl border border-separator-border p-3">
                  <Chip color={cluster.ratio >= 0.5 ? 'rose' : 'orange'} variant="caption">
                    {isEn ? `“${cluster.verb}” starts ${cluster.count} bullets` : `「${cluster.verb}」重复 ${cluster.count} 次`}
                  </Chip>
                  <ul className="w-full divide-y divide-separator-border">
                    {cluster.occurrences.map((occurrence) => {
                      const parentItem = doc[occurrence.section].find((item) =>
                        item.bullets.some(({ id }) => id === occurrence.bulletId),
                      );
                      const bullet = parentItem?.bullets.find(({ id }) => id === occurrence.bulletId);
                      if (!parentItem || !bullet) return null;
                      const displayedText = resolveEffectiveBulletText(
                        occurrence.section,
                        parentItem.id,
                        bullet.id,
                        bullet.text,
                      );
                      return (
                        <li key={`${occurrence.section}:${occurrence.bulletId}`} className="flex flex-col gap-1 py-2">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <p className="text-caption-1-medium text-text-secondary">{occurrence.parentTitle}</p>
                            {(occurrence.estimatedScoreDelta ?? 0) > 0 ? (
                              <Chip
                                color="lime"
                                variant="caption"
                                className="tabular-nums"
                                data-testid="prose-score-delta-badge"
                              >
                                {isEn
                                  ? `+${occurrence.estimatedScoreDelta} pts`
                                  : `+${occurrence.estimatedScoreDelta} 分`}
                              </Chip>
                            ) : null}
                          </div>
                          <p dir="auto" lang={doc.locale} className="break-words text-body-2-regular text-text-primary">{displayedText}</p>
                          <div className="flex flex-wrap gap-1">
                            {occurrence.recommendedAlternatives.length > 0 ? (
                              occurrence.recommendedAlternatives.map((alternative) => (
                                <Button
                                  key={alternative}
                                  variant="secondary"
                                  size="xs"
                                  className="rounded-full"
                                  disabled={!onChangeDocument}
                                  onClick={() =>
                                    applyBulletEdit(
                                      occurrence.section,
                                      bullet.id,
                                      displayedText,
                                      replaceResumeOpeningVerb(displayedText, alternative),
                                    )
                                  }
                                >
                                  {alternative}
                                </Button>
                              ))
                            ) : onLocateIssue ? (
                              <Button
                                variant="secondary"
                                size="xs"
                                trailingIcon={RiArrowRightUpLine}
                                onClick={() =>
                                  onLocateIssue({
                                    section: occurrence.section,
                                    itemId: parentItem.id,
                                    bulletId: occurrence.bulletId,
                                  })
                                }
                              >
                                {isEn ? 'Locate & rewrite' : '定位改写'}
                              </Button>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </section>
          )}

          {skillPrefixPollutions.length > 0 && (
            <section className="flex flex-col items-start gap-2 border-t border-separator-border pt-3">
              <div className="space-y-0.5">
                <h5 className="text-body-2-semibold text-text-primary">{isEn ? 'Skill prefixes' : '技能栏前缀清洗'}</h5>
                <p
                  title={isEn ? 'ATS = Applicant Tracking System automated screener' : 'ATS = 招聘系统自动筛查与关键词解析'}
                  className="text-caption-1-regular text-text-tertiary"
                >
                  {isEn
                    ? 'Remove proficiency prefixes so recruiting screeners (ATS) match core skill names cleanly.'
                    : '移除「精通/熟悉」等前缀，方便招聘系统机筛兼容（ATS）直接命中核心技能词。'}
                </p>
              </div>
              <ul className="flex flex-col gap-1 text-body-2-regular text-text-secondary">
                {skillPrefixPollutions.map(({ groupId, category, rawItem, cleanedItem }, index) => (
                  <li key={`${groupId}:${index}`}>
                    {category && <><bdi>{category}</bdi> · </>}
                    <del><bdi>{rawItem}</bdi></del> <span aria-hidden>→</span>{' '}
                    <bdi className="text-text-primary">{cleanedItem}</bdi>
                  </li>
                ))}
              </ul>
              <Button variant="secondary" size="xs" disabled={!onChangeDocument} onClick={applySkillCleanup}>
                {isEn ? 'Clean ATS skill labels' : '一键还原纯净 ATS 技能词'}
              </Button>
            </section>
          )}
        </div>
      </AccordionItem>
    </Accordion>
  );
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
  onChangeDocument,
  previewTemplateId,
  onInsertCoachedBullet,
  masterDocument,
  byokConfig,
  canUseInterviewPrep = false,
  onUpdateVerifiedFacts,
  onAdoptKeyword,
  onUpdateInterviewPrep,
  onOpenByokModal,
}) => {
  const uiLocale: UiLocale = useOptionalI18n()?.locale ?? 'zh-CN';
  const isEn = uiLocale === 'en-US';
  const coachTabLabels = COACH_TAB_LABELS[uiLocale];
  const methodologySpecs = useMemo(() => getMethodologySpecs(uiLocale), [uiLocale]);
  const effectiveAudit = useMemo(
    () =>
      isEn && audit.dimensions.some((d) => /[\u4e00-\u9fff]/.test(d.label))
        ? auditResumeDocument(doc, { uiLocale: 'en-US' })
        : audit,
    [audit, doc, isEn],
  );

  const [clinicView, setClinicView] = useState<ClinicTabKey>('audit');
  const [showExamples, setShowExamples] = useState(false);
  const [selectedFramework, setSelectedFramework] = useState<MethodologyFramework>(
    effectiveAudit.recommendedMethodology || 'XYZ',
  );
  const [coachInputs, setCoachInputs] = useState<Record<string, string>>({});
  const [insertedToast, setInsertedToast] = useState<string>('');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tab 1: JD gap highlighter & 3-question fact elicitation state (restored from doc-scoped cache!)
  const [jdGapExpanded, setJdGapExpanded] = useState(true);
  const [jdFullCompareExpanded, setJdFullCompareExpanded] = useState(false);
  const [adoptedKeywords, setAdoptedKeywords] = useState<string[]>([]);
  const [followUpAnswers, setFollowUpAnswers] = useState<Record<string, string>>({});
  const [skippedQuestionIds, setSkippedQuestionIds] = useState<string[]>(
    () => skippedQuestionsCache.get(doc.id) ?? [],
  );
  const [lastSavedFactId, setLastSavedFactId] = useState<string | null>(null);
  const [localVerifiedFacts, setLocalVerifiedFacts] = useState<VerifiedFact[]>(
    () => doc.verifiedFacts || [],
  );

  // Tab 3: Read-only advisory consult state (restored from doc-scoped cache across tab switches!)
  const [advisoryQuestion, setAdvisoryQuestion] = useState('');
  const [advisoryLoading, setAdvisoryLoading] = useState(false);
  const [advisoryError, setAdvisoryError] = useState<string | null>(null);
  const [advisoryResult, setAdvisoryResult] = useState<AdvisoryConsultResult | null>(
    () => advisoryResultCache.get(doc.id) ?? null,
  );
  const advisoryAbortRef = useRef<AbortController | null>(null);
  const advisoryReqSeqRef = useRef(0);

  // Tab 4: Interview prep pack state
  const [localInterviewPack, setLocalInterviewPack] = useState<InterviewPrepPack | null>(
    () => doc.interviewPrep || null,
  );
  const [interviewLoading, setInterviewLoading] = useState(false);
  const [interviewError, setInterviewError] = useState<string | null>(null);
  const [interviewErrorMissingKey, setInterviewErrorMissingKey] = useState(false);
  const [interviewSourceTag, setInterviewSourceTag] = useState<'byok' | 'local' | null>(null);
  const interviewAbortRef = useRef<AbortController | null>(null);
  const interviewReqSeqRef = useRef(0);
  const activeDocIdRef = useRef<string>(doc.id);
  activeDocIdRef.current = doc.id;
  const latestDocRef = useRef<ResumeDocument>(doc);
  latestDocRef.current = doc;
  const onUpdateInterviewPrepRef = useRef(onUpdateInterviewPrep);
  onUpdateInterviewPrepRef.current = onUpdateInterviewPrep;

  useEffect(() => {
    setSelectedFramework(audit.recommendedMethodology || 'XYZ');
  }, [audit.recommendedMethodology]);

  // Restore doc-specific cached state when switching documents instead of wiping cached consults
  useEffect(() => {
    advisoryReqSeqRef.current += 1;
    interviewReqSeqRef.current += 1;
    advisoryAbortRef.current?.abort();
    advisoryAbortRef.current = null;
    interviewAbortRef.current?.abort();
    interviewAbortRef.current = null;
    setAdvisoryLoading(false);
    setInterviewLoading(false);
    setAdoptedKeywords([]);
    setFollowUpAnswers({});
    setLastSavedFactId(null);
    setSkippedQuestionIds(skippedQuestionsCache.get(doc.id) ?? []);
    setLocalVerifiedFacts(doc.verifiedFacts || []);
    setLocalInterviewPack(doc.interviewPrep || null);
    setAdvisoryResult(advisoryResultCache.get(doc.id) ?? null);
    setAdvisoryError(null);
    setInterviewError(null);
    setInterviewErrorMissingKey(false);
    setInterviewSourceTag(null);
    setJdFullCompareExpanded(false);
  }, [doc.id]);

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
        label: isEn
          ? `Experience #${i + 1} · ${e.company || 'Untitled Company'}`
          : `工作经历 #${i + 1} · ${e.company || '未命名公司'}`,
      })),
      ...doc.projects.map((p, i) => ({
        key: `projects:${p.id}`,
        section: 'projects' as const,
        id: p.id,
        label: isEn
          ? `Project #${i + 1} · ${p.name || 'Untitled Project'}`
          : `项目经历 #${i + 1} · ${p.name || '未命名项目'}`,
      })),
    ],
    [doc.experience, doc.projects, isEn],
  );

  const [selectedTargetKey, setSelectedTargetKey] = useState<string>(
    () => targetChoices[0]?.key || '',
  );

  useEffect(() => {
    if (!targetChoices.some((c) => c.key === selectedTargetKey)) {
      setSelectedTargetKey(targetChoices[0]?.key || '');
    }
  }, [targetChoices, selectedTargetKey]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      advisoryReqSeqRef.current += 1;
      interviewReqSeqRef.current += 1;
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
      jdGapReport.injectableFromMaster,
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
    () => buildContextualFollowUpQuestions(doc, effectiveAudit, { uiLocale }),
    [doc, effectiveAudit, uiLocale],
  );

  const visibleFollowUpQuestions = useMemo(() => {
    const savedQuestionSet = new Set(verifiedFacts.map((f) => f.question));
    const skippedSet = new Set(skippedQuestionIds);
    return followUpQuestions.filter(
      (q) => !skippedSet.has(q.id) && !savedQuestionSet.has(q.question),
    );
  }, [followUpQuestions, skippedQuestionIds, verifiedFacts]);

  const hasAnyCoachInput = Object.values(coachInputs).some((v) => v.trim().length > 0);
  const liveDraft = composeCoachingDraft(
    selectedFramework,
    coachInputs,
    isEn ? 'en-US' : doc.locale,
  );

  const handleInsertDraft = () => {
    const target = targetChoices.find((c) => c.key === selectedTargetKey);
    if (!target || !hasAnyCoachInput) return;
    const tag: 'XYZ' | 'STAR' | 'CAR' =
      selectedFramework === 'ATS' ? 'XYZ' : selectedFramework;
    onInsertCoachedBullet({ section: target.section, id: target.id }, liveDraft, tag);
    setCoachInputs({});
    setInsertedToast(
      isEn
        ? `Added to "${target.label}". Open Editor to fine-tune.`
        : `已追加至「${target.label}」末尾，可前往编辑微调。`,
    );
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setInsertedToast(''), 3500);
  };

  const commitVerifiedFacts = (nextFacts: VerifiedFact[]) => {
    setLocalVerifiedFacts(nextFacts);
    onUpdateVerifiedFacts?.(nextFacts);
  };

  const handleSkipFollowUpQuestion = (questionId: string) => {
    setSkippedQuestionIds((prev) => {
      if (prev.includes(questionId)) return prev;
      const next = [...prev, questionId];
      skippedQuestionsCache.set(doc.id, next);
      return next;
    });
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
    setLastSavedFactId(nextFact.id);
    setFollowUpAnswers((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });
  };

  const handleDeleteVerifiedFact = (factId: string) => {
    if (lastSavedFactId === factId) setLastSavedFactId(null);
    commitVerifiedFacts(verifiedFacts.filter((f) => f.id !== factId));
  };

  const handleAdoptMasterKeyword = (keyword: string) => {
    onAdoptKeyword?.(keyword);
    setAdoptedKeywords((prev) => (prev.includes(keyword) ? prev : [...prev, keyword]));
  };

  const handleRunAdvisoryConsult = async (customPrompt?: string) => {
    const query = (customPrompt ?? advisoryQuestion).trim();
    if (!hasUsableByok(byokConfig)) {
      setAdvisoryError(
        isEn
          ? 'No usable BYOK model key configured. Configure a model key before running read-only advisory.'
          : '尚未配置可用的 BYOK 模型 Key，请先前往配置 BYOK 模型密钥后再发起只读咨询。',
      );
      return;
    }
    advisoryAbortRef.current?.abort();
    const requestId = ++advisoryReqSeqRef.current;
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
      if (
        controller.signal.aborted ||
        requestId !== advisoryReqSeqRef.current ||
        activeDocIdRef.current !== startDocId
      ) {
        return;
      }
      advisoryResultCache.set(startDocId, result);
      setAdvisoryResult(result);
    } catch (err) {
      if (
        requestId !== advisoryReqSeqRef.current ||
        activeDocIdRef.current !== startDocId
      ) {
        return;
      }
      if (controller.signal.aborted) {
        setAdvisoryError(isEn ? 'Read-only advisory request aborted.' : '已中止本次只读咨询请求。');
      } else {
        const formatted = formatClinicOnlineError(err, 'advisory', isEn);
        setAdvisoryError(formatted.message);
      }
    } finally {
      if (requestId === advisoryReqSeqRef.current && advisoryAbortRef.current === controller) {
        advisoryAbortRef.current = null;
        setAdvisoryLoading(false);
      }
    }
  };

  const handleAbortAdvisory = () => {
    advisoryReqSeqRef.current += 1;
    advisoryAbortRef.current?.abort();
    advisoryAbortRef.current = null;
    setAdvisoryLoading(false);
    setAdvisoryError(isEn ? 'Read-only advisory request aborted.' : '已中止本次只读咨询请求。');
  };

  const commitInterviewPack = (pack: InterviewPrepPack, source: 'byok' | 'local') => {
    setLocalInterviewPack(pack);
    setInterviewSourceTag(source);
    onUpdateInterviewPrepRef.current?.(pack);
  };

  const handleGenerateOfflineInterviewPack = () => {
    interviewReqSeqRef.current += 1;
    interviewAbortRef.current?.abort();
    interviewAbortRef.current = null;
    setInterviewLoading(false);
    setInterviewError(null);
    setInterviewErrorMissingKey(false);
    const forcedList = Array.from(
      new Set([...adoptedKeywords, ...(jdGapReport?.buriedKeywords.slice(0, 3) || [])]),
    );
    const enginePack = buildLocalInterviewPrepPack(doc, effectiveAudit, forcedList, { uiLocale });
    const targetRole = doc.targetRole.trim() || doc.basics.headline.trim() || (isEn ? 'Target Role' : '目标岗位');
    commitInterviewPack(adaptEnginePackToSchemaPack(enginePack, targetRole, isEn), 'local');
  };

  const handleGenerateByokInterviewPack = async () => {
    if (!canUseInterviewPrep) {
      onOpenUpgradeModal();
      return;
    }
    if (!hasUsableByok(byokConfig)) {
      setInterviewErrorMissingKey(true);
      setInterviewError(
        isEn
          ? 'No usable BYOK model key configured. Please configure your BYOK key first, or use the offline fallback bank.'
          : '尚未配置可用的 BYOK 模型 Key，请先前往配置 BYOK 模型密钥后再调用 AI 生成，或点击「使用离线保底题库」。',
      );
      return;
    }
    interviewAbortRef.current?.abort();
    const requestId = ++interviewReqSeqRef.current;
    const controller = new AbortController();
    interviewAbortRef.current = controller;
    const startDocId = doc.id;
    setInterviewLoading(true);
    setInterviewError(null);
    setInterviewErrorMissingKey(false);
    try {
      const forcedList = Array.from(
        new Set([...adoptedKeywords, ...(jdGapReport?.buriedKeywords.slice(0, 4) || [])]),
      );
      const enginePack = await generateInterviewPrepPackWithByok({
        config: byokConfig!,
        doc,
        audit: effectiveAudit,
        verifiedFacts: verifiedFacts.map((f) => f.answer),
        forcedKeywords: forcedList,
        signal: controller.signal,
      });
      if (
        controller.signal.aborted ||
        requestId !== interviewReqSeqRef.current ||
        activeDocIdRef.current !== startDocId
      ) {
        return;
      }
      const currentDoc = latestDocRef.current;
      const targetRole =
        currentDoc.targetRole.trim() ||
        currentDoc.basics.headline.trim() ||
        (isEn ? 'Target Role' : '目标岗位');
      commitInterviewPack(adaptEnginePackToSchemaPack(enginePack, targetRole, isEn), 'byok');
    } catch (err) {
      if (
        requestId !== interviewReqSeqRef.current ||
        activeDocIdRef.current !== startDocId
      ) {
        return;
      }
      if (controller.signal.aborted) {
        setInterviewErrorMissingKey(false);
        setInterviewError(isEn ? 'Interview prep generation aborted.' : '已中止面试弹药库生成请求。');
      } else {
        const formatted = formatClinicOnlineError(err, 'interview', isEn);
        setInterviewErrorMissingKey(formatted.isMissingKey);
        setInterviewError(formatted.message);
      }
    } finally {
      if (requestId === interviewReqSeqRef.current && interviewAbortRef.current === controller) {
        interviewAbortRef.current = null;
        setInterviewLoading(false);
      }
    }
  };

  const handleAbortInterview = () => {
    interviewReqSeqRef.current += 1;
    interviewAbortRef.current?.abort();
    interviewAbortRef.current = null;
    setInterviewLoading(false);
    setInterviewErrorMissingKey(false);
    setInterviewError(isEn ? 'Interview prep generation aborted.' : '已中止面试弹药库生成请求。');
  };

  const displayedStrategySummary = useMemo(() => {
    const raw = effectiveAudit.appliedStrategySummary;
    if (!isEn || !/[\u4e00-\u9fff]/.test(raw)) return raw;
    return raw
      .replace(/企业级\s*AI\s*\/\s*SaaS/g, 'Enterprise AI / SaaS')
      .replace(/\s*\([^)]*[\u4e00-\u9fff][^)]*\)/g, '');
  }, [effectiveAudit.appliedStrategySummary, isEn]);

  const scoreDelta =
    typeof baselineScore === 'number' ? effectiveAudit.overallScore - baselineScore : null;

  const tabButtonClass = (active: boolean) =>
    cx(
      'h-8 rounded-xl px-2',
      active
        ? 'bg-background-primary-default text-text-primary shadow-xs ring-1 ring-border-button-default hover:bg-background-primary-default active:bg-background-primary-default'
        : 'bg-transparent text-text-secondary hover:bg-background-primary-default/60 hover:text-text-primary active:bg-background-primary-default/80',
    );

  return (
    <div className="space-y-3">
      {/* Top 4-Tab Navigation: 6D Audit / Methodology Coach / Read-only Advisory / Interview Prep */}
      <div className="grid grid-cols-2 gap-1 rounded-2xl border border-separator-border bg-background-tertiary-default/65 p-1 sm:grid-cols-4">
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={clinicView === 'audit'}
          leadingIcon={RiPulseLine}
          onClick={() => setClinicView('audit')}
          className={tabButtonClass(clinicView === 'audit')}
        >
          {isEn ? `6D Audit (${effectiveAudit.overallScore})` : `6 维体检（${effectiveAudit.overallScore}）`}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={clinicView === 'coach'}
          leadingIcon={RiBookOpenLine}
          onClick={() => setClinicView('coach')}
          className={tabButtonClass(clinicView === 'coach')}
        >
          {isEn ? 'Bullet Coach' : '造句工坊'}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={clinicView === 'advisory'}
          leadingIcon={RiMessage3Line}
          onClick={() => setClinicView('advisory')}
          className={tabButtonClass(clinicView === 'advisory')}
        >
          {isEn
            ? advisoryResult
              ? 'Advisory · Ready'
              : 'Advisory'
            : advisoryResult
              ? '只读咨询 · 已存'
              : '只读咨询'}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={clinicView === 'interview'}
          leadingIcon={RiUserVoiceLine}
          onClick={() => setClinicView('interview')}
          className={tabButtonClass(clinicView === 'interview')}
        >
          {isEn ? 'Interview Prep' : '面试弹药库'}
        </Button>
      </div>

      {clinicView === 'audit' ? (
        <div className="space-y-3">
          <HardGateReadinessCard
            doc={doc}
            uiLocale={uiLocale}
            onLocateSection={
              onLocateIssue
                ? (section) => {
                    if (section.startsWith('extension:')) {
                      onLocateIssue({ section: 'education', itemId: section });
                      return;
                    }
                    const validSections: ReadonlyArray<AuditTargetRef['section']> = [
                      'target',
                      'basics',
                      'experience',
                      'projects',
                      'skills',
                      'education',
                      'layout',
                    ];
                    const targetSection = validSections.includes(
                      section as AuditTargetRef['section'],
                    )
                      ? (section as AuditTargetRef['section'])
                      : 'basics';
                    onLocateIssue({ section: targetSection });
                  }
                : undefined
            }
          />

          <section
            data-testid="clinic-overall-score-card"
            className="rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator-border pb-3">
              <div className="flex items-center gap-3">
                <div
                  className={cx(
                    'flex size-11 items-center justify-center rounded-2xl font-mono text-title-3-semibold tabular-nums',
                    effectiveAudit.overallScore >= 85
                      ? 'bg-status-lime-background text-status-lime-text'
                      : effectiveAudit.overallScore >= 72
                        ? 'bg-status-blue-background text-status-blue-text'
                        : 'bg-status-orange-background text-status-orange-text',
                  )}
                >
                  {effectiveAudit.overallScore}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-body-medium text-text-primary">
                      {isEn ? `Résumé Audit (Grade ${effectiveAudit.grade})` : `简历体检（${effectiveAudit.grade} 级）`}
                    </h3>
                    {scoreDelta !== null ? (
                      <Chip
                        color={scoreDelta >= 0 ? 'lime' : 'orange'}
                        variant="caption"
                      >
                        {isEn
                          ? `vs baseline ${baselineScore} (${scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta})`
                          : `较基线 ${baselineScore} 分 ${scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta}`}
                      </Chip>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-caption-1-regular text-text-tertiary">
                    {displayedStrategySummary}
                  </p>
                  <p
                    title={
                      isEn
                        ? 'ATS = automated screener compatibility · Diff = before/after comparison · Risk Guard = anti-fabrication guardrail'
                        : 'ATS = 机筛兼容 · Diff = 修改前后对照 · Risk Guard = 真实性护栏'
                    }
                    className="mt-1 text-caption-2-medium text-text-secondary"
                  >
                    {isEn
                      ? 'Screener fit (ATS) & phrasing score · Polishing shows before/after comparison (Diff) under truthfulness guardrail (Risk Guard).'
                      : '表达与机筛兼容（ATS）评分 · 精修时提供修改前后对照（Diff）与真实性护栏（Risk Guard），绝不编造数字。'}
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
                  {canExportAuditReport
                    ? isEn
                      ? 'Export report'
                      : '导出报告'
                    : isEn
                      ? 'Report Pro'
                      : '报告 Pro'}
                </Button>
                {canUseBatchRewrite ? (
                  <Button
                    variant="primary"
                    size="xs"
                    disabled={isBatchRunning}
                    leadingIcon={RiSparkling2Line}
                    onClick={() => onRunBatchRewrite('full')}
                  >
                    {isBatchRunning
                      ? isEn
                        ? 'Polishing…'
                        : '精修中…'
                      : isEn
                        ? 'Batch Polish'
                        : '全篇精修'}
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
                      {isBatchRunning
                        ? isEn
                          ? 'Polishing…'
                          : '精修中…'
                        : isEn
                          ? 'Try 3 bullets'
                          : '试修 3 条'}
                    </Button>
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiVipCrownLine}
                      onClick={onOpenUpgradeModal}
                    >
                      {isEn ? 'Upgrade Pro' : '升级 Pro'}
                    </Button>
                  </>
                )}
              </div>
            </div>

            {/* 6 Dimension Compact Meters (unified dim.score aligned with overallScore, /ats, and Markdown export) */}
            <div className="mt-3.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {effectiveAudit.dimensions.map((dim) => {
                const hasJdGap =
                  dim.key === 'jdAlignment' && Boolean(jdGapReport?.hasTargetJd);
                const isQuantDim = dim.key === 'quantification';
                const displayScore = dim.score;
                const compactDimLabel =
                  dim.key === 'ats'
                    ? isEn
                      ? 'ATS Structure'
                      : 'ATS 结构完整'
                    : dim.key === 'quantification' && isEn
                      ? 'Quantified Impact'
                      : dim.label;
                const displayValueLabel = isEn
                  ? `${dim.score} pts`
                  : `${dim.score} 分`;
                const displaySummary = hasJdGap
                  ? isEn
                    ? `Hit ${jdGapReport!.matchedKeywords.length}/${jdGapReport!.extractedKeywords.length} (${jdGapReport!.matchRate}%) · ${jdGapReport!.provenKeywords.length} proven`
                    : `命中 ${jdGapReport!.matchedKeywords.length}/${jdGapReport!.extractedKeywords.length}（${jdGapReport!.matchRate}%）· 经历实证 ${jdGapReport!.provenKeywords.length} 项`
                  : isQuantDim && typeof dim.rawPercent === 'number' && typeof dim.targetPercent === 'number'
                    ? isEn
                      ? `Raw metric rate ${dim.rawPercent}% (${dim.quantifiedCount ?? 0}/${dim.totalCount ?? 0}) · Target ≥ ${dim.targetPercent}% · ${dim.score} pts`
                      : `原始量化率 ${dim.rawPercent}%（${dim.quantifiedCount ?? 0}/${dim.totalCount ?? 0} 条）· 目标 ≥ ${dim.targetPercent}% · 折合 ${dim.score} 分`
                    : dim.summary;

                return (
                  <div
                    key={dim.key}
                    title={
                      dim.key === 'ats'
                        ? isEn
                          ? `Screener compatibility (ATS): ${displaySummary}`
                          : `机筛兼容（ATS）：${displaySummary}`
                        : displaySummary
                    }
                    className="rounded-xl border border-separator-border bg-background-secondary-default/70 px-3 py-2.5"
                  >
                    <Meter
                      label={compactDimLabel}
                      value={displayScore}
                      minValue={0}
                      maxValue={100}
                      valueLabel={displayValueLabel}
                      size="sm"
                      className="[&>div:first-child]:gap-1.5"
                      tone={
                        displayScore >= 85
                          ? 'success'
                          : displayScore >= 70
                            ? 'accent'
                            : 'warning'
                      }
                      description={isQuantDim || hasJdGap || displayScore < 85 ? displaySummary : undefined}
                    />
                  </div>
                );
              })}
            </div>

            {/* Clickable Actionable Checklist with Direct Navigation */}
            {effectiveAudit.actionableChecklist.length > 0 ? (
              <div className="mt-4 space-y-2">
                <h4 className="text-caption-1-semibold text-text-tertiary">
                  {isEn
                    ? `Actionable Fixes (${effectiveAudit.actionableChecklist.length})`
                    : `待优化项（${effectiveAudit.actionableChecklist.length}）`}
                </h4>
                {effectiveAudit.actionableChecklist.map((item) => (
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
                                : 'text-text-tertiary',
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
                        {isEn ? 'Locate fix' : '定位修复'}
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-4 flex items-center gap-2 rounded-2xl border border-status-lime-text/25 bg-status-lime-background/50 p-3 text-body-2-medium text-status-lime-text">
                <RiCheckboxCircleLine className="size-4 shrink-0" />
                {isEn
                  ? 'Strong structure and phrasing across all dimensions — ready to export.'
                  : '当前简历结构与表达健康度极佳，可直接导出投递。'}
              </div>
            )}
          </section>

          <ProseTighteningCard
            doc={doc}
            previewTemplateId={previewTemplateId}
            isEn={isEn}
            onChangeDocument={onChangeDocument}
            onLocateIssue={onLocateIssue}
          />

          {/* JD Side-by-Side Bidirectional Highlight & Master Keyword Backfill (never evaporates when empty!) */}
          {jdGapReport && jdGapReport.hasTargetJd ? (
            <section className="rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-body-medium text-text-primary">
                    {isEn
                      ? 'JD Highlight & Master Evidence Recall'
                      : 'JD 并排双向高亮与母版补词'}
                  </h4>
                  <Chip
                    color={jdGapReport.matchRate >= 70 ? 'lime' : 'orange'}
                    variant="caption"
                    className="tabular-nums"
                  >
                    {isEn ? `Match ${jdGapReport.matchRate}%` : `匹配度 ${jdGapReport.matchRate}%`}
                  </Chip>
                  {jdGapReport.injectableFromMaster.length > 0 ? (
                    <Chip color="blue" variant="caption" className="tabular-nums">
                      {isEn
                        ? `Up to ${jdGapReport.potentialMatchRate}% from master`
                        : `母版补回可达 ${jdGapReport.potentialMatchRate}%`}
                    </Chip>
                  ) : null}
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  trailingIcon={jdGapExpanded ? RiArrowUpSLine : RiArrowDownSLine}
                  onClick={() => setJdGapExpanded((prev) => !prev)}
                >
                  {jdGapExpanded
                    ? isEn
                      ? 'Collapse'
                      : '收起详情'
                    : isEn
                      ? 'Expand'
                      : '展开详情'}
                </Button>
              </div>

              {jdGapExpanded ? (
                <div className="mt-3 space-y-3 border-t border-separator-border pt-3">
                  {/* 4-tier keyword breakdown */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
                      <div className="text-caption-1-semibold text-status-lime-text">
                        {isEn
                          ? `Proven in experience (${jdGapReport.provenKeywords.length})`
                          : `已实证（${jdGapReport.provenKeywords.length}）`}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {jdGapReport.provenKeywords.length > 0 ? (
                          jdGapReport.provenKeywords.map((kw) => (
                            <Chip key={kw} color="lime" variant="caption">
                              {kw}
                            </Chip>
                          ))
                        ) : (
                          <span className="text-caption-1-regular text-text-tertiary">
                            {isEn ? 'None' : '暂无'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
                      <div className="text-caption-1-semibold text-status-orange-text">
                        {isEn
                          ? `Skills only (${jdGapReport.buriedKeywords.length})`
                          : `仅技能栏未实证（${jdGapReport.buriedKeywords.length}）`}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {jdGapReport.buriedKeywords.length > 0 ? (
                          jdGapReport.buriedKeywords.map((kw) => (
                            <Chip key={kw} color="orange" variant="caption">
                              {kw}
                            </Chip>
                          ))
                        ) : (
                          <span className="text-caption-1-regular text-text-tertiary">
                            {isEn ? 'None' : '暂无'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
                      <div className="text-caption-1-semibold text-status-blue-text">
                        {isEn
                          ? `Recoverable from master (${jdGapReport.injectableFromMaster.length})`
                          : `母版已有可零编造补回（${jdGapReport.injectableFromMaster.length}）`}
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
                                  {isAdopted
                                    ? isEn
                                      ? 'Added'
                                      : '已补回'
                                    : isEn
                                      ? '+Add'
                                      : '+补回'}
                                </Button>
                              </span>
                            );
                          })
                        ) : (
                          <span className="text-caption-1-regular text-text-tertiary">
                            {masterDocument
                              ? isEn
                                ? 'All master matches already covered'
                                : '当前版已覆盖母版相关词'
                              : isEn
                                ? 'No master résumé linked'
                                : '未关联母版简历'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5 rounded-xl border border-separator-border bg-background-secondary-default/70 p-2.5">
                      <div className="text-caption-1-semibold text-status-rose-text">
                        {isEn
                          ? `True missing (${jdGapReport.trueMissingKeywords.length})`
                          : `真缺失词（${jdGapReport.trueMissingKeywords.length}）`}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {jdGapReport.trueMissingKeywords.length > 0 ? (
                          jdGapReport.trueMissingKeywords.map((kw) => (
                            <Chip key={kw} color="rose" variant="caption">
                              {kw}
                            </Chip>
                          ))
                        ) : (
                          <span className="text-caption-1-regular text-text-tertiary">
                            {isEn ? 'No gaps' : '无真缺口'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Side-by-side Highlighted JD & Resume Evidence (compact 5-line preview + natural expand, zero nested scroll-hijack boxes) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-caption-1-semibold text-text-tertiary">
                        {isEn ? 'Side-by-side keyword alignment' : 'JD 与简历实证并排对照'}
                      </span>
                      <Button
                        variant="secondary"
                        size="xs"
                        aria-expanded={jdFullCompareExpanded}
                        trailingIcon={jdFullCompareExpanded ? RiArrowUpSLine : RiArrowDownSLine}
                        onClick={() => setJdFullCompareExpanded((prev) => !prev)}
                      >
                        {jdFullCompareExpanded
                          ? isEn
                            ? 'Collapse to 5-line preview'
                            : '收起为紧凑预览'
                          : isEn
                            ? 'Expand full comparison'
                            : '展开完整对照'}
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="flex flex-col gap-1.5 rounded-xl border border-separator-border bg-background-secondary-default/50 p-3">
                        <div className="shrink-0 text-caption-1-semibold text-text-secondary">
                          {isEn ? 'Target JD highlights' : '目标 JD 关键词高亮'}
                        </div>
                        <p
                          data-testid="clinic-jd-highlight-prose"
                          className={cx(
                            'whitespace-pre-wrap text-caption-1-regular leading-relaxed text-text-secondary',
                            !jdFullCompareExpanded && 'line-clamp-5',
                          )}
                        >
                          {jdHighlightSegments.map((seg, idx) => (
                            <span
                              key={idx}
                              className={cx(
                                seg.kind === 'matched' &&
                                  'rounded-sm bg-status-lime-background px-0.5 text-status-lime-text',
                                seg.kind === 'forced' &&
                                  'rounded-sm bg-status-blue-background px-0.5 text-status-blue-text',
                              )}
                            >
                              {seg.text}
                            </span>
                          ))}
                        </p>
                      </div>

                      <div className="flex flex-col gap-1.5 rounded-xl border border-separator-border bg-background-secondary-default/50 p-3">
                        <div className="shrink-0 text-caption-1-semibold text-text-secondary">
                          {isEn ? 'Résumé evidence echo' : '当前简历实证双向呼应'}
                        </div>
                        <p
                          data-testid="clinic-resume-evidence-prose"
                          className={cx(
                            'whitespace-pre-wrap text-caption-1-regular leading-relaxed text-text-secondary',
                            !jdFullCompareExpanded && 'line-clamp-5',
                          )}
                        >
                          {resumeEvidencePreviewSegments.length > 0 ? (
                            resumeEvidencePreviewSegments.map((seg, idx) => (
                              <span
                                key={idx}
                                className={cx(
                                  seg.kind === 'matched' &&
                                    'rounded-sm bg-status-lime-background px-0.5 text-status-lime-text',
                                )}
                              >
                                {seg.text}
                              </span>
                            ))
                          ) : (
                            <span className="text-text-tertiary">
                              {isEn ? 'No experience prose to compare yet.' : '暂无经历正文可供对照。'}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </section>
          ) : (
            <section
              aria-label={isEn ? 'Target JD gap teaser' : '目标 JD 诊断空态预告'}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-border-button-default bg-background-secondary-default/65 p-4"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-status-blue-background text-status-blue-text">
                  <RiFocus3Line className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h4 className="text-body-2-semibold text-text-primary">
                      {isEn
                        ? 'JD Highlight & Zero-Fabrication Master Recall'
                        : 'JD 双向高亮与母版零编造实证召回'}
                    </h4>
                    <Chip color="neutral" variant="caption">
                      {isEn ? 'No JD pasted yet' : '未粘贴目标 JD'}
                    </Chip>
                  </div>
                  <p className="text-caption-1-regular text-text-secondary">
                    {isEn
                      ? 'Paste a target job description to unlock side-by-side keyword highlighting and zero-fabrication evidence recall from your master résumé.'
                      : '粘贴目标 JD 后即可开启双向高亮 + 母版零编造实证召回，快速定位经历实证词、仅技能栏提及词与真实能力缺口。'}
                  </p>
                </div>
              </div>
              {onLocateIssue ? (
                <Button
                  variant="secondary"
                  size="xs"
                  trailingIcon={RiArrowRightUpLine}
                  onClick={() => onLocateIssue({ section: 'target' })}
                  className="shrink-0"
                >
                  {isEn ? 'Go to Target JD' : '前往定位栏粘贴 JD'}
                </Button>
              ) : null}
            </section>
          )}

          {/* 3-Question Contextual Fact Elicitation Card */}
          <section className="rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator-border pb-2.5">
              <div className="flex items-center gap-2">
                <RiQuestionAnswerLine className="size-4 text-accent-600" aria-hidden />
                <h4 className="text-body-medium text-text-primary">
                  {isEn
                    ? '3-Question Fact Elicitation (Ground Real Outcomes)'
                    : '3 问情景深挖（补全真实事实，消除编造）'}
                </h4>
              </div>
              <Chip color="blue" variant="caption">
                {isEn
                  ? `${verifiedFacts.length} verified fact(s)`
                  : `已核实事实 ${verifiedFacts.length} 条`}
              </Chip>
            </div>

            <p className="mt-2 text-caption-1-regular text-text-secondary">
              {isEn
                ? 'Jot down real numbers and personal ownership in plain words. Saved facts enter our truthfulness guardrail (Risk Guard) so AI rewrites and before/after comparisons (Diff) never invent metrics.'
                : '用口语补充真实量化变化与个人主导边界，保存后将自动进入真实性护栏（Risk Guard）已核实事实池，供 AI 改写与修改前后对照（Diff）引用，避免模型凭空造数。'}
            </p>

            {visibleFollowUpQuestions.length > 0 ? (
              <div className="mt-3 space-y-3">
                {visibleFollowUpQuestions.map((q, index) => {
                  const draft = followUpAnswers[q.id] || '';
                  const refString = q.targetRef.bulletId
                    ? `${q.targetRef.section}:${q.targetRef.bulletId}`
                    : q.targetRef.itemId
                      ? `${q.targetRef.section}:${q.targetRef.itemId}`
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
                          onClick={() => handleSkipFollowUpQuestion(q.id)}
                        >
                          {isEn ? 'Skip' : '跳过'}
                        </Button>
                      </div>
                      <Textarea
                        aria-label={isEn ? `Follow-up answer ${index + 1}` : `追问回答 ${index + 1}`}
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
                          {isEn ? 'Save as verified fact' : '保存为已核实事实'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="mt-3 rounded-xl border border-dashed border-border-button-default px-3 py-2.5 text-caption-1-regular text-text-tertiary">
                {isEn
                  ? 'All current follow-up prompts handled. Editing bullets will surface fresh prompts automatically.'
                  : '当前待深挖追问已全部处理。后续修改经历后会自动生成新的高价值追问。'}
              </div>
            )}

            {verifiedFacts.length > 0 ? (
              <div className="mt-3 space-y-2 border-t border-separator-border pt-3">
                <div className="text-caption-1-semibold text-text-tertiary">
                  {isEn
                    ? 'Saved verified facts (auto-referenced by AI rewrites)'
                    : '已保存的真实事实（AI 改写与精修将自动引用）'}
                </div>
                {verifiedFacts.map((fact) => {
                  const resolvedRef = resolveFactTargetRef(fact.targetRef, doc);
                  const isRecentlySaved = fact.id === lastSavedFactId;

                  return (
                    <div
                      key={fact.id}
                      className={cx(
                        'space-y-2 rounded-xl border px-3 py-2.5 transition-colors',
                        isRecentlySaved
                          ? 'border-status-lime-text/35 bg-status-lime-background/30'
                          : 'border-separator-border bg-background-secondary-default',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="text-caption-1-regular text-text-tertiary">{fact.question}</p>
                          <p className="text-body-2-medium text-text-primary">{fact.answer}</p>
                        </div>
                        <Button
                          variant="ghost"
                          size="xs"
                          aria-label={isEn ? 'Delete verified fact' : '删除已核实事实'}
                          leadingIcon={RiDeleteBinLine}
                          className="shrink-0 whitespace-nowrap"
                          onClick={() => handleDeleteVerifiedFact(fact.id)}
                        >
                          {isEn ? 'Delete' : '删除'}
                        </Button>
                      </div>

                      {resolvedRef && onLocateIssue ? (
                        <div className="flex items-center justify-end border-t border-separator-border/70 pt-1.5">
                          <Button
                            variant={isRecentlySaved ? 'primary' : 'secondary'}
                            size="xs"
                            onClick={() => onLocateIssue(resolvedRef)}
                          >
                            {isEn ? 'Rewrite this bullet now →' : '前往对应要点立即改写 →'}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </section>
        </div>
      ) : clinicView === 'coach' ? (
        <section className="rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2 border-b border-separator-border pb-2.5">
            <div className="flex items-center gap-2">
              <RiCompass3Line className="size-4 text-accent-600" />
              <h3 className="text-body-medium text-text-primary">
                {isEn ? 'Methodology Bullet Coach' : '方法论造句工坊'}
              </h3>
            </div>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => setShowExamples((s) => !s)}
            >
              {showExamples
                ? isEn
                  ? 'Hide examples'
                  : '收起示范'
                : isEn
                  ? 'Examples'
                  : '看示范'}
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
            <TabList aria-label={isEn ? 'Select coaching framework' : '简历方法论选择'} className="grid grid-cols-4 gap-0">
              {(Object.keys(METHODOLOGY_SPECS) as MethodologyFramework[]).map((key) => (
                <Tab key={key} id={key} className="justify-center px-1.5">
                  {coachTabLabels[key]}
                </Tab>
              ))}
            </TabList>

            {(Object.keys(METHODOLOGY_SPECS) as MethodologyFramework[]).map((key) => {
              const currentSpec = methodologySpecs[key];
              return (
                <TabPanel key={key} id={key} className="space-y-3.5">
                  <div className="rounded-xl bg-background-secondary-default px-3 py-2 text-caption-1-medium text-accent-600">
                    {currentSpec.formula}
                  </div>
                  {key === 'ATS' ? (
                    <p
                      title={
                        isEn
                          ? 'ATS = automated recruiting parser & keyword screener'
                          : 'ATS = 招聘系统自动筛查与机筛兼容'
                      }
                      className="text-caption-1-regular text-text-secondary"
                    >
                      {isEn
                        ? 'Screener compatibility (ATS): anchor target role terms with concrete evidence so recruiting systems match accurately.'
                        : '机筛兼容（ATS）：用岗位标准术语配真实经历实证，帮助招聘系统准确召回。'}
                    </p>
                  ) : null}

                  {showExamples ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <div className="rounded-xl border border-status-rose-text/20 bg-background-secondary-default p-2.5">
                        <span className="text-caption-1-semibold text-status-rose-text">
                          {isEn ? 'Before' : '反例'}
                        </span>
                        <p className="mt-1 text-caption-1-regular text-text-secondary">
                          {currentSpec.beforeExample}
                        </p>
                      </div>
                      <div className="rounded-xl border border-status-lime-text/20 bg-background-secondary-default p-2.5">
                        <span className="text-caption-1-semibold text-status-lime-text">
                          {isEn ? 'After' : '重构示范'}
                        </span>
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
                      <div className="text-caption-1-semibold text-text-tertiary">
                        {isEn ? 'Live preview' : '实时预览'}
                      </div>
                      <p className="text-body-medium text-text-primary">{liveDraft}</p>

                      <div className="flex flex-wrap items-end justify-between gap-2 pt-1">
                        <div className="min-w-[200px] flex-1">
                          <Select
                            label={isEn ? 'Insert into' : '写入位置'}
                            size="sm"
                            triggerClassName="h-8"
                            placeholder={
                              targetChoices.length > 0
                                ? isEn
                                  ? 'Select role or project'
                                  : '选择经历或项目'
                                : isEn
                                  ? 'Add an experience first'
                                  : '请先新增经历'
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
                          {isEn ? 'Insert bullet' : '写入简历'}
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
              <h3 className="text-body-medium text-text-primary">
                {isEn ? 'Read-Only Strategic Advisor' : '只读战略咨询顾问'}
              </h3>
            </div>
            <Chip color="cyan" variant="caption">
              {isEn ? 'Read-only · never edits résumé' : '只读模式 · 不修改简历 / 不进撤销栈'}
            </Chip>
          </div>

          <p
            title={isEn ? 'BYOK = Bring Your Own AI Key' : 'BYOK = 自有 AI 密钥直连'}
            className="text-caption-1-regular text-text-secondary"
          >
            {isEn
              ? 'Advice and editing stay cleanly separated: ask about job-fit gaps or seniority using your own AI key (BYOK). Reports stay saved even when you switch back to the editor.'
              : '咨询与编辑严格分离：你可以围绕当前简历、目标岗位要求（JD）与目标职级自由发问；使用自有 AI 密钥（BYOK）仅输出诊断与策略，切回编辑区时报告自动保留不丢失。'}
          </p>

          <Textarea
            label={
              isEn
                ? 'Question (optional — leave blank for full JD gap & level strategy)'
                : '输入咨询问题（可选，留空将自动分析 JD 差距与职级策略）'
            }
            rows={3}
            autoResize
            value={advisoryQuestion}
            onChange={setAdvisoryQuestion}
            placeholder={
              isEn
                ? 'e.g. Which experience should lead for a Staff role, and how do I close JD gaps honestly?'
                : '例如：我想冲刺大厂高级/资深岗，目前经历里哪些最该前置，JD 缺失项怎么在不造假的前提下弥补？'
            }
          />

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="xs"
              disabled={advisoryLoading}
              leadingIcon={RiSparkling2Line}
              onClick={() => handleRunAdvisoryConsult()}
            >
              {advisoryLoading
                ? isEn
                  ? 'Analyzing…'
                  : '正在分析…'
                : isEn
                  ? 'Run read-only advisory'
                  : '发起只读咨询'}
            </Button>
            <Button
              variant="secondary"
              size="xs"
              disabled={advisoryLoading}
              onClick={() =>
                handleRunAdvisoryConsult(
                  isEn
                    ? 'Analyze the core JD gaps and level-up strategy for my current résumé.'
                    : '请结合当前简历与目标 JD，系统分析核心差距与职级升维策略。',
                )
              }
            >
              {isEn ? 'Analyze JD gaps & seniority' : '分析当前 JD 差距与职级策略'}
            </Button>
            {advisoryLoading ? (
              <Button
                variant="secondary"
                size="xs"
                leadingIcon={RiStopCircleLine}
                onClick={handleAbortAdvisory}
              >
                {isEn ? 'Abort' : '中止请求'}
              </Button>
            ) : null}
            {!hasUsableByok(byokConfig) && onOpenByokModal ? (
              <Button
                variant="ghost"
                size="xs"
                title={isEn ? 'Configure your own AI key (BYOK)' : '配置自有 AI 密钥（BYOK）'}
                onClick={onOpenByokModal}
              >
                {isEn ? 'Configure BYOK' : '配置 BYOK 模型'}
              </Button>
            ) : null}
          </div>

          {advisoryError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-status-rose-text/30 bg-status-rose-background/40 p-3 text-caption-1-regular text-status-rose-text"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>{advisoryError}</span>
              </div>
              {!hasUsableByok(byokConfig) && onOpenByokModal ? (
                <Button variant="secondary" size="xs" onClick={onOpenByokModal}>
                  {isEn ? 'Configure BYOK Key' : '前往配置 BYOK Key'}
                </Button>
              ) : null}
            </div>
          ) : null}

          {advisoryResult ? (
            <div className="space-y-3 border-t border-separator-border pt-3">
              <div className="space-y-1 rounded-2xl border border-separator-border bg-background-secondary-default p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-caption-1-semibold text-text-tertiary">
                    {isEn ? 'Core Diagnosis' : '核心短板诊断'}
                  </span>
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
                  <h4 className="text-caption-1-semibold text-text-tertiary">
                    {isEn ? 'JD Capability Gaps' : 'JD 能力缺口拆解'}
                  </h4>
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
                            ? isEn
                              ? 'High'
                              : '高优先'
                            : item.severity === 'medium'
                              ? isEn
                                ? 'Medium'
                                : '中优先'
                              : isEn
                                ? 'Optional'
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
                <h4 className="text-caption-1-semibold text-text-tertiary">
                  {isEn ? 'Seniority Upgrade Strategy' : '职级升维策略'}
                </h4>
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
                  <h4 className="text-caption-1-semibold text-text-tertiary">
                    {isEn ? 'Priority Action Checklist' : '优先级行动清单'}
                  </h4>
                  {advisoryResult.rewritePriorities.map((prio, idx) => {
                    const targetRef = resolveAdvisoryPriorityTarget(
                      prio.target,
                      prio.direction,
                      doc,
                    );
                    return (
                      <div
                        key={`${prio.target}-${idx}`}
                        className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-separator-border bg-background-secondary-default/70 p-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="text-body-2-medium text-text-primary">
                            {idx + 1}. {prio.target}
                          </div>
                          <p className="text-caption-1-regular text-text-secondary">
                            {isEn ? 'Why: ' : '原因：'}
                            {prio.why}
                          </p>
                          <p className="text-caption-1-regular text-text-primary">
                            {isEn ? 'Direction: ' : '方向：'}
                            {prio.direction}
                          </p>
                        </div>
                        {onLocateIssue ? (
                          <Button
                            variant="secondary"
                            size="xs"
                            trailingIcon={RiArrowRightUpLine}
                            onClick={() => onLocateIssue(targetRef)}
                            className="shrink-0"
                          >
                            {isEn ? 'Locate & edit' : '定位修改'}
                          </Button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : (
        <section className="space-y-3.5 rounded-2xl border border-border-button-default bg-background-primary-default p-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator-border pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <RiUserVoiceLine className="size-4 text-accent-600" aria-hidden />
              <h3 className="text-body-medium text-text-primary">
                {isEn ? 'Interview Prep Pack' : '面试弹药库'}
              </h3>
              <Chip color="lime" variant="caption">
                {isEn ? 'Free offline outline' : '离线提纲永久免费'}
              </Chip>
              {interviewSourceTag ? (
                <Chip color={interviewSourceTag === 'byok' ? 'purple' : 'blue'} variant="caption">
                  {interviewSourceTag === 'byok'
                    ? isEn
                      ? 'BYOK Deep Script'
                      : 'BYOK 深度定制'
                    : isEn
                      ? 'Offline Rule-Based · No LLM Called'
                      : '离线规则版 · 未调用大模型'}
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
                    buildInterviewPrepMarkdown(activeInterviewPack, doc.basics.fullName, isEn),
                  )
                }
              >
                {isEn ? 'Export Markdown' : '导出 Markdown'}
              </Button>
            ) : null}
          </div>

          {/* 1. Primary Unlocked FREE Card: Offline Basic Interview Outline */}
          <div className="space-y-2.5 rounded-2xl border border-status-lime-text/30 bg-background-secondary-default p-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-body-2-semibold text-text-primary">
                    {isEn
                      ? 'Free Offline Basic Interview Outline (Exportable Markdown)'
                      : '基于本人经历生成离线基础面试提纲（可导出 Markdown）'}
                  </span>
                  <Chip color="lime" variant="caption">
                    {isEn ? 'Free · 0-Key' : '免费 · 无需密钥'}
                  </Chip>
                </div>
                <p className="text-caption-1-regular text-text-secondary">
                  {isEn
                    ? 'Works immediately in your browser with zero API key: builds 1-min / 3-min pitches, weakness probes, and STAR skeletons grounded in your résumé.'
                    : '零密钥纯本地秒出：基于你的真实经历、薄弱项与已核实事实，一键生成 1 分钟 / 3 分钟自我介绍、压力追问提纲与 STAR 答题骨架，并支持免费导出 Markdown。'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="xs"
                disabled={interviewLoading}
                leadingIcon={RiSparkling2Line}
                onClick={handleGenerateOfflineInterviewPack}
              >
                {isEn ? 'Generate free offline outline' : '生成离线基础面试提纲'}
              </Button>
              {activeInterviewPack ? (
                <Button
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiDownloadLine}
                  onClick={() =>
                    downloadMarkdownFile(
                      `${doc.basics.fullName || 'resume'}-interview-prep.md`,
                      buildInterviewPrepMarkdown(activeInterviewPack, doc.basics.fullName, isEn),
                    )
                  }
                >
                  {isEn ? 'Download .md' : '下载 Markdown 提纲'}
                </Button>
              ) : null}
            </div>
          </div>

          {/* 2. Secondary Card: Pro + BYOK Deep Follow-Up & Reference Talking Points */}
          {!canUseInterviewPrep ? (
            <div className="space-y-2.5 rounded-2xl border border-border-button-default bg-background-secondary-default/70 p-3.5">
              <div className="flex items-start gap-2">
                <RiLockLine className="mt-0.5 size-4 shrink-0 text-status-purple-text" aria-hidden />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-body-2-medium text-text-primary">
                      {isEn
                        ? 'Upgrade to Pro for BYOK AI Deep Follow-Up & Reference Scripts'
                        : '升级 Pro 解锁 BYOK 定制「面试弹药库」'}
                    </p>
                    <Chip color="purple" variant="caption">
                      {isEn ? 'Pro + BYOK Enhanced' : 'Pro + 自备密钥增强'}
                    </Chip>
                  </div>
                  <p
                    title={
                      isEn
                        ? 'BYOK = Bring Your Own AI Key · Risk Guard = truthfulness guardrail'
                        : 'BYOK = 自有 AI 密钥 · Risk Guard = 真实性护栏'
                    }
                    className="text-caption-1-regular text-text-secondary"
                  >
                    {isEn
                      ? 'Uses your own AI key (BYOK) for deep follow-up probes, reference talking points, and keyword-defense rehearsals under truthfulness guardrails (Risk Guard).'
                      : '结合自有 AI 密钥（BYOK）生成深度追问、定制化参考话术与强插关键词防露馅演练，并由真实性护栏（Risk Guard）把关不编造经历。'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 ps-6">
                <Button
                  variant="secondary"
                  size="xs"
                  leadingIcon={RiVipCrownLine}
                  onClick={onOpenUpgradeModal}
                >
                  {isEn ? 'Upgrade to Pro' : '升级 Pro 解锁'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2 rounded-2xl border border-separator-border bg-background-secondary-default/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    title={isEn ? 'Uses your own AI key (BYOK)' : '使用自有 AI 密钥（BYOK）'}
                    className="text-body-2-medium text-text-primary"
                  >
                    {isEn
                      ? 'BYOK AI Deep Follow-Up & Reference Scripts'
                      : 'BYOK AI 深度追问与参考话术'}
                  </span>
                  <Chip color="purple" variant="caption">
                    {isEn ? 'Pro + BYOK Enhanced' : 'Pro + 自备密钥增强'}
                  </Chip>
                </div>
              </div>
              {!hasUsableByok(byokConfig) ? (
                <p className="text-caption-1-regular text-text-secondary">
                  {isEn
                    ? 'No usable own AI key (BYOK) configured yet. Configure your BYOK key to run AI deep probing, or explicitly use the offline fallback bank.'
                    : '尚未配置可用的 BYOK 模型 Key（自有 AI 密钥）：请先前往配置后再生成 AI 深度题库，或点击右侧「使用离线保底题库」。'}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  size="xs"
                  disabled={interviewLoading}
                  leadingIcon={RiSparkling2Line}
                  onClick={handleGenerateByokInterviewPack}
                >
                  {interviewLoading
                    ? isEn
                      ? 'Generating deep script…'
                      : '正在生成深度话术…'
                    : isEn
                      ? 'Generate BYOK deep prep pack'
                      : 'BYOK 生成深度追问与参考话术'}
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  disabled={interviewLoading}
                  onClick={handleGenerateOfflineInterviewPack}
                >
                  {isEn ? 'Use offline fallback bank' : '使用离线保底题库'}
                </Button>
                {interviewLoading ? (
                  <Button
                    variant="secondary"
                    size="xs"
                    leadingIcon={RiStopCircleLine}
                    onClick={handleAbortInterview}
                  >
                    {isEn ? 'Abort' : '中止生成'}
                  </Button>
                ) : null}
                {!hasUsableByok(byokConfig) && onOpenByokModal ? (
                  <Button variant="ghost" size="xs" onClick={onOpenByokModal}>
                    {isEn ? 'Configure BYOK Key' : '前往配置 BYOK Key'}
                  </Button>
                ) : null}
              </div>
            </div>
          )}

          {interviewError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-status-rose-text/30 bg-status-rose-background/40 p-3 text-caption-1-regular text-status-rose-text"
            >
              <div className="flex min-w-0 flex-1 items-start gap-2">
                <RiAlertLine className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>{interviewError}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {interviewErrorMissingKey && onOpenByokModal ? (
                  <Button variant="secondary" size="xs" onClick={onOpenByokModal}>
                    {isEn ? 'Configure BYOK Key' : '前往配置 BYOK Key'}
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={handleGenerateOfflineInterviewPack}
                >
                  {isEn ? 'Switch to offline fallback bank' : '改用离线保底题库'}
                </Button>
              </div>
            </div>
          ) : null}

          {activeInterviewPack ? (
            <div className="space-y-3 border-t border-separator-border pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-caption-1-semibold text-text-tertiary">
                  {isEn ? 'Generated Interview Prep Pack' : '已生成面试弹药库'}
                </span>
                <Chip
                  color={interviewSourceTag === 'local' ? 'blue' : 'purple'}
                  variant="caption"
                >
                  {interviewSourceTag === 'local'
                    ? isEn
                      ? 'Offline Rule-Based · No LLM Called'
                      : '离线规则版 · 未调用大模型'
                    : isEn
                      ? 'BYOK AI Deep Customized'
                      : 'BYOK 大模型定制版'}
                </Chip>
              </div>
              {/* 1-Min & 3-Min Elevator Pitches */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-caption-1-semibold text-accent-600">
                      {isEn ? '1-Min Elevator Pitch' : '1 分钟电梯自我介绍'}
                    </span>
                    <Chip color="blue" variant="caption">
                      {isEn ? 'Quick' : '速览版'}
                    </Chip>
                  </div>
                  <p className="whitespace-pre-wrap text-body-2-regular leading-relaxed text-text-primary">
                    {activeInterviewPack.intro1Min}
                  </p>
                </div>

                <div className="space-y-1.5 rounded-2xl border border-separator-border bg-background-secondary-default p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-caption-1-semibold text-accent-600">
                      {isEn ? '3-Min Deep Pitch' : '3 分钟深度自我介绍'}
                    </span>
                    <Chip color="purple" variant="caption">
                      {isEn ? 'Deep' : '深度版'}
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
                    {isEn
                      ? 'Keyword Defense Notes (Stay Grounded Under Probing)'
                      : '强插关键词防御提示（防止深挖露馅）'}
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
                  {isEn
                    ? `Categorized STAR Pressure Questions (${activeInterviewPack.questions.length})`
                    : `分类 STAR 压力追问题（${activeInterviewPack.questions.length} 道）`}
                </h4>
                {activeInterviewPack.questions.map((q, idx) => {
                  const meta = INTERVIEW_CATEGORY_LABELS[q.category] || {
                    zh: q.category,
                    en: q.category,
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
                            {isEn ? meta.en : meta.zh}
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
                        {isEn ? 'Interviewer intent: ' : '考察意图：'}
                        {q.intent}
                      </p>

                      <div className="whitespace-pre-wrap rounded-xl bg-background-primary-default p-3 text-caption-1-regular leading-relaxed text-text-primary">
                        {q.starAnswer}
                      </div>

                      {q.followUps.length > 0 ? (
                        <div className="space-y-1 pt-0.5">
                          <div className="text-caption-1-semibold text-text-tertiary">
                            {isEn ? 'Follow-up probes' : '连环追问方向'}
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
