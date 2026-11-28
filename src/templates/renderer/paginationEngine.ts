/**
 * Layer 2: 真实物理页高测量、可打印文本清洗与单趟 O(N) 防断页推挤引擎。
 * 绝不使用 cloneNode(true) 复制多页 DOM，保证单源渲染与打印高度一致。
 */

export const A4_WIDTH_MM = 210;
export const A4_HEIGHT_MM = 297;
export const DEFAULT_PX_PER_MM = 96 / 25.4;

export interface PageBlockRect {
  id: string;
  top: number;
  bottom: number;
  /** 标题类块：若与紧随其后的首行联合跨页，整体推至下一页顶部，杜绝孤悬页底 */
  keepWithNext?: boolean;
  /** 紧随其后内容首行的底边坐标（未叠加累计 shift） */
  nextFirstLineBottom?: number;
  /** 超长条目（如 4+ bullet）允许自然拆段跨页，不强推整页留白 */
  allowSplit?: boolean;
}

export interface PhysicalPageMetrics {
  measured?: boolean;
  pageHeightPx: number;
  contentHeightPx: number;
  actualPageCount: number;
  actualFillPercent: number;
  overflowMm: number;
  pxPerMm: number;
}

/**
 * 清洗打印/复制隐患字符：将不换行空格 (\u00A0) 规整为普通空格，
 * 剔除软连字符 (\u00AD) 与零宽字符 (\u200B-\u200D, \uFEFF)，避免 PDF 断词异常与复制乱码。
 */
export function sanitizePrintableText(text: string): string {
  if (!text) return '';
  return text.replace(/\u00A0/g, ' ').replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '');
}

/**
 * 纯算法单趟 O(N) 防断页推挤偏移计算（脱离 DOM，支持毫秒级单元测试）。
 * 返回需要写入额外 marginTop 的 blockId -> deltaPx 映射。
 */
export function computePageBreakPushOffsets(
  blocks: PageBlockRect[],
  pageHeightPx: number,
  marginBottomPx = 0,
  marginTopPx = 0
): Map<string, number> {
  const offsets = new Map<string, number>();
  if (!Number.isFinite(pageHeightPx) || pageHeightPx <= 0 || blocks.length === 0) {
    return offsets;
  }

  const safeMarginBottom = Math.max(0, Number.isFinite(marginBottomPx) ? marginBottomPx : 0);
  const safeMarginTop = Math.max(0, Number.isFinite(marginTopPx) ? marginTopPx : 0);
  const rawUsableHeight = pageHeightPx - safeMarginTop - safeMarginBottom;
  const usablePageHeight = rawUsableHeight > 0 ? rawUsableHeight : pageHeightPx;

  let cumulativeShift = 0;

  for (const block of blocks) {
    let adjTop = block.top + cumulativeShift;
    let adjBottom = block.bottom + cumulativeShift;
    const blockHeight = Math.max(0, block.bottom - block.top);

    let pageIndex = Math.max(0, Math.floor(adjTop / pageHeightPx));
    const currentPageContentTop = pageIndex * pageHeightPx + safeMarginTop;
    let blockDelta = 0;

    if (block.keepWithNext) {
      const hasNextLine = typeof block.nextFirstLineBottom === 'number' && Number.isFinite(block.nextFirstLineBottom);
      let groupBottom = hasNextLine
        ? Math.max(adjBottom, (block.nextFirstLineBottom as number) + cumulativeShift)
        : adjBottom;
      const groupHeight = Math.max(0, groupBottom - adjTop);

      // 当第 2+ 页不可拆标题组顶部落入新页上边距禁区且高度未超整页有效内容高度时，先推入当前页有效内容顶界
      let topDelta = 0;
      if (
        pageIndex >= 1 &&
        rawUsableHeight > 0 &&
        safeMarginTop > 0 &&
        adjTop < currentPageContentTop - 0.5 &&
        groupHeight <= usablePageHeight
      ) {
        topDelta = Math.ceil(currentPageContentTop - adjTop);
        if (topDelta > 0) {
          blockDelta += topDelta;
          cumulativeShift += topDelta;
          adjTop += topDelta;
          adjBottom += topDelta;
          groupBottom += topDelta;
          pageIndex = Math.max(0, Math.floor(adjTop / pageHeightPx));
        }
      }

      const pageContentBottom = (pageIndex + 1) * pageHeightPx - safeMarginBottom;
      const nextPageContentTop = (pageIndex + 1) * pageHeightPx + safeMarginTop;

      if (
        groupBottom > pageContentBottom + 0.5 &&
        groupHeight <= usablePageHeight &&
        adjTop < nextPageContentTop &&
        (topDelta === 0 || groupBottom - pageContentBottom > 1)
      ) {
        const footerDelta = Math.ceil(nextPageContentTop - adjTop);
        if (footerDelta > 0) {
          blockDelta += footerDelta;
          cumulativeShift += footerDelta;
        }
      }

      if (blockDelta > 0) {
        offsets.set(block.id, blockDelta);
      }
      continue;
    }

    if (block.allowSplit) {
      continue;
    }

    // 当第 2+ 页不可拆短块顶部落入新页上边距禁区且高度未超整页有效内容高度时，先补齐当前页上边距偏移量
    let topDelta = 0;
    if (
      pageIndex >= 1 &&
      rawUsableHeight > 0 &&
      safeMarginTop > 0 &&
      adjTop < currentPageContentTop - 0.5 &&
      blockHeight <= usablePageHeight
    ) {
      topDelta = Math.ceil(currentPageContentTop - adjTop);
      if (topDelta > 0) {
        blockDelta += topDelta;
        cumulativeShift += topDelta;
        adjTop += topDelta;
        adjBottom += topDelta;
        pageIndex = Math.max(0, Math.floor(adjTop / pageHeightPx));
      }
    }

    const pageContentBottom = (pageIndex + 1) * pageHeightPx - safeMarginBottom;
    const nextPageContentTop = (pageIndex + 1) * pageHeightPx + safeMarginTop;

    if (
      adjBottom > pageContentBottom + 0.5 &&
      blockHeight <= usablePageHeight &&
      adjTop < nextPageContentTop &&
      (topDelta === 0 || adjBottom - pageContentBottom > 1)
    ) {
      const footerDelta = Math.ceil(nextPageContentTop - adjTop);
      if (footerDelta > 0) {
        blockDelta += footerDelta;
        cumulativeShift += footerDelta;
      }
    }

    if (blockDelta > 0) {
      offsets.set(block.id, blockDelta);
    }
  }

  return offsets;
}

