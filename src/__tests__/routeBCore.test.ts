import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BYOK_CONFIG } from '../byok/byokClient';
import { EDITION_CATALOG, PRO_PRICING_PLANS, type UpgradeContext } from '../core/editionManager';
import {
  buildSafeExportBasename,
  createResumePrivacyRedactor,
  exportToDocxBlob,
  maskDocumentForPrivacy,
} from '../core/importExport';
import { buildJobDeliveryPackPreview, exportJobDeliveryPackZip } from '../core/jobDeliveryPack';
import type { ResumeDocument, RoleLevel } from '../core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import {
  createManagedResumeSafe,
  ensureDefaultMasterIndex,
  loadResumeDocumentById,
  saveManagedResumeIfAbsent,
  saveResumeDocumentById,
} from '../core/storageRepository';
import { auditAiFullProposal, verifyEditedCandidate } from '../methodology/aiRiskGuard';
import { deriveTailoredResumeFromQueueItem, loadBatchJdQueue, parseBulkJdInput, runBatchJdAnalysis, saveBatchJdQueue } from '../methodology/batchJdQueue';
import { getRoleLevelUpgradeExamples } from '../methodology/interviewPrepEngine';
import { analyzeJdGapWithMaster } from '../methodology/jdGapAnalyzer';
import { auditResumeDocument } from '../methodology/resumeAuditEngine';
import { buildLocalBatchPolishProposal, buildLocalDeterministicRewriteSuggestion, findTopInstantCoachingCandidate, optimizeFullResumeBatchWithByok } from '../methodology/resumeOptimizer';

const kafkaEvidence = '参与使用 Kafka 维护订单处理链路，峰值 QPS 达到 1800。';
const company = '云杉平台';
const role = '后端工程师';

function makeDocs() {
  const master = structuredClone(DEFAULT_RESUME_DOCUMENT);
  master.id = 'master-route-b';
  master.title = '通用母版';
  master.basics = { ...master.basics, summary: '', headline: '' };
  master.targetRole = role;
  master.targetProfile = { ...master.targetProfile, roleCategory: 'backend', roleSubcategory: '' };
  master.targetJd = `公司：${company}\n岗位：${role}\nKafka Redis Kubernetes Prometheus Rust Grafana`;
  master.experience = [{
    ...master.experience[0], id: 'work-platform', company: '以往雇主', role: '软件工程师',
    department: 'Grafana', techStack: ['Grafana'], bullets: [{ id: 'b-kafka', text: kafkaEvidence }],
  }];
  master.projects = [{
    ...master.projects[0], id: 'project-deploy', name: '容器部署',
    summary: '用 K8s 验证容器部署流程。', techStack: [], bullets: [],
  }];
  master.skills = [{ id: 's-backend', category: '工具', items: ['Redis'] }];
  master.basics.summary = '了解 Prometheus 的基本用途。';
  master.education = [];
  master.certifications = [];
  master.customSections = [];
  master.enTranslation = undefined;
  master.verifiedFacts = [];
  const baseline = structuredClone(master);
  baseline.id = 'baseline-route-b';
  baseline.experience[0].bullets = [{ id: 'b-kafka', text: '参与维护订单处理链路。' }];
  baseline.skills = [];
  baseline.basics.summary = '';
  const current = structuredClone(master);
  current.id = 'tailored-route-b';
  current.title = `${company} · ${role}`;
  return { master, baseline, current };
}

function previewFor(currentDoc: ResumeDocument, options?: { baselineDoc?: ResumeDocument; masterDoc?: ResumeDocument; redacted?: boolean }) {
  return buildJobDeliveryPackPreview({
    currentDoc, ...options, activeTemplateId: 'ats-standard', activeTemplateName: 'ATS 经典',
    audit: auditResumeDocument(currentDoc), jdGap: analyzeJdGapWithMaster({ currentDoc, masterDoc: options?.masterDoc }),
  });
}

