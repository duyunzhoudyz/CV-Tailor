import { isByokConfigUsable, probeVisionCapability, type ByokConfig } from '../../byok/byokClient';
import { stripUntrustedFenceTags } from '../../byok/promptSecurity';
import { importFromJsonPayload } from '../importExport';
import { ResumeDocument } from '../resumeSchema';
import { auditResumeDocument, ResumeAuditReport } from '../../methodology/resumeAuditEngine';
import {
  analyzeJdGapWithMaster,
  extractJobMetadataFromJd,
  type JdGapAnalysisReport,
} from '../../methodology/jdGapAnalyzer';
import { sniffResumeFile } from './fileSniffer';
import { extractPdfResume, ResumeImportError, type PdfExtractionResult } from './pdfExtractor';
import { extractDocxResume } from './docxExtractor';
import { mapRawTextToResumeByRules } from './ruleResumeMapper';
import { refineResumeWithByokParser } from './aiResumeMapper';

export { ResumeImportError } from './pdfExtractor';

const MAX_RESUME_TEXT_CHARS = 100_000;

function enforceTextBudget(text: string) {
  if (text.length > MAX_RESUME_TEXT_CHARS) {
    throw new ResumeImportError('TEXT_TOO_LONG', `简历文本超过 ${MAX_RESUME_TEXT_CHARS} 字。`);
  }
}

// The existing mapper accepts a fetch adapter; keep its timeout as well as the import's cancellation.
function createAbortableParserFetch(signal: AbortSignal | undefined): typeof fetch | undefined {
  if (!signal) return undefined;
  return (input, options) => {
    signal.throwIfAborted();
    return fetch(input, { ...options, signal: options?.signal ? AbortSignal.any([signal, options.signal]) : signal });
  };
}

export interface ParsedResumeImportPreview {
  document: ResumeDocument;
  initialAudit: ResumeAuditReport;
  jdGapReport: JdGapAnalysisReport;
  sourceFileName: string;
  sourceFormat: 'pdf' | 'docx' | 'text' | 'json';
  parserEngine: 'rule' | 'byok-text' | 'byok-vision' | 'json';
  rawText: string;
  mappedCoverageRate: number;
  warnings: string[];
}

function finalizeParsedPreview(params: {
  document: ResumeDocument;
  sourceFileName: string;
  sourceFormat: 'pdf' | 'docx' | 'text' | 'json';
  parserEngine: 'rule' | 'byok-text' | 'byok-vision' | 'json';
  rawText: string;
  mappedCoverageRate: number;
  warnings: string[];
  targetJd?: string;
  targetRole?: string;
  masterDoc?: ResumeDocument | null;
}): ParsedResumeImportPreview {
  const incomingJd = (params.targetJd ?? '').trim();
  const incomingRole = (params.targetRole ?? '').trim();
  const effectiveJd = incomingJd || params.document.targetJd.trim();

  // 0-LLM 自动补全目标岗位：显式 targetRole > 传入 JD 抽取的岗位（当原 targetRole 为空或仅为规则解析复制的老头衔）> 原文档 targetRole
  const docTargetRole = params.document.targetRole.trim();
  const isRuleMirroredHeadline =
    Boolean(docTargetRole) && docTargetRole === params.document.basics.headline.trim();
  let effectiveRole = incomingRole || docTargetRole;
  if (!incomingRole && effectiveJd && (!docTargetRole || (incomingJd && isRuleMirroredHeadline))) {
    const inferredRole = extractJobMetadataFromJd(effectiveJd).role;
    if (inferredRole) {
      effectiveRole = inferredRole;
    }
  }

  let enrichedDoc: ResumeDocument =
    effectiveJd !== params.document.targetJd || effectiveRole !== params.document.targetRole
      ? {
          ...params.document,
          targetJd: effectiveJd,
          targetRole: effectiveRole,
        }
      : params.document;
  if (enrichedDoc.importMeta && params.sourceFormat !== 'json') {
    enrichedDoc = {
      ...enrichedDoc,
      importMeta: {
        ...enrichedDoc.importMeta,
        warnings: params.warnings,
        mappedCoverageRate: params.mappedCoverageRate,
      },
    };
  }

  return {
    document: enrichedDoc,
    initialAudit: auditResumeDocument(enrichedDoc),
    jdGapReport: analyzeJdGapWithMaster({
      currentDoc: enrichedDoc,
      masterDoc: params.masterDoc,
      targetJd: effectiveJd,
    }),
    sourceFileName: params.sourceFileName,
    sourceFormat: params.sourceFormat,
    parserEngine: params.parserEngine,
    rawText: params.sourceFormat === 'json' ? params.rawText : stripUntrustedFenceTags(params.rawText),
    mappedCoverageRate: params.mappedCoverageRate,
    warnings: params.warnings,
  };
}

