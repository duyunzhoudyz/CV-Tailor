import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import type { ResumeDocument, ResumeLocale } from '../core/resumeSchema';
import { RESUME_TEMPLATES } from '../templates/templateCatalog';
import { ResumeSheetRenderer } from '../templates/ResumeSheetRenderer';
import {
  TEMPLATE_MANIFESTS,
  TEMPLATE_MANIFEST_LIST,
  buildTemplateCssVars,
  getTemplateManifest,
} from '../templates/renderer/templateManifest';
import {
  A4_HEIGHT_MM,
  DEFAULT_PX_PER_MM,
  applyDomPaginationPass,
  computePageBreakPushOffsets,
  sanitizePrintableText,
  type PageBlockRect,
} from '../templates/renderer/paginationEngine';
import { printResumeInIsolatedIframe } from '../templates/renderer/printChannel';

describe('P0-3 Four-Layer Renderer, Pagination Engine & Print Hardening', () => {
  it('covers all 21 RESUME_TEMPLATES 1:1 in templateManifest and emits required CSS variables', () => {
    expect(TEMPLATE_MANIFEST_LIST).toHaveLength(RESUME_TEMPLATES.length);
    const catalogIds = RESUME_TEMPLATES.map((t) => t.id).sort();
    const manifestIds = TEMPLATE_MANIFEST_LIST.map((m) => m.id).sort();
    expect(manifestIds).toEqual(catalogIds);

    for (const tpl of RESUME_TEMPLATES) {
      const manifest = getTemplateManifest(tpl.id);
      expect(TEMPLATE_MANIFESTS[tpl.id]).toBeDefined();
      expect(manifest.id).toBe(tpl.id);
      expect(manifest.layoutVariant).toBe(tpl.layoutVariant);

      const vars = buildTemplateCssVars(manifest, DEFAULT_RESUME_DOCUMENT.layout);
      expect(vars['--rs-accent']).toBeTruthy();
      expect(vars['--rs-accent-soft']).toBeTruthy();
      expect(vars['--rs-pad-x']).toMatch(/mm$/);
      expect(vars['--rs-pad-y']).toMatch(/mm$/);
      expect(vars['--rs-fs']).toMatch(/px$/);
      expect(vars['--rs-fs-meta']).toMatch(/px$/);
      expect(vars['--rs-fs-sec']).toMatch(/px$/);
      expect(vars['--rs-fs-name']).toMatch(/px$/);
      expect(vars['--rs-fs-headline']).toMatch(/px$/);
      expect(vars['--rs-lh']).toBeTruthy();
      expect(vars['--rs-gap-sec']).toMatch(/px$/);
      expect(vars['--rs-gap-item']).toMatch(/px$/);
      expect(vars['--rs-gap-bullet']).toMatch(/px$/);
      expect(vars['--rs-sidebar-w']).toMatch(/mm$/);
    }
  });

  it('renders all 21 templates cleanly across locales, privacyMask, highlightMetrics, and semantic data attributes', () => {
    const locales: ResumeLocale[] = ['zh-CN', 'en-US', 'bilingual'];

    const baseDoc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    baseDoc.layout.showMethodologyBadgesInPreview = true;
    baseDoc.customSections = [
      {
        id: 'cs-award',
        title: '开源与专利',
        items: ['开源组件库累计获得 2.4k Stars'],
      },
    ];
    // 确保存在 4+ bullet 的条目，验证 data-resume-item="split" 标记
    if (baseDoc.experience[0] && baseDoc.experience[0].bullets.length < 4) {
      while (baseDoc.experience[0].bullets.length < 4) {
        baseDoc.experience[0].bullets.push({
          id: `extra-b-${baseDoc.experience[0].bullets.length}`,
          text: '优化核心链路吞吐量提升 35%，P99 延迟稳定在 120ms 内。',
          methodologyTag: 'XYZ',
        });
      }
    }

    for (let i = 0; i < RESUME_TEMPLATES.length; i += 1) {
      const tpl = RESUME_TEMPLATES[i];
      const locale = locales[i % locales.length];
      const privacyMask = i % 2 === 1;
      const highlightMetrics = i % 3 !== 0;

      const doc: ResumeDocument = {
        ...structuredClone(baseDoc),
        locale,
      };

      const { container } = render(
        React.createElement(ResumeSheetRenderer, {
          document: doc,
          previewTemplateId: tpl.id,
          privacyMask,
          highlightMetrics,
        })
      );

      const sheet = container.querySelector('[data-resume-sheet="true"]');
      expect(sheet).not.toBeNull();
      expect(sheet?.getAttribute('data-template-id')).toBe(tpl.id);
      expect(sheet?.querySelectorAll('[data-resume-section]').length).toBeGreaterThan(0);
      if (tpl.layoutVariant === 'swiss-grid') {
        expect(sheet?.querySelectorAll('[data-resume-section-row="true"]').length).toBeGreaterThan(0);
        expect(sheet?.querySelectorAll('[data-resume-section-title="true"]').length).toBe(0);
      } else {
        expect(sheet?.querySelectorAll('[data-resume-section-title="true"]').length).toBeGreaterThan(0);
      }
      expect(sheet?.querySelectorAll('[data-resume-item="split"]').length).toBeGreaterThan(0);

      if (privacyMask) {
        expect(sheet?.textContent || '').not.toContain(doc.basics.email);
      }

      cleanup();
    }
  });

  it('sanitizes non-breaking spaces, soft hyphens, and zero-width characters in sanitizePrintableText', () => {
    const dirty = '前端\u00A0架构师\u00AD\u200BReact\u200C19\u200D\uFEFF精通';
    expect(sanitizePrintableText(dirty)).toBe('前端 架构师React19精通');
    expect(sanitizePrintableText('')).toBe('');
  });

  it('computes single-pass O(N) page break push offsets accurately for normal blocks, keepWithNext titles, and splittable blocks', () => {
    const pageH = 1000;
    const marginBottom = 20;
    const marginTop = 30;

    // 1) 普通不可拆分条目跨页：整体下推至第 2 页顶部（1030）
    const normalBlocks: PageBlockRect[] = [
      { id: 'item-1', top: 100, bottom: 300 },
      { id: 'item-2', top: 920, bottom: 1050 },
    ];
    const normalOffsets = computePageBreakPushOffsets(normalBlocks, pageH, marginBottom, marginTop);
    expect(normalOffsets.has('item-1')).toBe(false);
    expect(normalOffsets.get('item-2')).toBe(110); // 1030 - 920

    // 2) keepWithNext 标题位于页底，虽然标题本身未超底边，但联合下一块首行跨页 -> 整体下推且后续块共享累计偏移
    const titleBlocks: PageBlockRect[] = [
      {
        id: 'sec-title',
        top: 940,
        bottom: 965,
        keepWithNext: true,
        nextFirstLineBottom: 995, // > 980 (pageContentBottom)
      },
      { id: 'first-item', top: 970, bottom: 1040 },
    ];
    const titleOffsets = computePageBreakPushOffsets(titleBlocks, pageH, marginBottom, marginTop);
    expect(titleOffsets.get('sec-title')).toBe(90); // 1030 - 940
    // 叠加 cumulativeShift = 90 后，first-item 为 [1060, 1130]，完全落在第 2 页内，不重复推挤
    expect(titleOffsets.has('first-item')).toBe(false);

    // 3) allowSplit 超长条目（如 4+ bullet）跨页时不强推整页留白
    const splitBlocks: PageBlockRect[] = [
      { id: 'long-exp', top: 820, bottom: 1260, allowSplit: true },
    ];
    const splitOffsets = computePageBreakPushOffsets(splitBlocks, pageH, marginBottom, marginTop);
    expect(splitOffsets.size).toBe(0);
  });

  it('pushes unsplittable short blocks out of new-page marginTop into the valid content area while preserving oversized and splittable policies', () => {
    const pageH = 1000;
    const marginBottom = 50;
    const marginTop = 50;

    // 1) pageIndex >= 1 且不可拆短块落入第 2 页上边距禁区 [1000, 1050) -> 补齐 49px 推至 1050，后续块承接累计偏移并触发准确页脚判定
    const blocks: PageBlockRect[] = [
      { id: 'p0-top', top: 10, bottom: 45 }, // 第 1 页自身页眉/上内边距不受影响
      { id: 'p2-margin-short', top: 1001, bottom: 1040 }, // 落入第 2 页上边距 -> 补齐 49px 到 [1050, 1089]
      { id: 'p2-next', top: 1045, bottom: 1120 }, // 叠加 49px 后为 [1094, 1169]，留在第 2 页有效区内
      { id: 'p2-near-footer', top: 1880, bottom: 1920 }, // 叠加 49px 后为 [1929, 1969] > 1950 -> 推至第 3 页有效内容顶界 2050（delta = 121）
    ];
    const offsets = computePageBreakPushOffsets(blocks, pageH, marginBottom, marginTop);
    expect(offsets.has('p0-top')).toBe(false);
    expect(offsets.get('p2-margin-short')).toBe(49); // 1001 + 49 = 1050
    expect(offsets.has('p2-next')).toBe(false);
    expect(offsets.get('p2-near-footer')).toBe(121); // 2050 - (1880 + 49)

    // 2) keepWithNext 标题落入新页上边距禁区 -> 同样推至当前页有效内容顶界 1050
    const titleInMargin: PageBlockRect[] = [
      {
        id: 'p2-title',
        top: 1005,
        bottom: 1029,
        keepWithNext: true,
        nextFirstLineBottom: 1055,
      },
      { id: 'p2-first-item', top: 1032, bottom: 1090 },
    ];
    const titleOffsets = computePageBreakPushOffsets(titleInMargin, pageH, marginBottom, marginTop);
    expect(titleOffsets.get('p2-title')).toBe(45); // 1005 + 45 = 1050
    expect(titleOffsets.has('p2-first-item')).toBe(false);

    // 3) 高于整页有效内容高度（900px）的超大块与 allowSplit 块沿用既有可拆/溢出策略，不强推上边距
    const oversizedAndSplit: PageBlockRect[] = [
      { id: 'p2-oversized', top: 1001, bottom: 1960 }, // height = 959 > 900
      { id: 'p2-splittable', top: 2001, bottom: 2400, allowSplit: true },
    ];
    const skippedOffsets = computePageBreakPushOffsets(oversizedAndSplit, pageH, marginBottom, marginTop);
    expect(skippedOffsets.size).toBe(0);
  });

  it('is strictly idempotent across consecutive applyDomPaginationPass invocations', () => {
    const sheet = document.createElement('div');
    sheet.setAttribute('data-resume-sheet', 'true');
    const col = document.createElement('div');
    col.setAttribute('data-resume-flow-column', 'main');

    const title = document.createElement('h2');
    title.setAttribute('data-resume-section-title', 'true');
    title.style.marginTop = '8px';

    const item1 = document.createElement('article');
    item1.setAttribute('data-resume-item', 'avoid');

    const item2 = document.createElement('article');
    item2.setAttribute('data-resume-item', 'avoid');

    col.append(title, item1, item2);
    sheet.append(col);
    document.body.append(sheet);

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

    const getDynamicMargin = (el: HTMLElement) => parseFloat(el.style.marginTop || '0') || 0;

    // 模拟真实浏览器：marginTop 变更会动态影响自身和后续节点的 top
    sheet.getBoundingClientRect = () => mockRect(0, 1280);
    title.getBoundingClientRect = () => {
      const extra = Math.max(0, getDynamicMargin(title) - 8);
      return mockRect(940 + extra, 24);
    };
    item1.getBoundingClientRect = () => {
      const extra = Math.max(0, getDynamicMargin(title) - 8) + getDynamicMargin(item1);
      return mockRect(972 + extra, 80);
    };
    item2.getBoundingClientRect = () => {
      const extra =
        Math.max(0, getDynamicMargin(title) - 8) +
        getDynamicMargin(item1) +
        getDynamicMargin(item2);
      return mockRect(1080 + extra, 120);
    };

    const first = applyDomPaginationPass(sheet, 1000, 1);
    const firstPushPx = title.getAttribute('data-page-push-px');
    const firstTitleMargin = title.style.marginTop;
    const firstItem1Margin = item1.style.marginTop;
    const firstItem2Margin = item2.style.marginTop;

    expect(Number(firstPushPx)).toBeGreaterThan(0);

    const second = applyDomPaginationPass(sheet, 1000, 1);
    expect(second).toEqual(first);
    expect(title.getAttribute('data-page-push-px')).toBe(firstPushPx);
    expect(title.style.marginTop).toBe(firstTitleMargin);
    expect(item1.style.marginTop).toBe(firstItem1Margin);
    expect(item2.style.marginTop).toBe(firstItem2Margin);

    sheet.remove();
  });

  it('leaves existing offsets intact when the paper or its ruler has no layout', () => {
    const sheet = document.createElement('div');
    const ruler = document.createElement('div');
    ruler.className = 'a4-mm-ruler';
    const shifted = document.createElement('section');
    shifted.setAttribute('data-pagination-shifted', 'true');
    shifted.style.marginTop = '30px';
    sheet.append(ruler, shifted);
    const pageHeight = A4_HEIGHT_MM * DEFAULT_PX_PER_MM;
    expect(applyDomPaginationPass(sheet, pageHeight)).toMatchObject({ measured: false, contentHeightPx: 0, actualFillPercent: 0 });
    sheet.getBoundingClientRect = () => ({ width: 794, height: pageHeight, top: 0 }) as DOMRect;
    expect(applyDomPaginationPass(sheet, pageHeight)).toMatchObject({ measured: false, pageHeightPx: 0 });
    expect(shifted.style.marginTop).toBe('30px');
    ruler.getBoundingClientRect = sheet.getBoundingClientRect;
    expect(applyDomPaginationPass(sheet, pageHeight)).toMatchObject({ measured: true, actualPageCount: 1 });
  });

  it('does not render sidebar print backdrop for metric-split (product-growth-pro) while rendering it for sidebar-ink', () => {
    const doc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);

    const { container: splitContainer } = render(
      React.createElement(ResumeSheetRenderer, {
        document: doc,
        previewTemplateId: 'product-growth-pro',
      })
    );
    expect(splitContainer.querySelector('.a4-sidebar-print-backdrop')).toBeNull();
    cleanup();

    const { container: inkContainer } = render(
      React.createElement(ResumeSheetRenderer, {
        document: doc,
        previewTemplateId: 'sidebar-ink-pro',
      })
    );
    expect(inkContainer.querySelector('.a4-sidebar-print-backdrop')).not.toBeNull();
    cleanup();

    const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf-8');
    expect(indexCss).not.toContain(
      '[data-resume-sheet="true"][data-layout-shell="split"] aside[data-resume-flow-column="sidebar"]'
    );
  });

  it('keeps swiss-minimal (swiss-grid) left headings off standalone title push and applies pagination shift on whole section rows', () => {
    const doc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    const { container } = render(
      React.createElement(ResumeSheetRenderer, {
        document: doc,
        previewTemplateId: 'swiss-minimal',
      })
    );

    const sheet = container.querySelector<HTMLElement>('[data-resume-sheet="true"]');
    expect(sheet).not.toBeNull();
    expect(sheet?.getAttribute('data-layout-variant')).toBe('swiss-grid');

    const rows = Array.from(sheet?.querySelectorAll<HTMLElement>('[data-resume-section-row="true"]') || []);
    expect(rows.length).toBeGreaterThan(0);
    // 左列 <h2> 不挂独立 data-resume-section-title="true"
    expect(sheet?.querySelectorAll('[data-resume-section-title="true"]').length).toBe(0);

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

    // 模拟首个 section 行靠近页底跨页，验证推挤只落在整行 <section> 而非左列 <h2>
    sheet!.getBoundingClientRect = () => mockRect(0, 1200);
    const targetRow = rows.find((r) => r.getAttribute('data-resume-section') === 'experience') || rows[0];
    const leftHeading = targetRow.querySelector<HTMLElement>('h2')!;
    const firstChildItem = targetRow.querySelector<HTMLElement>('[data-resume-item]');

    rows.forEach((r) => {
      if (r === targetRow) {
        r.getBoundingClientRect = () => mockRect(940, 200);
      } else {
        r.getBoundingClientRect = () => mockRect(100, 80);
      }
    });
    if (firstChildItem) {
      firstChildItem.getBoundingClientRect = () => mockRect(940, 90);
    }

    applyDomPaginationPass(sheet!, 1000, 1);
    expect(Number(targetRow.getAttribute('data-page-push-px'))).toBeGreaterThan(0);
    expect(leftHeading.getAttribute('data-page-push-px')).toBeNull();
    expect(leftHeading.style.marginTop).toBe('');

    cleanup();
  });

  it.each([false, true])('prints with ordered styles and a bounded iframe font wait (font timeout: %s)', async (slowFont) => {
    const sourceSheet = document.createElement('article');
    sourceSheet.dataset.resumeSheet = 'true';
    sourceSheet.style.setProperty('--rs-font-body', '"Noto Serif SC", Georgia, serif');
    const previousShift = document.createElement('p');
    previousShift.textContent = '核心架构\u00A0性能提升\u200B42%';
    previousShift.setAttribute('data-pagination-shifted', 'true');
    sourceSheet.append(previousShift);
    document.body.append(sourceSheet);

    const styleBefore = document.createElement('style');
    styleBefore.textContent = '.before-rule { color: red; }';
    const extLink = document.createElement('link');
    extLink.rel = 'stylesheet';
    extLink.href = 'https://example.test/resume-print.css';
    extLink.dataset.r2FontPack = 'noto-serif-sc';
    extLink.referrerPolicy = 'no-referrer';
    const styleAfter = document.createElement('style');
    styleAfter.textContent = '.after-rule { color: blue; }';
    document.head.append(styleBefore, extLink, styleAfter);

    const origCreateElement = document.createElement.bind(document);
    const printSpy = vi.fn();
    const captured: { doc: Document | null; linkLoadedBeforePrint: boolean } = {
      doc: null,
      linkLoadedBeforePrint: false,
    };
    const readFrameFonts = vi.fn();

    const createSpy = vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'iframe') {
        const fakeDoc = document.implementation.createHTMLDocument('print');
        Object.defineProperty(fakeDoc, 'fonts', { value: {
          get ready() {
            readFrameFonts(fakeDoc.body.querySelector('[data-resume-sheet]') !== null,
              fakeDoc.head.querySelector<HTMLLinkElement>('link[data-r2-font-pack]')?.referrerPolicy);
            return slowFont ? new Promise(() => {}) : Promise.resolve();
          },
        } });
        const importNode = fakeDoc.importNode.bind(fakeDoc);
        fakeDoc.importNode = ((node: Node, deep?: boolean) => {
          const result = importNode(node, deep) as HTMLElement;
          result.getBoundingClientRect = () => ({ width: 794, height: 1122, top: 0 }) as DOMRect;
          return result;
        }) as typeof fakeDoc.importNode;
        const origFakeCreate = fakeDoc.createElement.bind(fakeDoc);
        fakeDoc.createElement = ((childTag: string) => {
          const childEl = origFakeCreate(childTag);
          if (childTag.toLowerCase() === 'link') {
            const origAddListener = childEl.addEventListener.bind(childEl);
            childEl.addEventListener = ((
              type: string,
              listener: EventListenerOrEventListenerObject,
              opts?: boolean | AddEventListenerOptions
            ) => {
              origAddListener(type, listener, opts);
              if (type === 'load') {
                setTimeout(() => {
                  captured.linkLoadedBeforePrint = true;
                  childEl.dispatchEvent(new Event('load'));
                }, 15);
              }
            }) as typeof childEl.addEventListener;
          }
          return childEl;
        }) as typeof fakeDoc.createElement;

        captured.doc = fakeDoc;
        Object.defineProperty(el, 'contentDocument', { value: fakeDoc, configurable: true });
        Object.defineProperty(el, 'contentWindow', {
          value: {
            document: fakeDoc,
            focus: vi.fn(),
            print: () => {
              expect(captured.linkLoadedBeforePrint).toBe(true);
              printSpy();
            },
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            requestAnimationFrame: (cb: FrameRequestCallback) => {
              cb(0);
              return 1;
            },
          },
          configurable: true,
        });
      }
      return el;
    }) as typeof document.createElement);

    const res = await printResumeInIsolatedIframe({
      documentTitle: '测试简历',
      fontTimeoutMs: 100,
      stylesheetTimeoutMs: 500,
    });

    expect(res.usedIframe).toBe(true);
    expect(res.fontTimedOut).toBe(slowFont);
    expect(readFrameFonts).toHaveBeenCalledExactlyOnceWith(true, 'no-referrer');
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(captured.doc?.title).toBe('测试简历');
    expect(captured.doc?.body.textContent || '').not.toContain('\u00A0');
    expect(captured.doc?.body.textContent || '').not.toContain('\u200B');

    // 验证 iframe 内 <style> 与 <link> 保持原始 head 顺序
    const clonedNodes = Array.from(
      captured.doc?.head.querySelectorAll('style:not([data-print-channel-override]), link[rel="stylesheet"]') || []
    );
    const beforeIdx = clonedNodes.findIndex((n) => n.textContent?.includes('.before-rule'));
    const linkIdx = clonedNodes.findIndex(
      (n) => n.tagName === 'LINK' && (n as HTMLLinkElement).href.includes('resume-print.css')
    );
    const afterIdx = clonedNodes.findIndex((n) => n.textContent?.includes('.after-rule'));
    expect(beforeIdx).toBeGreaterThanOrEqual(0);
    if (slowFont) {
      expect(linkIdx).toBe(-1);
      expect(afterIdx).toBeGreaterThan(beforeIdx);
      const printedSheet = captured.doc?.body.querySelector<HTMLElement>('[data-resume-sheet]');
      expect(printedSheet?.style.getPropertyValue('--rs-font-body')).toBe('Georgia, serif');
    } else {
      expect(linkIdx).toBeGreaterThan(beforeIdx);
      expect(afterIdx).toBeGreaterThan(linkIdx);
    }
    expect(captured.doc?.querySelector('[data-pagination-shifted]')).toBeNull();
    expect(previousShift.getAttribute('data-pagination-shifted')).toBe('true');
    expect(sourceSheet.style.getPropertyValue('--rs-font-body')).toContain('Noto Serif SC');
    window.dispatchEvent(new Event('afterprint'));

    styleBefore.remove();
    extLink.remove();
    styleAfter.remove();
    sourceSheet.remove();
    createSpy.mockRestore();

    // A missing sheet must not fall back to printing whatever the live page contains.
    const windowPrintSpy = vi.fn();
    const originalWindowPrint = window.print;
    Object.defineProperty(window, 'print', {
      value: windowPrintSpy,
      configurable: true,
      writable: true,
    });

    try {
      expect(document.querySelector('[data-resume-sheet="true"]')).toBeNull();
      const fallbackRes = await printResumeInIsolatedIframe({
        documentTitle: '缺失节点回退测试',
        fontTimeoutMs: 100,
      });
      expect(fallbackRes.usedIframe).toBe(false);
      expect(windowPrintSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'print', {
        value: originalWindowPrint,
        configurable: true,
        writable: true,
      });
    }
  });

  it.each([
    { expectedDocId: 'other-resume' },
    { expectedTemplateId: 'sidebar-ink-pro' },
    { expectedDocId: 'resume-a', expectedTemplateId: 'ats-standard' },
  ])('cancels a mismatched or untagged sheet before waiting for fonts: %j', async (expected) => {
    const sheet = document.createElement('div');
    if (Object.keys(expected).length === 1) {
      sheet.dataset.docId = 'resume-a';
      sheet.dataset.templateId = 'ats-standard';
    }
    const nativePrint = vi.spyOn(window, 'print').mockImplementation(() => {});
    const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    const fontReady = vi.fn(() => Promise.resolve());
    Object.defineProperty(document, 'fonts', { configurable: true, value: Object.defineProperty({}, 'ready', { get: fontReady }) });
    try {
      await expect(printResumeInIsolatedIframe({ sheetElement: sheet, ...expected })).resolves.toEqual({
        usedIframe: false, fontTimedOut: false,
      });
      expect(fontReady).not.toHaveBeenCalled();
      expect(nativePrint).not.toHaveBeenCalled();
      expect(document.querySelector('[data-resume-print-iframe]')).toBeNull();
    } finally {
      nativePrint.mockRestore();
      if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
      else Reflect.deleteProperty(document, 'fonts');
    }
  });

  it('[Zero-B P1-2] pushes side-by-side grid-cols-2 cards synchronously with identical rowDelta and increments cumulativeShift/totalAdded once per row', () => {
    const pageH = 1000;
    const pxPerMm = pageH / A4_HEIGHT_MM;
    const expectedMarginTopPx = Math.round(10 * pxPerMm); // 34
    const nextPageContentTop = pageH + expectedMarginTopPx; // 1034

    const mockRect = (top: number, height: number, left = 0, width = 794): DOMRect =>
      ({
        top,
        bottom: top + height,
        left,
        right: left + width,
        width,
        height,
        x: left,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    const getMt = (el: HTMLElement) => parseFloat(el.style.marginTop || '0') || 0;

    // Case 1: Cross-page break on a 2-column matrix row (right card taller crosses page 1 bottom, left card alone does not)
    {
      const sheet = document.createElement('div');
      sheet.setAttribute('data-resume-sheet', 'true');
      const col = document.createElement('div');
      col.setAttribute('data-resume-flow-column', 'main');
      const grid = document.createElement('div');
      grid.className = 'grid grid-cols-2';

      const leftCard = document.createElement('div');
      leftCard.setAttribute('data-resume-item', 'avoid');
      const rightCard = document.createElement('div');
      rightCard.setAttribute('data-resume-item', 'avoid');
      const row2Left = document.createElement('div');
      row2Left.setAttribute('data-resume-item', 'avoid');
      const row2Right = document.createElement('div');
      row2Right.setAttribute('data-resume-item', 'avoid');
      grid.append(leftCard, rightCard, row2Left, row2Right);

      // Following single-column block sits near page 2 bottom ONLY if cumulativeShift were wrongly doubled (188 instead of 94)
      const afterBlock = document.createElement('article');
      afterBlock.setAttribute('data-resume-item', 'avoid');
      col.append(grid, afterBlock);
      sheet.append(col);
      document.body.append(sheet);

      const row1Shift = () => Math.max(getMt(leftCard), getMt(rightCard));
      const row2Shift = () => row1Shift() + Math.max(getMt(row2Left), getMt(row2Right));

      sheet.getBoundingClientRect = () => mockRect(0, 2000);
      leftCard.getBoundingClientRect = () => mockRect(940 + getMt(leftCard), 35, 24, 356); // bottom 975 <= 980
      rightCard.getBoundingClientRect = () => mockRect(940.5 + getMt(rightCard), 75, 396, 356); // bottom 1015.5 > 980
      row2Left.getBoundingClientRect = () => mockRect(1025 + row1Shift() + getMt(row2Left), 60, 24, 356);
      row2Right.getBoundingClientRect = () => mockRect(1025 + row1Shift() + getMt(row2Right), 60, 396, 356);
      afterBlock.getBoundingClientRect = () => mockRect(1860 + row2Shift() + getMt(afterBlock), 25, 24, 728);

      const expectedRowDelta = nextPageContentTop - 940; // 94
      const first = applyDomPaginationPass(sheet, pageH, 1);

      expect(Number(leftCard.getAttribute('data-page-push-px'))).toBe(expectedRowDelta);
      expect(Number(rightCard.getAttribute('data-page-push-px'))).toBe(expectedRowDelta);
      expect(leftCard.style.marginTop).toBe(`${expectedRowDelta}px`);
      expect(rightCard.style.marginTop).toBe(`${expectedRowDelta}px`);

      // Row 2 and afterBlock stay cleanly on page 2 -> proves cumulativeShift was incremented ONCE (+94, NOT +188)
      expect(row2Left.getAttribute('data-page-push-px')).toBeNull();
      expect(row2Right.getAttribute('data-page-push-px')).toBeNull();
      expect(afterBlock.getAttribute('data-page-push-px')).toBeNull();

      // Strictly idempotent across a second pass
      const second = applyDomPaginationPass(sheet, pageH, 1);
      expect(second).toEqual(first);
      expect(leftCard.style.marginTop).toBe(`${expectedRowDelta}px`);
      expect(rightCard.style.marginTop).toBe(`${expectedRowDelta}px`);

      sheet.remove();
    }

    // Case 2: Side-by-side grid-cols-2 row landing in page 2 top-margin forbidden zone [1000, 1034)
    {
      const sheet = document.createElement('div');
      sheet.setAttribute('data-resume-sheet', 'true');
      const col = document.createElement('div');
      col.setAttribute('data-resume-flow-column', 'main');
      const grid = document.createElement('div');
      grid.className = 'grid grid-cols-2';

      const leftCard = document.createElement('div');
      leftCard.setAttribute('data-resume-item', 'avoid');
      const rightCard = document.createElement('div');
      rightCard.setAttribute('data-resume-item', 'avoid');
      grid.append(leftCard, rightCard);
      col.append(grid);
      sheet.append(col);
      document.body.append(sheet);

      sheet.getBoundingClientRect = () => mockRect(0, 1200);
      leftCard.getBoundingClientRect = () => mockRect(1004 + getMt(leftCard), 55, 24, 356);
      rightCard.getBoundingClientRect = () => mockRect(1005 + getMt(rightCard), 45, 396, 356);

      const expectedTopDelta = nextPageContentTop - 1004; // 30
      applyDomPaginationPass(sheet, pageH, 1);

      expect(Number(leftCard.getAttribute('data-page-push-px'))).toBe(expectedTopDelta);
      expect(Number(rightCard.getAttribute('data-page-push-px'))).toBe(expectedTopDelta);
      expect(leftCard.style.marginTop).toBe(`${expectedTopDelta}px`);
      expect(rightCard.style.marginTop).toBe(`${expectedTopDelta}px`);

      sheet.remove();
    }
  });

  it('removes external Google Fonts from index.html and defines offline system font stacks + exact @page rules in src/index.css', () => {
    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
    expect(indexHtml).not.toContain('fonts.googleapis.com');
    expect(indexHtml).not.toContain('fonts.gstatic.com');

    const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf-8');
    expect(indexCss).toContain('--font-resume-sans');
    expect(indexCss).toContain('--font-resume-serif');
    expect(indexCss).toContain('--font-resume-mono');
    expect(indexCss).toContain('size: 210mm 297mm');
    expect(indexCss).toContain('print-color-adjust: exact');
  });
});