export function resetPreviousPaginationOffsets(sheetEl: HTMLElement): void {
  const shiftedNodes = sheetEl.querySelectorAll<HTMLElement>(
    '[data-pagination-shifted="true"], [data-page-push-px]'
  );
  shiftedNodes.forEach((node) => {
    const originalMarginTop = node.getAttribute('data-pagination-orig-mt');
    node.style.marginTop = originalMarginTop ?? '';
    node.removeAttribute('data-pagination-shifted');
    node.removeAttribute('data-pagination-delta');
    node.removeAttribute('data-page-push-px');
    node.removeAttribute('data-pagination-orig-mt');
  });
}

interface HorizontalRange {
  left: number;
  right: number;
}

interface MeasuredBlockGroup {
  id: string;
  block: PageBlockRect;
  elements: HTMLElement[];
  parent: HTMLElement | null;
  rowAnchorTop: number;
  horizRanges: HorizontalRange[];
  canMergeSideBySide: boolean;
}

const SIDE_BY_SIDE_ROW_TOP_TOLERANCE_PX = 2;

function getFiniteHorizontalRange(rect: DOMRect, scale: number): HorizontalRange | null {
  const left = rect.left / scale;
  const right = rect.right / scale;
  if (!Number.isFinite(left) || !Number.isFinite(right) || right - left <= 0.5) {
    return null;
  }
  return { left, right };
}

function areHorizontalRangesDisjoint(
  existingRanges: HorizontalRange[],
  candidate: HorizontalRange | null
): boolean {
  if (!candidate || existingRanges.length === 0) return false;
  return existingRanges.every(
    (range) => candidate.right <= range.left + 1 || range.right <= candidate.left + 1
  );
}

