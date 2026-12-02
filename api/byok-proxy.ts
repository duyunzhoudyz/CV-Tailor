/**
 * Vercel Serverless Function: /api/byok-proxy
 * Zero-log CORS relay for BYOK gateways that reject browser OPTIONS preflight.
 * Strictly blocks private/metadata IPs (IPv4 + IPv6 SSRF protection), blocks 3xx redirects,
 * rejects query/hash path smuggling, and never logs API keys or request payloads.
 */

import { Resolver } from 'node:dns/promises';
import { once } from 'node:events';
import https from 'node:https';
import { isIP } from 'node:net';
import { Readable } from 'node:stream';
import {
  clientIp, createRateLimiter, readApiJson, requestHeader, sendJson,
  type ApiRequest, type RateLimitPolicy,
} from './_http';

export const ALLOWED_PROXY_PATHS: ReadonlySet<string> = new Set([
  '/models', '/chat/completions', '/responses', '/messages',
  '/api/tags', '/api/chat', '/api/generate', '/v1beta/models',
]);
export const ALLOWED_PROXY_METHODS = new Set(['GET', 'POST']);
export const MAX_PROXY_RESPONSE_BYTES = 4 * 1024 * 1024;
const DNS_LOOKUP_TIMEOUT_MS = 5_000;
const MAX_IN_FLIGHT_REQUESTS = 16;
let inFlightRequests = 0;
const GEMINI_ACTION = /^\/v1beta\/models\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}:(generateContent|streamGenerateContent)(\?alt=sse)?$/;
const AUTH_HEADERS = ['authorization', 'x-api-key', 'anthropic-version', 'anthropic-beta', 'x-goog-api-key'] as const;
const checkProxyRate = createRateLimiter('byok', { maxRequests: 60, windowMs: 60_000 });

export type ProxyDnsLookupFn = (
  hostname: string,
  options: { all: true }
) => Promise<Array<{ address: string; family: number }>>;

export interface ProxyHandlerDeps {
  fetchImpl?: typeof fetch;
  lookupImpl?: ProxyDnsLookupFn;
  allowLocalhost?: boolean;
  maxResponseBytes?: number;
  allowMissingOrigin?: boolean;
  development?: boolean;
  rateLimit?: RateLimitPolicy;
  env?: NodeJS.ProcessEnv;
}

