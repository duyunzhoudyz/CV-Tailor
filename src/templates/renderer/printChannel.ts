import { R2_FONT_LINK_SELECTOR, R2_FONT_PACKS } from '../r2FontLoader';
import { A4_HEIGHT_MM, DEFAULT_PX_PER_MM, applyDomPaginationPass, sanitizePrintableText } from './paginationEngine';

export interface PrintChannelOptions {
  sheetSelector?: string;
  sheetElement?: HTMLElement;
  /** 可选动态查找回调：在等待字体与 beforeClone 之后重新解析最新画布引用并复核身份 */
  resolveSheetElement?: () => HTMLElement | null;
  expectedTemplateId?: string;
  expectedDocId?: string;
  /** 期望的脱敏渲染状态（与画布 data-privacy-mask="true"|"false" 严格比对，防等待期间切脱敏泄漏实名） */
  expectedPrivacyMask?: boolean;
  /** 办公黑白激光省墨模式：默认 false 保留电子投递原彩；传 true 时写入 data-print-ink-safe="true" 激活白底黑线省墨样式 */
  inkSafePrint?: boolean;
  documentTitle?: string;
  fontTimeoutMs?: number;
  stylesheetTimeoutMs?: number;
  /** 在主窗口字体就绪后、深拷贝画布前调用（执行同步弹性收敛与分页；返回 false 中止克隆） */
  beforeClone?: () => void | boolean | Promise<void | boolean>;
  /** 在隔离 iframe 样式与字体（或超时回退）就绪后调用，按 210mm 实测打印布局复核收敛 */
  rebalanceClonedSheet?: (adoptedSheet: HTMLElement) => void;
}

export interface PrintChannelResult {
  usedIframe: boolean;
  fontTimedOut: boolean;
}

const DEFAULT_SHEET_SELECTOR = '[data-resume-sheet="true"]';
const DEFAULT_FONT_TIMEOUT_MS = 2500;
const DEFAULT_STYLESHEET_TIMEOUT_MS = 2000;
const FALLBACK_CLEANUP_MS = 60_000;

async function waitForDocumentFonts(doc: Document, timeoutMs: number): Promise<boolean> {
  const ready = doc.fonts?.ready;
  if (!ready) {
    return false;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timedOut = await Promise.race<boolean>([
      ready.then(() => false, () => true),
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

function waitForStylesheetLink(link: HTMLLinkElement, timeoutMs: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const done = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      link.removeEventListener('load', onLoad);
      link.removeEventListener('error', onError);
      resolve(loaded);
    };

    const onLoad = () => done(true);
    const onError = () => done(false);
    link.addEventListener('load', onLoad, { once: true });
    link.addEventListener('error', onError, { once: true });
    timer = setTimeout(onError, Math.max(50, timeoutMs));
  });
}

/**
 * 严格按 document.head 真实 DOM 文档顺序逐一复制 <style> 与 <link rel="stylesheet">，
 * 保持 CSS 级联优先级不被打乱，并返回所有外部 <link> 的加载等待 Promise 列表。
 */
function cloneHeadStylesInDocumentOrder(
  iframeDoc: Document,
  stylesheetTimeoutMs: number
): Promise<boolean>[] {
  const linkWaiters: Promise<boolean>[] = [];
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
      if (sourceLink.media) link.media = sourceLink.media;
      if (sourceLink.crossOrigin) link.crossOrigin = sourceLink.crossOrigin;
      const packId = sourceLink.dataset.r2FontPack;
      if (packId) link.dataset.r2FontPack = packId;
      link.referrerPolicy = packId ? 'no-referrer' : sourceLink.referrerPolicy;
      linkWaiters.push(waitForStylesheetLink(link, stylesheetTimeoutMs).then((loaded) => Boolean(packId) && !loaded));
      link.href = href;
      iframeDoc.head.appendChild(link);
    }
  });

  return linkWaiters;
}

function removeRemoteFontOverrides(doc: Document, sheet: HTMLElement): void {
  doc.head.querySelectorAll<HTMLLinkElement>(R2_FONT_LINK_SELECTOR).forEach((link) => link.remove());
  for (const property of ['--rs-font-heading', '--rs-font-body', '--rs-font-family']) {
    const stack = sheet.style.getPropertyValue(property).trim();
    for (const pack of R2_FONT_PACKS) {
      const family = `"${pack.cssFamily}"`;
      if (stack === family || stack.startsWith(`${family},`)) {
        sheet.style.setProperty(property, stack.slice(family.length + 1).trim() || pack.fallbackStack);
        break;
      }
    }
  }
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
 * 4) 打印结束后自动回收 iframe；不可用时取消，避免原生打印读取活动画布。
 */