function collectBoundFirstRowItems(
  sectionRow: HTMLElement,
  flowRoot: HTMLElement,
  sheetTop: number,
  scale: number
): { items: HTMLElement[]; nextFirstLineBottom?: number } {
  const firstChildItem = sectionRow.querySelector<HTMLElement>('[data-resume-item]');
  if (!firstChildItem || !flowRoot.contains(firstChildItem)) {
    return { items: [] };
  }

  const items: HTMLElement[] = [firstChildItem];
  const firstRect = firstChildItem.getBoundingClientRect();
  const firstHeight = firstRect.height / scale;
  let nextFirstLineBottom: number | undefined;
  let firstTop = (firstRect.top - sheetTop) / scale;
  const firstRange = getFiniteHorizontalRange(firstRect, scale);
  const ranges: HorizontalRange[] = firstRange ? [firstRange] : [];

  if (firstHeight > 0.5) {
    const firstAllowSplit = firstChildItem.getAttribute('data-resume-item') === 'split';
    nextFirstLineBottom = firstAllowSplit
      ? firstTop + Math.min(firstHeight, 24)
      : firstTop + firstHeight;
  }

  const parent = firstChildItem.parentElement;
  if (parent && firstHeight > 0.5 && ranges.length > 0) {
    let sibling = firstChildItem.nextElementSibling as HTMLElement | null;
    while (sibling) {
      if (sibling.hasAttribute('data-resume-item') && flowRoot.contains(sibling)) {
        const sibRect = sibling.getBoundingClientRect();
        const sibHeight = sibRect.height / scale;
        if (sibHeight > 0.5) {
          const sibTop = (sibRect.top - sheetTop) / scale;
          const sibRange = getFiniteHorizontalRange(sibRect, scale);
          if (
            Math.abs(sibTop - firstTop) <= SIDE_BY_SIDE_ROW_TOP_TOLERANCE_PX &&
            areHorizontalRangesDisjoint(ranges, sibRange)
          ) {
            items.push(sibling);
            if (sibRange) ranges.push(sibRange);
            firstTop = Math.min(firstTop, sibTop);
            const sibAllowSplit = sibling.getAttribute('data-resume-item') === 'split';
            const sibBottom = sibAllowSplit
              ? sibTop + Math.min(sibHeight, 24)
              : sibTop + sibHeight;
            nextFirstLineBottom =
              nextFirstLineBottom === undefined
                ? sibBottom
                : Math.max(nextFirstLineBottom, sibBottom);
          } else {
            break;
          }
        }
      }
      sibling = sibling.nextElementSibling as HTMLElement | null;
    }
  }

  return { items, nextFirstLineBottom };
}

