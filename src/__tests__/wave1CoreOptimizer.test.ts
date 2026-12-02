import React, { useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BYOK_CONFIG, type ByokConfig } from '@/byok/byokClient';
import { I18nProvider } from '@/core/i18n';
import type { InterviewPrepPack, ResumeDocument, VerifiedFact } from '@/core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '@/core/sampleResumes';
import { verifyEditedCandidate } from '@/methodology/aiRiskGuard';
import {
  generateInterviewPrepPackWithByok,
  runAdvisoryConsultWithByok,
} from '@/methodology/interviewPrepEngine';
import {
  applyLocalizedBulletEdit,
  applyLocalizedSkillKeywordAdopt,
  applyLocalizedSummaryEdit,
  resolveLocalizedResumeView,
} from '@/methodology/localizedView';
import {
  buildMultiStyleLocalRewrites,
  computeQuantificationOptions,
} from '@/methodology/quantificationCoach';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';
import * as resumeOptimizerModule from '@/methodology/resumeOptimizer';
import {
  BatchPolishPayloadSchema,
  buildLocalBatchPolishProposal,
  buildLocalDeterministicRewriteSuggestion,
  computeReadableDiff,
  optimizeFullResumeBatchWithByok,
  type BatchBulletDiffItem,
  type BatchPolishResult,
} from '@/methodology/resumeOptimizer';
import { BatchReviewModal } from '@/components/BatchReviewModal';
import { MethodologyClinicPanel } from '@/components/MethodologyClinicPanel';
import { BulletEditorRow } from '@/components/editor/BulletEditorRow';
import { ExperienceAndProjectsSection } from '@/components/editor/ExperienceAndProjectsSection';

const TEST_BYOK_CONFIG: ByokConfig = {
  ...DEFAULT_BYOK_CONFIG,
  presetId: 'deepseek',
  protocol: 'openai-compatible',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: 'sk-wave1-core-test-key',
  model: 'deepseek-chat',
  persistenceMode: 'session-only',
};

