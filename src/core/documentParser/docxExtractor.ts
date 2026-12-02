import type JSZip from 'jszip';
import {
  assertDocxArchiveLimits,
  DOCX_UNCOMPRESSED_LIMIT_MESSAGE,
  getResumeFileSizeError,
  INVALID_DOCX_ZIP_MESSAGE,
  MAX_DOCX_UNCOMPRESSED_BYTES,
  readResumeBlob,
} from './fileSniffer';
import { isExtractedResumeSectionTitle } from './layoutOrder';
import { enforceExtractedTextBudget } from './pdfExtractor';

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
    const validXmlChar = codePoint === 0x9 || codePoint === 0xa || codePoint === 0xd ||
      (codePoint >= 0x20 && codePoint <= 0xd7ff) || (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
      (codePoint >= 0x10000 && codePoint <= 0x10ffff);
    return validXmlChar ? String.fromCodePoint(codePoint) : '';
  });
}

function normalizeTextBlock(text: string): string {
  return text.replace(/ +/g, ' ').replace(/^ +| +$| *([\t\n]) */g, '$1');
}

const HTML_BLOCK_END = /<\/(?:h[1-6]|p|li|div)>/gi;

function htmlText(html: string): string {
  const decoded = decodeXmlEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));
  return normalizeTextBlock(decoded);
}

function htmlToStructuredLines(html: string): { lines: string[]; links: string[] } {
  const links = Array.from(html.matchAll(/href="(https?:\/\/[^"\s]+)"/gi), (match) => decodeXmlEntities(match[1]));
  const lines: string[] = [];
  // Close rows after their cells, including nested tables without mixing their columns into the parent row.
  const rows: Array<{ cells: string[]; cell?: { start: number; parts: string[] } }> = [];
  const appendBlocks = (fragment: string) => {
    for (const block of fragment.split(HTML_BLOCK_END)) {
      const text = htmlText(block);
      if (text) lines.push(text);
    }
  };
  const tables: Array<{ rows: string[][] }> = [];
  const appendTable = (table: { rows: string[][] }, output: string[]) => {
    const columns = table.rows[0]?.length ?? 0;
    let multilineRows = 0;
    let hasSectionTitle = false;
    for (const cells of table.rows) {
      if (cells.filter((cell) => cell.includes('\n')).length >= 2) multilineRows++;
      hasSectionTitle ||= cells.some((cell) => cell.split('\n').some(isExtractedResumeSectionTitle));
    }
    if (columns >= 2 && columns <= 3 && table.rows.every((cells) => cells.length === columns) &&
        (hasSectionTitle || multilineRows > table.rows.length / 2)) {
      const blocks = Array.from({ length: columns }, (_, column) =>
        table.rows.map((cells) => cells[column]).filter(Boolean).join('\n'));
      output.push(blocks.filter(Boolean).join('\n\n'));
    } else {
      for (const cells of table.rows) output.push(cells.join('\t'));
    }
  };
  let outsideStart = 0;
  for (const match of html.matchAll(/<(\/?)(table|tr|td|th)(?=[\s>])[^>]*>/gi)) {
    const [tag, closing, name] = match;
    const end = match.index + tag.length;
    const row = rows.at(-1);
    const kind = name.toLowerCase();
    if (kind === 'table') {
      if (!closing) {
        if (!row) appendBlocks(html.slice(outsideStart, match.index));
        else if (row.cell) {
          const text = htmlText(html.slice(row.cell.start, match.index).replace(HTML_BLOCK_END, '\n')).trim();
          if (text) row.cell.parts.push(text);
        }
        tables.push({ rows: [] });
      } else {
        const table = tables.pop();
        if (table) appendTable(table, row?.cell?.parts ?? lines);
        if (row?.cell) row.cell.start = end;
      }
      outsideStart = end;
    } else if (kind !== 'tr') {
      if (!row) continue;
      if (!closing) row.cell = { start: end, parts: [] };
      else if (row.cell) {
        const text = htmlText(html.slice(row.cell.start, match.index).replace(HTML_BLOCK_END, '\n')).trim();
        if (text) row.cell.parts.push(text);
        row.cells.push(row.cell.parts.join('\n'));
        row.cell = undefined;
      }
    } else if (!closing) {
      rows.push({ cells: [] });
    } else if (row) {
      rows.pop();
      if (row.cells.some(Boolean)) tables.at(-1)?.rows.push(row.cells);
    }
  }
  appendBlocks(html.slice(outsideStart));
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
export async function extractDocxResume(file: File, options?: { signal?: AbortSignal }): Promise<DocxExtractionResult> {
  const signal = options?.signal;
  signal?.throwIfAborted();
  const sizeError = getResumeFileSizeError(file.size);
  if (sizeError) throw new Error(sizeError);
  const arrayBuffer = await readResumeBlob(file);
  signal?.throwIfAborted();
  assertDocxArchiveLimits(arrayBuffer);

  const { default: JSZipLibrary } = await import('jszip');
  let zip: JSZip;
  try {
    zip = await JSZipLibrary.loadAsync(arrayBuffer);
  } catch (cause) {
    throw new Error(INVALID_DOCX_ZIP_MESSAGE, { cause });
  }
  signal?.throwIfAborted();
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
          if (signal?.aborted) {
            stopped = true;
            stream.pause();
            reject(signal.reason);
            return;
          }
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
  let bodyChanged = false;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const isBody = entry.name === 'word/document.xml';
    const target = isBody ? textboxLines
      : /^word\/header\d*\.xml$/i.test(entry.name) ? headerLines
      : /^word\/footer\d*\.xml$/i.test(entry.name) ? footerLines
      : undefined;
    const content = await readEntry(entry, target !== undefined);
    signal?.throwIfAborted();
    if (isBody) {
      // Mammoth drops carriage returns and omits page/column breaks from its HTML.
      const normalizedBody = content.replace(
        /(<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>)|<w:(cr|br)\b[^>]*\/>/g,
        (tag, protectedMarkup: string | undefined, kind: string | undefined) =>
          !protectedMarkup && (kind === 'cr' || /\sw:type\s*=\s*(?:"(?:page|column)"|'(?:page|column)')/.test(tag))
            ? '<w:br/>' : tag,
      );
      bodyChanged = normalizedBody !== content;
      if (bodyChanged) zip.file(entry.name, normalizedBody);
    }
    if (!target) continue;
    try {
      for (const block of extractXmlTextNodes(content, isBody)) target.push(block);
    } catch (err) {
      warnings.push(`Word 部件 ${entry.name} 的补充解析失败，已跳过。${err instanceof Error ? err.message : ''}`);
    }
  }

  const { default: mammoth } = await import('mammoth');
  const normalizedBuffer = bodyChanged ? await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' }) : arrayBuffer;
  signal?.throwIfAborted();
  const mammothInput =
    typeof Buffer !== 'undefined' && typeof process !== 'undefined' && process.versions?.node
      ? { buffer: Buffer.from(normalizedBuffer) }
      : { arrayBuffer: normalizedBuffer };
  const mammothRes = await mammoth.convertToHtml(mammothInput, {
    // Text extraction discards image tags, so Mammoth need not inflate images again.
    convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
  });
  signal?.throwIfAborted();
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

  const rawText = [...uniqueHeaders, ...primaryLines, ...uniqueAfterBody].join('\n');
  enforceExtractedTextBudget(rawText);
  return {
    rawText,
    links,
    hadTextBoxes: textboxLines.length > 0,
    warnings,
  };
}
