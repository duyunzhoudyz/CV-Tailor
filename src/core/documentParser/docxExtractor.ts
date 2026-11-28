import type JSZip from 'jszip';
import {
  assertDocxArchiveLimits,
  DOCX_UNCOMPRESSED_LIMIT_MESSAGE,
  getResumeFileSizeError,
  INVALID_DOCX_ZIP_MESSAGE,
  MAX_DOCX_UNCOMPRESSED_BYTES,
  readResumeBlob,
} from './fileSniffer';

export interface DocxExtractionResult {
  rawText: string;
  links: string[];
  hadTextBoxes: boolean;
  warnings: string[];
}

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function decodeXmlEntities(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (_, entity: string) => {
    if (!entity.startsWith('#')) return NAMED_ENTITIES[entity];
    const codePoint = entity[1] === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
    return codePoint > 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : '';
  });
}

function normalizeTextBlock(text: string): string {
  return text.replace(/ +/g, ' ').replace(/^ +| +$| *([\t\n]) */g, '$1');
}

function htmlToStructuredLines(html: string): { lines: string[]; links: string[] } {
  const links = Array.from(html.matchAll(/href="(https?:\/\/[^"]+)"/gi), (match) => match[1]);
  const lines = html
    .split(/<\/(?:h[1-6]|p|li|tr|div)>/gi)
    .map((block) => block
      .split(/<\/t[dh]>/gi)
      .map((cell) => normalizeTextBlock(decodeXmlEntities(cell.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))))
      .filter(Boolean)
      .join('\t')
    )
    .filter(Boolean);
  return { lines, links: Array.from(new Set(links)) };
}

