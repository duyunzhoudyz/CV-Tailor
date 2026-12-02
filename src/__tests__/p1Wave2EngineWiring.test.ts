import { render } from '@testing-library/react';
import JSZip from 'jszip';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BYOK_CONFIG } from '../byok/byokClient';
import { exportToDocxBlob } from '../core/importExport';
import { buildJobDeliveryPackPreview, exportJobDeliveryPackZip } from '../core/jobDeliveryPack';
import { ResumeDocumentSchema, computeResumeContentFingerprint, resolvePreferredPageLimit, sanitizeResumeForVisibility, type ExtensionBlock, type ResumeDocument, type SubmissionTrackId } from '../core/resumeSchema';
import { analyzeJdGapWithMaster } from '../methodology/jdGapAnalyzer';
import { preloadDomainPack } from '../methodology/policy';
import { generateInterviewPrepPackWithByok, runAdvisoryConsultWithByok } from '../methodology/interviewPrepEngine';
import { auditResumeDocument, buildEvidenceCorporaFromResume } from '../methodology/resumeAuditEngine';
import { optimizeFullResumeBatchWithByok, optimizeSingleBulletWithByok } from '../methodology/resumeOptimizer';
import { ResumeSheetRenderer } from '../templates/ResumeSheetRenderer';

const AVATAR = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWlQAAAAASUVORK5CYII=';
const LICENSE = 'MED-9876543';
const SALARY = '87–92k';
const POLITICAL = '民盟盟员';
const MARITAL = '已婚已育';
const PRIVATE_WORK = '内部发布的研究';
const CREDENTIAL = '执业医师资格证';
const PAPER = '呼吸疾病筛查随访论文';
const CLINICAL = '支气管镜检查';
const BULLET = '配合随访队列制定患者复查计划，连续两年保持随访完成率 93%。';
const PASSWORD = 'Portfolio-P@ss-2139';
const HIDDEN = 'Internal rotation record 2475';
const NON_PUBLIC = new RegExp([LICENSE, SALARY, POLITICAL, MARITAL, PRIVATE_WORK, PASSWORD].join('|'));

function block(kind: ExtensionBlock['kind'], fields: ExtensionBlock['entries'][number]['fields'], visibility?: ExtensionBlock['visibility']): ExtensionBlock {
  return { kind, id: kind, title: '', kindVersion: 1, visibility, entries: [{ id: `${kind}-entry`, fields }] };
}

function resume(track?: SubmissionTrackId): ResumeDocument {
  return ResumeDocumentSchema.parse({
    id: 'wave-2a', title: '临床岗位申请', updatedAt: '2025-01-01', targetRole: '临床研究员',
    audienceProfile: track ? { submissionTrack: track, domainFamily: 'healthcare-pharma', states: [] } : undefined,
    basics: { fullName: '苏明', headline: '临床研究员', email: '', phone: '', location: '', hasAvatar: true, summary: '具有临床随访经验。' },
    experience: [{ id: 'exp', company: '生命科学中心', role: '临床研究员', startDate: '2020.01', endDate: '2023.12',
      bullets: [{ id: 'b1', text: BULLET }] }],
    education: [{ id: 'edu', school: '江南医科大学', degree: '硕士', major: '临床医学', startDate: '2017.09', endDate: '2020.06' }],
    customSections: [{ id: 'honors', title: '科研荣誉', items: ['优秀研究生'] }],
    layout: {},
  });
}

function evidenceBlocks(): ExtensionBlock[] {
  return [
    block('publications', { title: PAPER, venue: 'Journal of Follow-up', year: 2025, status: 'published', authorRole: '第一作者' }),
    block('clinical-practice', { name: CLINICAL, procedureCount: 125, role: '第一助手' }),
    block('credentials', { name: CREDENTIAL, status: 'active', issuer: '卫生健康委员会', validUntil: '2099.12', licenseNo: LICENSE }),
    block('portfolio', { title: PRIVATE_WORK }, 'private'),
    block('channel-dossier', { politicalStatus: POLITICAL, expectedSalary: SALARY, maritalStatus: MARITAL }, 'shareable'),
    { ...block('portfolio', { title: 'Public work sample', accessPassword: PASSWORD }, 'shareable'), id: 'public-work' },
  ];
}

