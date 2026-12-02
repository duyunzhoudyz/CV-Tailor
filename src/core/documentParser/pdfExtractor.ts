import type { TextContent } from 'pdfjs-dist/types/src/display/api';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { MultimodalImagePart } from '../../byok/byokClient';
import {
  PositionedTextSpan,
  reconstructPageReadingOrder,
  stripRepeatedPageChromeByPage,
} from './layoutOrder';
import { cleanExtractedResumeLine, detectCmapGarbleRisk } from './textCleaner';
import { readResumeBlob } from './fileSniffer';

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
const MAX_PAGE_CANVAS_PIXELS = 8_000_000;
const MAX_TASK_CANVAS_PIXELS = 20_000_000;
const MAX_PAGE_TEXT_ITEMS = 20_000;

export class ResumeImportError extends Error {
  constructor(readonly code: 'PDF_PAGE_PIXELS' | 'PDF_TOTAL_PIXELS' | 'PDF_TEXT_ITEMS' | 'TEXT_TOO_LONG' | 'TEXT_TOO_SHORT', message: string) {
    super(message);
  }
}

const MAX_RESUME_TEXT_CHARS = 100_000;
const MAX_RESUME_TEXT_ITEMS = 20_000;

export function enforceResumeImportBudget(chars: number, items: number): void {
  if (chars > MAX_RESUME_TEXT_CHARS) {
    throw new ResumeImportError('TEXT_TOO_LONG', `简历文本超过 ${MAX_RESUME_TEXT_CHARS} 字。`);
  }
  if (items > MAX_RESUME_TEXT_ITEMS) {
    throw new ResumeImportError('TEXT_TOO_LONG', `简历文本结构超过 ${MAX_RESUME_TEXT_ITEMS} 项。`);
  }
}

export function enforceExtractedTextBudget(text: string, prefixChars = 0, prefixItems = 0): number {
  let items = prefixItems + 1;
  enforceResumeImportBudget(prefixChars + text.length, items);
  for (const _ of text.matchAll(/\r\n|[\r\n\t]/g)) enforceResumeImportBudget(0, ++items);
  return items;
}

