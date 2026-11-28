import JSZip from 'jszip';
import mammoth from 'mammoth';
import { describe, expect, it, vi } from 'vitest';
import { extractDocxResume } from '../core/documentParser/docxExtractor';
import { MAX_UPLOAD_BYTES, sniffResumeFile } from '../core/documentParser/fileSniffer';
import {
  exportToDocxBlob,
  maskDocumentForPrivacy,
  parseImageDimensionsFromDataUrl,
} from '../core/importExport';
import type { ResumeDocument } from '../core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT } from '../core/sampleResumes';

/** 构造带真实 PNG signature 与 IHDR 宽高的最小合法 PNG DataURL */
function buildSyntheticPngDataUrl(width: number, height: number): string {
  const bytes = new Uint8Array(33);
  // PNG 8-byte signature
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR length = 13
  bytes.set([0x00, 0x00, 0x00, 0x0d], 8);
  // "IHDR"
  bytes.set([0x49, 0x48, 0x44, 0x52], 12);
  // width (uint32 BE)
  bytes[16] = (width >>> 24) & 0xff;
  bytes[17] = (width >>> 16) & 0xff;
  bytes[18] = (width >>> 8) & 0xff;
  bytes[19] = width & 0xff;
  // height (uint32 BE)
  bytes[20] = (height >>> 24) & 0xff;
  bytes[21] = (height >>> 16) & 0xff;
  bytes[22] = (height >>> 8) & 0xff;
  bytes[23] = height & 0xff;
  // bit depth=8, color type=2
  bytes[24] = 8;
  bytes[25] = 2;
  return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
}

/** 构造带真实 JPEG SOI + SOF0 宽高的最小合法 JPEG DataURL */
function buildSyntheticJpegDataUrl(width: number, height: number): string {
  const bytes = new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46, // APP0 dummy
    0xff, 0xc0, 0x00, 0x0b, // SOF0, length=11
    0x08, // precision
    (height >>> 8) & 0xff,
    height & 0xff,
    (width >>> 8) & 0xff,
    width & 0xff,
    0x03, 0x01, 0x11, 0x00,
    0xff, 0xd9, // EOI
  ]);
  return `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`;
}

async function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
    reader.readAsArrayBuffer(blob);
  });
}

async function unpackDocx(blob: Blob) {
  const buffer = await blobToArrayBuffer(blob);
  const zip = await JSZip.loadAsync(buffer);
  const documentXml = await zip.file('word/document.xml')?.async('string');
  const contentTypesXml = await zip.file('[Content_Types].xml')?.async('string');
  const documentRelsXml = await zip.file('word/_rels/document.xml.rels')?.async('string');
  return { zip, documentXml: documentXml || '', contentTypesXml: contentTypesXml || '', documentRelsXml: documentRelsXml || '' };
}

function cloneDoc(): ResumeDocument {
  return structuredClone(DEFAULT_RESUME_DOCUMENT);
}