async function unpack(blob: Blob) {
  if (typeof blob.arrayBuffer === 'function') return JSZip.loadAsync(await blob.arrayBuffer());
  return JSZip.loadAsync(blob);
}

describe('Wave 2A 审计策略与实证', () => {
  it('投递偏好优先于版式偏好，且投递设置改变内容指纹', () => {
    const doc = resume('cn-ats-resume');
    doc.layout.preferredPageLimit = '1-page';
    expect(resolvePreferredPageLimit(doc)).toBe('1-page');
    const fingerprint = computeResumeContentFingerprint(doc);
    doc.targetProfile.preferredPageLimit = 'unlimited-cv';
    expect(resolvePreferredPageLimit(doc)).toBe('unlimited-cv');
    expect(computeResumeContentFingerprint(doc)).not.toBe(fingerprint);
  });

  it('长 CV 仍报告实际量化率，但不按普通简历阈值扣分', () => {
    const doc = resume('cn-ats-resume');
    doc.experience[0].bullets[0].text = '组织门诊病例讨论并审核例行回访记录。';
    expect(auditResumeDocument(doc).actionableChecklist).toContainEqual(expect.objectContaining({ id: 'quant-low' }));
    for (const longCv of [
      { ...doc, audienceProfile: resume('academic-clinical-cv').audienceProfile },
      { ...doc, targetProfile: { ...doc.targetProfile, preferredPageLimit: 'unlimited-cv' as const } },
    ]) {
      const audit = auditResumeDocument(longCv);
      expect(audit.actionableChecklist).not.toContainEqual(expect.objectContaining({ id: 'quant-low' }));
      expect(audit.dimensions.find(({ key }) => key === 'quantification')).toMatchObject({ quantifiedCount: 0, totalCount: 1, targetPercent: 0, score: 100 });
    }
  });

  it('学术长 CV 与显式不限页都保留篇幅估算并免除溢出扣分', () => {
    const doc = resume();
    doc.experience[0].bullets = Array.from({ length: 45 }, (_, i) => ({ id: `b${i}`, text: BULLET }));
    const baseline = auditResumeDocument(doc);
    expect(baseline.pageFitStatus).toBe('overflow-risk');
    for (const input of [
      { ...doc, audienceProfile: resume('academic-clinical-cv').audienceProfile },
      { ...doc, layout: { ...doc.layout, preferredPageLimit: 'unlimited-cv' as const } },
    ]) {
      const audit = auditResumeDocument(input);
      expect(audit.estimatedPageFillPercent).toBe(baseline.estimatedPageFillPercent);
      expect(audit.pageFitStatus).not.toBe('overflow-risk');
      expect(audit.actionableChecklist.some(({ id }) => id === 'layout-overflow')).toBe(false);
      const layout = audit.dimensions.find(({ key }) => key === 'layout')!;
      expect(layout.summary).toContain('长 CV 多页模式，已解除单页压缩限制');
      expect(layout.score).toBeGreaterThan(baseline.dimensions.find(({ key }) => key === 'layout')!.score);
    }
  });

  it.each(['负责', '配合', '参与'])('体制轨接受「%s」与政治面貌，旧审计照常评分', (verb) => {
    const doc = resume();
    doc.basics.summary += '政治面貌：中共党员';
    doc.experience[0].bullets[0].text = BULLET.replace(/^配合/, verb);
    const baseline = auditResumeDocument(doc);
    const policy = auditResumeDocument({ ...doc, audienceProfile: resume('cn-institutional').audienceProfile });
    expect(baseline.actionableChecklist.some(({ id }) => id === 'old-resume-redundant-personal')).toBe(true);
    expect(policy.actionableChecklist.some(({ id }) => id === 'old-resume-redundant-personal')).toBe(false);
    expect(baseline.bulletDiagnostics[0].startsWithWeakVerb).toBe(true);
    expect(policy.bulletDiagnostics[0].startsWithWeakVerb).toBe(false);
    expect(policy.bulletDiagnostics[0].score).toBeGreaterThan(baseline.bulletDiagnostics[0].score);
  });

  it('论文、临床操作和资格进入语料，发表年份和证照编号不计量化成果', () => {
    const doc = resume('academic-clinical-cv');
    doc.experience = [];
    doc.extensionBlocks = evidenceBlocks();
    doc.basics.summary += ` ${PASSWORD}`;
    const corpus = buildEvidenceCorporaFromResume(doc);
    expect(corpus.experienceCorpus).toContain(PAPER);
    expect(corpus.experienceCorpus).toContain(CLINICAL);
    expect(corpus.skillListCorpus).toContain(CREDENTIAL);
    expect(corpus.fullCorpus).not.toMatch(NON_PUBLIC);
    expect(corpus.experienceCorpus).toContain('Public work sample');
    expect(auditResumeDocument(doc).dimensions.find(({ key }) => key === 'quantification'))
      .toMatchObject({ totalCount: 4, quantifiedCount: 1 });
  });
});

