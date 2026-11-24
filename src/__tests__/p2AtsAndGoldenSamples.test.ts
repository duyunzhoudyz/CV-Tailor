import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SAMPLE_PRESETS } from '@/core/sampleResumes';
import {
  getResumeContentFingerprint,
  normalizeResumeDocument,
  type ResumeDocument,
} from '@/core/resumeSchema';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';
import {
  AtsXrayInspector,
  evaluateAtsStructuralReadability,
} from '@/templates/AtsXrayInspector';
import { RESUME_TEMPLATES } from '@/templates/templateCatalog';
import {
  QuickApplyCopyModal,
  buildFullPlainTextResume,
  buildSkillsPlainText,
} from '@/components/QuickApplyCopyModal';
import { toast } from '@/components/base/toast/toast';

/**
 * Self-constructed 3-page high-density executive/management resume for regression gating
 * (verifies overflow-risk detection, management scope & high-density audit stability).
 */
function createHighDensityManagementGoldenResume(): ResumeDocument {
  const makeBullets = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, idx) => ({
      id: `${prefix}-b${idx + 1}`,
      text: `主导跨区域 ${idx + 1} 号核心业务线战略落地与组织升级，统筹 120 人产研及商业化团队重构供给与履约体系，推动季度 ARR 同比增长 ${18 + idx * 3}%，人效提升 ${14 + idx * 2}%，核心系统 SLA 稳定保持 99.98%。`,
      methodologyTag: 'XYZ' as const,
    }));

  return normalizeResumeDocument({
    schemaVersion: '1.1',
    id: 'golden-exec-3page-mgmt',
    title: '技术与商业化 VP 黄金回归简历（3 页高密度管理样本）',
    locale: 'zh-CN',
    targetRole: '技术副总裁 / 企业级 SaaS 研发与商业化负责人',
    targetJd: `岗位职责：
1. 全面负责 200+ 人产研与交付组织管理、年度技术战略规划及业务 P&L 经营结果；
2. 主导多云高可用架构治理、AI Agent 企业级产品化与大客户交付标准化；
3. 建立核心技术梯队与跨部门 OKR 协同机制，推动 ARR 规模化增长。
任职要求：
- 10 年以上研发与大型团队管理经验，具备 ToB SaaS、云原生、高并发治理与商业化落地履历；
- 熟悉 AI 工程化与全球化合规治理优先。`,
    targetProfile: {
      careerStage: 'management-upgrade',
      roleCategory: 'management',
      roleSubcategory: 'vp-engineering',
      roleLevel: 'director-exec',
      targetIndustry: '企业级 SaaS / 云原生 AI',
      availabilityStatus: '在职看机会 · 需保密沟通',
      strategyFocus: ['leadership-scope', 'quantify-impact', 'architecture-depth'],
      preferredMethodology: 'CAR',
      preferredPageLimit: '2-page',
    },
    customSections: [
      {
        id: 'exec-cs-1',
        title: '行业演讲与标准贡献',
        items: [
          'QCon 全球软件开发大会主论坛演讲嘉宾：《百人产研组织的 AI 研发效能跃迁实践》',
          '中国信通院企业级云原生架构成熟度标准核心编委成员',
          '出版技术管理专栏 24 篇，累计阅读量超过 65 万次',
        ],
      },
    ],
    unmappedNotes: '',
    updatedAt: '2026-11-23T09:00:00.000Z',
    basics: {
      fullName: '沈砚青',
      headline: '技术副总裁 · 220 人产研组织与企业级 SaaS 商业化负责人',
      email: 'yanqing.shen@exec-example.cn',
      phone: '139-0000-9911',
      location: '上海 · 浦东新区',
      website: 'https://shenyanqing.example.cn',
      github: 'github.com/shenyanqing-arch',
      yearsOfExperience: '12 年经验（7 年百人级管理）',
      summary:
        '12 年大型分布式系统与企业级 SaaS 产研管理经验，现统筹 220 人研发、产品与解决方案团队，全面承担 1.8 亿元年度产品线 P&L 经营目标。曾带领 4 条核心业务线完成云原生与 AI Agent 平台升级，实现净收入留存率（NDR）124%、大客户交付周期压缩 45%，连续 3 年零重大 P0 事故。',
      hasAvatar: false,
    },
    experience: [
      {
        id: 'exec-exp-1',
        company: '擎云智联科技有限公司',
        role: '技术副总裁（VP of Engineering）',
        department: '企业云与 AI 产研中心',
        location: '上海',
        employmentType: 'full-time',
        startDate: '2023.01',
        endDate: '至今',
        techStack: ['云原生', 'Kubernetes', 'AI Agent', 'ToB SaaS', '多租户架构', 'OKR 治理'],
        bullets: makeBullets('exec-exp-1', 6),
      },
      {
        id: 'exec-exp-2',
        company: '恒策企业服务集团',
        role: '高级研发总监',
        department: '核心平台与数据中台部',
        location: '上海',
        employmentType: 'full-time',
        startDate: '2019.06',
        endDate: '2022.12',
        techStack: ['分布式存储', '高可用治理', '微服务', 'FinOps', '研发效能'],
        bullets: makeBullets('exec-exp-2', 6),
      },
      {
        id: 'exec-exp-3',
        company: '星图金融科技股份有限公司',
        role: '首席架构师 / 研发经理',
        department: '支付清算与风控平台',
        location: '杭州',
        employmentType: 'full-time',
        startDate: '2015.07',
        endDate: '2019.05',
        techStack: ['高并发', '容灾多活', 'Java', 'Go', '分布式事务'],
        bullets: makeBullets('exec-exp-3', 5),
      },
    ],
    projects: [
      {
        id: 'exec-proj-1',
        name: '企业级多云 AI Agent 协同底座（三地五中心）',
        role: '总架构与项目赞助人',
        projectType: 'work',
        link: '',
        startDate: '2024.01',
        endDate: '2026.10',
        summary: '支撑 400+ 中大型政企客户私有化与公有云混合部署的企业级智能工作流平台。',
        techStack: ['AI Agent', '云原生', 'Kubernetes', '多云容灾', '高并发'],
        bullets: makeBullets('exec-proj-1', 4),
      },
      {
        id: 'exec-proj-2',
        name: '百人研发效能与 FinOps 成本治理专项',
        role: '专项负责人',
        projectType: 'work',
        link: '',
        startDate: '2021.03',
        endDate: '2022.11',
        summary: '通过研发度量闭环与算力弹性调度，系统性降低云资源浪费并缩短交付周期。',
        techStack: ['FinOps', 'CI/CD', '可观测性', '效能度量'],
        bullets: makeBullets('exec-proj-2', 4),
      },
    ],
    skills: [
      {
        id: 'exec-sk-1',
        category: '组织管理与商业经营',
        items: ['200+ 人产研梯队建设', 'P&L 损益经营', '战略拆解与 OKR 治理', '大客户交付标准化'],
      },
      {
        id: 'exec-sk-2',
        category: '系统架构与云原生',
        items: ['高并发与多活容灾', 'ToB SaaS 多租户架构', 'Kubernetes 云原生治理', 'FinOps 成本优化'],
      },
      {
        id: 'exec-sk-3',
        category: 'AI 工程与合规治理',
        items: ['企业级 AI Agent 平台', '模型评测与幻觉治理', 'ISO27001 / 等保三级合规', '全球化数据合规'],
      },
    ],
    education: [
      {
        id: 'exec-edu-1',
        school: '复旦大学',
        degree: '硕士研究生 · 工程硕士',
        major: '软件工程与系统架构',
        location: '上海',
        startDate: '2012.09',
        endDate: '2015.06',
        gpa: '3.84 / 4.0',
        honors: '优秀硕士学位论文',
      },
      {
        id: 'exec-edu-2',
        school: '浙江大学',
        degree: '本科 · 工学学士',
        major: '计算机科学与技术',
        location: '杭州',
        startDate: '2008.09',
        endDate: '2012.06',
        gpa: '3.79 / 4.0',
        honors: '一等奖学金、优秀毕业生',
      },
    ],
    certifications: [
      'PMP 项目管理专业人士认证',
      'AWS Certified Solutions Architect – Professional',
      'TOGAF 9 企业架构师认证',
    ],
    layout: {
      templateId: 'executive-slate-pro',
      density: 'standard',
      accentColor: '#1E293B',
      fontScale: 'md',
      sectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
      showMethodologyBadgesInPreview: false,
      headingFont: 'auto',
      bodyFont: 'auto',
      compactLevel: 0,
      showAvatar: false,
      avatarShape: 'rounded',
    },
  });
}

