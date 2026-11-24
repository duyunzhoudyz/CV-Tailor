import { resolveFontStack } from './designTokens';

export const R2_FONT_CONFIG_KEY = 'rmp_r2_font_config_v1';
export const R2_FONT_TIMEOUT_MS = 2500;

export const R2_FONT_PACKS = [
  {
    id: 'noto-sans-sc', labelZh: '思源黑体', labelEn: 'Noto Sans SC', cssFamily: 'Noto Sans SC',
    cssPath: '/fonts/noto-sans-sc/result.css', fallbackStack: resolveFontStack('modern-sans', 'sans'), category: 'sans',
  },
  {
    id: 'noto-serif-sc', labelZh: '思源宋体', labelEn: 'Noto Serif SC', cssFamily: 'Noto Serif SC',
    cssPath: '/fonts/noto-serif-sc/result.css', fallbackStack: resolveFontStack('classic-serif', 'serif'), category: 'serif',
  },
  {
    id: 'lxgw-wenkai', labelZh: '霞鹜文楷', labelEn: 'LXGW WenKai', cssFamily: 'LXGW WenKai',
    cssPath: '/fonts/lxgw-wenkai/result.css', fallbackStack: resolveFontStack('kaiti-scholar', 'serif'), category: 'serif',
  },
  {
    id: 'inter-latin', labelZh: 'Inter 拉丁正文', labelEn: 'Inter Latin', cssFamily: 'Inter',
    cssPath: '/fonts/inter-latin/result.css', fallbackStack: resolveFontStack('neo-grotesk', 'sans'), category: 'latin',
  },
] as const;

export type R2FontPackId = (typeof R2_FONT_PACKS)[number]['id'];
export type R2FontLoadResult = {
  status: 'fallback' | 'loaded' | 'disabled';
  effectiveFontFamily: string;
  packId?: R2FontPackId;
  reason?: 'unconfigured' | 'invalid-base-url' | 'unknown-pack' | 'unavailable' | 'offline'
    | 'stylesheet-error' | 'font-unavailable' | 'timeout' | 'unloaded';
};

