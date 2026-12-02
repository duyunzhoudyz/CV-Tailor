import { describe, expect, it } from 'vitest';
import {
  InterviewPrepPackSchema,
  migrateResumeDocument,
  normalizeDateToken,
  parseDateToMonthIndex,
  type ResumeDocument,
} from '../core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import { auditAiBulletProposal } from '../methodology/aiRiskGuard';
import {
  deriveTailoredResumeFromQueueItem,
  parseBulkJdInput,
  runBatchJdAnalysis,
} from '../methodology/batchJdQueue';
import {
  ROLE_CATEGORY_PROFILES,
  getRoleCategoryProfile,
  inferTargetProfileFromContent,
} from '../methodology/careerProfiles';
import {
  buildContextualFollowUpQuestions,
  buildLocalInterviewPrepPack,
  selectHighRiskForcedKeywords,
} from '../methodology/interviewPrepEngine';
import {
  analyzeJdGapWithMaster,
  buildHighlightedSegments,
  containsBoundaryAwareKeyword,
  parseTieredJdRequirements,
} from '../methodology/jdGapAnalyzer';
import {
  BANNED_AI_BUZZWORDS,
  CONTRACT_STRONG_ACTION_VERBS,
  METRIC_PLACEHOLDER_REGEX,
  evaluateContractBullet,
  evaluateContractStrongLead,
  simulateBulletScoreDelta,
} from '../methodology/methodologyContract';
import {
  analyzeResumeProseTightening,
  replaceResumeOpeningVerb,
  tightenSingleBulletProse,
} from '../methodology/proseTightenerEngine';
import {
  STRONG_LEAD_VERBS,
  evaluateRecruiterSkimReadability,
} from '../methodology/recruiterSkimEngine';
import {
  auditResumeDocument,
  getMethodologySpecs,
} from '../methodology/resumeAuditEngine';
import {
  extractTechTermsFromText,
  matchTechTermWithDetail,
  matchesTechTerm,
  resolveTechSynonyms,
} from '../methodology/techLexicon';

function cloneDoc(doc: ResumeDocument = DEFAULT_RESUME_DOCUMENT): ResumeDocument {
  return structuredClone(doc);
}

