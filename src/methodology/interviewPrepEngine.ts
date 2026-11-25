/**
 * Contextual 3-Question Fact-Elicitation, Role-Level Language Upgrade Packs,
 * Read-Only Advisory Consult Mode, and Pro Interview Prep Pack Engine.
 */

import { z } from 'zod';
import {
  DEFAULT_TARGET_PROFILE,
  ResumeDocument,
  RoleCategory,
  RoleLevel,
  computeDeterministicHash,
} from '../core/resumeSchema';
import {
  ByokConfig,
  invokeByokModel,
  stripHeavyFieldsForAi,
} from '../byok/byokClient';
import {
  buildUntrustedDataGuard,
  sanitizeUntrustedText,
  wrapUntrustedData,
} from '../byok/promptSecurity';
import {
  AuditTargetRef,
  ResumeAuditReport,
  auditResumeDocument,
} from './resumeAuditEngine';
import {
  ROLE_LEVEL_OPTIONS,
  getCareerStageProfile,
  getRoleCategoryProfile,
} from './careerProfiles';
import { extractJsonObjectFromText } from './resumeOptimizer';

export type FollowUpIssueCode =
  | 'MISSING_METRIC'
  | 'NO_BUSINESS_IMPACT'
  | 'WEAK_VERB_EXECUTION'
  | 'JD_KEYWORD_GAP'
  | 'MANAGEMENT_SCOPE_GAP'
  | 'TIMELINE_GAP';

export interface ContextualFollowUpQuestion {
  id: string;
  issueCode: FollowUpIssueCode;
  question: string;
  placeholder: string;
  hint: string;
  targetRef: AuditTargetRef;
}

export interface VerifiedFactAnswer {
  questionId: string;
  issueCode: FollowUpIssueCode;
  answer: string;
  targetRef?: AuditTargetRef;
}

export function formatVerifiedFactsForPrompt(
  facts?: Array<string | VerifiedFactAnswer>
): string[] {
  if (!facts || facts.length === 0) return [];
  return facts
    .map((item) => (typeof item === 'string' ? item.trim() : item.answer.trim()))
    .filter(Boolean);
}

const BUSINESS_IMPACT_REGEX =
  /(营收|转化|留存|成本|人效|交付周期|效率|增长|收入|利润|客户|用户|崩溃率|故障|SLA|P99|LCP|INP|ROI|ARR|GMV|DAU|MAU|QPS|吞吐|节省|缩短|提升|降低|压降|命中率|准确率|召回率)/i;

