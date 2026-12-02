import React, { useMemo } from 'react';
import type { ResumeDocument } from '../core/resumeSchema';
import type { AuditTargetRef, ResumeAuditReport } from '../methodology/resumeAuditEngine';
import {
  applyRelevanceReorderToDocument,
  computeRelevanceReorderPlan,
  extractJobMetadataFromJd,
  matchesKeywordOrSynonyms,
  parseTieredJdRequirements,
  type ExperienceBulletPinSuggestion,
  type TieredJdHardGate,
} from '../methodology/jdGapAnalyzer';
import {
  isPredominantlyChinese,
  resolveLocalizedResumeView,
} from '../methodology/localizedView';
import {
  evaluateRecruiterSkimReadability,
  type RecruiterSkimCheck,
  type RecruiterSkimReport,
} from '../methodology/recruiterSkimEngine';
import { useOptionalI18n, type UiLocale } from '@/core/i18n';
import {
  RiAddLine,
  RiAlertLine,
  RiArrowRightLine,
  RiArrowUpLine,
  RiCheckboxCircleLine,
  RiCloseCircleLine,
  RiEyeOffLine,
  RiFocus3Line,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiTimerFlashLine,
} from '@remixicon/react';
import { Chip, type ChipColor } from '@/components/base/badges/chip';
import { Button } from '@/components/base/buttons/button';
import { ProgressBar } from '@/components/base/progress/progress';
import { ScrollFade, useScrollFade } from '@/components/foundations/scroll-fade/scroll-fade';
import { cx } from '@/utils/cx';

export interface RecruiterSkimInspectorProps {
  document: ResumeDocument;
  audit: ResumeAuditReport;
  activeTemplateId?: string;
  onLocateIssue?: (ref: AuditTargetRef) => void;
  onApplyRelevanceReorder?: (nextDoc: ResumeDocument, summary: string) => void;
  onHideAvatar?: () => void;
  onAlignHeadline?: (suggestedHeadline: string) => void;
  onAdoptKeyword?: (keyword: string) => void;
}

const CHECK_STATUS_CHIP_COLOR: Record<RecruiterSkimCheck['status'], ChipColor> = {
  pass: 'lime',
  warn: 'yellow',
  fail: 'rose',
};

const GATE_STATUS_CHIP_COLOR: Record<TieredJdHardGate['resumeStatus'], ChipColor> = {
  matched: 'lime',
  unverified: 'yellow',
  gap: 'rose',
};

function getDecisionChipMeta(
  decision: RecruiterSkimReport['estimatedDecision'],
  isEn: boolean
): { color: ChipColor; label: string } {
  if (decision === 'strong-hook') {
    return {
      color: 'lime',
      label: isEn ? 'Strong Hook · Likely Pass' : '强抓手 · 易过初筛',
    };
  }
  if (decision === 'borderline') {
    return {
      color: 'yellow',
      label: isEn ? 'Borderline · Strengthen Top Fold' : '中等 · 建议强化首屏',
    };
  }
  return {
    color: 'rose',
    label: isEn ? 'High Bounce Risk' : '高跳出风险',
  };
}

function renderStatusIcon(status: RecruiterSkimCheck['status']) {
  if (status === 'pass') {
    return <RiCheckboxCircleLine className="size-4 shrink-0 text-status-lime-text" aria-hidden />;
  }
  if (status === 'warn') {
    return <RiAlertLine className="size-4 shrink-0 text-status-yellow-text" aria-hidden />;
  }
  return <RiCloseCircleLine className="size-4 shrink-0 text-status-rose-text" aria-hidden />;
}

interface SkimInspectorCopy {
  title: string;
  subtitle: string;
  scoreLabel: (score: number) => string;
  topFoldTitle: string;
  topFoldSubtitle: string;
  foldDividerLabel: string;
  metricAnchorsHeading: string;
  noMetricsHint: string;
  jdHooksHeading: string;
  noJdHooksHint: string;
  leftEdgeHeading: string;
  leftEdgeSubhint: string;
  strongLeadBadge: string;
  weakLeadBadge: string;
  noBulletsHint: string;
  checksTitle: string;
  checksSubtitle: string;
  locateFixCta: string;
  alignHeadlineCta: string;
  hideAvatarCta: string;
  jdTierSectionTitle: string;
  jdTierSectionSubtitle: string;
  noJdCardTitle: string;
  noJdCardBody: string;
  goConfigJdCta: string;
  mustHaveColumnTitle: string;
  niceToHaveColumnTitle: string;
  emptyTierList: string;
  matchedTag: string;
  missingTag: string;
  addSkillCta: string;
  hardGatesTitle: string;
  gateKindLabels: Record<TieredJdHardGate['kind'], string>;
  gateStatusLabels: Record<TieredJdHardGate['resumeStatus'], string>;
  reorderTitle: string;
  reorderComplianceBadge: string;
  reorderNoChangeHint: string;
  reorderApplyCta: string;
  reorderSuccessToast: (movedProjects: number, pinnedBullets: number) => string;
  scoreUnit: (score: number) => string;
  expPinHeading: string;
  budgetTag: (count: number) => string;
  statMetrics: string;
  statJdHooks: string;
  statStrongVerbs: string;
  statWalls: string;
}

