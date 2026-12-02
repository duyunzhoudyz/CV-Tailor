import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HardGateReadinessCard } from '@/components/HardGateReadinessCard';
import { MethodologyClinicPanel } from '@/components/MethodologyClinicPanel';
import { QuickApplyCopyModal } from '@/components/QuickApplyCopyModal';
import { StandaloneAtsPage } from '@/pages/StandaloneAtsPage';
import { I18nProvider, UI_LOCALE_STORAGE_KEY } from '@/core/i18n';
import {
  ResumeDocumentSchema,
  type ExtensionBlock,
  type ResumeDocument,
} from '@/core/resumeSchema';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';

const HAN_REGEX = /\p{Script=Han}/u;

function expectZeroChinese(element: HTMLElement) {
  expect(element.textContent ?? '').not.toMatch(HAN_REGEX);
  for (const node of element.querySelectorAll('[aria-label], [title], [placeholder]')) {
    for (const attr of ['aria-label', 'title', 'placeholder'] as const) {
      expect(node.getAttribute(attr) ?? '').not.toMatch(HAN_REGEX);
    }
  }
}

function makeBaseDoc(
  overrides: Omit<Partial<ResumeDocument>, 'basics' | 'layout'> & {
    basics?: Partial<ResumeDocument['basics']>;
    layout?: Partial<ResumeDocument['layout']>;
  } = {},
): ResumeDocument {
  const base = ResumeDocumentSchema.parse({
    id: 'p1-w2c-doc',
    title: '测试简历',
    locale: 'zh-CN',
    targetRole: '消化内科主治医师',
    targetJd: '任职要求：硕士及以上学历，临床医学专业，须持有执业医师资格证，3年以上临床工作经历。',
    updatedAt: '2026-12-01T00:00:00.000Z',
    basics: {
      fullName: '林清和',
      headline: '消化内科主治医师',
      email: 'lin.qinghe@hospital.test',
      phone: '138-0000-1234',
      location: '南京',
      website: '',
      github: '',
      yearsOfExperience: '5 年临床经验',
      summary: '专注消化道早癌内镜筛查与规范化诊疗，累计完成胃肠镜诊疗 3200 例。',
      hasAvatar: false,
    },
    experience: [
      {
        id: 'exp-hosp-1',
        company: '江南省人民医院',
        role: '消化内科主治医师',
        department: '消化内科',
        location: '南京',
        employmentType: 'full-time',
        startDate: '2021.07',
        endDate: '2025.06',
        techStack: ['胃肠镜', 'ESD'],
        bullets: [
          {
            id: 'b-clinical-1',
            text: '年完成胃肠镜诊疗 3200 例，规范建立早癌随访档案。',
          },
        ],
      },
    ],
    projects: [],
    skills: [
      {
        id: 'sk-med-1',
        category: '临床技能',
        items: ['消化内镜', '临床质控'],
      },
    ],
    education: [
      {
        id: 'edu-med-1',
        school: '江南医科大学',
        degree: '硕士研究生',
        major: '临床医学',
        location: '南京',
        startDate: '2018.09',
        endDate: '2021.06',
        gpa: '',
        honors: '',
      },
    ],
    certifications: [],
    customSections: [],
    layout: {
      templateId: 'ats-standard',
      showAvatar: true,
    },
  });
  return {
    ...base,
    ...overrides,
    basics: { ...base.basics, ...overrides.basics },
    layout: { ...base.layout, ...overrides.layout },
  };
}

function makeBlock(
  kind: ExtensionBlock['kind'],
  fields: ExtensionBlock['entries'][number]['fields'],
  visibility: ExtensionBlock['visibility'] = 'shareable',
  id = `${kind}-block`,
): ExtensionBlock {
  return {
    id,
    kind,
    kindVersion: 1,
    title: kind,
    visibility,
    entries: [{ id: `${id}-entry`, fields }],
  };
}

