import { describe, expect, it } from 'vitest';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import { auditAiBulletProposal, auditAiFullProposal, buildSummaryExtraNumericSources, extractNumericClaims } from '../methodology/aiRiskGuard';
import { analyzeJdGapWithMaster, extractJobMetadataFromJd, parseTieredJdRequirements, stripNonHeldCredentialClauses } from '../methodology/jdGapAnalyzer';
import { CONTRACT_METRIC_REGEX, evaluateContractBullet, isMostlyEnglishBullet } from '../methodology/methodologyContract';
import { auditResumeDocument } from '../methodology/resumeAuditEngine';
import { extractTechTermsFromText, matchesTechTerm } from '../methodology/techLexicon';

const audit = (originalText: string, rewrittenText: string) => auditAiBulletProposal({ originalText, rewrittenText });
const resume = () => structuredClone(DEFAULT_RESUME_DOCUMENT);

const education = {
  id: 'education-p0', school: '医科大学', degree: '医学硕士', major: '临床医学', location: '',
  startDate: '', endDate: '', gpa: '3.82/4.0', honors: '专业排名前 5%',
};

describe('跨行业改写风控', () => {
  it.each([
    ['营收同比 -5%', '营收同比 +5%', '+5%'],
    ['营收同比下降 5%', '营收同比增长 5%', '5%'],
    ['营收同比暴跌 5%', '营收同比飙升 5%', '5%'],
    ['营收同比下挫 5%', '营收同比上扬 5%', '5%'],
    ['Revenue was down 5%', 'Revenue was up 5%', '5%'],
    ['Scaled down the cluster to 8 nodes.', 'Expanded the cluster to 8 nodes.', '8'],
    ['营收同比下降 5%', '营收不再下降 5%', '5%'],
    ['营收同比增长 5%', '营收并未增长 5%', '5%'],
    ['营收同比增长 5%', '营收没有增长 5%', '5%'],
    ['营收同比下降 5%', '营收停止下降 5%', '5%'],
    ['营收同比下降 5%', '营收同比上升 5%', '5%'],
    ['错误率下降5%', '错误率上升5%', '5%'],
    ['营收同比下跌 5%', '营收同比上涨 5%', '5%'],
    ['营收同比下滑 5%', '营收同比上升 5%', '5%'],
    ['转化率 5%', '转化率下降 5%', '5%'],
    ['转化率回落 5%', '转化率为 5%', '5%'],
    ['峰值 QPS 下降至 15000', '峰值 QPS 提升至 15000', '15000'],
    ['营收 500 万', 'Annual revenue of 5M USD', '5M USD'],
    ['营收 500 万', '营收 500万美金', '500万美金'],
    ['营收 500 万', 'Annual revenue of 5M US dollars', '5M US dollars'],
    ['Delivered $5M annual revenue', 'Delivered HK$5M annual revenue', 'HK$5M'],
    ['Budget of 5M Canadian dollars', 'Budget of 5M Australian dollars', '5M Australian dollars'],
    ['营收 500 万', 'Annual revenue of 5 million dollars', '5 million dollars'],
    ['预算 50K HKD', '预算 50K CNY', '50K CNY'],
    ['净息差缩窄 0.5 个百分点', '净息差提升 0.5 个百分点', '0.5 个百分点'],
    ['记录样品 5 mg', '记录样品 5 mL', '5 mL'],
    ['记录样品 5 mg', '记录样品 5 ug', '5 ug'],
    ['记录样品 5 kg', '记录样品 5 g', '5 g'],
    ['记录样品 5 ng', '记录样品 5', '5'],
    ['记录样品 5 IU/kg', '记录样品 5 IU/mL', '5 IU/mL'],
    ['管理预算 50 万元', '管理预算 50 元', '50 元'],
    ['管理预算 500 万元', 'Managed a USD 5 million budget', 'USD 5 million'],
    ['管理预算 500 万元', 'Managed a CNY 5.000000000001 million budget', 'CNY 5.000000000001 million'],
    ['净息差缩小 50 bps', '净息差缩小 0.50%', '0.50%'],
    ['核对 IAS 14', '核对 IFRS 14', '14'],
  ])('拦截 %s → %s', (before, after, claim) => {
    const result = audit(before, after);
    expect(result).toMatchObject({ defaultChecked: false, hasHardRisk: true });
    expect(result.warnings).toContainEqual(expect.objectContaining({ code: 'UNVERIFIED_NUMBER', claim }));
  });

  it.each([
    ['管理预算 500 万元', 'Managed a CNY 5 million budget'],
    ['Managed a RMB 5 million budget', '管理预算 500 万元'],
    ['预算 5 万元', 'Budget of 50K CNY'],
    ['预算 500 元', 'Budget of 500 CNY'],
    ['营收 500 万美金', 'Revenue of 5M USD'],
    ['营收 500 万美元', 'Revenue of 5 million dollars'],
    ['预算 5万港元', 'Budget of 50K HKD'],
    ['预算 5万欧元', 'Budget of 50K EUR'],
    ['预算 5万英镑', 'Budget of 50K GBP'],
    ['预算 5万日元', 'Budget of 50K JPY'],
    ['预算 5万人民币', 'Budget of 50K RMB'],
    ['转化率达到 5%', '转化率为 5%'],
    ['转化率走低 5%', '转化率下降 5%'],
    ['崩溃率降了 92%', '崩溃率下降 92%'],
    ['开通流程在 10 分钟内完成', '开通耗时缩短至 10 分钟内'],
    ['统筹产品团队与 3 条业务线', '统筹增长团队与 3 条业务线'],
    ['Reduced latency from 100ms to 40ms and cut the crash rate by 20%', 'Reduced latency from 100ms to 40ms and crash rate by 20%'],
    ['撰写 2 篇论文', 'Wrote 2 papers'],
    ['撰写 2 篇论文', 'Wrote 2 publications'],
    ['记录样品 5 μg', '记录样品 5 ug'],
    ['记录样品 5 µL', '记录样品 5 uL'],
    ['1 paper under review at CVPR 2026', '1 paper accepted for review at CVPR 2026'],
    ['正在备考注册会计师（CPA），负责集团合并报表编制', 'CPA 备考中，负责集团合并报表编制'],
    ['净息差缩小 50 bps', '净息差缩小 0.50 个百分点'],
    ['净息差缩小 0.50pp', '净息差缩小 50 基点'],
    ['净息差缩小 50 bps', '净息差绝对降幅 0.5%'],
    ['按 CAS 14、IFRS 15 和 GB/T 19001 执行，使用 Python 3.11', '使用 Python 3.12，遵循 CAS14、IFRS 15 及 GB / T 19001'],
    ['营收 500 万港币', 'Delivered HK$5M annual revenue'],
    ['Budget of 5M Hong Kong dollars', 'Budget of HK$5M'],
    ['Budget of 5M U.S. dollars', 'Budget of US$5M'],
    ['Budget of 5M Canadian dollars', 'Budget of CA$5M'],
    ['Budget of 5M AU dollars', 'Budget of AU$5M'],
    ['Budget of 5M Singapore dollars', 'Budget of SG$5M'],
    ['Budget of 5M NT dollars', 'Budget of NT$5M'],
    ['记录样品 5 微克', '记录样品 5 ug'],
    ['记录样品 5 微升', '记录样品 5 uL'],
    ['正在备考注册会计师（CPA），负责集团合并报表编制', '负责集团合并报表编制，具备跨部门沟通经验'],
    ['已取得注册会计师（CPA），正在备考 CFA', '持有注册会计师（CPA）资格'],
    ['the paper is pending acceptance', 'the paper is still pending acceptance'],
    ['以第一作者发表 SCI Q1 论文 2 篇，另有 1 篇在投', '第一作者发表 2 篇 SCI Q1 论文，另有 1 篇在投'],
    ['CPA (Level II candidate)', 'CPA candidate'],
    ['执业医师资格证（审核中）', '执业医师资格证正在审核中'],
    ['Set up multi-tier cache to reduce latency by 40%', 'Optimized cache to reduce latency by 40%'],
    ['Scaled up the cache to reduce latency by 40%', 'Reduced cache latency by 40%'],
    ['Scaled down the cluster to 8 nodes.', 'Downsized the cluster to 8 nodes.'],
    ['Shut down idle jobs to increase throughput by 40%', 'Increased throughput by 40%'],
    ['Reduced latency by up to 40%', 'Reduced latency by at most 40%'],
  ])('放行 %s → %s', (before, after) => {
    expect(audit(before, after)).toMatchObject({ defaultChecked: true, warnings: [] });
  });

  it('保留数字声明的显式正负号和专业单位', () => {
    expect(extractNumericClaims('营收 −5%，利润 +5%，记录 5 mg 与 5 mL')).toEqual(['-5%', '+5%', '5 mg', '5 mL']);
  });

  it.each([
    ['参与科室排班', '参与科室排班，持有执业医师资格'],
    ['参与质量检查', '参与质量检查，通过 ISO 9001 认证'],
    ['熟悉报表整理', '持有注册会计师资格'],
    ['从事法务助理工作', '已取得法律职业资格'],
    ['参与现场施工', '持有一级建造师资格'],
    ['参与常规质控', '具备 GMP 和 GCP 认证'],
    ['向期刊投稿', '发表 SCI Q1 论文'],
    ['论文在审', '论文已被录用'],
    ['备考 CPA', '已取得 CPA'],
    ['正在备考注册会计师（CPA），负责集团合并报表编制', '注册会计师（CPA），负责集团合并报表编制'],
    ['未取得执业医师资格', '为执业医师'],
    ['备考执业医师资格', '具备执业医师资格'],
    ['备考执业医师资格', '拥有执业医师资格'],
    ['备考 CPA', 'CPA 持证'],
    ['1 篇论文在投 CVPR 2026', '1 篇论文已接收于 CVPR 2026'],
    ['1 paper under review at CVPR 2026', '1 paper accepted to CVPR 2026'],
    ['submitted the paper', 'the paper was accepted'],
    ['论文在审', '论文已见刊'],
    ['论文投稿至学报', '论文已被接收'],
    ['论文大修中', '论文已刊出'],
    ['paper pending publication', 'paper in press'],
    ['备考执业医师资格', '具备执业医师资格（备考经历可迁移）'],
    ['论文在审', '论文已见刊在审流程结束后'],
    ['submitted the paper', 'the paper was accepted after being submitted'],
    ['已取得注册会计师（CPA），正在备考 CFA', '持有注册会计师（CPA）及 CFA 资格'],
    ['CPA (in progress)', '持有 CPA 证书'],
    ['注册会计师（预计2027年取得）', '已取得注册会计师资格'],
    ['CFA (Level II candidate)', '持有 CFA 证书'],
    ['CFA (Level II, candidate)', '持有 CFA 证书'],
    ['执业医师资格证（审核中）', '持有执业医师资格证'],
    ['PMP（已过期）', '持有 PMP 认证'],
    ['CPA (preparing for exam)', 'Certified CPA'],
    ['注册会计师（无）', '持有注册会计师资格'],
    ['曾持有 PMP（已失效）', '现持有 PMP 认证'],
  ])('无 JD 仍拦截 %s → %s', (before, after) => {
    const result = audit(before, after);
    expect(result).toMatchObject({ defaultChecked: false, hasHardRisk: true });
    expect(result.warnings).toContainEqual(expect.objectContaining({ code: 'UNVERIFIED_SKILL_ADDED', severity: 'high' }));
  });

  it.each([
    ['跟台协助手术', '独立主刀'],
    ['参与临床操作', '独立开展临床操作'],
  ])('拦截医疗授权升级 %s → %s', (before, after) => {
    const result = audit(before, after);
    expect(result).toMatchObject({ defaultChecked: false, hasHardRisk: true });
    expect(result.warnings).toContainEqual(expect.objectContaining({ code: 'OWNERSHIP_ESCALATION', severity: 'high' }));
  });

  it('不把简历其他分节的备考记录当作持证依据', () => {
    const doc = resume();
    doc.certifications = ['备考执业医师资格'];
    const result = auditAiBulletProposal({ originalText: '参与科室排班', rewrittenText: '持有执业医师资格', doc });
    expect(result).toMatchObject({ defaultChecked: false, hasHardRisk: true });
    expect(result.warnings).toContainEqual(expect.objectContaining({ code: 'UNVERIFIED_SKILL_ADDED', claim: '执业医师资格' }));
  });

  it('总结引用教育、证书及自定义分节事实，并保留数字来源', () => {
    const beforeDoc = resume();
    beforeDoc.basics.summary = '具备财务与科研经历。';
    beforeDoc.education = [education];
    beforeDoc.certifications = ['注册会计师', 'CET-6 628'];
    beforeDoc.customSections = [{ id: 'research', title: '学术成果', items: ['发表 SCI 论文 6 篇，累计 IF 68.4'] }];
    beforeDoc.targetJd = '持有 CPA，具备临床医学背景';
    const afterDoc = structuredClone(beforeDoc);
    afterDoc.basics.summary = '临床医学硕士，GPA 3.82/4、专业排名前 5%，持有 CPA，CET-6 628，发表 SCI 论文 6 篇，累计影响因子 68.4。';
    expect(auditAiFullProposal({ beforeDoc, afterDoc }).warnings).toEqual([]);
    expect(auditAiBulletProposal({
      originalText: beforeDoc.basics.summary,
      rewrittenText: afterDoc.basics.summary,
      extraNumericSources: buildSummaryExtraNumericSources(beforeDoc),
    }).provenanceTraces?.map((trace) => trace.source)).toEqual(expect.arrayContaining([
      'education:education-p0:gpa', 'certifications:1', 'customSections:research:0',
    ]));
    const editedDoc = structuredClone(afterDoc);
    editedDoc.basics.summary = afterDoc.basics.summary.replace('68.4', '86.4');
    expect(auditAiFullProposal({ beforeDoc, afterDoc: editedDoc }).warnings).toContainEqual(expect.objectContaining({
      code: 'UNVERIFIED_NUMBER', claim: '影响因子 86.4', targetPath: 'basics.summary',
    }));
  });

  it.each([
    ['SCI Q1 期刊论文 1 篇投稿中', '已发表 SCI Q1 期刊论文 1 篇'],
    ['论文在投', '论文已接收'],
  ])('禁止总结升级自定义章节中的状态「%s」', (source, summary) => {
    const beforeDoc = resume();
    beforeDoc.basics.summary = '临床医学博士，从事转化研究。';
    beforeDoc.customSections = [{ id: 'research', title: '科研论文', items: [source] }];
    const afterDoc = structuredClone(beforeDoc);
    afterDoc.basics.summary = `临床医学博士，${summary}。`;
    const result = auditAiFullProposal({ beforeDoc, afterDoc });
    expect(result.hasHardRisk).toBe(true);
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: 'UNVERIFIED_SKILL_ADDED', targetPath: 'basics.summary', severity: 'high',
    }));
  });

  it('允许引用已发表成果，但不挪用同一证据池中的在投稿件或篇数', () => {
    const beforeDoc = resume();
    beforeDoc.basics.summary = '临床医学博士，从事转化研究。';
    beforeDoc.customSections = [{ id: 'research', title: '科研论文', items: [
      '以第一作者发表 SCI Q1 期刊论文 2 篇', '另有 1 篇论文在投 Nature Medicine', '还有 3 篇论文在审',
    ] }];
    const afterDoc = structuredClone(beforeDoc);
    for (const summary of [
      '临床医学博士，已以第一作者发表 SCI Q1 期刊论文 2 篇。',
      '临床医学博士，第一作者发表 SCI Q1 期刊论文 2 篇。',
      '临床医学博士，以第一作者身份发表 SCI Q1 论文 2 篇。',
      '临床医学博士，累计发表 SCI Q1 论文 2 篇。',
      '临床医学博士期间以第一作者发表 SCI Q1 期刊论文 2 篇。',
    ]) {
      afterDoc.basics.summary = summary;
      expect(auditAiFullProposal({ beforeDoc, afterDoc }).warnings, summary).toEqual([]);
    }

    for (const summary of [
      '已发表 Nature Medicine 论文 1 篇',
      '已发表论文 1 篇（Nature Medicine）',
      '以通讯作者发表 SCI Q1 论文 2 篇',
      '已发表 SCI Q2 论文 2 篇',
      '已发表 SCI Q1 论文三篇',
      '已以第一作者发表 SCI Q1 期刊论文 3 篇',
      '已以第一作者发表 SCI Q1 期刊论文 2 篇；以第一作者发表 SCI Q1 论文 1 篇',
    ]) {
      afterDoc.basics.summary = summary;
      const result = auditAiFullProposal({ beforeDoc, afterDoc });
      expect(result.hasHardRisk).toBe(true);
      expect(result.warnings).toContainEqual(expect.objectContaining({
        code: 'UNVERIFIED_SKILL_ADDED', message: expect.stringContaining('升级为发表或录用'), targetPath: 'basics.summary',
      }));
    }
  });

  it.each([
    ['发表 1 篇 CCF-A 论文于 CVPR，另有 1 篇论文在投 NeurIPS', '在 CVPR 发表 1 篇 CCF A 论文', '在 NeurIPS 发表 1 篇 CCF A 论文'],
    ['发表于《护理学报》，另有论文投稿至《中华护理杂志》', '发表于护理学报', '发表中华护理杂志论文'],
    ['共同第一作者发表 SSCI 论文 1 篇，另有论文投稿至中华护理杂志', '以共一作者身份发表 SSCI 论文 1 篇', '以第一作者身份发表 SSCI 论文 1 篇'],
    ['发表于护理学报，另有论文投稿至中华护理杂志', '发表护理学报论文', '发表中华护理杂志论文'],
  ])('已发表与在投的具名刊物不能互换：%s', (source, supported, unsupported) => {
    expect(audit(source, supported)).toMatchObject({ defaultChecked: true, warnings: [] });
    expect(audit(source, unsupported).warnings).toContainEqual(expect.objectContaining({
      code: 'UNVERIFIED_SKILL_ADDED', message: expect.stringContaining('升级为发表或录用'),
    }));
  });
});

