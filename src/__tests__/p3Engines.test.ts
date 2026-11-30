import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { navigateToRoute, resolveAppRoute, useAppRoute } from '../core/appRouter';
import { I18nProvider, UI_LOCALE_STORAGE_KEY, UI_MESSAGES, translateUi, useI18n } from '../core/i18n';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import type { ResumeDocument } from '../core/resumeSchema';
import {
  BATCH_JD_QUEUE_KEY,
  buildTailoredDocumentFromJd,
  loadBatchJdQueue,
  parseBulkJdInput,
  runBatchJdAnalysis,
  saveBatchJdQueue,
} from '../methodology/batchJdQueue';
import { auditResumeDocument } from '../methodology/resumeAuditEngine';
import { resolveFontStack } from '../templates/designTokens';
import {
  R2_FONT_CONFIG_KEY,
  R2_FONT_PACKS,
  getR2FontBaseUrl,
  loadR2FontPack,
  normalizeR2FontBaseUrl,
  resolveEffectiveFontFamily,
  setR2FontBaseUrl,
  unloadAllR2FontPacks,
} from '../templates/r2FontLoader';

const initialLang = document.documentElement.lang;

beforeEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
});

afterEach(() => {
  cleanup();
  unloadAllR2FontPacks();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  document.documentElement.lang = initialLang;
});

const masterResume: ResumeDocument = {
  ...DEFAULT_RESUME_DOCUMENT,
  basics: { ...DEFAULT_RESUME_DOCUMENT.basics, headline: '', summary: '' },
  experience: [{
    ...DEFAULT_RESUME_DOCUMENT.experience[0],
    company: 'CV-Tailor',
    role: '软件工程师',
    department: '',
    techStack: [],
    bullets: [{ id: 'bullet-1', text: '使用 React 构建招聘工作台，首屏耗时降低 30%。' }],
  }],
  projects: [],
  skills: [{ id: 'skills-1', category: '平台工程', items: ['Kubernetes'] }],
  customSections: [{ id: 'portfolio', title: '作品集', items: ['独立撰写技术文章'] }],
  education: [],
  certifications: [],
};

const jobs = () => parseBulkJdInput([
  '# 岗位：后端工程师',
  'K8s Kafka',
  '# 岗位：前端工程师',
  'React',
  '# 岗位：设计师',
  'Figma',
].join('\n'));

const i18nWrapper = ({ children }: { children: ReactNode }) => createElement(I18nProvider, { children });
const fontBase = 'https://fonts.example.com/assets';
const fontSelector = 'link[data-r2-font-pack]';

describe('release and documentation gates', () => {
  it('requires the PDF.js-compatible Node minimum in package and deployment instructions', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(pkg.engines.node).toBe('>=22.13.0');
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
    expect(lock.packages[''].engines.node).toBe(pkg.engines.node);
    for (const file of ['README.md', 'README.en.md', 'CONTRIBUTING.md', 'docs/DEPLOYMENT.md', 'docs/BYOK_PROVIDERS.md']) {
      expect(readFileSync(file, 'utf8'), file).toContain('>=22.13.0');
    }
  });

  it('rejects a stale lockfile engine, zero presets, a missing screenshot, and an empty screenshot', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'tailorcv-docs-gate-'));
    try {
      for (const rel of ['scripts/docs-check.mjs', 'src/byok/byokProtocols.ts', 'docs/BYOK_PROVIDERS.md']) {
        mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        copyFileSync(rel, path.join(root, rel));
      }
      writeFileSync(path.join(root, 'package.json'), JSON.stringify({ engines: { node: '>=22.13.0' } }));
      writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ packages: { '': { engines: { node: '>=20.0.0' } } } }));
      writeFileSync(path.join(root, 'src/byok/byokClient.ts'), 'export const PROVIDER_PRESETS = [];\nexport const DEFAULT_BYOK_CONFIG = {};');
      mkdirSync(path.join(root, 'docs/assets'));
      for (const [id, contents] of [['studio-workspace', 'fixture'], ['landing-hero', 'fixture'], ['ats-standalone', '']]) {
        writeFileSync(path.join(root, `docs/assets/${id}.png`), contents);
      }
      const result = spawnSync(process.execPath, [path.join(root, 'scripts/docs-check.mjs')], { encoding: 'utf8', windowsHide: true });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Node engine mismatch: package.json is >=22.13.0, package-lock.json root is >=20.0.0');
      expect(result.stderr).toContain('Could not parse any BYOK preset IDs');
      expect(result.stderr).toContain('Missing or empty README screenshots: docs/assets/ats-standalone.png, docs/assets/batch-jd-queue.png');
    } finally {
      rmSync(root, { recursive: true });
    }
  });
});

