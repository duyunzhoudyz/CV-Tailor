import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { RiCheckLine, RiContractUpDownLine, RiLoader4Line } from '@remixicon/react';
import { useOptionalI18n } from '@/core/i18n';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  DEFAULT_PX_PER_MM,
  applyDomPaginationPass,
  type PhysicalPageMetrics,
} from './paginationEngine';
import { solveElasticExpandLevel } from './onePageFitter';
import {
  ELASTIC_CSS_VAR_KEYS,
  buildTemplateCssVars,
  type TemplateLayoutCssInput,
  type TemplateRenderManifest,
} from './templateManifest';

export interface A4PageCanvasProps {
  manifest: TemplateRenderManifest;
  docId: string;
  layout: TemplateLayoutCssInput;
  accentColor?: string | null;
  contentKey?: string;
  /** Structural layout key excluding inline text edits, so keystrokes defer binary search to debounce. */
  structuralKey?: string;
  /** Optional explicit optical settle trigger key (falls back to template/accent/layout fingerprint). */
  transitionKey?: string;
  /** Optional explicit page-1 overflow in mm (falls back to internal physical measurement). */
  overflowMm?: number;
  /** Optional callback to trigger one-page precision fit directly from the 297mm ruler. */
  onOnePageFit?: () => void;
  /** Shows subtle busy indicator while one-page solver is running. */
  isOnePageFitting?: boolean;
  /** Highlights the 297mm bottom ruler in emerald when layout just converged to 1 page. */
  justConvergedOnePage?: boolean;
  /** Lightweight miniature thumbnail mode: omits #resume-a4-sheet ID and skips ResizeObserver / fonts.ready / DOM pagination passes. */
  thumbnailMode?: boolean;
  /** Whether the rendered sheet content is currently privacy-redacted (exposed as data-privacy-mask). */
  privacyMask?: boolean;
  /** Optional deterministic heuristic expandLevel (0..100) applied only in thumbnailMode. */
  initialStaticExpandLevel?: number;
  sheetRef?: React.RefObject<HTMLDivElement | null>;
  /** Optional imperative handle to force synchronous elastic convergence + dual-column balance + pagination (e.g. before print). */
  convergeRef?: React.MutableRefObject<(() => PhysicalPageMetrics | null) | null>;
  className?: string;
  style?: React.CSSProperties;
  onPhysicalMetricsChange?: (metrics: PhysicalPageMetrics) => void;
  children: React.ReactNode;
}

const DEBOUNCE_MS = 140;
const OPTICAL_SETTLE_CLEAR_MS = 240;
const AUTO_CONVERGE_DISPLAY_MS = 3600;

const SIDEBAR_BACKDROP_VARIANTS = new Set(['sidebar-ink', 'biz-card']);

export interface SheetElasticContext {
  manifest: TemplateRenderManifest;
  layout: TemplateLayoutCssInput;
  accentColor?: string | null;
}

export interface ConvergeSheetResult {
  expandLevel: number;
  metrics: PhysicalPageMetrics;
  clampedSparseDraft: boolean;
  balancedDualColumn: boolean;
  unmeasured?: boolean;
}

export function applyElasticVarsToSheet(sheetEl: HTMLElement, vars: Record<string, string>): void {
  for (const key of ELASTIC_CSS_VAR_KEYS) {
    const val = vars[key];
    if (val !== undefined) {
      sheetEl.style.setProperty(key, val);
    }
  }
}

const DUAL_COL_BALANCE_VARS = [
  '--rs-gap-sec',
  '--rs-gap-item',
  '--rs-gap-bullet',
  '--rs-sidebar-section-gap',
] as const;

export function clearDualColumnBalance(sheetEl: HTMLElement): void {
  const cols = sheetEl.querySelectorAll<HTMLElement>('[data-resume-flow-column]');
  cols.forEach((col) => {
    if (col.getAttribute('data-elastic-col-balanced') === 'true') {
      for (const prop of DUAL_COL_BALANCE_VARS) {
        col.style.removeProperty(prop);
      }
      col.removeAttribute('data-elastic-col-balanced');
    }
  });
}

function measureColumnContentBottom(
  col: HTMLElement,
  sheetTop: number,
  scale: number
): number {
  const items = col.querySelectorAll<HTMLElement>(
    '[data-resume-section-row="true"], [data-resume-section-title="true"], [data-resume-item]'
  );
  let maxBottom = 0;
  items.forEach((el) => {
    const rect = el.getBoundingClientRect();
    if (rect.height > 0.5) {
      const bottom = (rect.bottom - sheetTop) / scale;
      if (bottom > maxBottom) maxBottom = bottom;
    }
  });
  return maxBottom;
}

export function measureSheetPageGeometry(
  sheetEl: HTMLElement,
  options?: { rulerEl?: HTMLElement | null; fallbackScale?: number }
): { pageHeightPx: number; scale: number; hasRealDomLayout: boolean } {
  const rulerEl =
    options?.rulerEl !== undefined
      ? options.rulerEl
      : sheetEl.querySelector<HTMLElement>('.a4-mm-ruler');
  const rulerRect = rulerEl?.getBoundingClientRect();
  const sheetRect = sheetEl.getBoundingClientRect();

  let scale =
    options?.fallbackScale && Number.isFinite(options.fallbackScale) && options.fallbackScale > 0
      ? options.fallbackScale
      : 1;
  let pageHeightPx = A4_HEIGHT_MM * DEFAULT_PX_PER_MM;

  if (rulerRect && rulerRect.height > 10 && rulerRect.width > 10) {
    // 若画布处于外层 transform: scale(...) 中，rulerRect 会同步缩放，通过与物理 96DPI 标尺或 offsetHeight 比值还原真实未缩放页高
    const offsetH = rulerEl?.offsetHeight || 0;
    const offsetW = rulerEl?.offsetWidth || 0;
    if (offsetH > 10 && offsetW > 10) {
      scale = rulerRect.width / offsetW || 1;
      pageHeightPx = offsetH;
    } else {
      scale = sheetRect.width > 0 ? rulerRect.width / (A4_WIDTH_MM * DEFAULT_PX_PER_MM) : 1;
      pageHeightPx = rulerRect.height / (scale > 0 ? scale : 1);
    }
  } else if (!rulerEl && sheetRect.width > 10) {
    // 隔离打印 iframe 内 .a4-mm-ruler 已被移除，按物理 210mm x 297mm 宽高比还原精确页高
    const computedPxPerMm = sheetRect.width / scale / A4_WIDTH_MM;
    if (Number.isFinite(computedPxPerMm) && computedPxPerMm > 1) {
      pageHeightPx = computedPxPerMm * A4_HEIGHT_MM;
    }
  }

  const hasRealDomLayout =
    pageHeightPx > 10 && sheetRect.width > 10 && sheetRect.height > 10;

  return { pageHeightPx, scale, hasRealDomLayout };
}

