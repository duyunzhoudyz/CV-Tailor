import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RiCheckLine, RiContractUpDownLine, RiLoader4Line } from '@remixicon/react';
import { useOptionalI18n } from '@/core/i18n';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  DEFAULT_PX_PER_MM,
  applyDomPaginationPass,
  type PhysicalPageMetrics,
} from './paginationEngine';
import {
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
  sheetRef?: React.RefObject<HTMLDivElement | null>;
  className?: string;
  style?: React.CSSProperties;
  onPhysicalMetricsChange?: (metrics: PhysicalPageMetrics) => void;
  children: React.ReactNode;
}

const DEBOUNCE_MS = 120;
const OPTICAL_SETTLE_CLEAR_MS = 240;
const AUTO_CONVERGE_DISPLAY_MS = 3600;

const SIDEBAR_BACKDROP_VARIANTS = new Set(['sidebar-ink', 'biz-card']);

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
  transitionKey,
  overflowMm,
  onOnePageFit,
  isOnePageFitting = false,
  justConvergedOnePage = false,
  thumbnailMode = false,
  sheetRef,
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
  const onMetricsRef = useRef(onPhysicalMetricsChange);
  onMetricsRef.current = onPhysicalMetricsChange;
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const isMountedRef = useRef(true);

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
    `${manifest.id}|${accentColor ?? ''}|${Math.round(layout.compactLevel ?? 0)}|${layout.density}|${layout.fontScale}|${layout.headingFont ?? ''}|${layout.bodyFont ?? ''}`;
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

  const runMeasurementPass = useCallback(() => {
    if (thumbnailMode) return;
    const sheetEl = internalRef.current;
    if (!sheetEl) return;

    const rulerRect = rulerRef.current?.getBoundingClientRect();
    const sheetRect = sheetEl.getBoundingClientRect();

    let scale = 1;
    let pageHeightPx = A4_HEIGHT_MM * DEFAULT_PX_PER_MM;

    if (rulerRect && rulerRect.height > 10 && rulerRect.width > 10) {
      // 若画布处于外层 transform: scale(...) 中，rulerRect 会同步缩放，通过与物理 96DPI 标尺或 offsetHeight 比值还原真实未缩放页高
      const offsetH = rulerRef.current?.offsetHeight || 0;
      const offsetW = rulerRef.current?.offsetWidth || 0;
      if (offsetH > 10 && offsetW > 10) {
        scale = rulerRect.width / offsetW || 1;
        pageHeightPx = offsetH;
      } else {
        scale = sheetRect.width > 0 ? rulerRect.width / (A4_WIDTH_MM * DEFAULT_PX_PER_MM) : 1;
        pageHeightPx = rulerRect.height / (scale > 0 ? scale : 1);
      }
    }

    const nextMetrics = applyDomPaginationPass(sheetEl, pageHeightPx, scale);
    if (!areMetricsEqual(lastMetricsRef.current, nextMetrics)) {
      lastMetricsRef.current = nextMetrics;
      setMetrics(nextMetrics);
      onMetricsRef.current?.(nextMetrics);
    }
  }, [thumbnailMode]);

  const scheduleMeasurementPass = useCallback(() => {
    if (thumbnailMode || !isMountedRef.current) return;
    if (debounceTimerRef.current !== undefined) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        runMeasurementPass();
      }
    }, DEBOUNCE_MS);
  }, [runMeasurementPass, thumbnailMode]);

  // 仅在挂载时建立一次 ResizeObserver 与字体就绪监听，避免父级弹窗/滑块重渲染反复拆建 Observer
  useEffect(() => {
    if (thumbnailMode) return;
    isMountedRef.current = true;
    const sheetEl = internalRef.current;
    if (!sheetEl) return;

    scheduleMeasurementPass();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        scheduleMeasurementPass();
      });
      observer.observe(sheetEl);
    }

    if (typeof document !== 'undefined' && 'fonts' in document && document.fonts?.ready) {
      document.fonts.ready
        .then(() => {
          scheduleMeasurementPass();
        })
        .catch(() => {
          // 忽略字体状态异常，继续使用系统字体栈测量结果
        });
    }

    return () => {
      isMountedRef.current = false;
      if (debounceTimerRef.current !== undefined) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = undefined;
      }
      observer?.disconnect();
    };
  }, [scheduleMeasurementPass, thumbnailMode]);

  // 仅当内容指纹或排版参数实际变化时触发防抖重测
  useEffect(() => {
    if (thumbnailMode) return;
    scheduleMeasurementPass();
  }, [
    contentKey,
    layout.density,
    layout.fontScale,
    layout.headingFont,
    layout.bodyFont,
    layout.compactLevel,
    manifest.id,
    scheduleMeasurementPass,
    thumbnailMode,
  ]);

  const cssVars = useMemo(
    () => buildTemplateCssVars(manifest, layout, accentColor),
    [manifest, layout, accentColor]
  );

  const hasSidebarBackdrop = SIDEBAR_BACKDROP_VARIANTS.has(manifest.layoutVariant);
  const isFullHeightSidebarShell = manifest.shell === 'sidebar';

  const screenSidebarGradientStyle = useMemo<React.CSSProperties>(() => {
    if (!isFullHeightSidebarShell || !manifest.sidebarWidthMm) return {};
    const side = manifest.sidebarSide || 'left';
    const w = `${manifest.sidebarWidthMm}mm`;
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
      data-layout-shell={manifest.shell}
      data-layout-variant={manifest.layoutVariant}
      data-compact-level={Math.round(layout.compactLevel ?? 0)}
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