describe('batch JD queue', () => {
  it.each([
    ['前端架构师', 'TypeScript、React、流式交互、AI 工作台', 'frontend', 'deedy-modern-pro'],
    ['AI 工程师', 'RAG、PyTorch、推理部署，论文加分', 'ai-algorithm', 'ai-architect-pro'],
    ['研发架构师', 'Kubernetes、分布式系统、高并发', 'backend', 'silicon-architect'],
    ['博士后研究员', 'PhD，主导实验室课题及发表论文', 'frontend', 'academic-research-pro'],
    ['数据科学研究员', '负责科研项目与实验验证。', 'frontend', 'academic-research-pro'],
    ['生物医药研发研究员', '负责科研项目与实验验证。', 'frontend', 'academic-research-pro'],
    ['实验设计研究员', '负责科研项目与实验验证。', 'frontend', 'academic-research-pro'],
    ['产品经理（论文检索平台路线图与商业转化）', '负责论文检索平台路线图与商业转化，推动学术平台交付。', 'product', 'product-growth-pro'],
    ['产品主管（学术期刊论文检索平台）', '负责学术期刊论文检索平台路线图、转化率与业务交付。', 'product', 'product-growth-pro'],
    ['策略产品', '面向学术期刊和论文检索平台规划商业策略。', 'product', 'product-growth-pro'],
    ['品牌负责人', '面向学术期刊和论文检索平台的品牌运营。', 'operations', 'product-growth-pro'],
    ['数据主管', '维护学术期刊及论文管道。', 'backend', 'silicon-architect'],
    ['法务', '负责学术期刊论文平台合同。', 'general-function', 'ats-standard'],
    ['HR', '为学术期刊论文平台招聘。', 'general-function', 'ats-standard'],
    ['高级前端架构师（AI 工作台）', '为博士用户开发论文检索和课题协作工作台。', 'frontend', 'deedy-modern-pro'],
    ['AI 研究员 / 博士后', '负责 CCF-A 论文发表与课题研究。', 'frontend', 'academic-research-pro'],
    ['增长运营', '负责学术平台拉新，博士资源优先。', 'operations', 'product-growth-pro'],
    ['UI 设计师', '设计科研项目和论文阅读界面。', 'design', 'swiss-minimal'],
    ['投行分析师', '协作科研机构并解读论文。', 'general-function', 'finance-consulting-pro'],
    ['校招管培生', '面向学术平台，支持论文业务。', 'general-function', 'campus-honors-pro'],
    ['事业部总监', '管理科研客户和论文业务。', 'management', 'executive-slate-pro'],
    ['平台工程师', '维护学术平台及论文系统。', 'backend', 'silicon-architect'],
    ['项目专员', '处理论文内容。', 'frontend', 'ats-standard'],
    ['项目专员', '负责 SCI 论文发表和实验室课题。', 'frontend', 'academic-research-pro'],
  ] as const)('classifies %s consistently for scoring, template choice and derivation', async (roleTitle, jdText, category, template) => {
    const master: ResumeDocument = { ...masterResume, targetProfile: { ...masterResume.targetProfile, roleCategory: 'frontend' } };
    const current: ResumeDocument = { ...master, targetProfile: { ...master.targetProfile, roleCategory: 'design' } };
    const [item] = await runBatchJdAnalysis(master, parseBulkJdInput(`# 岗位：${roleTitle}\n${jdText}`), { currentResume: current });
    expect(item.result?.recommendedTemplateId).toBe(template);
    expect(buildTailoredDocumentFromJd(master, item).doc.targetProfile.roleCategory).toBe(category);
  });

  it('parses three divider styles, CJK and English metadata, and leaves inline dashes intact', () => {
    const input = [
      ' --- ', '公司：星河科技 | 岗位：高级前端工程师', '开发跨端组件 --- 保持一致性',
      '===', 'Backend Engineer @ Northwind', 'Kubernetes and Kafka',
      '# 岗位：资深设计师', '公司：纸飞机', '', '构建设计系统',
      '---', '===', '',
    ].join('\r\n');
    const rows = parseBulkJdInput(input);
    expect(rows.map(({ company, roleTitle, jdText }) => ({ company, roleTitle, jdText }))).toEqual([
      { company: '星河科技', roleTitle: '高级前端工程师', jdText: '开发跨端组件 --- 保持一致性' },
      { company: 'Northwind', roleTitle: 'Backend Engineer', jdText: 'Kubernetes and Kafka' },
      { company: '纸飞机', roleTitle: '资深设计师', jdText: '构建设计系统' },
    ]);
    expect(new Set(rows.map(({ id }) => id)).size).toBe(3);
    expect(parseBulkJdInput('---\n===\n ')).toEqual([]);
    expect(parseBulkJdInput('React - TypeScript')[0].jdText).toBe('React - TypeScript');
  });

  it('runs one job at a time by default and ranks by the existing audit JD dimension', async () => {
    const input = jobs();
    const onProgress = vi.fn();
    const result = await runBatchJdAnalysis(masterResume, input, { onProgress });
    expect(onProgress.mock.calls.map(([item, index, total]) => [item.status, index, total])).toEqual([
      ['analyzing', 0, 3], ['done', 0, 3], ['analyzing', 1, 3], ['done', 1, 3],
      ['analyzing', 2, 3], ['done', 2, 3],
    ]);
    expect(result.map(({ id }) => id)).toEqual([input[1].id, input[0].id, input[2].id]);
    const audit = auditResumeDocument({ ...masterResume, targetJd: 'React', targetRole: '前端工程师',
      targetProfile: { ...masterResume.targetProfile, roleCategory: 'frontend' } });
    expect(result[0].result).toMatchObject({
      overallScore: audit.overallScore,
      jdFitScore: audit.dimensions.find(({ key }) => key === 'jdAlignment')?.score,
      matchedKeywords: ['React'],
    });
    expect(result[0].result?.priorityActions.length).toBeLessThanOrEqual(3);
    expect(result[1].result?.recommendedTemplateId).toBe('silicon-architect');
    expect(input.every(({ status, result: auditResult }) => status === 'pending' && !auditResult)).toBe(true);
  });

  it('limits concurrent jobs and returns the same diagnoses as serial execution', async () => {
    const input = jobs();
    const onProgress = vi.fn();
    const processing = runBatchJdAnalysis(masterResume, input, { concurrency: 2, onProgress });
    expect(onProgress.mock.calls.map(([row, index]) => [row.status, index])).toEqual([
      ['analyzing', 0], ['analyzing', 1],
    ]);
    const parallel = await processing;
    const serial = await runBatchJdAnalysis(masterResume, input);
    expect(parallel.map(({ id, result }) => [id, result])).toEqual(serial.map(({ id, result }) => [id, result]));
  });

  it('distinguishes master evidence and real gaps using the existing synonym matcher', async () => {
    const [job] = jobs();
    const [result] = await runBatchJdAnalysis(masterResume, [job], {
      currentResume: { ...masterResume, skills: [] },
    });
    expect(result.result).toMatchObject({
      matchedKeywords: [],
      masterRecoverableKeywords: ['K8s'],
      missingKeywords: ['Kafka'],
    });
  });

  it('keeps complete jobs and restores unfinished jobs when aborted after the first result', async () => {
    const input = jobs();
    const controller = new AbortController();
    const onProgress = vi.fn((item) => {
      if (item.status === 'done') controller.abort();
    });
    const rows = await runBatchJdAnalysis(masterResume, input, { concurrency: 2, signal: controller.signal, onProgress });
    expect(rows.map(({ status }) => status)).toEqual(['done', 'pending', 'pending']);
    expect(rows[1]).toEqual(input[1]);
    expect(rows[2]).toEqual(input[2]);
    expect(onProgress.mock.calls.map(([item]) => item.status)).toEqual(['analyzing', 'analyzing', 'done', 'pending']);
  });

  it('leaves a pre-aborted queue untouched and never emits progress', async () => {
    const input = jobs();
    const onProgress = vi.fn();
    const signal = AbortSignal.abort();
    await expect(runBatchJdAnalysis(masterResume, input, { signal, onProgress })).resolves.toEqual(input);
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('isolates empty inputs and audit errors from other jobs', async () => {
    const [ok] = jobs();
    const [empty] = parseBulkJdInput('# 岗位：只有标题');
    const results = await runBatchJdAnalysis(masterResume, [empty, ok]);
    expect(results[0].status).toBe('done');
    expect(results[1]).toMatchObject({ id: empty.id, status: 'error', errorMessage: 'JD is empty.' });
    const malformed = { ...ok, jdText: null } as unknown as typeof ok;
    const rows = await runBatchJdAnalysis(masterResume, [malformed, ok]);
    expect(rows.map(({ status }) => status)).toEqual(['done', 'error']);
    expect(rows[1].errorMessage).toBeTruthy();
  });

  it('recovers valid local rows, including interrupted jobs and jobs with damaged results', async () => {
    const [job] = jobs();
    const [done] = await runBatchJdAnalysis(masterResume, [job]);
    const started = { ...job, id: 'interrupted', status: 'analyzing' as const };
    expect(saveBatchJdQueue([done, started])).toBe(true);
    expect(loadBatchJdQueue()).toEqual([done, { ...started, status: 'pending' }]);
    localStorage.setItem(BATCH_JD_QUEUE_KEY, JSON.stringify([null, done, { ...done, id: 'damaged', result: 'invalid' }]));
    expect(loadBatchJdQueue()).toEqual([done, { ...job, id: 'damaged', updatedAt: done.updatedAt, status: 'pending' }]);
    localStorage.setItem(BATCH_JD_QUEUE_KEY, '{invalid');
    expect(loadBatchJdQueue()).toEqual([]);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(saveBatchJdQueue([done])).toBe(false);
  });

  it('clones all resume content and produces index metadata and recovery hints for the caller', async () => {
    const snapshot = structuredClone(masterResume);
    const [item] = await runBatchJdAnalysis(masterResume, jobs().slice(0, 1), {
      currentResume: { ...masterResume, skills: [] },
    });
    const { doc, meta, masterRecoverableKeywords } = buildTailoredDocumentFromJd(masterResume, { ...item, company: 'Northwind' });
    expect(doc.id).not.toBe(masterResume.id);
    expect(doc).toEqual({ ...masterResume, id: doc.id, title: 'Northwind · 后端工程师',
      updatedAt: doc.updatedAt, targetJd: 'K8s Kafka', targetRole: '后端工程师',
      targetProfile: { ...masterResume.targetProfile, roleCategory: 'backend', roleSubcategory: '' } });
    expect(meta).toMatchObject({ role: 'tailored', parentId: masterResume.id, targetJobTitle: '后端工程师' });
    expect(masterRecoverableKeywords).toEqual(['K8s']);
    doc.customSections[0].items.push('新内容');
    doc.experience[0].bullets[0].text = '定向版内容';
    masterRecoverableKeywords.push('Kafka');
    expect(masterResume).toEqual(snapshot);
    expect(item.result?.masterRecoverableKeywords).toEqual(['K8s']);
  });
});

describe('R2 font loader', () => {
  const fontsDescriptor = Object.getOwnPropertyDescriptor(document, 'fonts');
  const load = vi.fn<FontFaceSet['load']>();

  beforeEach(() => {
    load.mockReset().mockResolvedValue([{} as FontFace]);
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load } });
  });

  afterEach(() => {
    if (fontsDescriptor) Object.defineProperty(document, 'fonts', fontsDescriptor);
    else Reflect.deleteProperty(document, 'fonts');
  });

  it('removes all old remote styles when switching packs or Base URL', async () => {
    const old = loadR2FontPack('inter-latin', fontBase);
    const oldLink = document.querySelector<HTMLLinkElement>(fontSelector)!;
    oldLink.dispatchEvent(new Event('load'));
    const oldResult = await old;
    expect(oldResult.status).toBe('loaded');
    const orphan = document.createElement('link');
    orphan.dataset.r2FontPack = 'orphan';
    document.head.appendChild(orphan);
    const next = loadR2FontPack('noto-serif-sc', fontBase);
    const nextLink = document.querySelector<HTMLLinkElement>(fontSelector)!;
    expect(nextLink.dataset.r2FontPack).toBe('noto-serif-sc');
    expect(document.head.querySelectorAll(fontSelector)).toHaveLength(1);
    expect(oldLink.isConnected).toBe(false);
    expect(orphan.isConnected).toBe(false);
    expect(resolveEffectiveFontFamily('system-ui', 'inter-latin', oldResult)).toBe('system-ui');
    expect(setR2FontBaseUrl('https://replacement.example')).toBe(true);
    expect(nextLink.isConnected).toBe(false);
    await expect(next).resolves.toMatchObject({ status: 'fallback', reason: 'unloaded' });
    expect(document.head.querySelectorAll(fontSelector)).toHaveLength(0);
  });

  it('makes no requests when unconfigured and falls back to the exact system stack', async () => {
    vi.stubEnv('VITE_R2_FONT_BASE_URL', undefined);
    expect(getR2FontBaseUrl()).toBe('');
    await expect(loadR2FontPack('noto-serif-sc')).resolves.toMatchObject({
      status: 'disabled', effectiveFontFamily: resolveFontStack('classic-serif', 'serif'),
    });
    expect(document.querySelectorAll(fontSelector)).toHaveLength(0);
    expect(load).not.toHaveBeenCalled();
    expect(R2_FONT_PACKS.map(({ id }) => id)).toEqual(['noto-sans-sc', 'noto-serif-sc', 'lxgw-wenkai', 'inter-latin']);
  });

  it.each([
    'javascript:alert(1)', 'http://fonts.example.com', 'http://localhost.example.com', '//fonts.example.com',
    'https://account:pass@fonts.example.com', 'https://fonts.example.com?path=other', 'https:///fonts.example.com',
  ])('rejects an invalid font base without touching the DOM (%s)', async (url) => {
    expect(normalizeR2FontBaseUrl(url)).toBeNull();
    expect(setR2FontBaseUrl(url)).toBe(false);
    await expect(loadR2FontPack('noto-sans-sc', url)).resolves.toMatchObject({ status: 'fallback', reason: 'invalid-base-url' });
    expect(document.querySelectorAll(fontSelector)).toHaveLength(0);
  });

  it('uses the environment default, persists a normalized override, and allows explicit opt-out', () => {
    vi.stubEnv('VITE_R2_FONT_BASE_URL', 'https://default.example.com/');
    expect(getR2FontBaseUrl()).toBe('https://default.example.com');
    expect(setR2FontBaseUrl(' https://fonts.example.com/assets/ ')).toBe(true);
    expect(getR2FontBaseUrl()).toBe(fontBase);
    expect(JSON.parse(localStorage.getItem(R2_FONT_CONFIG_KEY)!)).toBe(fontBase);
    expect(setR2FontBaseUrl('')).toBe(true);
    expect(getR2FontBaseUrl()).toBe('');
    vi.stubEnv('DEV', true);
    expect(normalizeR2FontBaseUrl('http://localhost:8787/')).toBe('http://localhost:8787');
    vi.stubEnv('DEV', false);
    expect(normalizeR2FontBaseUrl('http://localhost:8787/')).toBeNull();
  });

  it('probes a single slice, reuses the in-flight and completed link, and removes it on unload', async () => {
    const first = loadR2FontPack('noto-serif-sc', fontBase);
    const second = loadR2FontPack('noto-serif-sc', `${fontBase}/`);
    expect(first).toBe(second);
    const links = document.querySelectorAll<HTMLLinkElement>(fontSelector);
    expect(links).toHaveLength(1);
    expect(links[0].href).toBe(`${fontBase}/fonts/noto-serif-sc/result.css`);
    expect(links[0].rel).toBe('stylesheet');
    expect(load).not.toHaveBeenCalled();
    links[0].dispatchEvent(new Event('load'));
    const result = await first;
    expect(result.status).toBe('loaded');
    expect(result.effectiveFontFamily).toBe(`"Noto Serif SC", ${resolveFontStack('classic-serif', 'serif')}`);
    expect(load).toHaveBeenCalledExactlyOnceWith('16px "Noto Serif SC"', '简');
    expect(loadR2FontPack('noto-serif-sc', fontBase)).toBe(first);
    expect(resolveEffectiveFontFamily('Georgia, serif', 'noto-serif-sc', result)).toBe('"Noto Serif SC", Georgia, serif');
    expect(resolveEffectiveFontFamily('Georgia, serif', 'noto-sans-sc', result)).toBe('Georgia, serif');
    unloadAllR2FontPacks();
    expect(document.querySelectorAll(fontSelector)).toHaveLength(0);
    expect(resolveEffectiveFontFamily('Georgia, serif', 'noto-serif-sc', result)).toBe('Georgia, serif');
  });

  it.each(['stylesheet', 'font'] as const)('falls back at 2500ms even when the %s stalls', async (step) => {
    vi.useFakeTimers();
    load.mockImplementation(() => new Promise(() => {}));
    const done = vi.fn();
    const result = loadR2FontPack('lxgw-wenkai', fontBase);
    void result.then(done);
    if (step === 'font') document.querySelector(fontSelector)?.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(2499);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toMatchObject({
      status: 'fallback', reason: 'timeout', effectiveFontFamily: resolveFontStack('kaiti-scholar', 'serif'),
    });
    expect(document.querySelectorAll(fontSelector)).toHaveLength(0);
  });

  it('recovers from offline and stylesheet errors and retries a missing font', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await expect(loadR2FontPack('inter-latin', fontBase)).resolves.toMatchObject({ reason: 'offline' });
    expect(document.querySelectorAll(fontSelector)).toHaveLength(0);
    online.mockReturnValue(true);
    const networkFailure = loadR2FontPack('inter-latin', fontBase);
    document.querySelector(fontSelector)?.dispatchEvent(new Event('error'));
    await expect(networkFailure).resolves.toMatchObject({ status: 'fallback', reason: 'stylesheet-error' });
    load.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('Font download failed'));
    for (const reason of ['font-unavailable', 'font-unavailable']) {
      const fontFailure = loadR2FontPack('inter-latin', fontBase);
      document.querySelector(fontSelector)?.dispatchEvent(new Event('load'));
      await expect(fontFailure).resolves.toMatchObject({ status: 'fallback', reason });
    }
    const retried = loadR2FontPack('inter-latin', fontBase);
    document.querySelector(fontSelector)?.dispatchEvent(new Event('load'));
    const result = await retried;
    expect(result).toMatchObject({ status: 'loaded', effectiveFontFamily: resolveFontStack('neo-grotesk', 'sans') });
    expect(load).toHaveBeenLastCalledWith('16px "Inter"', 'A');
  });

  it('cancels a stale CDN request and settles in-flight requests on unload', async () => {
    const first = loadR2FontPack('noto-sans-sc', fontBase);
    const second = loadR2FontPack('noto-sans-sc', 'https://new.example.com');
    await expect(first).resolves.toMatchObject({ status: 'fallback', reason: 'unloaded' });
    expect(document.querySelectorAll(fontSelector)).toHaveLength(1);
    expect(document.querySelector<HTMLLinkElement>(fontSelector)?.href).toContain('new.example.com');
    unloadAllR2FontPacks();
    await expect(second).resolves.toMatchObject({ status: 'fallback', reason: 'unloaded' });
    expect(document.querySelectorAll(fontSelector)).toHaveLength(0);
  });
});

