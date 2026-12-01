import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { EditionPricingModal } from '../components/EditionPricingModal';
import { JobDeliveryPackModal } from '../components/aha/JobDeliveryPackModal';
import {
  ProExportDecisionSheet,
  resolveFreeExportAccentColor,
} from '../components/aha/ProExportDecisionSheet';
import { peekPendingAtsFileHandoff } from '../components/aha/BeforeAfterCurtainStage';
import { saveByokConfig, DEFAULT_BYOK_CONFIG } from '../byok/byokClient';
import * as documentParser from '../core/documentParser';
import { I18nProvider } from '../core/i18n';
import * as importExport from '../core/importExport';
import * as jobDeliveryPack from '../core/jobDeliveryPack';
import * as licenseService from '../core/licenseService';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import {
  ACTIVE_RESUME_KEY,
  SNAPSHOTS_KEY,
  ensureDefaultMasterIndex,
  listResumeDocuments,
  loadActiveResume,
  loadResumeDocumentById,
  loadSnapshotsSafe,
  saveActiveResume,
  saveResumeDocumentById,
  saveSnapshotsSafe,
} from '../core/storageRepository';
import { saveBatchJdQueue, type BatchJdItem } from '../methodology/batchJdQueue';
import { auditResumeDocument } from '../methodology/resumeAuditEngine';
import * as resumeOptimizer from '../methodology/resumeOptimizer';
import * as printChannel from '../templates/renderer/printChannel';
import { getTemplateById } from '../templates/templateCatalog';

async function openDeliveryPackFromLeftNav(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: /投递与导出交付/ }));
  await user.click(await screen.findByRole('button', { name: '打开岗位投递包' }));
}

async function openBatchJdFromLeftNav(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: /多岗与简历库/ }));
  await user.click(await screen.findByRole('button', { name: '多 JD 批量胜率队列' }));
}

async function expandPricingRedeemIfCollapsed(
  user: ReturnType<typeof userEvent.setup>,
  container: HTMLElement
) {
  const existingInput = within(container).queryByLabelText('商业版授权码');
  if (existingInput) return existingInput;
  const toggleBtn = within(container).getByRole('button', { name: /已有授权码？输入激活/ });
  await user.click(toggleBtn);
  return within(container).findByLabelText('商业版授权码');
}

// jsdom cannot save a blob via navigation; leave the download anchor and click event intact.
function preventDownloadNavigation(event: MouseEvent) {
  if (event.target instanceof HTMLAnchorElement && event.target.hasAttribute('download')) event.preventDefault();
}

