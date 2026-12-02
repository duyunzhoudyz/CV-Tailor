import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import type { ResumeDocument } from '../core/resumeSchema';
import { RESUME_TEMPLATES } from '../templates/templateCatalog';
import { ResumeSheetRenderer } from '../templates/ResumeSheetRenderer';
import { fitSheetToOnePageDom } from '../templates/renderer/onePageFitter';
import {
  A4_HEIGHT_MM,
  DEFAULT_PX_PER_MM,
  applyDomPaginationPass,
} from '../templates/renderer/paginationEngine';
import { Toaster, toast } from '../components/base/toast/toast';
import { Modal, ModalBody, ModalHeader } from '../components/base/modal/modal';
import { Drawer, DrawerBody, DrawerHeader } from '../components/base/drawer/drawer';

afterEach(() => {
  act(() => {
    toast.dismiss();
  });
  cleanup();
});

function createMockRect(top: number, height: number, width = 794, left = 0): DOMRect {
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

describe('Wave 1 · W1-C Renderer, One-Page 6mm Dead Zone, Overlay Z-Index & Print CSS', () => {
  it('[P0-5] enforces Drawer(z-[900]) < Modal(z-[1000]) < Toaster(z-[1200]), marks Toaster top-layer (never inert/aria-hidden), and keeps Modal open when clicking Toast controls', async () => {
    const onModalOpenChange = vi.fn();
    const onToastAction = vi.fn();

    render(
      <>
        <main data-testid="background-app-root">背景主应用</main>
        <Drawer isOpen onOpenChange={vi.fn()}>
          <DrawerHeader title="抽屉标题" />
          <DrawerBody>抽屉内容</DrawerBody>
        </Drawer>
        <Modal isOpen onOpenChange={onModalOpenChange}>
          <ModalHeader title="弹窗标题" />
          <ModalBody>弹窗内容</ModalBody>
        </Modal>
        <Toaster />
      </>
    );

    act(() => {
      toast.success('保存成功', {
        duration: Infinity,
        actions: [{ label: '查看详情', onClick: onToastAction }],
      });
    });

    const toastRegion = screen.getByRole('region', { name: 'Notifications' });
    const toastCard = toastRegion.querySelector<HTMLElement>('[data-toast-interactive="true"]');
    const modalOverlay = document.querySelector<HTMLElement>('.group\\/modal');
    const drawerOverlay = document.querySelector<HTMLElement>('.group\\/drawer');

    expect(drawerOverlay).not.toBeNull();
    expect(modalOverlay).not.toBeNull();
    expect(toastCard).not.toBeNull();

    // Wait for Modal/Drawer React Aria ariaHideOutside effect to settle on background nodes
    const bgRoot = screen.getByTestId('background-app-root');
    await waitFor(() => {
      // Background app root IS hidden/inert by React Aria's ModalOverlay ariaHideOutside
      const bgHidden =
        bgRoot.getAttribute('aria-hidden') === 'true' ||
        bgRoot.hasAttribute('inert') ||
        Boolean(bgRoot.closest('[aria-hidden="true"], [inert]'));
      expect(bgHidden).toBe(true);
      // Toaster viewport is explicitly exempted via data-react-aria-top-layer="true"
      expect(toastRegion).toHaveAttribute('data-react-aria-top-layer', 'true');
      expect((toastRegion as HTMLElement & { inert?: boolean }).inert).not.toBe(true);
      expect(toastRegion.hasAttribute('inert')).toBe(false);
      expect(toastRegion.getAttribute('aria-hidden')).not.toBe('true');
      expect(toastRegion.closest('[inert]')).toBeNull();
      expect(toastRegion.closest('[aria-hidden="true"]')).toBeNull();
    });

    expect(drawerOverlay?.className).toContain('z-[900]');
    expect(modalOverlay?.className).toContain('z-[1000]');
    expect(toastRegion.className).toContain('z-[1200]');
    expect(toastRegion.className).toContain('pointer-events-none');
    expect(toastCard?.className).toContain('pointer-events-auto');

    // Parse arbitrary z-index values to assert strict ordering Drawer < Modal < Toaster
    const extractZ = (cls: string) => {
      const m = cls.match(/z-\[(\d+)\]/);
      return m ? Number(m[1]) : -1;
    };
    expect(extractZ(drawerOverlay!.className)).toBeLessThan(extractZ(modalOverlay!.className));
    expect(extractZ(modalOverlay!.className)).toBeLessThan(extractZ(toastRegion.className));

    // Clicking a Toast action button and close button must work and NOT dismiss the underlying React Aria Modal
    const actionBtn = screen.getByRole('button', { name: '查看详情' });
    fireEvent.pointerDown(actionBtn);
    fireEvent.click(actionBtn);
    expect(onToastAction).toHaveBeenCalledTimes(1);

    const dismissToastBtn = screen.getByRole('button', { name: 'Dismiss notification' });
    fireEvent.pointerDown(dismissToastBtn);
    fireEvent.mouseDown(dismissToastBtn);
    fireEvent.click(dismissToastBtn);

    expect(onModalOpenChange).not.toHaveBeenCalled();
    expect(screen.getByText('弹窗标题')).toBeInTheDocument();
  });

  it('[P1] filters empty bullets in ResumeSheetRenderer so bare bullet dots are never rendered', () => {
    const doc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.experience = [
      {
        ...doc.experience[0],
        bullets: [
          { id: 'b-empty-1', text: '   ', methodologyTag: 'RAW' },
          { id: 'b-empty-zwsp', text: '\u200B\u00A0\uFEFF', methodologyTag: 'RAW' },
          { id: 'b-valid', text: '重构渲染管线并提升性能 35%。', methodologyTag: 'XYZ' },
        ],
      },
      {
        ...doc.experience[1],
        bullets: [
          { id: 'b-all-empty-1', text: '', methodologyTag: 'RAW' },
          { id: 'b-all-empty-2', text: '   \t ', methodologyTag: 'RAW' },
        ],
      },
    ];
    doc.projects = [];

    const { container } = render(
      <ResumeSheetRenderer document={doc} previewTemplateId="ats-standard" />
    );

    const expSection = container.querySelector('[data-resume-section="experience"]')!;
    const articles = expSection.querySelectorAll('article');
    expect(articles).toHaveLength(2);

    // First experience renders only the single valid bullet
    const firstListItems = articles[0].querySelectorAll('li');
    expect(firstListItems).toHaveLength(1);
    expect(firstListItems[0].textContent).toContain('重构渲染管线并提升性能 35%');

    // Second experience has only empty bullets -> renders no <ul> at all
    expect(articles[1].querySelector('ul')).toBeNull();
  });

  it('[P1] redacts atelier-swiss header tagline and education honors when privacyMask is enabled', () => {
    const doc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.basics.fullName = '林知远';
    doc.basics.email = 'zhiyuan.lin@example.com';
    doc.basics.phone = '138-0013-8000';
    doc.basics.summary =
      '林知远在云矩智能科技有限公司担任架构师，联系邮箱 zhiyuan.lin@example.com，主导核心平台落地。';
    doc.education[0].honors = '云矩智能科技有限公司联合奖学金，林知远获评优秀毕业生（zhiyuan.lin@example.com）';
    // Hide summary section so atelier-swiss renders conciseTagline in header
    doc.layout.sectionOrder = doc.layout.sectionOrder.filter((k) => k !== 'summary');

    const { container } = render(
      <ResumeSheetRenderer
        document={doc}
        previewTemplateId="atelier-swiss-pro"
        privacyMask
      />
    );

    const taglineEl = container.querySelector<HTMLElement>('[data-atelier-header-tagline="true"]');
    expect(taglineEl).not.toBeNull();
    const taglineText = taglineEl?.textContent || '';
    expect(taglineText).not.toContain('林知远');
    expect(taglineText).not.toContain('云矩智能科技有限公司');
    expect(taglineText).not.toContain('zhiyuan.lin@example.com');
    expect(taglineText).toContain('[已脱敏]');

    const eduSection = container.querySelector<HTMLElement>('[data-resume-section="education"]');
    const eduText = eduSection?.textContent || '';
    expect(eduText).not.toContain('林知远');
    expect(eduText).not.toContain('云矩智能科技有限公司');
    expect(eduText).not.toContain('zhiyuan.lin@example.com');
    expect(eduText).toContain('[已脱敏]');
  });

  it('[P1] avoids splitting K8s/100Mbps/0x10/Vue3 while highlighting genuine metrics and rendering printable placeholder class', () => {
    const doc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.basics.summary = '';
    doc.projects = [];
    doc.experience = [
      {
        ...doc.experience[0],
        bullets: [
          {
            id: 'b-tech-tokens',
            text: '基于 K8s 与 Vue3 构建网关，单流带宽 100Mbps，掩码 0x10，无拆分误伤。',
            methodologyTag: 'RAW',
          },
          {
            id: 'b-metrics',
            text: '可用性达 99.95%，转化率 +42%，营收增长 +35%，吞吐 3.5x，P99 延迟 120ms，服务 500万 用户，年创收 ¥200万 与 $5M，[待补充指标: 留存率]。',
            methodologyTag: 'XYZ',
          },
        ],
      },
    ];

    const { container } = render(
      <ResumeSheetRenderer document={doc} previewTemplateId="ats-standard" highlightMetrics />
    );

    const listItems = container.querySelectorAll<HTMLLIElement>('[data-resume-section="experience"] li');
    expect(listItems).toHaveLength(2);

    // Technical tokens must NOT be split into <strong>
    const techStrongs = Array.from(listItems[0].querySelectorAll('strong')).map((el) => el.textContent);
    expect(techStrongs).toEqual([]);
    expect(listItems[0].textContent).toContain('K8s');
    expect(listItems[0].textContent).toContain('100Mbps');
    expect(listItems[0].textContent).toContain('0x10');
    expect(listItems[0].textContent).toContain('Vue3');

    // Genuine business metrics MUST be highlighted
    const metricStrongs = Array.from(listItems[1].querySelectorAll('strong')).map((el) => el.textContent);
    expect(metricStrongs).toEqual([
      '99.95%',
      '+42%',
      '+35%',
      '3.5x',
      'P99',
      '120ms',
      '500万',
      '¥200万',
      '$5M',
    ]);

    // [待补充...] placeholder must use CSS class rather than inline backgroundColor that overrides @media print
    const placeholder = listItems[1].querySelector<HTMLElement>('.resume-metric-placeholder');
    expect(placeholder).not.toBeNull();
    expect(placeholder?.textContent).toBe('[待补充指标: 留存率]');
    expect(placeholder?.style.backgroundColor).toBe('');
  });

  it('[P1] renders enTranslation summary in en-US mode even when Chinese summary is empty, and omits h1/h2 in thumbnailMode across all templates', () => {
    const enOnlySummaryDoc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    enOnlySummaryDoc.locale = 'en-US';
    enOnlySummaryDoc.basics.summary = '';
    enOnlySummaryDoc.enTranslation = {
      ...enOnlySummaryDoc.enTranslation,
      basics: {
        ...enOnlySummaryDoc.enTranslation?.basics,
        summary: 'Principal Frontend Architect driving scalable design systems and sub-100ms interactive experiences.',
      },
    };

    const { container: enContainer } = render(
      <ResumeSheetRenderer document={enOnlySummaryDoc} previewTemplateId="ats-standard" />
    );
    const summarySection = enContainer.querySelector('[data-resume-section="summary"]');
    expect(summarySection).not.toBeNull();
    expect(summarySection?.textContent).toContain('Principal Frontend Architect');
    // Normal mode preserves semantic h1/h2
    expect(enContainer.querySelectorAll('h1')).toHaveLength(1);
    expect(enContainer.querySelectorAll('h2').length).toBeGreaterThan(0);
    cleanup();

    // thumbnailMode must emit ZERO <h1> and ZERO <h2> across every template variant
    for (const tpl of RESUME_TEMPLATES) {
      const { container } = render(
        <ResumeSheetRenderer
          document={DEFAULT_RESUME_DOCUMENT}
          previewTemplateId={tpl.id}
          thumbnailMode
        />
      );
      expect(container.querySelectorAll('h1'), `template ${tpl.id} h1`).toHaveLength(0);
      expect(container.querySelectorAll('h2'), `template ${tpl.id} h2`).toHaveLength(0);
      expect(container.textContent).toContain(DEFAULT_RESUME_DOCUMENT.basics.fullName);
      cleanup();
    }
  });

  it('[P0-3] fitSheetToOnePageDom rejects [291mm, 297mm] dead-zone false convergence via real pagination pass and converges cleanly to 1 stable page', () => {
    const pageHeightPx = A4_HEIGHT_MM * DEFAULT_PX_PER_MM; // ~1122.52px (297mm)
    const pxPerMm = pageHeightPx / A4_HEIGHT_MM;
    const marginBottomPx = Math.round(6 * pxPerMm); // 23px -> pageContentBottom ~1099.52px (291mm)

    const sheet = document.createElement('div');
    sheet.setAttribute('data-resume-sheet', 'true');
    sheet.style.minHeight = '297mm';

    const ruler = document.createElement('div');
    ruler.className = 'a4-mm-ruler';
    ruler.style.display = 'block';

    const col = document.createElement('div');
    col.setAttribute('data-resume-flow-column', 'main');

    const lastItem = document.createElement('article');
    lastItem.setAttribute('data-resume-item', 'avoid');
    lastItem.style.marginTop = '4px';

    col.append(lastItem);
    sheet.append(ruler, col);
    document.body.append(sheet);

    let currentLevel = 0;
    const getExtraPush = () => {
      const mt = parseFloat(lastItem.style.marginTop || '4') || 4;
      return Math.max(0, mt - 4);
    };

    // At level 0: bare height is 1112px (~294.2mm, strictly < 297mm yet inside the 6mm bottom forbidden zone [291mm, 297mm]!).
    // Each compactLevel reduces content bottom by 0.6px; at level 22 bottom drops to 1098.8px <= 1099.52px (safe above 6mm zone).
    const getBareBottom = () => 1112 - currentLevel * 0.6;
    const getActualBottom = () => getBareBottom() + getExtraPush();

    ruler.getBoundingClientRect = () =>
      ruler.style.display === 'none'
        ? createMockRect(0, 0, 0)
        : createMockRect(0, pageHeightPx);

    Object.defineProperty(sheet, 'scrollHeight', {
      configurable: true,
      get: () => {
        const minH = sheet.style.minHeight === '0px' ? 0 : pageHeightPx;
        return Math.max(minH, getActualBottom());
      },
    });
    sheet.getBoundingClientRect = () => {
      const minH = sheet.style.minHeight === '0px' ? 0 : pageHeightPx;
      return createMockRect(0, Math.max(minH, getActualBottom()));
    };
    lastItem.getBoundingClientRect = () => {
      const itemHeight = 72;
      const bottom = getActualBottom();
      return createMockRect(bottom - itemHeight, itemHeight);
    };

    try {
      // Confirm at level 0 bare height < 297mm, yet real pagination pushes lastItem onto page 2!
      expect(getBareBottom()).toBeLessThan(pageHeightPx);
      expect(getBareBottom()).toBeGreaterThan(pageHeightPx - marginBottomPx);

      const res = fitSheetToOnePageDom(sheet, pageHeightPx, (lvl) => {
        currentLevel = lvl;
      });

      // Must NOT falsely report compactLevel: 0!
      expect(res.fitted).toBe(true);
      expect(res.compactLevel).toBeGreaterThan(0);
      expect(res.iterations).toBeGreaterThan(0);
      expect(res.remainingOverflowPx).toBe(0);

      // Temporary DOM offsets and inline styles must be cleanly restored after probing
      expect(lastItem.getAttribute('data-pagination-shifted')).toBeNull();
      expect(lastItem.style.marginTop).toBe('4px');
      expect(sheet.style.minHeight).toBe('297mm');
      expect(ruler.style.display).toBe('block');

      // Re-running real A4PageCanvas pagination at the chosen compactLevel MUST stay stably on 1 page!
      const verifiedPass = applyDomPaginationPass(sheet, pageHeightPx, 1);
      expect(verifiedPass.measured).toBe(true);
      expect(verifiedPass.actualPageCount).toBe(1);
      expect(verifiedPass.overflowMm).toBe(0);
      expect(lastItem.getAttribute('data-pagination-shifted')).toBeNull();
    } finally {
      sheet.remove();
    }
  });

  it('[P1] verifies print border sides, non-freezing reduced-motion rules, Chinese orphan prevention, placeholder print transparency, and focus-ring token in src/index.css', () => {
    const indexCss = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf-8');

    // 1. Focus ring uses semantic token rather than hardcoded #2563eb
    expect(indexCss).not.toContain('#2563eb');
    expect(indexCss).toContain('outline: 2px solid var(--color-border-focus-ring);');

    // 2. Chinese typography pretty wrap + strict line-break
    expect(indexCss).toContain('text-wrap: pretty;');
    expect(indexCss).toContain('line-break: strict;');

    // 3. [待补充...] placeholder screen + print transparent rule
    expect(indexCss).toContain('.resume-metric-placeholder');
    const printCss = indexCss.slice(indexCss.indexOf('@media print'));
    expect(printCss).toMatch(
      /\.resume-metric-placeholder\s*\{[^}]*background-color:\s*transparent\s*!important;/
    );

    // 4. Ink-safe sidebar border differentiates left vs right sidebar side
    expect(printCss).toMatch(
      /\[data-sidebar-side="left"\][\s\S]*?border-right:\s*0\.75pt solid #111111\s*!important;[\s\S]*?border-left:\s*none\s*!important;/
    );
    expect(printCss).toMatch(
      /\[data-sidebar-side="right"\][\s\S]*?border-left:\s*0\.75pt solid #111111\s*!important;[\s\S]*?border-right:\s*none\s*!important;/
    );

    // 5. prefers-reduced-motion must NOT blanket-kill all animations with * { animation-duration: 0.01ms !important }
    const reducedMotionStart = indexCss.indexOf('@media (prefers-reduced-motion: reduce)');
    const reducedMotionBlock = indexCss.slice(reducedMotionStart, indexCss.indexOf('@page'));
    expect(reducedMotionBlock).not.toContain('0.01ms !important');
    expect(reducedMotionBlock).toContain('.animate-spin');
    expect(reducedMotionBlock).toContain('[data-keep-loading-motion="true"]');
  });

  it('[P1/P2] preserves 上海交通大学 and Go1.22 under privacyMask, omits empty skill groups, and applies resume-print-ink-safe-sidebar on product-growth-pro right aside', () => {
    const doc: ResumeDocument = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.basics.location = '上海';
    doc.basics.email = 'dev.lead@example.com';
    doc.basics.phone = '138-0013-8000';
    doc.basics.website = 'https://portfolio.example.com/u/dev';
    doc.basics.summary = '毕业于上海交通大学，现居上海，联系邮箱 dev.lead@example.com。';
    doc.education[0].school = '上海交通大学';
    doc.education[0].location = '上海';
    doc.experience[0].company = 'Go';
    doc.experience[0].techStack = ['Go', 'Go1.22', 'dev.lead@example.com', 'https://portfolio.example.com/u/dev'];
    doc.projects[0].techStack = ['Go1.22', '138-0013-8000'];
    doc.skills = [
      { id: 'sk-empty', category: '孤立空分组标题', items: ['   ', ''] },
      {
        id: 'sk-valid',
        category: '核心后端（dev.lead@example.com）',
        items: ['Go', 'Go1.22', 'https://portfolio.example.com/u/dev'],
      },
    ];

    const { container } = render(
      <ResumeSheetRenderer
        document={doc}
        previewTemplateId="product-growth-pro"
        privacyMask
      />
    );

    // 1. 上海交通大学 preserved in both education and summary while standalone 上海 is redacted
    const eduSection = container.querySelector<HTMLElement>('[data-resume-section="education"]');
    expect(eduSection?.textContent).toContain('上海交通大学');
    expect(eduSection?.textContent).not.toContain('[已脱敏]交通大学');

    const summarySection = container.querySelector<HTMLElement>('[data-resume-section="summary"]');
    expect(summarySection?.textContent).toContain('上海交通大学');
    expect(summarySection?.textContent).not.toContain('[已脱敏]交通大学');
    expect(summarySection?.textContent).not.toContain('dev.lead@example.com');
    expect(summarySection?.textContent).toContain('现居[已脱敏]');

    // 2. Empty skill group is filtered out; contact/link redacted in skills & techStack without harming Go / Go1.22
    const skillsSection = container.querySelector<HTMLElement>('[data-resume-section="skills"]');
    expect(skillsSection).not.toBeNull();
    expect(skillsSection?.textContent).not.toContain('孤立空分组标题');
    expect(skillsSection?.textContent).toContain('Go1.22');
    expect(skillsSection?.textContent).not.toContain('dev.lead@example.com');
    expect(skillsSection?.textContent).not.toContain('portfolio.example.com');

    const expSection = container.querySelector<HTMLElement>('[data-resume-section="experience"]');
    expect(expSection?.textContent).toContain('Go1.22');
    expect(expSection?.textContent).not.toContain('dev.lead@example.com');
    expect(expSection?.textContent).not.toContain('portfolio.example.com');

    const projSection = container.querySelector<HTMLElement>('[data-resume-section="projects"]');
    expect(projSection?.textContent).toContain('Go1.22');
    expect(projSection?.textContent).not.toContain('138-0013-8000');

    // 3. product-growth-pro (metric-split) right sidebar has resume-print-ink-safe-sidebar + data-sidebar-side="right"
    const rightAside = container.querySelector<HTMLElement>('aside[data-resume-flow-column="sidebar"]');
    expect(rightAside).not.toBeNull();
    expect(rightAside).toHaveAttribute('data-sidebar-side', 'right');
    expect(rightAside?.className).toContain('resume-print-ink-safe-sidebar');
    cleanup();

    // 4. en-US privacyMask uses English [Redacted] placeholder instead of Chinese [已脱敏]
    const enDoc: ResumeDocument = structuredClone(doc);
    enDoc.locale = 'en-US';
    enDoc.basics.fullName = 'Alex Mercer';
    enDoc.basics.location = 'New York';
    enDoc.enTranslation = {
      basics: {
        summary: 'Alex Mercer lives in New York near New Yorktown, reach dev.lead@example.com.',
      },
    };
    const { container: enContainer } = render(
      <ResumeSheetRenderer document={enDoc} previewTemplateId="ats-standard" privacyMask />
    );
    const enSummary = enContainer.querySelector<HTMLElement>('[data-resume-section="summary"]');
    expect(enSummary?.textContent).toContain('[Redacted]');
    expect(enSummary?.textContent).not.toContain('[已脱敏]');
    expect(enSummary?.textContent).toContain('New Yorktown');
    expect(enSummary?.textContent).not.toContain('dev.lead@example.com');
  });
});