describe('P2-1 Native OOXML Three-Skeleton DOCX Export', () => {
  it('exports valid OOXML for all three template skeletons (single, banner, two-column)', async () => {
    // 1. 经典单栏（ats-standard）
    const singleDoc = cloneDoc();
    singleDoc.layout.templateId = 'ats-standard';
    singleDoc.layout.accentColor = '#1E40AF';
    const singleBlob = await exportToDocxBlob(singleDoc);
    const single = await unpackDocx(singleBlob);

    expect(single.documentXml).toContain('<w:document');
    expect(single.documentXml).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
    expect(single.documentXml).toContain('w:color="1E40AF"');
    expect(single.documentXml).not.toContain('<w:tbl>');
    expect(single.contentTypesXml).toContain('wordprocessingml.document.main+xml');
    expect(single.documentRelsXml).toContain('<Relationships');

    // 2. 顶部主题色块（kinetic-tech-pro）
    const bannerDoc = cloneDoc();
    bannerDoc.layout.templateId = 'kinetic-tech-pro';
    bannerDoc.layout.accentColor = '#1D4ED8';
    const bannerBlob = await exportToDocxBlob(bannerDoc);
    const banner = await unpackDocx(bannerBlob);

    expect(banner.documentXml).toContain('<w:tbl>');
    expect(banner.documentXml).toContain('<w:shd w:val="clear" w:color="auto" w:fill="1D4ED8"/>');
    expect(banner.documentXml).toContain('<w:cantSplit/>');
    expect(banner.documentXml).toContain('<w:tab w:val="right" w:pos="10106"/>');

    // 3. 无边框双栏 Table（sidebar-ink-pro）
    const sidebarDoc = cloneDoc();
    sidebarDoc.layout.templateId = 'sidebar-ink-pro';
    sidebarDoc.layout.accentColor = '#1B365D';
    const sidebarBlob = await exportToDocxBlob(sidebarDoc);
    const sidebar = await unpackDocx(sidebarBlob);

    expect(sidebar.documentXml).toContain('<w:tblGrid>');
    expect(sidebar.documentXml).toContain('<w:gridCol w:w="3250"/>');
    expect(sidebar.documentXml).toContain('<w:gridCol w:w="6856"/>');
    expect(sidebar.documentXml).not.toContain('<w:cantSplit/>');
    expect(sidebar.documentXml).toContain('<w:tcMar>');
    expect(sidebar.documentXml).toContain('<w:shd w:val="clear" w:color="auto" w:fill="1B365D"/>');
  });

  it('emits native right-aligned TabStops and explicit ASCII + EastAsia dual fonts including SimSun for serif', async () => {
    const doc = cloneDoc();
    doc.layout.templateId = 'ats-standard';
    doc.layout.headingFont = 'modern-sans';
    doc.layout.bodyFont = 'modern-sans';

    const sansRes = await unpackDocx(await exportToDocxBlob(doc));
    expect(sansRes.documentXml).toContain('<w:tab w:val="right" w:pos="10106"/>');
    expect(sansRes.documentXml).toContain('<w:tab/>');
    expect(sansRes.documentXml).toContain('w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft YaHei"');

    // 切换衬线字体后，显式声明 Georgia + SimSun
    doc.layout.headingFont = 'classic-serif';
    doc.layout.bodyFont = 'classic-serif';
    const serifRes = await unpackDocx(await exportToDocxBlob(doc));
    expect(serifRes.documentXml).toContain('w:ascii="Georgia" w:hAnsi="Georgia" w:eastAsia="SimSun"');
  });

  it('parses real PNG/JPEG dimensions via pure JS and embeds aspect-ratio-preserved avatar drawing', async () => {
    const pngDataUrl = buildSyntheticPngDataUrl(400, 600);
    const parsedPng = parseImageDimensionsFromDataUrl(pngDataUrl);
    expect(parsedPng).not.toBeNull();
    expect(parsedPng?.mimeType).toBe('image/png');
    expect(parsedPng?.ext).toBe('png');
    expect(parsedPng?.width).toBe(400);
    expect(parsedPng?.height).toBe(600);

    const jpegDataUrl = buildSyntheticJpegDataUrl(300, 200);
    const parsedJpeg = parseImageDimensionsFromDataUrl(jpegDataUrl);
    expect(parsedJpeg).not.toBeNull();
    expect(parsedJpeg?.mimeType).toBe('image/jpeg');
    expect(parsedJpeg?.ext).toBe('jpg');
    expect(parsedJpeg?.width).toBe(300);
    expect(parsedJpeg?.height).toBe(200);

    // 非法输入安全返回 null
    expect(parseImageDimensionsFromDataUrl('not-a-data-url')).toBeNull();
    expect(parseImageDimensionsFromDataUrl('data:image/png;base64,AAAA')).toBeNull();

    // 真实导出并验证头像文件、rels、Content_Types 与纵横比
    const doc = cloneDoc();
    doc.layout.templateId = 'kinetic-tech-pro';
    doc.layout.showAvatar = true;
    const blob = await exportToDocxBlob(doc, { avatarDataUrl: pngDataUrl });
    const unpacked = await unpackDocx(blob);

    const mediaFile = unpacked.zip.file('word/media/avatar.png');
    expect(mediaFile).not.toBeNull();
    expect(unpacked.contentTypesXml).toContain('<Default Extension="png" ContentType="image/png"/>');
    expect(unpacked.documentRelsXml).toContain('Target="media/avatar.png"');
    expect(unpacked.documentXml).toContain('<w:drawing>');
    expect(unpacked.documentXml).toContain('r:embed="rIdAvatar"');

    const extentMatch = unpacked.documentXml.match(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/);
    expect(extentMatch).not.toBeNull();
    const cx = Number(extentMatch![1]);
    const cy = Number(extentMatch![2]);
    // 原图 400x600 (2:3)，验证 EMU 纵横比误差 < 0.01
    expect(Math.abs(cx / cy - 400 / 600)).toBeLessThan(0.01);

    // showAvatar === false 时不应嵌入头像
    doc.layout.showAvatar = false;
    const hiddenAvatar = await unpackDocx(await exportToDocxBlob(doc, { avatarDataUrl: pngDataUrl }));
    expect(hiddenAvatar.zip.file('word/media/avatar.png')).toBeNull();
    expect(hiddenAvatar.documentXml).not.toContain('<w:drawing>');
  });

  it('supports zh-CN, en-US, and bilingual locales and sanitizes XML special & illegal control characters', async () => {
    const doc = cloneDoc();
    const firstExp = doc.experience[0];
    const firstBullet = firstExp.bullets[0];

    doc.basics.fullName = '张三 <Lead> & Co\u0000\u0007\u000B\u001F';
    doc.basics.summary = '负责 R&D 架构 <核心> 升级\u0001\u0008';
    doc.enTranslation = {
      basics: {
        fullName: 'San Zhang <Lead> & Co',
        headline: 'Principal Frontend Architect',
        summary: 'Led R&D architecture <core> upgrades.',
      },
      experience: {
        [firstExp.id]: {
          company: 'Acme Tech',
          role: 'Staff Engineer',
          bullets: {
            [firstBullet.id]: 'Improved latency by 45% across edge nodes.',
          },
        },
      },
    };

    // 1. 中文模式 + XML 消毒验证
    doc.locale = 'zh-CN';
    const zh = await unpackDocx(await exportToDocxBlob(doc));
    expect(zh.documentXml).toContain('张三 &lt;Lead&gt; &amp; Co');
    expect(zh.documentXml).toContain('工作与实习经历');
    // 绝不残留任何 XML 1.0 非法控制字符
    // eslint-disable-next-line no-control-regex
    expect(/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(zh.documentXml)).toBe(false);

    // 2. 纯英模式
    doc.locale = 'en-US';
    const enRes = await unpackDocx(await exportToDocxBlob(doc));
    expect(enRes.documentXml).toContain('PROFESSIONAL EXPERIENCE');
    expect(enRes.documentXml).toContain('Acme Tech');
    expect(enRes.documentXml).toContain('Improved latency by 45% across edge nodes.');

    // 3. 双语模式
    doc.locale = 'bilingual';
    const biRes = await unpackDocx(await exportToDocxBlob(doc));
    expect(biRes.documentXml).toContain('工作与实习经历 · Experience');
    expect(biRes.documentXml).toContain('Acme Tech');
    expect(biRes.documentXml).toContain('Improved latency by 45% across edge nodes.');
  });

  it('enforces strict ECMA-376 XSD child element order for w:rPr, w:pPr, and w:tblPr across all skeletons with avatar', async () => {
    const pngDataUrl = buildSyntheticPngDataUrl(400, 500);
    const RPR_ORDER = ['w:rFonts', 'w:b', 'w:bCs', 'w:i', 'w:iCs', 'w:color', 'w:sz', 'w:szCs'];
    const PPR_ORDER = ['w:keepNext', 'w:pBdr', 'w:tabs', 'w:spacing', 'w:ind', 'w:jc'];
    const TBLPR_ORDER = ['w:tblW', 'w:tblBorders', 'w:tblLayout'];

    const assertBlockOrder = (xml: string, containerTag: string, allowedOrder: string[]) => {
      const containerRe = new RegExp(`<${containerTag}>([\\s\\S]*?)</${containerTag}>`, 'g');
      const matches = Array.from(xml.matchAll(containerRe));
      expect(matches.length).toBeGreaterThan(0);

      for (const match of matches) {
        const inner = match[1];
        // 提取顶层子元素（排除 <w:pBdr>/<w:tabs>/<w:tblBorders> 内部嵌套标签）
        const stripped = inner
          .replace(/<w:pBdr>[\s\S]*?<\/w:pBdr>/g, '<w:pBdr/>')
          .replace(/<w:tabs>[\s\S]*?<\/w:tabs>/g, '<w:tabs/>')
          .replace(/<w:tblBorders>[\s\S]*?<\/w:tblBorders>/g, '<w:tblBorders/>');
        const childTags = Array.from(stripped.matchAll(/<(w:[a-zA-Z0-9]+)(?=[\s/>])/g)).map(
          (m) => m[1]
        );
        let prevIdx = -1;
        for (const tag of childTags) {
          const curIdx = allowedOrder.indexOf(tag);
          expect(curIdx, `Unexpected tag <${tag}> inside <${containerTag}>`).toBeGreaterThanOrEqual(0);
          expect(
            curIdx,
            `Out-of-order <${tag}> inside <${containerTag}>: ${childTags.join(' -> ')}`
          ).toBeGreaterThanOrEqual(prevIdx);
          prevIdx = curIdx;
        }
      }
    };

    for (const templateId of ['ats-standard', 'kinetic-tech-pro', 'sidebar-ink-pro'] as const) {
      const doc = cloneDoc();
      doc.layout.templateId = templateId;
      doc.layout.showAvatar = true;
      const unpacked = await unpackDocx(await exportToDocxBlob(doc, { avatarDataUrl: pngDataUrl }));

      assertBlockOrder(unpacked.documentXml, 'w:rPr', RPR_ORDER);
      assertBlockOrder(unpacked.documentXml, 'w:pPr', PPR_ORDER);
      assertBlockOrder(unpacked.documentXml, 'w:tblPr', TBLPR_ORDER);

      // 显式正则核验单个属性块内绝不出现关键逆序
      for (const [, rPrInner] of unpacked.documentXml.matchAll(/<w:rPr>([\s\S]*?)<\/w:rPr>/g)) {
        expect(rPrInner).not.toMatch(/<w:sz\b[^>]*\/>[\s\S]*?<w:(?:b|bCs|i|iCs|color)\b/);
      }
      expect(unpacked.documentXml).not.toMatch(/<w:jc\b[^>]*\/>\s*<w:spacing\b/);
      expect(unpacked.documentXml).not.toMatch(/<w:tblLayout\b[^>]*\/>\s*<w:tblBorders>/);
    }
  });

  it('appends trailing <w:p/> before <w:sectPr> when body ends with </w:tbl> (empty-body banner & single with avatar)', async () => {
    const pngDataUrl = buildSyntheticPngDataUrl(300, 400);
    const makeEmptyBodyDoc = (templateId: ResumeDocument['layout']['templateId']) => {
      const doc = cloneDoc();
      doc.layout.templateId = templateId;
      doc.layout.showAvatar = true;
      doc.basics.summary = '';
      doc.experience = [];
      doc.projects = [];
      doc.education = [];
      doc.skills = [];
      doc.certifications = [];
      doc.customSections = [];
      return doc;
    };

    const bannerEmpty = await unpackDocx(await exportToDocxBlob(makeEmptyBodyDoc('kinetic-tech-pro')));
    expect(bannerEmpty.documentXml).toMatch(/<\/w:tbl>\s*<w:p\/>\s*<w:sectPr>/);

    const singleAvatarEmpty = await unpackDocx(
      await exportToDocxBlob(makeEmptyBodyDoc('ats-standard'), { avatarDataUrl: pngDataUrl })
    );
    expect(singleAvatarEmpty.documentXml).toMatch(/<\/w:tbl>\s*<w:p\/>\s*<w:sectPr>/);
  });

  it('omits <w:cantSplit/> on two-column body table row while keeping it on banner and single header tables', async () => {
    const pngDataUrl = buildSyntheticPngDataUrl(300, 400);

    const twoColDoc = cloneDoc();
    twoColDoc.layout.templateId = 'sidebar-ink-pro';
    const twoCol = await unpackDocx(await exportToDocxBlob(twoColDoc, { avatarDataUrl: pngDataUrl }));
    expect(twoCol.documentXml).toContain('<w:tbl>');
    expect(twoCol.documentXml).not.toContain('<w:cantSplit/>');

    const singleAvatarDoc = cloneDoc();
    singleAvatarDoc.layout.templateId = 'ats-standard';
    singleAvatarDoc.layout.showAvatar = true;
    const singleAvatar = await unpackDocx(
      await exportToDocxBlob(singleAvatarDoc, { avatarDataUrl: pngDataUrl })
    );
    expect(singleAvatar.documentXml).toContain('<w:trPr><w:cantSplit/></w:trPr>');
  });

  it('masks sensitive personal fields and strips avatar media when privacyMask is true', async () => {
    const pngDataUrl = buildSyntheticPngDataUrl(400, 600);
    const doc = cloneDoc();
    doc.layout.templateId = 'kinetic-tech-pro';
    doc.layout.showAvatar = true;
    doc.basics.hasAvatar = true;
    doc.basics.fullName = '林知远';
    doc.basics.phone = '138-0013-8000';
    doc.basics.email = 'linzhiyuan@example.com';
    doc.basics.github = 'github.com/linzhiyuan';
    doc.basics.website = 'https://linzhiyuan.dev';
    doc.experience[0].company = '字节跳动科技有限公司';
    doc.enTranslation = {
      basics: {
        fullName: 'Zhiyuan Lin',
        headline: 'Principal Frontend Engineer',
      },
      experience: {
        [doc.experience[0].id]: {
          company: 'ByteDance Inc.',
          role: 'Staff Engineer',
        },
      },
    };

    const maskedDoc = maskDocumentForPrivacy(doc);
    expect(maskedDoc.basics.fullName).toBe('林**');
    expect(maskedDoc.basics.phone).toBe('138-****-8000');
    expect(maskedDoc.basics.email).toBe('li***@example.com');
    expect(maskedDoc.basics.location).toBe('');
    expect(maskedDoc.basics.hasAvatar).toBe(false);
    expect(maskedDoc.experience[0].company).toBe('某知名互联网企业 A');
    expect(maskedDoc.experience[0].location).toBe('');
    expect(maskedDoc.education[0].location).toBe('');

    // 中文脱敏导出
    const zhMasked = await unpackDocx(
      await exportToDocxBlob(doc, { avatarDataUrl: pngDataUrl, privacyMask: true })
    );
    expect(zhMasked.documentXml).toContain('林**');
    expect(zhMasked.documentXml).toContain('138-****-8000');
    expect(zhMasked.documentXml).toContain('li***@example.com');
    expect(zhMasked.documentXml).toContain('某知名互联网企业 A');
    expect(zhMasked.documentXml).not.toContain('林知远');
    expect(zhMasked.documentXml).not.toContain('138-0013-8000');
    expect(zhMasked.documentXml).not.toContain('linzhiyuan@example.com');
    expect(zhMasked.documentXml).not.toContain('字节跳动科技有限公司');
    expect(zhMasked.documentXml).not.toContain('linzhiyuan.dev');
    expect(zhMasked.documentXml).not.toContain('上海 · 徐汇区');
    expect(zhMasked.documentXml).not.toContain('徐汇区');
    expect(zhMasked.documentXml).not.toContain('<w:drawing>');
    expect(zhMasked.zip.file('word/media/avatar.png')).toBeNull();
    expect(zhMasked.zip.file('word/media/avatar.jpg')).toBeNull();

    // 英文脱敏导出同样不得泄露 enTranslation 中的真实姓名与公司名
    doc.locale = 'en-US';
    const enMasked = await unpackDocx(
      await exportToDocxBlob(doc, { avatarDataUrl: pngDataUrl, privacyMask: true })
    );
    expect(enMasked.documentXml).toContain('Z***');
    expect(enMasked.documentXml).toContain('Company A');
    expect(enMasked.documentXml).not.toContain('Zhiyuan Lin');
    expect(enMasked.documentXml).not.toContain('ByteDance Inc.');
    expect(enMasked.zip.file('word/media/avatar.png')).toBeNull();
  });

  it('returns null safely for malformed short JPEG SOF and skips 0xFF 0x00 byte stuffing', () => {
    // 畸形短 SOF0：FF C0 00 04（segmentLength=4 < 7）
    const malformedShortSof = new Uint8Array([
      0xff, 0xd8, // SOI
      0xff, 0xc0, 0x00, 0x04, 0x08, 0x01, // malformed SOF0 length=4
      0x00, 0x20, 0x00, 0x20, // padding to exceed 12-byte min length
      0xff, 0xd9, // EOI
    ]);
    const malformedUrl = `data:image/jpeg;base64,${Buffer.from(malformedShortSof).toString('base64')}`;
    expect(parseImageDimensionsFromDataUrl(malformedUrl)).toBeNull();

    // 含 FF 00 byte stuffing 后接合法 SOF0 (320x240)
    const stuffedValidJpeg = new Uint8Array([
      0xff, 0xd8, // SOI
      0xff, 0x00, // byte stuffing
      0xff, 0xc0, 0x00, 0x0b, // SOF0, length=11
      0x08,
      0x00, 0xf0, // height=240
      0x01, 0x40, // width=320
      0x03, 0x01, 0x11, 0x00,
      0xff, 0xd9, // EOI
    ]);
    const stuffedUrl = `data:image/jpeg;base64,${Buffer.from(stuffedValidJpeg).toString('base64')}`;
    const parsed = parseImageDimensionsFromDataUrl(stuffedUrl);
    expect(parsed).not.toBeNull();
    expect(parsed?.width).toBe(320);
    expect(parsed?.height).toBe(240);
  });
});

