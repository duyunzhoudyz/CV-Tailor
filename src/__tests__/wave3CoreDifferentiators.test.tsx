import React from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { ByokClientError, DEFAULT_BYOK_CONFIG } from '@/byok/byokClient';
import { I18nProvider, UI_LOCALE_STORAGE_KEY } from '@/core/i18n';
import { buildJobDeliveryPackPreview, exportJobDeliveryPackZip } from '@/core/jobDeliveryPack';
import { DEFAULT_TARGET_PROFILE, type ResumeDocument, type VerifiedFact } from '@/core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '@/core/sampleResumes';
import { BulletEditorRow } from '@/components/editor/BulletEditorRow';
import { MethodologyClinicPanel } from '@/components/MethodologyClinicPanel';
import {
  buildInterviewGroundingCheck,
  buildLocalInterviewPrepPack,
  extractAdoptedVerifiedBulletsForPrep,
  generateInterviewPrepPackWithByok,
} from '@/methodology/interviewPrepEngine';
import { analyzeJdGapWithMaster } from '@/methodology/jdGapAnalyzer';
import { diagnoseBulletEvidenceSlots } from '@/methodology/quantificationCoach';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';
import * as resumeOptimizer from '@/methodology/resumeOptimizer';
import {
  AtsXrayInspector,
  evaluateAtsPortalTrack,
  evaluateAtsStructuralReadability,
} from '@/templates/AtsXrayInspector';

async function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

function createCleanEnglishDoc(): ResumeDocument {
  const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
  doc.locale = 'en-US';
  doc.targetRole = 'Staff Frontend Engineer';
  doc.targetJd =
    'Requirements: TypeScript, React 19, Vite, Web Worker, LCP optimization. Nice to have: Rust.';
  doc.basics = {
    ...doc.basics,
    fullName: 'Alex Mercer',
    headline: 'Staff Frontend Architect',
    location: 'San Francisco, CA',
    yearsOfExperience: '6 Years',
    summary:
      '6 years building high-throughput TypeScript and React 19 studio applications, reducing core LCP from 3.4s to 1.2s across 46 shared components.',
    hasAvatar: false,
  };
  doc.experience = [
    {
      ...doc.experience[0],
      company: 'CloudMatrix Inc.',
      role: 'Senior Frontend Engineer',
      department: 'Platform UI',
      location: 'San Francisco, CA',
      startDate: '2023.04',
      endDate: 'Present',
      techStack: ['TypeScript', 'React 19', 'Vite', 'Web Worker'],
      bullets: [
        {
          id: 'en-b-1',
          text: 'Responsible for daily dashboard page development and routine maintenance.',
          methodologyTag: 'RAW',
        },
        {
          id: 'en-b-2',
          text: 'Refactored the dual-pane preview pipeline via Web Worker layout scheduling, cutting INP from 280ms to 42ms.',
          methodologyTag: 'XYZ',
        },
      ],
    },
  ];
  doc.projects = [
    {
      ...doc.projects[0],
      name: 'SchemaStream Parser',
      role: 'Creator',
      summary: 'Streaming JSON repair and deterministic validation toolkit.',
      techStack: ['TypeScript', 'Zod'],
      bullets: [
        {
          id: 'en-p-1',
          text: 'Built a fault-tolerant state-machine parser with Zod schemas, lifting first-pass parse success from 83.4% to 99.6%.',
          methodologyTag: 'CAR',
        },
      ],
    },
  ];
  doc.skills = [
    {
      id: 'en-sk-1',
      category: 'Frontend Architecture',
      items: ['Proficient in TypeScript', 'React 19', 'Vite', 'Web Worker'],
    },
  ];
  doc.education = [
    {
      id: 'en-edu-1',
      school: 'UC Berkeley',
      degree: 'B.S.',
      major: 'Computer Science',
      location: 'Berkeley, CA',
      startDate: '2016.09',
      endDate: '2020.06',
      gpa: '3.85 / 4.0',
      honors: 'Dean’s Honors List',
    },
  ];
  doc.certifications = ['AWS Certified Solutions Architect'];
  delete doc.enTranslation;
  return doc;
}