function extractXmlTextNodes(xml: string, onlyTextBoxes: boolean): string[] {
  const blocks: string[] = [];
  let parts: string[] = [];
  let textboxDepth = 0;
  let paragraphDepth = 0;
  let propertiesDepth = 0;
  let inText = false;
  const finishBlock = () => {
    const block = normalizeTextBlock(parts.join(''));
    if (block) blocks.push(block);
    parts = [];
  };

  const tokens = /(<!--|<!\[CDATA\[|<\?)|<(\/?)([\w:.-]+)(?=[\s/>])(?:[^<>"']|"[^"<]*"|'[^'<]*')*>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokens.exec(xml)) !== null) {
    const [token, markup, closing, name, text] = match;
    if (markup) {
      const terminator = markup === '<!--' ? '-->' : markup === '<?' ? '?>' : ']]>';
      const close = xml.indexOf(terminator, tokens.lastIndex);
      if (close < 0) throw new Error('Word XML 标记未闭合。');
      if (inText && markup === '<![CDATA[') parts.push(xml.slice(tokens.lastIndex, close));
      tokens.lastIndex = close + terminator.length;
      continue;
    }

    const selfClosing = token.endsWith('/>');
    if (onlyTextBoxes && name === 'w:txbxContent' && !selfClosing) {
      textboxDepth += closing ? -1 : 1;
    }
    if (onlyTextBoxes && textboxDepth <= 0) continue;

    if (name === 'w:p') {
      finishBlock();
      if (!selfClosing) paragraphDepth += closing ? -1 : 1;
    } else if (paragraphDepth > 0) {
      if (name === 'w:pPr' && !selfClosing) {
        propertiesDepth += closing ? -1 : 1;
      } else if (name === 'w:t') {
        inText = !closing && !selfClosing;
      } else if (inText && text !== undefined) {
        parts.push(decodeXmlEntities(text));
      } else if (!closing && propertiesDepth === 0) {
        // Tab stops in w:pPr describe alignment, while w:tab in the text inserts a separator.
        if (name === 'w:tab') parts.push('\t');
        if (name === 'w:br' || name === 'w:cr') parts.push('\n');
      }
    }
  }
  if (textboxDepth !== 0 || paragraphDepth !== 0 || propertiesDepth !== 0 || inText) {
    throw new Error('Word XML 段落结构不完整。');
  }
  return blocks;
}

/**
 * Pure frontend Word (.docx) extractor using lazy-loaded mammoth + jszip.
 * Supplements mammoth HTML output with headers, footers, and floating textboxes (w:txbxContent)
 * while preserving reading order (headers at top, body in middle, textboxes/footers after body).
 */
export async function extractDocxResume(file: File): Promise<DocxExtractionResult> {
  const sizeError = getResumeFileSizeError(file.size);
  if (sizeError) throw new Error(sizeError);
  const arrayBuffer = await readResumeBlob(file);
  assertDocxArchiveLimits(arrayBuffer);

  const { default: JSZipLibrary } = await import('jszip');
  let zip: JSZip;
  try {
    zip = await JSZipLibrary.loadAsync(arrayBuffer);
  } catch (cause) {
    throw new Error(INVALID_DOCX_ZIP_MESSAGE, { cause });
  }
  if (!zip.file('word/document.xml')) {
    throw new Error(
      '该文件虽为 ZIP 压缩格式，但并非合法的 Word (.docx) 文档（缺少 word/document.xml），请确认文件未误改后缀。'
    );
  }

  let uncompressedBytes = 0;
  const readEntry = (entry: JSZip.JSZipObject, asXml: boolean): Promise<string> =>
    new Promise((resolve, reject) => {
      // JSZip exposes internalStream at runtime, though JSZipObject omits it in its declarations.
      const stream = (entry as JSZip.JSZipObject & {
        internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>;
      }).internalStream('uint8array');
      const decoder = asXml ? new TextDecoder() : undefined;
      const chunks: string[] = [];
      let stopped = false;
      stream
        .on('data', (chunk) => {
          if (stopped) return;
          uncompressedBytes += chunk.byteLength;
          if (uncompressedBytes > MAX_DOCX_UNCOMPRESSED_BYTES) {
            stopped = true;
            stream.pause();
            reject(new Error(DOCX_UNCOMPRESSED_LIMIT_MESSAGE));
            return;
          }
          if (decoder) chunks.push(decoder.decode(chunk, { stream: true }));
        })
        .on('error', (cause) => reject(new Error(INVALID_DOCX_ZIP_MESSAGE, { cause })))
        .on('end', () => {
          if (!stopped) resolve(decoder ? chunks.join('') + decoder.decode() : '');
        })
        .resume();
    });

  const warnings: string[] = [];
  const headerLines: string[] = [];
  const textboxLines: string[] = [];
  const footerLines: string[] = [];
  // Mammoth can read additional parts through relationships. Check every file before it runs.
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const isBody = entry.name === 'word/document.xml';
    const target = isBody ? textboxLines
      : /^word\/header\d*\.xml$/i.test(entry.name) ? headerLines
      : /^word\/footer\d*\.xml$/i.test(entry.name) ? footerLines
      : undefined;
    const content = await readEntry(entry, target !== undefined);
    if (!target) continue;
    try {
      for (const block of extractXmlTextNodes(content, isBody)) target.push(block);
    } catch (err) {
      warnings.push(`Word 部件 ${entry.name} 的补充解析失败，已跳过。${err instanceof Error ? err.message : ''}`);
    }
  }

  const { default: mammoth } = await import('mammoth');
  const mammothInput =
    typeof Buffer !== 'undefined' && typeof process !== 'undefined' && process.versions?.node
      ? { buffer: Buffer.from(arrayBuffer) }
      : { arrayBuffer };
  const mammothRes = await mammoth.convertToHtml(mammothInput, {
    // Text extraction discards image tags, so Mammoth need not inflate images again.
    convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
  });
  const { lines: primaryLines, links } = htmlToStructuredLines(mammothRes.value || '');

  const seen = new Set(primaryLines);
  const dedupe = (list: string[]) =>
    list.filter((line) => {
      if (seen.has(line)) return false;
      seen.add(line);
      return true;
    });

  const uniqueHeaders = dedupe(headerLines);
  const uniqueAfterBody = dedupe([...textboxLines, ...footerLines]);
  const extraCount = uniqueHeaders.length + uniqueAfterBody.length;
  if (extraCount > 0) {
    warnings.push(`检测到 Word 浮动文本框或页眉页脚，已按顺序补全 ${extraCount} 个段落。`);
  }

  return {
    rawText: [...uniqueHeaders, ...primaryLines, ...uniqueAfterBody].join('\n'),
    links,
    hadTextBoxes: textboxLines.length > 0,
    warnings,
  };
}
