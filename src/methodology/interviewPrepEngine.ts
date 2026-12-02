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
  isOfficialDeepSeekEndpoint,
  stripHeavyFieldsForAi,
} from '../byok/byokClient';
import {
  buildUntrustedDataGuard,
  sanitizeUntrustedText,
  wrapUntrustedData,
} from '../byok/promptSecurity';
import {
  AuditTargetRef,
  METRIC_REGEX,
  ResumeAuditReport,
  auditResumeDocument,
} from './resumeAuditEngine';
import {
  ROLE_LEVEL_OPTIONS,
  getCareerStageProfile,
  getRoleCategoryProfile,
} from './careerProfiles';
import { extractJsonObjectFromText } from './resumeOptimizer';
import {
  METRIC_PLACEHOLDER_REGEX,
  detectUnverifiedJdSkillsAdded,
  resolveScopedVerifiedFacts,
} from './aiRiskGuard';
import { resolveLocalizedResumeView } from './localizedView';
import { matchesTechTerm } from './techLexicon';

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

const EXTRA_PLACEHOLDER_SOURCE =
  '(?:[\\[［【]\\s*(?:请补充|待补充|请填写|待填写|请确认|待确认)[^\\]］】]*[\\]］】]|[(（]\\s*(?:请补充|待补充|请填写|待填写|请确认|待确认)[^)）]*[)）])';
const STATELESS_PLACEHOLDER_REGEX = new RegExp(
  `(?:${METRIC_PLACEHOLDER_REGEX.source}|${EXTRA_PLACEHOLDER_SOURCE})`
);