export async function parseResumeFile(params: {
  file: File;
  fallbackBase: ResumeDocument;
  byokConfig?: ByokConfig;
  useAiRefinement?: boolean;
  targetJd?: string;
  targetRole?: string;
  masterDoc?: ResumeDocument | null;
  signal?: AbortSignal;
}): Promise<ParsedResumeImportPreview> {
  const { signal } = params;
  signal?.throwIfAborted();
  const sniff = await sniffResumeFile(params.file);
  signal?.throwIfAborted();
  if (sniff.error) {
    throw new Error(sniff.error);
  }

  if (sniff.kind === 'json') {
    const text = await params.file.text();
    signal?.throwIfAborted();
    const doc = importFromJsonPayload(text, params.fallbackBase);
    return finalizeParsedPreview({
      document: doc,
      sourceFileName: params.file.name,
      sourceFormat: 'json',
      parserEngine: 'json',
      rawText: text.slice(0, 12000),
      mappedCoverageRate: 100,
      warnings: [],
      targetJd: params.targetJd,
      targetRole: params.targetRole,
      masterDoc: params.masterDoc,
    });
  }

  let rawText = '';
  let links: string[] = [];
  let warnings: string[] = [];
  let sourceFormat: 'pdf' | 'docx' | 'text' = 'text';
  let pageImages: PdfExtractionResult['pageImages'];
  let pdfPages: { total: number; readable: number } | undefined;
  let needsVision = false;
  const byokConfig = params.useAiRefinement && params.byokConfig && isByokConfigUsable(params.byokConfig)
    ? params.byokConfig
    : undefined;
  const visionGuidance = '请使用支持视觉读取的模型（如 deepseek-flash）补读，或直接粘贴简历原文。';

  if (sniff.kind === 'pdf') {
    sourceFormat = 'pdf';
    const pdfRes = await extractPdfResume(params.file, {
      signal,
      renderImagesForVision: byokConfig ? async () => (await probeVisionCapability(byokConfig, fetch, { signal })).supported : false,
    });
    rawText = pdfRes.rawText;
    links = pdfRes.links;
    warnings = [...pdfRes.warnings];
    pageImages = pdfRes.pageImages;
    needsVision = pdfRes.isLikelyScannedOrGarbled;
    pdfPages = { total: pdfRes.pageCount, readable: pdfRes.pages.filter((page) => !page.needsVision).length };
  } else if (sniff.kind === 'docx') {
    sourceFormat = 'docx';
    const docxRes = await extractDocxResume(params.file, { signal });
    rawText = docxRes.rawText;
    links = docxRes.links;
    warnings = [...docxRes.warnings];
  } else {
    sourceFormat = 'text';
    rawText = await params.file.text();
    enforceTextBudget(rawText);
    rawText = rawText.replace(/^\uFEFF/, '').trim();
  }
  signal?.throwIfAborted();

  if (!stripUntrustedFenceTags(rawText).trim() && (!pageImages || pageImages.length === 0)) {
    if (needsVision) throw new Error(['PDF 未提取到有效文字。', ...warnings, visionGuidance].join(' '));
    throw new Error('未能从文件中提取到有效文字，请确认文件未加密或尝试直接粘贴简历原文。');
  }

  const ruleResult = mapRawTextToResumeByRules({
    rawText,
    fileName: params.file.name,
    sourceFormat,
    extraLinks: links,
    extractorWarnings: warnings,
  });

  const hasVisionImages = Boolean(pageImages?.length);
  if (needsVision && !hasVisionImages) ruleResult.warnings.push(visionGuidance);
  if (byokConfig && (hasVisionImages || !pdfPages || pdfPages.readable > 0)) {
    try {
      const aiDoc = await refineResumeWithByokParser({
        config: byokConfig,
        rawText,
        fileName: params.file.name,
        sourceFormat,
        ruleBaseline: ruleResult,
        pageImages,
        pdfPages,
        fetchImpl: createAbortableParserFetch(signal),
      });
      signal?.throwIfAborted();
      return finalizeParsedPreview({
        document: aiDoc,
        sourceFileName: params.file.name,
        sourceFormat,
        parserEngine: hasVisionImages ? 'byok-vision' : 'byok-text',
        rawText,
        mappedCoverageRate: aiDoc.importMeta?.mappedCoverageRate ?? ruleResult.mappedCoverageRate,
        warnings: aiDoc.importMeta?.warnings ?? ruleResult.warnings,
        targetJd: params.targetJd,
        targetRole: params.targetRole,
        masterDoc: params.masterDoc,
      });
    } catch (err) {
      signal?.throwIfAborted();
      ruleResult.warnings.push(
        `BYOK 语义精解析降级为本地规则解析：${err instanceof Error ? err.message : String(err)}`
      );
      if (pageImages?.length) {
        const imagePages = pageImages.map((image) => image.pageNumber).join('、');
        ruleResult.warnings.push(`第 ${imagePages} 页未取得可用的视觉解析结果。`);
      }
    }
  }

  return finalizeParsedPreview({
    document: ruleResult.document,
    sourceFileName: params.file.name,
    sourceFormat,
    parserEngine: 'rule',
    rawText,
    mappedCoverageRate: ruleResult.mappedCoverageRate,
    warnings: ruleResult.warnings,
    targetJd: params.targetJd,
    targetRole: params.targetRole,
    masterDoc: params.masterDoc,
  });
}