function parseIpv4Part(part: string): number | null {
  if (!part) return null;
  if (/^0x[0-9a-f]+$/i.test(part)) {
    const n = Number.parseInt(part.slice(2), 16);
    return Number.isSafeInteger(n) ? n : null;
  }
  if (/^0[0-7]+$/.test(part)) {
    const n = Number.parseInt(part, 8);
    return Number.isSafeInteger(n) ? n : null;
  }
  if (/^(?:0|[1-9][0-9]*)$/.test(part)) {
    const n = Number.parseInt(part, 10);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

/**
 * Parses standard dotted-quad as well as non-standard IPv4 forms (octal, hex,
 * pure 32-bit integer, shorthand like 127.1) into an unsigned 32-bit integer.
 */
function parseFlexibleIpv4(host: string): { ip: number | null; suspiciousNumeric: boolean } {
  const parts = host.split('.');
  if (parts.length < 1 || parts.length > 4) {
    return { ip: null, suspiciousNumeric: false };
  }
  const allLookNumeric = parts.every((p) => /^(?:0x[0-9a-f]+|[0-9]+)$/i.test(p));
  if (!allLookNumeric) {
    return { ip: null, suspiciousNumeric: false };
  }

  const nums: number[] = [];
  for (const part of parts) {
    const parsed = parseIpv4Part(part);
    if (parsed === null || parsed < 0 || parsed > 0xffffffff) {
      return { ip: null, suspiciousNumeric: true };
    }
    nums.push(parsed);
  }

  let ip: number;
  if (nums.length === 1) {
    ip = nums[0] >>> 0;
  } else if (nums.length === 2) {
    if (nums[0] > 0xff || nums[1] > 0xffffff) return { ip: null, suspiciousNumeric: true };
    ip = ((nums[0] << 24) | nums[1]) >>> 0;
  } else if (nums.length === 3) {
    if (nums[0] > 0xff || nums[1] > 0xff || nums[2] > 0xffff) {
      return { ip: null, suspiciousNumeric: true };
    }
    ip = ((nums[0] << 24) | (nums[1] << 16) | nums[2]) >>> 0;
  } else {
    if (nums.some((n) => n > 0xff)) return { ip: null, suspiciousNumeric: true };
    ip = ((nums[0] << 24) | (nums[1] << 16) | (nums[2] << 8) | nums[3]) >>> 0;
  }

  return { ip, suspiciousNumeric: false };
}

function isBlockedIpv4Uint32(ip: number, allowLocalhost: boolean): boolean {
  const a = (ip >>> 24) & 0xff;
  const b = (ip >>> 16) & 0xff;
  const c = (ip >>> 8) & 0xff;
  const d = ip & 0xff;

  if (a === 127) {
    return !(allowLocalhost && b === 0 && c === 0 && d === 1);
  }
  // 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10 (CGNAT), 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 0 || a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12, 192.0.0.0/24, 192.168.0.0/16, 198.18.0.0/15, >= 224.0.0.0 (multicast/reserved)
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && c === 0) return true;
  if (a === 192 && b === 0 && c === 2) return true;
  if (a === 192 && b === 88 && c === 99) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function parseIpv6Groups(host: string): number[] | null {
  if (!host.includes(':')) return null;
  let normalized = host;

  // Handle embedded dotted IPv4 tail (e.g. ::ffff:127.0.0.1 or ::127.0.0.1)
  const lastColon = normalized.lastIndexOf(':');
  const tail = normalized.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = parseFlexibleIpv4(tail);
    if (v4.ip === null) return null;
    const hi = ((v4.ip >>> 16) & 0xffff).toString(16);
    const lo = (v4.ip & 0xffff).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = normalized.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseSegment = (seg: string): number[] | null => {
    if (!seg) return [];
    const items = seg.split(':');
    const out: number[] = [];
    for (const item of items) {
      if (!/^[0-9a-f]{1,4}$/i.test(item)) return null;
      out.push(Number.parseInt(item, 16));
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSegment(doubleColonParts[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSegment(doubleColonParts[0]);
  const right = parseSegment(doubleColonParts[1]);
  if (!left || !right || left.length + right.length >= 8) return null;
  const zeros = new Array<number>(8 - left.length - right.length).fill(0);
  return [...left, ...zeros, ...right];
}

export function isBlockedProxyHost(hostname: string, allowLocalhost = false): boolean {
  const raw = hostname.trim().toLowerCase();
  const unwrapped = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw;
  // Strip IPv6 zone identifier and trailing FQDN dot
  const lower = unwrapped.split('%')[0].replace(/\.+$/, '');

  if (!lower) return true;
  if (
    lower === 'metadata.goog' ||
    lower === 'metadata.google.internal' ||
    lower.endsWith('.metadata.goog') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.local') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }
  if (lower === 'ip6-localhost' || lower === 'ip6-loopback') {
    return !allowLocalhost;
  }
  if (lower === 'localhost') {
    return !allowLocalhost;
  }

  // IPv6 check (handles ::, ::1, fc00::/7, fe80::/10, ::ffff:127.0.0.1, ::ffff:7f00:1, NAT64)
  if (lower.includes(':')) {
    const groups = parseIpv6Groups(lower);
    if (!groups) return true;

    const allZero = groups.every((g) => g === 0);
    if (allZero) return true;

    const isLoopback = groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1;
    if (isLoopback) return !allowLocalhost;

    // ULA fc00::/7, link-local fe80::/10, site-local fec0::/10, multicast ff00::/8
    if ((groups[0] & 0xfe00) === 0xfc00) return true;
    if ((groups[0] & 0xffc0) === 0xfe80) return true;
    if ((groups[0] & 0xffc0) === 0xfec0) return true;
    if ((groups[0] & 0xff00) === 0xff00) return true;

    // Block IPv4-mapped IPv6 (::ffff:0:0/96), SIIT (::ffff:0:0:0/96), and RFC 8215 local-use NAT64 (64:ff9b:1::/48)
    const isIpv4Mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
    if (isIpv4Mapped) return true;

    const isSiit =
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0xffff &&
      groups[5] === 0;
    if (isSiit) return true;

    const isLocalNat64 = groups[0] === 0x0064 && groups[1] === 0xff9b && groups[2] === 0x0001;
    if (isLocalNat64) return true;

    // 6to4 (2002::/16): extract 32-bit embedded IPv4 from groups[1] and groups[2]
    if (groups[0] === 0x2002) {
      const embedded6to4 = ((groups[1] << 16) | groups[2]) >>> 0;
      return isBlockedIpv4Uint32(embedded6to4, allowLocalhost);
    }

    // Inspect IPv4-compatible (::/96) and well-known NAT64 (64:ff9b::/96) embedded IPv4
    const isIpv4Compat = groups.slice(0, 6).every((g) => g === 0);
    const isWellKnownNat64 =
      groups[0] === 0x0064 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0);
    if (isIpv4Compat || isWellKnownNat64) {
      const embeddedIp = ((groups[6] << 16) | groups[7]) >>> 0;
      return isBlockedIpv4Uint32(embeddedIp, allowLocalhost);
    }
    // Only global unicast; exclude special service, Teredo, and documentation blocks.
    return (groups[0] & 0xe000) !== 0x2000 ||
      (groups[0] === 0x2001 && (groups[1] < 0x0200 || groups[1] === 0x0db8)) ||
      (groups[0] & 0xfff0) === 0x3ff0;
  }

  // IPv4 check (dotted, octal, hex, decimal integer, shorthand)
  const v4 = parseFlexibleIpv4(lower);
  if (v4.suspiciousNumeric) return true;
  if (v4.ip !== null) {
    return isBlockedIpv4Uint32(v4.ip, allowLocalhost);
  }

  return false;
}

function isIpLiteral(hostname: string): boolean {
  const raw = hostname.trim().toLowerCase();
  const unwrapped = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw;
  const lower = unwrapped.split('%')[0].replace(/\.+$/, '');
  if (!lower) return false;
  if (lower.includes(':')) {
    return parseIpv6Groups(lower) !== null;
  }
  const v4 = parseFlexibleIpv4(lower);
  return v4.ip !== null;
}

function allowMissingDnsRecord(error: NodeJS.ErrnoException): string[] {
  if (error.code === 'ENODATA' || error.code === 'ENOTFOUND') return [];
  throw error;
}

export async function resolveAndVerifyProxyHost(
  hostname: string,
  options?: { allowLocalhost?: boolean; lookupImpl?: ProxyDnsLookupFn; signal?: AbortSignal }
): Promise<{ ok: true; addresses: string[] } | { ok: false; status: number; error: string }> {
  const allowLocalhost = Boolean(options?.allowLocalhost);
  const raw = hostname.trim().toLowerCase();
  const unwrapped = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw;
  const normalized = unwrapped.split('%')[0].replace(/\.+$/, '');

  if (!normalized || isBlockedProxyHost(normalized, allowLocalhost)) {
    return { ok: false, status: 403, error: '目标域名解析到内网或受保护地址，已拦截' };
  }

  // Pure IP literals were already validated synchronously by isBlockedProxyHost above.
  if (isIP(normalized)) {
    return { ok: true, addresses: [normalized] };
  }
  if (isIpLiteral(normalized)) {
    return { ok: false, status: 403, error: '不允许非标准形式的 IP 地址' };
  }

  const { signal } = options ?? {};
  const dnsTimeout = { ok: false, status: 504, error: '目标域名 DNS 解析超时或已中止' } as const;
  if (signal?.aborted) return dnsTimeout;
  let resolver: Resolver | undefined;
  let cancelled = false;
  let cancel!: () => void;
  const cancellation = new Promise<never>((_, reject) => {
    cancel = () => {
      cancelled = true;
      reject(new Error(dnsTimeout.error));
    };
  });
  const timer = setTimeout(cancel, DNS_LOOKUP_TIMEOUT_MS);
  signal?.addEventListener('abort', cancel, { once: true });

  let records: Array<{ address: string; family: number }>;
  try {
    const lookup = Promise.resolve().then(async () => {
      signal?.throwIfAborted();
      if (options?.lookupImpl) return options.lookupImpl(normalized, { all: true });
      resolver = new Resolver({ timeout: DNS_LOOKUP_TIMEOUT_MS, tries: 1 });
      const [ipv4, ipv6] = await Promise.all([
        resolver.resolve4(normalized).catch(allowMissingDnsRecord),
        resolver.resolve6(normalized).catch(allowMissingDnsRecord),
      ]);
      return [...ipv4.map((address) => ({ address, family: 4 })), ...ipv6.map((address) => ({ address, family: 6 }))];
    });
    records = await Promise.race([lookup, cancellation]);
  } catch {
    return cancelled ? dnsTimeout : { ok: false, status: 502, error: '目标域名 DNS 解析失败' };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
    resolver?.cancel();
  }

  if (!Array.isArray(records) || records.length === 0) {
    return { ok: false, status: 403, error: '目标域名解析到内网或受保护地址，已拦截' };
  }

  const addresses: string[] = [];
  for (const rec of records) {
    const addr = String(rec?.address || '').trim();
    if (!isIP(addr) || isBlockedProxyHost(addr, allowLocalhost)) {
      return { ok: false, status: 403, error: '目标域名解析到内网或受保护地址，已拦截' };
    }
    addresses.push(addr);
  }

  return { ok: true, addresses };
}

export async function readBoundedResponseBytes(
  upstreamRes: Response,
  maxBytes = MAX_PROXY_RESPONSE_BYTES
): Promise<{ ok: true; bytes: Buffer } | { ok: false; status: number; error: string }> {
  const limit = Math.max(1, Math.floor(maxBytes));
  const contentLengthHeader = upstreamRes.headers?.get?.('content-length');
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > limit) {
      await upstreamRes.body?.cancel?.().catch(() => {});
      return { ok: false, status: 502, error: '上游响应体积超过代理上限，已拒收' };
    }
  }

  if (upstreamRes.body && typeof upstreamRes.body.getReader === 'function') {
    const reader = upstreamRes.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > limit) {
            await reader.cancel().catch(() => {});
            return { ok: false, status: 502, error: '上游响应体积超过代理上限，已拒收' };
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }

    return { ok: true, bytes: Buffer.concat(chunks, totalBytes) };
  }

  const bytes = Buffer.from(await upstreamRes.arrayBuffer());
  if (bytes.length > limit) {
    return { ok: false, status: 502, error: '上游响应体积超过代理上限，已拒收' };
  }
  return { ok: true, bytes };
}

export async function pipeBoundedSseResponse(
  upstreamRes: Response,
  res: any,
  options?: { maxBytes?: number; isClientAborted?: () => boolean; signal?: AbortSignal; contentType?: string }
): Promise<{ totalBytes: number; truncated: boolean; aborted: boolean }> {
  const limit = Math.max(1, Math.floor(options?.maxBytes ?? MAX_PROXY_RESPONSE_BYTES));
  const checkAborted = () =>
    Boolean(options?.isClientAborted?.() || res.writableEnded || res.destroyed);

  res.setHeader?.('Content-Type', options?.contentType ?? 'text/event-stream; charset=utf-8');
  res.setHeader?.('Cache-Control', 'no-store, no-cache, no-transform');
  res.setHeader?.('Connection', 'keep-alive');
  res.setHeader?.('X-Accel-Buffering', 'no');
  if (typeof res.status === 'function') {
    res.status(upstreamRes.status);
  } else {
    res.statusCode = upstreamRes.status;
  }

  let totalBytes = 0;
  let truncated = false;
  let aborted = false;

  if (upstreamRes.body && typeof upstreamRes.body.getReader === 'function') {
    const reader = upstreamRes.body.getReader();
    try {
      while (true) {
        if (checkAborted()) {
          aborted = true;
          await reader.cancel().catch(() => {});
          break;
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        if (checkAborted()) {
          aborted = true;
          await reader.cancel().catch(() => {});
          break;
        }

        totalBytes += value.byteLength;
        if (totalBytes > limit) {
          truncated = true;
          await reader.cancel().catch(() => {});
          break;
        }

        if (res.write?.(Buffer.from(value.buffer, value.byteOffset, value.byteLength)) === false) {
          await once(res, 'drain', { signal: options?.signal });
        }
        if (typeof res.flush === 'function') {
          res.flush();
        }
      }
    } finally {
      reader.releaseLock();
    }
  } else {
    const text = await upstreamRes.text();
    const bytes = Buffer.byteLength(text, 'utf8');
    if (bytes <= limit && !checkAborted()) {
      totalBytes = bytes;
      if (typeof res.write === 'function') {
        res.write(text);
      }
    } else if (bytes > limit) {
      truncated = true;
    }
  }

  if (truncated && typeof res.destroy === 'function' && res.headersSent) {
    res.destroy();
  } else if (!truncated && !res.writableEnded && typeof res.end === 'function') {
    res.end();
  }
  return { totalBytes, truncated, aborted };
}

export function isStreamProxyRequest(body: Record<string, unknown>): boolean {
  if (body.stream === true) return true;
  if (body.payload && typeof body.payload === 'object') {
    return (body.payload as Record<string, unknown>).stream === true;
  }
  return false;
}

export function isEventStreamContentType(contentType: string | null | undefined): boolean {
  return typeof contentType === 'string' && contentType.toLowerCase().includes('text/event-stream');
}

function isNdjson(contentType: string): boolean {
  return /^(application\/(?:x-)?ndjson)(?:;|$)/i.test(contentType);
}

export function validateProxyTarget(
  rawBaseUrl: string,
  rawPath: string,
  options?: { allowLocalhost?: boolean; development?: boolean }
): { ok: true; url: URL } | { ok: false; status: number; error: string; code?: 'HTTPS_REQUIRED' } {
  const targetBaseUrl = String(rawBaseUrl || '').trim().replace(/\/+$/, '');
  const targetPath = String(rawPath || '').trim();

  const gemini = GEMINI_ACTION.exec(targetPath);
  if (!targetBaseUrl || (!ALLOWED_PROXY_PATHS.has(targetPath) && !gemini) ||
      (gemini?.[2] && gemini[1] !== 'streamGenerateContent')) {
    return { ok: false, status: 400, error: '非法的代理目标地址或接口路径' };
  }
  if (/[\x00-\x20\x7f\s\\]/.test(targetBaseUrl) || !/^https?:\/\/[^/]/i.test(targetBaseUrl)) {
    return { ok: false, status: 400, error: 'Base URL 包含非法空白或转义字符' };
  }

  let baseParsed: URL;
  try {
    baseParsed = new URL(targetBaseUrl);
  } catch {
    return { ok: false, status: 400, error: 'Base URL 格式无效' };
  }

  if (
    /[%?#]/.test(targetBaseUrl) ||
    baseParsed.username ||
    baseParsed.password ||
    /^https?:\/\/[^/?#]*@/i.test(targetBaseUrl) ||
    /\/\.{1,2}(?:\/|$)/.test(targetBaseUrl.slice(targetBaseUrl.indexOf('://') + 3))
  ) {
    return { ok: false, status: 400, error: 'Base URL 不允许携带查询参数、锚点或内嵌凭据' };
  }

  // Check both raw host token (before WHATWG normalization) and parsed hostname
  const rawAuthorityMatch = targetBaseUrl.match(/^https?:\/\/(\[[^\]]+\]|[^/:?#]+)/i);
  const rawHost = rawAuthorityMatch ? rawAuthorityMatch[1] : baseParsed.hostname;
  if (
    isBlockedProxyHost(rawHost, options?.allowLocalhost) ||
    isBlockedProxyHost(baseParsed.hostname, options?.allowLocalhost)
  ) {
    return { ok: false, status: 403, error: '禁止代理访问内网或元数据地址' };
  }
  if (baseParsed.protocol !== 'https:') {
    return { ok: false, status: 400, code: 'HTTPS_REQUIRED', error: '云中继仅允许 HTTPS 上游，请改用 HTTPS Base URL。' };
  }
  // The URL parser removes an explicit default :443 port.
  if (baseParsed.port && options?.development !== true) {
    return { ok: false, status: 403, error: '云中继仅允许公网 HTTPS 默认端口 443。' };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(`${targetBaseUrl}${targetPath}`);
  } catch {
    return { ok: false, status: 400, error: '代理目标地址无效' };
  }

  if (
    parsedUrl.origin !== baseParsed.origin ||
    parsedUrl.search !== (gemini?.[2] ?? '') ||
    parsedUrl.hash !== '' ||
    parsedUrl.pathname !== `${baseParsed.pathname.replace(/\/$/, '')}${targetPath.split('?')[0]}`
  ) {
    return { ok: false, status: 400, error: '目标路径未通过白名单校验' };
  }

  return { ok: true, url: parsedUrl };
}

function allowedBrowserOrigin(req: ApiRequest, deps?: ProxyHandlerDeps): string | null {
  const origin = requestHeader(req, 'origin');
  const referer = requestHeader(req, 'referer');
  const fetchSite = requestHeader(req, 'sec-fetch-site');
  if (!origin && !referer) return fetchSite === 'same-origin' || (deps?.allowMissingOrigin && !fetchSite) ? '' : null;
  try {
    const source = new URL(origin || referer);
    if (!/^https?:$/.test(source.protocol) || source.username || source.password ||
        (origin && origin !== source.origin)) return null;

    const trustForwarded = process.env.VERCEL === '1' || process.env.BYOK_PROXY_TRUST_FORWARDED_HOST === 'true';
    const host = (trustForwarded && requestHeader(req, 'x-forwarded-host')) || requestHeader(req, 'host');
    const forwardedProto = trustForwarded && requestHeader(req, 'x-forwarded-proto');
    const secureSocket = process.env.VERCEL === '1' || req.socket?.encrypted;
    const scheme = forwardedProto === 'https' || forwardedProto === 'http' ? `${forwardedProto}:`
      : secureSocket ? 'https:' : 'http:';
    const sameOrigin = host && source.origin === `${scheme}//${host.toLowerCase()}`;
    const localDev = deps?.development !== false && process.env.NODE_ENV === 'development' && process.env.CI !== 'true' &&
      process.env.VERCEL !== '1' && ['localhost', '127.0.0.1', '[::1]'].includes(source.hostname);
    const allowlist = ((deps?.env ?? process.env).BYOK_PROXY_ALLOWED_ORIGINS ?? '').split(',').map((entry) => entry.trim());
    return sameOrigin || localDev || allowlist.includes(source.origin) ? origin : null;
  } catch {
    return null;
  }
}

function fetchPinned(
  url: URL,
  addresses: string[],
  options: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal }
): Promise<Response> {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const approved = addresses.map((address) => ({ address, family: isIP(address) }));
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: options.method,
      headers: {
        ...options.headers,
        'Accept-Encoding': 'identity',
        ...(options.body === undefined ? {} : { 'Content-Length': Buffer.byteLength(options.body) }),
      },
      agent: false,
      signal: options.signal,
      // Keep the URL host for Host, certificate verification and SNI; never resolve it again.
      lookup(_host, opts, callback) {
        if (opts.all) callback(null, approved);
        else callback(null, approved[0].address, approved[0].family);
      },
      ...(!isIP(hostname) ? { servername: hostname } : {}),
    }, (incoming) => {
      const status = incoming.statusCode ?? 502;
      const headers = new Headers();
      for (const name of ['content-type', 'content-length']) {
        const value = incoming.headers[name];
        if (typeof value === 'string') headers.set(name, value);
      }
      if (status < 200 || status > 599 || (incoming.headers['content-encoding'] && incoming.headers['content-encoding'] !== 'identity')) {
        incoming.destroy();
        reject(new Error('Invalid upstream response'));
        return;
      }
      if ([204, 205, 304].includes(status)) {
        incoming.resume();
        resolve(new Response(null, { status, headers }));
      } else {
        const body = Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
        resolve(new Response(body, { status, headers }));
      }
    });
    req.on('error', reject);
    req.end(options.body);
  });
}

export default async function handler(req: ApiRequest, res: any, deps?: ProxyHandlerDeps) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Vary', 'Origin');
  const origin = allowedBrowserOrigin(req, deps);
  if (origin === null) {
    sendJson(res, 403, { error: '请求来源不受信任' });
    return;
  }
  if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }
  if (inFlightRequests >= MAX_IN_FLIGHT_REQUESTS) {
    res.setHeader('Retry-After', '1');
    sendJson(res, 503, { error: '代理正在处理较多请求，请稍后重试' });
    return;
  }
  inFlightRequests++;

  const controller = new AbortController();
  const { signal } = controller;
  const abort = () => controller.abort();
  const onClose = () => { if (!res.writableEnded) abort(); };
  const timer = setTimeout(abort, 90_000);
  try {
    req.on?.('aborted', abort);
    res.on?.('close', onClose);
    if (req.aborted || res.destroyed) abort();
    signal.throwIfAborted();
    const retryAfter = await checkProxyRate(clientIp(req), false, deps?.rateLimit, deps?.env);
    if (retryAfter) {
      res.setHeader('Retry-After', String(retryAfter));
      sendJson(res, 429, { error: '代理请求过于频繁，请稍后重试' });
      return;
    }

    const body = await readApiJson(req, 4 * 1024 * 1024, signal);
    signal.throwIfAborted();
    if (!body || typeof body.baseUrl !== 'string' || typeof body.path !== 'string') {
      sendJson(res, 400, { error: '代理请求必须指定有效的 Base URL 和路径' });
      return;
    }
    const method = String(body.method || 'POST').trim().toUpperCase();
    const readOnly = ['/models', '/v1beta/models', '/api/tags'].includes(body.path.trim());
    if (!ALLOWED_PROXY_METHODS.has(method) || (method === 'GET') !== readOnly) {
      sendJson(res, 400, { error: '目标接口不支持该请求方法' });
      return;
    }
    const validation = validateProxyTarget(body.baseUrl, body.path, deps);
    if (!validation.ok) {
      sendJson(res, validation.status, { error: validation.error, ...(validation.code ? { code: validation.code } : {}) });
      return;
    }
    const { url } = validation;
    const wantsStream = isStreamProxyRequest(body) || url.pathname.endsWith(':streamGenerateContent');
    const headers: Record<string, string> = {
      Accept: wantsStream ? 'text/event-stream, application/json' : 'application/json',
    };
    if (method === 'POST') headers['Content-Type'] = 'application/json';
    if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
      headers.authorization = `Bearer ${body.apiKey.trim()}`;
    }
    if (body.headers && typeof body.headers === 'object') {
      for (const [key, value] of Object.entries(body.headers)) {
        const name = key.toLowerCase();
        if (AUTH_HEADERS.some((header) => header === name) && typeof value === 'string') headers[name] = value;
      }
    }
    if (Object.values(headers).some((value) => !/^[\x20-\x7e]{0,4096}$/.test(value))) {
      sendJson(res, 400, { error: '代理鉴权请求头无效' });
      return;
    }

    const dnsCheck = await resolveAndVerifyProxyHost(url.hostname, { ...deps, signal });
    signal.throwIfAborted();
    if (!dnsCheck.ok) {
      sendJson(res, dnsCheck.status, { error: dnsCheck.error });
      return;
    }
    const outbound = { method, headers, body: method === 'POST' ? JSON.stringify(body.payload ?? {}) : undefined, signal };
    const upstream = deps?.fetchImpl
      ? await deps.fetchImpl(url.toString(), { ...outbound, redirect: 'manual' })
      : await fetchPinned(url, dnsCheck.addresses, outbound);
    if (upstream.status >= 300 && upstream.status < 400) {
      await upstream.body?.cancel().catch(() => {});
      sendJson(res, 403, { error: '代理禁止上游重定向，请填写最终直连 Base URL' });
      return;
    }

    const upstreamType = upstream.headers?.get?.('content-type') || '';
    const ndjson = isNdjson(upstreamType);
    const sse = isEventStreamContentType(upstreamType);
    if (wantsStream && (sse || ndjson)) {
      const { truncated } = await pipeBoundedSseResponse(upstream, res, {
        maxBytes: deps?.maxResponseBytes,
        isClientAborted: () => signal.aborted,
        signal,
        contentType: ndjson ? 'application/x-ndjson; charset=utf-8' : undefined,
      });
      if (truncated) {
        if (!res.headersSent && !res.destroyed) sendJson(res, 502, { error: '上游响应体积超过代理上限，已拒收' });
        abort();
      }
      return;
    }

    const result = await readBoundedResponseBytes(upstream, deps?.maxResponseBytes);
    if (!result.ok) {
      sendJson(res, result.status, { error: result.error });
      return;
    }
    const safeType = !upstreamType || /^application\/json(?:;|$)/i.test(upstreamType)
      ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8';
    res.setHeader('Content-Type', safeType);
    if (typeof res.status === 'function') res.status(upstream.status).send(result.bytes);
    else {
      res.statusCode = upstream.status;
      res.end(result.bytes);
    }
  } catch {
    if (res.destroyed || res.writableEnded || req.aborted) return;
    if (res.headersSent) {
      res.destroy?.();
      return;
    }
    sendJson(res, signal.aborted ? 504 : 502, { error: '代理未能完成上游请求' });
  } finally {
    inFlightRequests--;
    clearTimeout(timer);
    req.off?.('aborted', abort);
    res.off?.('close', onClose);
  }
}
