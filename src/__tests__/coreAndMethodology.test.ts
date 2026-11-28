import { describe, expect, it, vi, beforeEach } from 'vitest';
import JSZip from 'jszip';
import {
  getResumeContentFingerprint,
  migrateResumeDocument,
  normalizeDateToken,
  normalizeResumeDocument,
} from '../core/resumeSchema';
import { DEFAULT_RESUME_DOCUMENT, SAMPLE_PRESETS } from '../core/sampleResumes';
import {
  getEffectiveCapabilities,
  verifyLicenseKey,
} from '../core/editionManager';
import {
  exportAuditReportToMarkdown,
  exportToJsonResume,
  exportToMarkdown,
  importFromJsonPayload,
} from '../core/importExport';
import {
  auditResumeDocument,
  composeCoachingDraft,
  extractJdKeywords,
} from '../methodology/resumeAuditEngine';
import {
  DEFAULT_BYOK_CONFIG,
  ByokClientError,
  ByokConfig,
  PROVIDER_PRESETS,
  fetchAvailableByokModels,
  invokeByokModel,
} from '../byok/byokClient';
import {
  generateSignedShopKey,
  processLicenseAction,
  type LicenseRecord,
} from '../../api/license';
import { validateProxyTarget } from '../../api/byok-proxy';
import { getOrCreateDeviceId, redeemSingleUseLicense, verifyCurrentDeviceToken } from '../core/licenseService';
import { translateResumeToEnglishWithByok } from '../core/bilingualTranslator';
import { PRO_PRICING_PLANS } from '../core/editionManager';
import {
  buildLocalDeterministicRewriteSuggestion,
  computeReadableDiff,
  extractJsonObjectFromText,
  optimizeFullResumeBatchWithByok,
  optimizeSingleBulletWithByok,
} from '../methodology/resumeOptimizer';
import { RESUME_TEMPLATES } from '../templates/templateCatalog';
import { reconstructPageReadingOrder } from '../core/documentParser/layoutOrder';
import { mapRawTextToResumeByRules } from '../core/documentParser/ruleResumeMapper';
import { sniffResumeFile } from '../core/documentParser/fileSniffer';
import { extractDocxResume } from '../core/documentParser/docxExtractor';
import { refineResumeWithByokParser } from '../core/documentParser/aiResumeMapper';
import { STORAGE_DOC_KEY } from '../components/ErrorBoundary';

