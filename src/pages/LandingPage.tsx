import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RiArrowRightLine,
  RiArrowRightUpLine,
  RiCheckLine,
  RiCloseLine,
  RiCpuLine,
  RiFileSearchLine,
  RiFileTextLine,
  RiFileUploadLine,
  RiFileWord2Line,
  RiGitBranchLine,
  RiGithubLine,
  RiLayoutGridLine,
  RiLock2Line,
  RiMenuLine,
  RiMoonLine,
  RiPrinterLine,
  RiServerLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiStackLine,
  RiSunLine,
  RiTranslate2,
} from '@remixicon/react';
import { Button, ButtonLink } from '@/components/base/buttons/button';
import { IconButton, IconLinkButton } from '@/components/base/buttons/icon-button';
import { Chip } from '@/components/base/badges/chip';
import { Divider } from '@/components/base/divider/divider';
import {
  BRAND_NAME_EN,
  BRAND_NAME_ZH,
  BRAND_REPO_URL,
  BRAND_SECURITY_EMAIL,
  BrandLogoMark,
  BrandWordmark,
} from '@/components/BrandMark';
import { ProviderLogo, type ProviderLogoId } from '@/byok/providerLogos';
import { useI18n, type UiLocale } from '@/core/i18n';
import { SAMPLE_PRESETS } from '@/core/sampleResumes';
import { auditResumeDocument } from '@/methodology/resumeAuditEngine';
import { ResumeSheetRenderer } from '@/templates/ResumeSheetRenderer';
import { CURATED_COLOR_PALETTES } from '@/templates/designTokens';
import { R2_FONT_PACKS } from '@/templates/r2FontLoader';
import { RESUME_TEMPLATES, getTemplateById } from '@/templates/templateCatalog';
import { cx } from '@/utils/cx';

export interface LandingPageProps {
  onEnterStudio: (options?: {
    sampleId?: string;
    templateId?: string;
    accentColor?: string;
  }) => void;
  onOpenAts: () => void;
  hasExistingLocalData?: boolean;
  isDark?: boolean;
  onToggleDark?: () => void;
}

const HERO_SHOWCASE_TEMPLATES = [
  'ats-standard',
  'deedy-modern-pro',
  'editorial-monograph-pro',
  'atelier-swiss-pro',
] as const;

const HERO_SHOWCASE_PALETTE_IDS = [
  'engineering-blue',
  'graphite-black',
  'teal-jade',
  'oxford-burgundy',
] as const;

const VERCEL_DEPLOY_URL = `https://vercel.com/new/clone?repository-url=${encodeURIComponent(BRAND_REPO_URL)}`;

const SAMPLE_PRESET_LABELS_EN: Record<string, string> = {
  'swe-diagnostic': 'Senior Frontend & AI',
  'campus-grad': 'Campus Graduate (Systems)',
  'product-growth': 'B2B SaaS Product Growth',
  'career-gap-return': 'Career Returner (AI / RAG)',
};

const formatAtsCompat = (compat: '极高' | '高', locale: UiLocale): string => {
  if (locale === 'en-US') return compat === '极高' ? 'Very High' : 'High';
  return compat;
};

const A4_BASE_WIDTH_PX = 794;

interface LandingCopy {
  skipToContent: string;
  navAriaLabel: string;
  navWorkflow: string;
  navTemplates: string;
  navProtocols: string;
  navPrivacy: string;
  openMenu: string;
  closeMenu: string;
  toggleDarkLabel: string;
  toggleLightLabel: string;
  githubLabel: string;
  continueEditing: string;
  enterStudio: string;
  freeAtsCta: string;
  heroBadge: string;
  heroTitle: string;
  heroSubtitle: string;
  heroPrimaryNew: string;
  heroPrimaryResume: string;
  heroSecondaryAts: string;
  heroFacts: readonly [
    { title: string; detail: string },
    { title: string; detail: string },
    { title: string; detail: string },
  ];
  heroPresetsLabel: string;
  stageAriaLabel: string;
  stageLiveBadge: string;
  stageScoreLabel: string;
  stageAtsLabel: string;
  stageUseTemplate: string;
  stageScaleCaption: string;
  workflowTitle: string;
  workflowSubtitle: string;
  workflowSteps: ReadonlyArray<{
    step: string;
    title: string;
    summary: string;
    highlight: string;
  }>;
  templatesTitle: string;
  templatesSubtitle: string;
  templatesFreeLabel: string;
  templatesProLabel: string;
  templatesFontTitle: string;
  templatesFontBody: string;
  templatesBrowseCta: string;
  protocolsTitle: string;
  protocolsSubtitle: string;
  protocolsList: ReadonlyArray<{
    name: string;
    endpoint: string;
    models: string;
    badge: string;
  }>;
  protocolsVendorsTitle: string;
  protocolsProxyTitle: string;
  protocolsProxyDesc: string;
  pricingTitle: string;
  pricingSubtitle: string;
  pricingCaption: string;
  pricingColCapability: string;
  pricingColFree: string;
  pricingColPro: string;
  pricingFreeBadge: string;
  pricingFreePrice: string;
  pricingFreeMeta: string;
  pricingProBadge: string;
  pricingProPrice: string;
  pricingProMeta: string;
  pricingRows: ReadonlyArray<{
    capability: string;
    free: string;
    pro: string;
  }>;
  mitPromiseTitle: string;
  mitPromiseBody: string;
  guardrailsTitle: string;
  guardrailsSubtitle: string;
  guardrails: ReadonlyArray<{
    title: string;
    body: string;
  }>;
  closingTitle: string;
  closingSubtitle: string;
  footerDeploy: string;
  footerSecurityNote: string;
  footerLicense: string;
  tierCommunity: string;
  tierPro: string;
}

