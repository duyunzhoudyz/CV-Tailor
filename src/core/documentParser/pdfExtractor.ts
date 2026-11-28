import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { MultimodalImagePart } from '../../byok/byokClient';
import {
  PositionedTextSpan,
  reconstructPageReadingOrder,
  stripRepeatedPageChromeByPage,
} from './layoutOrder';
import { cleanExtractedResumeLine, detectCmapGarbleRisk } from './textCleaner';

export interface PdfPageExtraction {
  pageNumber: number;
  textCharCount: number;
  garbledRatio: number;
  needsVision: boolean;
  renderStatus: 'not-needed' | 'not-rendered' | 'rendered' | 'limit' | 'failed';
}

export interface PdfExtractionResult {
  rawText: string;
  pageCount: number;
  pages: PdfPageExtraction[];
  links: string[];
  isTwoColumnDetected: boolean;
  isLikelyScannedOrGarbled: boolean;
  garbledRatio: number;
  warnings: string[];
  pageImages?: Array<MultimodalImagePart & { pageNumber: number }>;
}

const MAX_PDF_PAGES = 10;
const MAX_VISION_PAGES = 4;

/** Extracts PDF text in reading order and renders only pages without a usable text layer. */
export async function extractPdfResume(
  file: File,
  options?: { renderImagesForVision?: boolean | (() => Promise<boolean>) }
): Promise<PdfExtractionResult> {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }

  const arrayBuffer = await file.arrayBuffer();
  const baseUrl = (import.meta.env?.BASE_URL || './').replace(/\/?$/, '/');
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(arrayBuffer),
    useSystemFonts: true,
    cMapUrl: `${baseUrl}pdfjs/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${baseUrl}pdfjs/standard_fonts/`,
  });

  try {
    const pdfDoc = await loadingTask.promise;
    const pageCount = pdfDoc.numPages;
    const processPages = Math.min(pageCount, MAX_PDF_PAGES);
    const warnings: string[] = [];
    if (pageCount > processPages) {
      const unread = pageCount === processPages + 1 ? `${pageCount}` : `${processPages + 1}–${pageCount}`;
      warnings.push(`第 ${unread} 页未读取（PDF 文本解析上限为 ${MAX_PDF_PAGES} 页）。`);
    }

    const layouts: Array<ReturnType<typeof reconstructPageReadingOrder>> = [];
    const pages: PdfPageExtraction[] = [];
    const links = new Set<string>();
    for (let pageNumber = 1; pageNumber <= processPages; pageNumber++) {
      const page = await pdfDoc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 1 });
      const spans: PositionedTextSpan[] = [];
      try {
        const textContent = await page.getTextContent();
        for (const item of textContent.items) {
          if (!('str' in item) || !item.str) continue;
          const [a = 0, b = 0, c = 0, d = 0, x = 0, yPdf = 0] = item.transform;
          const fontSize = Math.hypot(a, b) || Math.hypot(c, d) || 10.5;
          spans.push({
            str: item.str,
            x,
            y: viewport.height - yPdf,
            width: item.width || 0,
            height: item.height || fontSize,
            fontSize,
            rotated: Math.abs(b) > 0.35 * fontSize || Math.abs(c) > 0.35 * fontSize,
          });
        }
      } catch {
        warnings.push(`第 ${pageNumber} 页文本层读取失败。`);
      }

      const layout = reconstructPageReadingOrder(spans, viewport.width, viewport.height);
      layout.lines = layout.lines.map(cleanExtractedResumeLine);
      layouts.push(layout);

      try {
        const annotations = await page.getAnnotations();
        for (const ann of annotations as Array<{ url?: string }>) {
          if (ann.url && /^https?:\/\//i.test(ann.url)) links.add(ann.url);
        }
      } catch {
        // PDF annotations are optional.
      }
    }

    const pageLines = stripRepeatedPageChromeByPage(
      layouts.map((layout) => layout.lines),
      layouts.map((layout) => layout.edgeLineIndices),
    );
    const rawText = pageLines.flat().join('\n').trim();
    for (const [index, lines] of pageLines.entries()) {
      const text = lines.join('\n');
      const garble = detectCmapGarbleRisk(text);
      pages.push({
        pageNumber: index + 1,
        textCharCount: text.replace(/\s+/g, '').length,
        garbledRatio: garble.garbledRatio,
        needsVision: garble.isGarbled,
        renderStatus: garble.isGarbled ? 'not-rendered' : 'not-needed',
      });
    }

    const isTwoColumnDetected = layouts.some((layout) => layout.isTwoColumn);
    if (isTwoColumnDetected) {
      warnings.push('检测到双栏/侧边栏排版，已自动启用 XY-Cut 几何列重排以防文字错行。');
    }

    const candidates = pages.filter((page) => page.needsVision);
    const render = options?.renderImagesForVision;
    const allowVision = candidates.length > 0 && (typeof render === 'function' ? await render() : render);
    const pageImages: NonNullable<PdfExtractionResult['pageImages']> = [];
    if (allowVision) {
      for (const candidate of candidates) {
        if (pageImages.length >= MAX_VISION_PAGES) {
          candidate.renderStatus = 'limit';
          continue;
        }
        let canvas: HTMLCanvasElement | undefined;
        try {
          const page = await pdfDoc.getPage(candidate.pageNumber);
          const viewport = page.getViewport({ scale: 1.5 });
          canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          const canvasContext = canvas.getContext('2d');
          if (!canvasContext) throw new Error('Canvas context unavailable');
          await page.render({ canvasContext, viewport, canvas }).promise;
          const base64 = canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
          if (!base64) throw new Error('Empty PDF page image');
          pageImages.push({ mimeType: 'image/jpeg', base64, pageNumber: candidate.pageNumber });
          candidate.renderStatus = 'rendered';
        } catch {
          candidate.renderStatus = 'failed';
        } finally {
          if (canvas) canvas.width = canvas.height = 0;
        }
      }
    }

    for (const page of candidates) {
      if (page.renderStatus === 'rendered') continue;
      const reason = page.renderStatus === 'limit' ? `单次视觉上限为 ${MAX_VISION_PAGES} 页`
        : page.renderStatus === 'failed' ? '页面图像渲染失败'
          : `文本层只有 ${page.textCharCount} 个非空字符或存在乱码，未启用视觉补读`;
      warnings.push(`第 ${page.pageNumber} 页未执行视觉读取（${reason}）。`);
    }

    return {
      rawText,
      pageCount,
      pages,
      links: Array.from(links),
      isTwoColumnDetected,
      isLikelyScannedOrGarbled: candidates.length > 0,
      garbledRatio: detectCmapGarbleRisk(rawText).garbledRatio,
      warnings,
      pageImages: allowVision ? pageImages : undefined,
    };
  } finally {
    await loadingTask.destroy();
  }
}
