export type SniffedFileKind = 'pdf' | 'docx' | 'legacy-doc' | 'json' | 'text' | 'unknown';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_DOCX_ENTRIES = 1024;
const MAX_DOCX_UNCOMPRESSED_MIB = 18;
export const MAX_DOCX_UNCOMPRESSED_BYTES = MAX_DOCX_UNCOMPRESSED_MIB * 1024 * 1024;
export const DOCX_UNCOMPRESSED_LIMIT_MESSAGE =
  `DOCX 累计解压体积超过 ${MAX_DOCX_UNCOMPRESSED_MIB} MiB 限制，已中止解析。请删减文档内容或粘贴简历全文。`;
export const INVALID_DOCX_ZIP_MESSAGE =
  '文件压缩结构已损坏，无法作为 Word (.docx) 解析，请确认文件完整或改用粘贴全文。';

export interface FileSniffResult {
  kind: SniffedFileKind;
  fileName: string;
  sizeBytes: number;
  error?: string;
}

export async function readResumeBlob(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error('读取文件字节失败'));
    reader.readAsArrayBuffer(blob);
  });
}

export function getResumeFileSizeError(size: number): string | undefined {
  if (size === 0) return '上传的文件为空，请重新选择有效的简历文件。';
  if (size > MAX_UPLOAD_BYTES) {
    return `文件体积 (${(size / 1024 / 1024).toFixed(1)} MB) 超过 10 MB 限制，请压缩图片或直接粘贴文本。`;
  }
}

/** Check the central directory before JSZip loads it or any entry is inflated. */
export function assertDocxArchiveLimits(buffer: ArrayBuffer): void {
  const zip = new DataView(buffer);
  const endRecordSize = 22;
  const fileHeaderSize = 46;
  const earliestEnd = Math.max(0, zip.byteLength - endRecordSize - 0xffff);
  let end = zip.byteLength - 4;
  while (end >= earliestEnd && zip.getUint32(end, true) !== 0x06054b50) end--;
  if (
    end < earliestEnd ||
    end + endRecordSize > zip.byteLength ||
    end + endRecordSize + zip.getUint16(end + 20, true) !== zip.byteLength
  ) {
    throw new Error(INVALID_DOCX_ZIP_MESSAGE);
  }

  const declaredEntries = zip.getUint16(end + 10, true);
  const entryLimitMessage = `DOCX 压缩包条目数超过 ${MAX_DOCX_ENTRIES} 项限制，已中止解析。请重新保存文档或粘贴简历全文。`;
  if (declaredEntries > MAX_DOCX_ENTRIES) throw new Error(entryLimitMessage);

  const directoryStart = end - zip.getUint32(end + 12, true);
  if (
    zip.getUint32(end + 4, true) !== 0 ||
    zip.getUint16(end + 8, true) !== declaredEntries ||
    directoryStart < zip.getUint32(end + 16, true)
  ) {
    throw new Error(INVALID_DOCX_ZIP_MESSAGE);
  }

  // Count raw records, including duplicate names that JSZip would collapse.
  let entries = 0;
  let uncompressedBytes = 0;
  let offset = directoryStart;
  while (offset < end) {
    if (++entries > MAX_DOCX_ENTRIES) throw new Error(entryLimitMessage);
    if (offset + fileHeaderSize > end || zip.getUint32(offset, true) !== 0x02014b50) {
      throw new Error(INVALID_DOCX_ZIP_MESSAGE);
    }
    uncompressedBytes += zip.getUint32(offset + 24, true);
    if (uncompressedBytes > MAX_DOCX_UNCOMPRESSED_BYTES) {
      throw new Error(DOCX_UNCOMPRESSED_LIMIT_MESSAGE);
    }
    const variableSize = zip.getUint16(offset + 28, true) + zip.getUint16(offset + 30, true) + zip.getUint16(offset + 32, true);
    offset += fileHeaderSize + variableSize;
  }
  if (offset !== end || entries !== declaredEntries) throw new Error(INVALID_DOCX_ZIP_MESSAGE);
}

/**
 * Detects real file format via magic bytes before falling back to extension,
 * preventing crashes when users rename a legacy .doc to .docx or upload disguised HTML.
 */
export async function sniffResumeFile(file: File): Promise<FileSniffResult> {
  const base: FileSniffResult = {
    kind: 'unknown',
    fileName: file.name,
    sizeBytes: file.size,
  };

  const sizeError = getResumeFileSizeError(file.size);
  if (sizeError) return { ...base, error: sizeError };

  const bytes = new Uint8Array(await readResumeBlob(file.slice(0, 16)));
  const ext = file.name.split('.').pop()?.toLowerCase() || '';

  // %PDF- (25 50 44 46 2D)
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return { ...base, kind: 'pdf' };
  }

  // ZIP / OOXML .docx (50 4B 03 04)
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  ) {
    if (ext === 'docx' || ext === 'doc' || ext === '') {
      try {
        assertDocxArchiveLimits(await readResumeBlob(file));
        return { ...base, kind: 'docx' };
      } catch (err) {
        return { ...base, error: err instanceof Error ? err.message : INVALID_DOCX_ZIP_MESSAGE };
      }
    }
    return {
      ...base,
      kind: 'unknown',
      error: `检测到 ZIP 压缩包格式（.${ext}），但并非 Word (.docx) 简历文件，请上传 .docx / .pdf / .json 文件。`,
    };
  }

  // Legacy OLE2 .doc (D0 CF 11 E0 A1 B1 1A E1)
  if (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  ) {
    return {
      ...base,
      kind: 'legacy-doc',
      error:
        '检测到旧版 Word 97-2003 二进制格式 (.doc)。纯浏览器无法高保真解析 OLE2 格式，请在 Word/WPS 中「另存为 .docx」或「导出 PDF」后上传，或直接切换到下方「粘贴简历全文」入口。',
    };
  }

  if (ext === 'json') {
    return { ...base, kind: 'json' };
  }
  if (ext === 'txt' || ext === 'md' || ext === 'markdown') {
    return { ...base, kind: 'text' };
  }

  // Heuristic check for UTF-8 JSON or plain text
  const previewText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes)
    .replace(/^\uFEFF/, '')
    .trim();
  if (previewText.startsWith('{') || previewText.startsWith('[')) {
    return { ...base, kind: 'json' };
  }

  return {
    ...base,
    kind: 'unknown',
    error: `不支持的文件格式（${file.name}）。目前支持 PDF (.pdf)、Word (.docx)、JSON (.json) 与 Markdown/纯文本 (.md/.txt)。`,
  };
}