const SKIM_COPY: Record<UiLocale, SkimInspectorCopy> = {
  'zh-CN': {
    title: 'HR 6 秒首屏黄金视线扫描',
    subtitle: '模拟招聘官前 6 秒 F 型快速扫读：核验首屏 112mm 数字锚点、左缘首词力度、阅读视觉墙与 JD 硬门槛匹配',
    scoreLabel: (score) => `6 秒留存评分 ${score}/100`,
    topFoldTitle: '1. 首屏黄金 38%（112mm）视线透视带',
    topFoldSubtitle: 'HR 第一眼停留区域（头衔 + 个人优势 + 首主分区前 3 条要点）捕获到的核心吸睛信号',
    foldDividerLabel: '112mm 首屏黄金折叠线 · 以上为前 6 秒高转化区',
    metricAnchorsHeading: '首屏捕获的数字战绩锚点',
    noMetricsHint: '首屏尚未捕获到可验证量化数字，建议立即在个人总结或首段前 3 条补充前后对比指标。',
    jdHooksHeading: '首屏命中的 JD 硬门槛钩子',
    noJdHooksHint: '首屏尚未命中目标 JD 硬门槛词，建议前置真实项目关键词或先配置目标 JD。',
    leftEdgeHeading: 'F 型左缘首词纵列（前 6 条）',
    leftEdgeSubhint: '绿标为高力度主导动词，橙标为偏被动或平淡起笔',
    strongLeadBadge: '强起笔',
    weakLeadBadge: '偏弱/平淡',
    noBulletsHint: '暂无工作或项目要点可供扫描。',
    checksTitle: '2. HR 6 秒五维首屏体检',
    checksSubtitle: '逐项检验头衔秒懂度、首屏数字密度、JD 核心钩子、左缘动词流与视觉墙/外企无照片合规',
    locateFixCta: '定位修复',
    alignHeadlineCta: '一键对齐头衔',
    hideAvatarCta: '一键隐藏头像（外企规范）',
    jdTierSectionTitle: '3. JD 硬门槛 vs 加分项分层 & 项目相关性重排',
    jdTierSectionSubtitle: '块级解析硬性门槛（78% 权重）与加分项（22% 权重），按目标 JD 相关性智能置顶高匹配项目与王牌要点',
    noJdCardTitle: '尚未粘贴目标岗位 JD',
    noJdCardBody: '在左侧「编辑 → 定位·JD」粘贴目标招聘要求后，系统将自动拆解硬性门槛与加分项，并生成零编造的项目相关性重排方案。',
    goConfigJdCta: '前往配置目标 JD',
    mustHaveColumnTitle: '硬性门槛（Must-Have · 78% 权重）',
    niceToHaveColumnTitle: '加分项（Nice-to-Have · 22% 权重）',
    emptyTierList: '未从 JD 拆出该层级关键词',
    matchedTag: '已命中',
    missingTag: '待补充',
    addSkillCta: '+技能',
    hardGatesTitle: '学历 / 年限 / 语言证书硬门槛核对',
    gateKindLabels: {
      degree: '学历门槛',
      years: '年限门槛',
      'language-cert': '语言 / 证书',
    },
    gateStatusLabels: {
      matched: '已满足',
      unverified: '待核实',
      gap: '存在差距',
    },
    reorderTitle: '项目相关性排序 & 段内王牌要点置顶',
    reorderComplianceBadge: '严守工作经历时间倒序不变 · 支持 Ctrl+Z 一步撤销',
    reorderNoChangeHint: '当前项目排序与各段首条要点已处于针对该 JD 的高相关最优位次，无需重排。',
    reorderApplyCta: '一键置顶高相关项目（可 Ctrl+Z 撤销）',
    reorderSuccessToast: (movedProjects, pinnedBullets) =>
      `已完成相关性重排（${movedProjects > 0 ? `调整 ${movedProjects} 个项目位次` : '项目序保持最优'}${pinnedBullets > 0 ? `，置顶 ${pinnedBullets} 条王牌要点` : ''}，按 Ctrl+Z 可一步撤销）`,
    scoreUnit: (score) => `相关分 ${score.toFixed(1)}`,
    expPinHeading: '段内王牌要点置顶建议（严守公司时间倒序）',
    budgetTag: (count) => `一页纸建议保留 ${count} 条`,
    statMetrics: '首屏数字锚点',
    statJdHooks: '首屏硬词钩子',
    statStrongVerbs: '左缘强起笔',
    statWalls: '超长视觉墙',
  },
  'en-US': {
    title: '6-Second Recruiter Skim Inspector',
    subtitle: 'Simulates an F-pattern recruiter scan: top 38% (112mm) metric anchors, left-edge action verbs, text-wall density, and tiered JD hooks',
    scoreLabel: (score) => `Skim Score ${score}/100`,
    topFoldTitle: '1. Top-Fold 38% (112mm) Visual Hotzone',
    topFoldSubtitle: 'High-attention cues captured above the fold (Headline + Summary + Opening 3 bullets)',
    foldDividerLabel: '112mm Golden Fold Line · Primary 6-Second Decision Zone Above',
    metricAnchorsHeading: 'Captured Top-Fold Metric Anchors',
    noMetricsHint: 'No quantified metrics detected above the fold yet. Pull your top KPIs into the summary or opening bullets.',
    jdHooksHeading: 'Top-Fold JD Must-Have Hooks',
    noJdHooksHint: 'No must-have JD hooks surfaced above the fold yet. Configure a target JD or elevate proven skills.',
    leftEdgeHeading: 'F-Pattern Left-Edge Lead Stream (First 6 Bullets)',
    leftEdgeSubhint: 'Green = strong ownership verb · Orange = passive or flat lead',
    strongLeadBadge: 'Strong',
    weakLeadBadge: 'Weak / Flat',
    noBulletsHint: 'No experience or project bullets found yet.',
    checksTitle: '2. 5-Dimension Recruiter Skim Audit',
    checksSubtitle: 'Checks headline clarity, top-fold numbers, JD hooks, left-edge verb rhythm, text walls, and international no-photo norms',
    locateFixCta: 'Locate & Fix',
    alignHeadlineCta: 'Align Headline',
    hideAvatarCta: 'Hide Photo (Anti-Bias Norm)',
    jdTierSectionTitle: '3. Tiered JD Requirements & Relevance Reorder',
    jdTierSectionSubtitle: 'Separates Must-Have (78% weight) from Nice-to-Have (22% weight) blocks and surfaces top-matching projects without touching work chronology',
    noJdCardTitle: 'No Target JD Configured',
    noJdCardBody: 'Paste a job description under Edit -> Target Role & JD to split must-have vs. bonus blocks and preview deterministic project reordering.',
    goConfigJdCta: 'Configure Target JD',
    mustHaveColumnTitle: 'Must-Have Requirements (78% Weight)',
    niceToHaveColumnTitle: 'Nice-to-Have / Bonus (22% Weight)',
    emptyTierList: 'No keywords extracted for this tier',
    matchedTag: 'Matched',
    missingTag: 'Missing',
    addSkillCta: '+Skill',
    hardGatesTitle: 'Hard Gate Verification (Degree / Years / Language & Certs)',
    gateKindLabels: {
      degree: 'Degree',
      years: 'Experience',
      'language-cert': 'Language / Cert',
    },
    gateStatusLabels: {
      matched: 'Matched',
      unverified: 'Unverified',
      gap: 'Gap',
    },
    reorderTitle: 'Project Relevance Reorder & Top Bullet Pinning',
    reorderComplianceBadge: 'Preserves reverse-chronological experience order · 1-step Ctrl+Z undo',
    reorderNoChangeHint: 'Your projects and opening bullets are already ranked optimally for this target JD.',
    reorderApplyCta: 'Pin Top-Relevant Projects (Ctrl+Z Undoable)',
    reorderSuccessToast: (movedProjects, pinnedBullets) =>
      `Applied relevance reorder (${movedProjects} project rank update(s), ${pinnedBullets} top bullet pin(s) — press Ctrl+Z to undo).`,
    scoreUnit: (score) => `Score ${score.toFixed(1)}`,
    expPinHeading: 'Intra-Role Top Bullet Pin Suggestions (Chronology Locked)',
    budgetTag: (count) => `1-page budget: ${count} bullets`,
    statMetrics: 'Top-Fold Metrics',
    statJdHooks: 'Top-Fold JD Hooks',
    statStrongVerbs: 'Strong Left Leads',
    statWalls: 'Text Walls',
  },
};

