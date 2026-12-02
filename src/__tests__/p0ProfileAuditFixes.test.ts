import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BYOK_CONFIG } from '@/byok/byokClient';
import * as jsonExtractor from '@/byok/jsonExtractor';
import { DEFAULT_TARGET_PROFILE, normalizeDateToken, type ResumeDocument, type RoleCategory, type RoleLevel } from '@/core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '@/core/sampleResumes';
import { verifyEditedCandidate } from '@/methodology/aiRiskGuard';
import {
  DEGREE_OPTIONS,
  inferTargetProfileFromContent,
  parseExplicitYearsOfExperience,
} from '@/methodology/careerProfiles';
import {
  buildContextualFollowUpQuestions,
  buildLocalInterviewPrepPack,
  generateInterviewPrepPackWithByok,
  getRoleLevelUpgradeExamples,
  isPublicSectorInterviewContext,
  runAdvisoryConsultWithByok,
} from '@/methodology/interviewPrepEngine';
import { analyzeJdGapWithMaster } from '@/methodology/jdGapAnalyzer';
import { isPredominantlyChinese } from '@/methodology/localizedView';
import {
  CAMPUS_PROXY_PRESETS,
  QUANT_DIMENSION_META,
  QUANT_UNIT_OPTIONS,
  computeQuantificationOptions,
  getCampusProxyPresetsForRole,
  getQuantDimensionMeta,
} from '@/methodology/quantificationCoach';
import { evaluateRecruiterSkimReadability } from '@/methodology/recruiterSkimEngine';
import {
  auditResumeDocument,
  composeCoachingDraft,
} from '@/methodology/resumeAuditEngine';
import {
  buildLocalBatchPolishProposal,
  buildLocalDeterministicRewriteSuggestion,
  buildSingleBulletPrompts,
  extractJsonObjectFromText,
  optimizeFullResumeBatchWithByok,
} from '@/methodology/resumeOptimizer';