const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml';

async function importDocxFile(zip: JSZip): Promise<File> {
  const buffer = await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
  return new File([buffer], 'import.docx');
}

function importRuns(label: string): string {
  return `<w:r><w:t>${label}</w:t><w:tab/><w:tab /></w:r>
    <w:r><w:t>&amp;lt; 120ms</w:t><w:br/><w:br/></w:r>
    <w:r><w:t xml:space="preserve">&lt; 120ms &amp;#60; &#60; &#x1f680;</w:t></w:r>`;
}

async function buildDocxImportFixture(): Promise<JSZip> {
  const { zip, contentTypesXml, documentRelsXml } = await unpackDocx(await exportToDocxBlob(cloneDoc()));
  zip.file('word/document.xml', `<w:document xmlns:w="${WORD_NS}" xmlns:r="${REL_NS}"
    xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
    xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
    xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">
    <w:body>
      <w:p>${importRuns('正文')}</w:p>
      <w:p><w:r><w:drawing><wp:inline>
        <wp:extent cx="914400" cy="457200"/><wp:docPr id="1" name="Text box"/>
        <a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">
          <wps:wsp><wps:cNvSpPr txBox="1"/><wps:spPr/>
            <wps:txbx><w:txbxContent><w:p>${importRuns('文本框')}</w:p></w:txbxContent></wps:txbx>
            <wps:bodyPr/>
          </wps:wsp>
        </a:graphicData></a:graphic>
      </wp:inline></w:drawing></w:r></w:p>
      <w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/>
        <w:footerReference w:type="default" r:id="rIdFooter"/></w:sectPr>
    </w:body>
  </w:document>`);
  zip.file('word/header1.xml', `<w:hdr xmlns:w="${WORD_NS}">
    <!-- <w:p><w:r><w:t>不应读取注释</w:t></w:r></w:p> -->
    <w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="6000"/></w:tblGrid><w:tr><w:tc>
      <w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="720"/></w:tabs></w:pPr>
        <w:r><w:t xml:space="preserve"/></w:r>${importRuns('页眉')}</w:p>
    </w:tc></w:tr></w:tbl>
    <w:p><w:r><w:t>第二段</w:t><w:cr/><w:t>手动换行</w:t></w:r></w:p>
  </w:hdr>`);
  zip.file('word/footer1.xml', `<w:ftr xmlns:w="${WORD_NS}"><w:p>${importRuns('页脚')}</w:p></w:ftr>`);
  zip.file('[Content_Types].xml', contentTypesXml.replace('</Types>', `
    <Override PartName="/word/header1.xml" ContentType="${CONTENT_TYPE}.header+xml"/>
    <Override PartName="/word/footer1.xml" ContentType="${CONTENT_TYPE}.footer+xml"/>
    </Types>`));
  zip.file('word/_rels/document.xml.rels', documentRelsXml.replace('</Relationships>', `
    <Relationship Id="rIdHeader" Type="${REL_NS}/header" Target="header1.xml"/>
    <Relationship Id="rIdFooter" Type="${REL_NS}/footer" Target="footer1.xml"/>
    </Relationships>`));
  return zip;
}

