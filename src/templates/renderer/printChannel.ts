import { sanitizePrintableText } from './paginationEngine';

export interface PrintChannelOptions {
  sheetSelector?: string;
  documentTitle?: string;
  fontTimeoutMs?: number;
  stylesheetTimeoutMs?: number;
}

export interface PrintChannelResult {
  usedIframe: boolean;
  fontTimedOut: boolean;
}

const DEFAULT_SHEET_SELECTOR = '[data-resume-sheet="true"]';
const DEFAULT_FONT_TIMEOUT_MS = 2500;
const DEFAULT_STYLESHEET_TIMEOUT_MS = 2000;
const FALLBACK_CLEANUP_MS = 60_000;

async function waitForDocumentFonts(timeoutMs: number): Promise<boolean> {
  if (typeof document === 'undefined' || !('fonts' in document) || !document.fonts?.ready) {
    return false;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timedOut = await Promise.race<boolean>([
      document.fonts.ready.then(() => false).catch(() => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(true), Math.max(100, timeoutMs));
      }),
    ]);
    return timedOut;
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function waitForStylesheetLink(link: HTMLLinkElement, timeoutMs: number): Promise<void> {
  return new Promise<void>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const done = () => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      link.removeEventListener('load', done);
      link.removeEventListener('error', done);
      resolve();
    };

    link.addEventListener('load', done, { once: true });
    link.addEventListener('error', done, { once: true });
    timer = setTimeout(done, Math.max(50, timeoutMs));
  });
}

/**
 * 严格按 document.head 真实 DOM 文档顺序逐一复制 <style> 与 <link rel="stylesheet">，
 * 保持 CSS 级联优先级不被打乱，并返回所有外部 <link> 的加载等待 Promise 列表。
 */
function cloneHeadStylesInDocumentOrder(
  iframeDoc: Document,
  stylesheetTimeoutMs: number
): Promise<void>[] {
  const linkWaiters: Promise<void>[] = [];
  if (typeof document === 'undefined' || !document.head) return linkWaiters;

  const nodes = document.head.querySelectorAll('style, link[rel~="stylesheet"]');
  nodes.forEach((node) => {
    const tag = node.tagName.toUpperCase();
    if (tag === 'STYLE') {
      const sourceStyle = node as HTMLStyleElement;
      if (!sourceStyle.textContent) return;
      const style = iframeDoc.createElement('style');
      if (sourceStyle.media) style.media = sourceStyle.media;
      style.textContent = sourceStyle.textContent;
      iframeDoc.head.appendChild(style);
      return;
    }

    if (tag === 'LINK') {
      const sourceLink = node as HTMLLinkElement;
      const href = sourceLink.href || sourceLink.getAttribute('href');
      if (!href) return;
      const link = iframeDoc.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      if (sourceLink.media) link.media = sourceLink.media;
      if (sourceLink.crossOrigin) link.crossOrigin = sourceLink.crossOrigin;
      linkWaiters.push(waitForStylesheetLink(link, stylesheetTimeoutMs));
      iframeDoc.head.appendChild(link);
    }
  });

  return linkWaiters;
}

function sanitizeClonedTextNodes(root: Node, ownerDoc: Document): void {
  if (typeof ownerDoc.createTreeWalker !== 'function') return;
  const showText = typeof NodeFilter !== 'undefined' ? NodeFilter.SHOW_TEXT : 4;
  const walker = ownerDoc.createTreeWalker(root, showText);
  let current = walker.nextNode();
  while (current) {
    if (current.nodeValue) {
      const cleaned = sanitizePrintableText(current.nodeValue);
      if (cleaned !== current.nodeValue) {
        current.nodeValue = cleaned;
      }
    }
    current = walker.nextNode();
  }
}

function buildIsolatedPrintOverrideCss(): string {
  return `
    @page {
      size: 210mm 297mm;
      margin: 0;
    }
    html, body {
      width: 210mm !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      overflow: visible !important;
    }
    [data-resume-sheet="true"] {
      width: 210mm !important;
      min-height: 297mm !important;
      margin: 0 !important;
      box-shadow: none !important;
      transform: none !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .no-print,
    .a4-page-break-guide,
    .a4-physical-page-divider,
    .a4-mm-ruler {
      display: none !important;
    }
  `;
}

