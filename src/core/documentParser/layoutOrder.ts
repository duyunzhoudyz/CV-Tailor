export interface PositionedTextSpan {
  str: string;
  x: number;
  y: number; // normalized top-down Y (0 = top of page)
  width: number;
  height: number;
  fontSize: number;
  rotated?: boolean;
}

export interface ReconstructedLine {
  y: number;
  xStart: number;
  xEnd: number;
  fontSize: number;
  text: string;
}

const CJK_CHAR_RE = /[\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef]/;

const RESUME_SECTION_TITLE = /^(?:基本信息|个人信息|联系方式|求职意向|个人总结|个人优势|自我评价|个人简介|职业概要|核心优势|工作(?:经历|经验|与实习经历)|实习经历|职业履历|任职经历|项目(?:经历|经验)|(?:核心|代表|开源|科研)项目|(?:专业|个人|核心)技能|技术栈|技能(?:清单|特长)|专业能力|教育(?:背景|经历)|(?:学历|学术)背景|证书与荣誉|资格证书|荣誉奖项|获奖(?:经历|情况)|语言与证书|发表论文|论文与专利|专利|校园经历|社团经历|开源贡献|personal\s+info(?:rmation)?|contact(?:\s+(?:info(?:rmation)?|details))?|(?:executive\s+)?summary|profile|about\s+me|(?:(?:work|professional|project)\s+)?experience|employment|(?:selected\s+)?projects|(?:(?:technical|core)\s+)?skills|education|certifications(?:\s*&\s*honors)?|awards|honors|publications|volunteer|interests)$/i;

