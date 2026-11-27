import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);

const errors = [];
const summary = [];

function fail(message) {
  errors.push(message);
}

function readUtf8(relPath) {
  return readFileSync(path.join(root, relPath), 'utf8');
}

function* walkFiles(dir, matcher) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      yield* walkFiles(rel, matcher);
    } else if (entry.isFile() && matcher.test(rel)) {
      yield rel;
    }
  }
}

// 1. Verify required core docs & governance files exist
const REQUIRED_DOCS = [
  'README.md',
  'README.en.md',
  'SECURITY.md',
  'LICENSING.md',
  'CONTRIBUTING.md',
  'CHANGELOG.md',
  'CODE_OF_CONDUCT.md',
  '.env.example',
  'docs/BYOK_PROVIDERS.md',
  'docs/FAQ.md',
  'docs/DEPLOYMENT.md',
  'docs/LICENSE_AND_SHOP_OPERATIONS.md',
  'docs/R2_FONT_SPLIT.md',
  'docs/TEMPLATE_AUTHORING.md',
  'docs/ARCHITECTURE_AND_DECISIONS.md',
  'docs/ROADMAP.md',
  'docs/TEMPLATES_AND_METHODOLOGY.md',
  'docs/VERIFICATION_REPORT.md',
];

const missingRequired = REQUIRED_DOCS.filter((rel) => !existsSync(path.join(root, rel)));
if (missingRequired.length > 0) {
  fail(`Missing required documentation files: ${missingRequired.join(', ')}`);
} else {
  summary.push(`required-docs: ${REQUIRED_DOCS.length}/${REQUIRED_DOCS.length} present`);
}

const manifest = JSON.parse(readUtf8('package.json'));
const lockfile = JSON.parse(readUtf8('package-lock.json'));
const requiredNode = manifest.engines?.node;
const lockedNode = lockfile.packages?.['']?.engines?.node;
if (!requiredNode || requiredNode !== lockedNode) {
  fail(`Node engine mismatch: package.json is ${requiredNode ?? 'missing'}, package-lock.json root is ${lockedNode ?? 'missing'}`);
} else {
  summary.push(`Node engine: ${requiredNode} synced`);
}

// 2. Verify templateCatalog.ts <-> docs/TEMPLATES_AND_METHODOLOGY.md exact template ID set
if (existsSync('src/templates/templateCatalog.ts') && existsSync('docs/TEMPLATES_AND_METHODOLOGY.md')) {
  const catalogSrc = readUtf8('src/templates/templateCatalog.ts');
  const catalogStart = catalogSrc.indexOf('export const RESUME_TEMPLATES');
  const catalogEnd = catalogSrc.indexOf('export const TEMPLATE_CATEGORIES');
  const catalogSlice = catalogStart >= 0 && catalogEnd > catalogStart
    ? catalogSrc.slice(catalogStart, catalogEnd)
    : catalogSrc;

  const codeTemplateIds = [...catalogSlice.matchAll(/^\s*id:\s*'([a-z0-9-]+)'/gm)].map((m) => m[1]);
  const codeSet = new Set(codeTemplateIds);

  const tplDoc = readUtf8('docs/TEMPLATES_AND_METHODOLOGY.md');
  const sec1Start = tplDoc.indexOf('## 一、');
  const sec2Start = tplDoc.indexOf('## 二、');
  const sec1Slice = sec1Start >= 0 && sec2Start > sec1Start
    ? tplDoc.slice(sec1Start, sec2Start)
    : tplDoc;
  const docTemplateIds = [...sec1Slice.matchAll(/^\|\s*`([a-z0-9-]+)`\s*\|/gm)].map((m) => m[1]);
  const docSet = new Set(docTemplateIds);

  const missingInDoc = [...codeSet].filter((id) => !docSet.has(id));
  const extraInDoc = [...docSet].filter((id) => !codeSet.has(id));

  if (codeSet.size === 0) {
    fail('Could not parse any template IDs from src/templates/templateCatalog.ts');
  }
  if (missingInDoc.length > 0) {
    fail(`Template IDs missing in docs/TEMPLATES_AND_METHODOLOGY.md: ${missingInDoc.join(', ')}`);
  }
  if (extraInDoc.length > 0) {
    fail(`Extra/stale template IDs in docs/TEMPLATES_AND_METHODOLOGY.md: ${extraInDoc.join(', ')}`);
  }
  if (docTemplateIds.length !== docSet.size) {
    fail('Duplicate template IDs found in docs/TEMPLATES_AND_METHODOLOGY.md Section 1 tables');
  }
  if (missingInDoc.length === 0 && extraInDoc.length === 0 && codeSet.size > 0) {
    summary.push(`templates: ${codeSet.size}/${codeSet.size} IDs synced (SSOT)`);
  }
}