describe('Wave 3 · W3-A Core Differentiators', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.lang = 'zh-CN';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('1. diagnoseBulletEvidenceSlots detects missing scale/mechanism/impact slots, emits zero fake digits, and drives 2-stage targetScope XYZ synthesis', async () => {
    const user = userEvent.setup();

    // Flat duty bullet misses all 3 evidence slots
    const flatZh = diagnoseBulletEvidenceSlots(
      '负责公司订单管理模块的前端页面开发和日常维护工作。',
      'frontend',
      'zh-CN',
    );
    expect(flatZh.allComplete).toBe(false);
    expect(flatZh.missingSlots).toEqual(['scale', 'mechanism', 'impact']);

    // Partial bullet: has mechanism (Redis cache), but vague "变快了很多" still lacks verifiable impact & scale
    const partialZh = diagnoseBulletEvidenceSlots(
      '通过引入 Redis 多级本地缓存改造订单查询接口，使查询响应速度变快了很多。',
      'backend',
      'zh-CN',
    );
    expect(partialZh.slots.mechanism.present).toBe(true);
    expect(partialZh.missingSlots).toEqual(['scale', 'impact']);

    // Complete XYZ bullet satisfies all 3 slots
    const completeZh = diagnoseBulletEvidenceSlots(
      '针对大促峰值 1500 QPS 订单查询瓶颈，引入 Redis 多级缓存与读写分离索引，将 P99 延迟由 420ms 降至 38ms。',
      'backend',
      'zh-CN',
    );
    expect(completeZh.allComplete).toBe(true);
    expect(completeZh.missingSlots).toEqual([]);

    // Strictly zero fabricated numbers in every micro-capsule across zh-CN & en-US
    const flatEn = diagnoseBulletEvidenceSlots(
      'Responsible for daily backend API development and maintenance.',
      'backend',
      'en-US',
    );
    expect(flatEn.missingSlots).toEqual(['scale', 'mechanism', 'impact']);

    for (const diag of [flatZh, flatEn]) {
      for (const slot of diag.slotList) {
        expect(slot.capsules.length).toBeGreaterThanOrEqual(2);
        expect(slot.capsules.length).toBeLessThanOrEqual(3);
        for (const cap of slot.capsules) {
          expect(cap.label).not.toMatch(/\d/);
          expect(cap.promptPrefix).not.toMatch(/\d/);
          expect(cap.placeholder).not.toMatch(/\d/);
        }
      }
    }

    // Two-stage UI flow in BulletEditorRow: empty capsule guard -> real fact synthesis -> withdrawn fact block
    const onAppendVerifiedFact = vi.fn();
    const onAdoptRewrite = vi.fn();
    const baseDoc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      id: 'doc-w3',
      verifiedFacts: [],
    };

    function ControlledBulletHarness({
      externalFacts,
    }: {
      externalFacts?: VerifiedFact[];
    }) {
      const [facts, setFacts] = React.useState<VerifiedFact[]>(externalFacts ?? []);
      React.useEffect(() => {
        if (externalFacts !== undefined) {
          setFacts(externalFacts);
        }
      }, [externalFacts]);

      const currentDoc = React.useMemo(
        () => ({ ...baseDoc, verifiedFacts: facts }),
        [facts],
      );

      return (
        <I18nProvider>
          <BulletEditorRow
            docId="doc-w3"
            doc={currentDoc}
            verifiedFacts={facts}
            bullet={{
              id: 'b-flat-1',
              text: '负责订单查询接口日常开发与维护工作。',
              methodologyTag: 'RAW',
            }}
            contextTitle="云矩科技 · 后端工程师"
            techStack={['Go', 'Redis']}
            targetRole="高级后端工程师"
            targetJd=""
            targetProfile={{ ...DEFAULT_TARGET_PROFILE, roleCategory: 'backend' }}
            missingJdKeywords={[]}
            recommendedFramework="XYZ"
            locale="zh-CN"
            byokConfig={DEFAULT_BYOK_CONFIG}
            hasUsableByok={false}
            targetScope={{ section: 'experience', itemId: 'exp-1', bulletId: 'b-flat-1' }}
            onUpdateText={vi.fn()}
            onAdoptRewrite={onAdoptRewrite}
            onAppendVerifiedFact={(payload) => {
              onAppendVerifiedFact(payload);
              setFacts((prev) => [
                ...prev,
                {
                  id: `vf-${prev.length + 1}`,
                  question: payload.question || '证据补全',
                  answer: payload.factText,
                  targetRef: payload.targetRef,
                  createdAt: '2026-12-02T00:00:00.000Z',
                },
              ]);
            }}
            onDelete={vi.fn()}
            onOpenByokModal={vi.fn()}
          />
        </I18nProvider>
      );
    }

    const view = render(<ControlledBulletHarness />);

    // Check WCAG 2.5.8 touch target classes on XYZ / STAR / CAR segmented items
    const xyzRadio = screen.getByRole('radio', { name: 'XYZ' });
    expect(xyzRadio.className).toContain('min-h-6');
    expect(xyzRadio.className).toContain('max-sm:min-h-8');

    await user.click(screen.getByRole('button', { name: '挖掘数字' }));
    const slotCoach = screen.getByTestId('evidence-slot-coach');
    expect(slotCoach.querySelectorAll('[data-slot-status$=":missing"]')).toHaveLength(3);

    await user.click(within(slotCoach).getByRole('button', { name: '+ 并发/流量量级' }));
    const factInput = within(slotCoach).getByRole('textbox');
    expect((factInput as HTMLInputElement).value).toBe('业务与流量规模：');

    // [Codex P2-1] Selecting only a micro-capsule prefix (or adding a placeholder) keeps Synthesize disabled!
    const synthBtn = within(slotCoach).getByRole('button', { name: '约束合成真实 XYZ' });
    expect(synthBtn).toBeDisabled();
    await user.type(factInput, '[[待补充]');
    expect(synthBtn).toBeDisabled();
    await user.clear(factInput);
    await user.click(within(slotCoach).getByRole('button', { name: '+ 并发/流量量级' }));
    expect(synthBtn).toBeDisabled();

    await user.type(factInput, '支撑 1600 QPS 峰值，引入多级缓存将 P99 由 380ms 降至 45ms');
    expect(synthBtn).toBeEnabled();
    await user.click(synthBtn);

    expect(onAppendVerifiedFact).toHaveBeenCalledTimes(1);
    expect(onAppendVerifiedFact.mock.calls[0][0]).toMatchObject({
      targetRef: 'experience:exp-1:b-flat-1',
    });
    expect(screen.getByText('零越权 · Risk Clean')).toBeInTheDocument();

    // [Codex P1-2] Withdraw the verified fact from doc.verifiedFacts BEFORE applying -> blocks stale rewrite & prompts regeneration!
    view.rerender(<ControlledBulletHarness externalFacts={[]} />);
    expect(screen.queryByText('零越权 · Risk Clean')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/所依赖的已核实事实已被删除或撤销/);
    const applyBtnAfterWithdraw = screen.getByRole('button', { name: '采纳' });
    expect(applyBtnAfterWithdraw).toBeDisabled();
    await user.click(applyBtnAfterWithdraw);
    expect(onAdoptRewrite).not.toHaveBeenCalled();

    // Re-supply verified fact -> unlocks Apply cleanly
    view.rerender(
      <ControlledBulletHarness
        externalFacts={[
          {
            id: 'vf-restored',
            question: '证据补全',
            answer: '业务与流量规模：支撑 1600 QPS 峰值，引入多级缓存将 P99 由 380ms 降至 45ms',
            targetRef: 'experience:exp-1:b-flat-1',
            createdAt: '2026-12-02T00:00:00.000Z',
          },
        ]}
      />,
    );
    expect(screen.getByText('零越权 · Risk Clean')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '采纳' }));
    expect(onAdoptRewrite).toHaveBeenCalledTimes(1);
    expect(onAdoptRewrite.mock.calls[0][0]).toContain('1600 QPS');
    expect(onAdoptRewrite.mock.calls[0][0]).toContain('45ms');
    expect(onAdoptRewrite.mock.calls[0][1]).toBe('XYZ');
  }, 15000);

  it('2. BulletEditorRow under UI: EN renders zero Chinese in BYOK error toasts and Risk Guard alerts', async () => {
    const user = userEvent.setup();
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');

    const optimizeSpy = vi
      .spyOn(resumeOptimizer, 'optimizeSingleBulletWithByok')
      .mockRejectedValueOnce(
        new ByokClientError(
          'AUTH_FAILED',
          '模型鉴权失败 (HTTP 401)',
          '请检查 API Key、额度与协议。',
        ),
      )
      .mockResolvedValueOnce({
        originalText: 'Participated in order query API maintenance.',
        rewrittenText: 'Spearheaded order query API overhaul, cutting latency by 65%.',
        frameworkApplied: 'XYZ',
        rationale: 'Highlighted measurable impact.',
        jdKeywordsAligned: ['Redis'],
        missingMetricPlaceholders: [],
        diffTokens: resumeOptimizer.computeReadableDiff(
          'Participated in order query API maintenance.',
          'Spearheaded order query API overhaul, cutting latency by 65%.',
        ),
        defaultChecked: false,
        unverifiedNumbers: ['65%'],
        riskWarnings: [
          'AI 改写新增了原文与已核实事实中未出现的数字声明「65%」，请核对真实性后再决定是否采纳。',
          '改写新增了原文未支撑的职责表述「Spearheaded」，请保留真实的个人贡献与协作边界。',
        ],
        fromDeterministicCache: false,
        reproducibilityHash: 'hash-1',
        latencyMs: 320,
        seedUsed: 42,
      })
      .mockResolvedValueOnce({
        originalText: 'Participated in order query API maintenance.',
        rewrittenText: 'Participated in order query API maintenance.',
        frameworkApplied: 'XYZ',
        rationale: 'Conservative pass.',
        jdKeywordsAligned: [],
        missingMetricPlaceholders: [],
        diffTokens: [
          { type: 'equal', value: 'Participated in order query API maintenance.' },
        ],
        defaultChecked: false,
        unverifiedNumbers: [],
        riskWarnings: [],
        fromDeterministicCache: false,
        reproducibilityHash: 'hash-2',
        latencyMs: 210,
        seedUsed: 43,
      });

    const { container } = render(
      <I18nProvider>
        <BulletEditorRow
          docId="doc-en-guard"
          bullet={{
            id: 'b-en-1',
            text: 'Participated in order query API maintenance.',
            methodologyTag: 'RAW',
          }}
          diagnostic={{
            bulletId: 'b-en-1',
            section: 'experience',
            parentTitle: 'Acme Corp · Backend Engineer',
            text: 'Participated in order query API maintenance.',
            score: 58,
            hasMetric: false,
            startsWithWeakVerb: true,
            weakVerbMatched: 'Participated in',
            hasActionVerb: false,
            lengthStatus: 'too-short',
            issues: ['缺少可验证成果指标', '以被动弱动词「Participated in」起笔'],
            suggestion: '建议改用 XYZ 法则补充真实指标。',
          }}
          contextTitle="Acme Corp · Backend Engineer"
          techStack={['TypeScript', 'Node.js']}
          targetRole="Backend Engineer"
          targetJd=""
          targetProfile={DEFAULT_TARGET_PROFILE}
          missingJdKeywords={[]}
          recommendedFramework="XYZ"
          locale="en-US"
          byokConfig={{ ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-test-key' }}
          hasUsableByok={true}
          onUpdateText={vi.fn()}
          onDelete={vi.fn()}
          onOpenByokModal={vi.fn()}
        />
      </I18nProvider>,
    );

    // Trigger BYOK error -> localized via formatByokErrorForToast with zero Chinese
    await user.click(screen.getByRole('button', { name: 'AI Polish' }));
    const errorAlert = await screen.findByRole('alert');
    expect(errorAlert).toHaveTextContent('Model authentication failed.');
    expect(errorAlert.textContent || '').not.toMatch(/[\u4e00-\u9fff]/);

    // Trigger BYOK Risk Guard warnings -> zero Chinese in warning alert & whole row
    await user.click(screen.getByRole('button', { name: 'AI Polish' }));
    const riskAlert = await screen.findByRole('alert');
    expect(riskAlert).toHaveTextContent(/Risk Guard alert/i);
    expect(riskAlert).toHaveTextContent(/unverified numeric claim "65%"/i);
    expect(riskAlert).toHaveTextContent(/unsupported ownership phrasing "Spearheaded"/i);
    expect(container.textContent || '').not.toMatch(/[\u4e00-\u9fff]/);

    // Trigger defaultChecked === false fallback message (:795 equivalent) -> English only
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(optimizeSpy).toHaveBeenCalledTimes(3));
    const fallbackAlert = await screen.findByRole('alert');
    expect(fallbackAlert).toHaveTextContent(
      'This rewrite did not pass the default Risk Guard check. Please verify accuracy before applying.',
    );
    expect(container.textContent || '').not.toMatch(/[\u4e00-\u9fff]/);
  });

  it('3. interviewPrepEngine prioritizes adopted methodology & verified-fact bullets with linkedSource provenance', async () => {
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.verifiedFacts = [
      {
        id: 'vf-1',
        question: '4 维量化挖掘',
        answer: '键入延迟（INP）原值 280ms → 42ms，压降 85%',
        targetRef: 'experience:exp-1:exp-1-b2',
        createdAt: '2026-12-02T00:00:00.000Z',
      },
    ];

    const extracted = extractAdoptedVerifiedBulletsForPrep(doc);
    expect(extracted.length).toBeGreaterThanOrEqual(4);
    // Bullet with both verifiedFacts + XYZ tag + metric ranks #1
    expect(extracted[0].bulletId).toBe('exp-1-b2');
    expect(extracted[0].methodologyTag).toBe('XYZ');
    expect(extracted[0].linkedSource).toContain('云矩智能科技有限公司');
    expect(extracted[0].linkedSource).toContain('主导富文本与双栏实时预览渲染管线重构');

    const localPack = buildLocalInterviewPrepPack(doc);
    const verifiedProbe = localPack.pressureQuestions.find(
      (q) => q.id === 'local-q-verified-exp-1-b2',
    );
    expect(verifiedProbe).toBeDefined();
    expect(localPack.pressureQuestions[0].id).toBe('local-q-verified-exp-1-b2');
    expect(verifiedProbe?.linkedSource).toContain('云矩智能科技有限公司');
    expect(verifiedProbe?.linkedSource).toContain('主导富文本与双栏实时预览渲染管线重构');

    // Verify online BYOK prompt also receives adoptedVerifiedBullets payload & directive
    let capturedSystem = '';
    let capturedUser = '';
    const mockFetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      capturedSystem = body.messages?.[0]?.content || '';
      capturedUser = body.messages?.[1]?.content || '';
      return Response.json({
        model: 'deepseek-flash',
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                pitch1Min: '面试官您好，我专注于复杂工作台前端架构与性能优化，具备扎实的工程化落地经验。',
                pitch3Min:
                  '面试官您好，我从个人背景、代表架构项目和岗位契合度展开介绍：过往在云矩智能科技主导双栏实时预览管线重构并将 INP 由 280ms 降至 42ms。',
                pressureQuestions: [
                  {
                    id: 'q-1',
                    category: 'architecture-depth',
                    question: '在云矩智能科技有限公司将键入延迟（INP）从 280ms 降至 42ms 时，前后基线如何采样？',
                    whyAsked: '核实核心量化指标的采样与归因真实性',
                    starAnswerFramework: {
                      situationTask: '万字文档双栏联动引发主线程阻塞',
                      action: '拆分增量虚拟化与 Web Worker 异步排版计算',
                      result: 'INP 从 280ms 降至 42ms，崩溃率下降 92%',
                    },
                    followUpProbes: ['Worker 通信序列化开销如何控制？', '低端设备上长任务分位数表现如何？'],
                    redFlagsToAvoid: ['混淆实验室跑分与真实线上 RUM 分位数'],
                    linkedSource: extracted[0].linkedSource,
                  },
                  {
                    id: 'q-2',
                    category: 'architecture-depth',
                    question: '在星瀚数科推进 46 个无障碍基础组件覆盖 6 条产品线时，如何治理破坏性升级？',
                    whyAsked: '考察跨产线组件治理能力',
                    starAnswerFramework: {
                      situationTask: '6 条业务线重复建设组件且交互碎片化',
                      action: '基于 pnpm Workspace 建立版本门禁与自动化回归',
                      result: '新页面交付周期缩短 35%',
                    },
                    followUpProbes: ['如何处理历史业务线定制样式冲突？', '视觉回归误报怎么压降？'],
                    redFlagsToAvoid: ['只讲搭组件不讲推广阻力'],
                    linkedSource: extracted[1].linkedSource,
                  },
                  {
                    id: 'q-3',
                    category: 'weakness',
                    question: '针对日常维护与自动化测试经历，你独立负责的核心质量门禁指标是什么？',
                    whyAsked: '核实平淡条目的个人独立贡献',
                    starAnswerFramework: {
                      situationTask: '发版前手工回归耗时且易漏测',
                      action: '补齐关键组件单测与 CI 阻断规则',
                      result: '提升发版稳定性（[请填入你当时的实际参数/做法]）',
                    },
                    followUpProbes: ['单测覆盖率目标怎么设定？', '慢测试如何治理？'],
                    redFlagsToAvoid: ['将团队整体 CI 基建全部算作个人业绩'],
                    linkedSource: '云矩智能科技有限公司 · 高级前端工程师（AI 工作台核心组）',
                  },
                  {
                    id: 'q-4',
                    category: 'behavioral',
                    question: '当业务迭代排期紧迫与架构重构冲突时，你如何推进阶段性交付？',
                    whyAsked: '评估工程权衡与跨角色协同',
                    starAnswerFramework: {
                      situationTask: '新需求排期与渲染管线重构并行',
                      action: '按性能瓶颈优先级切分双轨灰度里程碑',
                      result: '保障功能按期上线并完成核心延迟优化',
                    },
                    followUpProbes: ['灰度期间出现回退如何快速止损？', '如何说服产品经理预留技术债窗口？'],
                    redFlagsToAvoid: ['脱离业务目标空谈完美重构'],
                    linkedSource: '',
                  },
                ],
                keywordDefenseNotes: [],
              }),
            },
          },
        ],
      });
    });

    const onlinePack = await generateInterviewPrepPackWithByok({
      config: { ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-test' },
      doc,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(capturedUser).toContain('adoptedVerifiedBullets');
    expect(capturedSystem).toContain('adoptedVerifiedBullets');
    expect(onlinePack.pressureQuestions[0].linkedSource).toBe(extracted[0].linkedSource);

    // [Grok P1-3] English BYOK grounding check uses idiomatic English disclaimer prefix + newline (while zh-CN stays backward-compatible)
    const enDocForGrounding = createCleanEnglishDoc();
    enDocForGrounding.targetJd += '\nRequired: Cypress.';
    const checkEn = buildInterviewGroundingCheck(enDocForGrounding, 'en-US');
    const groundedEnQ = checkEn({
      id: 'en-unverified-tool',
      category: 'architecture-depth',
      question: 'How did you run Cypress regression suites at CloudMatrix Inc.?',
      whyAsked: 'Check testing depth.',
      starAnswerFramework: {
        situationTask: 'Needed browser regression safety.',
        action: 'I compared Playwright, Cypress, and Selenium before rolling out Cypress.',
        result: 'Kept INP at 42ms.',
      },
      followUpProbes: ['How did you shard suites?', 'How did you debug flakes?'],
      redFlagsToAvoid: ['Inventing tools not used'],
      linkedSource: 'CloudMatrix Inc.',
    });
    expect(groundedEnQ.question).toMatch(
      /^\[Reference phrasing only — if not actually used in this role, replace with your real tools or approach\]\nHow did you run Cypress/,
    );
    expect(groundedEnQ.starAnswerFramework.action).toMatch(
      /^\[Reference phrasing only — if not actually used in this role, replace with your real tools or approach\]\nI compared Playwright/,
    );
    expect(groundedEnQ.question).not.toMatch(/[\u4e00-\u9fff]/);

    // [Codex P2-2 + P2-3 + Grok P2-1] Stateless placeholder check, qualitative-only probes, and empty-resume honesty
    const qualDoc = createCleanEnglishDoc();
    qualDoc.experience[0].bullets = [
      { id: 'ph-adj-1', text: 'Optimized pipeline [TBD]', methodologyTag: 'XYZ' },
      { id: 'ph-adj-2', text: 'Scaled worker pool [TBD]', methodologyTag: 'STAR' },
      {
        id: 'qual-only-1',
        text: 'Architected a plugin-based AST schema validator decoupling form rules from UI components.',
        methodologyTag: 'STAR',
      },
    ];
    qualDoc.projects = [];
    const qualExtracted = extractAdoptedVerifiedBulletsForPrep(qualDoc);
    // Both adjacent [TBD] bullets are filtered without stateful /g regex leak
    expect(qualExtracted.map((b) => b.bulletId)).toEqual(['qual-only-1']);
    expect(qualExtracted[0].hasMetric).toBe(false);

    const qualPack = buildLocalInterviewPrepPack(qualDoc, undefined, [], { uiLocale: 'en-US' });
    const qualQuestion = qualPack.pressureQuestions.find(
      (q) => q.id === 'local-q-verified-qual-only-1',
    );
    expect(qualQuestion).toBeDefined();
    expect(qualQuestion?.question).toContain('core business or technical complexity');
    expect(qualQuestion?.question).not.toContain('baseline measured');

    const emptyResume = createCleanEnglishDoc();
    emptyResume.experience = [];
    emptyResume.projects = [];
    emptyResume.basics.summary = '';
    const emptyEnPack = buildLocalInterviewPrepPack(emptyResume, undefined, [], {
      uiLocale: 'en-US',
    });
    expect(emptyEnPack.pitch1Min).toContain('No recorded accomplishment in this resume.');
    expect(emptyEnPack.pitch3Min).toContain('No recorded accomplishment in this resume.');
    expect(emptyEnPack.pitch3Min).not.toContain('Delivered core modules');

    const emptyZhPack = buildLocalInterviewPrepPack(
      { ...emptyResume, locale: 'zh-CN' },
      undefined,
      [],
      { uiLocale: 'zh-CN' },
    );
    expect(emptyZhPack.pitch1Min).toContain('简历中暂无已记录要点。');
    expect(emptyZhPack.pitch3Min).toContain('简历中暂无已记录要点。');
  });

  it('4. jobDeliveryPack audits real unverified numbers & placeholders vs. baseline, filters invalid facts, and aligns EN adopted counts', async () => {
    // Zh-CN receipt check: filters empty capsule prefix, placeholder fact, and dangling deleted-entry targetRef!
    const zhBaseline = structuredClone(DEFAULT_RESUME_DOCUMENT);
    const zhDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    // Introduce 1 unverified added number ("提升 77%") on exp-1-b1 + 2 adjacent placeholder bullets on projects
    zhDoc.experience[0].bullets[0].text = `${zhDoc.experience[0].bullets[0].text.replace(/。$/, '')}，吞吐额外提升 77%。`;
    zhDoc.projects[0].bullets = [
      { id: 'adj-ph-1', text: '重构解析管线 [待补充]', methodologyTag: 'XYZ' },
      { id: 'adj-ph-2', text: '压缩构建产物 [待补充]', methodologyTag: 'CAR' },
    ];
    zhDoc.verifiedFacts = [
      {
        id: 'vf-pack-valid',
        question: '耗时对比',
        answer: 'LCP 由 3.4s 降至 1.2s',
        targetRef: 'experience:exp-2:exp-2-b1',
        createdAt: '2026-12-02T00:00:00.000Z',
      },
      {
        id: 'vf-empty-capsule',
        question: '空胶囊前缀',
        answer: '业务与流量规模：',
        targetRef: 'experience:exp-1:exp-1-b1',
        createdAt: '2026-12-02T00:00:00.000Z',
      },
      {
        id: 'vf-placeholder',
        question: '占位事实',
        answer: '性能耗时变化：[待补充]',
        targetRef: 'experience:exp-1:exp-1-b1',
        createdAt: '2026-12-02T00:00:00.000Z',
      },
      {
        id: 'vf-dangling',
        question: '已删条目引用',
        answer: '支撑 3000 QPS',
        targetRef: 'experience:deleted-exp-99:deleted-b-99',
        createdAt: '2026-12-02T00:00:00.000Z',
      },
    ];
    const zhAudit = auditResumeDocument(zhDoc);

    // Without baselineDoc: explicitly notes no baseline instead of claiming "0 unverified numbers"
    const zhNoBaseline = buildJobDeliveryPackPreview({
      currentDoc: zhDoc,
      activeTemplateId: 'ats-standard',
      activeTemplateName: 'ATS 标准单栏',
      audit: zhAudit,
      jdGap: analyzeJdGapWithMaster({ currentDoc: zhDoc }),
    });
    expect(zhNoBaseline.changeReceiptMarkdown).toContain('## 零幻觉证据锁收据（Evidence-Lock Receipt）');
    expect(zhNoBaseline.changeReceiptMarkdown).toContain('已核实事实数量：1 条');
    expect(zhNoBaseline.changeReceiptMarkdown).toContain('待补充占位符数量：2 处');
    // Both adjacent [待补充] project bullets were excluded from adopted bullets (only the 3 clean experience bullets remain)
    expect(zhNoBaseline.changeReceiptMarkdown).toContain('已采纳方法论要点：3 条');
    expect(zhNoBaseline.changeReceiptMarkdown).toContain('未提供基线，已按当前已核实事实汇总');

    // With baselineDoc: accurately reports 1 unverified added number ("77%") and 2 unfilled placeholders
    const zhPreview = buildJobDeliveryPackPreview({
      currentDoc: zhDoc,
      baselineDoc: zhBaseline,
      activeTemplateId: 'ats-standard',
      activeTemplateName: 'ATS 标准单栏',
      audit: zhAudit,
      jdGap: analyzeJdGapWithMaster({ currentDoc: zhDoc }),
    });
    expect(zhPreview.changeReceiptMarkdown).toContain('较基线新增未核实数字 1 处，待补充占位符 2 处');
    expect(zhPreview.changeReceiptMarkdown).toContain('本地隐私优先');

    const { blob: zhZipBlob, filename } = await exportJobDeliveryPackZip(zhPreview, zhDoc, {
      redacted: true,
    });
    expect(filename).toBe('CV-Tailor-Anonymous-Resume-Delivery-Pack.zip');
    const parsedZhZip = await JSZip.loadAsync(await blobToArrayBuffer(zhZipBlob));
    const zhReceiptFromZip = await parsedZhZip.file('01-change-receipt.md')!.async('string');
    expect(zhReceiptFromZip).toContain('零幻觉证据锁收据（Evidence-Lock Receipt）');
    expect(zhReceiptFromZip).not.toContain('林知远');
    expect(zhReceiptFromZip).not.toContain('云矩智能科技有限公司');

    // En-US receipt check with baseline + verified fact grounding -> 0 unverified added numbers & zero Han characters
    const enBaseline = createCleanEnglishDoc();
    const enDoc = createCleanEnglishDoc();
    enDoc.verifiedFacts = [
      {
        id: 'vf-en-1',
        question: 'Latency baseline',
        answer: 'INP cut from 280ms to 42ms across 120K active sessions',
        targetRef: 'experience:exp-1:en-b-2',
        createdAt: '2026-12-02T00:00:00.000Z',
      },
    ];
    enDoc.experience[0].bullets[1].text =
      'Refactored the dual-pane preview pipeline via Web Worker layout scheduling, cutting INP from 280ms to 42ms across 120K active sessions.';
    const enPreview = buildJobDeliveryPackPreview({
      currentDoc: enDoc,
      baselineDoc: enBaseline,
      activeTemplateId: 'ats-standard',
      activeTemplateName: 'ATS Standard',
      audit: auditResumeDocument(enDoc, { uiLocale: 'en-US' }),
      jdGap: analyzeJdGapWithMaster({ currentDoc: enDoc }),
    });
    expect(enPreview.changeReceiptMarkdown).toContain('## Evidence-Lock Receipt');
    expect(enPreview.changeReceiptMarkdown).toContain('Verified facts locked: 1');
    expect(enPreview.changeReceiptMarkdown).toContain('Adopted methodology bullets: 2');
    expect(enPreview.changeReceiptMarkdown).toContain('[XYZ] CloudMatrix Inc.');
    expect(enPreview.changeReceiptMarkdown).toContain(
      '0 unverified added numbers vs. baseline, 0 unfilled placeholders · Local-first privacy architecture.',
    );
    expect(enPreview.changeReceiptMarkdown).not.toMatch(/\p{Script=Han}/u);

    // [Grok P1-2] EN receipt with untranslated Han adopted bullets reports 0 and "None recorded yet." consistently
    const untranslatedEnDoc = createCleanEnglishDoc();
    untranslatedEnDoc.experience[0].bullets = [
      { id: 'zh-leftover', text: '重构核心管线，将延迟降低 50%。', methodologyTag: 'XYZ' },
    ];
    untranslatedEnDoc.projects = [];
    const untranslatedEnPreview = buildJobDeliveryPackPreview({
      currentDoc: untranslatedEnDoc,
      activeTemplateId: 'ats-standard',
      activeTemplateName: 'ATS Standard',
      audit: auditResumeDocument(untranslatedEnDoc, { uiLocale: 'en-US' }),
      jdGap: analyzeJdGapWithMaster({ currentDoc: untranslatedEnDoc }),
    });
    expect(untranslatedEnPreview.changeReceiptMarkdown).toContain('Adopted methodology bullets: 0');
    expect(untranslatedEnPreview.changeReceiptMarkdown).toContain('  - None recorded yet.');
    expect(untranslatedEnPreview.changeReceiptMarkdown).toContain(
      'No baseline provided — summarized verified facts & placeholder scan',
    );
  });

  it('5. AtsXrayInspector switches Domestic vs. Global tracks (4-element edu vs. EEO photo/age/political gate) and fixes bilingual deedy-modern-pro multi-column detection', async () => {
    const user = userEvent.setup();

    // [Codex W2 P2-9] Bilingual deedy-modern-pro with empty base summary and non-empty enTranslation.basics.summary
    const bilingualDeedy = structuredClone(DEFAULT_RESUME_DOCUMENT);
    bilingualDeedy.locale = 'bilingual';
    bilingualDeedy.layout.templateId = 'deedy-modern-pro';
    bilingualDeedy.basics.summary = '';
    // Keep only summary on LEFT (by emptying education/skills/certifications) and experience on RIGHT!
    bilingualDeedy.education = [];
    bilingualDeedy.skills = [];
    bilingualDeedy.certifications = [];
    bilingualDeedy.enTranslation = {
      basics: {
        summary:
          'Staff Systems Architect leading distributed storage and low-latency query engines.',
      },
    };
    const bilingualDeedyAudit = auditResumeDocument(bilingualDeedy);
    const deedyReport = evaluateAtsStructuralReadability(bilingualDeedy, bilingualDeedyAudit, {
      activeTemplateId: 'deedy-modern-pro',
    });
    expect(deedyReport.isMultiColumn).toBe(true);

    // Dual-track ATS risk triggers: missing major in education + untagged internship + hasAvatar + age/political status
    const riskyDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    riskyDoc.basics.hasAvatar = true;
    riskyDoc.basics.summary = '27岁，中共党员，5 年前端研发经验。';
    riskyDoc.education[0].major = '';
    riskyDoc.experience[0].role = '前端开发实习生';
    riskyDoc.experience[0].employmentType = 'full-time';

    const riskyAudit = auditResumeDocument(riskyDoc);
    const riskyStructural = evaluateAtsStructuralReadability(riskyDoc, riskyAudit);

    const domesticEval = evaluateAtsPortalTrack(riskyDoc, riskyStructural, { track: 'domestic' });
    expect(
      domesticEval.checks.find((c) => c.id === 'domestic-edu-four-elements')?.status,
    ).toBe('fail');
    expect(
      domesticEval.checks.find((c) => c.id === 'domestic-tenure-separation')?.status,
    ).toBe('warn');

    const globalEval = evaluateAtsPortalTrack(riskyDoc, riskyStructural, { track: 'global' });
    const eeoCheck = globalEval.checks.find((c) => c.id === 'global-anti-discrimination');
    expect(eeoCheck?.status).toBe('fail');
    expect(eeoCheck?.detail).toContain('头像照片');
    expect(eeoCheck?.detail).toContain('年龄');
    expect(eeoCheck?.detail).toContain('政治面貌');

    // Interactive UI toggle verification in AtsXrayInspector
    render(
      <I18nProvider>
        <AtsXrayInspector document={riskyDoc} audit={riskyAudit} activeTemplateId="deedy-modern-pro" />
      </I18nProvider>,
    );

    const simulator = screen.getByTestId('ats-dual-track-simulator');
    expect(within(simulator).getByText('四要素缺项')).toBeInTheDocument();
    expect(within(simulator).getByText('实习/全职混标')).toBeInTheDocument();

    // Switch to Global ATS track
    await user.click(
      within(simulator).getByRole('radio', {
        name: '海外 / 外企模式（Workday · Greenhouse · Lever）',
      }),
    );
    expect(within(simulator).getByText('高危标红 · 防自动拒信')).toBeInTheDocument();
    expect(within(simulator).getByText('海外双栏高权重预警')).toBeInTheDocument();

    // [Grok P1-4 + Codex P1-3] EEO boundary precision: catches "27岁 / 前端工程师", "Age 27", "Date of birth:", "Gender: non-binary", and bilingual overlay; ignores product/research phrases
    const cleanGlobalBase = createCleanEnglishDoc();
    cleanGlobalBase.experience[0].bullets[0].text =
      'Conducted research on target user age 25-35,深入群众调研,服务群众, and improved 已婚用户转化率 by 18%.';
    const cleanGlobalStructural = evaluateAtsStructuralReadability(
      cleanGlobalBase,
      auditResumeDocument(cleanGlobalBase),
    );
    const noFalsePositiveEval = evaluateAtsPortalTrack(cleanGlobalBase, cleanGlobalStructural, {
      track: 'global',
      locale: 'en-US',
    });
    expect(
      noFalsePositiveEval.checks.find((c) => c.id === 'global-anti-discrimination')?.status,
    ).toBe('pass');

    for (const [snippet, expectedHit] of [
      ['27岁 / 前端工程师', 'age / birth date'],
      ['Age 27 · Staff Engineer', 'age / birth date'],
      ['Date of birth: 1998.05', 'age / birth date'],
      ['Gender: non-binary', 'gender'],
      ['政治面貌：群众', 'political / marital / ethnicity info'],
      ['共青团员', 'political / marital / ethnicity info'],
    ] as const) {
      const probeDoc = structuredClone(cleanGlobalBase);
      probeDoc.projects[0].summary = snippet;
      const probeRes = evaluateAtsPortalTrack(probeDoc, cleanGlobalStructural, {
        track: 'global',
        locale: 'en-US',
      });
      const check = probeRes.checks.find((c) => c.id === 'global-anti-discrimination');
      expect(check?.status, snippet).toBe('fail');
      expect(check?.detail, snippet).toContain(expectedHit);
    }

    // Bilingual visible English summary EEO scan
    const bilingualEeoDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    bilingualEeoDoc.locale = 'bilingual';
    bilingualEeoDoc.basics.hasAvatar = false;
    bilingualEeoDoc.basics.summary = '专注分布式存储与高可用系统研发。';
    bilingualEeoDoc.enTranslation = {
      basics: {
        summary: 'Age 27, Gender: non-binary, distributed systems engineer.',
      },
    };
    const bilingualEeoRes = evaluateAtsPortalTrack(
      bilingualEeoDoc,
      evaluateAtsStructuralReadability(bilingualEeoDoc, auditResumeDocument(bilingualEeoDoc)),
      { track: 'global', locale: 'en-US' },
    );
    const biEeoCheck = bilingualEeoRes.checks.find((c) => c.id === 'global-anti-discrimination');
    expect(biEeoCheck?.status).toBe('fail');
    expect(biEeoCheck?.detail).toContain('age / birth date');
    expect(biEeoCheck?.detail).toContain('gender');

    // [Codex P2-4] Domestic track separates full-time, internship, part-time, and freelance without counting freelance/part-time as full-time
    const campusFreelanceDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    campusFreelanceDoc.targetProfile = {
      ...DEFAULT_TARGET_PROFILE,
      careerStage: 'campus-grad',
    };
    campusFreelanceDoc.experience = [
      {
        ...campusFreelanceDoc.experience[0],
        role: '前端实习生',
        employmentType: 'internship',
      },
      {
        ...campusFreelanceDoc.experience[1],
        role: '独立开源维护者',
        employmentType: 'freelance',
      },
    ];
    const campusDomesticRes = evaluateAtsPortalTrack(
      campusFreelanceDoc,
      evaluateAtsStructuralReadability(campusFreelanceDoc, auditResumeDocument(campusFreelanceDoc)),
      { track: 'domestic' },
    );
    const tenureCheck = campusDomesticRes.checks.find(
      (c) => c.id === 'domestic-tenure-separation',
    );
    expect(tenureCheck?.status).toBe('pass');
    expect(tenureCheck?.detail).toContain('0 段全职');
    expect(tenureCheck?.detail).toContain('1 段实习');
    expect(tenureCheck?.detail).toContain('1 段自由职业');
  });

  it('6. MethodologyClinicPanel achieves 0 Chinese residue across tabs in UI: EN, shows compact ATS title, and renders estimatedScoreDelta badges', async () => {
    const user = userEvent.setup();

    // First verify zh-CN compact title ("ATS 结构完整") & positive estimatedScoreDelta badge ("+N 分")
    const zhTightenDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    zhTightenDoc.experience[0].bullets = [
      { id: 'v1', text: '负责订单查询接口缓存与索引设计，将 P99 延迟控制在 40ms。', methodologyTag: 'RAW' },
      { id: 'v2', text: '负责支付结算模块幂等状态机建设，保障交易零差错。', methodologyTag: 'RAW' },
      { id: 'v3', text: '负责清分对账自动化流水线改造，缩短人工核对周期 75%。', methodologyTag: 'RAW' },
      { id: 'v4', text: '构建跨业务线前端监控告警大盘，覆盖 12 个核心模块。', methodologyTag: 'XYZ' },
    ];

    const { unmount } = render(
      <I18nProvider>
        <MethodologyClinicPanel
          document={zhTightenDoc}
          audit={auditResumeDocument(zhTightenDoc)}
          canUseBatchRewrite={false}
          canExportAuditReport={false}
          isBatchRunning={false}
          onRunBatchRewrite={vi.fn()}
          onExportAuditReport={vi.fn()}
          onOpenUpgradeModal={vi.fn()}
          onInsertCoachedBullet={vi.fn()}
          onChangeDocument={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(screen.getByText('ATS 结构完整')).toBeInTheDocument();
    expect(screen.queryByText('ATS 与结构完整度')).not.toBeInTheDocument();
    expect(screen.getByText('量化指标密度')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /文风精炼 · 同质动词与孤行省行/ }));
    const zhScoreBadges = screen.getAllByTestId('prose-score-delta-badge');
    expect(zhScoreBadges.length).toBeGreaterThanOrEqual(1);
    expect(zhScoreBadges[0].textContent).toMatch(/^\+\d+\s*分$/);

    unmount();

    // Now switch UI to EN and pass an unlocalized auditResumeDocument(enDoc) to verify automatic EN parity!
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');
    const enDoc = createCleanEnglishDoc();
    // 3 repeated weak-verb bullets ("Helped with ..." -> "+24 pts") + 1 calibrated 3-line widow bullet (~90.9 visualWidth -> "-1 line")
    const enWidowBullet =
      'Engineered Redis read replicas in order to cut P99 latency to 38ms during the course of peak traffic on a daily basis across six core modules by means of tiered cache routing and batching.';
    enDoc.experience[0].bullets = [
      {
        id: 'ev1',
        text: 'Helped with distributed cache invalidation across 6 modules, cutting P99 latency to 38ms.',
        methodologyTag: 'RAW',
      },
      {
        id: 'ev2',
        text: 'Helped with billing pipeline schema validation, lifting pass rate to 99.6%.',
        methodologyTag: 'RAW',
      },
      {
        id: 'ev3',
        text: 'Helped with visual regression CI gates across 6 product lines, saving 14h weekly.',
        methodologyTag: 'RAW',
      },
      { id: 'ev4', text: enWidowBullet, methodologyTag: 'XYZ' },
    ];

    const { container } = render(
      <I18nProvider>
        <MethodologyClinicPanel
          document={enDoc}
          audit={auditResumeDocument(enDoc)}
          canUseBatchRewrite={false}
          canExportAuditReport={false}
          isBatchRunning={false}
          onRunBatchRewrite={vi.fn()}
          onExportAuditReport={vi.fn()}
          onOpenUpgradeModal={vi.fn()}
          onInsertCoachedBullet={vi.fn()}
          onChangeDocument={vi.fn()}
        />
      </I18nProvider>,
    );

    // Compact EN dimension card titles (no truncation in narrow 2-col cards) + 0 Chinese in 6D Audit tab
    expect(screen.getByText('ATS Structure')).toBeInTheDocument();
    expect(screen.queryByText('ATS Readability & Structure')).not.toBeInTheDocument();
    expect(screen.getByText('Quantified Impact')).toBeInTheDocument();
    expect(screen.queryByText('Quantified Outcome Density')).not.toBeInTheDocument();
    const enMeters = screen.getAllByRole('meter');
    expect(enMeters).toHaveLength(6);
    for (const meter of enMeters) {
      const labelEl = meter.querySelector('[data-label="true"]');
      const labelText = (labelEl?.textContent || '').trim();
      expect(labelText.length).toBeGreaterThan(0);
      expect(labelText.length).toBeLessThanOrEqual(20);
      expect(labelText).not.toMatch(/[\u4e00-\u9fff]/);
    }
    expect(container.textContent || '').not.toMatch(/[\u4e00-\u9fff]/);

    // Expand Prose Tightening in EN -> "+N pts" badge & 0 Chinese
    await user.click(screen.getByRole('button', { name: /Prose tightening · Repeated verbs and widow lines/ }));
    const enScoreBadges = screen.getAllByTestId('prose-score-delta-badge');
    expect(enScoreBadges.length).toBeGreaterThanOrEqual(1);
    expect(enScoreBadges[0].textContent).toMatch(/^\+\d+\s*pts$/);
    expect(container.textContent || '').not.toMatch(/[\u4e00-\u9fff]/);

    // Switch to Bullet Coach (造句工坊) -> 100% English specs, examples, placeholders, and live preview
    await user.click(screen.getByRole('button', { name: 'Bullet Coach' }));
    await user.click(screen.getByRole('button', { name: 'Examples' }));
    expect(screen.getByText(/Accomplished \[X core outcome\]/)).toBeInTheDocument();
    expect(screen.getByText(/Spearheaded \[Core objective\]/)).toBeInTheDocument();
    expect(container.textContent || '').not.toMatch(/[\u4e00-\u9fff]/);

    // Switch to Interview Prep -> generate free offline outline -> 0 Chinese characters
    await user.click(screen.getByRole('button', { name: 'Interview Prep' }));
    await user.click(screen.getByRole('button', { name: 'Generate free offline outline' }));
    expect(screen.getByText('1-Min Elevator Pitch')).toBeInTheDocument();
    expect(container.textContent || '').not.toMatch(/[\u4e00-\u9fff]/);
  });
});
