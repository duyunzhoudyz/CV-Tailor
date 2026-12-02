import { describe, expect, it } from 'vitest';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import { auditAiBulletProposal, auditAiFullProposal, buildSummaryExtraNumericSources, extractNumericClaims } from '../methodology/aiRiskGuard';
import { analyzeJdGapWithMaster, extractJobMetadataFromJd, parseTieredJdRequirements } from '../methodology/jdGapAnalyzer';
import { CONTRACT_METRIC_REGEX, evaluateContractBullet, isMostlyEnglishBullet } from '../methodology/methodologyContract';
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
    ['净息差缩窄 0.5 个百分点', '净息差提升 0.5 个百分点', '0.5 个百分点'],
    ['记录样品 5 mg', '记录样品 5 mL', '5 mL'],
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
    ['净息差缩小 50 bps', '净息差缩小 0.50 个百分点'],
    ['净息差缩小 0.50pp', '净息差缩小 50 基点'],
    ['净息差缩小 50 bps', '净息差绝对降幅 0.5%'],
    ['按 CAS 14、IFRS 15 和 GB/T 19001 执行，使用 Python 3.11', '使用 Python 3.12，遵循 CAS14、IFRS 15 及 GB / T 19001'],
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

  it('区分未贴 JD 与已贴 JD 但无法抽取岗位关键词', () => {
    const currentDoc = resume();
    expect(analyzeJdGapWithMaster({ currentDoc, targetJd: '   ' })).toMatchObject({ hasTargetJd: false, jdCoverageStatus: 'no-jd' });
    expect(analyzeJdGapWithMaster({ currentDoc, targetJd: '具备良好的沟通、团队合作；具有较强的责任心；熟悉相关工作。' })).toMatchObject({ hasTargetJd: true, jdCoverageStatus: 'low-coverage', extractedKeywords: [] });
  });

  it.each(['C照', '法考C证', 'C反应蛋白', '维生素 C', 'C 类份额', '安全员 C'])('不把「%s」识别为 C 语言', (text) => {
    expect(extractTechTermsFromText(text)).not.toContain('C');
    expect(matchesTechTerm(text, 'C')).toBe(false);
  });

  it.each(['精通 C/C++', '掌握 C 语言', '嵌入式 C 开发', 'Linux C', 'Python、C'])('保留编程语境中的 %s', (text) => {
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
  it.each(['主刀 180 台', '接诊 1500 例', '负责 42 张病床', '统筹 45 人团队', '授课 520 课时', '控制误差 0.01mm', '1500 天零工伤', '净息差缩小 50 bps', '发表 SSCI 论文', '获批国自然项目'])('识别度量「%s」', (text) => {
    expect(evaluateContractBullet(text).hasMetric).toBe(true);
  });

  it.each(['2024年', '2024年开始工作', '第1项', '第 19 项整改措施'])('排除纯年份或序号「%s」', (text) => {
    expect(CONTRACT_METRIC_REGEX.test(text)).toBe(false);
  });

  it('以中文句式评估夹有英文技术名的 BMS 要点', () => {
    const bullet = '基于 STM32 与 FreeRTOS 开发 BMS 控制板，故障诊断率 99.6%';
    expect(isMostlyEnglishBullet(bullet)).toBe(false);
    expect(evaluateContractBullet(bullet)).toMatchObject({ hasMetric: true, lengthStatus: 'optimal' });
  });
});