async function bytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe('路线 B：保守改写与复验', () => {
  it.each([
    ['zh-CN', '负责前端页面开发和维护工作。', '负责前端页面开发与维护。'],
    ['zh-CN', '参与了数据接口排查。', '参与数据接口排查。'],
    ['zh-CN', '协助开展订单链路排查。', '协助订单链路排查。'],
    ['zh-CN', '曾经接触过在线特征服务。', '接触过在线特征服务。'],
    ['en-US', 'Assisted in the development of an internal tool.', 'Assisted in developing an internal tool.'],
    ['en-US', 'Participated in the development of an internal tool.', 'Participated in developing an internal tool.'],
    ['en-US', 'Helped with the development of an internal tool.', 'Helped with developing an internal tool.'],
    ['en-US', 'Responsible for migrating a service.', 'Responsible for migrating a service.'],
  ] as const)('does not inflate ownership in %s: %s', (locale, original, next) => {
    for (const framework of ['XYZ', 'STAR', 'CAR'] as const) {
      const proposal = buildLocalDeterministicRewriteSuggestion({ bulletText: original, locale, framework });
      expect(proposal.rewrittenText).toBe(next);
      expect(proposal.missingMetricHint).toBeTruthy();
      expect(proposal.coachingPrompt).toBeTruthy();
      expect(verifyEditedCandidate(original, proposal.rewrittenText).passed).toBe(true);
    }
  });

  it('preserves metrics that start a bullet instead of stripping them as list numbering', () => {
    const bulletText = '0.8s: response time after tuning.';
    const proposal = buildLocalDeterministicRewriteSuggestion({ bulletText, locale: 'en-US' });
    expect(proposal.rewrittenText).toBe(bulletText);
    expect(proposal.missingMetricHint).toBeUndefined();
  });

  it('finds the first substantive change, skips unchanged stronger prose, and preserves the document', () => {
    const { current } = makeDocs();
    current.experience[0].bullets = [{ id: 'high-quality', text: '构建订单查询缓存，接口 P99 延迟从 420ms 降至 38ms。' }];
    expect(findTopInstantCoachingCandidate(current)).toBeNull();
    current.projects[0].bullets = [{ id: 'coach-project', text: '协助开展容器部署，达成 [待补充指标: 源站耗时]。' }];
    const snapshot = structuredClone(current);
    const found = findTopInstantCoachingCandidate(current, auditResumeDocument(current));
    expect(found).toEqual(expect.objectContaining({
      hasImprovement: true, sectionType: 'project', entryId: 'project-deploy', bulletIndex: 0,
      improvedText: '协助容器部署。', riskClean: true,
    }));
    expect(found?.estimatedScoreGain).toBeGreaterThanOrEqual(0);
    expect(found?.estimatedScoreGain).toBeLessThanOrEqual(5);
    expect(found).toEqual(findTopInstantCoachingCandidate(current));
    const batch = buildLocalBatchPolishProposal(current, 1);
    expect(batch.detailedUpdates).toEqual([expect.objectContaining({
      bulletId: 'coach-project', rewrittenText: found?.improvedText, missingMetricHint: '源站耗时', defaultChecked: true,
    })]);
    expect(current).toEqual(snapshot);
  });

  it('rejects bare or unverified numbers and escalated ownership until corrected independently', () => {
    const original = 'Assisted in a rollout for 12 users.';
    const unsafe = verifyEditedCandidate(original, 'Spearheaded the rollout, serving 12 customers and hitting throughput 4200.');
    expect(unsafe.defaultChecked).toBe(false);
    expect(unsafe.unverifiedNumbers).toEqual(expect.arrayContaining(['12 customers', '4200']));
    expect(unsafe.warnings.some((warning) => warning.code === 'OWNERSHIP_ESCALATION')).toBe(true);
    const edited = 'Assisted in a rollout for 12 users; throughput reached 4200.';
    expect(verifyEditedCandidate(original, edited).defaultChecked).toBe(false);
    expect(verifyEditedCandidate(original, edited, ['Throughput reached 4200']).defaultChecked).toBe(true);
    expect(verifyEditedCandidate('参与接口维护', '参与接口维护并独立交付迁移').defaultChecked).toBe(false);
    expect(verifyEditedCandidate('主导接口维护', '牵头接口维护').defaultChecked).toBe(true);
    expect(verifyEditedCandidate('参与接口维护', '参与接口维护［待补充指标：X%］').warnings[0]?.code).toBe('UNFILLED_PLACEHOLDER');
    expect(verifyEditedCandidate('转化率提升 8%', '转化率提升 8 个百分点').defaultChecked).toBe(false);
  });

  it('uses the same provenance guard for model summaries and bullets, including the raw proposal', async () => {
    const { current } = makeDocs();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      model: 'offline-fixture', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        polishedSummary: '主导订单业务和基础设施治理，推动交易规模增长 1800。', summaryRationale: '诊断',
        bulletUpdates: [{ bulletId: 'b-kafka', rewrittenText: '主导订单链路性能优化，实现增长 35%，达成 [待补充指标: 峰值 QPS]。', frameworkApplied: 'XYZ', rationale: '诊断' }],
      }) } }],
    })));
    const result = await optimizeFullResumeBatchWithByok({
      doc: current, config: { ...DEFAULT_BYOK_CONFIG, apiKey: 'test-user-key' }, fetchImpl, bypassCache: true,
    });
    expect(result.summaryDefaultChecked).toBe(false);
    expect(result.summaryUnverifiedNumbers).toContain('1800');
    expect(result.summaryRiskWarnings?.some((warning) => warning.includes('职责'))).toBe(true);
    expect(result.detailedUpdates[0]).toMatchObject({ defaultChecked: false, unverifiedNumbers: ['35%'], missingMetricHint: '峰值 QPS' });
    expect(result.bulletUpdates[0].rewrittenText).toBe('主导订单链路性能优化，实现增长 35%。');
    const after = structuredClone(current);
    after.basics.summary = result.polishedSummary;
    after.projects[0].summary = '独立交付容器平台，覆盖 25 个客户。';
    const fullAudit = auditAiFullProposal({ beforeDoc: current, afterDoc: after });
    expect(fullAudit.warnings.map((warning) => warning.targetPath)).toEqual(expect.arrayContaining(['basics.summary', 'projects.project-deploy.summary']));
  });
});