export function isExtractedResumeSectionTitle(line: string): boolean {
  const cleaned = line.trim().replace(/^[#\s■●◆▸▶【\[\d.．、]+|[\]】：:\s]+$/g, '')
    .replace(/\s*[（(]\s*(?:续|continued)\s*[）)]$/i, '');
  return cleaned.split(/\s*[/|·\-—]\s*/).every((part) => RESUME_SECTION_TITLE.test(part));
}

function joinSpansOnLine(spans: PositionedTextSpan[], pageGutter: number): string {
  const sorted = [...spans].sort((a, b) => a.x - b.x);
  let out = '';
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    const str = cur.str;
    if (!str) continue;
    if (i === 0) {
      out += str;
      continue;
    }
    const prev = sorted[i - 1];
    const gap = cur.x - (prev.x + prev.width);
    const fs = Math.max(8, cur.fontSize || prev.fontSize || 11);

    if (gap >= pageGutter || gap > fs * 2.6) {
      out += '\t' + str;
    } else if (gap > fs * 0.25) {
      const prevChar = out[out.length - 1] || '';
      const nextChar = str[0] || '';
      if (CJK_CHAR_RE.test(prevChar) && CJK_CHAR_RE.test(nextChar) && gap < fs * 0.75) {
        out += str;
      } else {
        out += ' ' + str;
      }
    } else {
      out += str;
    }
  }
  return out.replace(/[ \t]+$/g, '').trim();
}

function clusterSpansIntoLines(spans: PositionedTextSpan[], pageGutter = Infinity): ReconstructedLine[] {
  if (spans.length === 0) return [];
  const valid = spans.filter((s) => s.str.trim().length > 0 && !s.rotated);
  if (valid.length === 0) return [];

  const sizes = valid.map((s) => s.fontSize).filter((f) => f > 0).sort((a, b) => a - b);
  const medianFont = sizes[Math.floor(sizes.length / 2)] || 10.5;
  const yTolerance = Math.max(2.5, medianFont * 0.48);

  const sortedByY = [...valid].sort((a, b) => a.y - b.y || a.x - b.x);
  const clusters: PositionedTextSpan[][] = [];

  let clusterY = 0;
  for (const span of sortedByY) {
    const lastCluster = clusters[clusters.length - 1];
    if (lastCluster) {
      if (Math.abs(span.y - clusterY / lastCluster.length) <= yTolerance) {
        lastCluster.push(span);
        clusterY += span.y;
        continue;
      }
    }
    clusters.push([span]);
    clusterY = span.y;
  }

  return clusters
    .map((cluster) => {
      const text = joinSpansOnLine(cluster, pageGutter);
      const xStart = Math.min(...cluster.map((c) => c.x));
      const xEnd = Math.max(...cluster.map((c) => c.x + c.width));
      const avgY = cluster.reduce((sum, c) => sum + c.y, 0) / cluster.length;
      const maxFs = Math.max(...cluster.map((c) => c.fontSize || medianFont));
      return { y: avgY, xStart, xEnd, fontSize: maxFs, text };
    })
    .filter((line) => line.text.length > 0);
}

/**
 * Detects a two-column resume layout using horizontal projection valleys in the 19%–72% width band,
 * separating full-width top headers from left/right columns so reading order stays intact.
 */
export function reconstructPageReadingOrder(
  spans: PositionedTextSpan[],
  pageWidth: number,
  pageHeight: number
): { lines: string[]; isTwoColumn: boolean; edgeLineIndices: ReadonlySet<number> } {
  const finish = (ordered: Array<ReconstructedLine | null>, isTwoColumn: boolean) => ({
    lines: ordered.map((line) => line?.text ?? ''),
    isTwoColumn,
    edgeLineIndices: new Set(ordered.flatMap((line, index) =>
      line && (line.y <= pageHeight * 0.1 || line.y >= pageHeight * 0.9) ? [index] : []
    )),
  });
  const valid = spans.filter((s) => s.str.trim().length > 0 && !s.rotated);
  if (valid.length === 0 || pageWidth <= 0) {
    return finish([], false);
  }

  // Separate top full-width header region (top 14% of page without a wide multi-column tab gutter)
  const pageGutter = pageWidth * 0.04;
  const topLinesAll = clusterSpansIntoLines(valid, pageGutter);
  const headerLines = topLinesAll.filter(
    (l) =>
      l.y < pageHeight * 0.14 &&
      l.xEnd - l.xStart > pageWidth * 0.42 &&
      !l.text.includes('\t')
  );
  const headerBottomY =
    headerLines.length > 0 ? Math.max(...headerLines.map((l) => l.y)) + 4 : 0;

  const bodySpans = valid.filter((s) => s.y > headerBottomY);
  const headerSpans = valid.filter((s) => s.y <= headerBottomY);

  // Horizontal projection histogram (100 buckets across pageWidth)
  const bins = 100;
  const occupancy = new Array<number>(bins).fill(0);
  for (const s of bodySpans) {
    const bStart = Math.max(0, Math.min(bins - 1, Math.floor((s.x / pageWidth) * bins)));
    const bEnd = Math.max(
      bStart,
      Math.min(bins - 1, Math.floor(((s.x + Math.max(s.width, 4)) / pageWidth) * bins))
    );
    for (let b = bStart; b <= bEnd; b++) {
      occupancy[b] += 1;
    }
  }

  // Include narrow sidebars: their gutter may end before 26% of the page width.
  // Require >= 4% width AND vertical line overlap across multiple rows on both sides
  // so single-column resumes with right-aligned dates are never misclassified as two-column.
  let bestGutterStart = -1;
  let bestGutterWidth = 0;
  let curStart = -1;
  for (let b = 19; b <= 72; b++) {
    if (occupancy[b] === 0) {
      if (curStart === -1) curStart = b;
      const w = b - curStart + 1;
      if (w > bestGutterWidth) {
        bestGutterWidth = w;
        bestGutterStart = curStart;
      }
    } else {
      curStart = -1;
    }
  }

  // A 4% physical gap can straddle bin boundaries and leave only three fully empty bins.
  if (bestGutterWidth >= 3 && bestGutterStart > 0) {
    const splitX = ((bestGutterStart + bestGutterWidth / 2) / bins) * pageWidth;
    const leftSpans = bodySpans.filter((s) => s.x + s.width / 2 < splitX);
    const rightSpans = bodySpans.filter((s) => s.x + s.width / 2 >= splitX);
    let leftEdge = 0;
    let rightEdge = pageWidth;
    for (const span of leftSpans) leftEdge = Math.max(leftEdge, span.x + Math.max(span.width, 4));
    for (const span of rightSpans) rightEdge = Math.min(rightEdge, span.x);

    const leftLines = clusterSpansIntoLines(leftSpans);
    const rightLines = clusterSpansIntoLines(rightSpans);

    // Filter out single-column right-aligned date columns (short numeric tokens only)
    const rightNonDateLines = rightLines.filter(
      (l) => !/^(?:19|20)\d{2}[\s./年-].{0,20}$/.test(l.text.trim()) && l.text.trim().length >= 4
    );
    const hasVerticalOverlap =
      leftLines.length >= 4 &&
      rightNonDateLines.length >= 4 &&
      Math.min(leftLines[leftLines.length - 1].y, rightLines[rightLines.length - 1].y) -
        Math.max(leftLines[0].y, rightLines[0].y) >
        pageHeight * 0.12;

    if (rightEdge - leftEdge >= pageGutter && leftSpans.length >= 6 && rightSpans.length >= 6 && hasVerticalOverlap) {
      const headerOrdered = clusterSpansIntoLines(headerSpans);

      const leftIsNarrowSidebar = splitX / pageWidth < 0.38;
      if (!leftIsNarrowSidebar) return finish([...headerOrdered, ...leftLines, null, ...rightLines], true);

      // Sidebar templates can align identity with the first main-column heading.
      // Move only the leading identity block, not the sidebar's resume sections.
      const identityLine = /(?:^(?:姓名|联系(?:电话|方式)|name|phone|email)\s*[:：]|\S+@\S+\.\S+|(?:\+\d{1,3}[\s-]*)?\d(?:[ \d()-]*\d){6,})/i;
      const nameLine = /^(?:[\p{Script=Han}·]{2,5}|[\p{L}][\p{L}.'’\-]*(?:\s+[\p{L}][\p{L}.'’\-]*){1,3})$/u;
      let contactEnd = -1;
      let prominentName = false;
      for (let i = 0; i < Math.min(6, leftLines.length); i++) {
        const line = leftLines[i];
        if (line.y >= pageHeight * 0.25 || isExtractedResumeSectionTitle(line.text)) break;
        if (identityLine.test(line.text)) contactEnd = i;
        if (i === 0 && nameLine.test(line.text)) {
          prominentName = line.fontSize > 1.25 * (leftLines[1]?.fontSize ?? line.fontSize);
        }
      }
      const identityLength = Math.max(contactEnd + 1, prominentName ? 1 : 0);
      return finish([
        ...headerOrdered, ...leftLines.slice(0, identityLength),
        ...rightLines, null, ...leftLines.slice(identityLength),
      ], true);
    }
  }

  return finish(topLinesAll, false);
}

