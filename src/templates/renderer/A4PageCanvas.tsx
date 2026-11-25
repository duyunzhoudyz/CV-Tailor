import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  A4_HEIGHT_MM,
  A4_WIDTH_MM,
  DEFAULT_PX_PER_MM,
  applyDomPaginationPass,
  type PhysicalPageMetrics,
} from './paginationEngine';
import {
  buildTemplateCssVars,
  getEffectiveDensityMetrics,
  type TemplateLayoutCssInput,
  type TemplateRenderManifest,
} from './templateManifest';

export interface A4PageCanvasProps {
  manifest: TemplateRenderManifest;
  docId: string;
  layout: TemplateLayoutCssInput;
  accentColor?: string | null;
  contentKey?: string;
  sheetRef?: React.RefObject<HTMLDivElement | null>;
  className?: string;
  style?: React.CSSProperties;
  onPhysicalMetricsChange?: (metrics: PhysicalPageMetrics) => void;
  children: React.ReactNode;
}

const DEBOUNCE_MS = 120;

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
 * - 预览态按实测 pageHeightPx 整数倍绘制物理分页虚线，打印态自动隐藏；
 * - 为侧栏模板提供屏幕态连续背景与打印态 position: fixed 跨页贯通背景层。
 */
export const A4PageCanvas: React.FC<A4PageCanvasProps> = ({
  manifest,
  docId,
  layout,
  accentColor,
  contentKey,
  sheetRef,
  className = '',
  style,
  onPhysicalMetricsChange,
  children,
}) => {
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
  }, []);

  const scheduleMeasurementPass = useCallback(() => {
    if (!isMountedRef.current) return;
    if (debounceTimerRef.current !== undefined) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        runMeasurementPass();
      }
    }, DEBOUNCE_MS);
  }, [runMeasurementPass]);

  // 仅在挂载时建立一次 ResizeObserver 与字体就绪监听，避免父级弹窗/滑块重渲染反复拆建 Observer
  useEffect(() => {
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
  }, [scheduleMeasurementPass]);

  // 仅当内容指纹或排版参数实际变化时触发防抖重测
  useEffect(() => {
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
  ]);

  const density = getEffectiveDensityMetrics(layout.density, layout.compactLevel ?? 0);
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
    if (side === 'right') {
      return {
        backgroundImage: `linear-gradient(to left, var(--rs-sidebar-bg) 0, var(--rs-sidebar-bg) ${w}, #ffffff ${w}, #ffffff 100%)`,
      };
    }
    return {
      backgroundImage: `linear-gradient(to right, var(--rs-sidebar-bg) 0, var(--rs-sidebar-bg) ${w}, #ffffff ${w}, #ffffff 100%)`,
    };
  }, [isFullHeightSidebarShell, manifest.sidebarSide, manifest.sidebarWidthMm]);

  const pageBreaks = useMemo(() => {
    if (metrics.actualPageCount <= 1 || metrics.pageHeightPx <= 0) return [];
    return Array.from({ length: metrics.actualPageCount - 1 }, (_, index) => ({
      pageNumber: index + 1,
      topPx: Math.round((index + 1) * metrics.pageHeightPx),
    }));
  }, [metrics.actualPageCount, metrics.pageHeightPx]);

  const fontClass = manifest.fontFamily === 'serif' ? 'font-resume-serif' : 'font-resume-sans';

  return (
    <div
      ref={setMergedRef}
      id="resume-a4-sheet"
      data-resume-sheet="true"
      data-template-id={manifest.id}
      data-doc-id={docId}
      data-layout-shell={manifest.shell}
      data-layout-variant={manifest.layoutVariant}
      data-compact-level={Math.round(layout.compactLevel ?? 0)}
      className={`resume-a4-sheet relative bg-white text-slate-900 shadow-[0_14px_38px_-14px_rgba(15,23,42,0.2),0_2px_6px_-2px_rgba(15,23,42,0.08)] ring-1 ring-slate-900/6 print:shadow-none print:ring-0 ${fontClass} ${className}`.trim()}
      style={{
        ...(cssVars as React.CSSProperties),
        width: '210mm',
        minHeight: '297mm',
        lineHeight: density.lineHeight,
        fontFamily: 'var(--rs-font-body)',
        ...screenSidebarGradientStyle,
        ...style,
      }}
    >
      {/* 不可见物理 210mm × 297mm 标尺，用于实测当前设备真实 pxPerMm 与页高 */}
      <div ref={rulerRef} className="a4-mm-ruler no-print" aria-hidden="true" />

      {/* 侧栏模板打印态跨页背景贯通层（position: fixed; top: 0; bottom: 0） */}
      {hasSidebarBackdrop ? (
        <div
          className="a4-sidebar-print-backdrop"
          data-sidebar-side={manifest.sidebarSide || 'left'}
          aria-hidden="true"
        />
      ) : null}

      {children}

      {/* 预览态真实物理页缝标尺（按实测 pageHeightPx 整数倍叠加，打印态自动隐藏） */}
      {pageBreaks.map((brk) => (
        <div
          key={brk.pageNumber}
          className="a4-physical-page-divider no-print"
          style={{ top: `${brk.topPx}px` }}
          aria-hidden="true"
        >
          <span className="a4-physical-page-divider-badge">
            第 {brk.pageNumber} 页底线 · 297mm 实测分页
          </span>
        </div>
      ))}
    </div>
  );
};
