export type SniffedFileKind = 'pdf' | 'docx' | 'legacy-doc' | 'json' | 'text' | 'unknown';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export interface FileSniffResult {
  kind: SniffedFileKind;
  fileName: string;
  sizeBytes: number;
  error?: string;
}

async function readBlobHeadBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer());
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error || new Error('读取文件头部字节失败'));
    reader.readAsArrayBuffer(blob);
  });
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

  if (file.size === 0) {
    return { ...base, error: '上传的文件为空，请重新选择有效的简历文件。' };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      ...base,
      error: `文件体积 (${(file.size / 1024 / 1024).toFixed(1)} MB) 超过 10 MB 限制，请压缩图片或直接粘贴文本。`,
    };
  }

  const bytes = await readBlobHeadBytes(file.slice(0, 16));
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
      return { ...base, kind: 'docx' };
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