describe('UI i18n', () => {
  it('defaults to Chinese, persists selection, and updates the root HTML language', () => {
    const first = renderHook(useI18n, { wrapper: i18nWrapper });
    expect(first.result.current.locale).toBe('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');
    act(() => first.result.current.toggleLocale());
    expect(first.result.current.t('nav.studio')).toBe('Studio');
    expect(document.documentElement.lang).toBe('en-US');
    expect(localStorage.getItem(UI_LOCALE_STORAGE_KEY)).toBe('en-US');
    first.unmount();
    const second = renderHook(useI18n, { wrapper: i18nWrapper });
    expect(second.result.current.locale).toBe('en-US');
    act(() => second.result.current.setLocale('zh-CN'));
    expect(second.result.current.t('nav.studio')).toBe('工作台');
    expect(document.documentElement.lang).toBe('zh-CN');
  });

  it('replaces supplied parameters and preserves missing parameters and unknown keys', () => {
    expect(translateUi('zh-CN', 'batch.count', { count: 3 })).toBe('队列中有 3 个岗位');
    expect(translateUi('en-US', 'batch.progress', { completed: 0, total: 3 })).toBe('Processed 0 of 3 jobs');
    expect(translateUi('en-US', 'batch.progress', { completed: 1 })).toBe('Processed 1 of {total} jobs');
    expect(translateUi('en-US', 'unknown.key')).toBe('unknown.key');
    expect(translateUi('zh-CN', 'constructor')).toBe('constructor');
  });

  it('handles invalid or inaccessible storage while keeping locale changes functional', () => {
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'fr-FR');
    const first = renderHook(useI18n, { wrapper: i18nWrapper });
    expect(first.result.current.locale).toBe('zh-CN');
    first.unmount();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const second = renderHook(useI18n, { wrapper: i18nWrapper });
    act(() => second.result.current.toggleLocale());
    expect(second.result.current.locale).toBe('en-US');
    expect(document.documentElement.lang).toBe('en-US');
  });

  it('provides both translations and matching placeholder names for each UI key', () => {
    const entries = Object.entries(UI_MESSAGES);
    for (const [key, [zh, en]] of entries) {
      expect(translateUi('zh-CN', key), key).toBe(zh);
      expect(translateUi('en-US', key), key).toBe(en);
      expect(zh.trim(), key).not.toBe('');
      expect(en.trim(), key).not.toBe('');
      expect(zh.match(/\{\w+\}/g)?.sort(), key).toEqual(en.match(/\{\w+\}/g)?.sort());
    }
    expect(entries.filter(([key]) => key.startsWith('ats.dimension.'))).toHaveLength(6);
    expect(entries.filter(([key]) => key.startsWith('landing.guardrails.') && key !== 'landing.guardrails.title')).toHaveLength(5);
    expect(entries.filter(([key]) => key.startsWith('landing.workflow.') && key.endsWith('.title') && key !== 'landing.workflow.title')).toHaveLength(4);
  });
});

