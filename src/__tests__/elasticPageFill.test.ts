import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../App';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import {
  migrateResumeDocument,
  normalizeResumeDocument,
  type ResumeDocument,
} from '../core/resumeSchema';
import { I18nProvider, UI_LOCALE_STORAGE_KEY, translateUi } from '../core/i18n';
import { toast } from '../components/base/toast/toast';
import {
  TEMPLATE_MANIFEST_LIST,
  buildTemplateCssVars,
  estimateStaticExpandLevel,
  getFontScaleMetrics,
  getTemplateManifest,
  resolveElasticExpandAdjustments,
} from '../templates/renderer/templateManifest';
import {
  ELASTIC_MAX_SAFE_FILL,
  ELASTIC_SPARSE_MAX_EXPAND,
  ELASTIC_TARGET_FILL,
  fitSheetToOnePageDom,
  solveElasticExpandLevel,
  solveOnePageCompactLevel,
} from '../templates/renderer/onePageFitter';
import type { PhysicalPageMetrics } from '../templates/renderer/paginationEngine';
import {
  A4PageCanvas,
  applyGentleDualColumnBalance,
  convergeSheetElasticAndPagination,
} from '../templates/renderer/A4PageCanvas';
import { printResumeInIsolatedIframe } from '../templates/renderer/printChannel';
import { ResumeSheetRenderer } from '../templates/ResumeSheetRenderer';
import { TemplateGalleryPanel } from '../components/TemplateGalleryPanel';
import { getEffectiveCapabilities } from '../core/editionManager';

function makeMetrics(
  fill: number,
  options?: { pageHeightPx?: number; actualPageCount?: number; overflowMm?: number; measured?: boolean }
): PhysicalPageMetrics {
  const pageHeightPx = options?.pageHeightPx ?? 1122.5;
  const contentHeightPx = Number((pageHeightPx * fill).toFixed(1));
  const overflowMm =
    options?.overflowMm ??
    (contentHeightPx > pageHeightPx ? Number((((contentHeightPx - pageHeightPx) / 3.7795)).toFixed(1)) : 0);
  const actualPageCount =
    options?.actualPageCount ?? Math.max(1, Math.ceil((contentHeightPx - 1) / pageHeightPx));
  return {
    measured: options?.measured ?? true,
    pageHeightPx,
    contentHeightPx,
    actualPageCount,
    actualFillPercent: Math.max(1, Math.round(fill * 100)),
    overflowMm,
    pxPerMm: pageHeightPx / 297,
  };
}

