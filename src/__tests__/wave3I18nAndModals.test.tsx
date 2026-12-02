import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_BYOK_CONFIG } from '@/byok/byokClient';
import { BatchJdQueueModal } from '@/components/BatchJdQueueModal';
import { QuickApplyCopyModal } from '@/components/QuickApplyCopyModal';
import { ResumeEditorPanel } from '@/components/ResumeEditorPanel';
import { SnapshotDrawer } from '@/components/SnapshotDrawer';
import { JobDeliveryPackModal } from '@/components/aha/JobDeliveryPackModal';
import { toast } from '@/components/base/toast/toast';
import { MonthRangeField } from '@/components/form/MonthRangeField';
import { TagInputField } from '@/components/form/TagInputField';
import { TreeSelectField } from '@/components/form/TreeSelectField';
import { I18nProvider, UI_LOCALE_STORAGE_KEY } from '@/core/i18n';
import { migrateResumeDocument, type ResumeDocument } from '@/core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '@/core/sampleResumes';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';

const projectLink = 'https://github.com/example/console';
const evidence = '重构缓存策略，将页面加载时间降低 32%。';
const resume = migrateResumeDocument({
  ...DEFAULT_RESUME_DOCUMENT,
  locale: 'bilingual',
  targetRole: '前端工程师',
  targetJd: 'Frontend Engineer. Required: React, TypeScript and Kubernetes.',
  basics: { ...DEFAULT_RESUME_DOCUMENT.basics, fullName: '王宇', location: '杭州', summary: '专注性能优化。' },
  experience: [{
    id: 'role', company: '云平台', role: '前端工程师', department: '研发', startDate: '2023.04', endDate: '至今',
    bullets: [{ id: 'draft', text: '提升了 99% [待补充指标]。' }, { id: 'metric', text: evidence }],
  }],
  projects: [{ id: 'project', name: '控制台', role: '主程', startDate: '2024.01', endDate: '至今', link: projectLink }],
  skills: [{ id: 'core', category: '开发', items: ['React', 'TypeScript', '性能优化'] }],
  education: [],
  certifications: ['系统架构师'],
  customSections: [],
  enTranslation: {
    basics: { fullName: 'Yu Wang', headline: 'Frontend Engineer' },
    experience: { role: { company: 'Cloud Platform', role: 'Frontend Engineer', bullets: { metric: 'Reduced page load time by 32%.' } } },
    projects: { project: { name: 'Console', role: 'Lead Engineer' } },
    skills: { core: { category: 'Engineering', items: ['React', 'TypeScript'] } },
    certifications: ['Certified Systems Architect'],
  },
});
const cleanEditorResume = {
  ...resume,
  experience: [{ ...resume.experience[0], company: '', role: '', department: '', bullets: [] }],
  projects: [{ ...resume.projects[0], name: '', role: '', bullets: [] }],
};
const audit = auditResumeDocument(cleanEditorResume, { uiLocale: 'en-US' });
const renderEn = (content: ReactElement) => render(<I18nProvider>{content}</I18nProvider>);

function expectEnglishChrome(element: HTMLElement) {
  expect(element.textContent).not.toMatch(/\p{Script=Han}/u);
  for (const control of element.querySelectorAll('[aria-label], [title], [placeholder]')) {
    for (const attr of ['aria-label', 'title', 'placeholder']) {
      expect(control.getAttribute(attr) ?? '').not.toMatch(/\p{Script=Han}/u);
    }
  }
}

beforeEach(() => localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US'));
afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.removeAttribute('lang');
  vi.restoreAllMocks();
});

