import dns from 'node:dns/promises';
import { PassThrough, Readable } from 'node:stream';
import proxyHandler from '../../api/byok-proxy';
import { toPagesApiRequest } from './license';

interface ProxyContext {
  request: Request;
  env: {
    BYOK_PROXY_ALLOWED_ORIGINS?: string;
    UPSTASH_REDIS_REST_URL?: string;
    UPSTASH_REDIS_REST_TOKEN?: string;
  };
}

export function onRequest({ request, env }: ProxyContext): Promise<Response> {
  const req = toPagesApiRequest(request);
  const headers = new Headers();
  const output = new PassThrough();
  let sendResponse!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => { sendResponse = resolve; });
  let started = false;

  const start = (empty: boolean) => {
    if (started) return;
    started = true;
    headers.delete('Connection');
    const body = empty || [204, 205, 304].includes(res.statusCode)
      ? null : Readable.toWeb(output) as ReadableStream<Uint8Array>;
    sendResponse(new Response(body, { status: res.statusCode, headers }));
  };
  const res = {
    statusCode: 200,
    setHeader: (name: string, value: string) => headers.set(name, value),
    get headersSent() { return started; },
    get writableEnded() { return output.writableEnded; },
    get destroyed() { return output.destroyed; },
    on: output.on.bind(output),
    once: output.once.bind(output),
    off: output.off.bind(output),
    write(chunk: Buffer | string) {
      start(false);
      return output.write(chunk);
    },
    end(chunk?: Buffer | string) {
      start(chunk === undefined);
      output.end(chunk);
    },
    destroy() { output.destroy(new Error('Upstream response incomplete')); },
  };

  const abort = () => {
    if (!started) {
      res.statusCode = 499;
      res.end();
    }
    output.destroy();
  };
  if (request.signal.aborted) {
    abort();
    return response;
  }
  request.signal.addEventListener('abort', abort, { once: true });
  void proxyHandler(req, res, {
    env,
    development: false,
    // Workers does not implement Resolver.cancel(). The shared handler bounds the DNS wait.
    lookupImpl: (hostname, options) => dns.lookup(hostname, options),
    // Workers fetch uses its own resolver. Deploy with global_fetch_strictly_public and keep manual redirects.
    fetchImpl: (url, options) => fetch(url, { ...options, cache: 'no-store' }),
  }).catch(() => {
    if (started) res.destroy();
    else {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: '代理未能完成上游请求' }));
    }
  }).finally(() => request.signal.removeEventListener('abort', abort));
  return response;
}

export const onRequestPost = onRequest;
export const onRequestOptions = onRequest;
