/**
 * Vercel Serverless Function: /api/byok-proxy
 * Zero-log stateless CORS relay for overseas/custom OpenAI-compatible gateways that reject browser OPTIONS preflight.
 * Strictly blocks private/metadata IPs (IPv4 + IPv6 SSRF protection), blocks 3xx redirects,
 * rejects query/hash path smuggling, and never logs API keys or request payloads.
 */

import { lookup as dnsLookup } from 'node:dns/promises';

export const ALLOWED_PROXY_PATHS = new Set(['/models', '/chat/completions', '/api/tags']);
export const ALLOWED_PROXY_METHODS = new Set(['GET', 'POST']);
export const MAX_PROXY_RESPONSE_BYTES = 4 * 1024 * 1024;

export type ProxyDnsLookupFn = (
  hostname: string,
  options: { all: true }
) => Promise<Array<{ address: string; family: number }>>;

export interface ProxyHandlerDeps {
  fetchImpl?: typeof fetch;
  lookupImpl?: ProxyDnsLookupFn;
  allowLocalhost?: boolean;
  maxResponseBytes?: number;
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
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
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
    return false;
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

export async function resolveAndVerifyProxyHost(
  hostname: string,
  options?: { allowLocalhost?: boolean; lookupImpl?: ProxyDnsLookupFn }
): Promise<{ ok: true; addresses: string[] } | { ok: false; status: number; error: string }> {
  const allowLocalhost = Boolean(options?.allowLocalhost);
  const raw = hostname.trim().toLowerCase();
  const unwrapped = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw;
  const normalized = unwrapped.split('%')[0].replace(/\.+$/, '');

  if (!normalized || isBlockedProxyHost(normalized, allowLocalhost)) {
    return { ok: false, status: 403, error: '目标域名解析到内网或受保护地址，已拦截' };
  }

  // Pure IP literals were already validated synchronously by isBlockedProxyHost above.
  if (isIpLiteral(normalized)) {
    return { ok: true, addresses: [normalized] };
  }

  const lookupFn: ProxyDnsLookupFn =
    options?.lookupImpl ??
    ((host, opts) => dnsLookup(host, opts) as Promise<Array<{ address: string; family: number }>>);

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookupFn(normalized, { all: true });
  } catch {
    return { ok: false, status: 502, error: '目标域名 DNS 解析失败' };
  }

  if (!Array.isArray(records) || records.length === 0) {
    return { ok: false, status: 403, error: '目标域名解析到内网或受保护地址，已拦截' };
  }

  const addresses: string[] = [];
  for (const rec of records) {
    const addr = String(rec?.address || '').trim();
    if (!addr || isBlockedProxyHost(addr, allowLocalhost)) {
      return { ok: false, status: 403, error: '目标域名解析到内网或受保护地址，已拦截' };
    }
    addresses.push(addr);
  }

  return { ok: true, addresses };
}

export async function readBoundedResponseText(
  upstreamRes: Response,
  maxBytes = MAX_PROXY_RESPONSE_BYTES
): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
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

    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, text: new TextDecoder('utf-8').decode(merged) };
  }

  const text = await upstreamRes.text();
  if (Buffer.byteLength(text, 'utf8') > limit) {
    return { ok: false, status: 502, error: '上游响应体积超过代理上限，已拒收' };
  }
  return { ok: true, text };
}