describe('SPA route resolver', () => {
  it.each([
    ['/', '', 'landing'], ['/studio', '', 'studio'], ['/ats/', '', 'ats'],
    ['/CV-Tailor/', '', 'landing'], ['/CV-Tailor/studio', '', 'studio'], ['/CV-Tailor/ats/', '', 'ats'],
    ['/cv-tailor/studio', '', 'studio'],
    ['/tailorcv/', '', 'landing'], ['/tailorcv/studio', '', 'studio'], ['/tailorcv/ats/', '', 'ats'],
    ['/tailorcv/', '#/studio?from=ats', 'studio'], ['/studio', '#/ats', 'ats'], ['/ats', '#/', 'landing'],
    ['/studio', '#features', 'studio'], ['/ats', '#/unknown', 'ats'], ['/anything', '#/unknown', 'landing'],
  ] as const)('resolves %s%s to %s', (pathname, hash, route) => {
    expect(resolveAppRoute({ pathname, hash })).toBe(route);
  });

  it.each(['/CV-Tailor/', '/tailorcv/'])('keeps the Pages path %s and query across navigation and scrolls on Hash and history changes', async (pathname) => {
    history.replaceState(null, '', `${pathname}?theme=dark`);
    const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const { result } = renderHook(useAppRoute);
    expect(result.current).toBe('landing');
    expect(scroll).not.toHaveBeenCalled();
    act(() => navigateToRoute('studio'));
    await waitFor(() => expect(result.current).toBe('studio'));
    expect(window.location.pathname).toBe(pathname);
    expect(window.location.search).toBe('?theme=dark');
    expect(window.location.hash).toBe('#/studio');
    expect(scroll).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
    act(() => navigateToRoute('ats'));
    await waitFor(() => expect(result.current).toBe('ats'));
    act(() => window.history.back());
    await waitFor(() => expect(result.current).toBe('studio'));
    act(() => navigateToRoute('landing'));
    await waitFor(() => expect(result.current).toBe('landing'));
    expect(window.location.hash).toBe('#/');
  });
});
