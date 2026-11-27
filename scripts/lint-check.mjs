import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);

if (process.argv.includes('--pdf-assets')) {
  for (const [dir, extension, minimum] of [
    ['cmaps', /\.bcmap$/i, 160], ['standard_fonts', /\.(pfb|ttf)$/i, 14],
  ]) {
    const assetDir = `dist/pdfjs/${dir}`;
    let count = 0;
    try {
      count = readdirSync(assetDir, { withFileTypes: true }).filter((file) => file.isFile() && extension.test(file.name)).length;
    } catch { /* Missing assets also fail the minimum. */ }
    process.stdout.write(`${assetDir}: ${count} (required >= ${minimum})\n`);
    if (count < minimum) process.exitCode = 1;
  }
} else {
  function* sourceFiles(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = `${dir}/${entry.name}`;
      if (entry.isDirectory()) yield* sourceFiles(file);
      else if (entry.isFile() && /\.[cm]?[jt]sx?$/.test(file)) yield file;
    }
  }

  // Keep existing print/BoardUI source debt out of this gate; new application uses may not increase it.
  const existingPaletteUses = {
    'src/App.tsx': 2,
    'src/components/EnglishTranslationModal.tsx': 1,
    'src/components/ResumeEditorPanel.tsx': 1,
    'src/components/TemplateGalleryPanel.tsx': 2,
    'src/templates/ResumeSheetRenderer.tsx': 88,
    'src/templates/renderer/A4PageCanvas.tsx': 3,
  };
  const palette = /(?<![-\w])(?:bg|text|border|ring|fill|stroke|divide|outline|from|to|via)-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+)\b/g;
  const secret = /\b(?:sk-(?:proj-|ant-api\d+-)?[\w-]{24,}|AIza[\w-]{35}|(?:AKIA|ASIA)[A-Z0-9]{16})\b/g;
  const rules = [
    [/api\.1keyapi\.com/gi, 'forbidden hard-coded relay'],
    [/\b(?:debugger\s*;|console\s*\.\s*(?:log|debug|trace)\s*\()/g, 'debugging code'],
  ];

  const gitPaths = (...args) => execFileSync('git', [...args, '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  const trackedOrNewFiles = new Set(gitPaths('ls-files', '--cached', '--others', '--exclude-standard'));
  const licenseSecrets = [
    [/CVT-[ML]-[A-Z0-9]{8}-[0-9A-F]{12}/i, 'possible hard-coded shop license key'],
    [/BEGIN (?:(?:EC|RSA|OPENSSH|ENCRYPTED|DSA) )?PRIVATE KEY/, 'possible embedded private key'],
  ];
  function scanLicenseSecrets(file, bytes, staged = false) {
    const bom = bytes.subarray(0, 2).toString('hex');
    const text = bom === 'fffe' ? bytes.toString('utf16le', 2)
      : bom === 'feff' ? new TextDecoder('utf-16be').decode(bytes)
        : bytes.includes(0) ? '' : bytes.toString('utf8');
    for (const [pattern, rule] of licenseSecrets) {
      const hit = pattern.exec(text);
      if (hit) {
        process.stderr.write(`${file}:${text.slice(0, hit.index).split('\n').length}: ${rule}${staged ? ' (staged)' : ''}\n`);
        process.exitCode = 1;
      }
    }
  }

  for (const file of trackedOrNewFiles) {
    if (file.startsWith('src/__tests__/') || !lstatSync(file, { throwIfNoEntry: false })?.isFile()) continue;
    scanLicenseSecrets(file, readFileSync(file));
  }
  // A saved worktree edit can differ from the content that Git would commit.
  const unstaged = new Set(gitPaths('diff-files', '--name-only', '--diff-filter=MDT'));
  for (const file of gitPaths('diff', '--cached', '--name-only', '--diff-filter=ACMRT')) {
    if (file.startsWith('src/__tests__/') || !unstaged.has(file)) continue;
    scanLicenseSecrets(file, execFileSync('git', ['show', ':' + file], { maxBuffer: 64 * 1024 * 1024 }), true);
  }

  const files = [...sourceFiles('src'), ...sourceFiles('api'), ...sourceFiles('functions'), 'vite.config.ts'];
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    if (file.startsWith('src/__tests__/')) continue;
    const report = (index, rule) => {
      process.stderr.write(`${file}:${text.slice(0, index).split('\n').length}: ${rule}\n`);
      process.exitCode = 1;
    };
    for (const [pattern, rule] of rules) {
      for (const hit of text.matchAll(pattern)) report(hit.index, rule);
    }
    for (const hit of text.matchAll(secret)) report(hit.index, 'possible hard-coded credential');
    if (!file.startsWith('src/components/base/') && file.endsWith('.tsx')) {
      const hits = [...text.matchAll(palette)];
      const budget = existingPaletteUses[file] ?? 0;
      if (hits.length > budget) report(hits[budget].index, 'use BoardUI semantic colors (raw palette count increased)');
    }
  }
  if (!process.exitCode) process.stdout.write(`Lint passed (${files.length} source files).\n`);
}
