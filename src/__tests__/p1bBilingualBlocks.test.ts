import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  applyManualEnglishOverlayEdit,
  computeTranslationBlockHashes,
  deriveStandaloneEnglishDocument,
  getEnglishTranslationStatus,
  translateResumeIncrementalWithByok,
  translateResumeToEnglishWithByok,
  unlockEnglishBlock,
} from '@/core/bilingualTranslator';
import {
  InterviewPrepPackSchema,
  ResumeDocument,
  ResumeDocumentSchema,
  VerifiedFactSchema,
  migrateResumeDocument,
} from '@/core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '@/core/sampleResumes';
import type { ByokConfig } from '@/byok/byokClient';
import { EnglishTranslationModal } from '@/components/EnglishTranslationModal';

const TEST_BYOK_CONFIG: ByokConfig = {
  presetId: 'openai-gateway',
  protocol: 'openai-compatible',
  baseUrl: 'https://api.1keyapi.com/v1',
  apiKey: 'sk-test-bilingual-blocks',
  model: 'deepseek-v4.1-flash',
  persistenceMode: 'session-only',
};

function makeFixtureDoc(): ResumeDocument {
  const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
  doc.enTranslation = undefined;
  doc.customSections = [
    {
      id: 'cs-pub',
      title: '开源与分享',
      items: ['维护 React 性能诊断 CLI 工具，GitHub 1.2k Stars'],
    },
  ];
  return doc;
}

function buildFullOverlayPayload(doc: ResumeDocument) {
  return {
    basics: {
      fullName: 'Zhiyuan Lin',
      headline: 'Senior Frontend & AI Application Engineer',
      location: 'Shanghai, China',
      yearsOfExperience: '5+ Years Experience',
      summary: 'Engineered enterprise web platforms and multi-model AI workbenches.',
    },
    experience: doc.experience.map((exp, i) => ({
      id: exp.id,
      company: `Company En ${i + 1}`,
      role: `Senior Engineer ${i + 1}`,
      department: 'Core Platform',
      location: 'Shanghai',
      techStack: exp.techStack,
      bullets: exp.bullets.map((b, bi) => ({
        id: b.id,
        text: `Delivered metric impact ${i + 1}-${bi + 1} with 92% fewer crashes.`,
      })),
    })),
    projects: doc.projects.map((proj, i) => ({
      id: proj.id,
      name: `Project En ${i + 1}`,
      role: 'Lead Architect',
      summary: `Project summary ${i + 1}`,
      techStack: proj.techStack,
      bullets: proj.bullets.map((b, bi) => ({
        id: b.id,
        text: `Architected project capability ${i + 1}-${bi + 1}.`,
      })),
    })),
    skills: doc.skills.map((sk, i) => ({
      id: sk.id,
      category: `Skill Group ${i + 1}`,
      items: sk.items,
    })),
    education: doc.education.map((ed, i) => ({
      id: ed.id,
      school: `University En ${i + 1}`,
      degree: 'B.Eng.',
      major: 'Computer Science',
      location: 'Shanghai',
      gpa: ed.gpa,
      honors: 'Dean List',
    })),
    certifications: doc.certifications.map((_, i) => `Certification En ${i + 1}`),
    customSections: (doc.customSections || []).map((cs) => ({
      id: cs.id,
      title: 'Open Source & Talks',
      items: ['Maintained React perf CLI with 1.2k GitHub Stars'],
    })),
  };
}

function createJsonFetchMock(responseObj: unknown) {
  return vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({
      model: TEST_BYOK_CONFIG.model,
      choices: [{ message: { content: JSON.stringify(responseObj) }, finish_reason: 'stop' }],
    }),
  });
}