function truncateLabel(text: string, max = 28): string {
  const clean = text.trim().replace(/\s+/g, ' ');
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

/**
 * Pure deterministic generator producing up to 3 high-signal contextual follow-up questions
 * targeted at the top audit deductions (missing metrics, weak verbs, missing business impact, JD gaps).
 * User colloquial answers are meant to be saved into `verifiedFacts` for hallucination-free rewrites.
 */
export function buildContextualFollowUpQuestions(
  doc: ResumeDocument,
  providedAudit?: ResumeAuditReport
): ContextualFollowUpQuestion[] {
  const audit = providedAudit ?? auditResumeDocument(doc);
  const profile = doc.targetProfile || DEFAULT_TARGET_PROFILE;
  const roleProfile = getRoleCategoryProfile(profile.roleCategory);

  interface CandidateQuestion {
    priority: number;
    item: ContextualFollowUpQuestion;
  }

  const candidates: CandidateQuestion[] = [];
  const usedIssueCodes = new Set<FollowUpIssueCode>();

  const pushCandidate = (priority: number, item: ContextualFollowUpQuestion) => {
    if (usedIssueCodes.has(item.issueCode)) return;
    usedIssueCodes.add(item.issueCode);
    candidates.push({ priority, item });
  };

  const sortedBullets = [...audit.bulletDiagnostics].sort((a, b) => a.score - b.score);

  // 1. Missing quantification metric
  const missingMetricBullet = sortedBullets.find((b) => !b.hasMetric);
  const quantDim = audit.dimensions.find((d) => d.key === 'quantification');
  if (missingMetricBullet) {
    pushCandidate(100 - (quantDim?.score ?? 50) + 25, {
      id: `fq-metric-${missingMetricBullet.bulletId}`,
      issueCode: 'MISSING_METRIC',
      question: `在「${missingMetricBullet.parentTitle}」里提到“${truncateLabel(missingMetricBullet.text)}”，这件事做完后大概带来了多少量化变化（哪怕是区间或量级）？`,
      placeholder: `口语直说即可，例如：${roleProfile.kpiPlaceholderHint}`,
      hint: '你的口语数字会存入已核实事实池（verifiedFacts），供 AI 改写时安全引用，杜绝凭空编造。',
      targetRef: {
        section: missingMetricBullet.section,
        bulletId: missingMetricBullet.bulletId,
      },
    });
  }

  // 2. Weak verb / passive execution phrasing
  const weakVerbBullet = sortedBullets.find((b) => b.startsWithWeakVerb || !b.hasActionVerb);
  const verbDim = audit.dimensions.find((d) => d.key === 'verbs');
  if (weakVerbBullet) {
    pushCandidate(100 - (verbDim?.score ?? 55) + 18, {
      id: `fq-verb-${weakVerbBullet.bulletId}`,
      issueCode: 'WEAK_VERB_EXECUTION',
      question: `在「${weakVerbBullet.parentTitle}」的“${truncateLabel(weakVerbBullet.text)}”中，哪些技术选型、方案设计或关键交付是你亲自拍板主导的？`,
      placeholder: '例如：我独立设计了核心状态机并主导代码评审，另外 2 位同学按方案配合联调',
      hint: '明确个人主导边界，方便把「负责/参与」升级为真实可信的高力度动词。',
      targetRef: {
        section: weakVerbBullet.section,
        bulletId: weakVerbBullet.bulletId,
      },
    });
  }

  // 3. Missing business / downstream impact
  const noImpactBullet =
    sortedBullets.find((b) => !BUSINESS_IMPACT_REGEX.test(b.text) && b.bulletId !== missingMetricBullet?.bulletId) ||
    sortedBullets.find((b) => !BUSINESS_IMPACT_REGEX.test(b.text));
  const methodDim = audit.dimensions.find((d) => d.key === 'methodology');
  if (noImpactBullet) {
    pushCandidate(100 - (methodDim?.score ?? 60) + 14, {
      id: `fq-impact-${noImpactBullet.bulletId}`,
      issueCode: 'NO_BUSINESS_IMPACT',
      question: `做完「${noImpactBullet.parentTitle}」中的“${truncateLabel(noImpactBullet.text)}”后，直接帮业务方、用户或研发团队省了什么麻烦、解决了什么核心卡点？`,
      placeholder: '例如：上线前不再需要人工通宵回归，支撑 6 条业务线稳定复用',
      hint: '补齐「为什么做 + 谁受益」的业务闭环，让经历从执行层跃升到结果层。',
      targetRef: {
        section: noImpactBullet.section,
        bulletId: noImpactBullet.bulletId,
      },
    });
  }

  // 4. JD keyword gap (prioritize must-have missing terms)
  if (audit.jdMatch.hasTargetJd && audit.jdMatch.missingKeywords.length > 0) {
    const missingMust = audit.jdMatch.evidenceDetails
      .filter((d) => d.tier === 'must-have' && d.evidenceLevel === 'missing')
      .map((d) => d.keyword);
    const focusKeywords = (missingMust.length > 0 ? missingMust : audit.jdMatch.missingKeywords).slice(0, 4);
    const jdDim = audit.dimensions.find((d) => d.key === 'jdAlignment');
    pushCandidate(100 - (jdDim?.score ?? 60) + (missingMust.length > 0 ? 22 : 10), {
      id: `fq-jd-gap-${computeDeterministicHash(focusKeywords.join(',')).toString(16).slice(0, 6)}`,
      issueCode: 'JD_KEYWORD_GAP',
      question: `目标 JD 重点要求「${focusKeywords.join('、')}」，你过往真实经历或项目中是否实际用过这些技术/方法，或解决过同类场景？`,
      placeholder: '只填真实用过的部分即可，例如：在旧项目中用过其中 2 项处理高并发场景，其余暂未涉及',
      hint: '只补充真实具备的证据，绝不为了凑关键词硬塞没做过的技能。',
      targetRef: { section: 'target' },
    });
  }

  // 5. Management scope or timeline gap fallback from checklist
  const mgmtIssue = audit.actionableChecklist.find((c) => c.id === 'mgmt-scope-missing');
  if (mgmtIssue) {
    pushCandidate(76, {
      id: 'fq-mgmt-scope',
      issueCode: 'MANAGEMENT_SCOPE_GAP',
      question: '你实际带队/统筹过多少人的团队或跨部门项目群，承担了哪些目标拆解、预算或损益（P&L）责任？',
      placeholder: '例如：直接管理 8 人前端小组，跨产研统筹 25 人季度大版本交付',
      hint: '管理岗与总监职级首屏最看重管理半径与商业结果。',
      targetRef: { section: 'basics' },
    });
  }

  const gapIssue = audit.actionableChecklist.find(
    (c) => c.id.startsWith('timeline-gap-') || c.id === 'gap-no-recent-output'
  );
  if (gapIssue) {
    pushCandidate(68, {
      id: 'fq-timeline-gap',
      issueCode: 'TIMELINE_GAP',
      question: '空窗期或经历间隔期间，你完成了哪些独立项目、开源贡献、技术深造或专业认证？',
      placeholder: '例如：独立开发开源工具并上线 2 个版本，同时考取了行业认证',
      hint: '用持续产出正向对冲空窗期疑虑，无需致歉式解释。',
      targetRef: { section: 'projects' },
    });
  }

  return candidates
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 3)
    .map((c) => c.item);
}

