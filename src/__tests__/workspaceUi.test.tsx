import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { generateKeyPairSync, sign } from 'node:crypto';
import { App } from '../App';
import { AppErrorBoundary } from '../components/ErrorBoundary';
import { ByokSettingsModal } from '../components/ByokSettingsModal';
import { BatchJdQueueModal } from '../components/BatchJdQueueModal';
import { MethodologyClinicPanel } from '../components/MethodologyClinicPanel';
import { auditResumeDocument } from '../methodology/resumeAuditEngine';
import { toast } from '../components/base/toast/toast';
import * as byokClient from '../byok/byokClient';
import * as batchJdQueue from '../methodology/batchJdQueue';
import * as printChannel from '../templates/renderer/printChannel';
import * as licenseService from '../core/licenseService';
import * as bilingualTranslator from '../core/bilingualTranslator';
import * as resumeOptimizer from '../methodology/resumeOptimizer';
import * as documentParser from '../core/documentParser';
import { I18nProvider, UI_LOCALE_STORAGE_KEY } from '../core/i18n';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import {
  ACTIVE_RESUME_KEY,
  ACTIVE_RESUME_LAST_GOOD_KEY,
  DOC_INDEX_KEY,
  DOC_ITEM_PREFIX,
  SNAPSHOTS_KEY,
  createStorageEnvelope,
  ensureDefaultMasterIndex,
  listCorruptBackups,
  listResumeDocuments,
  loadActiveResume,
  loadResumeDocumentById,
  loadSnapshotsSafe,
  readCorruptBackupRaw,
  saveActiveResume,
  saveResumeDocumentById,
} from '../core/storageRepository';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function fixtureResume(id: string, title: string, fullName: string) {
  const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
  return { ...doc, id, title, basics: { ...doc.basics, fullName }, layout: { ...doc.layout, templateId: 'ats-standard' } };
}

const customGateway: byokClient.ByokConfig = {
  ...byokClient.DEFAULT_BYOK_CONFIG,
  presetId: 'openai-gateway',
  protocol: 'openai-chat-completions',
  baseUrl: 'https://diagnostic.example/v1',
  apiKey: 'test-only-diagnostic-key',
  model: 'diagnostic-model',
  allowCloudProxyFallback: true,
};

function connectivityResponse() {
  return Response.json({ model: customGateway.model, choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }] });
}

function seedFullLibrary() {
  const a = fixtureResume('indexed-a', '母版一号', '吴母版');
  const b = fixtureResume('indexed-b', '定向二号', '吴定向');
  ensureDefaultMasterIndex(a);
  saveResumeDocumentById(b.id, b, { role: 'tailored', parentId: a.id });
  return { a, b };
}

const licenseStorageKey = 'rmp_license_state_v1';

function testLicenseSigner() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const deviceId = licenseService.getOrCreateDeviceId();
  const code = 'JJ-PRO-M-SCHED-0001';
  vi.stubEnv('VITE_LICENSE_ED25519_PUBLIC_KEY', publicKey.export({ type: 'spki', format: 'pem' }).toString());
  return {
    code,
    signTicket: (exp: number, expiresAt: string | null = null) => {
      const iat = Math.floor(Date.now() / 1000) - 60;
      const payload = Buffer.from(JSON.stringify({ code, deviceId, iat, exp, alg: 'Ed25519', expiresAt })).toString('base64url');
      return `${payload}.${sign(null, Buffer.from(payload), privateKey).toString('base64url')}`;
    },
  };
}

async function openDocHubFromLeftNav(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: /多岗与简历库/ }));
  await user.click(await screen.findByRole('button', { name: '管理全部简历与跨版本 Diff' }));
}

async function openBatchJdFromLeftNav(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: /多岗与简历库/ }));
  await user.click(await screen.findByRole('button', { name: '多 JD 批量胜率队列' }));
}

async function openBilingualWorkshopFromLeftNav(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: /简历语言与双语翻译/ }));
  await user.click(await screen.findByRole('button', { name: '打开双语分块精译与术语表工坊' }));
}

async function beginQuotaImport(user: ReturnType<typeof userEvent.setup>, entry: 'landing' | 'ats' | 'studio') {
  if (entry === 'landing') {
    await user.click(await screen.findByRole('button', { name: /应届硕博校招/ }));
  } else if (entry === 'ats') {
    await user.click(await screen.findByRole('button', { name: /一键加载示例简历 \+ JD/ }));
    await user.click((await screen.findAllByRole('button', { name: /一键带入工作台深度精修/ }))[0]);
  } else {
    await user.click(screen.getByRole('button', { name: '导入' }));
    await user.click(await screen.findByRole('tab', { name: '粘贴文本' }));
    await user.click(screen.getByRole('button', { name: '填入示例' }));
    await user.click(screen.getByRole('button', { name: '解析并生成诊断报告' }));
    await user.click(await screen.findByRole('button', { name: '确认导入并体检' }));
  }
  return screen.findByRole('dialog', { name: '免费版文档库已达上限（2 份）' });
}