describe('P2-02 DOCX import hardening', () => {
  it('preserves node order, tabs, breaks and literal entities in a real DOCX', async () => {
    const file = await importDocxFile(await buildDocxImportFixture());
    expect(await sniffResumeFile(file)).toMatchObject({ kind: 'docx' });
    const result = await extractDocxResume(file);
    const expectedBlock = (label: string) => `${label}\t\t&lt; 120ms\n\n< 120ms &#60; < 🚀`;
    expect(result.rawText).toBe([
      expectedBlock('页眉'),
      '第二段\n手动换行',
      expectedBlock('正文'),
      expectedBlock('文本框'),
      expectedBlock('页脚'),
    ].join('\n'));
    expect(result.hadTextBoxes).toBe(true);
  });

  it('preserves body table rows, in-cell paragraphs, manual/page/column breaks and decoded link targets', async () => {
    const zip = await buildDocxImportFixture();
    const cell = (...text: string[]) => `<w:tc>${text.map((t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join('')}</w:tc>`;
    zip.file('word/document.xml', `<w:document xmlns:w="${WORD_NS}" xmlns:r="${REL_NS}"><w:body>
      <w:p><w:r><w:t>表格上方</w:t></w:r></w:p>
      <w:tbl><w:tblPr/><w:tblGrid><w:gridCol/><w:gridCol/><w:gridCol/></w:tblGrid>
        <w:tr>${cell('姓名')}${cell('林知远', '林先生')}${cell('上海')}</w:tr>
        <w:tr>${cell('任职')}${cell('')}${cell('前端工程师')}</w:tr>
        <w:tr>${cell('项目')}<w:tc><w:p><w:r><w:t>组内</w:t></w:r></w:p>
          <w:tbl><w:tblPr/><w:tblGrid><w:gridCol/><w:gridCol/></w:tblGrid>
            <w:tr>${cell('甲')}${cell('乙')}</w:tr>
          </w:tbl><w:p><w:r><w:t>组尾</w:t></w:r></w:p>
        </w:tc>${cell('状态')}</w:tr>
      </w:tbl>
      <w:p><w:r><w:t>A</w:t><w:cr/><w:t>B</w:t><w:br w:type="page"/><w:t>C</w:t><w:br w:type='column'/><w:t>D</w:t></w:r></w:p>
      <w:p><w:hyperlink r:id="rIdPortfolio"><w:r><w:t>作品集</w:t></w:r></w:hyperlink></w:p>
    </w:body></w:document>`);
    zip.file('word/_rels/document.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rIdPortfolio" Type="${REL_NS}/hyperlink" Target="https://example.test/portfolio?a=1&amp;b=2" TargetMode="External"/>
    </Relationships>`);
    const result = await extractDocxResume(await importDocxFile(zip));
    expect(result.rawText).toContain('表格上方\n姓名\t林知远\n林先生\t上海\n任职\t\t前端工程师\n项目\t组内\n甲\t乙\n组尾\t状态\nA\nB\nC\nD\n作品集');
    expect(result.links).toEqual(['https://example.test/portfolio?a=1&b=2']);
  });

  it('drops illegal numeric XML entities without stripping legal whitespace or supplementary characters', async () => {
    const zip = await buildDocxImportFixture();
    zip.file('word/header1.xml', `<w:hdr xmlns:w="${WORD_NS}"><w:p><w:r><w:t>A&#0;&#1;&#8;&#xB;&#xC;&#xE;&#x1F;&#xD800;&#xDFFF;&#xFFFE;B&#9;C&#10;D&#x1F680;</w:t></w:r></w:p></w:hdr>`);
    const result = await extractDocxResume(await importDocxFile(zip));
    expect(result.rawText.startsWith('AB\tC\nD🚀\n')).toBe(true);
  });

  it('keeps the body and other supplemental parts when a header has incomplete XML', async () => {
    const zip = await buildDocxImportFixture();
    zip.file('word/header1.xml', `<w:hdr xmlns:w="${WORD_NS}"><w:p><w:r><w:t>坏页眉</w:t></w:r></w:hdr>`);
    const result = await extractDocxResume(await importDocxFile(zip));
    expect(result.rawText).toContain('正文');
    expect(result.rawText).toContain('页脚');
    expect(result.rawText).not.toContain('坏页眉');
    expect(result.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/header1\.xml.*补充解析失败/)]));
  });

  it.each([
    ['累计声明解压体积', /解压体积超过 18 MiB/, (zip: JSZip) => {
      const content = '界'.repeat(3 * 1024 * 1024);
      zip.file('word/header1.xml', `<w:hdr xmlns:w="${WORD_NS}"><!--${content}--></w:hdr>`);
      zip.file('word/footer1.xml', `<w:ftr xmlns:w="${WORD_NS}"><!--${content}--></w:ftr>`);
    }],
    ['压缩包条目数', /条目数超过 1024 项/, (zip: JSZip) => {
      for (let index = 0; index < 1024; index++) zip.file(`word/media/${index}.png`, '');
    }],
  ] as const)('rejects a DOCX above the %s limit before opening the ZIP', async (_, message, exceedLimit) => {
    const zip = await buildDocxImportFixture();
    exceedLimit(zip);
    const file = await importDocxFile(zip);
    expect(file.size).toBeLessThan(MAX_UPLOAD_BYTES);
    expect((await sniffResumeFile(file)).error).toMatch(message);

    const loadZip = vi.spyOn(JSZip, 'loadAsync');
    try {
      await expect(extractDocxResume(file)).rejects.toThrow(message);
      expect(loadZip).not.toHaveBeenCalled();
    } finally {
      loadZip.mockRestore();
    }
  });

  it('aborts before Mammoth when streamed bytes exceed the archive declaration and cumulative limit', async () => {
    const zip = await buildDocxImportFixture();
    const file = await importDocxFile(zip);
    expect(await sniffResumeFile(file)).toMatchObject({ kind: 'docx' });

    // Keep declarations small at preflight and use real compressed entries for the stream check.
    const content = '界'.repeat(3 * 1024 * 1024);
    zip.file('word/header1.xml', `<w:hdr xmlns:w="${WORD_NS}"><!--${content}--></w:hdr>`);
    zip.file('word/footer1.xml', `<w:ftr xmlns:w="${WORD_NS}"><!--${content}--></w:ftr>`);
    const oversizedZip = await JSZip.loadAsync(await blobToArrayBuffer(await importDocxFile(zip)));
    const loadZip = vi.spyOn(JSZip, 'loadAsync').mockResolvedValue(oversizedZip);
    const convert = vi.spyOn(mammoth, 'convertToHtml');
    try {
      await expect(extractDocxResume(file)).rejects.toThrow(/解压体积超过 18 MiB.*中止/);
      expect(loadZip).toHaveBeenCalledOnce();
      expect(convert).not.toHaveBeenCalled();
    } finally {
      loadZip.mockRestore();
      convert.mockRestore();
    }
  });
});