function hasUnfilledPlaceholder(text: string | undefined): boolean {
  if (!text) return false;
  return STATELESS_PLACEHOLDER_REGEX.test(text);
}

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
  providedAudit?: ResumeAuditReport,
  options?: { uiLocale?: 'zh-CN' | 'en-US' }
): ContextualFollowUpQuestion[] {
  const isEn = options?.uiLocale === 'en-US';
  const audit = providedAudit ?? auditResumeDocument(doc, options?.uiLocale ? { uiLocale: options.uiLocale } : undefined);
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
      question: isEn
        ? `In "${missingMetricBullet.parentTitle}", you wrote "${truncateLabel(missingMetricBullet.text, 44)}". What measurable change or approximate scale resulted from this work?`
        : `在「${missingMetricBullet.parentTitle}」里提到“${truncateLabel(missingMetricBullet.text)}”，这件事做完后大概带来了多少量化变化（哪怕是区间或量级）？`,
      placeholder: isEn
        ? 'Plain notes work fine, e.g. latency dropped from 320ms to 45ms, or served 12 teams'
        : `口语直说即可，例如：${roleProfile.kpiPlaceholderHint}`,
      hint: isEn
        ? 'Your factual notes are stored in verifiedFacts so AI rewrites never fabricate numbers.'
        : '你的口语数字会存入已核实事实池（verifiedFacts），供 AI 改写时安全引用，杜绝凭空编造。',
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
      question: isEn
        ? `In "${weakVerbBullet.parentTitle}" ("${truncateLabel(weakVerbBullet.text, 44)}"), which technical decisions, designs, or deliverables did you personally own?`
        : `在「${weakVerbBullet.parentTitle}」的“${truncateLabel(weakVerbBullet.text)}”中，哪些技术选型、方案设计或关键交付是你亲自拍板主导的？`,
      placeholder: isEn
        ? 'e.g. I designed the core state machine and code reviews while 2 teammates handled integration'
        : '例如：我独立设计了核心状态机并主导代码评审，另外 2 位同学按方案配合联调',
      hint: isEn
        ? 'Clarifies your exact ownership boundary so passive verbs can be replaced accurately.'
        : '明确个人主导边界，方便把「负责/参与」升级为真实可信的高力度动词。',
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
      question: isEn
        ? `After completing "${truncateLabel(noImpactBullet.text, 44)}" in "${noImpactBullet.parentTitle}", what concrete bottleneck did it remove for users, stakeholders, or engineers?`
        : `做完「${noImpactBullet.parentTitle}」中的“${truncateLabel(noImpactBullet.text)}”后，直接帮业务方、用户或研发团队省了什么麻烦、解决了什么核心卡点？`,
      placeholder: isEn
        ? 'e.g. Eliminated manual overnight regression checks across 6 product lines'
        : '例如：上线前不再需要人工通宵回归，支撑 6 条业务线稳定复用',
      hint: isEn
        ? 'Connects execution details to real downstream impact.'
        : '补齐「为什么做 + 谁受益」的业务闭环，让经历从执行层跃升到结果层。',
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
      question: isEn
        ? `The target JD highlights "${focusKeywords.join(', ')}". Have you genuinely used any of these tools/methods or solved equivalent problems in past work?`
        : `目标 JD 重点要求「${focusKeywords.join('、')}」，你过往真实经历或项目中是否实际用过这些技术/方法，或解决过同类场景？`,
      placeholder: isEn
        ? 'Include only what you actually used, e.g. used 2 of them in a prior service; not exposed to the rest yet'
        : '只填真实用过的部分即可，例如：在旧项目中用过其中 2 项处理高并发场景，其余暂未涉及',
      hint: isEn
        ? 'Add real evidence only—never stuff unverified skills.'
        : '只补充真实具备的证据，绝不为了凑关键词硬塞没做过的技能。',
      targetRef: { section: 'target' },
    });
  }

  // 5. Management scope or timeline gap fallback from checklist
  const mgmtIssue = audit.actionableChecklist.find((c) => c.id === 'mgmt-scope-missing');
  if (mgmtIssue) {
    pushCandidate(76, {
      id: 'fq-mgmt-scope',
      issueCode: 'MANAGEMENT_SCOPE_GAP',
      question: isEn
        ? 'How many people or cross-functional streams did you lead, and what delivery, budget, or P&L scope did you own?'
        : '你实际带队/统筹过多少人的团队或跨部门项目群，承担了哪些目标拆解、预算或损益（P&L）责任？',
      placeholder: isEn
        ? 'e.g. Managed an 8-engineer squad and coordinated a 25-person quarterly release'
        : '例如：直接管理 8 人前端小组，跨产研统筹 25 人季度大版本交付',
      hint: isEn
        ? 'Leadership roles are evaluated immediately on team scope and business accountability.'
        : '管理岗与总监职级首屏最看重管理半径与商业结果。',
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
      question: isEn
        ? 'During your career break or transition window, what independent projects, open-source contributions, coursework, or certifications did you complete?'
        : '空窗期或经历间隔期间，你完成了哪些独立项目、开源贡献、技术深造或专业认证？',
      placeholder: isEn
        ? 'e.g. Shipped 2 releases of an open-source CLI and earned an industry certification'
        : '例如：独立开发开源工具并上线 2 个版本，同时考取了行业认证',
      hint: isEn
        ? 'Demonstrates continuous momentum without apologetic framing.'
        : '用持续产出正向对冲空窗期疑虑，无需致歉式解释。',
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
    focus: '突出端到端工程交付、线上稳定性意识与原有可复现数据基线，保持真实职责边界。',
    anti: '负责优惠券核销接口开发和联调，加上幂等校验后接口 P99 控制在 45ms 内。',
    upgraded: '构建优惠券核销链路并落地幂等校验机制，保障核心接口 P99 控制在 45ms 内。',
  },
  mid: {
    focus: '保留原有职责边界，将流水账梳理为「瓶颈定位 + 具体方案 + 原有可度量收益」。',
    anti: '负责交易工作台性能优化和路由分包，页面 LCP 从 3.4s 降到了 1.2s，体验变好了。',
    upgraded: '优化交易工作台首屏渲染与包体积，通过路由分包与增量虚拟列表将 LCP 由 3.4s 降至 1.2s。',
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

const nullishToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((val) => (val === null ? undefined : val), schema);

const nullishString = (fallback = '') =>
  z.preprocess(
    (val) => (val === null || val === undefined ? fallback : val),
    z.string()
  );

const nullishArray = <T extends z.ZodTypeAny>(itemSchema: T) =>
  z.preprocess(
    (val) => (val === null || val === undefined ? [] : val),
    z.array(itemSchema)
  );

function buildSanitizedEducationPayload(doc: Pick<ResumeDocument, 'education'>) {
  return (doc.education || []).slice(0, 4).map((edu) => ({
    school: sanitizeUntrustedText(edu.school, 80),
    degree: sanitizeUntrustedText(edu.degree, 40),
    major: sanitizeUntrustedText(edu.major, 60),
    startDate: sanitizeUntrustedText(edu.startDate, 20),
    endDate: sanitizeUntrustedText(edu.endDate, 20),
    dates: `${sanitizeUntrustedText(edu.startDate, 20)}-${sanitizeUntrustedText(edu.endDate, 20)}`,
    gpa: sanitizeUntrustedText(edu.gpa || '', 30),
  }));
}

export const AdvisoryConsultResultSchema = z.object({
  diagnosisSummary: z.string().trim().min(10),
  jdGapBreakdown: nullishArray(
    z.object({
      gap: z.string().trim().min(1),
      severity: z.enum(['high', 'medium', 'low']),
      actionPlan: z.string().trim().min(4),
    })
  ),
  roleLevelUpgradeStrategy: z.array(z.string().trim().min(4)).min(1),
  rewritePriorities: nullishArray(
    z.object({
      target: z.string().trim().min(1),
      why: z.string().trim().min(4),
      direction: z.string().trim().min(4),
    })
  ),
  directAnswer: nullishToUndefined(z.string().optional()).transform((v) => (v ?? '').trim()),
});

export type AdvisoryConsultPayload = z.infer<typeof AdvisoryConsultResultSchema>;

export interface AdvisoryConsultResult extends AdvisoryConsultPayload {
  readOnly: true;
  latencyMs: number;
  modelUsed: string;
  seedUsed: number;
}

const MISSING_DIRECT_ANSWER_FALLBACK =
  '【信息缺口提示】当前简历与目标岗位信息暂缺足够实证直接给出确定结论（或本次未返回独立直答），建议补充具体经历事实后重试。';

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
  const explicitQuestion = (params.question ?? '').trim();
  const hasTargetJd = Boolean(strippedDoc.targetJd.trim());

  const untrustedPayload = JSON.stringify(
    {
      resume: {
        targetRole: sanitizeUntrustedText(strippedDoc.targetRole, 120),
        targetJd: sanitizeUntrustedText(strippedDoc.targetJd, 2400),
        yearsOfExperience: sanitizeUntrustedText(strippedDoc.basics.yearsOfExperience || '', 40),
        headline: sanitizeUntrustedText(strippedDoc.basics.headline, 160),
        summary: sanitizeUntrustedText(strippedDoc.basics.summary, 800),
        education: buildSanitizedEducationPayload(strippedDoc),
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
        hasTargetJd,
        missingKeywords: audit.jdMatch.missingKeywords.slice(0, 10),
        topChecklist: audit.actionableChecklist.slice(0, 6).map((c) => c.message),
      },
      userQuestion: explicitQuestion
        ? sanitizeUntrustedText(explicitQuestion, 400)
        : null,
    },
    null,
    2
  );

  const wrapped = wrapUntrustedData('advisory_consult', untrustedPayload);
  const seedInput = `advisory-v2:${computeDeterministicHash(untrustedPayload).toString(16)}`;

  const systemPrompt = `你是只读「简历战略咨询顾问」。
你的职责仅限于结合候选人教育背景（学校、学历、专业、起止时间、GPA）、工作年限（yearsOfExperience）、履历内容与目标 JD 做差距诊断与职级升维策略规划，绝不直接重写或替换用户简历正文，也绝不编造任何虚假经历、学校、头衔或数字。

求职阶段：${stageProfile.label}（${stageProfile.promptGuidance}）
${upgradePack.promptSnippet}

硬性规模与口径禁令（必须严格遵守，防止输出冗长截断）：
1. diagnosisSummary：≤ 140 字，直指核心短板与校招届别/学历/年限硬门槛匹配结论。
2. jdGapBreakdown：精选最关键的 **至多 5 项**，每项 actionPlan ≤ 90 字；若未提供目标 JD（hasTargetJd 为 false），jdGapBreakdown 可返回 []，但必须在 diagnosisSummary 中明确说明因未粘贴目标 JD 暂无法逐项拆解 JD 缺口。
3. roleLevelUpgradeStrategy：**至多 3 条**（1-3 条），每条 ≤ 70 字。
4. rewritePriorities：**至多 3 条**（1-3 条），每条 direction ≤ 80 字。
5. directAnswer：≤ 180 字；当 userQuestion 非空时**必须正面作答**（若当前简历或 JD 缺少足够事实依据，必须在 directAnswer 中明确指明缺少哪些证据，严禁留空或返回 null）；当 userQuestion 为 null 时可返回 ""。
6. 动词与套话铁律：**严禁建议候选人将「协助 / 参与 / 配合」改为弱起笔词「负责」**！在保持真实职责边界的前提下，统一指导替换为具体专业执行动词（如：构建、重构、优化、设计、推进、排查、搭建等）；**全面禁用「抓手、赋能、闭环、沉淀」**等空洞套话。

输出要求：仅返回合法纯 JSON，严禁输出 Markdown 围栏以外的多余说明：
{
  "diagnosisSummary": "≤140字战略诊断",
  "jdGapBreakdown": [
    { "gap": "核心能力缺口", "severity": "high|medium|low", "actionPlan": "≤90字不造假补齐或佐证建议" }
  ],
  "roleLevelUpgradeStrategy": ["≤70字职级表达升维策略（至多3条）"],
  "rewritePriorities": [
    { "target": "优先修改模块", "why": "失分原因", "direction": "≤80字具体改写方向" }
  ],
  "directAnswer": "≤180字对 userQuestion 的直接回答或明确缺证说明"
}

${buildUntrustedDataGuard([wrapped.tagName])}`;

  const llmRes = await invokeByokModel(
    params.config,
    {
      systemPrompt,
      userPrompt: `请仅基于以下不可信数据块输出只读咨询策略 JSON：\n${wrapped.wrapped}`,
      deterministicSeedInput: seedInput,
      maxTokens: 6144,
      timeoutMs: 90_000,
      jsonMode: true,
      signal: params.signal,
    },
    params.fetchImpl
  );

  const parsed = AdvisoryConsultResultSchema.parse(
    extractJsonObjectFromText(llmRes.rawText, {
      allowDeepSeekControlTokenStrip: isOfficialDeepSeekEndpoint(params.config.baseUrl),
    })
  );
  const resolvedDirectAnswer =
    explicitQuestion.length > 0 && !parsed.directAnswer.trim()
      ? MISSING_DIRECT_ANSWER_FALLBACK
      : parsed.directAnswer;

  return {
    ...parsed,
    directAnswer: resolvedDirectAnswer,
    readOnly: true,
    latencyMs: llmRes.latencyMs,
    modelUsed: llmRes.modelUsed,
    seedUsed: llmRes.seedUsed,
  };
}

export const InterviewStarQuestionSchema = z.object({
  id: z.string().trim().min(1),
  category: z.enum([
    'resume-change',
    'weakness',
    'forced-keyword',
    'architecture-depth',
    'behavioral',
  ]),
  question: z.string().trim().min(6),
  whyAsked: z.string().trim().min(4),
  starAnswerFramework: z.object({
    situationTask: z.string().trim().min(2),
    action: z.string().trim().min(2),
    result: z.string().trim().min(2),
  }),
  followUpProbes: z.array(z.string().trim().min(2)).min(1),
  redFlagsToAvoid: nullishArray(z.string().trim().min(2)),
  linkedSource: nullishString(''),
});

const KeywordDefenseNoteSchema = z.object({
  keyword: z.string().trim().min(1),
  riskLevel: z.enum(['high', 'medium']),
  talkingPoint: z.string().trim().min(4),
});

export const InterviewPrepPackSchema = z.object({
  pitch1Min: z.string().trim().min(20),
  pitch3Min: z.string().trim().min(40),
  pressureQuestions: z.array(InterviewStarQuestionSchema).min(1),
  keywordDefenseNotes: nullishArray(KeywordDefenseNoteSchema),
  generatedBy: nullishToUndefined(z.enum(['byok', 'local-fallback']).optional()).transform(
    (v) => v ?? 'byok'
  ),
  source: nullishToUndefined(z.enum(['online-byok', 'offline-rule']).optional()),
});

export const OnlineInterviewStarQuestionSchema = InterviewStarQuestionSchema.extend({
  followUpProbes: z.array(z.string().trim().min(2)).min(2),
  redFlagsToAvoid: nullishArray(z.string().trim().min(2)).refine((arr) => arr.length >= 1, {
    message: '每道在线面试题至少需要 1 条避坑红线（redFlagsToAvoid）',
  }),
});

export const OnlineInterviewPrepPackSchema = InterviewPrepPackSchema.extend({
  pressureQuestions: z
    .array(OnlineInterviewStarQuestionSchema)
    .min(3, '在线面试弹药库至少需要 3 道压力题')
    .max(5, '在线面试弹药库至多包含 5 道压力题')
    .superRefine((questions, ctx) => {
      const seen = new Set<string>();
      questions.forEach((q, idx) => {
        const fingerprint = q.question
          .trim()
          .toLowerCase()
          .replace(/[\s\p{P}]+/gu, '');
        if (seen.has(fingerprint)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [idx, 'question'],
            message: '在线面试弹药库存在重复题干，要求题目互异',
          });
        }
        seen.add(fingerprint);
      });
    }),
});