describe('P2-3 Golden Resume Regression Gate (5 Sanitized Samples)', () => {
  const highDensityExecDoc = createHighDensityManagementGoldenResume();

  const goldenSpecs: Array<{
    name: string;
    doc: ResumeDocument;
    expectedScoreRange: [number, number];
    expectedGrades: Array<'S' | 'A' | 'B' | 'C'>;
    expectedPageFit: 'underfilled' | 'ideal-one-page' | 'overflow-risk';
    requiredChecklistIds: string[];
    forbiddenChecklistIds: string[];
  }> = [
    {
      name: '1. 社招前端研发（含 3 条待优化弱表达）',
      doc: SAMPLE_PRESETS.find((p) => p.id === 'swe-diagnostic')!.document,
      expectedScoreRange: [65, 86],
      expectedGrades: ['A', 'B'],
      expectedPageFit: 'ideal-one-page',
      requiredChecklistIds: ['weak-verbs', 'quant-low'],
      forbiddenChecklistIds: ['ats-contact', 'ats-exp-empty'],
    },
    {
      name: '2. 校招应届硕博（后端/分布式系统）',
      doc: SAMPLE_PRESETS.find((p) => p.id === 'campus-grad')!.document,
      expectedScoreRange: [82, 100],
      expectedGrades: ['S', 'A'],
      expectedPageFit: 'ideal-one-page',
      requiredChecklistIds: [],
      forbiddenChecklistIds: ['weak-verbs', 'campus-edu-missing', 'order-campus-edu'],
    },
    {
      name: '3. 商业化 SaaS 产品经理（在职增长导向）',
      doc: SAMPLE_PRESETS.find((p) => p.id === 'product-growth')!.document,
      expectedScoreRange: [78, 100],
      expectedGrades: ['S', 'A'],
      expectedPageFit: 'ideal-one-page',
      requiredChecklistIds: [],
      forbiddenChecklistIds: ['weak-verbs', 'ats-contact'],
    },
    {
      name: '4. 离职空窗期复出（AI 算法/全栈）',
      doc: SAMPLE_PRESETS.find((p) => p.id === 'career-gap-return')!.document,
      expectedScoreRange: [72, 94],
      expectedGrades: ['S', 'A', 'B'],
      expectedPageFit: 'ideal-one-page',
      requiredChecklistIds: ['weak-verbs'],
      forbiddenChecklistIds: ['gap-no-recent-output', 'unemployed-availability-tip'],
    },
    {
      name: '5. 自构造 3 页高密度管理简历（VP 级溢出门禁）',
      doc: highDensityExecDoc,
      expectedScoreRange: [84, 98],
      expectedGrades: ['S', 'A'],
      expectedPageFit: 'overflow-risk',
      requiredChecklistIds: ['layout-overflow'],
      forbiddenChecklistIds: ['weak-verbs', 'mgmt-scope-missing', 'ats-contact'],
    },
  ];

  it.each(goldenSpecs)(
    'locks deterministic 6-dimension scores, grade, fingerprint idempotence, and key issue detection for $name',
    ({
      doc,
      expectedScoreRange,
      expectedGrades,
      expectedPageFit,
      requiredChecklistIds,
      forbiddenChecklistIds,
    }) => {
      const reportA = auditResumeDocument(doc);
      const reportB = auditResumeDocument(normalizeResumeDocument(doc));

      // Deterministic idempotence: exact score, grade, dimension breakdown & fingerprint match
      expect(reportA.overallScore).toBe(reportB.overallScore);
      expect(reportA.grade).toBe(reportB.grade);
      expect(reportA.dimensions).toEqual(reportB.dimensions);
      expect(getResumeContentFingerprint(doc)).toBe(
        getResumeContentFingerprint(normalizeResumeDocument(doc))
      );

      // 6 dimensions always present with weights summing to ~1.0 and each score in [0, 100]
      expect(reportA.dimensions).toHaveLength(6);
      const weightSum = reportA.dimensions.reduce((sum, dim) => sum + dim.weight, 0);
      expect(weightSum).toBeCloseTo(1, 2);
      for (const dim of reportA.dimensions) {
        expect(dim.score).toBeGreaterThanOrEqual(0);
        expect(dim.score).toBeLessThanOrEqual(100);
      }

      // Score & grade & page-fit regression gate
      expect(reportA.overallScore).toBeGreaterThanOrEqual(expectedScoreRange[0]);
      expect(reportA.overallScore).toBeLessThanOrEqual(expectedScoreRange[1]);
      expect(expectedGrades).toContain(reportA.grade);
      expect(reportA.pageFitStatus).toBe(expectedPageFit);

      const issueIds = new Set(reportA.actionableChecklist.map((item) => item.id));
      for (const expectedId of requiredChecklistIds) {
        expect(issueIds.has(expectedId)).toBe(true);
      }
      for (const forbiddenId of forbiddenChecklistIds) {
        expect(issueIds.has(forbiddenId)).toBe(false);
      }
    }
  );
});

