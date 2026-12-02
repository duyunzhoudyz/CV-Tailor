import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import licenseHandler, { isLocalLicenseDevelopment, type LicenseRecord } from './api/license';
import proxyHandler from './api/byok-proxy';
import { getUpstashConfig } from './api/_http';

const LOCAL_API_ENV_KEYS = [
  'LICENSE_SIGNING_SECRET', 'UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN',
  'LICENSE_ED25519_PRIVATE_KEY', 'LICENSE_ED25519_PUBLIC_KEY', 'LICENSE_ALLOW_HS256',
  'LICENSE_OWNER_HASH_SECRET', 'LICENSE_REQUIRE_ISSUED_HASH', 'LICENSE_ALLOW_LEGACY_SHOP_KEYS',
  'ALLOW_DEMO_LICENSE', 'BYOK_PROXY_ALLOWED_ORIGINS',
] as const;

export function clientLicensePublicKey(env: NodeJS.ProcessEnv) {
  const name = env.VITE_LICENSE_ED25519_PUBLIC_KEY ? 'VITE_LICENSE_ED25519_PUBLIC_KEY' : 'LICENSE_ED25519_PUBLIC_KEY';
  const pem = env[name]?.replace(/\\n/g, '\n').trim();
  if (name === 'LICENSE_ED25519_PUBLIC_KEY' && !pem) return undefined;

  // createPublicKey can also derive a public key from a private PEM. Require one public PEM first.
  if (pem && /^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+\r?\n-----END PUBLIC KEY-----$/.test(pem)) {
    try {
      const key = crypto.createPublicKey(pem);
      if (key.type === 'public' && key.asymmetricKeyType === 'ed25519') {
        return { 'import.meta.env.VITE_LICENSE_ED25519_PUBLIC_KEY': JSON.stringify(key.export({ type: 'spki', format: 'pem' })) };
      }
    } catch { /* Report the variable name without echoing its value. */ }
  }
  throw new Error(`${name} must contain a single Ed25519 SPKI public key PEM`);
}

function localApiRelayPlugin(env: NodeJS.ProcessEnv): Plugin {
  const localLicenseFile = path.join(os.tmpdir(), 'jianjiang-license-store-v1.json');
  const readLocalStore = (): Record<string, LicenseRecord> => {
    let text: string;
    try {
      text = fs.readFileSync(localLicenseFile, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw error;
    }
    const records: unknown = JSON.parse(text);
    if (!records || typeof records !== 'object' || Array.isArray(records)) throw new Error('Invalid local license store');
    return records as Record<string, LicenseRecord>;
  };
  const installMiddleware = (server: { middlewares: import('vite').Connect.Server }, preview: boolean) => {
    const localDevelopment = !preview && isLocalLicenseDevelopment();
    const store = localDevelopment && !getUpstashConfig(env) ? {
      read: async (code: string) => readLocalStore()[code] ?? null,
      write: async (record: LicenseRecord) => {
        const store = readLocalStore();
        store[record.code] = record;
        fs.writeFileSync(localLicenseFile, JSON.stringify(store, null, 2), 'utf8');
      },
    } : undefined;
    const options = {
      env,
      localDevelopment,
      secret: store ? env.LICENSE_SIGNING_SECRET?.trim() || crypto.randomBytes(32).toString('hex') : undefined,
    };
    server.middlewares.use((req, res, next) => {
      switch (req.url?.split('?')[0]) {
        case '/api/byok-proxy': return void proxyHandler(req, res, { development: !preview, env });
        case '/api/license': return void licenseHandler(req, res, { store, options });
        default: next();
      }
    });
  };
  return {
    name: 'jianjiang-local-api-relay',
    configureServer(server) { installMiddleware(server, false); },
    configurePreviewServer(server) { installMiddleware(server, true); },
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
// Vercel / Cloudflare Pages root domains ('/') and GitHub Pages repository subpaths ('/<repo>/').
export default defineConfig(({ command, mode, isPreview }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '');
  if (command === 'build') {
    for (const [name, value] of Object.entries({ ...fileEnv, ...process.env })) {
      if (name.startsWith('VITE_') && value?.includes('PRIVATE KEY')) {
        throw new Error(`${name} contains a private key and cannot be bundled into the client`);
      }
    }
  }
  const env = { ...process.env };
  for (const name of LOCAL_API_ENV_KEYS) env[name] ??= fileEnv[name];
  env.VITE_LICENSE_ED25519_PUBLIC_KEY ??= fileEnv.VITE_LICENSE_ED25519_PUBLIC_KEY;
  const allowLocalDemo = command === 'serve' && !isPreview && process.env.CI !== 'true' &&
    process.env.VERCEL !== '1' && process.env.NODE_ENV !== 'production';

  return {
    base: process.env.VERCEL || process.env.CF_PAGES ? '/' : './',
    define: {
      ...clientLicensePublicKey(env),
      __TAILORCV_ALLOW_LOCAL_DEMO__: JSON.stringify(allowLocalDemo),
    },
    plugins: [react(), tailwindcss(), pdfjsAssetsPlugin(), localApiRelayPlugin(env)],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    worker: {
      format: 'es',
    },
    build: {
      chunkSizeWarningLimit: 550,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('pdfjs-dist')) return 'parser-pdf';
            if (id.includes('/node_modules/mammoth/')) return 'parser-docx-import';
            if (id.includes('/node_modules/jszip/')) return 'vendor-jszip';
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
      // Only Vitest opts the suite into testing the sandbox on CI.
      projects: [{ extends: true, define: { __TAILORCV_ALLOW_LOCAL_DEMO__: 'true' } }],
    },
  };
});
