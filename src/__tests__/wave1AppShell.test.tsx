import { EventEmitter, once } from 'node:events';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, buildRedactedPrintDocument } from '../App';
import { DEFAULT_BYOK_CONFIG, saveByokConfig } from '../byok/byokClient';
import { toast } from '../components/base/toast/toast';
import type { MethodologyClinicPanelProps } from '../components/MethodologyClinicPanel';
import type { StoredSnapshot } from '../components/SnapshotDrawer';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import type { ResumeDocument, VerifiedFact } from '../core/resumeSchema';
import {
  ensureDefaultMasterIndex,
  loadActiveResume,
  loadResumeDocumentById,
  saveActiveResume,
  saveSnapshotsSafe,
} from '../core/storageRepository';
import * as optimizer from '../methodology/resumeOptimizer';

function resumeFixture(): ResumeDocument {
  const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
  doc.id = 'wave1-shell';
  doc.basics.summary = '参与平台研发和日常维护。';
  doc.experience = [
    {
      ...doc.experience[0],
      id: 'exp-order',
      company: '青松科技',
      role: '后端工程师',
      bullets: [
        { id: 'cache', text: '参与订单查询缓存维护。' },
        { id: 'queue', text: '参与消息消费逻辑维护。' },
      ],
    },
  ];
  doc.projects = [];
  return doc;
}

function seedStudio(doc: ResumeDocument) {
  ensureDefaultMasterIndex(doc);
  expect(saveActiveResume(doc).ok).toBe(true);
}

function flushSavedDoc() {
  act(() => window.dispatchEvent(new Event('pagehide')));
  return loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc;
}

function proposalFor(
  doc: ResumeDocument,
  polishedSummary: string,
  rewrites: Record<string, string>,
): optimizer.BatchPolishResult {
  const detailedUpdates: optimizer.BatchPolishResult['detailedUpdates'] = doc.experience.flatMap(
    (item) => item.bullets.filter(({ id }) => id in rewrites).map(({ id, text }) => ({
      bulletId: id,
      contextTitle: item.company,
      originalText: text,
      rewrittenText: rewrites[id],
      frameworkApplied: 'XYZ',
      rationale: 'Clarify existing work',
      diffTokens: optimizer.computeReadableDiff(text, rewrites[id]),
      defaultChecked: true,
      unverifiedNumbers: [],
      riskWarnings: [],
    })),
  );
  return {
    polishedSummary,
    originalSummary: doc.basics.summary,
    summaryRationale: 'Clarify existing work',
    summaryDiffTokens: optimizer.computeReadableDiff(doc.basics.summary, polishedSummary),
    summaryDefaultChecked: Boolean(polishedSummary),
    summaryUnverifiedNumbers: [],
    summaryRiskWarnings: [],
    bulletUpdates: detailedUpdates,
    detailedUpdates,
    reproducibilityHash: 'wave1-shell',
    fromDeterministicCache: false,
    seedUsed: 1,
    latencyMs: 1,
  };
}

const { observeClinic } = vi.hoisted(() => ({ observeClinic: vi.fn<(props: MethodologyClinicPanelProps) => void>() }));

vi.mock(import('../components/MethodologyClinicPanel'), async (importOriginal) => {
  const { MethodologyClinicPanel: Clinic } = await importOriginal();
  return {
    MethodologyClinicPanel: (props: MethodologyClinicPanelProps) => {
      observeClinic(props);
      return <Clinic {...props} />;
    },
  };
});