// 3. Verify byokProtocols.ts (5 canonical protocols) & byokClient.ts (presets) <-> docs/BYOK_PROVIDERS.md
if (
  existsSync('src/byok/byokProtocols.ts') &&
  existsSync('src/byok/byokClient.ts') &&
  existsSync('docs/BYOK_PROVIDERS.md')
) {
  const protocolsSrc = readUtf8('src/byok/byokProtocols.ts');
  const buildFnEnd = protocolsSrc.indexOf('export interface ProviderReply');
  const buildSlice = buildFnEnd > 0 ? protocolsSrc.slice(0, buildFnEnd) : protocolsSrc;
  const protocolIds = [...new Set([...buildSlice.matchAll(/case\s+'([a-z0-9-]+)':/g)].map((m) => m[1]))];

  const byokClientSrc = readUtf8('src/byok/byokClient.ts');
  const presetStart = byokClientSrc.indexOf('export const PROVIDER_PRESETS');
  const presetEnd = byokClientSrc.indexOf('export const DEFAULT_BYOK_CONFIG');
  const presetSlice = presetStart >= 0 && presetEnd > presetStart
    ? byokClientSrc.slice(presetStart, presetEnd)
    : '';
  const presetIds = [...new Set([...presetSlice.matchAll(/^\s*id:\s*'([a-z0-9-]+)'/gm)].map((m) => m[1]))];

  const byokDoc = readUtf8('docs/BYOK_PROVIDERS.md');
  const missingProtocols = protocolIds.filter((id) => !byokDoc.includes(`\`${id}\``));
  const missingPresets = presetIds.filter((id) => !byokDoc.includes(`\`${id}\``));

  if (protocolIds.length !== 5) {
    fail(`Expected 5 canonical BYOK protocols in src/byok/byokProtocols.ts, found ${protocolIds.length}: ${protocolIds.join(', ')}`);
  }
  if (presetIds.length === 0) {
    fail('Could not parse any BYOK preset IDs from src/byok/byokClient.ts');
  }
  if (missingProtocols.length > 0) {
    fail(`BYOK protocol IDs missing in docs/BYOK_PROVIDERS.md: ${missingProtocols.join(', ')}`);
  }
  if (missingPresets.length > 0) {
    fail(`BYOK preset IDs missing in docs/BYOK_PROVIDERS.md: ${missingPresets.join(', ')}`);
  }
  if (protocolIds.length === 5 && presetIds.length > 0 && missingProtocols.length === 0 && missingPresets.length === 0) {
    summary.push(`byok: ${protocolIds.length}/5 protocols & ${presetIds.length}/${presetIds.length} presets synced`);
  }
}

const readmeScreenshots = ['landing-hero', 'studio-workspace', 'ats-standalone', 'batch-jd-queue'];
const missingScreenshots = readmeScreenshots.map((id) => `docs/assets/${id}.png`).filter((file) => {
  const stats = statSync(file, { throwIfNoEntry: false });
  return !stats?.isFile() || stats.size === 0;
});
if (missingScreenshots.length > 0) {
  fail(`Missing or empty README screenshots: ${missingScreenshots.join(', ')}`);
} else {
  summary.push(`README screenshots: ${readmeScreenshots.length}/${readmeScreenshots.length} non-empty`);
}

const brandAssets = [
  'public/favicon.svg',
  'public/_headers',
  'public/brand/cv-tailor-favicon.svg',
  'public/brand/cv-tailor-horizontal-dark.svg',
  'public/brand/cv-tailor-horizontal-white.svg',
  'public/brand/cv-tailor-app-icon-dark.jpg',
  'public/brand/cv-tailor-og.jpg',
];
const missingBrandAssets = brandAssets.filter((file) => {
  const stats = statSync(file, { throwIfNoEntry: false });
  return !stats?.isFile() || stats.size === 0;
});
if (missingBrandAssets.length > 0) {
  fail(`Missing or empty brand/deployment assets: ${missingBrandAssets.join(', ')}`);
} else {
  summary.push(`brand-assets: ${brandAssets.length}/${brandAssets.length} non-empty`);
}