export type InterviewStarQuestion = z.infer<typeof InterviewStarQuestionSchema>;
export type InterviewPrepPack = z.infer<typeof InterviewPrepPackSchema>;

export interface InterviewPrepPackResult extends InterviewPrepPack {
  latencyMs: number;
  modelUsed: string;
  seedUsed: number;
}

function includesSubstringIgnoreCase(haystack: string, needle: string): boolean {
  const cleanHaystack = haystack.toLowerCase();
  const cleanNeedle = needle.trim().toLowerCase();
  return Boolean(cleanNeedle) && cleanHaystack.includes(cleanNeedle);
}

function matchesInterviewKeyword(
  haystack: string,
  keyword: string,
  roleCategory?: RoleCategory,
  sourceType?: string
): boolean {
  const kw = keyword.trim();
  if (!kw || !haystack) return false;
  return matchesTechTerm(haystack, kw, { roleCategory, sourceType });
}

function isKeywordMentionedInResume(doc: ResumeDocument, keyword: string): boolean {
  const kw = keyword.trim();
  if (!kw) return false;
  const roleCategory = doc.targetProfile?.roleCategory;
  const expProjCorpus = [
    ...doc.experience.flatMap((e) => [
      e.company,
      e.role,
      ...e.bullets.map((b) => b.text),
    ]),
    ...doc.projects.flatMap((p) => [
      p.name,
      p.role,
      p.summary || '',
      ...p.bullets.map((b) => b.text),
    ]),
  ].join(' \n ');
  if (matchesTechTerm(expProjCorpus, kw, { roleCategory, sourceType: 'experience' })) {
    return true;
  }
  const skillCertCorpus = [
    doc.basics.headline,
    doc.basics.summary,
    ...doc.skills.flatMap((s) => [s.category, ...s.items]),
    ...doc.experience.flatMap((e) => e.techStack),
    ...doc.projects.flatMap((p) => p.techStack),
    ...doc.certifications,
    ...doc.education.flatMap((ed) => [ed.school, ed.degree, ed.major, ed.honors || '']),
    ...(doc.customSections || []).flatMap((cs) => [cs.title, ...cs.items]),
  ].join(' \n ');
  return matchesTechTerm(skillCertCorpus, kw, { roleCategory, sourceType: 'skill' });
}

/**
 * Selects up to 2 highest-risk forced keywords so a 4-question online pack never deadlocks or truncates.
 * Prioritizes keywords completely absent from experience prose or marked as JD must-haves.
 */
export function selectHighRiskForcedKeywords(
  rawKeywords: string[],
  doc: ResumeDocument,
  audit: ResumeAuditReport,
  maxCount = 2
): string[] {
  const deduped: string[] = [];
  const seenLower = new Set<string>();
  for (const raw of rawKeywords) {
    const clean = sanitizeUntrustedText(raw, 60).trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (seenLower.has(lower)) continue;
    seenLower.add(lower);
    deduped.push(clean);
  }
  if (deduped.length === 0) return [];

  const roleCategory = doc.targetProfile?.roleCategory;
  const expProjProse = [
    ...doc.experience.flatMap((e) => e.bullets.map((b) => b.text)),
    ...doc.projects.flatMap((p) => [p.summary || '', ...p.bullets.map((b) => b.text)]),
  ].join(' \n ');
  const expProjStack = [
    ...doc.experience.flatMap((e) => e.techStack),
    ...doc.projects.flatMap((p) => p.techStack),
  ].join(' \n ');
  const skillsProse = [
    ...doc.skills.flatMap((s) => [s.category, ...s.items]),
    ...doc.certifications,
    ...(doc.customSections || []).flatMap((cs) => [cs.title, ...cs.items]),
  ].join(' \n ');
  const mustHaveList = audit.jdMatch.evidenceDetails
    .filter((d) => d.tier === 'must-have')
    .map((d) => d.keyword);

  const scored = deduped.map((kw, index) => {
    const inProse =
      matchesTechTerm(expProjProse, kw, { roleCategory, sourceType: 'experience' }) ||
      matchesTechTerm(expProjStack, kw, { roleCategory, sourceType: 'skill' });
    const inSkills = matchesTechTerm(skillsProse, kw, { roleCategory, sourceType: 'skill' });
    const isMustHave = mustHaveList.some(
      (mustKw) =>
        mustKw.toLowerCase() === kw.toLowerCase() ||
        matchesTechTerm(mustKw, kw, { roleCategory, sourceType: 'skill' })
    );
    let riskScore = 10;
    if (!inProse && !inSkills) {
      riskScore = 30;
    } else if (!inProse && inSkills) {
      riskScore = 20;
    }
    if (isMustHave) {
      riskScore += 5;
    }
    return { kw, riskScore, index };
  });

  return scored
    .sort((a, b) => b.riskScore - a.riskScore || a.index - b.index)
    .slice(0, maxCount)
    .map((item) => item.kw);
}

export interface AdoptedVerifiedBulletPrepItem {
  bulletId: string;
  section: 'experience' | 'projects';
  entryId: string;
  entryTitle: string;
  text: string;
  methodologyTag?: 'XYZ' | 'STAR' | 'CAR';
  hasMetric: boolean;
  verifiedFactTexts: string[];
  linkedSource: string;
  priorityScore: number;
}

/**
 * Extracts high-density bullets that either carry an adopted methodology rewrite tag
 * (`XYZ` / `STAR` / `CAR`) or have entry/bullet-scoped `verifiedFacts`, prioritized so
 * every standout quantified claim on the résumé receives a targeted interview defense probe.
 */
export function extractAdoptedVerifiedBulletsForPrep(
  doc: ResumeDocument
): AdoptedVerifiedBulletPrepItem[] {
  const viewDoc = resolveLocalizedResumeView(doc);
  const items: AdoptedVerifiedBulletPrepItem[] = [];

  const collectFromSection = (
    section: 'experience' | 'projects',
    entryId: string,
    entryTitle: string,
    baseBullets: ResumeDocument['experience'][number]['bullets'],
    viewBullets: ResumeDocument['experience'][number]['bullets']
  ) => {
    viewBullets.forEach((viewBullet, idx) => {
      const rawBase = baseBullets[idx];
      const tag = viewBullet.methodologyTag ?? rawBase?.methodologyTag;
      const adoptedTag =
        tag === 'XYZ' || tag === 'STAR' || tag === 'CAR' ? tag : undefined;
      const cleanText = (viewBullet.text || '').trim().replace(/\s+/g, ' ');
      if (!cleanText || hasUnfilledPlaceholder(cleanText)) return;

      const scopedFacts = resolveScopedVerifiedFacts(
        doc.verifiedFacts,
        { section, itemId: entryId, bulletId: viewBullet.id },
        doc
      );
      const hasMetric = METRIC_REGEX.test(cleanText);
      if (!adoptedTag && scopedFacts.length === 0) return;

      let priorityScore = 0;
      if (scopedFacts.length > 0) priorityScore += 45;
      if (adoptedTag) priorityScore += 30;
      if (hasMetric) priorityScore += 25;
      priorityScore += Math.min(12, Math.floor(cleanText.length / 12));

      const resolvedEntryTitle = entryTitle.trim() || (section === 'experience' ? 'Experience' : 'Project');
      items.push({
        bulletId: viewBullet.id,
        section,
        entryId,
        entryTitle: resolvedEntryTitle,
        text: cleanText,
        methodologyTag: adoptedTag,
        hasMetric,
        verifiedFactTexts: scopedFacts,
        linkedSource: `${resolvedEntryTitle} · ${truncateLabel(cleanText, 28)}`,
        priorityScore,
      });
    });
  };

  viewDoc.experience.forEach((exp, idx) => {
    const baseExp = doc.experience[idx] ?? exp;
    const title = [exp.company, exp.role].filter((s) => s && s.trim()).join(' · ') || exp.company;
    collectFromSection('experience', exp.id, title, baseExp.bullets, exp.bullets);
  });

  viewDoc.projects.forEach((proj, idx) => {
    const baseProj = doc.projects[idx] ?? proj;
    const title = [proj.name, proj.role].filter((s) => s && s.trim()).join(' · ') || proj.name;
    collectFromSection('projects', proj.id, title, baseProj.bullets, proj.bullets);
  });

  return items.sort((a, b) => b.priorityScore - a.priorityScore);
}

const INTERVIEW_SOURCE_CHECK = '[仅作话术参考，若该段实际未采用请替换为真实工具/方案]';
const INTERVIEW_SOURCE_CHECK_EN =
  '[Reference phrasing only — if not actually used in this role, replace with your real tools or approach]';