describe('Wave 1 Studio shell', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/#/studio');
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    observeClinic.mockClear();
  });

  afterEach(() => {
    cleanup();
    toast.dismiss();
    document.documentElement.classList.remove('dark');
    document.querySelector('meta[name="theme-color"]')?.remove();
    window.history.replaceState(null, '', '/');
    vi.restoreAllMocks();
  });

  it('redacts English contact and employer tokens without corrupting ordinary words', () => {
    const doc = resumeFixture();
    doc.locale = 'en-US';
    Object.assign(doc.basics, {
      fullName: 'Jean Example',
      location: 'Area',
      phone: '+33 6 12 34 56 78',
      email: 'jean@example.test',
      website: 'https://portfolio.example.test/profile',
    });
    doc.experience = ['Meta', 'AI', 'On', 'Open', 'Data'].map((company) => ({
      ...doc.experience[0], id: company, company,
    }));
    doc.basics.summary = 'metadata, database, email, ongoing, open-source, areas. Meta / AI / On / Open / Data in Area.';
    doc.enTranslation = { basics: { summary: 'Contact Jean Example: 06-12-34-56-78, ｊｅａｎ＠ｅｘａｍｐｌｅ．ｔｅｓｔ or https://portfolio.example.test/profile.' } };

    const masked = buildRedactedPrintDocument(doc);
    expect(masked.basics.summary).toBe('metadata, database, email, ongoing, open-source, areas. Company A / Company A / Company A / Company A / Company A in [City Redacted].');
    expect(masked.enTranslation?.basics?.summary).toBe('Contact [Redacted]: [Phone Redacted], [Email Redacted] or [Link Redacted].');
    expect(masked.experience[0].company).toBe('Company A');
    expect(buildRedactedPrintDocument({ ...doc, locale: 'zh-CN' }).enTranslation?.basics?.summary)
      .toBe('Contact [已脱敏]: [电话已脱敏], [邮箱已脱敏] or [链接已脱敏].');
  });

  it('adopts the English summary and allowed bullet without borrowing another employer’s number', async () => {
    const doc = resumeFixture();
    doc.locale = 'en-US';
    doc.experience.push({ ...doc.experience[0], id: 'exp-billing', company: '山脉科技', bullets: [{ id: 'billing', text: '参与账单维护。' }] });
    doc.enTranslation = {
      basics: { summary: 'Supported platform maintenance.' },
      experience: {
        'exp-order': { bullets: { cache: 'Maintained the order-query cache.', queue: 'Maintained message consumers.' } },
        'exp-billing': { bullets: { billing: 'Maintained billing services.' } },
      },
    };
    doc.verifiedFacts = [{
      id: 'billing-proof', question: 'What was the latency improvement?', answer: 'Reduced latency by 37%.',
      targetRef: 'experience:exp-billing:billing', createdAt: doc.updatedAt,
    }];
    seedStudio(doc);
    saveByokConfig({ ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-wave1-test-only', model: 'deepseek-chat' });
    vi.spyOn(optimizer, 'optimizeFullResumeBatchWithByok').mockImplementation(async ({ doc: source }) =>
      proposalFor(source, 'Supported platform services and maintenance.', {
        cache: 'Maintained the order-query cache and reduced latency by 37%.',
        queue: 'Maintained message-processing consumers.',
        billing: 'Maintained billing services and reduced latency by 37%.',
      }),
    );

    render(<App />);
    fireEvent.click(screen.getByRole('radio', { name: /方法论体检/ }));
    fireEvent.click(await screen.findByRole('button', { name: '试修 3 条' }));
    const review = await screen.findByRole('dialog');
    fireEvent.click(within(review).getByRole('button', { name: /采纳已选 \(4\)/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const saved = flushSavedDoc();
    expect(saved.basics.summary).toBe(doc.basics.summary);
    expect(saved.experience).toEqual(doc.experience);
    expect(saved.enTranslation?.basics?.summary).toBe('Supported platform services and maintenance.');
    expect(saved.enTranslation?.experience?.['exp-order']?.bullets).toEqual({
      cache: 'Maintained the order-query cache.', queue: 'Maintained message-processing consumers.',
    });
    expect(saved.enTranslation?.experience?.['exp-billing']?.bullets?.billing).toContain('37%');
    expect(saved.enTranslation?.blockMeta).toMatchObject({
      basics: { editedByUser: true },
      'exp:exp-order': { editedByUser: true },
      'exp:exp-billing': { editedByUser: true },
    });
  });

  it('keeps an untouched paid suggestion reviewable after a manual edit and undoes only its adoption', async () => {
    const doc = resumeFixture();
    seedStudio(doc);
    saveByokConfig({ ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-wave1-test-only', model: 'deepseek-chat' });
    const request = new EventEmitter();
    vi.spyOn(optimizer, 'optimizeFullResumeBatchWithByok').mockImplementation(async () => {
      await once(request, 'complete');
      return proposalFor(doc, '参与平台服务研发和维护。', {
        cache: '参与订单缓存维护及验证。', queue: '参与消息消费者维护与验证。',
      });
    });
    const showHistoryToast = vi.spyOn(toast, 'info');
    render(<App />);

    fireEvent.click(screen.getByRole('radio', { name: /方法论体检/ }));
    fireEvent.click(await screen.findByRole('button', { name: '试修 3 条' }));
    fireEvent.click(screen.getByRole('radio', { name: '内容与改写' }));
    const bulletLabel = /编辑履历要点：青松科技 · 后端工程师/;
    const [cache] = screen.getAllByLabelText(bulletLabel);
    const added = screen.getByRole('button', { name: '添加要点' });
    fireEvent.click(added);
    fireEvent.change(cache, { target: { value: '手动修改订单查询缓存说明。' } });

    await act(async () => { request.emit('complete'); });
    const review = await screen.findByRole('dialog');
    expect(within(review).getAllByText('原文已变更 · 已跳过')).toHaveLength(2);
    fireEvent.click(within(review).getByRole('button', { name: /采纳已选 \(1\)/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const bullets = screen.getAllByLabelText(bulletLabel);
    expect(bullets[0]).toHaveValue('手动修改订单查询缓存说明。');
    expect(bullets[1]).toHaveValue('参与消息消费者维护与验证。');
    expect(bullets[2]).toHaveValue('');

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(bullets[0]).toHaveValue('手动修改订单查询缓存说明。');
    expect(bullets[1]).toHaveValue(doc.experience[0].bullets[1].text);
    expect(bullets[2]).toHaveValue('');
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    const undoNotices = showHistoryToast.mock.calls.map(([title], index) => ({ title, id: showHistoryToast.mock.results[index].value }))
      .filter(({ title }) => title === '已撤销');
    expect(undoNotices).toHaveLength(2);
    expect(undoNotices[0].id).toBe(undoNotices[1].id);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(showHistoryToast.mock.lastCall?.[0]).toBe('已重做');
    expect(showHistoryToast.mock.results.at(-1)?.value).toBe(undoNotices[0].id);
  });

  it('writes delayed clinic results into the latest document and locks a newly adopted English skill', async () => {
    const doc = resumeFixture();
    doc.locale = 'en-US';
    doc.skills = [];
    doc.enTranslation = { basics: { summary: 'Supported platform maintenance.' } };
    seedStudio(doc);
    render(<App />);
    fireEvent.click(screen.getByRole('radio', { name: /方法论体检/ }));
    await screen.findByRole('button', { name: '试修 3 条' });
    const [delayed] = observeClinic.mock.calls[0];
    const fact: VerifiedFact = {
      id: 'observed-fact', question: 'What was measured?', answer: 'Reduced order latency by 25%.',
      targetRef: 'experience:exp-order:cache', createdAt: doc.updatedAt,
    };

    act(() => delayed.onChangeDocument?.({ ...doc, title: 'Edited while waiting' }));
    act(() => delayed.onInsertCoachedBullet({ section: 'experience', id: 'exp-order' }, '参与订单复盘。', 'XYZ'));
    act(() => delayed.onUpdateVerifiedFacts?.([fact]));
    act(() => delayed.onUpdateInterviewPrep?.({
      targetRole: 'Engineer', generatedAt: doc.updatedAt, intro1Min: 'Platform maintenance',
      intro3Min: '', questions: [], forcedKeywordNotes: [],
    }));
    act(() => delayed.onAdoptKeyword?.('Kubernetes'));
    expect(document.getElementById('resume-a4-sheet')).toHaveTextContent('Kubernetes');

    const saved = flushSavedDoc();
    expect(saved.title).toBe('Edited while waiting');
    expect(saved.experience[0].bullets.at(-1)?.text).toBe('参与订单复盘。');
    expect(saved.verifiedFacts).toEqual([fact]);
    expect(saved.interviewPrep?.intro1Min).toBe('Platform maintenance');
    const [skills] = saved.skills;
    expect(skills).toMatchObject({ category: 'Skills', items: [] });
    expect(saved.enTranslation?.skills?.[skills.id]).toMatchObject({ category: 'Skills', items: ['Kubernetes'] });
    expect(saved.enTranslation?.blockMeta?.[`skill:${skills.id}`]?.editedByUser).toBe(true);
  });

  it('keeps a foreign snapshot from changing the active document ID or inheriting its import text', async () => {
    const doc = resumeFixture();
    doc.importMeta = {
      sourceFileName: 'resume.txt', sourceFormat: 'text', importedAt: doc.updatedAt, parserEngine: 'rule',
      rawText: 'My local source text', rawCharCount: 20, mappedCoverageRate: 100, warnings: [],
    };
    seedStudio(doc);
    const snapshots: StoredSnapshot[] = [
      { id: 'own', label: 'Same source', savedAt: doc.updatedAt, fingerprint: 'own', overallScore: 80,
        document: { ...doc, title: 'Same-source snapshot', importMeta: { ...doc.importMeta, rawText: '' } } },
      { id: 'other', label: 'Other source', savedAt: doc.updatedAt, fingerprint: 'other', overallScore: 80,
        document: { ...doc, id: 'other-document', title: 'Other-source snapshot', importMeta: undefined } },
    ];
    expect(saveSnapshotsSafe(snapshots).ok).toBe(true);
    render(<App />);
    fireEvent.click(screen.getByRole('radio', { name: /投递与导出交付/ }));
    const manage = await screen.findByRole('button', { name: '管理版本快照' });
    fireEvent.click(manage);
    const sameSource = await screen.findByRole('button', { name: '删除快照 Same source' });
    fireEvent.click(within(sameSource.parentElement!).getByRole('button', { name: '恢复' }));
    expect(flushSavedDoc().importMeta?.rawText).toBe(doc.importMeta.rawText);
    fireEvent.click(manage);
    const otherSource = await screen.findByRole('button', { name: '删除快照 Other source' });
    fireEvent.click(within(otherSource.parentElement!).getByRole('button', { name: '恢复' }));
    const saved = flushSavedDoc();
    expect(saved).toMatchObject({ id: doc.id, title: 'Other-source snapshot' });
    expect(saved.importMeta).toBeUndefined();
    expect(loadResumeDocumentById('other-document')).toBeNull();
  });

  it('synchronizes theme-color with the Studio dark and light controls', () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
    render(<App />);

    expect(meta.content).toBe('#ffffff');
    fireEvent.click(screen.getByRole('button', { name: '切换深色模式' }));
    expect(document.documentElement).toHaveClass('dark');
    expect(meta.content).toBe('#121212');
    fireEvent.click(screen.getByRole('button', { name: '切换浅色模式' }));
    expect(document.documentElement).not.toHaveClass('dark');
    expect(meta.content).toBe('#ffffff');
  });
});
