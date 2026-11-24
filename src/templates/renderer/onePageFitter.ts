/**
 * 一键压缩至一页（One-Page Fit）纯二分求解器与 DOM 驱动封装。
 * 严格遵循可读性底线（compactLevel ∈ [0, 100]），绝不把字号压到不可阅读。
 */

import { resetPreviousPaginationOffsets } from './paginationEngine';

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

const OVERFLOW_EPSILON_PX = 0.5;
const MAX_BINARY_ITERATIONS = 7;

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