const DEGREE_ZH_TO_EN: Record<string, string> = {
  博士: 'PhD / Doctorate',
  硕士: "Master's",
  本科: "Bachelor's",
  大专: 'Associate',
  未识别: 'Unrecognized',
};

function normalizeYearsLabelForEn(raw: string): string {
  return raw
    .trim()
    .replace(/(\d+(?:\.\d+)?)\s*\+?\s*年(?:工作|相关|研发|开发)?经验/g, '$1 years of experience')
    .replace(/(\d+(?:\.\d+)?)\s*\+?\s*年/g, '$1 years');
}

function formatHardGateNoteForLocale(gate: TieredJdHardGate, isEn: boolean): string {
  if (!isEn) return gate.note;
  const note = gate.note.trim();

  if (gate.kind === 'degree') {
    if (note.includes('提供简历后')) {
      return 'Add resume details to verify education level automatically.';
    }
    if (note.includes('尚未填写教育背景')) {
      return 'No education entries found yet. Add your school and degree.';
    }
    if (note.includes('未明确标出标准学位')) {
      return 'No standard degree (Bachelor / Master / PhD) detected in Education; use standard degree labels.';
    }
    const matchedDeg = note.match(/最高学历为(博士|硕士|本科|大专)，满足要求/);
    if (matchedDeg) {
      return `Highest degree detected: ${DEGREE_ZH_TO_EN[matchedDeg[1]] || matchedDeg[1]} — meets the requirement.`;
    }
    const gapDeg = note.match(/简历最高学历为(博士|硕士|本科|大专)，低于 JD 要求的(博士|硕士|本科|大专)门槛/);
    if (gapDeg) {
      const actualEn = DEGREE_ZH_TO_EN[gapDeg[1]] || gapDeg[1];
      const reqEn = DEGREE_ZH_TO_EN[gapDeg[2]] || gapDeg[2];
      return `Highest degree detected (${actualEn}) is below the JD requirement (${reqEn}).`;
    }
  }

  if (gate.kind === 'years') {
    if (note.includes('提供简历后')) {
      return 'Add resume details to verify years of experience automatically.';
    }
    let sourceEn = '';
    const bothMatch = note.match(/简历标注「([^」]+)」\/ 全职时间轴约\s*(\d+(?:\.\d+)?)\s*年/);
    const explicitOnlyMatch = note.match(/简历标注「([^」]+)」/);
    const timelineOnlyMatch = note.match(/全职工作时间轴累计约\s*(\d+(?:\.\d+)?)\s*年/);
    if (bothMatch) {
      sourceEn = `Resume states "${normalizeYearsLabelForEn(bothMatch[1])}" / full-time timeline ~${bothMatch[2]} yrs`;
    } else if (explicitOnlyMatch) {
      sourceEn = `Resume states "${normalizeYearsLabelForEn(explicitOnlyMatch[1])}"`;
    } else if (timelineOnlyMatch) {
      sourceEn = `Full-time timeline totals ~${timelineOnlyMatch[1]} yrs`;
    } else if (note.includes('未标注工作年限')) {
      sourceEn = 'Years of experience and complete full-time dates are missing';
    }

    const metMatch = note.match(/满足\s*(\d+(?:\.\d+)?)\s*年门槛/);
    if (metMatch) {
      return `${sourceEn ? `${sourceEn} — ` : ''}meets the ${metMatch[1]}-year requirement.`;
    }
    const gapMatch = note.match(/低于 JD 要求的\s*(\d+(?:\.\d+)?)\s*年/);
    if (gapMatch) {
      return `${sourceEn ? `${sourceEn} — ` : ''}below the ${gapMatch[1]}-year JD threshold; highlight equivalent high-impact outcomes above the fold.`;
    }
    if (note.includes('补全工作年限')) {
      return `${sourceEn || 'Years of experience are not specified'}; add your tenure under Basics.`;
    }
  }

  if (gate.kind === 'language-cert') {
    if (note.includes('提供简历后')) {
      return 'Add resume details to verify language and certification requirements.';
    }
    if (note.includes('英语六级或更高级别')) {
      return 'Resume lists CET-6 or higher English proficiency evidence.';
    }
    if (note.includes('仅标注 CET-4')) {
      return 'Resume currently lists CET-4, which is below the JD requirement of CET-6.';
    }
    if (note.includes('未标注 CET-6')) {
      return 'CET-6 / English proficiency not detected; add it under Certifications if held.';
    }
    if (note.includes('已包含雅思/托福')) {
      return 'IELTS/TOEFL record detected; verify your score meets the target requirement.';
    }
    if (note.includes('未检出雅思/托福')) {
      return 'No IELTS/TOEFL score detected; add it under Certifications if applicable.';
    }
    if (note.includes('具备英文证书')) {
      return 'Backed by English certification, English work evidence, or English/bilingual resume content.';
    }
    if (note.includes('未显式体现英文读写')) {
      return 'No explicit English proficiency evidence detected; add it under Certifications or Skills.';
    }
    const certHit = note.match(/已命中\s*(.+?)\s*认证/);
    if (certHit) {
      return `Matched ${certHit[1]} certification in your resume.`;
    }
    if (note.includes('未检出该职业认证')) {
      return 'Certification not detected; list it explicitly under Certifications if held.';
    }
  }

  if (/[\u4e00-\u9fff]/.test(note)) {
    if (gate.resumeStatus === 'matched') {
      return 'Verified against your resume profile — meets the target requirement.';
    }
    if (gate.resumeStatus === 'gap') {
      return 'Current resume evidence falls short of this hard requirement; consider highlighting equivalent proof.';
    }
    return 'Unable to verify automatically from current resume fields; add explicit details if applicable.';
  }
  return note;
}

