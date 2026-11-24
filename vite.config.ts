import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { processLicenseAction, type LicenseRecord } from './api/license';
import {
  ALLOWED_PROXY_METHODS,
  MAX_PROXY_RESPONSE_BYTES,
  isEventStreamContentType,
  isStreamProxyRequest,
  pipeBoundedSseResponse,
  readBoundedResponseText,
  resolveAndVerifyProxyHost,
  validateProxyTarget,
} from './api/byok-proxy';

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function createLocalApiMiddleware() {
  const localLicenseFile = path.join(os.tmpdir(), 'jianjiang-license-store-v1.json');
  // Process-scoped random secret for local Vite dev only; never kept as a public constant in api/license.ts.
  const localDevSecret =
    process.env.LICENSE_SIGNING_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

  const readLocalStore = (): Record<string, LicenseRecord> => {
    try {
      if (fs.existsSync(localLicenseFile)) {
        return JSON.parse(fs.readFileSync(localLicenseFile, 'utf8')) as Record<string, LicenseRecord>;
      }
    } catch {
      // ignore corrupted local temp store
    }
    return {};
  };

  const writeLocalStore = (map: Record<string, LicenseRecord>) => {
    fs.writeFileSync(localLicenseFile, JSON.stringify(map, null, 2), 'utf8');
  };

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const pathname = (req.url || '').split('?')[0];

    if (pathname === '/api/byok-proxy') {
      res.setHeader('Cache-Control', 'no-store');
      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.end(JSON.stringify({ error: 'Method Not Allowed' }));
        return;
      }
      try {
        const body = await readJsonBody(req);
        const rawMethod =
          body.method === undefined || body.method === null || body.method === ''
            ? 'POST'
            : String(body.method).trim().toUpperCase();
        if (!ALLOWED_PROXY_METHODS.has(rawMethod)) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: '仅允许 GET 或 POST 请求方法' }));
          return;
        }
        const apiKey = String(body.apiKey || '').trim();

        const validation = validateProxyTarget(String(body.baseUrl || ''), String(body.path || ''), {
          allowLocalhost: true,
        });
        if (!validation.ok) {
          res.statusCode = validation.status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: validation.error }));
          return;
        }

        const dnsCheck = await resolveAndVerifyProxyHost(validation.url.hostname, {
          allowLocalhost: true,
        });
        if (!dnsCheck.ok) {
          res.statusCode = dnsCheck.status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: dnsCheck.error }));
          return;
        }

        const wantsStream = isStreamProxyRequest(body);
        const headers: Record<string, string> = {
          Accept: wantsStream ? 'text/event-stream, application/json' : 'application/json',
        };
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
        if (rawMethod === 'POST') headers['Content-Type'] = 'application/json';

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
        req.on('aborted', abortOnDisconnect);
        res.on('close', onResClose);

        try {
          const upstream = await fetch(validation.url.toString(), {
            method: rawMethod,
            headers,
            body: rawMethod === 'POST' ? JSON.stringify(body.payload ?? {}) : undefined,
            redirect: 'manual',
            signal: abortController.signal,
          });

          if (upstream.status >= 300 && upstream.status < 400) {
            res.statusCode = 403;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                error: '为防 SSRF 跳转绕过，代理禁止上游重定向，请填写最终直连 Base URL',
              })
            );
            return;
          }

          const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
          if (wantsStream && isEventStreamContentType(contentType)) {
            await pipeBoundedSseResponse(upstream, res, {
              maxBytes: MAX_PROXY_RESPONSE_BYTES,
              isClientAborted: () => clientDisconnected || abortController.signal.aborted,
            });
            return;
          }

          const bodyResult = await readBoundedResponseText(upstream);
          if (!bodyResult.ok) {
            res.statusCode = bodyResult.status;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: bodyResult.error }));
            return;
          }

          res.statusCode = upstream.status;
          res.setHeader('Content-Type', contentType);
          res.end(bodyResult.text);
        } finally {
          clearTimeout(timeoutId);
          req.off('aborted', abortOnDisconnect);
          res.off('close', onResClose);
        }
      } catch (err) {
        if (res.writableEnded || res.headersSent) {
          res.end();
          return;
        }
        res.statusCode = 502;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            error: `代理转发失败：${err instanceof Error ? err.message : '网络异常'}`,
          })
        );
      }
      return;
    }

    if (pathname === '/api/license') {
      res.setHeader('Cache-Control', 'no-store');
      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.end(JSON.stringify({ ok: false, message: 'Method Not Allowed' }));
        return;
      }
      try {
        const body = await readJsonBody(req);
        const result = await processLicenseAction(
          body,
          {
            read: async (code) => readLocalStore()[code] || null,
            write: async (rec) => {
              const store = readLocalStore();
              store[rec.code] = rec;
              writeLocalStore(store);
            },
          },
          { secret: localDevSecret }
        );
        res.statusCode = result.status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify(result.payload));
      } catch (err) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            ok: false,
            message: err instanceof Error ? err.message : '授权处理异常',
          })
        );
      }
      return;
    }

    next();
  };
}

