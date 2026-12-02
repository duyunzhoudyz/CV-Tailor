import React from 'react';
import JSZip from 'jszip';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { DEFAULT_BYOK_CONFIG, type ByokConfig } from '../byok/byokClient';
import { extractBalancedJsonObject } from '../byok/jsonExtractor';
import { Toaster, toast } from '../components/base/toast/toast';
import { translateResumeIncrementalWithByok } from '../core/bilingualTranslator';
import { refineResumeWithByokParser } from '../core/documentParser/aiResumeMapper';
import { readResumeBlob } from '../core/documentParser/fileSniffer';
import { mapRawTextToResumeByRules } from '../core/documentParser/ruleResumeMapper';
import { maskDocumentForPrivacy } from '../core/importExport';
import { buildJobDeliveryPackPreview, exportJobDeliveryPackZip } from '../core/jobDeliveryPack';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';
import { loadActiveResume, saveActiveResume } from '../core/storageRepository';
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
});

describe('P0 translation fidelity', () => {
  it.each([
    ['三级甲等医院', 'Class A Tertiary Hospital'],
    ['三级甲等医院', 'Grade III Class A Hospital'],
    ['三级甲等医院', 'Tier-3A Hospital'],
    ['三级乙等医院', 'Tertiary Class B Hospital'],
    ['二级甲等医院', 'Class A Secondary Hospital'],
    ['一级建造师', 'First-Class Constructor'],
    ['一级注册建造师', 'Class-1 Registered Constructor'],
    ['二级结构工程师', 'Class II Structural Engineer'],
    ['二级教师', 'Second-Class Teacher'],
    ['一等奖学金', 'First-Class Scholarship'],
    ['特等奖', 'Grand Prize'],
    ['净利润率 3%、不良率 7%', 'NPL ratio 7%, net profit margin 3%'],
    ['营收 240 万', 'Revenue of CNY 2.4M'],
    ['营收 240 万', 'Revenue of 2.4 million'],
    ['已投稿', 'Submitted, not yet published'],
    ['备考注册会计师', 'Preparing for the Certified Public Accountant exam'],
  ])('accepts equivalent facts: %s → %s', async (source, translation) => {
    const result = await translateSummary(source, translation);
    expect(result.overlay.basics?.summary).toBe(translation);
    expect(result.pendingBlockIds).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it.each([
    ['净利润率 3%、不良率 7%', 'Net profit margin 7%, NPL ratio 3%'],
    ['净利润率 3%、不良率 7%', 'NPL ratio 3%, net profit margin 7%'],
    ['续费率 3%、退单率 7%', 'Renewal rate 7%, cancellation rate 3%'],
    ['营收 240 万', 'Revenue of USD 2.4M'],
    ['营收 240 万', 'Revenue of $2.4M'],
    ['营收 240 万', 'Revenue of EUR 2.4M'],
    ['营收 240 万', 'Revenue of 2.4M GBP'],
    ['已投稿', 'Published'],
    ['在审', 'Accepted for publication'],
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
});

describe('P0 Studio one-page fitting', () => {
  it.each(['probe failure', 'final pagination failure', 'success'])('persists a new compaction only after one physical page: %s', async (outcome) => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState(null, '', '/#/studio');
    const original = { ...DEFAULT_RESUME_DOCUMENT, layout: { ...DEFAULT_RESUME_DOCUMENT.layout, compactLevel: 37 } };
    expect(saveActiveResume(original).ok).toBe(true);
    const measure = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.id === 'resume-a4-sheet') return new DOMRect(0, 0, 794, 1300);
      if (this.classList.contains('a4-mm-ruler')) return new DOMRect(0, 0, 794, 1122);
      return measure.call(this);
    });
    const fitted = outcome !== 'probe failure';
    const success = outcome === 'success';
    vi.spyOn(onePageFitter, 'fitSheetToOnePageDom').mockImplementation((_, __, applyLevel) => {
      applyLevel(100);
      return { compactLevel: 100, fitted, reachedReadabilityFloor: !fitted, remainingOverflowPx: fitted ? 0 : 70, iterations: 7 };
    });
    vi.spyOn(pageCanvas, 'convergeSheetElasticAndPagination').mockReturnValue({
      expandLevel: 0, clampedSparseDraft: false, balancedDualColumn: false,
      metrics: { measured: true, pageHeightPx: 1122, contentHeightPx: success ? 1120 : 1300,
        actualPageCount: success ? 1 : 2, actualFillPercent: success ? 99 : 116, overflowMm: success ? 0 : 47, pxPerMm: 3.78 },
    });
    const view = render(React.createElement(React.Fragment, null, React.createElement(App), React.createElement(Toaster, { duration: Infinity })));
    const toolbar = within(screen.getByTestId('preview-stage-toolbar'));
    const fit = await toolbar.findByRole('button', { name: '一键压至一页' });
    await act(async () => { fireEvent.click(fit); });
    expect(await screen.findByText(success ? /已智能压缩至 1 页/ : /建议精简部分文案或改为两页/)).toBeInTheDocument();
    const expected = success ? 100 : 37;
    expect(document.getElementById('resume-a4-sheet')).toHaveAttribute('data-compact-level', String(expected));
    view.unmount();
    expect(loadActiveResume(DEFAULT_RESUME_DOCUMENT, { heal: false }).doc.layout.compactLevel).toBe(expected);
  });
});