/** Extracts PDF text in reading order and renders only pages without a usable text layer. */
export async function extractPdfResume(
  file: File,
  options?: { renderImagesForVision?: boolean | (() => Promise<boolean>); signal?: AbortSignal }
): Promise<PdfExtractionResult> {
  const signal = options?.signal;
  signal?.throwIfAborted();
  const pdfjs = await import('pdfjs-dist');
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }

  const arrayBuffer = await readResumeBlob(file);
  signal?.throwIfAborted();
  const baseUrl = (import.meta.env?.BASE_URL || './').replace(/\/?$/, '/');
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(arrayBuffer),
    useSystemFonts: true,
    cMapUrl: `${baseUrl}pdfjs/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${baseUrl}pdfjs/standard_fonts/`,
  });
  const waitForPdf = <T>(pending: Promise<T>): Promise<T> => {
    if (!signal) return pending;
    // ES2022 project target; tie the cancellation listener to this operation's lifetime.
    return new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
      void pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    });
  };

  try {
    const pdfDoc = await waitForPdf(loadingTask.promise);
    signal?.throwIfAborted();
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
    let totalTextItems = 0;
    for (let pageNumber = 1; pageNumber <= processPages; pageNumber++) {
      const page = await waitForPdf(pdfDoc.getPage(pageNumber));
      signal?.throwIfAborted();
      const viewport = page.getViewport({ scale: 1 });
      const spans: PositionedTextSpan[] = [];
      try {
        let itemCount = 0;
        const collect = (items: TextContent['items']) => {
          itemCount += items.length;
          if (itemCount > MAX_PAGE_TEXT_ITEMS) {
            throw new ResumeImportError('PDF_TEXT_ITEMS', `PDF 第 ${pageNumber} 页包含超过 ${MAX_PAGE_TEXT_ITEMS} 个文本项。`);
          }
          totalTextItems += items.length;
          enforceResumeImportBudget(0, totalTextItems);
          for (const item of items) {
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
        };
        if (page.streamTextContent) {
          const reader = page.streamTextContent().getReader();
          try {
            for (;;) {
              const { done, value } = await waitForPdf(reader.read());
              signal?.throwIfAborted();
              if (done) break;
              collect(value.items);
            }
          } finally {
            // Stop worker production if the item budget or abort interrupted reading.
            void reader.cancel().catch(() => {});
            reader.releaseLock();
          }
        } else {
          collect((await waitForPdf(page.getTextContent())).items);
        }
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof ResumeImportError) throw error;
        warnings.push(`第 ${pageNumber} 页文本层读取失败。`);
      }

      const layout = reconstructPageReadingOrder(spans, viewport.width, viewport.height);
      layout.lines = layout.lines.map(cleanExtractedResumeLine);
      layouts.push(layout);

      try {
        const annotations = await waitForPdf(page.getAnnotations());
        for (const ann of annotations as Array<{ url?: string }>) {
          if (ann.url && /^https?:\/\//i.test(ann.url)) links.add(ann.url);
        }
      } catch {
        signal?.throwIfAborted();
        // PDF annotations are optional.
      }
    }

    const pageLines = stripRepeatedPageChromeByPage(
      layouts.map((layout) => layout.lines),
      layouts.map((layout) => layout.edgeLineIndices),
    );
    const rawText = pageLines.flat().join('\n').trim();
    enforceExtractedTextBudget(rawText);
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
    const allowVision = candidates.length > 0 && (typeof render === 'function' ? await waitForPdf(render()) : render);
    signal?.throwIfAborted();
    const pageImages: NonNullable<PdfExtractionResult['pageImages']> = [];
    let canvasPixels = 0;
    if (allowVision) {
      for (const candidate of candidates) {
        if (pageImages.length >= MAX_VISION_PAGES) {
          candidate.renderStatus = 'limit';
          continue;
        }
        let canvas: HTMLCanvasElement | undefined;
        try {
          const page = await waitForPdf(pdfDoc.getPage(candidate.pageNumber));
          signal?.throwIfAborted();
          const viewport = page.getViewport({ scale: 1.5 });
          const width = Math.round(viewport.width);
          const height = Math.round(viewport.height);
          const pixels = width * height;
          if (!Number.isFinite(pixels) || width < 1 || height < 1 || pixels > MAX_PAGE_CANVAS_PIXELS || width > 8192 || height > 8192) {
            throw new ResumeImportError('PDF_PAGE_PIXELS', `PDF 第 ${candidate.pageNumber} 页的页面尺寸超过视觉解析上限。`);
          }
          if (canvasPixels + pixels > MAX_TASK_CANVAS_PIXELS) {
            throw new ResumeImportError('PDF_TOTAL_PIXELS', 'PDF 的页面总像素超过单次视觉解析上限。');
          }
          canvasPixels += pixels;
          canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const canvasContext = canvas.getContext('2d');
          if (!canvasContext) throw new Error('Canvas context unavailable');
          const renderTask = page.render({ canvasContext, viewport, canvas });
          const cancel = () => renderTask.cancel();
          signal?.addEventListener('abort', cancel, { once: true });
          try {
            await waitForPdf(renderTask.promise);
          } finally {
            signal?.removeEventListener('abort', cancel);
          }
          signal?.throwIfAborted();
          const base64 = canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
          if (!base64) throw new Error('Empty PDF page image');
          pageImages.push({ mimeType: 'image/jpeg', base64, pageNumber: candidate.pageNumber });
          candidate.renderStatus = 'rendered';
        } catch (error) {
          signal?.throwIfAborted();
          if (error instanceof ResumeImportError) throw error;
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
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  } finally {
    if (signal?.aborted) void loadingTask.destroy().catch(() => {});
    else await loadingTask.destroy();
  }
}