function measureFlowColumnAndApply(
  flowRoot: HTMLElement,
  sheetTop: number,
  scale: number,
  pageHeightPx: number,
  marginBottomPx: number,
  marginTopPx: number
): number {
  const rawTargets = Array.from(
    flowRoot.querySelectorAll<HTMLElement>(
      '[data-resume-section-row="true"], [data-resume-section-title="true"], [data-resume-item]'
    )
  );
  if (rawTargets.length === 0) return 0;

  // 收集多条目网格行（未整行避断页）的首排子条目，与所属 <section> 同组绑定，杜绝左列标题与右列首排错行
  const boundFirstChildItems = new Set<HTMLElement>();
  const sectionRowNextBottomByEl = new Map<HTMLElement, number | undefined>();
  for (const el of rawTargets) {
    if (el.getAttribute('data-resume-section-row') !== 'true') continue;
    const rowItemMode = el.getAttribute('data-resume-item');
    if (rowItemMode === 'avoid' || rowItemMode === 'true') continue;
    const bound = collectBoundFirstRowItems(el, flowRoot, sheetTop, scale);
    for (const item of bound.items) {
      boundFirstChildItems.add(item);
    }
    sectionRowNextBottomByEl.set(el, bound.nextFirstLineBottom);
  }

  // 网格行容器（如 swiss-grid / editorial-monograph / atelier-swiss）的分页偏移只作用于整行容器或后续独立条目，绝不单独推网格左子列或首条
  const targets = rawTargets.filter((el) => {
    if (boundFirstChildItems.has(el)) return false;
    const parentRow = el.parentElement?.closest<HTMLElement>('[data-resume-section-row="true"]');
    if (!parentRow || !flowRoot.contains(parentRow)) return true;
    // 禁止对网格行内的标题子列单独施加分页偏移
    if (el.getAttribute('data-resume-section-title') === 'true') return false;
    // 若整行已被标记为整体避断页，则忽略行内子条目，由整行统一推挤
    const parentItemMode = parentRow.getAttribute('data-resume-item');
    if (parentItemMode === 'avoid' || parentItemMode === 'true') return false;
    return true;
  });

  const groups: MeasuredBlockGroup[] = [];
  let maxBottom = 0;

  for (let idx = 0; idx < targets.length; idx += 1) {
    const el = targets[idx];
    const rect = el.getBoundingClientRect();
    const height = rect.height / scale;
    if (height <= 0.5) continue;

    const top = (rect.top - sheetTop) / scale;
    const bottom = (rect.bottom - sheetTop) / scale;
    if (bottom > maxBottom) maxBottom = bottom;

    const id = `blk-${idx}`;
    const isSectionRow = el.getAttribute('data-resume-section-row') === 'true';
    const itemAttr = el.getAttribute('data-resume-item');
    const isTitle = el.getAttribute('data-resume-section-title') === 'true';
    const allowSplit = itemAttr === 'split';

    // 多条目网格行（未整行避断页）：按行首与首个内容块联动判定，跨页时整体推挤 <section> 杜绝左右列错行
    if (isSectionRow && itemAttr !== 'avoid' && itemAttr !== 'true') {
      const nextFirstLineBottom = sectionRowNextBottomByEl.get(el);
      groups.push({
        id,
        block: {
          id,
          top,
          bottom: Math.min(bottom, top + 24),
          keepWithNext: true,
          nextFirstLineBottom,
          allowSplit: false,
        },
        elements: [el],
        parent: el.parentElement,
        rowAnchorTop: top,
        horizRanges: [],
        canMergeSideBySide: false,
      });
      continue;
    }

    if (isTitle) {
      let nextFirstLineBottom: number | undefined;
      const nextEl = targets[idx + 1] || (el.nextElementSibling as HTMLElement | null);
      if (nextEl) {
        const nextRect = nextEl.getBoundingClientRect();
        const nextHeight = nextRect.height / scale;
        if (nextHeight > 0.5) {
          const nextTop = (nextRect.top - sheetTop) / scale;
          // 取下一块首行（约 24px）与整体高度较小者，避免标题被大块误推
          nextFirstLineBottom = nextTop + Math.min(nextHeight, 24);
        }
      }

      groups.push({
        id,
        block: {
          id,
          top,
          bottom,
          keepWithNext: true,
          nextFirstLineBottom,
          allowSplit,
        },
        elements: [el],
        parent: el.parentElement,
        rowAnchorTop: top,
        horizRanges: [],
        canMergeSideBySide: false,
      });
      continue;
    }

    // 识别共享同一父容器、初始 top 齐平（<= 2px）且水平区域不重叠的并列 [data-resume-item]（如 grid-cols-2 技能卡），
    // 合并为单个行级 PageBlockRect 统一求解并同步施加 rowDelta，避免左卡下推而右卡滞留页缝或上边距禁区。
    const horizRange = getFiniteHorizontalRange(rect, scale);
    const prevGroup = groups[groups.length - 1];
    const isSideBySideSibling =
      prevGroup !== undefined &&
      prevGroup.canMergeSideBySide &&
      el.parentElement !== null &&
      prevGroup.parent === el.parentElement &&
      Math.abs(top - prevGroup.rowAnchorTop) <= SIDE_BY_SIDE_ROW_TOP_TOLERANCE_PX &&
      areHorizontalRangesDisjoint(prevGroup.horizRanges, horizRange);

    if (isSideBySideSibling && horizRange) {
      prevGroup.elements.push(el);
      prevGroup.horizRanges.push(horizRange);
      prevGroup.block.top = Math.min(prevGroup.block.top, top);
      prevGroup.block.bottom = Math.max(prevGroup.block.bottom, bottom);
      prevGroup.block.allowSplit = Boolean(prevGroup.block.allowSplit && allowSplit);
      continue;
    }

    groups.push({
      id,
      block: {
        id,
        top,
        bottom,
        keepWithNext: false,
        allowSplit,
      },
      elements: [el],
      parent: el.parentElement,
      rowAnchorTop: top,
      horizRanges: horizRange ? [horizRange] : [],
      canMergeSideBySide: true,
    });
  }

  if (groups.length === 0) return 0;

  const blocks = groups.map((group) => group.block);
  const elementsById = new Map<string, HTMLElement[]>(
    groups.map((group) => [group.id, group.elements])
  );

  const offsets = computePageBreakPushOffsets(blocks, pageHeightPx, marginBottomPx, marginTopPx);
  let totalAdded = 0;

  offsets.forEach((delta, id) => {
    const els = elementsById.get(id);
    if (!els || els.length === 0 || delta <= 0) return;

    for (const el of els) {
      const inlineMt = el.style.marginTop;
      const computedMt = parseFloat(el.ownerDocument.defaultView?.getComputedStyle(el).marginTop ?? '') || 0;

      el.setAttribute('data-pagination-orig-mt', inlineMt);
      el.setAttribute('data-pagination-shifted', 'true');
      el.setAttribute('data-pagination-delta', String(delta));
      el.setAttribute('data-page-push-px', String(delta));
      el.style.marginTop = `${computedMt + delta}px`;
    }
    totalAdded += delta;
  });

  return maxBottom + totalAdded;
}