describe('路线 B：正文实证与批量派生', () => {
  it('links exact bullet positions and project summaries without promoting skill, summary, or stack mentions', () => {
    const { master, baseline } = makeDocs();
    const report = analyzeJdGapWithMaster({ currentDoc: baseline, masterDoc: master });
    expect(report.provenKeywords).toContain('Kubernetes');
    expect(report.details.find((detail) => detail.keyword === 'Kubernetes')?.provenSources).toEqual([
      { sourceType: 'project', sourceId: 'project-deploy', entryTitle: '容器部署', snippet: '用 K8s 验证容器部署流程。' },
    ]);
    expect(report.details.find((detail) => detail.keyword === 'Kafka')).toMatchObject({
      status: 'injectable', masterHasExperienceEvidence: true, masterSources: [{
        sourceType: 'experience', sourceId: 'work-platform', bulletIndex: 0, snippet: kafkaEvidence,
      }],
    });
    expect(report.injectableDetails).toEqual(expect.arrayContaining([
      expect.objectContaining({ keyword: 'Redis', hasExperienceEvidence: false, sources: [expect.objectContaining({ sourceType: 'skill' })] }),
      expect.objectContaining({ keyword: 'Prometheus', hasExperienceEvidence: false, sources: [expect.objectContaining({ sourceType: 'summary' })] }),
    ]));
    expect(report.details.find((detail) => detail.keyword === 'Grafana')).toMatchObject({ status: 'buried', masterHasExperienceEvidence: false });
    expect(report.trueMissingKeywords).toContain('Rust');
  });

  it('separates pro try-on from the persisted layout, counts only cited master prose, and keeps legacy queue fields', async () => {
    const { master, baseline } = makeDocs();
    master.layout.templateId = 'sidebar-ink-pro';
    const before = structuredClone(master);
    const [pending] = parseBulkJdInput(`# 岗位：高级前端架构师\n公司：${company}\nKafka Redis`);
    const [item] = await runBatchJdAnalysis(master, [pending], { currentResume: baseline });
    expect(item.result?.masterRecoverableKeywords).toEqual(['Kafka', 'Redis']);
    expect(item.result?.masterExperienceRecoverableKeywords).toEqual(['Kafka']);
    expect(saveBatchJdQueue([item])).toBe(true);
    expect(loadBatchJdQueue()[0].result).toEqual(item.result);
    const derived = deriveTailoredResumeFromQueueItem(master, item);
    expect(derived).toEqual(deriveTailoredResumeFromQueueItem(master, item));
    expect(derived).toMatchObject({
      appliedTemplateId: 'ats-standard', recommendedPreviewTemplateId: 'deedy-modern-pro', recoveredEvidenceCount: 1,
      doc: { title: `${company} · 高级前端架构师`, targetRole: '高级前端架构师', targetJd: 'Kafka Redis', targetProfile: { roleCategory: 'frontend' } },
    });
    expect(derived.doc.id).not.toBe(master.id);
    expect(derived.recoveredNotes).toEqual([expect.stringContaining('Kafka')]);
    expect(deriveTailoredResumeFromQueueItem(master, item, { allowProTemplate: true, injectMasterEvidence: false })).toMatchObject({
      appliedTemplateId: 'deedy-modern-pro', recoveredEvidenceCount: 0, recoveredNotes: [],
    });
    expect(deriveTailoredResumeFromQueueItem(master, item, { allowProTemplate: true, applyRecommendedTemplate: false }).appliedTemplateId).toBe('sidebar-ink-pro');
    expect(deriveTailoredResumeFromQueueItem(master, parseBulkJdInput('# 岗位：校招管培生\nKafka')[0]).doc.targetProfile).toMatchObject({ careerStage: 'campus-grad', roleLevel: 'junior' });
    derived.doc.experience[0].bullets[0].text = '用户编辑';
    expect(master).toEqual(before);
  });
});