describe('resumemaker-pro Core Determinism, BYOK & Methodology Suite', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  it('guarantees 100% identical fingerprint & 6D audit scores for semantically identical inputs', () => {
    const base = structuredClone(DEFAULT_RESUME_DOCUMENT);
    const noisyCopy = structuredClone(DEFAULT_RESUME_DOCUMENT);

    // Introduce formatting noise: inconsistent dates, leading bullet symbols, extra spaces
    noisyCopy.basics.fullName = '  林知远  ';
    noisyCopy.experience[0].startDate = '2023年4月';
    noisyCopy.experience[0].endDate = 'Present';
    noisyCopy.experience[0].bullets[0].text =
      '•   负责公司 AI 智能文档工作台的前端页面开发和日常维护工作，配合后端联调多模型流式接口并按时上线。  ';
    noisyCopy.experience[0].bullets[1].text =
      '主导富文本与双栏实时预览渲染管线重构，通过增量虚拟化与 Web Worker 异步排版计算，将万字长文档键入延迟（INP）从 280ms 降至 42ms，崩溃率下降 92 %。';

    expect(normalizeDateToken('2023-4')).toBe('2023.04');
    expect(normalizeDateToken('Current')).toBe('至今');

    const fp1 = getResumeContentFingerprint(base);
    const fp2 = getResumeContentFingerprint(noisyCopy);
    expect(fp1).toBe(fp2);

    const audit1 = auditResumeDocument(base);
    const audit2 = auditResumeDocument(noisyCopy);
    expect(audit1).toEqual(audit2);
  });

  it('accurately detects weak opening verbs, missing metrics, and JD keyword gaps', () => {
    const audit = auditResumeDocument(DEFAULT_RESUME_DOCUMENT);
    expect(audit.overallScore).toBeGreaterThan(60);
    expect(audit.overallScore).toBeLessThan(98);

    // First bullet in default sample deliberately starts with "负责" and has no metrics
    const firstBulletDiag = audit.bulletDiagnostics.find((b) => b.bulletId === 'exp-1-b1');
    expect(firstBulletDiag).toBeDefined();
    expect(firstBulletDiag?.startsWithWeakVerb).toBe(true);
    expect(firstBulletDiag?.hasMetric).toBe(false);

    // Second bullet uses XYZ and has concrete metrics (280ms -> 42ms, 92%)
    const secondBulletDiag = audit.bulletDiagnostics.find((b) => b.bulletId === 'exp-1-b2');
    expect(secondBulletDiag?.startsWithWeakVerb).toBe(false);
    expect(secondBulletDiag?.hasMetric).toBe(true);
    expect(secondBulletDiag?.score).toBe(100);

    const kws = extractJdKeywords(DEFAULT_RESUME_DOCUMENT.targetJd);
    expect(kws).toContain('TypeScript');
    expect(kws).toContain('Vitest');
  });

  it('enforces Open-Core Community vs Pro edition boundaries and license verification', () => {
    expect(verifyLicenseKey('RMP-PRO-2026-OPEN')).toBe(true);
    expect(verifyLicenseKey('invalid-key')).toBe(false);

    const communityCaps = getEffectiveCapabilities({
      tier: 'community',
      licenseKey: '',
      sandboxPreviewEnabled: false,
    });
    expect(communityCaps.allowProTemplates).toBe(false);
    expect(communityCaps.allowFullBatchRewrite).toBe(false);
    expect(communityCaps.maxStoredSnapshots).toBe(2);

    const proCaps = getEffectiveCapabilities({
      tier: 'pro',
      licenseKey: 'RMP-PRO-2026-OPEN',
      deviceToken: `local.RMP-PRO-2026-OPEN.${getOrCreateDeviceId()}`,
      sandboxPreviewEnabled: false,
    });
    expect(proCaps.allowProTemplates).toBe(true);
    expect(proCaps.allowFullBatchRewrite).toBe(true);
    expect(proCaps.maxStoredSnapshots).toBe(30);

    // Verify expanded template catalog contains 4 community + 17 pro templates (21 total, incl. 5 signature flagships) and updated ¥8.8/¥28.8 pricing
    const commTemplates = RESUME_TEMPLATES.filter((t) => t.tier === 'community');
    const proTemplates = RESUME_TEMPLATES.filter((t) => t.tier === 'pro');
    expect(commTemplates).toHaveLength(4);
    expect(proTemplates).toHaveLength(17);
    expect(PRO_PRICING_PLANS.monthly.price).toBe(8.8);
    expect(PRO_PRICING_PLANS.lifetime.price).toBe(28.8);
    expect(SAMPLE_PRESETS.length).toBeGreaterThanOrEqual(4);
  });

  it('round-trips JSON Resume v1 export & import and generates clean Markdown', () => {
    const jr = exportToJsonResume(DEFAULT_RESUME_DOCUMENT);
    expect(jr.basics.name).toBe('林知远');
    expect(jr.work?.length).toBe(2);

    const reimported = importFromJsonPayload(JSON.stringify(jr), DEFAULT_RESUME_DOCUMENT);
    expect(reimported.basics.fullName).toBe('林知远');
    expect(reimported.experience).toHaveLength(2);

    const md = exportToMarkdown(DEFAULT_RESUME_DOCUMENT);
    expect(md).toContain('# 林知远');
    expect(md).toContain('## 工作与实习经历');
  });

  it('prioritizes domestic providers, defaults to deepseek-flash, and supports OpenAI-compatible & Ollama model fetching', async () => {
    // Keep domestic providers first; official presets cover all canonical protocols.
    expect(PROVIDER_PRESETS[0].id).toBe('deepseek');
    expect(DEFAULT_BYOK_CONFIG.model).toBe('deepseek-flash');
    expect(new Set(PROVIDER_PRESETS.map((p) => p.protocol)).size).toBe(5);
    expect(PROVIDER_PRESETS.map((p) => p.id)).toEqual(expect.arrayContaining(['openai', 'anthropic', 'gemini']));

    // CORS failure on overseas gateway falls back cleanly to same-origin /api/byok-proxy
    const corsProxyMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          data: [{ id: 'deepseek-v4.1-flash' }, { id: 'deepseek-v4-pro' }],
        }),
      });
    const proxiedModels = await fetchAvailableByokModels(
      {
        protocol: 'openai-compatible',
        baseUrl: 'https://gateway.example/v1',
        apiKey: 'sk-test-proxy',
        allowCloudProxyFallback: true,
      },
      corsProxyMock as unknown as typeof fetch
    );
    expect(proxiedModels).toContain('deepseek-v4.1-flash');
    expect(corsProxyMock.mock.calls[1][0]).toBe('/api/byok-proxy');

    const emptyConfig: ByokConfig = {
      presetId: 'deepseek',
      protocol: 'openai-compatible',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      model: 'deepseek-flash',
      persistenceMode: 'session-only',
    };

    await expect(
      invokeByokModel(emptyConfig, {
        systemPrompt: 'sys',
        userPrompt: 'usr',
        deterministicSeedInput: 'seed-1',
      })
    ).rejects.toBeInstanceOf(ByokClientError);

    // Fetch models from OpenAI-compatible /models endpoint
    const modelsMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        data: [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }],
      }),
    });
    const fetchedList = await fetchAvailableByokModels(
      {
        protocol: 'openai-compatible',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-test-fetch',
      },
      modelsMock as unknown as typeof fetch
    );
    expect(fetchedList).toEqual(['deepseek-flash', 'deepseek-v4-pro']);

    // Fetch local models directly from Ollama /api/tags, with a legacy protocol/base URL.
    const ollamaFetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ models: [{ name: 'qwen3:14b' }, { name: 'deepseek-r1:14b' }] }),
      });
    const ollamaModels = await fetchAvailableByokModels(
      {
        protocol: 'ollama',
        baseUrl: 'http://localhost:11434/v1',
        apiKey: '',
      },
      ollamaFetchMock as unknown as typeof fetch
    );
    expect(ollamaModels).toEqual(['deepseek-r1:14b', 'qwen3:14b']);

    // Mock OpenAI-compatible deterministic optimization call + reproducibility cache hit
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        model: 'deepseek-flash',
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: `\`\`\`json
{
  "rewrittenText": "主导企业级 AI 智能文档工作台前端架构落地，设计基于 SSE 的多模型流式交互状态机，支撑核心业务平稳上线并提升研发联调效率 [待补充指标: 如效率提升 X%]。",
  "frameworkApplied": "XYZ",
  "rationale": "将原句被动词“负责”升级为“主导”，补齐 SSE 流式架构抓手并设置反幻觉量化占位符",
  "jdKeywordsAligned": ["流式交互"],
  "missingMetricPlaceholders": ["[待补充指标: 如效率提升 X%]"]
}
\`\`\``,
            },
          },
        ],
      }),
    });

    const validConfig: ByokConfig = {
      presetId: 'deepseek',
      protocol: 'openai-compatible',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-test-user-own-key-123456',
      model: 'deepseek-flash',
      persistenceMode: 'session-only',
    };

    const firstRun = await optimizeSingleBulletWithByok({
      config: validConfig,
      bulletText: '负责公司 AI 智能文档工作台的前端页面开发和日常维护工作。',
      contextTitle: '云矩智能 · 高级前端',
      techStack: ['TypeScript', 'React 19', 'SSE'],
      targetRole: '高级前端架构师',
      targetJd: '负责多模型流式交互与前端架构设计',
      framework: 'XYZ',
      locale: 'bilingual',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(firstRun.fromDeterministicCache).toBe(false);
    expect(firstRun.rewrittenText).not.toContain('[待补充指标');
    expect(firstRun.missingMetricHint).toBe('如效率提升 X%');
    expect(firstRun.defaultChecked).toBe(false);
    expect(firstRun.diffTokens.some((t) => t.type === 'added')).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    const sentBody = JSON.parse(mockFetch.mock.calls[0][1].body as string);
    expect(sentBody.temperature).toBe(0);
    expect(typeof sentBody.seed).toBe('number');

    const secondRun = await optimizeSingleBulletWithByok({
      config: validConfig,
      bulletText: '• 负责公司 AI 智能文档工作台的前端页面开发和日常维护工作。 ',
      contextTitle: '云矩智能 · 高级前端',
      techStack: ['SSE', 'React 19', 'TypeScript'],
      targetRole: '高级前端架构师',
      targetJd: '负责多模型流式交互与前端架构设计',
      framework: 'XYZ',
      locale: 'bilingual',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(secondRun.fromDeterministicCache).toBe(true);
    expect(secondRun.rewrittenText).toBe(firstRun.rewrittenText);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('builds structured coaching drafts and diffs accurately', () => {
    const draft = composeCoachingDraft('XYZ', {
      x: '订单网关吞吐优化',
      y: '连接池复用与零拷贝序列化',
      z: 'QPS 提升 120%',
    });
    expect(draft).toBe('主导订单网关吞吐优化，通过连接池复用与零拷贝序列化，实现QPS 提升 120%。');

    const extracted = extractJsonObjectFromText('Here is JSON:\n{"a": 1}\nDone.');
    expect(extracted).toEqual({ a: 1 });

    const diff = computeReadableDiff('负责前端开发工作', '主导前端架构设计');
    expect(diff.some((d) => d.type === 'removed' && d.value.includes('负责'))).toBe(true);
    expect(diff.some((d) => d.type === 'added' && d.value.includes('主导'))).toBe(true);
    expect(normalizeResumeDocument(DEFAULT_RESUME_DOCUMENT).schemaVersion).toBe('1.1');

    // Backward migration from legacy v1.0 saved docs preserves data
    const migrated = migrateResumeDocument({ ...DEFAULT_RESUME_DOCUMENT, schemaVersion: '1.0' });
    expect(migrated.schemaVersion).toBe('1.1');
    expect(migrated.targetProfile.careerStage).toBe('employed-active');
  });

  it('differentiates audit rules across career stages, role categories, and 3-layer JD recall', () => {
    // AI/UI/UX/API/Prompt are no longer falsely stripped
    const aiJd = '熟悉 AI、LLM、RAG、Prompt、API 与大模型评测集；有 vLLM 推理加速优先';
    const kws = extractJdKeywords(aiJd, 'ai-algorithm');
    expect(kws).toEqual(expect.arrayContaining(['AI', 'LLM', 'RAG', 'Prompt', 'API', '大模型']));

    // Career gap sample triggers differentiated strategy & preserves word boundary matching
    const gapPreset = SAMPLE_PRESETS.find((p) => p.id === 'career-gap-return');
    expect(gapPreset).toBeDefined();
    const gapAudit = auditResumeDocument(gapPreset!.document);
    expect(gapAudit.appliedStrategySummary).toContain('空窗期复出');
    expect(gapAudit.appliedStrategySummary).toContain('算法 / AI');
    expect(gapAudit.jdMatch.evidenceDetails.length).toBeGreaterThan(0);

    // Designer role flags missing portfolio link and lowers quantification penalty
    const designDoc = structuredClone(DEFAULT_RESUME_DOCUMENT);
    designDoc.basics.website = '';
    designDoc.basics.github = '';
    designDoc.targetProfile = {
      ...designDoc.targetProfile,
      roleCategory: 'design',
      careerStage: 'employed-active',
    };
    const designAudit = auditResumeDocument(designDoc);
    expect(designAudit.actionableChecklist.some((i) => i.id === 'role-portfolio-missing')).toBe(true);
  });

  it('parses old resumes via rule mapper, XY-Cut two-column reorder, and magic-byte sniffer', async () => {
    // Two-column PDF layout reconstruction
    const twoCol = reconstructPageReadingOrder(
      [
        { str: '王明', x: 40, y: 30, width: 320, height: 18, fontSize: 18 },
        // Left column spans (x ~ 40..150)
        ...Array.from({ length: 6 }, (_, i) => ({
          str: `左栏技能${i}`,
          x: 40,
          y: 120 + i * 24,
          width: 90,
          height: 11,
          fontSize: 11,
        })),
        // Right column spans (x ~ 260..520)
        ...Array.from({ length: 6 }, (_, i) => ({
          str: `右栏经历${i}`,
          x: 260,
          y: 120 + i * 24,
          width: 220,
          height: 11,
          fontSize: 11,
        })),
      ],
      595,
      842
    );
    expect(twoCol.isTwoColumn).toBe(true);
    // Left is narrow sidebar (<38% width), so wider right main narrative column comes BEFORE sidebar
    const mainIdx = twoCol.lines.findIndex((l) => l.includes('右栏经历0'));
    const sidebarIdx = twoCol.lines.findIndex((l) => l.includes('左栏技能0'));
    expect(mainIdx).toBeGreaterThan(-1);
    expect(sidebarIdx).toBeGreaterThan(-1);
    expect(mainIdx).toBeLessThan(sidebarIdx);

    // Single-column resume with right-aligned dates must NOT be misclassified as two-column
    const singleColWithDates = reconstructPageReadingOrder(
      Array.from({ length: 6 }, (_, i) => [
        { str: `某公司高级工程师岗位描述第${i}行`, x: 40, y: 120 + i * 24, width: 220, height: 11, fontSize: 11 },
        { str: `202${i}.01 - 202${i}.06`, x: 450, y: 120 + i * 24, width: 90, height: 11, fontSize: 11 },
      ]).flat(),
      595,
      842
    );
    expect(singleColWithDates.isTwoColumn).toBe(false);

    // Rule mapper extracts anchors, redundant info flags, and timeline gaps
    const oldText = `张明轩
高级后端工程师 | 北京 · 朝阳区
138-1234-5678 | mingxuan@example.com | github.com/zhangmx
政治面貌：中共党员

个人总结
5年后端经验，性格开朗，吃苦耐劳。

工作经历
2023.06 - 2025.10 | 星云科技 | 后端开发
- 负责订单和支付系统日常开发和维护。
2020.07 - 2022.01 | 启航数据 | Java 开发
- 参与数据看板接口优化。

教育背景
2016.09 - 2020.06 | 武汉理工大学 | 本科 | 软件工程`;

    const mapped = mapRawTextToResumeByRules({
      rawText: oldText,
      fileName: 'old-resume.pdf',
      sourceFormat: 'pdf',
    });
    expect(mapped.document.basics.fullName).toBe('张明轩');
    expect(mapped.document.basics.email).toBe('mingxuan@example.com');
    expect(mapped.document.experience).toHaveLength(2);
    expect(mapped.document.education).toHaveLength(1);

    const oldAudit = auditResumeDocument(mapped.document);
    expect(oldAudit.actionableChecklist.some((c) => c.id === 'old-resume-cliche')).toBe(true);
    expect(oldAudit.actionableChecklist.some((c) => c.id.startsWith('timeline-gap-'))).toBe(true);

    // Legacy .doc magic bytes are safely rejected with actionable guidance
    const fakeLegacyDoc = new File(
      [new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00])],
      'legacy.doc'
    );
    const sniff = await sniffResumeFile(fakeLegacyDoc);
    expect(sniff.kind).toBe('legacy-doc');
    expect(sniff.error).toContain('.docx');

    // Local deterministic rewrite & batch diff hydration
    const localSug = buildLocalDeterministicRewriteSuggestion({
      bulletText: '负责前端页面日常开发和维护工作。',
      targetProfile: DEFAULT_RESUME_DOCUMENT.targetProfile,
    });
    expect(localSug.rewrittenText).toBe('负责前端页面日常开发与维护。');
    expect(localSug.missingMetricHint).toBeTruthy();

    const batchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        model: 'deepseek-chat',
        choices: [
          {
            message: {
              content: JSON.stringify({
                polishedSummary: '5 年资深前端与 AI 应用架构师，主导高并发工作台重构并显著降低首屏耗时。',
                summaryRationale: '精炼职级定位与量化里程碑',
                bulletUpdates: [
                  {
                    bulletId: 'exp-1-b1',
                    rewrittenText: '主导企业级 AI 文档工作台前端架构落地，通过 SSE 流式状态机保障核心模块按期交付，实现 [待补充指标: LCP 降低 X%]。',
                    frameworkApplied: 'XYZ',
                    rationale: '消除弱动词并补充架构抓手',
                  },
                ],
              }),
            },
            finish_reason: 'stop',
          },
        ],
      }),
    });

    const batchRes = await optimizeFullResumeBatchWithByok({
      config: {
        presetId: 'deepseek',
        protocol: 'openai-compatible',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-test-batch',
        model: 'deepseek-chat',
        persistenceMode: 'session-only',
      },
      doc: DEFAULT_RESUME_DOCUMENT,
      maxBullets: 3,
      fetchImpl: batchMock as unknown as typeof fetch,
    });
    expect(batchRes.detailedUpdates).toHaveLength(1);
    expect(batchRes.detailedUpdates[0].diffTokens.length).toBeGreaterThan(0);
  });

  it('extracts real .docx archive with header, floating textbox, footer, XML entities, and runs AI fidelity check', async () => {
    const zip = new JSZip();
    zip.file(
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
    );
    zip.file(
      '_rels/.rels',
      `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
    );
    zip.file(
      'word/header1.xml',
      `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>林星河 | 139-8888-7777 | xinghe@example.com</w:t></w:r></w:p></w:hdr>`
    );
    zip.file(
      'word/document.xml',
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>工作经历</w:t></w:r></w:p>
    <w:p><w:r><w:t>2022.03 - 至今 | 极光数科 | R&amp;D 后端工程师</w:t></w:r></w:p>
    <w:p><w:r><w:t>负责订单与支付系统开发，支撑日均 50 万订单。</w:t></w:r></w:p>
    <w:p><w:r><w:t>发表论文</w:t></w:r></w:p>
    <w:p><w:r><w:t>NeurIPS 2025 第一作者论文：高效长上下文稀疏注意力</w:t></w:r></w:p>
    <w:txbxContent><w:p><w:r><w:t>浮动文本框补充：熟悉 Go &amp; Kubernetes</w:t></w:r></w:p></w:txbxContent>
  </w:body>
</w:document>`
    );
    zip.file(
      'word/footer1.xml',
      `<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>页脚补充链接 https://xinghe.dev</w:t></w:r></w:p></w:ftr>`
    );

    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const fakeDocx = {
      name: 'xinghe-old.docx',
      size: bytes.byteLength,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    } as unknown as File;

    const docxOut = await extractDocxResume(fakeDocx);
    expect(docxOut.hadTextBoxes).toBe(true);
    // Header at top, body in middle, textbox & footer after body with decoded &amp;
    expect(docxOut.rawText.indexOf('林星河')).toBeLessThan(docxOut.rawText.indexOf('极光数科'));
    expect(docxOut.rawText.indexOf('极光数科')).toBeLessThan(docxOut.rawText.indexOf('浮动文本框补充'));
    expect(docxOut.rawText).toContain('R&D 后端工程师');
    expect(docxOut.rawText).toContain('Go & Kubernetes');
    expect(docxOut.rawText).toContain('https://xinghe.dev');

    // Verify customSections are preserved through mapping, Markdown export, JSON Resume round-trip, and Audit report
    const ruleMapped = mapRawTextToResumeByRules({
      rawText: docxOut.rawText,
      fileName: 'xinghe-old.docx',
      sourceFormat: 'docx',
    });
    expect(ruleMapped.document.customSections.length).toBeGreaterThan(0);
    const mdOut = exportToMarkdown(ruleMapped.document);
    expect(mdOut).toContain('## 发表论文');
    expect(mdOut).toContain('NeurIPS 2025');
    const jrOut = exportToJsonResume(ruleMapped.document);
    expect(jrOut.publications?.some((p) => p.name.includes('NeurIPS 2025'))).toBe(true);
    const jrRoundTrip = importFromJsonPayload(JSON.stringify(jrOut), DEFAULT_RESUME_DOCUMENT);
    expect(jrRoundTrip.customSections.some((cs) => cs.items.some((i) => i.includes('NeurIPS 2025')))).toBe(true);

    // Multi-word English domain phrases (domainKeywordsEn) are preserved intact
    const designKws = extractJdKeywords('精通 Design System、Design Token 与 Figma 原型验证', 'design');
    expect(designKws).toContain('Design System');
    expect(designKws).toContain('Design Token');

    // Verify AI parser fidelity guard flags hallucinated percentages not present in original text
    const aiMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        model: 'deepseek-chat',
        choices: [
          {
            message: {
              content: JSON.stringify({
                basics: { fullName: '林星河', headline: '后端工程师', email: '', phone: '', location: '', website: '', github: '', yearsOfExperience: '', summary: '提升效率 99.9%' },
                experience: [],
                projects: [],
                skills: [],
                education: [],
                certifications: [],
                customSections: [{ title: '发表论文', items: ['NeurIPS 2025'] }],
                unmappedNotes: '',
              }),
            },
            finish_reason: 'stop',
          },
        ],
      }),
    });

    const aiDoc = await refineResumeWithByokParser({
      config: {
        presetId: 'deepseek',
        protocol: 'openai-compatible',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-test-parse',
        model: 'deepseek-chat',
        persistenceMode: 'session-only',
      },
      rawText: docxOut.rawText,
      fileName: 'xinghe-old.docx',
      sourceFormat: 'docx',
      ruleBaseline: ruleMapped,
      fetchImpl: aiMock as unknown as typeof fetch,
    });
    expect(aiDoc.basics.email).toBe('xinghe@example.com'); // Anchor backfilled
    expect(aiDoc.importMeta?.warnings.some((w) => w.includes('保真校验提示') && w.includes('99.9%'))).toBe(true);

    // Verify differentiated strategy: roleLevel / availabilityStatus / careerStage local rewrite + audit markdown export
    const backendLocal = buildLocalDeterministicRewriteSuggestion({
      bulletText: '负责订单系统开发与维护。',
      targetProfile: {
        ...DEFAULT_RESUME_DOCUMENT.targetProfile,
        careerStage: 'employed-active',
        roleCategory: 'backend',
      },
    });
    expect(backendLocal.rewrittenText).toBe('负责订单系统开发与维护。');
    expect(backendLocal.missingMetricHint).toBeTruthy();

    const auditDoc = auditResumeDocument(ruleMapped.document);
    const auditMd = exportAuditReportToMarkdown(ruleMapped.document, auditDoc);
    expect(auditMd).toContain('# 简历诊断与岗位精准匹配审计单');
    expect(STORAGE_DOC_KEY).toBe('rmp_active_resume_v1');

    // Verify disguised non-Word ZIP renamed to .docx is cleanly rejected in Chinese
    const fakeZip = new JSZip();
    fakeZip.file('hello.txt', 'not a word doc');
    const fakeZipBytes = await fakeZip.generateAsync({ type: 'uint8array' });
    const disguisedDocx = {
      name: 'disguised.docx',
      size: fakeZipBytes.byteLength,
      arrayBuffer: async () =>
        fakeZipBytes.buffer.slice(fakeZipBytes.byteOffset, fakeZipBytes.byteOffset + fakeZipBytes.byteLength),
    } as unknown as File;
    await expect(extractDocxResume(disguisedDocx)).rejects.toThrow(/缺少 word\/document\.xml/);
  });

  it('enforces 16688 single-use license redemption, blocks sharing on another device, and supports owner device transfer', async () => {
    const storeMap = new Map<string, LicenseRecord>();
    const memStore = {
      read: async (code: string) => storeMap.get(code) || null,
      write: async (rec: LicenseRecord) => {
        storeMap.set(rec.code, rec);
      },
    };

    const testOpts = { secret: 'unit-test-hmac-secret-2026' };

    // Fail-closed: missing signing secret returns 500, missing KV returns 503
    const prevSecret = process.env.LICENSE_SIGNING_SECRET;
    const prevKvUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevKvToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.LICENSE_SIGNING_SECRET;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    try {
      const noSecretRes = await processLicenseAction(
        { action: 'redeem', licenseKey: 'JJ-PRO-L-AAAA-AAAB', ownerAccount: 'a@b.com', deviceId: 'd1' },
        memStore
      );
      expect(noSecretRes.status).toBe(500);
      expect(noSecretRes.payload.code).toBe('SERVER_MISCONFIGURED');

      const noKvRes = await processLicenseAction(
        { action: 'redeem', licenseKey: 'JJ-PRO-L-AAAA-AAAB', ownerAccount: 'a@b.com', deviceId: 'd1' },
        undefined,
        testOpts
      );
      expect(noKvRes.status).toBe(503);
      expect(noKvRes.payload.code).toBe('KV_NOT_CONFIGURED');
    } finally {
      if (prevSecret !== undefined) process.env.LICENSE_SIGNING_SECRET = prevSecret;
      if (prevKvUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevKvUrl;
      if (prevKvToken !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = prevKvToken;
    }

    // Demo key is rejected when ALLOW_DEMO_LICENSE=false (production behavior)
    const prevDemoFlag = process.env.ALLOW_DEMO_LICENSE;
    process.env.ALLOW_DEMO_LICENSE = 'false';
    try {
      const demoBlocked = await processLicenseAction(
        { action: 'redeem', licenseKey: 'RMP-PRO-2026-OPEN', ownerAccount: 'a@b.com', deviceId: 'd1' },
        memStore,
        testOpts
      );
      expect(demoBlocked.status).toBe(403);
      expect(demoBlocked.payload.code).toBe('UNISSUED_KEY');
    } finally {
      if (prevDemoFlag === undefined) delete process.env.ALLOW_DEMO_LICENSE;
      else process.env.ALLOW_DEMO_LICENSE = prevDemoFlag;
    }

    // 0. Forged shop key without HMAC signature or pre-issued ledger entry is rejected
    const forged = await processLicenseAction(
      {
        action: 'redeem',
        licenseKey: 'JJ-PRO-L-AAAA-AAAB',
        ownerAccount: 'attacker@bad.com',
        deviceId: 'dev-bad',
      },
      memStore,
      testOpts
    );
    expect(forged.status).toBe(403);
    expect(forged.payload.code).toBe('UNISSUED_KEY');

    // 1. First redemption of a legitimately signed shop key on Device A succeeds
    const officialKey = generateSignedShopKey('lifetime', '8A2C', testOpts.secret);
    const first = await processLicenseAction(
      {
        action: 'redeem',
        licenseKey: officialKey,
        ownerAccount: '13800138000',
        deviceId: 'dev-device-A',
      },
      memStore,
      testOpts
    );
    expect(first.status).toBe(200);
    expect(first.payload.ok).toBe(true);
    expect(first.payload.plan).toBe('lifetime');
    const recoveryCode = String(first.payload.recoveryCode || '');
    const tokenA = String(first.payload.deviceToken || '');
    expect(recoveryCode).toMatch(/^RCV-/);

    // 2. Another person on Device B tries to reuse the same key -> blocked (409 ALREADY_REDEEMED)
    const pirated = await processLicenseAction(
      {
        action: 'redeem',
        licenseKey: officialKey,
        ownerAccount: 'other@user.com',
        deviceId: 'dev-device-B',
      },
      memStore,
      testOpts
    );
    expect(pirated.status).toBe(409);
    expect(pirated.payload.code).toBe('ALREADY_REDEEMED');

    // 3. Transfer rejects missing deviceId and succeeds when owner provides valid credentials
    const transferNoDevice = await processLicenseAction(
      {
        action: 'transfer',
        licenseKey: officialKey,
        ownerAccount: '13800138000',
        recoveryCode,
        deviceId: '',
      },
      memStore,
      testOpts
    );
    expect(transferNoDevice.status).toBe(400);

    const transfer = await processLicenseAction(
      {
        action: 'transfer',
        licenseKey: officialKey,
        ownerAccount: '13800138000',
        recoveryCode,
        deviceId: 'dev-device-C',
      },
      memStore,
      testOpts
    );
    expect(transfer.status).toBe(200);
    expect(transfer.payload.ok).toBe(true);

    // Expired monthly license cannot transfer
    const monthlyKey = generateSignedShopKey('monthly', '9B3D', testOpts.secret);
    const monthlyRedeem = await processLicenseAction(
      {
        action: 'redeem',
        licenseKey: monthlyKey,
        ownerAccount: '13900139000',
        deviceId: 'dev-m1',
      },
      memStore,
      { ...testOpts, nowSec: Math.floor(Date.now() / 1000) - 40 * 86400 }
    );
    expect(monthlyRedeem.status).toBe(200);
    const expiredTransfer = await processLicenseAction(
      {
        action: 'transfer',
        licenseKey: monthlyKey,
        ownerAccount: '13900139000',
        recoveryCode: String(monthlyRedeem.payload.recoveryCode || ''),
        deviceId: 'dev-m2',
      },
      memStore,
      testOpts
    );
    expect(expiredTransfer.status).toBe(403);
    expect(expiredTransfer.payload.code).toBe('EXPIRED');

    // 4. Device A heartbeat verification now fails (TRANSFERRED_OR_REVOKED), and deleted records fail closed
    const verifyOld = await processLicenseAction(
      { action: 'verify', deviceToken: tokenA },
      memStore,
      testOpts
    );
    expect(verifyOld.payload.valid).toBe(false);
    expect(verifyOld.payload.reason).toBe('TRANSFERRED_OR_REVOKED');

    storeMap.delete(officialKey);
    const verifyMissing = await processLicenseAction(
      { action: 'verify', deviceToken: String(transfer.payload.deviceToken || '') },
      memStore,
      testOpts
    );
    expect(verifyMissing.payload.valid).toBe(false);
    expect(verifyMissing.payload.reason).toBe('RECORD_NOT_FOUND');

    const offlineShopKey = await redeemSingleUseLicense(
      { licenseKey: officialKey, ownerAccount: '13800138000' },
      vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    );
    expect(offlineShopKey.ok).toBe(false);
    expect(offlineShopKey.code).toBe('SERVER_UNREACHABLE');
    const stolen = await verifyCurrentDeviceToken(`local.${officialKey}.dev-other`);
    expect(stolen.valid).toBe(false);

    // 4b. SSRF & query smuggling protection on /api/byok-proxy + public fc/fd/fe domains allowed + opaque status-0 fallback
    expect(validateProxyTarget('http://[::1]:8080', '/models').ok).toBe(false);
    expect(validateProxyTarget('http://[::ffff:127.0.0.1]', '/models').ok).toBe(false);
    expect(validateProxyTarget('http://[fe80::1]', '/models').ok).toBe(false);
    expect(validateProxyTarget('https://attacker.com/any?x=', '/models').ok).toBe(false);
    expect(validateProxyTarget('https://gateway.example/v1', '/models').ok).toBe(true);
    expect(validateProxyTarget('https://api.featherless.ai/v1', '/models').ok).toBe(true);
    expect(validateProxyTarget('https://fcloud.example.com/v1', '/models').ok).toBe(true);

    // Nice-to-have-only JD with 0 hits must NOT inflate jdScore to 80
    const niceOnlyAudit = auditResumeDocument({
      ...DEFAULT_RESUME_DOCUMENT,
      targetJd: '加分项：熟悉 Rust、WebAssembly、CUDA 优先',
    });
    const niceOnlyJdScore = niceOnlyAudit.dimensions.find((d) => d.key === 'jdAlignment')?.score ?? 100;
    expect(niceOnlyJdScore).toBeLessThan(30);

    const opaqueFallbackMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 0, type: 'opaque' })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: [{ id: 'deepseek-v4.1-flash' }] }),
      });
    const opaqueModels = await fetchAvailableByokModels(
      {
        protocol: 'openai-compatible',
        baseUrl: 'https://gateway.example/v1',
        apiKey: 'sk-opaque-test',
        allowCloudProxyFallback: true,
      },
      opaqueFallbackMock as unknown as typeof fetch
    );
    expect(opaqueModels).toContain('deepseek-v4.1-flash');
    expect(opaqueFallbackMock.mock.calls[1][0]).toBe('/api/byok-proxy');

    // 5. Full-resume English translation overlay preserves all IDs and metrics
    const trMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        model: 'deepseek-v4.1-flash',
        choices: [
          {
            finish_reason: 'stop',
            message: {
              content: JSON.stringify({
                basics: {
                  fullName: 'Zhiyuan Lin',
                  headline: 'Senior Frontend Architect',
                  location: 'Shanghai',
                  yearsOfExperience: '5 Years',
                  summary: '5 years building React workbenches for 180,000 daily users, cutting LCP from 3.4s to 1.2s and rolling out quality gates to 90+ teams.',
                },
                experience: [
                  {
                    id: 'exp-1',
                    company: 'CloudMatrix AI',
                    role: 'Senior Frontend Engineer',
                    department: 'Platform',
                    location: 'Shanghai',
                    techStack: [...DEFAULT_RESUME_DOCUMENT.experience[0].techStack],
                    bullets: [
                      { id: 'exp-1-b1', text: 'Built AI workbench streaming flows.' },
                      { id: 'exp-1-b2', text: 'Cut INP for long documents from 280 ms to 42 ms and reduced crashes by 92%.' },
                      { id: 'exp-1-b3', text: 'Added component tests and improved the CI/CD workflow.' },
                    ],
                  },
                ],
                projects: [],
                skills: [{ id: 'sk-1', category: 'Core Stack', items: ['TypeScript', 'React 19'] }],
                education: [],
                certifications: ['AWS SAA'],
                customSections: [],
              }),
            },
          },
        ],
      }),
    });

    const overlay = await translateResumeToEnglishWithByok({
      config: {
        presetId: 'openai-gateway',
        protocol: 'openai-compatible',
        baseUrl: 'https://gateway.example/v1',
        apiKey: 'sk-test-tr',
        model: 'deepseek-v4.1-flash',
        persistenceMode: 'session-only',
      },
      doc: DEFAULT_RESUME_DOCUMENT,
      fetchImpl: trMock as unknown as typeof fetch,
    });
    expect(overlay.basics?.headline).toBe('Senior Frontend Architect');
    expect(overlay.experience?.['exp-1']?.bullets).toEqual({
      'exp-1-b1': 'Built AI workbench streaming flows.',
      'exp-1-b2': 'Cut INP for long documents from 280 ms to 42 ms and reduced crashes by 92%.',
      'exp-1-b3': 'Added component tests and improved the CI/CD workflow.',
    });
  });
});
