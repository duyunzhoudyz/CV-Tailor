import JSZip from 'jszip';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_BYOK_CONFIG } from '../byok/byokClient';
import { EDITION_CATALOG, PRO_PRICING_PLANS, type UpgradeContext } from '../core/editionManager';
import { buildSafeExportBasename } from '../core/importExport';
import { buildJobDeliveryPackPreview, exportJobDeliveryPackZip } from '../core/jobDeliveryPack';
import type { ResumeDocument } from '../core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import { auditAiFullProposal, verifyEditedCandidate } from '../methodology/aiRiskGuard';
import { deriveTailoredResumeFromQueueItem, loadBatchJdQueue, parseBulkJdInput, runBatchJdAnalysis, saveBatchJdQueue } from '../methodology/batchJdQueue';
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
    expect(PRO_PRICING_PLANS.monthly.price).toBe(8);
    expect(PRO_PRICING_PLANS.lifetime.price).toBe(28);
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
    expect(buildSafeExportBasename(current, true)).toBe('TailorCV-Anonymous-Resume');
    current.basics.fullName = 'ＣＯＮ.txt';
    expect(buildSafeExportBasename(current)).toBe('TailorCV-Resume');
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
    expect(first.filename).toBe('TailorCV-Anonymous-Resume-Delivery-Pack.zip');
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