/**
 * 同页双栏温和配平：当双栏模板在单页内收敛后，若较短栏与较长栏底部存在明显视觉落差（>= 28px），
 * 在严格出版上限内（gap-sec <= 28px, gap-item <= 18px, gap-bullet <= 8px, sidebar-section-gap <= max(base, 22px)）
 * 温和舒展短栏内部节奏，既收窄两栏底部落差，又绝不强行把 2 个区块扯到天涯海角或顶破第 2 页。
 */
export function applyGentleDualColumnBalance(
  sheetEl: HTMLElement,
  baseVars: Record<string, string>,
  pageHeightPx: number,
  scale: number
): boolean {
  clearDualColumnBalance(sheetEl);
  const cols = Array.from(sheetEl.querySelectorAll<HTMLElement>('[data-resume-flow-column]'));
  if (cols.length !== 2) return false;

  const sheetRect = sheetEl.getBoundingClientRect();
  const safeScale = scale > 0 ? scale : 1;
  const bottom0 = measureColumnContentBottom(cols[0], sheetRect.top, safeScale);
  const bottom1 = measureColumnContentBottom(cols[1], sheetRect.top, safeScale);
  if (bottom0 <= 10 || bottom1 <= 10) return false;

  const shorter = bottom0 < bottom1 ? cols[0] : cols[1];
  const shorterBottom = Math.min(bottom0, bottom1);
  const tallerBottom = Math.max(bottom0, bottom1);
  const deficitPx = tallerBottom - shorterBottom;

  const sectionCount = shorter.querySelectorAll('[data-resume-section]').length;
  if (deficitPx < 28 || sectionCount < 2) return false;

  const baseSec = parseFloat(baseVars['--rs-gap-sec'] || '16') || 16;
  const baseItem = parseFloat(baseVars['--rs-gap-item'] || '10') || 10;
  const baseBullet = parseFloat(baseVars['--rs-gap-bullet'] || '4.5') || 4.5;
  const baseSidebarSec = parseFloat(baseVars['--rs-sidebar-section-gap'] || String(baseSec)) || baseSec;

  const isSidebar = shorter.getAttribute('data-resume-flow-column') === 'sidebar';
  const ratio = Math.min(1, deficitPx / 140);

  // P2-01: 严格遵守出版上限（28 / 18 / 8 / max(baseSidebarSec, 22)），相对当前变量温和叠加
  const secCeiling = Math.max(baseSec, 28);
  const itemCeiling = Math.max(baseItem, 18);
  const bulletCeiling = Math.max(baseBullet, 8);
  const sidebarSecCeiling = Math.max(baseSidebarSec, 22);

  const nextSec = Number(Math.min(secCeiling, baseSec + (secCeiling - baseSec) * ratio).toFixed(2));
  const nextItem = Number(Math.min(itemCeiling, baseItem + (itemCeiling - baseItem) * ratio).toFixed(2));
  const nextBullet = Number(
    Math.min(bulletCeiling, baseBullet + (bulletCeiling - baseBullet) * ratio).toFixed(2)
  );
  const nextSidebarSec = Number(
    Math.min(
      sidebarSecCeiling,
      baseSidebarSec + (sidebarSecCeiling - baseSidebarSec) * ratio
    ).toFixed(2)
  );

  const hasAnyDelta =
    nextSec > baseSec + 0.05 ||
    nextItem > baseItem + 0.05 ||
    nextBullet > baseBullet + 0.05 ||
    (isSidebar && nextSidebarSec > baseSidebarSec + 0.05);
  if (!hasAnyDelta) return false;

  shorter.setAttribute('data-elastic-col-balanced', 'true');
  shorter.style.setProperty('--rs-gap-sec', `${nextSec}px`);
  shorter.style.setProperty('--rs-gap-item', `${nextItem}px`);
  shorter.style.setProperty('--rs-gap-bullet', `${nextBullet}px`);
  if (isSidebar) {
    shorter.style.setProperty('--rs-sidebar-section-gap', `${nextSidebarSec}px`);
  }

  void sheetEl.offsetHeight;
  const updatedRect = sheetEl.getBoundingClientRect();
  const updatedShorterBottom = measureColumnContentBottom(shorter, updatedRect.top, safeScale);
  const updatedSheetHeight = Math.max(sheetEl.scrollHeight, updatedRect.height / safeScale);
  const safeMaxBottom = Math.min(pageHeightPx * 0.925, tallerBottom + 10);
  if (updatedShorterBottom > safeMaxBottom || updatedSheetHeight > pageHeightPx + 1.5) {
    // 若温和配平后短栏反超长栏或触及页底安全线，立即减半或回退，严守 1 页不溢出
    const halfSec = Number(((baseSec + nextSec) / 2).toFixed(2));
    const halfItem = Number(((baseItem + nextItem) / 2).toFixed(2));
    const halfBullet = Number(((baseBullet + nextBullet) / 2).toFixed(2));
    shorter.style.setProperty('--rs-gap-sec', `${halfSec}px`);
    shorter.style.setProperty('--rs-gap-item', `${halfItem}px`);
    shorter.style.setProperty('--rs-gap-bullet', `${halfBullet}px`);
    if (isSidebar) {
      shorter.style.setProperty(
        '--rs-sidebar-section-gap',
        `${Number(((baseSidebarSec + nextSidebarSec) / 2).toFixed(2))}px`
      );
    }
    void sheetEl.offsetHeight;
    const retryRect = sheetEl.getBoundingClientRect();
    const retryBottom = measureColumnContentBottom(shorter, retryRect.top, safeScale);
    const retrySheetHeight = Math.max(sheetEl.scrollHeight, retryRect.height / safeScale);
    if (retryBottom > safeMaxBottom || retrySheetHeight > pageHeightPx + 1.5) {
      clearDualColumnBalance(sheetEl);
      return false;
    }
  }
  return true;
}

