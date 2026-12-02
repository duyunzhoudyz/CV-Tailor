import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider, UI_LOCALE_STORAGE_KEY } from '@/core/i18n';
import { normalizeResumeDocument, type ResumeDocument } from '@/core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '@/core/sampleResumes';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';
import {
  A4_HEIGHT_MM,
  applyDomPaginationPass,
} from '@/templates/renderer/paginationEngine';
import { printResumeInIsolatedIframe } from '@/templates/renderer/printChannel';
import { getTemplateManifest } from '@/templates/renderer/templateManifest';
import { loadR2FontPack, unloadAllR2FontPacks } from '@/templates/r2FontLoader';
import { ResumeSheetRenderer } from '@/templates/ResumeSheetRenderer';
import {
  AtsXrayInspector,
  evaluateAtsStructuralReadability,
  resolveMultiColumnSplitSpec,
} from '@/templates/AtsXrayInspector';
import { RecruiterSkimInspector } from '@/templates/RecruiterSkimInspector';

function makeRect(top: number, height: number, left = 0, width = 794): DOMRect {
  return {
    top,
    bottom: top + height,
    left,
    right: left + width,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function getMarginTopPx(el: HTMLElement): number {
  return parseFloat(el.style.marginTop || '0') || 0;
}

function createLocalizedEnglishDoc(): ResumeDocument {
  const base = structuredClone(DEFAULT_RESUME_DOCUMENT);
  const exp0 = base.experience[0];
  const proj0 = base.projects[0];
  const edu0 = base.education[0];
  const sk0 = base.skills[0];

  return normalizeResumeDocument({
    ...base,
    locale: 'en-US',
    targetRole: 'Staff Frontend Architect',
    targetJd: `Requirements:
- Bachelor's degree or higher, 5+ years of frontend engineering experience
- Proficient in TypeScript, React 19, Vite, OpenTelemetry, GraphQL
- CET-6 or fluent English required

Preferred Qualifications:
- Experience with WebAssembly and Rust`,
    basics: {
      ...base.basics,
      fullName: '林知远',
      headline: '资深前端工程师',
      location: '上海',
      yearsOfExperience: '6 年经验',
      summary: '专注前端性能优化与低代码平台建设。',
    },
    experience: [
      {
        ...exp0,
        company: '云帆智算科技有限公司',
        role: '高级前端工程师',
        startDate: '2022.03',
        endDate: '至今',
        bullets: [
          {
            id: 'en-b1',
            text: '负责前端基础组件日常维护与界面调整。',
          },
          {
            id: 'en-b2',
            text: '主导核心渲染链路重构，将首屏加载耗时从 3.4s 降至 1.1s，支撑 120 万日活。',
          },
        ],
      },
    ],
    projects: [
      {
        ...proj0,
        name: '分布式可视化引擎',
        role: '前端负责人',
        startDate: '2023.06',
        endDate: '至今',
        bullets: [
          {
            id: 'en-p1',
            text: '搭建前端监控与构建流水线，构建耗时降低 58%。',
          },
        ],
      },
    ],
    education: [
      {
        ...edu0,
        school: '复旦大学',
        degree: '本科',
        major: '软件工程',
        location: '上海',
        honors: 'OpenTelemetry Summit Scholar',
      },
    ],
    skills: [
      {
        ...sk0,
        category: '核心技术栈',
        items: ['TypeScript', 'React 19', 'Vite'],
      },
    ],
    certifications: ['CET-6 (586分)'],
    customSections: [
      {
        id: 'cs-talks',
        title: '技术演讲与社区',
        items: ['在大会分享 GraphQL 联邦网关实践'],
      },
    ],
    enTranslation: {
      basics: {
        fullName: 'Zhiyuan Lin',
        headline: 'Staff Frontend Architect',
        location: 'Shanghai, China',
        yearsOfExperience: '6 Years Experience',
        summary:
          'Staff Frontend Architect with 6+ years driving React 19 and TypeScript web platforms, lifting Lighthouse LCP by 68% across 1.2M DAU.',
      },
      experience: {
        [exp0.id]: {
          company: 'CloudSail Intelligent Systems',
          role: 'Staff Frontend Engineer',
          department: 'Core Web Platform',
          location: 'Shanghai',
          techStack: ['TypeScript', 'React 19', 'Vite'],
          bullets: {
            'en-b1': 'Helped maintain routine frontend dashboards and visual specs across internal teams.',
            'en-b2':
              'Architected React 19 incremental rendering pipeline using TypeScript and Vite, cutting LCP from 3.4s to 1.1s for 1.2M DAU.',
          },
        },
      },
      projects: {
        [proj0.id]: {
          name: 'SchemaFlow Visual Engine',
          role: 'Tech Lead',
          summary: 'High-throughput collaborative visual engine powered by WebAssembly.',
          techStack: ['TypeScript', 'WebAssembly', 'Vite'],
          bullets: {
            'en-p1': 'Engineered Vite build and Rust/WebAssembly worker pipeline, slashing cold builds by 58%.',
          },
        },
      },
      education: {
        [edu0.id]: {
          school: 'Fudan University',
          degree: 'B.Eng.',
          major: 'Software Engineering',
          location: 'Shanghai',
          honors: 'OpenTelemetry Campus Fellow',
        },
      },
      skills: {
        [sk0.id]: {
          category: 'Core Frontend Stack',
          items: ['TypeScript', 'React 19', 'Vite'],
        },
      },
      certifications: ['CET-6 (586 / 710)'],
      customSections: {
        'cs-talks': {
          title: 'Open Source & Talks',
          items: ['Speaker on GraphQL Federation and Rust toolchains at WebConf'],
        },
      },
    },
  });
}

afterEach(() => {
  cleanup();
  unloadAllR2FontPacks();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Wave 2 · Pagination Engine (keepWithNext, bullet-level split, dynamic paddingBottom, empty header)', () => {
  it('pushes section title together with full unsplittable avoid block to page 2 without stranding the title at page 1 bottom', () => {
    const pageH = 1000;
    const pxPerMm = pageH / A4_HEIGHT_MM;
    const expectedTopMargin = Math.round(10 * pxPerMm); // 34px
    const sheet = document.createElement('div');
    sheet.setAttribute('data-resume-sheet', 'true');
    const col = document.createElement('div');
    col.setAttribute('data-resume-flow-column', 'main');
    const sec = document.createElement('section');
    sec.setAttribute('data-resume-section', 'experience');

    const title = document.createElement('h2');
    title.setAttribute('data-resume-section-title', 'true');
    const item = document.createElement('article');
    item.setAttribute('data-resume-item', 'avoid');

    sec.append(title, item);
    col.append(sec);
    sheet.append(col);
    document.body.append(sheet);

    // Title sits at 910..932; unsplittable avoid item sits at 938..1018 (height 80px).
    // Previously truncated to 938 + 24 = 962 <= 980, leaving title orphaned on page 1 while item jumped to page 2!
    sheet.getBoundingClientRect = () => makeRect(0, 1250);
    title.getBoundingClientRect = () => makeRect(910 + getMarginTopPx(title), 22);
    item.getBoundingClientRect = () => makeRect(938 + getMarginTopPx(title) + getMarginTopPx(item), 80);

    applyDomPaginationPass(sheet, pageH, 1);

    const expectedDelta = pageH + expectedTopMargin - 910; // 1034 - 910 = 124
    expect(Number(title.getAttribute('data-page-push-px'))).toBe(expectedDelta);
    // Item moves together with title via normal DOM flow and receives zero extra push
    expect(item.getAttribute('data-page-push-px')).toBeNull();

    // Strictly idempotent on second pass
    applyDomPaginationPass(sheet, pageH, 1);
    expect(Number(title.getAttribute('data-page-push-px'))).toBe(expectedDelta);
    expect(item.getAttribute('data-page-push-px')).toBeNull();

    sheet.remove();
  });

  it('uses the tallest card of the first row when a section title precedes a 2-column skill matrix', () => {
    const pageH = 1000;
    const pxPerMm = pageH / A4_HEIGHT_MM;
    const expectedTopMargin = Math.round(10 * pxPerMm); // 34px

    const sheet = document.createElement('div');
    sheet.setAttribute('data-resume-sheet', 'true');
    const sec = document.createElement('section');
    sec.setAttribute('data-resume-section', 'skills');

    const title = document.createElement('h2');
    title.setAttribute('data-resume-section-title', 'true');
    const grid = document.createElement('div');
    const leftCard = document.createElement('div');
    leftCard.setAttribute('data-resume-item', 'avoid');
    const rightCard = document.createElement('div');
    rightCard.setAttribute('data-resume-item', 'avoid');

    grid.append(leftCard, rightCard);
    sec.append(title, grid);
    sheet.append(sec);
    document.body.append(sheet);

    // Left card fits page 1 (bottom 972 <= 980), right card crosses page 1 bottom (bottom 1010 > 980)
    sheet.getBoundingClientRect = () => makeRect(0, 1200);
    title.getBoundingClientRect = () => makeRect(905 + getMarginTopPx(title), 22);
    leftCard.getBoundingClientRect = () => makeRect(932 + getMarginTopPx(title) + getMarginTopPx(leftCard), 40, 20, 350);
    rightCard.getBoundingClientRect = () => makeRect(932 + getMarginTopPx(title) + getMarginTopPx(rightCard), 78, 400, 350);

    applyDomPaginationPass(sheet, pageH, 1);

    const expectedDelta = pageH + expectedTopMargin - 905; // 129
    expect(Number(title.getAttribute('data-page-push-px'))).toBe(expectedDelta);
    expect(leftCard.getAttribute('data-page-push-px')).toBeNull();
    expect(rightCard.getAttribute('data-page-push-px')).toBeNull();

    sheet.remove();
  });

  it('enforces page-1 bottom 6mm and page-2 top 10mm zones for allowSplit long experiences with head + data-resume-bullet="avoid"', () => {
    const pageH = 1000;
    const pxPerMm = pageH / A4_HEIGHT_MM;
    const expectedTopMargin = Math.round(10 * pxPerMm); // 34px

    // Case A: Long experience starts on page 1; header + bullet 1 stay on page 1, bullet 3 crosses page 1 bottom, bullet 4 follows cleanly
    {
      const sheet = document.createElement('div');
      sheet.setAttribute('data-resume-sheet', 'true');
      const col = document.createElement('div');
      col.setAttribute('data-resume-flow-column', 'main');

      const article = document.createElement('article');
      article.setAttribute('data-resume-item', 'split');
      const head = document.createElement('div');
      head.setAttribute('data-resume-item-head', 'true');
      const ul = document.createElement('ul');
      const b1 = document.createElement('li');
      b1.setAttribute('data-resume-bullet', 'head');
      const b2 = document.createElement('li');
      b2.setAttribute('data-resume-bullet', 'avoid');
      const b3 = document.createElement('li');
      b3.setAttribute('data-resume-bullet', 'avoid');
      const b4 = document.createElement('li');
      b4.setAttribute('data-resume-bullet', 'avoid');

      ul.append(b1, b2, b3, b4);
      article.append(head, ul);
      col.append(article);
      sheet.append(col);
      document.body.append(sheet);

      const shiftArticle = () => getMarginTopPx(article);
      const shiftB2 = () => shiftArticle() + getMarginTopPx(b2);
      const shiftB3 = () => shiftB2() + getMarginTopPx(b3);
      const shiftB4 = () => shiftB3() + getMarginTopPx(b4);

      sheet.getBoundingClientRect = () => makeRect(0, 1280);
      article.getBoundingClientRect = () => makeRect(860 + shiftArticle(), 220);
      head.getBoundingClientRect = () => makeRect(860 + shiftArticle(), 34);
      b1.getBoundingClientRect = () => makeRect(898 + shiftArticle(), 30); // bottom 928 <= 980
      b2.getBoundingClientRect = () => makeRect(932 + shiftB2(), 32); // bottom 964 <= 980
      b3.getBoundingClientRect = () => makeRect(968 + shiftB3(), 36); // bottom 1004 > 980 -> push to 1034!
      b4.getBoundingClientRect = () => makeRect(1008 + shiftB4(), 32);

      applyDomPaginationPass(sheet, pageH, 1);

      expect(article.getAttribute('data-page-push-px')).toBeNull();
      expect(b2.getAttribute('data-page-push-px')).toBeNull();
      expect(Number(b3.getAttribute('data-page-push-px'))).toBe(pageH + expectedTopMargin - 968); // 66
      expect(b4.getAttribute('data-page-push-px')).toBeNull();

      sheet.remove();
    }

    // Case B: Long experience starts inside page 2 top-margin forbidden zone [1000, 1034) -> whole atomic head group pushes to 1034
    {
      const sheet = document.createElement('div');
      sheet.setAttribute('data-resume-sheet', 'true');
      const col = document.createElement('div');
      col.setAttribute('data-resume-flow-column', 'main');

      const article = document.createElement('article');
      article.setAttribute('data-resume-item', 'split');
      const head = document.createElement('div');
      head.setAttribute('data-resume-item-head', 'true');
      const ul = document.createElement('ul');
      const b1 = document.createElement('li');
      b1.setAttribute('data-resume-bullet', 'head');
      const b2 = document.createElement('li');
      b2.setAttribute('data-resume-bullet', 'avoid');
      const b3 = document.createElement('li');
      b3.setAttribute('data-resume-bullet', 'avoid');
      const b4 = document.createElement('li');
      b4.setAttribute('data-resume-bullet', 'avoid');

      ul.append(b1, b2, b3, b4);
      article.append(head, ul);
      col.append(article);
      sheet.append(col);
      document.body.append(sheet);

      const shiftArticle = () => getMarginTopPx(article);
      sheet.getBoundingClientRect = () => makeRect(0, 1300);
      article.getBoundingClientRect = () => makeRect(1004 + shiftArticle(), 210);
      head.getBoundingClientRect = () => makeRect(1004 + shiftArticle(), 34);
      b1.getBoundingClientRect = () => makeRect(1042 + shiftArticle(), 30);
      b2.getBoundingClientRect = () => makeRect(1076 + shiftArticle() + getMarginTopPx(b2), 30);
      b3.getBoundingClientRect = () => makeRect(1110 + shiftArticle() + getMarginTopPx(b2) + getMarginTopPx(b3), 30);
      b4.getBoundingClientRect = () => makeRect(1144 + shiftArticle() + getMarginTopPx(b2) + getMarginTopPx(b3) + getMarginTopPx(b4), 30);

      applyDomPaginationPass(sheet, pageH, 1);

      expect(Number(article.getAttribute('data-page-push-px'))).toBe(pageH + expectedTopMargin - 1004); // 30
      expect(b2.getAttribute('data-page-push-px')).toBeNull();

      sheet.remove();
    }
  });

  it('reads dynamic paddingBottom, eliminates the +1.5px overflow blind zone, and measures <header> on empty drafts instead of reporting 100%', () => {
    const pageH = 1122.5;

    // 1) Empty resume with only <header> and min-height 297mm must NOT report 100% fill
    {
      const sheet = document.createElement('div');
      sheet.setAttribute('data-resume-sheet', 'true');
      sheet.style.paddingBottom = '42px';
      const header = document.createElement('header');
      sheet.append(header);
      document.body.append(sheet);

      sheet.getBoundingClientRect = () => makeRect(0, pageH);
      Object.defineProperty(sheet, 'scrollHeight', { configurable: true, get: () => pageH });
      header.getBoundingClientRect = () => makeRect(42, 96); // bottom = 138px

      const metrics = applyDomPaginationPass(sheet, pageH, 1);
      expect(metrics.measured).toBe(true);
      expect(metrics.actualPageCount).toBe(1);
      expect(metrics.actualFillPercent).toBeLessThan(25);
      expect(metrics.actualFillPercent).toBeGreaterThan(5);

      sheet.remove();
    }

    // 2) Comfortable density dynamic paddingBottom (50px > 6mm 23px) pushes bottom-zone block & catches +1px overflow without +1.5px blind spot
    {
      const sheet = document.createElement('div');
      sheet.setAttribute('data-resume-sheet', 'true');
      sheet.style.paddingBottom = '50px';
      const item = document.createElement('article');
      item.setAttribute('data-resume-item', 'avoid');
      sheet.append(item);
      document.body.append(sheet);

      // Item bottom = 1090 -> within 50px comfortable paddingBottom (1122.5 - 50 = 1072.5), even though above 6mm (1099.5)!
      sheet.getBoundingClientRect = () => makeRect(0, pageH + 1.1);
      Object.defineProperty(sheet, 'scrollHeight', { configurable: true, get: () => pageH + 1.1 });
      item.getBoundingClientRect = () => makeRect(1040 + getMarginTopPx(item), 50);

      const metrics = applyDomPaginationPass(sheet, pageH, 1);
      expect(Number(item.getAttribute('data-page-push-px'))).toBeGreaterThan(0);
      expect(metrics.actualPageCount).toBe(2);
      expect(metrics.overflowMm).toBeGreaterThan(0);

      sheet.remove();
    }
  });
});

describe('Wave 2 · ResumeSheetRenderer, R2 Font Role Isolation & Dual Print Mode', () => {
  it('renders edu.location across all non-MBB education branches and hides it under privacyMask', () => {
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.education[0].location = '杭州市';

    // Covers default, campus-accent, timeline-dot, compact sidebar (deedy/sidebar/split), and MBB
    const templateIds = [
      'ats-standard',
      'campus-honors-pro',
      'chinese-latex-clean',
      'deedy-modern-pro',
      'sidebar-ink-pro',
      'product-growth-pro',
      'finance-consulting-pro',
    ];

    for (const tplId of templateIds) {
      const { container } = render(
        <ResumeSheetRenderer document={doc} previewTemplateId={tplId} />
      );
      const eduSection = container.querySelector<HTMLElement>('[data-resume-section="education"]');
      expect(eduSection, `template=${tplId}`).not.toBeNull();
      const locNode = eduSection?.querySelector<HTMLElement>('[data-edu-location="true"]');
      expect(locNode?.textContent, `template=${tplId}`).toBe('杭州市');
      cleanup();
    }

    const { container: masked } = render(
      <ResumeSheetRenderer document={doc} previewTemplateId="ats-standard" privacyMask />
    );
    expect(masked.querySelector('[data-edu-location="true"]')).toBeNull();
  });

  it('deduplicates bilingual header full names case-insensitively and splits left-rail bilingual section headings onto two lines', () => {
    const sameNameDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    sameNameDoc.locale = 'bilingual';
    sameNameDoc.basics.fullName = 'Alex Chen';
    sameNameDoc.enTranslation = {
      basics: { fullName: 'alex chen' },
    };

    const { container: sameContainer } = render(
      <ResumeSheetRenderer document={sameNameDoc} previewTemplateId="ats-standard" />
    );
    const h1Text = sameContainer.querySelector('h1')?.textContent?.trim();
    expect(h1Text).toBe('Alex Chen');
    expect(h1Text).not.toContain('(alex chen)');
    cleanup();

    // Distinct Chinese + English names still display "中文 (English)"
    const distinctDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    distinctDoc.locale = 'bilingual';
    distinctDoc.basics.fullName = '林知远';
    distinctDoc.enTranslation = {
      basics: { fullName: 'Zhiyuan Lin' },
    };

    for (const railTemplate of ['atelier-swiss-pro', 'swiss-minimal']) {
      const { container } = render(
        <ResumeSheetRenderer document={distinctDoc} previewTemplateId={railTemplate} />
      );
      expect(container.querySelector('h1')?.textContent?.trim()).toBe('林知远 (Zhiyuan Lin)');
      const railSubs = container.querySelectorAll('[data-bilingual-rail-sub="true"]');
      expect(railSubs.length, `template=${railTemplate}`).toBeGreaterThanOrEqual(3);
      cleanup();
    }
  });

  it('wires CustomSectionsList canvas click navigation across default, editorial, atelier, and swiss modes and emits fine-grained bullet markers', () => {
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.customSections = [
      {
        id: 'cs-oss-1',
        title: '开源与演讲',
        items: ['开源项目 A', '技术演讲 B', '专利 C', '社区维护 D'],
      },
    ];
    while (doc.experience[0].bullets.length < 4) {
      doc.experience[0].bullets.push({
        id: `b-extra-${doc.experience[0].bullets.length}`,
        text: '推进核心模块解耦，编译耗时降低 35%。',
      });
    }

    for (const tplId of [
      'ats-standard',
      'editorial-monograph-pro',
      'atelier-swiss-pro',
      'swiss-minimal',
    ]) {
      const onSelect = vi.fn();
      const { container } = render(
        <ResumeSheetRenderer
          document={doc}
          previewTemplateId={tplId}
          onSelectCanvasBlock={onSelect}
        />
      );

      const customSec = container.querySelector<HTMLElement>(
        '[data-canvas-custom-section="cs-oss-1"]'
      );
      expect(customSec, `template=${tplId}`).not.toBeNull();
      fireEvent.click(customSec!);
      expect(onSelect).toHaveBeenCalledWith({ section: 'education', itemId: 'cs-oss-1' });

      // Fine-grained bullet pagination markers on 4+ bullet experience & custom section
      const expSplit = container.querySelector<HTMLElement>(
        '[data-resume-section="experience"] [data-resume-item="split"]'
      );
      expect(expSplit?.querySelector('[data-resume-item-head="true"]')).not.toBeNull();
      expect(expSplit?.querySelectorAll('[data-resume-bullet="head"]')).toHaveLength(1);
      expect(expSplit?.querySelectorAll('[data-resume-bullet="avoid"]').length).toBeGreaterThanOrEqual(3);

      cleanup();
    }
  });

  it('isolates R2 font packs by category so sans R2 packs never overwrite serif headings and serif R2 packs never overwrite sans body', async () => {
    const loadMock = vi.fn().mockResolvedValue([{} as FontFace]);
    const origFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load: loadMock } });

    try {
      const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
      doc.layout.headingFont = 'auto';
      doc.layout.bodyFont = 'auto';

      // Load sans R2 pack
      const sansPromise = loadR2FontPack('noto-sans-sc', 'https://fonts.example.test');
      document.querySelector<HTMLLinkElement>('link[data-r2-font-pack="noto-sans-sc"]')?.dispatchEvent(
        new Event('load')
      );
      const sansState = await sansPromise;
      expect(sansState.status).toBe('loaded');

      // executive-ivory-pro uses classic-serif heading + humanist-sans body
      const { container: sansContainer } = render(
        <ResumeSheetRenderer
          document={doc}
          previewTemplateId="executive-ivory-pro"
          r2FontPackId="noto-sans-sc"
          r2FontLoadState={sansState}
        />
      );
      const sansSheet = sansContainer.querySelector<HTMLElement>('[data-resume-sheet="true"]')!;
      expect(sansSheet.style.getPropertyValue('--rs-font-body')).toContain('Noto Sans SC');
      expect(sansSheet.style.getPropertyValue('--rs-font-heading')).not.toContain('Noto Sans SC');
      cleanup();

      // Load serif R2 pack
      const serifPromise = loadR2FontPack('noto-serif-sc', 'https://fonts.example.test');
      document.querySelector<HTMLLinkElement>('link[data-r2-font-pack="noto-serif-sc"]')?.dispatchEvent(
        new Event('load')
      );
      const serifState = await serifPromise;
      expect(serifState.status).toBe('loaded');

      const { container: serifContainer } = render(
        <ResumeSheetRenderer
          document={doc}
          previewTemplateId="executive-ivory-pro"
          r2FontPackId="noto-serif-sc"
          r2FontLoadState={serifState}
        />
      );
      const serifSheet = serifContainer.querySelector<HTMLElement>('[data-resume-sheet="true"]')!;
      expect(serifSheet.style.getPropertyValue('--rs-font-heading')).toContain('Noto Serif SC');
      expect(serifSheet.style.getPropertyValue('--rs-font-body')).not.toContain('Noto Serif SC');
    } finally {
      if (origFonts) Object.defineProperty(document, 'fonts', origFonts);
      else Reflect.deleteProperty(document, 'fonts');
    }
  });

  it('supports dual original-color vs ink-safe print modes across ResumeSheetRenderer, printChannel, and scoped src/index.css rules', async () => {
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);

    // 1) ResumeSheetRenderer default = original color (data-print-ink-safe="false"), opt-in inkSafePrint = "true"
    const { container, rerender } = render(
      <ResumeSheetRenderer document={doc} previewTemplateId="kinetic-tech-pro" />
    );
    const sheet = container.querySelector<HTMLElement>('[data-resume-sheet="true"]')!;
    expect(sheet.getAttribute('data-print-ink-safe')).toBe('false');

    rerender(
      <ResumeSheetRenderer document={doc} previewTemplateId="kinetic-tech-pro" inkSafePrint />
    );
    expect(sheet.getAttribute('data-print-ink-safe')).toBe('true');

    // 2) src/index.css scopes ink-safe overrides strictly to [data-print-ink-safe="true"]
    const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf-8');
    const printCss = indexCss.slice(indexCss.indexOf('@media print'));
    expect(printCss).toContain('[data-resume-sheet="true"][data-print-ink-safe="true"] .resume-print-ink-safe-banner');
    expect(printCss).toContain('[data-resume-sheet="true"][data-print-ink-safe="true"] .resume-print-ink-safe-sidebar');
    expect(printCss).not.toMatch(/^\s*\[data-resume-sheet="true"\]\s+\.resume-print-ink-safe-banner/m);
    expect(printCss).not.toMatch(/^\s*\[data-resume-sheet="true"\]\s+\.resume-print-ink-safe-sidebar/m);

    // 3) printResumeInIsolatedIframe injects data-print-ink-safe="true" only when inkSafePrint: true
    const capturedAttrs: Array<{ sheetAttr: string | null; htmlAttr: string | null }> = [];
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'iframe') {
        const fakeDoc = document.implementation.createHTMLDocument('print');
        Object.defineProperty(fakeDoc, 'fonts', { value: { ready: Promise.resolve() } });
        const origImport = fakeDoc.importNode.bind(fakeDoc);
        fakeDoc.importNode = ((node: Node, deep?: boolean) => {
          const imported = origImport(node, deep) as HTMLElement;
          imported.getBoundingClientRect = () => makeRect(0, 1122);
          return imported;
        }) as typeof fakeDoc.importNode;
        Object.defineProperty(el, 'contentDocument', { value: fakeDoc, configurable: true });
        Object.defineProperty(el, 'contentWindow', {
          value: {
            document: fakeDoc,
            focus: vi.fn(),
            print: () => {
              const printedSheet = fakeDoc.body.querySelector<HTMLElement>('[data-resume-sheet="true"]');
              capturedAttrs.push({
                sheetAttr: printedSheet?.getAttribute('data-print-ink-safe') ?? null,
                htmlAttr: fakeDoc.documentElement.getAttribute('data-print-ink-safe'),
              });
            },
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
          },
          configurable: true,
        });
      }
      return el;
    }) as typeof document.createElement);

    // Explicit inkSafePrint: false -> original color
    await printResumeInIsolatedIframe({ sheetElement: sheet, inkSafePrint: false, fontTimeoutMs: 100 });
    // Explicit inkSafePrint: true -> ink-safe mode
    await printResumeInIsolatedIframe({ sheetElement: sheet, inkSafePrint: true, fontTimeoutMs: 100 });

    expect(capturedAttrs).toEqual([
      { sheetAttr: 'false', htmlAttr: null },
      { sheetAttr: 'true', htmlAttr: 'true' },
    ]);
  });
});