const LANDING_COPY: Record<UiLocale, LandingCopy> = {
  'zh-CN': {
    skipToContent: '跳至主要内容',
    navAriaLabel: '主栏',
    navWorkflow: '工作流',
    navTemplates: '模板',
    navProtocols: '协议',
    navPrivacy: '隐私与许可',
    openMenu: '展开导航菜单',
    closeMenu: '收起导航菜单',
    toggleDarkLabel: '切换至暗色外观',
    toggleLightLabel: '切换至亮色外观',
    githubLabel: '在 GitHub 查看 TailorCV 仓库',
    continueEditing: '继续编辑',
    enterStudio: '进入工作台',
    freeAtsCta: '免费 ATS 体检',
    heroBadge: 'Local-First · BYOK · ISO A4 印前精排',
    heroTitle: '一份母版履历，为每个岗位精排定向简历',
    heroSubtitle:
      '导入老简历即刻对照目标 JD 诊断缺口，在同一份真实母版上派生多岗位版本，通过自带密钥按需深挖改写，导出可检索无水印矢量 PDF 与原生 Word 文档。数据默认只留在你的浏览器。',
    heroPrimaryNew: '免费开始制作简历',
    heroPrimaryResume: '继续编辑本地简历',
    heroSecondaryAts: '30 秒免费 ATS 体检',
    heroFacts: [
      { title: 'Local-First 零上传', detail: '免注册无账号库，数据常驻本机浏览器' },
      { title: '5 大 BYOK 协议', detail: '直连主流/本地模型，零平台加价' },
      { title: '矢量 PDF & 原生 Word', detail: 'ISO 216 A4 物理分页，零水印可检索' },
    ],
    heroPresetsLabel: '或直接加载场景示例进入工作台：',
    stageAriaLabel: '交互式真实 A4 简历模板预览舞台',
    stageLiveBadge: '实时 A4 排版引擎',
    stageScoreLabel: '6 维体检',
    stageAtsLabel: 'ATS 解析',
    stageUseTemplate: '在工作台使用此模板',
    stageScaleCaption: '直接渲染真实 210×297mm A4 排版节点与确定性体检得分',
    workflowTitle: '围绕「真实履历 → 岗位命中」的 4 步工程闭环',
    workflowSubtitle:
      '拒绝套话生成与花哨失真排版，每一步都提供确定性反馈与可审计修改边界。',
    workflowSteps: [
      {
        step: '01',
        title: '老简历 × JD 联合初诊',
        summary:
          '本地解析 PDF、DOCX、JSON 与纯文本，内置 PDF CMap 乱码熔断检测与双栏阅读序重排，同步输出通用硬伤与 JD 三层关键词召回。',
        highlight: 'CMap 乱码熔断 + 三层关键词召回',
      },
      {
        step: '02',
        title: '一母多投库 & 多 JD 批量队列',
        summary:
          '统一维护完整母版履历，用纯前端批量队列一次体检 3–10 个岗位 JD 并按匹配度排行，标出母版可零编造补回项后一键派生定向版。',
        highlight: '纯前端批量排行 + 零编造派生',
      },
      {
        step: '03',
        title: '3 问情景深挖 + 反幻觉风控',
        summary:
          '围绕 XYZ / STAR / CAR 引导补齐真实业务上下文；AI 润色结果经词级 Diff 审阅与 Post-LLM 事实核验，拦截凭空捏造的数据与经历。',
        highlight: '词级 Diff + Post-LLM 事实验证',
      },
      {
        step: '04',
        title: 'ISO A4 标尺 PDF & 原生 OOXML Word',
        summary:
          '实测 210×297mm 物理页高并防断页孤行，导出 100% 可检索无水印矢量 PDF 与标准 `.docx`，配套网申高频字段一键分段复制。',
        highlight: '210×297mm 标尺 + 网申一键复制',
      },
    ],
    templatesTitle: '21 套出版级 A4 模板与按需切片字体',
    templatesSubtitle:
      '4 套经典线性单栏永久免费，17 套高阶与旗舰出版系列覆盖研发、校招、增长产品、设计、双语与高管学术场景。',
    templatesFreeLabel: 'MIT 免费基础版 · 4 套经典单栏',
    templatesProLabel: 'Pro 高阶与旗舰系列 · 17 套版式',
    templatesFontTitle: '离线稳态系统字体栈 + 可选 R2 切片字体按需加载',
    templatesFontBody:
      '默认零外网依赖直接渲染本机字体；自部署或官方站可选配 Cloudflare R2 中文切片字体包（仅下载当前简历用到的字形分片，超时自动无感回退）。',
    templatesBrowseCta: '进入工作台浏览全部 21 套模板',
    protocolsTitle: '5 大标准 BYOK 协议，自带密钥直连主流与本地模型',
    protocolsSubtitle:
      '基础解析、6 维体检与多 JD 批量初诊完全无需 API Key；需要语义精解析、情景润色或整份英译时，按你的习惯自由接入任意模型服务。',
    protocolsList: [
      {
        name: 'OpenAI Chat Completions',
        endpoint: '/v1/chat/completions',
        models: 'DeepSeek · 通义千问 · Kimi · 智谱 GLM · MiniMax · 硅基流动 · OpenRouter',
        badge: '生态最广',
      },
      {
        name: 'OpenAI Responses',
        endpoint: '/v1/responses',
        models: 'GPT-5 / GPT-4.1 / o-series 官方标准响应接口',
        badge: '新版标准',
      },
      {
        name: 'Anthropic Messages',
        endpoint: '/v1/messages',
        models: 'Claude 官方与标准兼容网关原生头鉴权',
        badge: '原生协议',
      },
      {
        name: 'Ollama 原生接口',
        endpoint: '/api/chat',
        models: '本机私有化 Qwen / Llama / DeepSeek 离线模型，零云端出站',
        badge: '纯本地离线',
      },
      {
        name: 'Google Gemini Native',
        endpoint: 'generateContent',
        models: 'Gemini 官方多模态与长上下文直连接口',
        badge: '官方原生',
      },
    ],
    protocolsVendorsTitle: '内置开箱预设服务商',
    protocolsProxyTitle: '浏览器直连优先 · 无日志 SSRF 防护边缘代理兜底',
    protocolsProxyDesc:
      '支持直接从浏览器请求允许 CORS 的模型端；需中转跨域请求时，边缘代理内置内网段与云元数据 IP 阻断（SSRF 防护），严格不落盘、不记录 API Key 与简历内容。',
    pricingTitle: '透明清晰的 Free 与 Pro 边界',
    pricingSubtitle:
      '核心求职闭环与无水印导出永久免费；付费仅服务于高频多投进阶效率与旗舰版式。',
    pricingCaption: 'TailorCV 免费基础版与官方托管 Pro 权益对照表',
    pricingColCapability: '核心能力',
    pricingColFree: '¥0 MIT 社区基础版',
    pricingColPro: '官方托管 Pro（¥8/月 或 ¥28 买断）',
    pricingFreeBadge: '永久免费 · 无水印',
    pricingFreePrice: '¥0',
    pricingFreeMeta: '个人直接可用 · 源码 MIT 开放',
    pricingProBadge: '月卡冲刺 / 永久买断',
    pricingProPrice: '¥8/月 · ¥28 买断',
    pricingProMeta: '单次核销免自动续费 · 含后续新增模板',
    pricingRows: [
      {
        capability: '矢量 PDF & 原生 OOXML `.docx` 导出',
        free: '永久无水印、100% 可检索',
        pro: '永久无水印、100% 可检索',
      },
      {
        capability: 'A4 精排模板与出版色板',
        free: '4 套经典单栏模板 · 12 套出版色板',
        pro: '全部 21 套模板（含 17 套高阶/5 套旗舰）· 24 套色板与自定义色',
      },
      {
        capability: '6 维确定性体检 & 独立免登录 ATS',
        free: '完整开放（含 PDF CMap 乱码熔断检测）',
        pro: '完整开放 + ATS 体检报告 Markdown 导出',
      },
      {
        capability: '一母多投文档库 & 版本快照',
        free: '2 份文档（1 母版 + 1 定向版）· 2 份快照',
        pro: '无限岗位定向版 · 30 份历史快照 · 跨版本 Diff 对比',
      },
      {
        capability: 'BYOK AI 润色、整份英译与面试弹药',
        free: '5 大协议单条精准改写 & 3 问深挖',
        pro: '整篇批量精修 · 增量整份英译双语 · 岗位面试弹药库',
      },
    ],
    mitPromiseTitle: '坦诚的 MIT 开源承诺',
    mitPromiseBody:
      'TailorCV 全部源码以 MIT 协议开源，欢迎查阅审计、二次开发或自行部署学习。官方托管 Pro（¥8/月或 ¥28 买断）为希望省心直用与支持项目持续维护的用户提供便捷托管与持续更新，我们绝不在基础导出加水印或锁死你的本地数据。',
    guardrailsTitle: 'Local-First 五条不碰红线',
    guardrailsSubtitle: '写进架构设计而非营销口号的克制边界。',
    guardrails: [
      {
        title: '不建账号库',
        body: '免注册即可开始，不维护云端个人简历库，你的完整履历默认仅存在本机浏览器中。',
      },
      {
        title: '不做爬虫海投',
        body: '不抓取第三方招聘站点，不做自动化海投脚本；每一个岗位与修改都由你亲手确认。',
      },
      {
        title: '不做原生壳',
        body: '专注标准现代 Web 工作台，免下载安装包，在桌面与移动浏览器保持一致排版体验。',
      },
      {
        title: '不存 Key 零日志',
        body: '模型 API Key 仅保存于你的本机环境，边缘跨域代理严格零日志记录且具备 SSRF 防护。',
      },
      {
        title: '不编造履历不加水印',
        body: 'Post-LLM 反幻觉校验拦截凭空虚构的业绩与公司；基础版矢量 PDF 与 Word 始终无水印。',
      },
    ],
    closingTitle: '从一份诚实而锋利的简历开始下一次投递',
    closingSubtitle: '30 秒跑完本地 ATS 初诊，或直接进入工作台搭建你的求职母版。',
    footerDeploy: 'Deploy with Vercel',
    footerSecurityNote: '安全披露邮箱（占位）',
    footerLicense: 'MIT License',
    tierCommunity: '免费',
    tierPro: 'Pro',
  },
  'en-US': {
    skipToContent: 'Skip to main content',
    navAriaLabel: 'Primary',
    navWorkflow: 'Workflow',
    navTemplates: 'Templates',
    navProtocols: 'Protocols',
    navPrivacy: 'Privacy & License',
    openMenu: 'Open navigation menu',
    closeMenu: 'Close navigation menu',
    toggleDarkLabel: 'Switch to dark mode',
    toggleLightLabel: 'Switch to light mode',
    githubLabel: 'View TailorCV on GitHub',
    continueEditing: 'Continue editing',
    enterStudio: 'Open studio',
    freeAtsCta: 'Free ATS check',
    heroBadge: 'Local-First · BYOK · ISO A4 Prepress',
    heroTitle: 'One master résumé. Precision-tailored for every role.',
    heroSubtitle:
      'Import your existing résumé, run a zero-upload job-fit diagnosis, branch targeted editions from a single source of truth, and export searchable, watermark-free vector PDF and native OOXML Word files.',
    heroPrimaryNew: 'Start building for free',
    heroPrimaryResume: 'Resume local draft',
    heroSecondaryAts: '30-second free ATS check',
    heroFacts: [
      { title: 'Local-First, zero upload', detail: 'No account database; drafts stay in your browser' },
      { title: '5 BYOK API protocols', detail: 'Direct cloud or local Ollama with zero markup' },
      { title: 'Vector PDF & native Word', detail: 'ISO 216 A4 ruler pagination, watermark-free' },
    ],
    heroPresetsLabel: 'Or open a realistic sample directly in the studio:',
    stageAriaLabel: 'Interactive live ISO A4 template preview stage',
    stageLiveBadge: 'Live A4 rendering engine',
    stageScoreLabel: '6D Audit',
    stageAtsLabel: 'ATS Readability',
    stageUseTemplate: 'Use this template in Studio',
    stageScaleCaption: 'Renders the real 210×297mm A4 sheet component with deterministic audit scoring',
    workflowTitle: 'Four deterministic steps from raw career history to tailored output',
    workflowSubtitle:
      'Built to surface real evidence and clean pagination instead of generic boilerplate.',
    workflowSteps: [
      {
        step: '01',
        title: 'Résumé × JD Joint Diagnosis',
        summary:
          'Parse PDF, DOCX, JSON, or plain text locally with automatic PDF CMap garble circuit-breaking and two-column XY-Cut order recovery alongside three-tier JD keyword recall.',
        highlight: 'CMap garble guard + 3-tier JD recall',
      },
      {
        step: '02',
        title: 'Master Library & Batch JD Queue',
        summary:
          'Maintain one verified master résumé, run local batch diagnostics across 3–10 job descriptions ranked by fit, spot omitted master evidence, and branch tailored copies in one click.',
        highlight: 'Local batch ranking + zero-fabrication branching',
      },
      {
        step: '03',
        title: '3-Question Deep-Dive & Anti-Hallucination',
        summary:
          'Guided XYZ, STAR, and CAR prompts pull out concrete metrics; AI edits pass word-level diff review and post-LLM fact checks that flag invented numbers or employers.',
        highlight: 'Word-level diff + post-LLM fact guard',
      },
      {
        step: '04',
        title: 'ISO A4 Vector PDF & Native OOXML `.docx`',
        summary:
          'Measured 210×297mm page guides prevent orphan headings and broken splits. Export searchable vector PDFs, clean `.docx` files, and copy structured portal fields instantly.',
        highlight: '210×297mm ruler + quick-apply field copy',
      },
    ],
    templatesTitle: '21 publication-grade A4 templates & optional subset fonts',
    templatesSubtitle:
      '4 classic single-column templates free forever, plus 17 Pro editorial and specialist layouts spanning engineering, campus, product, design, bilingual, and executive tracks.',
    templatesFreeLabel: 'MIT Free Edition · 4 ATS-first single-column layouts',
    templatesProLabel: 'Pro Specialist & Signature Series · 17 layouts',
    templatesFontTitle: 'Zero-network system stacks + optional R2 subset web fonts',
    templatesFontBody:
      'Renders crisp system typography offline out of the box. Self-hosters and hosted users can optionally attach Cloudflare R2 subset font packs that fetch only used glyphs with instant fallback.',
    templatesBrowseCta: 'Explore all 21 templates in Studio',
    protocolsTitle: 'Five standard BYOK protocols for cloud and local models',
    protocolsSubtitle:
      'Parsing, 6-dimension audits, and batch JD checks require no API key at all. Connect your own key only when you want semantic parsing, coaching rewrites, or English translation.',
    protocolsList: [
      {
        name: 'OpenAI Chat Completions',
        endpoint: '/v1/chat/completions',
        models: 'DeepSeek · Qwen · Kimi · Zhipu GLM · MiniMax · SiliconFlow · OpenRouter',
        badge: 'Widest ecosystem',
      },
      {
        name: 'OpenAI Responses',
        endpoint: '/v1/responses',
        models: 'OpenAI GPT-5, GPT-4.1, and reasoning series standard API',
        badge: 'Modern spec',
      },
      {
        name: 'Anthropic Messages',
        endpoint: '/v1/messages',
        models: 'Native Claude API and compatible gateways with header auth',
        badge: 'Native header',
      },
      {
        name: 'Ollama Native',
        endpoint: '/api/chat',
        models: 'Local Qwen, Llama, and DeepSeek models with zero cloud traffic',
        badge: '100% local',
      },
      {
        name: 'Google Gemini Native',
        endpoint: 'generateContent',
        models: 'Direct Gemini multimodal and long-context endpoint',
        badge: 'Official native',
      },
    ],
    protocolsVendorsTitle: 'Built-in provider presets',
    protocolsProxyTitle: 'Browser-direct first · Stateless SSRF-guarded CORS relay when needed',
    protocolsProxyDesc:
      'Connects straight from your browser whenever the provider allows CORS. For restricted endpoints, the optional edge relay blocks private/metadata IP ranges (SSRF guard) and logs neither keys nor résumé payloads.',
    pricingTitle: 'Transparent Free vs. Pro boundaries',
    pricingSubtitle:
      'Core tailoring, ATS audits, and watermark-free exports stay free forever. Pro funds ongoing template craft and multi-role velocity.',
    pricingCaption: 'Comparison of TailorCV Free MIT edition and Hosted Pro features',
    pricingColCapability: 'Capability',
    pricingColFree: '¥0 MIT Community Free',
    pricingColPro: 'Hosted Pro (¥8/mo or ¥28 lifetime)',
    pricingFreeBadge: 'Free forever · No watermark',
    pricingFreePrice: '¥0',
    pricingFreeMeta: 'Ready in browser · Full MIT source',
    pricingProBadge: 'Sprint pass / One-time',
    pricingProPrice: '¥8/mo · ¥28 once',
    pricingProMeta: 'Single-use code, no auto-renewal · Includes new templates',
    pricingRows: [
      {
        capability: 'Vector PDF & native OOXML `.docx` export',
        free: 'Watermark-free, 100% searchable',
        pro: 'Watermark-free, 100% searchable',
      },
      {
        capability: 'A4 templates & editorial palettes',
        free: '4 classic single-column templates · 12 palettes',
        pro: 'All 21 templates (17 specialist & 5 signature) · 24 palettes + custom hex',
      },
      {
        capability: '6-dimension audit & standalone ATS check',
        free: 'Full deterministic engine + PDF CMap garble guard',
        pro: 'Full engine + Markdown ATS audit report export',
      },
      {
        capability: 'Master-to-tailored library & snapshots',
        free: '2 documents (1 master + 1 tailored) · 2 snapshots',
        pro: 'Unlimited tailored résumés · 30 snapshots · Cross-version diff',
      },
      {
        capability: 'BYOK editing, translation & interview prep',
        free: 'Single-bullet coaching rewrite across all 5 protocols',
        pro: 'Full-résumé batch polish · Incremental English edition · Interview prep pack',
      },
    ],
    mitPromiseTitle: 'An honest MIT open-source commitment',
    mitPromiseBody:
      'The complete TailorCV codebase is released under the MIT license—audit it, self-host it, or learn from it freely. Hosted Pro (¥8/mo or ¥28 one-time) supports continuous template engineering and effortless hosted convenience without ever watermarking basic exports or locking in your files.',
    guardrailsTitle: 'Five Local-First red lines we do not cross',
    guardrailsSubtitle: 'Architectural constraints built into the codebase, not marketing copy.',
    guardrails: [
      {
        title: 'No account database',
        body: 'Start immediately without signing up. We never host a cloud database of user résumés.',
      },
      {
        title: 'No scraping or mass auto-apply',
        body: 'We do not scrape job boards or spam applications. Every tailored role stays under your judgment.',
      },
      {
        title: 'No heavy desktop wrapper',
        body: 'Pure modern web workbench—open a tab and work identically across macOS, Windows, and Linux.',
      },
      {
        title: 'Zero key storage & zero logs',
        body: 'API keys stay in your browser. The optional CORS relay enforces SSRF protection with zero payload logging.',
      },
      {
        title: 'No fabricated claims, no watermarks',
        body: 'Post-LLM verification flags ungrounded numbers and employers; free PDF and Word exports remain watermark-free.',
      },
    ],
    closingTitle: 'Ship an honest, sharply aligned résumé on your next application',
    closingSubtitle: 'Run a 30-second local ATS check or step straight into the A4 studio.',
    footerDeploy: 'Deploy with Vercel',
    footerSecurityNote: 'Security contact (placeholder)',
    footerLicense: 'MIT License',
    tierCommunity: 'Free',
    tierPro: 'Pro',
  },
};

