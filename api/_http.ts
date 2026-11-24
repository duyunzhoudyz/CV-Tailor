import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';

type Listener = (...args: any[]) => void;
export type ApiRequest = Partial<Pick<IncomingMessage, 'method' | 'headers' | 'aborted'>> & {
  body?: unknown;
  socket?: { remoteAddress?: string; encrypted?: boolean };
  [Symbol.asyncIterator]?: unknown;
  on?: (event: string, listener: Listener) => unknown;
  once?: (event: string, listener: Listener) => unknown;
  off?: (event: string, listener: Listener) => unknown;
};

export function requestHeader(req: ApiRequest, name: string): string {
  const value = req.headers?.[name];
  return typeof value === 'string' ? value.trim() : '';
}

export function clientIp(req: ApiRequest): string {
  const forwarded = process.env.VERCEL === '1' ? requestHeader(req, 'x-vercel-forwarded-for') : '';
  const address = (isIP(forwarded) ? forwarded : req.socket?.remoteAddress || '').split('%')[0].replace(/^::ffff:/i, '');
  return isIP(address) ? new URL(`http://${isIP(address) === 6 ? `[${address}]` : address}`).hostname : 'unknown';
}

export async function readApiJson(req: ApiRequest, limit: number, signal = AbortSignal.timeout(15_000)): Promise<Record<string, unknown> | null> {
  try {
    let body = req.body;
    if (body === undefined && req[Symbol.asyncIterator]) {
      // Pause collection (but drain input) once over budget, so the error can still be sent on the connection.
      body = await new Promise<string | null>((resolve) => {
        const chunks: Buffer[] = [];
        let total = 0;
        const complete = (value: string | null) => {
          req.off?.('data', onData);
          req.off?.('end', onEnd);
          req.off?.('error', onAbort);
          req.off?.('aborted', onAbort);
          signal.removeEventListener('abort', onAbort);
          resolve(value);
        };
        const onEnd = () => complete(Buffer.concat(chunks).toString('utf8'));
        const onAbort = () => complete(null);
        const onData = (chunk: Buffer) => {
          total += chunk.length;
          if (total <= limit) chunks.push(chunk);
          else complete(null);
        };
        if (signal.aborted || req.aborted) return complete(null);
        req.on?.('data', onData);
        req.once?.('end', onEnd);
        req.once?.('error', onAbort);
        req.once?.('aborted', onAbort);
        signal.addEventListener('abort', onAbort, { once: true });
      });
    }
    const raw = typeof body === 'string' ? body || '{}' : JSON.stringify(body === undefined ? {} : body);
    if (Buffer.byteLength(raw) > limit) return null;
    const json: unknown = JSON.parse(raw);
    return json && typeof json === 'object' && !Array.isArray(json) ? json as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export function sendJson(res: any, status: number, body: Record<string, unknown>): void {
  if (typeof res.status === 'function') {
    res.status(status).json(body);
  } else {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(body));
  }
}

export function getUpstashConfig(env = process.env): { kvUrl: string; kvToken: string } | null {
  const kvUrl = env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, '');
  const kvToken = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  return kvUrl && kvToken ? { kvUrl, kvToken } : null;
}

export interface RateLimitPolicy {
  maxRequests: number;
  windowMs: number;
}

const COUNTER = `local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return {n, redis.call('PTTL', KEYS[1])}`;

export function createRateLimiter(namespace: string, defaults: RateLimitPolicy) {
  const hits = new Map<string, number[]>();
  let nextSweep = 0;

  // Return seconds to retry, zero when permitted, null when a required shared store is unavailable.
  return async (id: string, requireRedis: boolean, policy = defaults, env = process.env): Promise<number | null> => {
    const { maxRequests, windowMs } = policy;
    const kv = getUpstashConfig(env);
    if (kv) {
      const key = `jj_limit:${namespace}:${createHash('sha256').update(id).digest('hex')}`;
      try {
        const response = await fetch(kv.kvUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${kv.kvToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(['EVAL', COUNTER, 1, key, windowMs]),
          redirect: 'error',
          signal: AbortSignal.timeout(2000),
        });
        if (response.ok) {
          const json = await response.json() as { result?: unknown };
          if (Array.isArray(json.result)) {
            const [count, ttl] = json.result;
            if (Number.isInteger(count) && count > 0 && Number.isInteger(ttl) && ttl >= 0) {
              return count > maxRequests ? Math.max(1, Math.ceil(ttl / 1000)) : 0;
            }
          }
        }
      } catch {
        // The relay can still apply its local budget when the optional store is down.
      }
    }
    if (requireRedis) return null;

    const now = Date.now();
    const cutoff = now - windowMs;
    if (now >= nextSweep) {
      for (const [key, timestamps] of hits) {
        if (timestamps[timestamps.length - 1] <= cutoff) hits.delete(key);
      }
      nextSweep = now + windowMs;
    }
    const recent = (hits.get(id) ?? []).filter((time) => time > cutoff);
    if (recent.length >= maxRequests) return Math.max(1, Math.ceil((recent[0] - cutoff) / 1000));
    if (!hits.has(id) && hits.size >= 10_000) return Math.ceil(windowMs / 1000);
    recent.push(now);
    hits.set(id, recent);
    return 0;
  };
}