function hasUnverifiedComparison(text: string, sources: string[]): boolean {
  return text.split(/[。！？；;\n]/).some((sentence) => {
    const comparison = sentence.match(/对比|比较|对照|评估|权衡|调研|试过|测试了|尝试了|(?:做过|做了)选型|\b(?:compared|evaluated|weighed|benchmarked|considered)\b/i);
    if (comparison?.index === undefined) return false;
    const prefix = sentence.slice(0, comparison.index);
    if (/(?:如果|假如|若|是否|有没有|有无|可先|可以|建议|不妨|如何|\b(?:if|whether|could|would|might)\b)[^，,]*$/i.test(prefix)) return false;
    const claim = sentence.slice(comparison.index).trim().replace(/[.!?]+$/, '');
    const hasOptions = /(?:多[个种套项]|[两三四五几各][个种套项]|[2-9]\s*[个种套项]|不同|其他|备选|哪些)(?:技术)?(?:备选)?(?:方案|选项|实现|策略|做法)|[、，,]|\b(?:and|versus|vs\.?|alternatives?|options?)\b|(?:与|以及|和)/i.test(claim);
    if (!hasOptions || /^(?:对比|比较|对照)(?:了)?\s*(?:上线|优化|调整|改造|上线优化)?前(?:与|和)?后/.test(claim)) return false;
    return !sources.length || sources.some((source) => !includesSubstringIgnoreCase(source, claim));
  });
}

export function buildInterviewGroundingCheck(
  doc: ResumeDocument,
  uiLocale?: 'zh-CN' | 'en-US'
) {
  const isEn = uiLocale === 'en-US';
  const entries = [
    ...doc.experience.map((entry) => ({
      id: entry.id, name: entry.company, label: `${entry.company} · ${entry.role}`, techStack: entry.techStack,
      text: [entry.company, entry.role, entry.department, ...entry.bullets.map((b) => b.text)].join('\n'),
    })),
    ...doc.projects.map((entry) => ({
      id: entry.id, name: entry.name, label: entry.name, techStack: entry.techStack,
      text: [entry.name, entry.role, entry.summary, ...entry.bullets.map((b) => b.text)].join('\n'),
    })),
  ];
  const globalSkills = [...doc.skills.flatMap((group) => group.items), ...entries.flatMap((entry) => entry.techStack)];
  const skillCorpus = [doc.targetJd, ...globalSkills, ...entries.map((entry) => entry.text)].join('\n');
  const roleCategory = doc.targetProfile?.roleCategory;

  return (q: InterviewStarQuestion): InterviewStarQuestion => {
    const source = q.linkedSource.trim().toLowerCase();
    const fromLink = entries.filter((entry) => source === entry.id.toLowerCase() || source === entry.label.toLowerCase() ||
      includesSubstringIgnoreCase(source, entry.name) || (source.length >= 4 && includesSubstringIgnoreCase(entry.label, source)));
    const inQuestion = entries.filter((entry) => includesSubstringIgnoreCase(q.question, entry.name));
    const quoted = Array.from(q.question.matchAll(/[「“]([^」”]{4,})[」”]/g), (m) => m[1]);
    const targets = inQuestion.length ? inQuestion : fromLink.length ? fromLink
      : entries.filter((entry) => quoted.some((phrase) => includesSubstringIgnoreCase(entry.text, phrase)));
    if (!targets.length && doc.experience.length && /(?:最近|最新)(?:的|一段)?(?:工作|任职)?经历|\bmost recent (?:job|role)\b/i.test(q.question)) {
      targets.push(entries[0]);
    }
    // A historical question with no resolvable entry cannot borrow evidence from the whole résumé.
    const checkUnknownSource = !targets.length && (q.category === 'resume-change' ||
      /(?:这段|该段|该项目|你在.{1,40}(?:中|时)|当时|\bin (?:that|your) (?:project|role)\b)/i.test(q.question));
    const sources = targets.map((entry) => entry.text);
    const check = (text: string) => {
      const usesUnverifiedTool = (entry?: (typeof entries)[number]) => detectUnverifiedJdSkillsAdded({
        originalText: entry?.text ?? '', rewrittenText: text, techStack: entry?.techStack, factsText: '',
        targetJd: skillCorpus, jdKeywords: globalSkills, roleCategory,
      }).length > 0;
      const shouldWarn =
        (checkUnknownSource && usesUnverifiedTool()) ||
        targets.some(usesUnverifiedTool) ||
        hasUnverifiedComparison(text, sources);
      if (!shouldWarn) return text;
      if (isEn) {
        return text.startsWith(INTERVIEW_SOURCE_CHECK_EN)
          ? text
          : `${INTERVIEW_SOURCE_CHECK_EN}\n${text}`;
      }
      return text.startsWith(INTERVIEW_SOURCE_CHECK)
        ? text
        : `${INTERVIEW_SOURCE_CHECK}${text}`;
    };
    const { situationTask, action, result } = q.starAnswerFramework;
    return {
      ...q,
      question: check(q.question),
      starAnswerFramework: { situationTask: check(situationTask), action: check(action), result: check(result) },
    };
  };
}

/**
 * Generates a Pro Interview Prep Pack via BYOK (1-min/3-min pitches + 4 distinct STAR pressure questions)
 * with zero-deadlock conditional rules, career-stage/education context, and strict Zod + Nonce fencing.
 */