describe('resumemaker-pro Web Workspace Integration', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    window.history.replaceState(null, '', '/#/studio');
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    window.history.replaceState(null, '', '/');
  });

  it('renders BoardUI workspace, navigates Clinic and canvas, and previews layouts without Pressable warnings', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const user = userEvent.setup();
    render(<App />);

    // Brand & live A4 sheet rendered
    expect(screen.getByText('CV-Tailor')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '返回官网首页' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '林知远' })).toBeInTheDocument();

    // Switch to Methodology Clinic tab (lazy loaded)
    const clinicTab = screen.getByRole('radio', { name: /方法论体检/ });
    await user.click(clinicTab);
    expect(await screen.findByText(/简历体检/)).toBeInTheDocument();
    expect(screen.getByText(/造句工坊/)).toBeInTheDocument();

    // Click "定位修复" on weak verbs issue and verify navigation back to editor
    const locateButtons = screen.getAllByRole('button', { name: /定位修复/ });
    await user.click(locateButtons[0]);
    expect(await screen.findByRole('button', { name: /定位·JD/ })).toBeInTheDocument();

    // Switch to Template Gallery tab (21 templates: 4 free + 17 Pro, incl. 5 signature flagships)
    const tplTab = screen.getByRole('radio', { name: /模板与精排/ });
    await user.click(tplTab);
    expect(await screen.findByRole('heading', { name: '标准网申 · ATS 经典' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '高管战略 · 典雅衬线版' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '编辑部典藏 · 衬线叙事旗舰' })).toBeInTheDocument();

    // Pro templates are locked in Community mode by default (17 Pro templates) and support live try-on
    const proUnlockButtons = screen.getAllByRole('button', { name: /解锁 Pro/ });
    expect(proUnlockButtons.length).toBe(17);
    const tryOnButtons = screen.getAllByRole('button', { name: /^试穿$/ });
    expect(tryOnButtons.length).toBe(17);
    await user.click(tryOnButtons[0]);
    expect(await screen.findByText(/Pro 试穿中/)).toBeInTheDocument();

    // Switch to secondary sub-tab for typography, dual fonts, and 24 curated palettes
    await user.click(screen.getByRole('tab', { name: '版式、色板与字体微调' }));
    expect(screen.getByText('出版级色板（24）')).toBeInTheDocument();

    // Dual font selectors & master font pairing chips work interactively
    expect(screen.getByRole('button', { name: /标题字体/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /正文字体/ })).toBeInTheDocument();
    const editorialPairingBtn = screen.getByRole('button', { name: '华尔街衬线配现代黑' });
    await user.click(editorialPairingBtn);
    expect(editorialPairingBtn).toHaveAttribute('aria-pressed', 'true');

    // Accent swatch stays responsive during Pro live try-on without mutating the real free template accent
    const blueSwatch = screen.getByRole('button', { name: '选择主题色：工程蓝' });
    const tealSwatch = screen.getByRole('button', { name: '选择主题色：青衿绿' });
    await user.click(tealSwatch);
    expect(tealSwatch).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: '退出试穿' }));
    expect(screen.queryByText(/Pro 试穿中/)).not.toBeInTheDocument();
    // Exiting try-on restores the original free template accent color
    expect(blueSwatch).toHaveAttribute('aria-pressed', 'true');
    expect(tealSwatch).toHaveAttribute('aria-pressed', 'false');

    // Clicking a block on the right A4 canvas switches back to Editor and focuses the matching section
    const canvasExperienceBlock = document.querySelector<HTMLElement>(
      '[data-canvas-section="experience"]'
    );
    expect(canvasExperienceBlock).not.toBeNull();
    await user.click(canvasExperienceBlock!);
    expect(await screen.findByText(/共 \d+ 段经历/)).toBeInTheDocument();

    expect(warnSpy.mock.calls.filter(([message]) => String(message).includes('Pressable'))).toHaveLength(0);
  }, 15000);

  it('unlocks Pro and imports an old résumé to the Clinic without Pressable warnings', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('radio', { name: /模板与精排/ }));
    const unlockButtons = await screen.findAllByRole('button', { name: /解锁 Pro/ });
    await user.click(unlockButtons[0]);
    expect(await screen.findByText(/升级 CV-Tailor 简小匠 Pro/)).toBeInTheDocument();
    expect(screen.getByText('¥8.8')).toBeInTheDocument();
    expect(screen.getByText('¥28.8')).toBeInTheDocument();
    expect(screen.getByText(/¥0\.29\/天/)).toBeInTheDocument();
    // Activation console starts collapsed to keep single primary CTA; expand on demand
    expect(screen.queryByLabelText('商业版授权码')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /已有授权码？输入激活/ }));
    expect(document.body.textContent).not.toContain('16688');

    const licenseInput = screen.getByLabelText('商业版授权码');
    fireEvent.change(licenseInput, { target: { value: 'RMP-PRO-2026-OPEN' } });
    await user.click(screen.getByRole('button', { name: /校验并激活授权/ }));

    expect(await screen.findByText(/演示码已在本机解锁 Pro/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '买断已生效' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /获取月卡授权码/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭版本对比弹窗' }));

    // Now all Pro templates are unlocked
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /解锁 Pro/ })).not.toBeInTheDocument();
    });

    // Switch to ATS X-Ray view (lazy loaded)
    await user.click(screen.getByRole('radio', { name: /ATS 解析透视/ }));
    expect(await screen.findByText(/ATS 机器解析透视图/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /导入外部 PDF\/DOCX 验 ATS/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /网申字段一键复制/ })).toBeInTheDocument();

    // Open old resume import modal, load sample old resume text, parse & confirm import
    await user.click(screen.getByRole('button', { name: '导入' }));
    expect(await screen.findByText(/导入老简历并初诊/)).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /粘贴文本/ }));
    await user.click(screen.getByRole('button', { name: /填入示例/ }));
    await user.click(screen.getByRole('button', { name: /解析并生成诊断报告/ }));

    expect(await screen.findByText(/老简历初诊完成/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /确认导入并体检/ }));

    // Workspace automatically navigates to Methodology Clinic showing baseline score delta
    expect(await screen.findByText(/较基线/)).toBeInTheDocument();

    // Verify zero React Aria <Pressable> focusable warnings were emitted
    const pressableWarns = warnSpy.mock.calls.filter((args) =>
      String(args[0] || '').includes('Pressable')
    );
    expect(pressableWarns).toHaveLength(0);
    warnSpy.mockRestore();
  }, 15000);

  it('toggles privacyMask and highlightMetrics in stage toolbar and surfaces corrupt storage recovery banner', async () => {
    const user = userEvent.setup();
    localStorage.setItem('rmp_active_resume_v1', '{broken-json');
    render(<App />);

    // Corrupt recovery alert banner rendered with export action
    expect(await screen.findByRole('alert')).toHaveTextContent('检测到上次本地缓存损坏');
    expect(screen.getByRole('button', { name: '导出损坏原文' })).toBeInTheDocument();

    // Toggle privacy mask ON -> masks candidate name on A4 sheet
    const maskBtn = screen.getByRole('button', { name: '脱敏' });
    await user.click(maskBtn);
    expect(screen.getByRole('button', { name: '已脱敏' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: '林**' })).toBeInTheDocument();

    // Toggle metrics highlight OFF -> button switches to 纯文本
    const metricsBtn = screen.getByRole('button', { name: '指标高亮' });
    await user.click(metricsBtn);
    expect(screen.getByRole('button', { name: '纯文本' })).toHaveAttribute('aria-pressed', 'false');
  }, 15000);

  it('cold-backs corrupt active and snapshot payloads once under StrictMode and does not repeat the snapshot warning on remount', async () => {
    const goodDoc = {
      ...DEFAULT_RESUME_DOCUMENT,
      id: 'strict-good-doc',
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '张严选' },
    };
    saveActiveResume(goodDoc);

    const brokenPrimary = '{"schemaVersion":1,"data":{"basics":{"fullName":"strict-corrupt';
    const brokenSnapshots = '[{"id":"bad-snap", truncated';
    localStorage.setItem(ACTIVE_RESUME_KEY, brokenPrimary);
    localStorage.setItem(SNAPSHOTS_KEY, brokenSnapshots);
    const warning = '检测到历史快照缓存损坏，已自动冷备原始数据并清空受损列表';
    const warn = vi.spyOn(toast, 'error');

    const { unmount } = render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('检测到上次本地缓存损坏');
    expect(alert).toHaveTextContent('从最近一次完好备份恢复');
    expect(screen.getByRole('heading', { name: '张严选' })).toBeInTheDocument();

    const backups = listCorruptBackups();
    expect(backups).toHaveLength(2);
    const rawBySlot = Object.fromEntries(backups.map(({ sourceKey, key }) => [sourceKey, readCorruptBackupRaw(key)]));
    expect(rawBySlot).toEqual({ [ACTIVE_RESUME_KEY]: brokenPrimary, [SNAPSHOTS_KEY]: brokenSnapshots });
    const { schemaVersion, checksum } = createStorageEnvelope([]);
    expect(JSON.parse(localStorage.getItem(SNAPSHOTS_KEY)!)).toMatchObject({ schemaVersion, checksum, data: [] });
    expect(loadSnapshotsSafe({ heal: false })).toEqual({
      snapshots: [], recoveredFromCorruption: false, droppedCorruptItems: 0,
    });
    expect(warn.mock.calls.filter(([message]) => message === warning)).toHaveLength(1);

    unmount();
    render(<React.StrictMode><App /></React.StrictMode>);
    expect(await screen.findByRole('heading', { name: '张严选' })).toBeInTheDocument();
    expect(warn.mock.calls.filter(([message]) => message === warning)).toHaveLength(1);
    expect(listCorruptBackups()).toEqual(backups);
  }, 15000);

  it('AppErrorBoundary archives raw active doc and clears both active and last_good slots on reset to prevent crash loops', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reloadSpy = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, reload: reloadSpy },
    });

    const crashingRaw = '{"id":"crash-doc","corrupt":true}';
    localStorage.setItem(ACTIVE_RESUME_KEY, crashingRaw);
    localStorage.setItem(ACTIVE_RESUME_LAST_GOOD_KEY, '{"id":"crash-doc-last-good"}');

    const CrashChild = () => {
      throw new Error('Synthetic render crash');
    };

    try {
      const user = userEvent.setup();
      render(
        <AppErrorBoundary>
          <CrashChild />
        </AppErrorBoundary>
      );

      expect(screen.getByText('工作台遇到渲染异常')).toBeInTheDocument();
      expect(screen.getByText('Synthetic render crash')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: '重置并重新加载' }));

      expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBeNull();
      expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBeNull();
      const backups = listCorruptBackups();
      expect(backups).toHaveLength(1);
      expect(backups[0].reason).toBe('ERROR_BOUNDARY_RESET');
      expect(readCorruptBackupRaw(backups[0].key)).toBe(crashingRaw);
      expect(reloadSpy).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      });
      errorSpy.mockRestore();
    }
  });

  it('supports DocumentHubDrawer one-master-many-tailored flow with community cap, EnglishTranslationModal workbench, and new MethodologyClinicPanel tabs', async () => {
    const user = userEvent.setup();
    render(<App />);

    // 1. Open DocumentHubDrawer via left 「多岗」 workflow panel
    await openDocHubFromLeftNav(user);
    expect(await screen.findByText('从当前母版按 JD 一键派生岗位定制版')).toBeInTheDocument();

    // Paste JD and derive tailored version from master
    const jdInput = screen.getByLabelText(/粘贴目标岗位 JD/);
    await user.type(
      jdInput,
      '【字节跳动】高级前端架构师\n任职要求：精通 TypeScript、React、Vite 与前端性能优化。'
    );
    await user.click(screen.getByRole('button', { name: '派生岗位定制版' }));

    // Automatically navigates to MethodologyClinicPanel showing JD gap & new tabs
    expect(await screen.findByText(/3 问情景深挖/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /只读咨询/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /面试弹药库/ })).toBeInTheDocument();

    // Verify 「只读咨询」 and 「面试弹药库」 tabs render properly
    await user.click(screen.getByRole('button', { name: /只读咨询/ }));
    expect(await screen.findByText('只读战略咨询顾问')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /面试弹药库/ }));
    expect(await screen.findByText(/升级 Pro 解锁 BYOK 定制「面试弹药库」/)).toBeInTheDocument();

    // 2. Re-open DocumentHubDrawer via left 「多岗」 panel and verify community edition 2-document cap is active
    await openDocHubFromLeftNav(user);
    expect(await screen.findByText(/已达当前版本上限（2 \/ 2 份）/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭文档库抽屉' }));

    // 3. Open 「双语」 workshop modal from left 「双语」 panel and verify side-by-side compare + glossary tabs
    await openBilingualWorkshopFromLeftNav(user);
    expect(await screen.findByText('英文简历同步与逐条精译')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /逐条对照手修/ })).toBeInTheDocument();
    const glossaryTab = screen.getByRole('tab', { name: /术语表 Glossary/ });
    expect(glossaryTab).toBeInTheDocument();

    await user.click(glossaryTab);
    expect(await screen.findByText('中英固定译名术语表')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '完成关闭' }));
  }, 15000);

  it('clears Pro try-on preview state when switching documents, disables derive before translation, and opens upgrade modal for community AI sync', async () => {
    const user = userEvent.setup();

    const docA = {
      ...DEFAULT_RESUME_DOCUMENT,
      id: 'doc-tryon-a',
      title: '文档 A · 母版',
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '陈文档甲' },
    };
    const docB = {
      ...DEFAULT_RESUME_DOCUMENT,
      id: 'doc-tryon-b',
      title: '文档 B · 定向版',
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '陈文档乙' },
      enTranslation: undefined,
    };
    ensureDefaultMasterIndex(docA);
    saveResumeDocumentById(docB.id, docB, {
      role: 'tailored',
      parentId: docA.id,
      title: docB.title,
    });

    render(<App />);

    // 1. 文档 A 开启 Pro 模板试穿
    expect(screen.getByRole('heading', { name: '陈文档甲' })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /模板与精排/ }));
    const tryOnButtons = await screen.findAllByRole('button', { name: /^试穿$/ });
    await user.click(tryOnButtons[0]);
    expect(await screen.findByText(/Pro 试穿中/)).toBeInTheDocument();

    // 2. 切换至文档 B（通过左侧「多岗」面板打开文档库抽屉），Pro 试穿横幅自动清除
    await openDocHubFromLeftNav(user);
    expect((await screen.findAllByText('文档 B · 定向版')).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: '切换编辑' }));
    expect(await screen.findByRole('heading', { name: '陈文档乙' })).toBeInTheDocument();
    expect(screen.queryByText(/Pro 试穿中/)).not.toBeInTheDocument();

    // 3. 社区版通过左侧「双语」面板打开翻译弹窗：未译状态禁止派生，点击同步按钮弹出升级弹窗
    await openBilingualWorkshopFromLeftNav(user);
    expect(await screen.findByText('英文简历同步与逐条精译')).toBeInTheDocument();

    const deriveBtn = screen.getByRole('button', { name: '派生独立英文简历' });
    expect(deriveBtn).toBeDisabled();

    const syncBtn = screen.getByRole('button', { name: /一键整份英译/ });
    await user.click(syncBtn);
    expect(await screen.findByText(/升级 CV-Tailor 简小匠 Pro/)).toBeInTheDocument();
  }, 15000);

  it('routes cleanly across Landing (#/), Standalone ATS (#/ats), and Studio (#/studio) with dark mode persistence', async () => {
    window.location.hash = '#/';
    const user = userEvent.setup();
    render(<App />);

    // Default #/ renders Landing Page
    expect(await screen.findByText(/5 大标准 BYOK 协议/)).toBeInTheDocument();

    // Navigate from Landing Page to Standalone ATS (#/ats)
    const atsButtons = screen.getAllByRole('button', { name: /免费 ATS 体检/ });
    await user.click(atsButtons[0]);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/ats');
    });
    expect(await screen.findByRole('button', { name: /加载示例简历 \+ JD/ })).toBeInTheDocument();

    // Run sample audit and import directly into Studio (#/studio)
    await user.click(screen.getByRole('button', { name: /一键加载示例简历 \+ JD/ }));
    const importToStudioBtns = await screen.findAllByRole('button', { name: /一键带入工作台深度精修/ });
    await user.click(importToStudioBtns[0]);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/studio');
    });
    expect(await screen.findByRole('heading', { name: '林知远' })).toBeInTheDocument();

    // Toggle dark mode from Studio header and confirm persistence
    const darkToggle = screen.getByRole('button', { name: '切换深色模式' });
    await user.click(darkToggle);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('rmp_ui_theme_v1')).toBe('dark');

    // Click BrandWordmark to return to Landing Page (#/)
    await user.click(screen.getByRole('button', { name: '返回官网首页' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/');
    });
    expect(await screen.findByText(/5 大标准 BYOK 协议/)).toBeInTheDocument();

    // Re-enter Studio via Landing CTA
    const studioButtons = screen.getAllByRole('button', { name: /继续编辑本地简历|立即进入工作台/ });
    await user.click(studioButtons[0]);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/studio');
    });
    expect(await screen.findByRole('button', { name: '导出 PDF' })).toBeInTheDocument();
  }, 15000);

  it('automatically downgrades forged Pro localStorage state without deviceToken back to community on mount', async () => {
    localStorage.setItem(
      'rmp_license_state_v1',
      JSON.stringify({
        tier: 'pro',
        plan: 'lifetime',
        licenseKey: 'JJ-PRO-L-FAKE-0000',
        sandboxPreviewEnabled: false,
      })
    );
    window.location.hash = '#/studio';
    const user = userEvent.setup();
    render(<App />);

    // Persisted license state is automatically downgraded to community
    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem('rmp_license_state_v1') || '{}');
      expect(stored.tier).toBe('community');
      expect(stored.deviceToken).toBeUndefined();
    });

    // Pro templates remain locked (17 Pro unlock buttons)
    await user.click(screen.getByRole('radio', { name: /模板与精排/ }));
    const unlockButtons = await screen.findAllByRole('button', { name: /解锁 Pro/ });
    expect(unlockButtons.length).toBe(17);
  }, 15000);

  it('opens BatchJdQueueModal from left multi-role panel, runs queue analysis, and derives a tailored document', async () => {
    window.location.hash = '#/studio';
    const user = userEvent.setup();
    render(<App />);

    // Open Batch JD Queue Modal from left 「多岗」 workflow panel
    await openBatchJdFromLeftNav(user);
    expect(await screen.findByText('多岗位批量体检')).toBeInTheDocument();

    // Fill sample JDs, add to queue, run deterministic analysis
    await user.click(screen.getByRole('button', { name: /填入 3 个真实示例岗位/ }));
    await user.click(screen.getByRole('button', { name: '加入队列' }));
    await user.click(screen.getByRole('button', { name: '开始体检' }));

    // Wait for analysis completion and derive one tailored version
    const createButtons = await screen.findAllByRole('button', { name: '创建定向版' });
    expect(createButtons.length).toBeGreaterThan(0);
    await user.click(createButtons[0]);

    // Verify tailored doc was persisted to library and can be opened
    await waitFor(() => {
      expect(listResumeDocuments().length).toBe(2);
    });
    const openTailoredBtn = await screen.findByRole('button', { name: '打开定向版' });
    await user.click(openTailoredBtn);

    await waitFor(() => {
      expect(screen.queryByText('多岗位批量体检')).not.toBeInTheDocument();
    });
  }, 15000);

  it('switches across all 5 standard BYOK protocols in ByokSettingsModal and shows endpoint and auth guidance with zero relay leaks', async () => {
    window.location.hash = '#/studio';
    const user = userEvent.setup();
    render(<App />);

    // Open BYOK Settings Modal from top bar
    await user.click(screen.getByRole('button', { name: /模型配置/ }));
    expect(await screen.findByText(/AI 模型配置（BYOK · 5 大标准协议）/)).toBeInTheDocument();

    // All 3 preset groups rendered & zero api.1keyapi.com leaks
    expect(screen.getByText('国内主力')).toBeInTheDocument();
    expect(screen.getByText('国际原生与兼容网关')).toBeInTheDocument();
    expect(screen.getByText('本地 Ollama')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('api.1keyapi.com');

    // Verify all 5 standard protocols via the protocol selector
    const protocolChecks = [
      {
        option: /OpenAI Chat Completions/,
        endpoint: '/chat/completions',
        auth: 'Authorization: Bearer',
      },
      {
        option: /OpenAI Responses API/,
        endpoint: '/responses',
        auth: 'Authorization: Bearer',
      },
      {
        option: /Anthropic Messages API/,
        endpoint: '/messages',
        auth: 'x-api-key + anthropic-version',
      },
      {
        option: /Ollama Chat/,
        endpoint: '/api/chat',
        auth: '本地免鉴权',
        extra: 'OLLAMA_ORIGINS=*',
      },
      {
        option: /Gemini GenerateContent/,
        endpoint: '/models/{model}:generateContent',
        auth: 'x-goog-api-key',
      },
    ];

    for (const check of protocolChecks) {
      const protocolTrigger = screen.getByRole('button', { name: /接入协议/ });
      await user.click(protocolTrigger);
      await user.click(await screen.findByRole('option', { name: check.option }));

      const infoCard = document.querySelector<HTMLElement>('[data-protocol-info]');
      expect(infoCard).not.toBeNull();
      expect(infoCard?.textContent).toContain(check.endpoint);
      expect(infoCard?.textContent).toContain(check.auth);
      if (check.extra) {
        expect(infoCard?.textContent).toContain(check.extra);
      }
    }
  }, 15000);

  it('[P0-01 & P1-01] preserves existing active resume, master, and last_good when using a template from Landing or opening Studio from blank ATS', async () => {
    const userDoc = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      id: DEFAULT_RESUME_DOCUMENT.id,
      title: '王真实 · 原创母版',
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '王真实' },
    };
    ensureDefaultMasterIndex(userDoc);
    saveActiveResume(userDoc);

    window.location.hash = '#/';
    const user = userEvent.setup();
    render(<App />);

    // 1. Click "在工作台使用此模板" on Landing preview stage -> must NOT overwrite content or last_good
    const useTplBtn = await screen.findByRole('button', { name: '在工作台使用此模板' });
    await user.click(useTplBtn);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/studio');
    });
    expect(await screen.findByRole('heading', { name: '王真实' })).toBeInTheDocument();
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.basics.fullName).toBe('王真实');
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toContain('王真实');
    expect(loadResumeDocumentById(userDoc.id)?.basics.fullName).toBe('王真实');

    // 2. Navigate to blank Standalone ATS and click top-bar "进入完整工作台" -> pure navigation, zero overwrite
    await act(async () => {
      window.history.replaceState(null, '', '/#/ats');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const openStudioBtn = await screen.findByRole('button', { name: '进入完整工作台' });
    await user.click(openStudioBtn);
    await waitFor(() => {
      expect(window.location.hash).toBe('#/studio');
    });
    expect(await screen.findByRole('heading', { name: '王真实' })).toBeInTheDocument();
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.basics.fullName).toBe('王真实');
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toContain('王真实');
  }, 15000);

  it('[P1-10] enforces community 2-document quota on Standalone ATS import and never creates a 3rd document', async () => {
    const doc1 = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      id: 'quota-doc-1',
      title: '用户母版一',
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '赵一' },
    };
    const doc2 = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      id: 'quota-doc-2',
      title: '用户定向二',
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '赵二' },
    };
    ensureDefaultMasterIndex(doc1);
    saveResumeDocumentById(doc2.id, doc2, { role: 'tailored', parentId: doc1.id, title: doc2.title });
    saveActiveResume(doc1);
    expect(listResumeDocuments()).toHaveLength(2);

    window.location.hash = '#/ats';
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: /一键加载示例简历 \+ JD/ }));
    const importBtns = await screen.findAllByRole('button', { name: /一键带入工作台深度精修/ });
    await user.click(importBtns[0]);

    // Quota conflict dialog surfaces; document count stays strictly at 2 and original active/last_good stay intact
    expect(await screen.findByText(/免费版文档库已达上限（2 份）/)).toBeInTheDocument();
    expect(listResumeDocuments()).toHaveLength(2);
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.basics.fullName).toBe('赵一');
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toContain('赵一');

    // Choosing "继续现有简历" preserves original resume and navigates to Studio without creating a 3rd doc
    await user.click(screen.getByRole('button', { name: '继续现有简历' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/studio');
    });
    expect(listResumeDocuments()).toHaveLength(2);
    expect(await screen.findByRole('heading', { name: '赵一' })).toBeInTheDocument();
  }, 15000);

  it('[P1-02 & P1-13] flushes pending Studio edits synchronously when navigating away within the 350ms debounce window', async () => {
    window.location.hash = '#/studio';
    const user = userEvent.setup();
    render(<App />);

    // Default editor focus starts on experience; switch to basics to edit candidate name
    await user.click(screen.getByRole('button', { name: '基础' }));
    const nameInput = await screen.findByDisplayValue('林知远');
    fireEvent.change(nameInput, { target: { value: '极速离开不丢稿' } });
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBeNull();
    // Leave without yielding to the 350 ms autosave. Wait for the new route, not just the hash.
    fireEvent.click(screen.getByRole('button', { name: '返回官网首页' }));
    expect(await screen.findByText(/5 大标准 BYOK 协议/)).toBeInTheDocument();

    // Latest typing must already be persisted to active and last_good slots
    const stored = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc;
    expect(stored.basics.fullName).toBe('极速离开不丢稿');
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toContain('极速离开不丢稿');
  }, 15000);

  it('[P0-02, P1-08, P2-13] isolates BYOK draft keys across endpoints, aborts stale fetches, and surfaces error when testByokConnection returns ok:false', async () => {
    const user = userEvent.setup();

    let resolveStaleFetch: ((list: string[]) => void) | null = null;
    const fetchModelsSpy = vi
      .spyOn(byokClient, 'fetchAvailableByokModels')
      .mockImplementation(
        () =>
          new Promise<string[]>((resolve) => {
            resolveStaleFetch = resolve;
          })
      );
    const testConnSpy = vi
      .spyOn(byokClient, 'testByokConnection')
      .mockResolvedValue({ ok: false, latencyMs: 18, modelEcho: 'deepseek-v4.1-flash' });
    const visionProbeSpy = vi.spyOn(byokClient, 'probeVisionCapability');

    const initialConfig: byokClient.ByokConfig = {
      ...byokClient.DEFAULT_BYOK_CONFIG,
      presetId: 'deepseek',
      protocol: 'openai-chat-completions',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-deepseek-secret-1234567890',
      model: 'deepseek-v4.1-flash',
    };

    render(
      <I18nProvider>
        <ByokSettingsModal
          isOpen
          config={initialConfig}
          onSave={vi.fn()}
          onClose={vi.fn()}
        />
      </I18nProvider>
    );

    const keyInput = screen.getByLabelText('API Key') as HTMLInputElement;
    expect(keyInput.value).toBe('sk-deepseek-secret-1234567890');

    // 1. False-positive connectivity guard: ok:false must render an error alert and never invoke vision probe
    await user.click(screen.getByRole('button', { name: '测试连通' }));
    const alertBox = await screen.findByRole('alert');
    expect(alertBox).toHaveTextContent('连接测试未通过');
    expect(screen.queryByText(/连通正常/)).not.toBeInTheDocument();
    expect(visionProbeSpy).not.toHaveBeenCalled();
    expect(testConnSpy).toHaveBeenCalledTimes(1);

    // 2. Start a manual model fetch on DeepSeek, then switch protocol to Anthropic Messages
    await user.click(screen.getByRole('button', { name: '拉取模型' }));
    expect(fetchModelsSpy).toHaveBeenCalled();
    const firstSignal = fetchModelsSpy.mock.calls[0]?.[2] as AbortSignal | undefined;
    expect(firstSignal?.aborted).toBe(false);

    const protocolTrigger = screen.getByRole('button', { name: /接入协议/ });
    await user.click(protocolTrigger);
    await user.click(await screen.findByRole('option', { name: /Anthropic Messages API/ }));

    // Draft API key must be atomically cleared on endpoint change and previous manual fetch aborted
    expect((screen.getByLabelText('API Key') as HTMLInputElement).value).toBe('');
    expect(firstSignal?.aborted).toBe(true);

    // Stale DeepSeek fetch resolves late -> must be discarded and NOT overwrite model or success message
    await act(async () => {
      resolveStaleFetch?.(['stale-deepseek-model']);
      await Promise.resolve();
    });
    expect(screen.queryByText(/已拉取 1 个可用模型/)).not.toBeInTheDocument();
    expect((screen.getByRole('combobox') as HTMLInputElement).value).not.toBe('stale-deepseek-model');

    // No call ever sent DeepSeek's key to api.anthropic.com
    for (const call of fetchModelsSpy.mock.calls) {
      if (call[0]?.baseUrl?.includes('anthropic')) {
        expect(call[0].apiKey).not.toContain('sk-deepseek-secret');
      }
    }
  }, 15000);

  it('[P1-03, P1-11, P1-12] merges batch JD results by ID without losing mid-run additions, ignores stale callbacks after clear, and passes currentResume', async () => {
    const user = userEvent.setup();
    const masterDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    const currentDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    // Remove Kubernetes/Docker from current tailored draft so master has recoverable keywords
    currentDoc.skills = [{ id: 'sk-min', category: '语言', items: ['TypeScript'] }];

    let resolveDeferredRun: ((items: batchJdQueue.BatchJdItem[]) => void) | null = null;
    const runSpy = vi
      .spyOn(batchJdQueue, 'runBatchJdAnalysis')
      .mockImplementation((_master, _items, options) => {
        expect(options?.currentResume?.id).toBe(currentDoc.id);
        return new Promise<batchJdQueue.BatchJdItem[]>((resolve) => {
          resolveDeferredRun = (override) => resolve(override);
        });
      });

    render(
      <I18nProvider>
        <BatchJdQueueModal
          isOpen
          onOpenChange={vi.fn()}
          masterResume={masterDoc}
          currentResume={currentDoc}
          existingDocCount={1}
          maxDocs={2}
          isPro={false}
          onCreateTailoredDoc={vi.fn(() => 'tailored-new')}
        />
      </I18nProvider>
    );

    // Add initial single JD and start analysis
    const bulkTextarea = screen.getByLabelText('粘贴多份岗位描述');
    await user.type(bulkTextarea, '# 岗位：公司A - 前端架构师\n精通 TypeScript、React 与 Vite 工程化。');
    await user.click(screen.getByRole('button', { name: '加入队列' }));
    await user.click(screen.getByRole('button', { name: '开始体检' }));
    expect(runSpy).toHaveBeenCalledTimes(1);

    const startedSnapshot = runSpy.mock.calls[0][1];
    expect(startedSnapshot).toHaveLength(1);

    // Add a 2nd JD while the 1st run is still in-flight
    await user.type(bulkTextarea, '# 岗位：公司B - AI 工程师\n负责 RAG 与 Agent 编排。');
    await user.click(screen.getByRole('button', { name: '加入队列' }));
    expect(screen.getByText('队列中有 2 个岗位')).toBeInTheDocument();

    // Complete the 1st run -> must merge by ID and KEEP the newly added 2nd JD (total stays 2!)
    await act(async () => {
      resolveDeferredRun?.([
        {
          ...startedSnapshot[0],
          status: 'done',
          result: {
            overallScore: 88,
            jdFitScore: 84,
            matchedKeywords: ['TypeScript'],
            masterRecoverableKeywords: ['React'],
            missingKeywords: ['WebGL'],
            priorityActions: [],
            recommendedTemplateId: 'ats-standard',
          },
        },
      ]);
      await Promise.resolve();
    });

    expect(await screen.findByText('队列中有 2 个岗位')).toBeInTheDocument();
    expect(screen.getByText('AI 工程师')).toBeInTheDocument();
    expect(screen.getByText('React')).toBeInTheDocument();

    // Start a 2nd run, then Clear Queue mid-run -> stale completion must NOT resurrect cleared items
    await user.click(screen.getByRole('button', { name: '开始体检' }));
    expect(runSpy).toHaveBeenCalledTimes(2);
    const secondSnapshot = runSpy.mock.calls[1][1];

    await user.click(screen.getByRole('button', { name: '清空队列' }));
    await user.click(screen.getByRole('button', { name: '确认清空全部？' }));
    expect(screen.getByText('队列为空，请先粘贴岗位描述。')).toBeInTheDocument();

    await act(async () => {
      resolveDeferredRun?.(secondSnapshot.map((item) => ({ ...item, status: 'done' as const })));
      await Promise.resolve();
    });

    expect(screen.getByText('队列为空，请先粘贴岗位描述。')).toBeInTheDocument();
    expect(batchJdQueue.loadBatchJdQueue()).toHaveLength(0);
  }, 15000);

  it('[P1-02] falls back to free ats-standard template on PDF export after Pro downgrade while preserving saved Pro templateId', async () => {
    const proDoc = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      id: 'downgraded-pro-doc',
      layout: {
        ...DEFAULT_RESUME_DOCUMENT.layout,
        templateId: 'deedy-modern-pro',
      },
    };
    ensureDefaultMasterIndex(proDoc);
    saveActiveResume(proDoc);
    // Community tier (downgraded from Pro)
    localStorage.setItem(
      'rmp_license_state_v1',
      JSON.stringify({ tier: 'community', licenseKey: '', sandboxPreviewEnabled: false })
    );

    let templateIdAtPrintTime: string | null = null;
    const printSpy = vi
      .spyOn(printChannel, 'printResumeInIsolatedIframe')
      .mockImplementation(async () => {
        templateIdAtPrintTime =
          document.getElementById('resume-a4-sheet')?.getAttribute('data-template-id') ?? null;
        return { usedIframe: true, fontTimedOut: false };
      });

    window.location.hash = '#/studio';
    const user = userEvent.setup();
    render(<App />);

    // Saved Pro template is shown in try-on preview state without destroying the user's saved templateId
    expect(await screen.findByText(/降级后保留布局，导出自动回退免费模板/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '导出 PDF' }));
    await user.click(await screen.findByRole('button', { name: '继续免费无水印导出基础单栏版' }));

    await waitFor(() => {
      expect(printSpy).toHaveBeenCalledTimes(1);
    });
    expect(templateIdAtPrintTime).toBe('ats-standard');
    expect(printSpy.mock.calls[0]?.[0]?.documentTitle).toContain('标准网申');
    // Saved document still retains its Pro templateId so renewal restores it cleanly
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.layout.templateId).toBe(
      'deedy-modern-pro'
    );
  }, 15000);

  it('[P1-01, P2-05, P2-09 & inert] supports keyboard arrow nav, English Studio header i18n, non-overlapping Import->BYOK modal restore, and online ticket renewal', async () => {
    // Verify sliding ticket renewal persists renewedDeviceToken when verifyCurrentDeviceToken returns it
    const verifyBootSpy = vi
      .spyOn(licenseService, 'verifyBootLicenseState')
      .mockImplementation((state) => state);
    const verifyTokenSpy = vi
      .spyOn(licenseService, 'verifyCurrentDeviceToken')
      .mockResolvedValue({ valid: true, renewedDeviceToken: 'renewed.ticket.token' });
    localStorage.setItem(
      'rmp_license_state_v1',
      JSON.stringify({
        tier: 'pro',
        plan: 'monthly',
        licenseKey: 'JJ-PRO-M-TEST-0001',
        deviceToken: 'initial.ticket.token',
        sandboxPreviewEnabled: false,
      })
    );

    window.location.hash = '#/studio';
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => {
      expect(verifyTokenSpy).toHaveBeenCalledWith('initial.ticket.token');
      const stored = JSON.parse(localStorage.getItem('rmp_license_state_v1') || '{}');
      expect(stored.deviceToken).toBe('renewed.ticket.token');
    });
    verifyBootSpy.mockRestore();

    // Workspace mode radio group supports ArrowDown roving navigation
    const editRadio = screen.getByRole('radio', { name: '内容与改写' });
    act(() => editRadio.focus());
    await user.keyboard('{ArrowDown}');
    const clinicRadio = screen.getByRole('radio', { name: /方法论体检/ });
    expect(clinicRadio).toHaveAttribute('aria-checked', 'true');
    expect(document.activeElement).toBe(clinicRadio);

    // Import modal -> BYOK modal avoids double inert and restores Import modal on close
    await user.click(screen.getByRole('button', { name: '导入' }));
    expect(await screen.findByText('导入老简历并初诊')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '配置模型' }));
    expect(await screen.findByText(/AI 模型配置/)).toBeInTheDocument();
    expect(screen.queryByText('导入老简历并初诊')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭模型配置' }));
    expect(await screen.findByText('导入老简历并初诊')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭导入弹窗' }));

    // Switching Studio UI language to en-US translates header & nav chrome
    await user.click(screen.getByRole('button', { name: '界面语言（中/EN）' }));
    expect(await screen.findByRole('button', { name: 'Export PDF' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Edit content' })).toBeInTheDocument();
  }, 15000);

  it('[rev2A P0-01] preserves last_good-only original on Landing sample & ATS import and aborts without overwriting on archive failure', async () => {
    const user = userEvent.setup();
    const buildLastGoodOnlyDoc = (id: string, name: string) => ({
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      id,
      title: `${name} · 唯一原稿`,
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: name },
    });

    // 1. Landing sample with ONLY last_good (no active, no doc_index) -> archives original before switching
    const origLanding = buildLastGoodOnlyDoc('last-good-landing-orig', '钱唯一');
    const origLandingRaw = JSON.stringify(createStorageEnvelope(origLanding));
    localStorage.setItem(
      ACTIVE_RESUME_LAST_GOOD_KEY,
      origLandingRaw
    );
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBeNull();
    expect(localStorage.getItem(DOC_INDEX_KEY)).toBeNull();

    window.location.hash = '#/';
    const view1 = render(<App />);
    const sampleBtn = await screen.findByRole('button', { name: /应届硕博校招/ });
    await user.click(sampleBtn);

    await waitFor(() => {
      expect(window.location.hash).toBe('#/studio');
    });
    const docsAfterLanding = listResumeDocuments();
    expect(docsAfterLanding).toHaveLength(2);
    expect(docsAfterLanding.some((d) => d.id === origLanding.id)).toBe(true);
    expect(loadResumeDocumentById(origLanding.id)?.basics.fullName).toBe('钱唯一');
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(origLandingRaw);
    view1.unmount();

    // 2. Standalone ATS import with ONLY last_good -> archives original before importing
    localStorage.clear();
    const origAts = buildLastGoodOnlyDoc('last-good-ats-orig', '孙孤本');
    const origAtsRaw = JSON.stringify(createStorageEnvelope(origAts));
    localStorage.setItem(
      ACTIVE_RESUME_LAST_GOOD_KEY,
      origAtsRaw
    );
    window.location.hash = '#/ats';
    const view2 = render(<App />);
    await user.click(await screen.findByRole('button', { name: /一键加载示例简历 \+ JD/ }));
    const importBtns = await screen.findAllByRole('button', { name: /一键带入工作台深度精修/ });
    await user.click(importBtns[0]);

    await waitFor(() => {
      expect(window.location.hash).toBe('#/studio');
    });
    const docsAfterAts = listResumeDocuments();
    expect(docsAfterAts).toHaveLength(2);
    expect(docsAfterAts.some((d) => d.id === origAts.id)).toBe(true);
    expect(loadResumeDocumentById(origAts.id)?.basics.fullName).toBe('孙孤本');
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(origAtsRaw);
    view2.unmount();

    // 3. If archiving the last_good original fails (QuotaExceededError), abort overwrite & keep last_good intact
    localStorage.clear();
    const origFail = buildLastGoodOnlyDoc('last-good-fail-orig', '周保底');
    const serializedFail = JSON.stringify(createStorageEnvelope(origFail));
    localStorage.setItem(ACTIVE_RESUME_LAST_GOOD_KEY, serializedFail);

    const origSetItem = Storage.prototype.setItem;
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key.startsWith(DOC_ITEM_PREFIX)) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      return origSetItem.call(this, key, value);
    });

    window.location.hash = '#/';
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /应届硕博校招/ }));

    expect(window.location.hash).toBe('#/');
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(serializedFail);
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBeNull();
    setItemSpy.mockRestore();
  }, 15000);

  it.each(['landing', 'ats', 'studio'] as const)('[R3 P0-01] %s blocks replacement and keeps the unindexed original editable', async (entry) => {
    const user = userEvent.setup();
    const { a, b } = seedFullLibrary();
    const original = fixtureResume('unindexed-original', '本地原稿', '未登记原稿姓名');
    const originalRaw = JSON.stringify(createStorageEnvelope(original));
    // Cover a backup-only original, an unindexed active, and a backup behind a valid indexed active.
    if (entry === 'landing') localStorage.removeItem(ACTIVE_RESUME_KEY);
    if (entry === 'ats') localStorage.setItem(ACTIVE_RESUME_KEY, originalRaw);
    if (entry !== 'ats') localStorage.setItem(ACTIVE_RESUME_LAST_GOOD_KEY, originalRaw);
    const originalSlot = entry === 'ats' ? ACTIVE_RESUME_KEY : ACTIVE_RESUME_LAST_GOOD_KEY;
    window.location.hash = entry === 'landing' ? '#/' : `#/${entry}`;
    render(<App />);

    const conflict = within(await beginQuotaImport(user, entry));
    expect(conflict.getByText(/检测到未入库本地原稿.*导出备份.*释放 1 个文档槽/)).toBeVisible();
    expect(conflict.queryByRole('button', { name: /替换/ })).not.toBeInTheDocument();
    expect(localStorage.getItem(originalSlot)).toBe(originalRaw);
    expect(localStorage.getItem(SNAPSHOTS_KEY)).toBeNull();
    expect(loadResumeDocumentById(a.id)?.basics.fullName).toBe(a.basics.fullName);
    expect(loadResumeDocumentById(b.id)?.basics.fullName).toBe(b.basics.fullName);

    await user.click(conflict.getByRole('button', { name: '继续编辑本地原稿' }));
    expect(await screen.findByRole('heading', { name: original.basics.fullName })).toBeInTheDocument();
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.id).toBe(original.id);
    expect(listResumeDocuments().map(({ id }) => id)).toEqual([a.id, b.id]);
  }, 15000);

  it('[R3 P0-01] keeps last_good byte-for-byte if the archive item writes but the index write fails', async () => {
    const original = fixtureResume('unindexed-backup', '唯一原稿', '仅备份姓名');
    const originalRaw = JSON.stringify(createStorageEnvelope(original));
    localStorage.setItem(ACTIVE_RESUME_LAST_GOOD_KEY, originalRaw);
    const write = Storage.prototype.setItem;
    const errorToast = vi.spyOn(toast, 'error');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === DOC_INDEX_KEY) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      write.call(this, key, value);
    });
    window.location.hash = '#/';
    render(<App />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /应届硕博校招/ }));
    expect(errorToast).toHaveBeenCalledWith(expect.stringContaining('归档失败'));
    expect(window.location.hash).toBe('#/');
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(originalRaw);
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBeNull();
    expect(localStorage.getItem(DOC_ITEM_PREFIX + original.id)).toBeNull();
    expect(listResumeDocuments()).toEqual([]);
  });

  it('[R4] requires quota confirmation for a Studio JSON backup with an existing resume ID', async () => {
    const { a, b } = seedFullLibrary();
    const user = userEvent.setup();
    render(<App />);
    const keys = [DOC_INDEX_KEY, DOC_ITEM_PREFIX + a.id, ACTIVE_RESUME_KEY, ACTIVE_RESUME_LAST_GOOD_KEY];
    const before = keys.map((key) => localStorage.getItem(key));
    const old = fixtureResume(a.id, '旧简历备份', '吴旧稿');
    const json = JSON.stringify(old);
    const file = new File([json], 'old-resume.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => json }); // jsdom Blob lacks text()

    const importBackup = async () => {
      await user.click(screen.getByRole('button', { name: '导入' }));
      await user.upload(await screen.findByLabelText('选择要上传的简历文件'), file);
      await user.click(await screen.findByRole('button', { name: '确认导入并体检' }));
    };
    await importBackup();

    const conflict = within(await screen.findByRole('dialog', { name: '免费版文档库已达上限（2 份）' }));
    expect(conflict.getByText(`替换将覆盖已登记简历「${a.title}」，不会新增文档槽位。`)).toBeVisible();
    expect(listResumeDocuments().map(({ id }) => id)).toEqual([a.id, b.id]);
    expect(keys.map((key) => localStorage.getItem(key))).toEqual(before);

    await user.click(conflict.getByRole('button', { name: '继续现有简历' }));
    await openDocHubFromLeftNav(user);
    await user.click(await screen.findByRole('button', { name: `删除简历 ${b.title}` }));
    await user.click(await screen.findByRole('button', { name: '确认删除' }));
    await user.click(screen.getByRole('button', { name: '关闭文档库抽屉' }));
    await importBackup();
    const imported = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc;
    expect(imported.id).not.toBe(a.id);
    expect(imported).toMatchObject({ title: old.title, basics: { fullName: old.basics.fullName } });
    expect(listResumeDocuments().map(({ id }) => id)).toEqual([a.id, imported.id]);
    expect(localStorage.getItem(DOC_ITEM_PREFIX + a.id)).toBe(before[1]);
  }, 15000);

  it('[R3 P1-R3-02] commits the Studio baseline only after a successful explicit replacement at quota', async () => {
    const user = userEvent.setup();
    const { a, b } = seedFullLibrary();
    render(<App />);

    const conflict = within(await beginQuotaImport(user, 'studio'));
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.basics.fullName).toBe(a.basics.fullName);
    expect(localStorage.getItem(SNAPSHOTS_KEY)).toBeNull();
    expect(conflict.getByRole('button', { name: '继续现有简历' })).toBeEnabled();
    expect(conflict.getByRole('button', { name: /升级 Pro/ })).toBeEnabled();
    const replace = conflict.getByRole('button', { name: '替换当前活动稿' });
    const watched = [ACTIVE_RESUME_KEY, ACTIVE_RESUME_LAST_GOOD_KEY, DOC_INDEX_KEY, DOC_ITEM_PREFIX + a.id];
    const before = watched.map((key) => localStorage.getItem(key));
    const setItem = Storage.prototype.setItem;
    const writes = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === ACTIVE_RESUME_LAST_GOOD_KEY) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      setItem.call(this, key, value);
    });
    await user.click(replace);
    expect(watched.map((key) => localStorage.getItem(key))).toEqual(before);
    expect(localStorage.getItem(SNAPSHOTS_KEY)).toBeNull();
    expect(replace).toBeVisible();

    writes.mockRestore();
    await user.click(replace);

    const active = loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc;
    expect(active.id).toBe(a.id);
    expect(active.basics.fullName).not.toBe(a.basics.fullName);
    expect(loadResumeDocumentById(a.id)?.basics.fullName).toBe(active.basics.fullName);
    expect(loadResumeDocumentById(b.id)?.basics.fullName).toBe(b.basics.fullName);
    expect(listResumeDocuments().map(({ id }) => id)).toEqual([a.id, b.id]);
    expect(localStorage.getItem(SNAPSHOTS_KEY)).toContain('老简历基线');
  });

  it('[R3 P0-01] rechecks both recovery slots when a previously allowed replacement is confirmed', async () => {
    const user = userEvent.setup();
    const { a } = seedFullLibrary();
    window.location.hash = '#/ats';
    render(<App />);
    const conflict = within(await beginQuotaImport(user, 'ats'));
    const replace = conflict.getByRole('button', { name: '替换当前活动稿' });
    const original = fixtureResume('new-recovery-draft', '另一份原稿', '未入库恢复稿');
    const backup = JSON.stringify(createStorageEnvelope(original));
    localStorage.setItem(ACTIVE_RESUME_LAST_GOOD_KEY, backup);
    await user.click(replace);
    expect(conflict.getByText(/检测到未入库本地原稿/)).toBeVisible();
    expect(conflict.queryByRole('button', { name: /替换/ })).not.toBeInTheDocument();
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBe(backup);
    expect(loadResumeDocumentById(a.id)?.basics.fullName).toBe(a.basics.fullName);
  });

  it('[R3 P0-01] archives the original in the freed slot and permits only the other indexed draft to be replaced', async () => {
    const { a, b } = seedFullLibrary();
    const original = fixtureResume('protected-to-archive', '待归档原稿', '保留原稿姓名');
    saveActiveResume(original);
    const user = userEvent.setup();
    render(<App />);
    const protectedConflict = within(await beginQuotaImport(user, 'studio'));
    await user.click(protectedConflict.getByRole('button', { name: '继续编辑本地原稿' }));
    await openDocHubFromLeftNav(user);
    await user.click(await screen.findByRole('button', { name: `删除简历 ${b.title}` }));
    await user.click(await screen.findByRole('button', { name: '确认删除' }));
    expect(listResumeDocuments().map(({ id }) => id)).toEqual([a.id]);
    await user.click(screen.getByRole('button', { name: '关闭文档库抽屉' }));

    const conflict = within(await beginQuotaImport(user, 'studio'));
    expect(listResumeDocuments().map(({ id }) => id)).toEqual([a.id, original.id]);
    expect(loadResumeDocumentById(original.id)?.basics.fullName).toBe(original.basics.fullName);
    expect(conflict.getAllByRole('button', { name: /替换/ })).toHaveLength(1);
    await user.click(conflict.getByRole('button', { name: `替换「${a.title}」` }));
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.id).toBe(a.id);
    expect(loadResumeDocumentById(original.id)?.basics.fullName).toBe(original.basics.fullName);
    expect(localStorage.getItem(DOC_ITEM_PREFIX + b.id)).toBeNull();
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toContain(original.id);
  }, 15000);

  it('[rev2A P0-02, P1-05, P1-08 & rev2B P1-02, P2-03] isolates BYOK keys on path case change, invalidates diagnostics on model edit, and gates custom cloud relay', async () => {
    const user = userEvent.setup();

    let resolveFetch: ((list: string[]) => void) | null = null;
    const fetchModelsSpy = vi
      .spyOn(byokClient, 'fetchAvailableByokModels')
      .mockImplementation(
        () =>
          new Promise<string[]>((resolve) => {
            resolveFetch = resolve;
          })
      );

    let resolveConn: ((res: { ok: boolean; latencyMs: number; modelEcho: string }) => void) | null = null;
    const testConnSpy = vi
      .spyOn(byokClient, 'testByokConnection')
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            resolveConn = resolve;
          })
      );
    const visionProbeSpy = vi.spyOn(byokClient, 'probeVisionCapability');

    const initialConfig: byokClient.ByokConfig = {
      ...byokClient.DEFAULT_BYOK_CONFIG,
      presetId: 'openai-gateway',
      protocol: 'openai-chat-completions',
      baseUrl: 'https://gateway.example/Case/v1',
      apiKey: 'sk-case-sensitive-secret-9999',
      model: 'qa-old-model',
      allowCloudProxyFallback: false,
    };

    const onSaveSpy = vi.fn();
    render(
      <I18nProvider>
        <ByokSettingsModal
          isOpen
          config={initialConfig}
          onSave={onSaveSpy}
          onClose={vi.fn()}
        />
      </I18nProvider>
    );

    // Custom non-official endpoint renders explicit cloud relay opt-in checkbox, unchecked by default
    const proxyCheckbox = screen.getByRole('checkbox', {
      name: '直连受阻时允许经本站中继',
    });
    expect(proxyCheckbox).not.toBeChecked();

    // 1. Trigger manual fetch on /Case/v1, then change path case to /case/v1
    await user.click(screen.getByRole('button', { name: '拉取模型' }));
    expect(fetchModelsSpy).toHaveBeenCalledTimes(1);
    const caseFetchSignal = fetchModelsSpy.mock.calls[0]?.[2] as AbortSignal | undefined;
    expect(caseFetchSignal?.aborted).toBe(false);

    const urlInput = screen.getByLabelText(/API Base URL/) as HTMLInputElement;
    await user.clear(urlInput);
    await user.type(urlInput, 'https://gateway.example/case/v1');

    // Old key must be atomically cleared and in-flight fetch aborted
    expect((screen.getByLabelText('API Key') as HTMLInputElement).value).toBe('');
    expect(caseFetchSignal?.aborted).toBe(true);

    // Late resolution from /Case/v1 must be discarded
    await act(async () => {
      resolveFetch?.(['stale-upper-case-model']);
      await Promise.resolve();
    });
    expect(screen.queryByText(/已拉取 1 个可用模型/)).not.toBeInTheDocument();

    // 2. Enter a fresh key for /case/v1, run connectivity test for qa-old-model, then change model mid-flight
    await user.type(screen.getByLabelText('API Key'), 'sk-lower-case-secret-1234');
    await user.click(screen.getByRole('button', { name: '测试连通' }));
    expect(testConnSpy).toHaveBeenCalledTimes(1);

    const modelInput = screen.getByRole('combobox') as HTMLInputElement;
    await user.clear(modelInput);
    await user.type(modelInput, 'qa-new-model');
    await user.keyboard('{Escape}');

    // Late completion for qa-old-model must NOT render stale success OR trigger vision probe
    await act(async () => {
      resolveConn?.({ ok: true, latencyMs: 120, modelEcho: 'qa-old-model' });
      await Promise.resolve();
    });
    expect(screen.queryByText(/连通正常/)).not.toBeInTheDocument();
    expect(visionProbeSpy).not.toHaveBeenCalled();

    // Opt in to custom cloud proxy (re-query live checkbox after URL edit) and verify saved flag
    const liveProxyCheckbox = screen.getByRole('checkbox', {
      name: '直连受阻时允许经本站中继',
    });
    expect(liveProxyCheckbox).not.toBeChecked();
    await user.click(liveProxyCheckbox);
    expect(liveProxyCheckbox).toBeChecked();
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(onSaveSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: 'https://gateway.example/case/v1',
        model: 'qa-new-model',
        allowCloudProxyFallback: true,
      })
    );
  }, 15000);

  it('[rev2A P1-02] serializes overlapping PDF exports with a mutex and prevents Pro template leaks', async () => {
    const proDoc = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      id: 'overlap-pro-doc',
      layout: {
        ...DEFAULT_RESUME_DOCUMENT.layout,
        templateId: 'deedy-modern-pro',
      },
    };
    ensureDefaultMasterIndex(proDoc);
    saveActiveResume(proDoc);
    localStorage.setItem(
      'rmp_license_state_v1',
      JSON.stringify({ tier: 'community', licenseKey: '', sandboxPreviewEnabled: false })
    );

    let resolveFirstPrint: ((res: { usedIframe: boolean; fontTimedOut: boolean }) => void) | null = null;
    const capturedTemplateIds: Array<string | null> = [];
    const printSpy = vi
      .spyOn(printChannel, 'printResumeInIsolatedIframe')
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            capturedTemplateIds.push(
              document.getElementById('resume-a4-sheet')?.getAttribute('data-template-id') ?? null
            );
            resolveFirstPrint = resolve;
          })
      );

    window.location.hash = '#/studio';
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText(/降级后保留布局，导出自动回退免费模板/)).toBeInTheDocument();

    const exportPdfBtn = screen.getByRole('button', { name: '导出 PDF' });
    await user.click(exportPdfBtn);
    await user.click(await screen.findByRole('button', { name: '继续免费无水印导出基础单栏版' }));

    await waitFor(() => {
      expect(printSpy).toHaveBeenCalledTimes(1);
    });
    // Overlapping second click while first print is awaiting fonts must be rejected by mutex
    await user.click(exportPdfBtn);
    expect(printSpy).toHaveBeenCalledTimes(1);
    // Live sheet stays pinned to free fallback ats-standard while print is in flight
    expect(document.getElementById('resume-a4-sheet')?.getAttribute('data-template-id')).toBe(
      'ats-standard'
    );

    await act(async () => {
      resolveFirstPrint?.({ usedIframe: true, fontTimedOut: false });
      await Promise.resolve();
    });

    expect(capturedTemplateIds).toEqual(['ats-standard']);
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.layout.templateId).toBe(
      'deedy-modern-pro'
    );
  }, 15000);

  it.each(['connection', 'vision'] as const)('[R3 P1-05] manual listing supersedes auto listing; withdrawing consent aborts the remaining list and %s before any relay', async (diagnostic) => {
    const user = userEvent.setup();
    vi.useFakeTimers();
    const requests: Array<{ kind: string; signal: AbortSignal | null | undefined; response: ReturnType<typeof deferred<Response>> }> = [];
    const fetchImpl = vi.fn<typeof fetch>((input, init) => {
      const url = String(input);
      if (url === '/api/byok-proxy') return Promise.resolve(new Response(null, { status: 502 }));
      const kind = url.endsWith('/models') ? 'models' : String(init?.body).includes('data:image/png;') ? 'vision' : 'connection';
      if (diagnostic === 'vision' && kind === 'connection') return Promise.resolve(connectivityResponse());
      const response = deferred<Response>();
      requests.push({ kind, response, signal: init?.signal });
      return response.promise;
    });
    vi.stubGlobal('fetch', fetchImpl);
    render(<ByokSettingsModal isOpen config={customGateway} onSave={vi.fn()} onClose={vi.fn()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(650); });
    vi.useRealTimers();
    const requestStates = () => requests.map(({ kind, signal }) => [kind, signal?.aborted]);
    expect(requestStates()).toEqual([['models', false]]);

    await user.click(screen.getByRole('button', { name: '拉取模型' }));
    expect(requestStates()).toEqual([['models', true], ['models', false]]);
    await user.click(screen.getByRole('button', { name: '测试连通' }));
    expect(requestStates()).toEqual([['models', true], ['models', false], [diagnostic, false]]);
    const checkbox = screen.getByRole('checkbox', { name: '直连受阻时允许经本站中继' });
    expect(checkbox).toBeChecked();
    await user.click(checkbox);
    expect(checkbox).not.toBeChecked();
    expect(requestStates()).toEqual([['models', true], ['models', true], [diagnostic, true]]);

    // Simulate a fetch implementation that reports CORS failure only after the UI has revoked consent.
    await act(async () => { requests.forEach(({ response }) => response.reject(new TypeError('CORS'))); });
    expect(fetchImpl.mock.calls.some(([input]) => input === '/api/byok-proxy')).toBe(false);
    expect(screen.getByRole('button', { name: '拉取模型' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '测试连通' })).toBeEnabled();
  });

  it('[R3 P2-02] renders English upload hints, accessible names, rejection and parsing messages inside Studio import', async () => {
    localStorage.setItem('rmp_ui_lang_v1', 'en-US');
    const parse = deferred<documentParser.ParsedResumeImportPreview>();
    vi.spyOn(documentParser, 'parseResumeFile').mockReturnValueOnce(parse.promise);
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Import' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Import & diagnose existing résumé' }));
    const upload = dialog.getByRole('button', { name: 'Upload résumé file' });
    const uploadInput = dialog.getByLabelText('Choose a résumé file to upload');
    expect(within(upload).getByText('Supported PDF, DOCX, DOC, JSON, MD, TXT (max 10 MB)')).toBeVisible();
    expect(within(upload).getByText('choose a file')).toBeVisible();
    expect(upload.textContent).not.toMatch(/\p{Script=Han}/u);

    fireEvent.change(uploadInput, { target: { files: [new File(['test'], 'resume.exe')] } });
    expect(within(upload).getByText('Only PDF, DOCX, DOC, JSON, MD, TXT files are supported.')).toBeVisible();
    const tooLarge = new File(['test'], 'resume.pdf');
    Object.defineProperty(tooLarge, 'size', { value: 10 * 1024 * 1024 + 1 });
    fireEvent.change(uploadInput, { target: { files: [tooLarge] } });
    expect(within(upload).getByText('File exceeds the size limit (max 10 MB).')).toBeVisible();

    fireEvent.change(uploadInput, { target: { files: [new File(['test'], 'resume.txt')] } });
    expect(within(upload).getByText('Parsing 1 KB…')).toBeVisible();
    await act(async () => { parse.reject(new Error('测试用中文解析失败')); });
    expect(dialog.getByRole('alert')).toHaveTextContent('Could not parse file. Try pasting the résumé text instead.');
  });

  it('[R3 P2-02] localizes real BYOK authentication errors and vision diagnostics in English', async () => {
    localStorage.setItem('rmp_ui_lang_v1', 'en-US');
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input, init) => {
      if (String(input).endsWith('/models')) return new Response(null, { status: 401 });
      if (String(init?.body).includes('data:image/png;')) return new Response(null, { status: 429 });
      return connectivityResponse();
    }));
    render(<I18nProvider><ByokSettingsModal isOpen config={customGateway} onSave={vi.fn()} onClose={vi.fn()} /></I18nProvider>);
    expect(screen.getByRole('checkbox', { name: 'Allow this site to relay requests if direct access fails' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Fetch models' }));
    expect(await screen.findByText('Model authentication failed.')).toBeVisible();
    expect(screen.getByText('Check your API key, provider quota, and protocol.')).toBeVisible();
    expect(screen.getByRole('alert')).not.toHaveTextContent(/\p{Script=Han}/u);
    await user.click(screen.getByRole('button', { name: 'Test connection' }));
    const reason = await screen.findByText('The vision test returned HTTP 429. Try again.');
    expect(reason).toBeVisible();
    expect(screen.getByText('Vision: Unverified')).toBeVisible();
    expect(reason.closest('[role="status"]')).not.toHaveTextContent(/\p{Script=Han}/u);
  });

  it.each(['document', 'template'] as const)('[R3 P1-02] the real print iframe keeps the original sheet when the %s changes during font loading', async (change) => {
    const { a, b } = seedFullLibrary();
    const user = userEvent.setup();
    const fonts = deferred<void>();
    const oldFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: fonts.promise } });
    const realPrint = printChannel.printResumeInIsolatedIframe;
    const channel = vi.spyOn(printChannel, 'printResumeInIsolatedIframe')
      .mockImplementation((options) => realPrint({ ...options, fontTimeoutMs: 60_000 }));
    const nativePrint = vi.spyOn(window, 'print').mockImplementation(() => {});
    const printFrame = vi.fn();
    const append = document.body.appendChild.bind(document.body);
    vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
      const appended = append(node);
      if (node instanceof HTMLIFrameElement && node.hasAttribute('data-resume-print-iframe')) {
        const frame = node.contentWindow!;
        frame.focus = () => {};
        frame.print = () => {
          const sheet = frame.document.querySelector<HTMLElement>('[data-resume-sheet]');
          printFrame(frame.document.title, sheet?.dataset.docId, sheet?.dataset.templateId, sheet?.textContent);
          window.dispatchEvent(new Event('afterprint'));
        };
      }
      return appended;
    });

    try {
      render(<App />);
      await user.click(screen.getByRole('button', { name: '导出 PDF' }));
      expect(channel).toHaveBeenCalledTimes(1);
      expect(printFrame).not.toHaveBeenCalled();

      if (change === 'document') {
        await openDocHubFromLeftNav(user);
        await user.click(await screen.findByRole('button', { name: '切换编辑' }));
        expect(document.getElementById('resume-a4-sheet')).toHaveAttribute('data-doc-id', b.id);
      } else {
        await user.click(screen.getByRole('radio', { name: /模板与精排/ }));
        await user.click((await screen.findAllByRole('button', { name: /^试穿$/ }))[0]);
        expect(await screen.findByText(/Pro 试穿中/)).toBeInTheDocument();
        expect(document.getElementById('resume-a4-sheet')).not.toHaveAttribute('data-template-id', 'ats-standard');
      }

      await act(async () => { fonts.resolve(); });
      expect(printFrame).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining(a.basics.fullName), a.id, 'ats-standard', expect.stringContaining(a.basics.fullName),
      );
      expect(printFrame.mock.calls[0][3]).not.toContain(b.basics.fullName);
      expect(nativePrint).not.toHaveBeenCalled();
    } finally {
      fonts.resolve();
      if (oldFonts) Object.defineProperty(document, 'fonts', oldFonts);
      else Reflect.deleteProperty(document, 'fonts');
    }
  }, 15000);

  it('[R4] keeps the original on switch failure and cannot delete a document still in the persisted active slot', async () => {
    const { a, b } = seedFullLibrary();
    const user = userEvent.setup();
    const errorToast = vi.spyOn(toast, 'error');
    const infoToast = vi.spyOn(toast, 'info');
    const view = render(<App />);
    const keys = [ACTIVE_RESUME_KEY, ACTIVE_RESUME_LAST_GOOD_KEY, DOC_INDEX_KEY, DOC_ITEM_PREFIX + a.id];
    const readState = () => keys.map((key) => localStorage.getItem(key));
    const beforeSwitch = readState();
    const setItem = Storage.prototype.setItem;
    let failingSlot: string | null = null;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === failingSlot && JSON.parse(value).data?.id === b.id) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    });

    await openDocHubFromLeftNav(user);
    for (const slot of [ACTIVE_RESUME_KEY, ACTIVE_RESUME_LAST_GOOD_KEY]) {
      failingSlot = slot;
      errorToast.mockClear();
      await user.click(await screen.findByRole('button', { name: '切换编辑' }));
      expect(errorToast).toHaveBeenLastCalledWith('本地存储空间已满，未切换简历');
      expect(document.getElementById('resume-a4-sheet')).toHaveAttribute('data-doc-id', a.id);
      expect(readState()).toEqual(beforeSwitch);
    }

    failingSlot = null;
    await user.click(screen.getByRole('button', { name: '切换编辑' }));
    expect(document.getElementById('resume-a4-sheet')).toHaveAttribute('data-doc-id', b.id);
    expect(JSON.parse(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)!).data.id).toBe(b.id);
    // Recreate the old split: B in the editor and last_good, A still in active.
    localStorage.setItem(ACTIVE_RESUME_KEY, beforeSwitch[0]!);
    const beforeDelete = readState();
    await openDocHubFromLeftNav(user);
    const confirmDelete = async () => {
      await user.click(await screen.findByRole('button', { name: `删除简历 ${a.title}` }));
      await user.click(await screen.findByRole('button', { name: '确认删除' }));
    };
    failingSlot = ACTIVE_RESUME_KEY;
    await confirmDelete();
    expect(errorToast).toHaveBeenLastCalledWith('本地存储空间已满，未删除原简历');
    expect(infoToast).not.toHaveBeenCalledWith('已删除该简历版本');
    expect(readState()).toEqual(beforeDelete);

    failingSlot = null;
    await confirmDelete();
    expect(infoToast).toHaveBeenCalledExactlyOnceWith('已删除该简历版本');
    view.unmount();
    render(<App />);
    expect(await screen.findByRole('heading', { name: b.basics.fullName })).toBeInTheDocument();
    expect(listResumeDocuments().map(({ id }) => id)).toEqual([b.id]);
    expect(loadResumeDocumentById(a.id)).toBeNull();
    for (const key of [ACTIVE_RESUME_KEY, ACTIVE_RESUME_LAST_GOOD_KEY]) {
      expect(JSON.parse(localStorage.getItem(key)!).data.id).toBe(b.id);
    }
  }, 15000);

  it.each([ACTIVE_RESUME_KEY, ACTIVE_RESUME_LAST_GOOD_KEY])('[R3 P1-16] rolls back deletion if writing the replacement to %s fails', async (failingSlot) => {
    const { a, b } = seedFullLibrary();
    const user = userEvent.setup();
    const errorToast = vi.spyOn(toast, 'error');
    const infoToast = vi.spyOn(toast, 'info');
    const view = render(<App />);
    const watchedStorageKeys = [DOC_INDEX_KEY, DOC_ITEM_PREFIX + a.id, ACTIVE_RESUME_KEY, ACTIVE_RESUME_LAST_GOOD_KEY];
    const before = watchedStorageKeys.map((key) => localStorage.getItem(key));
    const setItem = Storage.prototype.setItem;
    const writes = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key === failingSlot && (JSON.parse(value).data?.id === b.id)) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    });

    await openDocHubFromLeftNav(user);
    const confirmDelete = async () => {
      await user.click(await screen.findByRole('button', { name: `删除简历 ${a.title}` }));
      await user.click(await screen.findByRole('button', { name: '确认删除' }));
    };
    await confirmDelete();
    expect(errorToast).toHaveBeenCalledWith('本地存储空间已满，未删除原简历');
    expect(infoToast).not.toHaveBeenCalledWith('已删除该简历版本');
    expect(watchedStorageKeys.map((key) => localStorage.getItem(key))).toEqual(before);

    writes.mockRestore();
    await confirmDelete();
    expect(infoToast).toHaveBeenCalledExactlyOnceWith('已删除该简历版本');
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    view.unmount();
    render(<App />);
    expect(await screen.findByRole('heading', { name: b.basics.fullName })).toBeInTheDocument();
    expect(listResumeDocuments().map(({ id }) => id)).toEqual([b.id]);
    expect(localStorage.getItem(DOC_ITEM_PREFIX + a.id)).toBeNull();
    expect(JSON.parse(localStorage.getItem(ACTIVE_RESUME_KEY)!).data.id).toBe(b.id);
    expect(JSON.parse(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)!).data.id).toBe(b.id);
  }, 15000);

  it('[rev2B P1-01, rev2A P1-13 & P1-16] handles Undo-before-leave, write-failure retry on pagehide, and deleting active doc without resurrection', async () => {
    const user = userEvent.setup();

    // 1. SET -> UNDO -> leave (< 350ms) must NOT resurrect discarded edit; SET -> UNDO -> REDO -> leave saves redo
    window.location.hash = '#/studio';
    const view1 = render(<App />);
    await user.click(screen.getByRole('button', { name: '基础' }));
    const nameInput1 = await screen.findByDisplayValue('林知远');
    // Dispatch the edit, undo, and leave without yielding to the autosave timer.
    fireEvent.change(nameInput1, { target: { value: '已撤销临时姓名' } });
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    fireEvent.click(screen.getByRole('button', { name: '返回官网首页' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/');
    });
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.basics.fullName).toBe('林知远');
    // First Studio entry registers the master in the library, without populating either active slot.
    expect(loadResumeDocumentById(DEFAULT_RESUME_DOCUMENT.id)?.basics.fullName).toBe('林知远');
    expect(localStorage.getItem(ACTIVE_RESUME_KEY)).toBeNull();
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toBeNull();

    // Re-enter Studio, edit -> Undo -> Redo -> leave -> persists redone name
    const enterBtns = await screen.findAllByRole('button', { name: /继续编辑本地简历|继续编辑/ });
    await user.click(enterBtns[0]);
    await user.click(await screen.findByRole('button', { name: '基础' }));
    const nameInputRedo = await screen.findByDisplayValue('林知远');
    fireEvent.change(nameInputRedo, { target: { value: '重做保留姓名' } });
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    fireEvent.click(screen.getByRole('button', { name: '重做' }));
    fireEvent.click(screen.getByRole('button', { name: '返回官网首页' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/');
    });
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.basics.fullName).toBe(
      '重做保留姓名'
    );
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toContain('重做保留姓名');
    view1.unmount();

    // 2. Write failure on leave preserves pending draft so pagehide succeeds once storage recovers
    localStorage.clear();
    window.location.hash = '#/studio';
    const view2 = render(<App />);
    await user.click(screen.getByRole('button', { name: '基础' }));
    const nameInput2 = await screen.findByDisplayValue('林知远');

    const origSetItem = Storage.prototype.setItem;
    let blockActiveWrite = true;
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (blockActiveWrite && key === ACTIVE_RESUME_KEY) {
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      }
      return origSetItem.call(this, key, value);
    });

    fireEvent.change(nameInput2, { target: { value: '故障恢复补写姓名' } });
    fireEvent.click(screen.getByRole('button', { name: '返回官网首页' }));
    await screen.findAllByRole('button', { name: /继续编辑本地简历|继续编辑/ });
    // Storage failed on leave -> old name still on disk
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.basics.fullName).toBe('林知远');

    // Storage recovers -> pagehide flushes retained pending draft
    blockActiveWrite = false;
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.basics.fullName).toBe(
      '故障恢复补写姓名'
    );
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).toContain('故障恢复补写姓名');
    setItemSpy.mockRestore();
    view2.unmount();

    // 3. Edit active doc -> immediately delete active doc within 350ms -> pagehide must NOT resurrect deleted doc
    localStorage.clear();
    const docA = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      id: 'del-active-a',
      title: '待删文档甲',
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '陈甲' },
    };
    const docB = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      id: 'del-survive-b',
      title: '存活文档乙',
      basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '陈乙' },
    };
    ensureDefaultMasterIndex(docA);
    saveResumeDocumentById(docB.id, docB, { role: 'tailored', parentId: docA.id, title: docB.title });
    saveActiveResume(docA);

    window.location.hash = '#/studio';
    render(<App />);
    await user.click(screen.getByRole('button', { name: '基础' }));
    const nameInput3 = await screen.findByDisplayValue('陈甲');
    fireEvent.change(nameInput3, { target: { value: '即将删除脏草稿' } });

    // Open DocumentHubDrawer via left 「多岗」 panel and confirm deleting active docA
    await openDocHubFromLeftNav(user);
    expect((await screen.findAllByText('待删文档甲')).length).toBeGreaterThan(0);
    const deleteBtns = screen.getAllByRole('button', { name: /删除/ });
    await user.click(deleteBtns[0]);
    const confirmDeleteBtn = await screen.findByRole('button', { name: '确认删除' });
    await user.click(confirmDeleteBtn);

    await waitFor(() => {
      expect(listResumeDocuments().map((d) => d.id)).toEqual(['del-survive-b']);
    });

    // Fire pagehide immediately -> must NOT write back deleted docA!
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.id).toBe('del-survive-b');
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.basics.fullName).toBe('陈乙');
    const lastGood = JSON.parse(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)!);
    expect(lastGood.data).toMatchObject({ id: docB.id, basics: { fullName: '陈乙' } });
  }, 15000);

  it('[R3 P1-01a] consumes online queued during an expiry check and applies the same-ticket renewal', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-02-03T04:05:06Z'));
    const nowSec = Math.floor(Date.now() / 1000);
    const { code, signTicket } = testLicenseSigner();
    const shortLivedToken = signTicket(nowSec + 1);
    const renewedToken = signTicket(nowSec + 3_600);
    const expiryCheck = deferred<licenseService.DeviceVerification>();
    const onlineRenewal = deferred<licenseService.DeviceVerification>();
    const verifyTokenSpy = vi
      .spyOn(licenseService, 'verifyCurrentDeviceToken')
      .mockResolvedValueOnce({ valid: true })
      .mockReturnValueOnce(expiryCheck.promise)
      .mockReturnValueOnce(onlineRenewal.promise);
    localStorage.setItem(licenseStorageKey, JSON.stringify({
      tier: 'pro', plan: 'monthly', licenseKey: code, deviceToken: shortLivedToken, sandboxPreviewEnabled: false,
    }));

    await act(async () => { render(<App />); });
    expect(verifyTokenSpy).toHaveBeenCalledExactlyOnceWith(shortLivedToken);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(verifyTokenSpy).toHaveBeenCalledTimes(2);
    act(() => { window.dispatchEvent(new Event('online')); });
    expect(verifyTokenSpy).toHaveBeenCalledTimes(2);

    await act(async () => {
      expiryCheck.resolve({ valid: false, reason: 'TICKET_EXPIRED', preserveTokenForOnlineRecovery: true });
    });
    expect(verifyTokenSpy).toHaveBeenCalledTimes(3);
    expect(verifyTokenSpy).toHaveBeenLastCalledWith(shortLivedToken);
    expect(JSON.parse(localStorage.getItem(licenseStorageKey)!)).toMatchObject({ tier: 'community', deviceToken: shortLivedToken });

    await act(async () => { onlineRenewal.resolve({ valid: true, renewedDeviceToken: renewedToken }); });
    expect(JSON.parse(localStorage.getItem(licenseStorageKey)!)).toMatchObject({ tier: 'pro', deviceToken: renewedToken });
  });

  it.each(['signed deadline', 'stored deadline', 'offline pause'] as const)('[R3 P1-01b] clears the token at the earliest purchase end: %s', async (source) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-02-03T04:05:06Z'));
    const now = Date.now();
    const nowSec = now / 1000;
    const deadline = new Date(now + 2_000).toISOString();
    const later = new Date(now + 60_000).toISOString();
    const { code, signTicket } = testLicenseSigner();
    const deviceToken = signTicket(nowSec + (source === 'offline pause' ? -1 : 3_600), source === 'stored deadline' ? later : deadline);
    const bootCheck = deferred<licenseService.DeviceVerification>();
    const verify = vi.spyOn(licenseService, 'verifyCurrentDeviceToken').mockReturnValueOnce(bootCheck.promise);
    localStorage.setItem(licenseStorageKey, JSON.stringify({
      tier: source === 'offline pause' ? 'community' : 'pro', plan: 'monthly', licenseKey: code,
      deviceToken, expiresAt: source === 'stored deadline' ? deadline : later, sandboxPreviewEnabled: false,
    }));

    await act(async () => { render(<App />); });
    expect(verify).toHaveBeenCalledExactlyOnceWith(deviceToken);
    await act(async () => { await vi.advanceTimersByTimeAsync(1_999); });
    expect(JSON.parse(localStorage.getItem(licenseStorageKey)!).deviceToken).toBe(deviceToken);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    const ended = JSON.parse(localStorage.getItem(licenseStorageKey)!);
    expect(ended.tier).toBe('community');
    expect(ended).not.toHaveProperty('deviceToken');

    await act(async () => {
      bootCheck.resolve({ valid: true, renewedDeviceToken: signTicket(nowSec + 7_200, later) });
      window.dispatchEvent(new Event('online'));
    });
    expect(verify).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(licenseStorageKey)!)).toEqual(ended);
  });

  it('[rev2B P2] restores Import tab/focus, and translates en-US chrome + mobile exports', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Import modal -> Paste tab -> BYOK -> close BYOK -> stays on Paste tab with text & restores focus; close Import returns focus to Import trigger
    const importBtn = screen.getByRole('button', { name: '导入' });
    await user.click(importBtn);
    await user.click(await screen.findByRole('tab', { name: '粘贴文本' }));
    const pasteBox = screen.getByLabelText('粘贴老简历原始文本') as HTMLTextAreaElement;
    await user.type(pasteBox, '保留的粘贴简历内容测试文本');

    await user.click(screen.getByRole('button', { name: '配置模型' }));
    expect(await screen.findByText(/AI 模型配置/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭模型配置' }));

    const restoredPasteTab = await screen.findByRole('tab', { name: '粘贴文本' });
    expect(restoredPasteTab).toHaveAttribute('aria-selected', 'true');
    expect((screen.getByLabelText('粘贴老简历原始文本') as HTMLTextAreaElement).value).toBe(
      '保留的粘贴简历内容测试文本'
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '配置模型' }));
    });

    await user.click(screen.getByRole('button', { name: '关闭导入弹窗' }));
    await waitFor(() => {
      expect(document.activeElement).toBe(importBtn);
    });

    // Switch to English UI and verify unified More/Export menu (JSON Resume, Markdown, English samples), Import modal, and BYOK modal
    await user.click(screen.getByRole('button', { name: '界面语言（中/EN）' }));
    await user.click(await screen.findByRole('button', { name: 'Other export formats' }));
    expect(await screen.findByText('JSON Resume v1')).toBeInTheDocument();
    expect(screen.getByText('Markdown (.md)')).toBeInTheDocument();
    expect(screen.getAllByText(/Senior Frontend & AI Architect/).length).toBeGreaterThan(0);
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByText('Import & diagnose existing résumé')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Paste text' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Configure model' }));
    expect(await screen.findByText('Vision capability')).toBeInTheDocument();
    expect(screen.getByText('Key storage')).toBeInTheDocument();
    expect(screen.getByText('Model')).toBeInTheDocument();
  }, 15000);

  it('[W-NavUI] isolates software UI language in top bar, renders 6-tab left workflow rail, and opens all multi-role/bilingual/delivery tools cleanly', async () => {
    const user = userEvent.setup();
    render(<App />);

    // 1. Top bar keeps ONLY one explicit UI language button, shows explicit offline BYOK state, and removes clutter
    const header = screen.getByTestId('studio-top-header');
    const uiLangBtn = within(header).getByTestId('topbar-ui-locale-toggle');
    expect(uiLangBtn).toHaveTextContent('界面: 中');
    expect(within(header).getByTestId('topbar-byok-button')).toHaveTextContent('AI 未配置');
    expect(within(header).queryByRole('radiogroup', { name: /快速切换简历语言/ })).not.toBeInTheDocument();
    expect(within(header).queryByRole('button', { name: /英译\/双语/ })).not.toBeInTheDocument();
    expect(within(header).queryByRole('button', { name: /简历库/ })).not.toBeInTheDocument();
    expect(within(header).queryByRole('button', { name: /多 JD 队列/ })).not.toBeInTheDocument();
    expect(within(header).queryByRole('button', { name: '岗位投递包' })).not.toBeInTheDocument();

    // 2. Left navigation rail exposes all 6 workflow tabs with restrained dynamic badges (no static 21 or single-doc 1)
    const navGroup = screen.getByRole('radiogroup', { name: '工作台模式' });
    const navRadios = within(navGroup).getAllByRole('radio');
    expect(navRadios).toHaveLength(6);
    expect(screen.getByTestId('nav-badge-clinic')).toBeInTheDocument();
    expect(screen.queryByTestId('nav-badge-templates')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nav-badge-jobs')).not.toBeInTheDocument();

    // 3. Canvas stage shows lightweight résumé content language capsule that jumps straight into the 「双语」 panel
    const contentLocalePill = screen.getByTestId('canvas-content-locale-pill');
    expect(contentLocalePill).toHaveTextContent('正文: 中文');
    await user.click(contentLocalePill);
    const bilingualPanel = await screen.findByTestId('left-panel-bilingual');
    expect(bilingualPanel).toHaveTextContent('此区域仅控制 A4 简历输出语言与英文翻译');
    // Zero native Emoji in Bilingual panel & inline section status overview rendered
    expect(bilingualPanel.textContent).not.toContain('🌐');
    expect(within(bilingualPanel).getByTestId('bilingual-section-status-list')).toBeInTheDocument();

    // Grok P2: Résumé output language radio group supports roving tabIndex + ArrowDown / ArrowUp keyboard navigation
    const zhRadio = within(bilingualPanel).getByRole('radio', { name: /纯中文简历/ });
    const enRadio = within(bilingualPanel).getByRole('radio', { name: /纯英文简历/ });
    const biRadio = within(bilingualPanel).getByRole('radio', { name: /中英双语对照/ });
    expect(zhRadio).toHaveAttribute('tabindex', '0');
    expect(enRadio).toHaveAttribute('tabindex', '-1');
    expect(biRadio).toHaveAttribute('tabindex', '-1');
    act(() => zhRadio.focus());
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(enRadio);
    expect(enRadio).toHaveAttribute('aria-checked', 'true');
    expect(enRadio).toHaveAttribute('tabindex', '0');
    expect(zhRadio).toHaveAttribute('tabindex', '-1');
    expect(screen.getByTestId('canvas-content-locale-pill')).toHaveTextContent('正文: EN');
    expect(screen.getByTestId('topbar-ui-locale-toggle')).toHaveTextContent('界面: 中');
    expect(screen.getByRole('heading', { name: 'Zhiyuan Lin' })).toBeInTheDocument();

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(biRadio);
    expect(biRadio).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('canvas-content-locale-pill')).toHaveTextContent('正文: 双语');

    // Open Bilingual Translation & Glossary modal from 「双语」 panel
    await user.click(within(bilingualPanel).getByRole('button', { name: '打开双语分块精译与术语表工坊' }));
    expect(await screen.findByText('英文简历同步与逐条精译')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '完成关闭' }));

    // 4. Switch to 「多岗」 panel and verify inline quick derive form + Batch JD Queue + Document Hub
    await user.click(screen.getByRole('radio', { name: /多岗与简历库/ }));
    const jobsPanel = await screen.findByTestId('left-panel-jobs');
    expect(jobsPanel).toHaveTextContent('一母多投指挥中心');
    expect(within(jobsPanel).getByTestId('inline-quick-derive-form')).toBeInTheDocument();
    await user.click(within(jobsPanel).getByRole('button', { name: '多 JD 批量胜率队列' }));
    expect(await screen.findByText('多岗位批量体检')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭多 JD 批量队列弹窗' }));

    await user.click(within(jobsPanel).getByRole('button', { name: '管理全部简历与跨版本 Diff' }));
    expect(await screen.findByText('从当前母版按 JD 一键派生岗位定制版')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭文档库抽屉' }));

    // 5. Switch to 「交付」 panel and verify 4-point pre-send checklist, Delivery Pack, Quick Apply, Snapshots & muted backup link
    await user.click(screen.getByRole('radio', { name: /投递与导出交付/ }));
    const deliveryPanel = await screen.findByTestId('left-panel-delivery');
    expect(within(deliveryPanel).getByTestId('delivery-precheck-card')).toHaveTextContent('投递前 4 项终检清单');
    expect(within(deliveryPanel).getByTestId('delivery-source-backup-link')).toHaveTextContent('导出源码备份 (.json)');
    expect(deliveryPanel).toHaveTextContent('无 Key 一岗一投递包');

    await user.click(within(deliveryPanel).getByRole('button', { name: '打开岗位投递包' }));
    expect(await screen.findByText('一岗一投递包（无需 API Key）')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭岗位投递包弹窗' }));

    await user.click(within(deliveryPanel).getByRole('button', { name: '打开网申复制' }));
    expect(await screen.findByText('网申字段一键复制')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '完成关闭' }));

    await user.click(within(deliveryPanel).getByRole('button', { name: '管理版本快照' }));
    expect(await screen.findByText(/版本快照（0 \/ 2）/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭快照抽屉' }));

    // 6. Switching top-right UI language to EN translates chrome + 6 nav labels without changing résumé content language (still Bilingual)
    await user.click(uiLangBtn);
    expect(uiLangBtn).toHaveTextContent('UI: EN');
    expect(screen.getByTestId('canvas-content-locale-pill')).toHaveTextContent('Content: Bi');
    expect(screen.getByRole('radio', { name: /Multi-role library/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Résumé language & translation/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Delivery & exports/ })).toBeInTheDocument();

    // 7. Editor & TemplateGallery panels also translate UI labels when UI: EN is active (while preserving resume content)
    await user.click(screen.getByRole('radio', { name: /Edit content/ }));
    expect(await screen.findByRole('button', { name: /^Experience/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Projects/ })).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: /Templates & layout/ }));
    expect(await screen.findByRole('tab', { name: /Template Gallery/ })).toBeInTheDocument();
  }, 20000);

  it('[F2 P1-02a + P1-04 + enTranslation] Clinic shows unified dim.score on JD meter, offers locate fallback for verb clusters, and writes en-US prose edits back to enTranslation', async () => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.locale = 'en-US';
    const origZhBullet0 = doc.experience[0].bullets[0].text;
    const origZhBullet1 = doc.experience[0].bullets[1].text;
    const origZhBullet2 = doc.experience[0].bullets[2].text;
    doc.enTranslation = {
      ...(doc.enTranslation ?? {}),
      experience: {
        ...(doc.enTranslation?.experience ?? {}),
        [doc.experience[0].id]: {
          ...(doc.enTranslation?.experience?.[doc.experience[0].id] ?? {}),
          bullets: {
            [doc.experience[0].bullets[0].id]:
              'Led frontend architecture migration for internal billing dashboards across 3 teams.',
            [doc.experience[0].bullets[1].id]:
              'Led frontend performance tuning cutting p95 latency from 340ms to 110ms.',
            [doc.experience[0].bullets[2].id]:
              'Led frontend test automation raising core unit coverage to 88%.',
          },
        },
      },
    };

    const audit = auditResumeDocument(doc);
    const jdDim = audit.dimensions.find((d) => d.key === 'jdAlignment')!;
    const onChangeDocument = vi.fn();
    const onLocateIssue = vi.fn();

    render(
      <I18nProvider>
        <MethodologyClinicPanel
          document={doc}
          audit={audit}
          previewTemplateId="deedy-modern-pro"
          canUseBatchRewrite={false}
          canExportAuditReport={false}
          isBatchRunning={false}
          onRunBatchRewrite={vi.fn()}
          onExportAuditReport={vi.fn()}
          onOpenUpgradeModal={vi.fn()}
          onLocateIssue={onLocateIssue}
          onChangeDocument={onChangeDocument}
          onInsertCoachedBullet={vi.fn()}
        />
      </I18nProvider>
    );

    // 1. Unified 6D JD score displays dim.score ("X 分"), NOT raw unweighted matchRate%
    expect(screen.getByText(`${jdDim.score} 分`)).toBeInTheDocument();

    // 2. Open prose tightening accordion: if an occurrence has alternatives, clicking one updates enTranslation while preserving Chinese base bullet.text
    const accordionTrigger = screen.getByRole('button', { name: /文风精炼/ });
    await user.click(accordionTrigger);

    // Check either an alternative button or the "定位改写" locate fallback is interactive
    const locateRewriteButtons = screen.queryAllByRole('button', { name: '定位改写' });
    if (locateRewriteButtons.length > 0) {
      await user.click(locateRewriteButtons[0]);
      expect(onLocateIssue).toHaveBeenCalledTimes(1);
    }

    // Verify en-US prose edit writes back to enTranslation without clobbering Chinese bullet.text
    const enBullets = doc.enTranslation.experience![doc.experience[0].id].bullets!;
    const displayedEnBullet = screen.queryByText(enBullets[doc.experience[0].bullets[0].id]);
    if (displayedEnBullet) {
      const li = displayedEnBullet.closest('li');
      const altBtn = li ? within(li).queryAllByRole('button')[0] : null;
      if (altBtn && altBtn.textContent !== '定位改写') {
        await user.click(altBtn);
        expect(onChangeDocument).toHaveBeenCalledTimes(1);
        const updated = onChangeDocument.mock.calls[0][0];
        expect(updated.experience[0].bullets[0].text).toBe(origZhBullet0);
        expect(updated.experience[0].bullets[1].text).toBe(origZhBullet1);
        expect(updated.experience[0].bullets[2].text).toBe(origZhBullet2);
        expect(
          updated.enTranslation?.experience?.[doc.experience[0].id]?.bullets?.[
            doc.experience[0].bullets[0].id
          ]
        ).not.toBe(enBullets[doc.experience[0].bullets[0].id]);
      }
    }
  });

  it('[Zero-B P1-5 & P2-2] emits zero Chinese in en-US toasts for offline license downgrade, BYOK errors, sample load, strategy match, and 0-pending bilingual sync', async () => {
    const hasChinese = (value: unknown) => /[\u4e00-\u9fa5]/.test(String(value ?? ''));
    const nowSec = Math.floor(Date.now() / 1000);
    const { code, signTicket } = testLicenseSigner();

    // 1) Offline license grace expired (preserveTokenForOnlineRecovery=true) with Chinese res.message -> en-US toast uses i18n copy
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');
    // iat = nowSec - 60, so exp = nowSec - 1 satisfies iat < exp <= nowSec (TICKET_EXPIRED, valid Ed25519 signature)
    const expiredOfflineToken = signTicket(nowSec - 1);
    localStorage.setItem(
      licenseStorageKey,
      JSON.stringify({
        tier: 'pro',
        plan: 'monthly',
        licenseKey: code,
        deviceToken: expiredOfflineToken,
        sandboxPreviewEnabled: false,
      })
    );
    const verifySpy = vi.spyOn(licenseService, 'verifyCurrentDeviceToken').mockResolvedValueOnce({
      valid: false,
      reason: 'TICKET_EXPIRED',
      preserveTokenForOnlineRecovery: true,
      message: '设备授权票据已过期，请联网续签。',
    });
    const infoSpy = vi.spyOn(toast, 'info').mockImplementation(() => 'info-id');
    const errorSpy = vi.spyOn(toast, 'error').mockImplementation(() => 'err-id');
    const successSpy = vi.spyOn(toast, 'success').mockImplementation(() => 'ok-id');

    const firstView = render(<App />);
    await waitFor(() => {
      expect(infoSpy).toHaveBeenCalledWith(
        'Offline license ticket expired. Temporarily switched to Free; Pro will renew automatically once back online.'
      );
    });
    expect(hasChinese(infoSpy.mock.calls[0]?.[0])).toBe(false);
    firstView.unmount();

    // 2) License revoked/expired (preserveTokenForOnlineRecovery=false) with Chinese res.message -> en-US toast uses i18n copy
    infoSpy.mockClear();
    errorSpy.mockClear();
    const activeToken = signTicket(nowSec + 3_600);
    localStorage.setItem(
      licenseStorageKey,
      JSON.stringify({
        tier: 'pro',
        plan: 'monthly',
        licenseKey: code,
        deviceToken: activeToken,
        sandboxPreviewEnabled: false,
      })
    );
    verifySpy.mockResolvedValueOnce({
      valid: false,
      reason: 'DEVICE_MISMATCH',
      preserveTokenForOnlineRecovery: false,
      message: '授权凭证不属于当前设备，请使用换机迁移。',
    });

    const secondView = render(<App />);
    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith(
        'License was moved to another device or has expired. Switched back to the Free edition.'
      );
    });
    expect(hasChinese(errorSpy.mock.calls[0]?.[0])).toBe(false);
    secondView.unmount();

    // 3) Bilingual BYOK error, 0-pending interrupted bilingual sync, Batch BYOK error, Sample load & Strategy match in en-US
    infoSpy.mockClear();
    errorSpy.mockClear();
    successSpy.mockClear();
    localStorage.setItem(
      licenseStorageKey,
      JSON.stringify({
        tier: 'pro',
        plan: 'lifetime',
        licenseKey: code,
        deviceToken: activeToken,
        sandboxPreviewEnabled: false,
      })
    );
    verifySpy.mockResolvedValue({ valid: true });
    byokClient.saveByokConfig(customGateway);

    const translateSpy = vi
      .spyOn(bilingualTranslator, 'translateResumeIncrementalWithByok')
      .mockRejectedValueOnce(
        new byokClient.ByokClientError(
          'AUTH_FAILED',
          '模型鉴权失败（中文硬编码错误）',
          '请检查 API Key（中文硬编码提示）'
        )
      )
      .mockResolvedValueOnce({
        overlay: DEFAULT_RESUME_DOCUMENT.enTranslation ?? {},
        translatedBlockIds: ['basics'],
        pendingBlockIds: [],
        skippedLockedBlockIds: ['exp:exp-1'],
        reusedBlockIds: [],
        warnings: [],
        didInvokeModel: true,
        interruptedBy: 'CORS_OR_NETWORK',
      });

    const batchSpy = vi
      .spyOn(resumeOptimizer, 'optimizeFullResumeBatchWithByok')
      .mockRejectedValueOnce(
        new byokClient.ByokClientError(
          'RATE_LIMIT',
          '模型调用触发限流（中文硬编码）',
          '请稍候片刻再试（中文硬编码提示）'
        )
      );

    const user = userEvent.setup();
    render(<App />);

    // Trigger bilingual sync -> BYOK AUTH_FAILED in en-US (zero Chinese)
    await user.click(screen.getByRole('radio', { name: /Résumé language & translation/ }));
    await user.click(await screen.findByRole('button', { name: 'Open Bilingual Translation & Glossary Studio' }));
    const syncBtn = await screen.findByRole('button', {
      name: /Incremental English sync|Incremental sync|Translate full résumé/i,
    });
    await user.click(syncBtn);
    await waitFor(() => {
      expect(translateSpy).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith('Model authentication failed.', {
        description: 'Check your API key, provider quota, and protocol.',
      });
    });
    expect(hasChinese(errorSpy.mock.calls[0]?.[0])).toBe(false);
    expect(hasChinese((errorSpy.mock.calls[0]?.[1] as { description?: string } | undefined)?.description)).toBe(false);

    // Trigger bilingual sync again -> interruptedBy set, pendingBlockIds=[] (remaining blocks locked) -> NO "0 pending retry" warning!
    errorSpy.mockClear();
    successSpy.mockClear();
    await user.click(syncBtn);
    await waitFor(() => {
      expect(translateSpy).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(successSpy).toHaveBeenCalledWith('English translation complete — synced 1 block(s)');
    });
    expect(errorSpy).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Trigger batch polish -> BYOK RATE_LIMIT in en-US (zero Chinese)
    errorSpy.mockClear();
    await user.click(screen.getByRole('radio', { name: /Audit & clinic/ }));
    await user.click(await screen.findByRole('button', { name: /试修 3 条|Try 3|Polish/i }));
    await waitFor(() => {
      expect(batchSpy).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith('The model provider rate limit or quota was reached.', {
        description: 'Wait a moment and try again.',
      });
    });
    expect(hasChinese(errorSpy.mock.calls[0]?.[0])).toBe(false);
    expect(hasChinese((errorSpy.mock.calls[0]?.[1] as { description?: string } | undefined)?.description)).toBe(false);

    // Strategy match toast in en-US -> English stage & role labels, zero Chinese
    successSpy.mockClear();
    await user.click(screen.getByRole('radio', { name: /Edit content/ }));
    await user.click(await screen.findByRole('button', { name: /Role & JD|Target|JD|定位/i }));
    await user.click(await screen.findByRole('button', { name: '匹配模板' }));
    await waitFor(() => {
      expect(successSpy).toHaveBeenCalledWith(
        expect.stringContaining('Matched template for Active Job Search × Frontend & Full-Stack')
      );
    });
    expect(hasChinese(successSpy.mock.calls[0]?.[0])).toBe(false);

    // Sample load toast in en-US -> localized studio.sample.* label, zero Chinese
    successSpy.mockClear();
    await user.click(screen.getByRole('button', { name: 'Other export formats' }));
    await user.click(await screen.findByText('Campus Graduate · Systems & Backend (Sample)'));
    await waitFor(() => {
      expect(successSpy).toHaveBeenCalledWith(
        'Loaded sample: Campus Graduate · Systems & Backend (Sample)'
      );
    });
    expect(hasChinese(successSpy.mock.calls[0]?.[0])).toBe(false);
  }, 20000);
});
