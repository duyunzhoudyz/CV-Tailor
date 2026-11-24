export interface DocxExtractionResult {
  rawText: string;
  links: string[];
  hadTextBoxes: boolean;
  warnings: string[];
}

const MAX_UNCOMPRESSED_XML_BYTES = 18 * 1024 * 1024; // Zip Bomb protection

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    });
}

function htmlToStructuredLines(html: string): { lines: string[]; links: string[] } {
  const links: string[] = [];
  const hrefRegex = /href="(https?:\/\/[^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = hrefRegex.exec(html)) !== null) {
    links.push(m[1]);
  }

  const normalized = decodeXmlEntities(
    html
      .replace(/<\/(h[1-6]|p|li|tr|div)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(td|th)>/gi, '\t')
      .replace(/<[^>]+>/g, '')
  );

  // Preserve \t between table cells while collapsing redundant spaces inside each cell.
  const lines = normalized
    .split(/\r?\n/)
    .map((l) =>
      l
        .split('\t')
        .map((cell) => cell.replace(/ +/g, ' ').trim())
        .filter(Boolean)
        .join('\t')
    )
    .filter(Boolean);

  return { lines, links: Array.from(new Set(links)) };
}

function extractXmlTextNodes(xml: string, onlyTextBoxes: boolean): string[] {
  const blocks: string[] = [];
  if (onlyTextBoxes) {
    const txbxMatches = xml.match(/<w:txbxContent[\s\S]*?<\/w:txbxContent>/g) || [];
    for (const box of txbxMatches) {
      const paragraphs = box.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
      for (const p of paragraphs) {
        const texts = Array.from(p.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)).map((x) =>
          decodeXmlEntities(x[1])
        );
        const line = texts.join('').replace(/ +/g, ' ').trim();
        if (line) blocks.push(line);
      }
    }
    return blocks;
  }

  const paragraphs = xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
  for (const p of paragraphs) {
    const texts = Array.from(p.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)).map((x) =>
      decodeXmlEntities(x[1])
    );
    const line = texts.join('').replace(/ +/g, ' ').trim();
    if (line) blocks.push(line);
  }
  return blocks;
}

/**
 * Pure frontend Word (.docx) extractor using lazy-loaded mammoth + jszip.
 * Supplements mammoth HTML output with headers, footers, and floating textboxes (w:txbxContent)
 * while preserving reading order (headers at top, body in middle, textboxes/footers after body).
 */
export async function extractDocxResume(file: File): Promise<DocxExtractionResult> {
  const [{ default: mammoth }, { default: JSZip }] = await Promise.all([
    import('mammoth'),
    import('jszip'),
  ]);

  const arrayBuffer = await file.arrayBuffer();
  const warnings: string[] = [];

  // 1. Validate OOXML archive structure BEFORE invoking mammoth so disguised ZIP/.xlsx files
  //    produce a clean Chinese error rather than an opaque upstream exception.
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>>;
  try {
    zip = await JSZip.loadAsync(arrayBuffer);
  } catch {
    throw new Error('文件压缩结构已损坏，无法作为 Word (.docx) 解析，请确认文件完整或改用粘贴全文。');
  }
  if (!zip.file('word/document.xml')) {
    throw new Error(
      '该文件虽为 ZIP 压缩格式，但并非合法的 Word (.docx) 文档（缺少 word/document.xml），请确认文件未误改后缀。'
    );
  }

  // 2. Mammoth semantic HTML extraction (supports both browser arrayBuffer and Node/Vitest Buffer)
  const mammothInput =
    typeof Buffer !== 'undefined' && typeof process !== 'undefined' && process.versions?.node
      ? ({ buffer: Buffer.from(arrayBuffer) } as unknown as { arrayBuffer: ArrayBuffer })
      : { arrayBuffer };
  const mammothRes = await mammoth.convertToHtml(mammothInput);
  const { lines: primaryLines, links } = htmlToStructuredLines(mammothRes.value || '');

  // 3. JSZip XML supplement: headers go before body, floating textboxes & footers go after body
  const headerLines: string[] = [];
  const textboxAndFooterLines: string[] = [];
  let hadTextBoxes = false;
  try {
    let totalXmlSize = 0;

    const inspectXml = async (path: string, onlyBoxes: boolean): Promise<string[]> => {
      const entry = zip.file(path);
      if (!entry) return [];
      const content = await entry.async('string');
      totalXmlSize += content.length;
      if (totalXmlSize > MAX_UNCOMPRESSED_XML_BYTES) {
        throw new Error('DOCX 解压内容异常庞大，已触发安全熔断保护。');
      }
      const extracted = extractXmlTextNodes(content, onlyBoxes);
      if (onlyBoxes && extracted.length > 0) {
        hadTextBoxes = true;
      }
      return extracted;
    };

    const boxLines = await inspectXml('word/document.xml', true);
    textboxAndFooterLines.push(...boxLines);

    for (const fileName of Object.keys(zip.files)) {
      if (/^word\/header\d*\.xml$/i.test(fileName)) {
        headerLines.push(...(await inspectXml(fileName, false)));
      } else if (/^word\/footer\d*\.xml$/i.test(fileName)) {
        textboxAndFooterLines.push(...(await inspectXml(fileName, false)));
      }
    }
  } catch (err) {
    warnings.push(
      `补充扫描 Word 文本框/页眉页脚时遇到提示：${err instanceof Error ? err.message : '跳过补充扫描'}`
    );
  }

  // Deduplicate supplemental lines against primary lines
  const seen = new Set(primaryLines.map((l) => l.replace(/\s+/g, '').toLowerCase()));
  const dedupe = (list: string[]) =>
    list.filter((l) => {
      const norm = l.replace(/\s+/g, '').toLowerCase();
      if (!norm || seen.has(norm)) return false;
      seen.add(norm);
      return true;
    });

  const uniqueHeaders = dedupe(headerLines);
  const uniqueAfterBody = dedupe(textboxAndFooterLines);
  const extraCount = uniqueHeaders.length + uniqueAfterBody.length;

  if ((hadTextBoxes || extraCount > 0) && extraCount > 0) {
    warnings.push(`检测到 Word 浮动文本框或页眉页脚，已按顺序补全 ${extraCount} 行遗漏内容。`);
  }

  const allLines = [...uniqueHeaders, ...primaryLines, ...uniqueAfterBody];
  return {
    rawText: allLines.join('\n').trim(),
    links,
    hadTextBoxes,
    warnings,
  };
}