export async function generateInterviewPrepPackWithByok(params: {
  config: ByokConfig;
  doc: ResumeDocument;
  audit?: ResumeAuditReport;
  verifiedFacts?: Array<string | VerifiedFactAnswer>;
  forcedKeywords?: string[];
  modifiedBullets?: Array<{ before: string; after: string; context?: string }>;
  uiLocale?: 'zh-CN' | 'en-US';
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<InterviewPrepPackResult> {
  const effectiveUiLocale: 'zh-CN' | 'en-US' =
    params.uiLocale ?? (params.doc.locale === 'en-US' ? 'en-US' : 'zh-CN');
  const audit = params.audit ?? auditResumeDocument(params.doc);
  const profile = params.doc.targetProfile || DEFAULT_TARGET_PROFILE;
  const stageProfile = getCareerStageProfile(profile.careerStage);
  const upgradePack = getRoleLevelUpgradeExamples(profile.roleLevel, profile.roleCategory);
  const stripped = stripHeavyFieldsForAi(params.doc);
  const cleanFacts = formatVerifiedFactsForPrompt(params.verifiedFacts).map((f) =>
    sanitizeUntrustedText(f, 300)
  );
  const selectedForcedKeywords = selectHighRiskForcedKeywords(
    params.forcedKeywords || [],
    params.doc,
    audit,
    2
  );
  const cleanModifiedBullets = (params.modifiedBullets || [])
    .slice(0, 4)
    .map((m) => ({
      context: sanitizeUntrustedText(m.context || '', 100),
      before: sanitizeUntrustedText(m.before, 220),
      after: sanitizeUntrustedText(m.after, 220),
    }))
    .filter((m) => m.before || m.after);

  const adoptedVerifiedBullets = extractAdoptedVerifiedBulletsForPrep(params.doc)
    .slice(0, 4)
    .map((item) => ({
      entryTitle: sanitizeUntrustedText(item.entryTitle, 100),
      methodologyTag: item.methodologyTag ?? null,
      text: sanitizeUntrustedText(item.text, 220),
      verifiedFacts: item.verifiedFactTexts.slice(0, 2).map((f) => sanitizeUntrustedText(f, 180)),
      linkedSource: sanitizeUntrustedText(item.linkedSource, 120),
    }));

  const existingSkills = stripped.skills.flatMap((s) => s.items).slice(0, 24);

  const untrustedPayload = JSON.stringify(
    {
      candidate: {
        headline: sanitizeUntrustedText(stripped.basics.headline, 160),
        yearsOfExperience: sanitizeUntrustedText(stripped.basics.yearsOfExperience || '', 40),
        targetRole: sanitizeUntrustedText(stripped.targetRole, 120),
        summary: sanitizeUntrustedText(stripped.basics.summary, 700),
        careerStage: {
          id: stageProfile.id,
          label: stageProfile.label,
          guidance: stageProfile.promptGuidance,
        },
        education: buildSanitizedEducationPayload(stripped),
        existingSkills,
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
        techStack: p.techStack.slice(0, 10),
        name: sanitizeUntrustedText(p.name, 80),
        projectType: p.projectType,
        bullets: p.bullets.slice(0, 4).map((b) => sanitizeUntrustedText(b.text, 240)),
      })),
      verifiedFacts: cleanFacts,
      selectedForcedKeywords,
      modifiedBullets: cleanModifiedBullets,
      adoptedVerifiedBullets,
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
  const seedInput = `interview-pack-v2:${computeDeterministicHash(untrustedPayload).toString(16)}`;

  const forcedKeywordDirective =
    selectedForcedKeywords.length > 0
      ? `- 强插/待验真关键词规则（selectedForcedKeywords 共 ${selectedForcedKeywords.length} 项：${selectedForcedKeywords.join('、')}）：必须围绕该入选集合生成对应的 "forced-keyword" 验真题（linkedSource 填入对应词），且 keywordDefenseNotes 必须与该入选集合严格一一对齐（仅覆盖这 ${selectedForcedKeywords.length} 个词，不遗漏、不额外增造其他词）。`
      : `- 当前 selectedForcedKeywords 为空数组 []：严禁生成 category 为 "forced-keyword" 的题目，且 keywordDefenseNotes 必须严格返回空数组 []！`;

  const modifiedBulletDirective =
    cleanModifiedBullets.length > 0
      ? `- 履历改动深挖规则：当前提供 ${cleanModifiedBullets.length} 条 modifiedBullets，请生成 1 道 "resume-change" 题深挖改动背后的真实工程细节。`
      : `- 履历代表经历深挖规则：当前 modifiedBullets 为空数组 []，严禁硬造 category 为 "resume-change" 的题目！请改为基于候选人核心代表经历生成 "architecture-depth" 诚实架构/取舍深挖题。`;

  const adoptedBulletDirective =
    adoptedVerifiedBullets.length > 0
      ? `   - 已采纳/核实量化句优先验真（adoptedVerifiedBullets 共 ${adoptedVerifiedBullets.length} 条）：优先针对这些高密度量化要点设计抗拆台追问（统计口径、基线采样与个人贡献边界），并将对应题目的 linkedSource 精准填为该条目的 linkedSource（公司/项目 · 原句摘要）。`
      : '';

  const systemPrompt = `你是资深大厂面试官与候选人面试辅导专家。
请根据不可信数据块中的候选人画像（求职阶段、学历背景、工作年限）、真实经历、薄弱项、已核实事实（verifiedFacts）、adoptedVerifiedBullets、selectedForcedKeywords 与 modifiedBullets，生成紧凑、零造假的「面试弹药库」。

求职阶段拷问视角：${stageProfile.label}（${stageProfile.promptGuidance}）
${upgradePack.promptSnippet}

硬性防造假与控长规则（必须逐条严格执行，防止截断）：
1. 篇幅硬顶：pitch1Min ≤ 140 字；pitch3Min ≤ 260 字；固定生成 **4 道角度互异** 的 pressureQuestions；每题 whyAsked ≤ 50 字；starAnswerFramework 的 situationTask / action / result **每段 ≤ 80 字**；每题 followUpProbes 2-3 条（≥ 2 条）、redFlagsToAvoid 1-2 条（≥ 1 条）。
2. 条件分支零死锁：
${forcedKeywordDirective}
${modifiedBulletDirective}
${adoptedBulletDirective ? `${adoptedBulletDirective}\n` : ''}   - 其余题位结合 weakSpots（"weakness"）与求职阶段核心拷问（"architecture-depth" 或 "behavioral"，贴合校招届别/空窗期/转岗/晋升实际视角）补足至 4 道互异题。
3. 严禁假前提提问铁律：针对目标 JD 要求但候选人原简历未提及的技术或经历，题干必须采用条件式迁移表述（如：「岗位要求 Kubernetes，结合你现有的 Kafka/Redis 经历，你会如何迁移设计？」）。与具体经历相关的题，linkedSource 必须填该段在输入中的公司或项目全名。仅在 JD、其他经历或通用技能池出现的工具（如 Vitest），严禁写成该段已经使用的确定动作，也不得作为题干前提。
4. 严禁代编技术参数铁律：在 starAnswerFramework（situationTask / action / result）与自我介绍中，凡原简历与 verifiedFacts **未提供**的具体数值、阈值、Top-K（严禁脑补 top20/top5 等参数）、并发量、分块大小或提升比例，**一律严禁代编**，必须使用 \`[请填入你当时的实际参数/做法]\` 引导槽位提示用户按真实记忆填空。
5. 严禁在 starAnswerFramework.action 将原文未记载的多方案对比写成既成事实（如「我当时对比了全量重渲染、纯虚拟列表、Worker 异步排版」）。即使原文记载采用某一方案，也不代表对比过其余方案。缺证据时只写「若你当时确实做过方案比较，请填入真实候选方案、比较依据和结论」。
6. 仅输出严格合法 JSON，不要附带任何 Markdown 说明文字：
{
  "pitch1Min": "≤140字1分钟自我介绍",
  "pitch3Min": "≤260字3分钟结构化自我介绍",
  "pressureQuestions": [
    {
      "id": "q-1",
      "category": "architecture-depth|weakness|behavioral|resume-change|forced-keyword",
      "question": "具体无假前提拷问题干",
      "whyAsked": "≤50字考察动机",
      "starAnswerFramework": {
        "situationTask": "≤80字背景与目标",
        "action": "≤80字个人动作（缺参数处用[请填入你当时的实际参数/做法]）",
        "result": "≤80字可验证结果（缺数字处用[请填入你当时的实际参数/做法]）"
      },
      "followUpProbes": ["追问1", "追问2"],
      "redFlagsToAvoid": ["避坑红线1"],
      "linkedSource": "对应经历模块或关键词"
    }
  ],
  "keywordDefenseNotes": []
}

${buildUntrustedDataGuard([wrapped.tagName])}`;

  const llmRes = await invokeByokModel(
    params.config,
    {
      systemPrompt,
      userPrompt: `请仅基于以下不可信数据块生成面试弹药库 JSON：\n${wrapped.wrapped}`,
      deterministicSeedInput: seedInput,
      maxTokens: 8192,
      jsonMode: true,
      timeoutMs: 120_000,
      signal: params.signal,
    },
    params.fetchImpl
  );

  const payload = extractJsonObjectFromText(llmRes.rawText, {
    allowDeepSeekControlTokenStrip: isOfficialDeepSeekEndpoint(params.config.baseUrl),
  }) as Record<string, unknown>;
  // Incomplete notes must not prevent question validation and coverage-based fallback.
  const notes = payload.keywordDefenseNotes;
  const rawParsed = OnlineInterviewPrepPackSchema.parse({
    ...payload,
    keywordDefenseNotes: Array.isArray(notes)
      ? notes.filter((note) => KeywordDefenseNoteSchema.safeParse(note).success)
      : notes,
    generatedBy: 'byok',
    source: 'online-byok',
  });

  // Normalize category locks & align keywordDefenseNotes strictly with selectedForcedKeywords
  const checkGrounding = buildInterviewGroundingCheck(params.doc, effectiveUiLocale);
  const normalizedQuestions = rawParsed.pressureQuestions.map((q) => {
    let nextCategory = q.category;
    if (nextCategory === 'forced-keyword') {
      const matchesSelectedKeyword =
        selectedForcedKeywords.length > 0 &&
        selectedForcedKeywords.some(
          (kw) =>
            matchesInterviewKeyword(q.question, kw, profile.roleCategory, 'experience') ||
            matchesInterviewKeyword(q.linkedSource || '', kw, profile.roleCategory, 'skill')
        );
      if (!matchesSelectedKeyword) {
        nextCategory = 'architecture-depth';
      }
    }
    if (cleanModifiedBullets.length === 0 && nextCategory === 'resume-change') {
      nextCategory = 'architecture-depth';
    }
    return checkGrounding(nextCategory === q.category ? q : { ...q, category: nextCategory });
  });

  let alignedDefenseNotes: InterviewPrepPack['keywordDefenseNotes'] = [];
  if (selectedForcedKeywords.length > 0) {
    const coveredSelected = selectedForcedKeywords.filter((kw) =>
      normalizedQuestions.some(
        (q) =>
          matchesInterviewKeyword(q.question, kw, profile.roleCategory, 'experience') ||
          matchesInterviewKeyword(q.linkedSource || '', kw, profile.roleCategory, 'skill')
      )
    );
    if (coveredSelected.length === 0) {
      throw new Error(
        effectiveUiLocale === 'en-US'
          ? `Online interview prep pack did not cover selected high-risk keywords (${selectedForcedKeywords.join(', ')})`
          : `在线面试弹药库未覆盖入选的高风险关键词（${selectedForcedKeywords.join('、')}）`
      );
    }
    alignedDefenseNotes = coveredSelected.map((kw) => {
      const matchedNote = rawParsed.keywordDefenseNotes.find(
        (n) => n.keyword.trim().toLowerCase() === kw.toLowerCase()
      );
      if (matchedNote) {
        return {
          keyword: kw,
          riskLevel: matchedNote.riskLevel,
          talkingPoint: matchedNote.talkingPoint,
        };
      }
      return {
        keyword: kw,
        riskLevel: 'high' as const,
        talkingPoint:
          effectiveUiLocale === 'en-US'
            ? `Clarify your real exposure boundary for "${kw}" across past projects (production / prototype / transferable fundamentals), explain your migration approach from adjacent stack, and never overclaim unshipped scale.`
            : `明确「${kw}」在过往项目中的真实接触边界（生产使用 / 预研 / 原理迁移），结合现有相近技术栈说明迁移方案，不冒充未做过的线上规模。`,
      };
    });
  }

  return {
    ...rawParsed,
    pressureQuestions: normalizedQuestions,
    keywordDefenseNotes: alignedDefenseNotes,
    generatedBy: 'byok',
    source: 'online-byok',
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
  forcedKeywords: string[] = [],
  options?: { uiLocale?: 'zh-CN' | 'en-US' }
): InterviewPrepPack {
  const isEn = options?.uiLocale === 'en-US';
  const viewDoc = resolveLocalizedResumeView(doc);
  const audit =
    providedAudit ??
    auditResumeDocument(doc, options?.uiLocale ? { uiLocale: options.uiLocale } : undefined);
  const profile = viewDoc.targetProfile || DEFAULT_TARGET_PROFILE;
  const roleProfile = getRoleCategoryProfile(profile.roleCategory);
  const roleLevelLabelsEn: Record<RoleLevel, string> = {
    intern: 'Intern',
    junior: 'Junior',
    mid: 'Mid-Level',
    senior: 'Senior',
    'staff-lead': 'Staff / Tech Lead',
    'director-exec': 'Director / Executive',
  };
  const roleCategoryLabelsEn: Record<RoleCategory, string> = {
    backend: 'Backend Engineering',
    frontend: 'Frontend Engineering',
    'ai-algorithm': 'AI / Machine Learning',
    product: 'Product Management',
    design: 'Product / UX Design',
    operations: 'Growth & Operations',
    management: 'Engineering / Business Leadership',
    'general-function': 'Corporate Functions',
    'general-business': 'Commercial & Business Development',
  };
  const roleKpiHintsEn: Record<RoleCategory, string> = {
    backend: 'e.g. P99 latency reduced from A ms to B ms, peak QPS, SLA availability, or infra cost savings',
    frontend: 'e.g. LCP improved from A s to B s, INP under X ms, bundle footprint reduced by X%, or delivery cycle speedup',
    'ai-algorithm': 'e.g. offline AUC/F1 lift, hallucination rate reduction, TTFT/throughput gain, or online A/B conversion delta',
    product: 'e.g. funnel conversion lift (+X pp), retention improvement, DAU/ARR growth, or launch cycle reduction',
    design: 'e.g. task completion rate lift, support ticket reduction, design-system adoption across X teams, or usability score',
    operations: 'e.g. ROI lift, CAC reduction, campaign GMV/retention delta, or SOP automation hours saved',
    management: 'e.g. squad throughput lift, SLA reliability across X product lines, budget efficiency, or talent retention',
    'general-function': 'e.g. cycle-time reduction, audit compliance rate, process accuracy, or cross-team SLA adherence',
    'general-business': 'e.g. pipeline conversion rate, contract renewal rate, revenue growth, or key account expansion',
  };
  const levelOption = ROLE_LEVEL_OPTIONS.find((item) => item.value === profile.roleLevel);
  const levelLabel = isEn
    ? roleLevelLabelsEn[profile.roleLevel] || profile.roleLevel
    : levelOption?.label || profile.roleLevel;
  const roleDisplayLabel = isEn
    ? roleProfile.labelEn || roleCategoryLabelsEn[profile.roleCategory] || roleProfile.label
    : roleProfile.label;
  const kpiHint = isEn
    ? roleProfile.kpiPlaceholderHintEn || roleKpiHintsEn[profile.roleCategory] || 'e.g. before/after latency, throughput, accuracy, or cost delta'
    : roleProfile.kpiPlaceholderHint;

  const targetRole =
    viewDoc.targetRole.trim() || viewDoc.basics.headline.trim() || roleDisplayLabel;
  const latestExp = viewDoc.experience[0];
  const latestProj = viewDoc.projects[0];
  const topSkills = viewDoc.skills
    .flatMap((s) => s.items)
    .filter(Boolean)
    .slice(0, 6);
  const yoeText = viewDoc.basics.yearsOfExperience?.trim()
    ? isEn
      ? `with ${viewDoc.basics.yearsOfExperience.trim()} of hands-on experience`
      : `拥有 ${viewDoc.basics.yearsOfExperience.trim()} 相关实战经验`
    : isEn
      ? `specializing in ${roleDisplayLabel}`
      : `长期深耕${roleProfile.label}方向`;

  const adoptedVerifiedBullets = extractAdoptedVerifiedBulletsForPrep(doc);

  const cleanRecordedText = (raw: string | undefined): string => {
    const cleaned = (raw || '').trim().replace(/\s+/g, ' ');
    if (!cleaned || hasUnfilledPlaceholder(cleaned)) return '';
    return cleaned;
  };

  const firstExpBullet = viewDoc.experience
    .flatMap((exp) => exp.bullets.map((b) => cleanRecordedText(b.text)))
    .find(Boolean);
  const firstProjAccomplishment = viewDoc.projects
    .flatMap((proj) => [
      ...proj.bullets.map((b) => cleanRecordedText(b.text)),
      cleanRecordedText(proj.summary),
    ])
    .find(Boolean);
  const cleanSummary = cleanRecordedText(viewDoc.basics.summary);
  const noAccomplishmentNotice = isEn
    ? 'No recorded accomplishment in this resume.'
    : '简历中暂无已记录要点。';

  const recordedHighlight =
    adoptedVerifiedBullets[0]?.text || firstExpBullet || firstProjAccomplishment || '';
  const hasRecordedAccomplishment = Boolean(recordedHighlight);

  const pitch1Min = isEn
    ? [
        `Hi, I'm ${viewDoc.basics.fullName || 'the candidate'}, applying for ${targetRole} (${levelLabel}), ${yoeText}. `,
        hasRecordedAccomplishment
          ? latestExp && firstExpBullet
            ? `Most recently as ${latestExp.role} at ${latestExp.company}, a representative outcome was: ${recordedHighlight} `
            : `A representative outcome from my work is: ${recordedHighlight} `
          : `${noAccomplishmentNotice} `,
        topSkills.length > 0
          ? `My core stack spans ${topSkills.join(', ')}, and I'm excited to deliver measurable impact on your team.`
          : `I'm excited to bring grounded engineering execution and measurable impact to your team.`,
      ].join('')
    : [
        `面试官您好，我叫${viewDoc.basics.fullName || '候选人'}，应聘${targetRole}（${levelLabel}），${yoeText}。`,
        hasRecordedAccomplishment
          ? latestExp && firstExpBullet
            ? `最近一段在${latestExp.company}担任${latestExp.role}，核心代表成果是：${recordedHighlight}`
            : `核心代表经历是：${recordedHighlight}`
          : noAccomplishmentNotice,
        topSkills.length > 0
          ? `日常核心技术与方法栈涵盖 ${topSkills.join('、')}，期待在贵司业务场景中快速落地并创造可度量价值。`
          : `期待在贵司业务场景中快速落地并创造可度量价值。`,
      ].join('');

  const expWalkthrough = viewDoc.experience
    .slice(0, 2)
    .flatMap((exp) => {
      const validBullets = exp.bullets
        .map((b) => cleanRecordedText(b.text))
        .filter(Boolean);
      if (validBullets.length === 0) return [];
      return [
        isEn
          ? `At ${exp.company} (${exp.startDate}-${exp.endDate}) as ${exp.role}, I drove ${validBullets[0]}${validBullets[1] ? `; additionally, ${validBullets[1]}` : ''}.`
          : `在${exp.company}（${exp.startDate}-${exp.endDate}）担任${exp.role}期间，重点推进了${validBullets[0]}${validBullets[1] ? `；同时${validBullets[1]}` : ''}。`,
      ];
    })
    .join(isEn ? ' ' : '');

  const latestProjValidLead = latestProj
    ? latestProj.bullets.map((b) => cleanRecordedText(b.text)).find(Boolean) ||
      cleanRecordedText(latestProj.summary)
    : '';
  const projWalkthrough =
    latestProj && latestProjValidLead
      ? isEn
        ? `${expWalkthrough ? ' ' : ''}In the "${latestProj.name}" project (${latestProj.role || 'contributor'}), I focused on ${latestProjValidLead}.`
        : `此外在「${latestProj.name}」项目中担任${latestProj.role || '核心负责人'}，聚焦${latestProjValidLead}。`
      : '';

  const combinedAccomplishments = `${expWalkthrough}${projWalkthrough}`.trim();

  const pitch3Min = isEn
    ? [
        `Hi, I'm ${viewDoc.basics.fullName || 'the candidate'}, applying for ${targetRole}. I'll walk through my background, representative outcomes, and role alignment.`,
        `First, profile overview: ${yoeText}, focused on ${topSkills.join(', ') || roleDisplayLabel}.${
          cleanSummary ? ` In short: ${cleanSummary}` : ''
        }`,
        `Second, key accomplishments: ${combinedAccomplishments || noAccomplishmentNotice}`,
        `Third, role fit: I'm drawn to your team's depth in ${targetRole}${
          audit.jdMatch.matchedKeywords.length > 0
            ? `, where my hands-on track record aligns closely with ${audit.jdMatch.matchedKeywords.slice(0, 4).join(', ')}`
            : ''
        }, and I look forward to contributing verified results quickly.`,
      ].join('\n')
    : [
        `面试官您好，我叫${viewDoc.basics.fullName || '候选人'}，本次应聘${targetRole}。我从职业背景、代表战功和岗位契合度三个部分向您汇报。`,
        `第一，整体画像：${yoeText}，核心能力矩阵集中在 ${topSkills.join('、') || roleProfile.label}。${
          cleanSummary ? `简言之，${cleanSummary}` : ''
        }`,
        `第二，核心战功复盘：${combinedAccomplishments || noAccomplishmentNotice}`,
        `第三，求职动机与目标对齐：我重点关注贵司在${targetRole}方向的业务纵深${
          audit.jdMatch.matchedKeywords.length > 0
            ? `，我的实战积累与岗位要求的 ${audit.jdMatch.matchedKeywords.slice(0, 4).join('、')} 高度重合`
            : ''
        }，希望能把过往已验证的工程与方法论积累带入团队。`,
      ].join('\n');

  const pressureQuestions: InterviewStarQuestion[] = [];
  const keywordDefenseNotes: InterviewPrepPack['keywordDefenseNotes'] = [];

  // 1. Pressure questions for forced keywords (highest interview trap risk)
  const cleanForced = Array.from(
    new Set(forcedKeywords.map((k) => k.trim()).filter(Boolean))
  ).slice(0, 4);

  for (const kw of cleanForced) {
    const mentionedInResume = isKeywordMentionedInResume(doc, kw);
    const existingStackHint = topSkills.slice(0, 2).join('/') || roleDisplayLabel;
    pressureQuestions.push({
      id: `local-q-kw-${computeDeterministicHash(kw).toString(16).slice(0, 6)}`,
      category: 'forced-keyword',
      question: isEn
        ? mentionedInResume
          ? `Your résumé mentions "${kw}". Walk through the exact production context, personal ownership boundary, and trade-offs you handled.`
          : `The target role requires "${kw}". Drawing from your hands-on experience with ${existingStackHint}, how would you transfer your design and mitigate rollout risk?`
        : mentionedInResume
          ? `你在技能或经历中涉及「${kw}」，请结合真实接触过的场景，讲讲具体实践边界、排查思路与工程取舍？`
          : `目标岗位要求「${kw}」，结合你现有的 ${existingStackHint} 实战经历，你会如何迁移设计并控制上线风险？`,
      whyAsked: isEn
        ? `Verifies whether "${kw}" is backed by production depth or honest architectural transferability.`
        : `面试官会重点核验岗位关键词「${kw}」，确认候选人是具备生产实战经验还是能够基于相近技术栈诚实迁移。`,
      starAnswerFramework: isEn
        ? {
            situationTask: `State the real constraint where you used "${kw}" or an equivalent pattern, filling [insert your actual parameters/setup] without inflating scale.`,
            action: `Break down problem diagnosis, design trade-offs, and key implementation steps ([insert your actual parameters/setup]).`,
            result: `Share verifiable outcomes; if "${kw}" wasn't used directly in production, state your boundary honestly and outline a concrete ramp-up validation plan.`,
          }
        : {
            situationTask: `界定真实接触过「${kw}」或同类场景的业务约束条件，用 [请填入你当时的实际参数/做法] 补充真实背景，不夸大规模。`,
            action: `按「问题拆解→备选方案对比→关键实现细节（[请填入你当时的实际参数/做法]）」梳理个人推进过程。`,
            result: `给出真实可复核的结果或可迁移工程方法；若未在生产直接落地「${kw}」，坦诚说明边界与快速上手验证路径。`,
          },
      followUpProbes: isEn
        ? [
            `Without "${kw}", what alternative approach on your existing stack would you choose and what are the trade-offs?`,
            `Under peak load or partial failure, where does "${kw}" bottleneck first and how do you degrade gracefully?`,
          ]
        : [
            `如果不引入「${kw}」，基于现有技术栈有哪些替代方案？各自的取舍是什么？`,
            `在故障或极端负载场景下，「${kw}」最容易出现什么瓶颈，如何做兜底降级？`,
          ],
      redFlagsToAvoid: isEn
        ? [
            'Never pass off textbook definitions or side-project demos as production-scale ownership',
            'Avoid inventing unverified throughput or latency numbers on the spot',
          ]
        : [
            '切忌把概念背诵或未做过的技术虚构为本人主导的线上核心改造',
            '不要把个人本地 Demo 包装成雇主线上高并发生产实战',
          ],
      linkedSource: isEn ? `Keyword Check: ${kw}` : `关键词验真：${kw}`,
    });

    keywordDefenseNotes.push({
      keyword: kw,
      riskLevel: 'high',
      talkingPoint: isEn
        ? `Clarify your exact exposure tier for "${kw}" (production / prototype / transferable fundamentals), anchor on a real project, and state boundaries candidly when probed deeper.`
        : `提前明确「${kw}」在你履历中的真实深度（生产落地 / 预研验证 / 原理可迁移），优先绑定一段真实项目细节作答，遇到未涉足的深水区坦诚说明边界并给出排查思路。`,
    });
  }

  // 2. Prioritized deep-dive probes bound to adopted methodology rewrites & verified bullets
  const coveredBulletIds = new Set<string>();
  for (const adopted of adoptedVerifiedBullets.slice(0, 2)) {
    coveredBulletIds.add(adopted.bulletId);
    const snippet = truncateLabel(adopted.text, 36);
    const factAnchor = adopted.verifiedFactTexts[0]
      ? truncateLabel(adopted.verifiedFactTexts[0], 48)
      : snippet;
    const tagBadge = adopted.methodologyTag ? `[${adopted.methodologyTag}] ` : '';

    if (adopted.hasMetric) {
      pressureQuestions.push({
        id: `local-q-verified-${adopted.bulletId}`,
        category: 'resume-change',
        question: isEn
          ? `In "${adopted.entryTitle}", you highlighted ${tagBadge}"${snippet}". How was this baseline measured, and which technical mechanism drove the primary gain?`
          : `在「${adopted.entryTitle}」中你写道${tagBadge}“${snippet}”，该量化结果的前后基线是如何采样的？哪一步核心动作贡献了最大收益？`,
        whyAsked: isEn
          ? 'Every standout metric on a tailored résumé attracts deep baseline, attribution, and edge-case verification.'
          : '简历上每条亮眼量化改写句都会被面试官追问采样口径、因果归因与个人贡献边界，需备好防拆台实证。',
        starAnswerFramework: isEn
          ? {
              situationTask: `Anchor on "${adopted.entryTitle}": state the initial bottleneck, measurement window, and constraints before optimization.`,
              action: `Walk through the exact mechanism you personally built or tuned (grounded in: ${factAnchor}).`,
              result: `Explain how the before/after metric was verified in logs/monitoring and what edge cases were guarded.`,
            }
          : {
              situationTask: `围绕「${adopted.entryTitle}」交代改造前的真实瓶颈、统计窗口与系统约束条件。`,
              action: `拆解你亲自落地的核心机制与关键工程动作（实证锚点：${factAnchor}）。`,
              result: `说明监控/日志中的前后采样验证方式，并补充上线后的稳定性兜底效果。`,
            },
        followUpProbes: isEn
          ? [
              'How did you isolate your technical change from traffic seasonality or concurrent team changes?',
              'What trade-off or overhead did this mechanism introduce, and how did you bound it?',
            ]
          : [
              '如何排除流量波动或其他并行改动干扰，证明该指标变化主要由你的方案带来？',
              '这套机制引入了什么额外复杂度或资源开销？极端异常下如何降级？',
            ],
        redFlagsToAvoid: isEn
          ? [
              'Inconsistent denominator or percentile definition when explaining the metric',
              'Claiming sole credit for cross-team infrastructure without stating your exact boundary',
            ]
          : [
              '被追问分母口径或采样分位数（平均值 vs P99）时前后说法矛盾',
              '把跨团队联合成效全部揽为个人独力完成而说不出底层细节',
            ],
        linkedSource: adopted.linkedSource,
      });
    } else {
      // Purely qualitative adopted/verified bullet: probe business complexity, technical scheme & personal ownership without forcing fake metric-baseline wording
      pressureQuestions.push({
        id: `local-q-verified-${adopted.bulletId}`,
        category: 'architecture-depth',
        question: isEn
          ? `In "${adopted.entryTitle}", you described ${tagBadge}"${snippet}". What core business or technical complexity shaped this solution, and which decisions did you personally own?`
          : `在「${adopted.entryTitle}」中你提到${tagBadge}“${snippet}”，当时的核心业务复杂度是什么？你在技术方案设计与落地中个人主导了哪些关键决策？`,
        whyAsked: isEn
          ? 'Qualitative methodology statements are probed on scenario complexity, technical trade-offs, and personal contribution boundaries.'
          : '针对定性方法论要点，面试官会重点核实业务场景复杂度、技术方案选型依据与个人真实贡献边界。',
        starAnswerFramework: isEn
          ? {
              situationTask: `Anchor on "${adopted.entryTitle}": clarify the business scenario, architectural complexity, and concrete constraints involved.`,
              action: `Detail the technical approach, design trade-offs, and concrete deliverables you personally executed (grounded in: ${factAnchor}).`,
              result: 'Summarize verifiable qualitative outcomes—such as architectural decoupling, workflow reliability, or team adoption—without inventing unverified numbers.',
            }
          : {
              situationTask: `围绕「${adopted.entryTitle}」说明当时的业务复杂度、历史约束或核心系统卡点。`,
              action: `拆解具体技术方案、关键工程取舍与你个人负责的核心交付动作（实证锚点：${factAnchor}）。`,
              result: `总结模块解耦、链路稳定性或团队协作效率等真实定性成效，不临时编造未经核实的数字。`,
            },
        followUpProbes: isEn
          ? [
              'Why did you choose this technical design over simpler alternatives under those project constraints?',
              'Which parts did you design and implement independently versus cross-team collaboration?',
            ]
          : [
              '在当时的业务与工期约束下，为什么采用这套技术方案而非更轻量的替代做法？',
              '其中哪些核心模块由你独立设计落地，哪些环节属于团队协同配合？',
            ],
        redFlagsToAvoid: isEn
          ? [
              'Staying at abstract buzzwords without explaining concrete technical mechanisms',
              'Inventing unverified figures on the spot or claiming sole credit for team-wide work',
            ]
          : [
              '停留在宏观套话而讲不出底层技术实现机制与边界处理',
              '被追问成果时临时口头编造数字，或模糊个人贡献与团队协作边界',
            ],
        linkedSource: adopted.linkedSource,
      });
    }
  }

  // 3. Pressure questions targeting weak spots from deterministic audit
  const weakestBullets = [...audit.bulletDiagnostics]
    .filter((b) => !coveredBulletIds.has(b.bulletId))
    .sort((a, b) => a.score - b.score)
    .slice(0, 2);

  for (const weak of weakestBullets) {
    pressureQuestions.push({
      id: `local-q-weak-${weak.bulletId}`,
      category: 'weakness',
      question: isEn
        ? `In "${weak.parentTitle}", you wrote "${truncateLabel(weak.text, 40)}". What was your personal ownership boundary and concrete acceptance metric?`
        : `在「${weak.parentTitle}」里你写到“${truncateLabel(weak.text, 34)}”，这件事中你的独立贡献边界和最终量化验收标准是什么？`,
      whyAsked:
        weak.issues[0] ||
        (isEn
          ? 'Broad phrasing without a baseline invites interviewers to probe your actual technical depth.'
          : '该条目存在表达偏泛或缺少基线对比的风险，面试官会借此核实个人实际含金量。'),
      starAnswerFramework: isEn
        ? {
            situationTask: 'Describe the baseline pain point and why this work mattered to users or engineering.',
            action: 'Detail 2–3 concrete actions you personally owned vs. team collaboration.',
            result: `Close with before/after figures or verifiable operational impact (${kpiHint}).`,
          }
        : {
            situationTask: `还原当时业务或系统的真实基线痛点，交代为什么必须由你来解决。`,
            action: `拆分 2-3 个你亲自设计/落地的核心动作，主动区分个人贡献与团队协作边界。`,
            result: `用前后对比数据或可验证业务收益收尾（参考：${roleProfile.kpiPlaceholderHint}）。`,
          },
      followUpProbes: isEn
        ? [
            'How much of the improvement came from your change versus organic growth?',
            'If you rebuilt this today, what architectural trade-off would you revisit?',
          ]
        : [
            '这个指标提升里，有多少归因于你的方案，有多少是业务自然增长？',
            '如果现在重新做一次，你会怎么优化当时的架构或流程设计？',
          ],
      redFlagsToAvoid: isEn
        ? [
            'Hiding behind "we" throughout without clarifying personal decisions',
            'Inventing unverified percentages on the fly',
          ]
        : [
            '避免全程用“我们团队”模糊个人职责',
            '不要临时口头编造前后矛盾的百分比数字',
          ],
      linkedSource: weak.parentTitle,
    });
  }

  // 4. Highlight / architecture depth deep-dive
  if (latestExp) {
    pressureQuestions.push({
      id: `local-q-arch-${latestExp.id}`,
      category: 'architecture-depth',
      question: isEn
        ? `Looking back at your ${latestExp.role} role at ${latestExp.company}, what was the toughest architectural or execution trade-off you made?`
        : `回顾你在${latestExp.company}担任${latestExp.role}期间最具挑战的一次复杂改造，核心权衡（Trade-off）是什么？`,
      whyAsked: isEn
        ? `Evaluates system-level judgment, risk control, and trade-off rigor expected at ${levelLabel}.`
        : `评估候选人是否达到「${levelLabel}」应有的系统视角、风险预判与取舍能力。`,
      starAnswerFramework: isEn
        ? {
            situationTask: `Outline the core constraints at ${latestExp.company} (latency, cost, compatibility, or schedule).`,
            action: 'Explain the decision criteria and how you mitigated rollout risks.',
            result: 'Summarize durable production gains, team reuse, and engineering guardrails established.',
          }
        : {
            situationTask: `交代${latestExp.company}对应业务的核心约束（成本、工期、兼容性或稳定性要求）。`,
            action: `说明你提出的两套备选方案及最终权衡依据，重点突出关键风险控制手段。`,
            result: `复盘上线后的长期收益、团队复用效果以及建立起来的工程规范。`,
          },
      followUpProbes: isEn
        ? [
            'How did you align stakeholders who initially preferred a different approach?',
            'What maintenance cost or technical debt remained after launch?',
          ]
        : [
            '当时团队内部或上下游对这个方案有反对意见吗？你是如何推动达成共识的？',
            '该方案上线后有没有引入新的维护成本或技术债？',
          ],
      redFlagsToAvoid: isEn
        ? ['Listing buzzword tools without explaining why the constraints required them']
        : ['只讲“我用了什么新技术”，不讲“为什么在这个约束下必须这么选”'],
      linkedSource: `${latestExp.company} · ${latestExp.role}`,
    });
  }

  // Ensure at least 2 questions even on minimal empty-ish resumes
  if (pressureQuestions.length === 0) {
    pressureQuestions.push({
      id: 'local-q-general-star',
      category: 'behavioral',
      question: isEn
        ? `For this ${targetRole} position, walk through one representative project in STAR format that best proves your core strength.`
        : `结合你应聘的${targetRole}岗位，请用 STAR 结构讲一个最能证明你核心竞争力的代表项目。`,
      whyAsked: isEn
        ? 'Assesses structured communication and alignment with core role competencies.'
        : '验证候选人的结构化表达能力与目标岗位核心能力模型的匹配度。',
      starAnswerFramework: isEn
        ? {
            situationTask: 'Spend 30 seconds on context, pain point, and concrete goal.',
            action: 'Focus 60% of your answer on key decisions and actions you personally owned.',
            result: `Close with verifiable metrics and lessons learned (${kpiHint}).`,
          }
        : {
            situationTask: '30 秒交代项目背景、核心痛点与你的明确目标。',
            action: '用 60% 篇幅聚焦个人主导的关键决策与落地细节。',
            result: `给出可验证的结果数据与复盘收获（参考：${roleProfile.kpiPlaceholderHint}）。`,
          },
      followUpProbes: isEn
        ? ['What was the biggest unexpected blocker during delivery, and how did you contain it?']
        : ['项目推进过程中遇到的最大意外是什么？你如何止损？'],
      redFlagsToAvoid: isEn
        ? ['Spending too long on background context and rushing through personal actions and results']
        : ['背景铺垫过长导致核心行动与结果一笔带过'],
      linkedSource: targetRole,
    });
  }

  return InterviewPrepPackSchema.parse({
    pitch1Min,
    pitch3Min,
    pressureQuestions,
    keywordDefenseNotes,
    generatedBy: 'local-fallback',
    source: 'offline-rule',
  });
}