export async function pipeBoundedSseResponse(
  upstreamRes: Response,
  res: any,
  options?: { maxBytes?: number; isClientAborted?: () => boolean }
): Promise<{ totalBytes: number; truncated: boolean; aborted: boolean }> {
  const limit = Math.max(1, Math.floor(options?.maxBytes ?? MAX_PROXY_RESPONSE_BYTES));
  const checkAborted = () =>
    Boolean(options?.isClientAborted?.() || res.writableEnded || res.destroyed);

  res.setHeader?.('Content-Type', 'text/event-stream; charset=utf-8');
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

        if (typeof res.write === 'function') {
          res.write(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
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

  if (!res.writableEnded && typeof res.end === 'function') {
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

export function validateProxyTarget(
  rawBaseUrl: string,
  rawPath: string,
  options?: { allowLocalhost?: boolean }
): { ok: true; url: URL } | { ok: false; status: number; error: string } {
  const targetBaseUrl = String(rawBaseUrl || '').trim().replace(/\/+$/, '');
  const targetPath = String(rawPath || '').trim();

  if (!targetBaseUrl || !targetPath || !ALLOWED_PROXY_PATHS.has(targetPath)) {
    return { ok: false, status: 400, error: '非法的代理目标地址或接口路径' };
  }
  if (/[\s\\]/.test(targetBaseUrl)) {
    return { ok: false, status: 400, error: 'Base URL 包含非法空白或转义字符' };
  }

  let baseParsed: URL;
  try {
    baseParsed = new URL(targetBaseUrl);
  } catch {
    return { ok: false, status: 400, error: 'Base URL 格式无效' };
  }

  if (baseParsed.protocol !== 'https:' && baseParsed.protocol !== 'http:') {
    return { ok: false, status: 400, error: '仅支持 HTTP/HTTPS 协议端点' };
  }
  if (
    baseParsed.search ||
    baseParsed.hash ||
    baseParsed.username ||
    baseParsed.password ||
    /^https?:\/\/[^/?#]*@/.test(targetBaseUrl)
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

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(`${targetBaseUrl}${targetPath}`);
  } catch {
    return { ok: false, status: 400, error: '代理目标地址无效' };
  }

  if (
    parsedUrl.origin !== baseParsed.origin ||
    parsedUrl.search !== '' ||
    parsedUrl.hash !== '' ||
    !parsedUrl.pathname.endsWith(targetPath)
  ) {
    return { ok: false, status: 400, error: '目标路径未通过白名单校验' };
  }

  return { ok: true, url: parsedUrl };
}

export default async function handler(req: any, res: any, deps?: ProxyHandlerDeps) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const rawMethod =
      body.method === undefined || body.method === null || body.method === ''
        ? 'POST'
        : String(body.method).trim().toUpperCase();
    if (!ALLOWED_PROXY_METHODS.has(rawMethod)) {
      res.status(400).json({ error: '仅允许 GET 或 POST 请求方法' });
      return;
    }
    const apiKey = String(body.apiKey || '').trim();

    const validation = validateProxyTarget(String(body.baseUrl || ''), String(body.path || ''), {
      allowLocalhost: deps?.allowLocalhost,
    });
    if (!validation.ok) {
      res.status(validation.status).json({ error: validation.error });
      return;
    }

    const dnsCheck = await resolveAndVerifyProxyHost(validation.url.hostname, {
      allowLocalhost: deps?.allowLocalhost,
      lookupImpl: deps?.lookupImpl,
    });
    if (!dnsCheck.ok) {
      res.status(dnsCheck.status).json({ error: dnsCheck.error });
      return;
    }

    const wantsStream = isStreamProxyRequest(body);
    const upstreamHeaders: Record<string, string> = {
      Accept: wantsStream ? 'text/event-stream, application/json' : 'application/json',
    };
    if (apiKey) {
      upstreamHeaders.Authorization = `Bearer ${apiKey}`;
    }
    if (rawMethod === 'POST') {
      upstreamHeaders['Content-Type'] = 'application/json';
    }

    const abortController = new AbortController();
    let clientDisconnected = false;
    const timeoutId = setTimeout(() => abortController.abort(), 90000);
    const abortOnDisconnect = () => {
      clientDisconnected = true;
      abortController.abort();
    };
    const onResClose = () => {
      if (!res.writableEnded) {
        abortOnDisconnect();
      }
    };
    req.on?.('aborted', abortOnDisconnect);
    res.on?.('close', onResClose);

    try {
      const fetchImpl = deps?.fetchImpl ?? fetch;
      const upstreamRes = await fetchImpl(validation.url.toString(), {
        method: rawMethod,
        headers: upstreamHeaders,
        body: rawMethod === 'POST' ? JSON.stringify(body.payload ?? {}) : undefined,
        redirect: 'manual',
        signal: abortController.signal,
      });

      if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
        res.status(403).json({ error: '为防 SSRF 跳转绕过，代理禁止上游重定向，请填写最终直连 Base URL' });
        return;
      }

      const contentType = upstreamRes.headers?.get?.('content-type') || 'application/json; charset=utf-8';
      if (wantsStream && isEventStreamContentType(contentType)) {
        await pipeBoundedSseResponse(upstreamRes, res, {
          maxBytes: deps?.maxResponseBytes ?? MAX_PROXY_RESPONSE_BYTES,
          isClientAborted: () => clientDisconnected || abortController.signal.aborted,
        });
        return;
      }

      const bodyResult = await readBoundedResponseText(
        upstreamRes,
        deps?.maxResponseBytes ?? MAX_PROXY_RESPONSE_BYTES
      );
      if (!bodyResult.ok) {
        res.status(bodyResult.status).json({ error: bodyResult.error });
        return;
      }

      res.status(upstreamRes.status).setHeader('Content-Type', contentType).send(bodyResult.text);
    } finally {
      clearTimeout(timeoutId);
      req.off?.('aborted', abortOnDisconnect);
      req.removeListener?.('aborted', abortOnDisconnect);
      res.off?.('close', onResClose);
      res.removeListener?.('close', onResClose);
    }
  } catch (err) {
    if (res.writableEnded || res.headersSent) {
      res.end?.();
      return;
    }
    res.status(502).json({
      error: `代理转发失败：${err instanceof Error ? err.message : '上游连接异常'}`,
    });
  }
}