export async function printResumeInIsolatedIframe(
  options: PrintChannelOptions = {}
): Promise<PrintChannelResult> {
  const {
    sheetSelector = DEFAULT_SHEET_SELECTOR,
    sheetElement,
    resolveSheetElement,
    expectedTemplateId,
    expectedDocId,
    expectedPrivacyMask,
    inkSafePrint,
    documentTitle,
    fontTimeoutMs = DEFAULT_FONT_TIMEOUT_MS,
    stylesheetTimeoutMs = DEFAULT_STYLESHEET_TIMEOUT_MS,
    beforeClone,
    rebalanceClonedSheet,
  } = options;

  if (typeof window === 'undefined' || typeof document === 'undefined' || !document.body) {
    return { usedIframe: false, fontTimedOut: false };
  }

  const resolveCurrentSheet = (): HTMLElement | null =>
    resolveSheetElement?.() ||
    sheetElement ||
    document.querySelector<HTMLElement>(sheetSelector) ||
    document.getElementById('resume-a4-sheet');

  const expectedPrivacyAttr =
    expectedPrivacyMask === undefined ? undefined : expectedPrivacyMask ? 'true' : 'false';

  const matchesExpectedIdentity = (el: HTMLElement | null): el is HTMLElement =>
    Boolean(
      el &&
        (expectedTemplateId === undefined || el.dataset.templateId === expectedTemplateId) &&
        (expectedDocId === undefined || el.dataset.docId === expectedDocId) &&
        (expectedPrivacyAttr === undefined || el.dataset.privacyMask === expectedPrivacyAttr)
    );

  // 先在等待字体之前校验源画布存在且身份（含脱敏态）匹配，并拍下冻结兜底快照（防止等待字体期间切换文档/模板/脱敏误印错内容）
  const initialSheetEl = resolveCurrentSheet();
  if (!matchesExpectedIdentity(initialSheetEl)) {
    return { usedIframe: false, fontTimedOut: false };
  }
  const frozenFallbackClone = initialSheetEl.cloneNode(true) as HTMLElement;

  // 先等主窗口字体就绪，再执行同步弹性收敛/双栏配平/分页，最后复核身份（含脱敏态）并深拷贝
  let fontTimedOut = await waitForDocumentFonts(document, fontTimeoutMs);

  if (beforeClone) {
    const allowClone = await beforeClone();
    if (allowClone === false) {
      return { usedIframe: false, fontTimedOut };
    }
  }

  const verifiedSheetEl = resolveCurrentSheet();
  const clonedSheet = matchesExpectedIdentity(verifiedSheetEl)
    ? (verifiedSheetEl.cloneNode(true) as HTMLElement)
    : frozenFallbackClone;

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

  let cleaned = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
  let attachedWin: Window | null = null;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (fallbackTimer !== undefined) {
      clearTimeout(fallbackTimer);
      fallbackTimer = undefined;
    }
    if (attachedWin) {
      attachedWin.removeEventListener('afterprint', cleanup);
      window.removeEventListener('afterprint', cleanup);
      attachedWin = null;
    }
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  try {
    const iframeWin = iframe.contentWindow;
    const iframeDoc = iframe.contentDocument || iframeWin?.document;

    if (!iframeWin || !iframeDoc || typeof iframeWin.print !== 'function') {
      cleanup();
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

    clonedSheet
      .querySelectorAll('.no-print, .a4-mm-ruler, .a4-physical-page-divider, .a4-page-break-guide')
      .forEach((node) => node.remove());

    const adoptedSheet =
      typeof iframeDoc.importNode === 'function'
        ? (iframeDoc.importNode(clonedSheet, true) as HTMLElement)
        : clonedSheet;

    const effectiveInkSafe =
      inkSafePrint !== undefined
        ? Boolean(inkSafePrint)
        : adoptedSheet.getAttribute('data-print-ink-safe') === 'true';
    if (effectiveInkSafe) {
      adoptedSheet.setAttribute('data-print-ink-safe', 'true');
      iframeDoc.documentElement.setAttribute('data-print-ink-safe', 'true');
    } else {
      adoptedSheet.setAttribute('data-print-ink-safe', 'false');
      iframeDoc.documentElement.removeAttribute('data-print-ink-safe');
    }

    sanitizeClonedTextNodes(adoptedSheet, iframeDoc);
    iframeDoc.body.appendChild(adoptedSheet);

    const fontStylesMissing = (await Promise.all(linkWaiters)).some(Boolean);
    // Force the inserted sheet to lay out before asking this frame about its font loads.
    adoptedSheet.getBoundingClientRect();
    const frameFontTimedOut = await waitForDocumentFonts(iframeDoc, fontTimeoutMs);
    fontTimedOut ||= fontStylesMissing || frameFontTimedOut;
    if (fontTimedOut) removeRemoteFontOverrides(iframeDoc, adoptedSheet);
    if (rebalanceClonedSheet) {
      rebalanceClonedSheet(adoptedSheet);
    } else {
      applyDomPaginationPass(adoptedSheet, A4_HEIGHT_MM * DEFAULT_PX_PER_MM);
    }

    attachedWin = iframeWin;
    iframeWin.addEventListener('afterprint', cleanup);
    window.addEventListener('afterprint', cleanup);
    fallbackTimer = setTimeout(cleanup, FALLBACK_CLEANUP_MS);

    try {
      iframeWin.focus();
      iframeWin.print();
    } catch {
      cleanup();
      return { usedIframe: false, fontTimedOut };
    }

    return { usedIframe: true, fontTimedOut };
  } catch (err) {
    cleanup();
    throw err;
  }
}