describe('Wave 1 · W1-B Core Resume Optimizer & Localization Fixes', () => {
  it('hits >= 2 substantive, zero-hallucination bullet rewrites on DEFAULT_RESUME_DOCUMENT and marks unchanged summary unchecked', async () => {
    const user = userEvent.setup();
    const proposal = buildLocalBatchPolishProposal(DEFAULT_RESUME_DOCUMENT, 3);

    expect(proposal.detailedUpdates.length).toBeGreaterThanOrEqual(2);
    for (const item of proposal.detailedUpdates) {
      expect(item.rewrittenText).not.toBe(item.originalText);
      expect(item.unverifiedNumbers).toEqual([]);
      const guard = verifyEditedCandidate(item.originalText, item.rewrittenText);
      expect(guard.passed).toBe(true);
      expect(guard.unverifiedNumbers).toEqual([]);
    }

    // Typical colloquial weak bullets must deterministically match without fabricating metrics
    const weakCases = [
      '负责公司订单中台系统的页面开发和日常维护工作，配合后端完成接口联调。',
      '参与前端工程化改造，写了不少自动化回归脚本，提高了发版效率。',
      '负责核心结算网关的日常维护。',
    ];
    for (const weakText of weakCases) {
      const sug = buildLocalDeterministicRewriteSuggestion({
        bulletText: weakText,
        targetProfile: DEFAULT_RESUME_DOCUMENT.targetProfile,
      });
      expect(sug.rewrittenText).not.toBe(weakText);
      expect(verifyEditedCandidate(weakText, sug.rewrittenText).passed).toBe(true);
    }

    // Summary on DEFAULT_RESUME_DOCUMENT has no clichés stripped -> zero-diff summary must NOT be auto-checked
    expect(proposal.polishedSummary.trim()).toBe(proposal.originalSummary.trim());
    expect(proposal.summaryUnchanged).toBe(true);
    expect(proposal.summaryDefaultChecked).toBe(false);

    const onApplySelected = vi.fn();
    render(
      React.createElement(
        I18nProvider,
        null,
        React.createElement(BatchReviewModal, {
          proposal,
          doc: DEFAULT_RESUME_DOCUMENT,
          onApplySelected,
          onClose: vi.fn(),
        })
      )
    );

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('Risk Guard 已核验 · 0 处未核实数字与职责夸大')
    ).toBeInTheDocument();

    const checkboxes = within(dialog).getAllByRole('checkbox');
    // First checkbox is summary -> unchecked and disabled when unchanged
    expect(checkboxes[0]).not.toBeChecked();
    expect(checkboxes[0]).toBeDisabled();

    const applyBtn = within(dialog).getByRole('button', {
      name: `采纳已选 (${proposal.detailedUpdates.length})`,
    });
    await user.click(applyBtn);
    expect(onApplySelected).toHaveBeenCalledWith(
      expect.objectContaining({
        applySummary: false,
        selectedBulletIds: proposal.detailedUpdates.map((u) => u.bulletId),
      })
    );
  });

  it('preserves Chinese base fields and sets editedByUser: true on enTranslation when applying localized edits in en-US mode', async () => {
    const baseDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    const zhSummarySnapshot = baseDoc.basics.summary;
    const zhExpBulletSnapshot = baseDoc.experience[0].bullets[0].text;
    const zhProjBulletSnapshot = baseDoc.projects[0].bullets[0].text;
    const zhSkillsSnapshot = structuredClone(baseDoc.skills);

    const enDoc: ResumeDocument = {
      ...baseDoc,
      locale: 'en-US',
    };

    const nextEnSummary =
      '5 years architecting TypeScript & React 19 AI workbenches, cutting core LCP from 3.4s to 1.2s.';
    const afterSummary = applyLocalizedSummaryEdit(enDoc, nextEnSummary);
    expect(afterSummary.basics.summary).toBe(zhSummarySnapshot);
    expect(afterSummary.enTranslation?.basics?.summary).toBe(nextEnSummary);
    expect(afterSummary.enTranslation?.blockMeta?.basics?.editedByUser).toBe(true);

    const nextEnExpBullet =
      'Built and maintained enterprise AI document workbench modules, integrating multi-model streaming APIs.';
    const afterExp = applyLocalizedBulletEdit(
      afterSummary,
      'experience',
      'exp-1',
      'exp-1-b1',
      nextEnExpBullet,
      'XYZ'
    );
    expect(afterExp.experience[0].bullets[0].text).toBe(zhExpBulletSnapshot);
    expect(afterExp.experience[0].bullets[0].methodologyTag).toBe('XYZ');
    expect(afterExp.enTranslation?.experience?.['exp-1']?.bullets?.['exp-1-b1']).toBe(
      nextEnExpBullet
    );
    expect(afterExp.enTranslation?.blockMeta?.['exp:exp-1']?.editedByUser).toBe(true);

    const nextEnProjBullet =
      'Implemented fault-tolerant streaming JSON state machine, raising parse success from 83.4% to 99.6%.';
    const afterProj = applyLocalizedBulletEdit(
      afterExp,
      'projects',
      'proj-1',
      'proj-1-b1',
      nextEnProjBullet,
      'CAR'
    );
    expect(afterProj.projects[0].bullets[0].text).toBe(zhProjBulletSnapshot);
    expect(afterProj.enTranslation?.projects?.['proj-1']?.bullets?.['proj-1-b1']).toBe(
      nextEnProjBullet
    );
    expect(afterProj.enTranslation?.blockMeta?.['proj:proj-1']?.editedByUser).toBe(true);

    const afterSkill = applyLocalizedSkillKeywordAdopt(afterProj, 'Playwright');
    expect(afterSkill.skills).toEqual(zhSkillsSnapshot);
    expect(afterSkill.enTranslation?.skills?.['sk-1']?.items).toContain('Playwright');
    expect(afterSkill.enTranslation?.blockMeta?.['skill:sk-1']?.editedByUser).toBe(true);

    // Standalone empty-skills fallback category naming contract
    const emptyEnMonolingual: ResumeDocument = {
      ...baseDoc,
      locale: 'en-US',
      enTranslation: undefined,
      skills: [],
    };
    const adoptedEnMono = applyLocalizedSkillKeywordAdopt(emptyEnMonolingual, 'GraphQL');
    expect(adoptedEnMono.skills).toEqual([
      expect.objectContaining({ category: 'Skills', items: ['GraphQL'] }),
    ]);

    const emptyZhDoc: ResumeDocument = {
      ...baseDoc,
      locale: 'zh-CN',
      enTranslation: undefined,
      skills: [],
    };
    const adoptedZh = applyLocalizedSkillKeywordAdopt(emptyZhDoc, 'GraphQL');
    expect(adoptedZh.skills).toEqual([
      expect.objectContaining({ category: '核心技能', items: ['GraphQL'] }),
    ]);

    // optimizeFullResumeBatchWithByok in en-US mode must compare English overlay originals (not Chinese base!)
    const viewEn = resolveLocalizedResumeView(enDoc);
    const enOriginalBullet = viewEn.experience[0].bullets[1].text; // contains "10k-word", "280ms", "42ms", "92%"
    const enRewrittenBullet =
      'Spearheaded rich-text and split-pane preview rendering overhaul via Web Worker async layout, reducing 10k-word typing INP from 280ms to 42ms and crash rate by 92%.';
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          model: 'deepseek-chat',
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  polishedSummary: viewEn.basics.summary,
                  summaryRationale: 'Kept concise summary',
                  bulletUpdates: [
                    {
                      bulletId: 'exp-1-b2',
                      rewrittenText: enRewrittenBullet,
                      frameworkApplied: 'XYZ',
                      rationale: 'Tightened English phrasing',
                    },
                  ],
                }),
              },
            },
          ],
        })
      )
    );

    const enBatchRes = await optimizeFullResumeBatchWithByok({
      config: TEST_BYOK_CONFIG,
      doc: enDoc,
      fetchImpl: fetchMock,
      bypassCache: true,
    });
    expect(enBatchRes.originalSummary).toBe(viewEn.basics.summary);
    expect(enBatchRes.detailedUpdates[0]?.originalText).toBe(enOriginalBullet);
    expect(enBatchRes.detailedUpdates[0]?.unverifiedNumbers).toEqual([]);
    expect(enBatchRes.detailedUpdates[0]?.defaultChecked).toBe(true);
  });

  it('adopts the first English skill into a locked overlay without writing it to the Chinese skills', () => {
    const doc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      locale: 'en-US',
      enTranslation: { basics: { fullName: 'Example Name' } },
      skills: [],
    };
    const result = applyLocalizedSkillKeywordAdopt(doc, 'Infrastructure as Code');
    expect(result.skills).toHaveLength(1);
    const [group] = result.skills;
    expect(group).toEqual({ id: expect.any(String), category: '核心技能', items: [] });
    expect(result.enTranslation?.skills?.[group.id]).toEqual({ category: 'Skills', items: ['Infrastructure as Code'] });
    expect(result.enTranslation?.blockMeta?.[`skill:${group.id}`]?.editedByUser).toBe(true);
    expect(result.enTranslation?.basics).toEqual(doc.enTranslation?.basics);
    expect(resolveLocalizedResumeView(result).skills[0].items).toEqual(['Infrastructure as Code']);
  });

  it('allows concise <20-char polishedSummary in BatchPolishPayloadSchema without ZodError and includes protocol/skills/missingKeywords in batch cache hash', async () => {
    const shortSummary = '5年高并发架构经验。';
    expect(shortSummary.length).toBeLessThan(20);

    const parsed = BatchPolishPayloadSchema.parse({
      polishedSummary: shortSummary,
      summaryRationale: '高度凝练',
      bulletUpdates: [
        {
          bulletId: 'exp-1-b1',
          rewrittenText: '负责 AI 智能文档工作台前端模块开发与维护。',
          frameworkApplied: 'XYZ',
          rationale: '精简冗余词',
        },
      ],
    });
    expect(parsed.polishedSummary).toBe(shortSummary);

    const makeMockFetch = (
      summaryOut: string,
      protocol: 'openai-compatible' | 'anthropic-messages' = 'openai-compatible'
    ) =>
      vi.fn<typeof fetch>().mockImplementation(async () => {
        const innerJson = JSON.stringify({
          polishedSummary: summaryOut,
          summaryRationale: '精炼总结',
          bulletUpdates: [
            {
              bulletId: 'exp-1-b1',
              rewrittenText: '负责 AI 智能文档工作台前端模块开发与维护。',
              frameworkApplied: 'XYZ',
              rationale: '精简',
            },
          ],
        });
        if (protocol === 'anthropic-messages') {
          return new Response(
            JSON.stringify({
              id: 'msg-test',
              type: 'message',
              role: 'assistant',
              model: 'claude-sonnet',
              stop_reason: 'end_turn',
              content: [{ type: 'text', text: innerJson }],
            })
          );
        }
        return new Response(
          JSON.stringify({
            model: 'deepseek-chat',
            choices: [
              {
                finish_reason: 'stop',
                message: { content: innerJson },
              },
            ],
          })
        );
      });

    const baseRes = await optimizeFullResumeBatchWithByok({
      config: TEST_BYOK_CONFIG,
      doc: DEFAULT_RESUME_DOCUMENT,
      fetchImpl: makeMockFetch(shortSummary),
      bypassCache: true,
    });
    expect(baseRes.polishedSummary).toBe(shortSummary);
    expect(baseRes.detailedUpdates).toHaveLength(1);

    // Blank summary safely falls back to original summary
    const blankRes = await optimizeFullResumeBatchWithByok({
      config: TEST_BYOK_CONFIG,
      doc: DEFAULT_RESUME_DOCUMENT,
      fetchImpl: makeMockFetch('   '),
      bypassCache: true,
    });
    expect(blankRes.polishedSummary).toBe(DEFAULT_RESUME_DOCUMENT.basics.summary);

    // Cache hash must change when protocol, skills, or missingKeywords change
    const anthropicRes = await optimizeFullResumeBatchWithByok({
      config: {
        ...TEST_BYOK_CONFIG,
        protocol: 'anthropic-messages',
        baseUrl: 'https://api.anthropic.com/v1',
      },
      doc: DEFAULT_RESUME_DOCUMENT,
      fetchImpl: makeMockFetch(shortSummary, 'anthropic-messages'),
      bypassCache: true,
    });
    expect(anthropicRes.reproducibilityHash).not.toBe(baseRes.reproducibilityHash);

    const docWithAddedSkill: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      skills: [
        ...DEFAULT_RESUME_DOCUMENT.skills,
        { id: 'sk-extra', category: '新增测试技能', items: ['Playwright'] },
      ],
    };
    const skillChangedRes = await optimizeFullResumeBatchWithByok({
      config: TEST_BYOK_CONFIG,
      doc: docWithAddedSkill,
      fetchImpl: makeMockFetch(shortSummary),
      bypassCache: true,
    });
    expect(skillChangedRes.reproducibilityHash).not.toBe(baseRes.reproducibilityHash);
  });

  it('enforces strict cross-company numeric fencing in BatchReviewModal inline editing and quantificationCoach', async () => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    const companyAFact: VerifiedFact = {
      id: 'fact-company-a',
      question: '云矩智能 SLA 指标',
      answer: '核心服务可用性达 99.99%',
      targetRef: 'experience:exp-1:exp-1-b1',
      createdAt: '2026-12-01T00:00:00.000Z',
    };
    doc.verifiedFacts = [companyAFact];

    // 1. quantificationCoach: buildMultiStyleLocalRewrites must NOT leak Company A's 99.99% into Company B's bullet
    const companyBCandidates = buildMultiStyleLocalRewrites({
      bulletText: '负责看板系统的开发和维护工作。',
      bulletId: 'exp-2-b1',
      targetScope: { section: 'experience', itemId: 'exp-2', bulletId: 'exp-2-b1' },
      verifiedFacts: [companyAFact],
      doc,
      locale: 'zh-CN',
    });
    for (const cand of companyBCandidates) {
      expect(cand.rewrittenText).not.toContain('99.99%');
    }

    // 2. quantificationCoach: buildSelfVerifiedOption must NEVER append unverified original/fused text into verifiedFactText
    const unverifiedOriginal = '主导全集团网关重构，历史可用性 99.99%';
    const quantOpts = computeQuantificationOptions(unverifiedOriginal, {
      dimension: 'efficiency',
      mode: 'before-after',
      metricLabel: '接口响应耗时',
      beforeValue: 200,
      afterValue: 50,
      unit: 'ms',
    });
    expect(quantOpts.length).toBeGreaterThan(0);
    for (const opt of quantOpts) {
      expect(opt.verifiedFactText).not.toContain('主导全集团网关重构');
      expect(opt.verifiedFactText).not.toContain('99.99%');
    }

    // 3. BatchReviewModal: inline edit on Company B bullet (exp-2-b1) using Company A's 99.99% MUST be blocked
    const modalProposal: BatchPolishResult = {
      polishedSummary: doc.basics.summary,
      summaryRationale: '保留原总结',
      summaryUnchanged: true,
      summaryDefaultChecked: false,
      originalSummary: doc.basics.summary,
      summaryDiffTokens: computeReadableDiff(doc.basics.summary, doc.basics.summary),
      reproducibilityHash: 'hash-fence-test',
      fromDeterministicCache: false,
      seedUsed: 1,
      latencyMs: 10,
      bulletUpdates: [
        {
          bulletId: 'exp-2-b1',
          rewrittenText: '重构看板加载链路，核心服务可用性达 99.99%。',
          frameworkApplied: 'XYZ',
          rationale: '测试跨公司越界数字',
        },
      ],
      detailedUpdates: [
        {
          bulletId: 'exp-2-b1',
          section: 'experience',
          itemId: 'exp-2',
          contextTitle: '星瀚数科信息技术有限公司 · 前端研发工程师',
          originalText: '负责看板加载链路优化。',
          rewrittenText: '重构看板加载链路，核心服务可用性达 99.99%。',
          frameworkApplied: 'XYZ',
          rationale: '测试跨公司越界数字',
          diffTokens: computeReadableDiff(
            '负责看板加载链路优化。',
            '重构看板加载链路，核心服务可用性达 99.99%。'
          ),
          defaultChecked: false,
          unverifiedNumbers: ['99.99%'],
          riskWarnings: ['检测到未核实数字 99.99%'],
        },
      ],
    };

    render(
      React.createElement(
        I18nProvider,
        null,
        React.createElement(BatchReviewModal, {
          proposal: modalProposal,
          // Even if flat verifiedFacts contains Company A's answer, structuredVerifiedFacts must isolate it!
          verifiedFacts: ['核心服务可用性达 99.99%'],
          structuredVerifiedFacts: [companyAFact],
          doc,
          onApplySelected: vi.fn(),
          onClose: vi.fn(),
        })
      )
    );

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: '就地修正数字/措辞' }));
    const editor = within(dialog).getByLabelText('就地修正改写文本（实时复验）');

    await user.clear(editor);
    await user.type(editor, '优化看板加载链路，核心服务可用性达 99.99%。');

    // Must remain blocked because 99.99% belongs to exp-1 (Company A), NOT exp-2 (Company B)
    expect(within(dialog).getByText(/仍有 .* 项风险待修正/)).toBeInTheDocument();
    expect(
      within(dialog).queryByText('Risk Guard 实时复验通过 · 已绿灯放行')
    ).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: '仅保存文本' }));
    const bulletCheckbox = within(dialog).getAllByRole('checkbox')[1];
    expect(bulletCheckbox).toBeDisabled();
    expect(bulletCheckbox).not.toBeChecked();
  });

  it('requires a unique parent for bare bullet IDs and uses the current parent for an offline row rewrite', async () => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    const [first, second] = doc.experience;
    const [project] = doc.projects;
    const bullet = {
      ...second.bullets[0],
      id: 'shared-bullet',
      text: '在项目开发过程中主要负责订单查询接口性能优化工作，通过引入 Redis 缓存处理热点请求。',
    };
    first.bullets = [{ ...bullet }];
    second.bullets = [bullet];
    project.bullets = [{ ...bullet }];
    doc.verifiedFacts = [
      { targetRef: `experience:${first.id}:${bullet.id}`, answer: '将接口 P99 延迟降至 38ms' },
      { targetRef: `experience:${second.id}:${bullet.id}`, answer: '将接口 P99 延迟降至 73ms' },
      { targetRef: `projects:${project.id}:${bullet.id}`, answer: '将接口 P99 延迟降至 15ms' },
    ].map((fact, index) => ({
      ...fact, id: `shared-fact-${index}`, question: '核实接口延迟', createdAt: doc.updatedAt,
    }));
    const params = {
      bulletText: bullet.text, bulletId: bullet.id, verifiedFacts: doc.verifiedFacts, locale: doc.locale,
    };
    const candidateText = (fromDoc?: ResumeDocument) =>
      buildMultiStyleLocalRewrites({ ...params, doc: fromDoc }).map(({ rewrittenText }) => rewrittenText).join(' ');
    expect(candidateText()).not.toMatch(/38ms|73ms|15ms/);
    expect(candidateText(doc)).not.toMatch(/38ms|73ms|15ms/);
    expect(candidateText({ ...doc, experience: [second], projects: [] })).toContain('73ms');

    const onAdoptRewrite = vi.fn();
    render(React.createElement(BulletEditorRow, {
      doc,
      bullet,
      contextTitle: second.company,
      techStack: second.techStack,
      targetRole: doc.targetRole,
      targetJd: doc.targetJd,
      targetProfile: doc.targetProfile,
      missingJdKeywords: [],
      recommendedFramework: 'XYZ',
      locale: doc.locale,
      byokConfig: DEFAULT_BYOK_CONFIG,
      hasUsableByok: false,
      verifiedFacts: doc.verifiedFacts,
      factTargetRef: `experience:${second.id}:${bullet.id}`,
      onAdoptRewrite,
      onUpdateText: vi.fn(),
      onDelete: vi.fn(),
      onOpenByokModal: vi.fn(),
    }));
    await user.click(screen.getByRole('button', { name: '离线 XYZ 速改' }));
    await user.click(screen.getByRole('button', { name: '采纳' }));
    expect(onAdoptRewrite).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('73ms'), 'XYZ');
    expect(onAdoptRewrite.mock.calls[0][0]).not.toMatch(/38ms|15ms/);
  });

  it.each([true, false])('locks ambiguous batch targets with both scoped updates present: %s', async (includeProjectUpdate) => {
    const user = userEvent.setup();
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    const [experience, otherExperience] = doc.experience;
    const [project] = doc.projects;
    const [shared, unique] = experience.bullets;
    project.bullets[0] = { ...shared };
    const update = (
      contextTitle: string,
      section: NonNullable<BatchBulletDiffItem['section']>,
      itemId: string,
      bullet: typeof shared,
    ): BatchBulletDiffItem => ({
      contextTitle, section, itemId, bulletId: bullet.id,
      originalText: bullet.text, rewrittenText: `${bullet.text}完成交付。`,
      frameworkApplied: 'XYZ', rationale: '测试定位', diffTokens: [], defaultChecked: true,
    });
    const detailedUpdates = [
      update('经历中的重复要点', 'experience', experience.id, shared),
      ...(includeProjectUpdate ? [update('项目中的重复要点', 'projects', project.id, shared)] : []),
      update('父级错配的要点', 'experience', experience.id, otherExperience.bullets[0]),
      update('可安全采纳的要点', 'experience', experience.id, unique),
    ];
    const proposal: BatchPolishResult = {
      polishedSummary: doc.basics.summary, originalSummary: doc.basics.summary,
      summaryUnchanged: true, summaryRationale: '', summaryDiffTokens: [],
      reproducibilityHash: 'duplicate-bullet-review', seedUsed: 1, latencyMs: 0,
      fromDeterministicCache: false, detailedUpdates, bulletUpdates: detailedUpdates,
    };
    const onApplySelected = vi.fn();
    render(React.createElement(BatchReviewModal, { proposal, doc, onApplySelected, onClose: vi.fn() }));
    const dialog = within(screen.getByRole('dialog'));
    for (const label of [
      '经历中的重复要点', ...(includeProjectUpdate ? ['项目中的重复要点'] : []), '父级错配的要点',
    ]) {
      const checkbox = dialog.getByRole('checkbox', { name: label });
      expect(checkbox).toBeDisabled();
      expect(checkbox).not.toBeChecked();
    }
    expect(dialog.getAllByText('要点定位冲突 · 已跳过')).toHaveLength(includeProjectUpdate ? 3 : 2);
    expect(dialog.getByRole('checkbox', { name: '可安全采纳的要点' })).toBeChecked();
    await user.click(dialog.getByRole('button', { name: '采纳已选 (1)' }));
    expect(onApplySelected).toHaveBeenCalledExactlyOnceWith({ applySummary: false, selectedBulletIds: [unique.id] });
  });

  it('forwards docId and doc to BulletEditorRow in ExperienceAndProjectsSection and writes en-US rewrites to overlay', async () => {
    const user = userEvent.setup();
    const enDoc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      locale: 'en-US',
    };
    const adoptedEnglish =
      'Developed and maintained AI document workbench modules, integrating multi-model streaming APIs on schedule.';
    const expectedOrigEn = enDoc.enTranslation!.experience!['exp-1']!.bullets!['exp-1-b1']!;

    let capturedSignals: AbortSignal[] = [];
    const singleSpy = vi
      .spyOn(resumeOptimizerModule, 'optimizeSingleBulletWithByok')
      .mockImplementation(async (params) => {
        if (params.signal) capturedSignals.push(params.signal);
        return {
          originalText: params.bulletText,
          rewrittenText: adoptedEnglish,
          frameworkApplied: 'XYZ',
          rationale: 'Tightened English bullet',
          jdKeywordsAligned: [],
          missingMetricPlaceholders: [],
          reproducibilityHash: 'hash-en-single',
          fromDeterministicCache: false,
          seedUsed: 1,
          latencyMs: 12,
          diffTokens: computeReadableDiff(params.bulletText, adoptedEnglish),
          riskWarnings: [],
          unverifiedNumbers: [],
          defaultChecked: true,
        };
      });

    let latestCommitted = enDoc;
    const onChangeDocument = vi.fn((next: ResumeDocument) => {
      latestCommitted = next;
    });

    const audit = auditResumeDocument(enDoc);
    const { rerender } = render(
      React.createElement(
        I18nProvider,
        null,
        React.createElement(ExperienceAndProjectsSection, {
          mode: 'experience',
          doc: enDoc,
          audit,
          byokConfig: TEST_BYOK_CONFIG,
          hasUsableByok: true,
          onChangeDocument,
          onOpenByokModal: vi.fn(),
        })
      )
    );

    // Trigger AI Polish on first experience bullet -> verifies BulletEditorRow received doc + English bullet text
    const aiPolishButtons = screen.getAllByRole('button', { name: 'AI 精修' });
    await user.click(aiPolishButtons[0]);
    await waitFor(() => {
      expect(singleSpy).toHaveBeenCalledTimes(1);
    });
    expect(singleSpy.mock.calls[0][0].doc).toBe(enDoc);
    expect(singleSpy.mock.calls[0][0].bulletText).toBe(expectedOrigEn);

    // Adopt the rewrite -> writes to enTranslation with editedByUser: true and preserves Chinese base
    const adoptBtn = await screen.findByRole('button', { name: '采纳' });
    await user.click(adoptBtn);
    expect(onChangeDocument).toHaveBeenCalledTimes(1);
    expect(latestCommitted.experience[0].bullets[0].text).toBe(
      DEFAULT_RESUME_DOCUMENT.experience[0].bullets[0].text
    );
    expect(latestCommitted.enTranslation?.experience?.['exp-1']?.bullets?.['exp-1-b1']).toBe(
      adoptedEnglish
    );
    expect(latestCommitted.enTranslation?.blockMeta?.['exp:exp-1']?.editedByUser).toBe(true);

    // Verify projects mode also forwards doc and docId (switching docId aborts in-flight request)
    singleSpy.mockClear();
    capturedSignals = [];
    let resolvePending!: () => void;
    singleSpy.mockImplementationOnce(
      (params) =>
        new Promise((resolve) => {
          if (params.signal) capturedSignals.push(params.signal);
          resolvePending = () =>
            resolve({
              originalText: params.bulletText,
              rewrittenText: params.bulletText,
              frameworkApplied: 'CAR',
              rationale: 'Test',
              jdKeywordsAligned: [],
              missingMetricPlaceholders: [],
              reproducibilityHash: 'hash-proj',
              fromDeterministicCache: false,
              seedUsed: 1,
              latencyMs: 5,
              diffTokens: [],
              defaultChecked: true,
            });
        })
    );

    rerender(
      React.createElement(
        I18nProvider,
        null,
        React.createElement(ExperienceAndProjectsSection, {
          mode: 'projects',
          doc: enDoc,
          audit,
          byokConfig: TEST_BYOK_CONFIG,
          hasUsableByok: true,
          onChangeDocument,
          onOpenByokModal: vi.fn(),
        })
      )
    );

    const projPolishBtns = screen.getAllByRole('button', { name: 'AI 精修' });
    await user.click(projPolishBtns[0]);
    expect(singleSpy).toHaveBeenCalledTimes(1);
    expect(singleSpy.mock.calls[0][0].doc).toBe(enDoc);
    expect(capturedSignals[0]?.aborted).toBe(false);

    // Switch doc.id -> BulletEditorRow cleanup effect runs because docId prop changed and aborts in-flight signal!
    const switchedDoc: ResumeDocument = { ...enDoc, id: 'switched-doc-id' };
    rerender(
      React.createElement(
        I18nProvider,
        null,
        React.createElement(ExperienceAndProjectsSection, {
          mode: 'projects',
          doc: switchedDoc,
          audit,
          byokConfig: TEST_BYOK_CONFIG,
          hasUsableByok: true,
          onChangeDocument,
          onOpenByokModal: vi.fn(),
        })
      )
    );
    expect(capturedSignals[0]?.aborted).toBe(true);
    resolvePending();
    singleSpy.mockRestore();
  });

  it('prevents stale onUpdateInterviewPrep callback clobbering in MethodologyClinicPanel, locks en-US clinic edits, and strips DeepSeek control tokens in interviewPrepEngine', async () => {
    const user = userEvent.setup();

    // 1. DeepSeek control token strip in runAdvisoryConsultWithByok & generateInterviewPrepPackWithByok
    const deepSeekAdvisoryJson = `${JSON.stringify({
      diagnosisSummary: '匹配度良好，需补充高并发网关量化指标。',
      jdGapBreakdown: [{ gap: 'Playwright', severity: 'medium', actionPlan: '补充端到端测试案例。' }],
      roleLevelUpgradeStrategy: ['突出跨团队技术方案取舍。'],
      rewritePriorities: [{ target: '工作经历 1', why: '起笔偏弱', direction: '改为具体工程动词。' }],
      directAnswer: '建议优先量化首屏渲染指标。',
    })}<｜end▁of▁sentence｜>`;

    const advisoryRes = await runAdvisoryConsultWithByok({
      config: TEST_BYOK_CONFIG,
      doc: DEFAULT_RESUME_DOCUMENT,
      question: '如何优化？',
      fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            model: 'deepseek-chat',
            choices: [{ finish_reason: 'stop', message: { content: deepSeekAdvisoryJson } }],
          })
        )
      ),
    });
    expect(advisoryRes.diagnosisSummary).toContain('匹配度良好');

    const validOnlinePackPayload = {
      pitch1Min:
        '您好，我有 5 年前端与 AI 应用研发经验，曾负责大型协同工作台渲染管线重构，将键入延迟从 280ms 降至 42ms。',
      pitch3Min:
        '过去 5 年我专注于复杂富交互 Web 工作台与多模型流式应用工程。在云矩智能期间重构双栏实时预览管线使崩溃率下降 92%，在星瀚数科落地跨业务线组件库使交付周期缩短 35%。',
      pressureQuestions: [
        {
          id: 'q-1',
          category: 'architecture-depth',
          question: '在云矩智能科技有限公司的双栏预览重构中，Web Worker 排版通信边界如何设计？',
          whyAsked: '考察并发渲染与主线程解耦深度',
          starAnswerFramework: {
            situationTask: '万字文档键入延迟高达 280ms。',
            action: '将排版测量移入 Web Worker，仅回传增量布局坐标。',
            result: 'INP 降至 42ms，崩溃率下降 92%。',
          },
          followUpProbes: ['如何处理快速连续输入时的旧帧取消？', '序列化开销如何控制？'],
          redFlagsToAvoid: ['避免声称零通信开销'],
          linkedSource: '云矩智能科技有限公司',
        },
        {
          id: 'q-2',
          category: 'weakness',
          question: '自动化测试建设中，如何衡量组件单元测试对线上缺陷拦截的实际贡献？',
          whyAsked: '核实工程质量治理闭环',
          starAnswerFramework: {
            situationTask: '多模型流式工作台发版回归压力大。',
            action: '针对核心状态机与异常分支补充组件单测与 CI 门禁。',
            result: '提升发版稳定性，具体拦截率 [请填入你当时的实际参数/做法]。',
          },
          followUpProbes: ['单测边界如何划分？', 'Mock 流式接口如何保真？'],
          redFlagsToAvoid: ['切勿编造未统计的覆盖率数字'],
          linkedSource: '云矩智能科技有限公司',
        },
        {
          id: 'q-3',
          category: 'behavioral',
          question: '在星瀚数科信息技术有限公司推动 6 条产品线统一组件库时，遇到业务团队排期冲突如何推进？',
          whyAsked: '考察跨团队影响力与落地策略',
          starAnswerFramework: {
            situationTask: '6 条产品线交互碎片化且迁移顾虑高。',
            action: '提供渐进式兼容适配层与高频业务模板，降低接入成本。',
            result: '统一 46 个无障碍组件，新页面交付周期缩短 35%。',
          },
          followUpProbes: ['哪个团队阻力最大？', '破坏性变更如何发版？'],
          redFlagsToAvoid: ['避免把团队协作成果说成纯行政命令'],
          linkedSource: '星瀚数科信息技术有限公司',
        },
      ],
      keywordDefenseNotes: [],
    };

    let resolveSlowFetch!: (res: Response) => void;
    const slowFetch = vi.fn<typeof fetch>().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveSlowFetch = resolve;
        })
    );
    const origFetch = globalThis.fetch;
    globalThis.fetch = slowFetch;

    try {
      // 2. Verify latest onUpdateInterviewPrep ref is invoked when parent updates doc mid-flight
      const savedSnapshots: ResumeDocument[] = [];
      function ParentHarness() {
        const [liveDoc, setLiveDoc] = useState<ResumeDocument>(() => ({
          ...structuredClone(DEFAULT_RESUME_DOCUMENT),
          targetJd: '',
        }));
        return React.createElement(
          I18nProvider,
          null,
          React.createElement(
            'div',
            null,
            React.createElement(
              'button',
              {
                type: 'button',
                onClick: () =>
                  setLiveDoc((prev) => ({
                    ...prev,
                    basics: { ...prev.basics, headline: '中途最新编辑头衔 · 不得被回滚' },
                    updatedAt: new Date().toISOString(),
                  })),
              },
              '模拟中途编辑简历'
            ),
            React.createElement(MethodologyClinicPanel, {
              document: liveDoc,
              audit: auditResumeDocument(liveDoc),
              canUseBatchRewrite: true,
              canExportAuditReport: true,
              canUseInterviewPrep: true,
              isBatchRunning: false,
              byokConfig: TEST_BYOK_CONFIG,
              onRunBatchRewrite: vi.fn(),
              onExportAuditReport: vi.fn(),
              onOpenUpgradeModal: vi.fn(),
              onInsertCoachedBullet: vi.fn(),
              // Intentionally captures `liveDoc` in inline closure just like App.tsx:5653!
              onUpdateInterviewPrep: (pack: InterviewPrepPack) => {
                const next = { ...liveDoc, interviewPrep: pack };
                savedSnapshots.push(next);
                setLiveDoc(next);
              },
            })
          )
        );
      }

      const view = render(React.createElement(ParentHarness));
      await user.click(screen.getByRole('button', { name: /面试弹药/ }));
      await user.click(screen.getByRole('button', { name: 'BYOK 生成深度追问与参考话术' }));

      // Mutate parent state while BYOK interview generation is still awaiting network response
      await user.click(screen.getByRole('button', { name: '模拟中途编辑简历' }));

      await act(async () => {
        resolveSlowFetch(
          new Response(
            JSON.stringify({
              model: 'deepseek-chat',
              choices: [
                {
                  finish_reason: 'stop',
                  message: {
                    content: `${JSON.stringify(validOnlinePackPayload)}<｜end▁of▁sentence｜>`,
                  },
                },
              ],
            })
          )
        );
      });

      await waitFor(() => {
        expect(savedSnapshots).toHaveLength(1);
      });
      expect(savedSnapshots[0].basics.headline).toBe('中途最新编辑头衔 · 不得被回滚');
      expect(savedSnapshots[0].interviewPrep?.questions).toHaveLength(3);
      view.unmount();
    } finally {
      globalThis.fetch = origFetch;
    }

    // 3. Verify en-US clinic widow tightening & skill cleanup update enTranslation with editedByUser: true without touching Chinese base
    const enWidowBullet =
      'Successfully deployed core streaming gateway services in order to cut P99 latency by 42%.';
    const enClinicDoc: ResumeDocument = {
      ...structuredClone(DEFAULT_RESUME_DOCUMENT),
      locale: 'en-US',
      skills: [{ id: 'sk-1', category: '核心技术栈', items: ['熟练使用 TypeScript', 'React 19'] }],
      enTranslation: {
        ...structuredClone(DEFAULT_RESUME_DOCUMENT.enTranslation),
        experience: {
          ...structuredClone(DEFAULT_RESUME_DOCUMENT.enTranslation?.experience),
          'exp-1': {
            ...DEFAULT_RESUME_DOCUMENT.enTranslation?.experience?.['exp-1'],
            bullets: {
              ...DEFAULT_RESUME_DOCUMENT.enTranslation?.experience?.['exp-1']?.bullets,
              'exp-1-b1': enWidowBullet,
            },
          },
        },
        skills: {
          'sk-1': {
            category: 'Core Stack',
            items: ['Proficient in TypeScript', 'React 19'],
          },
        },
      },
    };
    let cleanedClinicDoc = enClinicDoc;
    const { rerender: rerenderClinic } = render(
      React.createElement(
        I18nProvider,
        null,
        React.createElement(MethodologyClinicPanel, {
          document: enClinicDoc,
          audit: auditResumeDocument(enClinicDoc),
          canUseBatchRewrite: false,
          canExportAuditReport: false,
          isBatchRunning: false,
          onRunBatchRewrite: vi.fn(),
          onExportAuditReport: vi.fn(),
          onOpenUpgradeModal: vi.fn(),
          onInsertCoachedBullet: vi.fn(),
          onChangeDocument: (next) => {
            cleanedClinicDoc = next;
          },
        })
      )
    );

    await user.click(screen.getByRole('button', { name: /文风精炼 · 同质动词与孤行省行/ }));
    await user.click(screen.getByRole('button', { name: '一键精简' }));
    expect(cleanedClinicDoc.experience[0].bullets[0].text).toBe(
      DEFAULT_RESUME_DOCUMENT.experience[0].bullets[0].text
    );
    expect(
      cleanedClinicDoc.enTranslation?.experience?.['exp-1']?.bullets?.['exp-1-b1']
    ).toBe('deployed core streaming gateway services to cut P99 latency by 42%.');
    expect(cleanedClinicDoc.enTranslation?.blockMeta?.['exp:exp-1']?.editedByUser).toBe(true);

    rerenderClinic(
      React.createElement(
        I18nProvider,
        null,
        React.createElement(MethodologyClinicPanel, {
          document: cleanedClinicDoc,
          audit: auditResumeDocument(cleanedClinicDoc),
          canUseBatchRewrite: false,
          canExportAuditReport: false,
          isBatchRunning: false,
          onRunBatchRewrite: vi.fn(),
          onExportAuditReport: vi.fn(),
          onOpenUpgradeModal: vi.fn(),
          onInsertCoachedBullet: vi.fn(),
          onChangeDocument: (next) => {
            cleanedClinicDoc = next;
          },
        })
      )
    );

    await user.click(screen.getByRole('button', { name: '一键还原纯净 ATS 技能词' }));
    expect(cleanedClinicDoc.skills[0].items).toEqual(['熟练使用 TypeScript', 'React 19']);
    expect(cleanedClinicDoc.enTranslation?.skills?.['sk-1']?.items).toEqual([
      'TypeScript',
      'React 19',
    ]);
    expect(cleanedClinicDoc.enTranslation?.blockMeta?.['skill:sk-1']?.editedByUser).toBe(true);

    // Direct DeepSeek check on generateInterviewPrepPackWithByok rejecting non-DeepSeek control tokens
    await expect(
      generateInterviewPrepPackWithByok({
        config: { ...TEST_BYOK_CONFIG, baseUrl: 'https://api.openai.com/v1' },
        doc: DEFAULT_RESUME_DOCUMENT,
        fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
          new Response(
            JSON.stringify({
              model: 'gpt-4o',
              choices: [
                {
                  finish_reason: 'stop',
                  message: {
                    content: `${JSON.stringify(validOnlinePackPayload)}<｜end▁of▁sentence｜>`,
                  },
                },
              ],
            })
          )
        ),
      })
    ).rejects.toThrow();
  });
});
