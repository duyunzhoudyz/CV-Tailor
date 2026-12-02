import { generateKeyPairSync, sign } from 'node:crypto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
  loadActiveResume,
  loadResumeDocumentById,
  saveActiveResume,
} from '../core/storageRepository';
import * as auditEngine from '../methodology/resumeAuditEngine';
import * as onePageFitter from '../templates/renderer/onePageFitter';
import * as printChannel from '../templates/renderer/printChannel';
import { ResumeSheetRenderer } from '../templates/ResumeSheetRenderer';
import { getTemplateById } from '../templates/templateCatalog';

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

function signedMonthlyLicense(now: number) {
  const expiresAt = new Date(now + 10 * 60_000).toISOString();
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  vi.stubEnv('VITE_LICENSE_ED25519_PUBLIC_KEY', publicKey.export({ type: 'spki', format: 'pem' }).toString());
  const licenseKey = 'JJ-PRO-M-SKIP-0001';
  const claims = Buffer.from(JSON.stringify({
    code: licenseKey, deviceId: getOrCreateDeviceId(), alg: 'Ed25519', deviceBound: true,
    iat: now / 1000 - 60, exp: now / 1000 + 3600, expiresAt,
  })).toString('base64url');
  const signature = sign(null, Buffer.from(claims), privateKey).toString('base64url');
  return {
    tier: 'pro', plan: 'monthly', licenseKey, deviceToken: claims + '.' + signature, expiresAt, sandboxPreviewEnabled: false,
  } as const;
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

    await user.click(screen.getByRole('radio', { name: /Audit & clinic/ }));
    expect(await screen.findByText('ATS Readability & Structure')).toBeInTheDocument();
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
    await user.click(screen.getByRole('radio', { name: /模板与精排/ }));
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

  it('opens and focuses the clinic widow-line panel when the freshly edited sheet still overflows', async () => {
    const user = userEvent.setup();
    const measure = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.id === 'resume-a4-sheet') return new DOMRect(0, 0, 794, 1300);
      if (this.classList.contains('a4-mm-ruler')) return new DOMRect(0, 0, 794, 1122);
      return measure.call(this);
    });
    const fit = vi.spyOn(onePageFitter, 'fitSheetToOnePageDom').mockImplementation((sheet) => {
      expect(sheet).toHaveTextContent('刚修改的一页压缩稿');
      return { compactLevel: 100, fitted: false, reachedReadabilityFloor: true, remainingOverflowPx: 70, iterations: 7 };
    });
    render(<><App /><Toaster duration={Infinity} /></>);
    await user.click(screen.getByRole('button', { name: '基础' }));
    fireEvent.change(screen.getByDisplayValue(DEFAULT_RESUME_DOCUMENT.basics.fullName), { target: { value: '刚修改的一页压缩稿' } });
    const toolbar = within(screen.getByTestId('preview-stage-toolbar'));
    await user.click(await toolbar.findByRole('button', { name: '一键压至一页' }));
    expect(fit).toHaveBeenCalledTimes(1);
    await user.click(await screen.findByRole('button', { name: '前往文风精炼 · 孤行省行' }));
    const disclosure = await screen.findByRole('button', { name: /文风精炼 · 同质动词与孤行省行/ });
    await waitFor(() => expect(disclosure).toHaveAttribute('aria-expanded', 'true'));
    expect(disclosure).toHaveFocus();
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
    const license = signedMonthlyLicense(now);
    localStorage.setItem(licenseStorageKey, JSON.stringify(license));
    const licenseFetcher = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('offline'));
    const notice = vi.spyOn(toast, 'info');
    await act(async () => { render(<App />); });
    expect(licenseFetcher).not.toHaveBeenCalled();

    vi.setSystemTime(Date.parse(license.expiresAt) + 120_000);
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(JSON.parse(localStorage.getItem(licenseStorageKey)!)).toMatchObject({ tier: 'community', deviceToken: license.deviceToken });
    expect(notice).toHaveBeenCalledWith(expect.stringContaining('请核对系统时间'));

    vi.setSystemTime(now + 1000);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(licenseFetcher).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(licenseStorageKey)!)).toMatchObject({ tier: 'pro', deviceToken: license.deviceToken });
  });

  it.each(['wall clock only', 'server-confirmed expiry', 'invalid signature'] as const)(
    'downgrades to Community at cold startup for %s and retains only a recoverable ticket',
    async (cause) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2030-02-03T04:05:06Z'));
      const license = signedMonthlyLicense(Date.now());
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