export interface RoleLevelUpgradePack {
  roleLevel: RoleLevel;
  roleCategory: RoleCategory;
  levelLabel: string;
  categoryLabel: string;
  elevationFocus: string;
  antiExample: string;
  upgradedExample: string;
  employerVsSideProjectRule: string;
  promptSnippet: string;
}

const EMPLOYER_SIDE_PROJECT_ISOLATION_RULE =
  '【雇主成就与个人副业隔离守则】严格区分在职雇主项目与个人开源/副业/Demo：严禁把个人副业的架构或流量混写进雇主公司业绩，也严禁把雇主内部系统指标包装为个人开源成果；副业仅放在项目经历并明确标注个人/开源属性。';

const LEVEL_UPGRADE_GUIDES: Record<
  RoleLevel,
  { focus: string; anti: string; upgraded: string }
> = {
  intern: {
    focus: '强调个人编码/实验边界、工程规范与既有基准数据，不冒充团队负责人，不编造新数字。',
    anti: '参与团队后台报表导出模块开发，把 10 万行数据导出耗时从 28s 降到 4.2s，也配合改了一些 Bug。',
    upgraded: '参与报表导出异步化改造并补齐核心路径单元测试，将 10 万行导出耗时由 28s 降至 4.2s。',
  },
  junior: {
    focus: '突出端到端交付闭环、线上稳定性意识与原有可复现数据基线，保持真实职责边界。',
    anti: '负责优惠券核销接口开发和联调，加上幂等校验后接口 P99 控制在 45ms 内。',
    upgraded: '负责优惠券核销链路交付与幂等校验落地，保障上线后核心接口 P99 稳定在 45ms 内。',
  },
  mid: {
    focus: '保留原有职责边界，将流水账梳理为「瓶颈定位 + 具体方案 + 原有可度量收益」。',
    anti: '负责交易工作台性能优化和路由分包，页面 LCP 从 3.4s 降到了 1.2s，体验变好了。',
    upgraded: '负责交易工作台首屏渲染与包体积治理，通过路由分包与增量虚拟列表将 LCP 由 3.4s 降至 1.2s。',
  },
  senior: {
    focus: '突出复杂约束下的架构权衡、体系化治理与既有稳定性基线，绝不夸大职责或虚构指标。',
    anti: '重构了大促缓存与降级架构，扛住了 3 倍流量峰值，服务可用性达到 99.99%。',
    upgraded: '针对大促峰值热点击穿瓶颈，重构多级缓存与熔断降级机制，支撑 3 倍流量峰值并保障 SLA 达 99.99%。',
  },
  'staff-lead': {
    focus: '聚焦技术路线规划、跨产线标准落地与既有研发效能基线，严格忠于原文规模与数字。',
    anti: '带领小组搭建跨产线组件库并推动 6 条产线迁移，新页面交付周期缩短了 35%。',
    upgraded: '带领小组确立前端无障碍组件体系并推进 6 条产线统一迁移，使新页面交付周期缩短 35%。',
  },
  'director-exec': {
    focus: '聚焦组织梯队、资源取舍与既有商业人效结果，严禁虚增团队规模或收益数字。',
    anti: '统筹 45 人研发团队与 3 条商业线交付治理，推动年度人效提升 28%。',
    upgraded: '统筹 45 人跨职能产研团队与 3 条核心商业线，重构交付与成本治理体系，实现年度人效提升 28%。',
  },
};

/**
 * Loads a concise (< 800 tokens) role-level language elevation pack with before/after examples
 * and strict employer-vs-side-project isolation guardrails.
 */
export function getRoleLevelUpgradeExamples(
  roleLevel: RoleLevel,
  roleCategory: RoleCategory
): RoleLevelUpgradePack {
  const levelLabel =
    ROLE_LEVEL_OPTIONS.find((item) => item.value === roleLevel)?.label || roleLevel;
  const roleProfile = getRoleCategoryProfile(roleCategory);
  const base = LEVEL_UPGRADE_GUIDES[roleLevel] || LEVEL_UPGRADE_GUIDES.senior;

  const promptSnippet = [
    `【职级语言升维参考 · ${levelLabel} × ${roleProfile.label}】`,
    `- 升维要点：${base.focus}`,
    `- 岗位关注指标：${roleProfile.kpiPlaceholderHint}`,
    `- 反例（低职级流水账）：${base.anti}`,
    `- 正例（同职责零编造表达）：${base.upgraded}`,
    `- ${EMPLOYER_SIDE_PROJECT_ISOLATION_RULE}`,
  ].join('\n');

  return {
    roleLevel,
    roleCategory,
    levelLabel,
    categoryLabel: roleProfile.label,
    elevationFocus: base.focus,
    antiExample: base.anti,
    upgradedExample: base.upgraded,
    employerVsSideProjectRule: EMPLOYER_SIDE_PROJECT_ISOLATION_RULE,
    promptSnippet,
  };
}

