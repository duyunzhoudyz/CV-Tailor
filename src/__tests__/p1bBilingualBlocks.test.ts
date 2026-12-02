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
  model: 'deepseek-flash',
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
  const reference = DEFAULT_RESUME_DOCUMENT.enTranslation!;
  return {
    basics: { ...reference.basics, summary: reference.basics?.summary?.replace('90+ engineers', '90+ teams') },
    experience: doc.experience.map((exp) => ({
      ...reference.experience?.[exp.id],
      id: exp.id,
      techStack: exp.techStack,
      bullets: exp.bullets.map(({ id }) => ({
        id,
        text: reference.experience?.[exp.id]?.bullets?.[id]?.replace('10k-word typing', '10k-character typing'),
      })),
    })),
    projects: doc.projects.map((proj) => ({
      ...reference.projects?.[proj.id],
      id: proj.id,
      techStack: proj.techStack,
      bullets: proj.bullets.map(({ id }) => ({ id, text: reference.projects?.[proj.id]?.bullets?.[id] })),
    })),
    skills: doc.skills.map(({ id }) => ({ id, ...reference.skills?.[id] })),
    education: doc.education.map(({ id }) => ({ id, ...reference.education?.[id] })),
    certifications: reference.certifications?.map((item) => item.replace('612/710', '612 points')),
    customSections: doc.customSections.map(({ id }) => ({
      id, title: 'Open Source & Talks', items: ['Maintained a React performance CLI with 1.2k GitHub stars'],
    })),
  };
}

function jsonReply(responseObj: unknown, finishReason = 'stop'): Response {
  return Response.json({
    model: TEST_BYOK_CONFIG.model,
    choices: [{ message: { content: JSON.stringify(responseObj) }, finish_reason: finishReason }],
  });
}