describe('evaluateAtsStructuralReadability', () => {
  const baseDoc = SAMPLE_PRESETS[0].document;

  it('reports zero multi-column warning and high readability score for single-column ats-standard', () => {
    const doc: ResumeDocument = {
      ...baseDoc,
      layout: { ...baseDoc.layout, templateId: 'ats-standard' },
    };
    const audit = auditResumeDocument(doc);
    const result = evaluateAtsStructuralReadability(doc, audit);

    expect(result.isMultiColumn).toBe(false);
    expect(result.score).toBe(100);
    const layoutCheck = result.checks.find((c) => c.id === 'layout-columns');
    expect(layoutCheck?.status).toBe('pass');
    expect(layoutCheck?.badge).toBe('零串栏');
    expect(result.checks.every((c) => c.status === 'pass')).toBe(true);
  });

  it.each(['sidebar-ink-pro', 'deedy-modern-pro'])(
    'triggers multi-column layout warning for %s',
    (templateId) => {
      const doc: ResumeDocument = {
        ...baseDoc,
        layout: { ...baseDoc.layout, templateId },
      };
      const audit = auditResumeDocument(doc);
      const result = evaluateAtsStructuralReadability(doc, audit);

      expect(result.isMultiColumn).toBe(true);
      expect(result.score).toBeLessThan(100);
      const layoutCheck = result.checks.find((c) => c.id === 'layout-columns');
      expect(layoutCheck?.status).toBe('warn');
      expect(layoutCheck?.badge).toBe('双栏风险');
    }
  );

  it('evaluates all 21 RESUME_TEMPLATES: 4 multi-column templates warn and 17 single-column templates pass', () => {
    const expectedMultiColumnIds = new Set([
      'sidebar-ink-pro',
      'product-growth-pro',
      'geek-pm-classic',
      'deedy-modern-pro',
    ]);
    expect(RESUME_TEMPLATES).toHaveLength(21);

    let multiColumnCount = 0;
    let singleColumnCount = 0;

    for (const tpl of RESUME_TEMPLATES) {
      const doc: ResumeDocument = {
        ...baseDoc,
        layout: { ...baseDoc.layout, templateId: tpl.id },
      };
      const result = evaluateAtsStructuralReadability(doc, auditResumeDocument(doc));
      const layoutCheck = result.checks.find((c) => c.id === 'layout-columns');

      if (expectedMultiColumnIds.has(tpl.id)) {
        multiColumnCount += 1;
        expect(result.isMultiColumn, `${tpl.id} should be flagged as multi-column`).toBe(true);
        expect(layoutCheck?.status, `${tpl.id} layout check should warn`).toBe('warn');
        expect(layoutCheck?.badge, `${tpl.id} badge should be 双栏风险`).toBe('双栏风险');
        expect(result.score).toBeLessThan(100);
      } else {
        singleColumnCount += 1;
        expect(result.isMultiColumn, `${tpl.id} should be single-column`).toBe(false);
        expect(layoutCheck?.status, `${tpl.id} layout check should pass`).toBe('pass');
        expect(layoutCheck?.badge, `${tpl.id} badge should be 零串栏`).toBe('零串栏');
        expect(result.score).toBe(100);
      }
    }

    expect(multiColumnCount).toBe(4);
    expect(singleColumnCount).toBe(17);
  });

  it('triggers contact-completeness fail when email or phone is missing', () => {
    const missingEmailDoc: ResumeDocument = {
      ...baseDoc,
      basics: { ...baseDoc.basics, email: '' },
    };
    const resNoEmail = evaluateAtsStructuralReadability(
      missingEmailDoc,
      auditResumeDocument(missingEmailDoc)
    );
    const emailCheck = resNoEmail.checks.find((c) => c.id === 'contact-completeness');
    expect(emailCheck?.status).toBe('fail');
    expect(resNoEmail.score).toBeLessThanOrEqual(76);

    const missingPhoneDoc: ResumeDocument = {
      ...baseDoc,
      basics: { ...baseDoc.basics, phone: '' },
    };
    const resNoPhone = evaluateAtsStructuralReadability(
      missingPhoneDoc,
      auditResumeDocument(missingPhoneDoc)
    );
    const phoneCheck = resNoPhone.checks.find((c) => c.id === 'contact-completeness');
    expect(phoneCheck?.status).toBe('fail');
    expect(resNoPhone.score).toBeLessThanOrEqual(76);
  });

  it('flags hidden zero-width characters in text-purity check', () => {
    const dirtyDoc: ResumeDocument = {
      ...baseDoc,
      basics: {
        ...baseDoc.basics,
        summary: `${baseDoc.basics.summary}\u200B隐藏关键词`,
      },
    };
    const result = evaluateAtsStructuralReadability(dirtyDoc, auditResumeDocument(dirtyDoc));
    const purityCheck = result.checks.find((c) => c.id === 'text-purity');
    expect(purityCheck?.status).toBe('fail');
    expect(purityCheck?.badge).toBe('含异常字符');
  });
});