function formatBulletPinReasonForLocale(
  sug: ExperienceBulletPinSuggestion,
  isEn: boolean
): string {
  if (!isEn) return sug.reason;
  const reason = sug.reason.trim();
  const parts: string[] = [];
  const mustMatch = reason.match(/命中硬门槛词\s*([^，且]+)/);
  if (mustMatch) {
    parts.push(`hits must-have keyword(s) ${mustMatch[1].trim()}`);
  }
  if (reason.includes('含可验证量化战绩')) {
    parts.push('includes verifiable quantified impact');
  }
  const niceMatch = reason.match(/命中加分词\s*([^，且]+)/);
  if (niceMatch && !mustMatch) {
    parts.push(`hits bonus keyword(s) ${niceMatch[1].trim()}`);
  }
  const detail = parts.length > 0 ? parts.join(' and ') : 'has the strongest JD relevance and impact';
  return `Bullet #${sug.currentBulletIndex + 1} ${detail} — pin it as the opening bullet to capture top-fold attention.`;
}

function extractReadableLeadPhrase(
  fullBulletText: string | undefined,
  fallbackLeadText: string,
  isEnDoc: boolean
): string {
  const trimmed = (fullBulletText || '').trim();
  if (!trimmed) return fallbackLeadText || '—';

  const isEnBullet =
    !isPredominantlyChinese(trimmed) && (isEnDoc || /^[A-Za-z]/.test(trimmed));

  if (isEnBullet) {
    const firstClause = trimmed.split(/[,;:.—–]/)[0]?.trim() || trimmed;
    const words = firstClause.split(/\s+/).filter(Boolean);
    if (words.length <= 5 && firstClause.length <= 46) {
      return firstClause;
    }
    const phrase = words.slice(0, 5).join(' ');
    return words.length > 5 || firstClause.length < trimmed.length ? `${phrase}…` : phrase;
  }

  const firstClause = trimmed.split(/[，,；;。：:（(]/)[0]?.trim() || trimmed;
  if (firstClause.length <= 18) {
    return firstClause;
  }
  return `${firstClause.slice(0, 16)}…`;
}

export const RecruiterSkimInspector: React.FC<RecruiterSkimInspectorProps> = ({
  document: doc,
  audit,
  activeTemplateId,
  onLocateIssue,
  onApplyRelevanceReorder,
  onHideAvatar,
  onAlignHeadline,
  onAdoptKeyword,
}) => {
  const i18n = useOptionalI18n();
  const locale: UiLocale = i18n?.locale ?? 'zh-CN';
  const isEn = locale === 'en-US';
  const copy = SKIM_COPY[locale];

  const leftEdgeScrollFade = useScrollFade();
  const localizedDoc = useMemo(() => resolveLocalizedResumeView(doc), [doc]);
  const effectiveTemplateId = activeTemplateId || localizedDoc.layout.templateId;

  const skimReport = useMemo(
    () =>
      evaluateRecruiterSkimReadability(localizedDoc, audit, {
        activeTemplateId: effectiveTemplateId,
        locale,
      }),
    [localizedDoc, audit, effectiveTemplateId, locale]
  );

  const tieredJd = useMemo(
    () =>
      parseTieredJdRequirements(
        localizedDoc.targetJd,
        localizedDoc.targetProfile?.roleCategory,
        localizedDoc
      ),
    [localizedDoc]
  );

  const reorderPlan = useMemo(() => computeRelevanceReorderPlan(localizedDoc), [localizedDoc]);

  const bulletTextById = useMemo(() => {
    const map = new Map<string, string>();
    for (const exp of localizedDoc.experience) {
      for (const b of exp.bullets) {
        map.set(b.id, b.text);
      }
    }
    for (const proj of localizedDoc.projects) {
      for (const b of proj.bullets) {
        map.set(b.id, b.text);
      }
    }
    return map;
  }, [localizedDoc]);

  const resumeFullCorpus = useMemo(
    () =>
      [
        localizedDoc.basics.headline,
        localizedDoc.basics.summary,
        ...localizedDoc.experience.flatMap((e) => [
          e.company,
          e.role,
          e.department || '',
          ...e.techStack,
          ...e.bullets.map((b) => b.text),
        ]),
        ...localizedDoc.projects.flatMap((p) => [
          p.name,
          p.role,
          p.summary || '',
          ...p.techStack,
          ...p.bullets.map((b) => b.text),
        ]),
        ...localizedDoc.skills.flatMap((s) => [s.category, ...s.items]),
        ...localizedDoc.education.flatMap((ed) => [
          ed.school,
          ed.degree,
          ed.major,
          ed.gpa || '',
          ed.honors || '',
        ]),
        ...localizedDoc.certifications,
        ...(localizedDoc.customSections || []).flatMap((cs) => [cs.title, ...cs.items]),
      ].join(' \n '),
    [localizedDoc]
  );

  const decisionMeta = getDecisionChipMeta(skimReport.estimatedDecision, isEn);
  const strongVerbCount = skimReport.leftEdgeLeadStream.filter((i) => i.isStrongLead).length;
  const totalLeftLeads = skimReport.leftEdgeLeadStream.length;
  const hasTargetJd =
    Boolean(localizedDoc.targetJd.trim()) &&
    (tieredJd.mustHaveKeywords.length > 0 || tieredJd.niceToHaveKeywords.length > 0 || tieredJd.hardGates.length > 0);

  const handleApplyReorder = () => {
    if (!onApplyRelevanceReorder || !reorderPlan.hasRecommendedChange) return;
    const movedProjects = reorderPlan.recommendedProjectOrder.filter(
      (item) => item.currentIndex !== item.recommendedIndex
    ).length;
    const pinnedBullets = reorderPlan.experienceBulletPinSuggestions.length;
    const nextDoc = applyRelevanceReorderToDocument(doc, reorderPlan, {
      reorderProjects: true,
      pinTopExperienceBullets: true,
    });
    onApplyRelevanceReorder(nextDoc, copy.reorderSuccessToast(movedProjects, pinnedBullets));
  };

  return (
    <div
      data-testid="recruiter-skim-inspector"
      className="mx-auto w-full max-w-[210mm] rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-card"
    >
      {/* Top 6-Second Retention Summary Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-separator-border pb-4">
        <div className="flex items-start gap-2.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-status-purple-background text-status-purple-text">
            <RiTimerFlashLine className="size-5" aria-hidden />
          </div>
          <div className="min-w-0">
            <h2 className="text-headline-medium text-text-primary">{copy.title}</h2>
            <p className="mt-0.5 text-caption-1-regular text-text-secondary">{copy.subtitle}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Chip
            color={decisionMeta.color}
            variant="subtle"
            data-testid="recruiter-skim-decision-chip"
            className="gap-1"
          >
            <RiShieldCheckLine className="size-3.5" aria-hidden />
            {decisionMeta.label}
          </Chip>
          <Chip
            color={
              skimReport.skimScore >= 80
                ? 'lime'
                : skimReport.skimScore >= 58
                  ? 'yellow'
                  : 'rose'
            }
            variant="subtle"
            data-testid="recruiter-skim-score-chip"
            className="tabular-nums"
          >
            {copy.scoreLabel(skimReport.skimScore)}
          </Chip>
        </div>
      </div>

      {/* Score Meter & 4 Quick KPI Tiles */}
      <div className="mt-4 rounded-2xl border border-separator-border bg-background-secondary-default p-4">
        <ProgressBar
          aria-label={copy.scoreLabel(skimReport.skimScore)}
          value={skimReport.skimScore}
          minValue={0}
          maxValue={100}
        />
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl border border-separator-border bg-background-primary-default px-3 py-2">
            <div className="text-caption-2-medium text-text-tertiary">{copy.statMetrics}</div>
            <div className="mt-0.5 text-headline-semibold text-text-primary tabular-nums">
              {skimReport.topFoldMetricTokens.length}
            </div>
          </div>
          <div className="rounded-xl border border-separator-border bg-background-primary-default px-3 py-2">
            <div className="text-caption-2-medium text-text-tertiary">{copy.statJdHooks}</div>
            <div className="mt-0.5 text-headline-semibold text-text-primary tabular-nums">
              {skimReport.topFoldMatchedMustKeywords.length}
              {tieredJd.mustHaveKeywords.length > 0 ? `/${tieredJd.mustHaveKeywords.length}` : ''}
            </div>
          </div>
          <div className="rounded-xl border border-separator-border bg-background-primary-default px-3 py-2">
            <div className="text-caption-2-medium text-text-tertiary">{copy.statStrongVerbs}</div>
            <div className="mt-0.5 text-headline-semibold text-text-primary tabular-nums">
              {strongVerbCount}/{totalLeftLeads}
            </div>
          </div>
          <div className="rounded-xl border border-separator-border bg-background-primary-default px-3 py-2">
            <div className="text-caption-2-medium text-text-tertiary">{copy.statWalls}</div>
            <div
              className={cx(
                'mt-0.5 text-headline-semibold tabular-nums',
                skimReport.wallOfTextBulletIds.length > 0
                  ? 'text-status-rose-text'
                  : 'text-status-lime-text'
              )}
            >
              {skimReport.wallOfTextBulletIds.length}
            </div>
          </div>
        </div>
      </div>

      {/* Section 1: Top-Fold 38% (112mm) Visual Hotzone & F-Pattern Left Rail */}
      <div className="mt-5 rounded-2xl border border-separator-border bg-background-secondary-default p-4">
        <div>
          <h3 className="text-body-medium text-text-primary">{copy.topFoldTitle}</h3>
          <p className="mt-0.5 text-caption-1-regular text-text-secondary">{copy.topFoldSubtitle}</p>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {/* Left column: Metric Anchors + JD Must-Have Hooks */}
          <div className="space-y-3 rounded-xl border border-separator-border bg-background-primary-default p-3.5">
            <div>
              <div className="text-caption-1-semibold text-text-secondary">
                {copy.metricAnchorsHeading}
              </div>
              {skimReport.topFoldMetricTokens.length > 0 ? (
                <div
                  data-testid="top-fold-metric-chips"
                  className="mt-2 flex flex-wrap gap-1.5"
                >
                  {skimReport.topFoldMetricTokens.map((token) => (
                    <Chip key={token} color="lime" variant="caption" className="tabular-nums">
                      {token}
                    </Chip>
                  ))}
                </div>
              ) : (
                <p className="mt-1.5 text-caption-1-regular text-text-error-primary">
                  {copy.noMetricsHint}
                </p>
              )}
            </div>

            <div className="border-t border-separator-border pt-3">
              <div className="text-caption-1-semibold text-text-secondary">
                {copy.jdHooksHeading}
              </div>
              {skimReport.topFoldMatchedMustKeywords.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {skimReport.topFoldMatchedMustKeywords.map((kw) => (
                    <Chip key={kw} color="blue" variant="caption">
                      {kw}
                    </Chip>
                  ))}
                </div>
              ) : (
                <p className="mt-1.5 text-caption-1-regular text-text-tertiary">
                  {copy.noJdHooksHint}
                </p>
              )}
            </div>
          </div>

          {/* Right column: F-Pattern Left-Edge Verb Stream with ScrollFade */}
          <div className="flex flex-col rounded-xl border border-separator-border bg-background-primary-default p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-caption-1-semibold text-text-secondary">
                {copy.leftEdgeHeading}
              </span>
              <span className="text-caption-2-regular text-text-tertiary">
                {copy.leftEdgeSubhint}
              </span>
            </div>

            {skimReport.leftEdgeLeadStream.length === 0 ? (
              <p className="mt-2 text-caption-1-regular text-text-tertiary">{copy.noBulletsHint}</p>
            ) : (
              <div className="relative mt-2 min-h-0 flex-1">
                <div
                  data-testid="left-edge-lead-stream"
                  onScroll={leftEdgeScrollFade.onScroll}
                  className="max-h-[280px] space-y-2 overflow-y-auto pe-1"
                >
                  {skimReport.leftEdgeLeadStream.map((item, idx) => {
                    const leadPhrase = extractReadableLeadPhrase(
                      bulletTextById.get(item.bulletId),
                      item.leadText,
                      localizedDoc.locale === 'en-US'
                    );
                    return (
                      <div
                        key={item.bulletId}
                        data-testid={`left-edge-lead-item-${idx}`}
                        className="flex flex-col gap-1.5 rounded-lg border border-separator-border bg-background-secondary-default px-3 py-2"
                      >
                        {/* Row 1: Index + full opening verb phrase + quick Locate button */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-1 items-baseline gap-2">
                            <span className="shrink-0 font-mono text-caption-2-semibold text-text-tertiary tabular-nums">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <span
                              data-testid="left-edge-lead-phrase"
                              className="min-w-0 break-words text-caption-1-semibold text-text-primary"
                            >
                              {leadPhrase}
                            </span>
                          </div>
                          {onLocateIssue && item.section ? (
                            <Button
                              variant="ghost"
                              size="xs"
                              leadingIcon={RiFocus3Line}
                              onClick={() =>
                                onLocateIssue({ section: item.section!, bulletId: item.bulletId })
                              }
                              aria-label={`${copy.locateFixCta} ${leadPhrase}`}
                              className="shrink-0"
                            >
                              {copy.locateFixCta}
                            </Button>
                          ) : null}
                        </div>

                        {/* Row 2: Strength rating + full company / project title */}
                        <div className="flex flex-wrap items-center gap-1.5 ps-6">
                          <Chip
                            color={item.isStrongLead ? 'lime' : 'orange'}
                            variant="caption"
                            className="shrink-0"
                          >
                            {item.isStrongLead ? copy.strongLeadBadge : copy.weakLeadBadge}
                          </Chip>
                          {item.parentTitle ? (
                            <span
                              data-testid="left-edge-lead-parent"
                              className="min-w-0 break-words text-caption-2-regular text-text-secondary"
                            >
                              {item.parentTitle}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <ScrollFade
                  progress={leftEdgeScrollFade.progress}
                  surfaceClassName="from-background-primary-default"
                />
              </div>
            )}
          </div>
        </div>

        {/* 112mm Golden Fold Divider */}
        <div
          data-testid="golden-fold-divider"
          className="mt-3.5 flex items-center gap-2 text-caption-2-semibold text-status-purple-text"
        >
          <span className="h-px flex-1 border-t border-dashed border-accent-500/45" aria-hidden />
          <span className="shrink-0 rounded-full bg-status-purple-background px-2.5 py-0.5">
            {copy.foldDividerLabel}
          </span>
          <span className="h-px flex-1 border-t border-dashed border-accent-500/45" aria-hidden />
        </div>
      </div>

      {/* Section 2: 5-Dimension Recruiter Skim Checks */}
      <div className="mt-5">
        <div>
          <h3 className="text-body-medium text-text-primary">{copy.checksTitle}</h3>
          <p className="mt-0.5 text-caption-1-regular text-text-secondary">{copy.checksSubtitle}</p>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {skimReport.checks.map((check, idx) => {
            const effectiveRole =
              localizedDoc.targetRole.trim() || extractJobMetadataFromJd(localizedDoc.targetJd).role.trim();
            const showAlignHeadline =
              check.id === 'headline-snap' &&
              check.status !== 'pass' &&
              Boolean(effectiveRole) &&
              Boolean(onAlignHeadline);
            const showHideAvatar =
              check.id === 'visual-wall-compliance' &&
              skimReport.hasForeignAvatarWarning &&
              Boolean(onHideAvatar);

            return (
              <div
                key={check.id}
                data-testid={`skim-check-${check.id}`}
                className={cx(
                  'flex flex-col justify-between gap-2.5 rounded-2xl border bg-background-secondary-default p-3.5',
                  check.status === 'fail'
                    ? 'border-border-error-default'
                    : 'border-separator-border',
                  idx === skimReport.checks.length - 1 &&
                    skimReport.checks.length % 2 === 1 &&
                    'sm:col-span-2'
                )}
              >
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5">{renderStatusIcon(check.status)}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-body-2-semibold text-text-primary">{check.label}</span>
                      <Chip color={CHECK_STATUS_CHIP_COLOR[check.status]} variant="caption">
                        {check.badge}
                      </Chip>
                    </div>
                    <p className="mt-1 text-caption-1-regular text-text-secondary">
                      {check.detail}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  {showAlignHeadline ? (
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiSparkling2Line}
                      onClick={() => onAlignHeadline!(effectiveRole)}
                    >
                      {copy.alignHeadlineCta}
                    </Button>
                  ) : null}
                  {showHideAvatar ? (
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiEyeOffLine}
                      onClick={() => onHideAvatar!()}
                    >
                      {copy.hideAvatarCta}
                    </Button>
                  ) : null}
                  {check.status !== 'pass' && onLocateIssue && check.targetRef ? (
                    <Button
                      variant="secondary"
                      size="xs"
                      leadingIcon={RiFocus3Line}
                      onClick={() => onLocateIssue(check.targetRef!)}
                    >
                      {copy.locateFixCta}
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 3: Tiered JD Requirements & Relevance Project Reordering */}
      <div className="mt-5 rounded-2xl border border-separator-border bg-background-secondary-default p-4">
        <div>
          <h3 className="text-body-medium text-text-primary">{copy.jdTierSectionTitle}</h3>
          <p className="mt-0.5 text-caption-1-regular text-text-secondary">
            {copy.jdTierSectionSubtitle}
          </p>
        </div>

        {!hasTargetJd ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-separator-border bg-background-primary-default p-4">
            <div className="min-w-0 flex-1">
              <div className="text-body-2-semibold text-text-primary">{copy.noJdCardTitle}</div>
              <p className="mt-1 text-caption-1-regular text-text-secondary">{copy.noJdCardBody}</p>
            </div>
            {onLocateIssue ? (
              <Button
                variant="secondary"
                size="small"
                leadingIcon={RiFocus3Line}
                onClick={() => onLocateIssue({ section: 'target' })}
              >
                {copy.goConfigJdCta}
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="mt-3 space-y-3.5">
            {/* Must-Have vs Nice-to-Have Split Matrix */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div
                data-testid="tiered-must-have-card"
                className="rounded-xl border border-separator-border bg-background-primary-default p-3.5"
              >
                <div className="text-caption-1-semibold text-text-primary">
                  {copy.mustHaveColumnTitle}
                </div>
                {tieredJd.mustHaveKeywords.length === 0 ? (
                  <p className="mt-1.5 text-caption-1-regular text-text-tertiary">
                    {copy.emptyTierList}
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {tieredJd.mustHaveKeywords.map((kw) => {
                      const matched = matchesKeywordOrSynonyms(
                        resumeFullCorpus,
                        kw,
                        localizedDoc.targetProfile?.roleCategory
                      );
                      return (
                        <span key={kw} className="inline-flex items-center gap-1">
                          <Chip
                            color={matched ? 'lime' : 'orange'}
                            variant="caption"
                            className="gap-1"
                          >
                            {matched ? (
                              <RiCheckboxCircleLine className="size-3" aria-hidden />
                            ) : (
                              <RiAlertLine className="size-3" aria-hidden />
                            )}
                            {kw}
                          </Chip>
                          {!matched && onAdoptKeyword ? (
                            <Button
                              variant="secondary"
                              size="xs"
                              leadingIcon={RiAddLine}
                              onClick={() => onAdoptKeyword(kw)}
                            >
                              {copy.addSkillCta}
                            </Button>
                          ) : null}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>

              <div
                data-testid="tiered-nice-to-have-card"
                className="rounded-xl border border-separator-border bg-background-primary-default p-3.5"
              >
                <div className="text-caption-1-semibold text-text-primary">
                  {copy.niceToHaveColumnTitle}
                </div>
                {tieredJd.niceToHaveKeywords.length === 0 ? (
                  <p className="mt-1.5 text-caption-1-regular text-text-tertiary">
                    {copy.emptyTierList}
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {tieredJd.niceToHaveKeywords.map((kw) => {
                      const matched = matchesKeywordOrSynonyms(
                        resumeFullCorpus,
                        kw,
                        localizedDoc.targetProfile?.roleCategory
                      );
                      return (
                        <span key={kw} className="inline-flex items-center gap-1">
                          <Chip
                            color={matched ? 'cyan' : 'yellow'}
                            variant="caption"
                            className="gap-1"
                          >
                            {matched ? (
                              <RiCheckboxCircleLine className="size-3" aria-hidden />
                            ) : (
                              <RiAlertLine className="size-3" aria-hidden />
                            )}
                            {kw}
                          </Chip>
                          {!matched && onAdoptKeyword ? (
                            <Button
                              variant="secondary"
                              size="xs"
                              leadingIcon={RiAddLine}
                              onClick={() => onAdoptKeyword(kw)}
                            >
                              {copy.addSkillCta}
                            </Button>
                          ) : null}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Hard Gates Verification (Degree / Years / Language & Certs) */}
            {tieredJd.hardGates.length > 0 ? (
              <div
                data-testid="tiered-hard-gates"
                className="rounded-xl border border-separator-border bg-background-primary-default p-3.5"
              >
                <div className="text-caption-1-semibold text-text-primary">
                  {copy.hardGatesTitle}
                </div>
                <div className="mt-2 space-y-2">
                  {tieredJd.hardGates.map((gate, idx) => (
                    <div
                      key={`${gate.kind}-${idx}`}
                      className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-separator-border bg-background-secondary-default px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Chip color="neutral" variant="caption">
                            {copy.gateKindLabels[gate.kind]}
                          </Chip>
                          <span className="text-body-2-medium text-text-primary">
                            {gate.rawRequirement}
                          </span>
                        </div>
                        <p className="mt-1 text-caption-1-regular text-text-secondary">
                          {formatHardGateNoteForLocale(gate, isEn)}
                        </p>
                      </div>
                      <Chip
                        color={GATE_STATUS_CHIP_COLOR[gate.resumeStatus]}
                        variant="caption"
                        className="shrink-0"
                      >
                        {copy.gateStatusLabels[gate.resumeStatus]}
                      </Chip>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Project Relevance Reorder Preview & 1-Click Action */}
            <div
              data-testid="relevance-reorder-card"
              className="rounded-xl border border-separator-border bg-background-primary-default p-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-body-2-semibold text-text-primary">{copy.reorderTitle}</div>
                <Chip color="blue" variant="caption">
                  {copy.reorderComplianceBadge}
                </Chip>
              </div>

              {reorderPlan.recommendedProjectOrder.length > 0 ? (
                <div className="mt-2.5 space-y-2">
                  {reorderPlan.recommendedProjectOrder.map((item) => {
                    const movedUp = item.recommendedIndex < item.currentIndex;
                    const changed = item.recommendedIndex !== item.currentIndex;
                    return (
                      <div
                        key={item.projectId}
                        className={cx(
                          'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2',
                          movedUp
                            ? 'border-accent-500/40 bg-status-blue-background/30'
                            : 'border-separator-border bg-background-secondary-default'
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 font-mono text-caption-1-semibold text-text-primary tabular-nums">
                              #{item.currentIndex + 1}
                              {changed ? (
                                <>
                                  <RiArrowRightLine className="size-3 text-accent-600" aria-hidden />
                                  <span className="text-accent-600">
                                    #{item.recommendedIndex + 1}
                                  </span>
                                </>
                              ) : null}
                            </span>
                            <span className="truncate text-body-2-medium text-text-primary">
                              {item.projectName}
                            </span>
                          </div>
                          {item.matchedMustKeywords.length > 0 || item.matchedNiceKeywords.length > 0 ? (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {item.matchedMustKeywords.slice(0, 4).map((kw) => (
                                <Chip key={kw} color="lime" variant="caption">
                                  {kw}
                                </Chip>
                              ))}
                              {item.matchedNiceKeywords.slice(0, 2).map((kw) => (
                                <Chip key={kw} color="cyan" variant="caption">
                                  {kw}
                                </Chip>
                              ))}
                            </div>
                          ) : null}
                        </div>
                        <Chip color={movedUp ? 'blue' : 'neutral'} variant="caption" className="tabular-nums">
                          {copy.scoreUnit(item.relevanceScore)}
                        </Chip>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {reorderPlan.experienceBulletPinSuggestions.length > 0 ? (
                <div className="mt-3 space-y-1.5 border-t border-separator-border pt-3">
                  <div className="text-caption-1-semibold text-text-secondary">
                    {copy.expPinHeading}
                  </div>
                  {reorderPlan.experienceBulletPinSuggestions.map((sug) => (
                    <div
                      key={`${sug.experienceId}-${sug.recommendedTopBulletId}`}
                      className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-separator-border bg-background-secondary-default px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-body-2-medium text-text-primary">
                          {sug.companyAndRole}
                        </div>
                        <p className="mt-0.5 text-caption-1-regular text-text-secondary">
                          {formatBulletPinReasonForLocale(sug, isEn)}
                        </p>
                      </div>
                      <Chip color="soft" variant="caption" className="shrink-0 tabular-nums">
                        {copy.budgetTag(sug.recommendedBulletBudget)}
                      </Chip>
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                {reorderPlan.hasRecommendedChange && onApplyRelevanceReorder ? (
                  <Button
                    variant="primary"
                    size="small"
                    leadingIcon={RiArrowUpLine}
                    onClick={handleApplyReorder}
                  >
                    {copy.reorderApplyCta}
                  </Button>
                ) : (
                  <p className="text-caption-1-regular text-text-tertiary">
                    {copy.reorderNoChangeHint}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