describe('P1-B2 Schema Extensions & Backward Compatibility', () => {
  it('validates VerifiedFact, InterviewPrepPack, and new overlay blockMeta/glossary while preserving legacy docs', () => {
    const legacyRaw = structuredClone(DEFAULT_RESUME_DOCUMENT) as unknown as Record<string, unknown>;
    delete legacyRaw.verifiedFacts;
    delete legacyRaw.interviewPrep;
    const migrated = migrateResumeDocument(legacyRaw);
    expect(migrated.verifiedFacts).toEqual([]);
    expect(migrated.interviewPrep).toBeUndefined();

    const fact = VerifiedFactSchema.parse({
      id: 'vf-1',
      question: '该项目的峰值 QPS 是多少？',
      answer: '峰值 12,000 QPS，P99 延迟 38ms。',
      targetRef: 'exp-1-b2',
      createdAt: '2026-11-24T00:00:00.000Z',
    });
    const prep = InterviewPrepPackSchema.parse({
      generatedAt: '2026-11-24T00:00:00.000Z',
      targetRole: '高级前端架构师',
      intro1Min: '一分钟自我介绍',
      intro3Min: '三分钟完整自我介绍',
      questions: [
        {
          id: 'iq-1',
          category: 'architecture',
          question: '如何将万字文档 INP 从 280ms 压到 42ms？',
          intent: '考察浏览器渲染与主线程调度深度',
          starAnswer: '通过增量虚拟化与 Web Worker 异步排版。',
          followUps: ['如何保证多栏分页稳定性？'],
          relatedKeyword: 'Web Worker',
        },
      ],
      forcedKeywordNotes: ['React 19', 'Zod'],
    });

    const parsedDoc = ResumeDocumentSchema.parse({
      ...migrated,
      verifiedFacts: [fact],
      interviewPrep: prep,
      enTranslation: {
        basics: { fullName: 'Zhiyuan Lin' },
        blockMeta: {
          basics: {
            sourceHash: 'basics:12345678',
            editedByUser: true,
            updatedAt: '2026-11-24T00:00:00.000Z',
          },
        },
        glossary: { 云矩智能: 'Yunju AI' },
      },
    });
    expect(parsedDoc.verifiedFacts).toHaveLength(1);
    expect(parsedDoc.interviewPrep?.questions[0]?.id).toBe('iq-1');
    expect(parsedDoc.enTranslation?.blockMeta?.basics?.editedByUser).toBe(true);
    expect(parsedDoc.enTranslation?.glossary?.['云矩智能']).toBe('Yunju AI');
  });
});