describe('Wave 2A BYOK', () => {
  it.each(['single', 'batch'] as const)('%s 实际请求隔离私密字段并注入已加载的行业包', async (mode) => {
    const pack = await preloadDomainPack('healthcare-pharma');
    const doc = resume('academic-clinical-cv');
    doc.extensionBlocks = evidenceBlocks();
    doc.basics.summary += `政治面貌：${POLITICAL}；期望薪资：${SALARY}。`;
    doc.targetJd = `负责临床随访。证照编号：${LICENSE}`;
    doc.experience[0].bullets[0].text += `（${LICENSE}；${PASSWORD}）`;
    const payload = mode === 'single'
      ? { rewrittenText: BULLET, frameworkApplied: 'STAR', rationale: '保留表述', jdKeywordsAligned: [], missingMetricPlaceholders: [] }
      : { polishedSummary: '具有临床随访经验。', summaryRationale: '保留事实', bulletUpdates: [{ bulletId: 'b1', unchanged: true }] };
    const requests: string[] = [];
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
      requests.push(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(payload) } }] }));
    });
    const options = { doc, config: { ...DEFAULT_BYOK_CONFIG, apiKey: 'test-key' }, fetchImpl, bypassCache: true,
      verifiedFacts: [{ id: 'fact', question: '核对私密资料', answer: `${MARITAL}；${LICENSE}；${PRIVATE_WORK}；${PASSWORD}`, createdAt: doc.updatedAt }] };
    if (mode === 'single') {
      await optimizeSingleBulletWithByok({ ...options, bulletText: doc.experience[0].bullets[0].text,
        contextTitle: `门诊随访；期望薪资：${SALARY}`, techStack: [], targetRole: doc.targetRole, targetJd: doc.targetJd,
        framework: 'STAR', locale: 'zh-CN', missingJdKeywords: [POLITICAL] });
    } else {
      await optimizeFullResumeBatchWithByok(options);
    }
    expect(requests).toHaveLength(1);
    expect(requests[0]).not.toMatch(NON_PUBLIC);
    expect(requests[0]).not.toMatch(/channel-dossier|politicalStatus|expectedSalary|licenseNo|accessPassword/i);
    for (const text of [pack.byok.guideline, pack.byok.positive, pack.byok.negative, ...pack.byok.bannedJargon, '随访完成率 93%']) {
      expect(requests[0]).toContain(text);
    }
  });

  it.each(['advisory', 'interview'] as const)('%s 不外发隐藏区块与来自请求输入的私密内容', async (mode) => {
    const doc = resume('cn-institutional');
    doc.extensionBlocks = evidenceBlocks();
    doc.customSections.push({ id: 'internal-rotation', title: HIDDEN, items: [HIDDEN] });
    doc.layout.sectionSlots = [{ ref: 'custom:internal-rotation', visible: false }];
    doc.targetJd = `Verified clinical follow-up. ${LICENSE}; ${PASSWORD}; ${HIDDEN}.`;
    const external = `Keep verified findings. ${POLITICAL}; ${MARITAL}; ${PASSWORD}; ${LICENSE}; ${HIDDEN}.`;
    const audit = auditResumeDocument(doc);
    audit.actionableChecklist.unshift({ id: 'hidden', severity: 'high', module: 'Summary', message: external, fixHint: external });
    const payload = mode === 'advisory'
      ? { diagnosisSummary: 'Prioritize established clinical evidence.', roleLevelUpgradeStrategy: ['Verify actual scope.'], rewritePriorities: [], directAnswer: 'Review your documented clinical work.' }
      : {
        pitch1Min: 'I have experience with clinical follow-up.', pitch3Min: 'My background includes clinical follow-up and outcomes documentation.',
        pressureQuestions: Array.from({ length: 4 }, (_, i) => ({
          id: `question-${i}`, category: 'behavioral', question: `How did you handle clinical follow-up in case ${i}?`,
          whyAsked: 'Understand actual responsibilities.', starAnswerFramework: { situationTask: 'Describe the setting.', action: 'Explain your actual steps.', result: 'Confirm the outcome.' },
          followUpProbes: ['What did you do?', 'How did you verify it?'], redFlagsToAvoid: ['Avoid unsupported claims.'],
        })), keywordDefenseNotes: [],
      };
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(payload) } }],
    })));
    const params = { config: { ...DEFAULT_BYOK_CONFIG, apiKey: 'test-key' }, doc, audit, fetchImpl, uiLocale: 'en-US' as const };
    if (mode === 'advisory') await runAdvisoryConsultWithByok({ ...params, question: external });
    else await generateInterviewPrepPackWithByok({ ...params, verifiedFacts: [external], modifiedBullets: [{ before: external, after: external }] });
    const request = String(fetchImpl.mock.calls[0]?.[1]?.body);
    expect(request).toContain('Verified clinical follow-up');
    expect(request).toContain('Keep verified findings');
    expect(request).toContain('Banned jargon:');
    expect(request).toContain('允许保留准确反映实际分工的「负责 / 配合 / 参与」');
    expect(request).not.toMatch(NON_PUBLIC);
    expect(request).not.toMatch(/accessPassword|licenseNo|channel-dossier|internal-rotation|禁用黑话：/i);
    expect(request).not.toContain(HIDDEN);
  });
});