describe('路线 B：无 Key 投递包与权益', () => {
  it('retains open exports and fixed prices while exposing a Pro-only local pack capability', () => {
    expect(PRO_PRICING_PLANS.monthly.price).toBe(8.8);
    expect(PRO_PRICING_PLANS.lifetime.price).toBe(28.8);
    expect(PRO_PRICING_PLANS.lifetime.badge).not.toContain('回本');
    expect(EDITION_CATALOG.community.allowJobDeliveryPack).toBe(false);
    expect(EDITION_CATALOG.community.billingNote).toContain('矢量 PDF / DOCX 永久免费无水印');
    expect(EDITION_CATALOG.pro.allowJobDeliveryPack).toBe(true);
    expect(EDITION_CATALOG.pro.maxManagedDocuments).toBe(Infinity);
    expect(EDITION_CATALOG.pro.tagline).toContain('无 Key');
    expect(EDITION_CATALOG.pro.billingNote).toContain('BYOK');
    const context: UpgradeContext = { trigger: 'delivery-pack', resumeAction: 'export-delivery-pack', resumeDocId: 'one-doc' };
    expect(context.resumeAction).toBe('export-delivery-pack');
  });

  it('freezes the preview, logs genuine changes and recovery, and only quotes current proven evidence in the letter', () => {
    const { master, baseline, current } = makeDocs();
    master.experience[0].bullets.push({ id: 'master-only', text: '通过 Rust 工具试验提高了 83% 的吞吐。' });
    current.projects[0].bullets.push({ id: 'pending-slot', text: '使用 Grafana 验证可观测性，[待填：真实结果]。' });
    const pack = previewFor(current, { baselineDoc: baseline, masterDoc: master });
    expect(pack.targetLabel).toBe(`${company} · ${role}`);
    expect(pack.changeSummary).toMatchObject({ hasComparison: true, changedBulletCount: 2, recoveredEvidenceCount: 1 });
    expect(pack.changeReceiptMarkdown).toContain('已召回的母版正文关键词：1（Kafka）');
    expect(pack.coverLetterMarkdown).toContain(kafkaEvidence);
    expect(pack.coverLetterMarkdown).toContain('[待填：目标公司与岗位动机]');
    expect(pack.coverLetterMarkdown).not.toMatch(/83%|Grafana|Redis|Prometheus/);
    expect(pack.interviewPrepMarkdown).toContain('变更点追问');
    expect(pack.interviewPrepMarkdown).toContain('STAR 复盘');
    expect(pack.readinessWarnings.some((warning) => warning.includes('简历中仍有待填写占位'))).toBe(true);
    expect(pack.includedFiles.map((file) => file.format)).toEqual(['docx', 'md', 'md', 'md']);
    expect(pack.pdfExportNote).toContain('不含 PDF');
    expect([pack, pack.changeSummary, pack.includedFiles, ...pack.includedFiles, pack.readinessWarnings].every(Object.isFrozen)).toBe(true);
  });

  it('does not confuse no comparison/no JD with no changes or invent company metadata from keywords', () => {
    const { current } = makeDocs();
    current.title = '旧简历';
    current.targetRole = '';
    current.targetJd = '';
    const generic = previewFor(current);
    expect(generic.targetLabel).toBe('通用定向投递');
    expect(generic.changeSummary.hasComparison).toBe(false);
    expect(generic.changeReceiptMarkdown).toContain('未提供基线或母版');
    expect(generic.readinessWarnings.join(' ')).toContain('未填写目标 JD');
    expect(generic.coverLetterMarkdown).not.toContain(kafkaEvidence);
    current.targetJd = 'Requirements: Kafka - TypeScript';
    const identical = previewFor(current, { masterDoc: structuredClone(current) });
    expect(identical.targetLabel).toBe('通用定向投递');
    expect(identical.changeSummary).toMatchObject({ hasComparison: true, totalChanges: 0 });
    expect(identical.changeReceiptMarkdown).toContain('无差异');
  });

  it('sanitizes export basenames and supplies a fixed alias in redacted mode', () => {
    const { current } = makeDocs();
    current.basics.fullName = '../李:四/简历';
    expect(buildSafeExportBasename(current)).not.toMatch(/[/:\\]/);
    expect(buildSafeExportBasename(current, true)).toBe('CV-Tailor-Anonymous-Resume');
    current.basics.fullName = 'ＣＯＮ.txt';
    expect(buildSafeExportBasename(current)).toBe('CV-Tailor-Resume');
  });

  it('exports byte-identical ZIPs, with native DOCX and three UTF-8 Markdown files and no PII in redacted mode', async () => {
    const { baseline, current } = makeDocs();
    current.basics.fullName = '林知远';
    current.basics.email = 'candidate.name@example.test';
    current.basics.phone = '+1 (415) 555-0198';
    current.enTranslation = { basics: { fullName: 'Zhiyuan Lin' } };
    current.projects[0].name = '林知远 / Zhiyuan Lin';
    current.projects[0].summary = '用 Kubernetes 验证部署，联系人 415-555-0198 或 candidate.name@example.test。';
    baseline.basics.fullName = '候选人旧名';
    baseline.experience[0].bullets[0].text = '候选人旧名参与 Kafka 运维。';
    const oldPreview = previewFor(current, { baselineDoc: baseline });
    const pack = previewFor(current, { redacted: true, baselineDoc: baseline });
    const options = { redacted: true, templateId: 'sidebar-ink-pro' };
    const [first, second] = await Promise.all([
      exportJobDeliveryPackZip(oldPreview, current, options),
      exportJobDeliveryPackZip(oldPreview, current, options),
    ]);
    expect(first.filename).toBe('CV-Tailor-Anonymous-Resume-Delivery-Pack.zip');
    const [a, b] = await Promise.all([bytes(first.blob), bytes(second.blob)]);
    expect(Buffer.compare(Buffer.from(a), Buffer.from(b))).toBe(0);
    const files = await JSZip.loadAsync(a);
    expect(Object.keys(files.files)).toEqual(pack.includedFiles.map((file) => file.filename));
    const markdown = await Promise.all(pack.includedFiles.filter((file) => file.format === 'md').map((file) => files.file(file.filename)!.async('string')));
    expect(markdown.map((text) => text.split('\n')[0])).toEqual(['# 岗位定向变更回执', '# 求职信草稿', '# 面试追问提纲']);
    const docx = await JSZip.loadAsync(await files.file(pack.includedFiles[0].filename)!.async('arraybuffer'));
    const xml = await docx.file('word/document.xml')!.async('string');
    expect(xml).toContain('<w:tbl>');
    const output = [first.filename, ...markdown, xml].join('\n');
    expect(output).not.toMatch(/林知远|Zhiyuan Lin|候选人旧名|candidate\.name@example\.test|415-555-0198|\+1 \(415\) 555-0198/i);
    expect(xml).toContain('Kubernetes');
  });
});

