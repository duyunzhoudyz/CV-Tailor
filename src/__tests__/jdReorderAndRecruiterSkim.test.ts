import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  analyzeJdGapWithMaster,
  applyRelevanceReorderToDocument,
  computeRelevanceReorderPlan,
  parseTieredJdRequirements,
} from '../methodology/jdGapAnalyzer';
import {
  evaluateRecruiterSkimReadability,
  getTemplateColumnLengthPolicy,
} from '../methodology/recruiterSkimEngine';
import {
  CAREER_STAGE_PROFILES,
  ROLE_CATEGORY_PROFILES,
  inferTargetProfileFromContent,
} from '../methodology/careerProfiles';
import { buildSingleBulletPrompts } from '../methodology/resumeOptimizer';
import { auditResumeDocument } from '../methodology/resumeAuditEngine';
import { RecruiterSkimInspector } from '../templates/RecruiterSkimInspector';
import { App } from '../App';
import { I18nProvider } from '../core/i18n';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import type { ResumeDocument } from '../core/resumeSchema';
import { saveActiveResume } from '../core/storageRepository';

function cloneDoc(doc: ResumeDocument): ResumeDocument {
  return JSON.parse(JSON.stringify(doc)) as ResumeDocument;
}

describe('W2-C: Tiered JD Parser & Relevance Reorder Engine', () => {
  it('classifies entire bonus block sub-lines without inline priority words strictly into niceToHaveKeywords', () => {
    const jd = `招聘岗位：高级前端架构师
任职要求：
1. 统招本科及以上学历，4年以上前端研发经验
2. 精通 TypeScript、React 19、Vite 工程化体系
3. 具备流利英文读写能力或 CET-6 证书

加分项：
1. 熟悉 Rust
2. 有 WebAssembly 经验
3. 了解 WebGL 渲染管线

福利待遇：
六险一金、年度体检`;

    const doc = cloneDoc(DEFAULT_RESUME_DOCUMENT);
    const tiered = parseTieredJdRequirements(jd, 'frontend', doc);

    expect(tiered.mustHaveKeywords.map((k) => k.toLowerCase())).toEqual(
      expect.arrayContaining(['typescript', 'react 19', 'vite'])
    );
    expect(tiered.niceToHaveKeywords.map((k) => k.toLowerCase())).toEqual(
      expect.arrayContaining(['rust', 'webassembly', 'webgl'])
    );
    // Rust & WebAssembly MUST NOT leak into mustHaveKeywords
    expect(tiered.mustHaveKeywords.map((k) => k.toLowerCase())).not.toContain('rust');
    expect(tiered.mustHaveKeywords.map((k) => k.toLowerCase())).not.toContain('webassembly');

    // Hard gates verified against DEFAULT_RESUME_DOCUMENT (本科, 5年, CET-6)
    const degreeGate = tiered.hardGates.find((g) => g.kind === 'degree');
    const yearsGate = tiered.hardGates.find((g) => g.kind === 'years');
    const langGate = tiered.hardGates.find((g) => g.kind === 'language-cert');
    expect(degreeGate?.resumeStatus).toBe('matched');
    expect(yearsGate?.resumeStatus).toBe('matched');
    expect(langGate?.resumeStatus).toBe('matched');
  });

  it('handles English Preferred/Bonus blocks, inline modality overrides, and hard gate gaps accurately', () => {
    const jd = `Responsibilities:
- Build high-throughput API services with Go and Kubernetes
- Required: Master's degree and 8+ years of backend experience, CET-6 required
- Familiarity with Kafka is a plus

Preferred Qualifications:
- Experience with GraphQL
- Hands-on Terraform automation

About Us:
We are a global fintech team.`;

    const doc = cloneDoc(DEFAULT_RESUME_DOCUMENT);
    doc.targetProfile.roleCategory = 'backend';
    doc.basics.yearsOfExperience = '3 年经验';
    doc.certifications = ['CET-4 (510分)'];
    doc.experience = [
      {
        id: 'exp-short',
        company: '云帆科技',
        role: '后端工程师',
        department: '',
        location: '北京',
        employmentType: 'full-time',
        startDate: '2023.01',
        endDate: '2025.06',
        techStack: ['Go', 'Kubernetes', 'API'],
        bullets: [{ id: 'b-1', text: '主导 Go API 微服务拆分与 Kubernetes 容器化部署，吞吐提升 80%。' }],
      },
    ];

    const tiered = parseTieredJdRequirements(jd, 'backend', doc);
    const mustLower = tiered.mustHaveKeywords.map((k) => k.toLowerCase());
    const niceLower = tiered.niceToHaveKeywords.map((k) => k.toLowerCase());

    expect(mustLower).toEqual(expect.arrayContaining(['go', 'kubernetes']));
    expect(niceLower).toEqual(expect.arrayContaining(['kafka', 'graphql', 'terraform']));
    expect(mustLower).not.toContain('graphql');
    expect(mustLower).not.toContain('terraform');
    expect(mustLower).not.toContain('kafka');

    expect(tiered.hardGates.find((g) => g.kind === 'degree')?.resumeStatus).toBe('gap');
    expect(tiered.hardGates.find((g) => g.kind === 'years')?.resumeStatus).toBe('gap');
    expect(tiered.hardGates.find((g) => g.kind === 'language-cert')?.resumeStatus).toBe('gap');

    const gapReport = analyzeJdGapWithMaster({ currentDoc: doc, targetJd: jd });
    expect(gapReport.mustHaveKeywords?.map((k) => k.toLowerCase())).toContain('kubernetes');
    expect(gapReport.niceToHaveKeywords?.map((k) => k.toLowerCase())).toContain('graphql');
    // Must-have keywords are matched while nice-to-have are missing -> weightedMatchRate > unweighted matchRate
    expect(gapReport.weightedMatchRate).toBeDefined();
    expect(gapReport.weightedMatchRate!).toBeGreaterThanOrEqual(70);
  });

  it.each(['加分：', '加分:', '【加分项】', '【加分条件】', '【加分】', '[加分项]'])('recognizes %s as a bonus section header', (header) => {
    const tiered = parseTieredJdRequirements(`任职要求：\n- 精通 TypeScript\n${header}\n- 熟悉 Rust`, 'frontend');
    expect(tiered.mustHaveKeywords.map((keyword) => keyword.toLowerCase())).toContain('typescript');
    expect(tiered.niceToHaveKeywords.map((keyword) => keyword.toLowerCase())).toContain('rust');
    expect(tiered.mustHaveText).not.toContain('Rust');
    expect(tiered.niceToHaveText).toBe('- 熟悉 Rust');
  });

  it.each(['负责高优先级故障响应', '排查优先级反转', '实现优先队列', '编写优先调度策略'])('keeps %s mandatory', (requirement) => {
    const tiered = parseTieredJdRequirements(`${requirement}\n熟悉 Rust 优先`, 'backend');
    expect(tiered.mustHaveText).toBe(requirement);
    expect(tiered.niceToHaveText).toBe('熟悉 Rust 优先');
  });

  it.each(['本科及以上', '硕士及以上'])('keeps %s, tenure and certification gates mandatory in a bonus block', (degree) => {
    const requirements = [degree, '5年以上后端工作经验', '必须持有 PMP 证书', '精通 Kubernetes'];
    const tiered = parseTieredJdRequirements(['【加分项】', '熟悉 Rust', ...requirements].join('\n'), 'backend');
    expect(tiered.mustHaveText.split('\n')).toEqual(requirements);
    expect(tiered.niceToHaveText).toBe('熟悉 Rust');
    expect(tiered.hardGates).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'degree', rawRequirement: degree }),
      expect.objectContaining({ kind: 'years', rawRequirement: '5年以上' }),
      expect.objectContaining({ kind: 'language-cert', rawRequirement: 'PMP' }),
    ]));
  });

  it.each(['其他说明', '补充说明：', '工作地点', '职位信息', '【注意事项】', '[Relocation]', '办公地址：'])(
    'ends the bonus block at %s and still picks up explicit hard requirements', (header) => {
      const rawLines = ['加分项：', '熟悉 Rust', header, '上海混合办公', '本科及以上', '4年以上前端经验', '必须持有 PMP 证书'];
      const tiered = parseTieredJdRequirements(rawLines.join('\n'), 'frontend');
      expect(tiered.niceToHaveText).toBe('熟悉 Rust');
      expect(tiered.mustHaveText.split('\n')).toEqual(rawLines.slice(-3));
    },
  );

  it('uses the ordered union of tiered keywords for the four gap categories', () => {
    const jd = `任职要求：
- 精通 TypeScript、React 19 和 Playwright
加分项：
- 熟悉 Rust 和 TypeScript
关于我们：
- 团队也使用 Kubernetes`;
    const doc = cloneDoc(DEFAULT_RESUME_DOCUMENT);
    const report = analyzeJdGapWithMaster({ currentDoc: doc, targetJd: jd });
    const tiered = parseTieredJdRequirements(jd, doc.targetProfile.roleCategory, doc);
    const expected = [...tiered.mustHaveKeywords, ...tiered.niceToHaveKeywords];
    expect(tiered.niceToHaveKeywords.map((keyword) => keyword.toLowerCase())).toContain('rust');
    expect(report.extractedKeywords).toEqual(expected);
    expect(report.details.map(({ keyword }) => keyword)).toEqual(expected);
    expect(new Set(expected.map((keyword) => keyword.toLowerCase())).size).toBe(expected.length);
    expect(expected.map((keyword) => keyword.toLowerCase())).not.toContain('kubernetes');
    expect([
      ...report.provenKeywords, ...report.buriedKeywords, ...report.injectableFromMaster, ...report.trueMissingKeywords,
    ].sort()).toEqual([...expected].sort());
  });

  it('falls back to flat extraction when there are no tiered keywords', () => {
    const report = analyzeJdGapWithMaster({ currentDoc: DEFAULT_RESUME_DOCUMENT, targetJd: '关于我们：\n团队使用 Kubernetes' });
    expect(report.tieredJd?.mustHaveKeywords).toEqual([]);
    expect(report.tieredJd?.niceToHaveKeywords).toEqual([]);
    expect(report.extractedKeywords.map((keyword) => keyword.toLowerCase())).toContain('kubernetes');
  });

  it('scores projects deterministically, promotes top-relevant project to projects[0], and strictly preserves experience order 100%', () => {
    const doc = cloneDoc(DEFAULT_RESUME_DOCUMENT);
    doc.targetProfile.roleCategory = 'frontend';
    doc.targetJd = `任职要求：
- 精通 TypeScript、React 19、Zod、SSE 流式交互
加分项：
- 熟悉 Rust
- 有 WebAssembly 经验`;

    doc.projects = [
      {
        id: 'proj-low',
        name: '企业官网静态落地页',
        role: '前端开发',
        projectType: 'work',
        link: '',
        startDate: '2022.01',
        endDate: '2022.06',
        summary: '完成品牌宣传页面切片与常规样式调整。',
        techStack: ['HTML5', 'CSS3'],
        bullets: [
          { id: 'pl-1', text: '负责活动宣传页日常样式更新与图片替换。' },
        ],
      },
      {
        id: 'proj-mid',
        name: '通用组件样式脚手架',
        role: '核心开发',
        projectType: 'work',
        link: '',
        startDate: '2023.01',
        endDate: '2023.12',
        summary: '基于 TypeScript 封装公司内部表单样式。',
        techStack: ['TypeScript'],
        bullets: [
          { id: 'pm-1', text: '使用 TypeScript 沉淀 12 个基础输入组件，复盘减少 20% 重复代码。' },
        ],
      },
      {
        id: 'proj-top',
        name: 'AI Streaming Workbench',
        role: '核心架构师',
        projectType: 'open-source',
        link: '',
        startDate: '2024.06',
        endDate: '2026.08',
        summary: '基于 TypeScript、React 19 与 Zod 打造的 SSE 流式交互引擎，含 WebAssembly 加速。',
        techStack: ['TypeScript', 'React 19', 'Zod', 'WebAssembly'],
        bullets: [
          { id: 'pt-1', text: '主导 React 19 与 Zod 流式校验管线重构，解析成功率从 83.4% 提升至 99.6%。' },
          { id: 'pt-2', text: '引入 WebAssembly 解析模块，大文件处理耗时降低 64%。' },
        ],
      },
    ];

    const originalExpIds = doc.experience.map((e) => e.id);
    const originalExpCompanies = doc.experience.map((e) => e.company);
    const originalProjectIds = doc.projects.map((p) => p.id);

    const plan = computeRelevanceReorderPlan(doc);
    expect(plan.hasRecommendedChange).toBe(true);
    expect(plan.recommendedProjectOrder[0].projectId).toBe('proj-top');
    expect(plan.recommendedProjectOrder[0].recommendedIndex).toBe(0);
    expect(plan.recommendedProjectOrder[0].relevanceScore).toBeGreaterThan(
      plan.recommendedProjectOrder[1].relevanceScore
    );
    // DEFAULT_RESUME_DOCUMENT exp-1 has weak non-metric b1 and quantified b2 -> should suggest pinning b2
    expect(plan.experienceBulletPinSuggestions.some((s) => s.experienceId === 'exp-1')).toBe(true);

    const reordered = applyRelevanceReorderToDocument(doc, plan);

    // Pure function: original doc untouched
    expect(doc.projects.map((p) => p.id)).toEqual(originalProjectIds);
    // Highest relevance project moved to projects[0]
    expect(reordered.projects[0].id).toBe('proj-top');
    expect(reordered.projects[reordered.projects.length - 1].id).toBe('proj-low');
    // Compliance red line: doc.experience order & company names 100% unchanged!
    expect(reordered.experience.map((e) => e.id)).toEqual(originalExpIds);
    expect(reordered.experience.map((e) => e.company)).toEqual(originalExpCompanies);
    // Intra-experience top bullet pinned to bullets[0]
    const exp1Suggestion = plan.experienceBulletPinSuggestions.find((s) => s.experienceId === 'exp-1');
    if (exp1Suggestion) {
      expect(reordered.experience[0].bullets[0].id).toBe(exp1Suggestion.recommendedTopBulletId);
    }
  });
});

