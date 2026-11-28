import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import {
  migrateResumeDocument,
  normalizeResumeDocument,
  type ResumeDocument,
} from '../core/resumeSchema';
import {
  buildTemplateCssVars,
  estimateStaticExpandLevel,
  getTemplateManifest,
  resolveElasticExpandAdjustments,
} from '../templates/renderer/templateManifest';
import {
  ELASTIC_MAX_SAFE_FILL,
  ELASTIC_SPARSE_MAX_EXPAND,
  ELASTIC_TARGET_FILL,
  solveElasticExpandLevel,
} from '../templates/renderer/onePageFitter';
import type { PhysicalPageMetrics } from '../templates/renderer/paginationEngine';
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
});