function createJsonFetchMock(responseObj: unknown) {
  return vi.fn<typeof fetch>().mockImplementation(async () => jsonReply(responseObj));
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
    const glossary = { 流式交互: 'Streaming Interaction' };
    doc.enTranslation = { glossary };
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
    const faithfulBullets = buildFullOverlayPayload(workingDoc).experience[0].bullets;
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
                : faithfulBullets[idx].text,
          })),
        },
      ],
    };
    const incFetch = createJsonFetchMock(partialResponse);

    const incResult = await translateResumeIncrementalWithByok({
      config: TEST_BYOK_CONFIG,
      doc: workingDoc,
      glossary,
      fetchImpl: incFetch as unknown as typeof fetch,
    });

    expect(incResult.didInvokeModel).toBe(true);
    expect(incFetch).toHaveBeenCalledTimes(1);
    expect(incResult.translatedBlockIds).toEqual([`exp:${expId}`]);
    expect(incResult.skippedLockedBlockIds).toEqual(['basics']);

    const { user: userMessage } = translationRequest(incFetch.mock.calls[0][1]);
    expect(userMessage).toMatch(/<untrusted_resume_blocks_[a-f0-9]+>/);
    expect(userMessage).toMatch(/<untrusted_translation_glossary_[a-f0-9]+>/);
    expect(userMessage).toContain('Streaming Interaction');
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
    expect(incResult.overlay.projects?.[workingDoc.projects[0].id]?.name).toBe(buildFullOverlayPayload(doc).projects[0].name);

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

    const faithfulBullets = buildFullOverlayPayload(editedDoc).experience[0].bullets;
    // Model only returns exp-1 and omits proj-1
    const partialModelResponse = {
      experience: [
        {
          id: expId,
          company: 'CloudMatrix AI Technologies',
          role: 'Senior Frontend Engineer',
          department: 'Core Platform',
          location: 'Shanghai',
          techStack: editedDoc.experience[0].techStack,
          bullets: editedDoc.experience[0].bullets.map((b, idx) => ({
            id: b.id,
            text: idx === 0 ? 'Rebuilt core rendering pipeline, cutting first-paint latency by 45%.' : faithfulBullets[idx].text,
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
    expect(derived.experience[0].endDate).toBe('Present');
    expect(derived.experience[0].bullets[1].text).toContain('92%');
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
    fireEvent.change(srcInput, { target: { value: '云矩智能' } });
    fireEvent.change(enInput, { target: { value: 'Yunju AI' } });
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
    fireEvent.change(firstSkillInput, { target: { value: 'TypeScript, ' } });
    expect(firstSkillInput.value).toBe('TypeScript, ');

    fireEvent.change(firstSkillInput, { target: { value: 'TypeScript, React' } });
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


function translationFixture(experienceCount: number): ResumeDocument {
  const doc = makeFixtureDoc();
  doc.basics = { ...doc.basics, fullName: '林知远', headline: '', location: '', summary: '', yearsOfExperience: '' };
  doc.experience = Array.from({ length: experienceCount }, (_, index) => ({
    ...doc.experience[0], id: `job-${index + 1}`, company: '星云科技', role: '后端工程师', department: '', location: '',
    startDate: '2024.01', endDate: '至今', employmentType: 'part-time', techStack: [],
    bullets: [{ id: `bullet-${index + 1}`, text: '维护数据管线。' }],
  }));
  doc.projects = doc.skills = doc.education = doc.certifications = doc.customSections = [];
  return doc;
}

function translationRequest(options: RequestInit | undefined) {
  const { messages } = JSON.parse(String(options?.body)) as { messages: Array<{ content: string }> };
  const fence = messages[1].content.match(/<(untrusted_resume_blocks_[a-f0-9]+)>\n([\s\S]+?)\n<\/\1>/);
  expect(fence).not.toBeNull();
  return {
    system: messages[0].content,
    user: messages[1].content,
    blocks: JSON.parse(fence![2]) as ReturnType<typeof buildFullOverlayPayload>,
  };
}

function translateFixtureBlocks(blocks: ReturnType<typeof buildFullOverlayPayload>) {
  return {
    ...blocks,
    ...(blocks.basics ? { basics: { ...blocks.basics, fullName: 'Zhiyuan Lin' } } : {}),
    ...(blocks.experience ? { experience: blocks.experience.map((exp) => ({
      ...exp, company: 'Nebula Technologies', role: 'Backend Engineer',
      bullets: exp.bullets.map((bullet) => ({ ...bullet, text: 'Maintained data pipelines.' })),
    })) } : {}),
  };
}

describe('Wave 2B sharded English translation', () => {
  it.each([[6, [6]], [7, [7]], [8, [4, 4]], [15, [5, 5, 5]]] satisfies Array<[number, number[]]>)(
    'keeps %i short blocks in balanced requests without a tail under four', async (count, expectedSizes) => {
      const doc = translationFixture(count - 1);
      const requestSizes: number[] = [];
      const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (_, options) => {
        const { blocks } = translationRequest(options);
        requestSizes.push(Number(Boolean(blocks.basics)) + blocks.experience.length);
        return jsonReply(translateFixtureBlocks(blocks));
      });
      const result = await translateResumeIncrementalWithByok({ config: TEST_BYOK_CONFIG, doc, fetchImpl });
      expect(requestSizes).toEqual(expectedSizes);
      expect(result.pendingBlockIds).toEqual([]);
    },
  );

  it('commits equivalent certification levels and honors without accepting a changed level', async () => {
    const doc = translationFixture(0);
    doc.certifications = ['大学英语四级', '大学英语六级（CET-6）', '计算机二级', '专业技能三级', '技能竞赛一等奖', '省赛二等奖', '校赛三等奖'];
    const certifications = ['CET-4', 'College English Test Band 6 (CET-6)', 'NCRE Level 2', 'Vocational Skills Level 3', '1st Prize, Skills Competition',
      '2nd Prize, Provincial Competition', '3rd Prize, University Competition'];
    const translate = (items: string[]) => translateResumeIncrementalWithByok({
      config: TEST_BYOK_CONFIG, doc, fetchImpl: createJsonFetchMock({ basics: { fullName: 'Zhiyuan Lin' }, certifications: items }),
    });
    const valid = await translate(certifications);
    expect(valid.pendingBlockIds).toEqual([]);
    expect(valid.overlay.certifications).toEqual(certifications);
    const invalid = await translate(['CET-6', ...certifications.slice(1)]);
    expect(invalid.pendingBlockIds).toEqual(['certifications']);
    expect(invalid.overlay.blockMeta?.certifications).toBeUndefined();
  });

  it('deduplicates the matching levels of acronym-first certificates, but not conflicting levels', async () => {
    const doc = translationFixture(0);
    doc.certifications = ['CET-4（英语四级）', 'CET-6（英语六级）', 'TEM-4（英语专业四级）', 'TEM-8（英语专业八级）',
      ...Array.from('一二三四五', (level, index) => `JLPT N${index + 1}（日本语能力测试${level}级）`)];
    const certifications = ['CET-4', 'CET-6', 'TEM-4', 'TEM-8', 'JLPT N1', 'JLPT N2', 'JLPT N3', 'JLPT N4', 'JLPT N5'];
    const translate = () => translateResumeIncrementalWithByok({
      config: TEST_BYOK_CONFIG, doc, fetchImpl: createJsonFetchMock({ basics: { fullName: 'Zhiyuan Lin' }, certifications }),
    });
    const valid = await translate();
    expect(valid.pendingBlockIds).toEqual([]);
    expect(valid.overlay.certifications).toEqual(certifications);
    doc.certifications[1] = 'CET-6（英语四级）';
    expect((await translate()).pendingBlockIds).toEqual(['certifications']);
  });

  it('restores versioned technology without excusing a missing or falsified bullet', async () => {
    const doc = translationFixture(1);
    const [exp] = doc.experience;
    exp.id = 'exp-1';
    exp.techStack = ['React 19', '数据管线'];
    exp.bullets[0].text = '将万字文档的键入延迟由 280ms 降至 42ms。';
    const text = 'Cut typing latency for 10,000-character documents from 280 ms to 42 ms.';
    const translate = (bullets: Array<{ id: string; text: string }>, techStack?: string[]) => translateResumeIncrementalWithByok({
      config: TEST_BYOK_CONFIG, doc, fetchImpl: createJsonFetchMock({
        basics: { fullName: 'Zhiyuan Lin' },
        experience: [{ id: exp.id, company: 'Nebula', role: 'Backend Engineer', techStack, bullets }],
      }),
    });
    const groundedBullets = [{ id: exp.bullets[0].id, text }];
    const valid = await translate(groundedBullets, ['React', 'Data Pipelines']);
    expect(valid.pendingBlockIds).toEqual([]);
    expect(valid.overlay.experience?.[exp.id]).toMatchObject({
      techStack: ['React 19', 'Data Pipelines'], bullets: { [exp.bullets[0].id]: text },
    });
    expect(valid.warnings).toEqual([expect.stringContaining('exp:exp-1.techStack')]);

    const invalidBullets = [[], ...[`${text} Raised throughput by 99%.`, text.replace('42 ms', '24 ms'),
      text.replace('10,000-character', '20,000-character'), text.replace('10,000-character', '10,000-word')]
      .map((text) => [{ id: exp.bullets[0].id, text }])];
    for (const bullets of invalidBullets) {
      const invalid = await translate(bullets, ['React', 'Data Pipelines']);
      expect(invalid.pendingBlockIds).toEqual(['exp:exp-1']);
      expect(invalid.overlay.blockMeta?.['exp:exp-1']).toBeUndefined();
      expect(invalid.warnings).toEqual([expect.stringMatching(/^exp:exp-1: .*pending review because .+/)]);
    }

    for (const techStack of [undefined, ['React 19'], ['React 19', '数据管线'], ['React', 'Data Pipeline 2']]) {
      const invalid = await translate(groundedBullets, techStack);
      expect(invalid.pendingBlockIds).toEqual(['exp:exp-1']);
      expect(invalid.overlay.blockMeta?.['exp:exp-1']).toBeUndefined();
      expect(getEnglishTranslationStatus({ ...doc, enTranslation: invalid.overlay })).toMatchObject({ isComplete: false, isStale: true });
    }
    const legacy = structuredClone(valid.overlay);
    legacy.experience![exp.id].techStack = exp.techStack;
    expect(getEnglishTranslationStatus({ ...doc, enTranslation: legacy })).toMatchObject({ isComplete: false, staleBlockIds: ['exp:exp-1'] });
  });

  it('commits a 16-block resume in 4–6 block shards and keeps successful halves when a retry is still truncated', async () => {
    const doc = translationFixture(15);
    const requested: string[][] = [];
    const onChunkCommitted = vi.fn();
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (_, options) => {
      const { blocks } = translationRequest(options);
      const ids = [...(blocks.basics ? ['basics'] : []), ...blocks.experience.map((exp) => `exp:${exp.id}`)];
      requested.push(ids);
      if (requested.length >= 2) expect(onChunkCommitted.mock.calls[0][0].translatedBlockIds).toEqual(requested[0]);
      return (requested.length === 2 || requested.length === 4)
        ? jsonReply({}, 'length') : jsonReply(translateFixtureBlocks(blocks));
    });
    const result = await translateResumeIncrementalWithByok({ config: TEST_BYOK_CONFIG, doc, fetchImpl, onChunkCommitted });

    expect(requested.map((ids) => ids.length)).toEqual([6, 5, 3, 2, 5]);
    expect(requested[2].concat(requested[3])).toEqual(requested[1]);
    expect(onChunkCommitted.mock.calls.map(([step]) => step.translatedBlockIds.length)).toEqual([6, 9, 14]);
    expect(onChunkCommitted.mock.calls[0][0].overlay.blockMeta[`exp:job-15`]).toBeUndefined();
    expect(result.pendingBlockIds).toEqual(requested[3]);
    expect(result.interruptedBy).toBe('OUTPUT_TRUNCATED');
    expect(result.translatedBlockIds).toHaveLength(14);
    expect(getEnglishTranslationStatus({ ...doc, enTranslation: result.overlay }).staleBlockIds).toEqual(requested[3]);

    const retry = vi.fn<typeof fetch>().mockImplementation(async (_, options) => {
      const { blocks } = translationRequest(options);
      expect(blocks.experience.map(({ id }) => `exp:${id}`)).toEqual(requested[3]);
      return jsonReply(translateFixtureBlocks(blocks));
    });
    const resumed = await translateResumeIncrementalWithByok({
      config: TEST_BYOK_CONFIG, doc: { ...doc, enTranslation: result.overlay }, fetchImpl: retry,
    });
    expect(retry).toHaveBeenCalledOnce();
    expect(resumed.translatedBlockIds).toEqual(requested[3]);
    expect(resumed.pendingBlockIds).toEqual([]);
  });

  it('returns the blocks committed before a transport failure and preserves manual locks even on forceAll', async () => {
    const doc = applyManualEnglishOverlayEdit(translationFixture(9), 'basics', (overlay) => ({
      ...overlay, basics: { fullName: 'Manual English Name' },
    }));
    const fetchImpl = vi.fn<typeof fetch>()
      .mockImplementationOnce(async (_, options) => jsonReply(translateFixtureBlocks(translationRequest(options).blocks)))
      .mockRejectedValueOnce(new TypeError('network disconnected'));
    const result = await translateResumeIncrementalWithByok({ config: TEST_BYOK_CONFIG, doc, forceAll: true, fetchImpl });
    expect(result.interruptedBy).toBe('CORS_OR_NETWORK');
    expect(result.overlay.basics?.fullName).toBe('Manual English Name');
    expect(result.overlay.blockMeta?.basics?.editedByUser).toBe(true);
    expect(result.translatedBlockIds).toEqual(['exp:job-1', 'exp:job-2', 'exp:job-3', 'exp:job-4']);
    expect(result.pendingBlockIds).toEqual(['basics', 'exp:job-5', 'exp:job-6', 'exp:job-7', 'exp:job-8', 'exp:job-9']);
  });

  it('splits long bullet text even when the block count alone would fit in one request', async () => {
    const doc = translationFixture(3);
    const longBullet = '维护数据管线。'.repeat(1000);
    doc.experience.forEach((exp) => { exp.bullets[0].text = longBullet; });
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (_, options) => {
      const { blocks } = translationRequest(options);
      expect(blocks.experience?.[0].bullets[0].text).toBe(longBullet);
      return jsonReply(translateFixtureBlocks(blocks));
    });
    const result = await translateResumeIncrementalWithByok({ config: TEST_BYOK_CONFIG, doc, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(result.pendingBlockIds).toEqual([]);
  });

  it('keeps an eight-item skill block pending when the model or a legacy overlay supplies only one skill', async () => {
    const doc = translationFixture(0);
    doc.skills = [{ id: 'technical', category: '专业技能', items: ['React', 'Vite', 'SQL', 'Docker', 'Zod', 'Python', 'Go', 'Rust'] }];
    const result = await translateResumeIncrementalWithByok({
      config: TEST_BYOK_CONFIG, doc, fetchImpl: createJsonFetchMock({
        basics: { fullName: 'Zhiyuan Lin' }, skills: [{ id: 'technical', category: 'Technical Skills', items: ['React'] }],
      }),
    });
    expect(result.translatedBlockIds).toEqual(['basics']);
    expect(result.pendingBlockIds).toEqual(['skill:technical']);
    expect(result.overlay.skills?.technical).toBeUndefined();
    expect(result.overlay.blockMeta?.['skill:technical']).toBeUndefined();

    const legacyOverlay = {
      ...result.overlay,
      skills: { technical: { category: 'Technical Skills', items: ['React'] } },
      blockMeta: { ...result.overlay.blockMeta, 'skill:technical': { sourceHash: computeTranslationBlockHashes(doc)['skill:technical'] } },
    };
    expect(getEnglishTranslationStatus({ ...doc, enTranslation: legacyOverlay })).toMatchObject({
      isComplete: false, staleBlockIds: ['skill:technical'], coveredBlockCount: 1,
    });
    expect(deriveStandaloneEnglishDocument({ ...doc, enTranslation: legacyOverlay }).skills[0].items).toEqual(doc.skills[0].items);
  });

  it('filters extra and repeated IDs and accepts equivalent metric units with unchanged quantities', async () => {
    const doc = translationFixture(1);
    const [exp] = doc.experience;
    exp.bullets[0].text = '吞吐提升 3 倍，达到 12,000 QPS，P99 延迟降至 42 毫秒，出错率降低 12%。';
    exp.bullets.push({ id: 'bullet-2', text: '交付监控系统。' });
    const good = 'Tripled throughput to 12,000 queries per second, cut P99 latency to 42 ms, and lowered the error rate by 12 percent.';
    const translated = good.replace('Tripled throughput', 'Raised throughput 3x');
    const valid = await translateResumeIncrementalWithByok({
      config: TEST_BYOK_CONFIG, doc, fetchImpl: createJsonFetchMock({
        experience: [{ id: exp.id, company: 'Nebula', role: 'Backend Engineer', bullets: [
          { id: 'unknown', text: 'Invented improvement of 99%.' },
          { id: 'bullet-1', text: translated }, { id: 'bullet-1', text: 'Incorrect duplicate.' },
          { id: 'bullet-2', text: 'Delivered the monitoring system.' },
        ] }],
      }),
    });
    expect(valid.translatedBlockIds).toEqual([`exp:${exp.id}`]);
    expect(valid.overlay.experience?.[exp.id].bullets).toEqual({ 'bullet-1': translated, 'bullet-2': 'Delivered the monitoring system.' });

    for (const text of [translated.replace('42 ms', '42 s'), translated.replace('42 ms', '24 ms'), `${translated} Gained 9%.`]) {
      const result = await translateResumeIncrementalWithByok({
        config: TEST_BYOK_CONFIG, doc, fetchImpl: createJsonFetchMock({
          experience: [{ id: exp.id, company: 'Nebula', role: 'Backend Engineer', bullets: [
            { id: 'bullet-1', text }, { id: 'bullet-2', text: 'Delivered the monitoring system.' },
          ] }],
        }),
      });
      expect(result.pendingBlockIds).toContain(`exp:${exp.id}`);
      expect(result.overlay.blockMeta?.[`exp:${exp.id}`]).toBeUndefined();
    }
  });

  it('checks the exact bullet ID set and compares the source again before publishing an in-flight response', async () => {
    const doc = translationFixture(3);
    doc.experience[2].bullets.push({ id: 'expected-second', text: '维护部署系统。' });
    let current = doc;
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (_, options) => {
      const { blocks } = translationRequest(options);
      current = structuredClone(doc);
      current.experience[0].endDate = '2025.05';
      current = applyManualEnglishOverlayEdit(current, 'basics', () => ({ basics: { fullName: 'Late Manual Edit' } }));
      const response = translateFixtureBlocks(blocks);
      response.experience![2].bullets[1].id = 'unknown-second';
      return jsonReply(response);
    });
    const result = await translateResumeIncrementalWithByok({ config: TEST_BYOK_CONFIG, doc, getCurrentDocument: () => current, fetchImpl });
    expect(result.translatedBlockIds).toEqual(['exp:job-2']);
    expect(result.pendingBlockIds).toEqual(['exp:job-1', 'exp:job-3']);
    expect(result.overlay.experience?.['job-1']).toBeUndefined();
    expect(result.overlay.blockMeta?.['exp:job-3']).toBeUndefined();
    expect(result.overlay.basics?.fullName).toBe('Late Manual Edit');
    expect(result.overlay.blockMeta?.basics?.editedByUser).toBe(true);
  });

  it('sends English-only instructions and read-only timing, limits glossary scope, and hashes timing and the effective glossary', async () => {
    const doc = makeFixtureDoc();
    doc.unmappedNotes = '未经翻译的导入原文备忘，不属于简历正文。';
    doc.projects[0].endDate = '截至目前';
    const before = computeTranslationBlockHashes(doc);
    const withGlossary = { ...doc, enTranslation: { glossary: { 渲染管线: 'Rendering Pipeline' } } };
    expect(computeTranslationBlockHashes(withGlossary)[`exp:${doc.experience[0].id}`]).not.toBe(before[`exp:${doc.experience[0].id}`]);
    const datesChanged = structuredClone(doc);
    datesChanged.experience[0].endDate = '2025.06';
    datesChanged.projects[0].startDate = '2024.04';
    expect(Object.entries(computeTranslationBlockHashes(datesChanged)).filter(([id, hash]) => hash !== before[id]).map(([id]) => id))
      .toEqual([`exp:${doc.experience[0].id}`, `proj:${doc.projects[0].id}`]);
    datesChanged.experience[0].endDate = doc.experience[0].endDate;
    datesChanged.experience[0].employmentType = 'freelance';
    expect(computeTranslationBlockHashes(datesChanged)[`exp:${doc.experience[0].id}`]).not.toBe(before[`exp:${doc.experience[0].id}`]);
    expect(computeTranslationBlockHashes({ ...doc, unmappedNotes: '另一个备忘' })).toEqual(before);

    const fetchImpl = createJsonFetchMock(buildFullOverlayPayload(doc));
    const result = await translateResumeIncrementalWithByok({
      config: TEST_BYOK_CONFIG, doc, fetchImpl, glossary: {
        渲染管线: 'Rendering Pipeline',
        [doc.experience[0].company]: 'Invented Employer',
        [doc.experience[0].role]: 'Invented Executive',
        稳定性: 'Increased Stability by 99%',
      },
    });
    const requests = fetchImpl.mock.calls.map(([, options]) => translationRequest(options));
    const allUserText = requests.map(({ user }) => user).join('\n');
    const allSystemText = requests.map(({ system }) => system).join('\n');
    expect(allSystemText).not.toMatch(/\p{Script=Han}/u);
    expect(allSystemText).toMatch(/simple past.*continuing responsibilities/);
    expect(allSystemText).toContain('"Responsible for", "Handled"');
    expect(allUserText).toContain('"dateRange": "2023.04 - 至今"');
    expect(allUserText).toContain('"dateRange": "2024.06 - 截至目前"');
    expect(allUserText).toContain('"employmentType": "full-time"');
    expect(allUserText).toContain('"employmentType": null');
    expect(allUserText).toContain('Rendering Pipeline');
    expect(allUserText).not.toMatch(/Invented Employer|Invented Executive|99%|未经翻译的导入原文/);
    expect(result.pendingBlockIds).toEqual([]);
    const derived = deriveStandaloneEnglishDocument({ ...doc, enTranslation: result.overlay });
    expect(derived.experience[0].endDate).toBe('Present');
    expect(derived.projects[0].endDate).toBe('Present');
    expect(derived.unmappedNotes).toBe('');
    expect(doc.unmappedNotes).toContain('未经翻译的导入原文');
  });
});