describe('W2-C: 6-Second Recruiter Skim Readability Engine', () => {
  it('evaluates all 5 dimensions accurately including visual walls (single/dual col & EN) and foreign EN avatar warning', () => {
    const doc = cloneDoc(DEFAULT_RESUME_DOCUMENT);
    doc.locale = 'en-US';
    doc.enTranslation = undefined;
    doc.basics.hasAvatar = true;
    doc.layout.showAvatar = true;
    doc.basics.headline = '';
    doc.basics.summary = 'Software developer looking for opportunities in web engineering.';
    doc.targetRole = 'Senior Frontend Architect';
    doc.targetJd = `Requirements:
- Proficient in TypeScript, React 19, Vite, Web Worker`;
    doc.experience = [
      {
        id: 'exp-en-1',
        company: 'Acme Cloud',
        role: 'Frontend Developer',
        department: '',
        location: 'San Francisco',
        employmentType: 'full-time',
        startDate: '2023.01',
        endDate: '至今',
        techStack: ['JavaScript'],
        bullets: [
          {
            id: 'b-wall-en',
            text:
              'Responsible for building and maintaining multiple internal dashboards and reporting workflows across several departments while coordinating daily meetings with stakeholders, reviewing routine pull requests, updating legacy configuration files, answering support tickets, and documenting standard release checklists every sprint without interruption.',
          },
          {
            id: 'b-weak-2',
            text: 'Helped the team fix minor styling glitches on legacy settings screens.',
          },
        ],
      },
    ];
    doc.projects = [];

    const audit = auditResumeDocument(doc);
    const report = evaluateRecruiterSkimReadability(doc, audit, { locale: 'en-US' });

    expect(report.checks).toHaveLength(5);
    expect(report.checks.find((c) => c.id === 'headline-snap')?.status).toBe('fail');
    expect(report.checks.find((c) => c.id === 'top-fold-metrics')?.status).toBe('fail');
    expect(report.topFoldMetricTokens).toHaveLength(0);
    expect(report.checks.find((c) => c.id === 'top-fold-jd-hooks')?.status).toBe('fail');
    expect(report.checks.find((c) => c.id === 'left-edge-verbs')?.status).toBe('fail');
    expect(report.leftEdgeLeadStream[0].isStrongLead).toBe(false);
    expect(report.wallOfTextBulletIds).toContain('b-wall-en');
    expect(report.hasForeignAvatarWarning).toBe(true);
    expect(report.checks.find((c) => c.id === 'visual-wall-compliance')?.status).toBe('fail');
    expect(report.estimatedDecision).toBe('high-bounce-risk');

    // Hiding avatar removes the foreign avatar warning
    doc.layout.showAvatar = false;
    const afterHide = evaluateRecruiterSkimReadability(doc, audit, { locale: 'en-US' });
    expect(afterHide.hasForeignAvatarWarning).toBe(false);
  });

  it('scans translated evidence and applies Chinese length rules to untranslated bullets in English mode', () => {
    const doc = cloneDoc(DEFAULT_RESUME_DOCUMENT);
    const [experience] = doc.experience;
    const englishBullet = 'Implemented OpenTelemetry instrumentation across the payments platform, cutting request latency by 47%.';
    const fallbackBullet = '重构订单查询链路并补齐超时降级策略，降低跨服务调用失败率。';
    const longZhBullet = fallbackBullet.repeat(4);
    doc.locale = 'en-US';
    doc.targetRole = 'Platform Engineer';
    doc.targetJd = 'Requirements:\n- OpenTelemetry';
    doc.basics.headline = '求职简历';
    doc.basics.summary = '参与监控工作。';
    doc.experience = [{ ...experience, techStack: [], bullets: [
      { id: 'translated', text: '负责监控工作。' },
      { id: 'fallback', text: fallbackBullet },
      { id: 'long-zh', text: longZhBullet },
    ] }];
    doc.projects = [];
    doc.enTranslation = {
      basics: { headline: 'Platform Engineer', summary: 'Platform engineer who helped improve reliability across 16 services.' },
      experience: {
        [experience.id]: {
          company: 'Northstar Labs', role: 'Platform Engineer',
          bullets: { translated: englishBullet, fallback: '   ' },
        },
      },
    };

    const audit = auditResumeDocument(doc);
    expect(audit.bulletDiagnostics).toMatchObject([
      { bulletId: 'translated', text: englishBullet, startsWithWeakVerb: false, hasMetric: true, parentTitle: 'Northstar Labs · Platform Engineer' },
      { bulletId: 'fallback', text: fallbackBullet, lengthStatus: 'optimal' },
      { bulletId: 'long-zh', text: longZhBullet },
    ]);
    expect(audit.jdMatch.evidenceDetails).toContainEqual(expect.objectContaining({
      keyword: expect.stringMatching(/^opentelemetry$/i), evidenceLevel: 'experience-proven',
    }));

    const report = evaluateRecruiterSkimReadability(doc, audit, { activeTemplateId: 'ats-standard', locale: 'en-US' });
    expect(report.checks.find(({ id }) => id === 'headline-snap')?.status).toBe('pass');
    expect(report.topFoldMetricTokens).toContain('47%');
    expect(report.topFoldMatchedMustKeywords.map((keyword) => keyword.toLowerCase())).toContain('opentelemetry');
    expect(report.leftEdgeLeadStream).toMatchObject([
      { bulletId: 'translated', leadText: 'Implemented OpenTelemetry', isStrongLead: true, parentTitle: 'Northstar Labs · Platform Engineer' },
      { bulletId: 'fallback', leadText: fallbackBullet.slice(0, 5), isStrongLead: true },
      { bulletId: 'long-zh', leadText: longZhBullet.slice(0, 5) },
    ]);
    expect(report.wallOfTextBulletIds).toEqual(['long-zh']);
  });

  it('applies stricter Chinese visual-wall threshold (>68 chars) for multi-column templates vs single-column (>98 chars)', () => {
    const doc = cloneDoc(DEFAULT_RESUME_DOCUMENT);
    // 78 Chinese chars: under single-column 98 limit, over dual-column 68 limit
    const mediumLongZhBullet =
      '主导企业级可视化报表与多维数据工作台重构，结合增量渲染缓存与异步分片调度机制，将万行级报表首屏加载耗时从三秒多大幅压降至一秒以内并保障日常运营稳定运行。';
    expect(mediumLongZhBullet.length).toBeGreaterThan(68);
    expect(mediumLongZhBullet.length).toBeLessThan(98);

    doc.experience[0].bullets = [{ id: 'b-zh-78', text: mediumLongZhBullet }];
    doc.experience[1].bullets = [{ id: 'b-zh-ok', text: '重构首屏加载链路，使 LCP 由 3.4s 降至 1.2s。' }];
    doc.projects = [];

    const audit = auditResumeDocument(doc);
    const singleColReport = evaluateRecruiterSkimReadability(doc, audit, {
      activeTemplateId: 'ats-standard',
      locale: 'zh-CN',
    });
    const dualColReport = evaluateRecruiterSkimReadability(doc, audit, {
      activeTemplateId: 'deedy-modern-pro',
      locale: 'zh-CN',
    });

    expect(singleColReport.isMultiColumn).toBe(false);
    expect(singleColReport.wallOfTextBulletIds).not.toContain('b-zh-78');
    expect(dualColReport.isMultiColumn).toBe(true);
    expect(dualColReport.wallOfTextBulletIds).toContain('b-zh-78');
  });

  it('produces strong-hook decision for a well-quantified, strong-verb, JD-aligned resume', () => {
    const doc = cloneDoc(DEFAULT_RESUME_DOCUMENT);
    // Make first bullet strong & quantified
    doc.experience[0].bullets[0] = {
      id: 'exp-1-b1',
      text: '主导 AI 智能文档工作台 React 19 与 TypeScript 架构升级，LCP 由 3.2s 降至 1.1s，覆盖 18 万日活用户。',
    };
    doc.experience[0].bullets[2] = {
      id: 'exp-1-b3',
      text: '搭建 Vitest 与 Playwright 自动化测试及 CI/CD 质量门禁，线上故障率下降 78%。',
    };
    doc.projects[0].bullets[1] = {
      id: 'proj-1-b2',
      text: '构建完整 Zod 契约校验基准测试，覆盖 95% 核心协议分支并获 1.2k+ Stars。',
    };

    const audit = auditResumeDocument(doc);
    const report = evaluateRecruiterSkimReadability(doc, audit, { locale: 'zh-CN' });

    expect(report.estimatedDecision).toBe('strong-hook');
    expect(report.skimScore).toBeGreaterThanOrEqual(85);
    expect(report.topFoldMetricTokens.length).toBeGreaterThanOrEqual(3);
    expect(report.topFoldMatchedMustKeywords.length).toBeGreaterThanOrEqual(3);
    expect(report.leftEdgeLeadStream.every((item) => item.isStrongLead)).toBe(true);
  });
});