describe('P1-Wave 2C: HardGateReadinessCard, ClinicPanel L1, StandaloneAtsPage & 4-Channel QuickApplyCopyModal', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  describe('1. HardGateReadinessCard three-state readiness & en-US purity', () => {
    it('renders blocked when a physician only holds a residency certificate without a medical practice license', () => {
      const onLocateSection = vi.fn();
      const doc = makeBaseDoc({
        extensionBlocks: [
          makeBlock('credentials', {
            name: '住院医师规范化培训合格证',
            category: '执业资格',
            status: 'active',
          }),
          makeBlock('publications', {
            title: '早期胃癌内镜下规范筛查队列研究',
            status: 'published',
          }),
        ],
      });

      render(
        <HardGateReadinessCard
          doc={doc}
          uiLocale="zh-CN"
          onLocateSection={onLocateSection}
          showAudienceBadge
        />,
      );

      const card = screen.getByTestId('hard-gate-readiness-card');
      expect(card).toHaveAttribute('data-status', 'blocked');
      expect(screen.getByTestId('hard-gate-status-badge')).toHaveTextContent(
        '暂不建议直接投递 · 存在硬门槛冲突',
      );
      expect(screen.getByTestId('hard-gate-track-badge')).toHaveTextContent('学术临床长 CV');
      expect(screen.getByTestId('hard-gate-domain-badge')).toHaveTextContent('医疗卫生');
      expect(screen.getByTestId('hard-gate-check-credential')).toHaveAttribute(
        'data-status',
        'blocked',
      );
      expect(screen.getByText(/规培合格证不能替代执业资格/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: '定位补全' }));
      expect(onLocateSection).toHaveBeenCalledWith('education');
    });

    it('renders ready when physician holds an active medical practice license and all hard gates pass', () => {
      const doc = makeBaseDoc({
        extensionBlocks: [
          makeBlock('credentials', {
            name: '执业医师资格证',
            category: '执业资格',
            status: 'active',
          }),
          makeBlock('publications', {
            title: '早期胃癌内镜下规范筛查队列研究',
            status: 'published',
          }),
        ],
      });

      render(<HardGateReadinessCard doc={doc} uiLocale="zh-CN" showAudienceBadge />);

      const card = screen.getByTestId('hard-gate-readiness-card');
      expect(card).toHaveAttribute('data-status', 'ready');
      expect(screen.getByTestId('hard-gate-status-badge')).toHaveTextContent(
        '可投递 · 硬门槛已过',
      );
      expect(screen.queryByRole('button', { name: '定位补全' })).not.toBeInTheDocument();
    });

    it('renders warning when credentials or education fields need verification and allows section locate', () => {
      const onLocateSection = vi.fn();
      const doc = makeBaseDoc({
        targetJd: '本科及以上学历，须持有执业医师资格证',
        education: [
          {
            id: 'edu-incomplete',
            school: '江南医科大学',
            degree: '本科',
            major: '',
            location: '',
            startDate: '2016.09',
            endDate: '',
            gpa: '',
            honors: '',
          },
        ],
        extensionBlocks: [
          makeBlock('credentials', {
            name: '执业医师资格证',
            status: 'claimed',
          }),
          makeBlock('publications', {
            title: '在审临床研究稿件',
            status: 'under-review',
          }),
        ],
      });

      render(
        <HardGateReadinessCard
          doc={doc}
          uiLocale="zh-CN"
          onLocateSection={onLocateSection}
        />,
      );

      expect(screen.getByTestId('hard-gate-readiness-card')).toHaveAttribute(
        'data-status',
        'warning',
      );
      expect(screen.getByTestId('hard-gate-status-badge')).toHaveTextContent(
        '需核验 · 存在待确认项',
      );
      const locateButtons = screen.getAllByRole('button', { name: '定位补全' });
      expect(locateButtons.length).toBeGreaterThanOrEqual(1);
      fireEvent.click(locateButtons[0]);
      expect(onLocateSection).toHaveBeenCalled();
    });

    it('renders EEO blocked for an overseas resume with avatar enabled, and leaks zero Chinese in en-US', () => {
      const overseasDoc = makeBaseDoc({
        locale: 'en-US',
        targetRole: 'Senior Software Engineer',
        targetJd: 'Required: Bachelor degree, 3+ years of full-time experience.',
        basics: {
          fullName: 'Alex Lin',
          headline: 'Senior Software Engineer',
          email: 'alex.lin@example.com',
          phone: '+1 555-0100',
          location: 'Seattle, WA',
          yearsOfExperience: '5 years',
          summary: 'Distributed systems engineer focused on reliable cloud platforms.',
          hasAvatar: true,
        },
        experience: [
          {
            id: 'exp-en-1',
            company: 'Cloud Systems Inc.',
            role: 'Senior Software Engineer',
            department: 'Platform',
            location: 'Seattle, WA',
            employmentType: 'full-time',
            startDate: '2021.01',
            endDate: '2025.06',
            techStack: ['TypeScript', 'Go'],
            bullets: [{ id: 'b-en-1', text: 'Cut p95 API latency by 42% across 12 services.' }],
          },
        ],
        education: [
          {
            id: 'edu-en-1',
            school: 'University of Washington',
            degree: 'Bachelor of Science',
            major: 'Computer Science',
            location: 'Seattle, WA',
            startDate: '2016.09',
            endDate: '2020.06',
            gpa: '',
            honors: '',
          },
        ],
        layout: {
          templateId: 'ats-standard',
          showAvatar: true,
        },
      });

      const { container } = render(
        <HardGateReadinessCard doc={overseasDoc} uiLocale="en-US" showAudienceBadge />,
      );

      expect(screen.getByTestId('hard-gate-readiness-card')).toHaveAttribute(
        'data-status',
        'blocked',
      );
      expect(screen.getByTestId('hard-gate-track-badge')).toHaveTextContent(
        'International English',
      );
      expect(screen.getByTestId('hard-gate-check-eeo')).toHaveAttribute('data-status', 'blocked');
      expectZeroChinese(container);
    });
  });

  describe('2. MethodologyClinicPanel first-screen ordering & L1 plain-language copy', () => {
    it('renders HardGateReadinessCard above the 0-100 score card, wires locate, surfaces L1 terms, and keeps en-US Han-free', async () => {
      const user = userEvent.setup();
      const onLocateIssue = vi.fn();
      const doc = makeBaseDoc({
        extensionBlocks: [
          makeBlock('credentials', {
            name: '住院医师规范化培训合格证',
            status: 'active',
          }),
        ],
      });
      const audit = auditResumeDocument(doc);

      const { unmount } = render(
        <I18nProvider>
          <MethodologyClinicPanel
            document={doc}
            audit={audit}
            canUseBatchRewrite={false}
            canExportAuditReport={false}
            isBatchRunning={false}
            onRunBatchRewrite={vi.fn()}
            onExportAuditReport={vi.fn()}
            onOpenUpgradeModal={vi.fn()}
            onLocateIssue={onLocateIssue}
            onInsertCoachedBullet={vi.fn()}
          />
        </I18nProvider>,
      );

      const hardGateCard = screen.getByTestId('hard-gate-readiness-card');
      const scoreCard = screen.getByTestId('clinic-overall-score-card');

      // HardGateReadinessCard MUST precede the 0-100 overall score card in DOM order
      expect(
        hardGateCard.compareDocumentPosition(scoreCard) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();

      // L1 plain-language helpers present alongside technical terms
      expect(screen.getByText(/机筛兼容（ATS）/)).toBeInTheDocument();
      expect(screen.getAllByText(/修改前后对照（Diff）/).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/真实性护栏（Risk Guard）/).length).toBeGreaterThanOrEqual(1);

      // Clicking HardGate locate triggers onLocateIssue
      const locateHardGateBtns = within(hardGateCard).getAllByRole('button', { name: '定位补全' });
      await user.click(locateHardGateBtns[0]);
      expect(onLocateIssue).toHaveBeenCalledWith({ section: 'education' });

      // Advisory tab shows L1 BYOK explanation
      await user.click(screen.getByRole('button', { name: /只读咨询/ }));
      expect(screen.getByText(/自有 AI 密钥（BYOK）/)).toBeInTheDocument();

      unmount();

      // Verify en-US zero Han characters on English doc
      localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');
      const enDoc = makeBaseDoc({
        locale: 'en-US',
        targetRole: 'Frontend Engineer',
        targetJd: 'Required: Bachelor degree, React, TypeScript.',
        basics: {
          fullName: 'Taylor Chen',
          headline: 'Frontend Engineer',
          email: 'taylor@example.com',
          phone: '+1 555-0199',
          location: 'Austin, TX',
          yearsOfExperience: '4 years',
          summary: 'Frontend engineer specializing in design systems and web performance.',
          hasAvatar: false,
        },
        experience: [
          {
            id: 'exp-en',
            company: 'Acme Cloud',
            role: 'Frontend Engineer',
            department: 'Web',
            location: 'Austin, TX',
            employmentType: 'full-time',
            startDate: '2022.01',
            endDate: '2025.06',
            techStack: ['React', 'TypeScript'],
            bullets: [{ id: 'b-1', text: 'Reduced bundle size by 34% across 4 web apps.' }],
          },
        ],
        skills: [{ id: 'sk-1', category: 'Frontend', items: ['React', 'TypeScript'] }],
        education: [
          {
            id: 'edu-1',
            school: 'UT Austin',
            degree: 'B.S.',
            major: 'Computer Science',
            location: 'Austin, TX',
            startDate: '2017.09',
            endDate: '2021.05',
            gpa: '',
            honors: '',
          },
        ],
      });
      const { container: enContainer } = render(
        <I18nProvider>
          <MethodologyClinicPanel
            document={enDoc}
            audit={auditResumeDocument(enDoc, { uiLocale: 'en-US' })}
            canUseBatchRewrite={false}
            canExportAuditReport={false}
            isBatchRunning={false}
            onRunBatchRewrite={vi.fn()}
            onExportAuditReport={vi.fn()}
            onOpenUpgradeModal={vi.fn()}
            onInsertCoachedBullet={vi.fn()}
          />
        </I18nProvider>,
      );

      expect(screen.getByTestId('hard-gate-readiness-card')).toBeInTheDocument();
      expectZeroChinese(enContainer);
    });
  });

  describe('3. StandaloneAtsPage hard-gate readiness & non-tech industry/channel detection', () => {
    it('detects Healthcare & Clinical CV after pasting a tertiary-hospital physician résumé', async () => {
      const user = userEvent.setup();
      render(
        <I18nProvider>
          <StandaloneAtsPage
            onBackLanding={vi.fn()}
            onOpenStudio={vi.fn()}
            onImportToStudio={vi.fn()}
          />
        </I18nProvider>,
      );

      await user.click(screen.getByRole('tab', { name: /粘贴简历文本/ }));
      const pasteBox = screen.getByLabelText('粘贴简历原文');
      fireEvent.change(pasteBox, {
        target: {
          value: [
            '陈明远',
            '消化内科主治医师 | 13800138000 | chen@hospital.cn',
            '工作经历',
            '2020.07 - 至今 北京大学附属医院 消化内科主治医师',
            '- 独立完成胃肠镜诊疗 2800 例，参与早期胃癌临床教研与规培带教。',
            '教育背景',
            '2017.09 - 2020.06 复旦大学 临床医学 硕士',
            '证书荣誉',
            '执业医师资格证、住院医师规范化培训合格证',
          ].join('\n'),
        },
      });

      await user.click(screen.getByRole('button', { name: '开始体检' }));

      const hardGateSection = await screen.findByTestId('ats-hard-gate-section');
      const scoreBanner = screen.getByTestId('ats-overall-score-banner');
      expect(
        hardGateSection.compareDocumentPosition(scoreBanner) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();

      expect(screen.getByTestId('hard-gate-domain-badge')).toHaveTextContent('医疗卫生');
      expect(screen.getByTestId('hard-gate-track-badge')).toHaveTextContent('学术临床长 CV');
      expect(screen.getByTestId('ats-detected-audience-chip')).toHaveTextContent(
        '医疗卫生 · 学术临床长 CV',
      );
    });

    it('detects Public Sector & Institutional track after pasting a public-sector selected-graduate résumé', async () => {
      const user = userEvent.setup();
      render(
        <I18nProvider>
          <StandaloneAtsPage
            onBackLanding={vi.fn()}
            onOpenStudio={vi.fn()}
            onImportToStudio={vi.fn()}
          />
        </I18nProvider>,
      );

      await user.click(screen.getByRole('tab', { name: /粘贴简历文本/ }));
      const pasteBox = screen.getByLabelText('粘贴简历原文');
      fireEvent.change(pasteBox, {
        target: {
          value: [
            '赵嘉宁',
            '选调生党建岗 | 13900139000 | zhao@gov.example',
            '工作经历',
            '2022.07 - 至今 某市人民政府办公室 综合科党务干事',
            '- 起草季度政务简报 36 篇，组织党支部专题学习与档案归档。',
            '教育背景',
            '2018.09 - 2022.06 南京大学 公共管理 本科',
            '证书荣誉',
            '中共党员、优秀共青团干部',
          ].join('\n'),
        },
      });

      await user.click(screen.getByRole('button', { name: '开始体检' }));

      await screen.findByTestId('ats-hard-gate-section');
      expect(screen.getByTestId('hard-gate-domain-badge')).toHaveTextContent('体制国央企');
      expect(screen.getByTestId('hard-gate-track-badge')).toHaveTextContent('体制报名表');
    });

    it('keeps HardGateReadinessCard and detected profile badges completely English in en-US mode', async () => {
      localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');
      const user = userEvent.setup();
      render(
        <I18nProvider>
          <StandaloneAtsPage
            onBackLanding={vi.fn()}
            onOpenStudio={vi.fn()}
            onImportToStudio={vi.fn()}
          />
        </I18nProvider>,
      );

      await user.click(screen.getByRole('tab', { name: /Paste résumé text/ }));
      fireEvent.change(screen.getByRole('textbox', { name: 'Paste résumé text' }), {
        target: {
          value: [
            'Jordan Patel',
            'Senior Backend Software Engineer | jordan@example.com | +1 555-0123',
            'Experience',
            '2021.01 - Present CloudTech Software Inc. Senior Backend Engineer',
            '- Engineered distributed payment workers handling 2400 QPS with 99.98% uptime.',
            'Education',
            '2016.09 - 2020.06 University of Michigan B.S. Computer Science',
          ].join('\n'),
        },
      });

      await user.click(screen.getByRole('button', { name: 'Check résumé' }));
      const hardGateSection = await screen.findByTestId('ats-hard-gate-section');
      expectZeroChinese(hardGateSection);
      expectZeroChinese(screen.getByTestId('ats-detected-audience-chip'));
    });
  });

  describe('4. QuickApplyCopyModal 4-channel switching, explicit dossier opt-in & en-US isolation', () => {
    function makeDossierPhysicianDoc(): ResumeDocument {
      return makeBaseDoc({
        locale: 'bilingual',
        extensionBlocks: [
          makeBlock(
            'channel-dossier',
            {
              politicalStatus: '中共党员',
              nativePlace: '江苏南京',
              ethnicity: '汉族',
              birthDate: '1993-08',
              gender: '女',
              maritalStatus: '未婚',
              expectedSalary: '25–30k',
              earliestStartDate: '2026-03',
              linkedinUrl: 'https://linkedin.com/in/linqinghe',
              workAuthorization: 'Authorized to work without sponsorship',
            },
            'review-before-share',
            'dossier-main',
          ),
          makeBlock(
            'credentials',
            {
              name: '执业医师资格证',
              licenseNo: 'LIC-2026-9988',
              category: '执业资格',
              status: 'active',
            },
            'shareable',
            'cred-license',
          ),
          makeBlock(
            'credentials',
            {
              name: '主治医师',
              category: '职称',
              status: 'active',
            },
            'shareable',
            'cred-title',
          ),
        ],
        enTranslation: {
          basics: {
            fullName: 'Qinghe Lin',
            headline: 'Attending Gastroenterologist',
            location: 'Nanjing, China',
            yearsOfExperience: '5 years clinical experience',
            summary: 'Attending physician specializing in early GI cancer endoscopic screening.',
          },
          experience: {
            'exp-hosp-1': {
              company: 'Jiangnan Provincial Hospital',
              role: 'Attending Gastroenterologist',
              department: 'Gastroenterology',
              location: 'Nanjing',
              techStack: ['Endoscopy', 'ESD'],
              bullets: {
                'b-clinical-1': 'Completed 3,200 endoscopic procedures annually with standardized follow-up.',
              },
            },
          },
          education: {
            'edu-med-1': {
              school: 'Jiangnan Medical University',
              degree: 'Master of Medicine',
              major: 'Clinical Medicine',
            },
          },
          skills: {
            'sk-med-1': {
              category: 'Clinical Skills',
              items: ['GI Endoscopy', 'Clinical QC'],
            },
          },
        },
      });
    }

    it('hides private salary/political fields by default across channels, exposes them only on explicit opt-in, copies cleanly, and never mutates doc', async () => {
      const user = userEvent.setup();
      const copySpy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
      const doc = makeDossierPhysicianDoc();
      const originalSnapshot = structuredClone(doc);

      render(
        <I18nProvider>
          <QuickApplyCopyModal isOpen document={doc} onClose={vi.fn()} />
        </I18nProvider>,
      );

      // Default channel in zh-CN is Enterprise ATS (北森·Moka)
      expect(screen.getByRole('radio', { name: '企业网申（北森·Moka）' })).toBeChecked();
      expect(screen.queryByText('25–30k')).not.toBeInTheDocument();
      expect(screen.queryByText('中共党员')).not.toBeInTheDocument();
      expect(screen.queryByText('LIC-2026-9988')).not.toBeInTheDocument();

      // Switch to Channel 2: BOSS・猎聘卡片
      await user.click(screen.getByRole('radio', { name: 'BOSS・猎聘卡片' }));
      const platformCard = await screen.findByTestId('quick-apply-platform-card');

      // Before explicit opt-in: expected salary & earliest start date MUST NOT be exposed
      expect(platformCard).not.toHaveTextContent('25–30k');
      expect(platformCard).not.toHaveTextContent('2026-03');
      expect(platformCard).not.toHaveTextContent('中共党员');

      // Greeting is <= 120 chars and preserves intact figure 3200
      const greetingCard = within(platformCard).getByTestId('platform-greeting-card');
      await user.click(within(greetingCard).getByRole('button', { name: /复制/ }));
      const copiedGreeting = copySpy.mock.lastCall?.[0] ?? '';
      expect(copiedGreeting.length).toBeGreaterThan(0);
      expect(copiedGreeting.length).toBeLessThanOrEqual(120);
      expect(copiedGreeting).toContain('3200');

      // Check explicit opt-in checkbox -> reveals expectedSalary & earliestStartDate ONLY (no politicalStatus!)
      const platformCheckbox = within(platformCard).getByRole('checkbox', {
        name: '本次授权带入期望薪资与到岗时间',
      });
      expect(platformCheckbox).not.toBeChecked();
      await user.click(platformCheckbox);
      expect(platformCheckbox).toBeChecked();

      expect(within(platformCard).getByText('25–30k')).toBeVisible();
      expect(within(platformCard).getByText('2026-03')).toBeVisible();
      expect(platformCard).not.toHaveTextContent('中共党员');
      expect(platformCard).not.toHaveTextContent('江苏南京');

      await user.click(within(platformCard).getByRole('button', { name: '复制期望薪资' }));
      expect(copySpy).toHaveBeenLastCalledWith('25–30k');

      // Switch to Channel 3: 体制・国企・医院报名表
      await user.click(screen.getByRole('radio', { name: '体制・国企・医院报名表' }));
      const instCard = await screen.findByTestId('quick-apply-institutional-card');

      // Prominent PDF-exclusion warning, ID photo 295x413 spec & timeline continuity check are visible
      expect(instCard).toHaveTextContent('授权仅用于本次复制，绝不写入简历 PDF！');
      expect(within(instCard).getByTestId('institutional-photo-spec')).toHaveTextContent('295×413');
      expect(within(instCard).getByTestId('institutional-timeline-check')).toBeInTheDocument();

      // Before explicit opt-in: political status & native place MUST NOT be exposed
      expect(instCard).not.toHaveTextContent('中共党员');
      expect(instCard).not.toHaveTextContent('江苏南京');
      expect(instCard).not.toHaveTextContent('25–30k');

      // Check explicit opt-in -> reveals institutional dossier fields ONLY (no expectedSalary, no licenseNo)
      const instCheckbox = within(instCard).getByRole('checkbox', {
        name: '仅本次报名表草稿授权带入政治面貌/籍贯等私密项',
      });
      expect(instCheckbox).not.toBeChecked();
      await user.click(instCheckbox);
      expect(instCheckbox).toBeChecked();

      expect(within(instCard).getByText('中共党员')).toBeVisible();
      expect(within(instCard).getByText('江苏南京')).toBeVisible();
      expect(instCard).not.toHaveTextContent('25–30k');
      expect(instCard).not.toHaveTextContent('LIC-2026-9988');

      await user.click(within(instCard).getByRole('button', { name: '复制政治面貌' }));
      expect(copySpy).toHaveBeenLastCalledWith('中共党员');

      // Copy 300-char anonymized self-recommendation summary
      const summaryCard = within(instCard).getByTestId('institutional-summary-card');
      await user.click(within(summaryCard).getByRole('button', { name: /复制/ }));
      const copiedSummary = copySpy.mock.lastCall?.[0] ?? '';
      expect(copiedSummary.length).toBeGreaterThan(0);
      expect(copiedSummary.length).toBeLessThanOrEqual(300);
      expect(copiedSummary).not.toContain('林清和');
      expect(copiedSummary).not.toContain('LIC-2026-9988');

      // Switch to Channel 4: 外企・海外网申（Workday·Greenhouse）
      await user.click(screen.getByRole('radio', { name: /外企・海外网申/ }));
      const overseasConsent = await screen.findByTestId('overseas-dossier-consent');
      expect(overseasConsent).not.toHaveTextContent('https://linkedin.com/in/linqinghe');
      await user.click(within(overseasConsent).getByRole('checkbox'));
      expect(within(overseasConsent).getByText('https://linkedin.com/in/linqinghe')).toBeVisible();
      expect(
        within(overseasConsent).getByText('Authorized to work without sponsorship'),
      ).toBeVisible();
      await user.click(within(overseasConsent).getByRole('button', { name: '复制 LinkedIn' }));
      expect(copySpy).toHaveBeenLastCalledWith('https://linkedin.com/in/linqinghe');

      // Original resume document MUST NOT be mutated or polluted by any channel opt-in
      expect(doc).toEqual(originalSnapshot);
    });

    it('resets one-time private dossier authorizations when modal closes and reopens', async () => {
      const user = userEvent.setup();
      const doc = makeDossierPhysicianDoc();
      const { rerender } = render(
        <I18nProvider>
          <QuickApplyCopyModal isOpen document={doc} onClose={vi.fn()} />
        </I18nProvider>,
      );

      await user.click(screen.getByRole('radio', { name: '体制・国企・医院报名表' }));
      const instCard = await screen.findByTestId('quick-apply-institutional-card');
      await user.click(
        within(instCard).getByRole('checkbox', {
          name: '仅本次报名表草稿授权带入政治面貌/籍贯等私密项',
        }),
      );
      expect(within(instCard).getByText('中共党员')).toBeVisible();

      rerender(
        <I18nProvider>
          <QuickApplyCopyModal isOpen={false} document={doc} onClose={vi.fn()} />
        </I18nProvider>,
      );
      rerender(
        <I18nProvider>
          <QuickApplyCopyModal isOpen document={doc} onClose={vi.fn()} />
        </I18nProvider>,
      );

      const reopenedInstCard = await screen.findByTestId('quick-apply-institutional-card');
      expect(
        within(reopenedInstCard).getByRole('checkbox', {
          name: '仅本次报名表草稿授权带入政治面貌/籍贯等私密项',
        }),
      ).not.toBeChecked();
      expect(reopenedInstCard).not.toHaveTextContent('中共党员');
    });

    it('emits zero Chinese characters in en-US across Overseas, BOSS/Liepin Card, and Public Form channels', async () => {
      localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');
      const user = userEvent.setup();
      vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
      const doc = makeDossierPhysicianDoc();

      render(
        <I18nProvider>
          <QuickApplyCopyModal isOpen document={doc} onClose={vi.fn()} />
        </I18nProvider>,
      );

      const dialog = screen.getByRole('dialog', { name: 'Quick apply copy' });

      // 1. Default Overseas channel (with LinkedIn & Work Authorization opt-in)
      expect(screen.getByRole('radio', { name: /Overseas.*Workday/ })).toBeChecked();
      await user.click(within(screen.getByTestId('overseas-dossier-consent')).getByRole('checkbox'));
      await waitFor(() => {
        expect(screen.getByText('https://linkedin.com/in/linqinghe')).toBeVisible();
      });
      expectZeroChinese(dialog);

      // 2. BOSS / Liepin Card channel (before and after opt-in)
      await user.click(screen.getByRole('radio', { name: 'BOSS / Liepin Card' }));
      const platformCard = await screen.findByTestId('quick-apply-platform-card');
      expectZeroChinese(dialog);
      await user.click(within(platformCard).getByRole('checkbox'));
      expect(within(platformCard).getByText('25–30k')).toBeVisible();
      expectZeroChinese(dialog);

      // 3. Public / SOE / Hospital Form channel (before and after opt-in)
      await user.click(screen.getByRole('radio', { name: 'Public / SOE / Hospital Form' }));
      const instCard = await screen.findByTestId('quick-apply-institutional-card');
      expectZeroChinese(dialog);
      await user.click(within(instCard).getByRole('checkbox'));
      expect(within(instCard).getByText('CPC Member')).toBeVisible();
      expectZeroChinese(dialog);
    });
  });
});
