import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { AppErrorBoundary } from '../components/ErrorBoundary';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import {
  ACTIVE_RESUME_KEY,
  ACTIVE_RESUME_LAST_GOOD_KEY,
  SNAPSHOTS_KEY,
  ensureDefaultMasterIndex,
  listCorruptBackups,
  readCorruptBackupRaw,
  saveActiveResume,
  saveResumeDocumentById,
} from '../core/storageRepository';

describe('resumemaker-pro Web Workspace Integration', () => {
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
    expect(screen.getByText(/方法论造句工坊/)).toBeInTheDocument();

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
    localStorage.clear();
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
    localStorage.clear();
  });

  it('preserves corrupt recovery banner under React.StrictMode with single cold backup and avoids overwriting corrupt snapshots on mount', async () => {
    localStorage.clear();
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
    localStorage.clear();
  });

  it('AppErrorBoundary archives raw active doc and clears both active and last_good slots on reset to prevent crash loops', async () => {
    localStorage.clear();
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
      localStorage.clear();
    }
  });

  it('supports DocumentHubDrawer one-master-many-tailored flow with community cap, EnglishTranslationModal workbench, and new MethodologyClinicPanel tabs', async () => {
    localStorage.clear();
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

    localStorage.clear();
  }, 15000);

  it('clears Pro try-on preview state when switching documents, disables derive before translation, and opens upgrade modal for community AI sync', async () => {
    localStorage.clear();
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

    localStorage.clear();
  }, 15000);
});
