import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { AppErrorBoundary } from '../components/ErrorBoundary';
import { ByokSettingsModal } from '../components/ByokSettingsModal';
import { BatchJdQueueModal } from '../components/BatchJdQueueModal';
import * as byokClient from '../byok/byokClient';
import * as batchJdQueue from '../methodology/batchJdQueue';
import * as printChannel from '../templates/renderer/printChannel';
import * as licenseService from '../core/licenseService';
import { I18nProvider } from '../core/i18n';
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
  readCorruptBackupRaw,
  saveActiveResume,
  saveResumeDocumentById,
} from '../core/storageRepository';

describe('resumemaker-pro Web Workspace Integration', () => {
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
    localStorage.clear();
    sessionStorage.clear();
    document.documentElement.classList.remove('dark');
    window.location.hash = '';
  });

  it('renders BoardUI workspace with zero Pressable warnings, unlocks Pro, exports audit report, and imports old resume', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const user = userEvent.setup();
    render(<App />);

    // Brand & live A4 sheet rendered
    expect(screen.getByText('简匠')).toBeInTheDocument();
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
    expect(screen.getByText('出版级色板（24）')).toBeInTheDocument();

    // Dual font selectors & master font pairing chips work interactively
    expect(screen.getByRole('button', { name: /标题字体/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /正文字体/ })).toBeInTheDocument();
    const editorialPairingBtn = screen.getByRole('button', { name: '华尔街衬线配现代黑' });
    await user.click(editorialPairingBtn);
    expect(editorialPairingBtn).toHaveAttribute('aria-pressed', 'true');

    // Pro templates are locked in Community mode by default (17 Pro templates) and support live try-on
    const proUnlockButtons = screen.getAllByRole('button', { name: /解锁 Pro/ });
    expect(proUnlockButtons.length).toBe(17);
    const tryOnButtons = screen.getAllByRole('button', { name: /^试穿$/ });
    expect(tryOnButtons.length).toBe(17);
    await user.click(tryOnButtons[0]);
    expect(await screen.findByText(/Pro 试穿中/)).toBeInTheDocument();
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

    // Return to Template Gallery and unlock Pro
    await user.click(tplTab);
    const unlockButtonsAfterFocus = await screen.findAllByRole('button', { name: /解锁 Pro/ });
    await user.click(unlockButtonsAfterFocus[0]);
    expect(await screen.findByText(/升级简匠 Pro/)).toBeInTheDocument();
    expect(screen.getByText('¥8')).toBeInTheDocument();
    expect(screen.getByText('¥28')).toBeInTheDocument();

    const licenseInput = screen.getByLabelText('商业版授权码');
    await user.clear(licenseInput);
    await user.type(licenseInput, 'RMP-PRO-2026-OPEN');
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
  });

  it('preserves corrupt recovery banner under React.StrictMode with single cold backup and avoids overwriting corrupt snapshots on mount', async () => {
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

    render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('检测到上次本地缓存损坏');
    expect(alert).toHaveTextContent('从最近一次完好备份恢复');
    expect(screen.getByRole('heading', { name: '张严选' })).toBeInTheDocument();

    // Primary corrupt payload archived exactly once despite StrictMode double render/effect
    const activeBackups = listCorruptBackups().filter((b) => b.sourceKey === ACTIVE_RESUME_KEY);
    expect(activeBackups).toHaveLength(1);
    expect(readCorruptBackupRaw(activeBackups[0].key)).toBe(brokenPrimary);

    // Mount does not unconditionally overwrite rmp_snapshots_v1
    expect(localStorage.getItem(SNAPSHOTS_KEY)).toBe(brokenSnapshots);
  });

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

    // 1. Open DocumentHubDrawer via top-bar 「简历库」 button
    const hubButton = screen.getByRole('button', { name: /简历库/ });
    await user.click(hubButton);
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

    // 2. Re-open 「简历库」 and verify community edition 2-document cap is active
    await user.click(screen.getByRole('button', { name: /简历库/ }));
    expect(await screen.findByText(/已达当前版本上限（2 \/ 2 份）/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '关闭文档库抽屉' }));

    // 3. Open 「英译/双语」 modal from top bar and verify side-by-side compare + glossary tabs
    await user.click(screen.getByRole('button', { name: /英译\/双语/ }));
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

    // 2. 切换至文档 B，Pro 试穿横幅自动清除
    await user.click(screen.getByRole('button', { name: /简历库/ }));
    expect(await screen.findByText('文档 B · 定向版')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '切换编辑' }));
    expect(await screen.findByRole('heading', { name: '陈文档乙' })).toBeInTheDocument();
    expect(screen.queryByText(/Pro 试穿中/)).not.toBeInTheDocument();

    // 3. 社区版打开「英译/双语」弹窗：未译状态禁止派生，点击同步按钮弹出升级弹窗
    await user.click(screen.getByRole('button', { name: /英译\/双语/ }));
    expect(await screen.findByText('英文简历同步与逐条精译')).toBeInTheDocument();

    const deriveBtn = screen.getByRole('button', { name: '派生独立英文简历' });
    expect(deriveBtn).toBeDisabled();

    const syncBtn = screen.getByRole('button', { name: /一键整份英译/ });
    await user.click(syncBtn);
    expect(await screen.findByText(/升级简匠 Pro/)).toBeInTheDocument();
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

  it('opens BatchJdQueueModal from top bar, runs queue analysis, and derives a tailored document', async () => {
    window.location.hash = '#/studio';
    const user = userEvent.setup();
    render(<App />);

    // Open Batch JD Queue Modal from top bar
    await user.click(screen.getByRole('button', { name: /多 JD 队列/ }));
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
    window.location.hash = '#/ats';
    await act(async () => {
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

    const nameInput = await screen.findByDisplayValue('林知远');
    await user.clear(nameInput);
    await user.type(nameInput, '极速离开不丢稿');

    // Immediately click BrandWordmark (< 350ms) to leave Studio for Landing
    await user.click(screen.getByRole('button', { name: '返回官网首页' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/');
    });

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
    editRadio.focus();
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
    localStorage.setItem(
      ACTIVE_RESUME_LAST_GOOD_KEY,
      JSON.stringify(createStorageEnvelope(origLanding))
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
    view1.unmount();

    // 2. Standalone ATS import with ONLY last_good -> archives original before importing
    localStorage.clear();
    const origAts = buildLastGoodOnlyDoc('last-good-ats-orig', '孙孤本');
    localStorage.setItem(
      ACTIVE_RESUME_LAST_GOOD_KEY,
      JSON.stringify(createStorageEnvelope(origAts))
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

  it('[rev2A P1-10] never creates a 3rd index entry when 2 docs exist alongside an unregistered active doc on Keep or Replace', async () => {
    const user = userEvent.setup();
    const seedFullIndexWithOrphanActive = () => {
      localStorage.clear();
      const doc1 = {
        ...structuredClone(DEFAULT_RESUME_DOCUMENT),
        id: 'full-doc-1',
        title: '母版一号',
        basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '吴母版' },
      };
      const doc2 = {
        ...structuredClone(DEFAULT_RESUME_DOCUMENT),
        id: 'full-doc-2',
        title: '定向二号',
        basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '吴定向' },
      };
      const orphanActive = {
        ...structuredClone(DEFAULT_RESUME_DOCUMENT),
        id: 'orphan-unindexed-active',
        title: '未登记活动稿',
        basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '吴未登记' },
      };
      ensureDefaultMasterIndex(doc1);
      saveResumeDocumentById(doc2.id, doc2, { role: 'tailored', parentId: doc1.id, title: doc2.title });
      saveActiveResume(orphanActive);
      expect(listResumeDocuments()).toHaveLength(2);
    };

    // 1. Keep existing -> enters Studio without Studio boot appending a 3rd entry
    seedFullIndexWithOrphanActive();
    window.location.hash = '#/ats';
    const view1 = render(<App />);
    await user.click(await screen.findByRole('button', { name: /一键加载示例简历 \+ JD/ }));
    const importBtns1 = await screen.findAllByRole('button', { name: /一键带入工作台深度精修/ });
    await user.click(importBtns1[0]);
    expect(await screen.findByText(/免费版文档库已达上限（2 份）/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '继续现有简历' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/studio');
    });
    expect(listResumeDocuments()).toHaveLength(2);
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.basics.fullName).toBe('吴未登记');
    view1.unmount();

    // 2. Replace -> explicitly targets existing indexed doc (定向二号) and keeps library strictly at 2
    seedFullIndexWithOrphanActive();
    window.location.hash = '#/ats';
    render(<App />);
    await user.click(await screen.findByRole('button', { name: /一键加载示例简历 \+ JD/ }));
    const importBtns2 = await screen.findAllByRole('button', { name: /一键带入工作台深度精修/ });
    await user.click(importBtns2[0]);
    const replaceBtn = await screen.findByRole('button', { name: /替换「定向二号」/ });
    await user.click(replaceBtn);

    await waitFor(() => {
      expect(window.location.hash).toBe('#/studio');
    });
    const docsAfterReplace = listResumeDocuments();
    expect(docsAfterReplace).toHaveLength(2);
    expect(docsAfterReplace.map((d) => d.id).sort()).toEqual(['full-doc-1', 'full-doc-2']);
    expect(loadResumeDocumentById('full-doc-2')?.basics.fullName).toBe('林知远');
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
      name: /允许自定义端点在直连跨域失败时使用云中继/,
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
      name: /允许自定义端点在直连跨域失败时使用云中继/,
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

  it('[rev2B P1-01, rev2A P1-13 & P1-16] handles Undo-before-leave, write-failure retry on pagehide, and deleting active doc without resurrection', async () => {
    const user = userEvent.setup();

    // 1. SET -> UNDO -> leave (< 350ms) must NOT resurrect discarded edit; SET -> UNDO -> REDO -> leave saves redo
    window.location.hash = '#/studio';
    const view1 = render(<App />);
    const nameInput1 = await screen.findByDisplayValue('林知远');
    await user.clear(nameInput1);
    await user.type(nameInput1, '已撤销临时姓名');
    await user.click(screen.getByRole('button', { name: '撤销' }));
    await user.click(screen.getByRole('button', { name: '返回官网首页' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/');
    });
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.basics.fullName).toBe('林知远');
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).not.toContain('已撤销临时姓名');

    // Re-enter Studio, edit -> Undo -> Redo -> leave -> persists redone name
    const enterBtns = await screen.findAllByRole('button', { name: /继续编辑本地简历|继续编辑/ });
    await user.click(enterBtns[0]);
    const nameInputRedo = await screen.findByDisplayValue('林知远');
    await user.clear(nameInputRedo);
    await user.type(nameInputRedo, '重做保留姓名');
    await user.click(screen.getByRole('button', { name: '撤销' }));
    await user.click(screen.getByRole('button', { name: '重做' }));
    await user.click(screen.getByRole('button', { name: '返回官网首页' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/');
    });
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.basics.fullName).toBe(
      '重做保留姓名'
    );
    view1.unmount();

    // 2. Write failure on leave preserves pending draft so pagehide succeeds once storage recovers
    localStorage.clear();
    window.location.hash = '#/studio';
    const view2 = render(<App />);
    const nameInput2 = await screen.findByDisplayValue('林知远');
    await user.clear(nameInput2);
    await user.type(nameInput2, '故障恢复补写姓名');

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

    await user.click(screen.getByRole('button', { name: '返回官网首页' }));
    await waitFor(() => {
      expect(window.location.hash).toBe('#/');
    });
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
    const nameInput3 = await screen.findByDisplayValue('陈甲');
    await user.clear(nameInput3);
    await user.type(nameInput3, '即将删除脏草稿');

    // Open DocumentHubDrawer and confirm deleting active docA
    await user.click(screen.getByRole('button', { name: /简历库/ }));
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
    expect(localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY)).not.toContain('即将删除脏草稿');
  }, 15000);

  it('[rev2A P1-01 & rev2B P2] schedules foreground license expiry renewal, preserves token across offline expiry for online recovery, restores Import tab/focus, and translates en-US chrome + mobile exports', async () => {
    const user = userEvent.setup();
    const nowSec = Math.floor(Date.now() / 1000);
    const makeSignedLikeToken = (expSec: number, sig: string) => {
      const payloadJson = JSON.stringify({
        code: 'JJ-PRO-M-SCHED-0001',
        deviceId: licenseService.getOrCreateDeviceId(),
        iat: nowSec - 60,
        exp: expSec,
        alg: 'Ed25519',
        expiresAt: null,
      });
      const b64 = btoa(payloadJson).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      return `${b64}.${sig}`;
    };

    const shortLivedToken = makeSignedLikeToken(nowSec + 1, 'sigInitial');
    const renewedToken = makeSignedLikeToken(nowSec + 7 * 86400, 'sigRenewed');

    const verifyBootSpy = vi
      .spyOn(licenseService, 'verifyBootLicenseState')
      .mockImplementation((state) => state);
    const verifyTokenSpy = vi
      .spyOn(licenseService, 'verifyCurrentDeviceToken')
      // 1st call (boot): valid without immediate rotation
      .mockResolvedValueOnce({ valid: true })
      // 2nd call (scheduled at exp): offline expiry -> downgrade to community, preserve deviceToken
      .mockResolvedValueOnce({
        valid: false,
        reason: 'TICKET_EXPIRED',
        preserveTokenForOnlineRecovery: true,
        message: '离线票据到期',
      })
      // 3rd call (online event): online recovery succeeds with renewed ticket
      .mockResolvedValueOnce({
        valid: true,
        renewedDeviceToken: renewedToken,
      });

    localStorage.setItem(
      'rmp_license_state_v1',
      JSON.stringify({
        tier: 'pro',
        plan: 'monthly',
        licenseKey: 'JJ-PRO-M-SCHED-0001',
        deviceToken: shortLivedToken,
        sandboxPreviewEnabled: false,
      })
    );

    window.location.hash = '#/studio';
    render(<App />);

    // Boot verification runs once
    await waitFor(() => {
      expect(verifyTokenSpy).toHaveBeenCalledTimes(1);
    });

    // Foreground scheduler triggers automatically at expiry (~1s) and pauses Pro while preserving deviceToken
    await waitFor(
      () => {
        expect(verifyTokenSpy).toHaveBeenCalledTimes(2);
        const stored = JSON.parse(localStorage.getItem('rmp_license_state_v1') || '{}');
        expect(stored.tier).toBe('community');
        expect(stored.deviceToken).toBe(shortLivedToken);
      },
      { timeout: 4000 }
    );

    // Network comes back online -> automatic recovery renews ticket and restores Pro
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => {
      expect(verifyTokenSpy).toHaveBeenCalledTimes(3);
      const stored = JSON.parse(localStorage.getItem('rmp_license_state_v1') || '{}');
      expect(stored.tier).toBe('pro');
      expect(stored.deviceToken).toBe(renewedToken);
    });

    verifyBootSpy.mockRestore();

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

    // Switch to English UI and verify More menu (JSON Resume, Markdown, English samples), Import modal, and BYOK modal
    await user.click(screen.getByRole('button', { name: '界面语言（中/EN）' }));
    await user.click(await screen.findByRole('button', { name: 'More workspace actions' }));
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
});