/**
 * Layer 3 隔离打印通道：
 * 1) 带超时门禁等待字体就绪（永不因弱网或字体挂起卡死）；
 * 2) 在隐藏 iframe 中创建一次性干净克隆并清洗 &nbsp;/零宽字符；
 * 3) 注入精确 A4 @page 与色彩保真规则后调用 iframe.contentWindow.print()；
 * 4) 打印结束后自动回收 iframe；不可用环境安全回退 window.print()。
 */
export async function printResumeInIsolatedIframe(
  options: PrintChannelOptions = {}
): Promise<PrintChannelResult> {
  const {
    sheetSelector = DEFAULT_SHEET_SELECTOR,
    documentTitle,
    fontTimeoutMs = DEFAULT_FONT_TIMEOUT_MS,
    stylesheetTimeoutMs = DEFAULT_STYLESHEET_TIMEOUT_MS,
  } = options;

  const fontTimedOut = await waitForDocumentFonts(fontTimeoutMs);

  if (typeof window === 'undefined' || typeof document === 'undefined' || !document.body) {
    return { usedIframe: false, fontTimedOut };
  }

  const sheetEl =
    document.querySelector<HTMLElement>(sheetSelector) ||
    document.getElementById('resume-a4-sheet');

  if (!sheetEl) {
    if (typeof window.print === 'function') {
      window.print();
    }
    return { usedIframe: false, fontTimedOut };
  }

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('data-resume-print-iframe', 'true');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '210mm';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';

  document.body.appendChild(iframe);

  const iframeWin = iframe.contentWindow;
  const iframeDoc = iframe.contentDocument || iframeWin?.document;

  if (!iframeWin || !iframeDoc || typeof iframeWin.print !== 'function') {
    iframe.remove();
    if (typeof window.print === 'function') {
      window.print();
    }
    return { usedIframe: false, fontTimedOut };
  }

  iframeDoc.open();
  iframeDoc.write('<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8" /></head><body></body></html>');
  iframeDoc.close();
  iframeDoc.title = documentTitle || document.title || 'Resume';

  const linkWaiters = cloneHeadStylesInDocumentOrder(iframeDoc, stylesheetTimeoutMs);

  const overrideStyle = iframeDoc.createElement('style');
  overrideStyle.setAttribute('data-print-channel-override', 'true');
  overrideStyle.textContent = buildIsolatedPrintOverrideCss();
  iframeDoc.head.appendChild(overrideStyle);

  // 仅在隔离打印通道做一次干净拷贝，不污染主页面 DOM
  const clonedSheet = sheetEl.cloneNode(true) as HTMLElement;
  clonedSheet
    .querySelectorAll('.no-print, .a4-mm-ruler, .a4-physical-page-divider, .a4-page-break-guide')
    .forEach((node) => node.remove());

  const adoptedSheet =
    typeof iframeDoc.importNode === 'function'
      ? (iframeDoc.importNode(clonedSheet, true) as HTMLElement)
      : clonedSheet;

  sanitizeClonedTextNodes(adoptedSheet, iframeDoc);
  iframeDoc.body.appendChild(adoptedSheet);

  if (linkWaiters.length > 0) {
    await Promise.all(linkWaiters);
  }

  let cleaned = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (fallbackTimer !== undefined) {
      clearTimeout(fallbackTimer);
    }
    iframeWin.removeEventListener('afterprint', cleanup);
    window.removeEventListener('afterprint', cleanup);
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  iframeWin.addEventListener('afterprint', cleanup);
  window.addEventListener('afterprint', cleanup);
  fallbackTimer = setTimeout(cleanup, FALLBACK_CLEANUP_MS);

  await new Promise<void>((resolve) => {
    if (typeof iframeWin.requestAnimationFrame === 'function') {
      iframeWin.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 16);
    }
  });

  try {
    iframeWin.focus();
    iframeWin.print();
  } catch {
    cleanup();
    if (typeof window.print === 'function') {
      window.print();
    }
    return { usedIframe: false, fontTimedOut };
  }

  return { usedIframe: true, fontTimedOut };
}