describe('W2-C: RecruiterSkimInspector UI & Studio Integration', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.location.hash = '#/studio';
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    window.location.hash = '';
  });

  it('renders RecruiterSkimInspector with interactive reorder, locate-fix, align-headline, and hide-avatar callbacks', async () => {
    const user = userEvent.setup();
    const doc = cloneDoc(DEFAULT_RESUME_DOCUMENT);
    doc.locale = 'en-US';
    doc.enTranslation = undefined;
    doc.basics.hasAvatar = true;
    doc.layout.showAvatar = true;
    doc.basics.headline = '';
    doc.targetRole = 'Staff Frontend Engineer';
    doc.projects = [
      {
        id: 'proj-generic',
        name: 'Legacy Brochure Site',
        role: 'Developer',
        projectType: 'work',
        link: '',
        startDate: '2021.01',
        endDate: '2021.06',
        summary: 'Static HTML brochure updates.',
        techStack: ['HTML'],
        bullets: [{ id: 'pg-1', text: 'Updated static banners.' }],
      },
      {
        id: 'proj-match',
        name: 'TypeScript React 19 Workbench',
        role: 'Lead',
        projectType: 'work',
        link: '',
        startDate: '2024.01',
        endDate: '2026.05',
        summary: 'TypeScript + React 19 + Zod streaming platform.',
        techStack: ['TypeScript', 'React 19', 'Zod'],
        bullets: [{ id: 'pm-1', text: 'Engineered React 19 streaming parser, lifting success rate to 99.6%.' }],
      },
    ];

    const audit = auditResumeDocument(doc);
    const onLocateIssue = vi.fn();
    const onApplyRelevanceReorder = vi.fn();
    const onHideAvatar = vi.fn();
    const onAlignHeadline = vi.fn();

    render(
      React.createElement(
        I18nProvider,
        null,
        React.createElement(RecruiterSkimInspector, {
          document: doc,
          audit,
          onLocateIssue,
          onApplyRelevanceReorder,
          onHideAvatar,
          onAlignHeadline,
        })
      )
    );

    expect(screen.getByTestId('recruiter-skim-inspector')).toBeInTheDocument();
    expect(screen.getByTestId('golden-fold-divider')).toBeInTheDocument();
    expect(screen.getByTestId('tiered-must-have-card')).toBeInTheDocument();
    expect(screen.getByTestId('tiered-nice-to-have-card')).toBeInTheDocument();

    // 1. Align headline CTA
    await user.click(screen.getByRole('button', { name: '一键对齐头衔' }));
    expect(onAlignHeadline).toHaveBeenCalledWith('Staff Frontend Engineer');

    // 2. Hide foreign avatar CTA
    await user.click(screen.getByRole('button', { name: '一键隐藏头像（外企规范）' }));
    expect(onHideAvatar).toHaveBeenCalledTimes(1);

    // 3. Locate fix button navigates to editor ref
    const locateBtns = screen.getAllByRole('button', { name: '定位修复' });
    await user.click(locateBtns[0]);
    expect(onLocateIssue).toHaveBeenCalled();

    // 4. 1-click relevance reorder promotes matching project while keeping experience order intact
    await user.click(screen.getByRole('button', { name: '一键置顶高相关项目（可 Ctrl+Z 撤销）' }));
    expect(onApplyRelevanceReorder).toHaveBeenCalledTimes(1);
    const nextDoc = onApplyRelevanceReorder.mock.calls[0][0] as ResumeDocument;
    expect(nextDoc.projects[0].id).toBe('proj-match');
    expect(nextDoc.experience.map((e) => e.id)).toEqual(doc.experience.map((e) => e.id));
  });

  it('switches to HR 6-second skim mode in App Studio, applies relevance reorder, and undoes cleanly in 1 step', async () => {
    const user = userEvent.setup();
    const seeded = cloneDoc(DEFAULT_RESUME_DOCUMENT);
    seeded.projects = [
      {
        id: 'proj-low-studio',
        name: '早期静态活动页',
        role: '前端开发',
        projectType: 'work',
        link: '',
        startDate: '2021.02',
        endDate: '2021.05',
        summary: '常规活动专题页切图。',
        techStack: ['HTML'],
        bullets: [{ id: 'ps-low-1', text: '负责活动页面常规样式修改。' }],
      },
      ...seeded.projects,
    ];
    saveActiveResume(seeded);

    render(React.createElement(App));

    // Switch right preview to "HR 6秒视线"
    await user.click(screen.getByRole('radio', { name: 'HR 6秒视线' }));
    expect(await screen.findByTestId('recruiter-skim-inspector')).toBeInTheDocument();

    // Click 1-click reorder button
    const reorderBtn = screen.getByRole('button', { name: '一键置顶高相关项目（可 Ctrl+Z 撤销）' });
    await user.click(reorderBtn);

    // After reorder, the button disappears because order is now optimal
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: '一键置顶高相关项目（可 Ctrl+Z 撤销）' })
      ).not.toBeInTheDocument();
    });

    // Undo restores previous order so reorder recommendation reappears in 1 step
    await user.click(screen.getByRole('button', { name: /撤销/ }));
    expect(
      await screen.findByRole('button', { name: '一键置顶高相关项目（可 Ctrl+Z 撤销）' })
    ).toBeInTheDocument();

    // Verify TemplateGalleryPanel -> Bilingual jump seam wired in App.tsx
    await user.click(screen.getByRole('radio', { name: /模板与精排/ }));
    await user.click(await screen.findByRole('tab', { name: '版式、色板与字体微调' }));
    const jumpBilingualBtn = screen.queryByRole('button', { name: /前往双语|双语翻译|简历语言/ });
    if (jumpBilingualBtn) {
      await user.click(jumpBilingualBtn);
      expect(await screen.findByTestId('left-panel-bilingual')).toBeInTheDocument();
    }
  }, 15000);
});