function cloneBaseDoc(): ResumeDocument {
  return structuredClone(DEFAULT_RESUME_DOCUMENT);
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('P0 Batch B · Profile Inference, Audit Fairness, Quantification, Optimizer & Interview Guardrails', () => {
  describe('1. careerProfiles: Chinese tens-place YoE, freelance tenure, career-gap reachability & cross-industry waterfall', () => {
    it('parses Chinese tens-place experience years (10-49) and non-internet prefixes without truncating to junior', () => {
      const doctor = inferTargetProfileFromContent({
        headline: '消化内科主治医师',
        yearsOfExperience: '从医十一年',
        summary: '在三级甲等医院消化内科临床一线工作十一年，持有国家执业医师资格证。',
      });
      expect(doctor.roleCategory).toBe('general-business');
      expect(doctor.roleSubcategory).toBe('healthcare-clinical');
      expect(doctor.roleLevel).toBe('senior');

      const teacher = inferTargetProfileFromContent({
        headline: '中学高级语文教师',
        summary: '重点中学教龄十五年，多次担任高三备课组核心成员。',
      });
      expect(teacher.roleCategory).toBe('general-business');
      expect(teacher.roleSubcategory).toBe('education-training');
      expect(teacher.roleLevel).toBe('senior');

      const technician = inferTargetProfileFromContent({
        headline: '数控车床高级技师',
        summary: '工龄二十三年，连续安全生产零工伤。',
      });
      expect(technician.roleCategory).toBe('general-business');
      expect(technician.roleSubcategory).toBe('manufacturing-eng');
      expect(technician.roleLevel).toBe('senior');

      const veteran = inferTargetProfileFromContent({
        headline: '注册会计师',
        yearsOfExperience: '执业三十年',
      });
      expect(veteran.roleCategory).toBe('general-function');
      expect(veteran.roleLevel).toBe('senior');

      const nurse = inferTargetProfileFromContent({
        headline: '主管护师',
        summary: '护龄十年，熟悉重症监护临床护理规范。',
      });
      expect(nurse.roleCategory).toBe('general-business');
      expect(nurse.roleSubcategory).toBe('healthcare-clinical');
      expect(nurse.roleLevel).not.toBe('junior');

      const driver = inferTargetProfileFromContent({
        headline: '危化品专线驾驶员',
        summary: '驾龄四十九年，安全行驶无违章。',
      });
      expect(driver.roleLevel).toBe('senior');
    });

    it('preserves seniority for pure freelance professionals via explicit YoE or computable spans without breaking part-time student rules', () => {
      const freelanceWithExplicitYoe = inferTargetProfileFromContent({
        headline: '独立品牌视觉设计师',
        yearsOfExperience: '8年',
        experienceDates: [
          { startDate: '2025.03', endDate: '至今', role: '品牌设计顾问', employmentType: 'freelance' },
          { startDate: '2024.06', endDate: '2025.02', role: '视觉设计顾问', employmentType: 'freelance' },
          { startDate: '2023.09', endDate: '2024.05', role: '品牌视觉项目', employmentType: 'freelance' },
        ],
      });
      expect(freelanceWithExplicitYoe.roleCategory).toBe('design');
      expect(freelanceWithExplicitYoe.roleLevel).toBe('senior');

      const freelanceSpanOnly = inferTargetProfileFromContent({
        headline: '自由职业同声传译译员',
        experienceDates: [
          { startDate: '2023.01', endDate: '2026.06', role: '自由译员', employmentType: 'freelance' },
          { startDate: '2020.01', endDate: '2022.12', role: '项目制译员', employmentType: 'freelance' },
        ],
      });
      expect(freelanceSpanOnly.roleLevel).toBe('senior');

      // Student part-time guard remains intact
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-06-15T00:00:00Z'));
      const studentPartTime = inferTargetProfileFromContent({
        yearsOfExperience: '5年',
        educationEndYear: 2026,
        experienceDates: [
          { startDate: '2021.06', endDate: '2026.06', role: '兼职前端开发', employmentType: 'part-time' },
        ],
      });
      expect(studentPartTime.careerStage).toBe('campus-grad');
      expect(studentPartTime.roleLevel).toBe('junior');
    });

    it('reaches career-gap when all experiences ended >= 4 months ago, keeps < 4 months as unemployed-immediate, and checks ongoing 2nd roles', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-02T00:00:00Z'));

      // 18-month gap -> career-gap
      const longGap = inferTargetProfileFromContent({
        headline: '财务主管',
        yearsOfExperience: '7年',
        experienceDates: [
          { startDate: '2021.04', endDate: '2025.06', role: '财务主管', employmentType: 'full-time' },
        ],
      });
      expect(longGap.careerStage).toBe('career-gap');

      // 6-month gap -> career-gap
      const sixMonthGap = inferTargetProfileFromContent({
        headline: '产品经理',
        yearsOfExperience: '5年',
        experienceDates: [
          { startDate: '2022.01', endDate: '2026.06', role: '高级产品经理', employmentType: 'full-time' },
        ],
      });
      expect(sixMonthGap.careerStage).toBe('career-gap');

      // 2-month short separation -> stays unemployed-immediate
      const recentUnemployed = inferTargetProfileFromContent({
        headline: '高级前端工程师',
        yearsOfExperience: '5年',
        experienceDates: [
          { startDate: '2022.01', endDate: '2026.10', role: '前端工程师', employmentType: 'full-time' },
        ],
      });
      expect(recentUnemployed.careerStage).toBe('unemployed-immediate');

      // 1st entry ended 18 months ago, but 2nd freelance entry is still ongoing ("至今") -> employed-active
      const ongoingSecondEntry = inferTargetProfileFromContent({
        headline: '品牌视觉设计师',
        yearsOfExperience: '6年',
        experienceDates: [
          { startDate: '2021.01', endDate: '2025.06', role: '资深设计师', employmentType: 'full-time' },
          { startDate: '2025.07', endDate: '至今', role: '独立品牌顾问', employmentType: 'freelance' },
        ],
      });
      expect(ongoingSecondEntry.careerStage).toBe('employed-active');

      // Enrolled student with >= 4 months since last job does NOT misclassify as career-gap
      const enrolledReturning = inferTargetProfileFromContent({
        headline: '财务分析经理',
        summary: '脱产在读全日制 MBA，预计明年毕业。',
        yearsOfExperience: '6年',
        educationEndYear: 2027,
        experienceDates: [
          { startDate: '2019.07', endDate: '2025.06', role: '财务分析经理', employmentType: 'full-time' },
        ],
      });
      expect(enrolledReturning.careerStage).not.toBe('career-gap');
    });

    it('prevents cross-industry hijacking for physicians, material/gene databases, embedded/construction PMs, and non-R&D directors; expands DEGREE_OPTIONS', () => {
      // Clinical physician mentioning deep learning research stays clinical
      const doctorAiResearch = inferTargetProfileFromContent({
        headline: '消化内科主治医师',
        summary: '三甲医院临床一线工作十一年，参与胃镜影像深度学习辅助诊断省厅级课题。',
      });
      expect(doctorAiResearch.roleCategory).toBe('general-business');
      expect(doctorAiResearch.roleSubcategory).toBe('healthcare-clinical');

      // Clinical physician mentioning internal compliance stays clinical
      const doctorCompliance = inferTargetProfileFromContent({
        headline: '内科主治医师',
        summary: '负责科室诊疗质控与医院内控合规制度落实。',
      });
      expect(doctorCompliance.roleCategory).toBe('general-business');
      expect(doctorCompliance.roleSubcategory).toBe('healthcare-clinical');

      // Material / gene / science database does not hijack into backend storage-database
      const materialsPostdoc = inferTargetProfileFromContent({
        headline: '材料学特聘副研究员',
        summary: '博士后出站，研究钙钛矿电池与材料基因组数据库、科学数据库，发表 SCI 论文 6 篇。',
      });
      expect(materialsPostdoc.roleCategory).not.toBe('backend');
      expect(materialsPostdoc.roleSubcategory).not.toBe('storage-database');

      // Embedded C++ / automotive hardware stays manufacturing-eng, not backend
      const embeddedEng = inferTargetProfileFromContent({
        headline: '嵌入式 C++ 固件工程师',
        summary: '基于 STM32 与 FreeRTOS 开发车规 BMS 控制板，精通 CAN 总线调试。',
      });
      expect(embeddedEng.roleCategory).toBe('general-business');
      expect(embeddedEng.roleSubcategory).toBe('manufacturing-eng');

      // Non-software PMs do not get hijacked into product (saas-b2b-pm)
      for (const pmInput of [
        { headline: '新能源产线建设 PM', summary: '统筹电池产线导入与交付验收。' },
        { headline: '建筑施工项目经理 (PM)', summary: '管理土木工程总包施工进度与安全。' },
        { headline: '临床试验项目经理 PM', summary: '统筹多中心医疗器械临床试验推进。' },
      ]) {
        const res = inferTargetProfileFromContent(pmInput);
        expect(res.roleCategory, pmInput.headline).toBe('general-business');
        expect(res.roleSubcategory, pmInput.headline).not.toBe('saas-b2b-pm');
      }

      // Non-R&D directors/chiefs never get hardcoded to eng-director
      for (const dirInput of [
        { headline: '财务总监', summary: '统筹集团预算与财务合规。' },
        { headline: '销售总监', summary: '负责华东大客户销售与年度业绩。' },
        { headline: '护理部主任', summary: '统筹全院护理团队管理与院感质控。' },
        { headline: '车间主任', summary: '统筹总装车间 4 个班组生产与安全管理。' },
      ]) {
        const res = inferTargetProfileFromContent(dirInput);
        expect(res.roleSubcategory, dirInput.headline).not.toBe('eng-director');
      }

      // Genuine engineering director still maps to management / eng-director
      const engDir = inferTargetProfileFromContent({
        headline: '研发总监 / VP of Engineering',
        summary: '管理 60 人研发团队与核心架构演进。',
      });
      expect(engDir.roleCategory).toBe('management');
      expect(engDir.roleSubcategory).toBe('eng-director');

      // DEGREE_OPTIONS includes vocational/high-school and postdoc
      const degreeValues = DEGREE_OPTIONS.map((d) => d.value);
      expect(degreeValues).toEqual(expect.arrayContaining(['中专 / 技校', '高中', '博士后']));
    });
  });

  describe('2. localizedView: mixed Chinese-English technical bullet detection', () => {
    it('identifies mixed Chinese-English engineering bullets as Chinese without breaking pure English detection', () => {
      const mixedEmbedded = '基于 STM32 与 FreeRTOS 开发 BMS 控制板，故障诊断率 99.6%';
      expect(isPredominantlyChinese(mixedEmbedded)).toBe(true);
      expect(isPredominantlyChinese('用 TypeScript、React、Vite 和 Tailwind 搭建工作台')).toBe(true);
      expect(
        isPredominantlyChinese('Engineered high-concurrency Go payment gateway, cutting P99 latency by 45%.')
      ).toBe(false);
      expect(
        isPredominantlyChinese(
          'Built multi-region API gateway at 字节跳动 reducing tail latency from 420ms to 38ms across clusters.'
        )
      ).toBe(false);

      // End-to-end audit must not misclassify the mixed embedded bullet as a too-short English bullet
      const doc = cloneBaseDoc();
      doc.targetProfile = { ...DEFAULT_TARGET_PROFILE, roleCategory: 'general-business', roleSubcategory: 'manufacturing-eng' };
      doc.experience[0].bullets = [{ id: 'b-mixed-emb', text: mixedEmbedded }];
      doc.projects = [];
      const audit = auditResumeDocument(doc);
      const diag = audit.bulletDiagnostics.find((d) => d.bulletId === 'b-mixed-emb');
      expect(diag?.lengthStatus).toBe('optimal');
    });
  });

  describe('3. resumeAuditEngine: gap certs/education, freelance stability, non-IT staff-lead, public-sector politics, low-coverage JD, coaching ownership & management scope', () => {
    it('recognizes certifications and gap-period education as valid career-gap output', () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-02T00:00:00Z'));

      const gapDoc = cloneBaseDoc();
      gapDoc.targetProfile = {
        ...DEFAULT_TARGET_PROFILE,
        careerStage: 'career-gap',
        roleCategory: 'general-function',
        roleSubcategory: 'finance-audit',
      };
      gapDoc.experience = [
        {
          ...gapDoc.experience[0],
          startDate: '2021.03',
          endDate: '2025.05',
          role: '财务主管',
        },
      ];
      gapDoc.projects = [];
      gapDoc.education = [
        {
          ...gapDoc.education[0],
          startDate: '2014.09',
          endDate: '2018.06',
        },
      ];
      gapDoc.certifications = [];

      // Without project/cert/edu during gap -> warns gap-no-recent-output
      const emptyGapAudit = auditResumeDocument(gapDoc);
      expect(emptyGapAudit.actionableChecklist.some((c) => c.id === 'gap-no-recent-output')).toBe(true);
      const gapFix = emptyGapAudit.actionableChecklist.find((c) => c.id === 'gap-no-recent-output')?.fixHint ?? '';
      expect(gapFix).not.toContain('开源项目');

      // With CPA certification -> no gap-no-recent-output warning
      const withCertDoc = structuredClone(gapDoc);
      withCertDoc.certifications = ['CPA 注册会计师'];
      expect(
        auditResumeDocument(withCertDoc).actionableChecklist.some((c) => c.id === 'gap-no-recent-output')
      ).toBe(false);

      // With gap-period education -> no gap-no-recent-output warning
      const withEduDoc = structuredClone(gapDoc);
      withEduDoc.education.push({
        id: 'edu-gap-mba',
        school: '上海财经大学',
        degree: 'MBA / EMBA',
        major: '财务金融',
        location: '上海',
        startDate: '2025.09',
        endDate: '2026.11',
        gpa: '',
        honors: '',
      });
      expect(
        auditResumeDocument(withEduDoc).actionableChecklist.some((c) => c.id === 'gap-no-recent-output')
      ).toBe(false);
    });

    it('excludes freelance and part-time stints from shortFullTimeStints stability warnings', () => {
      const freelanceDoc = cloneBaseDoc();
      freelanceDoc.targetProfile = { ...DEFAULT_TARGET_PROFILE, careerStage: 'employed-active', roleCategory: 'design' };
      freelanceDoc.experience = [
        { ...freelanceDoc.experience[0], id: 'f1', startDate: '2025.06', endDate: '2026.01', employmentType: 'freelance' },
        { ...freelanceDoc.experience[0], id: 'f2', startDate: '2024.09', endDate: '2025.04', employmentType: 'freelance' },
        { ...freelanceDoc.experience[0], id: 'f3', startDate: '2024.01', endDate: '2024.08', employmentType: 'part-time' },
      ];
      expect(
        auditResumeDocument(freelanceDoc).actionableChecklist.some((c) => c.id === 'short-stint-risk')
      ).toBe(false);

      // Real consecutive short full-time stints still trigger short-stint-risk
      const fullTimeShortDoc = cloneBaseDoc();
      fullTimeShortDoc.experience = [
        { ...fullTimeShortDoc.experience[0], id: 'ft1', startDate: '2025.06', endDate: '2026.01', employmentType: 'full-time' },
        { ...fullTimeShortDoc.experience[0], id: 'ft2', startDate: '2024.09', endDate: '2025.04', employmentType: 'full-time' },
      ];
      expect(
        auditResumeDocument(fullTimeShortDoc).actionableChecklist.some((c) => c.id === 'short-stint-risk')
      ).toBe(true);
    });

    it('restricts focus-architecture-depth to tech R&D roles so finance/clinical/ops supervisors are never penalized', () => {
      for (const roleCategory of ['general-function', 'general-business', 'operations'] as const) {
        const nonTechLead = cloneBaseDoc();
        nonTechLead.targetRole = roleCategory === 'general-function' ? '财务主管' : roleCategory === 'general-business' ? '护理主管' : '运营主管';
        nonTechLead.basics.headline = nonTechLead.targetRole;
        nonTechLead.basics.summary = '具备 7 年专业管理与部门统筹经验，熟悉标准流程执行与团队协作。';
        nonTechLead.experience = [
          {
            ...nonTechLead.experience[0],
            techStack: [],
            bullets: [{ id: 'b-nt', text: '优化月度排班与质量核查流程，将核验周期缩短 35%。' }],
          },
        ];
        nonTechLead.projects = [];
        nonTechLead.skills = [{ id: 's-nt', category: '核心能力', items: ['预算编制', '团队协同'] }];
        nonTechLead.targetProfile = {
          ...DEFAULT_TARGET_PROFILE,
          roleCategory,
          roleLevel: 'staff-lead',
          strategyFocus: ['quantify-impact', 'architecture-depth'],
        };
        const audit = auditResumeDocument(nonTechLead);
        expect(
          audit.actionableChecklist.some((c) => c.id === 'focus-architecture-depth'),
          `roleCategory=${roleCategory}`
        ).toBe(false);
      }

      // Tech backend staff-lead without architecture terms still receives focus-architecture-depth
      const techLead = cloneBaseDoc();
      techLead.targetRole = '后端 Tech Lead';
      techLead.basics.headline = '后端 Tech Lead';
      techLead.basics.summary = '专注业务需求开发与团队日常交付跟进，保障常规功能上线。';
      techLead.experience = [
        {
          ...techLead.experience[0],
          techStack: ['Go'],
          bullets: [{ id: 'b-t', text: '开发后台商品信息录入页面与基础查询功能，交付 20 项需求。' }],
        },
      ];
      techLead.projects = [];
      techLead.skills = [{ id: 's-t', category: '语言', items: ['Go'] }];
      techLead.targetProfile = { ...DEFAULT_TARGET_PROFILE, roleCategory: 'backend', roleLevel: 'staff-lead' };
      expect(
        auditResumeDocument(techLead).actionableChecklist.some((c) => c.id === 'focus-architecture-depth')
      ).toBe(true);
    });

    it('exempts political status and native place in public-sector/SOE contexts while preserving private-sector and salary/marital warnings', () => {
      // SOE party-building candidate with political status + native place -> exempt!
      const soeDoc = cloneBaseDoc();
      soeDoc.targetRole = '央企党建群团与综合文字岗';
      soeDoc.targetJd = '任职要求：中共党员，熟悉公文写作、党委理论学习中心组材料起草与督查督办。';
      soeDoc.basics.headline = '党建与综合文字专员';
      soeDoc.basics.summary = '政治面貌：中共党员，籍贯：山东济南。985 高校马克思主义理论应届硕士，曾任院研究生党支部书记。';
      soeDoc.unmappedNotes = '';
      const soeAudit = auditResumeDocument(soeDoc);
      expect(soeAudit.actionableChecklist.some((c) => c.id === 'old-resume-redundant-personal')).toBe(false);

      // Same SOE candidate who ALSO includes salary expectation -> still flagged
      const soeWithSalary = structuredClone(soeDoc);
      soeWithSalary.unmappedNotes = '期望薪资：18000元';
      expect(
        auditResumeDocument(soeWithSalary).actionableChecklist.some((c) => c.id === 'old-resume-redundant-personal')
      ).toBe(true);

      // Private-sector frontend engineer with political status -> still flagged (-6 ATS)
      const privateDoc = cloneBaseDoc();
      privateDoc.targetRole = '高级前端工程师';
      privateDoc.targetJd = '熟悉 React、TypeScript';
      privateDoc.basics.summary = '政治面貌：中共党员，5 年互联网前端与复杂工作台研发经验。';
      expect(
        auditResumeDocument(privateDoc).actionableChecklist.some((c) => c.id === 'old-resume-redundant-personal')
      ).toBe(true);
    });

    it('emits jd-low-coverage instead of jd-empty and avoids fake 78 score when non-empty obscure Chinese JD yields 0 keywords', () => {
      const obscureJdDoc = cloneBaseDoc();
      obscureJdDoc.targetRole = '党建与综合文字岗';
      obscureJdDoc.targetProfile = { ...DEFAULT_TARGET_PROFILE, roleCategory: 'general-business' };
      obscureJdDoc.targetJd =
        '岗位要求：承担单位日常综合性文字起草、会议纪要整理、专题调研材料撰写与信息报送，按期落实上级交办各项督办事项。';

      const lowCovAudit = auditResumeDocument(obscureJdDoc);
      expect(lowCovAudit.jdMatch.extractedKeywords).toHaveLength(0);
      expect(lowCovAudit.actionableChecklist.some((c) => c.id === 'jd-empty')).toBe(false);
      expect(lowCovAudit.actionableChecklist.some((c) => c.id === 'jd-low-coverage')).toBe(true);
      const jdDim = lowCovAudit.dimensions.find((d) => d.key === 'jdAlignment');
      expect(jdDim?.score).toBeLessThan(78);
      expect(jdDim?.summary).toMatch(/部分核对|待核对/);

      // Truly empty JD keeps jd-empty and 78 baseline unchanged
      const emptyJdDoc = cloneBaseDoc();
      emptyJdDoc.targetJd = '';
      const emptyAudit = auditResumeDocument(emptyJdDoc);
      expect(emptyAudit.actionableChecklist.some((c) => c.id === 'jd-empty')).toBe(true);
      expect(emptyAudit.actionableChecklist.some((c) => c.id === 'jd-low-coverage')).toBe(false);
      expect(emptyAudit.dimensions.find((d) => d.key === 'jdAlignment')?.score).toBe(78);
    });

    it('prevents composeCoachingDraft from forcing 主导 onto collaborative/junior entries while keeping backward compatibility', () => {
      // Existing noun-phrase call stays compatible
      expect(
        composeCoachingDraft('XYZ', {
          x: '订单网关吞吐优化',
          y: '连接池复用与零拷贝序列化',
          z: 'QPS 提升 120%',
        })
      ).toBe('主导订单网关吞吐优化，通过连接池复用与零拷贝序列化，实现QPS 提升 120%。');

      // Already-collaborative student input must NOT become "主导协助..."
      const studentDraft = composeCoachingDraft('XYZ', {
        x: '协助校团委公众号推文排版',
        y: '统一版式模板与审核清单',
        z: '单篇平均阅读量达 3200+',
      });
      expect(studentDraft).not.toContain('主导');
      expect(studentDraft.startsWith('协助校团委公众号推文排版')).toBe(true);

      // Explicit ownershipLevel: collaborate / execute / auto never prepend 主导
      expect(
        composeCoachingDraft(
          'XYZ',
          { x: '校团委公众号推文排版', y: '统一视觉规范', z: '阅读量达 3000+' },
          'zh-CN',
          'collaborate'
        )
      ).toMatch(/^参与/);
      expect(
        composeCoachingDraft(
          'STAR',
          { st: '校园活动宣传覆盖不足', a: '推文视觉排版与校对', r: '阅读量提升 40%' },
          'zh-CN',
          'execute'
        )
      ).not.toContain('主导');
    });

    it('does not bypass mgmt-scope-missing with bare Director/Head titles and omits English P&L demands for non-commercial managers', () => {
      const bareTitleExec = cloneBaseDoc();
      bareTitleExec.targetRole = '业务总监';
      bareTitleExec.basics.headline = '业务总监';
      bareTitleExec.basics.summary = '担任业务总监期间专注客户关系维护与日常流程推进工作。';
      bareTitleExec.experience = [
        {
          ...bareTitleExec.experience[0],
          role: '业务总监',
          techStack: [],
          bullets: [{ id: 'b-bare', text: '优化重点客户服务流程，客户满意度达到 96%。' }],
        },
      ];
      bareTitleExec.projects = [];
      bareTitleExec.skills = [{ id: 's-bare', category: '管理', items: ['客户沟通'] }];
      bareTitleExec.targetProfile = {
        ...DEFAULT_TARGET_PROFILE,
        careerStage: 'management-upgrade',
        roleCategory: 'management',
        roleLevel: 'director-exec',
      };
      const bareAudit = auditResumeDocument(bareTitleExec);
      expect(bareAudit.actionableChecklist.some((c) => c.id === 'mgmt-scope-missing')).toBe(true);

      // Non-commercial manager (护士长 / 车间主任 / 教研组长) without scope does not get forced P&L wording
      const headNurse = structuredClone(bareTitleExec);
      headNurse.targetRole = '护理部主任 / 护士长';
      headNurse.basics.headline = '消化内科护士长';
      headNurse.basics.summary = '专注病房护理质量安全与日常规范化排班工作。';
      headNurse.experience[0].role = '护士长';
      headNurse.targetProfile = {
        ...DEFAULT_TARGET_PROFILE,
        careerStage: 'management-upgrade',
        roleCategory: 'general-business',
        roleSubcategory: 'healthcare-clinical',
        roleLevel: 'director-exec',
      };
      const nurseAudit = auditResumeDocument(headNurse);
      const nurseScopeIssue = nurseAudit.actionableChecklist.find((c) => c.id === 'mgmt-scope-missing');
      expect(nurseScopeIssue).toBeDefined();
      expect(nurseScopeIssue?.message).not.toContain('P&L');
      expect(nurseScopeIssue?.fixHint).not.toContain('P&L');

      // Non-commercial manager WITH shift/bed scope passes cleanly
      headNurse.basics.summary = '担任消化内科护士长，带队 18 名护理人员并管辖 42 张专科病床。';
      expect(
        auditResumeDocument(headNurse).actionableChecklist.some((c) => c.id === 'mgmt-scope-missing')
      ).toBe(false);
    });
  });

  describe('4. recruiterSkimEngine: full-industry top-fold metric anchors', () => {
    it('recognizes clinical, teaching, manufacturing, academic, and financial metric anchors in top fold without false SCI matches', () => {
      const clinicalDoc = cloneBaseDoc();
      clinicalDoc.targetRole = '消化内科主治医师';
      clinicalDoc.basics.headline = '消化内科主治医师';
      clinicalDoc.basics.summary = '三甲医院消化内科临床工作十一年，年均胃肠镜检查 1500 例，主刀 ESD 手术 180 台，管床 42 张。';
      clinicalDoc.experience = [
        {
          ...clinicalDoc.experience[0],
          company: '某医科大学附属第一医院',
          role: '主治医师',
          bullets: [
            { id: 'c1', text: '独立完成胃肠镜检查 1500 例，主刀内镜下黏膜剥离术 180 台，保持零投诉。' },
            { id: 'c2', text: '发表 SCI 论文 6 篇并主持 NSFC 青年基金 1 项，累计授课 520 课时。' },
          ],
        },
      ];
      clinicalDoc.projects = [];

      const skim = evaluateRecruiterSkimReadability(clinicalDoc, auditResumeDocument(clinicalDoc), {
        locale: 'zh-CN',
      });
      expect(skim.checks.find((c) => c.id === 'top-fold-metrics')?.status).toBe('pass');
      expect(skim.topFoldMetricTokens.some((t) => /1500\s*例/.test(t))).toBe(true);
      expect(skim.topFoldMetricTokens.some((t) => /180\s*台/.test(t))).toBe(true);
      expect(skim.topFoldMetricTokens.some((t) => /零投诉/.test(t))).toBe(true);
      expect(skim.topFoldMetricTokens.some((t) => /520\s*课时/.test(t))).toBe(true);
      expect(skim.topFoldMetricTokens.some((t) => /6\s*篇/.test(t))).toBe(true);

      const mfgFinanceDoc = cloneBaseDoc();
      mfgFinanceDoc.targetRole = '数控车间主任';
      mfgFinanceDoc.basics.headline = '数控车间主任';
      mfgFinanceDoc.basics.summary = '带领 12 人班组控制加工精度 0.01mm，连续 1500 天零工伤，回款 800 万元，收窄 50 bps。';
      mfgFinanceDoc.experience = [
        {
          ...mfgFinanceDoc.experience[0],
          company: '宏远精密制造',
          role: '车间主任',
          bullets: [
            { id: 'm1', text: '带领 12 人数控班组将加工精度稳定控制在 0.01mm，连续 1500 天安全生产零工伤。' },
            { id: 'm2', text: '推动年度项目回款 800 万元，融资利差收窄 50 bps，服务 30 家核心客户。' },
          ],
        },
      ];
      mfgFinanceDoc.projects = [];
      const mfgSkim = evaluateRecruiterSkimReadability(mfgFinanceDoc, auditResumeDocument(mfgFinanceDoc), {
        locale: 'zh-CN',
      });
      expect(mfgSkim.checks.find((c) => c.id === 'top-fold-metrics')?.status).toBe('pass');
      expect(mfgSkim.topFoldMetricTokens.some((t) => /0\.01\s*mm/i.test(t))).toBe(true);
      expect(mfgSkim.topFoldMetricTokens.some((t) => /1500\s*天/.test(t))).toBe(true);
      expect(mfgSkim.topFoldMetricTokens.some((t) => /零工伤/.test(t))).toBe(true);
      expect(mfgSkim.topFoldMetricTokens.some((t) => /800\s*万元/.test(t))).toBe(true);
      expect(mfgSkim.topFoldMetricTokens.some((t) => /50\s*bps/i.test(t))).toBe(true);

      // Word boundary check: "Data Scientist" without metrics must not falsely match SCI
      const noMetricEn = cloneBaseDoc();
      noMetricEn.locale = 'en-US';
      noMetricEn.enTranslation = undefined;
      noMetricEn.targetRole = 'Data Scientist';
      noMetricEn.basics.headline = 'Data Scientist';
      noMetricEn.basics.summary = 'Data Scientist focusing on exploratory analysis and business reporting.';
      noMetricEn.experience = [
        {
          ...noMetricEn.experience[0],
          role: 'Data Scientist',
          bullets: [{ id: 'ds-1', text: 'Collaborated with stakeholders on qualitative research insights.' }],
        },
      ];
      noMetricEn.projects = [];
      const dsSkim = evaluateRecruiterSkimReadability(noMetricEn, auditResumeDocument(noMetricEn), {
        locale: 'en-US',
      });
      expect(dsSkim.topFoldMetricTokens).toEqual([]);
    });
  });

  describe('5. quantificationCoach: cross-industry units, de-hardcoded cost defaults & non-tech campus presets', () => {
    it('supports full-industry units with Risk Guard verified calculations and role-aware cost defaults', () => {
      const unitValues = QUANT_UNIT_OPTIONS.map((u) => u.value);
      expect(unitValues).toEqual(
        expect.arrayContaining(['万元', '亿元', '元', '人', '例', '台', '篇', '课时', '件', '单', '家', 'mm', '天'])
      );

      const financeOptions = computeQuantificationOptions('优化集团税务筹划与采购成本。', {
        dimension: 'cost',
        mode: 'before-after',
        metricLabel: '年度税务与采购成本',
        beforeValue: 120,
        afterValue: 84,
        unit: '万元',
      });
      expect(financeOptions.length).toBeGreaterThanOrEqual(2);
      expect(financeOptions[0].metricPhrase).toContain('120 万元');
      expect(financeOptions[0].metricPhrase).toContain('84 万元');
      expect(financeOptions[0].metricPhrase).toContain('30%');
      for (const opt of financeOptions) {
        expect(
          verifyEditedCandidate('优化集团税务筹划与采购成本。', opt.fusedBulletText, [opt.verifiedFactText]).passed
        ).toBe(true);
      }

      const clinicalSingle = computeQuantificationOptions('独立开展消化内镜微创手术。', {
        dimension: 'scale',
        mode: 'single-scale',
        metricLabel: '年均主刀手术量',
        singleValue: 180,
        unit: '台',
      });
      expect(clinicalSingle).toHaveLength(1);
      expect(clinicalSingle[0].metricPhrase).toContain('180 台');

      // Default cost meta is no longer hardcoded to bundle MB
      expect(QUANT_DIMENSION_META.cost.defaultMetricLabel).not.toContain('包体积');
      expect(QUANT_DIMENSION_META.cost.defaultUnit).not.toBe('MB');
      expect(getQuantDimensionMeta('cost', 'frontend').defaultUnit).toBe('MB');
      expect(getQuantDimensionMeta('cost', 'general-function').defaultUnit).toBe('万元');
    });

    it('provides non-tech campus presets and isolates tech benchmark presets (P99/QPS/coverage/bundle) to tech roles', () => {
      expect(CAMPUS_PROXY_PRESETS.length).toBeGreaterThan(4);

      const techPresets = getCampusProxyPresetsForRole('backend');
      expect(techPresets.some((p) => p.unit === 'QPS')).toBe(true);

      for (const [roleCategory, sub] of [
        ['general-business', 'healthcare-clinical'],
        ['general-business', 'education-training'],
        ['general-business', 'manufacturing-eng'],
        ['general-function', 'finance-audit'],
        ['operations', 'content-community'],
      ] as Array<[RoleCategory, string]>) {
        const presets = getCampusProxyPresetsForRole(roleCategory, sub);
        expect(presets.length).toBeGreaterThan(0);
        const joined = presets.map((p) => `${p.label} ${p.metricLabel} ${p.unit}`).join(' ');
        expect(joined, `${roleCategory}/${sub}`).not.toMatch(/QPS|P99|单测覆盖率|包体积/);
      }
    });
  });

  describe('6. resumeOptimizer: non-tech campus hints & anti-internet-jargon prompt guard', () => {
    it('routes campus offline KPI hints by roleCategory and injects anti-jargon guardrail for non-tech BYOK prompts', () => {
      const eduCampusSug = buildLocalDeterministicRewriteSuggestion({
        bulletText: '协助开展中学语文试讲与日常教案整理工作。',
        targetProfile: {
          ...DEFAULT_TARGET_PROFILE,
          careerStage: 'campus-grad',
          roleCategory: 'general-business',
          roleSubcategory: 'education-training',
        },
      });
      expect(eduCampusSug.missingMetricHint).toBeTruthy();
      expect(eduCampusSug.missingMetricHint).not.toMatch(/QPS|代码覆盖率/);
      expect(eduCampusSug.missingMetricHint).toMatch(/课时|教案|优秀率/);

      const techCampusSug = buildLocalDeterministicRewriteSuggestion({
        bulletText: '协助开展接口压测与后台开发工作。',
        targetProfile: {
          ...DEFAULT_TARGET_PROFILE,
          careerStage: 'campus-grad',
          roleCategory: 'backend',
        },
      });
      expect(techCampusSug.missingMetricHint).toMatch(/QPS|代码覆盖率/);

      // Non-tech BYOK prompt includes anti-jargon guard and no tech LCP/P99/缓存 examples
      const nonTechPrompt = buildSingleBulletPrompts({
        bulletText: '负责消化内科日常查房与病例整理工作。',
        contextTitle: '某三甲医院 · 主治医师',
        techStack: [],
        targetRole: '消化内科主治医师',
        targetJd: '',
        framework: 'STAR',
        locale: 'zh-CN',
        targetProfile: {
          ...DEFAULT_TARGET_PROFILE,
          roleCategory: 'general-business',
          roleSubcategory: 'healthcare-clinical',
          roleLevel: 'senior',
        },
      });
      expect(nonTechPrompt.systemPrompt).toContain('行业文风守卫');
      expect(nonTechPrompt.systemPrompt).not.toMatch(/LCP 由 3\.4s|P99 控制在 45ms|多级缓存|SLA 达 99\.99%/);
    });

    it('never bypasses jsonExtractor ambiguity or <think> rejections via secondary regex fence fallback while preserving single JSON and <think> compatibility', () => {
      // Single bare JSON, single fenced JSON with prose braces, and <think> + single fenced JSON all keep working
      expect(extractJsonObjectFromText('Here is JSON:\n{"ok": true}\nDone.')).toEqual({ ok: true });
      expect(
        extractJsonObjectFromText('Here is my answer {\n```json\n{"ok": true}\n```\nDone.')
      ).toEqual({ ok: true });
      expect(
        extractJsonObjectFromText('<think>draft {"a": 1}</think>\n```json\n{"ok": true}\n```')
      ).toEqual({ ok: true });

      // Fenced JSON exclusively inside <think> must be rejected (no secondary raw regex bypass)
      expect(() =>
        extractJsonObjectFromText('<think>\n```json\n{"draft": true}\n```\n</think>')
      ).toThrow();

      // Disallowed control token outside a single fence must be rejected when control stripping is off
      expect(() =>
        extractJsonObjectFromText('<|endoftext|>\n```json\n{"ok": true}\n```', {
          allowDeepSeekControlTokenStrip: false,
        })
      ).toThrow();

      // When extractBalancedJsonObject rejects ambiguous bare+fenced candidates (returning null or throwing),
      // extractJsonObjectFromText MUST NOT perform a secondary fence fallback bypass
      const ambiguousPayload = '{"first": 1}\n```json\n{"second": 2}\n```';
      const nullSpy = vi.spyOn(jsonExtractor, 'extractBalancedJsonObject').mockReturnValueOnce(null);
      expect(() => extractJsonObjectFromText(ambiguousPayload)).toThrow();
      expect(nullSpy).toHaveBeenCalledTimes(1);
      nullSpy.mockRestore();

      const errSpy = vi
        .spyOn(jsonExtractor, 'extractBalancedJsonObject')
        .mockImplementationOnce(() => {
          throw new Error('Ambiguous JSON candidates');
        });
      expect(() => extractJsonObjectFromText(ambiguousPayload)).toThrow('Ambiguous JSON candidates');
      expect(errSpy).toHaveBeenCalledTimes(1);
      errSpy.mockRestore();
    });
  });

  describe('7. interviewPrepEngine: civil-service anonymous redline, de-coderized upgrade packs, advisory payload & non-tech offline probes', () => {
    it('enforces anonymous structured-interview redline (no real name, no 贵司) for civil-service/SOE candidates', () => {
      const civilDoc = cloneBaseDoc();
      civilDoc.basics.fullName = '王明月';
      civilDoc.targetRole = '省直机关选调生 / 央企党建综合文字岗';
      civilDoc.targetJd = '中共党员，熟悉公文写作、党建宣传与综合文字工作，通过结构化面试录用。';
      civilDoc.basics.headline = '马克思主义理论应届硕士';
      civilDoc.basics.summary = '曾任院研究生党支部书记，擅长党建综合文字与专题调研。';
      civilDoc.targetProfile = {
        ...DEFAULT_TARGET_PROFILE,
        careerStage: 'campus-grad',
        roleCategory: 'general-business',
        roleSubcategory: 'cross-industry-pro',
      };
      civilDoc.experience = [
        {
          ...civilDoc.experience[0],
          company: '某央企集团党委工作部',
          role: '党建实习生',
          techStack: [],
          bullets: [{ id: 'civ-1', text: '协助起草年度民主生活会与巡视整改专题简报 18 篇。' }],
        },
      ];
      civilDoc.projects = [];

      const pack = buildLocalInterviewPrepPack(civilDoc);
      expect(pack.pitch1Min).toContain('各位考官好');
      expect(pack.pitch1Min).toContain('X号考生');
      expect(pack.pitch1Min).toContain('贵单位');
      expect(pack.pitch1Min).not.toContain('王明月');
      expect(pack.pitch1Min).not.toContain('我叫');
      expect(pack.pitch1Min).not.toContain('贵司');

      expect(pack.pitch3Min).toContain('各位考官好');
      expect(pack.pitch3Min).toContain('X号考生');
      expect(pack.pitch3Min).toContain('贵单位');
      expect(pack.pitch3Min).not.toContain('王明月');
      expect(pack.pitch3Min).not.toContain('我叫');
      expect(pack.pitch3Min).not.toContain('贵司');
    });

    it('provides zero-hallucination, domain-appropriate upgrade examples for every non-tech roleCategory and roleLevel', () => {
      // Optional 2nd parameter defaults cleanly
      const defaultPack = getRoleLevelUpgradeExamples('senior');
      expect(defaultPack.roleCategory).toBe('backend');

      const levels: RoleLevel[] = ['intern', 'junior', 'mid', 'senior', 'staff-lead', 'director-exec'];
      const nonTechCategories: RoleCategory[] = [
        'general-function',
        'general-business',
        'product',
        'operations',
        'design',
        'management',
      ];
      for (const cat of nonTechCategories) {
        for (const level of levels) {
          const pack = getRoleLevelUpgradeExamples(level, cat);
          expect(pack.promptSnippet.length, `${cat}/${level}`).toBeLessThan(800);
          expect(pack.promptSnippet, `${cat}/${level}`).not.toMatch(/LCP|P99|多级缓存|SLA 达 99\.99%|组件库/);
          const guard = verifyEditedCandidate(pack.antiExample, pack.upgradedExample);
          expect(
            guard.passed,
            `${cat}/${level}: ${guard.warnings.map((w) => w.message).join('; ')}`
          ).toBe(true);
        }
      }
    });

    it('passes certifications and customSections into read-only advisory consult payload', async () => {
      const doc = cloneBaseDoc();
      doc.targetRole = '高校特聘副研究员';
      doc.targetProfile = { ...DEFAULT_TARGET_PROFILE, roleCategory: 'general-business' };
      doc.certifications = ['国家执业医师资格证', 'ICH-GCP 认证'];
      doc.customSections = [
        {
          id: 'cs-pubs',
          title: '代表性学术论文',
          items: ['一作发表 Nature Energy (IF 49.7) 钙钛矿稳定性研究论文 1 篇'],
        },
      ];

      let capturedUser = '';
      let capturedSystem = '';
      const mockFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}'));
        capturedSystem = String(body.messages?.[0]?.content || '');
        capturedUser = String(body.messages?.[1]?.content || '');
        return new Response(
          JSON.stringify({
            model: 'deepseek-flash',
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    diagnosisSummary: '具备突出学术发表与执业资质基础，建议将代表论文前置展示。',
                    jdGapBreakdown: [],
                    roleLevelUpgradeStrategy: ['结合代表论文影响因子与基金编号强化首屏学术定位'],
                    rewritePriorities: [
                      {
                        target: '代表性学术论文',
                        why: '高校教职首屏核心资产',
                        direction: '标明一作位次、期刊分区与代表成果转化',
                      },
                    ],
                    directAnswer: '',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      });

      await runAdvisoryConsultWithByok({
        config: { ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-test-advisory' },
        doc,
        fetchImpl: mockFetch as unknown as typeof fetch,
      });

      expect(capturedUser).toContain('国家执业医师资格证');
      expect(capturedUser).toContain('代表性学术论文');
      expect(capturedUser).toContain('Nature Energy');
      expect(capturedSystem).not.toMatch(/LCP 由 3\.4s|P99 控制在 45ms|多级缓存/);
    });

    it('strips coder jargon from non-tech contextual follow-ups and offline interview pressure questions', () => {
      const financeDoc = cloneBaseDoc();
      financeDoc.targetRole = '财务分析主管';
      financeDoc.targetJd = '任职要求：具备 CPA 证书，精通合并报表、全面预算管理与税务合规。';
      financeDoc.basics.headline = '财务分析主管';
      financeDoc.basics.summary = '具备 7 年集团合并报表与税务筹划经验。';
      financeDoc.targetProfile = {
        ...DEFAULT_TARGET_PROFILE,
        careerStage: 'career-gap',
        roleCategory: 'general-function',
        roleSubcategory: 'finance-audit',
        roleLevel: 'staff-lead',
      };
      financeDoc.experience = [
        {
          ...financeDoc.experience[0],
          company: '华泰实业集团',
          role: '财务主管',
          startDate: '2020.03',
          endDate: '2025.04',
          techStack: [],
          bullets: [
            { id: 'fin-1', text: '负责季度预算核对与内部报表汇总工作。' },
            { id: 'fin-2', text: '优化月度对账台账流程，将结账周期由 5 天缩短至 2 天。', methodologyTag: 'XYZ' },
          ],
        },
      ];
      financeDoc.projects = [];
      financeDoc.certifications = [];

      const followUps = buildContextualFollowUpQuestions(financeDoc);
      const joinedFollowUps = followUps.map((q) => `${q.question} ${q.placeholder}`).join(' ');
      expect(joinedFollowUps).not.toMatch(/状态机|代码评审|开源工具|高并发|前端小组/);

      const offlinePack = buildLocalInterviewPrepPack(financeDoc);
      const joinedQuestions = offlinePack.pressureQuestions
        .map(
          (q) =>
            `${q.question} ${q.whyAsked} ${q.starAnswerFramework.situationTask} ${q.starAnswerFramework.action} ${q.starAnswerFramework.result} ${q.followUpProbes.join(' ')} ${q.redFlagsToAvoid.join(' ')}`
        )
        .join(' ');
      expect(joinedQuestions).not.toMatch(/监控\/日志|平均值 vs P99|技术债|模块解耦|线上高并发/);
      expect(joinedQuestions).not.toMatch(/复盘|闭环|抓手|沉淀|赋能/);
      expect(joinedFollowUps).not.toMatch(/复盘|闭环|抓手|沉淀|赋能/);
      expect(`${offlinePack.pitch1Min} ${offlinePack.pitch3Min}`).not.toMatch(/复盘|闭环|抓手|沉淀|赋能/);
    });
  });

  describe('8. P0 Round-2 Blind-Review Regression Hardening (Public-Sector Anonymity, CareerProfiles, Audit Contract, Skim & Optimizer)', () => {
    it('enforces public-sector anonymous mode across hospitals, tax/law enforcement, counselors & 军队文职, scrubs real name/school in offline & BYOK pitches, and never misfires on private-sector or vendor roles', async () => {
      // 1) Coverage: hospital physician, tax law-enforcement, university counselor, and minimal "军队文职"
      const publicSectorCases = [
        { label: '公立医院医师', targetRole: '市第一人民医院临床住院医师', headline: '临床住院医师', targetJd: '' },
        { label: '税务局行政执法员', targetRole: '国家税务总局海淀区税务局一级行政执法员', headline: '财税合规专员', targetJd: '' },
        { label: '高校辅导员', targetRole: '山东大学专职辅导员', headline: '思政教育硕士', targetJd: '' },
        { label: '仅写军队文职', targetRole: '军队文职', headline: '综合管理', targetJd: '' },
      ];

      for (const tc of publicSectorCases) {
        const doc = cloneBaseDoc();
        doc.basics.fullName = '王 明月';
        doc.targetRole = tc.targetRole;
        doc.basics.headline = tc.headline;
        doc.targetJd = tc.targetJd;
        doc.basics.summary = '我是王明月，毕业于山东大学法学院，长期参与社区基层治理调研。';
        doc.education = [
          {
            ...doc.education[0],
            school: '山东大学',
            degree: '硕士',
            major: '法学',
          },
        ];
        doc.experience = [
          {
            ...doc.experience[0],
            company: '济南市历下区基层服务站',
            role: '助理专员',
            techStack: [],
            bullets: [{ id: 'pub-1', text: '本人王明月在山东大学调研队期间整理基层案例 45 份。' }],
          },
        ];
        doc.projects = [];
        doc.customSections = [];

        expect(isPublicSectorInterviewContext(doc), tc.label).toBe(true);
        const pack = buildLocalInterviewPrepPack(doc);
        expect(pack.pitch1Min, `${tc.label} pitch1Min`).toContain('各位考官好');
        expect(pack.pitch1Min, `${tc.label} pitch1Min`).toContain('X号考生');
        expect(pack.pitch1Min, `${tc.label} pitch1Min`).not.toContain('王明月');
        expect(pack.pitch1Min, `${tc.label} pitch1Min`).not.toContain('山东大学');
        expect(pack.pitch1Min, `${tc.label} pitch1Min`).not.toContain('我叫');
        expect(pack.pitch1Min, `${tc.label} pitch1Min`).not.toContain('贵司');

        expect(pack.pitch3Min, `${tc.label} pitch3Min`).toContain('各位考官好');
        expect(pack.pitch3Min, `${tc.label} pitch3Min`).toContain('X号考生');
        expect(pack.pitch3Min, `${tc.label} pitch3Min`).not.toContain('王明月');
        expect(pack.pitch3Min, `${tc.label} pitch3Min`).not.toContain('山东大学');
        expect(pack.pitch3Min, `${tc.label} pitch3Min`).not.toContain('我是王明月');
        expect(pack.pitch3Min, `${tc.label} pitch3Min`).not.toContain('贵司');
        expect(pack.pitch3Min, `${tc.label} pitch3Min`).toContain('某高校');
      }

      // 2) BYOK path: masks school & name on input side AND scrubs disobedient LLM output
      const byokPublicDoc = cloneBaseDoc();
      byokPublicDoc.basics.fullName = '王 明月';
      byokPublicDoc.targetRole = '省直机关选调生';
      byokPublicDoc.basics.headline = '选调生候选人';
      byokPublicDoc.basics.summary = '我是王明月，毕业于山东大学法学院，长期参与社区基层治理调研。';
      byokPublicDoc.targetJd = '省直机关选调生招录，结构化面试考查基层治理与公文写作能力。';
      byokPublicDoc.education = [
        { ...byokPublicDoc.education[0], school: '山东大学', degree: '硕士', major: '法学' },
      ];
      byokPublicDoc.experience = [
        {
          ...byokPublicDoc.experience[0],
          company: '历下区街道办',
          role: '综合科实习生',
          techStack: [],
          bullets: [{ id: 'byok-pub-1', text: '起草基层社区网格化治理调研简报 12 篇。' }],
        },
      ];
      byokPublicDoc.projects = [];

      let capturedUserPrompt = '';
      const mockByokFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}'));
        capturedUserPrompt = String(body.messages?.[1]?.content || '');
        return new Response(
          JSON.stringify({
            model: 'deepseek-chat',
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    pitch1Min: '面试官您好，我叫王明月，毕业于山东大学，报考省直机关选调生，期待加入贵司。',
                    pitch3Min: '各位考官好，本人王明月毕业于山东大学法学院，长期深耕基层社区网格化治理与公文调研，希望服务贵司并踏实履职。',
                    pressureQuestions: [
                      {
                        id: 'q-1',
                        category: 'behavioral',
                        question: '面对突发社区群众投诉，你会如何优先排序并协调各方处置？',
                        whyAsked: '考察结构化应急处置与群众沟通能力。',
                        starAnswerFramework: {
                          situationTask: '交代基层应急场景与核心矛盾。',
                          action: '说明情绪安抚、核实诉求与联动处理的步骤。',
                          result: '总结群众满意度与后续预防举措。',
                        },
                        followUpProbes: ['若投诉方拒绝沟通怎么办？', '如何防止类似问题反复发生？'],
                        redFlagsToAvoid: ['切忌推诿扯皮或空喊口号'],
                        linkedSource: '综合科实习生',
                      },
                      {
                        id: 'q-2',
                        category: 'weakness',
                        question: '基层工作中如何平衡临时紧急任务与常规材料撰写？',
                        whyAsked: '评估统筹协调与抗压能力。',
                        starAnswerFramework: {
                          situationTask: '说明多任务并行约束。',
                          action: '阐述轻重缓急分类与节点汇报。',
                          result: '给出按期保质交付案例。',
                        },
                        followUpProbes: ['若上级临时更改口径如何处理？', '如何保证材料零差错？'],
                        redFlagsToAvoid: ['只强调加班不讲方法'],
                        linkedSource: '综合科实习生',
                      },
                      {
                        id: 'q-3',
                        category: 'architecture-depth',
                        question: '在整理基层社区网格化治理调研简报时，你是如何验证一线数据真实性的？',
                        whyAsked: '核验调研严谨性与实务落地细节。',
                        starAnswerFramework: {
                          situationTask: '交代调研样本与访谈背景。',
                          action: '说明交叉核验台账与入户走访方法。',
                          result: '给出简报采纳及后续整改成效。',
                        },
                        followUpProbes: ['不同部门口径不一致怎么处理？', '如何确保建议可落地？'],
                        redFlagsToAvoid: ['只停留在书面汇总不接触一线'],
                        linkedSource: '综合科实习生',
                      },
                    ],
                    keywordDefenseNotes: [],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      });

      const byokPack = await generateInterviewPrepPackWithByok({
        config: { ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-test-public-anon' },
        doc: byokPublicDoc,
        fetchImpl: mockByokFetch as unknown as typeof fetch,
      });
      expect(capturedUserPrompt).not.toContain('王明月');
      expect(capturedUserPrompt).not.toContain('王 明月');
      expect(capturedUserPrompt).not.toContain('山东大学');
      expect(byokPack.pitch1Min).not.toContain('王明月');
      expect(byokPack.pitch1Min).not.toContain('山东大学');
      expect(byokPack.pitch1Min).not.toContain('贵司');
      expect(byokPack.pitch1Min).toContain('贵单位');
      expect(byokPack.pitch3Min).not.toContain('王明月');
      expect(byokPack.pitch3Min).not.toContain('山东大学');
      expect(byokPack.pitch3Min).not.toContain('贵司');
      expect(byokPack.pitch3Min).toContain('某高校');

      // 3) Negative control: ByteDance frontend candidate with historical party-branch & gov-outsourcing background MUST NOT trigger anonymous mode
      const bytedanceDoc = cloneBaseDoc();
      bytedanceDoc.basics.fullName = '张辰';
      bytedanceDoc.targetRole = '字节跳动高级前端工程师';
      bytedanceDoc.basics.headline = '高级前端工程师';
      bytedanceDoc.targetJd = '负责抖音电商核心增长中台前端架构研发，精通 React 与 TypeScript。';
      bytedanceDoc.basics.summary = '曾在大学担任学生党支部宣传委员，具备 5 年大型电商前端研发经验。';
      bytedanceDoc.targetProfile = { ...DEFAULT_TARGET_PROFILE, roleCategory: 'frontend', roleLevel: 'senior' };
      bytedanceDoc.experience = [
        {
          ...bytedanceDoc.experience[0],
          company: '某政务云外包服务商',
          role: '高级前端开发工程师',
          department: '政务业务部',
          bullets: [{ id: 'bd-1', text: '重构高频表单渲染链路，将首屏 LCP 由 2.8s 降至 1.1s。' }],
        },
      ];
      bytedanceDoc.customSections = [
        {
          id: 'cs-campus',
          title: '校园经历',
          items: ['计算机学院学生党支部宣传委员'],
        },
      ];
      expect(isPublicSectorInterviewContext(bytedanceDoc)).toBe(false);
      const bdPack = buildLocalInterviewPrepPack(bytedanceDoc);
      expect(bdPack.pitch1Min).toContain('面试官您好');
      expect(bdPack.pitch1Min).toContain('我叫张辰');
      expect(bdPack.pitch1Min).not.toContain('各位考官好');
      expect(bdPack.pitch1Min).not.toContain('X号考生');

      // 4) Negative control: private vendor/commercial ToG solution architect MUST NOT trigger anonymous mode
      const vendorToGDoc = cloneBaseDoc();
      vendorToGDoc.basics.fullName = '刘洋';
      vendorToGDoc.targetRole = '政务云解决方案架构师';
      vendorToGDoc.basics.headline = '政企大客户解决方案专家';
      vendorToGDoc.targetJd = '负责面向国企客户与政府客户的 ToG 解决方案交付、售前咨询与商机拓展。';
      expect(isPublicSectorInterviewContext(vendorToGDoc)).toBe(false);
    });

    it('keeps all offline interview prompts, pitches, upgrade guides & follow-up questions completely free of banned buzzwords (复盘/闭环/抓手/沉淀/赋能)', () => {
      const bannedBuzzwords = /复盘|闭环|抓手|沉淀|赋能/;
      const levels: RoleLevel[] = ['intern', 'junior', 'mid', 'senior', 'staff-lead', 'director-exec'];
      const categories: RoleCategory[] = [
        'backend',
        'frontend',
        'ai-algorithm',
        'product',
        'design',
        'operations',
        'management',
        'general-function',
        'general-business',
      ];

      for (const cat of categories) {
        for (const level of levels) {
          const guide = getRoleLevelUpgradeExamples(level, cat);
          const combined = `${guide.elevationFocus} ${guide.antiExample} ${guide.upgradedExample} ${guide.promptSnippet}`;
          expect(combined, `upgradeGuide ${cat}/${level}`).not.toMatch(bannedBuzzwords);
        }
      }

      // Check tech, non-tech, public-sector, and minimal empty-experience offline packs
      const sampleDocs: Array<{ label: string; doc: ResumeDocument }> = [
        { label: 'tech-default', doc: cloneBaseDoc() },
        {
          label: 'minimal-empty',
          doc: (() => {
            const d = cloneBaseDoc();
            d.experience = [];
            d.projects = [];
            d.basics.summary = '具备基础业务执行能力。';
            return d;
          })(),
        },
        {
          label: 'public-sector',
          doc: (() => {
            const d = cloneBaseDoc();
            d.targetRole = '军队文职';
            d.targetProfile = { ...DEFAULT_TARGET_PROFILE, roleCategory: 'general-business' };
            d.experience = [
              {
                ...d.experience[0],
                company: '某单位',
                role: '综合科员',
                techStack: [],
                bullets: [{ id: 'min-1', text: '承担公文流转与日常资料归档工作。' }],
              },
            ];
            d.projects = [];
            return d;
          })(),
        },
      ];

      for (const { label, doc } of sampleDocs) {
        const followUps = buildContextualFollowUpQuestions(doc);
        const followUpText = followUps.map((q) => `${q.question} ${q.placeholder} ${q.hint}`).join(' ');
        expect(followUpText, `followUps:${label}`).not.toMatch(bannedBuzzwords);

        const pack = buildLocalInterviewPrepPack(doc);
        const packText = [
          pack.pitch1Min,
          pack.pitch3Min,
          ...pack.pressureQuestions.flatMap((q) => [
            q.question,
            q.whyAsked,
            q.starAnswerFramework.situationTask,
            q.starAnswerFramework.action,
            q.starAnswerFramework.result,
            ...q.followUpProbes,
            ...q.redFlagsToAvoid,
          ]),
        ].join(' ');
        expect(packText, `offlinePack:${label}`).not.toMatch(bannedBuzzwords);
      }
    });

    it('fixes careerProfiles present-end variants (目前在职/迄今), half-year YoE parsing (半年/4年半), and medical title hierarchy (主任医师 >= 主管护师)', () => {
      // 1) Ongoing present-end tokens never misclassify as unemployed-immediate
      for (const endDate of ['目前在职', '迄今', '截至目前', '仍在职', '至 今', 'currently', 'up to now']) {
        const inferred = inferTargetProfileFromContent({
          headline: '后端工程师',
          yearsOfExperience: '4年半',
          experienceDates: [{ startDate: '2021.07', endDate, employmentType: 'full-time' }],
          educationEndYear: 2021,
        });
        expect(inferred.careerStage, `endDate=${endDate}`).toBe('employed-active');
      }

      // Unparseable non-empty endDate without explicit resignation words defaults to employed-active
      const unknownOngoing = inferTargetProfileFromContent({
        headline: 'Java 工程师',
        yearsOfExperience: '5年',
        experienceDates: [{ startDate: '2021.03', endDate: '在岗中', employmentType: 'full-time' }],
      });
      expect(unknownOngoing.careerStage).toBe('employed-active');

      // Explicit resignation signal with unparseable endDate still classifies as unemployed-immediate
      const explicitLeft = inferTargetProfileFromContent({
        headline: 'Java 工程师',
        summary: '已离职，随时到岗。',
        yearsOfExperience: '5年',
        experienceDates: [{ startDate: '2021.03', endDate: '近期离职', employmentType: 'full-time' }],
      });
      expect(explicitLeft.careerStage).toBe('unemployed-immediate');

      // 2) Half-year YoE parsing preserves 0.5 precision
      expect(parseExplicitYearsOfExperience('半年')).toBe(0.5);
      expect(parseExplicitYearsOfExperience('半载')).toBe(0.5);
      expect(parseExplicitYearsOfExperience('4年半')).toBe(4.5);
      expect(parseExplicitYearsOfExperience('四年半')).toBe(4.5);
      expect(parseExplicitYearsOfExperience('一年半')).toBe(1.5);
      expect(parseExplicitYearsOfExperience('', '具备半年临床护理经验')).toBe(0.5);
      expect(parseExplicitYearsOfExperience('', '具备四年半后端开发经验')).toBe(4.5);

      const halfYearProfile = inferTargetProfileFromContent({
        headline: '前端工程师',
        yearsOfExperience: '半年',
      });
      expect(halfYearProfile.roleLevel).toBe('junior');

      const fourAndHalfProfile = inferTargetProfileFromContent({
        headline: '后端工程师',
        yearsOfExperience: '4年半',
      });
      expect(fourAndHalfProfile.roleLevel).toBe('mid');

      // 3) Medical professional title hierarchy: 主任医师 (正高) >= 副主任医师 (副高) >= 主管护师 (中级)
      const levelOrder: Record<RoleLevel, number> = {
        intern: 0,
        junior: 1,
        mid: 2,
        senior: 3,
        'staff-lead': 4,
        'director-exec': 5,
      };
      const chiefPhysician = inferTargetProfileFromContent({
        headline: '心内科主任医师',
        summary: '三级甲等医院心内科临床与科研工作。',
      });
      const associateChiefPhysician = inferTargetProfileFromContent({
        headline: '心内科副主任医师',
        summary: '三级甲等医院心内科临床工作。',
      });
      const nurseInCharge = inferTargetProfileFromContent({
        headline: '主管护师',
        summary: '重症监护室临床护理工作。',
      });
      const chiefNurse = inferTargetProfileFromContent({
        headline: '主任护师',
      });
      const seniorTitle = inferTargetProfileFromContent({
        headline: '正高级工程师',
      });

      expect(chiefPhysician.roleCategory).toBe('general-business');
      expect(chiefPhysician.roleSubcategory).toBe('healthcare-clinical');
      expect(chiefPhysician.roleLevel).toBe('director-exec');
      expect(chiefNurse.roleLevel).toBe('director-exec');
      expect(seniorTitle.roleLevel).toBe('director-exec');
      expect(associateChiefPhysician.roleLevel).toBe('staff-lead');
      expect(levelOrder[chiefPhysician.roleLevel]).toBeGreaterThanOrEqual(levelOrder[associateChiefPhysician.roleLevel]);
      expect(levelOrder[chiefPhysician.roleLevel]).toBeGreaterThanOrEqual(levelOrder[nurseInCharge.roleLevel]);
      expect(levelOrder[associateChiefPhysician.roleLevel]).toBeGreaterThanOrEqual(levelOrder[nurseInCharge.roleLevel]);
    });

    it.each(['目前在职', '迄今', '截至目前', '仍在职', '至 今', 'currently', 'up to now'])('用「%s」计算连续全职工龄并保持在职状态', (endDate) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 11, 3));
      const doc = cloneBaseDoc();
      doc.targetProfile = { ...DEFAULT_TARGET_PROFILE, careerStage: 'employed-active' };
      doc.basics.yearsOfExperience = '';
      doc.targetJd = '要求 4 年以上后端开发经验，熟悉 Go。';
      const entry = { ...doc.experience[0], employmentType: 'full-time' as const, role: '后端开发工程师' };
      doc.experience = [
        { ...entry, id: 'ongoing', startDate: '2023.07', endDate },
        { ...entry, id: 'previous', startDate: '2021.07', endDate: '2023.06' },
      ];
      expect(normalizeDateToken(endDate)).toBe('至今');
      expect(analyzeJdGapWithMaster({ currentDoc: doc }).tieredJd?.hardGates)
        .toContainEqual(expect.objectContaining({ kind: 'years', resumeStatus: 'matched' }));
      expect(auditResumeDocument(doc).actionableChecklist.map(({ id }) => id)).not.toContain('stage-employed-date-mismatch');
    });

    it('JD 差距与审计同时保留含非资质否定词的七项实证', () => {
      const doc = cloneBaseDoc();
      doc.targetJd = '要求精通 Go、Kafka、PostgreSQL、Redis、PyTorch、Serverless，熟悉无菌操作。';
      doc.targetProfile = { ...DEFAULT_TARGET_PROFILE, roleCategory: 'general-function' };
      doc.basics.summary = '';
      doc.basics.headline = '';
      doc.education = [];
      doc.projects = [];
      doc.certifications = [];
      doc.customSections = [];
      doc.experience = [{ ...doc.experience[0], company: '云岫科技', role: '研发工程师', techStack: [], bullets: [
        '使用 Go 与 Kafka 重构实时计费引擎（预计全年节省算力成本 120 万）',
        'Achieved no data loss during PostgreSQL cluster migration',
        'Built a candidate recall service with PyTorch handling 50k pending requests',
      ].map((text, index) => ({ id: `keyword-${index}`, text })) }];
      doc.skills = [{ id: 'skill-keywords', category: '技能', items: [
        '非关系型数据库 (Redis, MongoDB)', '无服务器架构 (Serverless)', '无菌操作',
      ] }];
      const expected = ['Go', 'Kafka', 'PostgreSQL', 'Redis', 'PyTorch', 'Serverless', '无菌'].sort();
      expect(analyzeJdGapWithMaster({ currentDoc: doc }).matchedKeywords.sort()).toEqual(expected);
      expect(auditResumeDocument(doc).jdMatch.matchedKeywords.sort()).toEqual(expected);
    });

    it('preserves case-sensitive C/TS/Node experience proof, detects 17-char short Chinese JD as low-coverage, classifies block-level nice-to-have Rust, and strips non-held/pending CPA certs in resumeAuditEngine', () => {
      // 1) Case-sensitive C / TS / Node experience-proven contract
      const embeddedDoc = cloneBaseDoc();
      embeddedDoc.targetRole = '嵌入式与上位机开发工程师';
      embeddedDoc.targetProfile = { ...DEFAULT_TARGET_PROFILE, roleCategory: 'backend', roleLevel: 'senior' };
      embeddedDoc.targetJd = '岗位要求：精通 C 语言开发，熟悉 TypeScript 与 Node 构建上位机工具。';
      embeddedDoc.basics.headline = '嵌入式与上位机工程师';
      embeddedDoc.basics.summary = '专注底层驱动与上位机工具链研发。';
      embeddedDoc.skills = [];
      embeddedDoc.projects = [];
      embeddedDoc.certifications = [];
      embeddedDoc.experience = [
        {
          ...embeddedDoc.experience[0],
          company: '智行电子',
          role: '软件工程师',
          techStack: [],
          bullets: [
            { id: 'emb-1', text: '基于 ARM Cortex-M 进行底层固件开发，使用 C 编写 CAN 总线驱动提升吞吐 35%。' },
            { id: 'emb-2', text: '使用 TS 与 Node 搭建自动化上位机压测流水线，耗时缩短 40%。' },
          ],
        },
      ];

      const embAudit = auditResumeDocument(embeddedDoc);
      const detailByLower = new Map(
        (embAudit.jdMatch.evidenceDetails ?? []).map((d) => [d.keyword.toLowerCase(), d])
      );
      expect(detailByLower.get('c')?.evidenceLevel).toBe('experience-proven');
      expect(detailByLower.get('typescript')?.evidenceLevel).toBe('experience-proven');
      expect(detailByLower.get('node')?.evidenceLevel).toBe('experience-proven');
      const tsHint = detailByLower.get('typescript')?.atsBracketHint;
      if (tsHint) {
        expect(tsHint).toContain('TS');
        expect(tsHint).not.toContain('「ts」');
      }

      // 2) 17-char short Chinese JD -> jd-low-coverage (not jd-empty) & score < 78
      const shortJdDoc = cloneBaseDoc();
      shortJdDoc.targetRole = '行政前台';
      shortJdDoc.targetProfile = { ...DEFAULT_TARGET_PROFILE, roleCategory: 'general-function' };
      shortJdDoc.targetJd = '招聘专职行政前台，形象好，熟练办公';
      expect(shortJdDoc.targetJd.length).toBe(17);
      const shortJdAudit = auditResumeDocument(shortJdDoc);
      expect(shortJdAudit.actionableChecklist.some((c) => c.id === 'jd-low-coverage')).toBe(true);
      expect(shortJdAudit.actionableChecklist.some((c) => c.id === 'jd-empty')).toBe(false);
      expect(shortJdAudit.dimensions.find((d) => d.key === 'jdAlignment')?.score).toBeLessThan(78);

      // 3) Block-level nice-to-have section ("加分项：\n1. 熟悉 Rust")
      const tieredJdDoc = cloneBaseDoc();
      tieredJdDoc.targetRole = '前端工程师';
      tieredJdDoc.targetProfile = { ...DEFAULT_TARGET_PROFILE, roleCategory: 'frontend' };
      tieredJdDoc.targetJd = '岗位要求：\n1. 精通 React 与 TypeScript\n加分项：\n1. 熟悉 Rust\n2. 熟悉 WebAssembly';
      const tieredAudit = auditResumeDocument(tieredJdDoc);
      expect(tieredAudit.jdMatch.niceToHaveKeywords.map((k) => k.toLowerCase())).toContain('rust');
      expect(tieredAudit.jdMatch.mustHaveKeywords.map((k) => k.toLowerCase())).not.toContain('rust');
      const rustDetail = tieredAudit.jdMatch.evidenceDetails?.find((d) => d.keyword.toLowerCase() === 'rust');
      expect(rustDetail?.tier).toBe('nice-to-have');

      // 4) Non-held / pending / in-training credentials must NOT match JD keywords
      const pendingCertDoc = cloneBaseDoc();
      pendingCertDoc.targetRole = '财务审计经理';
      pendingCertDoc.targetProfile = { ...DEFAULT_TARGET_PROFILE, roleCategory: 'general-function' };
      pendingCertDoc.targetJd = '任职要求：持有注册会计师（CPA）证书，具备住院医师规范化培训合格证，熟悉合并报表。';
      pendingCertDoc.basics.headline = '财务专员';
      pendingCertDoc.basics.summary = '目前尚在备考 CPA，执业医师资格未取得。';
      pendingCertDoc.skills = [{ id: 's-fin', category: '技能', items: ['合并报表'] }];
      pendingCertDoc.experience = [
        {
          ...pendingCertDoc.experience[0],
          techStack: [],
          bullets: [{ id: 'fin-b1', text: '参与月度合并报表整理与核对工作。' }],
        },
      ];
      pendingCertDoc.projects = [];
      pendingCertDoc.certifications = [
        '尚未取得注册会计师（CPA）证书',
        '住院医师规范化培训（在培，预计2027年取得规培证）',
        '注册会计师，报考中',
      ];
      const pendingCertAudit = auditResumeDocument(pendingCertDoc);
      expect(pendingCertAudit.jdMatch.matchedKeywords.map((k) => k.toLowerCase())).not.toContain('cpa');
      const cpaDetail = pendingCertAudit.jdMatch.evidenceDetails?.find((d) => d.keyword.toLowerCase() === 'cpa');
      expect(cpaDetail?.evidenceLevel).toBe('missing');

      // Affirmative clause paired with pending clause still credits held CPA
      const mixedCertDoc = structuredClone(pendingCertDoc);
      mixedCertDoc.certifications = ['已通过 CPA，正在备考 CFA'];
      const mixedAudit = auditResumeDocument(mixedCertDoc);
      expect(mixedAudit.jdMatch.matchedKeywords.map((k) => k.toLowerCase())).toContain('cpa');
    });

    it('prevents recruiterSkimEngine from counting 第1项, 1920x1080, K8s, 5G, and year ranges as top-fold metrics and aligns mixed-language lead extraction', () => {
      const noisyDoc = cloneBaseDoc();
      noisyDoc.targetRole = '行政与运维专员';
      noisyDoc.basics.headline = '行政与运维专员';
      noisyDoc.basics.summary = '2022至2024年负责日常行政与基础运维支持工作。';
      noisyDoc.experience = [
        {
          ...noisyDoc.experience[0],
          company: '宏达科技',
          role: '行政运维专员',
          techStack: [],
          bullets: [
            { id: 'n1', text: '负责第1项日常档案整理与台账归档工作。' },
            { id: 'n2', text: '完成 1920x1080 宣传展板排版校对与 4K 素材核对。' },
            { id: 'n3', text: '负责 K8s 集群日常巡检与 5G 基站设备故障登记。' },
          ],
        },
      ];
      noisyDoc.projects = [];
      noisyDoc.education = [];

      const skim = evaluateRecruiterSkimReadability(noisyDoc, auditResumeDocument(noisyDoc), {
        locale: 'zh-CN',
      });
      expect(skim.topFoldMetricTokens).toEqual([]);
      expect(skim.checks.find((c) => c.id === 'top-fold-metrics')?.status).toBe('fail');

      // Mixed Chinese sentence with heavy Latin tech terms stays Chinese in left-edge lead extraction
      const mixedDoc = cloneBaseDoc();
      mixedDoc.targetRole = '后端架构师';
      mixedDoc.basics.headline = '后端架构师';
      mixedDoc.experience = [
        {
          ...mixedDoc.experience[0],
          bullets: [
            { id: 'mix-1', text: '重构 SpringCloud Gateway + OAuth2.0 + JWT 网关鉴权，延迟降低 40%。' },
          ],
        },
      ];
      mixedDoc.projects = [];
      const mixedSkim = evaluateRecruiterSkimReadability(mixedDoc, auditResumeDocument(mixedDoc), {
        locale: 'zh-CN',
      });
      expect(mixedSkim.leftEdgeLeadStream[0]?.leadText).toBe('重构Spr');
    });

    it('grounds certifications (e.g. CPA) in resumeOptimizer summary auditing without false UNVERIFIED_SKILL_ADDED while still catching unheld skills', async () => {
      const cpaDoc = cloneBaseDoc();
      cpaDoc.targetRole = '高级财务经理';
      cpaDoc.targetJd = '任职要求：持有 CPA 证书，熟悉集团合并报表与预算管理。';
      cpaDoc.targetProfile = {
        ...DEFAULT_TARGET_PROFILE,
        roleCategory: 'general-function',
        roleSubcategory: 'finance-audit',
        roleLevel: 'senior',
      };
      cpaDoc.basics.headline = '高级财务经理';
      cpaDoc.basics.summary = '性格开朗，具备 8 年集团合并报表与全面预算管理经验。';
      cpaDoc.certifications = ['注册会计师（CPA）'];
      cpaDoc.skills = [{ id: 's-cpa', category: '专业能力', items: ['合并报表', '预算管理'] }];
      cpaDoc.experience = [
        {
          ...cpaDoc.experience[0],
          company: '中辰集团',
          role: '高级财务经理',
          techStack: [],
          bullets: [
            { id: 'cpa-b1', text: '优化 12 家子公司月度合并报表流程，将结账周期由 8 天缩短至 3 天。' },
          ],
        },
      ];
      cpaDoc.projects = [];

      // 1) BYOK batch optimization citing CPA from certifications in polishedSummary
      const mockFetch = vi.fn().mockImplementation(async () => {
        return new Response(
          JSON.stringify({
            model: 'deepseek-chat',
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    polishedSummary: '持有 CPA 资质，具备 8 年集团合并报表与全面预算管理经验，优化 12 家子公司月度合并报表流程并将结账周期由 8 天缩短至 3 天。',
                    summaryRationale: '前置 CPA 持证资质并提炼结账周期量化成果。',
                    bulletUpdates: [
                      {
                        bulletId: 'cpa-b1',
                        unchanged: true,
                        rewrittenText: '优化 12 家子公司月度合并报表流程，将结账周期由 8 天缩短至 3 天。',
                        frameworkApplied: 'XYZ',
                        rationale: '已包含量化指标与强动词，保持原文。',
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      });

      const byokResult = await optimizeFullResumeBatchWithByok({
        config: { ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-test-cpa-cert' },
        doc: cpaDoc,
        fetchImpl: mockFetch as unknown as typeof fetch,
      });
      expect(byokResult.summaryRiskWarningCodes).not.toContain('UNVERIFIED_SKILL_ADDED');
      expect(byokResult.summaryDefaultChecked).toBe(true);

      // 2) Negative control: without CPA anywhere in resume, summary inventing CPA STILL triggers UNVERIFIED_SKILL_ADDED
      const noCpaDoc = structuredClone(cpaDoc);
      noCpaDoc.id = 'resume-no-cpa-control';
      noCpaDoc.certifications = [];
      const noCpaResult = await optimizeFullResumeBatchWithByok({
        config: { ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-test-no-cpa-cert' },
        doc: noCpaDoc,
        fetchImpl: mockFetch as unknown as typeof fetch,
      });
      expect(noCpaResult.summaryRiskWarningCodes).toContain('UNVERIFIED_SKILL_ADDED');

      // 3) Offline local batch proposal passes doc & certifications cleanly
      const localResult = buildLocalBatchPolishProposal(cpaDoc);
      expect(localResult.summaryRiskWarningCodes).not.toContain('UNVERIFIED_SKILL_ADDED');
    });
  });
});