describe('Wave 3 English UI and application form packs', () => {
  it('keeps overseas form labels and actual clipboard text English for a bilingual résumé', async () => {
    const user = userEvent.setup();
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    renderEn(<QuickApplyCopyModal isOpen document={resume} onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Quick apply copy' });
    expect(screen.getByRole('radio', { name: /Overseas.*Workday/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Copy Current location' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Copy Full name' }));
    expect(copy).toHaveBeenLastCalledWith('Yu Wang');
    expectEnglishChrome(dialog);

    await user.click(screen.getByRole('tab', { name: /Experience/ }));
    expect(screen.getAllByText('2023.04 - Present').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Copy Experience #1: Responsibilities' }));
    expect(copy).toHaveBeenLastCalledWith('1. Reduced page load time by 32%.');
    expectEnglishChrome(dialog);

    await user.click(screen.getByRole('tab', { name: /Projects/ }));
    await user.click(screen.getByRole('button', { name: 'Copy Project #1: Project link' }));
    expect(copy).toHaveBeenLastCalledWith(projectLink);
    expectEnglishChrome(dialog);

    await user.click(screen.getByRole('tab', { name: /Education & skills/ }));
    expect(screen.getByText('Certified Systems Architect')).toBeVisible();
    expectEnglishChrome(dialog);
    await user.click(screen.getByRole('button', { name: 'Copy full plain-text résumé' }));
    const text = copy.mock.lastCall?.[0];
    expect(text).toContain('Name: Yu Wang');
    expect(text).toContain(projectLink);
    expect(text).not.toMatch(/\p{Script=Han}/u);
  });

  it('switches to Chinese domestic fields and copies a ≤120-character greeting grounded in résumé evidence', async () => {
    const user = userEvent.setup();
    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    renderEn(<QuickApplyCopyModal isOpen document={resume} onClose={vi.fn()} />);
    await user.click(screen.getByRole('radio', { name: /Domestic.*Beisen/ }));
    expect(screen.getByText('姓名')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Copy 姓名' }));
    expect(copy).toHaveBeenLastCalledWith('王宇');
    await user.click(screen.getByRole('button', { name: /Copy BOSS Zhipin \/ Lagou greeting/ }));
    const greeting = copy.mock.lastCall?.[0] ?? '';
    expect(greeting.length).toBeLessThanOrEqual(120);
    expect(greeting).toContain('React');
    expect(greeting).toContain(evidence);
    expect(greeting).not.toContain('99%');
  });

  it('reports clipboard failure in English without marking the field copied', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('NotAllowedError'));
    const errorToast = vi.spyOn(toast, 'error').mockImplementation(() => 'clipboard-error');
    renderEn(<QuickApplyCopyModal isOpen document={resume} onClose={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Copy Full name' }));
    await waitFor(() => expect(errorToast).toHaveBeenCalledWith(
      'Clipboard access was blocked. Select the text and copy it manually.',
    ));
    expect(screen.getByRole('button', { name: 'Copy Full name' })).toBeEnabled();
  });

  it('localizes snapshot naming, date formatting, baseline and delete confirmation', async () => {
    const user = userEvent.setup();
    const save = vi.fn();
    const remove = vi.fn();
    const baseline = {
      id: 'snapshot', label: 'Role A', savedAt: '2026-10-15T17:35:00.000Z', fingerprint: 'baseline',
      document: resume, isBaseline: true, overallScore: 74,
    };
    const props = {
      isOpen: true, maxSnapshots: 2, currentRole: '', onSaveSnapshot: save, onDeleteSnapshot: remove,
      onRestoreSnapshot: vi.fn(), onOpenUpgradeModal: vi.fn(), onClose: vi.fn(),
    };
    const empty = renderEn(<SnapshotDrawer {...props} snapshots={[]} />);
    const drawer = screen.getByRole('dialog', { name: 'Snapshots (0 / 2)' });
    expect(screen.getByPlaceholderText('e.g., ByteDance - Staff Frontend')).toBeVisible();
    expect(screen.getByText(/No snapshots yet/)).toBeVisible();
    expectEnglishChrome(drawer);
    await user.click(screen.getByRole('button', { name: 'Save snapshot' }));
    expect(save).toHaveBeenCalledWith('General · Manual Snapshot');

    empty.rerender(<I18nProvider><SnapshotDrawer {...props} snapshots={[baseline]} /></I18nProvider>);
    expect(screen.getByText(new Date(baseline.savedAt).toLocaleString('en-US'))).toBeVisible();
    expect(screen.getByText('Original baseline')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Delete snapshot Role A' }));
    const confirmation = screen.getByRole('alertdialog', { name: 'Delete this snapshot?' });
    expectEnglishChrome(confirmation);
    await user.click(within(confirmation).getByRole('button', { name: 'Delete snapshot' }));
    expect(remove).toHaveBeenCalledWith('snapshot');
  });

  it('localizes experience and project controls and invokes the current clinic action after a rerender', async () => {
    const user = userEvent.setup();
    const oldClinic = vi.fn();
    const currentClinic = vi.fn();
    const props = {
      document: cleanEditorResume, audit, byokConfig: DEFAULT_BYOK_CONFIG, initialSection: 'experience' as const,
      onChangeDocument: vi.fn(), onApplyStageStrategy: vi.fn(), onRequestOpenByok: vi.fn(),
      auditScore: 74, highPriorityIssueCount: 2,
    };
    const view = renderEn(<ResumeEditorPanel {...props} onJumpToClinic={oldClinic} />);
    expect(screen.getByRole('group', { name: 'Résumé diagnostics' })).toBeVisible();
    const nav = screen.getByRole('group', { name: 'Editor section navigation' });
    expect(screen.getByRole('radiogroup', { name: 'Employment type' })).toBeVisible();
    expect(screen.getByRole('radio', { name: 'Freelance' })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Location' })).toBeVisible();
    expect(screen.getByPlaceholderText('Add skill, press Enter…')).toBeVisible();
    expectEnglishChrome(view.container);

    view.rerender(<I18nProvider><ResumeEditorPanel {...props} onJumpToClinic={currentClinic} /></I18nProvider>);
    const priority = screen.getByRole('button', { name: '2 priority fixes' });
    expect(priority).toHaveClass('min-h-6', 'max-sm:min-h-8');
    await user.click(priority);
    expect(oldClinic).not.toHaveBeenCalled();
    expect(currentClinic).toHaveBeenCalledOnce();
    await user.click(within(nav).getByRole('button', { name: /Projects/ }));
    expect(screen.getByRole('radiogroup', { name: 'Project type' })).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Project link' })).toHaveValue(projectLink);
    expectEnglishChrome(view.container);
  });

  it('shows English month options and tag controls without changing canonical values', async () => {
    const user = userEvent.setup();
    const setRange = vi.fn();
    const setTags = vi.fn();
    const { container } = renderEn(<>
      <MonthRangeField startDate="2023.04" endDate="至今" onChange={setRange} />
      <TagInputField values={['React']} presets={['TypeScript']} onChange={setTags} />
    </>);
    expect(screen.getByRole('switch', { name: 'Present' })).toBeChecked();
    expect(screen.getByRole('button', { name: /Start year/ })).toHaveTextContent('2023');
    await user.click(screen.getByRole('button', { name: /Start month/ }));
    const listbox = screen.getByRole('listbox');
    expectEnglishChrome(listbox);
    await user.click(within(listbox).getByRole('option', { name: '05' }));
    expect(setRange).toHaveBeenCalledWith('2023.05', '至今');
    await user.type(screen.getByRole('textbox', { name: 'Add an item' }), 'CSS');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(setTags).toHaveBeenCalledWith(['React', 'CSS']);
    expectEnglishChrome(container);
  });

  it('localizes skill picker search and ramps the selected tray fade in and out', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    renderEn(<TreeSelectField
      treeOptions={[{ id: 'react', label: 'React' }, { id: 'vue', label: 'Vue' }]}
      values={['React', ...Array.from({ length: 24 }, (_, i) => `Skill ${i + 1}`)]}
      onChange={onChange}
    />);
    await user.click(screen.getByRole('button', { name: 'Open skill tree' }));
    const picker = screen.getByRole('dialog', { name: 'Skill picker' });
    const search = within(picker).getByRole('searchbox', { name: 'Search skills or categories' });
    await user.type(search, 'React');
    expect(within(picker).queryByRole('checkbox', { name: 'Vue' })).not.toBeInTheDocument();
    const react = within(picker).getByRole('checkbox', { name: 'React' });
    expect(react).toHaveClass('focus-visible:ring-2', 'focus-visible:ring-border-focus-ring');
    expect(react).toBeChecked();
    expectEnglishChrome(picker);

    const tray = within(picker).getByRole('group', { name: 'Selected skills' });
    const overlay = tray.nextElementSibling as HTMLElement;
    expect(overlay).toHaveAttribute('aria-hidden', 'true');
    expect(overlay).toHaveClass('pointer-events-none');
    for (const layer of overlay.children) expect(layer).toHaveStyle({ opacity: '0' });
    fireEvent.scroll(tray, { target: { scrollTop: 12 } });
    for (const layer of overlay.children) expect(layer).toHaveStyle({ opacity: '0.5' });
    fireEvent.scroll(tray, { target: { scrollTop: 0 } });
    for (const layer of overlay.children) expect(layer).toHaveStyle({ opacity: '0' });
    await user.click(within(tray).getByRole('button', { name: 'Remove selected skill React' }));
    expect(onChange.mock.lastCall?.[0]).not.toContain('React');
  });

  it('loads all three English batch examples with Role headers and recognizes them', async () => {
    const user = userEvent.setup();
    renderEn(<BatchJdQueueModal
      isOpen masterResume={resume} existingDocCount={1} maxDocs={5} isPro={false}
      onOpenChange={vi.fn()} onCreateTailoredDoc={vi.fn()}
    />);
    const input = screen.getByRole('textbox', { name: 'Paste job descriptions' }) as HTMLTextAreaElement;
    expect(input.placeholder).toContain('# Role:');
    await user.click(screen.getByRole('button', { name: 'Load 3 sample roles' }));
    expect(input.value.match(/^# Role:/gm)).toHaveLength(3);
    expect(input.value).not.toMatch(/\p{Script=Han}/u);
    expect(screen.getByText(/3 job descriptions detected|3 roles detected|Detected 3/i)).toBeVisible();
  });

  it('keeps all delivery pack previews in one scroll region', async () => {
    const user = userEvent.setup();
    renderEn(<JobDeliveryPackModal
      isOpen currentDoc={resume} audit={audit} activeTemplateId="ats-standard" activeTemplateName="ATS Standard"
      allowJobDeliveryPack={false} onClose={vi.fn()} onTriggerPrintPdf={vi.fn()}
      onExportFreeDocx={vi.fn()} onOpenUpgrade={vi.fn()}
    />);
    const dialog = screen.getByRole('dialog', { name: /One-Role Job Delivery Pack/ });
    for (const name of [/Change receipt/, /Cover letter/, /Interview prep/]) {
      await user.click(within(dialog).getByRole('tab', { name }));
      expect(within(dialog).getByRole('tabpanel')).toBeVisible();
      expect(dialog.querySelectorAll('.overflow-y-auto')).toHaveLength(1);
    }
  });

  it('sanitizes project URLs (http/https single-line only), omits untranslated empty overseas custom sections, and formats mixed-locale copy aria-labels', async () => {
    const user = userEvent.setup();
    const unsafeDoc = structuredClone(resume);
    unsafeDoc.projects = [
      {
        ...unsafeDoc.projects[0],
        id: 'proj-data',
        name: 'DataUriProj',
        role: 'Author',
        link: 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      },
      {
        ...unsafeDoc.projects[0],
        id: 'proj-newline',
        name: 'NewlineProj',
        role: 'Author',
        link: 'https://github.com/example/repo\n[InjectedSection]',
      },
      {
        ...unsafeDoc.projects[0],
        id: 'proj-valid',
        name: 'ValidProj',
        role: 'Author',
        link: 'https://github.com/example/valid-repo',
      },
    ];
    unsafeDoc.customSections = [
      { id: 'cs-zh-only', title: '开源贡献', items: ['主导中文社区活动'] },
    ];
    unsafeDoc.education = [
      {
        id: 'edu-1',
        school: 'Zhejiang University',
        degree: 'B.S.',
        major: 'CS',
        location: 'Hangzhou',
        startDate: '2018.09',
        endDate: '2022.06',
        gpa: '3.9/4.0',
        honors: '',
      },
    ];

    const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const view = renderEn(<QuickApplyCopyModal isOpen document={unsafeDoc} onClose={vi.fn()} />);

    await user.click(screen.getByRole('tab', { name: /Projects/ }));
    expect(screen.queryByRole('button', { name: 'Copy Project #1: Project link' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy Project #2: Project link' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy Project #3: Project link' })).toBeEnabled();

    await user.click(screen.getByRole('tab', { name: /Education & skills/ }));
    expect(screen.queryByText('Additional Information')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Copy full plain-text résumé' }));
    const plainOverseas = copy.mock.lastCall?.[0] ?? '';
    expect(plainOverseas).toContain('https://github.com/example/valid-repo');
    expect(plainOverseas).not.toContain('data:text/html');
    expect(plainOverseas).not.toContain('[InjectedSection]');
    expect(plainOverseas).not.toContain('Additional Information');

    // Switch UI to zh-CN and select Overseas mode -> mixed zh/EN aria-labels are cleanly separated
    view.unmount();
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'zh-CN');
    render(<I18nProvider><QuickApplyCopyModal isOpen document={unsafeDoc} onClose={vi.fn()} /></I18nProvider>);
    expect(screen.getByRole('button', { name: '复制姓名' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /教育与技能/ }));
    expect(screen.getByRole('button', { name: '复制教育背景1 GPA' })).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /海外网申/ }));
    await user.click(screen.getByRole('tab', { name: /基本信息/ }));
    expect(screen.getByRole('button', { name: '复制 Full name' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /工作经历/ }));
    expect(screen.getByRole('button', { name: '复制 工作经历1 · Employer' })).toBeInTheDocument();
  });

  it('uses fallback names in empty experience/project delete dialogs, blank defaults when doc.locale is en-US, and forwards uiLanguage to MonthRangeField', async () => {
    const user = userEvent.setup();
    let latestDoc: ResumeDocument = structuredClone(cleanEditorResume);
    latestDoc.locale = 'en-US';
    // Switch UI to zh-CN while doc.locale === 'en-US' to verify blank defaults & explicit uiLanguage prop override
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'zh-CN');

    const onChangeDoc = vi.fn((next) => {
      latestDoc = next;
    });

    const view = render(
      <I18nProvider>
        <MonthRangeField
          startDate="2024.01"
          endDate="至今"
          uiLanguage="en-US"
          onChange={vi.fn()}
        />
        <ResumeEditorPanel
          document={latestDoc}
          audit={auditResumeDocument(latestDoc)}
          byokConfig={DEFAULT_BYOK_CONFIG}
          initialSection="experience"
          onChangeDocument={onChangeDoc}
          onApplyStageStrategy={vi.fn()}
          onRequestOpenByok={vi.fn()}
        />
      </I18nProvider>,
    );

    // MonthRangeField respects explicit uiLanguage="en-US" even when I18nProvider is zh-CN
    expect(screen.getByRole('switch', { name: 'Present' })).toBeChecked();

    // Deleting an empty experience entry uses fallback company name without raw " · "
    await user.click(screen.getByRole('button', { name: '删除经历 未命名公司' }));
    const expAlert = screen.getByRole('alertdialog');
    expect(expAlert.textContent).toContain('「未命名公司」');
    expect(expAlert.textContent).not.toContain('「 · 」');
    await user.click(within(expAlert).getByRole('button', { name: '取消' }));

    // Adding a new experience on doc.locale === 'en-US' under zh-CN UI uses blank fields instead of Chinese placeholders
    await user.click(screen.getByRole('button', { name: '新增经历' }));
    expect(onChangeDoc).toHaveBeenCalled();
    expect(latestDoc.experience[0].company).toBe('');
    expect(latestDoc.experience[0].role).toBe('');
    expect(latestDoc.experience[0].bullets[0].text).toBe('');

    view.unmount();
  });
});