describe('Wave 2 · AtsXrayInspector Localization, Hidden Sections & Deedy Alignment', () => {
  it('renders localized English identity table, linear stream (with Present), and skills view under en-US with zero Chinese base fallback', () => {
    const enDoc = createLocalizedEnglishDoc();
    const audit = auditResumeDocument(enDoc);
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');

    render(
      <I18nProvider>
        <AtsXrayInspector document={enDoc} audit={audit} activeTemplateId="ats-standard" />
      </I18nProvider>
    );

    expect(screen.getByText('Zhiyuan Lin')).toBeInTheDocument();
    expect(screen.getAllByText('Staff Frontend Architect').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Shanghai, China')).toBeInTheDocument();

    const linearStream = screen.getByTestId('ats-linear-stream');
    expect(linearStream).toHaveTextContent('CloudSail Intelligent Systems');
    expect(linearStream).toHaveTextContent('SchemaFlow Visual Engine');
    expect(linearStream).toHaveTextContent('Fudan University');
    expect(linearStream).toHaveTextContent('2022.03 – Present');
    expect(linearStream.textContent).not.toContain('云帆智算科技有限公司');
    expect(linearStream.textContent).not.toContain('复旦大学');
    expect(linearStream.textContent).not.toContain('至今');

    const skillsPlain = screen.getByTestId('ats-skills-plain-view');
    expect(skillsPlain).toHaveTextContent('Core Frontend Stack: TypeScript, React 19, Vite');
    expect(skillsPlain.textContent).not.toContain('核心技术栈');
  });

  it('excludes hidden sections from core completeness & multi-column penalty and aligns deedy-modern summary column balance', () => {
    const base = structuredClone(DEFAULT_RESUME_DOCUMENT);

    // 1) Hiding summary keeps 4/4 core sections complete and omits summary from linear stream & text-purity scan
    const hiddenSummaryDoc = structuredClone(base);
    hiddenSummaryDoc.basics.summary = '隐藏摘要内含零宽字符\u200B测试';
    hiddenSummaryDoc.layout.sectionOrder = ['experience', 'projects', 'skills', 'education', 'certifications'];
    const hiddenSummaryAudit = auditResumeDocument(hiddenSummaryDoc);
    const hiddenSummaryReport = evaluateAtsStructuralReadability(hiddenSummaryDoc, hiddenSummaryAudit);
    expect(hiddenSummaryReport.checks.find((c) => c.id === 'core-sections')?.status).toBe('pass');
    expect(hiddenSummaryReport.checks.find((c) => c.id === 'text-purity')?.status).toBe('pass');

    render(
      <I18nProvider>
        <AtsXrayInspector document={hiddenSummaryDoc} audit={hiddenSummaryAudit} />
      </I18nProvider>
    );
    expect(screen.getByTestId('ats-linear-stream').querySelector('[data-xray-section="summary"]')).toBeNull();
    cleanup();

    // 2) Hiding education drops core-sections completeness (hidden module NOT counted as present)
    const hiddenEduDoc = structuredClone(base);
    hiddenEduDoc.layout.sectionOrder = ['summary', 'experience', 'projects', 'skills'];
    const hiddenEduReport = evaluateAtsStructuralReadability(hiddenEduDoc, auditResumeDocument(hiddenEduDoc));
    expect(hiddenEduReport.checks.find((c) => c.id === 'core-sections')?.status).toBe('warn');
    expect(hiddenEduReport.checks.find((c) => c.id === 'core-sections')?.badge).toContain('3/4');

    // 3) Hiding all right-column sections on product-growth-pro (split) does not trigger false multi-column penalty
    const singleColSplitDoc = structuredClone(base);
    singleColSplitDoc.layout.templateId = 'product-growth-pro';
    singleColSplitDoc.layout.sectionOrder = ['summary', 'experience', 'projects'];
    const splitReport = evaluateAtsStructuralReadability(
      singleColSplitDoc,
      auditResumeDocument(singleColSplitDoc),
      { activeTemplateId: 'product-growth-pro' }
    );
    expect(splitReport.isMultiColumn).toBe(false);
    expect(splitReport.checks.find((c) => c.id === 'layout-columns')?.status).toBe('pass');

    // 4) deedy-modern smart column balance: summary <= 280 & edu <= 2 -> LEFT; summary > 280 -> RIGHT
    const deedyManifest = getTemplateManifest('deedy-modern-pro');
    const shortSummaryDoc = structuredClone(base);
    shortSummaryDoc.basics.summary = '6年全栈架构经验，主导高并发核心交易平台升级。';
    shortSummaryDoc.education = shortSummaryDoc.education.slice(0, 1);
    const shortSplit = resolveMultiColumnSplitSpec(
      deedyManifest,
      shortSummaryDoc.layout.sectionOrder,
      shortSummaryDoc
    );
    expect(shortSplit.leftSections[0]).toBe('summary');
    expect(shortSplit.rightSections).not.toContain('summary');

    const longSummaryDoc = structuredClone(shortSummaryDoc);
    longSummaryDoc.basics.summary = '资深架构师深耕高可用分布式系统与前端工程化建设。'.repeat(14);
    expect(longSummaryDoc.basics.summary.length).toBeGreaterThan(280);
    const longSplit = resolveMultiColumnSplitSpec(
      deedyManifest,
      longSummaryDoc.layout.sectionOrder,
      longSummaryDoc
    );
    expect(longSplit.leftSections).not.toContain('summary');
    expect(longSplit.rightSections).toContain('summary');
  });
});

describe('Wave 2 · RecruiterSkimInspector Localization, Custom/Education Corpus & Two-Line Left Rail', () => {
  it('eliminates Chinese residue in en-US UI, matches education & customSections keywords consistently, and renders two-line left-edge leads without 5-char truncation', () => {
    const enDoc = createLocalizedEnglishDoc();
    const audit = auditResumeDocument(enDoc);
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');

    render(
      <I18nProvider>
        <RecruiterSkimInspector document={enDoc} audit={audit} activeTemplateId="ats-standard" />
      </I18nProvider>
    );

    const root = screen.getByTestId('recruiter-skim-inspector');
    // Zero Chinese characters in en-US inspector (including hard gate notes & bullet pin reasons!)
    expect(root.textContent || '').not.toMatch(/[\u4e00-\u9fff]/);

    // Hard gate notes are localized to English
    const hardGates = screen.getByTestId('tiered-hard-gates');
    expect(hardGates).toHaveTextContent(/Highest degree detected: Bachelor's/i);
    expect(hardGates).toHaveTextContent(/meets the 5-year requirement/i);
    expect(hardGates).toHaveTextContent(/CET-6/i);

    // OpenTelemetry (in education honors) & GraphQL (in customSections) are matched in the must-have card (no missing "+Skill" button!)
    const mustCard = screen.getByTestId('tiered-must-have-card');
    expect(mustCard).toHaveTextContent(/OpenTelemetry/i);
    expect(mustCard).toHaveTextContent(/GraphQL/i);
    expect(mustCard.querySelectorAll('button').length).toBe(0);

    // F-pattern left-edge stream renders full opening phrases and full company title across 2 lines
    const firstLead = screen.getByTestId('left-edge-lead-item-0');
    expect(firstLead.textContent).toContain('CloudSail Intelligent Systems · Staff Frontend Engineer');
    const leadPhrase = firstLead.querySelector('[data-testid="left-edge-lead-phrase"]')?.textContent || '';
    expect(leadPhrase.split(/\s+/).length).toBeGreaterThanOrEqual(4);
  });

  it('renders complete Chinese opening verb phrases (>5 chars) and full company names in the two-line left-edge stream', () => {
    const zhDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    zhDoc.experience[0].company = '云帆智算科技有限公司';
    zhDoc.experience[0].bullets[0] = {
      id: 'zh-full-lead-1',
      text: '主导高并发实时结算引擎重构，将 P99 延迟从 320ms 降至 68ms。',
    };
    const audit = auditResumeDocument(zhDoc);
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'zh-CN');

    render(
      <I18nProvider>
        <RecruiterSkimInspector document={zhDoc} audit={audit} activeTemplateId="ats-standard" />
      </I18nProvider>
    );

    const firstLead = screen.getByTestId('left-edge-lead-item-0');
    const phrase = firstLead.querySelector('[data-testid="left-edge-lead-phrase"]')?.textContent || '';
    const parent = firstLead.querySelector('[data-testid="left-edge-lead-parent"]')?.textContent || '';

    expect(phrase).toBe('主导高并发实时结算引擎重构');
    expect(phrase.length).toBeGreaterThan(5);
    expect(parent).toContain('云帆智算科技有限公司');
  });
});