describe('Route B Wave 2 — Paywall, Flagship Comparison, Job Delivery Pack & Studio Assembly', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    window.history.replaceState(null, '', '/#/studio');
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    document.addEventListener('click', preventDownloadNavigation);
  });

  afterEach(() => {
    cleanup();
    document.removeEventListener('click', preventDownloadNavigation);
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    window.history.replaceState(null, '', '/');
  });

  it('intercepts free PDF export during Pro try-on with 50/50 ProExportDecisionSheet and preserves try-on after free export + shows Peak-End interview hook', async () => {
    const user = userEvent.setup();
    const printSpy = vi
      .spyOn(printChannel, 'printResumeInIsolatedIframe')
      .mockResolvedValue({ usedIframe: true, fontTimedOut: false });

    render(<App />);
    // Studio defaults editor to experience (not basics/ID photo)
    expect(screen.getByText(/共 \d+ 段经历/)).toBeInTheDocument();

    // Enter Pro try-on on executive-ivory-pro via Template Gallery
    await user.click(screen.getByRole('radio', { name: /模板与精排/ }));
    await user.click(
      await screen.findByRole('button', { name: /试穿预览 Pro 模板「典藏象牙 · 董事会战略旗舰」/ }),
    );
    expect(await screen.findByTestId('pro-tryon-capsule')).toHaveTextContent('保留此版式 · ¥8.8起');

    // Toggle 50/50 canvas split compare curtain
    await user.click(screen.getByRole('button', { name: '对比免费版' }));
    expect(await screen.findByTestId('canvas-tryon-compare-overlay')).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: '拖动对比免费版与 Pro 旗舰版' })).toBeInTheDocument();

    // Turn privacy mask ON to verify buildSafeExportBasename redacts PDF documentTitle
    await user.click(screen.getByRole('button', { name: '脱敏' }));
    expect(screen.getByRole('button', { name: '已脱敏' })).toHaveAttribute('aria-pressed', 'true');

    // Trigger PDF export -> opens ProExportDecisionSheet instead of silently downgrading
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '导出 PDF' })); });
    const dialog = await screen.findByRole('dialog', { name: /保留当前.*旗舰版式导出/ });
    expect(within(dialog).getByText(/保留当前「典藏象牙 · 董事会战略旗舰」旗舰版式导出？/)).toBeInTheDocument();
    expect(within(dialog).getByTestId('pro-export-card-flagship')).toBeInTheDocument();
    expect(within(dialog).getByTestId('pro-export-card-free')).toBeInTheDocument();
    expect(within(dialog).getByText('永久免费 · 100% 无水印')).toBeInTheDocument();

    // Choose free watermark-free single-column export
    await user.click(within(dialog).getByRole('button', { name: '继续免费无水印导出基础单栏版' }));

    // The print spy starts before React restores the try-on sheet; wait for the completion card.
    const peakEndCard = await screen.findByTestId('peak-end-interview-card');
    expect(printSpy).toHaveBeenCalledTimes(1);
    // Redacted PDF title uses TailorCV-Anonymous-Resume (zero candidate real name leak!)
    expect(printSpy.mock.calls[0]?.[0]?.documentTitle).toContain('CV-Tailor-Anonymous-Resume');
    expect(printSpy.mock.calls[0]?.[0]?.documentTitle).not.toContain('林知远');

    // Pro try-on view MUST still be preserved after free export finishes!
    expect(screen.getByTestId('pro-tryon-capsule')).toBeInTheDocument();
    expect(document.getElementById('resume-a4-sheet')?.getAttribute('data-template-id')).toBe(
      'executive-ivory-pro'
    );

    // Peak-End card appears after export and jumps straight to free interview outline tab in JobDeliveryPackModal
    expect(peakEndCard).toHaveTextContent('简历已就绪');
    await user.click(within(peakEndCard).getByRole('button', { name: /顺手看 2 道/ }));

    const packDialog = await screen.findByRole('dialog');
    expect(within(packDialog).getByText('一岗一投递包（无需 API Key）')).toBeInTheDocument();
    expect(within(packDialog).getByRole('tab', { name: '本岗面试追问提纲' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  }, 15000);

  it('auto-resumes Pro flagship PDF export and commits sandboxed try-on layout tweaks immediately after license redemption', async () => {
    const user = userEvent.setup();
    const printSpy = vi
      .spyOn(printChannel, 'printResumeInIsolatedIframe')
      .mockResolvedValue({ usedIframe: true, fontTimedOut: false });

    render(<App />);
    await user.click(screen.getByRole('radio', { name: /模板与精排/ }));
    await user.click(
      await screen.findByRole('button', { name: /试穿预览 Pro 模板「深空微光 · 前沿 AI 旗舰」/ }),
    );
    expect(await screen.findByTestId('pro-tryon-capsule')).toHaveTextContent('保留此版式 · ¥8.8起');

    // Click Export PDF -> ProExportDecisionSheet -> Unlock Pro & export flagship
    await user.click(screen.getByRole('button', { name: '导出 PDF' }));
    const decisionDialog = await screen.findByRole('dialog');
    expect(within(decisionDialog).getByText(/¥8\.8\/月 · ¥28\.8 永久买断/)).toBeInTheDocument();
    await user.click(
      within(decisionDialog).getByRole('button', {
        name: /解锁 Pro 并立即导出/,
      })
    );

    // Contextual EditionPricingModal opens (no stacked modals!) with template hook and ¥8.8 / ¥28.8 pricing
    const pricingDialog = await screen.findByRole('dialog');
    expect(within(pricingDialog).getByTestId('pricing-contextual-banner')).toHaveTextContent(
      '深空微光 · 前沿 AI 旗舰'
    );
    expect(within(pricingDialog).getByText('¥8.8')).toBeInTheDocument();
    expect(within(pricingDialog).getByText('¥28.8')).toBeInTheDocument();
    // Zero "3.5个月回本", zero Fork self-sabotage box & zero opaque "16688" copy
    expect(pricingDialog.textContent).not.toContain('3.5 个月');
    expect(pricingDialog.textContent).not.toContain('欢迎开发者自行 Fork');
    expect(pricingDialog.textContent).not.toContain('16688');

    // Expand collapsed activation console, activate demo key and click auto-resume CTA
    const keyInput = await expandPricingRedeemIfCollapsed(user, pricingDialog);
    await user.clear(keyInput);
    await user.type(keyInput, 'RMP-PRO-2026-OPEN');
    await user.click(within(pricingDialog).getByRole('button', { name: /校验并激活授权/ }));

    const successCard = await within(pricingDialog).findByTestId('pricing-activation-success');
    expect(within(successCard).getByRole('button', { name: '复制恢复口令' })).toBeInTheDocument();

    await user.click(within(successCard).getByRole('button', { name: /继续导出「深空微光/ }));

    // Flagship template is persisted on the active document & PDF print auto-resumes with kinetic-tech-pro!
    await waitFor(() => {
      expect(printSpy).toHaveBeenCalledTimes(1);
    });
    expect(printSpy.mock.calls[0]?.[0]?.expectedTemplateId).toBe('kinetic-tech-pro');
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.layout.templateId).toBe(
      'kinetic-tech-pro'
    );
  }, 15000);

  it('shows full readable 3-tab preview in JobDeliveryPackModal for free users, gates ZIP behind Pro, and auto-downloads ZIP after activation', async () => {
    const user = userEvent.setup();
    const createObjectUrlSpy = vi.fn(() => 'blob:mock-zip-url');
    const revokeObjectUrlSpy = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: createObjectUrlSpy,
      revokeObjectURL: revokeObjectUrlSpy,
    });
    const zipSpy = vi.spyOn(jobDeliveryPack, 'exportJobDeliveryPackZip').mockResolvedValue({
      blob: new Blob(['mock-zip'], { type: 'application/zip' }),
      filename: '林知远-Delivery-Pack.zip',
    });

    render(<App />);

    // Open JobDeliveryPackModal from left 「交付」 workflow panel
    await openDeliveryPackFromLeftNav(user);
    const packDialog = await screen.findByRole('dialog');
    expect(within(packDialog).getByText('一岗一投递包（无需 API Key）')).toBeInTheDocument();
    expect(within(packDialog).getByTestId('delivery-pack-warnings')).toBeInTheDocument();
    expect(within(packDialog).getByText(/^诚实说明：.*不含 PDF/)).toBeInTheDocument();

    // Free user can read all 3 tabs in full without blur/lock
    expect(within(packDialog).getByText('01-change-receipt.md')).toBeInTheDocument();
    await user.click(within(packDialog).getByRole('tab', { name: '求职信草稿（零编造）' }));
    expect(await within(packDialog).findByText(/\[待填：目标公司与岗位动机\]/)).toBeInTheDocument();
    await user.click(within(packDialog).getByRole('tab', { name: '本岗面试追问提纲' }));
    expect(await within(packDialog).findByText(/STAR 复盘/)).toBeInTheDocument();

    // Free user sees Pro upgrade CTA for ZIP & free fallback DOCX button
    expect(
      within(packDialog).getByRole('button', { name: '继续免费单导基础简历 (.docx)' })
    ).toBeInTheDocument();
    await user.click(
      within(packDialog).getByRole('button', {
        name: /解锁 Pro 打包下载/,
      })
    );

    // Contextual EditionPricingModal opens for delivery-pack
    const pricingDialog = await screen.findByRole('dialog');
    expect(within(pricingDialog).getByTestId('pricing-contextual-banner')).toHaveTextContent(
      '把本岗定向简历 + 零编造求职信 + 面试追问一键打包带走'
    );

    // Redeem demo key & click auto-resume to bundle ZIP
    const keyInput = await expandPricingRedeemIfCollapsed(user, pricingDialog);
    await user.type(keyInput, 'RMP-PRO-2026-OPEN');
    await user.click(within(pricingDialog).getByRole('button', { name: /校验并激活授权/ }));
    const resumeBtn = await within(pricingDialog).findByRole('button', {
      name: /继续打包下载岗位投递包/,
    });
    await user.click(resumeBtn);

    await waitFor(() => {
      expect(zipSpy).toHaveBeenCalledTimes(1);
    });
  }, 15000);

  it('strips sensitive ?key= from URL via history.replaceState and renders contextual BYOK disclosure in EditionPricingModal', async () => {
    window.history.replaceState(null, '', '/?key=JJ-PRO-L-TEST-1234&ref=landing#/studio');
    const user = userEvent.setup();

    render(
      <I18nProvider>
        <EditionPricingModal
          isOpen
          licenseState={{ tier: 'community', licenseKey: '', sandboxPreviewEnabled: false }}
          upgradeContext={{ trigger: 'batch-polish', resumeAction: 'batch-polish' }}
          onUpdateLicense={vi.fn()}
          onClose={vi.fn()}
        />
      </I18nProvider>
    );

    const keyInput = (await screen.findByLabelText('商业版授权码')) as HTMLInputElement;
    expect(keyInput.value).toBe('JJ-PRO-L-TEST-1234');
    // Sensitive ?key= must be immediately stripped from browser URL while preserving non-sensitive params
    expect(window.location.search).not.toContain('key=');
    expect(window.location.search).toContain('ref=landing');

    // Contextual BYOK disclosure is shown for batch-polish trigger
    expect(screen.getByTestId('pricing-contextual-banner')).toHaveTextContent('BYOK');

    // Device transfer section starts collapsed and expands on demand
    expect(screen.queryByLabelText('恢复口令')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /更换电脑了？展开换机迁移/ }));
    expect(screen.getByLabelText('恢复口令')).toBeInTheDocument();
  });

  it('renders ProExportDecisionSheet & JobDeliveryPackModal cleanly in standalone unit checks and uses safe redacted DOCX filename', async () => {
    const user = userEvent.setup();
    const docxSpy = vi
      .spyOn(importExport, 'exportToDocxBlob')
      .mockResolvedValue(new Blob(['docx'], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    const onUnlock = vi.fn();
    const onContinueFree = vi.fn();

    const { unmount } = render(
      <I18nProvider>
        <ProExportDecisionSheet
          isOpen
          onClose={vi.fn()}
          format="docx"
          document={DEFAULT_RESUME_DOCUMENT}
          previewTemplate={getTemplateById('deedy-modern-pro')}
          fallbackTemplate={getTemplateById('ats-standard')}
          onUnlockAndExport={onUnlock}
          onContinueFreeExport={onContinueFree}
        />
      </I18nProvider>
    );

    expect(screen.getByText(/30\/70 智能配重双栏/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '继续免费无水印导出基础单栏版' }));
    expect(onContinueFree).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: /解锁 Pro 并立即导出/ }));
    expect(onUnlock).toHaveBeenCalledTimes(1);
    unmount();

    // JobDeliveryPackModal direct Pro mode test
    const onPrint = vi.fn();
    render(
      <I18nProvider>
        <JobDeliveryPackModal
          isOpen
          onClose={vi.fn()}
          currentDoc={DEFAULT_RESUME_DOCUMENT}
          activeTemplateId="ats-standard"
          activeTemplateName="标准网申 · ATS 经典"
          audit={auditResumeDocument(DEFAULT_RESUME_DOCUMENT)}
          allowJobDeliveryPack
          initialRedacted
          onTriggerPrintPdf={onPrint}
          onExportFreeDocx={vi.fn()}
          onOpenUpgrade={vi.fn()}
        />
      </I18nProvider>
    );

    expect(screen.getByText('CV-Tailor-Anonymous-Resume.docx')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '同步打印矢量 PDF' }));
    expect(onPrint).toHaveBeenCalledWith(true);
    expect(docxSpy).not.toHaveBeenCalled();
  });

  it('[P0-01] persists in-place edited summary, experience, and project bullets from BatchReviewModal with verifiedFacts and blocks unfixed red items', async () => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.id = 'p0-01-batch-doc';
    doc.basics.summary = '参与后端服务接口维护工作，配合业务上线。';
    doc.experience = [
      {
        ...doc.experience[0],
        id: 'exp-p01',
        bullets: [{ id: 'exp-b1', text: '参与订单查询接口优化工作。' }],
      },
    ];
    doc.projects = [
      {
        ...doc.projects[0],
        id: 'proj-p01',
        bullets: [{ id: 'proj-b1', text: '参与风控规则模块联调与维护。' }],
      },
    ];
    doc.verifiedFacts = [
      {
        id: 'fact-1',
        question: 'P99 耗时降幅是多少？',
        answer: '实测 P99 降低 28%',
        targetRef: 'basics:summary',
        createdAt: new Date().toISOString(),
      },
      {
        id: 'fact-exp-b1',
        question: '订单查询接口的 P99 耗时降幅是多少？',
        answer: '实测 P99 降低 28%',
        targetRef: 'experience:exp-p01:exp-b1',
        createdAt: new Date().toISOString(),
      },
    ];
    ensureDefaultMasterIndex(doc);
    saveActiveResume(doc);
    saveByokConfig({
      ...DEFAULT_BYOK_CONFIG,
      apiKey: 'sk-p01-valid-key',
      model: 'deepseek-chat',
    });

    vi.spyOn(resumeOptimizer, 'optimizeFullResumeBatchWithByok').mockResolvedValue({
      polishedSummary: '主导后端服务架构升级，系统吞吐提升 95%。',
      summaryRationale: '强化成果',
      originalSummary: doc.basics.summary,
      summaryDiffTokens: resumeOptimizer.computeReadableDiff(
        doc.basics.summary,
        '主导后端服务架构升级，系统吞吐提升 95%。',
      ),
      summaryDefaultChecked: false,
      summaryUnverifiedNumbers: ['95%'],
      summaryRiskWarnings: ['改写新增了原文未支撑的职责表述「主导」'],
      bulletUpdates: [
        {
          bulletId: 'exp-b1',
          rewrittenText: '主导订单查询接口重构，延迟降低 65%。',
          frameworkApplied: 'XYZ',
          rationale: '补充量化',
        },
        {
          bulletId: 'proj-b1',
          rewrittenText: '主导风控规则引擎搭建，拦截率提升 80%。',
          frameworkApplied: 'STAR',
          rationale: '补充量化',
        },
      ],
      detailedUpdates: [
        {
          bulletId: 'exp-b1',
          contextTitle: '经历 · 订单系统',
          originalText: '参与订单查询接口优化工作。',
          rewrittenText: '主导订单查询接口重构，延迟降低 65%。',
          frameworkApplied: 'XYZ',
          rationale: '补充量化',
          diffTokens: resumeOptimizer.computeReadableDiff(
            '参与订单查询接口优化工作。',
            '主导订单查询接口重构，延迟降低 65%。',
          ),
          defaultChecked: false,
          unverifiedNumbers: ['65%'],
          riskWarnings: ['改写新增了原文未支撑的职责表述「主导」'],
        },
        {
          bulletId: 'proj-b1',
          contextTitle: '项目 · 风控规则',
          originalText: '参与风控规则模块联调与维护。',
          rewrittenText: '主导风控规则引擎搭建，拦截率提升 80%。',
          frameworkApplied: 'STAR',
          rationale: '补充量化',
          diffTokens: resumeOptimizer.computeReadableDiff(
            '参与风控规则模块联调与维护。',
            '主导风控规则引擎搭建，拦截率提升 80%。',
          ),
          defaultChecked: false,
          unverifiedNumbers: ['80%'],
          riskWarnings: ['改写新增了原文未支撑的职责表述「主导」'],
        },
      ],
      reproducibilityHash: 'hash-p01',
      fromDeterministicCache: false,
      seedUsed: 7,
      latencyMs: 30,
    });

    render(<App />);
    await user.click(screen.getByRole('radio', { name: /方法论体检/ }));
    await user.click(await screen.findByRole('button', { name: '试修 3 条' }));

    const reviewDialog = await screen.findByRole('dialog');
    // All 3 flagged checkboxes MUST be disabled before fixing (cannot bypass Risk Guard!)
    const checkboxes = within(reviewDialog).getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(3);
    for (const cb of checkboxes) {
      expect(cb).toBeDisabled();
      expect(cb).not.toBeChecked();
    }
    expect(within(reviewDialog).getByRole('button', { name: /采纳已选 \(0\)/ })).toBeDisabled();

    // Fix summary, experience bullet, and project bullet in place using verifiedFacts ("28%") & original ownership ("参与")
    const fixTriggers = within(reviewDialog).getAllByRole('button', { name: '就地修正数字/措辞' });
    expect(fixTriggers).toHaveLength(3);

    // 1. Summary inline fix
    await user.click(fixTriggers[0]);
    let inlineInput = within(reviewDialog).getByLabelText('就地修正改写文本（实时复验）');
    fireEvent.change(inlineInput, { target: { value: '参与后端服务接口维护与迭代，配合业务稳定上线，实测 P99 降低 28%。' } });
    expect(within(reviewDialog).getByText('Risk Guard 实时复验通过 · 已绿灯放行')).toBeInTheDocument();
    await user.click(within(reviewDialog).getByRole('button', { name: '保存修正并勾选采纳' }));

    // 2. Experience bullet inline fix
    await user.click(within(reviewDialog).getAllByRole('button', { name: '就地修正数字/措辞' })[1]);
    inlineInput = within(reviewDialog).getByLabelText('就地修正改写文本（实时复验）');
    fireEvent.change(inlineInput, { target: { value: '参与订单查询接口优化，实测 P99 降低 28%。' } });
    await user.click(within(reviewDialog).getByRole('button', { name: '保存修正并勾选采纳' }));

    // 3. Project bullet inline fix
    await user.click(within(reviewDialog).getAllByRole('button', { name: '就地修正数字/措辞' })[2]);
    inlineInput = within(reviewDialog).getByLabelText('就地修正改写文本（实时复验）');
    fireEvent.change(inlineInput, { target: { value: '参与风控规则模块联调与维护，保障规则按期上线。' } });
    await user.click(within(reviewDialog).getByRole('button', { name: '保存修正并勾选采纳' }));

    await user.click(within(reviewDialog).getByRole('button', { name: /采纳已选 \(3\)/ }));

    // Flush autosave & verify ALL 3 edited texts (NOT original risky drafts) were written back to the document
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    const saved = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc;
    expect(saved.basics.summary).toBe(
      '参与后端服务接口维护与迭代，配合业务稳定上线，实测 P99 降低 28%。',
    );
    expect(saved.experience[0].bullets[0].text).toBe('参与订单查询接口优化，实测 P99 降低 28%。');
    expect(saved.projects[0].bullets[0].text).toBe(
      '参与风控规则模块联调与维护，保障规则按期上线。',
    );
    expect(saved.basics.summary).not.toContain('95%');
    expect(saved.experience[0].bullets[0].text).not.toContain('65%');
    expect(saved.projects[0].bullets[0].text).not.toContain('80%');
  }, 25000);

  it('[P0-02 & P0-03 PDF] propagates DeliveryPack redacted toggle to PDF DOM/title and resumed ZIP, including international phone, full-width email, company and location in prose, and supports reverse combo', async () => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.id = 'p0-02-redaction-doc';
    doc.basics.fullName = '林知远';
    doc.basics.phone = '+33 6 12 34 56 78';
    doc.basics.email = 'audit@example.test';
    doc.basics.location = '上海 · 徐汇区';
    doc.basics.summary =
      '候选人林知远（联系 06-12-34-56-78 / ａｕｄｉｔ＠ｅｘａｍｐｌｅ．ｔｅｓｔ），曾在星海云动科技常驻上海 · 徐汇区负责架构。';
    doc.experience[0].company = '星海云动科技';
    doc.experience[0].location = '上海 · 徐汇区';
    doc.experience[0].bullets[0].text =
      '在星海云动科技推进平台建设，内网联系 06-12-34-56-78 与 audit@example.test。';
    ensureDefaultMasterIndex(doc);
    saveActiveResume(doc);

    const capturedPrints: Array<{ title: string; domText: string }> = [];
    vi.spyOn(printChannel, 'printResumeInIsolatedIframe').mockImplementation(async (opts) => {
      capturedPrints.push({
        title: opts?.documentTitle || '',
        domText: opts?.sheetElement?.textContent || '',
      });
      return { usedIframe: true, fontTimedOut: false };
    });

    const createObjectUrlSpy = vi.fn(() => 'blob:mock-redacted-zip');
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: createObjectUrlSpy,
      revokeObjectURL: vi.fn(),
    });
    const zipSpy = vi.spyOn(jobDeliveryPack, 'exportJobDeliveryPackZip').mockResolvedValue({
      blob: new Blob(['zip'], { type: 'application/zip' }),
      filename: 'TailorCV-Anonymous-Resume-Delivery-Pack.zip',
    });

    render(<App />);

    // Case A: Workspace privacyMask = OFF, DeliveryPack redacted = ON -> upgrade ZIP MUST preserve redacted:true
    await openDeliveryPackFromLeftNav(user);
    let packDialog = await screen.findByRole('dialog');
    const maskSwitch = within(packDialog).getByRole('switch', { name: '脱敏导出' });
    expect(maskSwitch).not.toBeChecked();
    await user.click(maskSwitch);
    expect(maskSwitch).toBeChecked();

    await user.click(within(packDialog).getByRole('button', { name: /解锁 Pro 打包下载/ }));
    const pricingDialog = await screen.findByRole('dialog');
    await user.type(await expandPricingRedeemIfCollapsed(user, pricingDialog), 'RMP-PRO-2026-OPEN');
    await user.click(within(pricingDialog).getByRole('button', { name: /校验并激活授权/ }));
    await user.click(
      await within(pricingDialog).findByRole('button', { name: /继续打包下载岗位投递包/ }),
    );

    await waitFor(() => {
      expect(zipSpy).toHaveBeenCalledTimes(1);
    });
    expect(zipSpy.mock.calls[0]?.[0]?.redacted).toBe(true);

    // Still inside DeliveryPack with redacted=ON (while workspace privacyMask is STILL OFF!): click sync PDF print
    packDialog = await screen.findByRole('dialog');
    await user.click(within(packDialog).getByRole('button', { name: '同步打印矢量 PDF' }));

    await waitFor(() => {
      expect(capturedPrints).toHaveLength(1);
    });
    expect(capturedPrints[0].title).toContain('CV-Tailor-Anonymous-Resume');
    expect(capturedPrints[0].title).not.toContain('林知远');
    expect(capturedPrints[0].domText).not.toContain('林知远');
    expect(capturedPrints[0].domText).not.toContain('audit@example.test');
    expect(capturedPrints[0].domText).not.toContain('ａｕｄｉｔ');
    expect(capturedPrints[0].domText).not.toContain('06-12-34-56-78');
    expect(capturedPrints[0].domText).not.toContain('33 6 12 34 56 78');
    expect(capturedPrints[0].domText).not.toContain('星海云动科技');
    expect(capturedPrints[0].domText).not.toContain('上海 · 徐汇区');

    // Close DeliveryPack, turn workspace privacyMask ON, reopen DeliveryPack, turn pack redacted OFF -> reverse combo prints unmasked!
    await user.click(within(packDialog).getByRole('button', { name: '关闭岗位投递包弹窗' }));
    await user.click(screen.getByRole('button', { name: '脱敏' }));
    expect(screen.getByRole('button', { name: '已脱敏' })).toHaveAttribute('aria-pressed', 'true');

    await openDeliveryPackFromLeftNav(user);
    packDialog = await screen.findByRole('dialog');
    const reverseSwitch = within(packDialog).getByRole('switch', { name: '脱敏导出' });
    expect(reverseSwitch).toBeChecked();
    await user.click(reverseSwitch);
    expect(reverseSwitch).not.toBeChecked();

    await user.click(within(packDialog).getByRole('button', { name: '同步打印矢量 PDF' }));
    await waitFor(() => {
      expect(capturedPrints).toHaveLength(2);
    });
    expect(capturedPrints[1].title).toContain('林知远');
    expect(capturedPrints[1].title).not.toContain('CV-Tailor-Anonymous-Resume');
    expect(capturedPrints[1].domText).toContain('林知远');
  }, 30000);

  it('[P0-04, P1-02, P1-06] prevents overwriting existing tailored doc when queue link save failed, binds recommended template per docId without global bleed, and resumes BatchJdQueue + QuotaImport after Pro activation', async () => {
    const user = userEvent.setup();
    const master = structuredClone(DEFAULT_RESUME_DOCUMENT);
    master.id = 'master-queue-p04';
    master.title = '全量母版';
    master.basics.fullName = '周队列';
    master.layout.templateId = 'ats-standard';
    ensureDefaultMasterIndex(master);
    saveActiveResume(master);

    const queueItems: BatchJdItem[] = [
      {
        id: 'jd-alpha',
        company: '甲公司',
        roleTitle: '前端架构师',
        jdText: 'React TypeScript Vite',
        status: 'done',
        createdAt: '2026-11-20T00:00:00.000Z',
        updatedAt: '2026-11-20T00:00:00.000Z',
        result: {
          overallScore: 90,
          jdFitScore: 86,
          matchedKeywords: ['React', 'TypeScript'],
          masterRecoverableKeywords: [],
          masterExperienceRecoverableKeywords: [],
          missingKeywords: [],
          priorityActions: [],
          recommendedTemplateId: 'deedy-modern-pro',
        },
      },
      {
        id: 'jd-beta',
        company: '乙公司',
        roleTitle: 'AI 平台负责人',
        jdText: 'LLM Agent RAG Python',
        status: 'done',
        createdAt: '2026-11-19T00:00:00.000Z',
        updatedAt: '2026-11-19T00:00:00.000Z',
        result: {
          overallScore: 85,
          jdFitScore: 78,
          matchedKeywords: ['TypeScript'],
          masterRecoverableKeywords: [],
          masterExperienceRecoverableKeywords: [],
          missingKeywords: ['Python'],
          priorityActions: [],
          recommendedTemplateId: 'kinetic-tech-pro',
        },
      },
    ];
    saveBatchJdQueue(queueItems);

    const view = render(<App />);

    // 1. Free mode: derive jd-alpha (doc #2 of 2) -> sessionStorage NOT polluted -> unrelated master stays free without Pro try-on
    await openBatchJdFromLeftNav(user);
    let jdDialog = await screen.findByRole('dialog');
    await user.click(within(jdDialog).getAllByRole('button', { name: '创建定向版' })[0]);

    await waitFor(() => {
      expect(listResumeDocuments()).toHaveLength(2);
    });
    expect(sessionStorage.getItem('tailorcv_queue_derived_preview_template')).toBeNull();
    const alphaDocMeta = listResumeDocuments().find((d) => d.role === 'tailored')!;
    expect(alphaDocMeta).toBeDefined();

    // 2. Hit Free 2/2 quota on jd-beta -> click Create (records blocked item) -> click upgrade CTA -> redeem Pro -> resumes BatchJdQueue & auto-derives jd-beta!
    await user.click(within(jdDialog).getByRole('button', { name: '创建定向版' }));
    const upgradeBtns = within(jdDialog).getAllByRole('button', { name: /升级 Pro|解锁/ });
    await user.click(upgradeBtns[upgradeBtns.length - 1]);
    const pricingDialog = await screen.findByRole('dialog');
    await user.type(await expandPricingRedeemIfCollapsed(user, pricingDialog), 'RMP-PRO-2026-OPEN');
    await user.click(within(pricingDialog).getByRole('button', { name: /校验并激活授权/ }));
    await user.click(await within(pricingDialog).findByRole('button', { name: /继续/ }));

    // BatchJdQueueModal reopens and auto-derives jd-beta as doc #3!
    await waitFor(() => {
      expect(listResumeDocuments()).toHaveLength(3);
    });

    // 3. P0-04 Anti-overwrite: simulate queue link save failure by clearing tailoredDocId on jd-alpha while editing alphaDoc's summary
    const editedAlpha = loadResumeDocumentById(alphaDocMeta.id)!;
    editedAlpha.basics.summary = '用户手工精修过的独有定向总结，绝不可被重派生覆盖。';
    saveResumeDocumentById(alphaDocMeta.id, editedAlpha, {
      role: 'tailored',
      parentId: master.id,
      title: alphaDocMeta.title,
    });
    saveBatchJdQueue(
      queueItems.map((it) => (it.id === 'jd-alpha' ? { ...it, tailoredDocId: undefined } : it)),
    );

    // Close & reopen BatchJdQueueModal so it reloads the queue missing tailoredDocId for jd-alpha, then click Create again
    jdDialog = await screen.findByRole('dialog');
    await user.click(within(jdDialog).getByRole('button', { name: '关闭多 JD 批量队列弹窗' }));
    await openBatchJdFromLeftNav(user);
    jdDialog = await screen.findByRole('dialog');
    await user.click(within(jdDialog).getAllByRole('button', { name: '创建定向版' })[0]);

    await waitFor(() => {
      expect(within(jdDialog).getAllByRole('button', { name: '打开定向版' }).length).toBeGreaterThanOrEqual(1);
    });
    // Existing edited doc was reused (not overwritten and no duplicate 4th doc created!)
    expect(listResumeDocuments()).toHaveLength(3);
    expect(loadResumeDocumentById(alphaDocMeta.id)?.basics.summary).toBe(
      '用户手工精修过的独有定向总结，绝不可被重派生覆盖。',
    );
    view.unmount();

    // 4. P1-06 Quota-Import continuation: fresh Free 2/2 library -> ATS import hits quota -> cancel pricing restores quota modal -> upgrade imports parsed draft!
    localStorage.clear();
    sessionStorage.clear();
    const doc1 = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc1.id = 'q-imp-1';
    doc1.basics.fullName = '原稿一';
    const doc2 = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc2.id = 'q-imp-2';
    doc2.basics.fullName = '原稿二';
    ensureDefaultMasterIndex(doc1);
    saveResumeDocumentById(doc2.id, doc2, { role: 'tailored', parentId: doc1.id, title: '原稿二' });
    saveActiveResume(doc1);
    window.location.hash = '#/ats';

    render(<App />);
    await user.click(await screen.findByRole('button', { name: /一键加载示例简历 \+ JD/ }));
    await user.click((await screen.findAllByRole('button', { name: /一键带入工作台深度精修/ }))[0]);
    const quotaModal = await screen.findByRole('dialog', { name: '免费版文档库已达上限（2 份）' });
    await user.click(within(quotaModal).getByRole('button', { name: /升级 Pro/ }));

    // Closing pricing modal without redeeming restores the quota conflict modal (draft NOT lost!)
    let upgradeDialog = await screen.findByRole('dialog');
    await user.click(within(upgradeDialog).getByRole('button', { name: '关闭版本对比弹窗' }));
    const restoredQuotaModal = await screen.findByRole('dialog', {
      name: '免费版文档库已达上限（2 份）',
    });
    await user.click(within(restoredQuotaModal).getByRole('button', { name: /升级 Pro/ }));

    // Redeeming demo key & clicking continue automatically commits the parsed ATS resume as doc #3!
    upgradeDialog = await screen.findByRole('dialog');
    await user.type(await expandPricingRedeemIfCollapsed(user, upgradeDialog), 'RMP-PRO-2026-OPEN');
    await user.click(within(upgradeDialog).getByRole('button', { name: /校验并激活授权/ }));
    await user.click(await within(upgradeDialog).findByRole('button', { name: /继续/ }));

    await waitFor(() => {
      expect(listResumeDocuments()).toHaveLength(3);
    });
    expect(await screen.findByRole('heading', { name: '林知远' })).toBeInTheDocument();
  }, 35000);

  it('[P0-05] runs 0-second offline 3-bullet trial locally with ZERO fetch or BYOK calls even when valid BYOK key is configured', async () => {
    const user = userEvent.setup();
    saveByokConfig({
      ...DEFAULT_BYOK_CONFIG,
      apiKey: 'sk-valid-secret-key-must-not-be-called',
      model: 'deepseek-chat',
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const byokBatchSpy = vi.spyOn(resumeOptimizer, 'optimizeFullResumeBatchWithByok');

    render(<App />);
    const offlineTrialBtn = await screen.findByRole('button', { name: '0 秒离线试修 3 条' });
    await user.click(offlineTrialBtn);

    // Opens BatchReviewModal via pure local rule engine without calling fetch or BYOK optimizer
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(byokBatchSpy).not.toHaveBeenCalled();
  }, 15000);

  it('[P1-01] consumes post-upgrade ZIP auto-export atomically once and cancels in-flight ZIP download when modal closes', async () => {
    const user = userEvent.setup();
    const createObjectUrlSpy = vi.fn(() => 'blob:mock-once');
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: createObjectUrlSpy,
      revokeObjectURL: vi.fn(),
    });

    const firstZip = vi.spyOn(jobDeliveryPack, 'exportJobDeliveryPackZip').mockResolvedValueOnce({
      blob: new Blob(['first'], { type: 'application/zip' }),
      filename: 'first.zip',
    });

    render(<App />);
    await openDeliveryPackFromLeftNav(user);
    let dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /解锁 Pro 打包下载/ }));
    const pricingDialog = await screen.findByRole('dialog');
    await user.type(await expandPricingRedeemIfCollapsed(user, pricingDialog), 'RMP-PRO-2026-OPEN');
    await user.click(within(pricingDialog).getByRole('button', { name: /校验并激活授权/ }));
    await user.click(
      await within(pricingDialog).findByRole('button', { name: /继续打包下载岗位投递包/ }),
    );

    await waitFor(() => {
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    });
    expect(firstZip).toHaveBeenCalledTimes(1);

    // Close and reopen DeliveryPack -> MUST NOT auto-trigger another ZIP download
    dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '关闭岗位投递包弹窗' }));
    await openDeliveryPackFromLeftNav(user);
    dialog = await screen.findByRole('dialog');
    expect(firstZip).toHaveBeenCalledTimes(1);

    // Start an in-flight ZIP export, close modal before it resolves -> download MUST be silently cancelled
    let resolvePendingZip!: (v: { blob: Blob; filename: string }) => void;
    firstZip.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePendingZip = resolve;
        }),
    );
    await user.click(within(dialog).getByRole('button', { name: '打包下载岗位投递包 (.zip)' }));
    await waitFor(() => {
      expect(firstZip).toHaveBeenCalledTimes(2);
    });
    await user.click(within(dialog).getByRole('button', { name: '关闭岗位投递包弹窗' }));

    await act(async () => {
      resolvePendingZip({
        blob: new Blob(['stale'], { type: 'application/zip' }),
        filename: 'stale.zip',
      });
      await Promise.resolve();
    });
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
  }, 15000);

  it('[P1-03] clears pending ATS file handoff on mid-parse cancel under StrictMode and prevents unconfirmed ATS flagship clicks from polluting Studio', async () => {
    const user = userEvent.setup();
    let resolvePendingParse: ((v: documentParser.ParsedResumeImportPreview) => void) | null = null;
    vi.spyOn(documentParser, 'parseResumeFile').mockImplementation(
      () =>
        new Promise<documentParser.ParsedResumeImportPreview>((resolve) => {
          resolvePendingParse = resolve;
        }),
    );

    window.location.hash = '#/';
    const view = render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );

    const dropZone = await screen.findByTestId('landing-direct-drop-strip');
    const pdfFile = new File(['%PDF-1.4 demo'], 'cancel-mid-parse.pdf', {
      type: 'application/pdf',
    });
    fireEvent.drop(dropZone, { dataTransfer: { files: [pdfFile] } });

    await waitFor(() => {
      expect(window.location.hash).toBe('#/ats');
    });
    // Leave ATS back to Landing before parse completes
    await user.click((await screen.findAllByRole('button', { name: '返回首页' }))[0]);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/');
    });
    expect(peekPendingAtsFileHandoff()).toBeNull();
    void resolvePendingParse;
    view.unmount();

    // Unconfirmed flagship card click in StandaloneAtsPage must NOT pollute blank Studio entry
    window.location.hash = '#/ats';
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /一键加载示例简历 \+ JD/ }));
    const deedyPreviewCard = await screen.findByRole('button', { name: /现代 Deedy/, pressed: false });
    await user.click(deedyPreviewCard);
    expect(deedyPreviewCard).toHaveAttribute('aria-pressed', 'true');
    expect(sessionStorage.length).toBe(0);

    // Click "进入完整工作台" without confirming import -> Studio opens cleanly with NO Pro try-on capsule!
    await user.click(screen.getByRole('button', { name: '进入完整工作台' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/studio');
    });
    expect(screen.queryByTestId('pro-tryon-capsule')).not.toBeInTheDocument();
  }, 15000);

  it('[P1-04 & P1-05] binds card-specific Pro template without cross-template patch bleed, persists immediately on redemption preserving sectionOrder, and alerts on QuotaExceededError', async () => {
    const user = userEvent.setup();
    const customOrder = ['summary', 'skills', 'experience', 'projects', 'education'] as const;
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.id = 'p1-04-05-doc';
    doc.layout.templateId = 'ats-standard';
    doc.layout.sectionOrder = [...customOrder];
    ensureDefaultMasterIndex(doc);
    saveActiveResume(doc);

    const view = render(<App />);
    await user.click(screen.getByRole('radio', { name: /模板与精排/ }));

    // 1. Try on Template A (executive-ivory-pro) and change its sandboxed accent swatch to teal (#0F766E)
    await user.click(
      await screen.findByRole('button', { name: /试穿预览 Pro 模板「典藏象牙 · 董事会战略旗舰」/ }),
    );
    await user.click(screen.getByRole('tab', { name: '版式、色板与字体微调' }));
    await user.click(screen.getByRole('button', { name: '选择主题色：青衿绿' }));
    await user.click(screen.getByRole('tab', { name: /模板画廊/ }));

    // 2. Click "解锁 Pro" on Template B (deedy-modern-pro) card directly!
    const deedyName = getTemplateById('deedy-modern-pro').name;
    const deedyHeading = screen.getByRole('heading', { name: deedyName });
    const deedyCard = deedyHeading.closest('div.group') as HTMLElement;
    await user.click(within(deedyCard).getByRole('button', { name: '解锁 Pro' }));

    const pricingDialog = await screen.findByRole('dialog');
    expect(within(pricingDialog).getByTestId('pricing-contextual-banner')).toHaveTextContent(
      deedyName,
    );

    // Redeem demo key and CLOSE modal directly (without clicking Continue) -> Template B MUST already be persisted!
    await user.type(await expandPricingRedeemIfCollapsed(user, pricingDialog), 'RMP-PRO-2026-OPEN');
    await user.click(within(pricingDialog).getByRole('button', { name: /校验并激活授权/ }));
    await within(pricingDialog).findByTestId('pricing-activation-success');
    await user.click(within(pricingDialog).getByRole('button', { name: '关闭版本对比弹窗' }));

    const persisted = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc;
    expect(persisted.layout.templateId).toBe('deedy-modern-pro');
    // Template A's teal swatch did NOT bleed into Template B; Template B uses its own defaultAccent
    expect(persisted.layout.accentColor.toUpperCase()).toBe(
      getTemplateById('deedy-modern-pro').defaultAccent.toUpperCase(),
    );
    // User's customized sectionOrder is strictly preserved!
    expect(persisted.layout.sectionOrder).toEqual([...customOrder]);
    view.unmount();

    // 3. Storage-full failure on commitActiveDocNow blocks false "已落盘" and shows storage error alert
    localStorage.clear();
    ensureDefaultMasterIndex(doc);
    saveActiveResume(doc);
    render(<App />);

    await user.click(screen.getByRole('radio', { name: /模板与精排/ }));
    const heading2 = await screen.findByRole('heading', { name: /典藏象牙 · 董事会战略旗舰/ });
    await user.click(
      within(heading2.closest('div.group') as HTMLElement).getByRole('button', { name: '解锁 Pro' }),
    );
    const dlg2 = await screen.findByRole('dialog');

    const origSetItem = Storage.prototype.setItem;
    const quotaSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === ACTIVE_RESUME_KEY) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      return origSetItem.call(this, key, value);
    });

    try {
      await user.type(await expandPricingRedeemIfCollapsed(user, dlg2), 'RMP-PRO-2026-OPEN');
      await user.click(within(dlg2).getByRole('button', { name: /校验并激活授权/ }));
      expect(await within(dlg2).findByTestId('pricing-layout-save-failed')).toHaveTextContent(
        '存储空间不足，未能保存版式',
      );
      expect(within(dlg2).getByRole('button', { name: '返回工作台清理存储' })).toBeInTheDocument();
    } finally {
      quotaSpy.mockRestore();
    }
  }, 20000);

  it('[P1-07] immediately strips ?key= from URL on boot without opening pricing modal and prefills it after route navigation', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '/?key=JJ-PRO-L-BOOT-7777&ref=campaign#/');

    render(<App />);
    await waitFor(() => {
      expect(window.location.search).not.toContain('key=');
    });
    expect(window.location.search).toContain('ref=campaign');

    // Navigate to Studio and open pricing modal -> prefilled key is preserved in memory!
    const studioBtns = await screen.findAllByRole('button', {
      name: /进入工作台|免费开始制作简历|继续编辑/,
    });
    await user.click(studioBtns[0]);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/studio');
    });
    await user.click(screen.getByRole('button', { name: /免费基础版|升级 Pro/ }));
    const pricingDialog = await screen.findByRole('dialog');
    const keyInput = (await within(pricingDialog).findByLabelText('商业版授权码')) as HTMLInputElement;
    expect(keyInput.value).toBe('JJ-PRO-L-BOOT-7777');
  }, 15000);

  it('[P1-10] isolates DeliveryPack baseline strictly by docId and preserves other documents baselines on new import', async () => {
    const user = userEvent.setup();
    const docA = structuredClone(DEFAULT_RESUME_DOCUMENT);
    docA.id = 'baseline-doc-a';
    docA.title = '文档甲';
    docA.basics.fullName = '钱甲';
    docA.experience[0].company = '独有甲公司';

    const docB = structuredClone(DEFAULT_RESUME_DOCUMENT);
    docB.id = 'baseline-doc-b';
    docB.title = '文档乙';
    docB.basics.fullName = '孙乙';
    docB.experience[0].company = '独立乙公司';

    ensureDefaultMasterIndex(docA);
    saveResumeDocumentById(docB.id, docB, { role: 'tailored', title: docB.title });
    saveActiveResume(docB);
    saveSnapshotsSafe([
      {
        id: 'snap-base-a',
        label: '老简历基线 · 甲',
        savedAt: new Date().toISOString(),
        fingerprint: 'fp-a',
        overallScore: 60,
        isBaseline: true,
        document: docA,
      },
    ]);

    render(<App />);
    // Open DeliveryPack on unrelated docB -> must NOT inherit docA's baseline or leak 独有甲公司
    await openDeliveryPackFromLeftNav(user);
    const packDialog = await screen.findByRole('dialog');
    expect(packDialog.textContent).not.toContain('独有甲公司');
    await user.click(within(packDialog).getByRole('button', { name: '关闭岗位投递包弹窗' }));

    // Replace docB via studio import (creates baseline for docB) -> docA's baseline MUST still remain in storage!
    await user.click(screen.getByRole('button', { name: '导入' }));
    await user.click(await screen.findByRole('tab', { name: '粘贴文本' }));
    await user.click(screen.getByRole('button', { name: '填入示例' }));
    await user.click(screen.getByRole('button', { name: '解析并生成诊断报告' }));
    await user.click(await screen.findByRole('button', { name: '确认导入并体检' }));

    const quotaDlg = await screen.findByRole('dialog', { name: '免费版文档库已达上限（2 份）' });
    await user.click(within(quotaDlg).getByRole('button', { name: /替换当前活动稿/ }));

    await waitFor(() => {
      const snaps = loadSnapshotsSafe().snapshots;
      expect(snaps.some((s) => s.isBaseline && s.document.id === 'baseline-doc-a')).toBe(true);
      expect(snaps.some((s) => s.isBaseline && s.document.id === 'baseline-doc-b')).toBe(true);
    });
    expect(localStorage.getItem(SNAPSHOTS_KEY)).toContain('baseline-doc-a');
  }, 15000);

  it('[P1-11] distinguishes static mirror deployments from transient SERVER_UNREACHABLE network errors in EditionPricingModal', async () => {
    const user = userEvent.setup();

    // 1. Static mirror flag replaces buy/redeem CTAs with official site link and hides transfer drawer
    vi.stubEnv('VITE_STATIC_MIRROR', 'true');
    const first = render(
      <I18nProvider>
        <EditionPricingModal
          isOpen
          licenseState={{ tier: 'community', licenseKey: '', sandboxPreviewEnabled: false }}
          onUpdateLicense={vi.fn()}
          onClose={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(screen.getByTestId('pricing-static-mirror-notice')).toBeInTheDocument();
    expect(
      within(screen.getByTestId('pricing-static-mirror-cta')).getByRole('link', {
        name: /前往官方托管站激活 Pro/,
      }),
    ).toHaveAttribute('href', expect.stringContaining('https://cv-tailor.win'));
    expect(screen.queryByLabelText('商业版授权码')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /展开换机迁移/ })).not.toBeInTheDocument();
    first.unmount();

    // 2. Official host with transient SERVER_UNREACHABLE shows network error notice, NOT static mirror notice
    vi.unstubAllEnvs();
    vi.spyOn(licenseService, 'redeemSingleUseLicense').mockResolvedValue({
      ok: false,
      code: 'SERVER_UNREACHABLE',
      message: '授权服务器暂时不可达，请稍后重试',
    });

    render(
      <I18nProvider>
        <EditionPricingModal
          isOpen
          licenseState={{ tier: 'community', licenseKey: '', sandboxPreviewEnabled: false }}
          onUpdateLicense={vi.fn()}
          onClose={vi.fn()}
        />
      </I18nProvider>,
    );

    expect(screen.queryByTestId('pricing-static-mirror-notice')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /已有授权码？输入激活/ }));
    await user.type(screen.getByLabelText('商业版授权码'), 'JJ-PRO-M-TEST-1111');
    await user.type(screen.getByLabelText('绑定手机号 / 邮箱'), 'user@example.com');
    await user.click(screen.getByRole('button', { name: /校验并激活授权/ }));
    expect(await screen.findByTestId('pricing-network-error-notice')).toHaveTextContent(
      '核销服务暂时不可达，请稍后重试',
    );
    expect(screen.queryByTestId('pricing-static-mirror-notice')).not.toBeInTheDocument();

    // 3. Full en-US localization in EditionPricingModal (zero Chinese leakage & zero 16688)
    cleanup();
    localStorage.setItem('rmp_ui_lang_v1', 'en-US');
    render(
      <I18nProvider>
        <EditionPricingModal
          isOpen
          licenseState={{ tier: 'community', licenseKey: '', sandboxPreviewEnabled: false }}
          onUpdateLicense={vi.fn()}
          onClose={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(screen.getByText('Upgrade to CV-Tailor Pro')).toBeInTheDocument();
    expect(screen.getByText('Pro Monthly')).toBeInTheDocument();
    expect(screen.getByText('Pro Lifetime')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Already have a license key\? Activate/ }));
    expect(screen.getByLabelText('Pro License Key')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Verify and activate license/ })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('16688');
  });

  it('[P2-01 & P2-02] keeps free export accent consistent across decision preview, PDF and DOCX, and prevents X-Ray focus from snapping back after manual section switch', async () => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.id = 'p2-01-02-doc';
    doc.layout.templateId = 'ats-standard';
    doc.layout.accentColor = '#0F766E';
    ensureDefaultMasterIndex(doc);
    saveActiveResume(doc);

    expect(resolveFreeExportAccentColor(doc, getTemplateById('ats-standard'))).toBe('#0F766E');

    const docxSpy = vi
      .spyOn(importExport, 'exportToDocxBlob')
      .mockResolvedValue(new Blob(['docx'], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:docx-p2'),
      revokeObjectURL: vi.fn(),
    });

    render(<App />);

    // Enter Pro try-on -> open DOCX export -> ProExportDecisionSheet -> continue free DOCX -> accentColor MUST stay #0F766E!
    await user.click(screen.getByRole('radio', { name: /模板与精排/ }));
    await user.click(
      await screen.findByRole('button', { name: /试穿预览 Pro 模板「典藏象牙 · 董事会战略旗舰」/ }),
    );
    await user.click(screen.getByRole('button', { name: '导出其他格式' }));
    await user.click(await screen.findByText(/Word 文档/));
    const sheetDialog = await screen.findByRole('dialog');
    await user.click(within(sheetDialog).getByRole('button', { name: '继续免费无水印导出基础单栏版' }));

    await waitFor(() => {
      expect(docxSpy).toHaveBeenCalledTimes(1);
    });
    expect(docxSpy.mock.calls[0]?.[0]?.layout.accentColor).toBe('#0F766E');

    // P2-02: Switch to ATS X-Ray, click section locate button to jump to Editor -> manually switch Editor section -> MUST NOT snap back!
    await user.click(screen.getByRole('radio', { name: /ATS 解析透视/ }));
    const locateBtns = await screen.findAllByRole('button', { name: '定位编辑' });
    // The manual switch must win before the queued locate scroll, regardless of host load.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(locateBtns[0]);
    const editorNav = within(screen.getByRole('group', { name: '编辑分区导航' }));
    const eduBtn = editorNav.getByRole('button', { name: /^教育/ });
    fireEvent.click(eduBtn);
    await act(async () => { await vi.advanceTimersByTimeAsync(150); });
    expect(eduBtn).toHaveAttribute('aria-pressed', 'true');
  }, 20000);

  it('[F2 P0-01] enforces live storage multi-doc quota even when UI docIndex is stale and preserves pasted JD on quota block or write failure', async () => {
    const user = userEvent.setup();
    const master = structuredClone(DEFAULT_RESUME_DOCUMENT);
    master.id = 'f2-quota-master';
    master.title = '主母版';
    ensureDefaultMasterIndex(master);
    saveActiveResume(master);

    render(<App />);

    // Open Multi-role Jobs tab while docIndex in React state still has only 1 doc
    await user.click(screen.getByRole('radio', { name: /多岗与简历库/ }));
    const jobsPanel = await screen.findByTestId('left-panel-jobs');
    const quickForm = within(jobsPanel).getByTestId('inline-quick-derive-form');

    // Externally fill the 2nd free slot in localStorage without notifying React state (simulating stale docIndex)
    const externalDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    externalDoc.id = 'f2-external-slot-2';
    externalDoc.title = '外部标签页新建版本';
    saveResumeDocumentById(externalDoc.id, externalDoc, {
      role: 'tailored',
      parentId: master.id,
      title: externalDoc.title,
    });
    expect(listResumeDocuments()).toHaveLength(2);

    const roleInput = within(quickForm).getByPlaceholderText(/字节跳动/);
    const jdInput = within(quickForm).getByPlaceholderText(/粘贴目标岗位职责/);
    await user.type(roleInput, 'AI 平台前端架构师');
    await user.type(jdInput, '负责 TypeScript / React 19 / Web Worker 实时工作台建设');
    await user.click(within(quickForm).getByRole('button', { name: /一键派生岗位定向版并切换/ }));

    // Live quota check MUST block creation, open upgrade modal, and NEVER wipe pasted JD or role!
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(listResumeDocuments()).toHaveLength(2);
    // Close pricing modal to inspect preserved form inputs
    const closePricingBtn = screen.getByRole('button', { name: /关闭|Close/ });
    await user.click(closePricingBtn);
    expect(roleInput).toHaveValue('AI 平台前端架构师');
    expect(jdInput).toHaveValue('负责 TypeScript / React 19 / Web Worker 实时工作台建设');

    // Now test storage write failure when quota HAS room: remove 2nd doc, fail setItem on save -> JD MUST still be preserved!
    localStorage.removeItem('tailorcv_doc_item_v1:' + externalDoc.id);
    const rawIdx = JSON.parse(localStorage.getItem('tailorcv_doc_index_v1') || '{}');
    if (Array.isArray(rawIdx.data)) {
      rawIdx.data = rawIdx.data.filter((d: { id: string }) => d.id !== externalDoc.id);
      localStorage.setItem('tailorcv_doc_index_v1', JSON.stringify(rawIdx));
    }

    const origSetItem = Storage.prototype.setItem;
    const setItemSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key: string, value: string) {
        if (key.startsWith('tailorcv_doc_item_v1:resume-tailored')) {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        }
        origSetItem.call(this, key, value);
      });

    try {
      await user.click(within(quickForm).getByRole('button', { name: /一键派生岗位定向版并切换/ }));
      expect(roleInput).toHaveValue('AI 平台前端架构师');
      expect(jdInput).toHaveValue('负责 TypeScript / React 19 / Web Worker 实时工作台建设');
    } finally {
      setItemSpy.mockRestore();
    }
  }, 20000);

  it('[F2 P1-03] commits bullet rewrite + verifiedFacts atomically as a non-coalesced Undo step', async () => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.id = 'f2-atomic-undo-doc';
    doc.verifiedFacts = [];
    doc.experience[0].bullets = [
      {
        id: 'b-atomic-1',
        text: '负责核心审批流前端重构与页面维护工作。',
        methodologyTag: 'RAW',
      },
    ];
    ensureDefaultMasterIndex(doc);
    saveActiveResume(doc);

    render(<App />);

    // Switch to Experience section and open inline 4D quantification coach on the bullet
    await user.click(screen.getByRole('button', { name: /^经历/ }));
    const bulletTextarea = await screen.findByDisplayValue('负责核心审批流前端重构与页面维护工作。');

    // Type a quick edit first (enters the 700ms coalesce window)
    await user.type(bulletTextarea, '补充');
    const textBeforeAdopt = (bulletTextarea as HTMLTextAreaElement).value;
    expect(textBeforeAdopt).toContain('补充');

    // Immediately open "挖掘数字" -> fill before/after -> adopt quant option within the same coalesce window
    await user.click(screen.getByRole('button', { name: '挖掘数字' }));
    const beforeField = await screen.findByLabelText('改造前');
    const afterField = screen.getByLabelText('改造后');
    await user.clear(beforeField);
    await user.type(beforeField, '60');
    await user.clear(afterField);
    await user.type(afterField, '15');

    const adoptQuantBtn = await screen.findByRole('button', { name: '融合采纳' });
    await user.click(adoptQuantBtn);

    // Bullet text updated AND verifiedFact appended
    await waitFor(() => {
      expect((bulletTextarea as HTMLTextAreaElement).value).not.toBe(textBeforeAdopt);
    });
    const adoptedValue = (bulletTextarea as HTMLTextAreaElement).value;
    expect(adoptedValue).toMatch(/60|15|75%/);

    // ONE single Undo must revert BOTH the adopted bullet text AND verifiedFacts back to textBeforeAdopt (never coalescing away the pre-adopt typed edit!)
    await user.click(screen.getByRole('button', { name: /撤销/ }));
    await waitFor(() => {
      expect((bulletTextarea as HTMLTextAreaElement).value).toBe(textBeforeAdopt);
    });
    // Wait briefly / flush to confirm verifiedFacts was also reverted atomically
    await waitFor(() => {
      const persisted = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc;
      expect(persisted.id).toBe(doc.id);
      expect(persisted.verifiedFacts ?? []).toHaveLength(0);
    });
  }, 20000);

  it('[Final P1] sandboxes Pro try-on sectionOrder without polluting saved free doc, restores on exit, and commits try-on or recommended sectionOrder on unlock', async () => {
    const user = userEvent.setup();
    const atsDefaultOrder = [...getTemplateById('ats-standard').recommendedSectionOrder];
    const campusRecommendedOrder = [...getTemplateById('campus-honors-pro').recommendedSectionOrder];
    const financeRecommendedOrder = [
      ...getTemplateById('finance-consulting-pro').recommendedSectionOrder,
    ];
    expect(atsDefaultOrder[0]).toBe('summary');
    expect(campusRecommendedOrder[0]).toBe('education');
    expect(financeRecommendedOrder[0]).toBe('education');

    const getRenderedSectionKeys = () =>
      Array.from(document.querySelectorAll('#resume-a4-sheet [data-resume-section]')).map((el) =>
        el.getAttribute('data-resume-section'),
      );

    // Part 1: Try-on sectionOrder reorder is sandboxed, drives canvas immediately, never pollutes saved free doc, and restores on exit
    const doc1 = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc1.id = 'final-p1-tryon-sandbox-doc';
    doc1.layout.templateId = 'ats-standard';
    doc1.layout.sectionOrder = [...atsDefaultOrder];
    ensureDefaultMasterIndex(doc1);
    saveActiveResume(doc1);

    const view1 = render(<App />);
    expect(getRenderedSectionKeys()[0]).toBe('summary');

    await user.click(screen.getByRole('radio', { name: /模板与精排/ }));
    await user.click(
      await screen.findByRole('button', { name: /试穿预览 Pro 模板「名校管培 · 翠绿顶栏版」/ }),
    );
    expect(await screen.findByTestId('pro-tryon-capsule')).toBeInTheDocument();
    expect(getRenderedSectionKeys()[0]).toBe('education');

    // Reorder sections during try-on: move 工作经历 above 教育背景
    await user.click(screen.getByRole('tab', { name: '版式、色板与字体微调' }));
    await user.click(screen.getByRole('button', { name: /分区顺序/ }));
    expect(screen.getByText('1. 教育背景')).toBeInTheDocument();
    expect(screen.getByText('2. 工作经历')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '上移工作经历' }));
    expect(screen.getByText('1. 工作经历')).toBeInTheDocument();
    expect(screen.getByText('2. 教育背景')).toBeInTheDocument();
    expect(getRenderedSectionKeys().slice(0, 2)).toEqual(['experience', 'education']);

    // Flush autosave & verify saved free document was NEVER polluted by try-on sectionOrder
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.layout.sectionOrder).toEqual(
      atsDefaultOrder,
    );

    // Exit try-on -> canvas and section sorter restore cleanly to free doc's default order
    await user.click(screen.getByRole('button', { name: '退出试穿' }));
    expect(screen.queryByTestId('pro-tryon-capsule')).not.toBeInTheDocument();
    expect(getRenderedSectionKeys()[0]).toBe('summary');
    expect(screen.getByText('1. 个人优势')).toBeInTheDocument();

    // Part 2: Re-enter try-on, reorder sectionOrder, unlock Pro -> commits the try-on reordered sectionOrder!
    await user.click(screen.getByRole('tab', { name: /模板画廊/ }));
    await user.click(
      await screen.findByRole('button', { name: /试穿预览 Pro 模板「名校管培 · 翠绿顶栏版」/ }),
    );
    await user.click(screen.getByRole('tab', { name: '版式、色板与字体微调' }));
    const orderToggle = screen.getByRole('button', { name: /分区顺序/ });
    if (orderToggle.getAttribute('aria-expanded') !== 'true') {
      await user.click(orderToggle);
    }
    await user.click(screen.getByRole('button', { name: '上移工作经历' }));

    await user.click(
      within(screen.getByTestId('pro-tryon-capsule')).getByRole('button', {
        name: /保留此版式/,
      }),
    );
    const pricingDialog1 = await screen.findByRole('dialog');
    await user.type(await expandPricingRedeemIfCollapsed(user, pricingDialog1), 'RMP-PRO-2026-OPEN');
    await user.click(within(pricingDialog1).getByRole('button', { name: /校验并激活授权/ }));
    await within(pricingDialog1).findByTestId('pricing-activation-success');
    await user.click(within(pricingDialog1).getByRole('button', { name: '关闭版本对比弹窗' }));

    const committedReordered = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc;
    expect(committedReordered.layout.templateId).toBe('campus-honors-pro');
    expect(committedReordered.layout.sectionOrder).toEqual([
      'experience',
      'education',
      'projects',
      'certifications',
      'skills',
      'summary',
    ]);
    view1.unmount();

    // Part 3: Default free doc tries on education-first template WITHOUT manual reorder & unlocks -> commits template recommendedSectionOrder!
    localStorage.clear();
    sessionStorage.clear();
    const doc2 = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc2.id = 'final-p1-tryon-recommended-doc';
    doc2.layout.templateId = 'ats-standard';
    doc2.layout.sectionOrder = [...atsDefaultOrder];
    ensureDefaultMasterIndex(doc2);
    saveActiveResume(doc2);

    render(<App />);
    await user.click(screen.getByRole('radio', { name: /模板与精排/ }));
    await user.click(
      await screen.findByRole('button', { name: /试穿预览 Pro 模板「投行咨询 · MBB 权威版」/ }),
    );
    expect(getRenderedSectionKeys()[0]).toBe('education');

    await user.click(
      within(screen.getByTestId('pro-tryon-capsule')).getByRole('button', {
        name: /保留此版式/,
      }),
    );
    const pricingDialog2 = await screen.findByRole('dialog');
    await user.type(await expandPricingRedeemIfCollapsed(user, pricingDialog2), 'RMP-PRO-2026-OPEN');
    await user.click(within(pricingDialog2).getByRole('button', { name: /校验并激活授权/ }));
    await within(pricingDialog2).findByTestId('pricing-activation-success');
    await user.click(within(pricingDialog2).getByRole('button', { name: '关闭版本对比弹窗' }));

    const committedRecommended = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc;
    expect(committedRecommended.layout.templateId).toBe('finance-consulting-pro');
    expect(committedRecommended.layout.sectionOrder).toEqual(financeRecommendedOrder);
  }, 25000);
});