export async function parseResumeRawText(params: {
  rawText: string;
  label?: string;
  byokConfig?: ByokConfig;
  useAiRefinement?: boolean;
  targetJd?: string;
  targetRole?: string;
  masterDoc?: ResumeDocument | null;
  signal?: AbortSignal;
}): Promise<ParsedResumeImportPreview> {
  const { signal } = params;
  signal?.throwIfAborted();
  enforceTextBudget(params.rawText);
  const cleaned = params.rawText.trim();
  if (stripUntrustedFenceTags(cleaned).trim().length < 20) {
    throw new ResumeImportError('TEXT_TOO_SHORT', '粘贴的简历正文过短（至少 20 字）。');
  }
  const fileName = params.label || 'pasted-resume.txt';
  const ruleResult = mapRawTextToResumeByRules({
    rawText: cleaned,
    fileName,
    sourceFormat: 'text',
  });

  if (params.useAiRefinement && params.byokConfig && isByokConfigUsable(params.byokConfig)) {
    try {
      const aiDoc = await refineResumeWithByokParser({
        config: params.byokConfig,
        rawText: cleaned,
        fileName,
        sourceFormat: 'text',
        ruleBaseline: ruleResult,
        fetchImpl: createAbortableParserFetch(signal),
      });
      signal?.throwIfAborted();
      return finalizeParsedPreview({
        document: aiDoc,
        sourceFileName: fileName,
        sourceFormat: 'text',
        parserEngine: 'byok-text',
        rawText: cleaned,
        mappedCoverageRate: aiDoc.importMeta?.mappedCoverageRate ?? ruleResult.mappedCoverageRate,
        warnings: aiDoc.importMeta?.warnings ?? ruleResult.warnings,
        targetJd: params.targetJd,
        targetRole: params.targetRole,
        masterDoc: params.masterDoc,
      });
    } catch (err) {
      signal?.throwIfAborted();
      ruleResult.warnings.push(
        `BYOK 语义精解析降级为本地规则解析：${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return finalizeParsedPreview({
    document: ruleResult.document,
    sourceFileName: fileName,
    sourceFormat: 'text',
    parserEngine: 'rule',
    rawText: cleaned,
    mappedCoverageRate: ruleResult.mappedCoverageRate,
    warnings: ruleResult.warnings,
    targetJd: params.targetJd,
    targetRole: params.targetRole,
    masterDoc: params.masterDoc,
  });
}
