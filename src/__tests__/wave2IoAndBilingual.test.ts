import React from 'react';
import JSZip from 'jszip';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnglishTranslationModal } from '@/components/EnglishTranslationModal';
import { ResumeImportModal } from '@/components/ResumeImportModal';
import { SkillsEducationSection } from '@/components/editor/SkillsEducationSection';
import { DEFAULT_BYOK_CONFIG, type ByokConfig } from '@/byok/byokClient';
import { getEnglishTranslationStatus, pruneTranslationOrphans, translateResumeIncrementalWithByok } from '@/core/bilingualTranslator';
import { parseResumeFile, parseResumeRawText } from '@/core/documentParser';
import { extractDocxResume } from '@/core/documentParser/docxExtractor';
import { readResumeBlob } from '@/core/documentParser/fileSniffer';
import { reconstructPageReadingOrder, type PositionedTextSpan } from '@/core/documentParser/layoutOrder';
import { extractPdfResume } from '@/core/documentParser/pdfExtractor';
import { extractContactAnchors, mapRawTextToResumeByRules } from '@/core/documentParser/ruleResumeMapper';
import { exportAuditReportToMarkdown, exportToDocxBlob, exportToMarkdown, importFromJsonPayload } from '@/core/importExport';
import { buildJobDeliveryPackPreview, exportJobDeliveryPackZip } from '@/core/jobDeliveryPack';
import type { ResumeDocument } from '@/core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '@/core/sampleResumes';
import { diffResumeDocuments } from '@/core/versionDiff';
import { analyzeJdGapWithMaster } from '@/methodology/jdGapAnalyzer';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';

const { getDocument } = vi.hoisted(() => ({ getDocument: vi.fn() }));
vi.mock('pdfjs-dist', () => ({ getDocument, GlobalWorkerOptions: {} }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const config: ByokConfig = {
  ...DEFAULT_BYOK_CONFIG, presetId: 'openai-gateway', protocol: 'openai-compatible',
  baseUrl: 'https://api.1keyapi.com/v1', apiKey: 'sk-test-translation', model: 'deepseek-flash',
};

function emptyDoc(): ResumeDocument {
  const doc = structuredClone(DEFAULT_RESUME_DOCUMENT);
  return {
    ...doc, targetRole: '', targetJd: '', basics: { ...doc.basics, fullName: '林知远', headline: '', location: '', yearsOfExperience: '', summary: '' },
    experience: [], projects: [], education: [], skills: [], certifications: [], customSections: [], enTranslation: undefined,
  };
}

function reply(basics: NonNullable<ResumeDocument['enTranslation']>['basics']) {
  return Response.json({ choices: [{ message: { content: JSON.stringify({ basics }) }, finish_reason: 'stop' }] });
}

function pdfFile() {
  return new File(['%PDF-wave2'], 'resume.pdf', { type: 'application/pdf' });
}

function mockPdf(pages: Array<{
  getViewport: () => { width: number; height: number };
  streamTextContent: () => ReadableStream<{ items: unknown[] }>;
}>) {
  const render = vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() }));
  const destroy = vi.fn().mockResolvedValue(undefined);
  getDocument.mockReturnValue({
    promise: Promise.resolve({
      numPages: pages.length,
      getPage: async (n: number) => ({ ...pages[n - 1], render, getAnnotations: async () => [] }),
    }),
    destroy,
  });
  return { render, destroy };
}

function pdfPage(width: number, height: number, items: unknown[] = []) {
  return {
    getViewport: () => ({ width, height }),
    streamTextContent: () => new ReadableStream<{ items: unknown[] }>({
      start(stream) { stream.enqueue({ items }); stream.close(); },
    }),
  };
}

function sidebarColumn(content: string[], x: number, width: number): PositionedTextSpan[] {
  return content.map((str, index) => ({ str, x, width, y: 65 + index * 30, height: 10, fontSize: index === 0 && x < 50 ? 20 : 10 }));
}

