import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '@/App';
import { I18nProvider, UI_LOCALE_STORAGE_KEY } from '@/core/i18n';
import { applyManualEnglishOverlayEdit } from '@/core/bilingualTranslator';
import { DEFAULT_RESUME_DOCUMENT } from '@/core/sampleResumes';
import { DEFAULT_TARGET_PROFILE, type ResumeDocument, type VerifiedFact } from '@/core/resumeSchema';
import * as storageRepository from '@/core/storageRepository';
import type { ResumeDocMeta } from '@/core/storageRepository';
import { DEFAULT_BYOK_CONFIG, saveByokConfig, type ByokConfig } from '@/byok/byokClient';
import * as documentParser from '@/core/documentParser';
import * as interviewPrepEngine from '@/methodology/interviewPrepEngine';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';
import { analyzeJdGapWithMaster } from '@/methodology/jdGapAnalyzer';
import * as resumeOptimizer from '@/methodology/resumeOptimizer';
import { computeReadableDiff, type BatchPolishResult, type SingleBulletRewriteResult } from '@/methodology/resumeOptimizer';
import { saveBatchJdQueue, type BatchJdItem } from '@/methodology/batchJdQueue';
import { BatchJdQueueModal } from '@/components/BatchJdQueueModal';
import * as batchReviewModule from '@/components/BatchReviewModal';
import { BatchReviewModal, type BatchReviewSelection } from '@/components/BatchReviewModal';
import { BulletEditorRow } from '@/components/editor/BulletEditorRow';
import { toast } from '@/components/base/toast/toast';
import {
  BeforeAfterCurtainStage,
  buildAfterFlagshipDocument,
  buildBeforeDraftDocument,
  hasOwnershipEscalation,
  verifyCurtainBeforeAfterPairs,
} from '@/components/aha/BeforeAfterCurtainStage';
import { LandingPage } from '@/pages/LandingPage';
import { EditionPricingModal } from '@/components/EditionPricingModal';
import { getOrCreateDeviceId } from '@/core/licenseService';
import type { LicenseState } from '@/core/editionManager';
import { generateEd25519KeyPairPem, generateSignedShopKey, processLicenseAction, type LicenseRecord } from '../../api/license';
import {
  AtsXrayInspector,
  buildSimulatedInterleavedLines,
  getEffectiveSectionOrder,
  resolveMultiColumnSplitSpec,
} from '@/templates/AtsXrayInspector';
import { getTemplateManifest } from '@/templates/renderer/templateManifest';
import { DocumentHubDrawer, DOCHUB_DRAFT_STORAGE_KEY } from '@/components/DocumentHubDrawer';
import { ResumeImportModal } from '@/components/ResumeImportModal';
import { EnglishTranslationModal } from '@/components/EnglishTranslationModal';
import { MethodologyClinicPanel } from '@/components/MethodologyClinicPanel';

function makeMasterAndTailoredDocs() {
  const master = structuredClone(DEFAULT_RESUME_DOCUMENT);
  master.id = 'master-w2-test';
  master.title = '全量母版简历';
  master.targetRole = '后端工程师';
  master.targetProfile = { ...master.targetProfile, roleCategory: 'backend', roleSubcategory: '' };
  master.experience = [
    {
      ...master.experience[0],
      id: 'exp-w2-1',
      company: '云杉科技',
      role: '高级后端工程师',
      techStack: ['Kafka', 'Go'],
      bullets: [
        {
          id: 'b-kafka-1',
          text: '主导基于 Kafka 的高并发订单异步削峰链路改造，峰值 QPS 提升至 2400。',
        },
        {
          id: 'b-weak-2',
          text: '负责日常接口开发和维护工作，配合产品上线。',
        },
      ],
    },
  ];
  master.projects = [
    {
      ...master.projects[0],
      id: 'proj-w2-1',
      name: '实时风控网关',
      summary: '基于 Go 与 Kubernetes 构建多活网关集群。',
      techStack: ['Kubernetes'],
      bullets: [{ id: 'pb-1', text: '使用 Kubernetes 部署风控服务并实现自动扩缩容。' }],
    },
  ];
  master.skills = [{ id: 'sk-w2-1', category: '后端与中间件', items: ['Redis', 'Kafka', 'Go'] }];
  master.verifiedFacts = [];

  const tailored = structuredClone(master);
  tailored.id = 'tailored-w2-test';
  tailored.title = '星河支付 · 高级后端架构师';
  tailored.targetRole = '高级后端架构师';
  tailored.targetJd =
    '岗位：高级后端架构师\n公司：星河支付\n任职要求：精通 Kafka、Redis、Kubernetes、Rust 与分布式架构。';
  // Remove Kafka and Redis from tailored so master has both experience-proven (Kafka) and skill-only (Redis)
  tailored.experience[0].bullets = [
    { id: 'b-tailored-1', text: '主导高并发订单异步削峰链路改造，峰值 QPS 提升至 2400。' },
    { id: 'b-weak-2', text: '负责日常接口开发和维护工作，配合产品上线。' },
  ];
  tailored.experience[0].techStack = ['Go'];
  tailored.skills = [{ id: 'sk-tailored-1', category: '语言', items: ['Go'] }];

  return { master, tailored };
}