describe('Wave 2A A4 画布和 DOCX', () => {
  it.each(['academic-research-pro', 'deedy-modern-pro'])('%s 按槽位顺序交错渲染三类区块', (templateId) => {
    const doc = resume('academic-clinical-cv');
    doc.extensionBlocks = evidenceBlocks();
    doc.layout.templateId = templateId;
    doc.layout.sectionSlots = [
      'core:education', 'block:publications', 'block:channel-dossier', 'block:credentials', 'custom:honors', 'core:experience', 'block:portfolio',
    ].map((ref) => ({ ref, visible: true }));
    doc.layout.sectionSlots.push({ ref: 'block:clinical-practice', visible: false });
    const { container } = render(createElement(ResumeSheetRenderer, { document: doc }));
    const flow = container.querySelector('[data-resume-flow-column="main"]')!;
    expect(Array.from(flow.children).map((child) => child.getAttribute('data-resume-section'))).toEqual([
      'education', 'block-publications', 'block-credentials', 'custom-honors', 'experience', 'summary', 'block-public-work',
    ]);
    expect(flow).toHaveTextContent(PAPER);
    expect(flow).toHaveTextContent('第一作者');
    expect(flow).toHaveTextContent('卫生健康委员会');
    expect(container.innerHTML).not.toMatch(NON_PUBLIC);
    expect(container.innerHTML).not.toMatch(/channel-dossier|licenseNo/);
    expect(flow).not.toHaveTextContent(CLINICAL);
  });

  it('海外轨推断态剥离英文译文里的 EEO 子句和证照号，并禁止头像', async () => {
    const legacy = resume();
    const overseas = { ...legacy, locale: 'en-US' as const, targetRole: 'Workday applicant', extensionBlocks: evidenceBlocks(),
      enTranslation: { basics: { summary: `Clinical research coordinator; Gender: female; License No: ${LICENSE}.` } } };
    const { container, rerender } = render(createElement(ResumeSheetRenderer, { document: legacy, avatarUrl: AVATAR }));
    expect(container.querySelector(`img[src="${AVATAR}"]`)).not.toBeNull();
    rerender(createElement(ResumeSheetRenderer, { document: overseas, avatarUrl: AVATAR }));
    expect(container.querySelector(`img[src="${AVATAR}"]`)).toBeNull();
    expect(container).toHaveTextContent('Clinical research coordinator');
    expect(container.innerHTML).not.toMatch(/Gender: female|MED-9876543/);
    const hidden = await unpack(await exportToDocxBlob(overseas, { avatarDataUrl: AVATAR, showAvatar: true }));
    const xml = await hidden.file('word/document.xml')!.async('string');
    expect(xml).toContain('Clinical research coordinator');
    expect(xml).not.toMatch(/Gender: female|MED-9876543|<w:drawing>/);
    expect(hidden.file('word/media/avatar.png')).toBeNull();
  });

  it('全隐藏槽位保留双栏版式，推断长 CV 清理历史压缩量', () => {
    const doc = resume();
    doc.layout = { ...doc.layout, templateId: 'deedy-modern-pro', compactLevel: 65, autoBalanceOnePage: true,
      sectionSlots: [{ ref: 'core:experience', visible: false }] };
    const { container } = render(createElement(ResumeSheetRenderer, { document: doc }));
    const sheet = container.querySelector('[data-resume-sheet]');
    expect(sheet).toHaveAttribute('data-layout-shell', 'split');
    expect(sheet).toHaveAttribute('data-compact-level', '0');
    expect(container).not.toHaveTextContent(BULLET);
  });

  it.each(['zh-CN', 'en-US'] as const)('%s 按同一顺序追加新扩展块并格式化枚举及元数据', async (locale) => {
    const doc = { ...resume('cn-ats-resume'), locale };
    doc.basics.summary = `Candidate summary ${PASSWORD}`;
    doc.layout.sectionSlots = [{ ref: 'core:education', visible: true }];
    doc.extensionBlocks = [block('portfolio', { title: 'Public work sample', accessPassword: PASSWORD }, 'shareable'),
      block('credentials', { name: 'Regulatory training', category: '执业资格', status: '在培', jurisdiction: 'Auckland', period: '2025',
        note: 'Current cycle', budget: 150, procedureCount: 25, caseCount: 5, licenseNo: LICENSE })];
    for (const purpose of ['a4-pdf', 'public-export', 'byok'] as const) {
      expect(JSON.stringify(sanitizeResumeForVisibility(doc, { purpose }))).not.toMatch(/Portfolio-P@ss-2139|accessPassword/i);
    }
    const { container } = render(createElement(ResumeSheetRenderer, { document: doc }));
    const docx = await unpack(await exportToDocxBlob(doc));
    const xml = await docx.file('word/document.xml')!.async('string');
    const labels = locale === 'en-US' ? ['In residency', 'Practice license', 'Jurisdiction', 'Period', 'Note', 'Budget', 'Procedure count', 'Case count']
      : ['在培', '执业资格', '地区／范围', '期间', '备注', '预算', '操作例数', '病例数'];
    for (const text of [container.textContent ?? '', xml]) {
      expect(text).not.toMatch(NON_PUBLIC);
      expect(text).toContain('Candidate summary');
      expect(text.indexOf('Public work sample')).toBeGreaterThan(text.indexOf('Candidate summary'));
      expect(text.indexOf('Regulatory training')).toBeGreaterThan(text.indexOf('Public work sample'));
      for (const label of labels) expect(text).toContain(label);
      if (locale === 'en-US') expect(text).not.toMatch(/执业资格|在培/);
    }
  });
});