describe('AtsXrayInspector UI & Skills Dual-View Toggle', () => {
  it('renders structural checklist, quick actions, and toggles between plain-text and pill-tag skill views', async () => {
    const user = userEvent.setup();
    const doc = SAMPLE_PRESETS[0].document;
    const audit = auditResumeDocument(doc);
    const onOpenImportModal = vi.fn();
    const onOpenQuickApplyCopy = vi.fn();

    render(
      React.createElement(AtsXrayInspector, {
        document: doc,
        audit,
        onOpenImportModal,
        onOpenQuickApplyCopy,
      })
    );

    // Core headings & structural checklist preserved and upgraded
    expect(screen.getByText('ATS 机器解析透视图')).toBeInTheDocument();
    expect(screen.getByText('ATS 结构解析自检清单')).toBeInTheDocument();
    expect(screen.getAllByText('零串栏').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/结构可读性 100\/100/)).toBeInTheDocument();

    // Header shortcut buttons trigger callbacks
    await user.click(screen.getByRole('button', { name: '导入外部 PDF/DOCX 验 ATS' }));
    expect(onOpenImportModal).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: '网申字段一键复制' }));
    expect(onOpenQuickApplyCopy).toHaveBeenCalledTimes(1);

    // Default skills comparison view shows ATS plain-text Category: Skill A, Skill B
    const plainView = screen.getByTestId('ats-skills-plain-view');
    expect(plainView).toHaveTextContent('核心技术栈: TypeScript, React 19');
    expect(screen.queryByTestId('ats-skills-pills-view')).not.toBeInTheDocument();

    // Switch to pill-tag view
    await user.click(screen.getByRole('radio', { name: '胶囊标签' }));
    const pillsView = await screen.findByTestId('ats-skills-pills-view');
    expect(pillsView).toHaveTextContent('视觉胶囊标签视图');
    expect(pillsView).toHaveTextContent('TypeScript');
    expect(screen.queryByTestId('ats-skills-plain-view')).not.toBeInTheDocument();

    // Switch back to plain-text view
    await user.click(screen.getByRole('radio', { name: '纯文本分组' }));
    expect(await screen.findByTestId('ats-skills-plain-view')).toBeInTheDocument();
  });
});

