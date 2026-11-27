import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import {
  migrateResumeDocument,
  normalizeResumeDocument,
  type ResumeDocument,
} from '../core/resumeSchema';
import {
  CURATED_COLOR_PALETTES,
  CURATED_FONT_PAIRINGS,
  PALETTE_GROUPS,
  RESUME_FONT_OPTIONS,
  resolveFontStack,
  resolvePaletteByHex,
} from '../templates/designTokens';
import { RESUME_TEMPLATES, TEMPLATE_CATEGORIES } from '../templates/templateCatalog';
import {
  TEMPLATE_MANIFESTS,
  TEMPLATE_MANIFEST_LIST,
  buildTemplateCssVars,
  getEffectiveDensityMetrics,
  getEffectiveFontScaleMetrics,
  getTemplateManifest,
  resolveCompactAdjustments,
} from '../templates/renderer/templateManifest';
import { applyDomPaginationPass } from '../templates/renderer/paginationEngine';
import {
  fitSheetToOnePageDom,
  solveOnePageCompactLevel,
} from '../templates/renderer/onePageFitter';
import { ResumeSheetRenderer } from '../templates/ResumeSheetRenderer';

describe('P1-A1 Visual Upgrade, 24 Palettes, Dual Fonts, 5 Signature Templates & One-Page Fitter', () => {
  it('backward-migrates legacy documents with default avatar, dual-font, and compactLevel values', () => {
    const legacyRaw = structuredClone(DEFAULT_RESUME_DOCUMENT) as unknown as Record<string, unknown>;
    legacyRaw.schemaVersion = '1.0';
    const legacyBasics = { ...(legacyRaw.basics as Record<string, unknown>) };
    delete legacyBasics.hasAvatar;
    legacyRaw.basics = legacyBasics;

    const legacyLayout = { ...(legacyRaw.layout as Record<string, unknown>) };
    delete legacyLayout.headingFont;
    delete legacyLayout.bodyFont;
    delete legacyLayout.compactLevel;
    delete legacyLayout.showAvatar;
    delete legacyLayout.avatarShape;
    legacyRaw.layout = legacyLayout;

    const migrated = migrateResumeDocument(legacyRaw);
    expect(migrated.basics.hasAvatar).toBe(false);
    expect(migrated.layout.headingFont).toBe('auto');
    expect(migrated.layout.bodyFont).toBe('auto');
    expect(migrated.layout.compactLevel).toBe(0);
    expect(migrated.layout.showAvatar).toBe(true);
    expect(migrated.layout.avatarShape).toBe('rounded');

    const normalized = normalizeResumeDocument(DEFAULT_RESUME_DOCUMENT);
    expect(normalized.layout.headingFont).toBe('auto');
    expect(normalized.layout.compactLevel).toBe(0);
  });

  it('provides 24 curated palettes across 4 groups, preserves 6 legacy hex presets, and derives safe custom palettes', () => {
    expect(CURATED_COLOR_PALETTES).toHaveLength(24);
    expect(PALETTE_GROUPS).toHaveLength(4);

    for (const group of PALETTE_GROUPS) {
      const items = CURATED_COLOR_PALETTES.filter((p) => p.group === group.id);
      expect(items).toHaveLength(6);
    }

    const communityCount = CURATED_COLOR_PALETTES.filter((p) => p.tier === 'community').length;
    const proCount = CURATED_COLOR_PALETTES.filter((p) => p.tier === 'pro').length;
    expect(communityCount).toBe(12);
    expect(proCount).toBe(12);

    const legacyExpected = [
      { hex: '#1E40AF', name: '工程蓝' },
      { hex: '#0F172A', name: '石墨黑' },
      { hex: '#0F766E', name: '青衿绿' },
      { hex: '#0369A1', name: '深海蓝' },
      { hex: '#7C2D12', name: '赭石棕' },
      { hex: '#4338CA', name: '靛蓝' },
    ];
    for (const legacy of legacyExpected) {
      const hit = CURATED_COLOR_PALETTES.find((p) => p.accent.toUpperCase() === legacy.hex);
      expect(hit).toBeDefined();
      expect(hit?.name).toBe(legacy.name);
      expect(hit?.tier).toBe('community');
    }

    const presetResolved = resolvePaletteByHex('#1b365d');
    expect(presetResolved.isCustom).toBe(false);
    expect(presetResolved.id).toBe('royal-navy');
    expect(presetResolved.softBg).toMatch(/^#[0-9A-F]{6}$/);
    expect(presetResolved.ink).toMatch(/^#[0-9A-F]{6}$/);

    const customResolved = resolvePaletteByHex('#2b6cb0');
    expect(customResolved.isCustom).toBe(true);
    expect(customResolved.accent).toBe('#2B6CB0');
    expect(customResolved.softBg).toMatch(/^#[0-9A-F]{6}$/);
    expect(customResolved.ink).toMatch(/^#[0-9A-F]{6}$/);

    const fallbackResolved = resolvePaletteByHex('not-a-color');
    expect(fallbackResolved.accent).toBe('#1E40AF');
  });

  it('provides 8 offline font options and 5 curated pairings resolving to valid system font stacks without Google Fonts', () => {
    expect(RESUME_FONT_OPTIONS.length).toBeGreaterThanOrEqual(8);
    expect(CURATED_FONT_PAIRINGS).toHaveLength(5);

    for (const opt of RESUME_FONT_OPTIONS) {
      const stack = resolveFontStack(opt.id, 'sans');
      expect(stack.length).toBeGreaterThan(8);
      expect(stack).not.toContain('googleapis');
      expect(stack).not.toContain('http');
    }

    for (const pair of CURATED_FONT_PAIRINGS) {
      const headingStack = resolveFontStack(pair.headingFont, 'serif');
      const bodyStack = resolveFontStack(pair.bodyFont, 'sans');
      expect(headingStack.length).toBeGreaterThan(8);
      expect(bodyStack.length).toBeGreaterThan(8);
    }

    expect(resolveFontStack('auto', 'serif')).toContain('serif');
    expect(resolveFontStack('auto', 'mono')).toContain('monospace');
    expect(resolveFontStack('unknown-font', 'sans')).toContain('sans-serif');
  });

  it('aligns all 21 templates (4 community + 17 pro including 5 signature) 1:1 with manifests and renders dual fonts, compactLevel, avatar, and click callbacks', () => {
    expect(RESUME_TEMPLATES).toHaveLength(21);
    expect(TEMPLATE_MANIFEST_LIST).toHaveLength(21);
    expect(RESUME_TEMPLATES.filter((t) => t.tier === 'community')).toHaveLength(4);
    expect(RESUME_TEMPLATES.filter((t) => t.tier === 'pro')).toHaveLength(17);
    expect(TEMPLATE_CATEGORIES.some((c) => c.id === 'signature' && c.label === '旗舰惊艳')).toBe(
      true
    );

    const signatureIds = [
      'editorial-monograph-pro',
      'deedy-modern-pro',
      'atelier-swiss-pro',
      'executive-ivory-pro',
      'kinetic-tech-pro',
    ];
    for (const sigId of signatureIds) {
      const tpl = RESUME_TEMPLATES.find((t) => t.id === sigId);
      expect(tpl).toBeDefined();
      expect(tpl?.category).toBe('signature');
      expect(tpl?.tier).toBe('pro');
      expect(TEMPLATE_MANIFESTS[sigId]).toBeDefined();
    }

    // 4-stage compactLevel readability floor verification
    const adj0 = resolveCompactAdjustments(0);
    const adj30 = resolveCompactAdjustments(30);
    const adj60 = resolveCompactAdjustments(60);
    const adj85 = resolveCompactAdjustments(85);
    const adj100 = resolveCompactAdjustments(100);
    expect(adj0.padYMultiplier).toBe(1);
    expect(adj30.padYMultiplier).toBeCloseTo(0.65, 2);
    expect(adj60.gapMultiplier).toBeCloseTo(0.6, 2);
    expect(adj85.lineHeightProgress).toBe(1);
    expect(adj100.fontMultiplier).toBeCloseTo(0.87, 2);

    const compactDensity = getEffectiveDensityMetrics('standard', 100);
    expect(compactDensity.padYMm).toBeGreaterThanOrEqual(9.5);
    expect(compactDensity.lineHeight).toBeGreaterThanOrEqual(1.28);

    const compactFonts = getEffectiveFontScaleMetrics('sm', 100);
    expect(compactFonts.bodyPx).toBeGreaterThanOrEqual(11.33); // >= 8.5pt

    const fakeAvatarUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAEElEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const baseDoc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    baseDoc.layout.headingFont = 'editorial-display';
    baseDoc.layout.bodyFont = 'humanist-sans';
    baseDoc.layout.compactLevel = 45;
    baseDoc.layout.showAvatar = true;
    baseDoc.layout.avatarShape = 'circle';

    for (const tpl of RESUME_TEMPLATES) {
      const onSelect = vi.fn();
      const manifest = getTemplateManifest(tpl.id);
      const cssVars = buildTemplateCssVars(manifest, baseDoc.layout);
      expect(cssVars['--rs-accent']).toBeTruthy();
      expect(cssVars['--rs-accent-soft']).toMatch(/^#[0-9A-F]{6}$/);
      expect(cssVars['--rs-ink']).toMatch(/^#[0-9A-F]{6}$/);
      expect(cssVars['--rs-font-heading']).toContain('Didot');
      expect(cssVars['--rs-font-body']).toContain('Helvetica Neue');

      const { container } = render(
        React.createElement(ResumeSheetRenderer, {
          document: baseDoc,
          previewTemplateId: tpl.id,
          avatarUrl: fakeAvatarUrl,
          onSelectCanvasBlock: onSelect,
        })
      );

      const sheet = container.querySelector<HTMLElement>('[data-resume-sheet="true"]');
      expect(sheet).not.toBeNull();
      expect(sheet?.getAttribute('data-template-id')).toBe(tpl.id);
      expect(sheet?.getAttribute('data-compact-level')).toBe('45');
      expect(sheet?.style.getPropertyValue('--rs-font-heading')).toContain('Didot');
      expect(sheet?.style.getPropertyValue('--rs-font-body')).toContain('Helvetica Neue');

      const avatarImg = sheet?.querySelector<HTMLImageElement>('[data-resume-avatar="true"]');
      expect(avatarImg).not.toBeNull();
      expect(avatarImg?.getAttribute('data-avatar-shape')).toBe('circle');

      // 点击画布中的第一条工作经历应精确回传 { section: 'experience', itemId }
      const firstExp = sheet?.querySelector<HTMLElement>('[data-canvas-section="experience"][data-canvas-item-id]');
      expect(firstExp).not.toBeNull();
      fireEvent.click(firstExp!);
      expect(onSelect).toHaveBeenCalledWith({
        section: 'experience',
        itemId: baseDoc.experience[0].id,
      });

      // 点击顶部眉栏应回传 { section: 'basics' }
      const headerEl = sheet?.querySelector<HTMLElement>('header[data-canvas-section="basics"]');
      expect(headerEl).not.toBeNull();
      fireEvent.click(headerEl!);
      expect(onSelect).toHaveBeenCalledWith({ section: 'basics' });

      cleanup();
    }

    // 隐私脱敏模式下不渲染证件照
    const { container: maskedContainer } = render(
      React.createElement(ResumeSheetRenderer, {
        document: baseDoc,
        previewTemplateId: 'editorial-monograph-pro',
        avatarUrl: fakeAvatarUrl,
        privacyMask: true,
      })
    );
    expect(maskedContainer.querySelector('[data-resume-avatar="true"]')).toBeNull();
    cleanup();
  });

  it('solves one-page compactLevel via binary search in <= 7 iterations across zero, moderate, and extreme overflow', () => {
    // 1) 无溢出：直接返回 0
    const zeroProbe = vi.fn(() => 0);
    const zeroRes = solveOnePageCompactLevel(zeroProbe);
    expect(zeroRes).toEqual({
      fitted: true,
      compactLevel: 0,
      remainingOverflowPx: 0,
      reachedReadabilityFloor: false,
      iterations: 0,
    });
    expect(zeroProbe).toHaveBeenCalledTimes(1);

    // 2) 适中溢出：精准收敛到最小可行压缩级（37），二分迭代 <= 7
    let moderateCalls = 0;
    const moderateRes = solveOnePageCompactLevel((level) => {
      moderateCalls += 1;
      return Math.max(0, (37 - level) * 4);
    });
    expect(moderateRes.fitted).toBe(true);
    expect(moderateRes.compactLevel).toBe(37);
    expect(moderateRes.remainingOverflowPx).toBe(0);
    expect(moderateRes.reachedReadabilityFloor).toBe(false);
    expect(moderateRes.iterations).toBeLessThanOrEqual(7);
    expect(moderateCalls).toBeLessThanOrEqual(8);

    // 3) 极端溢出：触及可读性底线（level = 100 仍溢出）
    const extremeRes = solveOnePageCompactLevel((level) => Math.max(0, 420 - level * 2.5));
    expect(extremeRes.fitted).toBe(false);
    expect(extremeRes.compactLevel).toBe(100);
    expect(extremeRes.remainingOverflowPx).toBe(170);
    expect(extremeRes.reachedReadabilityFloor).toBe(true);
    expect(extremeRes.iterations).toBeLessThanOrEqual(7);

    // 4) DOM 驱动辅助函数联动
    const fakeSheet = document.createElement('div');
    let currentLevel = 0;
    Object.defineProperty(fakeSheet, 'scrollHeight', {
      configurable: true,
      get: () => 1180 - currentLevel * 1.5,
    });
    fakeSheet.getBoundingClientRect = () =>
      ({
        height: 1180 - currentLevel * 1.5,
        width: 794,
        top: 0,
        bottom: 1180 - currentLevel * 1.5,
        left: 0,
        right: 794,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    const domRes = fitSheetToOnePageDom(fakeSheet, 1120, (lvl) => {
      currentLevel = lvl;
    });
    expect(domRes.fitted).toBe(true);
    expect(domRes.compactLevel).toBe(40);
    expect(currentLevel).toBe(40);
  });

  it('decontaminates dividers, prior pagination offsets, and zoom scale during fitSheetToOnePageDom and restores styles in finally', () => {
    const sheet = document.createElement('div');
    sheet.style.minHeight = '297mm';

    const divider = document.createElement('div');
    divider.className = 'a4-physical-page-divider';
    divider.style.display = 'block';

    const ruler = document.createElement('div');
    ruler.className = 'a4-mm-ruler';
    ruler.style.display = 'flex';

    const shiftedBlock = document.createElement('article');
    shiftedBlock.setAttribute('data-pagination-shifted', 'true');
    shiftedBlock.setAttribute('data-pagination-orig-mt', '6px');
    shiftedBlock.setAttribute('data-page-push-px', '140');
    shiftedBlock.style.marginTop = '146px';

    sheet.append(ruler, shiftedBlock, divider);

    let currentLevel = 0;
    const scale = 1.15;

    // 当虚线未隐藏时故意返回高越界污染值，验证测量期间虚线与标尺已被隐藏且旧偏移已被清理
    Object.defineProperty(sheet, 'scrollHeight', {
      configurable: true,
      get: () => {
        if (divider.style.display !== 'none' || ruler.style.display !== 'none') {
          return 2250;
        }
        const stalePush = shiftedBlock.getAttribute('data-pagination-shifted') === 'true' ? 140 : 0;
        return 1180 + stalePush - currentLevel * 1.5;
      },
    });
    sheet.getBoundingClientRect = () => {
      const logicalHeight =
        divider.style.display !== 'none'
          ? 2250
          : 1180 - currentLevel * 1.5;
      const scaledHeight = logicalHeight * scale;
      return {
        height: scaledHeight,
        width: 794 * scale,
        top: 0,
        bottom: scaledHeight,
        left: 0,
        right: 794 * scale,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect;
    };

    const res = fitSheetToOnePageDom(
      sheet,
      1120,
      (lvl) => {
        currentLevel = lvl;
      },
      { scale }
    );

    expect(res.fitted).toBe(true);
    expect(res.compactLevel).toBe(40);
    expect(shiftedBlock.getAttribute('data-pagination-shifted')).toBeNull();
    expect(shiftedBlock.style.marginTop).toBe('6px');
    expect(sheet.style.minHeight).toBe('297mm');
    expect(divider.style.display).toBe('block');
    expect(ruler.style.display).toBe('flex');

    // 异常分支同样必须经由 finally 完整恢复原始样式
    expect(() =>
      fitSheetToOnePageDom(
        sheet,
        1120,
        () => {
          throw new Error('simulated layout failure');
        },
        { scale }
      )
    ).toThrow('simulated layout failure');
    expect(sheet.style.minHeight).toBe('297mm');
    expect(divider.style.display).toBe('block');
    expect(ruler.style.display).toBe('flex');
  });

  it('preserves .canvas-interactive-block background colors under @media print in src/index.css', () => {
    const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf-8');
    const printIdx = indexCss.indexOf('@media print');
    expect(printIdx).toBeGreaterThan(-1);
    const printCss = indexCss.slice(printIdx);
    const ruleMatch = printCss.match(
      /\[data-resume-sheet="true"\]\s+\.canvas-interactive-block[\s\S]*?\{([\s\S]*?)\}/
    );
    expect(ruleMatch).not.toBeNull();
    expect(ruleMatch?.[1]).toContain('outline: none !important;');
    expect(ruleMatch?.[1]).toContain('cursor: default !important;');
    expect(ruleMatch?.[1]).not.toContain('background-color: transparent');
  });

  it('fixes flagship template details: atelier-swiss summary dedup, kinetic-tech solid fallback, dual-column custom sections, 1.40 avatar ratio, education heading font, and CSS-var-driven styles', () => {
    const fakeAvatarUrl =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAEElEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const doc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.basics.summary = '专注高并发分布式系统与低延迟架构设计，主导核心交易链路重构。';
    doc.layout.showAvatar = true;
    doc.layout.avatarShape = 'rounded';
    doc.customSections = [
      {
        id: 'cs-oss',
        title: '开源贡献',
        items: ['核心维护者：自研微前端引擎 3.2k Stars'],
      },
    ];

    // 1) atelier-swiss：含 summary 章节时头部不重复渲染 tagline；自定义模块沿用 28mm 左索引网格续号
    const { container: atelierWithSummary } = render(
      React.createElement(ResumeSheetRenderer, {
        document: doc,
        previewTemplateId: 'atelier-swiss-pro',
        avatarUrl: fakeAvatarUrl,
      })
    );
    expect(atelierWithSummary.querySelector('[data-atelier-header-tagline="true"]')).toBeNull();
    const summaryOccurrences = (atelierWithSummary.textContent || '').split(
      '专注高并发分布式系统'
    ).length - 1;
    expect(summaryOccurrences).toBe(1);
    const atelierCustom = atelierWithSummary.querySelector<HTMLElement>(
      '[data-resume-section="custom-cs-oss"]'
    );
    expect(atelierCustom?.getAttribute('data-resume-section-row')).toBe('true');
    expect(atelierCustom?.className).toContain('grid-cols-[28mm_1fr]');
    expect(atelierCustom?.textContent).toContain('07');
    // 证件照非圆形比例为 1.40（56 * 1.40 = 78）
    const atelierAvatar = atelierWithSummary.querySelector<HTMLImageElement>(
      '[data-resume-avatar="true"]'
    );
    expect(atelierAvatar?.style.width).toBe('56px');
    expect(atelierAvatar?.style.height).toBe('78px');
    // 教育院校挂 data-resume-heading="true"
    const eduSection = atelierWithSummary.querySelector<HTMLElement>(
      '[data-resume-section="education"]'
    );
    const eduSchoolHeading = eduSection?.querySelector<HTMLElement>('[data-resume-heading="true"]');
    expect(eduSchoolHeading?.textContent).toContain(doc.education[0].school);
    cleanup();

    // 当 summary 不在展示列表时，atelier-swiss 头部恢复渲染 tagline
    const docWithoutSummary = structuredClone(doc);
    docWithoutSummary.layout.sectionOrder = docWithoutSummary.layout.sectionOrder.filter(
      (k) => k !== 'summary'
    );
    const { container: atelierNoSummary } = render(
      React.createElement(ResumeSheetRenderer, {
        document: docWithoutSummary,
        previewTemplateId: 'atelier-swiss-pro',
      })
    );
    expect(atelierNoSummary.querySelector('[data-atelier-header-tagline="true"]')).not.toBeNull();
    cleanup();

    // 2) editorial-monograph：自定义模块沿用左 24mm + 右 1fr 双列网格行，且正文绑定 CSS 变量
    const { container: editorialContainer } = render(
      React.createElement(ResumeSheetRenderer, {
        document: doc,
        previewTemplateId: 'editorial-monograph-pro',
      })
    );
    const editorialCustom = editorialContainer.querySelector<HTMLElement>(
      '[data-resume-section="custom-cs-oss"]'
    );
    expect(editorialCustom?.getAttribute('data-resume-section-row')).toBe('true');
    expect(editorialCustom?.className).toContain('grid-cols-[24mm_1fr]');
    const editorialSheet = editorialContainer.querySelector<HTMLElement>('[data-resume-sheet="true"]');
    expect(editorialSheet?.style.padding).toBe('var(--rs-pad-y) var(--rs-pad-x)');
    expect(editorialSheet?.style.lineHeight).toBe('var(--rs-lh)');
    cleanup();

    // 3) kinetic-tech：深色渐变顶带必须带有非空实色 backgroundColor 兜底，banner 内层正文消除顶部双距
    const { container: kineticContainer } = render(
      React.createElement(ResumeSheetRenderer, {
        document: doc,
        previewTemplateId: 'kinetic-tech-pro',
      })
    );
    const kineticHeader = kineticContainer.querySelector<HTMLElement>('header');
    expect(kineticHeader?.style.backgroundColor).toBeTruthy();
    expect(kineticHeader?.style.backgroundColor).not.toBe('transparent');
    expect(kineticHeader?.className).toContain('resume-print-ink-safe-banner');
    const kineticBodyWrap = kineticHeader?.nextElementSibling as HTMLElement | null;
    expect(kineticBodyWrap?.style.padding).toBe('11px var(--rs-pad-x) var(--rs-pad-y)');
    cleanup();
  });

  it('enforces Pro Templates V2 roundtable P0 & P1 contracts across all 17 Pro templates', () => {
    const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf-8');
    // P0-1: zero border-radius pollution on .canvas-interactive-block & global lining tabular figures
    expect(indexCss).toMatch(/\.canvas-interactive-block\s*\{[^}]*border-radius:\s*0;/);
    expect(indexCss).toContain('font-variant-numeric: lining-nums tabular-nums;');
    // Print ink-safe guardrails
    expect(indexCss).toContain('.resume-print-ink-safe-banner');
    expect(indexCss).toContain('.resume-print-ink-safe-sidebar');

    // P0-3: manifest.tokens.pagePadXMm/pagePadYMm truly consumed & calibrated standard density + 10.5px floor
    const stdDensity = getEffectiveDensityMetrics('standard', 0);
    expect(stdDensity.padXMm).toBe(14);
    expect(stdDensity.padYMm).toBe(11);
    expect(stdDensity.lineHeight).toBe(1.4);
    expect(stdDensity.sectionGapPx).toBe(9);
    expect(stdDensity.itemGapPx).toBe(6.5);
    expect(stdDensity.bulletGapPx).toBe(2.5);

    const stdLayout = { ...DEFAULT_RESUME_DOCUMENT.layout, density: 'standard' as const, compactLevel: 0 };
    const atsVars = buildTemplateCssVars(getTemplateManifest('ats-standard'), stdLayout);
    const deedyVars = buildTemplateCssVars(getTemplateManifest('deedy-modern-pro'), stdLayout);
    const mbbVars = buildTemplateCssVars(getTemplateManifest('finance-consulting-pro'), stdLayout);
    expect(atsVars['--rs-pad-x']).toBe('14mm');
    expect(atsVars['--rs-pad-y']).toBe('11mm');
    expect(deedyVars['--rs-pad-x']).toBe('12.5mm');
    expect(deedyVars['--rs-pad-y']).toBe('10mm');
    expect(mbbVars['--rs-lh']).toBe('1.34');
    expect(parseFloat(atsVars['--rs-fs-sec'])).toBeGreaterThanOrEqual(11.5);
    expect(parseFloat(atsVars['--rs-fs-sec'])).toBeLessThanOrEqual(12);
    expect(getEffectiveFontScaleMetrics('sm', 100).metaPx).toBeGreaterThanOrEqual(10.5);

    const compactDeedyVars = buildTemplateCssVars(getTemplateManifest('deedy-modern-pro'), {
      ...stdLayout,
      density: 'compact',
    });
    expect(parseFloat(compactDeedyVars['--rs-pad-x'])).toBeLessThan(12.5);

    const proTemplates = RESUME_TEMPLATES.filter((t) => t.tier === 'pro');
    expect(proTemplates).toHaveLength(17);

    const hiddenStackIds = new Set([
      'finance-consulting-pro',
      'executive-ivory-pro',
      'executive-slate-pro',
      'academic-research-pro',
    ]);
    const compactPillIds = new Set([
      'kinetic-tech-pro',
      'ai-architect-pro',
      'geek-sample-programmer',
    ]);

    const doc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.customSections = [
      {
        id: 'cs-pub',
        title: '代表性论文与专利',
        items: ['Lin Z., et al. High-Throughput Incremental Layout Engine. IEEE TSE, 2025.'],
      },
    ];

    for (const tpl of proTemplates) {
      const manifest = getTemplateManifest(tpl.id);
      const { container } = render(
        React.createElement(ResumeSheetRenderer, {
          document: doc,
          previewTemplateId: tpl.id,
        })
      );
      const sheet = container.querySelector<HTMLElement>('[data-resume-sheet="true"]')!;
      expect(sheet).not.toBeNull();

      // P0-2: zero textWrap: balance & zero bare middle-dot separator spans
      expect(sheet.innerHTML).not.toContain('text-wrap: balance');
      const bareDotSpans = Array.from(sheet.querySelectorAll('span')).filter(
        (el) => el.textContent?.trim() === '·'
      );
      expect(bareDotSpans).toHaveLength(0);

      // P0-2: stripped https:// from project links
      const projSection = sheet.querySelector('[data-resume-section="projects"]');
      expect(projSection?.textContent || '').not.toContain('https://');
      expect(projSection?.textContent || '').toContain('github.com/linzhiyuan-dev/schemaflow');

      // P0-5: 3-track techStackStyle enforcement
      if (hiddenStackIds.has(tpl.id)) {
        expect(manifest.tokens.techStackStyle).toBe('hidden');
        expect(sheet.querySelector('[data-tech-stack-style]')).toBeNull();
      } else if (compactPillIds.has(tpl.id)) {
        expect(manifest.tokens.techStackStyle).toBe('compact-pills');
        expect(sheet.querySelector('[data-tech-stack-style="compact-pills"]')).not.toBeNull();
      } else {
        expect(manifest.tokens.techStackStyle).toBe('inline-slash');
        expect(sheet.querySelector('[data-tech-stack-style="inline-slash"]')).not.toBeNull();
      }

      // Template-specific P0-4 & P1 checks
      if (tpl.id === 'executive-ivory-pro') {
        expect(sheet.querySelector('[data-executive-kpi-bar]')).toBeNull();
        expect(sheet.querySelector('header')?.className).toContain('resume-print-ink-safe-banner');
      }

      if (tpl.id === 'academic-research-pro') {
        const expSection = sheet.querySelector('[data-resume-section="experience"]');
        expect(expSection?.textContent || '').not.toContain('[1]');
        const pubList = sheet.querySelector('[data-academic-publications="true"]');
        expect(pubList).not.toBeNull();
        expect(pubList?.textContent || '').toContain('[1]');
        expect(pubList?.className).toContain('list-none');
      }

      if (tpl.id === 'campus-honors-pro') {
        const schoolHits = (sheet.textContent || '').split(doc.education[0].school).length - 1;
        expect(schoolHits).toBe(1);
        expect(sheet.querySelector('[data-campus-gpa-highlight="true"]')).not.toBeNull();
      }

      if (tpl.id === 'ai-architect-pro') {
        expect(sheet.innerHTML).not.toContain('shadow-2xs');
        expect(sheet.querySelector('[data-ai-skill-matrix="true"]')).not.toBeNull();
      }

      if (tpl.id === 'deedy-modern-pro') {
        const h1 = sheet.querySelector('h1')!;
        expect(h1.querySelector('.text-slate-500')).toBeNull();
        expect(h1.querySelectorAll('span')).toHaveLength(1);
        // Smart column balance moves short summary to left rail
        const sidebar = sheet.querySelector('aside[data-resume-flow-column="sidebar"]');
        expect(sidebar?.querySelector('[data-resume-section="summary"]')).not.toBeNull();
      }

      if (tpl.id === 'editorial-monograph-pro') {
        expect(sheet.textContent || '').not.toContain('MONOGRAPH');
        expect(sheet.textContent || '').not.toContain('核心域');
        expect(sheet.innerHTML).not.toContain('#FAF5EB');
      }

      if (tpl.id === 'atelier-swiss-pro') {
        expect(sheet.querySelector('[data-atelier-swiss-header="3col"]')).not.toBeNull();
        expect(sheet.querySelector('header .break-all')).toBeNull();
      }

      if (tpl.id === 'kinetic-tech-pro') {
        const axisBodies = Array.from(sheet.querySelectorAll('[data-kinetic-axis-body="true"]'));
        expect(axisBodies).toHaveLength(2); // experience & projects only
        const fullSpanCards = sheet.querySelectorAll('[data-skill-card-span="full"]');
        expect(fullSpanCards).toHaveLength(1); // 3rd skill group spans full 2 cols (zero orphan cell)
      }

      if (tpl.id === 'sidebar-ink-pro') {
        const aside = sheet.querySelector<HTMLElement>('aside[data-resume-flow-column="sidebar"]');
        expect(aside?.className).toContain('resume-print-ink-safe-sidebar');
        expect(aside?.style.borderLeft).toContain('3.5mm');
      }

      if (tpl.id === 'geek-sample-programmer') {
        expect(sheet.querySelector('header')?.style.borderTop).toContain('3px');
        expect(sheet.textContent || '').toContain('//');
      }

      if (tpl.id === 'chinese-latex-clean') {
        expect(sheet.querySelectorAll('[data-timeline-entry="true"]').length).toBeGreaterThanOrEqual(3);
      }

      if (tpl.id === 'global-bilingual-pro') {
        const subs = Array.from(sheet.querySelectorAll('[data-global-bilingual-subtitle="true"]')).map(
          (el) => el.textContent
        );
        expect(subs).toContain('EXPERIENCE');
        expect(subs).toContain('PROJECTS');
      }

      if (tpl.id === 'geek-pm-classic') {
        expect(sheet.querySelector('[data-biz-summary-bar="true"]')).not.toBeNull();
      }

      if (tpl.id === 'finance-consulting-pro') {
        expect(sheet.querySelectorAll('[data-wso-quadrant="true"]').length).toBeGreaterThanOrEqual(3);
        const mbbH1 = sheet.querySelector<HTMLElement>('h1');
        expect(mbbH1?.style.color).toBe('rgb(0, 0, 0)');
      }

      cleanup();
    }
  });

  it('ignores canvas click navigation when text is selected or when clicking interactive descendants', () => {
    const onSelect = vi.fn();
    const doc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    const { container } = render(
      React.createElement(ResumeSheetRenderer, {
        document: doc,
        previewTemplateId: 'ats-standard',
        onSelectCanvasBlock: onSelect,
      })
    );

    const firstExp = container.querySelector<HTMLElement>(
      '[data-canvas-section="experience"][data-canvas-item-id]'
    )!;
    expect(firstExp).not.toBeNull();

    // 模拟用户划选复制文本：点击不触发跳转回调
    const selectionSpy = vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => '核心架构',
    } as unknown as Selection);
    fireEvent.click(firstExp);
    expect(onSelect).not.toHaveBeenCalled();

    // 清空选中文本后，正常触发跳转
    selectionSpy.mockReturnValue({
      toString: () => '',
    } as unknown as Selection);
    fireEvent.click(firstExp);
    expect(onSelect).toHaveBeenCalledTimes(1);

    // 点击内部链接不触发跳转
    const innerLink = document.createElement('a');
    innerLink.href = '#demo';
    innerLink.textContent = 'Demo';
    firstExp.appendChild(innerLink);
    fireEvent.click(innerLink);
    expect(onSelect).toHaveBeenCalledTimes(1);

    selectionSpy.mockRestore();
    cleanup();
  });

  it('keeps firstChildItem bound to parent section row across page breaks in editorial-monograph and atelier-swiss without left-right misalignment', () => {
    const doc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    // 确保经历列表至少包含 2 条不可拆分短条目，以验证首条同组绑定、次条可独立防腰斩
    doc.experience = [
      {
        ...structuredClone(doc.experience[0]),
        id: 'exp-row-1',
        bullets: doc.experience[0].bullets.slice(0, 2),
      },
      {
        ...structuredClone(doc.experience[0]),
        id: 'exp-row-2',
        company: '星辰科技',
        bullets: doc.experience[0].bullets.slice(0, 2),
      },
    ];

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

    for (const templateId of ['editorial-monograph-pro', 'atelier-swiss-pro']) {
      const { container } = render(
        React.createElement(ResumeSheetRenderer, {
          document: doc,
          previewTemplateId: templateId,
        })
      );

      const sheet = container.querySelector<HTMLElement>('[data-resume-sheet="true"]')!;
      const rows = Array.from(
        sheet.querySelectorAll<HTMLElement>('[data-resume-section-row="true"]')
      );
      const expRow = rows.find((r) => r.getAttribute('data-resume-section') === 'experience')!;
      const expItems = Array.from(expRow.querySelectorAll<HTMLElement>('[data-resume-item]'));
      expect(expItems.length).toBeGreaterThanOrEqual(2);

      const firstItem = expItems[0];
      const secondItem = expItems[1];
      const leftHeading = expRow.querySelector<HTMLElement>('h2')!;

      sheet.getBoundingClientRect = () => mockRect(0, 1400);
      rows.forEach((r) => {
        if (r === expRow) {
          r.getBoundingClientRect = () => mockRect(930, 320);
        } else {
          r.getBoundingClientRect = () => mockRect(80, 70);
        }
      });
      // 首条紧随行首并跨过 1000px 页底，应整体推挤 expRow；firstItem 本身绝不单独写 marginTop
      firstItem.getBoundingClientRect = () => mockRect(930, 110);
      secondItem.getBoundingClientRect = () => mockRect(1060, 100);

      applyDomPaginationPass(sheet, 1000, 1);

      expect(Number(expRow.getAttribute('data-page-push-px'))).toBeGreaterThan(0);
      expect(firstItem.getAttribute('data-page-push-px')).toBeNull();
      expect(firstItem.style.marginTop).toBe('');
      expect(leftHeading.getAttribute('data-page-push-px')).toBeNull();

      cleanup();
    }
  });
});