/**
 * Strips repeated headers, footers, and bare page numbers ("1 / 2", "Page 2") across multi-page resumes.
 */
export function stripRepeatedPageChrome(pagesLines: string[][], edgeLineIndices?: ReadonlySet<number>[]): string[] {
  return stripRepeatedPageChromeByPage(pagesLines, edgeLineIndices).flat();
}

export function stripRepeatedPageChromeByPage(pagesLines: string[][], edgeLineIndices?: ReadonlySet<number>[]): string[][] {
  const isEdge = (page: number, line: number) => edgeLineIndices?.[page]?.has(line) ??
    (line < 2 || line >= pagesLines[page].length - 2);
  const edgeCounts = new Map<string, number>();
  for (const [page, lines] of pagesLines.entries()) {
    const edgeSamples = new Set(lines.filter((_, line) => isEdge(page, line)).map((line) => line.trim()));
    for (const s of edgeSamples) {
      if (s && s.length <= 60) {
        edgeCounts.set(s, (edgeCounts.get(s) || 0) + 1);
      }
    }
  }

  const repeated = new Set(
    Array.from(edgeCounts.entries())
      .filter(([, count]) => count >= 2)
      .map(([text]) => text)
  );

  return pagesLines.map((lines, page) => lines.filter((line, index) => {
    if (!isEdge(page, index)) return true;
    const trimmed = line.trim();
    return !repeated.has(trimmed) &&
      !/^(?:page\s*)?\d+\s*(?:\/|of)\s*\d+$/i.test(trimmed) &&
      !/^第\s*\d+\s*页(?:\s*共\s*\d+\s*页)?$/.test(trimmed);
  }));
}