describe('盲审 R1 修复回归（Fix-Core）：全正文脱敏、防覆写、风控语义与短词边界', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('1. 强力全正文脱敏：Unicode NFKC 邮箱、国际/本地电话变体、雇主名、居住地/工作地/学校所在地在 DOCX XML 与 ZIP 三份 Markdown 全零残留', async () => {
    const { baseline, current } = makeDocs();
    current.basics.fullName = '陆行舟';
    current.basics.email = 'audit@example.test';
    current.basics.phone = '+33 6 12 34 56 78';
    current.basics.location = '上海 · 徐汇区';
    current.basics.website = 'https://luxingzhou.dev';
    current.basics.github = 'github.com/luxingzhou';
    current.basics.summary =
      '常驻上海 · 徐汇区，在星海精密科技有限公司负责链路优化，联系 ａｕｄｉｔ＠ｅｘａｍｐｌｅ．ｔｅｓｔ 或 06-12-34-56-78（全角 ０６－１２－３４－５６－７８）。';
    current.experience = [
      {
        ...current.experience[0],
        id: 'work-starsea',
        company: '星海精密科技有限公司',
        role: '后端工程师',
        location: '杭州 · 滨江区',
        bullets: [
          {
            id: 'b-kafka',
            text: '在星海精密科技有限公司（杭州 · 滨江区）参与使用 Kafka 维护订单处理链路，联系 06-12-34-56-78 或 ａｕｄｉｔ＠ｅｘａｍｐｌｅ．ｔｅｓｔ。',
          },
        ],
      },
    ];
    current.projects = [
      {
        ...current.projects[0],
        id: 'proj-sec',
        name: '星海容器平台',
        summary: '用 Kubernetes 部署在南京 · 鼓楼区机房，接口人陆行舟（06-12-34-56-78）。',
        bullets: [
          {
            id: 'pb-1',
            text: '通过星海精密集群完成部署，联系 ａｕｄｉｔ＠ｅｘａｍｐｌｅ．ｔｅｓｔ。',
          },
        ],
      },
    ];
    current.education = [
      {
        id: 'edu-1',
        school: '示例理工大学',
        degree: '本科',
        major: '计算机',
        location: '南京 · 鼓楼区',
        startDate: '2016.09',
        endDate: '2020.06',
        gpa: '',
        honors: '',
      },
    ];
    current.customSections = [
      {
        id: 'cs-1',
        title: '附加说明',
        items: ['常驻徐汇区，联系 06-12-34-56-78 或 luxingzhou.dev'],
      },
    ];
    current.enTranslation = {
      basics: {
        fullName: 'Xingzhou Lu',
        location: 'Shanghai, China',
        summary: 'Based in Shanghai, worked at StarSea Precision Technologies, reach 06-12-34-56-78.',
      },
      experience: {
        'work-starsea': {
          company: 'StarSea Precision Technologies',
          location: 'Hangzhou',
          bullets: {
            'b-kafka': 'Maintained Kafka pipelines at StarSea Precision Technologies (audit@example.test).',
          },
        },
      },
      education: {
        'edu-1': {
          location: 'Nanjing',
        },
      },
    };

    baseline.basics.phone = '+86 138 0013 8000';
    baseline.basics.location = '深圳 · 南山区';
    baseline.experience = [
      {
        ...current.experience[0],
        company: '旧日保密科技集团',
        location: '深圳 · 南山区',
        bullets: [{ id: 'b-kafka', text: '在旧日保密科技集团维护链路，电话 138-0013-8000。' }],
      },
    ];

    // 1a. maskDocumentForPrivacy 直接投影验证（供 PDF / DOCX 复用）
    const maskedDoc = maskDocumentForPrivacy(current);
    expect(maskedDoc.basics.location).toBe('');
    expect(maskedDoc.experience[0].location).toBe('');
    expect(maskedDoc.education[0].location).toBe('');
    expect(maskedDoc.enTranslation?.basics?.location).toBe('');
    expect(maskedDoc.enTranslation?.experience?.['work-starsea']?.location).toBe('');
    expect(maskedDoc.enTranslation?.education?.['edu-1']?.location).toBe('');
    expect(maskedDoc.basics.summary).not.toMatch(/徐汇区|上海|星海精密|audit@example\.test|ａｕｄｉｔ|06-12-34-56-78|０６/i);
    expect(maskedDoc.customSections[0].items[0]).not.toMatch(/徐汇区|06-12-34-56-78|luxingzhou\.dev/i);
    expect(maskedDoc.enTranslation?.basics?.summary).not.toMatch(/Shanghai|StarSea|06-12-34-56-78/i);
    // 正常中文标点不被 NFKC 破坏
    expect(maskedDoc.basics.summary).toContain('，');

    // 1b. +86 国际号与本地号等价变体
    const cnRedactor = createResumePrivacyRedactor(baseline);
    expect(cnRedactor('联系 +86 138 0013 8000 或 138-0013-8000，地点深圳 · 南山区')).not.toMatch(
      /\+86|138\s*0013\s*8000|138-0013-8000|深圳|南山区/
    );

    // 1c. 脱敏 DOCX XML 实测解包
    const maskedDocxBlob = await exportToDocxBlob(current, { privacyMask: true });
    const maskedDocxZip = await JSZip.loadAsync(await bytes(maskedDocxBlob));
    const maskedDocxXml = await maskedDocxZip.file('word/document.xml')!.async('string');

    // 1d. 脱敏 ZIP（即便是从 redacted=false 预览切过来，也与 DOCX 走同一强力脱敏）
    const unredactedPreview = previewFor(current, { baselineDoc: baseline, redacted: false });
    const redactedPreview = previewFor(current, { baselineDoc: baseline, redacted: true });
    const zipResult = await exportJobDeliveryPackZip(unredactedPreview, current, { redacted: true });
    const zip = await JSZip.loadAsync(await bytes(zipResult.blob));
    const zipDocx = await JSZip.loadAsync(await zip.file('CV-Tailor-Anonymous-Resume.docx')!.async('arraybuffer'));
    const zipDocxXml = await zipDocx.file('word/document.xml')!.async('string');
    const zipMarkdowns = await Promise.all([
      zip.file('01-change-receipt.md')!.async('string'),
      zip.file('02-cover-letter.md')!.async('string'),
      zip.file('03-interview-prep.md')!.async('string'),
    ]);

    const leakedTokenRegex =
      /陆行舟|Xingzhou Lu|audit@example\.test|ａｕｄｉｔ＠ｅｘａｍｐｌｅ．ｔｅｓｔ|\+33\s*6\s*12\s*34\s*56\s*78|06-12-34-56-78|０６－１２－３４－５６－７８|138-0013-8000|\+86\s*138|星海精密科技有限公司|星海精密|StarSea Precision|旧日保密科技集团|上海\s*·\s*徐汇区|徐汇区|杭州\s*·\s*滨江区|滨江区|南京\s*·\s*鼓楼区|鼓楼区|深圳\s*·\s*南山区|南山区|luxingzhou\.dev/i;

    expect(maskedDocxXml).not.toMatch(leakedTokenRegex);
    expect(zipDocxXml).not.toMatch(leakedTokenRegex);
    for (const md of [
      redactedPreview.changeReceiptMarkdown,
      redactedPreview.coverLetterMarkdown,
      redactedPreview.interviewPrepMarkdown,
      ...zipMarkdowns,
    ]) {
      expect(md).not.toMatch(leakedTokenRegex);
    }
    expect(zipDocxXml).toContain('某知名互联网企业 A');
    expect(zipDocxXml).toContain('Kafka');
  });

  it('2. 队列派生防静默覆写：队列关联写失败 → 用户编辑已派生稿 → 重派生绝不覆写用户改动，且 ID 撞车不同来源时分配新唯一 ID', async () => {
    const { master } = makeDocs();
    ensureDefaultMasterIndex(master);
    const beforeMaster = structuredClone(master);

    const [pending] = parseBulkJdInput(`# 岗位：高级后端工程师\n公司：${company}\nKafka Redis Kubernetes`);
    const [analyzed] = await runBatchJdAnalysis(master, [pending]);

    // 首次派生并安全落盘
    const firstDerivation = deriveTailoredResumeFromQueueItem(master, analyzed);
    expect(firstDerivation.sourceMeta).toMatchObject({
      parentId: master.id,
      sourceQueueItemId: analyzed.id,
      company,
      roleTitle: '高级后端工程师',
    });
    expect(master).toEqual(beforeMaster);

    const firstCreate = saveManagedResumeIfAbsent(firstDerivation.doc, {
      metaPatch: {
        role: 'tailored',
        parentId: firstDerivation.sourceMeta.parentId,
        sourceQueueItemId: firstDerivation.sourceMeta.sourceQueueItemId,
        targetJobTitle: firstDerivation.doc.targetRole,
      },
      sourceContext: {
        parentId: firstDerivation.sourceMeta.parentId,
        sourceQueueItemId: firstDerivation.sourceMeta.sourceQueueItemId,
        targetJd: firstDerivation.doc.targetJd,
        targetRole: firstDerivation.doc.targetRole,
      },
    });
    expect(firstCreate.ok).toBe(true);
    expect(firstCreate.created).toBe(true);
    if (!firstCreate.ok) throw new Error('expected firstCreate ok');

    // 模拟队列关联写失败：旧队列仍未记录 tailoredDocId
    expect(saveBatchJdQueue([analyzed])).toBe(true);
    const staleQueue = loadBatchJdQueue();
    expect(staleQueue[0].tailoredDocId).toBeUndefined();

    // 用户到文档库编辑已派生稿正文与标题
    const editedTailored = structuredClone(firstDerivation.doc);
    editedTailored.title = '用户精修版 · 后端定向稿';
    editedTailored.basics.summary = '用户手工补充的核心架构亮点，绝不能被静默覆写。';
    editedTailored.experience[0].bullets[0].text = '用户手工润色的 Kafka 实战业绩，峰值 QPS 达到 1800。';
    expect(saveResumeDocumentById(editedTailored.id, editedTailored)).toEqual({ ok: true });

    // 从未保存关联的旧队列项再次派生（算出完全相同的稳定 ID）
    const retryDerivation = deriveTailoredResumeFromQueueItem(master, staleQueue[0]);
    expect(retryDerivation.doc.id).toBe(firstCreate.id);

    const retryCreate = saveManagedResumeIfAbsent(retryDerivation.doc, {
      metaPatch: {
        role: 'tailored',
        parentId: retryDerivation.sourceMeta.parentId,
        sourceQueueItemId: retryDerivation.sourceMeta.sourceQueueItemId,
        targetJobTitle: retryDerivation.doc.targetRole,
      },
      sourceContext: {
        parentId: retryDerivation.sourceMeta.parentId,
        sourceQueueItemId: retryDerivation.sourceMeta.sourceQueueItemId,
        targetJd: retryDerivation.doc.targetJd,
        targetRole: retryDerivation.doc.targetRole,
      },
    });
    expect(retryCreate.ok).toBe(true);
    expect(retryCreate.created).toBe(false);
    if (retryCreate.ok && !retryCreate.created) {
      expect(retryCreate.id).toBe(firstCreate.id);
      expect(retryCreate.existingDoc.title).toBe('用户精修版 · 后端定向稿');
      expect(retryCreate.existingDoc.experience[0].bullets[0].text).toBe(
        '用户手工润色的 Kafka 实战业绩，峰值 QPS 达到 1800。'
      );
    }

    // 确认本地持久化正文丝毫未被覆写
    const persisted = loadResumeDocumentById(firstCreate.id);
    expect(persisted?.basics.summary).toBe('用户手工补充的核心架构亮点，绝不能被静默覆写。');
    expect(persisted?.experience[0].bullets[0].text).toBe('用户手工润色的 Kafka 实战业绩，峰值 QPS 达到 1800。');

    // ID 撞车但来源明显不同（不同母版/不同队列项）时生成新的唯一 ID，绝不覆写原文档
    const collidingDoc = structuredClone(firstDerivation.doc);
    collidingDoc.title = '另一来源撞车文档';
    collidingDoc.targetJd = '完全不同的 Rust 底层存储 JD';
    const collisionResult = createManagedResumeSafe(collidingDoc, {
      metaPatch: { role: 'tailored', parentId: 'another-master-id', sourceQueueItemId: 'jd-other-999' },
      sourceContext: {
        parentId: 'another-master-id',
        sourceQueueItemId: 'jd-other-999',
        targetJd: collidingDoc.targetJd,
        targetRole: 'Rust 存储工程师',
      },
    });
    expect(collisionResult.ok).toBe(true);
    expect(collisionResult.created).toBe(true);
    if (collisionResult.ok && collisionResult.created) {
      expect(collisionResult.reassignedId).toBe(true);
      expect(collisionResult.id).not.toBe(firstCreate.id);
      expect(loadResumeDocumentById(collisionResult.id)?.title).toBe('另一来源撞车文档');
    }
    expect(loadResumeDocumentById(firstCreate.id)?.title).toBe('用户精修版 · 后端定向稿');
  });

  it('3. 硬化风控卫士与保守改写：拦截职责对象互换、口径/比较符变化、owner/drove 与常见占位，不误报领导力/了不起/了解，且正例零编造自洽', () => {
    // 3a. 分句职责对象互换拦截（中/英）
    const zhSwap = verifyEditedCandidate('主导登录接入，参与支付改造', '参与登录接入，主导支付改造');
    expect(zhSwap.passed).toBe(false);
    expect(zhSwap.defaultChecked).toBe(false);
    expect(zhSwap.warnings.some((w) => w.code === 'OWNERSHIP_ESCALATION')).toBe(true);

    const enSwap = verifyEditedCandidate(
      'Led login integration and assisted with payment migration.',
      'Assisted with login integration and led payment migration.'
    );
    expect(enSwap.passed).toBe(false);
    expect(enSwap.warnings.some((w) => w.code === 'OWNERSHIP_ESCALATION')).toBe(true);

    // 同对象同级替换仍允许放行
    expect(verifyEditedCandidate('主导登录接入，参与支付改造', '牵头登录接入，协助支付改造').passed).toBe(true);

    // 3b. 统计口径与比较符变更拦截
    expect(verifyEditedCandidate('P99 延迟 40ms', '平均延迟 40ms').passed).toBe(false);
    expect(verifyEditedCandidate('平均延迟 40ms', 'P99 延迟 40ms').passed).toBe(false);
    expect(verifyEditedCandidate('P95 延迟 40ms', 'P99 延迟 40ms').passed).toBe(false);
    expect(verifyEditedCandidate('转化率提升 12%', '转化率提升 >12%').passed).toBe(false);
    expect(verifyEditedCandidate('转化率提升 12%', '转化率提升 ≥12%').passed).toBe(false);
    expect(verifyEditedCandidate('转化率提升 12%', '转化率提升 12%+').passed).toBe(false);
    expect(verifyEditedCandidate('转化率提升 12%', '转化率提升约 12%').passed).toBe(false);
    expect(verifyEditedCandidate('转化率约 12%', '转化率提升 12%').passed).toBe(false);
    expect(verifyEditedCandidate('P99 延迟 40ms', '核心接口 P99 延迟稳定在 40ms').passed).toBe(true);

    // 3c. 英文 owner / drove 与中文「领导力」边界
    const ownerRes = verifyEditedCandidate('参与接口维护', '参与接口维护 as the technical owner');
    expect(ownerRes.passed).toBe(false);
    expect(ownerRes.warnings.some((w) => w.code === 'OWNERSHIP_ESCALATION')).toBe(true);

    const droveRes = verifyEditedCandidate('Assisted with API migration.', 'Drove API migration.');
    expect(droveRes.passed).toBe(false);
    expect(droveRes.warnings.some((w) => w.code === 'OWNERSHIP_ESCALATION')).toBe(true);

    expect(verifyEditedCandidate('协助团队完成复盘', '协助团队完成复盘并提升领导力').passed).toBe(true);

    // 3d. 中英常见占位统一触发 UNFILLED_PLACEHOLDER
    for (const candidate of [
      '协助测试（TBD）',
      '协助测试 TODO',
      '优化查询链路，性能提升 XX%',
      '参与发布流程，待补充',
      '参与发布流程，待填',
      '完成模块迁移 [...]',
    ]) {
      const check = verifyEditedCandidate('协助测试', candidate);
      expect(check.passed, candidate).toBe(false);
      expect(check.warnings.some((w) => w.code === 'UNFILLED_PLACEHOLDER'), candidate).toBe(true);
    }
    // JTBD 不应被误判为 TBD 占位
    expect(verifyEditedCandidate('开展 JTBD 用户访谈', '开展 JTBD 用户访谈并沉淀需求清单').passed).toBe(true);

    // 3e. 保守改写不破坏「了不起」「了解」，且统一清理占位
    expect(buildLocalDeterministicRewriteSuggestion({ bulletText: '参与了不起的项目。' }).rewrittenText).toBe(
      '参与了不起的项目。'
    );
    expect(buildLocalDeterministicRewriteSuggestion({ bulletText: '协助了解核心业务。' }).rewrittenText).toBe(
      '协助了解核心业务。'
    );
    expect(buildLocalDeterministicRewriteSuggestion({ bulletText: '了解核心业务。' }).rewrittenText).toBe(
      '了解核心业务。'
    );
    expect(buildLocalDeterministicRewriteSuggestion({ bulletText: '协助测试（TBD）。' }).rewrittenText).toBe(
      '协助测试。'
    );

    // 3f. interviewPrepEngine 全部 6 级提示词正例均通过零编造、零职责拔高自检
    const levels: RoleLevel[] = ['intern', 'junior', 'mid', 'senior', 'staff-lead', 'director-exec'];
    for (const level of levels) {
      const pack = getRoleLevelUpgradeExamples(level, 'backend');
      const audit = verifyEditedCandidate(pack.antiExample, pack.upgradedExample);
      expect(audit.passed, `roleLevel=${level}: ${audit.warnings.map((w) => w.message).join('; ')}`).toBe(true);
      expect(pack.promptSnippet.length).toBeLessThan(800);
    }
  });

  it('4. 短同义词防误判：ready to go / go-to 不得判定为 Golang 经历实证或进入求职信；明确技术语境可正常实证', () => {
    const { current } = makeDocs();
    current.targetJd = '岗位：后端工程师\n公司：星河平台\n任职要求：精通 Golang、Go、Kafka';
    current.experience = [
      {
        ...current.experience[0],
        id: 'exp-casual-go',
        company: '示例科技',
        role: 'Backend Engineer',
        techStack: [],
        bullets: [
          { id: 'b-ready', text: 'Built a ready to go deployment checklist for quarterly releases.' },
          { id: 'b-goto', text: 'Served as the go-to contact for incident triage and go-live handoffs.' },
        ],
      },
    ];
    current.projects = [];
    current.skills = [];
    current.basics.summary = '';

    const casualReport = analyzeJdGapWithMaster({ currentDoc: current });
    expect(casualReport.provenKeywords).not.toContain('Golang');
    expect(casualReport.provenKeywords).not.toContain('Go');
    expect(casualReport.details.find((d) => d.keyword === 'Golang')?.provenSources).toEqual([]);
    expect(casualReport.details.find((d) => d.keyword === 'Go')?.provenSources).toEqual([]);

    const casualPack = previewFor(current);
    expect(casualPack.coverLetterMarkdown).not.toContain('ready to go');
    expect(casualPack.coverLetterMarkdown).not.toContain('go-to');

    // 明确技术上下文（Golang / Go 语言 / Go/Gin / Built in Go and gRPC）应正常进入正文实证
    for (const technicalBullet of [
      '使用 Golang 重构订单网关并压降尾延迟。',
      '采用 Go 语言实现高并发调度服务。',
      '基于 Go/Gin 搭建内部网关微服务。',
      'Built high-throughput microservices in Go and gRPC.',
    ]) {
      const techDoc = structuredClone(current);
      techDoc.experience[0].bullets = [{ id: 'b-tech-go', text: technicalBullet }];
      const techReport = analyzeJdGapWithMaster({ currentDoc: techDoc });
      expect(techReport.provenKeywords, technicalBullet).toEqual(expect.arrayContaining(['Golang', 'Go']));
    }
  });
});
