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
import * as storageRepository from '../core/storageRepository';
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
        queue: '• Maintained message-processing consumers.',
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
    // Chinese base bullet text stays intact while adopted English bullets sync methodologyTag to base bullets
    expect(saved.experience.map((e) => e.bullets.map((b) => b.text))).toEqual(
      doc.experience.map((e) => e.bullets.map((b) => b.text)),
    );
    expect(saved.experience[0].bullets[0].methodologyTag).toBeUndefined();
    expect(saved.experience[0].bullets[1].methodologyTag).toBe('XYZ');
    expect(saved.experience[1].bullets[0].methodologyTag).toBe('XYZ');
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

    const toastSuccessSpy = vi.spyOn(toast, 'success');
    act(() => delayed.onChangeDocument?.({ ...doc, title: 'Edited while waiting' }));
    act(() => delayed.onInsertCoachedBullet({ section: 'experience', id: 'exp-order' }, '参与订单复盘。', 'XYZ'));
    act(() => delayed.onUpdateVerifiedFacts?.([fact]));
    act(() => delayed.onUpdateInterviewPrep?.({
      targetRole: 'Engineer', generatedAt: doc.updatedAt, intro1Min: 'Platform maintenance',
      intro3Min: '', questions: [], forcedKeywordNotes: [],
    }));
    toastSuccessSpy.mockClear();
    act(() => delayed.onAdoptKeyword?.('Kubernetes'));
    expect(toastSuccessSpy).toHaveBeenCalledTimes(1);
    // Duplicate adoption across groups must be a no-op with no extra toast
    act(() => delayed.onAdoptKeyword?.('kubernetes'));
    expect(toastSuccessSpy).toHaveBeenCalledTimes(1);
    expect(document.getElementById('resume-a4-sheet')).toHaveTextContent('Kubernetes');

    const saved = flushSavedDoc();
    expect(saved.title).toBe('Edited while waiting');
    const insertedBullet = saved.experience[0].bullets.at(-1);
    expect(insertedBullet?.text).toBe('参与订单复盘。');
    expect(saved.enTranslation?.experience?.['exp-order']?.bullets?.[insertedBullet!.id]).toBe('参与订单复盘。');
    expect(saved.enTranslation?.blockMeta?.['exp:exp-order']?.editedByUser).toBe(true);
    expect(saved.verifiedFacts).toEqual([fact]);
    expect(saved.interviewPrep?.intro1Min).toBe('Platform maintenance');
    const [skills] = saved.skills;
    expect(skills).toMatchObject({ category: '核心技能', items: [] });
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

  it('synchronizes theme-color with the Studio dark and light controls', async () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
    await act(async () => {
      render(<App />);
    });

    expect(meta.content).toBe('#ffffff');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '切换深色模式' }));
    });
    expect(document.documentElement).toHaveClass('dark');
    expect(meta.content).toBe('#121212');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '切换浅色模式' }));
    });
    expect(document.documentElement).not.toHaveClass('dark');
    expect(meta.content).toBe('#ffffff');
  });

  it('preserves 上海交通大学, hyphenated tech terms (AI-driven/on-call/in-house/data-driven/open-source), and Go1.22 tech stacks in buildRedactedPrintDocument', () => {
    const doc = resumeFixture();
    doc.locale = 'zh-CN';
    doc.basics.location = '上海';
    doc.basics.phone = '138-0013-8000';
    doc.basics.email = 'engineer@example.test';
    doc.basics.website = 'https://portfolio.example.test/dev';
    doc.basics.summary = '毕业于上海交通大学，现居上海；主导 AI-driven、on-call、in-house、data-driven、open-source 平台，曾在 Go 与 AI 任职。';
    doc.education[0].school = '上海交通大学';
    doc.education[0].location = '上海';
    doc.experience = [
      {
        ...doc.experience[0],
        id: 'exp-go',
        company: 'Go',
        techStack: ['Go', 'Go1.22', 'Redis', 'engineer@example.test'],
        bullets: [{ id: 'b-go', text: '在上海交通大学联合实验室完成 AI-driven 调度。' }],
      },
      {
        ...doc.experience[0],
        id: 'exp-ai',
        company: 'AI',
        techStack: ['Go1.22', 'https://portfolio.example.test/dev'],
        bullets: [{ id: 'b-ai', text: '负责 on-call 与 in-house 数据网关。' }],
      },
      {
        ...doc.experience[0],
        id: 'exp-on',
        company: 'On',
        techStack: [],
        bullets: [],
      },
      {
        ...doc.experience[0],
        id: 'exp-in',
        company: 'In',
        techStack: [],
        bullets: [],
      },
      {
        ...doc.experience[0],
        id: 'exp-data',
        company: 'Data',
        techStack: [],
        bullets: [],
      },
      {
        ...doc.experience[0],
        id: 'exp-open',
        company: 'Open',
        techStack: [],
        bullets: [],
      },
    ];
    doc.projects = [
      {
        id: 'proj-go',
        name: '高并发网关',
        role: '核心研发',
        projectType: 'work',
        link: '',
        startDate: '2023.01',
        endDate: '2024.01',
        summary: '采用 data-driven 与 open-source 方案。',
        techStack: ['Go', 'Go1.22', '138-0013-8000'],
        bullets: [{ id: 'pb-1', text: '使用 Go1.22 提升吞吐。' }],
      },
    ];
    doc.skills = [
      {
        id: 'sk-go',
        category: '后端语言（engineer@example.test）',
        items: ['Go', 'Go1.22', 'https://portfolio.example.test/dev'],
      },
    ];

    const masked = buildRedactedPrintDocument(doc);
    expect(masked.education[0].school).toBe('上海交通大学');
    expect(masked.basics.summary).toContain('上海交通大学');
    expect(masked.basics.summary).toContain('现居[城市已脱敏]');
    expect(masked.basics.summary).toContain('AI-driven');
    expect(masked.basics.summary).toContain('on-call');
    expect(masked.basics.summary).toContain('in-house');
    expect(masked.basics.summary).toContain('data-driven');
    expect(masked.basics.summary).toContain('open-source');
    expect(masked.basics.summary).toContain('曾在 某企业 与 某企业 任职');
    expect(masked.experience[0].bullets[0].text).toContain('上海交通大学');
    expect(masked.experience[0].bullets[0].text).toContain('AI-driven');
    expect(masked.experience[0].techStack).toEqual(['Go', 'Go1.22', 'Redis', '[邮箱已脱敏]']);
    expect(masked.experience[1].techStack).toEqual(['Go1.22', '[链接已脱敏]']);
    expect(masked.projects[0].techStack).toEqual(['Go', 'Go1.22', '[电话已脱敏]']);
    expect(masked.skills[0].category).toBe('后端语言([邮箱已脱敏])');
    expect(masked.skills[0].items).toEqual(['Go', 'Go1.22', '[链接已脱敏]']);
  });

  it('prevents cross-experience writeback when two experiences share a duplicate bullet.id', async () => {
    const doc = resumeFixture();
    doc.experience = [
      {
        ...doc.experience[0],
        id: 'exp-alpha',
        company: '甲骨科技',
        role: '后端工程师',
        bullets: [{ id: 'dup-b1', text: '参与订单缓存维护。' }],
      },
      {
        ...doc.experience[0],
        id: 'exp-beta',
        company: '乙木科技',
        role: '平台工程师',
        bullets: [{ id: 'dup-b1', text: '负责支付对账任务。' }],
      },
    ];
    doc.verifiedFacts = [
      {
        id: 'alpha-fact',
        question: '延迟降低多少？',
        answer: '核心查询延迟降低 37%',
        targetRef: 'experience:exp-alpha:dup-b1',
        createdAt: doc.updatedAt,
      },
    ];
    seedStudio(doc);
    saveByokConfig({ ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-wave1-test-only', model: 'deepseek-chat' });

    vi.spyOn(optimizer, 'optimizeFullResumeBatchWithByok').mockImplementation(async () => ({
      polishedSummary: '',
      originalSummary: doc.basics.summary,
      summaryRationale: '',
      summaryDiffTokens: [],
      summaryDefaultChecked: false,
      summaryUnverifiedNumbers: [],
      summaryRiskWarnings: [],
      bulletUpdates: [
        {
          bulletId: 'dup-b1',
          rewrittenText: '参与订单缓存优化，核心查询延迟降低 37%。',
          frameworkApplied: 'XYZ',
          rationale: 'Highlight verified latency gain',
        },
      ],
      detailedUpdates: [
        {
          bulletId: 'dup-b1',
          section: 'experience',
          itemId: 'exp-alpha',
          contextTitle: '甲骨科技 · 后端工程师',
          originalText: '参与订单缓存维护。',
          rewrittenText: '参与订单缓存优化，核心查询延迟降低 37%。',
          frameworkApplied: 'XYZ',
          rationale: 'Highlight verified latency gain',
          diffTokens: optimizer.computeReadableDiff(
            '参与订单缓存维护。',
            '参与订单缓存优化，核心查询延迟降低 37%。',
          ),
          defaultChecked: true,
          unverifiedNumbers: [],
          riskWarnings: [],
        },
      ],
      reproducibilityHash: 'dup-id-test',
      fromDeterministicCache: false,
      seedUsed: 1,
      latencyMs: 1,
    }));

    render(<App />);
    fireEvent.click(screen.getByRole('radio', { name: /方法论体检/ }));
    fireEvent.click(await screen.findByRole('button', { name: '试修 3 条' }));
    const review = await screen.findByRole('dialog');
    fireEvent.click(within(review).getByRole('button', { name: /采纳已选 \(1\)/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const saved = flushSavedDoc();
    expect(saved.experience[0].bullets[0].text).toBe('参与订单缓存优化，核心查询延迟降低 37%。');
    expect(saved.experience[0].bullets[0].methodologyTag).toBe('XYZ');
    // Second experience with the same bullet.id MUST NOT be cross-written
    expect(saved.experience[1].bullets[0].text).toBe('负责支付对账任务。');
    expect(saved.experience[1].bullets[0].methodologyTag).toBeUndefined();
  });

  it('does not abort remaining online batch chunks on a 1-char edit and blocks stale online response from overwriting offline trial draft', async () => {
    const doc = resumeFixture();
    seedStudio(doc);
    saveByokConfig({ ...DEFAULT_BYOK_CONFIG, apiKey: 'sk-wave1-test-only', model: 'deepseek-chat' });

    const request = new EventEmitter();
    let capturedShouldHalt: (() => boolean) | undefined;
    let capturedIsDocChanged: (() => boolean) | undefined;
    vi.spyOn(optimizer, 'optimizeFullResumeBatchWithByok').mockImplementation(async (params) => {
      capturedShouldHalt = params.shouldHaltDispatch;
      capturedIsDocChanged = params.isDocumentChanged;
      await once(request, 'complete');
      return proposalFor(doc, '在线迟到的摘要建议。', {
        cache: '在线迟到的缓存建议。',
      });
    });

    render(<App />);
    fireEvent.click(screen.getByRole('radio', { name: /方法论体检/ }));
    fireEvent.click(await screen.findByRole('button', { name: '试修 3 条' }));
    await waitFor(() => expect(capturedShouldHalt).toBeDefined());

    // Make a 1-char local edit in the same doc & same locale: remaining chunks must NOT abort
    fireEvent.click(screen.getByRole('radio', { name: '内容与改写' }));
    const [cacheInput] = screen.getAllByLabelText(/编辑履历要点：青松科技 · 后端工程师/);
    fireEvent.change(cacheInput, { target: { value: '参与订单查询缓存维护!' } });
    expect(capturedShouldHalt!()).toBe(false);
    expect(capturedIsDocChanged!()).toBe(false);

    // Trigger 0-second local offline trial while online batch is still in flight
    fireEvent.click(screen.getByRole('button', { name: /离线试修/ }));
    const offlineDialog = await screen.findByRole('dialog');
    expect(offlineDialog).toBeInTheDocument();

    // Now the stale online request resolves late; it MUST NOT overwrite the open offline trial modal
    await act(async () => {
      request.emit('complete');
    });
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText('在线迟到的摘要建议。')).not.toBeInTheDocument();
    expect(screen.queryByText('在线迟到的缓存建议。')).not.toBeInTheDocument();
  });

  it('does not leak old portrait avatar onto canvas when restoring a foreign or avatar-less snapshot and restores it on undo', async () => {
    const fakeAvatar = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const doc = resumeFixture();
    doc.basics.hasAvatar = true;
    doc.layout.showAvatar = true;
    seedStudio(doc);

    vi.spyOn(storageRepository, 'loadAvatarBlob').mockImplementation(async (docId) =>
      docId === doc.id ? fakeAvatar : null,
    );

    const foreignDoc: ResumeDocument = structuredClone(doc);
    foreignDoc.id = 'foreign-doc-id';
    foreignDoc.title = 'External Snapshot';
    foreignDoc.basics.fullName = '外源候选人';
    foreignDoc.basics.hasAvatar = false;

    const foreignWithAvatarDoc: ResumeDocument = structuredClone(doc);
    foreignWithAvatarDoc.id = 'foreign-doc-with-avatar';
    foreignWithAvatarDoc.title = 'External Snapshot With Own Avatar Flag';
    foreignWithAvatarDoc.basics.fullName = '另一外源候选人';
    foreignWithAvatarDoc.basics.hasAvatar = true;

    const snapshots: StoredSnapshot[] = [
      {
        id: 'snap-foreign',
        label: 'External No Avatar',
        savedAt: doc.updatedAt,
        fingerprint: 'snap-foreign',
        overallScore: 82,
        document: foreignDoc,
      },
      {
        id: 'snap-foreign-avatar',
        label: 'External Flagged Avatar',
        savedAt: doc.updatedAt,
        fingerprint: 'snap-foreign-avatar',
        overallScore: 82,
        document: foreignWithAvatarDoc,
      },
    ];
    expect(saveSnapshotsSafe(snapshots).ok).toBe(true);

    render(<App />);

    // Initial active document shows its persisted portrait avatar on the A4 canvas
    await waitFor(() => {
      const sheet = document.getElementById('resume-a4-sheet');
      const img = sheet?.querySelector<HTMLImageElement>('img');
      expect(img).not.toBeNull();
      expect(img?.getAttribute('src')).toBe(fakeAvatar);
    });

    // Restore the foreign no-avatar snapshot: canvas MUST NOT keep the old portrait avatar
    fireEvent.click(screen.getByRole('radio', { name: /投递与导出交付/ }));
    const manage = await screen.findByRole('button', { name: '管理版本快照' });
    fireEvent.click(manage);
    const delBtn = await screen.findByRole('button', { name: '删除快照 External No Avatar' });
    fireEvent.click(within(delBtn.parentElement!).getByRole('button', { name: '恢复' }));

    await waitFor(() => {
      const sheet = document.getElementById('resume-a4-sheet');
      expect(sheet?.querySelector('img')).toBeNull();
    });
    expect(flushSavedDoc().basics.hasAvatar).toBe(false);

    // Undo restores the original document and its persisted portrait from IndexedDB
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await waitFor(() => {
      const sheet = document.getElementById('resume-a4-sheet');
      const img = sheet?.querySelector<HTMLImageElement>('img');
      expect(img).not.toBeNull();
      expect(img?.getAttribute('src')).toBe(fakeAvatar);
    });

    // Restoring a foreign snapshot even when its own hasAvatar was true MUST NOT attach current doc's portrait
    fireEvent.click(manage);
    const delBtn2 = await screen.findByRole('button', { name: '删除快照 External Flagged Avatar' });
    fireEvent.click(within(delBtn2.parentElement!).getByRole('button', { name: '恢复' }));
    await waitFor(() => {
      const sheet = document.getElementById('resume-a4-sheet');
      expect(sheet?.querySelector('img')).toBeNull();
    });
    expect(flushSavedDoc().basics.hasAvatar).toBe(false);
  });
});
