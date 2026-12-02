import React from 'react';
import JSZip from 'jszip';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { ByokClientError, DEFAULT_BYOK_CONFIG, type ByokConfig } from '../byok/byokClient';
import { extractBalancedJsonObject } from '../byok/jsonExtractor';
import { Toaster, toast } from '../components/base/toast/toast';
import { translateResumeIncrementalWithByok, translateResumeToEnglishWithByok } from '../core/bilingualTranslator';
import { refineResumeWithByokParser } from '../core/documentParser/aiResumeMapper';
import { readResumeBlob } from '../core/documentParser/fileSniffer';
import { mapRawTextToResumeByRules } from '../core/documentParser/ruleResumeMapper';
import { maskDocumentForPrivacy, maskEmployerName } from '../core/importExport';
import { buildJobDeliveryPackPreview, exportJobDeliveryPackZip } from '../core/jobDeliveryPack';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import { ensureDefaultMasterIndex, loadActiveResume, saveActiveResume, saveResumeDocumentById } from '../core/storageRepository';
import { analyzeJdGapWithMaster } from '../methodology/jdGapAnalyzer';
import { auditResumeDocument } from '../methodology/resumeAuditEngine';
import { ResumeSheetRenderer } from '../templates/ResumeSheetRenderer';
import * as pageCanvas from '../templates/renderer/A4PageCanvas';
import * as onePageFitter from '../templates/renderer/onePageFitter';

const config: ByokConfig = {
  ...DEFAULT_BYOK_CONFIG,
  presetId: 'openai-gateway',
  protocol: 'openai-compatible',
  baseUrl: 'https://api.1keyapi.com/v1',
  apiKey: 'sk-test-io',
  model: 'deepseek-flash',
};

function modelResponse(value: unknown): Response {
  return Response.json({ choices: [{ message: { content: JSON.stringify(value) }, finish_reason: 'stop' }] });
}

async function translateSummary(source: string, summary: string) {
  const { document: doc } = mapRawTextToResumeByRules({ rawText: '林知远', fileName: 'resume.txt', sourceFormat: 'text' });
  doc.basics.summary = source;
  return translateResumeIncrementalWithByok({
    doc, config, fetchImpl: async () => modelResponse({ basics: { fullName: 'Zhiyuan Lin', summary } }),
  });
}