/**
 * 纯 DOM 弹性满版收敛 + 双栏配平 + 分页全量收敛引擎：
 * 供实时 A4PageCanvas、打印前 beforeClone 及隔离打印 iframe 复核共用。
 * - 自动在配平后校验分页是否推挤出第 2 页，若推挤则立即回滚配平（必要时回退 expandLevel 直至 0）；
 * - 极短稿（clampedSparseDraft === true）跳过双栏配平，严守 35 级保护线。
 */
export function convergeSheetElasticAndPagination(
  sheetEl: HTMLElement,
  ctx: SheetElasticContext,
  options?: {
    pageHeightPx?: number;
    scale?: number;
    hasRealDomLayout?: boolean;
    rulerEl?: HTMLElement | null;
    preserveExistingWhenUnmeasurable?: boolean;
  }
): ConvergeSheetResult {
  const measuredGeo =
    options?.pageHeightPx !== undefined &&
    options?.scale !== undefined &&
    options?.hasRealDomLayout !== undefined
      ? {
          pageHeightPx: options.pageHeightPx,
          scale: options.scale,
          hasRealDomLayout: options.hasRealDomLayout,
        }
      : measureSheetPageGeometry(sheetEl, {
          rulerEl: options?.rulerEl,
          fallbackScale: options?.scale,
        });

  const { pageHeightPx, scale, hasRealDomLayout } = measuredGeo;
  const autoBalanceEnabled =
    ctx.layout.autoBalanceOnePage !== false && (ctx.layout.compactLevel ?? 0) <= 0;

  if (!autoBalanceEnabled) {
    clearDualColumnBalance(sheetEl);
    applyElasticVarsToSheet(sheetEl, buildTemplateCssVars(ctx.manifest, ctx.layout, ctx.accentColor, 0));
    sheetEl.setAttribute('data-elastic-expand-level', '0');
    const metrics = applyDomPaginationPass(sheetEl, pageHeightPx, scale);
    const unmeasured =
      metrics.measured === false ||
      !Number.isFinite(metrics.contentHeightPx) ||
      metrics.contentHeightPx <= 10;
    return {
      expandLevel: 0,
      metrics,
      clampedSparseDraft: false,
      balancedDualColumn: false,
      ...(unmeasured ? { unmeasured: true } : {}),
    };
  }

  if (!hasRealDomLayout) {
    if (!options?.preserveExistingWhenUnmeasurable) {
      clearDualColumnBalance(sheetEl);
      applyElasticVarsToSheet(sheetEl, buildTemplateCssVars(ctx.manifest, ctx.layout, ctx.accentColor, 0));
      sheetEl.setAttribute('data-elastic-expand-level', '0');
    }
    const metrics = applyDomPaginationPass(sheetEl, pageHeightPx, scale);
    return {
      expandLevel: 0,
      metrics,
      clampedSparseDraft: false,
      balancedDualColumn: false,
      unmeasured: true,
    };
  }

  const dividerRecords = Array.from(
    sheetEl.querySelectorAll<HTMLElement>('.a4-physical-page-divider')
  ).map((el) => ({ el, display: el.style.display }));

  let bestLevel = 0;
  let clampedSparseDraft = false;
  let balancedDualColumn = false;
  let unmeasured = false;
  let nextMetrics: PhysicalPageMetrics;

  try {
    clearDualColumnBalance(sheetEl);
    for (const rec of dividerRecords) {
      rec.el.style.display = 'none';
    }

    const solved = solveElasticExpandLevel((probeLevel) => {
      const probeVars = buildTemplateCssVars(ctx.manifest, ctx.layout, ctx.accentColor, probeLevel);
      applyElasticVarsToSheet(sheetEl, probeVars);
      void sheetEl.offsetHeight;
      return applyDomPaginationPass(sheetEl, pageHeightPx, scale);
    });
    bestLevel = solved.expandLevel;
    clampedSparseDraft = solved.clampedSparseDraft;
    unmeasured = Boolean(solved.unmeasured);

    const finalVars = buildTemplateCssVars(ctx.manifest, ctx.layout, ctx.accentColor, bestLevel);
    applyElasticVarsToSheet(sheetEl, finalVars);
    sheetEl.setAttribute('data-elastic-expand-level', String(bestLevel));
    void sheetEl.offsetHeight;
    nextMetrics = applyDomPaginationPass(sheetEl, pageHeightPx, scale);
    if (
      nextMetrics.measured === false ||
      !Number.isFinite(nextMetrics.contentHeightPx) ||
      nextMetrics.contentHeightPx <= 10
    ) {
      unmeasured = true;
    }

    // P2-01 + P1-03: 极短稿跳过双栏配平；双栏配平后若分页引擎推挤出溢出或第 2 页立即回滚
    if (
      !unmeasured &&
      bestLevel > 0 &&
      !clampedSparseDraft &&
      nextMetrics.actualPageCount === 1 &&
      nextMetrics.overflowMm <= 0.1
    ) {
      const applied = applyGentleDualColumnBalance(sheetEl, finalVars, pageHeightPx, scale);
      if (applied) {
        void sheetEl.offsetHeight;
        const postBalanceMetrics = applyDomPaginationPass(sheetEl, pageHeightPx, scale);
        if (postBalanceMetrics.actualPageCount > 1 || postBalanceMetrics.overflowMm > 0.1) {
          clearDualColumnBalance(sheetEl);
          void sheetEl.offsetHeight;
          nextMetrics = applyDomPaginationPass(sheetEl, pageHeightPx, scale);
          balancedDualColumn = false;
        } else {
          nextMetrics = postBalanceMetrics;
          balancedDualColumn = true;
        }
      }
    }

    // 极端兜底：若仍溢出第 2 页，逐步回退 expandLevel 直至回到安全 1 页（最多到 0）
    if (!unmeasured && bestLevel > 0 && (nextMetrics.actualPageCount > 1 || nextMetrics.overflowMm > 0.1)) {
      clearDualColumnBalance(sheetEl);
      balancedDualColumn = false;
      let safeLevel = bestLevel;
      while (safeLevel > 0) {
        safeLevel = safeLevel > 10 ? Math.floor(safeLevel / 2) : safeLevel - 1;
        const safeVars = buildTemplateCssVars(ctx.manifest, ctx.layout, ctx.accentColor, safeLevel);
        applyElasticVarsToSheet(sheetEl, safeVars);
        sheetEl.setAttribute('data-elastic-expand-level', String(safeLevel));
        void sheetEl.offsetHeight;
        nextMetrics = applyDomPaginationPass(sheetEl, pageHeightPx, scale);
        if (nextMetrics.actualPageCount <= 1 && nextMetrics.overflowMm <= 0.1) {
          break;
        }
      }
      bestLevel = safeLevel;
    }
  } finally {
    for (const rec of dividerRecords) {
      rec.el.style.display = rec.display;
    }
  }

  return {
    expandLevel: bestLevel,
    metrics: nextMetrics,
    clampedSparseDraft,
    balancedDualColumn,
    ...(unmeasured ? { unmeasured: true } : {}),
  };
}

