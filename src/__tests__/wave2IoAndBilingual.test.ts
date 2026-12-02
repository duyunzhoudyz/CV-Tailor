import React from 'react';
import JSZip from 'jszip';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnglishTranslationModal } from '@/components/EnglishTranslationModal';
import { ResumeImportModal } from '@/components/ResumeImportModal';
import { SkillsEducationSection } from '@/components/editor/SkillsEducationSection';
import { DEFAULT_BYOK_CONFIG, type ByokConfig } from '@/byok/byokClient';
import { pruneTranslationOrphans, translateResumeIncrementalWithByok } from '@/core/bilingualTranslator';
import { parseResumeRawText } from '@/core/documentParser';
import { extractDocxResume } from '@/core/documentParser/docxExtractor';
import { readResumeBlob } from '@/core/documentParser/fileSniffer';
import { reconstructPageReadingOrder, type PositionedTextSpan } from '@/core/documentParser/layoutOrder';
import { extractPdfResume } from '@/core/documentParser/pdfExtractor';
import { extractContactAnchors, mapRawTextToResumeByRules } from '@/core/documentParser/ruleResumeMapper';
import { exportToDocxBlob, exportToMarkdown, importFromJsonPayload } from '@/core/importExport';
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

const numberedBullet = '统筹 2023-2025 架构演进';
const pastedResume = `林知远\n+1-415-555-0199\nPlatform Engineer\n工作经历\n2020.01 - 2022.12 | 星云科技 | 工程师\n1、${numberedBullet}`;

describe('Wave 2 document import', () => {
  it('puts a 22% left sidebar candidate and contact above main-column section headings', () => {
    const column = (content: string[], x: number, width: number): PositionedTextSpan[] => content.map((str, index) => ({
      str, x, width, y: 65 + index * 30, height: 10, fontSize: index === 0 && x < 50 ? 20 : 10,
    }));
    const spans = [
      ...column(['林知远', 'lin@example.test', '+1-415-555-0199', '专业技能', '编程：TypeScript、React', '工具：Vite'], 12, 114),
      ...column(['工作经历', '2020.01 - 2022.12 | 星云科技 | 工程师', '1、统筹 2023-2025 架构演进', '2．维护核心服务', '3. 增强监控覆盖', '4、完成交付'], 151, 410),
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
    const docx = await exportToDocxBlob(emptyDoc());
    const zip = await JSZip.loadAsync(await readResumeBlob(docx));
    const cell = (...paragraphs: string[]) => `<w:tc>${paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('')}</w:tc>`;
    zip.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:r><w:t>林知远</w:t></w:r></w:p>
      <w:tbl><w:tblPr/><w:tblGrid><w:gridCol/><w:gridCol/></w:tblGrid>
        <w:tr>${cell('工作经历', '2020.01 - 2022.12 | 星云科技 | 工程师')}${cell('个人优势', '拥有跨团队交付经验')}</w:tr>
        <w:tr>${cell('1、负责核心服务')}${cell('持续维护文档')}</w:tr>
      </w:tbl>
    </w:body></w:document>`);
    const file = new File([await zip.generateAsync({ type: 'arraybuffer' })], 'columns.docx');
    const extracted = await extractDocxResume(file);
    expect(extracted.rawText).toBe('林知远\n工作经历\n2020.01 - 2022.12 | 星云科技 | 工程师\n1、负责核心服务\n\n个人优势\n拥有跨团队交付经验\n持续维护文档');
    const { document } = mapRawTextToResumeByRules({ rawText: extracted.rawText, sourceFormat: 'docx', fileName: file.name });
    expect(document.experience[0].bullets[0].text).toBe('负责核心服务');
    expect(document.basics.summary).toContain('拥有跨团队交付经验');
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
  it.each(['$5M', '$5m', '5m'])('accepts first prize, from scratch, and a matching magnitude written as %s', async (amount) => {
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

  it('preserves glossary terms edited while a translation is in flight', async () => {
    const doc = emptyDoc();
    doc.enTranslation = { glossary: { 平台: 'Platform' } };
    let current = doc;
    const result = await translateResumeIncrementalWithByok({
      config, doc, getCurrentDocument: () => current,
      fetchImpl: async () => {
        current = { ...doc, enTranslation: { glossary: { 平台: 'Platform', 工具链: 'Toolchain' } } };
        return reply({ fullName: 'Zhiyuan Lin' });
      },
    });
    expect(result.overlay.glossary).toEqual({ 平台: 'Platform', 工具链: 'Toolchain' });
    expect(result.pendingBlockIds).toContain('basics');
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