/** Accept an HTTPS origin or path prefix. Plain HTTP is available only on localhost in development. */
export function normalizeR2FontBaseUrl(value: string): string | null {
  const input = value.trim();
  if (!/^https?:\/\/[^/]/i.test(input) || /[\\\s\x00-\x1F\x7F?#]/.test(input)) return null;
  try {
    const url = new URL(input);
    if (url.username || url.password) return null;
    if (url.protocol !== 'https:' && !(import.meta.env.DEV && url.hostname === 'localhost')) return null;
    return url.href.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function getR2FontBaseUrl(): string {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(R2_FONT_CONFIG_KEY) ?? 'null');
    if (stored === '') return '';
    if (typeof stored === 'string') {
      const normalized = normalizeR2FontBaseUrl(stored);
      if (normalized) return normalized;
    }
  } catch {
    // The build-time default still works when browser storage is unavailable.
  }
  return normalizeR2FontBaseUrl(import.meta.env.VITE_R2_FONT_BASE_URL ?? '') ?? '';
}

/** An empty value explicitly opts out of remote fonts, even when a build-time default exists. */
export function setR2FontBaseUrl(baseUrl: string): boolean {
  const value = baseUrl.trim() ? normalizeR2FontBaseUrl(baseUrl) : '';
  if (value === null) return false;
  try {
    const previous = getR2FontBaseUrl();
    localStorage.setItem(R2_FONT_CONFIG_KEY, JSON.stringify(value));
    if (value !== previous) unloadAllR2FontPacks();
    return true;
  } catch {
    return false;
  }
}

interface FontRequest {
  href: string;
  link: HTMLLinkElement;
  promise: Promise<R2FontLoadResult>;
  result?: R2FontLoadResult;
  cancel: () => void;
}

const requests = new Map<R2FontPackId, FontRequest>();
export const R2_FONT_LINK_SELECTOR = 'link[data-r2-font-pack]';

function withRemoteFamily(cssFamily: string, baseStack: string): string {
  const family = `"${cssFamily}"`;
  if (baseStack === family || baseStack.startsWith(`${family},`)) return baseStack;
  return `${family}, ${baseStack}`;
}

export function loadR2FontPack(
  packId: string,
  baseUrl = getR2FontBaseUrl(),
  options: { timeoutMs?: number } = {},
): Promise<R2FontLoadResult> {
  const pack = R2_FONT_PACKS.find(({ id }) => id === packId);
  const fallback = (
    reason: NonNullable<R2FontLoadResult['reason']>,
    status: 'fallback' | 'disabled' = 'fallback',
  ): R2FontLoadResult => ({ status, packId: pack?.id, effectiveFontFamily: pack?.fallbackStack ?? resolveFontStack(undefined, 'sans'), reason });

  const base = normalizeR2FontBaseUrl(baseUrl);
  const href = pack && base ? base + pack.cssPath : undefined;
  const existing = pack && requests.get(pack.id);
  const retained = existing && existing.href === href && existing.link.isConnected ? existing.link : undefined;
  clearInactiveFontPacks(retained);
  if (retained && existing) return existing.promise;

  if (!pack) return Promise.resolve(fallback('unknown-pack'));
  if (!baseUrl.trim()) return Promise.resolve(fallback('unconfigured', 'disabled'));
  if (!href) return Promise.resolve(fallback('invalid-base-url'));
  if (typeof document === 'undefined' || typeof document.fonts?.load !== 'function') {
    return Promise.resolve(fallback('unavailable'));
  }

  if (navigator.onLine === false) return Promise.resolve(fallback('offline'));

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  link.referrerPolicy = 'no-referrer';
  link.dataset.r2FontPack = pack.id;

  const stylesheet = new Promise<boolean>((resolve) => {
    link.onload = () => resolve(true);
    link.onerror = () => resolve(false);
    try {
      document.head.append(link);
    } catch {
      resolve(false);
    }
  });
  const stylesheetAndFont = stylesheet.then(async (loaded): Promise<R2FontLoadResult> => {
    if (!loaded) return fallback('stylesheet-error');
    try {
      // The probe touches only the slice covering this character. Other slices load as rendered.
      const faces = await document.fonts.load(`16px "${pack.cssFamily}"`, pack.category === 'latin' ? 'A' : '简');
      if (faces.length === 0) return fallback('font-unavailable');
      return { status: 'loaded', packId: pack.id, effectiveFontFamily: withRemoteFamily(pack.cssFamily, pack.fallbackStack) };
    } catch {
      return fallback('font-unavailable');
    }
  });

  const cancellation = new AbortController();
  let timer: number;
  const { timeoutMs = R2_FONT_TIMEOUT_MS } = options;
  const deadline = new Promise<R2FontLoadResult>((resolve) => {
    timer = window.setTimeout(() => resolve(fallback('timeout')), Number.isFinite(timeoutMs) && timeoutMs >= 0 ? timeoutMs : R2_FONT_TIMEOUT_MS);
    cancellation.signal.addEventListener('abort', () => resolve(fallback('unloaded')), { once: true });
  });
  const promise = Promise.race([stylesheetAndFont, deadline]).then((result) => {
    clearTimeout(timer);
    link.onload = null;
    link.onerror = null;
    const request = requests.get(pack.id);
    if (result.status === 'loaded' && request?.link === link && link.isConnected) {
      request.result = result;
      return result;
    }
    link.remove();
    if (request?.link === link) requests.delete(pack.id);
    if (result.status === 'loaded') return fallback('unloaded');
    return result;
  });
  requests.set(pack.id, {
    href, link, promise,
    cancel() {
      link.remove();
      cancellation.abort();
    },
  });
  return promise;
}

export function unloadAllR2FontPacks(): void {
  clearInactiveFontPacks();
}

function clearInactiveFontPacks(retained?: HTMLLinkElement): void {
  for (const [id, request] of requests) {
    if (request.link === retained) continue;
    request.cancel();
    requests.delete(id);
  }
  if (typeof document !== 'undefined') {
    document.head.querySelectorAll(R2_FONT_LINK_SELECTOR).forEach((link) => {
      if (link !== retained) link.remove();
    });
  }
}

export function resolveEffectiveFontFamily(
  baseStack: string,
  activePackId?: string | null,
  loadedState?: R2FontLoadResult | null,
): string {
  if (loadedState?.status === 'loaded' && loadedState.packId && loadedState.packId === activePackId) {
    const request = requests.get(loadedState.packId);
    if (!request?.link.isConnected || request.result !== loadedState) return baseStack;
    const pack = R2_FONT_PACKS.find(({ id }) => id === activePackId);
    if (pack) return withRemoteFamily(pack.cssFamily, baseStack);
  }
  return baseStack;
}