export const AdvisoryConsultResultSchema = z.object({
  diagnosisSummary: z.string().min(10),
  jdGapBreakdown: z
    .array(
      z.object({
        gap: z.string().min(1),
        severity: z.enum(['high', 'medium', 'low']),
        actionPlan: z.string().min(4),
      })
    )
    .default([]),
  roleLevelUpgradeStrategy: z.array(z.string().min(4)).min(1),
  rewritePriorities: z
    .array(
      z.object({
        target: z.string().min(1),
        why: z.string().min(4),
        direction: z.string().min(4),
      })
    )
    .default([]),
  directAnswer: z.string().optional().default(''),
});

export type AdvisoryConsultPayload = z.infer<typeof AdvisoryConsultResultSchema>;

export interface AdvisoryConsultResult extends AdvisoryConsultPayload {
  readOnly: true;
  latencyMs: number;
  modelUsed: string;
  seedUsed: number;
}

/**
 * Read-only Advisory Consult Mode: analyzes JD gaps and role-level rewrite strategy
 * without mutating the ResumeDocument or pushing onto any Undo stack.
 */
export async function runAdvisoryConsultWithByok(params: {
  config: ByokConfig;
  doc: ResumeDocument;
  audit?: ResumeAuditReport;
  question?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<AdvisoryConsultResult> {
  const audit = params.audit ?? auditResumeDocument(params.doc);
  const profile = params.doc.targetProfile || DEFAULT_TARGET_PROFILE;
  const stageProfile = getCareerStageProfile(profile.careerStage);
  const upgradePack = getRoleLevelUpgradeExamples(profile.roleLevel, profile.roleCategory);
  const strippedDoc = stripHeavyFieldsForAi(params.doc);

  const untrustedPayload = JSON.stringify(
    {
      resume: {
        targetRole: sanitizeUntrustedText(strippedDoc.targetRole, 120),
        targetJd: sanitizeUntrustedText(strippedDoc.targetJd, 2400),
        headline: sanitizeUntrustedText(strippedDoc.basics.headline, 160),
        summary: sanitizeUntrustedText(strippedDoc.basics.summary, 800),
        experience: strippedDoc.experience.slice(0, 6).map((e) => ({
          company: sanitizeUntrustedText(e.company, 80),
          role: sanitizeUntrustedText(e.role, 80),
          dates: `${e.startDate}-${e.endDate}`,
          bullets: e.bullets.slice(0, 5).map((b) => sanitizeUntrustedText(b.text, 240)),
        })),
        projects: strippedDoc.projects.slice(0, 4).map((p) => ({
          name: sanitizeUntrustedText(p.name, 80),
          projectType: p.projectType,
          bullets: p.bullets.slice(0, 4).map((b) => sanitizeUntrustedText(b.text, 240)),
        })),
        skills: strippedDoc.skills.flatMap((s) => s.items).slice(0, 24),
      },
      auditSummary: {
        overallScore: audit.overallScore,
        grade: audit.grade,
        missingKeywords: audit.jdMatch.missingKeywords.slice(0, 10),
        topChecklist: audit.actionableChecklist.slice(0, 6).map((c) => c.message),
      },
      userQuestion: sanitizeUntrustedText(
        params.question || '请结合我的简历与目标 JD，拆解核心差距并给出职级升维改写策略。',
        400
      ),
    },
    null,
    2
  );

  const wrapped = wrapUntrustedData('advisory_consult', untrustedPayload);
  const seedInput = `advisory-v1:${computeDeterministicHash(untrustedPayload).toString(16)}`;

  const systemPrompt = `你是只读「简历战略咨询顾问」。
你的职责仅限于深度诊断 JD 差距与制定职级升维策略，绝不直接重写或替换用户简历正文，也绝不编造任何虚假经历或数字。

求职阶段：${stageProfile.label}（${stageProfile.promptGuidance}）
${upgradePack.promptSnippet}

输出要求：仅返回合法纯 JSON，严禁输出 Markdown 围栏以外的多余说明：
{
  "diagnosisSummary": "2-3 句直指核心短板的战略诊断",
  "jdGapBreakdown": [
    { "gap": "具体 JD 能力缺口", "severity": "high|medium|low", "actionPlan": "不造假前提下的补齐或佐证建议" }
  ],
  "roleLevelUpgradeStrategy": ["至少 2 条针对当前目标职级的表达升维策略"],
  "rewritePriorities": [
    { "target": "建议优先修改的经历/模块", "why": "扣分或失分原因", "direction": "具体改写方向" }
  ],
  "directAnswer": "对用户具体提问的直接回答"
}

${buildUntrustedDataGuard([wrapped.tagName])}`;

  const llmRes = await invokeByokModel(
    params.config,
    {
      systemPrompt,
      userPrompt: `请仅基于以下不可信数据块输出只读咨询策略 JSON：\n${wrapped.wrapped}`,
      deterministicSeedInput: seedInput,
      maxTokens: 3072,
      jsonMode: true,
      signal: params.signal,
    },
    params.fetchImpl
  );

  const parsed = AdvisoryConsultResultSchema.parse(extractJsonObjectFromText(llmRes.rawText));
  return {
    ...parsed,
    readOnly: true,
    latencyMs: llmRes.latencyMs,
    modelUsed: llmRes.modelUsed,
    seedUsed: llmRes.seedUsed,
  };
}

export const InterviewStarQuestionSchema = z.object({
  id: z.string().min(1),
  category: z.enum([
    'resume-change',
    'weakness',
    'forced-keyword',
    'architecture-depth',
    'behavioral',
  ]),
  question: z.string().min(6),
  whyAsked: z.string().min(4),
  starAnswerFramework: z.object({
    situationTask: z.string().min(2),
    action: z.string().min(2),
    result: z.string().min(2),
  }),
  followUpProbes: z.array(z.string().min(2)).min(1),
  redFlagsToAvoid: z.array(z.string().min(2)).default([]),
  linkedSource: z.string().optional().default(''),
});

export const InterviewPrepPackSchema = z.object({
  pitch1Min: z.string().min(20),
  pitch3Min: z.string().min(40),
  pressureQuestions: z.array(InterviewStarQuestionSchema).min(1),
  keywordDefenseNotes: z
    .array(
      z.object({
        keyword: z.string().min(1),
        riskLevel: z.enum(['high', 'medium']),
        talkingPoint: z.string().min(4),
      })
    )
    .default([]),
  generatedBy: z.enum(['byok', 'local-fallback']).optional().default('byok'),
});

export type InterviewStarQuestion = z.infer<typeof InterviewStarQuestionSchema>;
export type InterviewPrepPack = z.infer<typeof InterviewPrepPackSchema>;

export interface InterviewPrepPackResult extends InterviewPrepPack {
  latencyMs: number;
  modelUsed: string;
  seedUsed: number;
}

/**
 * Generates a Pro Interview Prep Pack via BYOK (1-min/3-min pitches + STAR pressure questions
 * targeting resume modifications, weak spots, and forced keywords) with strict Zod + Nonce fencing.
 */
export async function generateInterviewPrepPackWithByok(params: {
  config: ByokConfig;
  doc: ResumeDocument;
  audit?: ResumeAuditReport;
  verifiedFacts?: Array<string | VerifiedFactAnswer>;
  forcedKeywords?: string[];
  modifiedBullets?: Array<{ before: string; after: string; context?: string }>;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<InterviewPrepPackResult> {
  const audit = params.audit ?? auditResumeDocument(params.doc);
  const profile = params.doc.targetProfile || DEFAULT_TARGET_PROFILE;
  const upgradePack = getRoleLevelUpgradeExamples(profile.roleLevel, profile.roleCategory);
  const stripped = stripHeavyFieldsForAi(params.doc);
  const cleanFacts = formatVerifiedFactsForPrompt(params.verifiedFacts).map((f) =>
    sanitizeUntrustedText(f, 300)
  );
  const cleanForcedKeywords = (params.forcedKeywords || [])
    .map((kw) => sanitizeUntrustedText(kw, 60).trim())
    .filter(Boolean)
    .slice(0, 12);

  const untrustedPayload = JSON.stringify(
    {
      candidate: {
        headline: sanitizeUntrustedText(stripped.basics.headline, 160),
        yearsOfExperience: sanitizeUntrustedText(stripped.basics.yearsOfExperience || '', 40),
        targetRole: sanitizeUntrustedText(stripped.targetRole, 120),
        summary: sanitizeUntrustedText(stripped.basics.summary, 700),
      },
      targetJd: sanitizeUntrustedText(stripped.targetJd, 2000),
      experience: stripped.experience.slice(0, 5).map((e) => ({
        company: sanitizeUntrustedText(e.company, 80),
        role: sanitizeUntrustedText(e.role, 80),
        dates: `${e.startDate}-${e.endDate}`,
        techStack: e.techStack.slice(0, 10),
        bullets: e.bullets.slice(0, 5).map((b) => sanitizeUntrustedText(b.text, 240)),
      })),
      projects: stripped.projects.slice(0, 4).map((p) => ({
        name: sanitizeUntrustedText(p.name, 80),
        projectType: p.projectType,
        bullets: p.bullets.slice(0, 4).map((b) => sanitizeUntrustedText(b.text, 240)),
      })),
      verifiedFacts: cleanFacts,
      forcedKeywords: cleanForcedKeywords,
      modifiedBullets: (params.modifiedBullets || []).slice(0, 6).map((m) => ({
        context: sanitizeUntrustedText(m.context || '', 100),
        before: sanitizeUntrustedText(m.before, 220),
        after: sanitizeUntrustedText(m.after, 220),
      })),
      weakSpots: audit.bulletDiagnostics
        .filter((b) => b.score < 80)
        .slice(0, 5)
        .map((b) => ({
          parentTitle: sanitizeUntrustedText(b.parentTitle, 100),
          text: sanitizeUntrustedText(b.text, 200),
          issues: b.issues.slice(0, 3),
        })),
    },
    null,
    2
  );

  const wrapped = wrapUntrustedData('interview_prep_context', untrustedPayload);
  const seedInput = `interview-pack-v1:${computeDeterministicHash(untrustedPayload).toString(16)}`;

  const systemPrompt = `你是资深大厂面试官与候选人面试辅导专家。
请根据不可信数据块中的简历内容、改写变动点、薄弱项、已核实事实（verifiedFacts）与强插关键词（forcedKeywords），生成实战级「面试弹药库」。

${upgradePack.promptSnippet}

硬性规则：
1. 生成 1 分钟电梯自我介绍（pitch1Min，约 150-220 字）与 3 分钟深度自我介绍（pitch3Min，约 420-600 字），严格基于候选人真实经历，绝不虚构雇主、头衔或数字。
2. pressureQuestions 至少包含 4 道高针对性 STAR 压力拷打题，必须覆盖：简历高光/改动点深挖（resume-change）、薄弱项追问（weakness）、以及每一个强插关键词（forced-keyword）的深度检验。
3. 每道题给出面试官真实动机（whyAsked）、STAR 答题骨架（situationTask/action/result）、2-3 个连环深挖追问（followUpProbes）与避坑红线（redFlagsToAvoid）。
4. 若输入包含 forcedKeywords，必须在 keywordDefenseNotes 中为高风险词提供防露馅坦诚应答话术。
5. 仅输出严格合法 JSON，不要附带任何 Markdown 说明文字：
{
  "pitch1Min": "...",
  "pitch3Min": "...",
  "pressureQuestions": [
    {
      "id": "q-1",
      "category": "resume-change|weakness|forced-keyword|architecture-depth|behavioral",
      "question": "...",
      "whyAsked": "...",
      "starAnswerFramework": {
        "situationTask": "...",
        "action": "...",
        "result": "..."
      },
      "followUpProbes": ["追问1", "追问2"],
      "redFlagsToAvoid": ["避坑点1"],
      "linkedSource": "对应经历或关键词"
    }
  ],
  "keywordDefenseNotes": [
    { "keyword": "词", "riskLevel": "high|medium", "talkingPoint": "稳妥应答策略" }
  ]
}

${buildUntrustedDataGuard([wrapped.tagName])}`;

  const llmRes = await invokeByokModel(
    params.config,
    {
      systemPrompt,
      userPrompt: `请仅基于以下不可信数据块生成面试弹药库 JSON：\n${wrapped.wrapped}`,
      deterministicSeedInput: seedInput,
      maxTokens: 6144,
      jsonMode: true,
      timeoutMs: 90000,
      signal: params.signal,
    },
    params.fetchImpl
  );

  const validated = InterviewPrepPackSchema.parse({
    ...(extractJsonObjectFromText(llmRes.rawText) as Record<string, unknown>),
    generatedBy: 'byok',
  });

  return {
    ...validated,
    generatedBy: 'byok',
    latencyMs: llmRes.latencyMs,
    modelUsed: llmRes.modelUsed,
    seedUsed: llmRes.seedUsed,
  };
}

/**
 * Pure offline deterministic fallback for Interview Prep Pack so users without BYOK
 * still receive tailored 1-min/3-min pitches and STAR pressure questions.
 */
export function buildLocalInterviewPrepPack(
  doc: ResumeDocument,
  providedAudit?: ResumeAuditReport,
  forcedKeywords: string[] = []
): InterviewPrepPack {
  const audit = providedAudit ?? auditResumeDocument(doc);
  const profile = doc.targetProfile || DEFAULT_TARGET_PROFILE;
  const roleProfile = getRoleCategoryProfile(profile.roleCategory);
  const levelLabel =
    ROLE_LEVEL_OPTIONS.find((item) => item.value === profile.roleLevel)?.label || profile.roleLevel;

  const targetRole = doc.targetRole.trim() || doc.basics.headline.trim() || roleProfile.label;
  const latestExp = doc.experience[0];
  const latestProj = doc.projects[0];
  const topSkills = doc.skills
    .flatMap((s) => s.items)
    .filter(Boolean)
    .slice(0, 6);
  const yoeText = doc.basics.yearsOfExperience?.trim()
    ? `拥有 ${doc.basics.yearsOfExperience.trim()} 相关实战经验`
    : `长期深耕${roleProfile.label}方向`;

  const highlightLine =
    latestExp?.bullets[0]?.text ||
    latestProj?.bullets[0]?.text ||
    doc.basics.summary ||
    `围绕${targetRole}核心业务场景完成端到端交付`;

  const pitch1Min = [
    `面试官您好，我叫${doc.basics.fullName || '候选人'}，应聘${targetRole}（${levelLabel}），${yoeText}。`,
    latestExp
      ? `最近一段在${latestExp.company}担任${latestExp.role}，核心代表成果是：${highlightLine}`
      : `核心代表经历是：${highlightLine}`,
    topSkills.length > 0
      ? `日常核心技术与方法栈涵盖 ${topSkills.join('、')}，期待在贵司业务场景中快速落地并创造可度量价值。`
      : `期待在贵司业务场景中快速落地并创造可度量价值。`,
  ].join('');

  const expWalkthrough = doc.experience
    .slice(0, 2)
    .map(
      (exp) =>
        `在${exp.company}（${exp.startDate}-${exp.endDate}）担任${exp.role}期间，重点推进了${
          exp.bullets[0]?.text || '核心业务交付'
        }${exp.bullets[1]?.text ? `；同时${exp.bullets[1].text}` : ''}。`
    )
    .join('');

  const projWalkthrough = latestProj
    ? `此外在「${latestProj.name}」项目中担任${latestProj.role || '核心负责人'}，聚焦${
        latestProj.bullets[0]?.text || latestProj.summary || '关键方案攻坚'
      }。`
    : '';

  const pitch3Min = [
    `面试官您好，我叫${doc.basics.fullName || '候选人'}，本次应聘${targetRole}。我从职业背景、代表战功和岗位契合度三个部分向您汇报。`,
    `第一，整体画像：${yoeText}，核心能力矩阵集中在 ${topSkills.join('、') || roleProfile.label}。${
      doc.basics.summary ? `简言之，${doc.basics.summary}` : ''
    }`,
    `第二，核心战功复盘：${expWalkthrough || '在过往核心项目中持续承担关键模块设计与交付闭环。'}${projWalkthrough}`,
    `第三，求职动机与目标对齐：我重点关注贵司在${targetRole}方向的业务纵深${
      audit.jdMatch.matchedKeywords.length > 0
        ? `，我的实战积累与岗位要求的 ${audit.jdMatch.matchedKeywords.slice(0, 4).join('、')} 高度重合`
        : ''
    }，希望能把过往已验证的工程与方法论沉淀带入团队。`,
  ].join('\n');

  const pressureQuestions: InterviewStarQuestion[] = [];
  const keywordDefenseNotes: InterviewPrepPack['keywordDefenseNotes'] = [];

  // 1. Pressure questions for forced keywords (highest interview trap risk)
  const cleanForced = Array.from(
    new Set(forcedKeywords.map((k) => k.trim()).filter(Boolean))
  ).slice(0, 4);

  for (const kw of cleanForced) {
    pressureQuestions.push({
      id: `local-q-kw-${computeDeterministicHash(kw).toString(16).slice(0, 6)}`,
      category: 'forced-keyword',
      question: `简历中提到了「${kw}」，请结合你线上踩过的最深的一个坑，讲讲具体排查链路和最终取舍？`,
      whyAsked: `面试官会优先深挖简历中强对齐 JD 的关键词「${kw}」，验证是生产级深度掌握还是仅停留在概念层。`,
      starAnswerFramework: {
        situationTask: `限定真实发生过「${kw}」相关问题的具体场景与约束条件，不夸大并发或规模。`,
        action: `按「现象→排查工具/指标→备选方案对比→最终选型」四步拆解个人动手过程。`,
        result: `给出真实可复核的前后变化或经验沉淀；若只在小规模/预研用过，直接说明边界与可迁移原理。`,
      },
      followUpProbes: [
        `如果不使用「${kw}」，当时还有哪些替代方案？为什么放弃了它们？`,
        `在故障或极端流量下，「${kw}」的瓶颈和兜底降级策略是什么？`,
      ],
      redFlagsToAvoid: [
        '切忌把官方文档背诵当成生产经历，面试官追问细节时会立刻露馅',
        '不要把个人本地 Demo 包装成雇主核心线上高并发事故处理',
      ],
      linkedSource: `强插关键词：${kw}`,
    });

    keywordDefenseNotes.push({
      keyword: kw,
      riskLevel: 'high',
      talkingPoint: `提前明确「${kw}」在你履历中的真实深度（生产落地 / 预研验证 / 概念理解），优先绑定一段真实项目细节作答，遇到未涉足的深水区坦诚说明边界并给出排查思路。`,
    });
  }

  // 2. Pressure questions targeting weak spots from deterministic audit
  const weakestBullets = [...audit.bulletDiagnostics]
    .sort((a, b) => a.score - b.score)
    .slice(0, 2);

  for (const weak of weakestBullets) {
    pressureQuestions.push({
      id: `local-q-weak-${weak.bulletId}`,
      category: 'weakness',
      question: `在「${weak.parentTitle}」里你写到“${truncateLabel(weak.text, 34)}”，这件事中你的独立贡献边界和最终量化验收标准是什么？`,
      whyAsked:
        weak.issues[0] ||
        '该条目存在表达偏泛或缺少基线对比的风险，面试官会借此核实个人实际含金量。',
      starAnswerFramework: {
        situationTask: `还原当时业务或系统的真实基线痛点，交代为什么必须由你来解决。`,
        action: `拆分 2-3 个你亲自设计/落地的核心动作，主动区分个人贡献与团队协作边界。`,
        result: `用前后对比数据或可验证业务收益收尾（参考：${roleProfile.kpiPlaceholderHint}）。`,
      },
      followUpProbes: [
        '这个指标提升里，有多少归因于你的方案，有多少是业务自然增长？',
        '如果现在重新做一次，你会怎么优化当时的架构或流程设计？',
      ],
      redFlagsToAvoid: [
        '避免全程用“我们团队”模糊个人职责',
        '不要临时口头编造前后矛盾的百分比数字',
      ],
      linkedSource: weak.parentTitle,
    });
  }

  // 3. Highlight / architecture depth deep-dive
  if (latestExp) {
    pressureQuestions.push({
      id: `local-q-arch-${latestExp.id}`,
      category: 'architecture-depth',
      question: `回顾你在${latestExp.company}担任${latestExp.role}期间最具挑战的一次复杂改造，核心权衡（Trade-off）是什么？`,
      whyAsked: `评估候选人是否达到「${levelLabel}」应有的系统视角、风险预判与取舍能力。`,
      starAnswerFramework: {
        situationTask: `交代${latestExp.company}对应业务的核心约束（成本、工期、兼容性或稳定性要求）。`,
        action: `说明你提出的两套备选方案及最终权衡依据，重点突出关键风险控制手段。`,
        result: `复盘上线后的长期收益、团队复用效果以及沉淀下来的工程规范。`,
      },
      followUpProbes: [
        '当时团队内部或上下游对这个方案有反对意见吗？你是如何推动达成共识的？',
        '该方案上线后有没有引入新的维护成本或技术债？',
      ],
      redFlagsToAvoid: [
        '只讲“我用了什么新技术”，不讲“为什么在这个约束下必须这么选”',
      ],
      linkedSource: `${latestExp.company} · ${latestExp.role}`,
    });
  }

  // Ensure at least 2 questions even on minimal empty-ish resumes
  if (pressureQuestions.length === 0) {
    pressureQuestions.push({
      id: 'local-q-general-star',
      category: 'behavioral',
      question: `结合你应聘的${targetRole}岗位，请用 STAR 结构讲一个最能证明你核心竞争力的代表项目。`,
      whyAsked: '验证候选人的结构化表达能力与目标岗位核心能力模型的匹配度。',
      starAnswerFramework: {
        situationTask: '30 秒交代项目背景、核心痛点与你的明确目标。',
        action: '用 60% 篇幅聚焦个人主导的关键决策与落地细节。',
        result: `给出可验证的结果数据与复盘收获（参考：${roleProfile.kpiPlaceholderHint}）。`,
      },
      followUpProbes: ['项目推进过程中遇到的最大意外是什么？你如何止损？'],
      redFlagsToAvoid: ['背景铺垫过长导致核心行动与结果一笔带过'],
      linkedSource: targetRole,
    });
  }

  return InterviewPrepPackSchema.parse({
    pitch1Min,
    pitch3Min,
    pressureQuestions,
    keywordDefenseNotes,
    generatedBy: 'local-fallback',
  });
}