describe('JD 硬门槛与词法覆盖', () => {
  const license = '任职要求：必须持有执业医师资格证';
  const licenseStatus = (source: string) => {
    const doc = resume();
    doc.certifications = [source];
    return parseTieredJdRequirements(license, undefined, doc).hardGates.find((gate) => gate.subKind === 'certification')?.resumeStatus;
  };

  it.each(['规培证', '住院医师规范化培训合格证', '未取得执业医师资格', '尚未取得执业医师资格证', '拟报考执业医师资格', '备考执业医师资格', '报考中：执业医师资格证', '准备考取执业医师资格证', '本人无执业医师资格证', '非执业医师', '执业医师资格证（报考中）'])('拒绝用「%s」满足执业门槛', (source) => {
    expect(licenseStatus(source)).toBe('unverified');
  });

  it('独立核验执业资格和规培证', () => {
    expect(licenseStatus('持有医师执业证')).toBe('matched');
    const doc = resume();
    doc.certifications = ['规培证'];
    const result = parseTieredJdRequirements(`${license}，并须持有规培证`, undefined, doc);
    expect(result.hardGates.filter((gate) => gate.subKind === 'certification').map((gate) => gate.resumeStatus)).toEqual(['unverified', 'matched']);
  });

  it.each([
    ['注册会计师资格', '没有注册会计师资格'],
    ['注册会计师资格', '暂无注册会计师资格'],
    ['注册会计师资格', '并非注册会计师'],
    ['注册会计师资格', '无注册会计师资格'],
    ['注册会计师资格', '非注册会计师'],
    ['注册会计师资格', '注册会计师资格：无'],
    ['教师资格证', '暂无教师资格证'],
    ['注册会计师资格', '拟于明年取得注册会计师'],
    ['注册会计师资格', '注册会计师在考'],
    ['CPA 证书', 'CPA (sitting 2027)'],
    ['PMP 证书', 'PMP (expired)'],
    ['注册会计师资格', '报考注册会计师中'],
    ['注册会计师资格', '注册会计师，报考中'],
    ['执业医师资格证', '执业医师资格未取得'],
    ['执业医师资格证', '执业医师资格（未取得）'],
    ['规培证', '规培证在读'],
    ['规培证', '住院医师规范化培训（在培，预计2027年取得规培证）'],
    ['CPA 证书', 'CPA (pending, exam next year)'],
    ['CPA 证书', 'CPA candidate'],
    ['教师资格证', '教师资格证认定中'],
  ])('「%s」门槛和关键词拒绝未持证记录「%s」', (required, source) => {
    const doc = resume();
    doc.targetJd = `任职要求：必须持有${required}`;
    doc.certifications = [source];
    const certReport = analyzeJdGapWithMaster({ currentDoc: doc });
    expect(certReport.tieredJd?.hardGates)
      .toContainEqual(expect.objectContaining({ subKind: 'certification', resumeStatus: 'unverified' }));
    expect(certReport.extractedKeywords.length).toBeGreaterThan(0);
    expect(certReport.matchedKeywords).toEqual([]);
    expect(auditResumeDocument(doc).jdMatch.matchedKeywords).toEqual([]);

    doc.certifications = [];
    doc.experience[0].bullets = [{ id: 'negative-credential', text: source }];
    expect(analyzeJdGapWithMaster({ currentDoc: doc }).matchedKeywords).toEqual([]);
    expect(auditResumeDocument(doc).jdMatch.matchedKeywords).toEqual([]);
  });

  it.each(['持有注册会计师资格', '已持有注册会计师资格并正在考虑执业方向'])('「%s」满足硬门槛及 JD 和审计关键词', (source) => {
    const currentDoc = resume();
    currentDoc.certifications = [source];
    currentDoc.targetJd = '任职要求：必须持有注册会计师资格';
    const result = analyzeJdGapWithMaster({ currentDoc });
    expect(result.tieredJd?.hardGates).toContainEqual(expect.objectContaining({ subKind: 'certification', resumeStatus: 'matched' }));
    expect(result.matchedKeywords).toContain('注册会计师资格');
    expect(auditResumeDocument(currentDoc).jdMatch.matchedKeywords).toContain('注册会计师资格');
  });

  it.each([
    ['重构 JWT 认证链路中 expired 会话清理与 Redis 缓存', ['JWT', 'Redis']],
    ['优化用户实名认证审核中列表的 MySQL 慢查询', ['MySQL']],
    ['处理 X.509 certificates expired 告警并接入 Kafka', ['Kafka']],
    ['修复 mTLS 证书已过期错误并接入 PostgreSQL', ['PostgreSQL']],
  ])('JD 与审计均保留技术证据「%s」', (source, terms) => {
    const doc = resume();
    doc.targetJd = `任职要求：熟悉 ${terms.join('、')}`;
    doc.experience[0].bullets = [{ id: 'technical-certificate', text: source }];
    doc.experience[0].techStack = [];
    doc.projects = [];
    doc.skills = [];
    expect(analyzeJdGapWithMaster({ currentDoc: doc }).matchedKeywords).toEqual(expect.arrayContaining(terms));
    expect(auditResumeDocument(doc).jdMatch.matchedKeywords).toEqual(expect.arrayContaining(terms));
    expect(stripNonHeldCredentialClauses(source, true)).toBe(source);
    expect(stripNonHeldCredentialClauses(`${source}，注册会计师在考`)).toBe(source);
  });

  it.each(['尚未取得 CPA', '报考注册会计师中'])('剔除「%s」且保留同字段内的真实持证', (pending) => {
    const currentDoc = resume();
    currentDoc.certifications = [`已通过 PMP，${pending}`, '住院医师规范化培训（在培，预计2027年取得规培证）'];
    const targetJd = '任职要求：必须持有 PMP、CPA，并持有规培证';
    const result = analyzeJdGapWithMaster({ currentDoc, targetJd });
    expect(result.tieredJd?.hardGates.map(({ rawRequirement, resumeStatus }) => [rawRequirement, resumeStatus]))
      .toEqual([['PMP', 'matched'], ['CPA', 'unverified'], ['规培证', 'unverified']]);
    expect(result.matchedKeywords).toContain('PMP');
    expect(result.trueMissingKeywords).toEqual(expect.arrayContaining(['CPA', '规培证']));
    expect(result.weightedMatchRate).toBeLessThan(100);
  });

  it.each([
    ['十年', 10, 'matched'], ['十一年', 11, 'matched'], ['二十年', 20, 'matched'],
    ['10余年', 10, 'matched'], ['四年半', 5, 'gap'], ['4年半', 4, 'matched'], ['半年', 1, 'gap'],
  ])('用「%s」核验 %s 年门槛', (years, minimum, status) => {
    const doc = resume();
    doc.experience = [];
    doc.basics.yearsOfExperience = years;
    expect(parseTieredJdRequirements(`任职要求：${minimum}年以上工作经验`, undefined, doc).hardGates)
      .toContainEqual(expect.objectContaining({ kind: 'years', resumeStatus: status, note: expect.stringContaining(years) }));
  });

  it.each(['中专', '技校', '职高', '高中'])('识别%s学历并低于大专', (degree) => {
    const doc = resume();
    doc.education = [{ ...education, degree }];
    expect(parseTieredJdRequirements('高中及以上学历', undefined, doc).hardGates[0]?.resumeStatus).toBe('matched');
    expect(parseTieredJdRequirements('大专及以上学历', undefined, doc).hardGates[0]?.resumeStatus).toBe('gap');
  });

  it('识别博士后层级及非 IT 首行头衔', () => {
    const doc = resume();
    doc.education = [{ ...education, degree: '博士' }];
    expect(parseTieredJdRequirements('博士后', undefined, doc).hardGates[0]?.resumeStatus).toBe('gap');
    doc.education[0].degree = '博士后';
    expect(parseTieredJdRequirements('博士后', undefined, doc).hardGates[0]?.resumeStatus).toBe('matched');
    for (const title of ['消化内科医师', '初中语文教师', '车间班组长', '总账会计']) {
      expect(extractJobMetadataFromJd(`${title}\n任职要求：具备相关经验`).role).toBe(title);
    }
  });

  it.each([
    ['央企党建岗\n熟悉公文写作，具备督查督办经验', '公文写作'],
    ['三甲临床岗\n熟悉病历书写，独立完成门诊接诊', '病历书写'],
    ['公办教师\n擅长课堂教学，持有教师资格证', '教师资格证'],
    ['机械制造\n掌握数控车削，熟悉机械制图', '数控车削'],
    ['法务财务\n能独立完成合同审查，具备财务尽调经验', '合同审查'],
  ])('从纯中文岗位提取业务短语 %s', (targetJd, term) => {
    expect(extractTechTermsFromText(targetJd)).toContain(term);
    expect(analyzeJdGapWithMaster({ currentDoc: resume(), targetJd })).toMatchObject({ jdCoverageStatus: 'normal', extractedKeywords: expect.arrayContaining([term]) });
  });

  it.each(['', '，会使用 Office 办公软件'])('从护理职责句中提取业务词（附加项「%s」）', (extra) => {
    const targetJd = `岗位职责：负责心内科病房静脉穿刺、心电监护及院感防控规范执行${extra}`;
    const terms = ['静脉穿刺', '心电监护', '院感防控规范'];
    expect(extractTechTermsFromText(targetJd)).toEqual(expect.arrayContaining(terms));
    const report = analyzeJdGapWithMaster({ currentDoc: resume(), targetJd });
    expect(report.extractedKeywords).toEqual(expect.arrayContaining(terms));
    if (extra) expect(report.extractedKeywords).toContain('Office');
  });

  it('修剪制造业动作尾缀，忽略空泛职责与否定职责', () => {
    expect(extractTechTermsFromText('负责机械图纸识读，参与数控加工中心编程，负责领导交办的其他工作，开展基本的护理操作，无需负责纸质借阅台账')).toEqual(['机械图纸', '数控加工中心']);
  });

  it('区分未贴 JD 与已贴 JD 但无法抽取岗位关键词', () => {
    const currentDoc = resume();
    expect(analyzeJdGapWithMaster({ currentDoc, targetJd: '   ' })).toMatchObject({ hasTargetJd: false, jdCoverageStatus: 'no-jd' });
    expect(analyzeJdGapWithMaster({ currentDoc, targetJd: '具备良好的沟通、团队合作；具有较强的责任心；熟悉相关工作。' })).toMatchObject({ hasTargetJd: true, jdCoverageStatus: 'low-coverage', extractedKeywords: [] });
  });

  it.each(['C照', '法考C证', 'C反应蛋白', '维生素 C', 'C 类份额', '安全员 C'])('不把「%s」识别为 C 语言', (text) => {
    expect(extractTechTermsFromText(text)).not.toContain('C');
    expect(matchesTechTerm(text, 'C')).toBe(false);
  });

  it.each(['精通 C/C++', '掌握 C 语言', '嵌入式 C 开发', 'Linux C', 'Python、C', '使用 C 编写 CAN 总线驱动', '熟练掌握 C 编程'])('保留编程语境中的 %s', (text) => {
    expect(extractTechTermsFromText(text)).toContain('C');
    expect(matchesTechTerm(text, 'C')).toBe(true);
  });

  it.each([
    ['上交所 SSE 股票交易', 'Server-Sent Events', '用 SSE 实现流式推送'],
    ['完成硬件 ES样机板级测试', 'Elasticsearch', '用 ES 搭建全文检索'],
    ['开展控制环 PID 参数微调', 'SFT', '负责大模型参数微调'],
    ['外贸 Sales Agent', 'AI Agent', '构建支持工具调用的 Agent'],
  ])('阻止「%s」跨行业命中 %s，保留软件等价词', (otherIndustry, softwareTerm, softwareEvidence) => {
    expect(matchesTechTerm(otherIndustry, softwareTerm)).toBe(false);
    expect(matchesTechTerm(softwareEvidence, softwareTerm)).toBe(true);
  });
});