const VENDOR_PRESETS: ReadonlyArray<{ id: ProviderLogoId; label: string }> = [
  { id: 'deepseek', label: 'DeepSeek' },
  { id: 'qwen', label: 'Qwen' },
  { id: 'moonshot', label: 'Kimi' },
  { id: 'zhipu', label: 'GLM' },
  { id: 'minimax', label: 'MiniMax' },
  { id: 'siliconflow', label: 'SiliconFlow' },
  { id: 'openai-gateway', label: 'OpenAI' },
  { id: 'ollama', label: 'Ollama' },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  onEnterStudio,
  onOpenAts,
  hasExistingLocalData = false,
  isDark = false,
  onToggleDark,
}) => {
  const { locale, toggleLocale, t } = useI18n();
  const copy = LANDING_COPY[locale];

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeTemplateId, setActiveTemplateId] = useState<string>(HERO_SHOWCASE_TEMPLATES[0]);
  const [activeAccentHex, setActiveAccentHex] = useState<string>('#1E40AF');

  const stageWrapRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState<number>(520);

  useEffect(() => {
    const node = stageWrapRef.current;
    if (!node) return;
    const updateWidth = () => {
      const next = Math.round(node.getBoundingClientRect().width);
      if (next > 0) setStageWidth(next);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const showcasePalettes = useMemo(
    () =>
      HERO_SHOWCASE_PALETTE_IDS.map((id) =>
        CURATED_COLOR_PALETTES.find((palette) => palette.id === id),
      ).filter((item): item is (typeof CURATED_COLOR_PALETTES)[number] => Boolean(item)),
    [],
  );

  const showcaseTemplates = useMemo(
    () => HERO_SHOWCASE_TEMPLATES.map((id) => getTemplateById(id)),
    [],
  );

  const activeTemplateMeta = useMemo(
    () => getTemplateById(activeTemplateId),
    [activeTemplateId],
  );

  const previewDocument = useMemo(() => {
    const base = SAMPLE_PRESETS[0].document;
    return {
      ...base,
      locale: locale === 'en-US' ? ('en-US' as const) : ('zh-CN' as const),
      layout: {
        ...base.layout,
        templateId: activeTemplateId,
        accentColor: activeAccentHex,
      },
    };
  }, [activeTemplateId, activeAccentHex, locale]);

  const previewAudit = useMemo(
    () => auditResumeDocument(previewDocument),
    [previewDocument],
  );

  const freeTemplates = useMemo(
    () => RESUME_TEMPLATES.filter((item) => item.tier === 'community'),
    [],
  );
  const proTemplates = useMemo(
    () => RESUME_TEMPLATES.filter((item) => item.tier === 'pro'),
    [],
  );

  const paperScale = useMemo(() => {
    const usableWidth = Math.max(240, stageWidth - 24);
    return Math.min(0.64, Math.max(0.32, usableWidth / A4_BASE_WIDTH_PX));
  }, [stageWidth]);

  const previewViewportHeight = Math.round(Math.min(540, Math.max(320, 794 * 0.98 * paperScale)));

  const scrollToSection = (sectionId: string) => {
    setMobileNavOpen(false);
    if (typeof document === 'undefined') return;
    const target = document.getElementById(sectionId);
    if (!target) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' });
  };

  const navItems = [
    { id: 'workflow', label: copy.navWorkflow },
    { id: 'templates', label: copy.navTemplates },
    { id: 'protocols', label: copy.navProtocols },
    { id: 'privacy', label: copy.navPrivacy },
  ];

  const primaryCtaLabel = hasExistingLocalData ? copy.continueEditing : copy.enterStudio;
  const heroPrimaryLabel = hasExistingLocalData ? copy.heroPrimaryResume : copy.heroPrimaryNew;

  return (
    <div className="min-h-dvh bg-background-full text-text-primary">
      <a
        href="#landing-main"
        onClick={(event) => {
          event.preventDefault();
          const mainEl = document.getElementById('landing-main');
          mainEl?.focus();
          mainEl?.scrollIntoView({ behavior: 'auto' });
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-xl focus:border focus:border-border-focus-ring focus:bg-background-primary-default focus:px-4 focus:py-2 focus:text-body-medium focus:text-text-primary focus:shadow-md"
      >
        {copy.skipToContent}
      </a>

      {/* Sticky Editorial Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-separator-border bg-background-full/92 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-6">
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="inline-flex shrink-0 cursor-pointer items-center rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-2"
              aria-label={t('common.brand')}
            >
              <BrandLogoMark className="size-8 shrink-0 sm:hidden" />
              <BrandWordmark
                showChineseBadge={locale === 'zh-CN'}
                size="md"
                className="hidden sm:inline-flex"
              />
            </button>

            <nav aria-label={copy.navAriaLabel} className="hidden items-center gap-1 lg:flex">
              <ul className="flex items-center gap-1">
                {navItems.map((item) => (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      onClick={(event) => {
                        event.preventDefault();
                        scrollToSection(item.id);
                      }}
                      className="inline-flex shrink-0 items-center whitespace-nowrap rounded-lg px-3 py-1.5 text-body-2-medium text-text-secondary transition-colors duration-150 hover:bg-background-secondary-default hover:text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                    >
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <IconButton
              size="small"
              icon={RiTranslate2}
              onClick={toggleLocale}
              aria-label={t('common.switchLanguage')}
              className="sm:hidden"
            />
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiTranslate2}
              onClick={toggleLocale}
              aria-label={t('common.switchLanguage')}
              className="hidden sm:inline-flex"
            >
              {locale === 'zh-CN' ? 'EN' : '中文'}
            </Button>

            {onToggleDark ? (
              <IconButton
                size="small"
                icon={isDark ? RiSunLine : RiMoonLine}
                onClick={onToggleDark}
                aria-label={isDark ? copy.toggleLightLabel : copy.toggleDarkLabel}
              />
            ) : null}

            <IconLinkButton
              size="small"
              icon={RiGithubLine}
              href={BRAND_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={copy.githubLabel}
              className="hidden sm:inline-flex"
            />

            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiFileSearchLine}
              onClick={onOpenAts}
              className="hidden md:inline-flex"
            >
              {copy.freeAtsCta}
            </Button>

            <Button
              variant="primary"
              size="small"
              trailingIcon={RiArrowRightLine}
              onClick={() => onEnterStudio()}
            >
              {primaryCtaLabel}
            </Button>

            <IconButton
              size="small"
              icon={mobileNavOpen ? RiCloseLine : RiMenuLine}
              onClick={() => setMobileNavOpen((prev) => !prev)}
              aria-label={mobileNavOpen ? copy.closeMenu : copy.openMenu}
              aria-expanded={mobileNavOpen}
              aria-controls="landing-mobile-nav"
              className="lg:hidden"
            />
          </div>
        </div>

        {/* Collapsible Mobile Navigation Drawer (inline semantic disclosure) */}
        {mobileNavOpen ? (
          <nav
            id="landing-mobile-nav"
            aria-label={copy.navAriaLabel}
            className="border-t border-separator-border bg-background-primary-default px-4 py-3 lg:hidden"
          >
            <ul className="flex flex-col gap-1">
              {navItems.map((item) => (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    onClick={(event) => {
                      event.preventDefault();
                      scrollToSection(item.id);
                    }}
                    className="flex items-center justify-between rounded-xl px-3 py-2.5 text-body-medium text-text-primary transition-colors hover:bg-background-secondary-default outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                  >
                    <span>{item.label}</span>
                    <RiArrowRightLine className="size-4 text-foreground-icon-tertiary" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-separator-border pt-3">
              <Button
                variant="secondary"
                size="small"
                leadingIcon={RiFileSearchLine}
                onClick={() => {
                  setMobileNavOpen(false);
                  onOpenAts();
                }}
                className="flex-1"
              >
                {copy.freeAtsCta}
              </Button>
              <ButtonLink
                variant="secondary"
                size="small"
                leadingIcon={RiGithubLine}
                href={BRAND_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                GitHub
              </ButtonLink>
            </div>
          </nav>
        ) : null}
      </header>

      <main id="landing-main" tabIndex={-1} className="outline-none">
        {/* 1. Split Hero: Editorial Narrative + Interactive Live A4 Stage */}
        <section className="mx-auto max-w-7xl px-4 pt-10 pb-16 sm:px-6 lg:px-8 lg:pt-14 lg:pb-24">
          <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Left narrative column */}
            <div className="flex min-w-0 flex-col lg:col-span-5 lg:pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <Chip color="blue" variant="caption" className="gap-1.5">
                  <RiShieldCheckLine className="size-3.5" aria-hidden="true" />
                  {copy.heroBadge}
                </Chip>
              </div>

              <h1 className="mt-5 text-display-4-semibold tracking-tight text-text-primary sm:text-display-3-semibold">
                {copy.heroTitle}
              </h1>

              <p className="mt-4 text-headline-regular text-text-secondary">
                {copy.heroSubtitle}
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Button
                  variant="primary"
                  size="medium"
                  trailingIcon={RiArrowRightLine}
                  onClick={() => onEnterStudio()}
                  className="h-11 px-5"
                >
                  {heroPrimaryLabel}
                </Button>
                <Button
                  variant="secondary"
                  size="medium"
                  leadingIcon={RiFileSearchLine}
                  onClick={onOpenAts}
                  className="h-11 px-4"
                >
                  {copy.heroSecondaryAts}
                </Button>
              </div>

              {/* Three grounded engineering facts */}
              <ul className="mt-8 grid grid-cols-1 gap-3 border-t border-separator-border pt-6 sm:grid-cols-3 lg:grid-cols-1">
                {copy.heroFacts.map((fact, index) => {
                  const Icon =
                    index === 0 ? RiLock2Line : index === 1 ? RiCpuLine : RiPrinterLine;
                  return (
                    <li
                      key={fact.title}
                      className="flex items-start gap-3 rounded-2xl border border-separator-border bg-background-secondary-default/70 p-3.5"
                    >
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl border border-border-button-default bg-background-primary-default text-accent-600">
                        <Icon className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-body-2-semibold text-text-primary">{fact.title}</div>
                        <div className="mt-0.5 text-caption-1-regular text-text-secondary">
                          {fact.detail}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* Direct sample preset entry */}
              <div className="mt-6">
                <p className="text-caption-1-medium text-text-secondary">
                  {copy.heroPresetsLabel}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {SAMPLE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onEnterStudio({ sampleId: preset.id })}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border-button-default bg-background-primary-default px-3 py-1 text-caption-1-medium text-text-secondary transition-colors duration-150 hover:border-border-button-hover hover:bg-background-primary-hover hover:text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                    >
                      <span>
                        {locale === 'en-US'
                          ? SAMPLE_PRESET_LABELS_EN[preset.id] || preset.id
                          : preset.label.split('（')[0]}
                      </span>
                      <RiArrowRightUpLine className="size-3.5 text-foreground-icon-tertiary" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right signature column: Interactive Live A4 Preview Stage */}
            <figure
              aria-label={copy.stageAriaLabel}
              className="flex min-w-0 flex-col overflow-hidden rounded-3xl border border-border-button-default bg-background-secondary-default shadow-card lg:col-span-7"
            >
              {/* Stage Control Toolbar */}
              <div className="flex flex-col gap-3 border-b border-separator-border bg-background-primary-default p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Chip color="blue" variant="caption" className="gap-1">
                      <RiSparkling2Line className="size-3" aria-hidden="true" />
                      {copy.stageLiveBadge}
                    </Chip>
                    <Chip color="lime" variant="caption" className="tabular-nums">
                      {copy.stageScoreLabel} {previewAudit.overallScore}/100 ({previewAudit.grade})
                    </Chip>
                    <Chip color="neutral" variant="caption">
                      {copy.stageAtsLabel}: {formatAtsCompat(activeTemplateMeta.atsCompatibility, locale)}
                    </Chip>
                  </div>

                  {/* Editorial accent swatch selector */}
                  <div
                    role="group"
                    aria-label={locale === 'zh-CN' ? '预览配色切换' : 'Preview accent color'}
                    className="flex items-center gap-1.5"
                  >
                    {showcasePalettes.map((palette) => {
                      const selected = palette.accent.toUpperCase() === activeAccentHex.toUpperCase();
                      return (
                        <button
                          key={palette.id}
                          type="button"
                          onClick={() => setActiveAccentHex(palette.accent)}
                          aria-label={palette.name}
                          aria-pressed={selected}
                          className={cx(
                            'flex size-6 cursor-pointer items-center justify-center rounded-full border transition-transform duration-150 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:ring-offset-1',
                            selected
                              ? 'scale-110 border-text-primary ring-2 ring-accent-500/35'
                              : 'border-border-button-default hover:scale-105',
                          )}
                          style={{ backgroundColor: palette.accent }}
                        >
                          {selected ? (
                            <RiCheckLine className="size-3.5 text-text-white" aria-hidden="true" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4 representative templates switch strip */}
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {showcaseTemplates.map((tpl) => {
                    const selected = tpl.id === activeTemplateId;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => {
                          setActiveTemplateId(tpl.id);
                          setActiveAccentHex(tpl.defaultAccent);
                        }}
                        aria-pressed={selected}
                        className={cx(
                          'flex min-w-0 cursor-pointer flex-col items-start rounded-xl border px-2.5 py-2 text-start transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                          selected
                            ? 'border-accent-500 bg-status-blue-background/55 text-text-primary'
                            : 'border-separator-border bg-background-secondary-default/70 text-text-secondary hover:border-border-button-hover hover:bg-background-primary-hover',
                        )}
                      >
                        <div className="flex w-full items-center justify-between gap-1">
                          <span className="truncate text-caption-1-semibold text-text-primary">
                            {locale === 'zh-CN' ? tpl.name.split(' · ')[0] : tpl.englishCode}
                          </span>
                          <span
                            className={cx(
                              'shrink-0 rounded px-1 py-px text-caption-2-medium',
                              tpl.tier === 'community'
                                ? 'bg-status-lime-background text-status-lime-text'
                                : 'bg-background-tertiary-default text-text-secondary',
                            )}
                          >
                            {tpl.tier === 'community' ? copy.tierCommunity : copy.tierPro}
                          </span>
                        </div>
                        <span className="mt-0.5 truncate text-caption-2-regular text-text-secondary">
                          {locale === 'zh-CN' ? tpl.englishCode : tpl.sourceInspiration}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scaled Live ISO A4 Paper Viewport (Explicit light paper isolation per component-specific-light-dark-theme) */}
              <div
                ref={stageWrapRef}
                className="relative overflow-hidden bg-background-tertiary-default/65 px-3 pt-4"
                style={{ height: `${previewViewportHeight}px` }}
              >
                <div
                  aria-hidden="true"
                  className="mx-auto overflow-hidden rounded-t-lg shadow-lg ring-1 ring-border-button-default"
                  style={{
                    width: `${Math.round(A4_BASE_WIDTH_PX * paperScale)}px`,
                    height: `${previewViewportHeight - 16}px`,
                    colorScheme: 'only light',
                    backgroundColor: '#FFFFFF',
                  }}
                >
                  <div
                    className="pointer-events-none origin-top-left select-none"
                    style={{
                      width: `${A4_BASE_WIDTH_PX}px`,
                      transform: `scale(${paperScale})`,
                    }}
                  >
                    <ResumeSheetRenderer
                      document={previewDocument}
                      previewTemplateId={activeTemplateId}
                      previewAccentColor={activeAccentHex}
                      highlightMetrics
                    />
                  </div>
                </div>

                {/* Soft surface fade at bottom edge of the live paper preview */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-linear-to-t from-background-primary-default via-background-primary-default/75 to-transparent"
                />
              </div>

              {/* Stage Footer Caption & CTA */}
              <figcaption className="flex flex-wrap items-center justify-between gap-3 border-t border-separator-border bg-background-primary-default px-4 py-3">
                <div className="min-w-0">
                  <div className="truncate text-body-2-medium text-text-primary">
                    {locale === 'zh-CN' ? activeTemplateMeta.name : activeTemplateMeta.englishCode}
                  </div>
                  <p className="truncate text-caption-1-regular text-text-secondary">
                    {locale === 'zh-CN' ? activeTemplateMeta.designHighlight : copy.stageScaleCaption}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="small"
                  trailingIcon={RiArrowRightLine}
                  onClick={() =>
                    onEnterStudio({
                      templateId: activeTemplateId,
                      accentColor: activeAccentHex,
                    })
                  }
                >
                  {copy.stageUseTemplate}
                </Button>
              </figcaption>
            </figure>
          </div>
        </section>

        <Divider />

        {/* 2. 4-Step Differentiated Engineering Workflow */}
        <section
          id="workflow"
          className="scroll-mt-20 mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20"
        >
          <div className="max-w-2xl">
            <h2 className="text-title-1-semibold text-text-primary sm:text-display-4-semibold">
              {copy.workflowTitle}
            </h2>
            <p className="mt-3 text-body-regular text-text-secondary sm:text-headline-regular">
              {copy.workflowSubtitle}
            </p>
          </div>

          <ol className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {copy.workflowSteps.map((step, index) => {
              const Icon =
                index === 0
                  ? RiFileUploadLine
                  : index === 1
                    ? RiStackLine
                    : index === 2
                      ? RiSparkling2Line
                      : RiFileWord2Line;
              return (
                <li
                  key={step.step}
                  className="flex flex-col justify-between rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex size-10 items-center justify-center rounded-2xl border border-separator-border bg-background-secondary-default text-accent-600">
                        <Icon className="size-5" aria-hidden="true" />
                      </span>
                      <span className="font-mono text-caption-1-semibold text-text-secondary tabular-nums">
                        {step.step}
                      </span>
                    </div>
                    <h3 className="mt-4 text-headline-semibold text-text-primary">{step.title}</h3>
                    <p className="mt-2 text-body-2-regular text-text-secondary">{step.summary}</p>
                  </div>
                  <div className="mt-5 border-t border-separator-border pt-3">
                    <span className="text-caption-1-medium text-accent-600">{step.highlight}</span>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        {/* 3. 21 Templates & Optional R2 Subset Fonts Strip */}
        <section
          id="templates"
          className="scroll-mt-20 border-y border-separator-border bg-background-secondary-default/55"
        >
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
            <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
              <div className="max-w-2xl">
                <h2 className="text-title-1-semibold text-text-primary sm:text-display-4-semibold">
                  {copy.templatesTitle}
                </h2>
                <p className="mt-3 text-body-regular text-text-secondary sm:text-headline-regular">
                  {copy.templatesSubtitle}
                </p>
              </div>
              <Button
                variant="secondary"
                size="medium"
                leadingIcon={RiLayoutGridLine}
                onClick={() => onEnterStudio()}
              >
                {copy.templatesBrowseCta}
              </Button>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="rounded-3xl border border-border-button-default bg-background-primary-default p-5 lg:col-span-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-headline-medium text-text-primary">{copy.templatesFreeLabel}</h3>
                  <Chip color="lime" variant="caption">
                    {freeTemplates.length}
                  </Chip>
                </div>
                <ul className="mt-4 space-y-2.5">
                  {freeTemplates.map((tpl) => (
                    <li
                      key={tpl.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-separator-border bg-background-secondary-default/70 px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-body-2-medium text-text-primary">
                          {locale === 'zh-CN' ? tpl.name : tpl.englishCode}
                        </div>
                        <div className="truncate text-caption-1-regular text-text-secondary">
                          {locale === 'zh-CN' ? tpl.designHighlight : tpl.sourceInspiration}
                        </div>
                      </div>
                      <Chip color="neutral" variant="caption" className="shrink-0">
                        ATS {formatAtsCompat(tpl.atsCompatibility, locale)}
                      </Chip>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex flex-col justify-between gap-4 rounded-3xl border border-border-button-default bg-background-primary-default p-5 lg:col-span-7">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-headline-medium text-text-primary">{copy.templatesProLabel}</h3>
                    <Chip color="blue" variant="caption">
                      {proTemplates.length}
                    </Chip>
                  </div>
                  <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {proTemplates.slice(0, 8).map((tpl) => (
                      <li
                        key={tpl.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-separator-border bg-background-secondary-default/55 px-3 py-2"
                      >
                        <span className="truncate text-body-2-medium text-text-primary">
                          {locale === 'zh-CN' ? tpl.name : tpl.englishCode}
                        </span>
                        <span
                          aria-hidden="true"
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: tpl.defaultAccent }}
                        />
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Optional R2 Font Packs disclosure */}
                <div className="rounded-2xl border border-separator-border bg-background-secondary-default p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <RiFileTextLine className="size-4 text-accent-600" aria-hidden="true" />
                      <h4 className="text-body-2-semibold text-text-primary">
                        {copy.templatesFontTitle}
                      </h4>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {R2_FONT_PACKS.map((pack) => (
                        <Chip key={pack.id} color="soft" variant="caption">
                          {locale === 'zh-CN' ? pack.labelZh : pack.labelEn}
                        </Chip>
                      ))}
                    </div>
                  </div>
                  <p className="mt-2 text-caption-1-regular text-text-secondary">
                    {copy.templatesFontBody}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Five Standard BYOK Protocols & Ecosystem Band */}
        <section
          id="protocols"
          className="scroll-mt-20 mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20"
        >
          <div className="max-w-2xl">
            <h2 className="text-title-1-semibold text-text-primary sm:text-display-4-semibold">
              {copy.protocolsTitle}
            </h2>
            <p className="mt-3 text-body-regular text-text-secondary sm:text-headline-regular">
              {copy.protocolsSubtitle}
            </p>
          </div>

          <ul className="mt-10 grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-5">
            {copy.protocolsList.map((proto) => (
              <li
                key={proto.name}
                className="flex flex-col justify-between rounded-3xl border border-border-button-default bg-background-primary-default p-4 shadow-card"
              >
                <div>
                  <Chip color="neutral" variant="caption">
                    {proto.badge}
                  </Chip>
                  <h3 translate="no" className="mt-3 text-body-semibold text-text-primary">
                    {proto.name}
                  </h3>
                  <code
                    dir="ltr"
                    className="mt-1.5 inline-block rounded-md bg-background-secondary-default px-2 py-0.5 font-mono text-caption-2-medium text-accent-600"
                  >
                    {proto.endpoint}
                  </code>
                </div>
                <p className="mt-3 text-caption-1-regular text-text-secondary">{proto.models}</p>
              </li>
            ))}
          </ul>

          {/* Compatible vendor logos & SSRF-guarded zero-log proxy banner */}
          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="rounded-3xl border border-separator-border bg-background-secondary-default/75 p-5 lg:col-span-6">
              <div className="text-caption-1-semibold text-text-secondary">
                {copy.protocolsVendorsTitle}
              </div>
              <ul className="mt-3 flex flex-wrap gap-2">
                {VENDOR_PRESETS.map((vendor) => (
                  <li
                    key={vendor.id}
                    className="inline-flex items-center gap-2 rounded-xl border border-border-button-default bg-background-primary-default px-3 py-1.5 text-caption-1-medium text-text-primary"
                  >
                    <ProviderLogo providerId={vendor.id} className="size-4 shrink-0" />
                    <span translate="no">{vendor.label}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex items-start gap-3.5 rounded-3xl border border-border-button-default bg-background-primary-default p-5 lg:col-span-6">
              <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-2xl bg-status-blue-background text-status-blue-text">
                <RiServerLine className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-body-semibold text-text-primary">
                  {copy.protocolsProxyTitle}
                </h3>
                <p className="mt-1 text-body-2-regular text-text-secondary">
                  {copy.protocolsProxyDesc}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 5. Free vs Pro Transparent Comparison Table (Decision 1A) */}
        <section
          id="pricing"
          className="scroll-mt-20 border-y border-separator-border bg-background-secondary-default/55"
        >
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
            <div className="max-w-2xl">
              <h2 className="text-title-1-semibold text-text-primary sm:text-display-4-semibold">
                {copy.pricingTitle}
              </h2>
              <p className="mt-3 text-body-regular text-text-secondary sm:text-headline-regular">
                {copy.pricingSubtitle}
              </p>
            </div>

            {/* Pricing Tier Summary Cards */}
            <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex flex-col justify-between rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-card">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-title-3-semibold text-text-primary">
                      {copy.pricingColFree}
                    </h3>
                    <Chip color="lime" variant="caption">
                      {copy.pricingFreeBadge}
                    </Chip>
                  </div>
                  <div className="mt-3 flex items-baseline gap-2">
                    <span className="font-mono text-display-4-semibold text-text-primary tabular-nums">
                      {copy.pricingFreePrice}
                    </span>
                    <span className="text-body-2-regular text-text-secondary">
                      {copy.pricingFreeMeta}
                    </span>
                  </div>
                </div>
                <div className="mt-5">
                  <Button variant="secondary" size="medium" onClick={() => onEnterStudio()}>
                    {t('landing.pricing.free.action')}
                  </Button>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-3xl border-2 border-accent-600 bg-background-primary-default p-6 shadow-card">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-title-3-semibold text-text-primary">
                      {t('landing.pricing.pro.title')}
                    </h3>
                    <Chip color="blue" variant="caption">
                      {copy.pricingProBadge}
                    </Chip>
                  </div>
                  <div className="mt-3 flex items-baseline gap-2">
                    <span className="font-mono text-title-1-semibold text-accent-600 tabular-nums sm:text-display-4-semibold">
                      {copy.pricingProPrice}
                    </span>
                  </div>
                  <p className="mt-1 text-body-2-regular text-text-secondary">
                    {copy.pricingProMeta}
                  </p>
                </div>
                <div className="mt-5 flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    size="medium"
                    trailingIcon={RiArrowRightLine}
                    onClick={() => onEnterStudio()}
                  >
                    {t('landing.pricing.pro.action')}
                  </Button>
                </div>
              </div>
            </div>

            {/* Accessible Keyboard-Scrollable Comparison Table */}
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="pricing-comparison-caption"
              className="mt-6 overflow-x-auto rounded-3xl border border-border-table bg-background-primary-default shadow-card outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
            >
              <table className="w-full min-w-[620px] border-collapse text-start">
                <caption id="pricing-comparison-caption" className="sr-only">
                  {copy.pricingCaption}
                </caption>
                <thead>
                  <tr className="border-b border-border-table bg-background-secondary-default">
                    <th
                      scope="col"
                      className="px-5 py-3.5 text-start text-body-2-semibold text-text-primary"
                    >
                      {copy.pricingColCapability}
                    </th>
                    <th
                      scope="col"
                      className="px-5 py-3.5 text-start text-body-2-semibold text-text-primary"
                    >
                      {copy.pricingColFree}
                    </th>
                    <th
                      scope="col"
                      className="px-5 py-3.5 text-start text-body-2-semibold text-accent-600"
                    >
                      {copy.pricingColPro}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {copy.pricingRows.map((row) => (
                    <tr
                      key={row.capability}
                      className="border-b border-border-table last:border-b-0"
                    >
                      <th
                        scope="row"
                        className="px-5 py-3.5 text-start text-body-2-medium text-text-primary"
                      >
                        {row.capability}
                      </th>
                      <td className="px-5 py-3.5 text-body-2-regular text-text-secondary">
                        {row.free}
                      </td>
                      <td className="px-5 py-3.5 text-body-2-medium text-text-primary">
                        {row.pro}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Honest MIT Open-Source Pledge */}
            <div className="mt-6 flex flex-col items-start justify-between gap-4 rounded-3xl border border-border-button-default bg-background-primary-default p-5 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-status-lime-background text-status-lime-text">
                  <RiGitBranchLine className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-body-semibold text-text-primary">{copy.mitPromiseTitle}</h3>
                  <p className="mt-1 text-body-2-regular text-text-secondary">
                    {copy.mitPromiseBody}
                  </p>
                </div>
              </div>
              <ButtonLink
                variant="secondary"
                size="small"
                leadingIcon={RiGithubLine}
                href={BRAND_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0"
              >
                GitHub · MIT
              </ButtonLink>
            </div>
          </div>
        </section>

        {/* 6. Five Local-First Non-Negotiable Commitments */}
        <section
          id="privacy"
          className="scroll-mt-20 mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20"
        >
          <div className="max-w-2xl">
            <h2 className="text-title-1-semibold text-text-primary sm:text-display-4-semibold">
              {copy.guardrailsTitle}
            </h2>
            <p className="mt-3 text-body-regular text-text-secondary sm:text-headline-regular">
              {copy.guardrailsSubtitle}
            </p>
          </div>

          <ul className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {copy.guardrails.map((item) => (
              <li
                key={item.title}
                className="flex flex-col rounded-3xl border border-border-button-default bg-background-primary-default p-5"
              >
                <span className="flex size-8 items-center justify-center rounded-xl bg-background-secondary-default text-foreground-icon-primary">
                  <RiShieldCheckLine className="size-4" aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-body-semibold text-text-primary">{item.title}</h3>
                <p className="mt-2 text-body-2-regular text-text-secondary">{item.body}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* 7. Closing CTA Band */}
        <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8 lg:pb-24">
          <div className="flex flex-col items-start justify-between gap-6 rounded-3xl border border-border-button-default bg-background-secondary-default p-8 md:flex-row md:items-center md:p-10">
            <div className="max-w-xl">
              <h2 className="text-title-1-semibold text-text-primary">{copy.closingTitle}</h2>
              <p className="mt-2 text-body-regular text-text-secondary">{copy.closingSubtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="primary"
                size="medium"
                trailingIcon={RiArrowRightLine}
                onClick={() => onEnterStudio()}
                className="h-11 px-5"
              >
                {heroPrimaryLabel}
              </Button>
              <Button
                variant="secondary"
                size="medium"
                leadingIcon={RiFileSearchLine}
                onClick={onOpenAts}
                className="h-11 px-4"
              >
                {copy.heroSecondaryAts}
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Editorial Footer */}
      <footer className="border-t border-separator-border bg-background-primary-default">
        <div className="mx-auto flex max-w-7xl flex-col justify-between gap-6 px-4 py-8 sm:px-6 md:flex-row md:items-center lg:px-8">
          <div className="flex flex-col gap-1.5">
            <BrandWordmark showChineseBadge size="sm" />
            <p className="text-caption-1-regular text-text-secondary">
              {BRAND_NAME_EN}（{BRAND_NAME_ZH}） · {t('landing.footer.tagline')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-caption-1-medium text-text-secondary">
            <a
              href={BRAND_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-text-primary outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-border-focus-ring"
            >
              <RiGithubLine className="size-4" aria-hidden="true" />
              <span translate="no">duyunzhoudyz/tailorcv</span>
            </a>
            <a
              href={VERCEL_DEPLOY_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-text-primary outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-border-focus-ring"
            >
              <span>{copy.footerDeploy}</span>
              <RiArrowRightUpLine className="size-3.5" aria-hidden="true" />
            </a>
            <span>{copy.footerLicense}</span>
            <span className="text-text-secondary">
              {copy.footerSecurityNote}:{' '}
              <a
                href={`mailto:${BRAND_SECURITY_EMAIL}`}
                dir="ltr"
                className="font-mono text-text-primary underline-offset-2 hover:underline"
              >
                {BRAND_SECURITY_EMAIL}
              </a>
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};
