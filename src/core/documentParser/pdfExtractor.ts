import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { MultimodalImagePart } from '../../byok/byokClient';
import {
  PositionedTextSpan,
  reconstructPageReadingOrder,
  stripRepeatedPageChrome,
} from './layoutOrder';
import { cleanExtractedResumeLine, detectCmapGarbleRisk } from './textCleaner';

export interface PdfExtractionResult {
  rawText: string;
  pageCount: number;
  links: string[];
  isTwoColumnDetected: boolean;
  isLikelyScannedOrGarbled: boolean;
  garbledRatio: number;
  warnings: string[];
  pageImages?: MultimodalImagePart[];
}

const MAX_PDF_PAGES = 10;
const MAX_VISION_PAGES = 4;

/**
 * Pure frontend PDF text & layout extractor using lazy-loaded pdfjs-dist.
 * Uses Vite-safe relative worker URL (compatible with GitHub Pages subpath & Vercel).
 */
export async function extractPdfResume(
  file: File,
  options?: { renderImagesForVision?: boolean }
): Promise<PdfExtractionResult> {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    // Use Vite ?url asset import so production builds bundle and serve the worker reliably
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

  const pdfDoc = await loadingTask.promise;
  const totalPages = pdfDoc.numPages;
  const processPages = Math.min(totalPages, MAX_PDF_PAGES);
  const warnings: string[] = [];

  if (totalPages > MAX_PDF_PAGES) {
    warnings.push(`PDF 共 ${totalPages} 页，为防止浏览器卡顿仅解析前 ${MAX_PDF_PAGES} 页。`);
  }

  const pagesLines: string[][] = [];
  const linksSet = new Set<string>();
  let anyTwoColumn = false;

  for (let p = 1; p <= processPages; p++) {
    const page = await pdfDoc.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();

    const spans: PositionedTextSpan[] = [];
    for (const item of textContent.items) {
      if (!('str' in item) || !item.str) continue;
      const tr = item.transform as number[];
      const a = tr[0] || 0;
      const b = tr[1] || 0;
      const c = tr[2] || 0;
      const d = tr[3] || 0;
      const x = tr[4] || 0;
      const yPdf = tr[5] || 0;
      const fontSize = Math.hypot(a, b) || Math.hypot(c, d) || 10.5;
      const rotated = Math.abs(b) > 0.35 * fontSize || Math.abs(c) > 0.35 * fontSize;
      spans.push({
        str: item.str,
        x,
        y: viewport.height - yPdf,
        width: item.width || 0,
        height: item.height || fontSize,
        fontSize,
        rotated,
      });
    }

    const { lines, isTwoColumn } = reconstructPageReadingOrder(
      spans,
      viewport.width,
      viewport.height
    );
    if (isTwoColumn) anyTwoColumn = true;
    pagesLines.push(lines);

    try {
      const annotations = await page.getAnnotations();
      for (const ann of annotations as Array<{ url?: string }>) {
        if (ann.url && /^https?:\/\//i.test(ann.url)) {
          linksSet.add(ann.url);
        }
      }
    } catch {
      // Non-fatal: some PDFs omit annotation streams
    }
  }

  const mergedLines = stripRepeatedPageChrome(pagesLines).map(cleanExtractedResumeLine);
  const rawText = mergedLines.join('\n').trim();
  const nonSpaceChars = rawText.replace(/\s+/g, '').length;
  const charsPerPage = processPages > 0 ? nonSpaceChars / processPages : 0;
  const garbleRisk = detectCmapGarbleRisk(rawText);
  const garbledRatio = garbleRisk.garbledRatio;
  const isLikelyScannedOrGarbled = charsPerPage < 70 || garbleRisk.isGarbled;

  if (anyTwoColumn) {
    warnings.push('检测到双栏/侧边栏排版，已自动启用 XY-Cut 几何列重排以防文字错行。');
  }
  if (isLikelyScannedOrGarbled) {
    const isCmapOrGarbleCircuitBreak =
      garbleRisk.garbledRatio > 0.15 ||
      garbleRisk.cidArtifactCount >= 3 ||
      (nonSpaceChars >= 40 && garbleRisk.validCharRatio < 0.35);

    warnings.push(
      isCmapOrGarbleCircuitBreak
        ? `${garbleRisk.reason || '检测到 PDF 文本层字体映射异常'}，已自动熔断文本层并建议切换视觉多模态直读。`
        : garbleRisk.reason
          ? `${garbleRisk.reason}，建议启用 BYOK 多模态视觉直读。`
          : '检测到该 PDF 可能是扫描件或截图拼接（可提取文字极少），建议启用 BYOK 多模态视觉直读。'
    );
  }

  let pageImages: MultimodalImagePart[] | undefined;
  // Render page images ONLY when the caller actually intends to invoke a Vision model.
  if (options?.renderImagesForVision && isLikelyScannedOrGarbled) {
    if (typeof document !== 'undefined') {
      pageImages = [];
      const visionPages = Math.min(processPages, MAX_VISION_PAGES);
      for (let p = 1; p <= visionPages; p++) {
        try {
          const page = await pdfDoc.getPage(p);
          const viewport = page.getViewport({ scale: 1.5 });
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;
          await page.render({ canvasContext: ctx, viewport, canvas }).promise;
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          const base64 = dataUrl.split(',')[1] || '';
          if (base64) {
            pageImages.push({ mimeType: 'image/jpeg', base64 });
          }
        } catch {
          // Canvas rendering can fail in headless/test environments; ignore gracefully
        }
      }
    }
  }

  await loadingTask.destroy();

  return {
    rawText,
    pageCount: totalPages,
    links: Array.from(linksSet),
    isTwoColumnDetected: anyTwoColumn,
    isLikelyScannedOrGarbled,
    garbledRatio,
    warnings,
    pageImages,
  };
}
