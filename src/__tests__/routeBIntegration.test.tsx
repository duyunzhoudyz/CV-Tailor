import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { EditionPricingModal } from '../components/EditionPricingModal';
import { JobDeliveryPackModal } from '../components/aha/JobDeliveryPackModal';
import { ProExportDecisionSheet } from '../components/aha/ProExportDecisionSheet';
import { I18nProvider } from '../core/i18n';
import * as importExport from '../core/importExport';
import * as jobDeliveryPack from '../core/jobDeliveryPack';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import { loadActiveResume } from '../core/storageRepository';
import { auditResumeDocument } from '../methodology/resumeAuditEngine';
import * as printChannel from '../templates/renderer/printChannel';
import { getTemplateById } from '../templates/templateCatalog';

describe('Route B Wave 2 — Paywall, Flagship Comparison, Job Delivery Pack & Studio Assembly', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    window.location.hash = '#/studio';
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    window.location.hash = '';
    window.history.replaceState(null, '', '/');
  });

  it('intercepts free PDF export during Pro try-on with 50/50 ProExportDecisionSheet and preserves try-on after free export + shows Peak-End interview hook', async () => {
    const user = userEvent.setup();
    const printSpy = vi
      .spyOn(printChannel, 'printResumeInIsolatedIframe')
      .mockResolvedValue({ usedIframe: true, fontTimedOut: false });

    // Pre-seed ATS handoff preview template to verify sessionStorage relay into Studio try-on
    sessionStorage.setItem('tailorcv_ats_handoff_preview_template', 'executive-ivory-pro');
    render(<App />);

    // Session handoff consumed & cleaned, Studio opens in Pro try-on capsule & defaults editor to experience (not basics/ID photo)
    expect(await screen.findByTestId('pro-tryon-capsule')).toBeInTheDocument();
    expect(sessionStorage.getItem('tailorcv_ats_handoff_preview_template')).toBeNull();
    expect(screen.getByText(/共 \d+ 段经历/)).toBeInTheDocument();

    // Toggle 50/50 canvas split compare curtain
    await user.click(screen.getByRole('button', { name: '对比免费版' }));
    expect(await screen.findByTestId('canvas-tryon-compare-overlay')).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: '拖动对比免费版与 Pro 旗舰版' })).toBeInTheDocument();

    // Turn privacy mask ON to verify buildSafeExportBasename redacts PDF documentTitle
    await user.click(screen.getByRole('button', { name: '脱敏' }));

    // Trigger PDF export -> opens ProExportDecisionSheet instead of silently downgrading
    await user.click(screen.getByRole('button', { name: '导出 PDF' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/保留当前「典藏象牙 · 董事会战略旗舰」旗舰版式导出？/)).toBeInTheDocument();
    expect(within(dialog).getByTestId('pro-export-card-flagship')).toBeInTheDocument();
    expect(within(dialog).getByTestId('pro-export-card-free')).toBeInTheDocument();
    expect(within(dialog).getByText('永久免费 · 100% 无水印')).toBeInTheDocument();

    // Choose free watermark-free single-column export
    await user.click(within(dialog).getByRole('button', { name: '继续免费无水印导出基础单栏版' }));

    await waitFor(() => {
      expect(printSpy).toHaveBeenCalledTimes(1);
    });
    // Redacted PDF title uses TailorCV-Anonymous-Resume (zero candidate real name leak!)
    expect(printSpy.mock.calls[0]?.[0]?.documentTitle).toContain('TailorCV-Anonymous-Resume');
    expect(printSpy.mock.calls[0]?.[0]?.documentTitle).not.toContain('林知远');

    // Pro try-on view MUST still be preserved after free export finishes!
    expect(screen.getByTestId('pro-tryon-capsule')).toBeInTheDocument();
    expect(document.getElementById('resume-a4-sheet')?.getAttribute('data-template-id')).toBe(
      'executive-ivory-pro'
    );

    // Peak-End card appears after export and jumps straight to free interview outline tab in JobDeliveryPackModal
    const peakEndCard = await screen.findByTestId('peak-end-interview-card');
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

    sessionStorage.setItem('tailorcv_ats_handoff_preview_template', 'kinetic-tech-pro');
    render(<App />);
    expect(await screen.findByTestId('pro-tryon-capsule')).toBeInTheDocument();

    // Click Export PDF -> ProExportDecisionSheet -> Unlock Pro & export flagship
    await user.click(screen.getByRole('button', { name: '导出 PDF' }));
    const decisionDialog = await screen.findByRole('dialog');
    await user.click(
      within(decisionDialog).getByRole('button', {
        name: /解锁 Pro 并立即导出此旗舰版/,
      })
    );

    // Contextual EditionPricingModal opens (no stacked modals!) with template hook and ¥8 / ¥28 pricing
    const pricingDialog = await screen.findByRole('dialog');
    expect(within(pricingDialog).getByTestId('pricing-contextual-banner')).toHaveTextContent(
      '深空微光 · 前沿 AI 旗舰'
    );
    expect(within(pricingDialog).getByText('¥8')).toBeInTheDocument();
    expect(within(pricingDialog).getByText('¥28')).toBeInTheDocument();
    // Zero "3.5个月回本" & zero Fork self-sabotage box
    expect(pricingDialog.textContent).not.toContain('3.5 个月');
    expect(pricingDialog.textContent).not.toContain('欢迎开发者自行 Fork');

    // Activate demo key and click auto-resume CTA
    const keyInput = within(pricingDialog).getByLabelText('商业版授权码');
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

    // Open JobDeliveryPackModal from Studio top bar
    await user.click(screen.getByRole('button', { name: '岗位投递包' }));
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
        name: /解锁 Pro 打包下载投递包/,
      })
    );

    // Contextual EditionPricingModal opens for delivery-pack
    const pricingDialog = await screen.findByRole('dialog');
    expect(within(pricingDialog).getByTestId('pricing-contextual-banner')).toHaveTextContent(
      '把本岗定向简历 + 零编造求职信 + 面试追问一键打包带走'
    );

    // Redeem demo key & click auto-resume to bundle ZIP
    const keyInput = within(pricingDialog).getByLabelText('商业版授权码');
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

    expect(screen.getByText(/32\/68 硅谷双栏/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '继续免费无水印导出基础单栏版' }));
    expect(onContinueFree).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: /解锁 Pro 并立即导出此旗舰版/ }));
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

    expect(screen.getByText('TailorCV-Anonymous-Resume.docx')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '同步打印矢量 PDF' }));
    expect(onPrint).toHaveBeenCalledTimes(1);
    expect(docxSpy).not.toHaveBeenCalled();
  });
});
