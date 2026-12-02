import { generateKeyPairSync, sign } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useDeferredValue } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { Toaster, toast } from '../components/base/toast/toast';
import { UI_MESSAGES, translateUi, type UiMessageKey } from '../core/i18n';
import { exportToDocxBlob } from '../core/importExport';
import { getOrCreateDeviceId } from '../core/licenseService';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import {
  ACTIVE_RESUME_KEY,
  ensureDefaultMasterIndex,
  listResumeDocuments,
  loadActiveResume,
  loadResumeDocumentById,
  saveActiveResume,
  saveResumeDocumentById,
} from '../core/storageRepository';
import * as auditEngine from '../methodology/resumeAuditEngine';
import * as pageCanvas from '../templates/renderer/A4PageCanvas';
import * as onePageFitter from '../templates/renderer/onePageFitter';
import * as printChannel from '../templates/renderer/printChannel';
import { ResumeSheetRenderer } from '../templates/ResumeSheetRenderer';
import { getTemplateById } from '../templates/templateCatalog';

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  return { ...react, useDeferredValue: vi.fn(react.useDeferredValue) };
});

const loadZip = vi.hoisted(() => vi.fn());
vi.mock('jszip', async (importOriginal) => {
  loadZip();
  return importOriginal();
});

function readBlob(blob: Blob) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

const licenseStorageKey = 'rmp_license_state_v1';

function monthlyLicenseSigner() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  vi.stubEnv('VITE_LICENSE_ED25519_PUBLIC_KEY', publicKey.export({ type: 'spki', format: 'pem' }).toString());
  const licenseKey = 'JJ-PRO-M-SKIP-0001';
  return (now: number) => {
    const expiresAt = new Date(now + 10 * 60_000).toISOString();
    const claims = Buffer.from(JSON.stringify({
      code: licenseKey, deviceId: getOrCreateDeviceId(), alg: 'Ed25519', deviceBound: true,
      iat: now / 1000 - 60, exp: now / 1000 + 3600, expiresAt,
    })).toString('base64url');
    const signature = sign(null, Buffer.from(claims), privateKey).toString('base64url');
    return {
      tier: 'pro', plan: 'monthly', licenseKey, deviceToken: claims + '.' + signature, expiresAt, sandboxPreviewEnabled: false,
    } as const;
  };
}

function resumeFixture(id: string, fullName: string) {
  const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
  return { ...doc, id, title: fullName, basics: { ...doc.basics, fullName } };
}

async function clickInAct(element: HTMLElement) {
  await act(async () => { fireEvent.click(element); });
}

async function deleteFromLibrary(title: string) {
  await clickInAct(screen.getByRole('radio', { name: /多岗与简历库/ }));
  await clickInAct(await screen.findByRole('button', { name: '管理全部简历与跨版本 Diff' }));
  await clickInAct(await screen.findByRole('button', { name: `删除简历 ${title}` }));
  await clickInAct(await screen.findByRole('button', { name: '确认删除' }));
  await clickInAct(screen.getByRole('button', { name: '关闭文档库抽屉' }));
}

async function editActiveName(before: string, after: string) {
  await clickInAct(screen.getByRole('radio', { name: '内容与改写' }));
  await clickInAct(screen.getByRole('button', { name: '基础' }));
  await act(async () => { fireEvent.change(screen.getByDisplayValue(before), { target: { value: after } }); });
}

function mockOverflowingSheet() {
  const measure = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.id === 'resume-a4-sheet') return new DOMRect(0, 0, 794, 1300);
    if (this.classList.contains('a4-mm-ruler')) return new DOMRect(0, 0, 794, 1122);
    return measure.call(this);
  });
}

const canvas = () => document.getElementById('resume-a4-sheet');

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/#/studio');
});

