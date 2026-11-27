import { createElement, useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MethodologyClinicPanel } from '@/components/MethodologyClinicPanel';
import { DEFAULT_RESUME_DOCUMENT } from '@/core/sampleResumes';
import { I18nProvider, UI_LOCALE_STORAGE_KEY } from '@/core/i18n';
import type { ResumeDocument } from '@/core/resumeSchema';
import { verifyEditedCandidate } from '@/methodology/aiRiskGuard';
import {
  analyzeResumeProseTightening,
  replaceResumeOpeningVerb,
  tightenSingleBulletProse,
} from '@/methodology/proseTightenerEngine';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';

const optimizationBullets = [
  '优化 SQL 查询路径，调整执行计划并降低平均响应时间 25%。',
  '优化首屏加载延迟，P99 从 200ms 降到 150ms。',
  '优化交互流程，通过重构审批页面减少操作步骤 20%。',
  '优化构建流水线，缩短发布耗时 15%。',
];
const widowBullet = '在项目开发过程中，重构高并发订单查询接口并完善故障监测方案，降低查询延迟并补齐降级回退策略。';
const skillGroup = { id: 'stack', category: '技术栈', items: ['熟练使用 TypeScript', 'Redis'] };

function makeDoc(experience: string[], projects: string[] = []): ResumeDocument {
  const base = DEFAULT_RESUME_DOCUMENT;
  return {
    ...base,
    targetJd: '',
    layout: { ...base.layout, templateId: 'ats-standard', fontScale: 'md' },
    experience: [{
      ...base.experience[0],
      bullets: experience.map((text, index) => ({ id: `experience-${index}`, text, methodologyTag: 'XYZ' })),
    }],
    projects: projects.length ? [{
      ...base.projects[0],
      bullets: projects.map((text, index) => ({ id: `project-${index}`, text })),
    }] : [],
    skills: [],
  };
}

function verbScore(doc: ResumeDocument) {
  return auditResumeDocument(doc).dimensions.find(({ key }) => key === 'verbs')?.score;
}