// 4. Check environment variables used by the server, Pages Functions and frontend.
if (existsSync('.env.example')) {
  const BUILTIN_ENV = new Set(['NODE_ENV', 'CI', 'VERCEL', 'CF_PAGES', 'VITEST', 'DEV', 'MODE', 'PROD', 'BASE_URL', 'SSR']);
  const codeFiles = [
    ...walkFiles('api', /\.[cm]?[jt]sx?$/),
    ...walkFiles('functions', /\.[cm]?[jt]sx?$/),
    'scripts/generate-shop-keys.mjs',
    'scripts/admin-license-cli.mjs',
    ...[...walkFiles('src', /\.[cm]?[jt]sx?$/)].filter((f) => !f.startsWith('src/__tests__/')),
    'vite.config.ts',
  ].filter((f) => existsSync(f));

  const envVars = new Set();
  for (const file of codeFiles) {
    const content = readUtf8(file);
    for (const match of content.matchAll(/\benv\.([A-Z][A-Z0-9_]*)/g)) {
      const key = match[1];
      if (!BUILTIN_ENV.has(key)) envVars.add(key);
    }
  }
  const localApiEnvKeys = readUtf8('vite.config.ts').match(/const LOCAL_API_ENV_KEYS = \[([^\]]*)\]/)?.[1] ?? '';
  for (const [, key] of localApiEnvKeys.matchAll(/'([A-Z][A-Z0-9_]*)'/g)) envVars.add(key);

  const envExample = readUtf8('.env.example');
  const definedInExample = new Set(
    [...envExample.matchAll(/^\s*#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]),
  );

  const missingEnv = [...envVars].filter((key) => !definedInExample.has(key)).sort();
  if (missingEnv.length > 0) {
    fail(`Environment variables used in code but missing from .env.example: ${missingEnv.join(', ')}`);
  } else {
    summary.push(`env-vars: ${envVars.size}/${envVars.size} covered in .env.example`);
  }
}

// 5. Scan docs & governance files for forbidden third-party relay residue & broken relative .md links
const docFilesToScan = [
  ...REQUIRED_DOCS.filter((rel) => existsSync(rel)),
  ...walkFiles('.github', /\.(md|yml|yaml)$/),
];
const uniqueScanFiles = [...new Set(docFilesToScan)];

let forbiddenHits = 0;
let brokenLinks = 0;

for (const file of uniqueScanFiles) {
  const content = readUtf8(file);
  if (/api\.1keyapi\.com/i.test(content)) {
    fail(`Forbidden relay reference "api.1keyapi.com" found in ${file}`);
    forbiddenHits += 1;
  }

  if (file.endsWith('.md')) {
    // Strip fenced code blocks before checking markdown links
    const stripped = content.replace(/```[\s\S]*?```/g, '');
    for (const match of stripped.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
      const rawTarget = match[1].trim().split(/\s+/)[0];
      if (!rawTarget || /^(?:https?:|mailto:|#)/i.test(rawTarget)) continue;
      const targetPath = rawTarget.split('#')[0].split('?')[0];
      if (!targetPath) continue;
      const resolved = path.resolve(path.dirname(path.join(root, file)), targetPath);
      if (!existsSync(resolved)) {
        fail(`Broken relative link in ${file}: (${rawTarget})`);
        brokenLinks += 1;
      }
    }
  }
}

if (forbiddenHits === 0 && brokenLinks === 0) {
  summary.push(`hygiene: ${uniqueScanFiles.length} files clean (0 forbidden relays, 0 broken links)`);
}

if (errors.length > 0) {
  process.stderr.write(`docs:check FAILED (${errors.length} issue${errors.length === 1 ? '' : 's'}):\n`);
  for (const err of errors) {
    process.stderr.write(`  - ${err}\n`);
  }
  process.exit(1);
}

process.stdout.write(`docs:check PASSED (${summary.join(' | ')}).\n`);