afterEach(() => {
  cleanup();
  toast.dismiss();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(useDeferredValue).mockReset();
  vi.unstubAllEnvs();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('Wave 3 performance and Studio integration', () => {
  it('loads JSZip when the DOCX export is requested and produces readable OOXML', async () => {
    expect(loadZip).not.toHaveBeenCalled();

    const blob = await exportToDocxBlob(DEFAULT_RESUME_DOCUMENT);
    expect(loadZip).toHaveBeenCalledTimes(1);
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    const { default: JSZip } = await import('jszip');
    const zip = await JSZip.loadAsync(await readBlob(blob));
    expect(await zip.file('word/document.xml')?.async('text')).toContain(DEFAULT_RESUME_DOCUMENT.basics.fullName);
    expect(zip.file('[Content_Types].xml')).not.toBeNull();
  });

  it('memoizes the A4 renderer with its named display name', () => {
    expect(Reflect.get(ResumeSheetRenderer, '$$typeof')).toBe(Symbol.for('react.memo'));
    expect(ResumeSheetRenderer.displayName).toBe('ResumeSheetRenderer');
  });

  it('updates the clinic audit dimensions and current template name when the UI switches to English', async () => {
    const user = userEvent.setup();
    const audit = vi.spyOn(auditEngine, 'auditResumeDocument');
    const template = getTemplateById(DEFAULT_RESUME_DOCUMENT.layout.templateId);
    render(<App />);
    const toolbar = within(screen.getByTestId('preview-stage-toolbar'));
    expect(toolbar.getByText(template.name)).toBeInTheDocument();

    await user.click(screen.getByTestId('topbar-ui-locale-toggle'));
    expect(screen.getByTestId('topbar-ui-locale-toggle')).toHaveTextContent('UI: EN');
    expect(toolbar.getByText(template.englishCode)).toBeInTheDocument();
    expect(audit).toHaveBeenLastCalledWith(expect.objectContaining({ locale: 'zh-CN' }), { uiLocale: 'en-US' });
    const report = audit.mock.results.at(-1)?.value as auditEngine.ResumeAuditReport;
    expect(report.dimensions.map(({ label }) => label)).toContain('ATS Readability & Structure');
    expect(report.dimensions.every(({ label }) => !/\p{Script=Han}/u.test(label))).toBe(true);

    await clickInAct(screen.getByRole('radio', { name: /Audit & clinic/ }));
    expect(await screen.findByText('ATS Structure')).toBeInTheDocument();
  });

  it('prints in color by default and sends the switched ink mode and newest text to the print channel', async () => {
    const user = userEvent.setup();
    const prints: Array<{ inkSafePrint: boolean | undefined; sheetInkMode: string | undefined; text: string | null }> = [];
    vi.spyOn(printChannel, 'printResumeInIsolatedIframe').mockImplementation(async (options) => {
      prints.push({
        inkSafePrint: options?.inkSafePrint,
        sheetInkMode: options?.sheetElement?.dataset.printInkSafe,
        text: options?.sheetElement?.textContent ?? null,
      });
      return { usedIframe: true, fontTimedOut: false };
    });
    const view = render(<App />);
    await user.click(screen.getByRole('button', { name: '导出 PDF' }));
    expect(prints[0]).toMatchObject({ inkSafePrint: false });

    await user.click(screen.getByRole('button', { name: '导出其他格式' }));
    const inkMode = screen.getByRole('switch', { name: '办公黑白激光省墨打印' });
    expect(inkMode).not.toBeChecked();
    await user.click(inkMode);
    expect(inkMode).toBeChecked();
    expect(canvas()).toHaveAttribute('data-print-ink-safe', 'true');
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: '基础' }));
    fireEvent.change(screen.getByDisplayValue(DEFAULT_RESUME_DOCUMENT.basics.fullName), { target: { value: '最新打印稿' } });
    fireEvent.click(screen.getByRole('button', { name: '导出 PDF' }));
    expect(prints[1]).toMatchObject({ inkSafePrint: true, sheetInkMode: 'true', text: expect.stringContaining('最新打印稿') });

    view.unmount();
    render(<App />);
    expect(canvas()).toHaveAttribute('data-print-ink-safe', 'true');
  });

  it('places Pro try-on controls over the bottom of the preview and leaves the toolbar on one row', async () => {
    const user = userEvent.setup();
    render(<App />);
    await clickInAct(screen.getByRole('radio', { name: /模板与精排/ }));
    await user.click(await screen.findByRole('button', { name: /试穿预览 Pro 模板「典藏象牙/ }));

    const dock = screen.getByRole('group', { name: 'Pro 试穿中' });
    const toolbar = screen.getByTestId('preview-stage-toolbar');
    expect(dock.parentElement).toHaveClass('absolute', 'bottom-3');
    expect(dock).toHaveClass('backdrop-blur-md');
    expect(dock).toHaveTextContent(/试穿中：典藏象牙/);
    expect(dock).toHaveTextContent('保留并升级 Pro');
    expect(toolbar).not.toHaveClass('flex-wrap');
    expect(toolbar).not.toContainElement(dock);
    expect(toolbar).not.toHaveTextContent(/试穿|旗舰试穿/);

    await user.click(within(dock).getByRole('button', { name: '对比免费版' }));
    expect(screen.getByTestId('canvas-tryon-compare-overlay')).toBeInTheDocument();
    await user.click(within(dock).getByRole('button', { name: '退出试穿' }));
    expect(dock).not.toBeInTheDocument();
  });

  it.each(['editor', 'interview'] as const)('focuses the clinic widow-line panel for overflow from %s', async (view) => {
    const user = userEvent.setup();
    mockOverflowingSheet();
    const fit = vi.spyOn(onePageFitter, 'fitSheetToOnePageDom').mockImplementation((sheet) => {
      expect(sheet).toHaveTextContent('刚修改的一页压缩稿');
      return { compactLevel: 100, fitted: false, reachedReadabilityFloor: true, remainingOverflowPx: 70, iterations: 7 };
    });
    render(<><App /><Toaster duration={Infinity} /></>);
    await user.click(screen.getByRole('button', { name: '基础' }));
    fireEvent.change(screen.getByDisplayValue(DEFAULT_RESUME_DOCUMENT.basics.fullName), { target: { value: '刚修改的一页压缩稿' } });
    if (view === 'interview') {
      await clickInAct(screen.getByRole('radio', { name: /方法论体检/ }));
      await user.click(await screen.findByRole('button', { name: '面试弹药库' }));
      expect(screen.queryByRole('button', { name: /文风精炼 · 同质动词与孤行省行/ })).not.toBeInTheDocument();
    }
    const toolbar = within(screen.getByTestId('preview-stage-toolbar'));
    await user.click(await toolbar.findByRole('button', { name: '一键压至一页' }));
    expect(fit).toHaveBeenCalledTimes(1);
    await user.click(await screen.findByRole('button', { name: '前往文风精炼 · 孤行省行' }));
    const disclosure = await screen.findByRole('button', { name: /文风精炼 · 同质动词与孤行省行/ });
    await waitFor(() => expect(disclosure).toHaveAttribute('aria-expanded', 'true'));
    expect(disclosure).toHaveFocus();
  });

  it('measures the live text in the fit frame while the deferred preview still has the old text', async () => {
    mockOverflowingSheet();
    vi.mocked(useDeferredValue).mockImplementation((value) =>
      typeof value === 'object' && value !== null && 'basics' in value
        ? { ...value, basics: DEFAULT_RESUME_DOCUMENT.basics }
        : value
    );
    vi.spyOn(onePageFitter, 'fitSheetToOnePageDom').mockReturnValue({
      compactLevel: 0, fitted: true, reachedReadabilityFloor: false, remainingOverflowPx: 0, iterations: 1,
    });
    const updatedName = '复测前的最新文字';
    const measureSheet = pageCanvas.measureSheetPageGeometry;
    const measuredText: string[] = [];
    render(<App />);
    await clickInAct(screen.getByRole('button', { name: '基础' }));
    const toolbar = within(screen.getByTestId('preview-stage-toolbar'));
    const fitButton = await toolbar.findByRole('button', { name: '一键压至一页' });
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    await clickInAct(fitButton);
    await act(async () => {
      fireEvent.change(screen.getByDisplayValue(DEFAULT_RESUME_DOCUMENT.basics.fullName), { target: { value: updatedName } });
    });
    vi.spyOn(pageCanvas, 'measureSheetPageGeometry').mockImplementation((sheet, options) => {
      measuredText.push(sheet.textContent ?? '');
      return measureSheet(sheet, options);
    });

    act(() => vi.advanceTimersToNextFrame());

    expect(measuredText).toEqual([expect.stringContaining(updatedName)]);
  });

  it('saves a non-default free template chosen on the landing page after Studio boots', async () => {
    window.history.replaceState(null, '', '/#/');
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const user = userEvent.setup();
    const notice = vi.spyOn(toast, 'info');
    const template = getTemplateById('campus-scholar');
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /展开查阅全部 21 套版式/ }));
    await user.click(screen.getByRole('button', { name: new RegExp(template.name) }));
    await screen.findByTestId('preview-stage-toolbar');

    await waitFor(() => expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toEqual(expect.stringContaining(template.id)));
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.layout.templateId).toBe(template.id);
    expect(loadResumeDocumentById(DEFAULT_RESUME_DOCUMENT.id)?.layout.templateId).toBe(template.id);
    expect(notice).not.toHaveBeenCalledWith(expect.stringContaining('检测到另一标签页'), expect.anything());
  });

  it('saves the active tailored version after its parent master is deleted in the same tab', async () => {
    const master = resumeFixture('deleted-master', '待删母版');
    const tailored = resumeFixture('remaining-tailored', '剩余定向版');
    ensureDefaultMasterIndex(master);
    expect(saveResumeDocumentById(tailored.id, tailored, { role: 'tailored', parentId: master.id }).ok).toBe(true);
    expect(saveActiveResume(tailored).ok).toBe(true);
    const notice = vi.spyOn(toast, 'info');
    render(<App />);

    await deleteFromLibrary(master.title);
    expect(listResumeDocuments().map(({ id }) => id)).toEqual([tailored.id]);
    await editActiveName(tailored.basics.fullName, '删除母版后的定向版');

    await waitFor(() => expect(loadResumeDocumentById(tailored.id)?.basics.fullName).toBe('删除母版后的定向版'));
    expect(loadActiveResume(tailored, { heal: false }).doc.basics.fullName).toBe('删除母版后的定向版');
    expect(notice).not.toHaveBeenCalledWith(expect.stringContaining('检测到另一标签页'), expect.anything());
  });

  it('saves a recovery draft archived by import after cancelling the quota dialog', async () => {
    const master = resumeFixture('quota-master', '文档库母版');
    const tailored = resumeFixture('quota-tailored', '释放槽位');
    const draft = resumeFixture('quota-recovery-draft', '未入库活动草稿');
    ensureDefaultMasterIndex(master);
    expect(saveResumeDocumentById(tailored.id, tailored, { role: 'tailored', parentId: master.id }).ok).toBe(true);
    expect(saveActiveResume(draft).ok).toBe(true);
    const notice = vi.spyOn(toast, 'info');
    render(<App />);

    await deleteFromLibrary(tailored.title);
    expect(loadResumeDocumentById(draft.id)).toBeNull();
    const json = JSON.stringify(resumeFixture('quota-import', '待导入简历'));
    const file = new File([json], 'resume.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => json });
    await clickInAct(screen.getByRole('button', { name: '导入' }));
    const fileInput = await screen.findByLabelText('选择要上传的简历文件');
    await act(async () => { fireEvent.change(fileInput, { target: { files: [file] } }); });
    await clickInAct(await screen.findByRole('button', { name: '确认导入并体检' }));
    const quota = within(await screen.findByRole('dialog', { name: '免费版文档库已达上限（2 份）' }));
    expect(loadResumeDocumentById(draft.id)?.basics.fullName).toBe(draft.basics.fullName);
    await clickInAct(quota.getByRole('button', { name: '继续现有简历' }));
    await editActiveName(draft.basics.fullName, '取消导入后编辑草稿');

    await waitFor(() => expect(loadResumeDocumentById(draft.id)?.basics.fullName).toBe('取消导入后编辑草稿'));
    expect(loadActiveResume(draft, { heal: false }).doc.basics.fullName).toBe('取消导入后编辑草稿');
    expect(notice).not.toHaveBeenCalledWith(expect.stringContaining('检测到另一标签页'), expect.anything());
  });

  it('keeps the draft editable and declines to overwrite a newer revision from a different tab', async () => {
    const user = userEvent.setup();
    const initial = structuredClone(DEFAULT_RESUME_DOCUMENT);
    ensureDefaultMasterIndex(initial);
    expect(saveActiveResume(initial).ok).toBe(true);
    const notice = vi.spyOn(toast, 'info');
    render(<App />);
    await user.click(screen.getByRole('button', { name: '基础' }));
    fireEvent.change(screen.getByDisplayValue(initial.basics.fullName), { target: { value: '本标签未保存草稿' } });

    const oldValue = localStorage.getItem(ACTIVE_RESUME_KEY);
    const external = { ...initial, basics: { ...initial.basics, fullName: '另一标签较新稿' } };
    expect(saveActiveResume(external).ok).toBe(true);
    const newValue = localStorage.getItem(ACTIVE_RESUME_KEY);
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: ACTIVE_RESUME_KEY, oldValue, newValue, storageArea: localStorage })));
    act(() => window.dispatchEvent(new Event('pagehide')));

    expect(screen.getByDisplayValue('本标签未保存草稿')).toBeInTheDocument();
    expect(loadActiveResume(initial, { heal: false }).doc.basics.fullName).toBe('另一标签较新稿');
    expect(loadResumeDocumentById(initial.id)?.basics.fullName).toBe('另一标签较新稿');
    expect(notice).toHaveBeenCalledWith(expect.stringContaining('检测到另一标签页'), expect.anything());
  });

  it('preserves a signed ticket during a wall-clock jump and recovers after the clock is corrected', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-02-03T04:05:06Z'));
    const now = Date.now();
    const license = monthlyLicenseSigner()(now);
    localStorage.setItem(licenseStorageKey, JSON.stringify(license));
    const licenseFetcher = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    const notice = vi.spyOn(toast, 'info');
    await act(async () => { render(<App />); });
    expect(licenseFetcher).not.toHaveBeenCalled();

    vi.setSystemTime(Date.parse(license.expiresAt) + 120_000);
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(JSON.parse(localStorage.getItem(licenseStorageKey)!)).toMatchObject({ tier: 'community', deviceToken: license.deviceToken });
    expect(notice).toHaveBeenCalledWith(expect.stringContaining('请核对系统时间'));
    expect(licenseFetcher).toHaveBeenCalledTimes(1);

    vi.setSystemTime(now + 1000);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(licenseFetcher).toHaveBeenCalledTimes(2);
    expect(JSON.parse(localStorage.getItem(licenseStorageKey)!)).toMatchObject({ tier: 'pro', deviceToken: license.deviceToken });
  });

  it.each(['wall clock only', 'server-confirmed expiry', 'invalid signature'] as const)(
    'downgrades to Community at cold startup for %s and retains only a recoverable ticket',
    async (cause) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2030-02-03T04:05:06Z'));
      const license = monthlyLicenseSigner()(Date.now());
      const deadline = Date.parse(license.expiresAt);
      const deviceToken = cause === 'invalid signature' ? license.deviceToken.split('.')[0] + '.AAAAAAAA' : license.deviceToken;
      if (cause === 'server-confirmed expiry') {
        localStorage.setItem('rmp_license_max_observed_server_sec_v1', String(deadline / 1000));
      }
      localStorage.setItem(licenseStorageKey, JSON.stringify({ ...license, deviceToken }));
      vi.setSystemTime(deadline + 120_000);

      vi.resetModules();
      await import('../core/licenseService');

      const stored = JSON.parse(localStorage.getItem(licenseStorageKey)!);
      expect(stored.tier).toBe('community');
      if (cause === 'wall clock only') expect(stored.deviceToken).toBe(deviceToken);
      else expect(stored).not.toHaveProperty('deviceToken');
    },
  );

  it.each([200, 401, 403])('checks purchase expiry on cold boot and clears the ticket after server status %d', async (status) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-02-03T04:05:06Z'));
    const license = monthlyLicenseSigner()(Date.now());
    localStorage.setItem(licenseStorageKey, JSON.stringify(license));
    vi.setSystemTime(Date.parse(license.expiresAt) + 1_000);
    vi.resetModules();
    await import('../core/licenseService');
    expect(JSON.parse(localStorage.getItem(licenseStorageKey)!)).toMatchObject({ tier: 'community', deviceToken: license.deviceToken });

    const response = status === 200 ? Response.json({ valid: false, reason: 'EXPIRED' }) : new Response(null, { status });
    const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response);
    const info = vi.spyOn(toast, 'info');
    const error = vi.spyOn(toast, 'error');
    await act(async () => { render(<App />); });

    expect(fetcher).toHaveBeenCalledExactlyOnceWith('/api/license', expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toMatchObject({ action: 'verify', deviceToken: license.deviceToken });
    const stored = JSON.parse(localStorage.getItem(licenseStorageKey)!);
    expect(stored.tier).toBe('community');
    expect(stored).not.toHaveProperty('deviceToken');
    expect(info).not.toHaveBeenCalledWith(expect.stringContaining('请核对系统时间'));
    expect(error).toHaveBeenCalledWith(translateUi('zh-CN', status === 200 ? 'studio.toast.licenseExpired' : 'studio.toast.licenseRevokedOrExpired'));
  });

  it('keeps Community and the recovery ticket on offline cold boot, then saves the renewed deadline when back online', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-02-03T04:05:06Z'));
    const issue = monthlyLicenseSigner();
    const license = issue(Date.now());
    localStorage.setItem(licenseStorageKey, JSON.stringify(license));
    vi.setSystemTime(Date.parse(license.expiresAt) + 1_000);
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const renewal = issue(Date.now());
    const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
      valid: true, renewedDeviceToken: renewal.deviceToken, expiresAt: renewal.expiresAt,
    }));
    const notice = vi.spyOn(toast, 'info');
    await act(async () => { render(<App />); });

    expect(fetcher).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem(licenseStorageKey)!)).toMatchObject({ tier: 'community', deviceToken: license.deviceToken });
    expect(notice).toHaveBeenCalledWith(expect.stringContaining('请核对系统时间'));

    onLine.mockReturnValue(true);
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(licenseStorageKey)!)).toMatchObject({
      tier: 'pro', deviceToken: renewal.deviceToken, expiresAt: renewal.expiresAt,
    });
  });

  it('has both locales and matching placeholders for the new controls and notices', () => {
    const keys = [
      'studio.jobs.openDocsAndDiff', 'studio.jobs.openDocsAndDiffAria', 'studio.preview.tryOnWithName',
      'studio.preview.downgradedTryOn', 'studio.preview.keepAndUpgrade', 'studio.export.inkSafePrint', 'studio.storage.revisionConflict',
      'studio.toast.licenseClockAhead', 'studio.clinic.openProseTightening', 'studio.clinic.proseTighteningTitle',
      'studio.preview.tools', 'studio.preview.pageUnit',
    ] satisfies UiMessageKey[];
    for (const key of keys) {
      const [zh, en] = UI_MESSAGES[key];
      expect(zh.trim()).not.toBe('');
      expect(en.trim()).not.toBe('');
      expect(en).not.toMatch(/\p{Script=Han}/u);
      expect(en.match(/\{\w+\}/g)).toEqual(zh.match(/\{\w+\}/g));
      expect(translateUi('zh-CN', key)).toBe(zh);
      expect(translateUi('en-US', key)).toBe(en);
    }
  });
});