describe('跨行业要点评分契约', () => {
  it.each(['主刀 180 台', '接诊 1500 例', '负责 42 张病床', '统筹 45 人团队', '授课 520 课时', '控制误差 0.01mm', '1500 天零工伤', '净息差缩小 50 bps', '发表 SSCI 论文', '获批国自然项目', '延迟由 480ms 降至 60', '返工率从 8 降至 2%'])('识别度量「%s」', (text) => {
    expect(evaluateContractBullet(text).hasMetric).toBe(true);
  });

  it.each(['2024年', '2024年开始工作', '第1项', '第 19 项整改措施', '负责 K8s 集群日常运维', '参与 5G 基站日常巡检', '维护 4K 显示终端和 iPhone 6s', '2022至2024年负责考勤', '巡查 1 至 3 号楼'])('排除技术名、年份或序号「%s」', (text) => {
    expect(CONTRACT_METRIC_REGEX.test(text)).toBe(false);
  });

  it('以中文句式评估夹有英文技术名的 BMS 要点', () => {
    const bullet = '基于 STM32 与 FreeRTOS 开发 BMS 控制板，故障诊断率 99.6%';
    expect(isMostlyEnglishBullet(bullet)).toBe(false);
    expect(evaluateContractBullet(bullet)).toMatchObject({ hasMetric: true, lengthStatus: 'optimal' });
  });
});
