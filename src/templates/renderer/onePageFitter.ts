/**
 * 一键压缩至一页（One-Page Fit）纯二分求解器与 DOM 驱动封装。
 * 严格遵循可读性底线（compactLevel ∈ [0, 100]），绝不把字号压到不可阅读。
 */

import {
  A4_HEIGHT_MM,
  DEFAULT_PX_PER_MM,
  applyDomPaginationPass,
  resetPreviousPaginationOffsets,
  type PhysicalPageMetrics,
} from './paginationEngine';

export interface OnePageFitResult {
  /** 是否在可读底线内成功收拢至一页 */
  fitted: boolean;
  /** 求解得到的最小可行整数压缩级别（0 = 无需压缩，100 = 已达可读底线） */
  compactLevel: number;
  /** 最终剩余溢出像素（成功收敛时为 0） */
  remainingOverflowPx: number;
  /** 是否已触及可读性压缩底线（compactLevel === 100 且仍溢出） */
  reachedReadabilityFloor: boolean;
  /** 本次二分迭代次数（<= 7） */
  iterations: number;
  /** 当高度回调返回非有限值或 DOM 高度不可测时标记为 true，避免误判为 fitted */
  unmeasured?: boolean;
}

export interface ElasticFillSolveResult {
  /** 求解得到的安全满版扩展级别（0 = 无需/禁止扩展，1..100 = 平滑满版级别） */
  expandLevel: number;
  /** 本次二分迭代次数（<= 7） */
  iterations: number;
  /** 对应最优 expandLevel 的物理页高与填充度量 */
  metrics: PhysicalPageMetrics;
  /** 是否触发了极短草稿防过度拉伸上限 */
  clampedSparseDraft: boolean;
  /** 当基线或全部探测均返回无效/非有限高度时标记为 true */
  unmeasured?: boolean;
}

const OVERFLOW_EPSILON_PX = 0.5;
const MAX_BINARY_ITERATIONS = 7;

export const ELASTIC_TARGET_FILL = 0.935;
export const ELASTIC_MAX_SAFE_FILL = 0.962;
export const ELASTIC_SKIP_MIN_FILL = 0.905;
export const ELASTIC_SPARSE_THRESHOLD = 0.38;
export const ELASTIC_SPARSE_MAX_EXPAND = 35;

function clampLevel(level: number | undefined): number {
  if (typeof level !== 'number' || !Number.isFinite(level)) return 0;
  return Math.max(0, Math.min(100, Math.round(level)));
}

function isValidElasticMetrics(metrics: PhysicalPageMetrics | null | undefined): boolean {
  if (!metrics || metrics.measured === false) return false;
  if (!Number.isFinite(metrics.pageHeightPx) || metrics.pageHeightPx <= 10) return false;
  if (!Number.isFinite(metrics.contentHeightPx) || metrics.contentHeightPx <= 10) return false;
  if (!Number.isFinite(metrics.actualPageCount) || metrics.actualPageCount <= 0) return false;
  if (!Number.isFinite(metrics.overflowMm) || metrics.overflowMm < 0) return false;
  return true;
}

/**
 * 弹性黄金一页满版纯二分求解器（与 solveOnePageCompactLevel 对称）：
 * - 基线（level = 0）已超 1 页或填充 >= 90.5% 时直接返回 0（绝不帮倒忙）；
 * - 极短草稿（基线填充 < 38%）上限收敛在 35 级以内，杜绝 3 行字被拉出巨缝；
 * - 正常单页空余（38%..90.5%）在 <= 7 步二分内收敛至 [93.5%, 96.2%]，严守 1 页不溢出。
 */