describe('resume prose tightening', () => {
  it('locates a 4/6 cross-section cluster and only offers context-matched tier 0 edits', () => {
    const doc = makeDoc([
      optimizationBullets[0],
      optimizationBullets[1],
      '构建故障监测方案，将告警误报比例降低 30%。',
    ], [
      optimizationBullets[2],
      optimizationBullets[3],
      '落地自动化回归测试，使线上回滚率下降 5%。',
    ]);
    expect(verbScore(doc)).toBeLessThan(100);
    expect(auditResumeDocument(doc).actionableChecklist).toContainEqual(expect.objectContaining({
      id: 'repeated-opening-verbs',
      message: expect.stringContaining('起笔动词高度重复'),
      targetRef: { section: 'experience', bulletId: 'experience-0' },
    }));
    const { repeatedVerbClusters } = analyzeResumeProseTightening(doc);
    expect(repeatedVerbClusters).toHaveLength(1);
    const cluster = repeatedVerbClusters[0];
    expect(cluster).toMatchObject({ verb: '优化', count: 4, ratio: 4 / 6, ownershipTier: 0 });
    expect(cluster.occurrences.map(({ recommendedAlternatives }) => recommendedAlternatives)).toEqual([
      ['调优'], ['压降'], ['重塑'], ['提速'],
    ]);
    cluster.occurrences.forEach(({ recommendedAlternatives }, index) => {
      const before = optimizationBullets[index];
      const after = replaceResumeOpeningVerb(before, recommendedAlternatives[0]);
      expect(after).toBe(recommendedAlternatives[0] + before.slice(2));
      expect(verifyEditedCandidate(before, after!).passed).toBe(true);
      expect(replaceResumeOpeningVerb(before, '主导')).toBeUndefined();
      expect(replaceResumeOpeningVerb(before, '独立负责')).toBeUndefined();
    });
    const diversified = makeDoc(optimizationBullets.map((text, index) =>
      replaceResumeOpeningVerb(text, cluster.occurrences[index].recommendedAlternatives[0])!,
    ));
    expect(verbScore(diversified)).toBe(100);
  });

  it('uses the 35% rule only when there are at least four nonempty bullets', () => {
    const partial = makeDoc([optimizationBullets[0], optimizationBullets[1], '重构支付接口']);
    expect(analyzeResumeProseTightening(partial).repeatedVerbClusters).toEqual([]);
    const mixed = makeDoc([...partial.experience[0].bullets.map(({ text }) => text), '设计灰度发布策略']);
    expect(analyzeResumeProseTightening(mixed).repeatedVerbClusters[0]).toMatchObject({ count: 2, ratio: 0.5 });
  });

  it('keeps collaboration and leadership in their original scope', () => {
    const doc = makeDoc([
      '参与构建支付系统，覆盖 8 个接口。',
      '参与落地回滚方案，覆盖 3 个环境。',
      '参与攻坚订单过载问题，日均告警下降 20%。',
      '主导跨团队应用迁移。',
      '主导业务转型项目。',
      '主导缓存专项改造。',
    ]);
    const clusters = analyzeResumeProseTightening(doc).repeatedVerbClusters;
    expect(clusters.map(({ verb, ownershipTier }) => [verb, ownershipTier])).toEqual([['参与', 0], ['主导', 1]]);
    expect(clusters[0].occurrences.map(({ recommendedAlternatives }) => recommendedAlternatives)).toEqual([
      ['协同构建'], ['配合落地'], ['联合攻坚'],
    ]);
    expect(clusters[1].occurrences.map(({ recommendedAlternatives }) => recommendedAlternatives[0])).toEqual(['统筹', '推进', '牵头']);
    const before = doc.experience[0].bullets[0].text;
    expect(replaceResumeOpeningVerb(before, '协同构建')).toBe('协同构建支付系统，覆盖 8 个接口。');
    expect(replaceResumeOpeningVerb(before, '统筹')).toBeUndefined();
    expect(replaceResumeOpeningVerb('参与构建器优化', '协同构建')).toBeUndefined();
  });

  it('recognizes ownership qualifiers before the opening action', () => {
    const doc = makeDoc(['独立负责支付系统维护', '独立负责回滚方案设计', '统筹监控平台建设', '优化接口性能']);
    const [cluster] = analyzeResumeProseTightening(doc).repeatedVerbClusters;
    expect(cluster).toMatchObject({ verb: '独立负责', count: 2, ownershipTier: 2 });
    expect(cluster.occurrences[0].recommendedAlternatives).toEqual(['独立承担']);
    expect(replaceResumeOpeningVerb(doc.experience[0].bullets[0].text, '独立承担')).toBe('独立承担支付系统维护');
  });

  it('normalizes English opening case and spelling while preserving the replacement’s casing', () => {
    const doc = makeDoc([
      'Optimized SQL queries with PostgreSQL 15.4.',
      'optimised latency by 30%.',
      'Optimized the bundle size by 45%.',
      'Built a billing service with Go.',
    ]);
    const [cluster] = analyzeResumeProseTightening(doc).repeatedVerbClusters;
    expect(cluster).toMatchObject({ verb: 'optimized', count: 3, ownershipTier: 0 });
    expect(cluster.occurrences.map(({ recommendedAlternatives }) => recommendedAlternatives)).toEqual([
      ['tuned'], ['reduced'], ['reduced'],
    ]);
    expect(replaceResumeOpeningVerb(doc.experience[0].bullets[0].text, 'tuned')).toBe('Tuned SQL queries with PostgreSQL 15.4.');
  });

  it('removes Chinese grammatical shells without losing the exact entity or P99 result', () => {
    const text = '在日常项目开发过程中主要负责对高并发订单查询接口进行了相关的重构工作，使 P99 延迟降低了 45%。';
    const { tightenedText, removedFluffTokens } = tightenSingleBulletProse(text, 'zh-CN');
    expect(tightenedText).toBe('重构高并发订单查询接口，使 P99 延迟降低了 45%。');
    expect(text.length - tightenedText.length).toBeGreaterThanOrEqual(8);
    expect(removedFluffTokens).toContain('进行了相关的');
    expect(verifyEditedCandidate(text, tightenedText).passed).toBe(true);
  });

  it('preserves technical versions, time windows, qualifiers, and collaboration in both languages', () => {
    const zh = '在将 PostgreSQL 15.4 从单节点迁移到集群的过程中，协助团队进行了深入的优化处理，P99 延迟降低至少 45%。';
    const en = 'Responsible for working on the development of a Node.js 20.11 service in conjunction with the SRE team, reducing P99 latency by at least 45% on a weekly basis.';
    const zhResult = tightenSingleBulletProse(zh).tightenedText;
    const enResult = tightenSingleBulletProse(en, 'en-US').tightenedText;
    expect(zhResult).toBe('在将 PostgreSQL 15.4 从单节点迁移到集群时，协助团队优化，P99 延迟降低至少 45%。');
    expect(enResult).toBe('Responsible for developing a Node.js 20.11 service together with the SRE team, reducing P99 latency by at least 45% weekly.');
    expect(verifyEditedCandidate(zh, zhResult).passed).toBe(true);
    expect(verifyEditedCandidate(en, enResult).passed).toBe(true);
  });

  it('leaves quoted technical literals and guard-rejected candidates intact', () => {
    const literal = 'Updated the `in order to` metadata key in Node.js 20.11.';
    const placeholder = '在项目开发过程中进行了深入的优化处理，使 P99 延迟降低 [待填：X%]。';
    expect(verifyEditedCandidate(placeholder, placeholder).passed).toBe(false);
    for (const text of [literal, placeholder]) {
      expect(tightenSingleBulletProse(text)).toEqual({ tightenedText: text, removedFluffTokens: [] });
    }
  });

  it('finds a three-character widow and returns a verified diff that saves one line', () => {
    const doc = makeDoc([widowBullet]);
    const report = analyzeResumeProseTightening(doc);
    expect(report.totalLinesSaveable).toBe(1);
    expect(report.widowCandidates).toHaveLength(1);
    const candidate = report.widowCandidates[0];
    expect(candidate).toMatchObject({
      bulletId: 'experience-0', estimatedLines: 2, excessCharsOnLastLine: 3,
      tightenedLines: 1, linesSaved: 1, riskClean: true,
    });
    expect(candidate.lastLineFillRatio).toBeCloseTo(3 / 43);
    expect(candidate.lastLineFillRatio).toBeLessThan(0.18);
    expect(candidate.diffTokens.filter(({ type }) => type !== 'removed').map(({ value }) => value).join('')).toBe(candidate.tightenedText);
    expect(verifyEditedCandidate(widowBullet, candidate.tightenedText).passed).toBe(true);
  });

  it('uses template width, font scaling, and measured line overrides including the strict 18% cutoff', () => {
    const doc = makeDoc([widowBullet]);
    expect(analyzeResumeProseTightening({ ...doc, layout: { ...doc.layout, fontScale: 'sm' } }).widowCandidates).toEqual([]);
    expect(analyzeResumeProseTightening({ ...doc, layout: { ...doc.layout, templateId: 'sidebar-ink-pro' } }).widowCandidates).toEqual([]);
    const measure = (lines: number, lastLineRatio: number) => analyzeResumeProseTightening(doc, {
      measuredBulletLineMap: new Map([['experience-0', { lines, lastLineRatio }]]),
    }).widowCandidates;
    expect(measure(1, 0.9)).toEqual([]);
    expect(measure(2, 0.18)).toEqual([]);
    expect(measure(3, 0.125)[0]).toMatchObject({ estimatedLines: 3, lastLineFillRatio: 0.125, tightenedLines: 2, linesSaved: 1 });
  });

  it('finds skill proficiency prefixes and preserves names, versions, and unprefixed skills', () => {
    const doc = { ...makeDoc([]), skills: [{ ...skillGroup, items: [...skillGroup.items, 'Familiar with PostgreSQL 16.2', '熟悉度指标'] }] };
    expect(analyzeResumeProseTightening(doc).skillPrefixPollutions).toEqual([
      { groupId: 'stack', category: '技术栈', rawItem: '熟练使用 TypeScript', cleanedItem: 'TypeScript' },
      { groupId: 'stack', category: '技术栈', rawItem: 'Familiar with PostgreSQL 16.2', cleanedItem: 'PostgreSQL 16.2' },
    ]);
  });

  it('applies each clinic action to the latest document and preserves earlier edits', async () => {
    const user = userEvent.setup();
    const document = { ...makeDoc([...optimizationBullets, widowBullet]), skills: [skillGroup] };
    const onChangeDocument = vi.fn<(next: ResumeDocument) => void>();
    function ClinicHarness() {
      const [current, setCurrent] = useState(document);
      return createElement(MethodologyClinicPanel, {
        document: current,
        audit: auditResumeDocument(current),
        canUseBatchRewrite: false,
        canExportAuditReport: false,
        isBatchRunning: false,
        onRunBatchRewrite: vi.fn(),
        onExportAuditReport: vi.fn(),
        onOpenUpgradeModal: vi.fn(),
        onInsertCoachedBullet: vi.fn(),
        onChangeDocument: (next) => {
          onChangeDocument(next);
          setCurrent(next);
        },
      });
    }
    render(createElement(ClinicHarness));
    await user.click(screen.getByRole('button', { name: /文风精炼 · 同质动词与孤行省行/ }));
    await user.click(screen.getByRole('button', { name: '一键精简' }));
    await user.click(screen.getByRole('button', { name: '调优' }));
    await user.click(screen.getByRole('button', { name: '一键还原纯净 ATS 技能词' }));
    expect(onChangeDocument).toHaveBeenCalledTimes(3);
    const result = onChangeDocument.mock.lastCall?.[0];
    expect(result?.experience[0].bullets[4]).toEqual({
      ...document.experience[0].bullets[4], text: tightenSingleBulletProse(widowBullet).tightenedText,
    });
    expect(result?.experience[0].bullets[0].text).toBe(`调优${optimizationBullets[0].slice(2)}`);
    expect(result?.skills[0].items).toEqual(['TypeScript', 'Redis']);
    expect(screen.queryByRole('button', { name: '一键还原纯净 ATS 技能词' })).not.toBeInTheDocument();
  });

  it('localizes the card and reports English skill labels without a BYOK configuration', async () => {
    const user = userEvent.setup();
    const previousLocale = localStorage.getItem(UI_LOCALE_STORAGE_KEY);
    const previousLang = window.document.documentElement.lang;
    localStorage.setItem(UI_LOCALE_STORAGE_KEY, 'en-US');
    const document: ResumeDocument = {
      ...makeDoc([]), locale: 'en-US', skills: [{ ...skillGroup, items: ['Proficient in TypeScript'] }],
    };
    const view = render(createElement(I18nProvider, null, createElement(MethodologyClinicPanel, {
      document,
      audit: auditResumeDocument(document),
      canUseBatchRewrite: false,
      canExportAuditReport: false,
      isBatchRunning: false,
      onRunBatchRewrite: vi.fn(),
      onExportAuditReport: vi.fn(),
      onOpenUpgradeModal: vi.fn(),
      onInsertCoachedBullet: vi.fn(),
      onChangeDocument: vi.fn(),
    })));
    try {
      const title = /Prose tightening · Repeated verbs and widow lines/;
      await user.click(screen.getByRole('button', { name: title }));
      expect(screen.getByRole('button', { name: 'Clean ATS skill labels' })).toBeEnabled();
    } finally {
      view.unmount();
      if (previousLocale === null) localStorage.removeItem(UI_LOCALE_STORAGE_KEY);
      else localStorage.setItem(UI_LOCALE_STORAGE_KEY, previousLocale);
      window.document.documentElement.lang = previousLang;
    }
  });
});