afterEach(() => {
  cleanup();
  toast.dismiss();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('P0 résumé import', () => {
  it('switches buckets for industry-specific and unknown headings without splitting company, role or plain bullets', () => {
    const rawText = [
      '林知远', '教育背景', '2016.09 - 2020.06 | 海湾大学 | 本科 | 法学', '校级奖学金',
      '党团经历', '- 担任支部宣传委员', '荣誉奖励', '- 获院级青年榜样',
      '发表论文', '- Journal of Local Governance', '代表作品', '- 公共档案数字化短片',
      '教学成果', '- 编写社区治理课程讲义', '工作经历',
      '2020.08 - 2024.10 | 学术服务公司 | Freelance Consultant', '参与课题', '- 为客户整理研究访谈',
      '独立顾问 | 编辑', '2018.08 - 2019.10', '- 校订论文',
    ].join('\n');
    const { document } = mapRawTextToResumeByRules({ rawText, fileName: 'resume.txt', sourceFormat: 'text' });
    expect(document.education[0].honors).toBe('校级奖学金');
    expect(document.certifications).toEqual(['获院级青年榜样']);
    expect(document.customSections.map(({ title, items }) => [title, items])).toEqual([
      ['党团经历', ['担任支部宣传委员']],
      ['发表论文', ['Journal of Local Governance']],
      ['代表作品', ['公共档案数字化短片']],
      ['教学成果', ['编写社区治理课程讲义']],
    ]);
    expect(document.experience.map(({ company, employmentType, bullets }) => [company, employmentType, bullets.map(({ text }) => text)])).toEqual([
      ['学术服务公司', 'freelance', ['参与课题', '为客户整理研究访谈']],
      ['独立顾问', 'freelance', ['校订论文']],
    ]);
  });

  it('keeps undated employers and projects in their own entries and closes explicit supplemental sections', () => {
    const rawText = [
      '林知远', '工作经历', '', '美团', '• 负责到店增长', '', '字节跳动', '• 负责推荐', '', 'Google', '• Supported Search',
      '项目经历', '', '推荐系统重构', '• 重构排序链路', '', '搜索排序', '• 上线实验',
      '技能证书', '• 护士执业证书', '证书', '• 主管护师资格证',
      '发表论文', '• 护理研究', '兴趣爱好', '• 合唱', '培训经历', '• 急救培训', '行业表彰', '• 业务能手',
    ].join('\n');
    const { document } = mapRawTextToResumeByRules({ rawText, fileName: 'resume.txt', sourceFormat: 'text' });
    expect(document.experience.map(({ company, bullets }) => [company, bullets[0].text])).toEqual([
      ['美团', '负责到店增长'], ['字节跳动', '负责推荐'], ['Google', 'Supported Search'],
    ]);
    expect(document.projects.map(({ name, bullets }) => [name, bullets[0].text])).toEqual([
      ['推荐系统重构', '重构排序链路'], ['搜索排序', '上线实验'],
    ]);
    expect(document.certifications).toEqual(['护士执业证书', '主管护师资格证']);
    expect(document.customSections.map(({ title, items }) => [title, items])).toEqual([
      ['发表论文', ['护理研究']], ['兴趣爱好', ['合唱']], ['培训经历', ['急救培训']], ['行业表彰', ['业务能手']],
    ]);
  });

  it.each(['技能证书', '职称证书', '所获证书', '证书'])('recognizes the standalone heading %s', (heading) => {
    const rawText = `林知远\n工作经历\n仁和医院\n• 负责查房\n${heading}\n• 护士执业证书`;
    const { document } = mapRawTextToResumeByRules({ rawText, fileName: 'resume.txt', sourceFormat: 'text' });
    expect(document.certifications).toEqual(['护士执业证书']);
    expect(document.experience[0].bullets.map(({ text }) => text)).toEqual(['负责查房']);
  });

  it.each(['十年工作经验', '十五年', '四年半', '半年', ...['临床', '护理', '教学', '研发', '财务', '法务', '工程']
    .map((field) => `5年${field}经验`)])('extracts work duration %s', (duration) => {
    const rawText = `林知远\n个人总结\n${duration}\n工作经历\n2021.01 - 2023.01 | 海湾医院 | 医师`;
    const { document } = mapRawTextToResumeByRules({ rawText, fileName: 'resume.txt', sourceFormat: 'text' });
    expect(document.basics.yearsOfExperience).toBe(duration);
  });

  it('warns for unsupported amount, count, multiplier, honor and custom-item facts but not grounded values', async () => {
    const source = { rawText: '林知远\n参与流程巡检并形成月度报告；召开１２次会议；支出编号 900。', fileName: 'resume.txt', sourceFormat: 'text' as const };
    const doc = await refineResumeWithByokParser({
      config, ...source, ruleBaseline: mapRawTextToResumeByRules(source),
      fetchImpl: async () => modelResponse({
        basics: { fullName: '林知远', summary: '管理预算 900 万元；召开 12 次会议' },
        experience: [{ company: '某机构', role: '顾问', bullets: ['统筹 36 人'] }],
        projects: [{ name: '巡检', bullets: ['处理量达到 5 倍'] }],
        education: [{ school: '某大学', honors: '连续 3 年获奖' }],
        customSections: [{ title: '志愿服务', items: ['服务 4,100 名居民', '累计支出 2 亿元'] }],
      }),
    });
    expect(doc.basics.summary).toContain('900 万元');
    const warnings = doc.importMeta?.warnings.filter((warning) => warning.includes('保真校验提示')).join('\n');
    for (const claim of ['900 万元', '36 人', '5 倍', '3 年', '4,100 名', '2 亿元']) {
      expect(warnings).toContain(claim);
    }
    expect(warnings).toContain('对照原文复核');
    expect(warnings).not.toContain('12 次');
  });

  it.each(['500 万美元', '500 万美金', '5M USD'])('flags unsupported currency %s and upgrades without flagging grounded claims', async (amount) => {
    const source = {
      rawText: '林知远\n销售额 500 万，服务 5M 用户；从业十二年；检查十人，服务三千户。\n曾获校级三等奖，曾获国家级二等奖。\n1 篇行业论文投稿中；已发表医学综述；持有护士执业证；正在备考一级建造师，尚未取得一级建造师资格。',
      fileName: 'resume.txt', sourceFormat: 'text' as const,
    };
    const doc = await refineResumeWithByokParser({
      config, ...source, ruleBaseline: mapRawTextToResumeByRules(source),
      fetchImpl: async () => modelResponse({
        basics: { fullName: '林知远', yearsOfExperience: '12 年', summary: `销售额 ${amount}；检查 10 人，服务 3000 户。` },
        certifications: ['持有一级建造师', '持有护士执业证'],
        education: [{ school: '海湾大学', honors: '国家级一等奖；国家级二等奖' }],
        customSections: [{ title: '发表论文', items: ['已发表 1 篇行业论文', '已发表医学综述'] }],
      }),
    });
    const warnings = doc.importMeta?.warnings.filter((warning) => warning.includes('保真校验提示')).join('\n');
    for (const claim of [amount, '持有一级建造师', '国家级一等奖', '已发表 1 篇行业论文']) expect(warnings).toContain(claim);
    for (const claim of ['12 年', '10 人', '3000 户', '国家级二等奖', '持有护士执业证', '已发表医学综述']) expect(warnings).not.toContain(claim);
  });
});

describe('P0 translation fidelity', () => {
  it.each([
    ['三级甲等医院', 'Class A Tertiary Hospital'],
    ['三级甲等医院', 'Grade III Class A Hospital'],
    ['三级甲等医院', 'Tier-3A Hospital'],
    ['三级乙等医院', 'Tertiary Class B Hospital'],
    ['二级甲等医院', 'Class A Secondary Hospital'],
    ['三甲', 'tertiary Grade-A hospital'],
    ['三甲', 'Grade A Tertiary Hospital'],
    ['三甲', 'top-tier Grade-A hospital'],
    ['三甲', 'Level 3 Grade A Hospital'],
    ['三甲', '3A hospital'],
    ['三甲综合医院', 'Class A tertiary general hospital'],
    ['三甲临床', 'Clinical practice in a tertiary Grade-A hospital'],
    ['二级乙等医院', 'Grade B Secondary Hospital'],
    ['二级乙等医院', 'Level II Grade B Hospital'],
    ['二甲附属医院', 'Grade A Secondary Affiliated Hospital'],
    ['一建', 'Grade 1 Constructor'],
    ['二建', 'Grade II Constructor'],
    ['一级建造师', 'First-Class Constructor'],
    ['一级注册建造师', 'Class-1 Registered Constructor'],
    ['二级结构工程师', 'Class II Structural Engineer'],
    ['二级教师', 'Second-Class Teacher'],
    ['一等奖学金', 'First-Class Scholarship'],
    ['特等奖', 'Grand Prize'],
    ['净利润率 3%、不良率 7%', 'NPL ratio 7%, net profit margin 3%'],
    ['净利润率与不良率分别为 3% 和 7%', 'NPL ratio 7% and net profit margin 3%'],
    ['净利润率受审计关注，转化率 7%', 'Conversion rate 7%'],
    ['由 480ms 降至 60ms', 'cut to 60ms from 480ms'],
    ['从 480 毫秒缩短至 60 毫秒', 'reduced to 60 ms from 480 ms'],
    ['工作十年', '10 years'],
    ['工作十年', 'Ten years'],
    ['从业十五年', '15 years'],
    ['两年半', '2.5 years'],
    ['担任小学三年级班主任', 'Served as a third-grade homeroom teacher'],
    ['注册会计师、教师资格证', 'Certified Public Accountant (CPA) and Certified Teacher'],
    ['半年', 'Half a year'],
    ['提供一对一支持，对接第三方平台', 'Provided 1-on-1 support and integrated a 3rd-party platform'],
    ['第一方平台提供 7x24 一对一服务', 'First-party platform offered 24/7 one-on-one assistance'],
    ['教师资格证', 'Teaching Certificate'],
    ['尚未取得注册会计师资格', 'Not yet certified as a public accountant'],
    ['营收 240 万', 'Revenue of CNY 2.4M'],
    ['营收 240 万', 'Revenue of 2.4 million'],
    ['已投稿', 'Submitted, not yet published'],
    ['备考注册会计师', 'Preparing for the Certified Public Accountant exam'],
    ['持有 CPA 证书', 'Holds CPA certification'],
    ['持有 CPA 证书', 'Certified Public Accountant (CPA)'],
    ['主治医师，持有医师资格证', 'Attending Physician, Licensed Physician'],
    ['主管护师', 'Nurse-in-Charge, Registered Nurse'],
    ['执业律师，通过司法考试', 'Licensed Lawyer, passed the National Judicial Examination'],
    ['高中数学教师资格', 'High School Mathematics Teaching Certificate'],
    ['负责降低广告 CPA 成本', 'Reduced advertising cost per acquisition'],
  ])('accepts equivalent facts: %s → %s', async (source, translation) => {
    const result = await translateSummary(source, translation);
    expect(result.overlay.basics?.summary).toBe(translation);
    expect(result.pendingBlockIds).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it.each([
    ['净利润率 3%、不良率 7%', 'Net profit margin 7%, NPL ratio 3%'],
    ['净利润率 3%、不良率 7%', 'NPL ratio 3%, net profit margin 7%'],
    ['净利润率 3%、不良率 7%', 'The NPL and net profit margin were 3% and 7%'],
    ['由 480ms 降至 60ms', 'cut to 480ms from 60ms'],
    ['由 480ms 降至 60ms，5% 流量', 'cut to 60ms from 480ms for 5% of traffic'],
    ['工作十年', '15 years'],
    ['续费率 3%、退单率 7%', 'Renewal rate 7%, cancellation rate 3%'],
    ['营收 240 万', 'Revenue of USD 2.4M'],
    ['营收 240 万', 'Revenue of $2.4M'],
    ['营收 240 万', 'Revenue of EUR 2.4M'],
    ['营收 240 万', 'Revenue of 2.4M GBP'],
    ['已投稿', 'Published'],
    ['在审', 'Accepted for publication'],
    ['1 篇一作论文在投中华护理杂志', 'Published 1 first-author paper in Chinese Journal of Nursing'],
    ['论文待发表', 'Published the paper'],
    ['论文返修', 'Published the paper'],
    ['执业医师尚未通过', 'Licensed Physician'],
    ['尚未取得注册会计师资格', 'CPA'],
    ['一级建造师（备考）', 'Licensed First-Class Constructor'],
    ['三级乙等医院', 'Class A Tertiary Hospital'],
    ['一级建造师', 'Second-Class Constructor'],
    ['一等奖学金', 'Second Prize'],
  ])('leaves changed facts pending: %s → %s', async (source, translation) => {
    const result = await translateSummary(source, translation);
    expect(result.overlay.basics?.summary).toBeUndefined();
    expect(result.pendingBlockIds).toEqual(['basics']);
    expect(result.warnings).toEqual([expect.stringMatching(/basics:.*pending review/)]);
  });

  it.each([
    ['注册会计师', 'Certified Constructor'],
    ['注册会计师', 'Certified Constructor, not a CPA'],
    ['注册会计师', 'Certified Constructor (CPA)'],
    ['注册会计师', 'Not a CPA'],
    ['注册会计师', 'Without a Certified Public Accountant qualification'],
    ['注册会计师', 'CPA and Licensed Physician'],
    ['注册会计师', 'CPA and Physician Assistant'],
    ['注册会计师', 'CPA and Registered Nurse'],
    ['注册会计师', 'CPA and Certified Teacher'],
    ['教师资格证', 'Licensed Physician'],
    ['护士执业证', 'Physician Assistant'],
    ['执业医师', 'Physician Assistant'],
    ['执业药师', 'Registered Nurse'],
    ['律师执业证', 'Certified Accountant'],
    ['持有 CPA 证书', 'Certified Constructor (CPA)'],
    ['负责降低广告 CPA 成本', 'Certified Public Accountant (CPA)'],
  ])('warns when a qualification changes identity: %s → %s', async (source, translation) => {
    const result = await translateSummary(source, translation);
    expect(result.translatedBlockIds).toEqual([]);
    expect(result.pendingBlockIds).toEqual(['basics']);
    expect(result.warnings).toEqual([expect.stringContaining('credential identity')]);
  });

  it('warns about an omitted block and throws a typed error for a wholly ambiguous reply', async () => {
    const { document: doc } = mapRawTextToResumeByRules({ rawText: '林知远', fileName: 'resume.txt', sourceFormat: 'text' });
    const incomplete = await translateResumeIncrementalWithByok({ config, doc, fetchImpl: async () => modelResponse({}) });
    expect(incomplete.pendingBlockIds).toEqual(['basics']);
    expect(incomplete.warnings).toEqual([expect.stringMatching(/basics:.*incomplete/)]);

    const fetchImpl = async () => Response.json({ choices: [{ message: {
      content: '{"basics":{"fullName":"Zhiyuan Lin"}} {"basics":{"fullName":"Z. Lin"}}',
    }, finish_reason: 'stop' }] });
    const translation = translateResumeToEnglishWithByok({ config, doc, fetchImpl });
    await expect(translation).rejects.toBeInstanceOf(ByokClientError);
    await expect(translation).rejects.toMatchObject({ code: 'INVALID_JSON' });
  });
});

describe('P0 delivery & BYOK', () => {
  it('uses the same industry aliases in the canvas and the ZIP’s OOXML, without leaking the originals', async () => {
    const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    doc.locale = 'zh-CN';
    doc.enTranslation = undefined;
    const names = ['新港医院（三级甲等）', '长林大学', '弘正律师事务所', '海天汽车制造有限公司', '新远贸易有限公司'];
    const aliases = ['某三甲医院 A', '某高校 B', '某专业服务机构 C', '某制造企业 D', '某知名企业 E'];
    doc.experience = names.map((company, index) => ({ ...doc.experience[0], id: `work-${index}`, company }));
    expect(maskDocumentForPrivacy(doc).experience.map(({ company }) => company)).toEqual(aliases);
    expect(maskDocumentForPrivacy({ ...doc, locale: 'en-US' }).experience[0].company).toBe('Tier-1 Hospital A');

    const { container } = render(React.createElement(ResumeSheetRenderer, { document: doc, privacyMask: true }));
    const preview = buildJobDeliveryPackPreview({
      currentDoc: doc, baselineDoc: { ...doc, experience: [] }, redacted: true, activeTemplateId: 'ats-standard',
      activeTemplateName: 'ATS 经典',
      audit: auditResumeDocument(doc), jdGap: analyzeJdGapWithMaster({ currentDoc: doc }),
    });
    const result = await exportJobDeliveryPackZip(preview, doc);
    const zip = await JSZip.loadAsync(await readResumeBlob(result.blob));
    const resumeFile = Object.values(zip.files).find((file) => file.name.endsWith('.docx'))!;
    const docx = await JSZip.loadAsync(await resumeFile.async('arraybuffer'));
    const xml = await docx.file('word/document.xml')!.async('string');
    for (const [index, alias] of aliases.entries()) {
      expect(container).toHaveTextContent(alias);
      expect(xml).toContain(alias);
      expect(xml).not.toContain(names[index]);
    }
    expect(preview.changeReceiptMarkdown).toContain('某三甲医院 A');
  });

  it.each(['海湾二甲人民医院', '海湾人民医院（二级甲等）', 'Bay Secondary Grade-A Hospital'])('redacts %s without erasing secondary Class A rank', (name) => {
    expect(maskEmployerName(name, 0, 'zh-CN')).toBe('某二甲医院 A');
    expect(maskEmployerName(name, 1, 'en-US')).toBe('Class A Secondary Hospital B');
  });

  it('rejects competing models’ JSON candidates across all envelope combinations but accepts one validated object', () => {
    const first = '{"result":1}';
    const second = '{"result":2}';
    const fenced = (json: string) => `\`\`\`json\n${json}\n\`\`\``;
    const validate = (object: Record<string, unknown>) => object.result === 2;
    for (const raw of [`${first}\n${fenced(second)}`, `${fenced(first)}\n${second}`, `${fenced(first)}\n${fenced(second)}`]) {
      expect(extractBalancedJsonObject(raw)).toBeNull();
      expect(extractBalancedJsonObject(raw, { validate: (object) => typeof object.result === 'number' })).toBeNull();
      expect(extractBalancedJsonObject(raw, { validate })).toEqual({ result: 2 });
    }
    expect(extractBalancedJsonObject(`<think>${first}</think>\nResult:\n${fenced(second)}`)).toEqual({ result: 2 });
    expect(extractBalancedJsonObject(fenced(JSON.stringify({ literal: '``` is text' })))).toEqual({ literal: '``` is text' });
  });

  it.each([
    '<think>User wrote "50% improvement\nDraft: {"summary": "LEAKED_2"} "</think>',
    '<think>{"summary": "LEAKED_THOUGHT_DRAFT"} "unclosed quote</think>',
    '  <THOUGHT>{"summary": "LEAKED"} "unclosed quote</ThOuGhT><think>"unclosed</think>',
  ])('ignores malformed reasoning quotes and preserves tags inside the actual JSON', (prefix) => {
    expect(extractBalancedJsonObject(`${prefix}{"summary":\n"REAL_2", "literal":"see <think>...</think>"}`))
      .toEqual({ summary: 'REAL_2', literal: 'see <think>...</think>' });
  });

  it.each(['</think>', '</ThOuGhT>'])('excludes prefilled reasoning before %s despite unclosed quotes', (close) => {
    const raw = `User wrote "50% improvement\nDraft: {"summary": "LEAKED_ORPHAN"} "${close}{"summary":\n"REAL_ORPHAN", "literal":"</think>"}`;
    expect(extractBalancedJsonObject(raw)).toEqual({ summary: 'REAL_ORPHAN', literal: '</think>' });
  });

  it('retains a JSON string containing a literal closing tag even with prefatory prose', () => {
    expect(extractBalancedJsonObject('Result: {"literal": "see </think> in text"}'))
      .toEqual({ literal: 'see </think> in text' });
  });
});

describe('P0 Studio one-page fitting', () => {
  function mockOverflowingSheet() {
    const measure = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.id === 'resume-a4-sheet') return new DOMRect(0, 0, 794, 1300);
      if (this.classList.contains('a4-mm-ruler')) return new DOMRect(0, 0, 794, 1122);
      return measure.call(this);
    });
  }

  it.each(['probe failure', 'final pagination failure', 'success'])('persists a new compaction only after one physical page: %s', async (outcome) => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/#/studio');
    const original = { ...DEFAULT_RESUME_DOCUMENT, layout: { ...DEFAULT_RESUME_DOCUMENT.layout, compactLevel: 37 } };
    expect(saveActiveResume(original).ok).toBe(true);
    mockOverflowingSheet();
    const fitted = outcome !== 'probe failure';
    const success = outcome === 'success';
    vi.spyOn(onePageFitter, 'fitSheetToOnePageDom').mockImplementation((_, __, applyLevel) => {
      applyLevel(100);
      return { compactLevel: 100, fitted, reachedReadabilityFloor: !fitted, remainingOverflowPx: fitted ? 0 : 70, iterations: 7 };
    });
    const converge = vi.spyOn(pageCanvas, 'convergeSheetElasticAndPagination');
    if (success) converge.mockReturnValue({
      expandLevel: 0, clampedSparseDraft: false, balancedDualColumn: false,
      metrics: { measured: true, pageHeightPx: 1122, contentHeightPx: 1120,
        actualPageCount: 1, actualFillPercent: 99, overflowMm: 0, pxPerMm: 3.78 },
    });
    const view = render(React.createElement(React.Fragment, null, React.createElement(App), React.createElement(Toaster, { duration: Infinity })));
    const toolbar = within(screen.getByTestId('preview-stage-toolbar'));
    const fit = await toolbar.findByRole('button', { name: '一键压至一页' });
    const sheet = document.getElementById('resume-a4-sheet')!;
    const initialFontSize = sheet.style.getPropertyValue('--rs-fs-body');
    await act(async () => { fireEvent.click(fit); });
    expect(await screen.findByText(success ? /已智能压缩至 1 页/ : /建议精简部分文案或改为两页/)).toBeInTheDocument();
    const expected = success ? 100 : 37;
    expect(sheet).toHaveAttribute('data-compact-level', String(expected));
    expect(sheet.style.getPropertyValue('--rs-compact-level')).toBe(String(expected));
    if (outcome === 'final pagination failure') {
      expect(converge.mock.calls.map(([, context]) => context.layout.compactLevel)).toEqual([100, 37]);
      expect(sheet.style.getPropertyValue('--rs-fs-body')).toBe(initialFontSize);
    }
    view.unmount();
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.layout.compactLevel).toBe(expected);
  });

  it('publishes a successful fit without overwriting a newer body edit', async () => {
    window.history.replaceState(null, '', '/#/studio');
    const original = { ...DEFAULT_RESUME_DOCUMENT, layout: { ...DEFAULT_RESUME_DOCUMENT.layout, compactLevel: 37 } };
    expect(saveActiveResume(original).ok).toBe(true);
    mockOverflowingSheet();
    vi.spyOn(onePageFitter, 'fitSheetToOnePageDom').mockReturnValue({
      compactLevel: 100, fitted: true, reachedReadabilityFloor: false, remainingOverflowPx: 0, iterations: 7,
    });
    render(React.createElement(App));
    const toolbar = within(screen.getByTestId('preview-stage-toolbar'));
    const fit = await toolbar.findByRole('button', { name: '一键压至一页' });
    fireEvent.click(screen.getByRole('button', { name: '基础' }));
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    await act(async () => { fireEvent.click(fit); });
    await act(async () => {
      fireEvent.change(screen.getByDisplayValue(original.basics.fullName), { target: { value: '最新简历正文' } });
    });
    const converge = vi.spyOn(pageCanvas, 'convergeSheetElasticAndPagination').mockReturnValue({
      expandLevel: 0, clampedSparseDraft: false, balancedDualColumn: false,
      metrics: { measured: true, pageHeightPx: 1122, contentHeightPx: 1120,
        actualPageCount: 1, actualFillPercent: 99, overflowMm: 0, pxPerMm: 3.78 },
    });
    act(() => vi.advanceTimersToNextFrame());
    expect(converge).toHaveBeenCalledTimes(1);
    const sheet = document.getElementById('resume-a4-sheet')!;
    expect(sheet).toHaveTextContent('最新简历正文');
    expect(sheet.style.getPropertyValue('--rs-compact-level')).toBe('100');
  });

  it('skips the queued fit and rollback after the layout changes', async () => {
    window.history.replaceState(null, '', '/#/studio');
    const original = { ...DEFAULT_RESUME_DOCUMENT, layout: { ...DEFAULT_RESUME_DOCUMENT.layout, compactLevel: 37, fontScale: 'md' as const } };
    expect(saveActiveResume(original).ok).toBe(true);
    mockOverflowingSheet();
    vi.spyOn(onePageFitter, 'fitSheetToOnePageDom').mockReturnValue({
      compactLevel: 100, fitted: true, reachedReadabilityFloor: false, remainingOverflowPx: 0, iterations: 7,
    });
    render(React.createElement(App));
    fireEvent.click(screen.getByRole('radio', { name: /模板与精排/ }));
    fireEvent.click(await screen.findByRole('tab', { name: '版式、色板与字体微调' }));
    const larger = within(screen.getByRole('radiogroup', { name: '正文字号阶梯' })).getByRole('radio', { name: '大' });
    const fit = await within(screen.getByTestId('preview-stage-toolbar')).findByRole('button', { name: '一键压至一页' });
    const sheet = document.getElementById('resume-a4-sheet')!;
    const originalFont = sheet.style.getPropertyValue('--rs-fs-body');
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    await act(async () => { fireEvent.click(fit); });
    await act(async () => { fireEvent.click(larger); });
    expect(larger).toBeChecked();
    const newFont = sheet.style.getPropertyValue('--rs-fs-body');
    expect(newFont).not.toBe(originalFont);
    const converge = vi.spyOn(pageCanvas, 'convergeSheetElasticAndPagination');
    act(() => vi.advanceTimersToNextFrame());
    expect(converge).not.toHaveBeenCalled();
    expect(sheet.style.getPropertyValue('--rs-fs-body')).toBe(newFont);
  });

  it('cancels fitting on a document switch and clears the new document’s busy state', async () => {
    window.history.replaceState(null, '', '/#/studio');
    const original = { ...DEFAULT_RESUME_DOCUMENT, layout: { ...DEFAULT_RESUME_DOCUMENT.layout, compactLevel: 37 } };
    const other = { ...original, id: 'other-fit-resume', title: '另一份简历', layout: { ...original.layout, compactLevel: 20 } };
    ensureDefaultMasterIndex(original);
    expect(saveResumeDocumentById(other.id, other, { role: 'tailored', parentId: original.id }).ok).toBe(true);
    mockOverflowingSheet();
    const probe = vi.spyOn(onePageFitter, 'fitSheetToOnePageDom').mockReturnValue({
      compactLevel: 100, fitted: true, reachedReadabilityFloor: false, remainingOverflowPx: 0, iterations: 7,
    });
    render(React.createElement(App));
    const toolbar = within(screen.getByTestId('preview-stage-toolbar'));
    const fit = await toolbar.findByRole('button', { name: '一键压至一页' });
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    await act(async () => { fireEvent.click(fit); });
    expect(probe).toHaveBeenCalledTimes(1);
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: /多岗与简历库/ })); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '快速切换至 另一份简历' })); });
    const sheet = document.getElementById('resume-a4-sheet')!;
    expect(sheet).toHaveAttribute('data-doc-id', other.id);
    expect(toolbar.getByRole('button', { name: '一键压至一页' })).toBeEnabled();
    act(() => vi.advanceTimersToNextFrame());
    expect(sheet.style.getPropertyValue('--rs-compact-level')).toBe('20');
  });
});