export function solveElasticExpandLevel(
  measureAtLevel: (level: number) => PhysicalPageMetrics,
  options?: { currentExpandLevel?: number }
): ElasticFillSolveResult {
  const fallbackLevel = clampLevel(options?.currentExpandLevel);
  const base = measureAtLevel(0);
  if (!isValidElasticMetrics(base)) {
    return {
      expandLevel: fallbackLevel,
      iterations: 0,
      metrics: base,
      clampedSparseDraft: false,
      unmeasured: true,
    };
  }

  const baseFill = base.contentHeightPx / base.pageHeightPx;
  if (
    !Number.isFinite(baseFill) ||
    base.actualPageCount > 1 ||
    base.overflowMm > 0.5 ||
    baseFill >= ELASTIC_SKIP_MIN_FILL
  ) {
    return {
      expandLevel: 0,
      iterations: 0,
      metrics: base,
      clampedSparseDraft: false,
    };
  }

  const isSparseDraft = baseFill < ELASTIC_SPARSE_THRESHOLD;
  let lo = 1;
  let hi = isSparseDraft ? ELASTIC_SPARSE_MAX_EXPAND : 100;
  let best = 0;
  let bestMetrics = base;
  let iterations = 0;
  let sawValidProbe = false;
  let sawInvalidProbe = false;

  while (lo <= hi && iterations < MAX_BINARY_ITERATIONS) {
    const mid = Math.floor((lo + hi) / 2);
    const probe = measureAtLevel(mid);
    iterations += 1;

    if (!isValidElasticMetrics(probe)) {
      sawInvalidProbe = true;
      hi = mid - 1;
      continue;
    }

    sawValidProbe = true;
    const fill = probe.contentHeightPx / probe.pageHeightPx;
    const unsafe =
      !Number.isFinite(fill) ||
      probe.actualPageCount > 1 ||
      probe.overflowMm > 0.1 ||
      fill > ELASTIC_MAX_SAFE_FILL;

    if (unsafe) {
      hi = mid - 1;
    } else {
      best = mid;
      bestMetrics = probe;
      if (fill >= ELASTIC_TARGET_FILL) {
        break;
      }
      lo = mid + 1;
    }
  }

  return {
    expandLevel: best,
    iterations,
    metrics: bestMetrics,
    clampedSparseDraft: isSparseDraft,
    ...(sawInvalidProbe && !sawValidProbe ? { unmeasured: true } : {}),
  };
}

/**
 * 纯二分求解器：在 [0, 100] 中寻找使 measureOverflowPx(level) <= 0 的最小整数 compactLevel。
 * - 若 level = 0 已不溢出，立即返回 0（0 次二分迭代）。
 * - 最多执行 7 次二分迭代（2^7 = 128 > 100，保证精确覆盖 [1, 100] 全部整数）。
 * - 若测高回调返回非有限值（NaN / ±Infinity），立即中止并标为 unmeasured: true / fitted: false，保留最近有效 compactLevel。
 * - 若压缩至 100 仍溢出，标记 reachedReadabilityFloor: true 并返回真实剩余溢出量。
 */
export function solveOnePageCompactLevel(
  measureOverflowPx: (level: number) => number,
  options?: { currentCompactLevel?: number }
): OnePageFitResult {
  const fallbackLevel = clampLevel(options?.currentCompactLevel);
  const overflowAtZero = measureOverflowPx(0);
  if (!Number.isFinite(overflowAtZero)) {
    return {
      fitted: false,
      compactLevel: fallbackLevel,
      remainingOverflowPx: 0,
      reachedReadabilityFloor: false,
      iterations: 0,
      unmeasured: true,
    };
  }
  if (overflowAtZero <= OVERFLOW_EPSILON_PX) {
    return {
      fitted: true,
      compactLevel: 0,
      remainingOverflowPx: 0,
      reachedReadabilityFloor: false,
      iterations: 0,
    };
  }

  let low = 1;
  let high = 100;
  let bestLevel = -1;
  let lastOverflowAtMax = overflowAtZero;
  let iterations = 0;

  while (low <= high && iterations < MAX_BINARY_ITERATIONS) {
    const mid = Math.floor((low + high) / 2);
    const overflow = measureOverflowPx(mid);
    iterations += 1;

    if (!Number.isFinite(overflow)) {
      return {
        fitted: false,
        compactLevel: fallbackLevel,
        remainingOverflowPx: Math.max(0, Math.round(overflowAtZero * 10) / 10),
        reachedReadabilityFloor: false,
        iterations,
        unmeasured: true,
      };
    }

    if (overflow <= OVERFLOW_EPSILON_PX) {
      bestLevel = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
      if (mid === 100) {
        lastOverflowAtMax = overflow;
      }
    }
  }

  if (bestLevel === -1) {
    return {
      fitted: false,
      compactLevel: 100,
      remainingOverflowPx: Math.max(0, Math.round(lastOverflowAtMax * 10) / 10),
      reachedReadabilityFloor: true,
      iterations,
    };
  }

  return {
    fitted: true,
    compactLevel: bestLevel,
    remainingOverflowPx: 0,
    reachedReadabilityFloor: false,
    iterations,
  };
}

/**
 * DOM 驱动一键压缩辅助：
 * 通过 applyLevel 实时更新画布排版参数并触发同步回流，测量单页实际溢出像素后二分落定最优 compactLevel。
 * 测量前先清理上一次分页偏移并临时隐藏页缝虚线与标尺，按缩放比归一化高度，finally 保证恢复原样式。
 * 若 DOM 处于隐藏/未挂载状态导致高度 <= 0 或返回非有限值，明确返回 fitted: false / unmeasured: true 并保留既有 compactLevel。
 */