describe('Wave 2A 单岗位投递包', () => {
  it.each(['cn-institutional', 'cn-platform-card'] as const)('%s 仅在渠道草稿开放匹配且已授权的字段', async (track) => {
    const doc = resume(track);
    doc.extensionBlocks = evidenceBlocks();
    const params = { currentDoc: doc, activeTemplateId: doc.layout.templateId, activeTemplateName: 'ATS 标准',
      audit: auditResumeDocument(doc), jdGap: analyzeJdGapWithMaster({ currentDoc: doc }) };
    const draft = '04-channel-draft.md';
    const preview = buildJobDeliveryPackPreview(params);
    expect(preview.includedFiles.map(({ filename }) => filename)).toContain(draft);
    expect(preview.channelDraftMarkdown).toContain(track === 'cn-institutional' ? '报名表草稿' : '猎聘在线简历字段卡');
    expect(preview.channelDraftMarkdown).not.toMatch(NON_PUBLIC);
    const zip = await unpack((await exportJobDeliveryPackZip(preview, doc)).blob);
    expect(await zip.file(draft)!.async('string')).not.toMatch(NON_PUBLIC);
    const receipt = await zip.file('01-change-receipt.md')!.async('string');
    expect(receipt).toContain('当前投递轨道与隐私隔离清单');
    expect(receipt).toContain(track);
    expect(receipt).toContain('结构化私密或隐藏字段：6 项');
    expect(receipt).not.toMatch(NON_PUBLIC);
    const allowed = buildJobDeliveryPackPreview({ ...params, allowOptInIds: ['channel-dossier-entry', 'portfolio-entry'] });
    const allowedZip = await unpack((await exportJobDeliveryPackZip(allowed, doc)).blob);
    const allowedDraft = await allowedZip.file(draft)!.async('string');
    expect(allowedDraft).toContain(track === 'cn-institutional' ? POLITICAL : SALARY);
    expect(allowedDraft).not.toContain(track === 'cn-institutional' ? SALARY : POLITICAL);
    expect(allowedDraft).not.toContain(PRIVATE_WORK);
    const docx = await JSZip.loadAsync(await allowedZip.file(allowed.includedFiles[0].filename)!.async('arraybuffer'));
    const documentXml = await docx.file('word/document.xml')!.async('string');
    expect(documentXml).toContain(CREDENTIAL);
    expect(documentXml).not.toMatch(NON_PUBLIC);
    const redacted = await unpack((await exportJobDeliveryPackZip(allowed, doc, { redacted: true })).blob);
    const redactedDraft = await redacted.file(draft)!.async('string');
    expect(redactedDraft).toContain(track === 'cn-institutional' ? POLITICAL : SALARY);
    expect(redactedDraft).not.toContain(doc.basics.fullName);
    const allowedReceipt = await redacted.file('01-change-receipt.md')!.async('string');
    expect(allowedReceipt).toContain(`已获本次授权，仅写入独立渠道草稿，DOCX 不含：${track === 'cn-institutional' ? '政治面貌、婚育状况' : '期望薪资'}。`);
  });

  it.each(['international-en', 'cn-platform-card', 'cn-institutional'] as const)('%s 的英文 ZIP 草稿保留授权字段并逐项区分回执', async (track) => {
    const doc = { ...resume(track), locale: 'en-US' as const };
    doc.basics.fullName = 'Alex Jones';
    doc.experience[0].company = 'Elm Clinic';
    const linkedIn = 'https://www.linkedin.com/in/alex-research';
    doc.basics.website = linkedIn;
    doc.extensionBlocks = [block('channel-dossier', { linkedinUrl: linkedIn, workAuthorization: 'Authorized to work in the UK',
      expectedSalary: 'GBP 90000', nativePlace: 'Auckland' }), block('portfolio', { title: 'Work sample', accessPassword: PASSWORD }, 'shareable')];
    const preview = buildJobDeliveryPackPreview({ currentDoc: doc, activeTemplateId: doc.layout.templateId, activeTemplateName: 'ATS',
      audit: auditResumeDocument(doc), jdGap: analyzeJdGapWithMaster({ currentDoc: doc }), allowOptInIds: ['channel-dossier-entry'] });
    const zip = await unpack((await exportJobDeliveryPackZip({ ...preview }, doc, { redacted: true })).blob);
    const draft = await zip.file('04-channel-draft.md')!.async('string');
    const receipt = await zip.file('01-change-receipt.md')!.async('string');
    expect(draft).toContain('## Before submitting');
    expect(draft).not.toMatch(/\p{Script=Han}|：|Alex Jones|Elm Clinic|Portfolio-P@ss-2139/u);
    expect(receipt).toContain('  - Access password: 1');
    if (track === 'international-en') {
      expect(draft).toContain(`# English application draft`);
      expect(draft).toContain(`- LinkedIn profile: ${linkedIn}`);
      expect(draft).toContain('- Work authorization: Authorized to work in the UK');
      expect(receipt).toContain('Authorized fields written only to the channel draft and excluded from DOCX: LinkedIn profile, Work authorization.');
      expect(receipt).not.toContain('  - LinkedIn profile: 1');
    } else {
      expect(draft).toContain(track === 'cn-platform-card' ? '- Expected salary: GBP 90000' : '- Place of origin: Auckland');
      expect(receipt).toContain('  - LinkedIn profile: 1');
      expect(receipt).toContain('  - Work authorization: 1');
    }
  });
});