describe('Wave 2A: Profile Buzzword Purification, Campus roleLevel Inference & Shared Column Ceiling', () => {
  it('purges corporate buzzwords (抓手/赋能/沉淀/闭环/撬动) from all promptGuidance & extraStrongVerbs and removes ownership-baiting diagnostic phrasing', () => {
    const bannedBuzzwords = /抓手|赋能|沉淀|闭环|撬动/;

    for (const stage of Object.values(CAREER_STAGE_PROFILES)) {
      expect(stage.promptGuidance, `stage=${stage.id}`).not.toMatch(bannedBuzzwords);
    }
    for (const role of Object.values(ROLE_CATEGORY_PROFILES)) {
      expect(role.promptGuidance, `role=${role.id}`).not.toMatch(bannedBuzzwords);
      for (const verb of role.extraStrongVerbs) {
        expect(verb, `role=${role.id} verb=${verb}`).not.toMatch(bannedBuzzwords);
      }
    }

    const doc = cloneDoc(DEFAULT_RESUME_DOCUMENT);
    doc.experience[0].bullets = [{ id: 'b-weak-verb', text: '参与后台订单服务日常联调与接口开发。' }];
    const audit = auditResumeDocument(doc);
    const diag = audit.bulletDiagnostics.find((d) => d.bulletId === 'b-weak-verb')!;
    expect(diag.startsWithWeakVerb).toBe(true);
    const joinedIssues = diag.issues.join(' ');
    expect(joinedIssues).not.toContain('削弱个人主导权');
    expect(joinedIssues).toContain('具体专业执行动词');
    expect(joinedIssues).toContain('严禁升级为「主导/统筹」');
  });

  it('infers roleLevel accurately across intern, campus-grad, junior, mid, senior, staff-lead, and director-exec', () => {
    const intern = inferTargetProfileFromContent({
      targetRole: '前端开发实习生（暑期实习）',
      summary: '计算机大三在读，寻找暑期实习机会。',
      educationEndYear: 2028,
    });
    expect(intern.careerStage).toBe('campus-intern');
    expect(intern.roleLevel).toBe('intern');

    const campusGrad = inferTargetProfileFromContent({
      targetRole: '后端开发工程师（2026届秋招）',
      summary: '应届硕士毕业生，熟悉 Go 与分布式存储。',
      experienceDates: [{ startDate: '2025.06', endDate: '2025.09', role: '后端实习生', employmentType: 'internship' }],
      educationEndYear: 2026,
    });
    expect(campusGrad.careerStage).toBe('campus-grad');
    expect(campusGrad.roleLevel).toBe('junior');

    const juniorSocial = inferTargetProfileFromContent({
      headline: '初级前端开发工程师',
      yearsOfExperience: '1 年',
    });
    expect(juniorSocial.roleLevel).toBe('junior');

    const midEngineer = inferTargetProfileFromContent({
      headline: '后端研发工程师',
      yearsOfExperience: '3 年经验',
      experienceDates: [{ startDate: '2023.07', endDate: '至今', role: '后端工程师' }],
    });
    expect(midEngineer.roleLevel).toBe('mid');

    const seniorEngineer = inferTargetProfileFromContent({
      headline: '高级前端工程师',
      yearsOfExperience: '6 年',
    });
    expect(seniorEngineer.roleLevel).toBe('senior');

    const staffArchitect = inferTargetProfileFromContent({
      headline: '云原生基础架构师 / Tech Lead',
      yearsOfExperience: '8 年',
    });
    expect(staffArchitect.roleLevel).toBe('staff-lead');

    const execDirector = inferTargetProfileFromContent({
      headline: '研发总监 / VP of Engineering',
      summary: '负责 60 人产研团队管理与业务线 P&L。',
    });
    expect(execDirector.careerStage).toBe('management-upgrade');
    expect(execDirector.roleLevel).toBe('director-exec');
  });

  it.each([{ role: '前端工程师', employmentType: 'part-time' }, { role: '兼职前端工程师' }])(
    'does not count five years of part-time work as full-time for a 2026 graduate (%j)', (job) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-06-15T00:00:00Z'));
      try {
        const experienceDates = [{ ...job, startDate: '2021.06', endDate: '2026.06' }];
        expect(inferTargetProfileFromContent({ experienceDates, yearsOfExperience: '5年', educationEndYear: 2026 }))
          .toMatchObject({ careerStage: 'campus-grad', roleLevel: 'junior' });
        expect(inferTargetProfileFromContent({ experienceDates, yearsOfExperience: '5年', educationEndYear: 2027 }))
          .toMatchObject({ careerStage: 'campus-intern', roleLevel: 'intern' });
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('shares getTemplateColumnLengthPolicy across recruiterSkimEngine and Prompt #2 ceiling injection (dual 64/32 vs single 84/35, summary 120/65)', () => {
    const singlePolicy = getTemplateColumnLengthPolicy('ats-standard');
    expect(singlePolicy).toMatchObject({
      isMultiColumn: false,
      bulletMaxZhChars: 84,
      bulletMaxEnWords: 35,
      summaryMaxZhChars: 120,
      summaryMaxEnWords: 65,
    });

    const dualPolicy = getTemplateColumnLengthPolicy('deedy-modern-pro');
    expect(dualPolicy).toMatchObject({
      isMultiColumn: true,
      bulletMaxZhChars: 64,
      bulletMaxEnWords: 32,
      summaryMaxZhChars: 120,
      summaryMaxEnWords: 65,
    });

    const zhDualPrompts = buildSingleBulletPrompts({
      bulletText: '负责前端图表渲染模块优化。',
      contextTitle: '示例公司 · 前端开发',
      techStack: ['TypeScript', 'ECharts 5'],
      targetRole: '前端工程师',
      targetJd: '',
      framework: 'XYZ',
      locale: 'zh-CN',
      templateId: 'sidebar-ink-pro',
    });
    expect(zhDualPrompts.systemPrompt).toContain('双栏中文 ≤ 64 字');
    expect(zhDualPrompts.systemPrompt).toContain('不设下限');

    const enDualPrompts = buildSingleBulletPrompts({
      bulletText: 'Worked on chart rendering performance.',
      contextTitle: 'Acme · Frontend Engineer',
      techStack: ['TypeScript'],
      targetRole: 'Frontend Engineer',
      targetJd: '',
      framework: 'XYZ',
      locale: 'en-US',
      templateId: 'deedy-modern-pro',
    });
    expect(enDualPrompts.systemPrompt).toContain('≤ 32 words');

    const zhSinglePrompts = buildSingleBulletPrompts({
      bulletText: '负责前端图表渲染模块优化。',
      contextTitle: '示例公司 · 前端开发',
      techStack: ['TypeScript'],
      targetRole: '前端工程师',
      targetJd: '',
      framework: 'XYZ',
      locale: 'zh-CN',
      templateId: 'ats-standard',
    });
    expect(zhSinglePrompts.systemPrompt).toContain('单栏中文 ≤ 84 字');
  });
});
