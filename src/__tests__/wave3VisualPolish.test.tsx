import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BrandVerticalLockup, BrandWordmark } from '@/components/BrandMark';
import { BeforeAfterCurtainStage } from '@/components/aha/BeforeAfterCurtainStage';
import { Tag, TagGroup } from '@/components/base/tag-group/tag-group';
import { BentoWorkflowSection } from '@/components/landing/BentoWorkflowSection';
import { HeroSection } from '@/components/landing/HeroSection';
import { LandingFooter } from '@/components/landing/LandingFooter';
import { LANDING_COPY } from '@/components/landing/landingCopy';
import { TemplateGalleryPanel } from '@/components/TemplateGalleryPanel';
import { EDITION_CATALOG } from '@/core/editionManager';
import { I18nProvider, UI_LOCALE_STORAGE_KEY } from '@/core/i18n';
import { DEFAULT_RESUME_DOCUMENT } from '@/core/sampleResumes';
import { StandaloneAtsPage } from '@/pages/StandaloneAtsPage';
import { RESUME_TEMPLATES, TEMPLATE_CATEGORIES, getTemplateById } from '@/templates/templateCatalog';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});

describe('Wave 3 · W3-C Visual Polish, BoardUI Parity, WCAG Touch Targets & A11y', () => {
  it('[Neon P2-2] BrandMark uses .theme-logo-light/.theme-logo-dark with zero dark: override classes', () => {
    const { container } = render(
      <div>
        <div data-testid="wordmark">
          <BrandWordmark showChineseBadge />
        </div>
        <div data-testid="vertical-lockup">
          <BrandVerticalLockup size="sm" />
        </div>
      </div>,
    );

    const lightImgs = container.querySelectorAll('img.theme-logo-light');
    const darkImgs = container.querySelectorAll('img.theme-logo-dark');
    expect(lightImgs).toHaveLength(2);
    expect(darkImgs).toHaveLength(2);

    for (const img of [...lightImgs, ...darkImgs]) {
      expect(img.className).not.toMatch(/\bdark:/);
    }

    const brandMarkSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/BrandMark.tsx'),
      'utf-8',
    );
    expect(brandMarkSource).not.toMatch(/\bdark:/);
    expect(brandMarkSource).toContain('theme-logo-light');
    expect(brandMarkSource).toContain('theme-logo-dark');
  });

  it('[Neon P1-5] TemplateGalleryPanel marks FlagshipLiveMiniPreview aria-hidden, avoids nested headings/sections in buttons, and keeps concise accessible names', () => {
    const onPreviewProTemplate = vi.fn();
    const onSelectTemplate = vi.fn();
    const { container } = render(
      <I18nProvider>
        <TemplateGalleryPanel
          document={DEFAULT_RESUME_DOCUMENT}
          capabilities={EDITION_CATALOG.community}
          onSelectTemplate={onSelectTemplate}
          onPreviewProTemplate={onPreviewProTemplate}
          onChangeLayout={vi.fn()}
          onOpenUpgradeModal={vi.fn()}
        />
      </I18nProvider>,
    );

    const flagshipThumbs = container.querySelectorAll<HTMLElement>(
      '[data-testid^="flagship-live-thumb-"]',
    );
    expect(flagshipThumbs.length).toBe(5);
    for (const thumb of flagshipThumbs) {
      expect(thumb).toHaveAttribute('aria-hidden', 'true');
      expect(thumb.querySelectorAll('h1, h2')).toHaveLength(0);
    }

    const previewButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter(
      (btn) => {
        const label = btn.getAttribute('aria-label') || '';
        return label.startsWith('试穿预览 Pro 模板「') || label.startsWith('选用模板「');
      },
    );
    expect(previewButtons.length).toBe(RESUME_TEMPLATES.length);

    for (const btn of previewButtons) {
      expect(btn.querySelectorAll('h1, h2, section, header, aside, article')).toHaveLength(0);
      const accessibleText = (btn.getAttribute('aria-label') || btn.textContent || '').trim();
      expect(accessibleText.length).toBeLessThan(80);
      expect(accessibleText).not.toContain(DEFAULT_RESUME_DOCUMENT.basics.fullName);
    }

    const ivoryBtn = screen.getByRole('button', {
      name: '试穿预览 Pro 模板「典藏象牙 · 董事会战略旗舰」',
    });
    fireEvent.click(ivoryBtn);
    expect(onPreviewProTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'executive-ivory-pro' }),
    );

    const atsBtn = screen.getByRole('button', {
      name: '选用模板「标准网申 · ATS 经典」',
    });
    fireEvent.click(atsBtn);
    expect(onSelectTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'ats-standard' }),
    );

    // [Carbon P2-3] In UI: EN, thumbnail overlay buttons localize aria-label, title, and .sr-only via tpl.englishCode with zero Chinese
    cleanup();
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');
    const enView = render(
      <I18nProvider>
        <TemplateGalleryPanel
          document={DEFAULT_RESUME_DOCUMENT}
          capabilities={EDITION_CATALOG.community}
          onSelectTemplate={onSelectTemplate}
          onPreviewProTemplate={onPreviewProTemplate}
          onChangeLayout={vi.fn()}
          onOpenUpgradeModal={vi.fn()}
        />
      </I18nProvider>,
    );
    const enThumbButtons = Array.from(
      enView.container.querySelectorAll<HTMLButtonElement>('button.absolute.inset-0'),
    );
    expect(enThumbButtons.length).toBe(RESUME_TEMPLATES.length);
    for (const btn of enThumbButtons) {
      expect(btn.getAttribute('aria-label') || '').not.toMatch(/\p{Script=Han}/u);
      expect(btn.getAttribute('title') || '').not.toMatch(/\p{Script=Han}/u);
      expect(btn.textContent || '').not.toMatch(/\p{Script=Han}/u);
    }
    expect(
      screen.getByRole('button', { name: 'Try on Pro template "Executive Ivory Pro"' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Use template "ATS Classic"' }),
    ).toBeInTheDocument();
  });

  it('[Neon P2-7] LandingFooter dynamically outputs current year via Date and strips typography overrides across landing sections', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2029-05-15T12:00:00Z'));

    render(
      <LandingFooter
        locale="zh-CN"
        copy={LANDING_COPY['zh-CN']}
        tagline="本地优先的岗位定制简历工作台"
        heroPrimaryLabel="免费开始制作"
        onScrollToSection={vi.fn()}
        onEnterStudio={vi.fn()}
        onOpenAts={vi.fn()}
      />,
    );

    expect(screen.getByText(/© 2029 CV-Tailor/)).toBeInTheDocument();
    expect(screen.queryByText(/© 2026 CV-Tailor/)).not.toBeInTheDocument();

    for (const relPath of [
      'src/components/landing/HeroSection.tsx',
      'src/components/landing/BentoWorkflowSection.tsx',
      'src/components/landing/LandingFooter.tsx',
      'src/components/landing/PricingTrustSection.tsx',
    ]) {
      const source = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf-8');
      expect(source, `${relPath} leading override`).not.toMatch(/\bleading-(?:relaxed|\[)/);
      expect(source, `${relPath} tracking override`).not.toMatch(/\btracking-(?:wide|\[)/);
      expect(source, `${relPath} arbitrary font-size`).not.toMatch(/\btext-\[/);
    }
  });

  it('[Neon P2-4 & P2-2] HeroSection lifts the above-the-fold layout with BoardUI composite display classes and compact single-line mobile badge', () => {
    const { container } = render(
      <I18nProvider>
        <HeroSection
          locale="zh-CN"
          copy={LANDING_COPY['zh-CN']}
          heroPrimaryLabel={LANDING_COPY['zh-CN'].heroPrimaryNew}
          activeTemplateId="executive-ivory-pro"
          activeAccentHex="#7F1D1D"
          dropActive={false}
          dropError={LANDING_COPY['zh-CN'].dropStripErrorSize}
          onSelectTemplate={vi.fn()}
          onSelectAccent={vi.fn()}
          onEnterStudio={vi.fn()}
          onOpenAts={vi.fn()}
          onDropActiveChange={vi.fn()}
          onDropFile={vi.fn()}
        />
      </I18nProvider>,
    );

    const h1 = container.querySelector('h1');
    expect(h1).not.toBeNull();
    expect(h1?.className).toContain('text-display-3-semibold');
    expect(h1?.className).toContain('sm:text-display-2-semibold');
    expect(h1?.className).toContain('xl:text-display-1-semibold');
    expect(h1?.className).not.toContain('text-[');

    const mobileBadge = screen.getByTestId('hero-badge-mobile');
    expect(mobileBadge.className).toContain('sm:hidden');
    expect(mobileBadge.parentElement?.className).toContain('whitespace-nowrap');

    // Direct drop strip normalizes 10 MB with non-breaking space
    const dropStrip = screen.getByTestId('landing-direct-drop-strip');
    expect(dropStrip.textContent).toContain('10\u00A0MB');
  });

  it('[Neon P1-12 & P1-6] BeforeAfterCurtainStage renders size-6 ink swatches, min-h-6/max-sm:min-h-8 view toggles, and a pointer-events-none bottom fade veil', () => {
    render(
      <I18nProvider>
        <BeforeAfterCurtainStage
          locale="zh-CN"
          activeTemplateId="executive-ivory-pro"
          activeAccentHex="#7F1D1D"
          onSelectTemplate={vi.fn()}
          onSelectAccent={vi.fn()}
          onUseTemplate={vi.fn()}
          useTemplateLabel="在工作台使用此模板"
        />
      </I18nProvider>,
    );

    const swatchGroup = screen.getByRole('group', { name: '预览出版色板' });
    expect(swatchGroup.className).toContain('gap-2');
    const swatchButtons = within(swatchGroup).getAllByRole('button');
    expect(swatchButtons.length).toBe(5);
    for (const swatch of swatchButtons) {
      expect(swatch.className).toContain('size-6');
    }

    const viewGroup = screen.getByRole('group', { name: '快捷切换对比视角' });
    const viewButtons = within(viewGroup).getAllByRole('button');
    expect(viewButtons.length).toBe(3);
    for (const btn of viewButtons) {
      expect(btn.className).toContain('min-h-6');
      expect(btn.className).toContain('max-sm:min-h-8');
    }

    const bottomFade = screen.getByTestId('hero-curtain-bottom-fade');
    expect(bottomFade).toHaveAttribute('aria-hidden', 'true');
    expect(bottomFade.className).toContain('pointer-events-none');
    expect(bottomFade.style.maskImage).toBe(
      'linear-gradient(to bottom, #000 calc(100% - 5rem), transparent 100%)',
    );
    expect(bottomFade.style.background).toBe('');

    const curtainSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/aha/BeforeAfterCurtainStage.tsx'),
      'utf-8',
    );
    expect(curtainSource).not.toContain('rgba(255, 255, 255');
  });

  it('[Neon P1-6 & P2-4] BentoWorkflowSection meets WCAG touch targets on Card 04 tabs and balances Card 04 height with a bottom status footer', () => {
    render(<BentoWorkflowSection locale="zh-CN" copy={LANDING_COPY['zh-CN']} />);

    const tablist = screen.getByRole('tablist');
    const tabs = within(tablist).getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    for (const tab of tabs) {
      expect(tab.className).toContain('min-h-6');
      expect(tab.className).toContain('max-sm:min-h-8');
    }

    const statusFooter = screen.getByTestId('bento-xray-status-footer');
    expect(statusFooter).toBeInTheDocument();
    expect(statusFooter.parentElement?.className).toContain('flex-1');
    expect(statusFooter.parentElement?.className).toContain('justify-between');
    expect(statusFooter.textContent).toContain('HR 6 秒视线热区');

    fireEvent.click(tabs[1]);
    expect(statusFooter.textContent).toContain('PDF CMap');
  });

  it('[Neon P1-6] TagGroup size="small" remove button expands touch hit area to >= 24x24px via pseudo-element', () => {
    const onRemove = vi.fn();
    render(
      <TagGroup label="Skills" size="small" onRemove={onRemove}>
        <Tag id="ts">TypeScript</Tag>
      </TagGroup>,
    );

    const removeBtn = screen.getByRole('button');
    expect(removeBtn.className).toContain('relative');
    expect(removeBtn.className).toContain('size-4');
    expect(removeBtn.className).toContain('after:absolute');
    expect(removeBtn.className).toContain('after:-inset-1');
  });

  it('[Neon P2-5 & P1-5] StandaloneAtsPage anchors JD Textarea border, formats 10 NBSP MB & clean ellipsis, and keeps TryOnFlagshipCard buttons HTML5-valid', async () => {
    const { container } = render(
      <I18nProvider>
        <StandaloneAtsPage
          onBackLanding={vi.fn()}
          onOpenStudio={vi.fn()}
          onImportToStudio={vi.fn()}
          isDark
        />
      </I18nProvider>,
    );

    // 1. JD Textarea shell carries explicit semantic border classes for dark mode visibility
    const jdTextarea = screen.getByRole('textbox', { name: '目标岗位描述（选填）' });
    const jdFieldShell = jdTextarea.parentElement;
    expect(jdFieldShell?.className).toContain('border');
    expect(jdFieldShell?.className).toContain('border-border-button-default');

    // 2. Clean typographic ellipsis without `。…` / `.…`
    const jdPlaceholder = jdTextarea.getAttribute('placeholder') || '';
    expect(jdPlaceholder.endsWith('…')).toBe(true);
    expect(jdPlaceholder).not.toMatch(/[。.]…$/);

    // 3. Non-breaking space between 10 and MB
    expect(container.textContent).toContain('10\u00A0MB');

    // 4. Load sample and verify TryOnFlagshipCard buttons contain no nested h1/h2/section
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /一键加载示例简历 \+ JD/ }));
    });
    const tryOnBtn = screen.getByTestId('ats-tryon-card-executive-ivory-pro');
    expect(tryOnBtn.tagName).toBe('BUTTON');
    expect(tryOnBtn.querySelectorAll('h1, h2, section, header, aside, article')).toHaveLength(0);

    // 5. Verify English locale placeholder also strips trailing period before ellipsis
    cleanup();
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');
    render(
      <I18nProvider>
        <StandaloneAtsPage
          onBackLanding={vi.fn()}
          onOpenStudio={vi.fn()}
          onImportToStudio={vi.fn()}
          isDark
        />
      </I18nProvider>,
    );
    const enJdTextarea = screen.getByRole('textbox', { name: 'Job description (optional)' });
    const enPlaceholder = enJdTextarea.getAttribute('placeholder') || '';
    expect(enPlaceholder.endsWith('…')).toBe(true);
    expect(enPlaceholder).not.toMatch(/\.…$/);
  });

  it('[Grok P2] globals.css preserves keyboard :focus-visible outline on .recharts-wrapper while suppressing pointer-only focus', () => {
    const globalsCss = fs.readFileSync(
      path.resolve(process.cwd(), 'src/styles/globals.css'),
      'utf-8',
    );

    expect(globalsCss).toContain('.recharts-wrapper:focus:not(:focus-visible)');
    expect(globalsCss).toContain('.recharts-wrapper :focus:not(:focus-visible)');
    expect(globalsCss).toMatch(
      /\.recharts-wrapper:focus-visible,\s*\.recharts-wrapper :focus-visible\s*\{[^}]*outline:\s*2px solid var\(--color-border-focus-ring\);[^}]*outline-offset:\s*2px;/,
    );
    expect(globalsCss).not.toMatch(
      /\.recharts-wrapper :focus-visible\s*\{\s*outline:\s*none;/,
    );
  });

  it('[Codex W2 P2-10] templateCatalog accurately describes default full-color digital PDF with opt-in B&W laser ink-safe print mode', () => {
    for (const tpl of RESUME_TEMPLATES) {
      expect(tpl.designHighlight).not.toContain('打印自动转省墨白底');
    }

    const executiveIvory = getTemplateById('executive-ivory-pro');
    const sidebarInk = getTemplateById('sidebar-ink-pro');
    expect(executiveIvory.designHighlight).toContain('默认电子投递原彩 PDF');
    expect(executiveIvory.designHighlight).toContain('按需开启办公黑白激光省墨模式');
    expect(sidebarInk.designHighlight).toContain('默认电子投递原彩 PDF');
    expect(sidebarInk.designHighlight).toContain('按需开启办公黑白激光省墨模式');
  });

  it('[Wave 3 Final P2] TemplateGalleryPanel renders zero Chinese residue in UI: EN across category pills, flagship heading, empty state, and typography tab', () => {
    // Preserve backwards-compatible zh-CN `label` while supplying English `englishLabel`
    expect(TEMPLATE_CATEGORIES.length).toBe(8);
    expect(TEMPLATE_CATEGORIES.some((c) => c.id === 'signature' && c.label === '旗舰惊艳' && c.englishLabel === 'Flagship')).toBe(true);
    for (const cat of TEMPLATE_CATEGORIES) {
      expect(cat.englishLabel.trim().length).toBeGreaterThan(0);
      expect(cat.englishLabel).not.toMatch(/\p{Script=Han}/u);
    }

    const collectVisibleUiTextAndAttrs = (root: HTMLElement): string[] => {
      const clone = root.cloneNode(true) as HTMLElement;
      // Exclude live miniature resume previews (which display the user's resume text)
      clone.querySelectorAll('[data-testid^="flagship-live-thumb-"]').forEach((el) => el.remove());
      const strings: string[] = [clone.textContent || ''];
      clone.querySelectorAll('[aria-label], [title], [placeholder]').forEach((el) => {
        for (const attr of ['aria-label', 'title', 'placeholder'] as const) {
          const val = el.getAttribute(attr);
          if (val) strings.push(val);
        }
      });
      return strings;
    };

    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');
    const { container } = render(
      <I18nProvider>
        <TemplateGalleryPanel
          document={DEFAULT_RESUME_DOCUMENT}
          capabilities={EDITION_CATALOG.community}
          onSelectTemplate={vi.fn()}
          onPreviewProTemplate={vi.fn()}
          onChangeLayout={vi.fn()}
          onJumpToBilingual={vi.fn()}
          onAutoFitOnePage={vi.fn()}
          onOpenUpgradeModal={vi.fn()}
        />
      </I18nProvider>,
    );

    // 1. All 8 category filter pills use English labels with zero Han characters
    for (const cat of TEMPLATE_CATEGORIES) {
      const pill = screen.getByRole('button', { name: cat.englishLabel });
      expect(pill).toBeInTheDocument();
      expect(pill.textContent || '').not.toMatch(/\p{Script=Han}/u);
    }

    // 2. Flagship showcase section aria-label & heading + Industry & Classic heading are fully localized
    const flagshipSection = screen.getByRole('region', { name: '5 Editorial Flagship Series' });
    expect(flagshipSection).toBeInTheDocument();
    expect(
      within(flagshipSection).getByRole('heading', {
        name: '5 Editorial Flagship Series (Live Try-On)',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Industry & Classic Templates (16)' })).toBeInTheDocument();
    expect(screen.getByText('Vector ATS-Friendly')).toBeInTheDocument();

    for (const sample of collectVisibleUiTextAndAttrs(container)) {
      expect(sample).not.toMatch(/\p{Script=Han}/u);
    }

    // 3. Empty filter state (Free + Flagship) also stays 100% English
    fireEvent.click(screen.getByRole('radio', { name: /^Free\s+\d+$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Flagship' }));
    expect(
      screen.getByText('No templates match the current filter. Try switching category or tier above.'),
    ).toBeInTheDocument();
    for (const sample of collectVisibleUiTextAndAttrs(container)) {
      expect(sample).not.toMatch(/\p{Script=Han}/u);
    }

    // 4. Typography sub-tab (including expanded R2 font packs & Section Order) has zero Chinese residue
    fireEvent.click(screen.getByRole('tab', { name: 'Layout, Color & Typography' }));
    fireEvent.click(screen.getByRole('button', { name: /Publication R2 Sliced Font Packs/ }));
    fireEvent.click(screen.getByRole('button', { name: /Section Order/ }));
    expect(screen.getByText('Editorial Color Palettes (24)')).toBeInTheDocument();
    expect(screen.getByText('Smart 1-Page Fit')).toBeInTheDocument();
    for (const sample of collectVisibleUiTextAndAttrs(container)) {
      expect(sample).not.toMatch(/\p{Script=Han}/u);
    }
  });
});