function areMetricsEqual(a: PhysicalPageMetrics | null, b: PhysicalPageMetrics): boolean {
  if (!a) return false;
  return (
    a.actualPageCount === b.actualPageCount &&
    a.actualFillPercent === b.actualFillPercent &&
    Math.abs(a.contentHeightPx - b.contentHeightPx) < 0.5 &&
    Math.abs(a.pageHeightPx - b.pageHeightPx) < 0.5 &&
    Math.abs(a.overflowMm - b.overflowMm) < 0.1
  );
}

/**
 * Layer 4 统一 A4 物理画布容器：
 * - 内置不可见 210mm x 297mm 标尺实测当前设备真实 pxPerMm 与页高；
 * - 监听 ResizeObserver + document.fonts.ready（120ms 防抖）运行单趟防断页引擎；
 * - 预览态按实测 pageHeightPx 整数倍绘制可交互 297mm 精密压页标尺，打印态自动隐藏；
 * - 切换版式/色板/一页压缩时执行克制 200ms 光学稳定过渡，打印态彻底禁用；
 * - 为侧栏模板提供屏幕态连续背景与打印态 position: fixed 跨页贯通背景层。
 */
export const A4PageCanvas: React.FC<A4PageCanvasProps> = ({
  manifest,
  docId,
  layout,
  accentColor,
  contentKey,
  structuralKey,
  transitionKey,
  overflowMm,
  onOnePageFit,
  isOnePageFitting = false,
  justConvergedOnePage = false,
  thumbnailMode = false,
  privacyMask = false,
  initialStaticExpandLevel = 0,
  sheetRef,
  convergeRef,
  className = '',
  style,
  onPhysicalMetricsChange,
  children,
}) => {
  const i18n = useOptionalI18n();
  const isEnUi = i18n?.locale === 'en-US';

  const internalRef = useRef<HTMLDivElement | null>(null);
  const rulerRef = useRef<HTMLDivElement | null>(null);
  const lastMetricsRef = useRef<PhysicalPageMetrics | null>(null);
  const lastReportedMetricsKeyRef = useRef('');
  const onMetricsRef = useRef(onPhysicalMetricsChange);
  onMetricsRef.current = onPhysicalMetricsChange;
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingForceResolveRef = useRef(false);
  const fontLoadGenRef = useRef(0);
  const isMountedRef = useRef(true);
  const isSolvingElasticRef = useRef(false);
  const lastSolvedSignatureRef = useRef('');
  const lastStructuralSignatureRef = useRef('');
  const solvedExpandLevelRef = useRef(0);
  const [solvedExpandLevel, setSolvedExpandLevel] = useState(0);

  const latestSolveContextRef = useRef({
    docId,
    manifest,
    layout,
    accentColor,
    contentKey,
    structuralKey,
  });
  latestSolveContextRef.current = {
    docId,
    manifest,
    layout,
    accentColor,
    contentKey,
    structuralKey,
  };

  const [metrics, setMetrics] = useState<PhysicalPageMetrics>({
    pageHeightPx: A4_HEIGHT_MM * DEFAULT_PX_PER_MM,
    contentHeightPx: A4_HEIGHT_MM * DEFAULT_PX_PER_MM,
    actualPageCount: 1,
    actualFillPercent: 100,
    overflowMm: 0,
    pxPerMm: DEFAULT_PX_PER_MM,
  });

  // Optical settle animation phase: 0 = idle, 1/2 = alternating classes to retrigger cleanly without remounting sheet
  const resolvedTransitionKey =
    transitionKey ??
    `${manifest.id}|${accentColor ?? ''}|${Math.round(layout.compactLevel ?? 0)}|${layout.autoBalanceOnePage === false ? '0' : '1'}|${layout.density}|${layout.fontScale}|${layout.headingFont ?? ''}|${layout.bodyFont ?? ''}`;
  const prevTransitionKeyRef = useRef(resolvedTransitionKey);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [settlePhase, setSettlePhase] = useState<0 | 1 | 2>(0);

  useEffect(() => {
    if (thumbnailMode) return;
    if (prevTransitionKeyRef.current === resolvedTransitionKey) return;
    prevTransitionKeyRef.current = resolvedTransitionKey;
    setSettlePhase((prev) => (prev === 1 ? 2 : 1));
    if (settleTimerRef.current !== undefined) {
      clearTimeout(settleTimerRef.current);
    }
    settleTimerRef.current = setTimeout(() => {
      setSettlePhase(0);
      settleTimerRef.current = undefined;
    }, OPTICAL_SETTLE_CLEAR_MS);
  }, [resolvedTransitionKey, thumbnailMode]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== undefined) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = undefined;
      }
    };
  }, []);

  const effectiveOverflowMm =
    typeof overflowMm === 'number' && Number.isFinite(overflowMm)
      ? Math.max(0, overflowMm)
      : metrics.overflowMm;

  const isOverflowingPageOne =
    effectiveOverflowMm > 0.5 || metrics.actualPageCount > 1;

  // Detect internal convergence into 1 page when compactLevel compresses an overflowing sheet
  const wasOverflowingRef = useRef(false);
  const autoConvergeTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [autoConverged, setAutoConverged] = useState(false);

  useEffect(() => {
    if (thumbnailMode) return;
    if (isOverflowingPageOne) {
      wasOverflowingRef.current = true;
      setAutoConverged(false);
      if (autoConvergeTimerRef.current !== undefined) {
        clearTimeout(autoConvergeTimerRef.current);
        autoConvergeTimerRef.current = undefined;
      }
      return;
    }

    if (wasOverflowingRef.current && (layout.compactLevel ?? 0) > 0) {
      wasOverflowingRef.current = false;
      setAutoConverged(true);
      if (autoConvergeTimerRef.current !== undefined) {
        clearTimeout(autoConvergeTimerRef.current);
      }
      autoConvergeTimerRef.current = setTimeout(() => {
        setAutoConverged(false);
        autoConvergeTimerRef.current = undefined;
      }, AUTO_CONVERGE_DISPLAY_MS);
    }
  }, [isOverflowingPageOne, layout.compactLevel, thumbnailMode]);

  useEffect(() => {
    return () => {
      if (autoConvergeTimerRef.current !== undefined) {
        clearTimeout(autoConvergeTimerRef.current);
        autoConvergeTimerRef.current = undefined;
      }
    };
  }, []);

  const setMergedRef = useCallback(
    (node: HTMLDivElement | null) => {
      internalRef.current = node;
      if (sheetRef && 'current' in sheetRef) {
        (sheetRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
      }
    },
    [sheetRef]
  );

  const scheduleMeasurementPassRef = useRef<(forceResolveElastic?: boolean) => void>(() => {});

  const runMeasurementPass = useCallback(
    (
      options:
        | boolean
        | { forceResolveElastic?: boolean; fromLayoutCommit?: boolean } = false
    ): PhysicalPageMetrics | null => {
      if (thumbnailMode) return null;
      const sheetEl = internalRef.current;
      if (!sheetEl) return null;

      const forceResolveElastic =
        typeof options === 'boolean' ? options : Boolean(options.forceResolveElastic);
      const fromLayoutCommit =
        typeof options === 'boolean' ? false : Boolean(options.fromLayoutCommit);

      const { pageHeightPx, scale, hasRealDomLayout } = measureSheetPageGeometry(sheetEl, {
        rulerEl: rulerRef.current,
      });

      const {
        docId: curDocId,
        manifest: curManifest,
        layout: curLayout,
        accentColor: curAccent,
        contentKey: curContentKey,
        structuralKey: curStructuralKey,
      } = latestSolveContextRef.current;

      const autoBalanceEnabled =
        curLayout.autoBalanceOnePage !== false && (curLayout.compactLevel ?? 0) <= 0;

      const structuralSignature = [
        curDocId,
        curManifest.id,
        curLayout.density,
        curLayout.fontScale,
        curLayout.headingFont ?? 'auto',
        curLayout.bodyFont ?? 'auto',
        Math.round(curLayout.compactLevel ?? 0),
        curLayout.autoBalanceOnePage === false ? '0' : '1',
        curStructuralKey ?? '',
        fontLoadGenRef.current,
        Math.round(pageHeightPx),
      ].join('|');

      const solveSignature = `${structuralSignature}::${curContentKey ?? ''}`;

      // P2-04: 将开关与布局版本纳入指标去重键，确保切换 autoBalanceOnePage 后同几何也能上报一次
      const metricsReportKey = [
        curDocId,
        curManifest.id,
        curLayout.density,
        curLayout.fontScale,
        curLayout.headingFont ?? 'auto',
        curLayout.bodyFont ?? 'auto',
        Math.round(curLayout.compactLevel ?? 0),
        curLayout.autoBalanceOnePage === false ? '0' : '1',
        curStructuralKey ?? '',
        curContentKey ?? '',
      ].join('|');

      let nextMetrics: PhysicalPageMetrics;
      let passUnmeasured = false;

      if (!autoBalanceEnabled) {
        if (
          solvedExpandLevelRef.current !== 0 ||
          lastSolvedSignatureRef.current !== solveSignature ||
          lastStructuralSignatureRef.current !== structuralSignature
        ) {
          lastSolvedSignatureRef.current = solveSignature;
          lastStructuralSignatureRef.current = structuralSignature;
          solvedExpandLevelRef.current = 0;
          setSolvedExpandLevel(0);
          clearDualColumnBalance(sheetEl);
          applyElasticVarsToSheet(
            sheetEl,
            buildTemplateCssVars(curManifest, curLayout, curAccent, 0)
          );
          sheetEl.setAttribute('data-elastic-expand-level', '0');
        }
        nextMetrics = applyDomPaginationPass(sheetEl, pageHeightPx, scale);
        if (
          nextMetrics.measured === false ||
          !Number.isFinite(nextMetrics.contentHeightPx) ||
          nextMetrics.contentHeightPx <= 10
        ) {
          passUnmeasured = true;
          lastSolvedSignatureRef.current = '';
          lastStructuralSignatureRef.current = '';
        }
      } else if (!hasRealDomLayout) {
        // P1-05: 隐藏/不可测态（如移动端 390px 切回编辑面板）必须同步清空签名与栏级覆盖并归零弹性变量，
        // 确保恢复可见时干净重求解恰好 1 次，绝不残留旧栏变量
        passUnmeasured = true;
        lastSolvedSignatureRef.current = '';
        lastStructuralSignatureRef.current = '';
        clearDualColumnBalance(sheetEl);
        applyElasticVarsToSheet(
          sheetEl,
          buildTemplateCssVars(curManifest, curLayout, curAccent, 0)
        );
        sheetEl.setAttribute('data-elastic-expand-level', '0');
        if (solvedExpandLevelRef.current !== 0) {
          solvedExpandLevelRef.current = 0;
          setSolvedExpandLevel(0);
        }
        nextMetrics = applyDomPaginationPass(sheetEl, pageHeightPx, scale);
      } else {
        const isFirstOrStructuralChange =
          lastSolvedSignatureRef.current === '' ||
          lastStructuralSignatureRef.current !== structuralSignature;
        const isContentOnlyCommit =
          fromLayoutCommit &&
          !forceResolveElastic &&
          !isFirstOrStructuralChange &&
          lastSolvedSignatureRef.current !== solveSignature;

        if (isContentOnlyCommit) {
          // P1-06: 仅文本内容变化（连续打字）时，不在同步 useLayoutEffect 中跑 7 步整页二分，
          // 仅做 1 次轻量分页；若新增内容把已舒展页顶成 2 页则立刻安全归零防闪烁，再交给防抖队列收敛
          nextMetrics = applyDomPaginationPass(sheetEl, pageHeightPx, scale);
          if (
            nextMetrics.measured === false ||
            !Number.isFinite(nextMetrics.contentHeightPx) ||
            nextMetrics.contentHeightPx <= 10
          ) {
            passUnmeasured = true;
            lastSolvedSignatureRef.current = '';
            lastStructuralSignatureRef.current = '';
          } else if (
            solvedExpandLevelRef.current > 0 &&
            (nextMetrics.actualPageCount > 1 || nextMetrics.overflowMm > 0.1)
          ) {
            clearDualColumnBalance(sheetEl);
            applyElasticVarsToSheet(
              sheetEl,
              buildTemplateCssVars(curManifest, curLayout, curAccent, 0)
            );
            sheetEl.setAttribute('data-elastic-expand-level', '0');
            solvedExpandLevelRef.current = 0;
            setSolvedExpandLevel(0);
            nextMetrics = applyDomPaginationPass(sheetEl, pageHeightPx, scale);
          }
          scheduleMeasurementPassRef.current(true);
        } else if (forceResolveElastic || lastSolvedSignatureRef.current !== solveSignature) {
          isSolvingElasticRef.current = true;
          let converged: ConvergeSheetResult;
          try {
            converged = convergeSheetElasticAndPagination(
              sheetEl,
              { manifest: curManifest, layout: curLayout, accentColor: curAccent },
              { pageHeightPx, scale, hasRealDomLayout: true }
            );
          } finally {
            isSolvingElasticRef.current = false;
          }
          nextMetrics = converged.metrics;
          passUnmeasured =
            Boolean(converged.unmeasured) ||
            nextMetrics.measured === false ||
            !Number.isFinite(nextMetrics.contentHeightPx) ||
            nextMetrics.contentHeightPx <= 10;
          if (passUnmeasured) {
            lastSolvedSignatureRef.current = '';
            lastStructuralSignatureRef.current = '';
          } else {
            lastSolvedSignatureRef.current = solveSignature;
            lastStructuralSignatureRef.current = structuralSignature;
          }
          if (solvedExpandLevelRef.current !== converged.expandLevel) {
            solvedExpandLevelRef.current = converged.expandLevel;
            setSolvedExpandLevel(converged.expandLevel);
          }
        } else {
          nextMetrics = applyDomPaginationPass(sheetEl, pageHeightPx, scale);
          if (
            nextMetrics.measured === false ||
            !Number.isFinite(nextMetrics.contentHeightPx) ||
            nextMetrics.contentHeightPx <= 10
          ) {
            passUnmeasured = true;
            lastSolvedSignatureRef.current = '';
            lastStructuralSignatureRef.current = '';
          }
        }
      }

      const metricsChanged = !areMetricsEqual(lastMetricsRef.current, nextMetrics);
      const reportKeyChanged = lastReportedMetricsKeyRef.current !== metricsReportKey;
      if (metricsChanged || reportKeyChanged) {
        lastMetricsRef.current = nextMetrics;
        if (metricsChanged) {
          setMetrics(nextMetrics);
        }
        if (!passUnmeasured && nextMetrics.measured !== false && nextMetrics.contentHeightPx > 10) {
          lastReportedMetricsKeyRef.current = metricsReportKey;
        } else {
          lastReportedMetricsKeyRef.current = '';
        }
        onMetricsRef.current?.(nextMetrics);
      }

      return nextMetrics;
    },
    [thumbnailMode]
  );

  const scheduleMeasurementPass = useCallback(
    (forceResolveElastic = false) => {
      if (thumbnailMode || !isMountedRef.current) return;
      // P1-02: OR 锁存强制标记，防止 ResizeObserver(false) 覆盖已排队的字体就绪/编辑后强制求解
      pendingForceResolveRef.current = pendingForceResolveRef.current || forceResolveElastic;
      if (debounceTimerRef.current !== undefined) {
        clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = undefined;
        const shouldForce = pendingForceResolveRef.current;
        pendingForceResolveRef.current = false;
        if (isMountedRef.current) {
          runMeasurementPass({ forceResolveElastic: shouldForce });
        }
      }, DEBOUNCE_MS);
    },
    [runMeasurementPass, thumbnailMode]
  );
  scheduleMeasurementPassRef.current = scheduleMeasurementPass;

  // 暴露同步全量收敛句柄，供打印通道 beforeClone 与外部强制复测使用
  useEffect(() => {
    if (!convergeRef) return;
    if (thumbnailMode) {
      convergeRef.current = null;
      return;
    }
    convergeRef.current = () => {
      if (debounceTimerRef.current !== undefined) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = undefined;
      }
      pendingForceResolveRef.current = false;
      return runMeasurementPass({ forceResolveElastic: true });
    };
    return () => {
      convergeRef.current = null;
    };
  }, [convergeRef, runMeasurementPass, thumbnailMode]);

  // 仅在挂载时建立一次 ResizeObserver 与字体就绪/后续批次 loadingdone 监听，避免反复拆建
  useEffect(() => {
    if (thumbnailMode) return;
    isMountedRef.current = true;
    const sheetEl = internalRef.current;
    if (!sheetEl) return;

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        if (isSolvingElasticRef.current) return;
        scheduleMeasurementPass(false);
      });
      observer.observe(sheetEl);
    }

    const fontSet =
      typeof document !== 'undefined' && 'fonts' in document ? document.fonts : undefined;
    let handleFontsLoadingDone: (() => void) | null = null;

    if (fontSet?.ready) {
      fontSet.ready
        .then(() => {
          if (!isMountedRef.current) return;
          fontLoadGenRef.current += 1;
          lastSolvedSignatureRef.current = '';
          scheduleMeasurementPass(true);
        })
        .catch(() => {
          // 忽略字体状态异常，继续使用系统字体栈测量结果
        });
    }

    if (fontSet && typeof fontSet.addEventListener === 'function') {
      handleFontsLoadingDone = () => {
        if (!isMountedRef.current || isSolvingElasticRef.current) return;
        fontLoadGenRef.current += 1;
        lastSolvedSignatureRef.current = '';
        scheduleMeasurementPass(true);
      };
      fontSet.addEventListener('loadingdone', handleFontsLoadingDone);
    }

    return () => {
      isMountedRef.current = false;
      pendingForceResolveRef.current = false;
      if (debounceTimerRef.current !== undefined) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = undefined;
      }
      if (fontSet && handleFontsLoadingDone && typeof fontSet.removeEventListener === 'function') {
        fontSet.removeEventListener('loadingdone', handleFontsLoadingDone);
      }
      observer?.disconnect();
    };
  }, [scheduleMeasurementPass, thumbnailMode]);

  // 结构变化或首次挂载在首帧前同步收敛；仅文本内容编辑（contentKey 变化）走轻量分页 + 防抖二分
  useLayoutEffect(() => {
    if (thumbnailMode) return;
    runMeasurementPass({ fromLayoutCommit: true });
  }, [
    contentKey,
    docId,
    structuralKey,
    layout.density,
    layout.fontScale,
    layout.headingFont,
    layout.bodyFont,
    layout.compactLevel,
    layout.autoBalanceOnePage,
    manifest.id,
    runMeasurementPass,
    thumbnailMode,
  ]);

  const autoBalanceActive =
    layout.autoBalanceOnePage !== false && (layout.compactLevel ?? 0) <= 0;
  const effectiveExpandLevel = autoBalanceActive
    ? thumbnailMode
      ? Math.max(0, Math.min(100, Math.round(initialStaticExpandLevel)))
      : solvedExpandLevel
    : 0;

  const cssVars = useMemo(
    () => buildTemplateCssVars(manifest, layout, accentColor, effectiveExpandLevel),
    [manifest, layout, accentColor, effectiveExpandLevel]
  );

  const hasSidebarBackdrop = SIDEBAR_BACKDROP_VARIANTS.has(manifest.layoutVariant);
  const isFullHeightSidebarShell = manifest.shell === 'sidebar';

  const screenSidebarGradientStyle = useMemo<React.CSSProperties>(() => {
    if (!isFullHeightSidebarShell || !manifest.sidebarWidthMm) return {};
    const side = manifest.sidebarSide || 'left';
    const w = `var(--rs-sidebar-w, ${manifest.sidebarWidthMm}mm)`;
    if (manifest.layoutVariant === 'sidebar-ink' && side === 'left') {
      return {
        backgroundImage: `linear-gradient(to right, var(--rs-accent) 0, var(--rs-accent) 3.5mm, var(--rs-sidebar-bg) 3.5mm, var(--rs-sidebar-bg) ${w}, #ffffff ${w}, #ffffff 100%)`,
      };
    }
    if (side === 'right') {
      return {
        backgroundImage: `linear-gradient(to left, var(--rs-sidebar-bg) 0, var(--rs-sidebar-bg) ${w}, #ffffff ${w}, #ffffff 100%)`,
      };
    }
    return {
      backgroundImage: `linear-gradient(to right, var(--rs-sidebar-bg) 0, var(--rs-sidebar-bg) ${w}, #ffffff ${w}, #ffffff 100%)`,
    };
  }, [isFullHeightSidebarShell, manifest.layoutVariant, manifest.sidebarSide, manifest.sidebarWidthMm]);

  const pageBreaks = useMemo(() => {
    if (thumbnailMode) return [];
    const safePageHeightPx =
      metrics.pageHeightPx > 0 ? metrics.pageHeightPx : A4_HEIGHT_MM * DEFAULT_PX_PER_MM;
    if (metrics.actualPageCount > 1) {
      return Array.from({ length: metrics.actualPageCount - 1 }, (_, index) => ({
        pageNumber: index + 1,
        topPx: Math.round((index + 1) * safePageHeightPx),
      }));
    }
    if (typeof overflowMm === 'number' && overflowMm > 0.5) {
      return [{ pageNumber: 1, topPx: Math.round(safePageHeightPx) }];
    }
    return [];
  }, [metrics.actualPageCount, metrics.pageHeightPx, overflowMm, thumbnailMode]);

  const fontClass = manifest.fontFamily === 'serif' ? 'font-resume-serif' : 'font-resume-sans';
  const settleClass = thumbnailMode
    ? ''
    : settlePhase === 1
      ? 'a4-optical-settle-a'
      : settlePhase === 2
        ? 'a4-optical-settle-b'
        : '';
  const showConvergedRuler =
    !thumbnailMode && !isOverflowingPageOne && (justConvergedOnePage || autoConverged);
  const convergedTopPx = Math.round(
    metrics.pageHeightPx > 0 ? metrics.pageHeightPx : A4_HEIGHT_MM * DEFAULT_PX_PER_MM
  );
  const ceiledOverflowMm = Math.max(1, Math.ceil(effectiveOverflowMm));

  return (
    <div
      ref={setMergedRef}
      id={thumbnailMode ? undefined : 'resume-a4-sheet'}
      data-resume-sheet="true"
      data-thumbnail-mode={thumbnailMode ? 'true' : undefined}
      data-template-id={manifest.id}
      data-doc-id={docId}
      data-privacy-mask={privacyMask ? 'true' : 'false'}
      data-layout-shell={manifest.shell}
      data-layout-variant={manifest.layoutVariant}
      data-compact-level={Math.round(layout.compactLevel ?? 0)}
      data-elastic-expand-level={effectiveExpandLevel}
      onAnimationEnd={() => {
        if (settlePhase !== 0) setSettlePhase(0);
      }}
      className={`resume-a4-sheet relative bg-white text-slate-900 shadow-[0_14px_38px_-14px_rgba(15,23,42,0.2),0_2px_6px_-2px_rgba(15,23,42,0.08)] ring-1 ring-slate-900/6 print:shadow-none print:ring-0 ${fontClass} ${settleClass} ${className}`.trim()}
      style={{
        ...(cssVars as React.CSSProperties),
        width: '210mm',
        minHeight: '297mm',
        lineHeight: cssVars['--rs-lh'],
        fontFamily: 'var(--rs-font-body)',
        fontVariantNumeric: 'lining-nums tabular-nums',
        ...screenSidebarGradientStyle,
        ...style,
      }}
    >
      {/* 不可见物理 210mm × 297mm 标尺，用于实测当前设备真实 pxPerMm 与页高 */}
      {!thumbnailMode ? (
        <div ref={rulerRef} className="a4-mm-ruler no-print" aria-hidden="true" />
      ) : null}

      {/* 侧栏模板打印态跨页背景贯通层（position: fixed; top: 0; bottom: 0） */}
      {hasSidebarBackdrop ? (
        <div
          className="a4-sidebar-print-backdrop resume-print-ink-safe-sidebar"
          data-sidebar-side={manifest.sidebarSide || 'left'}
          aria-hidden="true"
        />
      ) : null}

      {children}

      {/* 预览态真实物理页缝标尺（第 1 页 297mm 处支持溢出毫米数与一键精密压页胶囊，打印态自动隐藏） */}
      {pageBreaks.map((brk) => {
        const isInteractiveFirstPage = brk.pageNumber === 1 && effectiveOverflowMm > 0.5;
        return (
          <div
            key={brk.pageNumber}
            className="a4-physical-page-divider no-print"
            style={{ top: `${brk.topPx}px` }}
            aria-hidden={isInteractiveFirstPage && onOnePageFit ? undefined : 'true'}
          >
            {isInteractiveFirstPage ? (
              onOnePageFit ? (
                <div className="a4-physical-page-divider-capsule">
                  <span className="tabular-nums">
                    {isEnUi
                      ? `Overflow +${ceiledOverflowMm}mm`
                      : `超出 +${ceiledOverflowMm}mm`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    className="a4-physical-page-divider-action"
                    disabled={isOnePageFitting}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOnePageFit();
                    }}
                  >
                    {isOnePageFitting ? (
                      <RiLoader4Line className="size-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <RiContractUpDownLine className="size-3" aria-hidden="true" />
                    )}
                    <span>
                      {isOnePageFitting
                        ? isEnUi
                          ? 'Fitting…'
                          : '压页中…'
                        : isEnUi
                          ? 'Fit to 1 Page'
                          : '一键精密压至 1 页'}
                    </span>
                  </button>
                </div>
              ) : (
                <span className="a4-physical-page-divider-badge tabular-nums">
                  {isEnUi
                    ? `Overflow +${ceiledOverflowMm}mm · 297mm Page 1`
                    : `超出 +${ceiledOverflowMm}mm · 297mm 实测分页`}
                </span>
              )
            ) : (
              <span className="a4-physical-page-divider-badge tabular-nums">
                {isEnUi
                  ? `Page ${brk.pageNumber} Bottom · 297mm`
                  : `第 ${brk.pageNumber} 页底线 · 297mm 实测分页`}
              </span>
            )}
          </div>
        );
      })}

      {/* 收敛进精准 1 页时的翠绿印前尺标（打印态与 onePageFitter 测量自动隐藏） */}
      {showConvergedRuler ? (
        <div
          className="a4-physical-page-divider a4-physical-page-divider--converged no-print"
          style={{ top: `${convergedTopPx}px` }}
          role="status"
          aria-live="polite"
        >
          <span className="a4-physical-page-divider-badge a4-physical-page-divider-badge--converged">
            <RiCheckLine className="size-3 shrink-0" aria-hidden="true" />
            <span>
              {isEnUi
                ? 'Exact 1 Page · Readability Protected'
                : '精准 1 页 · 可读字号已保护'}
            </span>
          </span>
        </div>
      ) : null}
    </div>
  );
};
