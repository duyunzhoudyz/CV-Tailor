import { ByokConfig, probeVisionCapability } from '../../byok/byokClient';
import { importFromJsonPayload } from '../importExport';
import { ResumeDocument } from '../resumeSchema';
import { auditResumeDocument, ResumeAuditReport } from '../../methodology/resumeAuditEngine';
import {
  analyzeJdGapWithMaster,
  extractJobMetadataFromJd,
  type JdGapAnalysisReport,
} from '../../methodology/jdGapAnalyzer';
import { sniffResumeFile } from './fileSniffer';
import { extractPdfResume } from './pdfExtractor';
import { extractDocxResume } from './docxExtractor';
import { mapRawTextToResumeByRules } from './ruleResumeMapper';
import { refineResumeWithByokParser } from './aiResumeMapper';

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

  const enrichedDoc: ResumeDocument =
    effectiveJd !== params.document.targetJd || effectiveRole !== params.document.targetRole
      ? {
          ...params.document,
          targetJd: effectiveJd,
          targetRole: effectiveRole,
        }
      : params.document;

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
    rawText: params.rawText,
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
}): Promise<ParsedResumeImportPreview> {
  const sniff = await sniffResumeFile(params.file);
  if (sniff.error) {
    throw new Error(sniff.error);
  }

  if (sniff.kind === 'json') {
    const text = await params.file.text();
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
  let pageImages: Awaited<ReturnType<typeof extractPdfResume>>['pageImages'];
  let isScanned = false;
  let visionSupported = false;

  if (sniff.kind === 'pdf') {
    sourceFormat = 'pdf';
    // Extract the text layer first so text-based PDFs incur zero vision-probe network latency.
    const pdfRes = await extractPdfResume(params.file, {
      renderImagesForVision: false,
    });
    rawText = pdfRes.rawText;
    links = pdfRes.links;
    warnings = [...pdfRes.warnings];
    pageImages = pdfRes.pageImages;
    isScanned = pdfRes.isLikelyScannedOrGarbled;

    if (isScanned && params.useAiRefinement && params.byokConfig) {
      // Probe vision capability and render page images only when the PDF is actually scanned or garbled.
      const probe = await probeVisionCapability(params.byokConfig);
      visionSupported = probe.supported;
      if (visionSupported) {
        const visionPdfRes = await extractPdfResume(params.file, {
          renderImagesForVision: true,
        });
        pageImages = visionPdfRes.pageImages;
        if (visionPdfRes.warnings.length > 0) {
          warnings = Array.from(new Set([...warnings, ...visionPdfRes.warnings]));
        }
      }
    }
  } else if (sniff.kind === 'docx') {
    sourceFormat = 'docx';
    const docxRes = await extractDocxResume(params.file);
    rawText = docxRes.rawText;
    links = docxRes.links;
    warnings = [...docxRes.warnings];
  } else {
    sourceFormat = 'text';
    rawText = (await params.file.text()).replace(/^\uFEFF/, '').trim();
  }

  if (!rawText && (!pageImages || pageImages.length === 0)) {
    throw new Error('未能从文件中提取到有效文字，请确认文件未加密或尝试直接粘贴简历原文。');
  }

  const ruleResult = mapRawTextToResumeByRules({
    rawText,
    fileName: params.file.name,
    sourceFormat,
    extraLinks: links,
    extractorWarnings: warnings,
  });

  const canUseAi =
    Boolean(params.useAiRefinement) &&
    Boolean(
      params.byokConfig &&
        (params.byokConfig.apiKey.trim() ||
          params.byokConfig.protocol === 'ollama' ||
          /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(params.byokConfig.baseUrl))
    );

  if (canUseAi && params.byokConfig) {
    const visionImages = isScanned && visionSupported ? pageImages : undefined;
    // Skip text-only AI call when a scanned PDF has nearly empty/garbled text and no vision model is active
    if (isScanned && (!visionImages || visionImages.length === 0)) {
      ruleResult.warnings.push(
        '当前配置的模型不支持多模态视觉直读，已跳过纯文本 AI 精解析；请切换至 DeepSeek V4.1 Flash / 通义千问 VL / Kimi 等多模态模型或直接粘贴原文。'
      );
    } else {
      try {
        const aiDoc = await refineResumeWithByokParser({
          config: params.byokConfig,
          rawText,
          fileName: params.file.name,
          sourceFormat,
          ruleBaseline: ruleResult,
          pageImages: visionImages,
        });
        return finalizeParsedPreview({
          document: aiDoc,
          sourceFileName: params.file.name,
          sourceFormat,
          parserEngine: visionImages ? 'byok-vision' : 'byok-text',
          rawText,
          mappedCoverageRate: aiDoc.importMeta?.mappedCoverageRate ?? ruleResult.mappedCoverageRate,
          warnings: aiDoc.importMeta?.warnings ?? ruleResult.warnings,
          targetJd: params.targetJd,
          targetRole: params.targetRole,
          masterDoc: params.masterDoc,
        });
      } catch (err) {
        ruleResult.warnings.push(
          `BYOK 语义精解析降级为本地规则解析：${err instanceof Error ? err.message : String(err)}`
        );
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
}): Promise<ParsedResumeImportPreview> {
  const cleaned = params.rawText.trim();
  if (cleaned.length < 20) {
    throw new Error('粘贴的简历正文过短（至少 20 字），请粘贴完整简历文本。');
  }
  const fileName = params.label || 'pasted-resume.txt';
  const ruleResult = mapRawTextToResumeByRules({
    rawText: cleaned,
    fileName,
    sourceFormat: 'text',
  });

  const canUseAi =
    Boolean(params.useAiRefinement) &&
    Boolean(
      params.byokConfig &&
        (params.byokConfig.apiKey.trim() ||
          params.byokConfig.protocol === 'ollama' ||
          /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(params.byokConfig.baseUrl))
    );

  if (canUseAi && params.byokConfig) {
    try {
      const aiDoc = await refineResumeWithByokParser({
        config: params.byokConfig,
        rawText: cleaned,
        fileName,
        sourceFormat: 'text',
        ruleBaseline: ruleResult,
      });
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