export function fitSheetToOnePageDom(
  sheetEl: HTMLElement,
  pageHeightPx: number,
  applyLevel: (level: number) => void,
  options?: { scale?: number; currentCompactLevel?: number }
): OnePageFitResult {
  const safePageHeight = Number.isFinite(pageHeightPx) && pageHeightPx > 0 ? pageHeightPx : 1122.5;
  const safeScale =
    options?.scale && Number.isFinite(options.scale) && options.scale > 0 ? options.scale : 1;
  const currentCompactLevel = clampLevel(options?.currentCompactLevel);

  const prevMinHeight = sheetEl.style.minHeight;
  const overlayRecords = Array.from(
    sheetEl.querySelectorAll<HTMLElement>('.a4-physical-page-divider, .a4-mm-ruler')
  ).map((el) => ({ el, display: el.style.display }));

  try {
    resetPreviousPaginationOffsets(sheetEl);
    for (const record of overlayRecords) {
      record.el.style.display = 'none';
    }
    sheetEl.style.minHeight = '0px';

    const probeOverflow = (level: number): number => {
      resetPreviousPaginationOffsets(sheetEl);
      applyLevel(level);
      // 强制同步布局以确保读取到新压缩参数下的真实内容高度
      void sheetEl.offsetHeight;
      const rect = sheetEl.getBoundingClientRect();
      const rawRectHeight = rect?.height;
      const rawRectWidth = rect?.width;
      const rawScrollHeight = sheetEl.scrollHeight;
      if (
        !Number.isFinite(rawRectHeight) ||
        !Number.isFinite(rawScrollHeight) ||
        (rawRectWidth !== undefined && !Number.isFinite(rawRectWidth))
      ) {
        return Number.NaN;
      }
      const visualHeight = rawRectHeight / safeScale;
      const measured = Math.max(rawScrollHeight, visualHeight);
      if (!Number.isFinite(measured) || measured <= 0) {
        return Number.NaN;
      }

      // 避免临时隐藏 .a4-mm-ruler 时命中默认常量页高下的标尺尺寸短路，真实运行单趟分页引擎校验 6mm 页底禁区
      const paginationPageHeight =
        safePageHeight === A4_HEIGHT_MM * DEFAULT_PX_PER_MM
          ? safePageHeight + 1e-6
          : safePageHeight;
      const passResult = applyDomPaginationPass(sheetEl, paginationPageHeight, safeScale);

      try {
        if (passResult.measured === false) {
          return Math.max(0, measured - safePageHeight);
        }

        const postRect = sheetEl.getBoundingClientRect();
        const postRectHeight = Number.isFinite(postRect?.height) ? postRect.height / safeScale : 0;
        const postScrollHeight = Number.isFinite(sheetEl.scrollHeight) ? sheetEl.scrollHeight : 0;
        const postMeasured = Math.max(postScrollHeight, postRectHeight);
        const postRawOverflowPx = Math.max(0, postMeasured - safePageHeight);
        const passOverflowPx = Math.max(0, passResult.contentHeightPx - safePageHeight);

        const shiftedNodes = Array.from(
          sheetEl.querySelectorAll<HTMLElement>('[data-pagination-shifted="true"]')
        );
        const maxPushPx = shiftedNodes.reduce((acc, node) => {
          const push = parseFloat(node.getAttribute('data-page-push-px') || '0');
          return Number.isFinite(push) && push > acc ? push : acc;
        }, 0);

        const fitsOnePage =
          passResult.actualPageCount === 1 &&
          passResult.overflowMm <= 0 &&
          passOverflowPx <= OVERFLOW_EPSILON_PX &&
          postRawOverflowPx <= OVERFLOW_EPSILON_PX &&
          shiftedNodes.length === 0;

        if (fitsOnePage) {
          return 0;
        }

        const effectiveOverflow = Math.max(
          passOverflowPx,
          postRawOverflowPx,
          shiftedNodes.length > 0 ? Math.max(maxPushPx, 1) : 0,
          passResult.actualPageCount > 1 ? 1 : 0
        );
        return effectiveOverflow > OVERFLOW_EPSILON_PX
          ? effectiveOverflow
          : OVERFLOW_EPSILON_PX + 0.5;
      } finally {
        resetPreviousPaginationOffsets(sheetEl);
      }
    };

    const result = solveOnePageCompactLevel(probeOverflow, { currentCompactLevel });
    applyLevel(result.compactLevel);
    return result;
  } finally {
    resetPreviousPaginationOffsets(sheetEl);
    sheetEl.style.minHeight = prevMinHeight;
    for (const record of overlayRecords) {
      record.el.style.display = record.display;
    }
  }
}
