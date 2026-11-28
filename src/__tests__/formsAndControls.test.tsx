import { describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { DEFAULT_RESUME_DOCUMENT, SAMPLE_PRESETS } from '../core/sampleResumes';
import { RESUME_TEMPLATES } from '../templates/templateCatalog';
import type { ResumeDocument } from '../core/resumeSchema';
import { auditResumeDocument } from '../methodology/resumeAuditEngine';
import { I18nProvider } from '../core/i18n';
import { BrandWordmark } from '../components/BrandMark';
import { BasicsSection } from '../components/editor/BasicsSection';
import { SkillsEducationSection } from '../components/editor/SkillsEducationSection';
import { CascaderField } from '../components/form/CascaderField';
import { MonthRangeField } from '../components/form/MonthRangeField';
import { RegionCascaderField } from '../components/form/RegionCascaderField';
import { TreeSelectField } from '../components/form/TreeSelectField';
import { TemplateGalleryPanel } from '../components/TemplateGalleryPanel';
import { StandaloneAtsPage } from '../pages/StandaloneAtsPage';
import { ROLE_CASCADER_TREE, SKILL_CATEGORY_TREE } from '../methodology/careerProfiles';
import { EDITION_CATALOG } from '../core/editionManager';
import {
  ResumeSheetRenderer,
  resetR2FontRuntime,
} from '../templates/ResumeSheetRenderer';
import { RecruiterSkimInspector } from '../templates/RecruiterSkimInspector';

function BasicsHarness({ initial }: { initial: ResumeDocument }) {
  const [doc, setDoc] = useState(initial);
  return <BasicsSection doc={doc} onChangeDocument={setDoc} />;
}

function EducationHarness({ initial }: { initial: ResumeDocument }) {
  const [doc, setDoc] = useState(initial);
  const audit = auditResumeDocument(doc);
  return <SkillsEducationSection mode="education" doc={doc} audit={audit} onChangeDocument={setDoc} />;
}

describe('Complex Form Controls & Synchronization Regression Suite', () => {
  it('syncs social years vs campus graduation mode without clamping 2027 to 40 years', async () => {
    const campusPreset = SAMPLE_PRESETS.find((p) => p.id === 'campus-grad')!;
    const { rerender } = render(
      <BasicsSection doc={DEFAULT_RESUME_DOCUMENT} onChangeDocument={() => {}} />
    );
    expect(screen.getByLabelText('工作年限（年）')).toHaveValue('5');

    // Switching to campus preset automatically flips to campus graduation Select instead of "40"
    await act(async () => {
      rerender(<BasicsSection doc={campusPreset.document} onChangeDocument={() => {}} />);
      await Promise.resolve();
    });
    expect(screen.queryByLabelText('工作年限（年）')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /校招届别/ })).toBeInTheDocument();
  });

  it('preserves 100-point GPA (88.5 / 100), allows empty GPA, and supports customSections CRUD + A4 rendering', async () => {
    const user = userEvent.setup();
    const docWithPercentGpa: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    docWithPercentGpa.education[0].gpa = '88.5 / 100';
    docWithPercentGpa.education.push({
      id: 'edu-empty-gpa',
      school: '复旦大学',
      degree: '硕士研究生',
      major: '软件工程',
      location: '上海',
      startDate: '2021.09',
      endDate: '2024.06',
      gpa: '',
      honors: '',
    });
    docWithPercentGpa.customSections = [
      {
        id: 'cs-papers',
        title: '发表论文与专利',
        items: ['ICML 2026 Oral: Deterministic Structured Generation'],
      },
    ];

    render(<EducationHarness initial={docWithPercentGpa} />);
    const gpaInputs = screen.getAllByLabelText('GPA 数值');
    // 88.5 must NOT be truncated to 8
    expect(gpaInputs[0]).toHaveValue('88.5');
    // Empty GPA must stay empty instead of fabricating 3.8, AND can switch scale to 100-point to enter 92.5
    expect(gpaInputs[1]).toHaveValue('');
    const scaleSelects = screen.getAllByRole('button', { name: /GPA 满分制/ });
    await user.click(scaleSelects[1]);
    await user.click(screen.getByRole('option', { name: '百分制' }));
    await user.click(gpaInputs[1]);
    fireEvent.change(gpaInputs[1], { target: { value: '92.5' } });
    await user.tab();
    expect(gpaInputs[1]).toHaveValue('92.5');

    // Custom section is visible and editable
    expect(screen.getByDisplayValue('发表论文与专利')).toBeInTheDocument();
    expect(
      screen.getByText('ICML 2026 Oral: Deterministic Structured Generation')
    ).toBeInTheDocument();

    // Add a new custom section
    await user.click(screen.getByRole('button', { name: /新增扩展模块/ }));
    expect(screen.getByText('扩展模块 #2 标题')).toBeInTheDocument();

    // A4 Sheet renders customSections cleanly
    render(<ResumeSheetRenderer document={docWithPercentGpa} />);
    expect(screen.getByRole('heading', { name: '发表论文与专利' })).toBeInTheDocument();
  });

  it('operates CascaderField two-level selection and sibling clear button without nested interactive elements', async () => {
    const user = userEvent.setup();
    let captured: [string, string] = ['frontend', 'ai-frontend'];

    const { rerender } = render(
      <CascaderField
        label="岗位方向"
        options={ROLE_CASCADER_TREE}
        value={captured}
        allowClear
        onChange={(next) => {
          captured = next;
        }}
      />
    );

    const trigger = screen.getByRole('button', { name: '岗位方向' });
    // Clear button must be a sibling button, NOT nested inside trigger
    const clearBtn = screen.getByRole('button', { name: '清空岗位方向' });
    expect(trigger.contains(clearBtn)).toBe(false);

    await user.click(trigger);
    await user.click(screen.getByRole('button', { name: /后端 \/ 基础架构/ }));
    await user.click(screen.getByRole('button', { name: /Go \/ 分布式系统/ }));
    expect(captured).toEqual(['backend', 'go-distributed']);

    rerender(
      <CascaderField
        label="岗位方向"
        options={ROLE_CASCADER_TREE}
        value={captured}
        allowClear
        onChange={(next) => {
          captured = next;
        }}
      />
    );
    await user.click(screen.getByRole('button', { name: '清空岗位方向' }));
    expect(captured).toEqual(['', '']);
  });

  it('validates email format live in BasicsSection', async () => {
    const user = userEvent.setup();
    render(<BasicsHarness initial={DEFAULT_RESUME_DOCUMENT} />);
    const emailInput = screen.getByLabelText(/电子邮箱/);
    await user.clear(emailInput);
    await user.type(emailInput, 'not-an-email');
    expect(screen.getByText(/邮箱格式无效/)).toBeInTheDocument();
  });

  it('supports China province-city-district 3-level region cascader, freeform input, and bilingual A4 rendering', async () => {
    const user = userEvent.setup();
    let selectedLoc = '';
    render(
      <RegionCascaderField
        label="所在地区"
        value={selectedLoc}
        onChange={(loc) => {
          selectedLoc = loc;
        }}
      />
    );

    await user.click(screen.getByRole('button', { name: '所在地区' }));
    await user.click(screen.getByRole('button', { name: '浙江省' }));
    await user.click(screen.getByRole('button', { name: '杭州市' }));
    await user.click(screen.getByRole('button', { name: '余杭区' }));
    expect(selectedLoc).toBe('浙江 · 杭州 · 余杭区');

    // Bilingual A4 rendering displays dual-language section titles AND real English body content
    const bilingualDoc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      locale: 'bilingual',
    };
    const { unmount } = render(<ResumeSheetRenderer document={bilingualDoc} />);
    expect(screen.getByRole('heading', { name: '个人优势 · Summary' })).toBeInTheDocument();
    expect(screen.getByText(/Zhiyuan Lin/)).toBeInTheDocument();
    expect(screen.getByText(/CloudMatrix AI Technologies/)).toBeInTheDocument();
    expect(screen.getByText(/至今 \/ Present/)).toBeInTheDocument();
    unmount();

    // Pure English mode renders full English resume (no Chinese body leakage)
    const englishDoc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      locale: 'en-US',
    };
    render(<ResumeSheetRenderer document={englishDoc} />);
    expect(screen.getByRole('heading', { name: 'Zhiyuan Lin' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Professional Experience' })).toBeInTheDocument();
    expect(screen.getByText(/Spearheaded a rich-text/)).toBeInTheDocument();
    expect(screen.queryByText(/学业成绩：/)).not.toBeInTheDocument();
  });

  it('renders all 16 templates cleanly and deduplicates overlapping bilingual tech stacks with zero React key errors', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const productPreset = SAMPLE_PRESETS.find((p) => p.id === 'product-growth')!;
    const bilingualProduct: ResumeDocument = {
      ...structuredClone(productPreset.document),
      locale: 'bilingual',
    };

    for (const tpl of RESUME_TEMPLATES) {
      const { unmount } = render(
        <ResumeSheetRenderer document={bilingualProduct} previewTemplateId={tpl.id} />
      );
      const sheet = document.getElementById('resume-a4-sheet');
      expect(sheet).not.toBeNull();
      expect(sheet?.getAttribute('data-template-id')).toBe(tpl.id);
      unmount();
    }

    const dupKeyErrors = errSpy.mock.calls.filter((args) =>
      String(args[0] || '').includes('same key')
    );
    expect(dupKeyErrors).toHaveLength(0);
    errSpy.mockRestore();
  });

  it('opens TreeSelectField skill tree popover without Checkbox slot crash and toggles leaf selection', async () => {
    const user = userEvent.setup();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    function TreeHarness() {
      const [vals, setVals] = useState<string[]>(['TypeScript']);
      return (
        <TreeSelectField
          label="技能词清单"
          treeOptions={SKILL_CATEGORY_TREE}
          values={vals}
          onChange={setVals}
        />
      );
    }

    render(<TreeHarness />);
    const treeBtn = screen.getByRole('button', { name: '打开技能树选择器' });
    await user.click(treeBtn);

    expect(await screen.findByText('按领域分类勾选标准 ATS 技能')).toBeInTheDocument();
    expect(screen.getByText('已选 1 项')).toBeInTheDocument();

    let firstLeaf = SKILL_CATEGORY_TREE[0].children?.[0];
    while (firstLeaf?.children?.length) {
      firstLeaf = firstLeaf.children[0];
    }
    expect(firstLeaf).toBeDefined();
    const treeGrid = screen.getByRole('treegrid', { name: '技能树' });
    await user.click(within(treeGrid).getByRole('row', { name: new RegExp(firstLeaf!.label) }));
    const expectedCount = firstLeaf!.label.toLowerCase() === 'typescript' ? '已选 0 项' : '已选 2 项';
    await waitFor(() => {
      expect(screen.getByText(expectedCount)).toBeInTheDocument();
    });

    const slotErrors = errSpy.mock.calls.filter((args) =>
      String(args[0] || '').includes('slot prop')
    );
    expect(slotErrors).toHaveLength(0);
    const pressableWarns = warnSpy.mock.calls.filter((args) =>
      String(args[0] || '').includes('Pressable')
    );
    expect(pressableWarns).toHaveLength(0);
    errSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('wires optional R2 sliced font panel in TemplateGalleryPanel to ResumeSheetRenderer with zero default requests and clean unload fallback', async () => {
    const user = userEvent.setup();
    localStorage.clear();
    resetR2FontRuntime();

    const fontsDescriptor = Object.getOwnPropertyDescriptor(document, 'fonts');
    const loadMock = vi.fn().mockResolvedValue([{} as FontFace]);
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { load: loadMock },
    });

    try {
      const capabilities = EDITION_CATALOG.community;
      render(
        <div>
          <TemplateGalleryPanel
            document={DEFAULT_RESUME_DOCUMENT}
            capabilities={capabilities}
            onSelectTemplate={() => {}}
            onChangeLayout={() => {}}
            onChangeLocale={() => {}}
            onOpenUpgradeModal={() => {}}
          />
          <ResumeSheetRenderer document={DEFAULT_RESUME_DOCUMENT} />
        </div>
      );

      // Default OFF: zero remote <link> stylesheets injected
      expect(document.querySelectorAll('link[data-r2-font-pack]')).toHaveLength(0);
      const sheet = document.getElementById('resume-a4-sheet') as HTMLElement;
      expect(sheet.style.getPropertyValue('--rs-font-body')).not.toContain('"Noto Serif SC"');

      // Switch to typography sub-tab, expand R2 font panel, configure custom HTTPS R2 domain, enable switch, and choose Noto Serif SC
      await user.click(screen.getByRole('tab', { name: '版式、色板与字体微调' }));
      await user.click(screen.getByRole('button', { name: /出版级 R2 切片字体包/ }));
      const urlInput = screen.getByLabelText('自有 Cloudflare R2 域名（可选）');
      fireEvent.change(urlInput, { target: { value: 'https://fonts.cv-tailor.example' } });
      await user.click(screen.getByRole('button', { name: '保存域名' }));
      await user.click(screen.getByRole('switch', { name: '启用 R2 切片字体包' }));

      // Trigger load on injected default pack link first, then switch to 思源宋体
      const firstLink = document.querySelector<HTMLLinkElement>('link[data-r2-font-pack]');
      expect(firstLink).not.toBeNull();
      await act(async () => {
        firstLink!.dispatchEvent(new Event('load'));
        await Promise.resolve();
      });

      await user.click(screen.getByRole('button', { name: '思源宋体' }));
      const serifLink = document.querySelector<HTMLLinkElement>(
        'link[data-r2-font-pack="noto-serif-sc"]'
      );
      expect(serifLink).not.toBeNull();
      await act(async () => {
        serifLink!.dispatchEvent(new Event('load'));
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(sheet.style.getPropertyValue('--rs-font-body')).toContain('"Noto Serif SC"');
        expect(sheet.style.getPropertyValue('--rs-font-heading')).toContain('"Noto Serif SC"');
      });

      // Turning OFF cleanly unloads links and restores pure offline system stack
      await user.click(screen.getByRole('switch', { name: '启用 R2 切片字体包' }));
      await waitFor(() => {
        expect(document.querySelectorAll('link[data-r2-font-pack]')).toHaveLength(0);
        expect(sheet.style.getPropertyValue('--rs-font-body')).not.toContain('"Noto Serif SC"');
      });
    } finally {
      cleanup();
      resetR2FontRuntime();
      localStorage.clear();
      if (fontsDescriptor) Object.defineProperty(document, 'fonts', fontsDescriptor);
      else Reflect.deleteProperty(document, 'fonts');
    }
  }, 10000);

  it('consolidates missing JD keywords into a single top bar in SkillsEducationSection, guards RegionCascader IME, and renders neutral dashed MonthRangeField present slot', async () => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    // Ensure 3 skill groups exist to test deduplication of missing JD keywords bar
    while (doc.skills.length < 3) {
      doc.skills.push({ id: `sk-extra-${doc.skills.length}`, category: `分组 ${doc.skills.length + 1}`, items: [] });
    }
    const baseAudit = auditResumeDocument(doc);
    const mockAudit = {
      ...baseAudit,
      jdMatch: {
        ...baseAudit.jdMatch,
        hasTargetJd: true,
        missingKeywords: ['Playwright', 'BYOK'],
      },
    };

    function SkillsHarness() {
      const [stateDoc, setStateDoc] = useState(doc);
      return (
        <SkillsEducationSection
          mode="skills"
          doc={stateDoc}
          audit={mockAudit}
          onChangeDocument={setStateDoc}
        />
      );
    }

    render(<SkillsHarness />);
    // Only ONE global missing JD bar (not repeated 3 times!)
    expect(screen.getAllByText('缺失 JD 词快捷采纳：')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Playwright' }));
    await waitFor(() => {
      expect(screen.getAllByText('Playwright').length).toBeGreaterThanOrEqual(1);
    });

    // MonthRangeField "至今" slot is neutral dashed read-only (no blue accent text)
    const { container: monthContainer } = render(
      <MonthRangeField
        startDate="2023.01"
        endDate="至今"
        onChange={() => {}}
      />
    );
    const presentSlot = within(monthContainer).getByLabelText(/结束时间：至今/);
    expect(presentSlot.className).toContain('border-dashed');
    expect(presentSlot.className).toContain('text-text-secondary');
    expect(presentSlot.className).not.toContain('text-accent-600');

    // RegionCascaderField blocks IME composition Enter
    const onRegionChange = vi.fn();
    render(
      <RegionCascaderField
        label="测试地区"
        value=""
        onChange={onRegionChange}
      />
    );
    await user.click(screen.getByRole('button', { name: '测试地区' }));
    const customLocInput = await screen.findByLabelText('自定义所在地点');
    await user.type(customLocInput, 'shang');
    fireEvent.keyDown(customLocInput, { key: 'Enter', keyCode: 229, isComposing: true });
    expect(onRegionChange).not.toHaveBeenCalled();
  });

  it('renders live flagship thumbnails without ID collision, removes redundant locale switcher in TemplateGalleryPanel, keeps BrandWordmark clean by default with optional Chinese badge lockup, and upgrades StandaloneAtsPage', async () => {
    const user = userEvent.setup();
    const onJumpToBilingual = vi.fn();
    render(
      <div>
        <div data-testid="brand-wordmark-default">
          <BrandWordmark />
        </div>
        <div data-testid="brand-wordmark-with-badge">
          <BrandWordmark showChineseBadge />
        </div>
        <TemplateGalleryPanel
          document={DEFAULT_RESUME_DOCUMENT}
          capabilities={EDITION_CATALOG.community}
          onSelectTemplate={() => {}}
          onChangeLayout={() => {}}
          onJumpToBilingual={onJumpToBilingual}
          onOpenUpgradeModal={() => {}}
        />
        <ResumeSheetRenderer document={DEFAULT_RESUME_DOCUMENT} />
      </div>
    );

    // Default BrandWordmark renders clean horizontal SVG mark without visible duplicate Chinese badge
    // while keeping sr-only 'CV-Tailor 简小匠' intact for screen readers
    const defaultWordmark = screen.getByTestId('brand-wordmark-default');
    expect(within(defaultWordmark).getByText('CV-Tailor')).toBeInTheDocument();
    expect(defaultWordmark.querySelector('.sr-only')?.textContent?.trim()).toBe('CV-Tailor 简小匠');
    expect(
      defaultWordmark.querySelector('img[src*="cv-tailor-horizontal-dark.svg"]')
    ).toBeInTheDocument();
    expect(
      defaultWordmark.querySelector('img[src*="cv-tailor-horizontal-white.svg"]')
    ).toBeInTheDocument();
    expect(defaultWordmark.querySelector('span[aria-hidden="true"]')).toBeNull();
    expect(defaultWordmark.querySelector('.bg-separator-border-strong')).toBeNull();

    // Explicit showChineseBadge still supports the optional hairline divider + Chinese lockup
    const badgeWordmark = screen.getByTestId('brand-wordmark-with-badge');
    const badgeLockup = badgeWordmark.querySelector('span[aria-hidden="true"]');
    expect(badgeLockup).toBeInTheDocument();
    expect(badgeWordmark.querySelector('.bg-separator-border-strong')).toBeInTheDocument();
    expect(badgeLockup?.textContent).toBe('简小匠');

    // 5 flagship cards use real miniature previews AND never hijack #resume-a4-sheet
    expect(screen.getByTestId('flagship-live-thumb-executive-ivory-pro')).toBeInTheDocument();
    expect(document.querySelectorAll('#resume-a4-sheet')).toHaveLength(1);
    expect(screen.getAllByText('旗舰 Pro')).toHaveLength(5);
    expect(screen.queryByText('Auto 3-KPI Executive Strip')).not.toBeInTheDocument();

    // Tab 2 removes redundant "简历版面语言" switcher and offers direct jump to Bilingual panel
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: '版式、色板与字体微调' }));
    });
    expect(screen.queryByRole('radiogroup', { name: '简历版面语言' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '前往双语' }));
    expect(onJumpToBilingual).toHaveBeenCalledTimes(1);

    // StandaloneAtsPage: clean header mark without duplicate Chinese badge, consistent UI language label, collapsed input strip after parse, no internal 块 A/B/C labels
    const { container: atsContainer } = render(
      <I18nProvider>
        <StandaloneAtsPage
          onBackLanding={() => {}}
          onOpenStudio={() => {}}
          onImportToStudio={() => {}}
        />
      </I18nProvider>
    );
    expect(atsContainer.querySelector('header .bg-separator-border-strong')).toBeNull();
    expect(within(atsContainer).getByText('界面: 中')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(within(atsContainer).getByRole('button', { name: /一键加载示例简历 \+ JD/ }));
    });
    expect(await within(atsContainer).findByTestId('ats-collapsed-input-bar')).toBeInTheDocument();
    expect(within(atsContainer).getByText('01 · 旗舰版式试穿')).toBeInTheDocument();
    expect(within(atsContainer).getByText('02 · 0 Key 离线精修样张')).toBeInTheDocument();
    expect(within(atsContainer).getByText('03 · 人眼 vs ATS 机器透视')).toBeInTheDocument();
    expect(within(atsContainer).queryByText(/块 [ABC]/)).not.toBeInTheDocument();
  });

  it('[F2 P1-05 & P2-02] thumbnailMode skips #resume-a4-sheet ID and ResizeObserver, and RecruiterSkimInspector infers effectiveRole from JD while hiding locate on pass checks', async () => {
    const user = userEvent.setup();
    const observeSpy = vi.fn();
    const disconnectSpy = vi.fn();
    class MockResizeObserver {
      observe = observeSpy;
      unobserve = vi.fn();
      disconnect = disconnectSpy;
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    try {
      const { container } = render(
        <ResumeSheetRenderer document={DEFAULT_RESUME_DOCUMENT} thumbnailMode />
      );
      expect(container.querySelector('#resume-a4-sheet')).toBeNull();
      expect(container.querySelector('[data-thumbnail-mode="true"]')).not.toBeNull();
      expect(container.querySelector('.a4-mm-ruler')).toBeNull();
      expect(observeSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }

    // RecruiterSkimInspector: empty targetRole falls back to JD-inferred role for "一键对齐头衔", and passing checks hide "定位修复"
    const jdOnlyDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    jdOnlyDoc.targetRole = '';
    jdOnlyDoc.basics.headline = '通用开发';
    jdOnlyDoc.targetJd =
      '岗位名称：资深前端架构师\n岗位职责：\n1. 负责 TypeScript / React 19 核心平台建设。\n2. 熟悉 Vite 与性能优化。';
    const onAlignHeadline = vi.fn();
    const onLocateIssue = vi.fn();
    render(
      <I18nProvider>
        <RecruiterSkimInspector
          document={jdOnlyDoc}
          audit={auditResumeDocument(jdOnlyDoc)}
          onAlignHeadline={onAlignHeadline}
          onLocateIssue={onLocateIssue}
        />
      </I18nProvider>
    );

    const alignBtn = screen.getByRole('button', { name: '一键对齐头衔' });
    await user.click(alignBtn);
    expect(onAlignHeadline).toHaveBeenCalledWith('资深前端架构师');

    // Every passing check card must NOT render a "定位修复" button
    for (const checkId of [
      'headline-snap',
      'top-fold-metrics',
      'top-fold-jd-hooks',
      'left-edge-verbs',
      'visual-wall-compliance',
    ]) {
      const card = screen.getByTestId(`skim-check-${checkId}`);
      if (within(card).queryByText(/达标|稳健|符合|通过|全覆盖/)) {
        expect(within(card).queryByRole('button', { name: '定位修复' })).toBeNull();
      }
    }
  });
});
