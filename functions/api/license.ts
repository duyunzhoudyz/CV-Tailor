import { Readable } from 'node:stream';
import { clientIp, getUpstashConfig, readApiJson } from '../../api/_http.ts';
import { createRedisLicenseStore, handleLicensePost, LICENSE_BODY_LIMIT, LicenseStoreUnavailableError } from '../../api/license.ts';

interface LicenseKV {
  get(key: string): Promise<string | null>;
}

type LicenseEnv = {
  LICENSE_SIGNING_SECRET?: string;
  LICENSE_ED25519_PRIVATE_KEY?: string;
  LICENSE_ED25519_PUBLIC_KEY?: string;
  VITE_LICENSE_ED25519_PUBLIC_KEY?: string;
  LICENSE_ALLOW_HS256?: string;
  LICENSE_ALLOW_LEGACY_SHOP_KEYS?: string;
  LICENSE_REQUIRE_ISSUED_HASH?: string;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
  LICENSE_KV?: LicenseKV;
  LICENSE_OWNER_HASH_SECRET?: string;
};

interface LicenseContext {
  request: Request;
  env: LicenseEnv;
}

export function toPagesApiRequest(request: Request) {
  const url = new URL(request.url);
  const stream = request.body
    ? Readable.fromWeb(request.body as Parameters<typeof Readable.fromWeb>[0])
    : Readable.from([]);
  const req = Object.assign(stream, {
    method: request.method,
    headers: {
      host: url.host, origin: request.headers.get('origin') ?? undefined,
      referer: request.headers.get('referer') ?? undefined,
      'sec-fetch-site': request.headers.get('sec-fetch-site') ?? undefined,
      'cf-connecting-ip': request.headers.get('CF-Connecting-IP') ?? undefined,
      'user-agent': request.headers.get('User-Agent') ?? undefined,
    },
    socket: { remoteAddress: request.headers.get('CF-Connecting-IP') ?? undefined, encrypted: url.protocol === 'https:' },
    aborted: request.signal.aborted,
  });
  const abort = () => {
    req.aborted = true;
    req.emit('aborted');
    req.destroy();
  };
  if (request.signal.aborted) abort();
  else request.signal.addEventListener('abort', abort, { once: true });
  return req;
}

const LICENSE_RESPONSE_HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

export function onRequestOptions(): Response {
  return new Response(null, { status: 204, headers: LICENSE_RESPONSE_HEADERS });
}

export async function onRequestPost(context: LicenseContext): Promise<Response> {
  const { LICENSE_KV, ...env } = context.env;
  if (!getUpstashConfig(env)) {
    const error = new LicenseStoreUnavailableError('Cloudflare 授权服务需要 Upstash Redis REST 权威存储。');
    return Response.json({ ok: false, code: error.code, message: error.message }, { status: error.status, headers: LICENSE_RESPONSE_HEADERS });
  }
  const req = toPagesApiRequest(context.request);
  const store = createRedisLicenseStore(env, LICENSE_KV ? (hash) => LICENSE_KV.get(`issued:${hash}`) : undefined);
  const { status, payload, retryAfter } = await handleLicensePost(
    clientIp(req, 'cloudflare'), () => readApiJson(req, LICENSE_BODY_LIMIT),
    { store, options: { env, localDevelopment: false } }, req.headers['user-agent'],
  );
  const headers = new Headers(LICENSE_RESPONSE_HEADERS);
  if (retryAfter) headers.set('Retry-After', String(retryAfter));
  return Response.json(payload, { status, headers });
}

export function onRequest(context: LicenseContext): Response | Promise<Response> {
  if (context.request.method === 'OPTIONS') return onRequestOptions();
  if (context.request.method === 'POST') return onRequestPost(context);
  return Response.json({ ok: false, message: 'Method Not Allowed' }, { status: 405, headers: { ...LICENSE_RESPONSE_HEADERS, Allow: 'POST, OPTIONS' } });
}
