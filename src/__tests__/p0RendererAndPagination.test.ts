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

  it('prints through isolated iframe preserving stylesheet order, waiting for external links, and falling back to window.print when sheet is missing', async () => {
    const doc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.basics.summary = '核心架构\u00A0性能提升\u200B42%';
    render(React.createElement(ResumeSheetRenderer, { document: doc }));

    const styleBefore = document.createElement('style');
    styleBefore.textContent = '.before-rule { color: red; }';
    const extLink = document.createElement('link');
    extLink.rel = 'stylesheet';
    extLink.href = 'https://example.test/resume-print.css';
    const styleAfter = document.createElement('style');
    styleAfter.textContent = '.after-rule { color: blue; }';
    document.head.append(styleBefore, extLink, styleAfter);

    const origCreateElement = document.createElement.bind(document);
    const printSpy = vi.fn();
    const captured: { doc: Document | null; linkLoadedBeforePrint: boolean } = {
      doc: null,
      linkLoadedBeforePrint: false,
    };

    const createSpy = vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'iframe') {
        const fakeDoc = document.implementation.createHTMLDocument('print');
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
      fontTimeoutMs: 200,
      stylesheetTimeoutMs: 500,
    });

    expect(res.usedIframe).toBe(true);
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
    expect(linkIdx).toBeGreaterThan(beforeIdx);
    expect(afterIdx).toBeGreaterThan(linkIdx);

    styleBefore.remove();
    extLink.remove();
    styleAfter.remove();
    createSpy.mockRestore();
    cleanup();

    // 缺失 [data-resume-sheet="true"] 时真实回退 window.print()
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
      expect(windowPrintSpy).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'print', {
        value: originalWindowPrint,
        configurable: true,
        writable: true,
      });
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