describe('QuickApplyCopyModal', () => {
  it('renders grouped form fields and copies single fields, experience duties, and full plain resume via navigator.clipboard.writeText', async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const doc = SAMPLE_PRESETS[0].document;
    const onClose = vi.fn();

    try {
      render(
        React.createElement(QuickApplyCopyModal, {
          isOpen: true,
          document: doc,
          onClose,
        })
      );

      expect(screen.getByText('网申字段一键复制')).toBeInTheDocument();

      // 1. Single field copy in 基本信息 tab (姓名)
      const copyNameBtn = screen.getByRole('button', { name: '复制姓名' });
      await user.click(copyNameBtn);
      await waitFor(() => {
        expect(writeTextMock).toHaveBeenCalledWith(doc.basics.fullName);
      });
      expect(screen.getByRole('button', { name: '已复制姓名' })).toHaveTextContent('已复制');

      // 2. Switch to 工作经历 tab and copy full responsibilities block
      await user.click(screen.getByRole('tab', { name: /工作经历/ }));
      const copyDutiesBtn = await screen.findByRole('button', {
        name: '复制工作经历1整段工作职责',
      });
      await user.click(copyDutiesBtn);
      const expectedDuties = doc.experience[0].bullets
        .map((b, idx) => `${idx + 1}. ${b.text.trim()}`)
        .join('\n');
      await waitFor(() => {
        expect(writeTextMock).toHaveBeenCalledWith(expectedDuties);
      });

      // 3. Switch to 教育与技能 tab and verify skills copy button exists
      await user.click(screen.getByRole('tab', { name: /教育与技能/ }));
      expect(await screen.findByRole('button', { name: '一键复制全部技能' })).toBeInTheDocument();

      // 4. Copy full plain-text resume from header action
      await user.click(screen.getByRole('button', { name: '一键复制整份纯文本简历' }));
      await waitFor(() => {
        expect(writeTextMock).toHaveBeenCalledWith(buildFullPlainTextResume(doc));
      });
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard,
      });
    }
  });

  it('renders and copies English translation fields (including Present & customSections) when locale is en-US, and resets scrollTop on tab switch', async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    const base = SAMPLE_PRESETS[0].document;
    const firstExp = base.experience[0];
    const firstProj = base.projects[0];
    const firstEdu = base.education[0];
    const firstSkill = base.skills[0];

    const englishDoc: ResumeDocument = normalizeResumeDocument({
      ...base,
      locale: 'en-US',
      experience: [
        {
          ...firstExp,
          department: '基础架构部',
          location: '北京',
          startDate: '2022.03',
          endDate: '至今',
        },
      ],
      projects: [
        {
          ...firstProj,
          startDate: '2024.01',
          endDate: '至今',
        },
      ],
      education: [
        {
          ...firstEdu,
          location: '上海',
          gpa: '3.9 / 4.0',
          honors: '国家奖学金',
        },
      ],
      skills: [firstSkill],
      certifications: ['系统架构设计师认证'],
      customSections: [
        {
          id: 'cs-talks',
          title: '开源与技术演讲',
          items: ['React Conf China 演讲嘉宾', '开源状态管理库核心维护者（4.2k Stars）'],
        },
      ],
      enTranslation: {
        basics: {
          fullName: 'Lin Che',
          headline: 'Staff Frontend Architect',
          location: 'Beijing, China',
          yearsOfExperience: '6 Years Experience',
          summary: 'Staff frontend engineer specializing in high-scale web architecture.',
        },
        experience: {
          [firstExp.id]: {
            company: 'Nebula Cloud Tech',
            role: 'Staff Frontend Engineer',
            department: 'Core Infrastructure Dept',
            location: 'Beijing',
            techStack: ['TypeScript', 'React 19', 'Rust'],
            bullets: Object.fromEntries(
              firstExp.bullets.map((b, i) => [b.id, `Architected core pipeline #${i + 1} cutting LCP by 42%.`])
            ),
          },
        },
        projects: {
          [firstProj.id]: {
            name: 'Enterprise Design System Platform',
            role: 'Tech Lead',
            summary: 'Unified 18 enterprise portals under a single zero-runtime token architecture.',
            techStack: ['React 19', 'Vite', 'Design Tokens'],
            bullets: Object.fromEntries(
              firstProj.bullets.map((b, i) => [b.id, `Delivered milestone #${i + 1} with 99.95% uptime.`])
            ),
          },
        },
        education: {
          [firstEdu.id]: {
            school: 'Shanghai Jiao Tong University',
            degree: 'B.Eng.',
            major: 'Computer Science',
            location: 'Shanghai',
            gpa: '3.9 / 4.0 (Top 5%)',
            honors: 'National Scholarship',
          },
        },
        skills: {
          [firstSkill.id]: {
            category: 'Core Frontend Stack',
            items: ['TypeScript', 'React 19', 'Web Performance'],
          },
        },
        certifications: ['Certified Systems Architect'],
        customSections: {
          'cs-talks': {
            title: 'Open Source & Talks',
            items: [
              'Keynote Speaker at React Conf China',
              'Core Maintainer of OSS State Toolkit (4.2k Stars)',
            ],
          },
        },
      },
    });

    try {
      const fullPlain = buildFullPlainTextResume(englishDoc);
      expect(fullPlain).toContain('Name: Lin Che');
      expect(fullPlain).toContain('Target Role: Staff Frontend Architect');
      expect(fullPlain).toContain('2022.03 - Present');
      expect(fullPlain).not.toContain('至今');
      expect(fullPlain).toContain('[Open Source & Talks]');
      expect(fullPlain).toContain('Keynote Speaker at React Conf China');
      expect(fullPlain).toContain('Certified Systems Architect');
      expect(buildSkillsPlainText(englishDoc)).toBe(
        'Core Frontend Stack: TypeScript, React 19, Web Performance'
      );

      const bilingualFull = buildFullPlainTextResume({ ...englishDoc, locale: 'bilingual' });
      expect(bilingualFull).toContain('至今 / Present');
      expect(bilingualFull).toContain('开源与技术演讲 / Open Source & Talks');

      render(
        React.createElement(QuickApplyCopyModal, {
          isOpen: true,
          document: englishDoc,
          onClose: vi.fn(),
        })
      );

      // Basics tab displays English fields and copies English values
      expect(screen.getByText('Lin Che')).toBeInTheDocument();
      expect(screen.getByText('Staff Frontend Architect')).toBeInTheDocument();
      expect(screen.getByText('Beijing, China')).toBeInTheDocument();
      expect(screen.getByText('6 Years Experience')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: '复制姓名' }));
      await waitFor(() => expect(writeTextMock).toHaveBeenCalledWith('Lin Che'));

      await user.click(screen.getByRole('button', { name: '复制求职意向' }));
      await waitFor(() => expect(writeTextMock).toHaveBeenCalledWith('Staff Frontend Architect'));

      // Simulate scroll before switching tab to confirm scrollTop resets to 0
      const dialog = screen.getByRole('dialog');
      const scroller = dialog.querySelector('.overflow-y-auto') as HTMLDivElement | null;
      expect(scroller).not.toBeNull();
      if (scroller) {
        scroller.scrollTop = 180;
      }

      // Experience tab shows Present + English department/location/bullets
      await user.click(screen.getByRole('tab', { name: /工作经历/ }));
      if (scroller) {
        expect(scroller.scrollTop).toBe(0);
      }
      expect((await screen.findAllByText('Nebula Cloud Tech')).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('Core Infrastructure Dept')).toBeInTheDocument();
      expect(screen.getAllByText('2022.03 - Present').length).toBeGreaterThanOrEqual(1);

      await user.click(screen.getByRole('button', { name: '复制工作经历1起止时间' }));
      await waitFor(() => expect(writeTextMock).toHaveBeenCalledWith('2022.03 - Present'));

      // Education & skills tab includes English customSections & certifications
      await user.click(screen.getByRole('tab', { name: /教育与技能/ }));
      expect(
        (await screen.findAllByText('Shanghai Jiao Tong University')).length
      ).toBeGreaterThanOrEqual(1);
      expect(screen.getByText('Certified Systems Architect')).toBeInTheDocument();
      expect(screen.getAllByText('Open Source & Talks').length).toBeGreaterThanOrEqual(1);

      await user.click(screen.getByRole('button', { name: '复制自定义分节Open Source & Talks' }));
      await waitFor(() =>
        expect(writeTextMock).toHaveBeenCalledWith(
          'Keynote Speaker at React Conf China\nCore Maintainer of OSS State Toolkit (4.2k Stars)'
        )
      );

      // Full plain text resume copy uses English translation with customSections
      await user.click(screen.getByRole('button', { name: '一键复制整份纯文本简历' }));
      await waitFor(() => expect(writeTextMock).toHaveBeenCalledWith(fullPlain));
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard,
      });
    }
  });

  it('triggers toast.error instead of swallowing failure when Clipboard API rejects and execCommand returns false', async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    const originalClipboard = navigator.clipboard;
    const originalExecCommand = document.execCommand;
    const execCommandMock = vi.fn().mockReturnValue(false);
    const toastErrorSpy = vi.spyOn(toast, 'error').mockImplementation(() => 'toast-err-1');

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });
    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: execCommandMock,
    });

    try {
      const doc = SAMPLE_PRESETS[0].document;
      render(
        React.createElement(QuickApplyCopyModal, {
          isOpen: true,
          document: doc,
          onClose: vi.fn(),
        })
      );

      await user.click(screen.getByRole('button', { name: '复制姓名' }));

      await waitFor(() => {
        expect(toastErrorSpy).toHaveBeenCalledWith(
          '复制失败，当前浏览器限制了剪贴板权限，请手动选中复制'
        );
      });
      expect(execCommandMock).toHaveBeenCalledWith('copy');
      // Button must NOT falsely flip to copied state
      expect(screen.queryByRole('button', { name: '已复制姓名' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: '复制姓名' })).toHaveTextContent('复制');
    } finally {
      toastErrorSpy.mockRestore();
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: originalClipboard,
      });
      Object.defineProperty(document, 'execCommand', {
        configurable: true,
        value: originalExecCommand,
      });
    }
  });
});