async function docxWithBody(body: string): Promise<File> {
  const zip = await JSZip.loadAsync(await readResumeBlob(await exportToDocxBlob(emptyDoc())));
  zip.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`);
  return new File([await zip.generateAsync({ type: 'arraybuffer' })], 'fixture.docx');
}

function docxCell(...paragraphs: string[]): string {
  return `<w:tc>${paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('')}</w:tc>`;
}

const numberedBullet = '统筹 2023-2025 架构演进';
const pastedResume = `林知远\n+1-415-555-0199\nPlatform Engineer\n工作经历\n2020.01 - 2022.12 | 星云科技 | 工程师\n1、${numberedBullet}`;

describe('Wave 2 document import', () => {
  it('puts a 22% left sidebar candidate and contact above main-column section headings', () => {
    const spans = [
      ...sidebarColumn(['林知远', 'lin@example.test', '+1-415-555-0199', '专业技能', '编程：TypeScript、React', '工具：Vite'], 12, 114),
      ...sidebarColumn(['工作经历', '2020.01 - 2022.12 | 星云科技 | 工程师', '1、统筹 2023-2025 架构演进', '2．维护核心服务', '3. 增强监控覆盖', '4、完成交付'], 151, 410),
    ];
    const layout = reconstructPageReadingOrder(spans, 600, 800);
    expect(layout.isTwoColumn).toBe(true);
    expect(layout.lines.slice(0, 4)).toEqual(['林知远', 'lin@example.test', '+1-415-555-0199', '工作经历']);
    const { document } = mapRawTextToResumeByRules({ rawText: layout.lines.join('\n'), sourceFormat: 'pdf', fileName: 'sidebar.pdf' });
    expect(document.basics).toMatchObject({ fullName: '林知远', email: 'lin@example.test', phone: '+1-415-555-0199' });
    expect(document.experience.map((entry) => entry.bullets.map((b) => b.text))).toEqual([
      [numberedBullet, '维护核心服务', '增强监控覆盖', '完成交付'],
    ]);
  });

  it.each(['工作经历', 'Work Experience', '个人优势 · Summary', '联系方式：'])(
    'keeps a large sidebar section header %s and its following lines in the sidebar', (heading) => {
      const left = [heading, 'lin@example.test', '就职于星云科技', '维护内部平台', '带教新人', '维护文档'];
      const right = ['教育背景', '2016.09 - 2020.06 | 海湾大学 | 本科', '修读计算机科学', '主攻云计算', '参加科创竞赛', '校内实践'];
      const layout = reconstructPageReadingOrder([...sidebarColumn(left, 12, 114), ...sidebarColumn(right, 151, 410)], 600, 800);
      expect(layout.isTwoColumn).toBe(true);
      expect(layout.lines).toEqual([...right, '', ...left]);
    },
  );

  it('keeps an international number out of the headline and accepts common country codes', async () => {
    for (const phone of ['+852 9123 4567', '+44 20 7946 0958', '+86 138 1234 5678', '+886 912 345 678', '+853 6123 4567']) {
      expect(extractContactAnchors(phone).phone).toBe(phone.replaceAll(' ', '-'));
    }
    const { document } = await parseResumeRawText({ rawText: pastedResume });
    expect(document.basics).toMatchObject({ phone: '+1-415-555-0199', headline: 'Platform Engineer' });
    expect(document.experience).toHaveLength(1);
    expect(document.experience[0].bullets[0].text).toBe(numberedBullet);
  });

  it('reads columns vertically across rows in a real two-column DOCX layout table', async () => {
    const file = await docxWithBody(`
      <w:p><w:r><w:t>林知远</w:t></w:r></w:p>
      <w:tbl><w:tblPr/><w:tblGrid><w:gridCol/><w:gridCol/></w:tblGrid>
        <w:tr>${docxCell('工作经历', '2020.01 - 2022.12 | 星云科技 | 工程师')}${docxCell('个人优势', '拥有跨团队交付经验')}</w:tr>
        <w:tr>${docxCell('1、负责核心服务')}${docxCell('持续维护文档')}</w:tr>
      </w:tbl>
    `);
    const extracted = await extractDocxResume(file);
    expect(extracted.rawText).toBe('林知远\n工作经历\n2020.01 - 2022.12 | 星云科技 | 工程师\n1、负责核心服务\n\n个人优势\n拥有跨团队交付经验\n持续维护文档');
    const { document } = mapRawTextToResumeByRules({ rawText: extracted.rawText, sourceFormat: 'docx', fileName: file.name });
    expect(document.experience[0].bullets[0].text).toBe('负责核心服务');
    expect(document.basics.summary).toContain('拥有跨团队交付经验');
  });

  it.each([2, 3])('keeps a %i-column ordinary information table paired by row despite a long value', async (columns) => {
    const long = '负责协作和交付工作。'.repeat(8);
    const values = [['简介', long, '研发部'], ['邮箱', 'lin@example.test', '企业邮箱'], ['姓名', '林知远', '候选人']]
      .map((row) => row.slice(0, columns));
    const file = await docxWithBody(`<w:tbl><w:tblGrid>${'<w:gridCol/>'.repeat(columns)}</w:tblGrid>
      ${values.map((row) => `<w:tr>${row.map((value) => docxCell(value)).join('')}</w:tr>`).join('')}
    </w:tbl>`);
    expect((await extractDocxResume(file)).rawText).toBe(values.map((row) => row.join('\t')).join('\n'));
  });

  it('reads a table vertically when most rows have multiline text in parallel cells', async () => {
    const file = await docxWithBody(`<w:tbl><w:tblGrid><w:gridCol/><w:gridCol/></w:tblGrid>
      <w:tr>${docxCell('左上甲', '左上乙')}${docxCell('右上甲', '右上乙')}</w:tr>
      <w:tr>${docxCell('左中甲', '左中乙')}${docxCell('右中甲', '右中乙')}</w:tr>
      <w:tr>${docxCell('左下')}${docxCell('右下')}</w:tr>
    </w:tbl>`);
    expect((await extractDocxResume(file)).rawText).toBe('左上甲\n左上乙\n左中甲\n左中乙\n左下\n\n右上甲\n右上乙\n右中甲\n右中乙\n右下');
  });

  it('rejects cumulative PDF, DOCX, native and open JSON, and TXT bodies with the same error before BYOK', async () => {
    const doc = emptyDoc();
    const long = '正文。'.repeat(33_334);
    const fetchImpl = vi.fn();
    vi.stubGlobal('fetch', fetchImpl);
    const parse = (file: File) => parseResumeFile({ file, fallbackBase: doc, byokConfig: config, useAiRefinement: true });
    const item = { str: long.slice(0, long.length / 2), transform: [10, 0, 0, 10, 30, 690], width: 400, height: 10 };
    const pdf = mockPdf([pdfPage(600, 800, [item]), pdfPage(600, 800, [item]), pdfPage(600, 800)]);
    const docx = await docxWithBody(`<w:p><w:r><w:t>${item.str}</w:t></w:r></w:p>`.repeat(2));
    const native = new File([JSON.stringify({ ...doc, unmappedNotes: long })], 'native.json');
    const standard = new File([JSON.stringify({ basics: { name: '林知远' }, work: [
      { name: '星云科技', highlights: [item.str, item.str] },
    ] })], 'standard.json');
    for (const file of [pdfFile(), docx, native, standard, new File([long], 'resume.txt')]) {
      await expect(parse(file), file.name).rejects.toMatchObject({ code: 'TEXT_TOO_LONG', message: '简历文本超过 100000 字。' });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(pdf.render).not.toHaveBeenCalled();
    expect(pdf.destroy).toHaveBeenCalledOnce();
  });

  it('ignores embedded JSON photos but rejects dense text structures even below the character budget', async () => {
    const doc = emptyDoc();
    const json = (data: unknown) => new File([JSON.stringify(data)], 'resume.json');
    const parse = (file: File) => parseResumeFile({ file, fallbackBase: doc });
    const photo = `data:image/png;base64,${'A'.repeat(100_001)}`;
    const imported = await parse(json({ basics: { name: '林知远', image: photo, summary: '平台工程师' } }));
    expect(imported.document.basics).toMatchObject({ fullName: '林知远', summary: '平台工程师' });
    const densePage = pdfPage(600, 800, Array(10_001).fill({ type: 'beginMarkedContent' }));
    const pdf = mockPdf([densePage, densePage]);
    for (const file of [pdfFile(), json({ basics: { name: '林知远' }, skills: [{ keywords: Array(20_001).fill('x') }] }),
      new File(['行\n'.repeat(20_000), '末行'], 'dense.txt')]) {
      await expect(parse(file)).rejects.toMatchObject({ code: 'TEXT_TOO_LONG', message: '简历文本结构超过 20000 项。' });
    }
    expect(pdf.destroy).toHaveBeenCalledOnce();
  });

  it('rejects oversized inputs with recoverable codes before rasterizing or mapping them', async () => {
    await expect(parseResumeRawText({ rawText: 'a'.repeat(100_001) })).rejects.toMatchObject({ code: 'TEXT_TOO_LONG' });
    const dense = mockPdf([pdfPage(600, 800, Array(20_001).fill({ type: 'beginMarkedContent' }))]);
    await expect(extractPdfResume(pdfFile())).rejects.toMatchObject({ code: 'PDF_TEXT_ITEMS' });
    expect(dense.destroy).toHaveBeenCalledOnce();
    const oversized = mockPdf([pdfPage(3000, 3000)]);
    await expect(extractPdfResume(pdfFile(), { renderImagesForVision: true })).rejects.toMatchObject({ code: 'PDF_PAGE_PIXELS' });
    expect(oversized.render).not.toHaveBeenCalled();

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,aW1hZ2U=');
    const wide = mockPdf(Array.from({ length: 4 }, () => pdfPage(2600, 2600)));
    await expect(extractPdfResume(pdfFile(), { renderImagesForVision: true })).rejects.toMatchObject({ code: 'PDF_TOTAL_PIXELS' });
    expect(wide.render).toHaveBeenCalledTimes(2);
    expect(wide.destroy).toHaveBeenCalledOnce();
  });

  it('cancels PDF loading even when the worker never resolves its loading promise', async () => {
    const controller = new AbortController();
    const destroy = vi.fn().mockResolvedValue(undefined);
    getDocument.mockImplementationOnce(() => ({ promise: new Promise(() => {}), destroy }));
    getDocument.mockClear();
    const pending = extractPdfResume(pdfFile(), { signal: controller.signal });
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await waitFor(() => expect(getDocument).toHaveBeenCalledOnce());
    controller.abort();
    await rejected;
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('aborts an in-flight AI parse on tab switch without showing a stale result or error', async () => {
    const user = userEvent.setup();
    let requestSignal: AbortSignal | null | undefined;
    vi.stubGlobal('fetch', vi.fn<typeof fetch>((_, options) => {
      requestSignal = options?.signal;
      return new Promise((_, reject) => requestSignal!.addEventListener('abort', () => reject(requestSignal!.reason), { once: true }));
    }));
    render(React.createElement(ResumeImportModal, {
      isOpen: true, fallbackDoc: emptyDoc(), byokConfig: config, onClose: vi.fn(), onConfirmImport: vi.fn(),
    }));
    await user.click(screen.getByRole('tab', { name: '粘贴文本' }));
    fireEvent.change(screen.getByLabelText('粘贴老简历原始文本'), { target: { value: pastedResume } });
    await user.click(screen.getByRole('button', { name: '解析并生成诊断报告' }));
    await waitFor(() => expect(requestSignal?.aborted).toBe(false));
    await user.click(screen.getByRole('tab', { name: /上传文件/ }));
    await waitFor(() => expect(requestSignal?.aborted).toBe(true));
    expect(screen.queryByText(/老简历初诊完成/)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('Wave 2 bilingual sync', () => {
  it.each(['CNY 5M', 'RMB 5m', '5m'])('accepts first prize, from scratch, and a matching magnitude written as %s', async (amount) => {
    const doc = emptyDoc();
    doc.basics.summary = '获一等奖，从 0 到 1 建立平台，营收破五百万，累计服务 2 千万用户，处理 3 十亿事件。';
    const summary = `Won First Prize, built the platform from scratch, surpassed ${amount} in revenue, served 20 million users, and processed 3 billion events.`;
    const result = await translateResumeIncrementalWithByok({
      config, doc, fetchImpl: async () => reply({ fullName: 'Zhiyuan Lin', summary }),
    });
    expect(result.overlay.basics?.summary).toBe(summary);
    expect(result.warnings).toEqual([]);
  });

  it('reports the block and retains its old translation when numeric facts change', async () => {
    const doc = emptyDoc();
    doc.basics.summary = '营收破五百万美元';
    doc.enTranslation = { basics: { fullName: 'Zhiyuan Lin', summary: 'Surpassed $5M in revenue.' } };
    const result = await translateResumeIncrementalWithByok({
      config, doc, forceAll: true, fetchImpl: async () => reply({ fullName: 'Zhiyuan Lin', summary: 'Surpassed $6M in revenue.' }),
    });
    expect(result.overlay.basics?.summary).toBe('Surpassed $5M in revenue.');
    expect(result.pendingBlockIds).toContain('basics');
    expect(result.warnings).toEqual([expect.stringMatching(/basics:.*numeric values or units/)]);
  });

  it.each([
    ['获一等奖', 'Won 1 award.'],
    ['累计服务 2 千万用户', 'Generated $20M.'],
    ['融资五百万，累计服务 2 千万用户', 'Raised $5M and generated $20M.'],
    ['指标从0到1%', 'Built the metric from scratch.'],
    ['处理量从0到1万次', 'Built the service from scratch.'],
    ['延时从0到1ms', 'Started measuring from scratch.'],
    ['处理量从0到1次', 'Built the service from scratch.'],
  ])('rejects loss or invention of numeric facts: %s → %s', async (source, summary) => {
    const doc = emptyDoc();
    doc.basics.summary = source;
    const result = await translateResumeIncrementalWithByok({ config, doc, fetchImpl: async () => reply({ fullName: 'Zhiyuan Lin', summary }) });
    expect(result.pendingBlockIds).toEqual(['basics']);
    expect(result.overlay.basics?.summary).toBeUndefined();
  });

  it('retains official employer and job title glossary entries and applies only validated whole-field matches', async () => {
    const doc = emptyDoc();
    doc.basics.headline = '首席工程师';
    doc.experience = [{ ...DEFAULT_RESUME_DOCUMENT.experience[0], company: '星云科技', role: '首席工程师',
      location: '', department: '', techStack: [], bullets: [] }];
    doc.enTranslation = { glossary: { '星\u200b云科技': 'Nebula Technologies', 首席工程师: 'Principal Engineer',
      云科技: 'Partial Employer', 林知远: 'Not a person alias', '版本2': 'Version 3', '过长': 'x'.repeat(121) } };
    const model = vi.fn<typeof fetch>(async () => {
      const content = JSON.stringify({ basics: { fullName: 'Zhiyuan Lin', headline: 'Engineer' },
        experience: [{ id: doc.experience[0].id, company: 'Nebula', role: 'Engineer' }] });
      return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
    });
    const result = await translateResumeIncrementalWithByok({ config, doc, fetchImpl: model });
    expect(result.overlay.glossary).toEqual({ 星云科技: 'Nebula Technologies', 首席工程师: 'Principal Engineer',
      云科技: 'Partial Employer', 林知远: 'Not a person alias', '版本2': 'Version 3' });
    expect(result.overlay.basics).toMatchObject({ fullName: 'Zhiyuan Lin', headline: 'Principal Engineer' });
    expect(result.overlay.experience?.[doc.experience[0].id]).toMatchObject({ company: 'Nebula Technologies', role: 'Principal Engineer' });
    const prompt = JSON.parse(String(model.mock.calls[0][1]?.body)).messages[1].content;
    expect(prompt).not.toMatch(/Nebula Technologies|Principal Engineer|Partial Employer|Not a person alias|Version 3/);
  });

  it('preserves a published shard and the latest glossary, and skips all remaining requests after a glossary edit', async () => {
    const doc = emptyDoc();
    doc.skills = Array.from({ length: 13 }, (_, index) => ({ id: `skill-${index}`, category: '技能', items: ['平台'] }));
    doc.enTranslation = { glossary: { 平台: 'Platform' } };
    let current = doc;
    const onChunkCommitted = vi.fn();
    const model = vi.fn<typeof fetch>().mockResolvedValueOnce(reply({ fullName: 'Zhiyuan Lin' })).mockImplementationOnce(async () => {
      current = { ...current, enTranslation: { ...current.enTranslation, glossary: { 平台: 'Infrastructure', 工具链: 'Toolchain' } } };
      return reply({});
    });
    const result = await translateResumeIncrementalWithByok({
      config, doc, getCurrentDocument: () => current, fetchImpl: model,
      onChunkCommitted: (partial) => {
        onChunkCommitted(partial);
        current = { ...current, enTranslation: partial.overlay };
      },
    });
    expect(model).toHaveBeenCalledTimes(2);
    expect(onChunkCommitted).toHaveBeenCalledOnce();
    expect(result.overlay.glossary).toEqual({ 平台: 'Infrastructure', 工具链: 'Toolchain' });
    expect(result.overlay.basics?.fullName).toBe('Zhiyuan Lin');
    expect(result.translatedBlockIds).toEqual(['basics']);
    expect(result.pendingBlockIds).toHaveLength(13);
    expect(getEnglishTranslationStatus({ ...current, enTranslation: result.overlay }).staleBlockIds).toContain('basics');
  });

  it('drops orphaned blocks, bullet translations, and trailing list slots', () => {
    const doc = emptyDoc();
    const source = DEFAULT_RESUME_DOCUMENT.experience[0];
    doc.experience = [{ ...source, bullets: [source.bullets[0]] }];
    doc.certifications = ['新证书'];
    doc.enTranslation = {
      experience: { [source.id]: { bullets: { [source.bullets[0].id]: 'Kept', ghost: 'Removed' } }, gone: { company: 'Gone' } },
      projects: { gone: { name: 'Gone' } }, skills: { gone: { category: 'Gone' } }, customSections: { gone: { title: 'Gone' } },
      certifications: ['New certificate', 'Ghost certificate'], blockMeta: { 'exp:gone': { sourceHash: '', editedByUser: true } },
    };
    expect(pruneTranslationOrphans(doc).enTranslation).toMatchObject({
      experience: { [source.id]: { bullets: { [source.bullets[0].id]: 'Kept' } } },
      projects: {}, skills: {}, customSections: {}, certifications: ['New certificate'], blockMeta: {},
    });
    expect(Object.keys(pruneTranslationOrphans(doc).enTranslation!.experience!)).toEqual([source.id]);
    expect(pruneTranslationOrphans(doc).enTranslation!.experience![source.id].bullets).toEqual({ [source.bullets[0].id]: 'Kept' });
  });

  it('removes the first translation slot with the first certificate or custom item', async () => {
    const user = userEvent.setup();
    const doc = emptyDoc();
    doc.certifications = ['证书甲', '证书乙'];
    doc.customSections = [{ id: 'pub', title: '论文', items: ['条目甲', '条目乙'] }];
    doc.enTranslation = { certifications: ['Cert A', 'Cert B'], customSections: { pub: { title: 'Papers', items: ['Entry A', 'Entry B'] } } };
    const changed = vi.fn();
    const section = (current: ResumeDocument) => React.createElement(SkillsEducationSection, {
      mode: 'education', doc: current, audit: auditResumeDocument(current), onChangeDocument: changed,
    });
    const rendered = render(section(doc));
    await user.click(within(screen.getByText('证书甲').parentElement!).getByRole('button'));
    const next = changed.mock.lastCall![0] as ResumeDocument;
    expect(next.certifications).toEqual(['证书乙']);
    expect(next.enTranslation?.certifications).toEqual(['Cert B']);
    rendered.rerender(section(next));
    await user.click(within(screen.getByText('条目甲').parentElement!).getByRole('button'));
    const last = changed.mock.lastCall![0] as ResumeDocument;
    expect(last.customSections[0].items).toEqual(['条目乙']);
    expect(last.enTranslation?.customSections?.pub.items).toEqual(['Entry B']);
  });

  it('deletes only the selected duplicate certificate and custom item, keeping other translation slots aligned', async () => {
    const user = userEvent.setup();
    const doc = emptyDoc();
    doc.certifications = ['PMP', 'AWS', 'PMP'];
    doc.customSections = [{ id: 'pub', title: '成果', items: ['甲', '乙', '甲'] }];
    doc.enTranslation = { certifications: ['PMP A', 'AWS B', 'PMP C'], customSections: { pub: { items: ['A', 'B', 'C'] } } };
    const changed = vi.fn<(next: ResumeDocument) => void>();
    const section = (current: ResumeDocument) => React.createElement(SkillsEducationSection, {
      mode: 'education', doc: current, audit: auditResumeDocument(current), onChangeDocument: changed,
    });
    const rendered = render(section(doc));
    await user.click(within(screen.getByRole('grid', { name: '重复证书条目' })).getByRole('button'));
    const next = changed.mock.lastCall![0];
    expect(next.certifications).toEqual(['PMP', 'AWS']);
    expect(next.enTranslation?.certifications).toEqual(['PMP A', 'AWS B']);
    rendered.rerender(section(next));
    const primaryItems = within(screen.getByRole('grid', { name: '模块条目（回车添加一条）列表' }));
    await user.click(within(primaryItems.getByRole('row', { name: '甲' })).getByRole('button'));
    const last = changed.mock.lastCall![0];
    expect(last.customSections?.[0].items).toEqual(['乙', '甲']);
    expect(last.enTranslation?.customSections?.pub.items).toEqual(['B', 'C']);
  });

  it('removes skill slots by original index and prunes removed skill and education blocks without touching siblings', async () => {
    const user = userEvent.setup();
    const doc = emptyDoc();
    doc.skills = [{ id: 'tools', category: '工具', items: ['PMP', 'AWS', 'PMP'] }, { id: 'keep', category: '保留', items: ['C'] }];
    const edu = { ...DEFAULT_RESUME_DOCUMENT.education[0], id: 'school' };
    doc.education = [edu];
    const meta = { sourceHash: 'old', editedByUser: true };
    doc.enTranslation = {
      skills: { tools: { items: ['First PMP', 'AWS', 'Last PMP'] }, keep: { items: ['C'] } },
      education: { school: { school: 'School' } }, blockMeta: { 'skill:tools': meta, 'skill:keep': meta, 'edu:school': meta },
    };
    const changed = vi.fn<(next: ResumeDocument) => void>();
    const section = (current: ResumeDocument, mode: 'skills' | 'education' = 'skills') => React.createElement(SkillsEducationSection, {
      mode, doc: current, audit: auditResumeDocument(current), onChangeDocument: changed,
    });
    const rendered = render(section(doc));
    await user.click(within(screen.getByText('AWS').parentElement!).getByRole('button'));
    const next = changed.mock.lastCall![0];
    expect(next.skills[0].items).toEqual(['PMP', 'PMP']);
    expect(next.enTranslation?.skills?.tools.items).toEqual(['First PMP', 'Last PMP']);
    expect(next.enTranslation?.blockMeta).not.toHaveProperty('skill:tools');
    // Exercise whole-block pruning independently of the slot edit's metadata invalidation.
    rendered.rerender(section(doc));
    await user.click(screen.getByRole('button', { name: '删除技能分组 工具' }));
    const withoutGroup = changed.mock.lastCall![0];
    expect(withoutGroup.enTranslation?.skills).toEqual({ keep: { items: ['C'] } });
    expect(withoutGroup.enTranslation?.blockMeta).toEqual({ 'skill:keep': meta, 'edu:school': meta });
    rendered.rerender(section(withoutGroup, 'education'));
    await user.click(screen.getByRole('button', { name: `删除教育 ${edu.school}` }));
    expect(changed.mock.lastCall![0].enTranslation).toMatchObject({ education: {}, blockMeta: { 'skill:keep': meta } });
    expect(changed.mock.lastCall![0].enTranslation?.blockMeta).not.toHaveProperty('edu:school');
  });

  it('keeps a focused list edit across a translation refresh and commits it on blur', () => {
    const doc = emptyDoc();
    doc.certifications = ['证书甲'];
    doc.enTranslation = { certifications: ['Old'], translatedAt: '2025-01-01' };
    const changed = vi.fn();
    const modal = (current: ResumeDocument) => React.createElement(EnglishTranslationModal, {
      isOpen: true, doc: current, onClose: vi.fn(), onChangeDoc: changed,
      onSyncIncremental: vi.fn(), onDeriveEnglishDoc: vi.fn(),
    });
    const rendered = render(modal(doc));
    const input = screen.getByLabelText('证书列表（每行或逗号分隔）（英文译文）');
    act(() => input.focus());
    fireEvent.change(input, { target: { value: 'Still typing,' } });
    rendered.rerender(modal({ ...doc, enTranslation: { certifications: ['AI refresh'], translatedAt: '2025-01-02' } }));
    expect(input).toHaveFocus();
    expect(input).toHaveValue('Still typing,');
    act(() => input.blur());
    expect(changed.mock.lastCall?.[0].enTranslation.certifications).toEqual(['Still typing']);
  });
});

describe('Wave 2 resume exports and version comparison', () => {
  it('puts English templates and translated résumé evidence into each delivery ZIP note', async () => {
    const doc = emptyDoc();
    doc.locale = 'en-US';
    doc.targetRole = 'Platform Engineer';
    const baseline = structuredClone(doc);
    const exp = DEFAULT_RESUME_DOCUMENT.experience[0];
    const bullet = { id: 'patched', text: '维护消息管道' };
    doc.experience = [{ ...exp, bullets: [bullet] }];
    const line = 'Stabilized the Kafka message pipeline.';
    doc.enTranslation = { experience: { [exp.id]: { company: 'Cloud Tools', role: 'Developer', bullets: { [bullet.id]: line } } } };
    const pack = buildJobDeliveryPackPreview({ currentDoc: doc, baselineDoc: baseline, activeTemplateId: 'ats-standard',
      activeTemplateName: 'ATS Standard', audit: auditResumeDocument(doc), jdGap: analyzeJdGapWithMaster({ currentDoc: doc }) });
    const { blob } = await exportJobDeliveryPackZip(pack, doc);
    const zip = await JSZip.loadAsync(await readResumeBlob(blob));
    for (const [file, heading] of [['01-change-receipt.md', 'Tailored Résumé Change Receipt'], ['02-cover-letter.md', 'Cover Letter Draft'], ['03-interview-prep.md', 'Interview Preparation']]) {
      const markdown = await zip.file(file)!.async('string');
      expect(markdown).toContain(`# ${heading}`);
      expect(markdown).toContain(line);
      expect(markdown).not.toMatch(/\p{Script=Han}/u);
    }
  });

  it('exports project URLs, localized education locations and English-only summary, with safe Markdown fields', async () => {
    const doc = emptyDoc();
    doc.locale = 'en-US';
    const proj = DEFAULT_RESUME_DOCUMENT.projects[0];
    const edu = DEFAULT_RESUME_DOCUMENT.education[0];
    doc.projects = [{ ...proj, link: 'https://example.test/project_(a)' }, { ...proj, id: 'blocked', link: 'javascript:confirm(1)' }];
    doc.education = [{ ...edu, location: '波士顿' }];
    doc.enTranslation = { basics: { summary: 'Builds resilient systems.' }, education: { [edu.id]: { location: 'Boston, MA' } } };
    doc.basics.fullName = 'Candidate <img src=x onerror=alert(1)>';
    doc.basics.headline = '[Click](javascript:confirm(1))';
    const markdown = exportToMarkdown(doc);
    expect(markdown).toContain('(<https://example.test/project_(a)>)');
    expect(markdown).toContain('Boston, MA');
    expect(markdown).toContain('## Executive Summary\nBuilds resilient systems.');
    expect(markdown).toContain('&lt;img');
    expect(markdown).toContain('\\[Click\\]');
    expect(markdown).not.toMatch(/<img|(?<!\\)\]\(<?javascript:/i);
    const zip = await JSZip.loadAsync(await readResumeBlob(await exportToDocxBlob(doc)));
    const xml = await zip.file('word/document.xml')!.async('string');
    for (const value of ['https://example.test/project_(a)', 'Boston, MA', 'Builds resilient systems.']) expect(xml).toContain(value);
  });

  it('escapes audit candidate, keyword, and bullet text as inline Markdown', () => {
    const doc = emptyDoc();
    doc.basics.fullName = '**林知远** <img src=x>';
    doc.experience = [{ ...DEFAULT_RESUME_DOCUMENT.experience[0], company: '*星云*',
      bullets: [{ id: 'bullet', text: '[详情](https://example.test)\n# 未授权章节 <b>正文</b>' }] }];
    const audit = auditResumeDocument(doc);
    audit.jdMatch.hasTargetJd = true;
    audit.jdMatch.evidenceDetails = [{ keyword: '`C++` <kbd>', tier: 'must-have', evidenceLevel: 'missing' }];
    const markdown = exportAuditReportToMarkdown(doc, audit);
    expect(markdown).toContain('候选人**：\\*\\*林知远\\*\\* &lt;img src=x&gt;');
    expect(markdown).toContain('必备缺失词：\\`C++\\` &lt;kbd&gt;');
    expect(markdown).toContain('\\[详情\\](https://example.test) # 未授权章节 &lt;b&gt;正文&lt;/b&gt;');
    expect(markdown).not.toMatch(/^# 未授权章节|<img|<kbd|<b>/m);
  });

  it('reports a certificate-only swap but not a relative reorder for an insertion', () => {
    const before = { ...emptyDoc(), certifications: ['PMP', 'AWS'] };
    const swapped = diffResumeDocuments(before, { ...before, certifications: ['AWS', 'PMP'] });
    expect(swapped.hasChanges).toBe(true);
    expect(swapped.summary.totalChanges).toBe(1);
    expect(swapped.certifications).toEqual({ added: [], removed: [] });
    expect(swapped.basicsChanges).toEqual([expect.objectContaining({ field: 'certifications.reordered',
      before: '1. PMP\n2. AWS', after: '1. AWS\n2. PMP' })]);
    const inserted = diffResumeDocuments(before, { ...before, certifications: ['PMP', 'CKA', 'AWS'] });
    expect(inserted.basicsChanges).toEqual([]);
    expect(inserted.certifications).toEqual({ added: ['CKA'], removed: [] });
  });

  it('infers missing native and JSON Resume role levels and ignores non-string compatibility fields', () => {
    const doc = emptyDoc();
    const native = { ...doc, targetProfile: { ...doc.targetProfile, careerStage: 'campus-intern', roleLevel: undefined } };
    expect(importFromJsonPayload(JSON.stringify(native), doc).targetProfile.roleLevel).toBe('intern');
    const imported = importFromJsonPayload(JSON.stringify({ basics: { name: '林知远', label: '前端实习生', summary: { invalid: true } },
      education: [{ score: 4.0 }], publications: [{ name: 42 }, { name: '[开源] 示例' }], certificates: [{ name: false }],
    }), doc);
    expect(imported.targetProfile.roleLevel).toBe('intern');
    expect(imported.basics.summary).toBe('');
    expect(imported.certifications).toEqual([]);
    expect(imported.customSections).toMatchObject([{ title: '开源', items: ['示例'] }]);
  });

  it('reports actual ordering and content changes without misclassifying insertion as reorder', () => {
    const before = structuredClone(DEFAULT_RESUME_DOCUMENT);
    before.projects.push({ ...before.projects[0], id: 'second-project', name: 'Build Monitor', projectType: 'work' });
    before.customSections = [{ id: 'pub', title: 'Papers', items: ['First'] }];
    const after = structuredClone(before);
    after.experience.reverse();
    after.projects.reverse();
    after.skills.reverse();
    after.education = [{ ...after.education[0], id: 'inserted' }, ...after.education];
    const entry = after.experience.find((e) => e.id === before.experience[0].id)!;
    entry.bullets.reverse();
    entry.employmentType = 'freelance';
    after.projects[0].projectType = 'personal';
    after.education[1].location = 'Boston';
    after.customSections[0].items.push('Second');
    after.enTranslation!.basics!.headline = 'Engineering Lead';
    const result = diffResumeDocuments(before, after);
    expect(result.summary.totalChanges).toBeGreaterThan(0);
    expect(result.basicsChanges.map((change) => change.field)).toEqual(expect.arrayContaining([
      'experience.reordered', 'projects.reordered', 'skills.reordered', 'customSections.pub', 'enTranslation.basics',
    ]));
    expect(result.basicsChanges.map((change) => change.field)).not.toContain('education.reordered');
    expect(result.experienceDiffs.find((diff) => diff.id === entry.id)?.fieldChanges.map((change) => change.field))
      .toEqual(expect.arrayContaining(['bullets.reordered', 'employmentType']));
    expect(result.projectDiffs.flatMap((diff) => diff.fieldChanges.map((change) => change.field))).toContain('projectType');
    expect(result.educationDiffs.flatMap((diff) => diff.fieldChanges)).toContainEqual(expect.objectContaining({ field: 'location', after: 'Boston' }));
  });
});
