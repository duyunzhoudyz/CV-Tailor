/**
 * 一键压缩至一页（One-Page Fit）纯二分求解器与 DOM 驱动封装。
 * 严格遵循可读性底线（compactLevel ∈ [0, 100]），绝不把字号压到不可阅读。
 */

import {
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
}

const OVERFLOW_EPSILON_PX = 0.5;
const MAX_BINARY_ITERATIONS = 7;

export const ELASTIC_TARGET_FILL = 0.935;
export const ELASTIC_MAX_SAFE_FILL = 0.962;
export const ELASTIC_SKIP_MIN_FILL = 0.905;
export const ELASTIC_SPARSE_THRESHOLD = 0.38;
export const ELASTIC_SPARSE_MAX_EXPAND = 35;

/**
 * 弹性黄金一页满版纯二分求解器（与 solveOnePageCompactLevel 对称）：
 * - 基线（level = 0）已超 1 页或填充 >= 90.5% 时直接返回 0（绝不帮倒忙）；
 * - 极短草稿（基线填充 < 38%）上限收敛在 35 级以内，杜绝 3 行字被拉出巨缝；
 * - 正常单页空余（38%..90.5%）在 <= 7 步二分内收敛至 [93.5%, 96.2%]，严守 1 页不溢出。
 */
export function solveElasticExpandLevel(
  measureAtLevel: (level: number) => PhysicalPageMetrics
): ElasticFillSolveResult {
  const base = measureAtLevel(0);
  if (
    base.measured === false ||
    !Number.isFinite(base.pageHeightPx) ||
    base.pageHeightPx <= 10 ||
    !Number.isFinite(base.contentHeightPx) ||
    base.contentHeightPx <= 10
  ) {
    return {
      expandLevel: 0,
      iterations: 0,
      metrics: base,
      clampedSparseDraft: false,
    };
  }

  const baseFill = base.contentHeightPx / base.pageHeightPx;
  if (base.actualPageCount > 1 || base.overflowMm > 0.5 || baseFill >= ELASTIC_SKIP_MIN_FILL) {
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

  while (lo <= hi && iterations < MAX_BINARY_ITERATIONS) {
    const mid = Math.floor((lo + hi) / 2);
    const probe = measureAtLevel(mid);
    iterations += 1;

    if (
      probe.measured === false ||
      !Number.isFinite(probe.pageHeightPx) ||
      probe.pageHeightPx <= 10
    ) {
      hi = mid - 1;
      continue;
    }

    const fill = probe.contentHeightPx / probe.pageHeightPx;
    const unsafe =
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
  };
}

/**
 * 纯二分求解器：在 [0, 100] 中寻找使 measureOverflowPx(level) <= 0 的最小整数 compactLevel。
 * - 若 level = 0 已不溢出，立即返回 0（0 次二分迭代）。
 * - 最多执行 7 次二分迭代（2^7 = 128 > 100，保证精确覆盖 [1, 100] 全部整数）。
 * - 若压缩至 100 仍溢出，标记 reachedReadabilityFloor: true 并返回真实剩余溢出量。
 */
export function solveOnePageCompactLevel(
  measureOverflowPx: (level: number) => number
): OnePageFitResult {
  const overflowAtZero = measureOverflowPx(0);
  if (!Number.isFinite(overflowAtZero) || overflowAtZero <= OVERFLOW_EPSILON_PX) {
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

    if (!Number.isFinite(overflow) || overflow <= OVERFLOW_EPSILON_PX) {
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
 */
export function fitSheetToOnePageDom(
  sheetEl: HTMLElement,
  pageHeightPx: number,
  applyLevel: (level: number) => void,
  options?: { scale?: number }
): OnePageFitResult {
  const safePageHeight = Number.isFinite(pageHeightPx) && pageHeightPx > 0 ? pageHeightPx : 1122.5;
  const safeScale =
    options?.scale && Number.isFinite(options.scale) && options.scale > 0 ? options.scale : 1;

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

    const measureAtLevel = (level: number): number => {
      applyLevel(level);
      // 强制同步布局以确保读取到新压缩参数下的真实内容高度
      void sheetEl.offsetHeight;
      const visualHeight = sheetEl.getBoundingClientRect().height / safeScale;
      const measured = Math.max(sheetEl.scrollHeight, visualHeight);
      return Math.max(0, measured - safePageHeight);
    };

    const result = solveOnePageCompactLevel(measureAtLevel);
    applyLevel(result.compactLevel);
    return result;
  } finally {
    sheetEl.style.minHeight = prevMinHeight;
    for (const record of overlayRecords) {
      record.el.style.display = record.display;
    }
  }
}