describe('Adaptive Elastic A4 Page-Fill Engine', () => {
  it('defaults autoBalanceOnePage to true for legacy documents and preserves explicit false', () => {
    const legacyRaw = structuredClone(DEFAULT_RESUME_DOCUMENT) as unknown as Record<string, unknown>;
    const legacyLayout = { ...(legacyRaw.layout as Record<string, unknown>) };
    delete legacyLayout.autoBalanceOnePage;
    legacyRaw.layout = legacyLayout;

    const migrated = migrateResumeDocument(legacyRaw);
    expect(migrated.layout.autoBalanceOnePage).toBe(true);

    const disabledRaw = structuredClone(legacyRaw);
    (disabledRaw.layout as Record<string, unknown>).autoBalanceOnePage = false;
    const migratedDisabled = migrateResumeDocument(disabledRaw);
    expect(migratedDisabled.layout.autoBalanceOnePage).toBe(false);

    const normalized = normalizeResumeDocument({
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      layout: { ...DEFAULT_RESUME_DOCUMENT.layout, autoBalanceOnePage: false },
    });
    expect(normalized.layout.autoBalanceOnePage).toBe(false);
  });

  it('enforces 4-dimensional editorial ceilings and typographic hierarchy in resolveElasticExpandAdjustments & buildTemplateCssVars', () => {
    const adj0 = resolveElasticExpandAdjustments(0);
    const adjNeg = resolveElasticExpandAdjustments(-25);
    const adj65 = resolveElasticExpandAdjustments(65);
    const adj100 = resolveElasticExpandAdjustments(100);
    const adjOver = resolveElasticExpandAdjustments(250);

    expect(adj0.sectionGapMultiplier).toBe(1);
    expect(adj0.itemGapMultiplier).toBe(1);
    expect(adj0.bulletGapMultiplier).toBe(1);
    expect(adj0.padYDeltaMm).toBe(0);
    expect(adj0.lineHeightDelta).toBe(0);
    expect(adj0.bodyDeltaPx).toBe(0);
    expect(adj0.headerPadBottomExtraPx).toBe(0);
    expect(adjNeg).toEqual(adj0);
    expect(adjOver).toEqual(adj100);

    // Dimension 1 peaks at level 65
    expect(adj65.sectionGapMultiplier).toBeCloseTo(2.15, 2);
    expect(adj65.itemGapMultiplier).toBeCloseTo(1.85, 2);
    expect(adj65.bulletGapMultiplier).toBeCloseTo(2.25, 2);
    expect(adj65.padYDeltaMm).toBeCloseTo(4.0, 2);

    // Dimension 2 & 3 at level 100
    expect(adj100.lineHeightDelta).toBeCloseTo(0.22, 2);
    expect(adj100.bodyDeltaPx).toBeCloseTo(1.15, 2);
    expect(adj100.headlineDeltaPx).toBeCloseTo(1.1, 2);
    expect(adj100.sectionDeltaPx).toBeCloseTo(0.8, 2);
    expect(adj100.metaDeltaPx).toBeCloseTo(0.65, 2);
    expect(adj100.nameDeltaPx).toBeCloseTo(2.0, 2);
    expect(adj100.sidebarSectionGapPx).toBeCloseTo(22, 2);
    expect(adj100.headerPadBottomExtraPx).toBeCloseTo(8, 2);

    const stdLayout = {
      ...DEFAULT_RESUME_DOCUMENT.layout,
      density: 'standard' as const,
      fontScale: 'md' as const,
      compactLevel: 0,
      autoBalanceOnePage: true,
    };

    // Standard template at max expandLevel=100 respects all ceilings & 6-level type hierarchy
    const atsMax = buildTemplateCssVars(getTemplateManifest('ats-standard'), stdLayout, null, 100);
    expect(parseFloat(atsMax['--rs-pad-y'])).toBeLessThanOrEqual(15.5);
    expect(parseFloat(atsMax['--rs-gap-sec'])).toBeLessThanOrEqual(24);
    expect(parseFloat(atsMax['--rs-gap-item'])).toBeLessThanOrEqual(15);
    expect(parseFloat(atsMax['--rs-gap-bullet'])).toBeLessThanOrEqual(7);
    expect(parseFloat(atsMax['--rs-lh'])).toBeLessThanOrEqual(1.62);
    expect(parseFloat(atsMax['--rs-fs-body'])).toBeCloseTo(13.05, 2);
    expect(parseFloat(atsMax['--rs-fs-name'])).toBeGreaterThan(parseFloat(atsMax['--rs-fs-headline']));
    expect(parseFloat(atsMax['--rs-fs-headline'])).toBeGreaterThan(parseFloat(atsMax['--rs-fs-body']));
    expect(parseFloat(atsMax['--rs-fs-body'])).toBeGreaterThan(parseFloat(atsMax['--rs-fs-meta']));
    expect(parseFloat(atsMax['--rs-fs-sec'])).toBeGreaterThan(parseFloat(atsMax['--rs-fs-meta']));
    expect(atsMax['--rs-expand-level']).toBe('100');

    // MBB template enforces stricter line-height ceiling <= 1.54
    const mbbMax = buildTemplateCssVars(
      getTemplateManifest('finance-consulting-pro'),
      stdLayout,
      null,
      100
    );
    expect(parseFloat(mbbMax['--rs-lh'])).toBeLessThanOrEqual(1.54);
    expect(parseFloat(mbbMax['--rs-lh'])).toBeGreaterThan(1.34);

    // Dual-column templates emit sidebar & header breathing variables
    for (const tplId of ['deedy-modern-pro', 'product-growth-pro', 'sidebar-ink-pro', 'geek-pm-classic']) {
      const vars = buildTemplateCssVars(getTemplateManifest(tplId), stdLayout, null, 80);
      expect(parseFloat(vars['--rs-sidebar-section-gap'])).toBeGreaterThan(16);
      expect(parseFloat(vars['--rs-sidebar-section-gap'])).toBeLessThanOrEqual(22);
      expect(vars['--rs-sidebar-gap']).toBe(vars['--rs-sidebar-section-gap']);
      expect(parseFloat(vars['--rs-header-pb-extra'])).toBeGreaterThan(5);
      expect(parseFloat(vars['--rs-header-pb-extra'])).toBeLessThanOrEqual(8);
    }
  });

  it('strictly disables elastic expansion when compactLevel > 0 or autoBalanceOnePage is false', () => {
    const manifest = getTemplateManifest('product-growth-pro');
    const baseLayout = {
      ...DEFAULT_RESUME_DOCUMENT.layout,
      density: 'standard' as const,
      fontScale: 'md' as const,
      compactLevel: 0,
      autoBalanceOnePage: true,
    };

    const baselineVars = buildTemplateCssVars(manifest, baseLayout, null, 0);
    const expandedVars = buildTemplateCssVars(manifest, baseLayout, null, 80);
    expect(parseFloat(expandedVars['--rs-gap-sec'])).toBeGreaterThan(parseFloat(baselineVars['--rs-gap-sec']));
    expect(parseFloat(expandedVars['--rs-lh'])).toBeGreaterThan(parseFloat(baselineVars['--rs-lh']));

    // autoBalanceOnePage: false forces effectiveExpand = 0 even if caller passes 90
    const disabledVars = buildTemplateCssVars(
      manifest,
      { ...baseLayout, autoBalanceOnePage: false },
      null,
      90
    );
    expect(disabledVars['--rs-expand-level']).toBe('0');
    expect(disabledVars['--rs-gap-sec']).toBe(baselineVars['--rs-gap-sec']);
    expect(disabledVars['--rs-lh']).toBe(baselineVars['--rs-lh']);
    expect(disabledVars['--rs-fs-body']).toBe(baselineVars['--rs-fs-body']);

    // compactLevel > 0 forces effectiveExpand = 0 even if autoBalanceOnePage is true
    const compactOnly = buildTemplateCssVars(
      manifest,
      { ...baseLayout, compactLevel: 35, autoBalanceOnePage: true },
      null,
      0
    );
    const compactWithExpand = buildTemplateCssVars(
      manifest,
      { ...baseLayout, compactLevel: 35, autoBalanceOnePage: true },
      null,
      95
    );
    expect(compactWithExpand).toEqual(compactOnly);
    expect(compactWithExpand['--rs-expand-level']).toBe('0');
  });

  it('converges via binary search in <= 7 steps, prevents overflow, skips full/multi-page sheets, and clamps sparse drafts', () => {
    // 1) Already overflowing page 1 -> immediately return 0
    const overflowProbe = vi.fn(() => makeMetrics(1.08, { actualPageCount: 2, overflowMm: 23.5 }));
    const overflowRes = solveElasticExpandLevel(overflowProbe);
    expect(overflowRes.expandLevel).toBe(0);
    expect(overflowRes.iterations).toBe(0);
    expect(overflowProbe).toHaveBeenCalledTimes(1);

    // 2) Already in golden zone (>= 90.5%) -> immediately return 0
    const alreadyFull = solveElasticExpandLevel(() => makeMetrics(0.92));
    expect(alreadyFull.expandLevel).toBe(0);
    expect(alreadyFull.iterations).toBe(0);

    // 3) Very sparse draft (< 38%) -> clamped to <= 35 to avoid huge unsightly gaps
    const sparseRes = solveElasticExpandLevel((lvl) => makeMetrics(0.24 + lvl * 0.002));
    expect(sparseRes.clampedSparseDraft).toBe(true);
    expect(sparseRes.expandLevel).toBeGreaterThan(0);
    expect(sparseRes.expandLevel).toBeLessThanOrEqual(ELASTIC_SPARSE_MAX_EXPAND);
    expect(sparseRes.iterations).toBeLessThanOrEqual(7);

    // 4) Typical under-filled single page (64% base -> grows linearly to 97% at level 100)
    // Should safely settle within [TARGET_FILL, MAX_SAFE_FILL] without overflowing page 1
    const normalRes = solveElasticExpandLevel((lvl) => {
      const fill = 0.64 + lvl * 0.0033;
      return makeMetrics(fill, {
        actualPageCount: fill > 1.0 ? 2 : 1,
        overflowMm: fill > 1.0 ? Number(((fill - 1) * 297).toFixed(1)) : 0,
      });
    });
    expect(normalRes.clampedSparseDraft).toBe(false);
    expect(normalRes.iterations).toBeLessThanOrEqual(7);
    expect(normalRes.expandLevel).toBeGreaterThan(50);
    const settledFill = normalRes.metrics.contentHeightPx / normalRes.metrics.pageHeightPx;
    expect(settledFill).toBeGreaterThanOrEqual(ELASTIC_TARGET_FILL);
    expect(settledFill).toBeLessThanOrEqual(ELASTIC_MAX_SAFE_FILL);
    expect(normalRes.metrics.actualPageCount).toBe(1);
    expect(normalRes.metrics.overflowMm).toBe(0);

    // 5) Sudden cliff overflow back-off: level >= 42 suddenly wraps an extra line and hits page 2
    const cliffRes = solveElasticExpandLevel((lvl) => {
      if (lvl >= 42) {
        return makeMetrics(1.03, { actualPageCount: 2, overflowMm: 9.0 });
      }
      return makeMetrics(0.76 + lvl * 0.004);
    });
    expect(cliffRes.expandLevel).toBe(41);
    expect(cliffRes.metrics.actualPageCount).toBe(1);
    expect(cliffRes.metrics.overflowMm).toBe(0);
    expect(cliffRes.iterations).toBeLessThanOrEqual(7);
  });

  it('estimates static expandLevel deterministically for thumbnailMode', () => {
    const dualManifest = getTemplateManifest('product-growth-pro');
    const singleManifest = getTemplateManifest('executive-ivory-pro');
    const stdDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);

    const dualEst = estimateStaticExpandLevel(stdDoc, dualManifest);
    const singleEst = estimateStaticExpandLevel(stdDoc, singleManifest);
    expect(dualEst).toBeGreaterThan(0);
    expect(dualEst).toBeLessThanOrEqual(78);
    expect(singleEst).toBeGreaterThanOrEqual(0);
    expect(singleEst).toBeLessThanOrEqual(78);

    // Disabled or compact -> 0
    expect(
      estimateStaticExpandLevel(
        { ...stdDoc, layout: { ...stdDoc.layout, autoBalanceOnePage: false } },
        dualManifest
      )
    ).toBe(0);
    expect(
      estimateStaticExpandLevel(
        { ...stdDoc, layout: { ...stdDoc.layout, compactLevel: 20 } },
        dualManifest
      )
    ).toBe(0);
    expect(estimateStaticExpandLevel({ ...stdDoc, locale: 'bilingual' }, dualManifest)).toBe(0);

    // Very sparse doc stays <= 35
    const sparseDoc: ResumeDocument = {
      ...structuredClone(stdDoc),
      basics: { ...stdDoc.basics, summary: '' },
      experience: [],
      projects: [],
      skills: [],
      certifications: [],
    };
    expect(estimateStaticExpandLevel(sparseDoc, singleManifest)).toBeLessThanOrEqual(35);

    // Thumbnail rendering attaches positive data-elastic-expand-level without DOM loops
    const { container } = render(
      React.createElement(ResumeSheetRenderer, {
        document: stdDoc,
        previewTemplateId: 'product-growth-pro',
        thumbnailMode: true,
      })
    );
    const thumbSheet = container.querySelector<HTMLElement>('[data-resume-sheet="true"]');
    expect(Number(thumbSheet?.getAttribute('data-elastic-expand-level'))).toBe(dualEst);
    cleanup();
  });

  it('renders cleanly in jsdom zero-height environment and exposes the Auto-Fill 1 Page switch in TemplateGalleryPanel', () => {
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    const { container } = render(
      React.createElement(ResumeSheetRenderer, {
        document: doc,
        previewTemplateId: 'deedy-modern-pro',
      })
    );
    const sheet = container.querySelector<HTMLElement>('[data-resume-sheet="true"]');
    expect(sheet).not.toBeNull();
    // jsdom has scrollHeight === 0 -> gracefully stays at expandLevel 0 without crashing
    expect(sheet?.getAttribute('data-elastic-expand-level')).toBe('0');
    cleanup();

    const onChangeLayout = vi.fn();
    render(
      React.createElement(TemplateGalleryPanel, {
        document: doc,
        capabilities: getEffectiveCapabilities({
          tier: 'pro',
          licenseKey: 'PRO-TEST',
          sandboxPreviewEnabled: false,
        }),
        defaultSubTab: 'typography',
        onSelectTemplate: vi.fn(),
        onChangeLayout,
        onOpenUpgradeModal: vi.fn(),
      })
    );

    const toggle = screen.getByRole('switch', {
      name: '自适应黄金满版（单页自动平衡留白）',
    });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(onChangeLayout).toHaveBeenCalledWith({ autoBalanceOnePage: false });
    cleanup();
  });

  // ================= 双盲审 P1 + P2 全面清零专项回归套件 =================

  it('[P2-02] guarantees sectionHeading >= body, bodyDelta <= 1.15px, and lineHeight ceilings across all 189 (21 templates x 3 densities x 3 fontScales) combinations at expandLevel=100', () => {
    const densities: Array<'compact' | 'standard' | 'comfortable'> = [
      'compact',
      'standard',
      'comfortable',
    ];
    const fontScales: Array<'sm' | 'md' | 'lg'> = ['sm', 'md', 'lg'];
    let checked = 0;

    for (const manifest of TEMPLATE_MANIFEST_LIST) {
      const isMbb =
        manifest.id === 'finance-consulting-pro' || manifest.layoutVariant === 'mbb-classic';
      const lhCap = isMbb ? 1.54 : 1.62;

      for (const density of densities) {
        for (const fontScale of fontScales) {
          const baseScale = getFontScaleMetrics(fontScale);
          const vars = buildTemplateCssVars(
            manifest,
            {
              ...DEFAULT_RESUME_DOCUMENT.layout,
              density,
              fontScale,
              compactLevel: 0,
              autoBalanceOnePage: true,
            },
            null,
            100
          );

          const bodyPx = parseFloat(vars['--rs-fs-body']);
          const sectionPx = parseFloat(vars['--rs-fs-sec']);
          const metaPx = parseFloat(vars['--rs-fs-meta']);
          const lh = parseFloat(vars['--rs-lh']);
          const bodyDelta = Number((bodyPx - baseScale.bodyPx).toFixed(3));

          expect(bodyDelta).toBeLessThanOrEqual(1.15);
          expect(sectionPx).toBeGreaterThanOrEqual(bodyPx);
          expect(bodyPx).toBeGreaterThan(metaPx);
          expect(lh).toBeLessThanOrEqual(lhCap);
          checked += 1;
        }
      }
    }

    expect(checked).toBe(189);
  });

  it('[P1-01] preserves exact 6abe38b baseline geometry at expandLevel=0, autoBalanceOnePage=false, and compactLevel>0', () => {
    const baselineSpecs = [
      { id: 'product-growth-pro', sidebarWidthMm: 46, pagePadXMm: 13, pagePadYMm: 10.5 },
      { id: 'deedy-modern-pro', sidebarWidthMm: 56, pagePadXMm: 12.5, pagePadYMm: 10 },
      { id: 'sidebar-ink-pro', sidebarWidthMm: 48, pagePadXMm: 11, pagePadYMm: 10 },
      { id: 'geek-pm-classic', sidebarWidthMm: 48, pagePadXMm: 11, pagePadYMm: 10 },
    ] as const;

    for (const spec of baselineSpecs) {
      const manifest = getTemplateManifest(spec.id);
      expect(manifest.sidebarWidthMm).toBe(spec.sidebarWidthMm);
      expect(manifest.tokens.pagePadXMm).toBe(spec.pagePadXMm);
      expect(manifest.tokens.pagePadYMm).toBe(spec.pagePadYMm);

      const layout0 = {
        ...DEFAULT_RESUME_DOCUMENT.layout,
        density: 'standard' as const,
        fontScale: 'md' as const,
        compactLevel: 0,
        autoBalanceOnePage: true,
      };
      const vars0 = buildTemplateCssVars(manifest, layout0, null, 0);
      expect(vars0['--rs-sidebar-w']).toBe(`${spec.sidebarWidthMm}mm`);
      expect(vars0['--rs-pad-x']).toBe(`${spec.pagePadXMm}mm`);
      expect(vars0['--rs-pad-y']).toBe(`${spec.pagePadYMm}mm`);
      expect(vars0['--rs-header-pb-extra']).toBe('0px');
      expect(vars0['--rs-elastic-rail-pt-extra']).toBe('0px');
      expect(vars0['--rs-elastic-bullet-mt-extra']).toBe('0px');
      expect(vars0['--rs-elastic-bullet-gap-extra']).toBe('0px');
      expect(vars0['--rs-elastic-item-gap-extra']).toBe('0px');
      expect(vars0['--rs-elastic-sidebar-main-px-extra']).toBe('0px');
      expect(vars0['--rs-deedy-left-col']).toBe('30%');
      expect(vars0['--rs-split-align']).toBe('start');
      expect(vars0['--rs-snug-lh']).toBe('1.375');

      // autoBalanceOnePage=false forces exact baseline even when expandLevel=100 is passed
      const varsOff = buildTemplateCssVars(
        manifest,
        { ...layout0, autoBalanceOnePage: false },
        null,
        100
      );
      expect(varsOff).toEqual(vars0);

      // compactLevel > 0 forces zero elastic offset
      const varsCompact0 = buildTemplateCssVars(
        manifest,
        { ...layout0, compactLevel: 40, autoBalanceOnePage: true },
        null,
        0
      );
      const varsCompact100 = buildTemplateCssVars(
        manifest,
        { ...layout0, compactLevel: 40, autoBalanceOnePage: true },
        null,
        100
      );
      expect(varsCompact100).toEqual(varsCompact0);
      expect(varsCompact100['--rs-sidebar-w']).toBe(`${spec.sidebarWidthMm}mm`);
      expect(varsCompact100['--rs-pad-x']).toBe(`${spec.pagePadXMm}mm`);
      expect(varsCompact100['--rs-elastic-rail-pt-extra']).toBe('0px');
      expect(varsCompact100['--rs-elastic-bullet-mt-extra']).toBe('0px');

      // expandLevel > 0 gently widens sidebar width only while expanding
      const varsExpanded = buildTemplateCssVars(manifest, layout0, null, 100);
      expect(parseFloat(varsExpanded['--rs-sidebar-w'])).toBeGreaterThan(spec.sidebarWidthMm);
    }
  });

  it('[P2-03] returns 0 in estimateStaticExpandLevel for multi-page dual-column sidebar overflow (25 skill groups + 18 education entries)', () => {
    const manifest = getTemplateManifest('product-growth-pro');
    const heavySidebarDoc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      skills: Array.from({ length: 25 }, (_, i) => ({
        id: `sk-${i}`,
        category: `核心能力组 ${i + 1}`,
        items: ['React 19', 'TypeScript', '分布式系统', '指标体系建设'],
      })),
      education: Array.from({ length: 18 }, (_, i) => ({
        id: `edu-${i}`,
        school: `测试大学学院 ${i + 1}`,
        degree: '硕士',
        major: '计算机科学与技术',
        location: '上海',
        startDate: '2018.09',
        endDate: '2021.06',
        gpa: '3.9/4.0',
        honors: '国家奖学金',
      })),
    };

    expect(estimateStaticExpandLevel(heavySidebarDoc, manifest)).toBe(0);
    expect(estimateStaticExpandLevel(heavySidebarDoc, getTemplateManifest('sidebar-ink-pro'))).toBe(0);
    expect(estimateStaticExpandLevel(heavySidebarDoc, getTemplateManifest('deedy-modern-pro'))).toBe(0);
  });

  it('[P1-02] preserves forceResolveElastic via OR latch across ResizeObserver debounce and subscribes/unsubscribes document.fonts loadingdone', async () => {
    vi.useFakeTimers();
    const originalRO = globalThis.ResizeObserver;
    const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    let roCallback: ResizeObserverCallback | null = null;
    const fontListeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
    let resolveFontsReady!: () => void;
    const fontsReadyPromise = new Promise<void>((resolve) => {
      resolveFontsReady = resolve;
    });

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }

    const addEventListenerSpy = vi.fn((type: string, cb: EventListenerOrEventListenerObject) => {
      if (!fontListeners.has(type)) fontListeners.set(type, new Set());
      fontListeners.get(type)!.add(cb);
    });
    const removeEventListenerSpy = vi.fn((type: string, cb: EventListenerOrEventListenerObject) => {
      fontListeners.get(type)?.delete(cb);
    });

    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        ready: fontsReadyPromise,
        addEventListener: addEventListenerSpy,
        removeEventListener: removeEventListenerSpy,
      },
    });

    const pageH = 1122.5;
    let simulatedFontScale = 1.0;

    const mockRect = (top: number, height: number): DOMRect =>
      ({
        top,
        bottom: top + height,
        left: 0,
        right: 794,
        width: 794,
        height,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    try {
      const sheetRef = React.createRef<HTMLDivElement>();
      const manifest = getTemplateManifest('ats-standard');
      const { unmount } = render(
        React.createElement(A4PageCanvas, {
          manifest,
          docId: 'font-or-latch-doc',
          layout: {
            ...DEFAULT_RESUME_DOCUMENT.layout,
            compactLevel: 0,
            autoBalanceOnePage: true,
          },
          contentKey: 'stable-content',
          structuralKey: 'stable-struct',
          sheetRef,
          children: React.createElement(
            'div',
            { 'data-resume-flow-column': 'main' },
            React.createElement('div', { 'data-resume-item': 'avoid' }, 'Block')
          ),
        })
      );

      const sheetEl = sheetRef.current!;
      const rulerEl = sheetEl.querySelector<HTMLElement>('.a4-mm-ruler')!;
      const itemEl = sheetEl.querySelector<HTMLElement>('[data-resume-item]')!;

      const dynamicContentBottom = () => {
        const lvl = parseFloat(sheetEl.style.getPropertyValue('--rs-expand-level') || '0') || 0;
        // Before late font loads: 64% base -> solves to high expandLevel; after late font loads (scale 1.55): base > 95% -> must drop to 0
        return (680 + lvl * 3.5) * simulatedFontScale;
      };

      Object.defineProperty(rulerEl, 'offsetHeight', { configurable: true, get: () => pageH });
      Object.defineProperty(rulerEl, 'offsetWidth', { configurable: true, get: () => 794 });
      rulerEl.getBoundingClientRect = () => mockRect(0, pageH);
      sheetEl.getBoundingClientRect = () => mockRect(0, Math.max(pageH, dynamicContentBottom()));
      Object.defineProperty(sheetEl, 'scrollHeight', {
        configurable: true,
        get: () => Math.max(pageH, dynamicContentBottom()),
      });
      itemEl.getBoundingClientRect = () => mockRect(40, dynamicContentBottom() - 40);

      // Initial fonts.ready resolves while fontScale=1.0 -> solves to positive expandLevel
      await act(async () => {
        resolveFontsReady();
        await Promise.resolve();
      });
      // Immediately simulate ResizeObserver(false) firing in same frame BEFORE debounce expires
      act(() => {
        roCallback?.([], {} as ResizeObserver);
        vi.advanceTimersByTime(160);
      });
      const initialLevel = Number(sheetEl.getAttribute('data-elastic-expand-level'));
      expect(initialLevel).toBeGreaterThan(20);

      // Now a late font subset finishes loading (widens text so previous level overflows page 2)
      simulatedFontScale = 1.52;
      expect(addEventListenerSpy).toHaveBeenCalledWith('loadingdone', expect.any(Function));
      act(() => {
        fontListeners.get('loadingdone')?.forEach((fn) => {
          if (typeof fn === 'function') fn(new Event('loadingdone'));
        });
        // Immediately followed by a non-forced ResizeObserver(false) callback before timer runs
        roCallback?.([], {} as ResizeObserver);
        vi.advanceTimersByTime(160);
      });

      // Because OR latch preserved forceResolveElastic=true and loadingdone invalidated signature,
      // canvas re-solves cleanly down to 0 instead of staying stuck at initialLevel
      expect(Number(sheetEl.getAttribute('data-elastic-expand-level'))).toBe(0);

      unmount();
      expect(removeEventListenerSpy).toHaveBeenCalledWith('loadingdone', expect.any(Function));
      expect(fontListeners.get('loadingdone')?.size ?? 0).toBe(0);
    } finally {
      vi.useRealTimers();
      globalThis.ResizeObserver = originalRO;
      if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
      else Reflect.deleteProperty(document, 'fonts');
      cleanup();
    }
  });

  it('[P1-03 + P2-01] enforces dual-column ceilings (28/18/8/22), skips balance on sparse drafts, and rolls back when pagination pushes into page 2', () => {
    const pageH = 1122.5;
    const mockRect = (top: number, height: number): DOMRect =>
      ({
        top,
        bottom: top + height,
        left: 0,
        right: 794,
        width: 794,
        height,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    const buildDualSheet = () => {
      const sheet = document.createElement('div');
      sheet.dataset.resumeSheet = 'true';
      const mainCol = document.createElement('div');
      mainCol.setAttribute('data-resume-flow-column', 'main');
      const mainSec = document.createElement('section');
      mainSec.setAttribute('data-resume-section', 'experience');
      const mainItem = document.createElement('article');
      mainItem.setAttribute('data-resume-item', 'avoid');
      mainSec.append(mainItem);
      mainCol.append(mainSec);

      const sideCol = document.createElement('aside');
      sideCol.setAttribute('data-resume-flow-column', 'sidebar');
      const sideSec1 = document.createElement('section');
      sideSec1.setAttribute('data-resume-section', 'skills');
      const sideTitle1 = document.createElement('h2');
      sideTitle1.setAttribute('data-resume-section-title', 'true');
      const sideItem1 = document.createElement('div');
      sideItem1.setAttribute('data-resume-item', 'avoid');
      sideSec1.append(sideTitle1, sideItem1);

      const sideSec2 = document.createElement('section');
      sideSec2.setAttribute('data-resume-section', 'education');
      const sideTitle2 = document.createElement('h2');
      sideTitle2.setAttribute('data-resume-section-title', 'true');
      const sideItem2 = document.createElement('div');
      sideItem2.setAttribute('data-resume-item', 'avoid');
      sideSec2.append(sideTitle2, sideItem2);

      sideCol.append(sideSec1, sideSec2);
      sheet.append(mainCol, sideCol);
      document.body.append(sheet);
      return { sheet, mainCol, mainItem, sideCol, sideTitle1, sideItem1, sideTitle2, sideItem2 };
    };

    // 1) Ceiling test: 28 / 18 / 8 / max(baseSidebarSec, 22)
    {
      const { sheet, mainItem, sideCol, sideTitle1, sideItem1, sideTitle2, sideItem2 } =
        buildDualSheet();
      const manifest = getTemplateManifest('product-growth-pro');
      const baseVars = buildTemplateCssVars(
        manifest,
        { ...DEFAULT_RESUME_DOCUMENT.layout, compactLevel: 0, autoBalanceOnePage: true },
        null,
        75
      );
      sheet.getBoundingClientRect = () => mockRect(0, pageH);
      Object.defineProperty(sheet, 'scrollHeight', { configurable: true, get: () => pageH });
      mainItem.getBoundingClientRect = () => mockRect(60, 880); // bottom 940
      sideTitle1.getBoundingClientRect = () => mockRect(60, 20);
      sideItem1.getBoundingClientRect = () => mockRect(90, 200);
      sideTitle2.getBoundingClientRect = () => mockRect(310, 20);
      sideItem2.getBoundingClientRect = () => mockRect(340, 260); // bottom 600 -> deficit 340px

      const applied = applyGentleDualColumnBalance(sheet, baseVars, pageH, 1);
      expect(applied).toBe(true);
      expect(sideCol.getAttribute('data-elastic-col-balanced')).toBe('true');
      expect(parseFloat(sideCol.style.getPropertyValue('--rs-gap-sec'))).toBeLessThanOrEqual(28);
      expect(parseFloat(sideCol.style.getPropertyValue('--rs-gap-item'))).toBeLessThanOrEqual(18);
      expect(parseFloat(sideCol.style.getPropertyValue('--rs-gap-bullet'))).toBeLessThanOrEqual(8);
      expect(
        parseFloat(sideCol.style.getPropertyValue('--rs-sidebar-section-gap'))
      ).toBeLessThanOrEqual(Math.max(parseFloat(baseVars['--rs-sidebar-section-gap']), 22));
      sheet.remove();
    }

    // 2) Sparse draft (< 38% base fill -> clampedSparseDraft=true) must skip dual-column balance
    {
      const { sheet, mainItem, sideCol, sideTitle1, sideItem1, sideTitle2, sideItem2 } =
        buildDualSheet();
      const manifest = getTemplateManifest('product-growth-pro');
      sheet.getBoundingClientRect = () => mockRect(0, pageH);
      Object.defineProperty(sheet, 'scrollHeight', { configurable: true, get: () => pageH });
      mainItem.getBoundingClientRect = () => {
        const lvl = parseFloat(sheet.style.getPropertyValue('--rs-expand-level') || '0') || 0;
        return mockRect(60, 280 + lvl * 2); // ~30% fill -> sparse draft
      };
      sideTitle1.getBoundingClientRect = () => mockRect(60, 20);
      sideItem1.getBoundingClientRect = () => mockRect(85, 60);
      sideTitle2.getBoundingClientRect = () => mockRect(155, 20);
      sideItem2.getBoundingClientRect = () => mockRect(180, 60); // deficit > 100px

      const res = convergeSheetElasticAndPagination(
        sheet,
        {
          manifest,
          layout: { ...DEFAULT_RESUME_DOCUMENT.layout, compactLevel: 0, autoBalanceOnePage: true },
        },
        { pageHeightPx: pageH, scale: 1, hasRealDomLayout: true }
      );
      expect(res.clampedSparseDraft).toBe(true);
      expect(res.expandLevel).toBeLessThanOrEqual(ELASTIC_SPARSE_MAX_EXPAND);
      expect(res.balancedDualColumn).toBe(false);
      expect(sideCol.getAttribute('data-elastic-col-balanced')).toBeNull();
      sheet.remove();
    }

    // 3) P1-03: Balance passes its own 0.925 bottom check, then pagination pushes title+item into page 2 -> MUST roll back
    {
      const { sheet, mainItem, sideCol, sideTitle1, sideItem1, sideTitle2, sideItem2 } =
        buildDualSheet();
      const manifest = getTemplateManifest('product-growth-pro');
      const isBalanced = () => sideCol.getAttribute('data-elastic-col-balanced') === 'true';
      const getPush = (el: HTMLElement) => Number(el.getAttribute('data-page-push-px') || '0');

      sheet.getBoundingClientRect = () => {
        const push = getPush(sideTitle2) + getPush(sideItem2);
        return mockRect(0, push > 0 ? pageH + 140 : pageH);
      };
      Object.defineProperty(sheet, 'scrollHeight', {
        configurable: true,
        get: () => {
          const push = getPush(sideTitle2) + getPush(sideItem2);
          return push > 0 ? pageH + 140 : pageH;
        },
      });
      mainItem.getBoundingClientRect = () => {
        const lvl = parseFloat(sheet.style.getPropertyValue('--rs-expand-level') || '0') || 0;
        // At lvl=0: 700px (~66%), at lvl=65: 980px (~91%), at lvl=80: 1020px (~94.5%)
        return mockRect(40, 660 + lvl * 4.5);
      };
      sideTitle1.getBoundingClientRect = () => mockRect(40, 20);
      sideItem1.getBoundingClientRect = () => mockRect(70, 420);
      sideTitle2.getBoundingClientRect = () => {
        const push = getPush(sideTitle2);
        // Unbalanced: well inside page 1 (bottom 780). Balanced: title sits at 1015, item below crosses 6mm safety line (1099.8px)
        return mockRect((isBalanced() ? 1015 : 520) + push, 20);
      };
      sideItem2.getBoundingClientRect = () => {
        const push = getPush(sideTitle2) + getPush(sideItem2);
        // When balanced: title(1015..1035) + item(1038..1108) -> item bottom 1108 > 1099.8 -> pagination pushes onto page 2!
        // Note: sideItem2 bottom <= pageH * 0.925? Set to 1036 for title and 1106 for item? Wait: measureColumnContentBottom reads both!
        // With pageH=1122.5, pageContentBottom = 1122.5 - 23 = 1099.5, while safeMaxBottom = min(1038.3, tallerBottom+10).
        // Simulate title at 1010..1030 (<= 1038) and tall item at 1032..1115 where only item crosses 1099.5 after pagination or
        // simulate pagination pushing sideItem2 whose bottom is 1035? Wait: 6mm safety margin is ~23px (bottom 1099.5).
        // Use a realistic title keepWithNext + taller bottom (mainItem at 1030, sideItem2 at 1035 with height 75 when balanced -> 1110 -> wait).
        // Instead, simulate non-linear reflow where pagination pushes sideTitle2 when balanced:
        return mockRect((isBalanced() ? 1016 : 550) + push, isBalanced() ? 92 : 180);
      };
      // To make applyGentleDualColumnBalance itself accept (updatedShorterBottom <= 1038.3) while pagination's keepWithNext/avoid pushes,
      // make sideItem2 have height 18 during balance check, or have an avoid block whose bottom is 1104 only during pagination pass:
      let balanceCompleted = false;
      const origTitleRect = sideTitle2.getBoundingClientRect;
      sideTitle2.getBoundingClientRect = () => {
        const push = getPush(sideTitle2);
        if (isBalanced() && balanceCompleted) {
          return mockRect(1080 + push, 20);
        }
        return origTitleRect();
      };
      sideItem2.getBoundingClientRect = () => {
        const push = getPush(sideTitle2) + getPush(sideItem2);
        if (isBalanced()) {
          if (!balanceCompleted) {
            balanceCompleted = true;
            return mockRect(940, 70); // 1010 <= 1038.3 -> passes balance guard
          }
          return mockRect(1102 + push, 30); // pagination sees 1132 > 1099.5 -> pushes to page 2
        }
        return mockRect(550 + push, 180);
      };

      const res = convergeSheetElasticAndPagination(
        sheet,
        {
          manifest,
          layout: { ...DEFAULT_RESUME_DOCUMENT.layout, compactLevel: 0, autoBalanceOnePage: true },
        },
        { pageHeightPx: pageH, scale: 1, hasRealDomLayout: true }
      );

      expect(res.expandLevel).toBeGreaterThan(0);
      expect(res.balancedDualColumn).toBe(false);
      expect(sideCol.getAttribute('data-elastic-col-balanced')).toBeNull();
      expect(res.metrics.actualPageCount).toBe(1);
      expect(res.metrics.overflowMm).toBe(0);
      sheet.remove();
    }
  });

  it('[P1-05 + P1-06 + P2-04] clears signature & column overrides on mobile hide/restore, defers typing binary search, and re-reports metrics on toggle change', () => {
    vi.useFakeTimers();
    const originalRO = globalThis.ResizeObserver;
    let roCallback: ResizeObserverCallback | null = null;
    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    const pageH = 1122.5;
    let visible = true;
    const mockRect = (top: number, height: number, width = 794): DOMRect =>
      ({
        top,
        bottom: top + height,
        left: 0,
        right: width,
        width,
        height,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    try {
      const sheetRef = React.createRef<HTMLDivElement>();
      const onMetrics = vi.fn();
      const manifest = getTemplateManifest('product-growth-pro');
      const baseLayout = {
        ...DEFAULT_RESUME_DOCUMENT.layout,
        compactLevel: 0,
        autoBalanceOnePage: true,
      };

      const renderTree = (props: {
        layout: typeof baseLayout;
        contentKey: string;
        structuralKey: string;
      }) =>
        React.createElement(A4PageCanvas, {
          manifest,
          docId: 'mobile-hide-doc',
          layout: props.layout,
          contentKey: props.contentKey,
          structuralKey: props.structuralKey,
          sheetRef,
          onPhysicalMetricsChange: onMetrics,
          children: [
            React.createElement(
              'div',
              { key: 'main', 'data-resume-flow-column': 'main' },
              React.createElement(
                'section',
                { 'data-resume-section': 'experience' },
                React.createElement('div', { 'data-resume-item': 'avoid' }, 'Main')
              )
            ),
            React.createElement(
              'aside',
              { key: 'sidebar', 'data-resume-flow-column': 'sidebar' },
              React.createElement(
                'section',
                { 'data-resume-section': 'skills' },
                React.createElement('div', { 'data-resume-item': 'avoid' }, 'S1')
              ),
              React.createElement(
                'section',
                { 'data-resume-section': 'education' },
                React.createElement('div', { 'data-resume-item': 'avoid' }, 'S2')
              )
            ),
          ],
        });

      const { rerender } = render(
        renderTree({ layout: baseLayout, contentKey: 'v1', structuralKey: 's1' })
      );

      const sheetEl = sheetRef.current!;
      const rulerEl = sheetEl.querySelector<HTMLElement>('.a4-mm-ruler')!;
      const mainItem = sheetEl.querySelector<HTMLElement>(
        '[data-resume-flow-column="main"] [data-resume-item]'
      )!;
      const sideCol = sheetEl.querySelector<HTMLElement>('[data-resume-flow-column="sidebar"]')!;
      const sideItems = Array.from(sideCol.querySelectorAll<HTMLElement>('[data-resume-item]'));

      let baseMainHeight = 680;
      const dynamicMainHeight = () => {
        const lvl = parseFloat(sheetEl.style.getPropertyValue('--rs-expand-level') || '0') || 0;
        return baseMainHeight + lvl * 3.5;
      };

      Object.defineProperty(rulerEl, 'offsetHeight', {
        configurable: true,
        get: () => (visible ? pageH : 0),
      });
      Object.defineProperty(rulerEl, 'offsetWidth', {
        configurable: true,
        get: () => (visible ? 794 : 0),
      });
      rulerEl.getBoundingClientRect = () => (visible ? mockRect(0, pageH) : mockRect(0, 0, 0));
      sheetEl.getBoundingClientRect = () =>
        visible ? mockRect(0, Math.max(pageH, dynamicMainHeight())) : mockRect(0, 0, 0);
      Object.defineProperty(sheetEl, 'scrollHeight', {
        configurable: true,
        get: () => (visible ? Math.max(pageH, dynamicMainHeight()) : 0),
      });
      mainItem.getBoundingClientRect = () =>
        visible ? mockRect(40, dynamicMainHeight() - 40) : mockRect(0, 0, 0);
      sideItems[0].getBoundingClientRect = () => (visible ? mockRect(40, 180) : mockRect(0, 0, 0));
      sideItems[1].getBoundingClientRect = () => (visible ? mockRect(240, 180) : mockRect(0, 0, 0));

      // Trigger first real solve via ResizeObserver / structure change
      rerender(renderTree({ layout: baseLayout, contentKey: 'v1', structuralKey: 's2' }));
      const expandedLevel = Number(sheetEl.getAttribute('data-elastic-expand-level'));
      expect(expandedLevel).toBeGreaterThan(20);
      expect(sideCol.getAttribute('data-elastic-col-balanced')).toBe('true');

      // P1-06: Content-only typing change (same structuralKey, different contentKey) must NOT run sync binary search
      baseMainHeight = 760; // would yield a lower expandLevel once debounced solver runs
      rerender(renderTree({ layout: baseLayout, contentKey: 'v2-typing', structuralKey: 's2' }));
      expect(Number(sheetEl.getAttribute('data-elastic-expand-level'))).toBe(expandedLevel);

      // After debounce settles, solver runs once and converges to the lower expandLevel
      act(() => {
        vi.advanceTimersByTime(160);
      });
      const settledAfterTyping = Number(sheetEl.getAttribute('data-elastic-expand-level'));
      expect(settledAfterTyping).toBeGreaterThan(0);
      expect(settledAfterTyping).toBeLessThan(expandedLevel);

      // P1-05: Mobile preview hidden (height -> 0) MUST clear column overrides & signature
      visible = false;
      act(() => {
        roCallback?.([], {} as ResizeObserver);
        vi.advanceTimersByTime(160);
      });
      expect(Number(sheetEl.getAttribute('data-elastic-expand-level'))).toBe(0);
      expect(sideCol.getAttribute('data-elastic-col-balanced')).toBeNull();
      expect(sideCol.style.getPropertyValue('--rs-gap-sec')).toBe('');

      // Mobile preview restored (same contentKey & structuralKey) -> cleanly re-solves back to full level
      visible = true;
      act(() => {
        roCallback?.([], {} as ResizeObserver);
        vi.advanceTimersByTime(160);
      });
      expect(Number(sheetEl.getAttribute('data-elastic-expand-level'))).toBe(settledAfterTyping);
      expect(sideCol.getAttribute('data-elastic-col-balanced')).toBe('true');

      // P2-04: Under compactLevel=35, toggling autoBalanceOnePage keeps identical geometry yet MUST re-report metrics once
      const compactOnLayout = { ...baseLayout, compactLevel: 35, autoBalanceOnePage: true };
      rerender(renderTree({ layout: compactOnLayout, contentKey: 'v2-typing', structuralKey: 's3' }));
      const reportsBeforeToggle = onMetrics.mock.calls.length;
      const compactOffLayout = { ...baseLayout, compactLevel: 35, autoBalanceOnePage: false };
      rerender(
        renderTree({ layout: compactOffLayout, contentKey: 'v2-typing', structuralKey: 's4' })
      );
      expect(onMetrics.mock.calls.length).toBeGreaterThan(reportsBeforeToggle);
    } finally {
      vi.useRealTimers();
      globalThis.ResizeObserver = originalRO;
      cleanup();
    }
  });

  it('[P1-04] waits for fonts before invoking beforeClone, verifies identity, and runs rebalanceClonedSheet in isolated print iframe', async () => {
    const events: string[] = [];
    const sourceSheet = document.createElement('div');
    sourceSheet.dataset.resumeSheet = 'true';
    sourceSheet.dataset.docId = 'doc-print-1';
    sourceSheet.dataset.templateId = 'product-growth-pro';
    sourceSheet.setAttribute('data-elastic-expand-level', '90');
    document.body.append(sourceSheet);

    const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        get ready() {
          events.push('main-fonts-ready');
          return Promise.resolve();
        },
      },
    });

    const origCreateElement = document.createElement.bind(document);
    let clonedExpandSeenInIframe = '';
    const createSpy = vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'iframe') {
        const fakeDoc = document.implementation.createHTMLDocument('print');
        Object.defineProperty(fakeDoc, 'fonts', {
          value: {
            get ready() {
              events.push('iframe-fonts-ready');
              return Promise.resolve();
            },
          },
        });
        Object.defineProperty(el, 'contentDocument', { value: fakeDoc, configurable: true });
        Object.defineProperty(el, 'contentWindow', {
          value: {
            document: fakeDoc,
            focus: vi.fn(),
            print: () => {
              events.push('iframe-print');
            },
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          },
          configurable: true,
        });
      }
      return el;
    }) as typeof document.createElement);

    try {
      const res = await printResumeInIsolatedIframe({
        sheetElement: sourceSheet,
        resolveSheetElement: () => sourceSheet,
        expectedDocId: 'doc-print-1',
        expectedTemplateId: 'product-growth-pro',
        beforeClone: () => {
          events.push('beforeClone');
          // Simulate synchronous elastic convergence updating the live sheet right before cloning
          sourceSheet.setAttribute('data-elastic-expand-level', '0');
          return true;
        },
        rebalanceClonedSheet: (adopted) => {
          events.push('rebalanceClonedSheet');
          clonedExpandSeenInIframe = adopted.getAttribute('data-elastic-expand-level') || '';
        },
      });

      expect(res.usedIframe).toBe(true);
      expect(clonedExpandSeenInIframe).toBe('0');
      expect(events).toEqual([
        'main-fonts-ready',
        'beforeClone',
        'iframe-fonts-ready',
        'rebalanceClonedSheet',
        'iframe-print',
      ]);

      // Returning false from beforeClone aborts cleanly without creating an iframe
      const abortRes = await printResumeInIsolatedIframe({
        sheetElement: sourceSheet,
        expectedDocId: 'doc-print-1',
        expectedTemplateId: 'product-growth-pro',
        beforeClone: () => false,
      });
      expect(abortRes.usedIframe).toBe(false);
    } finally {
      window.dispatchEvent(new Event('afterprint'));
      sourceSheet.remove();
      createSpy.mockRestore();
      if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
      else Reflect.deleteProperty(document, 'fonts');
    }
  });

  it('[P2-05] binds aria-describedby and renders accurate zh-CN / en-US copy for active, paused-compacting, and disabled switch states', () => {
    const proCaps = getEffectiveCapabilities({
      tier: 'pro',
      licenseKey: 'PRO-TEST',
      sandboxPreviewEnabled: false,
    });

    const renderGallery = (
      locale: 'zh-CN' | 'en-US',
      layoutPatch: Partial<ResumeDocument['layout']>
    ) => {
      localStorage.setItem(UI_LOCALE_STORAGE_KEY, locale);
      const doc: ResumeDocument = {
        ...structuredClone(DEFAULT_RESUME_DOCUMENT),
        layout: {
          ...DEFAULT_RESUME_DOCUMENT.layout,
          ...layoutPatch,
        },
      };
      return render(
        React.createElement(
          I18nProvider,
          null,
          React.createElement(TemplateGalleryPanel, {
            document: doc,
            capabilities: proCaps,
            defaultSubTab: 'typography',
            onSelectTemplate: vi.fn(),
            onChangeLayout: vi.fn(),
            onOpenUpgradeModal: vi.fn(),
          })
        )
      );
    };

    try {
      // 1) zh-CN active (compactLevel = 0, autoBalanceOnePage = true)
      renderGallery('zh-CN', { compactLevel: 0, autoBalanceOnePage: true });
      const zhActive = screen.getByRole('switch', {
        name: '自适应黄金满版（单页自动平衡留白）',
      });
      expect(zhActive).toBeChecked();
      expect(zhActive).toHaveAttribute('aria-describedby', 'auto-balance-one-page-desc');
      const zhActiveDesc = document.getElementById('auto-balance-one-page-desc')?.textContent || '';
      expect(zhActiveDesc).toContain('在单页与可读性上限内智能微调留白');
      expect(zhActiveDesc).not.toContain('90%–96%');
      cleanup();

      // 2) zh-CN paused while compacting (compactLevel = 35, autoBalanceOnePage = true)
      renderGallery('zh-CN', { compactLevel: 35, autoBalanceOnePage: true });
      const zhPaused = screen.getByRole('switch', {
        name: '自适应黄金满版（压缩态已暂停）',
      });
      expect(zhPaused).toBeChecked();
      expect(zhPaused).toHaveAttribute('aria-describedby', 'auto-balance-one-page-desc');
      expect(document.getElementById('auto-balance-one-page-desc')?.textContent).toContain(
        '当前已启用压页压缩，自动满版已暂停；重置压缩后将自动恢复'
      );
      cleanup();

      // 3) zh-CN disabled + compacting (compactLevel = 35, autoBalanceOnePage = false) -> MUST NOT claim default spacing or auto-resume
      renderGallery('zh-CN', { compactLevel: 35, autoBalanceOnePage: false });
      const zhOffCompact = screen.getByRole('switch', {
        name: '自适应黄金满版（单页自动平衡留白）',
      });
      expect(zhOffCompact).not.toBeChecked();
      expect(zhOffCompact).toHaveAttribute('aria-describedby', 'auto-balance-one-page-desc');
      const zhOffCompactDesc = document.getElementById('auto-balance-one-page-desc')?.textContent || '';
      expect(zhOffCompactDesc).toBe('已关闭自动满版，当前仍保持手动压页压缩设置。');
      expect(zhOffCompactDesc).not.toContain('默认原始间距');
      expect(zhOffCompactDesc).not.toContain('自动恢复');
      cleanup();

      // 3b) zh-CN disabled + uncompressed (compactLevel = 0, autoBalanceOnePage = false) -> keeps default spacing copy
      renderGallery('zh-CN', { compactLevel: 0, autoBalanceOnePage: false });
      const zhOffDefault = screen.getByRole('switch', {
        name: '自适应黄金满版（单页自动平衡留白）',
      });
      expect(zhOffDefault).not.toBeChecked();
      expect(document.getElementById('auto-balance-one-page-desc')?.textContent).toContain(
        '已关闭自动满版，将保持模板默认原始间距'
      );
      cleanup();

      // 4) en-US paused while compacting
      renderGallery('en-US', { compactLevel: 35, autoBalanceOnePage: true });
      const enPaused = screen.getByRole('switch', {
        name: 'Adaptive One-Page Fill (Paused while compacting)',
      });
      expect(enPaused).toBeChecked();
      expect(enPaused).toHaveAttribute('aria-describedby', 'auto-balance-one-page-desc');
      expect(document.getElementById('auto-balance-one-page-desc')?.textContent).toContain(
        'Paused while 1-page compression is active; reset compression to resume.'
      );
      cleanup();

      // 5) en-US disabled + compacting -> MUST NOT claim default spacing or auto-resume
      renderGallery('en-US', { compactLevel: 35, autoBalanceOnePage: false });
      const enOffCompact = screen.getByRole('switch', {
        name: 'Adaptive One-Page Fill',
      });
      expect(enOffCompact).not.toBeChecked();
      expect(enOffCompact).toHaveAttribute('aria-describedby', 'auto-balance-one-page-desc');
      const enOffCompactDesc = document.getElementById('auto-balance-one-page-desc')?.textContent || '';
      expect(enOffCompactDesc).toBe(
        'Adaptive fill is off; your manual compaction setting remains active.'
      );
      expect(enOffCompactDesc).not.toContain('default spacing');
      expect(enOffCompactDesc).not.toContain('resume');
      cleanup();

      // 5b) en-US disabled + uncompressed (compactLevel = 0, autoBalanceOnePage = false) -> keeps default spacing copy
      renderGallery('en-US', { compactLevel: 0, autoBalanceOnePage: false });
      const enOffDefault = screen.getByRole('switch', {
        name: 'Adaptive One-Page Fill',
      });
      expect(enOffDefault).not.toBeChecked();
      expect(document.getElementById('auto-balance-one-page-desc')?.textContent).toContain(
        'Auto-fill is off; keeping the template’s default spacing.'
      );
      cleanup();

      // 6) en-US active
      renderGallery('en-US', { compactLevel: 0, autoBalanceOnePage: true });
      const enActive = screen.getByRole('switch', {
        name: 'Adaptive One-Page Fill',
      });
      expect(enActive).toBeChecked();
      const enActiveDesc = document.getElementById('auto-balance-one-page-desc')?.textContent || '';
      expect(enActiveDesc).toContain(
        'Balances spacing within single-page and readability limits to minimize bottom whitespace.'
      );
      expect(enActiveDesc).not.toContain('90%–96%');
      cleanup();
    } finally {
      localStorage.removeItem(UI_LOCALE_STORAGE_KEY);
      cleanup();
    }
  });

  // ================= Round 2 剩余 1 P1 + 4 P2 终极清零回归套件 =================

  it('[P2-03] reads enTranslation overlays in en-US mode and returns 0 for product-growth-pro with 6 short zh bullets + 1,039-char English overlays', () => {
    const longEnBullet =
      'Architected a multi-region distributed analytics pipeline handling high-throughput telemetry events across globally replicated clusters, coordinating cross-functional product, infrastructure, and reliability teams to guarantee deterministic schema validation, automated canary rollbacks, zero-downtime blue-green migrations, and real-time anomaly detection dashboards with strict SLO compliance across enterprise tenants while lowering compute expenditure by forty-two percent year over year through adaptive query compilation and tiered storage compaction. '.repeat(
        2
      ).slice(0, 1039);
    expect(longEnBullet.length).toBe(1039);

    const bullets = Array.from({ length: 6 }, (_, i) => ({
      id: `en-repro-b-${i + 1}`,
      text: `简短要点 ${i + 1}`,
      methodologyTag: 'XYZ' as const,
    }));
    const enBullets = Object.fromEntries(bullets.map((b) => [b.id, longEnBullet]));

    const enOverlayDoc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      locale: 'en-US',
      basics: {
        ...structuredClone(DEFAULT_RESUME_DOCUMENT.basics),
        summary: '简短摘要',
      },
      experience: [
        {
          id: 'exp-repro-1',
          company: '示例科技',
          role: '高级产品经理',
          department: '增长部',
          location: '上海',
          employmentType: 'full-time',
          startDate: '2022.01',
          endDate: '至今',
          techStack: [],
          bullets,
        },
      ],
      projects: [],
      skills: [
        {
          id: 'sk-repro-1',
          category: '核心技能',
          items: ['SQL', 'Python'],
        },
      ],
      education: [
        {
          id: 'edu-repro-1',
          school: '复旦大学',
          degree: '本科',
          major: '经济学',
          location: '上海',
          startDate: '2016.09',
          endDate: '2020.06',
          gpa: '',
          honors: '',
        },
      ],
      certifications: [],
      customSections: [],
      enTranslation: {
        basics: {
          summary: 'Experienced product leader driving global B2B SaaS growth and platform reliability.',
        },
        experience: {
          'exp-repro-1': {
            company: 'Example Global Technologies',
            role: 'Senior Product Manager, Growth Platform',
            bullets: enBullets,
          },
        },
      },
    };

    const pgManifest = getTemplateManifest('product-growth-pro');
    expect(estimateStaticExpandLevel(enOverlayDoc, pgManifest)).toBe(0);
    expect(estimateStaticExpandLevel(enOverlayDoc, getTemplateManifest('sidebar-ink-pro'))).toBe(0);
    expect(estimateStaticExpandLevel(enOverlayDoc, getTemplateManifest('deedy-modern-pro'))).toBe(0);

    // Same short zh-CN source without using enTranslation still receives positive expansion in zh-CN mode
    expect(estimateStaticExpandLevel({ ...enOverlayDoc, locale: 'zh-CN' }, pgManifest)).toBeGreaterThan(0);

    // Thumbnail rendering in en-US reflects expandLevel 0
    const { container } = render(
      React.createElement(ResumeSheetRenderer, {
        document: enOverlayDoc,
        previewTemplateId: 'product-growth-pro',
        thumbnailMode: true,
      })
    );
    const thumbSheet = container.querySelector<HTMLElement>('[data-resume-sheet="true"]');
    expect(thumbSheet?.getAttribute('data-elastic-expand-level')).toBe('0');
    cleanup();
  });

  it('[P1-N1] locks PDF export privacy state across controlled document.fonts.ready delay and refuses unredacted DOM clones', async () => {
    // 1) PrintChannel identity guard: rejects initial privacy mismatch before font wait AND falls back to redacted snapshot if DOM flips during font wait
    const sourceSheet = document.createElement('div');
    sourceSheet.dataset.resumeSheet = 'true';
    sourceSheet.dataset.docId = 'doc-privacy-1';
    sourceSheet.dataset.templateId = 'ats-standard';
    sourceSheet.dataset.privacyMask = 'false';
    sourceSheet.textContent = '林知远 zhiyuan.lin@example.com';
    document.body.append(sourceSheet);

    const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    let resolveMainFonts!: () => void;
    const deferredFontsReady = new Promise<void>((resolve) => {
      resolveMainFonts = resolve;
    });
    const fontsReadyGetter = vi.fn(() => deferredFontsReady);
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        get ready() {
          return fontsReadyGetter();
        },
      },
    });

    const origCreateElement = document.createElement.bind(document);
    let printedTextInIframe = '';
    let printedPrivacyAttr = '';
    const createSpy = vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'iframe') {
        const fakeDoc = document.implementation.createHTMLDocument('print');
        Object.defineProperty(fakeDoc, 'fonts', {
          value: { ready: Promise.resolve() },
        });
        Object.defineProperty(el, 'contentDocument', { value: fakeDoc, configurable: true });
        Object.defineProperty(el, 'contentWindow', {
          value: {
            document: fakeDoc,
            focus: vi.fn(),
            print: () => {
              const printedSheet = fakeDoc.querySelector<HTMLElement>('[data-resume-sheet="true"]');
              printedTextInIframe = printedSheet?.textContent || '';
              printedPrivacyAttr = printedSheet?.dataset.privacyMask || '';
            },
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          },
          configurable: true,
        });
      }
      return el;
    }) as typeof document.createElement);

    try {
      // Mismatch before font wait -> rejects immediately without touching document.fonts.ready
      const rejectedEarly = await printResumeInIsolatedIframe({
        sheetElement: sourceSheet,
        expectedDocId: 'doc-privacy-1',
        expectedTemplateId: 'ats-standard',
        expectedPrivacyMask: true,
      });
      expect(rejectedEarly).toEqual({ usedIframe: false, fontTimedOut: false });
      expect(fontsReadyGetter).not.toHaveBeenCalled();

      // Now start redacted export with data-privacy-mask="true"
      sourceSheet.dataset.privacyMask = 'true';
      sourceSheet.textContent = '林** zh***@example.com';
      const printPromise = printResumeInIsolatedIframe({
        sheetElement: sourceSheet,
        resolveSheetElement: () => sourceSheet,
        expectedDocId: 'doc-privacy-1',
        expectedTemplateId: 'ats-standard',
        expectedPrivacyMask: true,
      });

      // Wait one microtask so font wait is active, then flip live DOM to unredacted real name before fonts resolve
      await Promise.resolve();
      expect(fontsReadyGetter).toHaveBeenCalledTimes(1);
      sourceSheet.dataset.privacyMask = 'false';
      sourceSheet.textContent = '林知远 zhiyuan.lin@example.com';

      resolveMainFonts();
      const res = await printPromise;
      expect(res.usedIframe).toBe(true);
      expect(printedPrivacyAttr).toBe('true');
      expect(printedTextInIframe).toContain('林**');
      expect(printedTextInIframe).not.toContain('林知远');
      expect(printedTextInIframe).not.toContain('zhiyuan.lin@example.com');
    } finally {
      window.dispatchEvent(new Event('afterprint'));
      sourceSheet.remove();
      createSpy.mockRestore();
      if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
      else Reflect.deleteProperty(document, 'fonts');
    }

    // 2) Full App integration: toggle preview privacy mask OFF while normal PDF export awaits document.fonts.ready
    localStorage.clear();
    window.location.hash = '#/studio';
    let resolveAppFonts!: () => void;
    const appFontsPromise = new Promise<void>((resolve) => {
      resolveAppFonts = resolve;
    });
    const origAppFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: appFontsPromise },
    });

    const nativePrintSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const capturedAppPrint = vi.fn();
    const origAppendChild = document.body.appendChild.bind(document.body);
    const appendSpy = vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
      const appended = origAppendChild(node);
      if (node instanceof HTMLIFrameElement && node.hasAttribute('data-resume-print-iframe')) {
        const frameWin = node.contentWindow!;
        frameWin.focus = () => {};
        frameWin.print = () => {
          const sheet = frameWin.document.querySelector<HTMLElement>('[data-resume-sheet="true"]');
          capturedAppPrint({
            title: frameWin.document.title,
            privacyMask: sheet?.dataset.privacyMask,
            text: sheet?.textContent || '',
          });
          window.dispatchEvent(new Event('afterprint'));
        };
      }
      return appended;
    });

    try {
      const user = userEvent.setup();
      render(React.createElement(App));

      // Turn preview privacy mask ON
      await user.click(screen.getByRole('button', { name: '脱敏' }));
      const liveSheetBefore = document.getElementById('resume-a4-sheet');
      expect(liveSheetBefore).toHaveAttribute('data-privacy-mask', 'true');
      expect(liveSheetBefore?.textContent || '').not.toContain('zhiyuan.lin@example.com');

      // Start normal PDF export (starts awaiting document.fonts.ready)
      await user.click(screen.getByRole('button', { name: '导出 PDF' }));
      expect(capturedAppPrint).not.toHaveBeenCalled();

      // User clicks privacy button to turn mask OFF during font wait
      await user.click(screen.getByRole('button', { name: '已脱敏' }));
      // State-level printPrivacyOverride MUST keep rendered sheet locked to redacted while export is in flight
      expect(document.getElementById('resume-a4-sheet')).toHaveAttribute('data-privacy-mask', 'true');
      expect(document.getElementById('resume-a4-sheet')?.textContent || '').not.toContain(
        'zhiyuan.lin@example.com'
      );

      // Release fonts.ready and verify printed iframe has zero real-name or email leakage
      await act(async () => {
        resolveAppFonts();
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(capturedAppPrint).toHaveBeenCalledTimes(1);
      });
      const printRecord = capturedAppPrint.mock.calls[0][0] as {
        title: string;
        privacyMask: string;
        text: string;
      };
      expect(printRecord.title).toContain('CV-Tailor-Anonymous-Resume');
      expect(printRecord.privacyMask).toBe('true');
      expect(printRecord.text).toContain('林**');
      expect(printRecord.text).not.toContain('林知远');
      expect(printRecord.text).not.toContain('zhiyuan.lin@example.com');
      expect(nativePrintSpy).not.toHaveBeenCalled();

      // Once export completes and finally clears override, preview reflects the user's toggled-off privacyMask
      await waitFor(() => {
        expect(document.getElementById('resume-a4-sheet')).toHaveAttribute('data-privacy-mask', 'false');
      });
    } finally {
      resolveAppFonts();
      appendSpy.mockRestore();
      nativePrintSpy.mockRestore();
      if (origAppFonts) Object.defineProperty(document, 'fonts', origAppFonts);
      else Reflect.deleteProperty(document, 'fonts');
      localStorage.clear();
      cleanup();
    }
  }, 15000);

  it('[P2-N1] skips stale cross-frame one-page compaction callback after switching to sidebar-ink-pro so new template CSS vars stay unpolluted', async () => {
    localStorage.clear();
    window.location.hash = '#/studio';

    const pageH = 1122.5;
    const mockRect = (top: number, height: number, width = 794): DOMRect =>
      ({
        top,
        bottom: top + height,
        left: 0,
        right: width,
        width,
        height,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    const queuedRafCallbacks: FrameRequestCallback[] = [];
    let rafIdSeq = 1;
    let rafSpy: { mockRestore(): void } | null = null;
    let cancelRafSpy: { mockRestore(): void } | null = null;

    try {
      const user = userEvent.setup();
      render(React.createElement(App));

      // Open Template & Typography panel (lazy-loaded)
      await user.click(screen.getByRole('radio', { name: /模板与精排/ }));
      const typographyTab = await screen.findByRole('tab', { name: /版式、色板与字体微调/ });

      // Give current ats-standard sheet measurable real layout so one-page fit and syncPaginationBeforePrint would touch CSS vars if unguarded
      const initialSheet = document.getElementById('resume-a4-sheet')!;
      expect(initialSheet.dataset.templateId).toBe('ats-standard');
      const initialRuler = initialSheet.querySelector<HTMLElement>('.a4-mm-ruler')!;
      Object.defineProperty(initialRuler, 'offsetHeight', { configurable: true, get: () => pageH });
      Object.defineProperty(initialRuler, 'offsetWidth', { configurable: true, get: () => 794 });
      initialRuler.getBoundingClientRect = () => mockRect(0, pageH);
      initialSheet.getBoundingClientRect = () => mockRect(0, pageH + 120);
      Object.defineProperty(initialSheet, 'scrollHeight', {
        configurable: true,
        get: () => pageH + 120,
      });

      // Switch to Typography sub-tab, intercept rAF, and trigger 一键压缩至一页 -> queues deferred rAF callback
      await user.click(typographyTab);
      const fitBtn = await screen.findByRole('button', { name: '一键压缩至一页' });
      rafSpy = vi
        .spyOn(window, 'requestAnimationFrame')
        .mockImplementation((cb: FrameRequestCallback) => {
          queuedRafCallbacks.push(cb);
          return rafIdSeq++;
        });
      cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});

      await user.click(fitBtn);
      expect(queuedRafCallbacks.length).toBeGreaterThan(0);
      const staleAutoFitCallbacks = [...queuedRafCallbacks];

      // Restore rAF for normal UI navigation while holding the stale callback from ats-standard
      rafSpy?.mockRestore();
      rafSpy = null;
      cancelRafSpy?.mockRestore();
      cancelRafSpy = null;

      // Before releasing the queued rAF callback, switch template to sidebar-ink-pro (48mm sidebar, 11mm pad-x)
      await user.click(screen.getByRole('tab', { name: /模板画廊/ }));
      await user.click(
        await screen.findByRole('button', { name: /试穿预览 Pro 模板「墨韵侧栏 · 深蓝名片版」/ })
      );

      const newSheet = document.getElementById('resume-a4-sheet')!;
      expect(newSheet.dataset.templateId).toBe('sidebar-ink-pro');
      const newRuler = newSheet.querySelector<HTMLElement>('.a4-mm-ruler')!;
      Object.defineProperty(newRuler, 'offsetHeight', { configurable: true, get: () => pageH });
      Object.defineProperty(newRuler, 'offsetWidth', { configurable: true, get: () => 794 });
      newRuler.getBoundingClientRect = () => mockRect(0, pageH);
      newSheet.getBoundingClientRect = () => mockRect(0, pageH);
      Object.defineProperty(newSheet, 'scrollHeight', { configurable: true, get: () => pageH });

      expect(newSheet.style.getPropertyValue('--rs-sidebar-w')).toBe('48mm');
      expect(newSheet.style.getPropertyValue('--rs-pad-x')).toBe('11mm');

      // Now release the stale rAF callbacks captured while ats-standard was active
      act(() => {
        for (const cb of staleAutoFitCallbacks) {
          cb(performance.now());
        }
      });

      // sidebar-ink-pro MUST retain its own 48mm sidebar and 11mm pad-x (never overwritten to ats-standard's 0mm / 14mm)
      expect(newSheet.dataset.templateId).toBe('sidebar-ink-pro');
      expect(newSheet.style.getPropertyValue('--rs-sidebar-w')).toBe('48mm');
      expect(newSheet.style.getPropertyValue('--rs-pad-x')).toBe('11mm');
    } finally {
      rafSpy?.mockRestore();
      cancelRafSpy?.mockRestore();
      localStorage.clear();
      cleanup();
    }
  }, 15000);

  it('[P2-N2] removes hidden print iframe immediately when rebalanceClonedSheet throws synchronously', async () => {
    const sourceSheet = document.createElement('div');
    sourceSheet.dataset.resumeSheet = 'true';
    sourceSheet.dataset.docId = 'doc-boom-1';
    sourceSheet.dataset.templateId = 'ats-standard';
    sourceSheet.dataset.privacyMask = 'false';
    document.body.append(sourceSheet);

    const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: Promise.resolve() },
    });

    const origCreateElement = document.createElement.bind(document);
    const createSpy = vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'iframe') {
        const fakeDoc = document.implementation.createHTMLDocument('print');
        Object.defineProperty(fakeDoc, 'fonts', {
          value: { ready: Promise.resolve() },
        });
        Object.defineProperty(el, 'contentDocument', { value: fakeDoc, configurable: true });
        Object.defineProperty(el, 'contentWindow', {
          value: {
            document: fakeDoc,
            focus: vi.fn(),
            print: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          },
          configurable: true,
        });
      }
      return el;
    }) as typeof document.createElement);

    try {
      await expect(
        printResumeInIsolatedIframe({
          sheetElement: sourceSheet,
          expectedDocId: 'doc-boom-1',
          expectedTemplateId: 'ats-standard',
          expectedPrivacyMask: false,
          rebalanceClonedSheet: () => {
            throw new Error('boom');
          },
        })
      ).rejects.toThrow('boom');

      expect(document.querySelector('[data-resume-print-iframe="true"]')).toBeNull();
    } finally {
      sourceSheet.remove();
      createSpy.mockRestore();
      if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
      else Reflect.deleteProperty(document, 'fonts');
    }
  });

  it('[Wave 3B] guards one-page compaction and elastic expansion against NaN, Infinity, and zero-height unmeasured DOM', () => {
    // 1) solveOnePageCompactLevel: NaN / Infinity at level=0 must NEVER report fitted: true or jump to 100
    const nanZero = solveOnePageCompactLevel(() => Number.NaN, { currentCompactLevel: 24 });
    expect(nanZero.fitted).toBe(false);
    expect(nanZero.unmeasured).toBe(true);
    expect(nanZero.compactLevel).toBe(24);
    expect(nanZero.reachedReadabilityFloor).toBe(false);

    const infZero = solveOnePageCompactLevel(() => Number.POSITIVE_INFINITY, {
      currentCompactLevel: 18,
    });
    expect(infZero.fitted).toBe(false);
    expect(infZero.unmeasured).toBe(true);
    expect(infZero.compactLevel).toBe(18);
    expect(infZero.reachedReadabilityFloor).toBe(false);

    // 2) solveOnePageCompactLevel: NaN mid-binary-search must abort safely without fitted: true or 100
    const midNan = solveOnePageCompactLevel((lvl) => (lvl === 0 ? 140 : Number.NaN), {
      currentCompactLevel: 30,
    });
    expect(midNan.fitted).toBe(false);
    expect(midNan.unmeasured).toBe(true);
    expect(midNan.compactLevel).toBe(30);
    expect(midNan.reachedReadabilityFloor).toBe(false);

    // 3) fitSheetToOnePageDom: hidden / unmounted non-empty DOM with height 0 or NaN must NEVER report fitted: true
    const hiddenSheet = document.createElement('div');
    hiddenSheet.textContent = '非空简历内容：前端架构师 8 年经验';
    Object.defineProperty(hiddenSheet, 'scrollHeight', { configurable: true, get: () => 0 });
    hiddenSheet.getBoundingClientRect = () =>
      ({ height: 0, width: 0, top: 0, bottom: 0, left: 0, right: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;

    const appliedLevels: number[] = [];
    const zeroDomRes = fitSheetToOnePageDom(
      hiddenSheet,
      1122.5,
      (lvl) => {
        appliedLevels.push(lvl);
      },
      { currentCompactLevel: 22 }
    );
    expect(zeroDomRes.fitted).toBe(false);
    expect(zeroDomRes.unmeasured).toBe(true);
    expect(zeroDomRes.compactLevel).toBe(22);
    expect(appliedLevels[appliedLevels.length - 1]).toBe(22);

    hiddenSheet.getBoundingClientRect = () =>
      ({
        height: Number.NaN,
        width: 794,
        top: 0,
        bottom: Number.NaN,
        left: 0,
        right: 794,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    const nanDomRes = fitSheetToOnePageDom(hiddenSheet, 1122.5, () => {}, {
      currentCompactLevel: 16,
    });
    expect(nanDomRes.fitted).toBe(false);
    expect(nanDomRes.unmeasured).toBe(true);
    expect(nanDomRes.compactLevel).toBe(16);

    // 4) solveElasticExpandLevel: NaN probes must NEVER advance to 100 or return invalid metrics
    const baseMetrics = makeMetrics(0.64);
    const allProbesNan = solveElasticExpandLevel((lvl) =>
      lvl === 0
        ? baseMetrics
        : { ...makeMetrics(0.7), contentHeightPx: Number.NaN }
    );
    expect(allProbesNan.expandLevel).toBe(0);
    expect(allProbesNan.unmeasured).toBe(true);
    expect(Number.isFinite(allProbesNan.metrics.contentHeightPx)).toBe(true);
    expect(allProbesNan.metrics.contentHeightPx).toBe(baseMetrics.contentHeightPx);

    const upperProbesNan = solveElasticExpandLevel((lvl) =>
      lvl > 36
        ? { ...makeMetrics(0.8), contentHeightPx: Number.NaN }
        : makeMetrics(0.64 + lvl * 0.004)
    );
    expect(upperProbesNan.expandLevel).toBeGreaterThan(0);
    expect(upperProbesNan.expandLevel).toBeLessThanOrEqual(36);
    expect(Number.isFinite(upperProbesNan.metrics.contentHeightPx)).toBe(true);
    expect(upperProbesNan.metrics.contentHeightPx).toBeGreaterThan(10);

    const baseNan = solveElasticExpandLevel(
      () => ({ ...makeMetrics(0.64), contentHeightPx: Number.NaN }),
      { currentExpandLevel: 28 }
    );
    expect(baseNan.unmeasured).toBe(true);
    expect(baseNan.expandLevel).toBe(28);
  });

  it('[Wave 3B] localizes studio system toasts into English when uiLocale is en-US while keeping zh-CN copy intact', async () => {
    localStorage.clear();
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');
    window.location.hash = '#/studio';

    const infoSpy = vi.spyOn(toast, 'info').mockImplementation(() => 'info-id');
    const successSpy = vi.spyOn(toast, 'success').mockImplementation(() => 'success-id');
    const origCreateObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const origRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(() => 'blob:mock-export'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: vi.fn(),
    });
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    try {
      // Verify dictionary parity for core system toast keys
      const checkedKeys = [
        'studio.toast.undone',
        'studio.toast.redone',
        'studio.toast.exportedJsonResume',
        'studio.toast.exportedMarkdown',
        'studio.toast.docxExported',
        'studio.toast.bilingualSynced',
        'studio.toast.bilingualPartial',
        'studio.toast.batchPartialSuccess',
        'studio.storage.quotaExceeded',
        'studio.toast.onePageUnmeasured',
      ];
      for (const key of checkedKeys) {
        const enText = translateUi('en-US', key, {
          count: 3,
          synced: 2,
          pending: 1,
          succeeded: 1,
          total: 2,
          failed: 1,
        });
        expect(enText).not.toBe(key);
        expect(/[\u4e00-\u9fa5]/.test(enText)).toBe(false);
      }

      const user = userEvent.setup();
      render(React.createElement(App));

      // Trigger an edit, then Undo & Redo in English UI
      await user.click(await screen.findByRole('button', { name: 'Basics' }));
      const nameInput = await screen.findByDisplayValue('林知远');
      fireEvent.change(nameInput, { target: { value: 'Lin Zhiyuan' } });

      await user.click(screen.getByRole('button', { name: 'Undo' }));
      expect(infoSpy).toHaveBeenCalledWith('Undone', {
        id: 'studio-history-toast',
        duration: 1800,
      });

      await user.click(screen.getByRole('button', { name: 'Redo' }));
      expect(infoSpy).toHaveBeenCalledWith('Redone', {
        id: 'studio-history-toast',
        duration: 1800,
      });

      // Export JSON Resume and Markdown from Delivery tab in English UI
      await user.click(screen.getByRole('radio', { name: /Delivery|Export|投递/i }));
      await user.click(await screen.findByRole('button', { name: 'JSON Resume' }));
      expect(successSpy).toHaveBeenCalledWith('Exported JSON Resume');

      await user.click(screen.getByRole('button', { name: 'Markdown (.md)' }));
      expect(successSpy).toHaveBeenCalledWith('Exported Markdown (.md)');
    } finally {
      anchorClickSpy.mockRestore();
      if (origRevokeObjectURL) Object.defineProperty(URL, 'revokeObjectURL', origRevokeObjectURL);
      else Reflect.deleteProperty(URL, 'revokeObjectURL');
      if (origCreateObjectURL) Object.defineProperty(URL, 'createObjectURL', origCreateObjectURL);
      else Reflect.deleteProperty(URL, 'createObjectURL');
      infoSpy.mockRestore();
      successSpy.mockRestore();
      localStorage.clear();
      cleanup();
    }
  }, 15000);

  it('[Zero-B P2-1] propagates unmeasured from solveElasticExpandLevel to ConvergeSheetResult and keeps A4PageCanvas signatures unlatched until ResizeObserver sees real layout', () => {
    vi.useFakeTimers();
    const originalRO = globalThis.ResizeObserver;
    let roCallback: ResizeObserverCallback | null = null;

    class MockResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        roCallback = cb;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }

    globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

    const pageH = 1122.5;
    const mockRect = (top: number, height: number, width = 794): DOMRect =>
      ({
        top,
        bottom: top + height,
        left: 0,
        right: width,
        width,
        height,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    try {
      // 1) Direct ConvergeSheetResult propagation when unmeasured
      const manifest = getTemplateManifest('ats-standard');
      const unmeasuredSheet = document.createElement('div');
      unmeasuredSheet.dataset.resumeSheet = 'true';
      document.body.append(unmeasuredSheet);

      const noLayoutRes = convergeSheetElasticAndPagination(
        unmeasuredSheet,
        {
          manifest,
          layout: { ...DEFAULT_RESUME_DOCUMENT.layout, compactLevel: 0, autoBalanceOnePage: true },
        },
        { pageHeightPx: pageH, scale: 1, hasRealDomLayout: false }
      );
      expect(noLayoutRes.unmeasured).toBe(true);

      // Even when caller asserts hasRealDomLayout=true, zero-size DOM during probes propagates solveElasticExpandLevel.unmeasured=true
      unmeasuredSheet.getBoundingClientRect = () => mockRect(0, 0, 0);
      const zeroProbeRes = convergeSheetElasticAndPagination(
        unmeasuredSheet,
        {
          manifest,
          layout: { ...DEFAULT_RESUME_DOCUMENT.layout, compactLevel: 0, autoBalanceOnePage: true },
        },
        { pageHeightPx: pageH, scale: 1, hasRealDomLayout: true }
      );
      expect(zeroProbeRes.unmeasured).toBe(true);
      expect(zeroProbeRes.expandLevel).toBe(0);
      unmeasuredSheet.remove();

      // 2) Mounted A4PageCanvas: an unmeasured pass must NOT latch lastSolvedSignatureRef / lastStructuralSignatureRef,
      //    so a subsequent non-forced ResizeObserver callback re-converges automatically once measurable.
      const sheetRef = React.createRef<HTMLDivElement>();
      let layoutMeasurable = false;
      let transientProbeFail = true;

      render(
        React.createElement(A4PageCanvas, {
          manifest,
          docId: 'zero-b-unmeasured-doc',
          layout: {
            ...DEFAULT_RESUME_DOCUMENT.layout,
            compactLevel: 0,
            autoBalanceOnePage: true,
          },
          contentKey: 'stable-c',
          structuralKey: 'stable-s',
          sheetRef,
          children: React.createElement(
            'div',
            { 'data-resume-flow-column': 'main' },
            React.createElement('div', { 'data-resume-item': 'avoid' }, 'Sample block')
          ),
        })
      );

      const sheetEl = sheetRef.current!;
      const rulerEl = sheetEl.querySelector<HTMLElement>('.a4-mm-ruler')!;
      const itemEl = sheetEl.querySelector<HTMLElement>('[data-resume-item]')!;

      const dynamicBottom = () => {
        const lvl = parseFloat(sheetEl.style.getPropertyValue('--rs-expand-level') || '0') || 0;
        return 680 + lvl * 3.6;
      };

      let sheetRectCallsInPass = 0;
      Object.defineProperty(rulerEl, 'offsetHeight', { configurable: true, get: () => pageH });
      Object.defineProperty(rulerEl, 'offsetWidth', { configurable: true, get: () => 794 });
      rulerEl.getBoundingClientRect = () => mockRect(0, pageH);
      sheetEl.getBoundingClientRect = () => {
        if (!layoutMeasurable) {
          sheetRectCallsInPass += 1;
          // 1st call (measureSheetPageGeometry) reports measurable shell, while subsequent probe calls inside
          // solveElasticExpandLevel return 0x0 -> converged.unmeasured === true!
          if (transientProbeFail && sheetRectCallsInPass === 1) {
            return mockRect(0, pageH);
          }
          return mockRect(0, 0, 0);
        }
        return mockRect(0, Math.max(pageH, dynamicBottom()));
      };
      Object.defineProperty(sheetEl, 'scrollHeight', {
        configurable: true,
        get: () => (layoutMeasurable ? Math.max(pageH, dynamicBottom()) : 0),
      });
      itemEl.getBoundingClientRect = () =>
        layoutMeasurable ? mockRect(40, dynamicBottom() - 40) : mockRect(0, 0, 0);

      // Trigger first ResizeObserver while probes are transiently unmeasurable -> converged.unmeasured=true -> must NOT latch signature
      sheetRectCallsInPass = 0;
      act(() => {
        roCallback?.([], {} as ResizeObserver);
        vi.advanceTimersByTime(160);
      });
      expect(Number(sheetEl.getAttribute('data-elastic-expand-level'))).toBe(0);

      // Now DOM becomes genuinely measurable (64% base fill) and ResizeObserver fires WITHOUT forceResolveElastic
      layoutMeasurable = true;
      transientProbeFail = false;
      act(() => {
        roCallback?.([], {} as ResizeObserver);
        vi.advanceTimersByTime(160);
      });

      // Because signatures were NOT latched during the unmeasured pass, A4PageCanvas automatically converges now!
      expect(Number(sheetEl.getAttribute('data-elastic-expand-level'))).toBeGreaterThan(20);
    } finally {
      vi.useRealTimers();
      globalThis.ResizeObserver = originalRO;
      cleanup();
    }
  });
});