describe('Route B Wave 2 Modal & Panel Upgrades', () => {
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

  it('BatchJdQueueModal: auto-collapses input after analysis, shows Top-5 win-rate strip, #1 crown, expandable +N chips, master experience evidence, and stores recommended preview template', async () => {
    const user = userEvent.setup();
    const { master, tailored } = makeMasterAndTailoredDocs();

    const preAnalyzedQueue: BatchJdItem[] = [
      {
        id: 'jd-top-1',
        company: '星河支付',
        roleTitle: '高级前端架构师',
        jdText: 'TypeScript React Vite Monorepo WebAssembly Playwright Tailwind Docker GraphQL',
        status: 'done',
        createdAt: '2026-11-20T00:00:00.000Z',
        updatedAt: '2026-11-20T00:00:00.000Z',
        result: {
          overallScore: 91,
          jdFitScore: 88,
          matchedKeywords: ['TypeScript', 'React', 'Vite', 'Monorepo', 'Zod', 'Vitest', 'WCAG', 'SSE'],
          masterRecoverableKeywords: ['Kafka', 'Redis'],
          masterExperienceRecoverableKeywords: ['Kafka'],
          missingKeywords: ['WebAssembly'],
          priorityActions: [
            {
              id: 'act-1',
              severity: 'medium',
              module: '量化密度',
              message: '建议补充性能基线对比',
              fixHint: '写明优化前后耗时',
            },
          ],
          recommendedTemplateId: 'deedy-modern-pro',
        },
      },
      {
        id: 'jd-second-2',
        company: '极光智能',
        roleTitle: 'AI 应用工程师',
        jdText: 'RAG Agent LLM Python',
        status: 'done',
        createdAt: '2026-11-19T00:00:00.000Z',
        updatedAt: '2026-11-19T00:00:00.000Z',
        result: {
          overallScore: 82,
          jdFitScore: 64,
          matchedKeywords: ['TypeScript'],
          masterRecoverableKeywords: [],
          masterExperienceRecoverableKeywords: [],
          missingKeywords: ['Python', 'vLLM'],
          priorityActions: [],
          recommendedTemplateId: 'ai-architect-pro',
        },
      },
    ];
    saveBatchJdQueue(preAnalyzedQueue);

    const onCreateTailoredDoc = vi.fn(() => 'derived-doc-1');

    render(
      <I18nProvider>
        <BatchJdQueueModal
          isOpen
          onOpenChange={vi.fn()}
          masterResume={master}
          currentResume={tailored}
          existingDocCount={1}
          maxDocs={2}
          isPro={false}
          onCreateTailoredDoc={onCreateTailoredDoc}
        />
      </I18nProvider>,
    );

    // 1. Input area auto-collapsed to 1-row bar with expand button
    expect(screen.getByText(/已完成 2 \/ 2 个岗位胜率排序/)).toBeInTheDocument();
    expect(screen.queryByLabelText('粘贴多份岗位描述')).not.toBeInTheDocument();

    // Expand input area on click
    await user.click(screen.getByRole('button', { name: /\+ 继续添加\/编辑岗位/ }));
    expect(screen.getByLabelText('粘贴多份岗位描述')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '收起输入区' }));
    expect(screen.queryByLabelText('粘贴多份岗位描述')).not.toBeInTheDocument();

    // 2. Multi-role win-rate strip & #1 crown highlight
    expect(screen.getByLabelText('多岗胜率分布')).toBeInTheDocument();
    expect(screen.getByText('#1 最高胜率')).toBeInTheDocument();

    // 3. Expandable +2 chips (8 matched keywords -> first 6 shown, WCAG & SSE hidden until expanded)
    expect(screen.queryByText('WCAG')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+2 展开' }));
    expect(screen.getByText('WCAG')).toBeInTheDocument();
    expect(screen.getByText('SSE')).toBeInTheDocument();

    // 4. Master experience prose recoverable keywords distinguished from skills-only
    expect(screen.getByText(/母版经历\/项目正文已有 1 项实证可零编造带回/)).toBeInTheDocument();
    expect(screen.getByText(/仅母版技能栏\/摘要提及 \(1\)/)).toBeInTheDocument();

    // 5. Deriving invokes callback with per-doc recommendedPreviewTemplateId and never pollutes global sessionStorage
    const createButtons = screen.getAllByRole('button', { name: '创建定向版' });
    await user.click(createButtons[0]);
    expect(onCreateTailoredDoc).toHaveBeenCalledTimes(1);
    expect(onCreateTailoredDoc).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        company: '星河支付',
        roleTitle: '高级前端架构师',
        recommendedPreviewTemplateId: 'deedy-modern-pro',
      }),
    );
    expect(sessionStorage.length).toBe(0);
  });

  it('BatchReviewModal: renders green Risk Guard trust bar when clean, toggles Diff/Preview, and supports in-place editing with live verifyEditedCandidate re-verification', async () => {
    const user = userEvent.setup();
    const onApplySelected = vi.fn();

    const cleanProposal: BatchPolishResult = {
      polishedSummary: '5 年后端研发经验，专注订单系统架构与稳定性建设。',
      summaryRationale: '精炼个人总结表达',
      bulletUpdates: [
        {
          bulletId: 'b-1',
          rewrittenText: '参与订单查询缓存优化，降低核心接口延迟。',
          frameworkApplied: 'XYZ',
          rationale: '去除冗余口语',
        },
      ],
      reproducibilityHash: 'hash-clean',
      fromDeterministicCache: false,
      seedUsed: 1,
      latencyMs: 20,
      originalSummary: '5 年后端研发经验，性格开朗，负责订单系统开发。',
      summaryDiffTokens: computeReadableDiff(
        '5 年后端研发经验，性格开朗，负责订单系统开发。',
        '5 年后端研发经验，专注订单系统架构与稳定性建设。',
      ),
      summaryDefaultChecked: true,
      summaryRiskWarnings: [],
      summaryUnverifiedNumbers: [],
      detailedUpdates: [
        {
          bulletId: 'b-1',
          contextTitle: '云杉科技 · 后端工程师',
          originalText: '参与了订单查询缓存优化，降低了核心接口延迟。',
          rewrittenText: '参与订单查询缓存优化，降低核心接口延迟。',
          frameworkApplied: 'XYZ',
          rationale: '去除冗余口语',
          diffTokens: computeReadableDiff(
            '参与了订单查询缓存优化，降低了核心接口延迟。',
            '参与订单查询缓存优化，降低核心接口延迟。',
          ),
          defaultChecked: true,
          riskWarnings: [],
          unverifiedNumbers: [],
        },
      ],
    };

    const { rerender } = render(
      <I18nProvider>
        <BatchReviewModal
          proposal={cleanProposal}
          onApplySelected={onApplySelected}
          onClose={vi.fn()}
        />
      </I18nProvider>,
    );

    // Positive emerald/lime trust bar when 0 risks
    expect(screen.getByText('Risk Guard 已核验 · 0 处未核实数字与职责夸大')).toBeInTheDocument();

    // Toggle to clean preview mode on bullet card
    const previewButtons = screen.getAllByRole('button', { name: '成句预览' });
    await user.click(previewButtons[1]);
    expect(screen.getByText('参与订单查询缓存优化，降低核心接口延迟。')).toBeInTheDocument();

    // Now test Risk-Guard-intercepted proposal with in-place fix & live re-verification
    const riskyProposal: BatchPolishResult = {
      ...cleanProposal,
      detailedUpdates: [
        {
          bulletId: 'b-risk-1',
          contextTitle: '云杉科技 · 后端工程师',
          originalText: '参与订单接口性能优化。',
          rewrittenText: '主导订单接口性能优化，延迟降低 65%。',
          frameworkApplied: 'XYZ',
          rationale: '补充结果表述',
          diffTokens: computeReadableDiff(
            '参与订单接口性能优化。',
            '主导订单接口性能优化，延迟降低 65%。',
          ),
          defaultChecked: false,
          unverifiedNumbers: ['65%'],
          riskWarnings: ['改写新增了原文未支撑的职责表述「主导」'],
        },
      ],
      bulletUpdates: [
        {
          bulletId: 'b-risk-1',
          rewrittenText: '主导订单接口性能优化，延迟降低 65%。',
          frameworkApplied: 'XYZ',
          rationale: '补充结果表述',
        },
      ],
    };

    rerender(
      <I18nProvider>
        <BatchReviewModal
          proposal={riskyProposal}
          verifiedFacts={['实测 P99 降低 28%']}
          onApplySelected={onApplySelected}
          onClose={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Risk Guard 已拦截 1 处');

    // P0-01: Unverified red item checkbox MUST be disabled and cannot be checked or submitted before inline fix passes
    const allCheckboxes = screen.getAllByRole('checkbox');
    const riskyCheckbox = allCheckboxes[allCheckboxes.length - 1];
    expect(riskyCheckbox).toBeDisabled();
    expect(riskyCheckbox).not.toBeChecked();

    // Open in-place editor
    await user.click(screen.getByRole('button', { name: '就地修正数字/措辞' }));
    const editor = screen.getByLabelText('就地修正改写文本（实时复验）');

    // Still flagged before fixing
    expect(screen.getByText(/仍有 .* 项风险待修正/)).toBeInTheDocument();

    // Fix ownership back to "参与" and use the verified figure "28%"
    await user.clear(editor);
    await user.type(editor, '参与订单接口性能优化，实测 P99 降低 28%。');

    // Live verifyEditedCandidate passes!
    expect(screen.getByText('Risk Guard 实时复验通过 · 已绿灯放行')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '保存修正并勾选采纳' }));

    // Risk count drops to 0 -> positive green trust bar appears and item is checked
    expect(screen.getByText('Risk Guard 已核验 · 0 处未核实数字与职责夸大')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /采纳已选 \(2\)/ }));
    expect(onApplySelected).toHaveBeenCalledWith({
      applySummary: true,
      selectedBulletIds: ['b-risk-1'],
      editedBullets: {
        'b-risk-1': '参与订单接口性能优化，实测 P99 降低 28%。',
      },
    });
  });

  it('DocumentHubDrawer: surfaces free master evidence recovery with original snippets in Hub tab, locks free Compare button, and restores JD draft across upgrade round-trip', async () => {
    const user = userEvent.setup();
    const { master, tailored } = makeMasterAndTailoredDocs();
    const docsMeta: ResumeDocMeta[] = [
      {
        id: master.id,
        title: master.title,
        role: 'master',
        createdAt: master.updatedAt,
        updatedAt: master.updatedAt,
      },
      {
        id: tailored.id,
        title: tailored.title,
        role: 'tailored',
        parentId: master.id,
        targetJobTitle: tailored.targetRole,
        createdAt: tailored.updatedAt,
        updatedAt: tailored.updatedAt,
      },
    ];

    const onAdoptMasterKeyword = vi.fn();
    const onOpenUpgradeModal = vi.fn();
    const onLoadDocumentById = (id: string) =>
      id === master.id ? master : id === tailored.id ? tailored : null;

    const { unmount } = render(
      <I18nProvider>
        <DocumentHubDrawer
          isOpen
          activeDoc={tailored}
          documents={docsMeta}
          maxDocuments={2}
          allowCrossVersionDiff={false}
          onSwitchDocument={vi.fn()}
          onCreateTailoredFromMaster={vi.fn()}
          onSetMasterRole={vi.fn()}
          onDeleteDocument={vi.fn()}
          onLoadDocumentById={onLoadDocumentById}
          onAdoptMasterKeyword={onAdoptMasterKeyword}
          onOpenUpgradeModal={onOpenUpgradeModal}
          onClose={vi.fn()}
        />
      </I18nProvider>,
    );

    // 1. Free master evidence recall card is visible directly in main Hub tab
    expect(screen.getByText('母版零编造实证召回')).toBeInTheDocument();
    expect(screen.getByText('来自经历正文实证')).toBeInTheDocument();
    expect(screen.getByText('仅来自技能栏')).toBeInTheDocument();
    expect(
      screen.getByText(/主导基于 Kafka 的高并发订单异步削峰链路改造，峰值 QPS 提升至 2400/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '补回 Kafka' }));
    expect(onAdoptMasterKeyword).toHaveBeenCalledWith('Kafka');

    // 2. Compare button carries Pro lock hint in community mode
    const compareBtn = screen.getByRole('button', { name: '与当前对比' });
    expect(compareBtn).toHaveAttribute('title', 'Pro 功能：跨版本结构化 Diff 对比');

    // 3. Draft persists across Free 2/2 quota upgrade round-trip
    const jdInput = screen.getByLabelText(/粘贴目标岗位 JD/);
    await act(async () => {
      fireEvent.change(jdInput, { target: { value: '【字节跳动】Staff 后端工程师\n精通 Go、Kafka、分布式存储' } });
    });
    await user.click(screen.getByRole('button', { name: '升级解锁更多版本' }));
    expect(onOpenUpgradeModal).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(DOCHUB_DRAFT_STORAGE_KEY)).toContain('Staff 后端工程师');

    // Unmount and remount (simulating returning after upgrade) -> draft auto-restored!
    unmount();
    const reopenedDrawer = (
      <I18nProvider>
        <DocumentHubDrawer
          isOpen
          activeDoc={tailored}
          documents={docsMeta}
          maxDocuments={999}
          allowCrossVersionDiff={true}
          onSwitchDocument={vi.fn()}
          onCreateTailoredFromMaster={vi.fn()}
          onSetMasterRole={vi.fn()}
          onDeleteDocument={vi.fn()}
          onLoadDocumentById={onLoadDocumentById}
          onAdoptMasterKeyword={onAdoptMasterKeyword}
          onOpenUpgradeModal={onOpenUpgradeModal}
          onClose={vi.fn()}
        />
      </I18nProvider>
    );
    await act(async () => { render(reopenedDrawer); });

    expect((screen.getByLabelText(/粘贴目标岗位 JD/) as HTMLTextAreaElement).value).toContain(
      'Staff 后端工程师',
    );
  });

  it('ResumeImportModal: caches File across back-to-add-JD, shows interactive CMap recovery card without raw engine string, and displays first instant coaching candidate', async () => {
    const user = userEvent.setup();
    const { master } = makeMasterAndTailoredDocs();
    const onOpenByokModal = vi.fn();

    const weakDoc = structuredClone(master);
    weakDoc.targetJd = '';
    weakDoc.experience[0].bullets = [
      { id: 'b-weak', text: '负责公司订单系统的日常开发和维护工作。' },
    ];
    const weakAudit = auditResumeDocument(weakDoc);
    const emptyJdGap = analyzeJdGapWithMaster({ currentDoc: weakDoc });

    const parseFileSpy = vi
      .spyOn(documentParser, 'parseResumeFile')
      .mockResolvedValueOnce({
        document: weakDoc,
        initialAudit: weakAudit,
        jdGapReport: emptyJdGap,
        sourceFileName: 'candidate-old.pdf',
        sourceFormat: 'pdf',
        parserEngine: 'rule',
        rawText: '张明轩 后端工程师',
        mappedCoverageRate: 32,
        warnings: ['检测到 PDF 文本层字体映射异常（CMap 缺失），已自动熔断文本层。'],
      })
      .mockResolvedValueOnce({
        document: { ...weakDoc, targetJd: '岗位：后端工程师\n精通 Kafka' },
        initialAudit: weakAudit,
        jdGapReport: analyzeJdGapWithMaster({
          currentDoc: weakDoc,
          targetJd: '岗位：后端工程师\n精通 Kafka',
        }),
        sourceFileName: 'candidate-old.pdf',
        sourceFormat: 'pdf',
        parserEngine: 'rule',
        rawText: '张明轩 后端工程师',
        mappedCoverageRate: 92,
        warnings: [],
      });

    render(
      <I18nProvider>
        <ResumeImportModal
          isOpen
          fallbackDoc={DEFAULT_RESUME_DOCUMENT}
          byokConfig={DEFAULT_BYOK_CONFIG}
          onConfirmImport={vi.fn()}
          onOpenByokModal={onOpenByokModal}
          onClose={vi.fn()}
        />
      </I18nProvider>,
    );

    // Upload a PDF file
    const fileInput = screen.getByLabelText('选择要上传的简历文件');
    const pdfFile = new File(['%PDF-1.4 fake'], 'candidate-old.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    // Human-readable parser label (no raw "引擎：rule")
    expect(await screen.findByText('本地规则高速解析')).toBeInTheDocument();
    expect(screen.queryByText(/引擎：rule/)).not.toBeInTheDocument();

    // Interactive CMap recovery card with both action buttons
    expect(screen.getByText(/检测到 PDF 文本层乱码或有效文本覆盖偏低/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '改用纯文本粘贴导入' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '前往配置视觉直读' }));
    expect(onOpenByokModal).toHaveBeenCalledTimes(1);

    // First instant 0-Key improvement preview card
    expect(screen.getByText('零 Key 即刻发现 1 处高优改善')).toBeInTheDocument();
    expect(screen.getByText('负责公司订单系统的日常开发与维护。')).toBeInTheDocument();

    // Click "返回补充目标 JD" -> keeps cached File reference and auto-expands JD accordion!
    await user.click(screen.getByRole('button', { name: '返回补充目标 JD' }));
    expect(screen.getByText('candidate-old.pdf')).toBeInTheDocument();
    const jdInput = screen.getByLabelText('粘贴目标岗位 JD');
    await user.type(jdInput, '岗位：后端工程师\n精通 Kafka');

    // Re-parse using cached File without re-uploading
    await user.click(screen.getByRole('button', { name: '直接重新解析已选文件' }));
    await waitFor(() => {
      expect(parseFileSpy).toHaveBeenCalledTimes(2);
    });
    expect(parseFileSpy.mock.calls[1][0].file).toBe(pdfFile);
    expect(parseFileSpy.mock.calls[1][0].targetJd).toContain('Kafka');
  });

  it('EnglishTranslationModal: hides internal block IDs, filters by All/Pending/Locked, and localizes in en-US', async () => {
    const { master } = makeMasterAndTailoredDocs();
    const lockedMaster = applyManualEnglishOverlayEdit(master, 'basics', (ov) => ({
      ...ov,
      basics: {
        ...ov.basics,
        fullName: 'Zhiyuan Lin',
        headline: 'Backend Engineer',
        summary: 'Summary.',
      },
    }));

    render(
      <I18nProvider>
        <EnglishTranslationModal
          isOpen
          onClose={vi.fn()}
          doc={lockedMaster}
          onChangeDoc={vi.fn()}
          onSyncIncremental={vi.fn()}
          onDeriveEnglishDoc={vi.fn()}
        />
      </I18nProvider>,
    );

    // Zero internal block IDs exposed in UI
    expect(document.body.textContent).not.toContain('区块 ID');
    expect(document.body.textContent).not.toContain(`exp:${lockedMaster.experience[0].id}`);
    expect(screen.getByText(/工作经历 #1 · 职责要点/)).toBeInTheDocument();

    // Filter to Locked -> only Basics section stays visible, Experience hidden
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /已锁定 \(1\)/ })); });
    expect(screen.getByText('基础信息与个人优势')).toBeInTheDocument();
    expect(screen.queryByText(/工作经历 #1 · 云杉科技/)).not.toBeInTheDocument();

    // Filter to Pending -> Basics (locked) hidden, Experience visible
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /待同步 \(/ })); });
    expect(screen.queryByText('基础信息与个人优势')).not.toBeInTheDocument();
    expect(screen.getByText(/工作经历 #1 · 云杉科技/)).toBeInTheDocument();

    // Verify en-US localization by remounting under en-US I18nProvider
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');
    cleanup();
    const localizedWorkbench = (
      <I18nProvider>
        <EnglishTranslationModal
          isOpen
          onClose={vi.fn()}
          doc={lockedMaster}
          onChangeDoc={vi.fn()}
          onSyncIncremental={vi.fn()}
          onDeriveEnglishDoc={vi.fn()}
        />
      </I18nProvider>
    );
    await act(async () => { render(localizedWorkbench); });
    expect(screen.getByText('Bilingual English Translation Workbench')).toBeInTheDocument();
    expect(screen.getByText('Status filter')).toBeInTheDocument();
  });

  it('MethodologyClinicPanel: persists advisory report & skipped questions across remount, shows empty-JD teaser, unlocks free offline interview outline, wires fact follow-up jump, and unifies JD match rate', async () => {
    const user = userEvent.setup();
    const { master, tailored } = makeMasterAndTailoredDocs();
    const onLocateIssue = vi.fn();

    const byokConfig: ByokConfig = {
      ...DEFAULT_BYOK_CONFIG,
      apiKey: 'sk-test-valid-key-for-clinic',
      model: 'deepseek-chat',
    };

    vi.spyOn(interviewPrepEngine, 'runAdvisoryConsultWithByok').mockResolvedValue({
      readOnly: true,
      diagnosisSummary: '核心经历缺少业务影响闭环。',
      directAnswer: '建议优先量化吞吐与稳定性指标。',
      jdGapBreakdown: [
        {
          gap: 'Kafka 削峰细节不足',
          severity: 'high',
          actionPlan: '从母版召回峰值 QPS 2400 实证',
        },
      ],
      roleLevelUpgradeStrategy: ['突出跨团队架构治理范围'],
      rewritePriorities: [
        {
          target: '云杉科技 · 高级后端工程师',
          why: '存在弱动词开头',
          direction: '改为量化成果叙事',
        },
      ],
      modelUsed: 'deepseek-chat',
      seedUsed: 42,
      latencyMs: 120,
    });

    // 1. Test empty JD teaser card
    const noJdDoc: ResumeDocument = {
      ...structuredClone(master),
      id: 'clinic-no-jd-doc',
      targetJd: '',
    };
    const noJdAudit = auditResumeDocument(noJdDoc);

    const { unmount: unmountNoJd } = render(
      <I18nProvider>
        <MethodologyClinicPanel
          document={noJdDoc}
          audit={noJdAudit}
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

    expect(screen.getByText(/粘贴目标 JD 后即可开启双向高亮/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '前往定位栏粘贴 JD' }));
    expect(onLocateIssue).toHaveBeenCalledWith({ section: 'target' });
    unmountNoJd();

    // 2. Test unified JD match rate, fact follow-up jump, advisory cache across remount, and free offline interview outline
    const clinicDoc: ResumeDocument = { ...structuredClone(tailored), id: 'clinic-full-doc' };
    const clinicAudit = auditResumeDocument(clinicDoc);
    const expectedMatchRate = analyzeJdGapWithMaster({
      currentDoc: clinicDoc,
      masterDoc: master,
    }).matchRate;

    function ClinicHarness() {
      const [docState, setDocState] = useState(clinicDoc);
      return (
        <I18nProvider>
          <MethodologyClinicPanel
            document={docState}
            audit={clinicAudit}
            masterDocument={master}
            byokConfig={byokConfig}
            canUseBatchRewrite={false}
            canExportAuditReport={false}
            canUseInterviewPrep={false}
            isBatchRunning={false}
            onRunBatchRewrite={vi.fn()}
            onExportAuditReport={vi.fn()}
            onOpenUpgradeModal={vi.fn()}
            onLocateIssue={onLocateIssue}
            onInsertCoachedBullet={vi.fn()}
            onUpdateVerifiedFacts={(facts: VerifiedFact[]) =>
              setDocState((prev) => ({ ...prev, verifiedFacts: facts }))
            }
          />
        </I18nProvider>
      );
    }

    const firstMount = render(<ClinicHarness />);

    // [Carbon P1-02a] Unified 6D JD score displays dim.score (aligned with overallScore, /ats, and Markdown export)
    // while keeping hit count + raw matchRate% in subtitle and JD gap card
    const jdDim = clinicAudit.dimensions.find((d) => d.key === 'jdAlignment')!;
    expect(screen.getByText(`${jdDim.score} 分`)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`命中.*${expectedMatchRate}%`))).toBeInTheDocument();
    expect(screen.getByText(`匹配度 ${expectedMatchRate}%`)).toBeInTheDocument();

    // H6: Explicit unit on dimension scores + consistent raw quantification rate vs target & zero max-h-36 scroll trap
    const quantDim = clinicAudit.dimensions.find((d) => d.key === 'quantification')!;
    expect(screen.getByText(new RegExp(`原始量化率 ${quantDim.rawPercent}%.*目标 ≥ ${quantDim.targetPercent}%.*折合 ${quantDim.score} 分`))).toBeInTheDocument();
    const jdProse = screen.getByTestId('clinic-jd-highlight-prose');
    expect(jdProse.className).toContain('line-clamp-5');
    expect(jdProse.className).not.toContain('max-h-36');
    await user.click(screen.getByRole('button', { name: '展开完整对照' }));
    expect(screen.getByTestId('clinic-jd-highlight-prose').className).not.toContain('line-clamp-5');

    // Save a 3-question fact and click "前往对应要点立即改写 →"
    const answerBox = screen.getByLabelText('追问回答 1');
    await user.type(answerBox, '把核心接口耗时从 480ms 压降到 85ms');
    await user.click(screen.getAllByRole('button', { name: '保存为已核实事实' })[0]);
    const rewriteJumpBtn = await screen.findByRole('button', { name: '前往对应要点立即改写 →' });
    await user.click(rewriteJumpBtn);
    expect(onLocateIssue).toHaveBeenCalledWith(
      expect.objectContaining({ section: 'experience', itemId: 'exp-w2-1' }),
    );

    // Run Read-Only Advisory Consult and verify locate button
    await user.click(screen.getByRole('button', { name: /只读咨询/ }));
    await user.click(screen.getByRole('button', { name: '发起只读咨询' }));
    expect(await screen.findByText('核心经历缺少业务影响闭环。')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '定位修改' }));
    expect(onLocateIssue).toHaveBeenCalledWith({ section: 'experience', itemId: 'exp-w2-1' });

    // Unmount and remount (switching away to Editor and coming back) -> Advisory report persists!
    firstMount.unmount();
    render(<ClinicHarness />);
    await user.click(screen.getByRole('button', { name: /只读咨询/ }));
    expect(screen.getByText('核心经历缺少业务影响闭环。')).toBeInTheDocument();

    // Interview Prep tab: Free unlocked offline basic outline is topmost & works even when canUseInterviewPrep=false
    await user.click(screen.getByRole('button', { name: /面试弹药库/ }));
    expect(
      screen.getByText('基于本人经历生成离线基础面试提纲（可导出 Markdown）'),
    ).toBeInTheDocument();
    expect(screen.getByText('Pro + 自备密钥增强')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '生成离线基础面试提纲' }));
    expect(await screen.findByText('1 分钟电梯自我介绍')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '导出 Markdown' })).toBeInTheDocument();
  });

  it('[Grok P1+P2] BeforeAfterCurtainStage enforces real pairwise Risk Guard, raw audit scores, aligned keyboard slider direction, clamped knob, and LandingPage reduced-motion + dragleave guard', async () => {
    // 1. Pairwise verifyEditedCandidate passes for both zh-CN and en-US with zero metric transplantation or ownership escalation
    const beforeZh = buildBeforeDraftDocument('zh-CN');
    const afterZh = buildAfterFlagshipDocument('zh-CN', 'executive-ivory-pro', '#7C2D36');
    const beforeEn = buildBeforeDraftDocument('en-US');
    const afterEn = buildAfterFlagshipDocument('en-US', 'executive-ivory-pro', '#7C2D36');
    expect(verifyCurtainBeforeAfterPairs(beforeZh, afterZh, 'zh-CN').passed).toBe(true);
    expect(verifyCurtainBeforeAfterPairs(beforeEn, afterEn, 'en-US').passed).toBe(true);

    // Ownership escalation guard rejects collaborative -> unilateral upgrades in both ZH & EN
    expect(
      hasOwnershipEscalation(
        '协助搭建跨业务线组件库，做了 46 个基础组件。',
        '搭建跨业务线组件库（46 个基础组件）。',
      ),
    ).toBe(true);
    expect(
      hasOwnershipEscalation(
        'Assisted with a cross-team UI library with 46 primitives.',
        'Built a cross-team UI library with 46 primitives.',
      ),
    ).toBe(true);
    const escalatedAfterZh = structuredClone(afterZh);
    escalatedAfterZh.experience[1].bullets[1].text =
      '搭建基于 pnpm Workspace 的跨业务线组件库（46 个 WCAG 无障碍基础组件），使新页面交付周期缩短 35%。';
    expect(verifyCurtainBeforeAfterPairs(beforeZh, escalatedAfterZh, 'zh-CN').passed).toBe(false);

    const afterZhExp1 = afterZh.experience[0]?.bullets.map((b) => b.text).join(' ') || '';
    const afterZhExp1RewrittenBullets = [
      afterZh.experience[0]?.bullets[0]?.text || '',
      afterZh.experience[0]?.bullets[2]?.text || '',
    ].join(' ');
    const afterEnExp1 = afterEn.enTranslation?.experience?.[afterEn.experience[0].id]?.bullets
      ? Object.values(afterEn.enTranslation.experience[afterEn.experience[0].id].bullets!).join(' ')
      : '';

    expect(afterZhExp1).not.toContain('18万日活');
    expect(afterZhExp1).not.toContain('90+');
    expect(afterZhExp1).not.toContain('零故障');
    // The 2 originally "负责/配合" and "参与" bullets must NOT escalate to "主导/推动"
    expect(afterZhExp1RewrittenBullets).not.toMatch(/主导|推动/);
    expect(afterEnExp1).not.toContain('180K');
    expect(afterEnExp1).not.toContain('zero-incident');
    expect(afterEnExp1).not.toMatch(/\bArchitected\b/i);

    const beforeZhAudit = auditResumeDocument(beforeZh);
    const afterZhAudit = auditResumeDocument(afterZh);
    const rawBeforeScore = Math.round(beforeZhAudit.overallScore);
    const rawAfterScore = Math.round(afterZhAudit.overallScore);
    const expectedWeakVerbs = beforeZhAudit.bulletDiagnostics.filter(
      (b) => b.startsWithWeakVerb,
    ).length;

    render(
      <I18nProvider>
        <BeforeAfterCurtainStage
          locale="zh-CN"
          activeTemplateId="executive-ivory-pro"
          activeAccentHex="#7C2D36"
          onSelectTemplate={vi.fn()}
          onSelectAccent={vi.fn()}
          onUseTemplate={vi.fn()}
          useTemplateLabel="在工作台使用此模板"
        />
      </I18nProvider>,
    );

    // 2. Risk Guard badge shown only because pairwise verification passes, raw audit scores are rendered directly,
    // and Before annotations reflect live beforeAudit metrics (zero fabricated "缺量化结果" / "第 2 页溢出 22mm")
    expect(screen.getByTestId('hero-curtain-risk-guard-badge')).toBeInTheDocument();
    expect(screen.getByText(`${rawBeforeScore} → ${rawAfterScore}`)).toBeInTheDocument();
    expect(screen.getByText(`弱动词起笔 ×${expectedWeakVerbs}`)).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(`${beforeZhAudit.estimatedPageFillPercent}%`)),
    ).toBeInTheDocument();
    expect(screen.queryByText('缺量化结果')).not.toBeInTheDocument();
    expect(screen.queryByText(/22mm/)).not.toBeInTheDocument();

    // 2.5 Thumbnail layers omit duplicate #resume-a4-sheet IDs
    expect(document.querySelectorAll('#resume-a4-sheet')).toHaveLength(0);

    // 3. Keyboard direction matches aria-valuenow: ArrowRight increases value, ArrowLeft decreases value, and knob syncs 1:1 with --split-pct (0%–100%)
    const slider = screen.getByRole('slider');
    const initialVal = Number(slider.getAttribute('aria-valuenow'));
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    const afterRight = Number(slider.getAttribute('aria-valuenow'));
    expect(afterRight).toBeGreaterThan(initialVal);

    fireEvent.keyDown(slider, { key: 'ArrowLeft' });
    const afterLeft = Number(slider.getAttribute('aria-valuenow'));
    expect(afterLeft).toBeLessThan(afterRight);

    fireEvent.keyDown(slider, { key: 'Home' });
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(0);
    expect(slider).toHaveStyle({ left: '0%' });

    fireEvent.keyDown(slider, { key: 'End' });
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(100);
    expect(slider).toHaveStyle({ left: '100%' });

    cleanup();

    // 4. LandingPage brand scroll-to-top obeys prefers-reduced-motion: reduce & dragleave ignores child transitions
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const originalMatchMedia = window.matchMedia;
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      render(
        <I18nProvider>
          <LandingPage
            onEnterStudio={vi.fn()}
            onOpenAts={vi.fn()}
            hasExistingLocalData={false}
            isDark={false}
            onToggleDark={vi.fn()}
          />
        </I18nProvider>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'CV-Tailor 简小匠' }));
      expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });

      const dropZone = screen.getByTestId('landing-direct-drop-strip');
      const childInside = dropZone.querySelector('span') || dropZone.firstElementChild!;
      fireEvent.dragOver(dropZone, { dataTransfer: { files: [] } });
      expect(dropZone.className).toContain('bg-status-blue-background/45');
      // Dragging onto a child inside dropZone must NOT flicker/clear highlight
      const leaveToChild = new MouseEvent('dragleave', {
        bubbles: true,
        relatedTarget: childInside,
      });
      fireEvent(dropZone, leaveToChild);
      expect(dropZone.className).toContain('bg-status-blue-background/45');
      // Leaving outside dropZone clears highlight
      const leaveOutside = new MouseEvent('dragleave', {
        bubbles: true,
        relatedTarget: document.body,
      });
      fireEvent(dropZone, leaveOutside);
      expect(dropZone.className).not.toContain('bg-status-blue-background/45');
    } finally {
      if (originalMatchMedia) {
        vi.stubGlobal('matchMedia', originalMatchMedia);
      } else {
        vi.unstubAllGlobals();
      }
    }
  });

  it('[Codex P1-09] AtsXrayInspector honors omitted sections in sectionOrder and reflects real manifest column partitions across templates', async () => {
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.layout.sectionOrder = ['summary', 'experience', 'skills', 'education'];
    expect(doc.projects.length).toBeGreaterThan(0);

    // Omitted 'projects' must NOT be re-appended
    const ordered = getEffectiveSectionOrder(doc);
    expect(ordered).toEqual(['summary', 'experience', 'skills', 'education']);

    const deedyManifest = getTemplateManifest('deedy-modern-pro');
    const growthManifest = getTemplateManifest('product-growth-pro');
    const deedySplit = resolveMultiColumnSplitSpec(deedyManifest, ordered);
    const growthSplit = resolveMultiColumnSplitSpec(growthManifest, ordered);
    expect(deedySplit.leftSections).toEqual(['skills', 'education']);
    expect(growthSplit.leftSections).toEqual(['summary', 'experience']);
    expect(deedySplit.leftSections).not.toEqual(growthSplit.leftSections);

    const deedyLines = buildSimulatedInterleavedLines(doc, deedyManifest, ordered, false);
    const growthLines = buildSimulatedInterleavedLines(doc, growthManifest, ordered, false);
    expect(deedyLines).not.toEqual(growthLines);

    const audit = auditResumeDocument(doc);
    const { rerender } = render(
      <I18nProvider>
        <AtsXrayInspector
          document={doc}
          audit={audit}
          activeTemplateId="ats-standard"
          onLocateSection={vi.fn()}
          onAdoptKeyword={vi.fn()}
        />
      </I18nProvider>,
    );

    // Honest sketch label and omitted projects absent from linear output
    expect(screen.getByText(/版式结构线性化示意（非商业 ATS 实测）/)).toBeInTheDocument();
    expect(screen.queryByText(/=== 核心项目 ===/)).not.toBeInTheDocument();

    // Switching to deedy-modern-pro vs product-growth-pro updates column partition caption to match manifest
    rerender(
      <I18nProvider>
        <AtsXrayInspector
          document={doc}
          audit={audit}
          activeTemplateId="deedy-modern-pro"
          onLocateSection={vi.fn()}
          onAdoptKeyword={vi.fn()}
        />
      </I18nProvider>,
    );
    await act(async () => { fireEvent.click(screen.getByText('双栏串栏模拟')); });
    const deedyCaption = screen.getByTestId('ats-column-partition-caption').textContent || '';
    expect(deedyCaption).toContain('左栏');
    expect(deedyCaption).toContain('技能');

    await act(async () => {
      rerender(
        <I18nProvider>
          <AtsXrayInspector
            document={doc}
            audit={audit}
            activeTemplateId="product-growth-pro"
            onLocateSection={vi.fn()}
            onAdoptKeyword={vi.fn()}
          />
        </I18nProvider>,
      );
    });
    const growthCaption = screen.getByTestId('ats-column-partition-caption').textContent || '';
    expect(growthCaption).not.toBe(deedyCaption);
    expect(growthCaption).toContain('经历');
  });

  it('[R2 P2-2] BatchJdQueueModal does not decrement free remaining slots when onCreateTailoredDoc re-links an existing same-lineage doc (created: false)', async () => {
    const user = userEvent.setup();
    const { master, tailored } = makeMasterAndTailoredDocs();

    const queueWithThreeRoles: BatchJdItem[] = [
      {
        id: 'jd-existing-relink',
        company: '甲公司',
        roleTitle: '前端架构师',
        jdText: 'TypeScript React Vite',
        status: 'done',
        createdAt: '2026-11-22T00:00:00.000Z',
        updatedAt: '2026-11-22T00:00:00.000Z',
        result: {
          overallScore: 90,
          jdFitScore: 92,
          matchedKeywords: ['TypeScript'],
          masterRecoverableKeywords: [],
          masterExperienceRecoverableKeywords: [],
          missingKeywords: [],
          priorityActions: [],
          recommendedTemplateId: 'ats-standard',
        },
      },
      {
        id: 'jd-brand-new-1',
        company: '乙公司',
        roleTitle: 'AI 工程负责人',
        jdText: 'React LLM Agent',
        status: 'done',
        createdAt: '2026-11-21T00:00:00.000Z',
        updatedAt: '2026-11-21T00:00:00.000Z',
        result: {
          overallScore: 86,
          jdFitScore: 84,
          matchedKeywords: ['React'],
          masterRecoverableKeywords: [],
          masterExperienceRecoverableKeywords: [],
          missingKeywords: [],
          priorityActions: [],
          recommendedTemplateId: 'ats-standard',
        },
      },
      {
        id: 'jd-brand-new-2',
        company: '丙公司',
        roleTitle: '设计系统专家',
        jdText: 'WCAG TypeScript',
        status: 'done',
        createdAt: '2026-11-20T00:00:00.000Z',
        updatedAt: '2026-11-20T00:00:00.000Z',
        result: {
          overallScore: 82,
          jdFitScore: 76,
          matchedKeywords: ['TypeScript'],
          masterRecoverableKeywords: [],
          masterExperienceRecoverableKeywords: [],
          missingKeywords: [],
          priorityActions: [],
          recommendedTemplateId: 'ats-standard',
        },
      },
    ];
    saveBatchJdQueue(queueWithThreeRoles);

    const onCreateTailoredDoc = vi.fn((_doc, meta: { company: string }) => {
      if (meta.company === '甲公司') {
        return { docId: 'existing-tailored-alpha', created: false };
      }
      if (meta.company === '乙公司') {
        return { docId: 'new-tailored-beta', created: true };
      }
      return { docId: 'should-not-create-gamma', created: true };
    });

    render(
      <I18nProvider>
        <BatchJdQueueModal
          isOpen
          onOpenChange={vi.fn()}
          masterResume={master}
          currentResume={tailored}
          existingDocCount={1}
          maxDocs={2}
          isPro={false}
          onCreateTailoredDoc={onCreateTailoredDoc}
        />
      </I18nProvider>,
    );

    // Select all 3 ready items with 1 remaining free slot (1/2 used)
    await user.click(screen.getByRole('checkbox', { name: '全选可派生岗位' }));
    await user.click(screen.getByRole('button', { name: '批量派生所选 (3)' }));

    // 1st item (甲公司) re-linked with created:false -> slot NOT consumed;
    // 2nd item (乙公司) created with created:true -> consumes the 1 free slot;
    // 3rd item (丙公司) blocked because slotsLeft is now 0!
    expect(onCreateTailoredDoc).toHaveBeenCalledTimes(2);
    expect(onCreateTailoredDoc.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({ company: '甲公司' }),
    );
    expect(onCreateTailoredDoc.mock.calls[1]?.[1]).toEqual(
      expect.objectContaining({ company: '乙公司' }),
    );
    expect(screen.getAllByText('已派生至文档库')).toHaveLength(2);
    expect(screen.getByRole('alert')).toHaveTextContent(/已派生 2 份定向版；剩余 1 份因达到免费版文档上限未派生/);
  });

  it('[Grok R2 P2 + Landing Plan A] detects mid-sentence ownership escalation and verifies Editorial Atelier landing interactions with zero duplicate A4 IDs', async () => {
    const user = userEvent.setup();

    // 1. Mid-sentence ownership escalation detection (ZH & EN) when term did not exist in beforeText
    expect(
      hasOwnershipEscalation(
        '参与团队前端自动化测试和流水线建设，覆盖核心模块 85%。',
        '协同团队搭建并落地自动化测试流水线，覆盖核心模块 85%。',
      ),
    ).toBe(true);
    expect(
      hasOwnershipEscalation(
        '协助团队推进性能优化，提升页面加载体验。',
        '协同团队构建全链路性能优化体系，提升页面加载体验。',
      ),
    ).toBe(true);
    expect(
      hasOwnershipEscalation(
        'Assisted with Vitest and Playwright CI pipelines to reach 85% coverage.',
        'Partnered across teams and implemented the Vitest CI pipeline to reach 85% coverage.',
      ),
    ).toBe(true);
    expect(
      hasOwnershipEscalation(
        'Helped support frontend release workflows across 6 product lines.',
        'Worked with engineering and led frontend release workflows across 6 product lines.',
      ),
    ).toBe(true);

    // Same-word preservation & explicit Co- prefix remain allowed
    expect(
      hasOwnershipEscalation(
        '协助搭建跨业务线组件库，做了 46 个基础组件。',
        '协作搭建跨业务线组件库（46 个基础组件）。',
      ),
    ).toBe(false);
    expect(
      hasOwnershipEscalation(
        'Assisted with a cross-team UI library with 46 primitives.',
        'Co-built a cross-team UI library of 46 primitives.',
      ),
    ).toBe(false);

    // End-to-end pairwise curtain verification rejects mid-sentence escalation
    const beforeZh = buildBeforeDraftDocument('zh-CN');
    const midEscalatedZh = buildAfterFlagshipDocument('zh-CN', 'executive-ivory-pro', '#7C2D36');
    midEscalatedZh.experience[0].bullets[2].text =
      '协同团队落地前端自动化测试（Vitest / Playwright）与 CI/CD 流水线，覆盖核心模块 85%。';
    expect(verifyCurtainBeforeAfterPairs(beforeZh, midEscalatedZh, 'zh-CN').passed).toBe(false);

    // 2. Render redesigned Plan A LandingPage and exercise interactive sections
    render(
      <I18nProvider>
        <LandingPage
          onEnterStudio={vi.fn()}
          onOpenAts={vi.fn()}
          hasExistingLocalData={false}
          isDark={false}
          onToggleDark={vi.fn()}
        />
      </I18nProvider>,
    );

    // Architectural 4-column metrics rail
    expect(screen.getByTestId('landing-metrics-rail')).toHaveTextContent('21 套');
    expect(screen.getByTestId('landing-metrics-rail')).toHaveTextContent('0 虚构');

    // Bento 4D Mining × Zero-Key 3-Style Recast interactive switching
    await user.click(screen.getByRole('button', { name: '极简一页' }));
    expect(screen.getByTestId('bento-recast-output')).toHaveTextContent('LCP 3.4s→1.2s');

    // Editorial Spotlight Gallery track switch + zero duplicate #resume-a4-sheet IDs
    await user.click(screen.getByRole('button', { name: 'ATS 经典' }));
    expect(screen.getByTestId('showcase-active-template-title')).toHaveTextContent('标准网申');
    expect(document.querySelectorAll('#resume-a4-sheet')).toHaveLength(0);

    // Transparent pricing numbers & zero forbidden brand/placeholder strings
    const pageText = document.body.textContent ?? '';
    expect(pageText).toContain('¥0');
    expect(pageText).toContain('¥8.8');
    expect(pageText).toContain('¥28.8');
    expect(pageText).not.toContain('16688');
    expect(pageText).not.toContain('TailorCV');
    expect(pageText).not.toContain('（占位）');
    expect(screen.getByTestId('landing-faq-section')).toBeInTheDocument();
  });

  it('[Codex P1-01 + DSH P1 + P2] enforces collaborative qualifier retention on same-word verbs, listbox/tablist keyboard roving focus, slider ArrowUp/ArrowDown, and en-US swatch/before-draft localization', () => {
    // 1. Codex P1-01: 4 required regression assertions (same-word verb requires retained collaborative qualifier)
    const beforeZh = buildBeforeDraftDocument('zh-CN');
    const afterZhKeptCollab = buildAfterFlagshipDocument('zh-CN', 'executive-ivory-pro', '#7C2D36');
    // (a) 「协助搭建…」→「在项目中搭建…」必须 passed: false
    const afterZhDroppedCollab = structuredClone(afterZhKeptCollab);
    afterZhDroppedCollab.experience[1].bullets[1].text =
      '在项目中搭建基于 pnpm Workspace 的跨业务线组件库（46 个 WCAG 无障碍基础组件），统一 6 条产品线交互规范，使新页面交付周期缩短 35%。';
    expect(
      hasOwnershipEscalation(
        beforeZh.experience[1].bullets[1].text,
        afterZhDroppedCollab.experience[1].bullets[1].text,
      ),
    ).toBe(true);
    expect(verifyCurtainBeforeAfterPairs(beforeZh, afterZhDroppedCollab, 'zh-CN').passed).toBe(
      false,
    );

    // (b) 「协助搭建…」→「协作搭建…」保持 passed: true
    expect(
      hasOwnershipEscalation(
        beforeZh.experience[1].bullets[1].text,
        afterZhKeptCollab.experience[1].bullets[1].text,
      ),
    ).toBe(false);
    expect(verifyCurtainBeforeAfterPairs(beforeZh, afterZhKeptCollab, 'zh-CN').passed).toBe(true);

    // (c) `Assisted the team that built…` → `Successfully Built…` 必须 passed: false
    const beforeEnWithBuilt = buildBeforeDraftDocument('en-US');
    const afterEnDroppedCollab = buildAfterFlagshipDocument(
      'en-US',
      'executive-ivory-pro',
      '#7C2D36',
    );
    const exp2Id = beforeEnWithBuilt.experience[1].id;
    beforeEnWithBuilt.enTranslation!.experience![exp2Id].bullets!['before-e2-b2'] =
      'Assisted the team that built a pnpm Workspace cross-team UI library with 46 WCAG-compliant primitives across 6 product lines, shortening new feature delivery cycles by 35%.';
    afterEnDroppedCollab.enTranslation!.experience![exp2Id].bullets!['after-e2-b2'] =
      'Successfully Built a pnpm Workspace cross-team UI library of 46 WCAG-compliant primitives across 6 product lines, shortening new feature delivery cycles by 35%.';
    expect(
      hasOwnershipEscalation(
        beforeEnWithBuilt.enTranslation!.experience![exp2Id].bullets!['before-e2-b2'],
        afterEnDroppedCollab.enTranslation!.experience![exp2Id].bullets!['after-e2-b2'],
      ),
    ).toBe(true);
    expect(
      verifyCurtainBeforeAfterPairs(beforeEnWithBuilt, afterEnDroppedCollab, 'en-US').passed,
    ).toBe(false);

    // (d) `Assisted with…` → `Co-built…` 保持 passed: true
    const beforeEnDefault = buildBeforeDraftDocument('en-US');
    const afterEnDefault = buildAfterFlagshipDocument('en-US', 'executive-ivory-pro', '#7C2D36');
    expect(
      hasOwnershipEscalation(
        beforeEnDefault.enTranslation!.experience![exp2Id].bullets!['before-e2-b2'],
        afterEnDefault.enTranslation!.experience![exp2Id].bullets!['after-e2-b2'],
      ),
    ).toBe(false);
    expect(verifyCurtainBeforeAfterPairs(beforeEnDefault, afterEnDefault, 'en-US').passed).toBe(
      true,
    );

    // 2. Codex P2-04: English before-draft carries English techStack & skills entries
    const exp1Id = beforeEnDefault.experience[0].id;
    const proj1Id = beforeEnDefault.projects[0].id;
    expect(beforeEnDefault.enTranslation?.experience?.[exp1Id]?.techStack).toEqual([
      'Frontend Pages',
      'API Integration',
    ]);
    expect(beforeEnDefault.enTranslation?.projects?.[proj1Id]?.techStack).toEqual([
      'State Machine',
      'JSON Parsing',
    ]);
    expect(beforeEnDefault.enTranslation?.skills?.['before-sk-1']?.category).toBe('General Skills');

    // 3. Render LandingPage in en-US and verify slider ArrowUp/ArrowDown, listbox/tablist keyboard nav, & localized swatches
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');
    render(
      <I18nProvider>
        <LandingPage
          onEnterStudio={vi.fn()}
          onOpenAts={vi.fn()}
          hasExistingLocalData={false}
          isDark={false}
          onToggleDark={vi.fn()}
        />
      </I18nProvider>,
    );

    // Localized English ink swatches in both Hero Curtain & Signature Gallery
    expect(screen.getAllByRole('button', { name: 'Oxford Burgundy' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Graphite Black' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: '牛津酒红' })).not.toBeInTheDocument();

    // Slider ArrowUp increases, ArrowDown decreases
    const slider = screen.getByRole('slider');
    const beforeVal = Number(slider.getAttribute('aria-valuenow'));
    fireEvent.keyDown(slider, { key: 'ArrowUp' });
    const afterUp = Number(slider.getAttribute('aria-valuenow'));
    expect(afterUp).toBeGreaterThan(beforeVal);
    fireEvent.keyDown(slider, { key: 'ArrowDown' });
    expect(Number(slider.getAttribute('aria-valuenow'))).toBeLessThan(afterUp);

    // Both listboxes support roving tabIndex and ArrowDown/ArrowUp/Home/End focus navigation
    const listboxes = screen.getAllByRole('listbox');
    expect(listboxes).toHaveLength(2);
    for (const listbox of listboxes) {
      const options = Array.from(listbox.querySelectorAll<HTMLButtonElement>('[role="option"]'));
      expect(options.length).toBeGreaterThanOrEqual(3);
      expect(options[0].tabIndex).toBe(0);
      expect(options[1].tabIndex).toBe(-1);

      options[0].focus();
      fireEvent.keyDown(listbox, { key: 'ArrowDown' });
      expect(options[1]).toHaveAttribute('aria-selected', 'true');
      expect(options[1].tabIndex).toBe(0);
      expect(document.activeElement).toBe(options[1]);

      fireEvent.keyDown(listbox, { key: 'End' });
      const last = options[options.length - 1];
      expect(last).toHaveAttribute('aria-selected', 'true');
      expect(document.activeElement).toBe(last);

      fireEvent.keyDown(listbox, { key: 'Home' });
      expect(options[0]).toHaveAttribute('aria-selected', 'true');
      expect(document.activeElement).toBe(options[0]);
    }

    // Bento X-Ray tablist + tabpanel ARIA linkage and ArrowRight/ArrowLeft/End/Home navigation
    const tablist = screen.getByRole('tablist');
    const tabs = Array.from(tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const tabpanel = screen.getByRole('tabpanel');
    expect(tabs).toHaveLength(3);
    expect(tabs[0]).toHaveAttribute('id', 'bento-xray-tab-hr6s');
    expect(tabs[0]).toHaveAttribute('aria-controls', 'bento-xray-panel');
    expect(tabs[0].tabIndex).toBe(0);
    expect(tabs[1].tabIndex).toBe(-1);
    expect(tabpanel).toHaveAttribute('id', 'bento-xray-panel');
    expect(tabpanel).toHaveAttribute('aria-labelledby', 'bento-xray-tab-hr6s');
    expect(tabpanel.tabIndex).toBe(0);

    tabs[0].focus();
    fireEvent.keyDown(tablist, { key: 'ArrowRight' });
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabpanel).toHaveAttribute('aria-labelledby', 'bento-xray-tab-ats');

    fireEvent.keyDown(tablist, { key: 'End' });
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(tabs[2]);
    expect(tabpanel).toHaveAttribute('aria-labelledby', 'bento-xray-tab-pack');

    fireEvent.keyDown(tablist, { key: 'ArrowLeft' });
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(document.activeElement).toBe(tabs[1]);
  });
});


describe('EditionPricingModal purchase and recovery', () => {
  const free: LicenseState = { tier: 'community', licenseKey: '', sandboxPreviewEnabled: false };
  const secret = 'pricing-fixture-only';
  const monthly = generateSignedShopKey('monthly', 'ABCD2345', secret);
  const lifetime = generateSignedShopKey('lifetime', 'WXYZ6789', secret);
  const recoveryCode = 'RCV-' + '3A'.repeat(16);
  const newRecovery = 'RCV-' + '4B'.repeat(16);
  const storeHome = 'https://www.16688.store/shop/SUB4AI';

  beforeEach(() => {
    localStorage.clear();
    vi.stubEnv('VITE_STORE_16688_URL', '  ');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it.each(['获取月卡授权码', '立即买断永久版'])('opens the same shop homepage and focuses activation for %s', async (cta) => {
    const user = userEvent.setup();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const dialog = render(<EditionPricingModal isOpen licenseState={free} onUpdateLicense={vi.fn()} onClose={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: new RegExp(cta) }));
    expect(open).toHaveBeenCalledWith(storeHome, '_blank', 'noopener,noreferrer');
    expect(screen.getByLabelText('商业版授权码')).toHaveFocus();
    const fallback = within(dialog.baseElement).getByRole('link', { name: /前往官方小铺/ });
    expect(fallback).toHaveAttribute('href', storeHome);
    expect(fallback).toHaveAttribute('rel', 'noopener noreferrer');
    expect(fallback).toHaveAttribute('target', '_blank');
  });

  it('opens recovery on a 409, imports only credential fields, and shows the new backup after recovery', async () => {
    const { privateKeyPem, publicKeyPem } = generateEd25519KeyPairPem();
    vi.stubEnv('VITE_LICENSE_ED25519_PUBLIC_KEY', publicKeyPem);
    const { payload: { deviceToken } } = await processLicenseAction({
      action: 'redeem', licenseKey: lifetime, ownerAccount: '13800138000', deviceId: getOrCreateDeviceId(),
    }, { read: async () => null, write: async () => {} }, { secret, ed25519PrivateKey: privateKeyPem });
    expect(deviceToken).toEqual(expect.any(String));
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('MicroMessenger');
    const updates = vi.fn();
    const relay = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ok: false, code: 'KEY_ALREADY_REDEEMED', message: '请找回授权' }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ ok: true, plan: 'lifetime', deviceToken, recoveryCode: newRecovery,
        ownerMasked: '13***8000', transfersRemaining30d: 2, transfersMax30d: 3, message: '换机成功' }));
    vi.stubGlobal('fetch', relay);
    const user = userEvent.setup();
    render(<EditionPricingModal isOpen prefilledLicenseKey={lifetime} licenseState={free} onUpdateLicense={updates} onClose={vi.fn()} />);
    expect(await screen.findByText(/处于应用内置浏览器或临时环境/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('绑定手机号 / 邮箱'), { target: { value: '13800138000' } });
    await user.click(screen.getByRole('button', { name: /校验并激活授权/ }));
    expect(await screen.findByLabelText('恢复口令')).toHaveFocus();
    expect(screen.getByLabelText('原授权码')).toHaveValue(lifetime);
    expect(screen.getByLabelText('原绑定手机号 / 邮箱')).toHaveValue('13800138000');

    const file = new File([JSON.stringify({ format: 'cv-tailor-license-backup-v1', licenseKey: lifetime, recoveryCode,
      ownerAccountHint: '13***8000', savedAt: new Date().toISOString(), plan: 'lifetime' })], 'backup.json', { type: 'application/json' });
    await user.upload(screen.getByLabelText('选择凭证备份文件'), file);
    await waitFor(() => expect(screen.getByLabelText('恢复口令')).toHaveValue(recoveryCode));
    expect(screen.getByLabelText('原绑定手机号 / 邮箱')).toHaveValue('');
    expect(screen.getByText(/忘记恢复口令/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('原绑定手机号 / 邮箱'), { target: { value: '+86 138-0013-8000' } });
    await user.click(screen.getByRole('button', { name: '迁移至当前设备' }));
    const card = await screen.findByRole('region', { name: '离线授权凭证备份' });
    expect(card).toHaveTextContent(newRecovery);
    expect(card).toHaveTextContent('恢复口令已更新');
    expect(screen.getByText(/剩余 2\/3 次/)).toBeInTheDocument();
    expect(JSON.parse(String(relay.mock.calls[1][1]?.body))).toMatchObject({ action: 'transfer', licenseKey: lifetime, recoveryCode, ownerAccount: '13800138000' });
    expect(updates).toHaveBeenCalledWith(expect.objectContaining({ tier: 'pro', plan: 'lifetime', licenseKey: lifetime, deviceToken }));
    await user.click(within(card).getByRole('button', { name: '复制完整恢复凭证' }));
    const copied = await navigator.clipboard.readText();
    expect(copied).toContain(lifetime);
    expect(copied).toContain(newRecovery);
    expect(copied).toContain('13***8000');
    expect(copied).not.toContain('13800138000');
  });

  it('downloads the credential backup before resuming export from a monthly-to-lifetime upgrade', async () => {
    const { privateKeyPem, publicKeyPem } = generateEd25519KeyPairPem();
    vi.stubEnv('VITE_LICENSE_ED25519_PUBLIC_KEY', publicKeyPem);
    const map = new Map<string, LicenseRecord>();
    const store = { read: async (key: string) => map.get(key) ?? null, write: async (record: LicenseRecord) => { map.set(record.code, record); } };
    const options = { secret, ed25519PrivateKey: privateKeyPem };
    const current = await processLicenseAction({ action: 'redeem', ownerAccount: 'buyer@example.com', licenseKey: monthly, deviceId: getOrCreateDeviceId() }, store, options);
    const state = { ...free, tier: 'pro' as const, licenseKey: monthly, plan: 'monthly' as const, deviceToken: String(current.payload.deviceToken) };
    const relay = vi.fn<typeof fetch>(async (_url, init) => {
      const response = await processLicenseAction(JSON.parse(String(init?.body)), store, options);
      return Response.json(response.payload, { status: response.status });
    });
    vi.stubGlobal('fetch', relay);
    const createUrl = vi.fn().mockReturnValue('blob:fixture-backup');
    const revokeUrl = vi.fn();
    vi.stubGlobal('URL', class extends URL { static createObjectURL = createUrl; static revokeObjectURL = revokeUrl; });
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('CV-Tailor-Pro-凭证备份.json');
    });
    const persist = vi.fn().mockResolvedValue(true);
    const storageDescriptor = Object.getOwnPropertyDescriptor(navigator, 'storage');
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist } });
    try {
      const resume = vi.fn();
      const updates = vi.fn();
      const user = userEvent.setup();
      vi.spyOn(window, 'open').mockReturnValue(null);
      render(<EditionPricingModal isOpen licenseState={state} upgradeContext={{ trigger: 'export-pro', resumeAction: 'export-pdf' }}
        onUpdateLicense={updates} onActivationSuccess={resume} onClose={vi.fn()} />);
      await user.click(screen.getByRole('button', { name: /立即买断永久版/ }));
      expect(screen.getByLabelText('商业版授权码')).toHaveValue('');
      fireEvent.change(screen.getByLabelText('商业版授权码'), { target: { value: lifetime } });
      fireEvent.change(screen.getByLabelText('绑定手机号 / 邮箱'), { target: { value: 'buyer@example.com' } });
      await user.click(screen.getByRole('button', { name: /校验并激活授权/ }));
      const continueButton = await screen.findByRole('button', { name: /保存凭证备份并继续导出/ });
      await user.click(continueButton);
      expect(download).toHaveBeenCalledTimes(1);
      expect(resume).toHaveBeenCalledTimes(1);
      expect(download.mock.invocationCallOrder[0]).toBeLessThan(resume.mock.invocationCallOrder[0]);
      expect(updates).toHaveBeenCalledWith(expect.objectContaining({ tier: 'pro', plan: 'lifetime', licenseKey: lifetime }));
      expect(persist).toHaveBeenCalledOnce();
      const blob = createUrl.mock.calls[0][0] as Blob;
      const serialized = await new Promise<string>((resolve) => {
        const fileReader = new FileReader();
        fileReader.onload = () => resolve(String(fileReader.result));
        fileReader.readAsText(blob);
      });
      expect(JSON.parse(serialized)).toEqual({ format: 'cv-tailor-license-backup-v1', licenseKey: lifetime,
        ownerAccountHint: 'bu***@example.com', recoveryCode: expect.any(String), plan: 'lifetime', savedAt: expect.any(String) });
    } finally {
      if (storageDescriptor) Object.defineProperty(navigator, 'storage', storageDescriptor);
      else Reflect.deleteProperty(navigator, 'storage');
    }
  });

  it('preserves active lifetime Pro without contacting the server when a monthly key is pasted', async () => {
    const { privateKeyPem, publicKeyPem } = generateEd25519KeyPairPem();
    vi.stubEnv('VITE_LICENSE_ED25519_PUBLIC_KEY', publicKeyPem);
    const paid = await processLicenseAction({ action: 'redeem', licenseKey: lifetime, ownerAccount: 'buyer@example.com', deviceId: getOrCreateDeviceId() },
      { read: async () => null, write: async () => {} }, { secret, ed25519PrivateKey: privateKeyPem });
    const relay = vi.fn();
    vi.stubGlobal('fetch', relay);
    const update = vi.fn();
    const user = userEvent.setup();
    render(<EditionPricingModal isOpen prefilledLicenseKey={monthly} onClose={vi.fn()} onUpdateLicense={update}
      licenseState={{ ...free, tier: 'pro', plan: 'lifetime', licenseKey: lifetime, deviceToken: String(paid.payload.deviceToken) }} />);
    await user.click(screen.getByRole('button', { name: /校验并激活授权/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('此月卡未核销');
    expect(relay).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });
});

describe('Wave 1D: BulletEditorRow guards, BatchReviewModal receipts, and App storage recovery', () => {
  const usableByok: ByokConfig = {
    ...DEFAULT_BYOK_CONFIG,
    apiKey: 'sk-w1d-regression-key',
    model: 'deepseek-chat',
  };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    toast.dismiss();
    window.history.replaceState(null, '', '/#/studio');
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    if (typeof URL.revokeObjectURL !== 'function') {
      Object.defineProperty(URL, 'revokeObjectURL', {
        configurable: true,
        writable: true,
        value: vi.fn(),
      });
    }
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    toast.dismiss();
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('BulletEditorRow: blocks direct adoption when [待补充指标] or [请补充...] placeholder remains and unlocks after inline replacement', async () => {
    const user = userEvent.setup();
    const onAdoptRewrite = vi.fn();
    const originalText = '参与订单查询缓存优化，降低核心接口延迟。';
    const placeholderRewrite = '参与订单查询缓存优化，将核心接口延迟降低 [待补充指标]。';

    const mockProposal: SingleBulletRewriteResult = {
      originalText,
      rewrittenText: placeholderRewrite,
      frameworkApplied: 'XYZ',
      rationale: '补充结果表述结构',
      jdKeywordsAligned: ['缓存优化'],
      missingMetricPlaceholders: ['延迟降幅 %'],
      reproducibilityHash: 'hash-ph-1',
      fromDeterministicCache: false,
      seedUsed: 1,
      latencyMs: 120,
      diffTokens: computeReadableDiff(originalText, placeholderRewrite),
      riskWarnings: [],
      unverifiedNumbers: [],
      defaultChecked: true,
    };

    vi.spyOn(resumeOptimizer, 'optimizeSingleBulletWithByok').mockResolvedValueOnce(mockProposal);

    render(
      <I18nProvider>
        <BulletEditorRow
          docId="doc-w1d-ph"
          bullet={{ id: 'b-ph-1', text: originalText, methodologyTag: 'RAW' }}
          contextTitle="云杉科技 · 后端工程师"
          techStack={['Go', 'Redis']}
          targetRole="高级后端工程师"
          targetJd=""
          targetProfile={DEFAULT_TARGET_PROFILE}
          missingJdKeywords={[]}
          recommendedFramework="XYZ"
          locale="zh-CN"
          byokConfig={usableByok}
          hasUsableByok
          verifiedFacts={[
            {
              id: 'vf-1',
              question: 'P99 降幅',
              answer: '实测核心接口 P99 延迟降低 28%',
              createdAt: '2026-11-28T00:00:00.000Z',
            },
          ]}
          onUpdateText={vi.fn()}
          onAdoptRewrite={onAdoptRewrite}
          onDelete={vi.fn()}
          onOpenByokModal={vi.fn()}
        />
      </I18nProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'AI 精修' }));
    expect(await screen.findByText(/正文残留未替换占位符/)).toBeInTheDocument();

    // Main adopt button MUST be disabled while [待补充指标] remains
    const adoptBtn = screen.getByRole('button', { name: '采纳' });
    expect(adoptBtn).toBeDisabled();
    expect(onAdoptRewrite).not.toHaveBeenCalled();

    // Open inline editor and replace with another placeholder [请补充真实数据] -> still blocked
    await user.click(screen.getByRole('button', { name: '就地填数/修正' }));
    const inlineEditor = screen.getByLabelText('就地微调候选文本（实时复验）');
    fireEvent.change(inlineEditor, {
      target: { value: '参与订单查询缓存优化，将核心接口延迟降低 [请补充真实数据]。' },
    });
    expect(screen.getByText(/仍有 1 处未替换占位待处理/)).toBeInTheDocument();

    // Replace placeholder with verified figure -> passes live verifyEditedCandidate
    fireEvent.change(inlineEditor, {
      target: { value: '参与订单查询缓存优化，实测核心接口 P99 延迟降低 28%。' },
    });
    expect(screen.getByText(/Risk Guard 实时复验通过/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '保存微调' }));
    const unlockedAdoptBtn = screen.getByRole('button', { name: '采纳' });
    expect(unlockedAdoptBtn).toBeEnabled();

    await user.click(unlockedAdoptBtn);
    expect(onAdoptRewrite).toHaveBeenCalledTimes(1);
    expect(onAdoptRewrite).toHaveBeenCalledWith(
      '参与订单查询缓存优化，实测核心接口 P99 延迟降低 28%。',
      'XYZ',
    );
  });

  it('BulletEditorRow: triggers confirmation gate when proposal has riskWarnings and adopts only after explicit confirmation', async () => {
    const user = userEvent.setup();
    const onAdoptRewrite = vi.fn();
    const originalText = '参与订单查询接口优化工作。';
    const riskyRewrite = '主导订单查询接口重构，延迟降低 65%。';

    vi.spyOn(resumeOptimizer, 'optimizeSingleBulletWithByok').mockResolvedValueOnce({
      originalText,
      rewrittenText: riskyRewrite,
      frameworkApplied: 'CAR',
      rationale: '强调业务影响',
      jdKeywordsAligned: [],
      missingMetricPlaceholders: [],
      reproducibilityHash: 'hash-risk-1',
      fromDeterministicCache: false,
      seedUsed: 2,
      latencyMs: 140,
      diffTokens: computeReadableDiff(originalText, riskyRewrite),
      riskWarnings: ['改写新增了原文未支撑的职责表述「主导」'],
      unverifiedNumbers: ['65%'],
      defaultChecked: false,
    });

    render(
      <I18nProvider>
        <BulletEditorRow
          docId="doc-w1d-risk"
          bullet={{ id: 'b-risk-single', text: originalText, methodologyTag: 'RAW' }}
          contextTitle="云杉科技 · 后端工程师"
          techStack={['Go']}
          targetRole="高级后端工程师"
          targetJd=""
          targetProfile={DEFAULT_TARGET_PROFILE}
          missingJdKeywords={[]}
          recommendedFramework="CAR"
          locale="zh-CN"
          byokConfig={usableByok}
          hasUsableByok
          onUpdateText={vi.fn()}
          onAdoptRewrite={onAdoptRewrite}
          onDelete={vi.fn()}
          onOpenByokModal={vi.fn()}
        />
      </I18nProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'AI 精修' }));
    expect(await screen.findByText(/改写新增了原文未支撑的职责表述「主导」/)).toBeInTheDocument();
    expect(screen.getByText('65%')).toBeInTheDocument();

    // Primary button switches to warning confirmation state and stays disabled until checked
    const confirmAdoptBtn = screen.getByRole('button', { name: '确认无误并采纳' });
    expect(confirmAdoptBtn).toBeDisabled();
    expect(onAdoptRewrite).not.toHaveBeenCalled();

    const confirmCheckbox = screen.getByRole('checkbox', { name: /我已核实上述风险提示/ });
    await user.click(confirmCheckbox);
    expect(confirmAdoptBtn).toBeEnabled();

    await user.click(confirmAdoptBtn);
    expect(onAdoptRewrite).toHaveBeenCalledTimes(1);
    expect(onAdoptRewrite).toHaveBeenCalledWith(riskyRewrite, 'CAR');
  });

  it('BulletEditorRow: invalidates in-flight AI proposal when user edits the same bullet.text during request and prevents stale overwrite', async () => {
    const user = userEvent.setup();
    const initialText = '参与订单查询接口优化工作。';
    const userEditedText = '参与订单查询接口优化工作，补充了多级缓存预热机制。';
    let resolveInFlight!: (value: SingleBulletRewriteResult) => void;

    vi.spyOn(resumeOptimizer, 'optimizeSingleBulletWithByok').mockImplementationOnce(
      () =>
        new Promise<SingleBulletRewriteResult>((resolve) => {
          resolveInFlight = resolve;
        }),
    );

    const onAdoptRewrite = vi.fn();

    function BulletRaceHarness() {
      const [text, setText] = useState(initialText);
      return (
        <I18nProvider>
          <BulletEditorRow
            docId="doc-w1d-race"
            bullet={{ id: 'b-race-1', text, methodologyTag: 'RAW' }}
            contextTitle="云杉科技 · 后端工程师"
            techStack={['Go']}
            targetRole="高级后端工程师"
            targetJd=""
            targetProfile={DEFAULT_TARGET_PROFILE}
            missingJdKeywords={[]}
            recommendedFramework="XYZ"
            locale="zh-CN"
            byokConfig={usableByok}
            hasUsableByok
            onUpdateText={(next) => setText(next)}
            onAdoptRewrite={(next) => {
              onAdoptRewrite(next);
              setText(next);
            }}
            onDelete={vi.fn()}
            onOpenByokModal={vi.fn()}
          />
        </I18nProvider>
      );
    }

    render(<BulletRaceHarness />);

    await user.click(screen.getByRole('button', { name: 'AI 精修' }));
    const bulletInput = screen.getByLabelText('编辑履历要点：云杉科技 · 后端工程师');
    fireEvent.change(bulletInput, { target: { value: userEditedText } });
    expect(bulletInput).toHaveValue(userEditedText);

    await act(async () => {
      resolveInFlight({
        originalText: initialText,
        rewrittenText: '参与订单查询接口优化并降低查询延迟。',
        frameworkApplied: 'XYZ',
        rationale: '旧建议',
        jdKeywordsAligned: [],
        missingMetricPlaceholders: [],
        reproducibilityHash: 'hash-race-1',
        fromDeterministicCache: false,
        seedUsed: 3,
        latencyMs: 200,
        diffTokens: computeReadableDiff(initialText, '参与订单查询接口优化并降低查询延迟。'),
        riskWarnings: [],
        unverifiedNumbers: [],
        defaultChecked: true,
      });
      await Promise.resolve();
    });

    expect(await screen.findByText('原句已修改，请基于最新内容重新生成')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '重新采纳' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '采纳' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '基于最新内容重新生成' })).toBeEnabled();
    expect(bulletInput).toHaveValue(userEditedText);
    expect(onAdoptRewrite).not.toHaveBeenCalled();
  });

  it('App + BatchReviewModal: preserves draft risk edits on a zero write and reports partial write receipts', async () => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.id = 'w1d-batch-receipt-doc';
    doc.basics.summary = '5 年后端研发经验，负责订单系统开发与维护。';
    doc.experience = [
      {
        ...doc.experience[0],
        id: 'exp-w1d-1',
        company: '云杉科技',
        role: '后端工程师',
        bullets: [
          { id: 'b-clean-1', text: '参与了订单查询缓存优化，降低了核心接口延迟。' },
          { id: 'b-risk-2', text: '参与风控接口日常维护。' },
          { id: 'b-keep-3', text: '参与了消息队列消费逻辑优化。' },
        ],
      },
    ];
    doc.projects = [];
    storageRepository.ensureDefaultMasterIndex(doc);
    storageRepository.saveActiveResume(doc);
    saveByokConfig(usableByok);

    const cleanSummary = '5 年后端研发经验，专注订单系统研发与稳定性维护。';
    const cleanBullet1 = '参与订单查询缓存优化，降低核心接口延迟。';
    const riskyBullet2 = '主导风控平台重构，拦截率提升 95%。';
    const cleanBullet3 = '参与消息队列消费逻辑优化。';

    const batchSpy = vi.spyOn(resumeOptimizer, 'optimizeFullResumeBatchWithByok');
    const firstProposal: BatchPolishResult = {
      polishedSummary: cleanSummary,
      summaryRationale: '精简表达',
      originalSummary: doc.basics.summary,
      summaryDiffTokens: computeReadableDiff(doc.basics.summary, cleanSummary),
      summaryDefaultChecked: true,
      summaryRiskWarnings: [],
      summaryUnverifiedNumbers: [],
      bulletUpdates: [
        {
          bulletId: 'b-clean-1',
          rewrittenText: cleanBullet1,
          frameworkApplied: 'XYZ',
          rationale: '去除冗余虚词',
        },
        {
          bulletId: 'b-risk-2',
          rewrittenText: riskyBullet2,
          frameworkApplied: 'XYZ',
          rationale: '补充结果',
        },
      ],
      detailedUpdates: [
        {
          bulletId: 'b-clean-1',
          contextTitle: '云杉科技 · 后端工程师',
          originalText: doc.experience[0].bullets[0].text,
          rewrittenText: cleanBullet1,
          frameworkApplied: 'XYZ',
          rationale: '去除冗余虚词',
          diffTokens: computeReadableDiff(doc.experience[0].bullets[0].text, cleanBullet1),
          defaultChecked: true,
          riskWarnings: [],
          unverifiedNumbers: [],
        },
        {
          bulletId: 'b-risk-2',
          contextTitle: '云杉科技 · 后端工程师',
          originalText: doc.experience[0].bullets[1].text,
          rewrittenText: riskyBullet2,
          frameworkApplied: 'XYZ',
          rationale: '补充结果',
          diffTokens: computeReadableDiff(doc.experience[0].bullets[1].text, riskyBullet2),
          defaultChecked: false,
          unverifiedNumbers: ['95%'],
          riskWarnings: ['改写新增了原文未支撑的职责表述「主导」'],
        },
      ],
      reproducibilityHash: 'hash-w1d-batch-1',
      fromDeterministicCache: false,
      seedUsed: 1,
      latencyMs: 25,
    };
    batchSpy.mockResolvedValueOnce(firstProposal);

    const errorToastSpy = vi.spyOn(toast, 'error');
    const Review = BatchReviewModal;
    let applySelection!: (selection: BatchReviewSelection) => void;
    vi.spyOn(batchReviewModule, 'BatchReviewModal').mockImplementation((props) => {
      applySelection = props.onApplySelected;
      return <Review {...props} />;
    });

    render(<App />);
    await user.click(screen.getByRole('radio', { name: /方法论体检/ }));
    await user.click(await screen.findByRole('button', { name: '试修 3 条' }));

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /采纳已选 \(2\)/ }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(errorToastSpy).toHaveBeenLastCalledWith('已写入 2 项（1 项因风险未勾选）');

    // Second call: batch arrives cleanly while doc is unchanged, then user triggers Ctrl+Z while modal is open ->
    // summary & b-clean-1 revert and become live-stale inside the already-open BatchReviewModal!
    let resolveSecondBatch!: (res: BatchPolishResult) => void;
    batchSpy.mockImplementationOnce(
      () =>
        new Promise<BatchPolishResult>((resolve) => {
          resolveSecondBatch = resolve;
        }),
    );

    errorToastSpy.mockClear();
    await user.click(screen.getByRole('button', { name: '试修 3 条' }));

    await act(async () => {
      resolveSecondBatch({
        polishedSummary: '5 年后端研发经验，擅长订单系统缓存与架构维护。',
        summaryRationale: '基于当前正文生成',
        originalSummary: cleanSummary,
        summaryDiffTokens: computeReadableDiff(
          cleanSummary,
          '5 年后端研发经验，擅长订单系统缓存与架构维护。',
        ),
        summaryDefaultChecked: true,
        summaryRiskWarnings: [],
        summaryUnverifiedNumbers: [],
        bulletUpdates: [
          {
            bulletId: 'b-clean-1',
            rewrittenText: '参与订单查询缓存优化，稳定支撑核心接口。',
            frameworkApplied: 'XYZ',
            rationale: '精炼表达',
          },
          {
            bulletId: 'b-keep-3',
            rewrittenText: cleanBullet3,
            frameworkApplied: 'XYZ',
            rationale: '去除冗余虚词',
          },
          firstProposal.bulletUpdates[1],
        ],
        detailedUpdates: [
          {
            bulletId: 'b-clean-1',
            contextTitle: '云杉科技 · 后端工程师',
            originalText: cleanBullet1,
            rewrittenText: '参与订单查询缓存优化，稳定支撑核心接口。',
            frameworkApplied: 'XYZ',
            rationale: '精炼表达',
            diffTokens: computeReadableDiff(
              cleanBullet1,
              '参与订单查询缓存优化，稳定支撑核心接口。',
            ),
            defaultChecked: true,
            riskWarnings: [],
            unverifiedNumbers: [],
          },
          {
            bulletId: 'b-keep-3',
            contextTitle: '云杉科技 · 后端工程师',
            originalText: doc.experience[0].bullets[2].text,
            rewrittenText: cleanBullet3,
            frameworkApplied: 'XYZ',
            rationale: '去除冗余虚词',
            diffTokens: computeReadableDiff(doc.experience[0].bullets[2].text, cleanBullet3),
            defaultChecked: true,
            riskWarnings: [],
            unverifiedNumbers: [],
          },
          firstProposal.detailedUpdates[1],
        ],
        reproducibilityHash: 'hash-w1d-batch-2',
        fromDeterministicCache: false,
        seedUsed: 2,
        latencyMs: 30,
      });
      await Promise.resolve();
    });

    const staleDialog = await screen.findByRole('dialog');
    // Undo the first batch's write while modal is open -> summary and b-clean-1 diverge from batch snapshot while b-keep-3 stays valid
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    });
    expect(within(staleDialog).getAllByText('原文已变更 · 已跳过').length).toBe(2);
    await user.click(within(staleDialog).getByRole('button', { name: '就地修正数字/措辞' }));
    const riskDraft = '参与风控接口日常维护，拦截率提升 95%。';
    fireEvent.change(within(staleDialog).getByLabelText('就地修正改写文本（实时复验）'), { target: { value: riskDraft } });
    await user.click(within(staleDialog).getByRole('button', { name: '仅保存文本' }));
    // Exercise the App's final guard directly; the ordinary submit button disables zero selection.
    act(() => applySelection({
      applySummary: false, selectedBulletIds: [], riskUncheckedCount: 1, staleSkippedKeys: ['__summary__', 'b-clean-1'],
    }));
    expect(errorToastSpy).toHaveBeenLastCalledWith('未写入任何项（1 项因风险未勾选，2 项因原文已变更已跳过）');
    expect(staleDialog).toBeInTheDocument();
    await user.click(within(staleDialog).getByRole('button', { name: '就地修正数字/措辞' }));
    expect(within(staleDialog).getByLabelText('就地修正改写文本（实时复验）')).toHaveValue(riskDraft);
    await user.click(within(staleDialog).getByRole('button', { name: '仅保存文本' }));
    await user.click(within(staleDialog).getByRole('button', { name: /采纳已选 \(1\)/ }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(errorToastSpy).toHaveBeenLastCalledWith('已写入 1 项（1 项因风险未勾选，2 项因原文已变更已跳过）');

    // Verify undone bullet 1 & summary were preserved while clean b-keep-3 was applied
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    const persisted = storageRepository.loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc;
    expect(persisted.experience[0].bullets[0].text).toBe(doc.experience[0].bullets[0].text);
    expect(persisted.basics.summary).toBe(doc.basics.summary);
    expect(persisted.experience[0].bullets[2].text).toBe(cleanBullet3);
  }, 25000);

  it('App only shows the snapshot isolation notice on the first Studio entry after corruption', async () => {
    const raw = '[null]';
    localStorage.setItem(storageRepository.SNAPSHOTS_KEY, raw);
    const errorToastSpy = vi.spyOn(toast, 'error');
    const notice = '历史快照中检测到 1 条损坏记录，已自动冷备原文并隔离坏项';

    const firstStudio = render(<App />);
    await screen.findByRole('radio', { name: /方法论体检/ });
    expect(errorToastSpy).toHaveBeenCalledWith(notice);
    firstStudio.unmount();
    errorToastSpy.mockClear();
    render(<App />);
    await screen.findByRole('radio', { name: /方法论体检/ });
    expect(errorToastSpy).not.toHaveBeenCalledWith(notice);
  });

  it('App: skips stale boot overwrite on recovery conflict and shows persistent alert on saveActiveResume warning/quota failure', async () => {
    const user = userEvent.setup();
    const oldDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    oldDoc.id = 'w1d-old-recovery-doc';
    oldDoc.title = '旧版恢复文档';
    oldDoc.basics.fullName = '旧版姓名';

    const newerDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    newerDoc.id = 'w1d-newer-active-doc';
    newerDoc.title = '较新活动文档';
    newerDoc.basics.fullName = '较新同步姓名';

    // Seed corrupt primary + valid last_good (oldDoc), mount App on Landing (#/)
    storageRepository.saveActiveResume(oldDoc);
    localStorage.setItem(storageRepository.ACTIVE_RESUME_KEY, '{corrupted-json');
    window.location.hash = '#/';

    const ensureSpy = vi.spyOn(storageRepository, 'ensureDefaultMasterIndex');
    const errorToastSpy = vi.spyOn(toast, 'error');

    const { unmount } = render(<App />);

    // Another tab saves newerDoc into localStorage before this tab enters Studio
    storageRepository.saveResumeDocumentById(newerDoc.id, newerDoc, {
      role: 'master',
      title: newerDoc.title,
    });
    storageRepository.saveActiveResume(newerDoc);
    ensureSpy.mockClear();

    // Enter Studio -> boot recovery detects newer active slot on disk & skips stale overwrite
    act(() => {
      window.history.replaceState(null, '', '/#/studio');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

    expect(await screen.findByRole('heading', { name: '较新同步姓名' })).toBeInTheDocument();
    expect(ensureSpy).not.toHaveBeenCalled();
    expect(
      storageRepository.loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.id,
    ).toBe(newerDoc.id);
    expect(errorToastSpy).toHaveBeenCalledWith(
      expect.stringContaining('检测到本地活动简历已有较新保存'),
    );

    // Now test saveActiveResume returning optional INDEX_SYNC_FAILED warning & QUOTA_EXCEEDED error
    const saveSpy = vi
      .spyOn(storageRepository, 'saveActiveResume')
      .mockReturnValueOnce({ ok: true, warning: 'INDEX_SYNC_FAILED' as never })
      .mockReturnValueOnce({ ok: false, error: 'QUOTA_EXCEEDED', message: 'Quota exceeded' });

    await user.click(screen.getByRole('button', { name: '基础' }));
    const nameInput = await screen.findByDisplayValue('较新同步姓名');
    fireEvent.change(nameInput, { target: { value: '索引告警测试姓名' } });
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    const warningBanner = await screen.findByTestId('storage-health-alert-banner');
    expect(warningBanner).toHaveTextContent('文档库索引同步失败');
    expect(within(warningBanner).getByRole('button', { name: '立即导出 JSON 备份' })).toBeInTheDocument();
    expect(errorToastSpy).toHaveBeenCalledWith(
      expect.stringContaining('文档库索引同步失败'),
      expect.objectContaining({ duration: Infinity }),
    );

    fireEvent.change(nameInput, { target: { value: '配额已满测试姓名' } });
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    expect(await screen.findByTestId('storage-health-alert-banner')).toHaveTextContent(
      '本地存储空间已满',
    );
    expect(errorToastSpy).toHaveBeenCalledWith(
      expect.stringContaining('本地存储空间已满'),
      expect.objectContaining({ duration: Infinity }),
    );
    expect(saveSpy).toHaveBeenCalledTimes(2);
    unmount();
  }, 20000);

  it('[Fix-A P1-3/P1-6/P2-5] forwards targetScope from BulletEditorRow, allows explicit confirmation for pure DERIVED_RATIO in BatchReviewModal while locking hard risks, and wires live mutation callbacks in App', async () => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.id = 'fixa-modal-app-doc';
    doc.basics.summary = '5 年后端研发经验，专注高并发订单与库存服务优化。';
    doc.experience = [
      {
        ...doc.experience[0],
        id: 'exp-fixa-1',
        company: '云杉科技',
        role: '高级后端工程师',
        techStack: ['Go', 'Redis'],
        bullets: [
          { id: 'b-derived-1', text: '优化订单查询缓存，延迟由 480ms 降至 60ms。' },
          { id: 'b-hard-2', text: '优化库存扣减接口，延迟由 480ms 降至 60ms。' },
        ],
      },
    ];
    doc.projects = [];
    storageRepository.ensureDefaultMasterIndex(doc);
    storageRepository.saveActiveResume(doc);
    saveByokConfig(usableByok);

    // 1. Verify BulletEditorRow forwards exact targetScope { section, itemId, bulletId } in production path
    const singleSpy = vi.spyOn(resumeOptimizer, 'optimizeSingleBulletWithByok').mockResolvedValueOnce({
      originalText: doc.experience[0].bullets[0].text,
      rewrittenText: '优化订单查询缓存策略，将延迟由 480ms 压降至 60ms。',
      frameworkApplied: 'XYZ',
      rationale: '提炼动词',
      jdKeywordsAligned: [],
      missingMetricPlaceholders: [],
      reproducibilityHash: 'hash-fixa-single',
      fromDeterministicCache: false,
      seedUsed: 1,
      latencyMs: 50,
      diffTokens: computeReadableDiff(
        doc.experience[0].bullets[0].text,
        '优化订单查询缓存策略，将延迟由 480ms 压降至 60ms。',
      ),
      riskWarnings: [],
      unverifiedNumbers: [],
      defaultChecked: true,
    });

    const derivedRewrite = '优化订单查询缓存，使延迟由 480ms 降至 60ms（延迟降低 87.5%）。';
    const hardHijackRewrite = '优化库存扣减接口，使转化率提升 87.5%。';

    const batchSpy = vi.spyOn(resumeOptimizer, 'optimizeFullResumeBatchWithByok').mockImplementationOnce(
      async (params) => {
        // [P2-5] Verify App passes live document change callbacks
        expect(typeof params.getLatestDoc).toBe('function');
        expect(typeof params.isDocumentChanged).toBe('function');
        expect(typeof params.shouldHaltDispatch).toBe('function');
        expect(params.shouldHaltDispatch?.()).toBe(false);

        return {
          polishedSummary: '5 年后端研发经验，专注高并发订单与库存服务稳定性建设。',
          summaryRationale: '精炼总结',
          originalSummary: doc.basics.summary,
          summaryDiffTokens: computeReadableDiff(
            doc.basics.summary,
            '5 年后端研发经验，专注高并发订单与库存服务稳定性建设。',
          ),
          summaryDefaultChecked: true,
          summaryRiskWarnings: [],
          summaryRiskWarningCodes: [],
          summaryUnverifiedNumbers: [],
          bulletUpdates: [
            {
              bulletId: 'b-derived-1',
              rewrittenText: derivedRewrite,
              frameworkApplied: 'XYZ',
              rationale: '补充同源算术降幅',
            },
            {
              bulletId: 'b-hard-2',
              rewrittenText: hardHijackRewrite,
              frameworkApplied: 'XYZ',
              rationale: '异源对象伪造转化率',
            },
          ],
          detailedUpdates: [
            {
              bulletId: 'b-derived-1',
              contextTitle: '云杉科技 · 高级后端工程师（同源推导）',
              originalText: doc.experience[0].bullets[0].text,
              rewrittenText: derivedRewrite,
              frameworkApplied: 'XYZ',
              rationale: '补充同源算术降幅',
              diffTokens: computeReadableDiff(doc.experience[0].bullets[0].text, derivedRewrite),
              defaultChecked: false,
              unverifiedNumbers: [],
              riskWarnings: ['由原文 480ms 与 60ms 推导，原文未出现该百分比，请核对口径后确认写入。'],
              riskWarningCodes: ['DERIVED_RATIO'],
            },
            {
              bulletId: 'b-hard-2',
              contextTitle: '云杉科技 · 高级后端工程师（异源硬风险）',
              originalText: doc.experience[0].bullets[1].text,
              rewrittenText: hardHijackRewrite,
              frameworkApplied: 'XYZ',
              rationale: '异源对象伪造转化率',
              diffTokens: computeReadableDiff(doc.experience[0].bullets[1].text, hardHijackRewrite),
              defaultChecked: false,
              unverifiedNumbers: ['87.5%'],
              riskWarnings: ['AI 改写新增了原文与已核实事实中未出现的数字声明「87.5%」，请核对真实性后再决定是否采纳。'],
              riskWarningCodes: ['UNVERIFIED_NUMBER'],
            },
          ],
          reproducibilityHash: 'hash-fixa-batch',
          fromDeterministicCache: false,
          seedUsed: 11,
          latencyMs: 40,
        };
      },
    );

    render(<App />);

    // Trigger AI Polish on first bullet in ExperienceAndProjectsSection
    const aiPolishBtns = await screen.findAllByRole('button', { name: 'AI 精修' });
    await user.click(aiPolishBtns[0]);
    await waitFor(() => {
      expect(singleSpy).toHaveBeenCalledTimes(1);
    });
    expect(singleSpy.mock.calls[0][0].targetScope).toEqual({
      section: 'experience',
      itemId: 'exp-fixa-1',
      bulletId: 'b-derived-1',
    });

    // Trigger batch polish trial -> opens BatchReviewModal
    await user.click(screen.getByRole('radio', { name: /方法论体检/ }));
    await user.click(await screen.findByRole('button', { name: '试修 3 条' }));

    const dialog = await screen.findByRole('dialog');
    const checkboxes = within(dialog).getAllByRole('checkbox');
    // checkboxes[0] = summary (clean, checked), checkboxes[1] = pure DERIVED_RATIO (unchecked & disabled before confirm), checkboxes[2] = hard risk (unchecked & disabled)
    expect(checkboxes).toHaveLength(3);
    expect(checkboxes[0]).toBeChecked();
    expect(checkboxes[1]).not.toBeChecked();
    expect(checkboxes[1]).toBeDisabled();
    expect(checkboxes[2]).not.toBeChecked();
    expect(checkboxes[2]).toBeDisabled();

    // Only the pure DERIVED_RATIO card renders the explicit "确认口径并勾选" button; hard-risk card does NOT
    const confirmDerivedBtns = within(dialog).getAllByRole('button', { name: '确认口径并勾选' });
    expect(confirmDerivedBtns).toHaveLength(1);
    expect(within(dialog).getByText('推导比例 · 待确认')).toBeInTheDocument();

    await user.click(confirmDerivedBtns[0]);
    expect(within(dialog).getByText('已确认推导口径')).toBeInTheDocument();
    expect(checkboxes[1]).toBeEnabled();
    expect(checkboxes[1]).toBeChecked();
    // Hard-risk item remains disabled
    expect(checkboxes[2]).toBeDisabled();
    expect(checkboxes[2]).not.toBeChecked();

    await user.click(within(dialog).getByRole('button', { name: /采纳已选 \(2\)/ }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    const persisted = storageRepository.loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc;
    expect(persisted.experience[0].bullets[0].text).toBe(derivedRewrite);
    expect(persisted.experience[0].bullets[1].text).toBe(doc.experience[0].bullets[1].text);
    expect(batchSpy).toHaveBeenCalledTimes(1);
  }, 20000);

  it('[Zero-B Codex P2-1 & P2-2] locks stale in-flight batch entries after same-doc edit instead of discarding the whole batch, and reports exact bullet count or summary-only toast for local offline trial', async () => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.id = 'zero-b-codex-p2-doc';
    doc.basics.summary = '性格开朗，5 年后端研发经验，专注高并发订单与库存服务性能优化。';
    doc.experience = [
      {
        ...doc.experience[0],
        id: 'exp-zb-1',
        company: '云杉科技',
        role: '后端工程师',
        techStack: ['Go', 'Redis'],
        bullets: [
          { id: 'b-zb-1', text: '重构订单查询二级缓存架构，将核心接口 P99 延迟由 320ms 降至 45ms。' },
        ],
      },
    ];
    doc.projects = [];
    storageRepository.ensureDefaultMasterIndex(doc);
    storageRepository.saveActiveResume(doc);
    saveByokConfig(usableByok);

    // Part 1 (Codex P2-2): 0-bullet local offline trial with summary suggestion must NOT claim "3 条"
    const infoSpy = vi.spyOn(toast, 'info').mockImplementation(() => 'info-id');
    const errorSpy = vi.spyOn(toast, 'error').mockImplementation(() => 'err-id');

    const firstView = render(<App />);
    await user.click(await screen.findByRole('button', { name: '0 秒离线试修 3 条' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(infoSpy).toHaveBeenCalledWith('已生成纯本地摘要优化预览（当前经历要点暂无待改项）');
    expect(String(infoSpy.mock.calls[0]?.[0] ?? '')).not.toContain('3 条');
    await user.click(screen.getByRole('button', { name: '关闭批改审阅弹窗' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Part 1b: 1-bullet offline trial reports exact count "1 条" (not "3 条")
    infoSpy.mockClear();
    const bulletBox = await screen.findByLabelText('编辑履历要点：云杉科技 · 后端工程师');
    fireEvent.change(bulletBox, {
      target: { value: '负责公司订单系统的日常开发和维护工作，配合测试完成上线。' },
    });
    await user.click(screen.getByRole('button', { name: '0 秒离线试修 3 条' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(infoSpy).toHaveBeenCalledWith(
      '已生成纯本地 1 条离线试修 Diff 预览（零联网，未发送至任何模型）',
    );
    await user.click(screen.getByRole('button', { name: '关闭批改审阅弹窗' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Part 2 (Codex P2-1): Editing same document while batch optimization is in flight still opens the review modal, but every entry whose source changed is auto-locked & skipped
    let resolveInFlight!: (res: BatchPolishResult) => void;
    const batchSpy = vi.spyOn(resumeOptimizer, 'optimizeFullResumeBatchWithByok').mockImplementationOnce(
      () =>
        new Promise<BatchPolishResult>((resolve) => {
          resolveInFlight = resolve;
        }),
    );

    errorSpy.mockClear();
    await user.click(screen.getByRole('radio', { name: /方法论体检/ }));
    await user.click(await screen.findByRole('button', { name: '试修 3 条' }));
    expect(batchSpy).toHaveBeenCalledTimes(1);

    // Edit bullet in the SAME document while batch polish is in flight
    await user.click(screen.getByRole('radio', { name: /内容与改写/ }));
    const liveBulletBox = await screen.findByLabelText('编辑履历要点：云杉科技 · 后端工程师');
    const inFlightEdit = '主导订单查询缓存重构，引入本地二级缓存与降级预案，P99 降至 38ms。';
    fireEvent.change(liveBulletBox, { target: { value: inFlightEdit } });

    await act(async () => {
      resolveInFlight({
        polishedSummary: '5 年后端研发经验，专注订单系统架构稳定性建设。',
        summaryRationale: '基于旧版正文生成',
        originalSummary: doc.basics.summary,
        summaryDiffTokens: computeReadableDiff(
          doc.basics.summary,
          '5 年后端研发经验，专注订单系统架构稳定性建设。',
        ),
        summaryDefaultChecked: true,
        summaryRiskWarnings: [],
        summaryUnverifiedNumbers: [],
        bulletUpdates: [
          {
            bulletId: 'b-zb-1',
            rewrittenText: '参与订单系统核心模块开发与稳定性维护。',
            frameworkApplied: 'XYZ',
            rationale: '旧建议',
          },
        ],
        detailedUpdates: [
          {
            bulletId: 'b-zb-1',
            contextTitle: '云杉科技 · 后端工程师',
            originalText: '负责公司订单系统的日常开发和维护工作，配合测试完成上线。',
            rewrittenText: '参与订单系统核心模块开发与稳定性维护。',
            frameworkApplied: 'XYZ',
            rationale: '旧建议',
            diffTokens: computeReadableDiff(
              '负责公司订单系统的日常开发和维护工作，配合测试完成上线。',
              '参与订单系统核心模块开发与稳定性维护。',
            ),
            defaultChecked: true,
            riskWarnings: [],
            unverifiedNumbers: [],
          },
        ],
        reproducibilityHash: 'hash-zb-stale-discard',
        fromDeterministicCache: false,
        seedUsed: 7,
        latencyMs: 25,
      });
      await Promise.resolve();
    });

    // Review modal still opens; the stale entries are locked & skipped instead of voiding the whole batch
    const staleDialog = await screen.findByRole('dialog');
    // Summary depends on the edited bullet text, so summary + the edited bullet are both stale => 2 locked entries
    expect(
      within(staleDialog).getByText(
        '检测到 2 项原文或关联经历已变更，已自动锁定跳过以避免覆盖最新编辑',
      ),
    ).toBeInTheDocument();
    expect(within(staleDialog).getAllByText('原文已变更 · 已跳过')).toHaveLength(2);
    const staleCheckboxes = within(staleDialog).getAllByRole('checkbox');
    expect(staleCheckboxes).toHaveLength(2);
    // Summary card locked by the dependency fingerprint, edited bullet locked by its text snapshot
    for (const box of staleCheckboxes) {
      expect(box).toBeDisabled();
      expect(box).not.toBeChecked();
    }
    // Regression guard: the old whole-batch invalidation toast must no longer fire
    expect(errorSpy).not.toHaveBeenCalledWith(
      '简历正文在生成期间已修改，本次批量建议已作废，请重新生成',
    );
    expect(liveBulletBox).toHaveValue(inFlightEdit);
    await user.click(within(staleDialog).getByRole('button', { name: '全部放弃' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    firstView.unmount();

    // Part 3: Verify en-US localization for the offline 0-bullet trial (0 Chinese)
    infoSpy.mockClear();
    errorSpy.mockClear();
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');
    const cleanDocEn = structuredClone(doc);
    storageRepository.saveActiveResume(cleanDocEn);

    render(<App />);
    await user.click(await screen.findByRole('button', { name: '0s Offline Try 3' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(infoSpy).toHaveBeenCalledWith(
      'Generated local summary optimization preview (no experience bullets needed offline edits)',
    );
    expect(/[\u4e00-\u9fa5]/.test(String(infoSpy.mock.calls[0]?.[0] ?? ''))).toBe(false);
    expect(String(infoSpy.mock.calls[0]?.[0] ?? '')).not.toContain('3-bullet');
  }, 25000);
});