/**
 * 对当前 DOM 画布执行一次单趟防断页计算并写入最小 marginTop 推挤偏移，
 * 返回真实的物理页高与分页度量指标。
 */
export function applyDomPaginationPass(
  sheetEl: HTMLElement,
  pageHeightPx: number,
  scale = 1
): PhysicalPageMetrics {
  const sheetRect = sheetEl.getBoundingClientRect();
  const hasSize = (rect: DOMRect) => rect.width > 0 && rect.height > 0;
  // An explicitly measured page height need not come from the embedded ruler.
  const rulerRect = pageHeightPx === A4_HEIGHT_MM * DEFAULT_PX_PER_MM
    ? sheetEl.querySelector<HTMLElement>('.a4-mm-ruler')?.getBoundingClientRect()
    : undefined;
  if (!hasSize(sheetRect) || (rulerRect && !hasSize(rulerRect)) || !Number.isFinite(pageHeightPx) || pageHeightPx <= 0) {
    return { measured: false, pageHeightPx: 0, contentHeightPx: 0, actualPageCount: 0, actualFillPercent: 0, overflowMm: 0, pxPerMm: 0 };
  }
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const effectivePageHeightPx = pageHeightPx;
  const pxPerMm = effectivePageHeightPx / A4_HEIGHT_MM;

  resetPreviousPaginationOffsets(sheetEl);

  const marginBottomPx = Math.round(6 * pxPerMm);
  const marginTopPx = Math.round(10 * pxPerMm);

  const flowColumns = Array.from(sheetEl.querySelectorAll<HTMLElement>('[data-resume-flow-column]'));
  const flowRoots = flowColumns.length > 0 ? flowColumns : [sheetEl];

  let maxMeasuredBottom = 0;
  for (const root of flowRoots) {
    const colBottom = measureFlowColumnAndApply(
      root,
      sheetRect.top,
      safeScale,
      effectivePageHeightPx,
      marginBottomPx,
      marginTopPx
    );
    if (colBottom > maxMeasuredBottom) {
      maxMeasuredBottom = colBottom;
    }
  }

  // 读取推挤后的真实容器总高度
  const updatedRect = sheetEl.getBoundingClientRect();
  const scrollHeight = sheetEl.scrollHeight || 0;
  const rectHeight = updatedRect.height > 0 ? updatedRect.height / safeScale : 0;
  const rawSheetHeight = Math.max(scrollHeight, rectHeight);

  // 单页内时用最末区块底边 + 底边距反映真实填充度，避免 min-height: 297mm 永远锁死 100%
  const bottomBreathPx = Math.round(11 * pxPerMm);
  let contentHeightPx: number;
  if (rawSheetHeight > effectivePageHeightPx + 1.5) {
    contentHeightPx = rawSheetHeight;
  } else if (maxMeasuredBottom > 0) {
    contentHeightPx = Math.min(rawSheetHeight || effectivePageHeightPx, maxMeasuredBottom + bottomBreathPx);
  } else {
    contentHeightPx = rawSheetHeight > 0 ? rawSheetHeight : effectivePageHeightPx;
  }

  const actualPageCount = Math.max(1, Math.ceil((contentHeightPx - 1) / effectivePageHeightPx));
  const actualFillPercent = Math.max(1, Math.round((contentHeightPx / effectivePageHeightPx) * 100));
  const overflowPx = Math.max(0, contentHeightPx - effectivePageHeightPx);
  const overflowMm = Math.round((overflowPx / pxPerMm) * 10) / 10;

  return {
    measured: true,
    pageHeightPx: effectivePageHeightPx,
    contentHeightPx: Math.round(contentHeightPx * 10) / 10,
    actualPageCount,
    actualFillPercent,
    overflowMm,
    pxPerMm,
  };
}