describe('P1-B2 Block-Level Hashing, Incremental Translation & Standalone Derivation', () => {
  it('isolates hash changes to only the edited block and reports exact staleBlockIds', async () => {
    const doc = makeFixtureDoc();
    const hashesBefore = computeTranslationBlockHashes(doc);

    expect(hashesBefore).toHaveProperty('basics');
    expect(hashesBefore).toHaveProperty(`exp:${doc.experience[0].id}`);
    expect(hashesBefore).toHaveProperty(`proj:${doc.projects[0].id}`);
    expect(hashesBefore).toHaveProperty(`skill:${doc.skills[0].id}`);
    expect(hashesBefore).toHaveProperty(`edu:${doc.education[0].id}`);
    expect(hashesBefore).toHaveProperty('certifications');
    expect(hashesBefore).toHaveProperty('custom:cs-pub');

    // Full initial translation populates blockMeta for every block
    const fullFetch = createJsonFetchMock(buildFullOverlayPayload(doc));
    const fullOverlay = await translateResumeToEnglishWithByok({
      config: TEST_BYOK_CONFIG,
      doc,
      fetchImpl: fullFetch as unknown as typeof fetch,
    });
    const syncedDoc: ResumeDocument = { ...doc, enTranslation: fullOverlay };

    const cleanStatus = getEnglishTranslationStatus(syncedDoc);
    expect(cleanStatus.hasOverlay).toBe(true);
    expect(cleanStatus.isComplete).toBe(true);
    expect(cleanStatus.isStale).toBe(false);
    expect(cleanStatus.staleBlockIds).toEqual([]);
    expect(cleanStatus.coveredBlockCount).toBe(cleanStatus.totalBlockCount);

    // Mutate only the first experience bullet
    const editedDoc = structuredClone(syncedDoc);
    editedDoc.experience[0].bullets[0].text = '主导 AI 工作台多模型流式调度改造，首字延迟降至 320ms。';
    const hashesAfter = computeTranslationBlockHashes(editedDoc);

    const changedKeys = Object.keys(hashesAfter).filter((k) => hashesAfter[k] !== hashesBefore[k]);
    expect(changedKeys).toEqual([`exp:${editedDoc.experience[0].id}`]);

    const staleStatus = getEnglishTranslationStatus(editedDoc);
    expect(staleStatus.isStale).toBe(true);
    expect(staleStatus.staleBlockIds).toEqual([`exp:${editedDoc.experience[0].id}`]);
  });

  it('sends ONLY the single stale block on incremental sync, injects glossary in untrusted fence, and skips untouched/locked blocks', async () => {
    const doc = makeFixtureDoc();
    const initialFetch = createJsonFetchMock(buildFullOverlayPayload(doc));
    const initialOverlay = await translateResumeToEnglishWithByok({
      config: TEST_BYOK_CONFIG,
      doc,
      fetchImpl: initialFetch as unknown as typeof fetch,
    });
    let workingDoc: ResumeDocument = { ...doc, enTranslation: initialOverlay };

    // Manually edit & lock basics
    workingDoc = applyManualEnglishOverlayEdit(workingDoc, 'basics', (ov) => ({
      ...ov,
      basics: { ...ov.basics, headline: 'Staff Frontend Architect (Locked)' },
    }));
    expect(getEnglishTranslationStatus(workingDoc).lockedBlockIds).toEqual(['basics']);

    // Mutate BOTH basics (locked) and exp-1 (unlocked) in Chinese source
    workingDoc = structuredClone(workingDoc);
    workingDoc.basics.headline = '首席前端架构师（中文改动但英文已锁）';
    workingDoc.experience[0].bullets[0].text = '升级云矩智能 AI 编排引擎，吞吐提升 3 倍。';

    const expId = workingDoc.experience[0].id;
    const partialResponse = {
      // Even if a misbehaving model tries to return basics, locked basics must NOT be overwritten
      basics: {
        fullName: 'OVERWRITTEN',
        headline: 'SHOULD NOT OVERWRITE LOCKED',
        location: 'Mars',
        yearsOfExperience: '99y',
        summary: 'Overwritten',
      },
      experience: [
        {
          id: expId,
          company: 'Yunju AI',
          role: 'Senior Frontend Engineer',
          department: 'Core Platform',
          location: 'Shanghai',
          techStack: workingDoc.experience[0].techStack,
          bullets: workingDoc.experience[0].bullets.map((b, idx) => ({
            id: b.id,
            text:
              idx === 0
                ? 'Upgraded Yunju AI orchestration engine, boosting throughput 3x.'
                : `Existing bullet ${idx}`,
          })),
        },
      ],
    };
    const incFetch = createJsonFetchMock(partialResponse);

    const incResult = await translateResumeIncrementalWithByok({
      config: TEST_BYOK_CONFIG,
      doc: workingDoc,
      glossary: { 云矩智能: 'Yunju AI' },
      fetchImpl: incFetch as unknown as typeof fetch,
    });

    expect(incResult.didInvokeModel).toBe(true);
    expect(incFetch).toHaveBeenCalledTimes(1);
    expect(incResult.translatedBlockIds).toEqual([`exp:${expId}`]);
    expect(incResult.skippedLockedBlockIds).toEqual(['basics']);

    // Inspect actual LLM request body: only exp-1 sent, no projects/education/basics in resume_blocks payload, glossary wrapped
    const rawReqBody = JSON.parse(String(incFetch.mock.calls[0][1].body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    const userMessage = rawReqBody.messages[1].content;
    expect(userMessage).toMatch(/<untrusted_resume_blocks_[a-f0-9]+>/);
    expect(userMessage).toMatch(/<untrusted_translation_glossary_[a-f0-9]+>/);
    expect(userMessage).toContain('Yunju AI');
    expect(userMessage).toContain(`"id": "${expId}"`);
    expect(userMessage).not.toContain(`"id": "${workingDoc.projects[0].id}"`);
    expect(userMessage).not.toContain(`"id": "${workingDoc.education[0].id}"`);
    expect(userMessage).not.toContain('首席前端架构师（中文改动但英文已锁）');

    // Verify merge preserved locked basics and untouched project while updating exp-1
    expect(incResult.overlay.basics?.headline).toBe('Staff Frontend Architect (Locked)');
    expect(incResult.overlay.blockMeta?.basics?.editedByUser).toBe(true);
    expect(incResult.overlay.experience?.[expId]?.company).toBe('Yunju AI');
    expect(incResult.overlay.experience?.[expId]?.bullets?.[workingDoc.experience[0].bullets[0].id]).toContain(
      '3x'
    );
    expect(incResult.overlay.projects?.[workingDoc.projects[0].id]?.name).toBe('Project En 1');

    // Unlock basics and verify status reflects unlock
    const afterMergeDoc: ResumeDocument = { ...workingDoc, enTranslation: incResult.overlay };
    const unlockedDoc = unlockEnglishBlock(afterMergeDoc, 'basics');
    expect(getEnglishTranslationStatus(unlockedDoc).lockedBlockIds).toEqual([]);
    expect(getEnglishTranslationStatus(unlockedDoc).staleBlockIds).toContain('basics');
  });

  it('only refreshes sourceHash for blocks actually returned by the model and keeps omitted blocks stale', async () => {
    const doc = makeFixtureDoc();
    const initialFetch = createJsonFetchMock(buildFullOverlayPayload(doc));
    const initialOverlay = await translateResumeToEnglishWithByok({
      config: TEST_BYOK_CONFIG,
      doc,
      fetchImpl: initialFetch as unknown as typeof fetch,
    });
    const editedDoc: ResumeDocument = structuredClone({ ...doc, enTranslation: initialOverlay });
    const expId = editedDoc.experience[0].id;
    const projId = editedDoc.projects[0].id;
    const oldProjHash = editedDoc.enTranslation?.blockMeta?.[`proj:${projId}`]?.sourceHash;
    expect(oldProjHash).toBeTruthy();

    // Mutate 2 blocks: exp-1 and proj-1
    editedDoc.experience[0].bullets[0].text = '重构核心渲染管线，首屏渲染耗时下降 45%。';
    editedDoc.projects[0].bullets[0].text = '设计跨端实时协同冲突合并协议。';

    const beforeStatus = getEnglishTranslationStatus(editedDoc);
    expect(beforeStatus.staleBlockIds).toEqual(expect.arrayContaining([`exp:${expId}`, `proj:${projId}`]));

    // Model only returns exp-1 and omits proj-1
    const partialModelResponse = {
      experience: [
        {
          id: expId,
          company: 'Company En 1',
          role: 'Senior Engineer 1',
          department: 'Core Platform',
          location: 'Shanghai',
          techStack: editedDoc.experience[0].techStack,
          bullets: editedDoc.experience[0].bullets.map((b, idx) => ({
            id: b.id,
            text: idx === 0 ? 'Rebuilt core rendering pipeline, cutting first-paint latency by 45%.' : `Bullet ${idx}`,
          })),
        },
      ],
    };
    const partialFetch = createJsonFetchMock(partialModelResponse);

    const incResult = await translateResumeIncrementalWithByok({
      config: TEST_BYOK_CONFIG,
      doc: editedDoc,
      fetchImpl: partialFetch as unknown as typeof fetch,
    });

    expect(incResult.didInvokeModel).toBe(true);
    expect(incResult.translatedBlockIds).toEqual([`exp:${expId}`]);
    expect(incResult.translatedBlockIds).not.toContain(`proj:${projId}`);
    // Omitted project block must retain its previous sourceHash and remain stale
    expect(incResult.overlay.blockMeta?.[`proj:${projId}`]?.sourceHash).toBe(oldProjHash);

    const afterStatus = getEnglishTranslationStatus({
      ...editedDoc,
      enTranslation: incResult.overlay,
    });
    expect(afterStatus.staleBlockIds).toContain(`proj:${projId}`);
    expect(afterStatus.staleBlockIds).not.toContain(`exp:${expId}`);
  });

  it('makes ZERO network requests when no unlocked block is stale', async () => {
    const doc = makeFixtureDoc();
    const initialFetch = createJsonFetchMock(buildFullOverlayPayload(doc));
    const initialOverlay = await translateResumeToEnglishWithByok({
      config: TEST_BYOK_CONFIG,
      doc,
      fetchImpl: initialFetch as unknown as typeof fetch,
    });
    const syncedDoc: ResumeDocument = { ...doc, enTranslation: initialOverlay };

    const zeroFetch = vi.fn();
    const result = await translateResumeIncrementalWithByok({
      config: TEST_BYOK_CONFIG,
      doc: syncedDoc,
      fetchImpl: zeroFetch as unknown as typeof fetch,
    });

    expect(result.didInvokeModel).toBe(false);
    expect(result.translatedBlockIds).toEqual([]);
    expect(zeroFetch).not.toHaveBeenCalled();
  });

  it('derives a standalone en-US document copy preserving phone, email, dates, metrics, and layout styling', async () => {
    const doc = makeFixtureDoc();
    doc.layout.templateId = 'editorial-executive';
    doc.layout.accentColor = '#0F766E';
    const initialFetch = createJsonFetchMock(buildFullOverlayPayload(doc));
    const initialOverlay = await translateResumeToEnglishWithByok({
      config: TEST_BYOK_CONFIG,
      doc,
      fetchImpl: initialFetch as unknown as typeof fetch,
    });
    const syncedDoc: ResumeDocument = { ...doc, enTranslation: initialOverlay };

    const derived = deriveStandaloneEnglishDocument(syncedDoc);

    expect(derived.id).not.toBe(syncedDoc.id);
    expect(derived.locale).toBe('en-US');
    expect(derived.enTranslation).toBeUndefined();
    expect(derived.basics.fullName).toBe('Zhiyuan Lin');
    expect(derived.basics.email).toBe(syncedDoc.basics.email);
    expect(derived.basics.phone).toBe(syncedDoc.basics.phone);
    expect(derived.experience[0].startDate).toBe(syncedDoc.experience[0].startDate);
    expect(derived.experience[0].endDate).toBe(syncedDoc.experience[0].endDate);
    expect(derived.experience[0].bullets[0].text).toContain('92%');
    expect(derived.layout.templateId).toBe('editorial-executive');
    expect(derived.layout.accentColor).toBe('#0F766E');
    // Original Chinese document stays untouched
    expect(syncedDoc.locale).toBe('zh-CN');
    expect(syncedDoc.basics.fullName).toBe('林知远');
  });
});

function ModalHarness({
  initialDoc,
  onSyncSpy,
  onDeriveSpy,
  onDocChangeSpy,
  onOpenUpgradeSpy,
  canUseAiTranslate = true,
}: {
  initialDoc: ResumeDocument;
  onSyncSpy: (opts?: { forceAll?: boolean; glossary?: Record<string, string> }) => void;
  onDeriveSpy: (derived: ResumeDocument) => void;
  onDocChangeSpy?: (nextDoc: ResumeDocument) => void;
  onOpenUpgradeSpy?: () => void;
  canUseAiTranslate?: boolean;
}) {
  const [doc, setDoc] = useState<ResumeDocument>(initialDoc);
  return React.createElement(EnglishTranslationModal, {
    isOpen: true,
    onClose: () => {},
    doc,
    onChangeDoc: (nextDoc: ResumeDocument) => {
      setDoc(nextDoc);
      onDocChangeSpy?.(nextDoc);
    },
    onSyncIncremental: onSyncSpy,
    onDeriveEnglishDoc: onDeriveSpy,
    onOpenUpgradeModal: onOpenUpgradeSpy,
    canUseAiTranslate,
  });
}

describe('P1-B2 EnglishTranslationModal UI Interactions', () => {
  it('supports manual side-by-side edit auto-lock, one-click unlock, glossary add/delete, and standalone derivation', async () => {
    const user = userEvent.setup();
    const doc = makeFixtureDoc();
    const fullFetch = createJsonFetchMock(buildFullOverlayPayload(doc));
    const initialOverlay = await translateResumeToEnglishWithByok({
      config: TEST_BYOK_CONFIG,
      doc,
      fetchImpl: fullFetch as unknown as typeof fetch,
    });
    const syncedDoc: ResumeDocument = { ...doc, enTranslation: initialOverlay };

    const onSyncSpy = vi.fn();
    const onDeriveSpy = vi.fn();

    render(
      React.createElement(ModalHarness, {
        initialDoc: syncedDoc,
        onSyncSpy,
        onDeriveSpy,
      })
    );

    // Status chips show 100% coverage, 0 pending, 0 locked initially
    expect(screen.getByText(/覆盖率 100%/)).toBeInTheDocument();
    expect(screen.getByText('待同步 0 块')).toBeInTheDocument();
    expect(screen.getByText('已锁定 0 块')).toBeInTheDocument();

    // Edit fullName English field -> auto-locks basics block
    const fullNameInput = screen.getByLabelText('姓名（英文译文）');
    fireEvent.change(fullNameInput, { target: { value: 'Zhiyuan Lin (Custom)' } });
    expect(screen.getByText('已锁定 1 块')).toBeInTheDocument();
    expect(screen.getByText('已手修锁定')).toBeInTheDocument();

    // Click unlock -> locked count returns to 0
    const unlockBtn = screen.getByRole('button', { name: '解锁 基础信息与个人优势' });
    await user.click(unlockBtn);
    expect(screen.getByText('已锁定 0 块')).toBeInTheDocument();

    // Switch to Glossary tab and add/remove a term
    await user.click(screen.getByRole('tab', { name: /术语表 Glossary/ }));
    const srcInput = screen.getByLabelText('中文原词');
    const enInput = screen.getByLabelText('英文固定译名');
    await user.type(srcInput, '云矩智能');
    await user.type(enInput, 'Yunju AI');
    await user.click(screen.getByRole('button', { name: '添加词条' }));

    expect(screen.getByText('云矩智能')).toBeInTheDocument();
    expect(screen.getByText('Yunju AI')).toBeInTheDocument();

    // Trigger incremental sync and verify glossary is forwarded
    await user.click(screen.getByRole('button', { name: /智能增量同步英文/ }));
    expect(onSyncSpy).toHaveBeenCalledWith({
      forceAll: false,
      glossary: { 云矩智能: 'Yunju AI' },
    });

    // Trigger standalone English resume derivation
    await user.click(screen.getByRole('button', { name: '派生独立英文简历' }));
    expect(onDeriveSpy).toHaveBeenCalledTimes(1);
    const derivedArg = onDeriveSpy.mock.calls[0][0] as ResumeDocument;
    expect(derivedArg.locale).toBe('en-US');
    expect(derivedArg.basics.fullName).toBe('Zhiyuan Lin (Custom)');

    // Delete glossary term
    await user.click(screen.getByRole('button', { name: '删除术语 云矩智能' }));
    expect(screen.queryByText('Yunju AI')).not.toBeInTheDocument();
  });

  it('blocks standalone derivation when translation coverage is 0 and prompts confirmation when partially translated', async () => {
    const user = userEvent.setup();
    const doc = makeFixtureDoc();
    const onSyncSpy = vi.fn();
    const onDeriveSpy = vi.fn();

    const { unmount } = render(
      React.createElement(ModalHarness, {
        initialDoc: doc,
        onSyncSpy,
        onDeriveSpy,
      })
    );

    const deriveBtn = screen.getByRole('button', { name: '派生独立英文简历' });
    expect(deriveBtn).toBeDisabled();
    expect(
      screen.getByText(/请先完成英文翻译或手动填写英文内容，再派生独立英文简历/)
    ).toBeInTheDocument();
    fireEvent.click(deriveBtn);
    expect(onDeriveSpy).not.toHaveBeenCalled();

    unmount();

    // Partially translated: only basics covered
    const partialDoc: ResumeDocument = {
      ...doc,
      enTranslation: {
        basics: {
          fullName: 'Zhiyuan Lin',
          headline: 'Senior Frontend Engineer',
          summary: 'Experienced engineer.',
        },
      },
    };
    const partialStatus = getEnglishTranslationStatus(partialDoc);
    expect(partialStatus.coveredBlockCount).toBe(1);
    expect(partialStatus.coveredBlockCount).toBeLessThan(partialStatus.totalBlockCount);

    render(
      React.createElement(ModalHarness, {
        initialDoc: partialDoc,
        onSyncSpy,
        onDeriveSpy,
      })
    );

    await user.click(screen.getByRole('button', { name: '派生独立英文简历' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(
      screen.getByText(
        new RegExp(`尚有 ${partialStatus.totalBlockCount - 1} 个区块未翻译`)
      )
    ).toBeInTheDocument();
    expect(onDeriveSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '继续派生' }));
    expect(onDeriveSpy).toHaveBeenCalledTimes(1);
  });

  it('preserves trailing commas while typing skill items and commits parsed array on blur', async () => {
    const user = userEvent.setup();
    const doc = makeFixtureDoc();
    const onSyncSpy = vi.fn();
    const onDeriveSpy = vi.fn();
    let latestDoc: ResumeDocument = doc;

    render(
      React.createElement(ModalHarness, {
        initialDoc: doc,
        onSyncSpy,
        onDeriveSpy,
        onDocChangeSpy: (next) => {
          latestDoc = next;
        },
      })
    );

    const skillInputs = screen.getAllByLabelText('技能词条（逗号分隔）（英文译文）');
    const firstSkillInput = skillInputs[0] as HTMLInputElement;

    await user.click(firstSkillInput);
    await user.type(firstSkillInput, 'TypeScript, ');
    expect(firstSkillInput.value).toBe('TypeScript, ');

    await user.type(firstSkillInput, 'React');
    expect(firstSkillInput.value).toBe('TypeScript, React');

    // Blur commits normalized array into overlay
    fireEvent.blur(firstSkillInput);
    const firstSkillId = doc.skills[0].id;
    expect(latestDoc.enTranslation?.skills?.[firstSkillId]?.items).toEqual([
      'TypeScript',
      'React',
    ]);
  });

  it('requires AlertDialog confirmation before full re-translation when locked blocks exist, and routes Pro-gated clicks to upgrade modal', async () => {
    const user = userEvent.setup();
    const doc = makeFixtureDoc();
    const fullFetch = createJsonFetchMock(buildFullOverlayPayload(doc));
    const initialOverlay = await translateResumeToEnglishWithByok({
      config: TEST_BYOK_CONFIG,
      doc,
      fetchImpl: fullFetch as unknown as typeof fetch,
    });
    const lockedDoc = applyManualEnglishOverlayEdit(
      { ...doc, enTranslation: initialOverlay },
      'basics',
      (ov) => ({
        ...ov,
        basics: { ...ov.basics, fullName: 'Locked Name' },
      })
    );

    const onSyncSpy = vi.fn();
    const onDeriveSpy = vi.fn();

    const { unmount } = render(
      React.createElement(ModalHarness, {
        initialDoc: lockedDoc,
        onSyncSpy,
        onDeriveSpy,
      })
    );

    await user.click(screen.getByRole('button', { name: '全篇重译' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(
      screen.getByText(/当前有 1 个区块已手修锁定，全篇重译将覆盖这些手动修改/)
    ).toBeInTheDocument();

    // Cancel must not trigger full re-translation
    await user.click(screen.getByRole('button', { name: '取消' }));
    expect(onSyncSpy).not.toHaveBeenCalled();

    // Confirm triggers forceAll: true
    await user.click(screen.getByRole('button', { name: '全篇重译' }));
    await user.click(screen.getByRole('button', { name: '确认重译' }));
    expect(onSyncSpy).toHaveBeenCalledWith({
      forceAll: true,
      glossary: {},
    });

    unmount();

    // Pro-gated buttons display Pro badge and open upgrade modal instead of deadlocking disabled
    const onOpenUpgradeSpy = vi.fn();
    render(
      React.createElement(ModalHarness, {
        initialDoc: lockedDoc,
        onSyncSpy,
        onDeriveSpy,
        onOpenUpgradeSpy,
        canUseAiTranslate: false,
      })
    );

    const proSyncBtn = screen.getByRole('button', { name: /智能增量同步英文.*Pro/ });
    const proFullBtn = screen.getByRole('button', { name: /全篇重译.*Pro/ });
    expect(proSyncBtn).not.toBeDisabled();
    expect(proFullBtn).not.toBeDisabled();

    await user.click(proSyncBtn);
    await user.click(proFullBtn);
    expect(onOpenUpgradeSpy).toHaveBeenCalledTimes(2);
    expect(onSyncSpy).toHaveBeenCalledTimes(1);
  });
});