function localApiRelayPlugin(): Plugin {
  const middleware = createLocalApiMiddleware();
  return {
    name: 'jianjiang-local-api-relay',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

/**
 * Serves pdfjs-dist CMap & standard_fonts assets in dev and copies them into dist/pdfjs/
 * during production builds so Chinese CID-encoded PDFs never lose glyphs or garble.
 */
function pdfjsAssetsPlugin(): Plugin {
  const cmapsSrc = path.resolve(__dirname, 'node_modules/pdfjs-dist/cmaps');
  const fontsSrc = path.resolve(__dirname, 'node_modules/pdfjs-dist/standard_fonts');
  let outDir = path.resolve(__dirname, 'dist');
  let isProdBuild = false;

  return {
    name: 'pdfjs-cmaps-assets',
    configResolved(config) {
      isProdBuild = config.command === 'build' && !process.env.VITEST;
      outDir = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0] || '';
        const match = url.match(/\/pdfjs\/(cmaps|standard_fonts)\/(.+)$/);
        if (!match) return next();
        const base = match[1] === 'cmaps' ? cmapsSrc : fontsSrc;
        const safeRel = path.normalize(match[2]).replace(/^(\.\.(\/|\\|$))+/, '');
        const fullPath = path.join(base, safeRel);
        if (fullPath.startsWith(base) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
          res.setHeader('Content-Type', 'application/octet-stream');
          fs.createReadStream(fullPath).pipe(res);
          return;
        }
        next();
      });
    },
    closeBundle() {
      if (!isProdBuild) return;
      const targetCmaps = path.join(outDir, 'pdfjs/cmaps');
      const targetFonts = path.join(outDir, 'pdfjs/standard_fonts');
      if (fs.existsSync(cmapsSrc)) {
        fs.cpSync(cmapsSrc, targetCmaps, { recursive: true });
      }
      if (fs.existsSync(fontsSrc)) {
        fs.cpSync(fontsSrc, targetFonts, { recursive: true });
      }
    },
  };
}

// Why relative base by default: allows zero-config static deployment under both
// Vercel root domain ('/') and GitHub Pages repository subpaths ('/<repo>/').
export default defineConfig({
  base: process.env.VERCEL ? '/' : './',
  plugins: [react(), tailwindcss(), pdfjsAssetsPlugin(), localApiRelayPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  worker: {
    format: 'es',
  },
  build: {
    // External lazy-loaded pdfjs-dist chunk is ~501 kB raw (only loaded when importing PDF);
    // main app entry chunk is kept under 310 kB raw (~102 kB gzip).
    chunkSizeWarningLimit: 550,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('pdfjs-dist')) return 'parser-pdf';
          if (id.includes('mammoth') || id.includes('jszip')) return 'parser-docx';
          if (id.includes('react-aria-components') || id.includes('@internationalized')) {
            return 'ui-aria';
          }
          if (id.includes('motion')) return 'ui-motion';
          if (id.includes('@remixicon')) return 'ui-icons';
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'vendor-react';
          }
          if (id.includes('zod')) return 'vendor-zod';
          return undefined;
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/__tests__/setup.ts'],
    include: ['src/__tests__/**/*.test.{ts,tsx}'],
  },
});