describe('Wave 2 · W2-A Core Methodology Architecture Suite', () => {
  describe('1. Unified Methodology Contract & Pre-Adoption Score Gate', () => {
    it('purges banned buzzwords (沉淀/撬动) from strong lead verbs and rejects them as strong openings', () => {
      for (const banned of BANNED_AI_BUZZWORDS) {
        expect(CONTRACT_STRONG_ACTION_VERBS).not.toContain(banned);
        expect(STRONG_LEAD_VERBS).not.toContain(banned);
      }

      const doc = cloneDoc();
      doc.experience[0].bullets = [
        { id: 'buzz-1', text: '沉淀前端通用监控规范与日志标准，覆盖 12 个业务模块。' },
        { id: 'buzz-2', text: '撬动多端渠道自然流量增长，带动周活跃度提升 18%。' },
      ];
      doc.projects = [];

      const audit = auditResumeDocument(doc);
      const skim = evaluateRecruiterSkimReadability(doc, audit);
      expect(skim.leftEdgeLeadStream[0].isStrongLead).toBe(false);
      expect(skim.leftEdgeLeadStream[1].isStrongLead).toBe(false);
      expect(evaluateContractStrongLead('沉淀前端通用组件体系')).toBe(false);
      expect(evaluateContractStrongLead('撬动私域裂变流量')).toBe(false);

      // Introducing a banned buzzword into a clean bullet yields a negative simulated delta
      const deltaBuzz = simulateBulletScoreDelta(
        '构建跨产线前端组件规范，使页面交付耗时缩短 35%。',
        '沉淀跨产线前端组件闭环，使页面交付耗时缩短 35%。',
      );
      expect(deltaBuzz).toBeLessThan(0);
    });

    it('ensures every proseTightenerEngine synonym and widow-tightening candidate passes non-regression audit & skim checks', () => {
      const synonymPairs: ReadonlyArray<readonly [string, string, string]> = [
        ['负责', '告警平台架构升级，覆盖 8 个核心服务并将误报率降低 35%。', '推进'],
        ['设计', '故障自愈监控方案，覆盖 8 个核心服务并将恢复耗时缩短 40%。', '构建'],
        ['实现', '跨机房多活容灾链路，覆盖 8 个核心服务并保障 SLA 99.99%。', '落地'],
        ['治理', '核心接口慢查询与重复告警，覆盖 8 个服务使延迟下降 42%。', '优化'],
        ['维护', '生产应急值守与自动化回滚流程，连续 180 天零故障。', '保障'],
        ['攻克', '高并发分布式缓存一致性瓶颈，将峰值吞吐提升 65%。', '突破'],
      ];

      for (const [verb, rest, expectedAlt] of synonymPairs) {
        const before = `${verb}${rest}`;
        const after = replaceResumeOpeningVerb(before, expectedAlt);
        expect(after, `verb=${verb}`).toBe(`${expectedAlt}${rest}`);

        const beforeDoc = cloneDoc();
        beforeDoc.experience = [{ ...beforeDoc.experience[0], bullets: [{ id: 'b-test', text: before }] }];
        beforeDoc.projects = [];

        const afterDoc = cloneDoc(beforeDoc);
        afterDoc.experience[0].bullets[0].text = after!;

        const beforeAudit = auditResumeDocument(beforeDoc);
        const afterAudit = auditResumeDocument(afterDoc);
        expect(afterAudit.bulletDiagnostics[0].startsWithWeakVerb).toBe(false);
        expect(afterAudit.bulletDiagnostics[0].hasActionVerb).toBe(true);
        expect(afterAudit.bulletDiagnostics[0].score).toBeGreaterThanOrEqual(
          beforeAudit.bulletDiagnostics[0].score,
        );

        const afterSkim = evaluateRecruiterSkimReadability(afterDoc, afterAudit);
        expect(afterSkim.leftEdgeLeadStream[0].isStrongLead).toBe(true);
        expect(simulateBulletScoreDelta(before, after!)).toBeGreaterThanOrEqual(0);
      }

      // Collaborative scope (`参与落地` -> `协同落地`, never weak `配合落地`)
      const collabDoc = cloneDoc();
      collabDoc.experience = [
        {
          ...collabDoc.experience[0],
          bullets: [
            { id: 'c-1', text: '参与构建支付清算网关，覆盖 8 个核心接口并降低超时率 25%。' },
            { id: 'c-2', text: '参与落地自动化灰度回滚方案，覆盖 3 套集群并将止损时间压缩至 30s。' },
            { id: 'c-3', text: '参与攻坚大促订单热点过载瓶颈，使日均告警下降 40%。' },
            { id: 'c-4', text: '重构异步对账任务调度链路，使批处理耗时降低 52%。' },
          ],
        },
      ];
      collabDoc.projects = [];

      const report = analyzeResumeProseTightening(collabDoc);
      expect(report.repeatedVerbClusters).toHaveLength(1);
      const alts = report.repeatedVerbClusters[0].occurrences.map((o) => o.recommendedAlternatives);
      expect(alts).toEqual([['协同构建'], ['协同落地'], ['联合攻坚']]);
      for (const occ of report.repeatedVerbClusters[0].occurrences) {
        expect(occ.estimatedScoreDelta).toBeGreaterThanOrEqual(12);
      }

      const replacedCollab = replaceResumeOpeningVerb(collabDoc.experience[0].bullets[1].text, '协同落地')!;
      expect(replacedCollab.startsWith('协同落地')).toBe(true);
      expect(evaluateContractBullet(replacedCollab).startsWithWeakVerb).toBe(false);
      expect(evaluateContractBullet(replacedCollab).isStrongLead).toBe(true);

      // Widow tightening carries non-negative estimatedScoreDelta
      const widowDoc = cloneDoc();
      widowDoc.experience = [
        {
          ...widowDoc.experience[0],
          bullets: [
            {
              id: 'w-1',
              text: '在日常项目开发过程中主要负责对高并发订单查询接口进行了相关的重构工作，使 P99 延迟降低了 45%。',
            },
          ],
        },
      ];
      widowDoc.projects = [];
      const widowReport = analyzeResumeProseTightening(widowDoc, {
        measuredBulletLineMap: new Map([['w-1', { lines: 2, lastLineRatio: 0.12 }]]),
      });
      expect(widowReport.widowCandidates).toHaveLength(1);
      expect(widowReport.widowCandidates[0].estimatedScoreDelta).toBeGreaterThanOrEqual(20);
      expect(tightenSingleBulletProse(widowDoc.experience[0].bullets[0].text, 'zh-CN').tightenedText).toBe(
        '重构高并发订单查询接口，使 P99 延迟降低了 45%。',
      );
    });
  });

  describe('2. Symbol-Aware Tech Lexicon, ATS Synonyms & Full Evidence Parity', () => {
    it('preserves .NET, C++17, C#, Vue3 <-> Vue, Python3 <-> Python, ES6, HTTP2 and blocks C/Go/TS false positives', () => {
      const mixed = '精通Go与C++17，熟悉.NET、C#、Vue3、Python3、ES6与HTTP2网关开发';
      const extracted = extractTechTermsFromText(mixed, { roleCategory: 'backend', maxTerms: 20 });
      expect(extracted).toEqual(
        expect.arrayContaining(['Go', 'C++17', '.NET', 'C#', 'Vue3', 'Python3', 'ES6', 'HTTP2']),
      );

      // Version equivalence
      expect(matchesTechTerm('基于Vue3与Vite构建工作台', 'Vue')).toBe(true);
      expect(matchesTechTerm('熟练使用 Vue 3 开发组件库', 'Vue3')).toBe(true);
      expect(matchesTechTerm('仅维护过旧版 Vue 2 项目', 'Vue3')).toBe(false);
      expect(matchesTechTerm('使用Python3编写异步数据清洗管线', 'Python')).toBe(true);
      expect(matchesTechTerm('精通Go与C++17高性能网关', 'C++')).toBe(true);
      expect(matchesTechTerm('精通Go与C++17高性能网关', 'Go')).toBe(true);
      expect(matchesTechTerm('构建 React 19 流式工作台', 'React')).toBe(true);
      expect(matchesTechTerm('熟悉.NET企业级服务架构', '.NET')).toBe(true);
      expect(matchesTechTerm('联系邮箱 admin@example.net', '.NET')).toBe(false);

      // Strict anti-false-positive boundaries
      expect(matchesTechTerm('熟练使用 C++17 与 C# 构建客户端，负责 C端 增长业务', 'C')).toBe(false);
      expect(containsBoundaryAwareKeyword('负责 C端 商业化与 B2C 交易链路', 'C')).toBe(false);
      expect(matchesTechTerm('使用 C 语言与 Rust 编写内核驱动模块', 'C')).toBe(true);

      expect(matchesTechTerm('Built good category workflows that are ready to go.', 'Go')).toBe(false);
      expect(matchesTechTerm('Delivered multiple projects and UI components with high test results.', 'TS')).toBe(
        false,
      );
      expect(matchesTechTerm('Delivered UI components in TS and React.', 'TypeScript')).toBe(true);

      // Exact vs Synonym match distinction + ATS bracket hint
      const exactK8s = matchTechTermWithDetail('主导 Kubernetes 多集群联邦调度', 'Kubernetes');
      expect(exactK8s.matched).toBe(true);
      expect(exactK8s.matchKind).toBe('exact');
      expect(exactK8s.atsBracketHint).toBeUndefined();

      const synK8s = matchTechTermWithDetail('主导 K8s 多集群联邦调度', 'Kubernetes', { uiLocale: 'zh-CN' });
      expect(synK8s.matched).toBe(true);
      expect(synK8s.matchKind).toBe('synonym');
      expect(synK8s.matchedVariant).toBe('K8s');
      expect(synK8s.atsBracketHint).toContain('K8s（Kubernetes）');

      expect(resolveTechSynonyms('PG')).toEqual(expect.arrayContaining(['PostgreSQL', 'Postgres']));
      expect(resolveTechSynonyms('RAG')).toEqual(expect.arrayContaining(['检索增强生成']));
      expect(resolveTechSynonyms('CI/CD')).toEqual(expect.arrayContaining(['持续集成']));
      expect(resolveTechSynonyms('Microservices')).toEqual(expect.arrayContaining(['微服务']));

      // AI Risk Guard grounds K8s <-> Kubernetes and Vue3 <-> Vue without false UNVERIFIED_SKILL_ADDED
      const riskRes = auditAiBulletProposal({
        originalText: '基于 K8s 与 Vue3 部署高可用控制台，P99 延迟降低 30%。',
        rewrittenText: '基于 Kubernetes 与 Vue 部署高可用控制台，P99 延迟降低 30%。',
        targetJd: '精通 Kubernetes、Vue、PostgreSQL',
        roleCategory: 'frontend',
      });
      expect(riskRes.warnings.filter((w) => w.code === 'UNVERIFIED_SKILL_ADDED')).toEqual([]);

      // interviewPrepEngine selectHighRiskForcedKeywords does NOT treat "good" or "projects" as Go/TS matches
      const cleanEnDoc = cloneDoc();
      cleanEnDoc.experience = [
        {
          ...cleanEnDoc.experience[0],
          techStack: ['Java'],
          bullets: [
            {
              id: 'en-1',
              text: 'Delivered good category analytics across 4 internal projects ready to go.',
            },
          ],
        },
      ];
      cleanEnDoc.projects = [];
      cleanEnDoc.skills = [{ id: 'sk-1', category: 'Backend', items: ['Java'] }];
      const enAudit = auditResumeDocument(cleanEnDoc);
      const highRisk = selectHighRiskForcedKeywords(['Go', 'TS', 'Java'], cleanEnDoc, enAudit, 2);
      // TS maps to must-have TypeScript in targetJd (risk 35), Go is absent from prose despite "good"/"ready to go" (risk 30), Java is grounded
      expect(highRisk).toEqual(['TS', 'Go']);
      expect(highRisk).not.toContain('Java');
    });

    it('maintains 100% parity between auditResumeDocument and analyzeJdGapWithMaster for certifications (CPA/PMP/CKA)', () => {
      const doc = cloneDoc();
      doc.targetProfile = { ...doc.targetProfile, roleCategory: 'general-function' };
      doc.targetJd = '任职要求：\n1. 财务审计方向，持有 CPA、PMP、CKA 认证，精通财务建模与内控合规。';
      doc.experience = [
        {
          id: 'fin-1',
          company: '安永华明',
          role: '高级审计师',
          department: '审计部',
          location: '上海',
          employmentType: 'full-time',
          startDate: '2022.09',
          endDate: '至今',
          techStack: [],
          bullets: [{ id: 'fb-1', text: '推进年度合并报表财务建模与内控合规测试，覆盖 12 家子公司零差错。' }],
        },
      ];
      doc.projects = [];
      doc.skills = [{ id: 'sk-fin', category: '专业能力', items: ['财务建模'] }];
      doc.certifications = ['中国注册会计师（CPA）', 'PMP 项目管理专业人士认证', 'CKA'];

      const audit = auditResumeDocument(doc);
      const gap = analyzeJdGapWithMaster({ currentDoc: doc });

      for (const certKw of ['CPA', 'PMP', 'CKA']) {
        expect(audit.jdMatch.matchedKeywords.map((k) => k.toUpperCase())).toContain(certKw);
        expect(gap.matchedKeywords.map((k) => k.toUpperCase())).toContain(certKw);
        expect(gap.buriedKeywords.map((k) => k.toUpperCase())).toContain(certKw);
        expect(gap.trueMissingKeywords.map((k) => k.toUpperCase())).not.toContain(certKw);
      }
    });
  });

  describe('3. Multi-Gate Hard Requirements, Full-Time Interval Merge & Date Normalization', () => {
    it('collects CET-6 + CPA + PMP simultaneously without early break and merges overlapping full-time intervals', () => {
      const jd = `任职要求：
1. 本科及以上学历，5年以上全职相关工作经验；
2. 英语通过 CET-6，必须同时持有 CPA 与 PMP 证书。`;

      const doc = cloneDoc();
      doc.basics.yearsOfExperience = '';
      doc.certifications = ['大学英语六级（CET-6）', 'CPA 注册会计师'];
      // Two overlapping full-time roles spanning 2022.01 - 2024.12 (3.0 merged years, NOT 4.5 summed years)
      // plus a 2-year part-time/internship role that must be excluded
      doc.experience = [
        {
          id: 'ft-2',
          company: '集团总部B事业部',
          role: '高级财务分析师',
          department: '',
          location: '北京',
          employmentType: 'full-time',
          startDate: '2023.01',
          endDate: '2024.12',
          techStack: [],
          bullets: [{ id: 'b2', text: '推进预算管控体系重构，年度费用率压降 8%。' }],
        },
        {
          id: 'ft-1',
          company: '集团子公司A',
          role: '财务分析师',
          department: '',
          location: '北京',
          employmentType: 'full-time',
          startDate: '2022.01',
          endDate: '2023.12',
          techStack: [],
          bullets: [{ id: 'b1', text: '构建月度经营分析模型，结账周期缩短 3 天。' }],
        },
        {
          id: 'pt-1',
          company: '某咨询机构',
          role: '兼职顾问',
          department: '',
          location: '远程',
          employmentType: 'part-time',
          startDate: '2019.01',
          endDate: '2021.12',
          techStack: [],
          bullets: [{ id: 'b3', text: '协助行业尽职调查数据整理。' }],
        },
      ];

      const tiered = parseTieredJdRequirements(jd, 'general-function', doc);
      const gateReqs = tiered.hardGates.map((g) => g.rawRequirement.toUpperCase());
      expect(gateReqs.some((r) => r.includes('CET-6'))).toBe(true);
      expect(gateReqs).toContain('CPA');
      expect(gateReqs).toContain('PMP');

      const cetGate = tiered.hardGates.find((g) => /CET-?6/i.test(g.rawRequirement));
      const cpaGate = tiered.hardGates.find((g) => g.rawRequirement.toUpperCase() === 'CPA');
      const pmpGate = tiered.hardGates.find((g) => g.rawRequirement.toUpperCase() === 'PMP');
      const yearsGate = tiered.hardGates.find((g) => g.kind === 'years');

      expect(cetGate?.resumeStatus).toBe('matched');
      expect(cpaGate?.resumeStatus).toBe('matched');
      expect(pmpGate?.resumeStatus).toBe('unverified');
      // Merged full-time tenure is 2022.01..2024.12 = 3.0 years (< 5 years), NOT 4 + 3 = 7 years!
      expect(yearsGate?.resumeStatus).toBe('gap');
      expect(yearsGate?.note).toContain('3');
    });

    it('normalizes MM/YYYY ("03/2024") and US MM/YY ("03/24") to "2024.03" and rejects invalid months > 12', () => {
      expect(normalizeDateToken('03/2024')).toBe('2024.03');
      expect(normalizeDateToken('3/2024')).toBe('2024.03');
      expect(normalizeDateToken('03/24')).toBe('2024.03');
      expect(normalizeDateToken('11-25')).toBe('2025.11');
      expect(normalizeDateToken('24.07')).toBe('2024.07');
      expect(parseDateToMonthIndex('03/2024')).toBe(2024 * 12 + 3);
      expect(parseDateToMonthIndex('03/24')).toBe(2024 * 12 + 3);
      expect(parseDateToMonthIndex('2024.15')).toBeNull();
      expect(parseDateToMonthIndex('15/2024')).toBeNull();
    });

    it('preserves optional provenance metadata (redFlagsToAvoid, linkedSource, riskLevel, starAnswerFramework) in InterviewPrepPackSchema', () => {
      const localPack = buildLocalInterviewPrepPack(DEFAULT_RESUME_DOCUMENT, undefined, ['Rust']);
      const firstQ = localPack.pressureQuestions[0];
      const persisted = InterviewPrepPackSchema.parse({
        generatedAt: '2026-12-02T00:00:00.000Z',
        targetRole: '高级后端工程师',
        intro1Min: localPack.pitch1Min,
        intro3Min: localPack.pitch3Min,
        riskLevel: 'high',
        generatedBy: 'local-fallback',
        source: 'offline-rule',
        questions: [
          {
            id: firstQ.id,
            category: firstQ.category,
            question: firstQ.question,
            intent: firstQ.whyAsked,
            starAnswer: '完整答案',
            starAnswerFramework: firstQ.starAnswerFramework,
            followUps: firstQ.followUpProbes,
            redFlagsToAvoid: firstQ.redFlagsToAvoid,
            linkedSource: firstQ.linkedSource,
            riskLevel: 'high',
          },
        ],
        forcedKeywordNotes: ['Rust 防御笔记'],
        keywordDefenseNotes: localPack.keywordDefenseNotes,
      });

      const migrated = migrateResumeDocument({
        ...DEFAULT_RESUME_DOCUMENT,
        interviewPrep: persisted,
      });
      expect(migrated.interviewPrep?.riskLevel).toBe('high');
      expect(migrated.interviewPrep?.questions[0].redFlagsToAvoid).toEqual(firstQ.redFlagsToAvoid);
      expect(migrated.interviewPrep?.questions[0].linkedSource).toBe(firstQ.linkedSource);
      expect(migrated.interviewPrep?.questions[0].riskLevel).toBe('high');
      expect(migrated.interviewPrep?.questions[0].starAnswerFramework).toEqual(
        firstQ.starAnswerFramework,
      );
      expect(migrated.interviewPrep?.keywordDefenseNotes?.[0]?.riskLevel).toBe('high');
    });
  });

  describe('4. Safe Industry Profiles, Bilingual Audit Output, Timeline/Tense Checks & Batch JD Queue', () => {
    it('routes physicians, finance professionals, teachers, and macro researchers away from frontend and ai-algorithm', () => {
      expect(ROLE_CATEGORY_PROFILES['general-business']).toBeDefined();
      expect(getRoleCategoryProfile('general-business').kpiPlaceholderHint).not.toMatch(/LCP|INP|QPS/);

      const doctor = inferTargetProfileFromContent({
        headline: '心内科主治医师',
        summary: '三甲医院临床诊疗 6 年经验，附完整学术 CV 与病例规范记录。',
      });
      expect(doctor.roleCategory).toBe('general-business');

      const finance = inferTargetProfileFromContent({
        headline: '高级财务审计师（CPA）',
        summary: '负责集团合并报表审计与内控合规体系建设。',
      });
      expect(finance.roleCategory).toBe('general-function');

      const macroResearcher = inferTargetProfileFromContent({
        headline: '宏观经济研究员',
        summary: '负责全球利率周期、财政政策跟踪与资产配置深度研究报告撰写。',
      });
      expect(macroResearcher.roleCategory).not.toBe('ai-algorithm');
      expect(macroResearcher.roleCategory).not.toBe('frontend');
      expect(macroResearcher.roleCategory).toBe('general-function');

      const unlabelledPro = inferTargetProfileFromContent({
        headline: '资深园林景观顾问',
        summary: '专注市政公园规划与生态修复工程交付。',
      });
      expect(unlabelledPro.roleCategory).toBe('general-business');

      const aiResearcher = inferTargetProfileFromContent({
        headline: '大模型后训练算法研究员',
        summary: '专注 RLHF 与多模态推理对齐研究。',
      });
      expect(aiResearcher.roleCategory).toBe('ai-algorithm');
    });

    it('emits idiomatic English audit dimensions/checklist/coaching specs under uiLocale: en-US and catches timeline overlap + past-role present tense', () => {
      const enSpecs = getMethodologySpecs('en-US');
      for (const spec of Object.values(enSpecs)) {
        expect(spec.name).not.toMatch(/[\u4e00-\u9fff]/);
        for (const q of spec.coachingQuestions) {
          expect(q.label).not.toMatch(/[\u4e00-\u9fff]/);
          expect(q.placeholder).not.toMatch(/[\u4e00-\u9fff]/);
        }
      }

      const doc = cloneDoc();
      doc.locale = 'en-US';
      doc.enTranslation = undefined;
      doc.targetRole = 'Senior Backend Engineer';
      doc.targetJd = 'Requirements:\n- Proficient in Go, Kubernetes, PostgreSQL';
      doc.targetProfile = {
        ...doc.targetProfile,
        roleCategory: 'backend',
        targetIndustry: 'Cloud Infrastructure',
      };
      doc.basics = {
        ...doc.basics,
        fullName: 'Alex Rivera',
        headline: 'Senior Backend Engineer',
        summary: 'Backend engineer with 6 years building distributed Go and Kubernetes platforms across global regions.',
      };
      doc.experience = [
        {
          id: 'exp-curr',
          company: 'Nebula Cloud',
          role: 'Senior Backend Engineer',
          department: '',
          location: 'Remote',
          employmentType: 'full-time',
          startDate: '2024.06',
          endDate: '2024.02', // Inverted start > end!
          techStack: ['Go'],
          bullets: [
            {
              id: 'b-weak-en',
              text: 'Responsible for maintaining Go API gateways across regional clusters.',
            },
          ],
        },
        {
          id: 'exp-past-a',
          company: 'Orbit Systems',
          role: 'Backend Engineer',
          department: '',
          location: 'Seattle',
          employmentType: 'full-time',
          startDate: '2022.01',
          endDate: '2023.09', // Overlaps with exp-past-b (2023.03 - 2024.01) by 7 months!
          techStack: ['Go'],
          bullets: [
            {
              id: 'b-tense-en',
              text: 'Build distributed task schedulers in Go, cutting P99 latency by 45%.',
            },
          ],
        },
        {
          id: 'exp-past-b',
          company: 'Apex Data',
          role: 'Backend Engineer',
          department: '',
          location: 'Austin',
          employmentType: 'full-time',
          startDate: '2023.03',
          endDate: '2024.01',
          techStack: ['PostgreSQL'],
          bullets: [
            {
              id: 'b-past-ok',
              text: 'Managed PostgreSQL sharding migrations across 12 shards with zero downtime.',
            },
          ],
        },
      ];
      doc.projects = [];

      const enAudit = auditResumeDocument(doc, { uiLocale: 'en-US' });
      expect(enAudit.appliedStrategySummary).not.toMatch(/[\u4e00-\u9fff]/);
      for (const dim of enAudit.dimensions) {
        expect(dim.label).not.toMatch(/[\u4e00-\u9fff]/);
        expect(dim.summary).not.toMatch(/[\u4e00-\u9fff]/);
      }
      for (const item of enAudit.actionableChecklist) {
        expect(item.module).not.toMatch(/[\u4e00-\u9fff]/);
        expect(item.message).not.toMatch(/[\u4e00-\u9fff]/);
        expect(item.fixHint).not.toMatch(/[\u4e00-\u9fff]/);
      }
      for (const diag of enAudit.bulletDiagnostics) {
        expect(diag.suggestion).not.toMatch(/[\u4e00-\u9fff]/);
        expect(diag.issues.join(' ')).not.toMatch(/[\u4e00-\u9fff]/);
      }

      const checklistIds = enAudit.actionableChecklist.map((c) => c.id);
      expect(checklistIds).toContain('timeline-inverted-exp-curr');
      expect(checklistIds).toContain('timeline-overlap-exp-past-a-exp-past-b');
      expect(checklistIds).toContain('en-past-tense-consistency');

      const tenseBullet = enAudit.bulletDiagnostics.find((b) => b.bulletId === 'b-tense-en');
      expect(tenseBullet?.issues.join(' ')).toContain('Built');

      const followUpsEn = buildContextualFollowUpQuestions(doc, enAudit, { uiLocale: 'en-US' });
      expect(followUpsEn.length).toBeGreaterThan(0);
      for (const fq of followUpsEn) {
        expect(fq.question).not.toMatch(/[\u4e00-\u9fff]/);
      }
    });

    it('respects hidden summary and top-placed campus education in evaluateRecruiterSkimReadability', () => {
      const campusDoc = cloneDoc();
      campusDoc.targetProfile = {
        ...campusDoc.targetProfile,
        careerStage: 'campus-grad',
        roleCategory: 'backend',
      };
      campusDoc.targetRole = '后端研发工程师';
      campusDoc.targetJd = '任职要求：精通 Go、Kubernetes，优秀应届毕业生。';
      // Summary has 3 metrics and Go/Kubernetes, BUT summary is hidden from sectionOrder!
      campusDoc.basics.summary = '精通 Go 与 Kubernetes，QPS 提升 80%，延迟降低 50%，覆盖 20 万用户。';
      campusDoc.layout.sectionOrder = ['education', 'experience', 'projects', 'skills', 'certifications'];
      campusDoc.education = [
        {
          id: 'edu-top',
          school: '浙江大学',
          degree: '硕士研究生',
          major: '计算机科学与技术（Kubernetes 云原生方向）',
          location: '杭州',
          startDate: '2023.09',
          endDate: '2026.06',
          gpa: '3.92 / 4.0',
          honors: '专业前 5%、国家奖学金',
        },
      ];
      campusDoc.experience = [
        {
          id: 'exp-intern',
          company: '云原生实验室',
          role: '研发实习生',
          department: '',
          location: '杭州',
          employmentType: 'internship',
          startDate: '2025.06',
          endDate: '2025.09',
          techStack: [],
          bullets: [{ id: 'bi-1', text: '重构容器日志采集代理并完成稳定性验证。' }],
        },
      ];
      campusDoc.projects = [];

      const audit = auditResumeDocument(campusDoc);
      const skim = evaluateRecruiterSkimReadability(campusDoc, audit);

      // Hidden summary metrics ("80%", "50%", "20 万") must NOT leak into topFoldMetricTokens
      expect(skim.topFoldMetricTokens.join(' ')).not.toContain('80%');
      // Top-placed campus education GPA & rank ("3.92 / 4.0", "前 5%", "国家奖学金") ARE captured!
      expect(skim.topFoldMetricTokens.some((t) => t.includes('3.92'))).toBe(true);
      expect(skim.topFoldMetricTokens.some((t) => t.includes('前 5%'))).toBe(true);
      // Hidden summary "Go" is NOT in topFoldMatchedMustKeywords, while top-placed education "Kubernetes" IS!
      expect(skim.topFoldMatchedMustKeywords).toContain('Kubernetes');
      expect(skim.topFoldMatchedMustKeywords).not.toContain('Go');
    });

    it('keeps a single JD containing Markdown --- dividers intact, supports # Role:, localizes JD_EMPTY, clears interviewPrep, and preserves custom sectionOrder', async () => {
      const singleMarkdownJd = [
        '# Role: Staff Backend Engineer',
        'Company: Stripe',
        '---',
        'Responsibilities:',
        '- Architect multi-region payment settlement services in Go and PostgreSQL with 99.999% availability.',
        '- Partner with risk and treasury teams on deterministic ledger reconciliation.',
        '---',
        'Perks: Remote-first & home office stipend.',
      ].join('\n');

      const parsedSingle = parseBulkJdInput(singleMarkdownJd);
      expect(parsedSingle).toHaveLength(1);
      expect(parsedSingle[0].roleTitle).toBe('Staff Backend Engineer');
      expect(parsedSingle[0].company).toBe('Stripe');
      expect(parsedSingle[0].jdText).toContain('PostgreSQL');
      expect(parsedSingle[0].jdText).toContain('Remote-first');

      // Empty JD structured errorCode + localized Chinese errorMessage when uiLocale: 'zh-CN'
      const [emptyItem] = parseBulkJdInput('# Role: Empty Placeholder');
      const [zhErr] = await runBatchJdAnalysis(DEFAULT_RESUME_DOCUMENT, [emptyItem], {
        uiLocale: 'zh-CN',
      });
      expect(zhErr.status).toBe('error');
      expect(zhErr.errorCode).toBe('JD_EMPTY');
      expect(zhErr.errorMessage).toContain('为空');

      // Derivation clears master's stale interviewPrep and respects user-customized sectionOrder
      const masterWithPrep = cloneDoc();
      const customOrder: ResumeDocument['layout']['sectionOrder'] = [
        'projects',
        'experience',
        'skills',
        'education',
      ];
      masterWithPrep.layout.sectionOrder = customOrder;
      masterWithPrep.interviewPrep = {
        generatedAt: '2026-11-01T00:00:00.000Z',
        targetRole: '旧前端岗位',
        intro1Min: '旧一分钟介绍',
        intro3Min: '旧三分钟介绍',
        questions: [],
        forcedKeywordNotes: [],
      };

      const [analyzed] = await runBatchJdAnalysis(masterWithPrep, parsedSingle);
      const derived = deriveTailoredResumeFromQueueItem(masterWithPrep, analyzed, {
        allowProTemplate: true,
      });

      expect(derived.doc.interviewPrep).toBeUndefined();
      expect(derived.doc.layout.sectionOrder).toEqual(customOrder);
      expect(masterWithPrep.interviewPrep).toBeDefined();
    });
  });

  describe('5. Wave 2 Blind-Review R1 Closure (Prototype Safety, Strict Skill Guard, Role Inference, Tenure/Language Gates & P2 Hardening)', () => {
    it('[Codex P1-1] does not crash with TypeError when JD or terms contain Object.prototype keys (constructor / toString / valueOf)', () => {
      for (const protoKey of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
        expect(() => resolveTechSynonyms(protoKey)).not.toThrow();
        expect(() => resolveTechSynonyms(protoKey, 'backend')).not.toThrow();
        expect(resolveTechSynonyms(protoKey)).toEqual([protoKey]);
        expect(() => matchesTechTerm('Java constructor syntax and valueOf overrides', protoKey)).not.toThrow();
      }
      expect(matchesTechTerm('Java constructor syntax and valueOf overrides', 'constructor')).toBe(true);
      expect(matchesTechTerm('Java constructor syntax and valueOf overrides', '__proto__')).toBe(false);

      const protoJd =
        'Requirements:\n- Deep mastery of Java constructor syntax, toString, valueOf, and Spring Boot microservices.';
      expect(() =>
        auditAiBulletProposal({
          originalText: 'Built payment settlement services in Java and Spring Boot, cutting latency by 35%.',
          rewrittenText: 'Engineered payment settlement services in Java and Spring Boot, cutting latency by 35%.',
          targetJd: protoJd,
          roleCategory: 'backend',
        }),
      ).not.toThrow();

      const doc = cloneDoc();
      doc.targetJd = protoJd;
      doc.targetProfile = { ...doc.targetProfile, roleCategory: 'backend' };
      expect(() => auditResumeDocument(doc)).not.toThrow();
      expect(() => analyzeJdGapWithMaster({ currentDoc: doc })).not.toThrow();
    });

    it('[Codex P1-2] enforces strict skill equivalence in aiRiskGuard (blocks "cluster node" -> "Node.js" and "向量检索" -> "RAG")', () => {
      // "cluster node" in original text MUST NOT ground hallucinated "Node.js"
      const nodeStuffed = auditAiBulletProposal({
        originalText: 'Maintained 6-broker Kafka cluster node failover automation with 99.99% SLA.',
        rewrittenText: 'Built Node.js services and 6-broker Kafka cluster node failover automation with 99.99% SLA.',
        targetJd: 'Requirements: Proficient in Node.js, TypeScript, and Kafka.',
        roleCategory: 'backend',
      });
      const nodeSkillWarnings = nodeStuffed.warnings.filter((w) => w.code === 'UNVERIFIED_SKILL_ADDED');
      expect(nodeSkillWarnings.some((w) => w.claim.toLowerCase() === 'node.js')).toBe(true);

      // Bare "向量检索" in original text MUST NOT ground hallucinated "RAG"
      const ragStuffed = auditAiBulletProposal({
        originalText: '基于向量检索优化商品知识库相似度匹配，使 Top-5 召回率提升 18%。',
        rewrittenText: '构建企业级 RAG 架构并基于向量检索优化知识库匹配，使 Top-5 召回率提升 18%。',
        targetJd: '任职要求：精通 RAG、LLM 应用研发与评测体系。',
        roleCategory: 'ai-algorithm',
      });
      const ragSkillWarnings = ragStuffed.warnings.filter((w) => w.code === 'UNVERIFIED_SKILL_ADDED');
      expect(ragSkillWarnings.some((w) => w.claim.toUpperCase() === 'RAG')).toBe(true);

      // Unambiguous 1:1 abbreviations still pass cleanly without false warnings
      const strictAbbrevOk = auditAiBulletProposal({
        originalText: '基于 Golang、PG、TS、JS 与 K8s 构建高并发网关，结合检索增强生成将准确率提升 22%。',
        rewrittenText:
          '基于 Go、PostgreSQL、TypeScript、JavaScript 与 Kubernetes 构建高并发网关，结合 RAG 将准确率提升 22%。',
        targetJd: '精通 Go、PostgreSQL、TypeScript、JavaScript、Kubernetes、RAG',
        roleCategory: 'backend',
      });
      expect(strictAbbrevOk.warnings.filter((w) => w.code === 'UNVERIFIED_SKILL_ADDED')).toEqual([]);
    });

    it('[Grok P1-1] infers English & bare tech titles (Senior Go Engineer / Backend Engineer / Frontend Engineer / 架构师 / 数据库) while keeping non-tech roles in general-business', () => {
      const seniorGo = inferTargetProfileFromContent({
        headline: 'Senior Go Engineer',
        summary: '5+ years building low-latency gRPC services.',
      });
      expect(seniorGo.roleCategory).toBe('backend');
      expect(seniorGo.roleSubcategory).toBe('go-distributed');
      expect(seniorGo.roleLevel).toBe('senior');

      const backendEn = inferTargetProfileFromContent({
        headline: 'Backend Engineer',
      });
      expect(backendEn.roleCategory).toBe('backend');

      const frontendEn = inferTargetProfileFromContent({
        headline: 'Frontend Engineer',
      });
      expect(frontendEn.roleCategory).toBe('frontend');

      const bareArchitect = inferTargetProfileFromContent({
        headline: '架构师',
      });
      expect(bareArchitect.roleCategory).toBe('backend');

      const dbEngineer = inferTargetProfileFromContent({
        headline: '数据库研发工程师',
      });
      expect(dbEngineer.roleCategory).toBe('backend');
      expect(dbEngineer.roleSubcategory).toBe('storage-database');

      // Clinical, teaching, manufacturing, and generic macro researchers stay out of tech categories
      expect(inferTargetProfileFromContent({ headline: '骨科临床主治医师' }).roleCategory).toBe('general-business');
      expect(inferTargetProfileFromContent({ headline: '重点中学高级教师' }).roleCategory).toBe('general-business');
      expect(inferTargetProfileFromContent({ headline: '精密机械制造工艺工程师' }).roleCategory).toBe('general-business');
      expect(inferTargetProfileFromContent({ headline: '宏观研究员' }).roleCategory).toBe('general-business');
    });

    it('[Codex P1-3 & P1-4] excludes future experience dates, preserves YYYY-MM-DD day precision without rounding up, and enforces exact JLPT / IELTS / TOEFL levels & scores', () => {
      // 1. Future stint 2090.01 - 2094.12 must be excluded rather than counted as 5 years
      const futureDoc = cloneDoc();
      futureDoc.basics.yearsOfExperience = '';
      futureDoc.experience = [
        {
          ...futureDoc.experience[0],
          employmentType: 'full-time',
          startDate: '2090.01',
          endDate: '2094.12',
        },
      ];
      const futureGates = parseTieredJdRequirements('任职要求：3年以上全职工作经验。', 'backend', futureDoc);
      const futureYearsGate = futureGates.hardGates.find((g) => g.kind === 'years');
      expect(futureYearsGate?.resumeStatus).toBe('gap');

      // 2. Sub-year full date range 2024-12-31..2025-11-01 (~0.84 yr) and 2024-12-31..2025-12-20 (~0.97 yr) must NOT pass 1-year gate
      const subYearDoc = cloneDoc();
      subYearDoc.basics.yearsOfExperience = '';
      subYearDoc.experience = [
        {
          ...subYearDoc.experience[0],
          employmentType: 'full-time',
          startDate: '2024-12-31',
          endDate: '2025-11-01',
        },
      ];
      const subYearGates = parseTieredJdRequirements('Requirements: 1+ years of backend experience.', 'backend', subYearDoc);
      expect(subYearGates.hardGates.find((g) => g.kind === 'years')?.resumeStatus).toBe('gap');

      subYearDoc.experience[0].endDate = '2025-12-20';
      const almostOneYearGates = parseTieredJdRequirements(
        'Requirements: 1+ years of backend experience.',
        'backend',
        subYearDoc,
      );
      expect(almostOneYearGates.hardGates.find((g) => g.kind === 'years')?.resumeStatus).toBe('gap');

      subYearDoc.experience[0].startDate = '2024-01-01';
      subYearDoc.experience[0].endDate = '2024-12-31';
      const fullOneYearGates = parseTieredJdRequirements(
        'Requirements: 1+ years of backend experience.',
        'backend',
        subYearDoc,
      );
      expect(fullOneYearGates.hardGates.find((g) => g.kind === 'years')?.resumeStatus).toBe('matched');

      // 3. Language gates: JLPT N2 fails JLPT N1; IELTS and TOEFL do not cross-satisfy each other and check score thresholds
      const langDoc = cloneDoc();
      langDoc.basics.headline = '后端研发工程师';
      langDoc.basics.summary = '专注分布式账务系统研发。';
      langDoc.skills = [{ id: 'sk-lang', category: '后端', items: ['Java'] }];
      langDoc.education = [
        {
          id: 'ed-1',
          school: '复旦大学',
          degree: '本科',
          major: '软件工程',
          location: '上海',
          startDate: '2018.09',
          endDate: '2022.06',
          gpa: '',
          honors: '',
        },
      ];
      langDoc.customSections = [];
      langDoc.certifications = ['JLPT N2', 'TOEFL 105'];

      const n1AndIeltsJd = '任职要求：具备 JLPT N1 证书，且雅思 7.0 及以上。';
      const parsedLangFail = parseTieredJdRequirements(n1AndIeltsJd, 'backend', langDoc);
      const jlptGateFail = parsedLangFail.hardGates.find((g) => /JLPT/i.test(g.rawRequirement));
      const ieltsGateCross = parsedLangFail.hardGates.find((g) => /雅思|IELTS/i.test(g.rawRequirement));
      expect(jlptGateFail?.resumeStatus).toBe('gap');
      expect(ieltsGateCross?.resumeStatus).toBe('unverified');

      // Lower IELTS score (6.5 < 7.0) is flagged as gap; TOEFL 105 satisfies TOEFL 100
      langDoc.certifications = ['JLPT N1', '雅思 6.5', 'TOEFL 105'];
      const parsedScoreCheck = parseTieredJdRequirements(
        '任职要求：持有 JLPT N1，雅思 7.0，托福 100。',
        'backend',
        langDoc,
      );
      expect(parsedScoreCheck.hardGates.find((g) => /JLPT/i.test(g.rawRequirement))?.resumeStatus).toBe('matched');
      expect(parsedScoreCheck.hardGates.find((g) => /雅思/i.test(g.rawRequirement))?.resumeStatus).toBe('gap');
      expect(parsedScoreCheck.hardGates.find((g) => /托福/i.test(g.rawRequirement))?.resumeStatus).toBe('matched');
    });

    it('[Grok P2-1/P2-4 & Codex P2-2] avoids noun-phrase/unparseable-endDate tense false positives, matches "Go, Java, Python" & ASP.NET, skips "ready to go" highlights, and bounds placeholder regex', () => {
      // 1. Noun-phrase leads ("Lead time", "Lead engineer", "Design system", "Build pipelines") & unparseable endDate
      const enDoc = cloneDoc();
      enDoc.locale = 'en-US';
      enDoc.enTranslation = undefined;
      enDoc.experience = [
        {
          id: 'exp-ended',
          company: 'CloudCorp',
          role: 'Staff Engineer',
          department: '',
          location: 'Remote',
          employmentType: 'full-time',
          startDate: '2021.01',
          endDate: '2023.12',
          techStack: ['Go'],
          bullets: [
            { id: 'np-1', text: 'Lead time dropped by 42% after introducing incremental build caching across 18 repos.' },
            { id: 'np-2', text: 'Lead engineer for regional settlement services processing 15k TPS at 99.99% SLA.' },
            { id: 'np-3', text: 'Design system adoption reached 94% across 12 web applications within 2 quarters.' },
            { id: 'np-4', text: 'Build pipelines completed 3x faster by parallelizing container layer stages.' },
          ],
        },
        {
          id: 'exp-unparsed-end',
          company: 'CurrentVenture',
          role: 'Principal Engineer',
          department: '',
          location: 'Remote',
          employmentType: 'full-time',
          startDate: '2024.03',
          endDate: '2024.15', // Unparseable month -> endIdx === null, must NOT be treated as ended role
          techStack: ['Go'],
          bullets: [
            { id: 'up-1', text: 'Build distributed consensus engines in Go, cutting failover recovery time by 50%.' },
          ],
        },
      ];
      enDoc.projects = [];

      const audit = auditResumeDocument(enDoc, { uiLocale: 'en-US' });
      expect(audit.actionableChecklist.map((c) => c.id)).not.toContain('en-past-tense-consistency');

      // 2. Comma-delimited skill list "Go, Java, Python", ASP.NET <-> .NET synonym, and highlight exclusion for "ready to go"
      expect(matchesTechTerm('Go, Java, Python', 'Go', { sourceType: 'skill' })).toBe(true);
      expect(matchesTechTerm('后端语言：Java、Go、Python', 'Go', { sourceType: 'skill' })).toBe(true);
      expect(resolveTechSynonyms('.NET')).toContain('ASP.NET');
      expect(matchesTechTerm('重构 ASP.NET 企业级账务后台', '.NET')).toBe(true);

      const skillListDoc = cloneDoc();
      skillListDoc.targetJd = 'Requirements: Proficient in Go and .NET enterprise services.';
      skillListDoc.experience = [
        {
          ...skillListDoc.experience[0],
          techStack: [],
          bullets: [{ id: 'asp-1', text: '重构 ASP.NET 结算服务并降低超时率 35%。' }],
        },
      ];
      skillListDoc.projects = [];
      skillListDoc.skills = [{ id: 'sk-comma', category: 'Languages', items: ['Go, Java, Python'] }];
      const gapReport = analyzeJdGapWithMaster({ currentDoc: skillListDoc });
      expect(gapReport.matchedKeywords).toEqual(expect.arrayContaining(['Go', '.NET']));

      const mixedGoHighlight = buildHighlightedSegments(
        'Release pipelines are ready to go, powered by Go microservices.',
        ['Go'],
      );
      expect(mixedGoHighlight.map((s) => s.text).join('')).toBe(
        'Release pipelines are ready to go, powered by Go microservices.',
      );
      const highlightedParts = mixedGoHighlight.filter((s) => s.kind !== 'plain');
      expect(highlightedParts).toEqual([{ text: 'Go', kind: 'matched' }]);
      expect(
        buildHighlightedSegments('All systems are ready to go.', ['Go']).every((s) => s.kind === 'plain'),
      ).toBe(true);

      // 3. Bounded non-nested placeholder scan in methodologyContract
      const nestedMetric = 'Keep [Metric unclosed outer prefix intact and strip [Metric: +40% QPS] cleanly.';
      expect([...nestedMetric.matchAll(METRIC_PLACEHOLDER_REGEX)].map((m) => m[0])).toEqual([
        '[Metric: +40% QPS]',
      ]);
      const nestedTodo = 'Keep [TODO unclosed outer prefix intact and strip [TODO: 补充峰值 QPS] cleanly.';
      expect(nestedTodo.replace(METRIC_PLACEHOLDER_REGEX, '')).toContain('unclosed outer prefix intact');

      const t0 = performance.now();
      const pathological = `[Metric ${'a'.repeat(25_000)}`;
      expect(pathological.replace(METRIC_PLACEHOLDER_REGEX, '')).toBe(pathological);
      expect(performance.now() - t0).toBeLessThan(100);
    });
  });
});
