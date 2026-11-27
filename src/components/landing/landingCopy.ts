import { type ProviderLogoId } from '@/byok/providerLogos';
import { type UiLocale } from '@/core/i18n';
import { type TemplateCategory } from '@/templates/templateCatalog';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ALLOWED_EXTENSIONS = ['pdf', 'docx', 'json', 'txt', 'md'] as const;

export const SAMPLE_PRESET_LABELS_EN: Record<string, string> = {
  'swe-diagnostic': 'Senior Frontend & AI',
  'campus-grad': 'Campus Graduate (Systems)',
  'product-growth': 'B2B SaaS Product Growth',
  'career-gap-return': 'Career Returner (AI / RAG)',
};

export const CATEGORY_LABELS_EN: Record<TemplateCategory, string> = {
  all: 'All',
  signature: 'Flagship',
  tech: 'Engineering / AI',
  campus: 'Campus',
  'product-biz': 'Product / Biz',
  design: 'Design',
  bilingual: 'Bilingual',
  'executive-academic': 'Executive / Academic',
};

export const VENDOR_PRESETS: ReadonlyArray<{ id: ProviderLogoId; label: string }> = [
  { id: 'deepseek', label: 'DeepSeek' },
  { id: 'qwen', label: 'Qwen' },
  { id: 'moonshot', label: 'Kimi' },
  { id: 'zhipu', label: 'GLM' },
  { id: 'minimax', label: 'MiniMax' },
  { id: 'siliconflow', label: 'SiliconFlow' },
  { id: 'openai-gateway', label: 'OpenAI' },
  { id: 'ollama', label: 'Ollama' },
];

export function formatAtsCompat(compat: '极高' | '高', locale: UiLocale): string {
  if (locale === 'en-US') return compat === '极高' ? 'Very High' : 'High';
  return compat;
}

export interface LandingCopy {
  skipToContent: string;
  navAriaLabel: string;
  navExperience: string;
  navTemplates: string;
  navPricing: string;
  navPrivacy: string;
  openMenu: string;
  closeMenu: string;
  toggleDarkLabel: string;
  toggleLightLabel: string;
  githubLabel: string;
  uiLangLabel: string;
  uiLangTitle: string;
  continueEditing: string;
  enterStudio: string;
  freeAtsCta: string;
  heroBadge: string;
  heroTitleLine1: string;
  heroTitleLine2: string;
  heroSubtitle: string;
  heroPrimaryNew: string;
  heroPrimaryResume: string;
  heroSecondaryAts: string;
  heroTrustLine: string;
  heroOutcomes: readonly [
    { key: 'guard'; label: string; detail: string },
    { key: 'export'; label: string; detail: string },
    { key: 'master'; label: string; detail: string },
  ];
  heroPresetsLabel: string;
  stageUseTemplate: string;
  dropStripTitle: string;
  dropStripButton: string;
  dropStripErrorType: string;
  dropStripErrorSize: string;
  bentoEyebrow: string;
  bentoTitle: string;
  bentoSubtitle: string;
  bentoMasterTitle: string;
  bentoMasterDesc: string;
  bentoMasterBadge: string;
  bentoPaginationTitle: string;
  bentoPaginationDesc: string;
  bentoPaginationBadge: string;
  bentoAtsTitle: string;
  bentoAtsDesc: string;
  bentoAtsBadge: string;
  bentoPackTitle: string;
  bentoPackDesc: string;
  bentoPackBadge: string;
  templatesEyebrow: string;
  templatesTitle: string;
  templatesSubtitle: string;
  templatesFlagshipLabel: string;
  templatesFreeLabel: string;
  templatesMoreToggleOpen: string;
  templatesMoreToggleClose: string;
  templatesFontTitle: string;
  templatesFontBody: string;
  templatesBrowseCta: string;
  pricingEyebrow: string;
  pricingTitle: string;
  pricingSubtitle: string;
  pricingCaption: string;
  pricingColCapability: string;
  pricingColFree: string;
  pricingColPro: string;
  pricingFreeTitle: string;
  pricingFreeBadge: string;
  pricingFreePrice: string;
  pricingFreeUnit: string;
  pricingFreeDesc: string;
  pricingFreePoints: ReadonlyArray<string>;
  pricingMonthlyTitle: string;
  pricingMonthlyBadge: string;
  pricingMonthlyPrice: string;
  pricingMonthlyUnit: string;
  pricingMonthlySub: string;
  pricingMonthlyDesc: string;
  pricingMonthlyPoints: ReadonlyArray<string>;
  pricingLifetimeTitle: string;
  pricingLifetimeBadge: string;
  pricingLifetimePrice: string;
  pricingLifetimeUnit: string;
  pricingLifetimeSub: string;
  pricingLifetimeDesc: string;
  pricingLifetimePoints: ReadonlyArray<string>;
  pricingZeroKeyTitle: string;
  pricingZeroKeyItems: ReadonlyArray<string>;
  pricingByokTitle: string;
  pricingByokItems: ReadonlyArray<string>;
  pricingTableToggleOpen: string;
  pricingTableToggleClose: string;
  pricingRows: ReadonlyArray<{
    capability: string;
    free: string;
    pro: string;
  }>;
  mitPromiseTitle: string;
  mitPromiseBody: string;
  guardrailsEyebrow: string;
  guardrailsTitle: string;
  guardrailsSubtitle: string;
  guardrails: ReadonlyArray<{
    index: string;
    title: string;
    body: string;
  }>;
  devTransparencyTitle: string;
  devTransparencySubtitle: string;
  devAccordionByokTitle: string;
  devAccordionByokDesc: string;
  devAccordionProxyTitle: string;
  devAccordionProxyDesc: string;
  protocolsList: ReadonlyArray<{
    name: string;
    endpoint: string;
    models: string;
    badge: string;
  }>;
  protocolsProxyBody: string;
  closingTitle: string;
  closingSubtitle: string;
  footerNavTitle: string;
  footerResourcesTitle: string;
  footerSecurityTitle: string;
  footerSecurityLabel: string;
  footerDeploy: string;
  footerLicense: string;
  footerLocalNote: string;
  tierCommunity: string;
  tierPro: string;
}

export const LANDING_COPY: Record<UiLocale, LandingCopy> = {
  'zh-CN': {
    skipToContent: '跳至主要内容',
    navAriaLabel: '主导航',
    navExperience: '核心体验',
    navTemplates: '21 套版式',
    navPricing: '定价',
    navPrivacy: '隐私开源',
    openMenu: '展开导航菜单',
    closeMenu: '收起导航菜单',
    toggleDarkLabel: '切换至暗色外观',
    toggleLightLabel: '切换至亮色外观',
    githubLabel: '在 GitHub 查看 CV-Tailor 简小匠仓库',
    uiLangLabel: '界面: 中',
    uiLangTitle: '切换软件界面语言（中/EN），不影响简历正文语言',
    continueEditing: '继续编辑',
    enterStudio: '进入工作台',
    freeAtsCta: '免费 ATS 体检',
    heroBadge: 'CV-Tailor · 出版级 A4 简历工坊',
    heroTitleLine1: '一份真实母版，',
    heroTitleLine2: '10 秒成稿出版级 A4 简历',
    heroSubtitle:
      '零强制注册、零编造事实。拖入旧简历即可看清 ATS 机筛盲点与 5 套旗舰出版版式，按岗位派生定向版并导出永久无水印矢量 PDF 与原生 Word。',
    heroPrimaryNew: '免费开始制作',
    heroPrimaryResume: '继续编辑本地简历',
    heroSecondaryAts: '30 秒免费 ATS 体检',
    heroTrustLine: '基础单份永久免费无水印导出 · 默认纯本地浏览器存储 · 无需先配 AI 密钥',
    heroOutcomes: [
      {
        key: 'guard',
        label: '0 虚构核验',
        detail: '严格比对原始事实与数字，拦截夸大编造',
      },
      {
        key: 'export',
        label: '可检索矢量导出',
        detail: '210×297mm 精密 A4 矢量 PDF & 原生 `.docx`',
      },
      {
        key: 'master',
        label: '一母多投定向',
        detail: '一份真实母版按多岗 JD 秒出专属定制版',
      },
    ],
    heroPresetsLabel: '或直接载入真实求职示例体验工作台：',
    stageUseTemplate: '在工作台使用此模板',
    dropStripTitle: '拖入 PDF / Word 简历，10 秒试穿当前旗舰版式 + 免费 6 维体检（纯本地解析不上传）',
    dropStripButton: '选择文件直通体检',
    dropStripErrorType: '仅支持 PDF、DOCX、JSON、TXT 或 MD 格式简历文件。',
    dropStripErrorSize: '文件体积超过 10 MB 上限，请压缩后重试或改用粘贴文本。',
    bentoEyebrow: '核心能力剧场',
    bentoTitle: '把真实履历打磨成锋利投递件的 4 大引擎',
    bentoSubtitle: '告别千篇一律的模板套壳与 AI 编造套话，每一项能力都面向真实求职漏斗设计。',
    bentoMasterTitle: '一母多投 × 多 JD 胜率雷达',
    bentoMasterDesc:
      '维护唯一全量母版，纯本地批量对照 3–10 个目标 JD 排行胜率；自动召回母版中被遗漏的真实经历实证，零编造一键派生定向版。',
    bentoMasterBadge: '0 虚构证据召回',
    bentoPaginationTitle: '297mm 真实物理分页 × 一键压至 1 页',
    bentoPaginationDesc:
      '按 ISO 210×297mm 真实像素高度动态测量断页与孤行，一键无损微调行距与留白，将超页溢出精准收敛至完美 1 页纸。',
    bentoPaginationBadge: '印前级分页引擎',
    bentoAtsTitle: '确定性六维 ATS × 人眼/机器透视',
    bentoAtsDesc:
      '免登录本地解析 PDF 与 Word，自动熔断字体映射乱码（CMap 缺失），直观对照招聘系统线性提取结果与六维硬伤。',
    bentoAtsBadge: '免登录 · CMap 熔断',
    bentoPackTitle: '无 Key 一岗一投递包 × 强力脱敏保护',
    bentoPackDesc:
      '不配任何 API Key 即可一键打包本岗可编辑 `.docx`、变更回执、零编造求职信草稿与高频面试追问；支持在职一键全链路脱敏。',
    bentoPackBadge: '零密钥本地打包',
    templatesEyebrow: '21 套出版级 A4 版式库',
    templatesTitle: '5 套旗舰大片领衔，真实 A4 渲染所见即所得',
    templatesSubtitle:
      '每一套版式都针对中英文混排、打印边距与 ATS 机读做过实测调校；点击任意旗舰卡片即可直接试穿进入工作台。',
    templatesFlagshipLabel: '5 套出版 / 硅谷旗舰系列 · 点击即刻试穿',
    templatesFreeLabel: '永久免费 MIT 基础版 · 4 套 ATS 经典线性单栏',
    templatesMoreToggleOpen: '展开浏览其余 12 套细分行业版式（研发 / 校招 / 商业 / 设计 / 双语 / 学术）',
    templatesMoreToggleClose: '收起其余 12 套细分行业版式',
    templatesFontTitle: '离线系统字体开箱即用 · 可选 R2 切片字体按需加载',
    templatesFontBody:
      '默认零外网依赖直接渲染本机高清字体栈；如需印刷级思源宋体/黑体，可在工作台按需加载字形分片，超时无感回退。',
    templatesBrowseCta: '进工作台试穿全部 21 套',
    pricingEyebrow: '透明定价与权益边界',
    pricingTitle: '核心闭环永久免费无水印，Pro 按需一次解锁',
    pricingSubtitle: '绝不把基础导出锁进付费墙，也不搞自动续费陷阱；两种透明方案自由选择。',
    pricingCaption: 'CV-Tailor 简小匠免费基础版与官方托管 Pro 完整权益对照表',
    pricingColCapability: '核心能力',
    pricingColFree: '¥0 免费基础版',
    pricingColPro: 'Pro（¥8.8/月 或 ¥28.8 买断）',
    pricingFreeTitle: '免费基础版',
    pricingFreeBadge: '永久免费 · 无水印',
    pricingFreePrice: '¥0',
    pricingFreeUnit: '永久可用',
    pricingFreeDesc: '完整求职闭环与 MIT 开源代码，打开浏览器即可完成体检、精修与无水印导出。',
    pricingFreePoints: [
      '矢量 PDF & 原生 `.docx` 永久无水印导出',
      '4 套 ATS 经典单栏版式 + 12 套出版色板',
      '6 维确定性体检 + CMap 乱码熔断',
      '1 份母版 + 1 份定向版 · 2 份历史快照',
      '5 大协议自带密钥单条精修与离线基础面试提纲',
    ],
    pricingMonthlyTitle: 'Pro 月卡',
    pricingMonthlyBadge: '求职冲刺',
    pricingMonthlyPrice: '¥8.8',
    pricingMonthlyUnit: '/ 月',
    pricingMonthlySub: '约 ¥0.29/天 · 单次核销无自动续费',
    pricingMonthlyDesc: '适合金三银四 / 秋招集中海投冲刺，30 天畅享全部旗舰版式与多岗提效工具。',
    pricingMonthlyPoints: [
      '全部 21 套精排模板（含 5 套旗舰系列）',
      '24 套出版色板 + 自定义主题色',
      '无 Key 岗位投递包 ZIP 一键打包',
      '无限岗位定向版 + 跨版本 Diff + 30 份快照',
      '解锁全篇批量精修 / 增量双语 / 深度面试（BYOK）',
    ],
    pricingLifetimeTitle: 'Pro 永久买断',
    pricingLifetimeBadge: '推荐 · 一次买断',
    pricingLifetimePrice: '¥28.8',
    pricingLifetimeUnit: '永久有效',
    pricingLifetimeSub: '告别订阅焦虑 · 含后续新增旗舰版式',
    pricingLifetimeDesc: '长期保有全套出版级简历工坊与未来模板更新，跳槽换岗随时复用。',
    pricingLifetimePoints: [
      '包含 Pro 月卡全部本地与 BYOK 增强权益',
      '一次付费永久生效，支持换机恢复口令迁移',
      '后续新增旗舰出版版式与色板免费同步解锁',
      '完整 ATS 诊断审计单 Markdown 导出',
      '官方托管直用，支持项目长期独立迭代',
    ],
    pricingZeroKeyTitle: '无需 API Key · 解锁即刻可用',
    pricingZeroKeyItems: [
      '全部 21 套出版级 A4 模板（含 5 套旗舰系列）与 24 套色板',
      '无 Key 岗位投递包 ZIP（定制 `.docx` + 变更回执 + 零编造求职信 + 面试追问）',
      '无限岗位定向简历库、跨版本词级 Diff 与 30 份版本快照',
      '完整 Markdown ATS 体检审计单导出',
    ],
    pricingByokTitle: '搭配自备 BYOK 密钥增强（零平台加价）',
    pricingByokItems: [
      '全篇批量方法论精修（XYZ / STAR / CAR）+ Post-LLM 逐条反幻觉复核',
      '中英 / 英文分块增量精译与固定译名术语锁定',
      '围绕简历改动点的深度定制模拟面试追问与回答框架',
      '支持 DeepSeek / 通义千问 / Kimi / Claude / Gemini / 本地 Ollama',
    ],
    pricingTableToggleOpen: '查看完整功能边界对照表',
    pricingTableToggleClose: '收起完整功能边界对照表',
    pricingRows: [
      {
        capability: '矢量 PDF & 原生 OOXML `.docx` 导出',
        free: '永久无水印、100% 可检索',
        pro: '永久无水印、100% 可检索',
      },
      {
        capability: 'A4 精排模板与出版色板',
        free: '4 套经典单栏模板 · 12 套出版色板',
        pro: '全部 21 套模板（含 5 套旗舰系列）· 24 套色板与自定义色',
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
        capability: '无 Key 岗位投递包 ZIP',
        free: '工作台在线预览与单文件导出',
        pro: '一键打包 `.docx` + 变更回执 + 零编造求职信 + 面试追问',
      },
      {
        capability: '自带密钥 AI 润色、整份英译与面试弹药',
        free: '5 大协议单条精准改写 & 离线基础面试提纲',
        pro: '全篇批量精修 · 增量整份英译双语 · 深度定制面试弹药库',
      },
    ],
    mitPromiseTitle: '坦诚的 MIT 开源承诺',
    mitPromiseBody:
      'CV-Tailor（简小匠）全部源码以 MIT 协议开源，欢迎代码审计或自托管部署。官方托管 Pro（¥8.8/月 或 ¥28.8 永久买断）服务于希望省心直用与支持持续打磨的用户，基础导出永远无水印，本地数据永远归你所有。',
    guardrailsEyebrow: '隐私与开源透明',
    guardrailsTitle: '五条写进架构的产品红线',
    guardrailsSubtitle: '不是口号，而是每一行前端与边缘代理代码都严格遵守的克制边界。',
    guardrails: [
      {
        index: '01',
        title: '不建账号库',
        body: '免注册打开即用，不维护云端个人简历库，完整履历默认仅存在你的浏览器本地。',
      },
      {
        index: '02',
        title: '不做爬虫海投',
        body: '不抓取第三方招聘站点，不做自动化海投；每一个投递岗位与改动都由你亲自确认。',
      },
      {
        index: '03',
        title: '不做臃肿客户端',
        body: '专注现代 Web 出版工作台，免下载安装包，在跨平台浏览器保持一致印前排版。',
      },
      {
        index: '04',
        title: '不存 Key 零日志',
        body: '模型 API Key 仅存本机环境；边缘跨域中继严格零日志并内置私网 SSRF 阻断。',
      },
      {
        index: '05',
        title: '0 编造无水印',
        body: 'Post-LLM 事实验证拦截虚构数字与职责夸大；基础矢量 PDF 与 Word 始终无水印。',
      },
    ],
    devTransparencyTitle: '开发者透明度与隐私架构',
    devTransparencySubtitle:
      '解析、6 维体检与离线词级 Diff 均零密钥本地运行；进阶语义精修支持自带模型密钥按需直连，无任何 Token 加价。',
    devAccordionByokTitle: '5 大标准 BYOK 协议与端点规范（可选自备密钥）',
    devAccordionByokDesc: '含 OpenAI Chat / Responses、Anthropic、Google Gemini 与本机离线 Ollama',
    devAccordionProxyTitle: '浏览器直连优先 · 零日志 SSRF 防护边缘中继说明',
    devAccordionProxyDesc: '简历与密钥不落盘，仅在用户显式启用自定义网关跨域时无状态转发',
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
    protocolsProxyBody:
      '支持直接从浏览器请求允许 CORS 的模型端；仅在需要跨域中转且用户显式确认时，通过无状态边缘代理转发（内置内网段与云元数据 IP 阻断 SSRF 防护），严格不落盘、不记录 API Key 与简历正文。',
    closingTitle: '用一份诚实、锋利的出版级 A4 简历开启下一次面试',
    closingSubtitle: '10 秒跑完本地 ATS 体检并试穿 5 套旗舰版式，或直接进入工作台打磨你的母版。',
    footerNavTitle: '产品导航',
    footerResourcesTitle: '开源与部署',
    footerSecurityTitle: '隐私与安全披露',
    footerSecurityLabel: '安全联系邮箱',
    footerDeploy: 'Deploy with Vercel',
    footerLicense: 'MIT 开源许可',
    footerLocalNote: '纯本地优先 · 默认零云端留存',
    tierCommunity: '免费',
    tierPro: 'Pro',
  },
  'en-US': {
    skipToContent: 'Skip to main content',
    navAriaLabel: 'Primary navigation',
    navExperience: 'Capabilities',
    navTemplates: '21 Layouts',
    navPricing: 'Pricing',
    navPrivacy: 'Privacy & OSS',
    openMenu: 'Open navigation menu',
    closeMenu: 'Close navigation menu',
    toggleDarkLabel: 'Switch to dark mode',
    toggleLightLabel: 'Switch to light mode',
    githubLabel: 'View CV-Tailor on GitHub',
    uiLangLabel: 'UI: EN',
    uiLangTitle: 'Switch software UI language (EN / 中). Does not affect résumé content language.',
    continueEditing: 'Continue editing',
    enterStudio: 'Open Studio',
    freeAtsCta: 'Free ATS check',
    heroBadge: 'CV-Tailor · Publication-Grade A4 Workbench',
    heroTitleLine1: 'One Grounded Master.',
    heroTitleLine2: 'Publication-Grade A4 in 10 Seconds.',
    heroSubtitle:
      'Local-first with zero forced sign-up and zero fabrication. Drop an existing résumé to surface ATS blind spots, try 5 flagship editorial layouts live, and export watermark-free vector PDF & Word.',
    heroPrimaryNew: 'Start building free',
    heroPrimaryResume: 'Resume local draft',
    heroSecondaryAts: '30-sec free ATS check',
    heroTrustLine: 'Free forever watermark-free export · Local browser storage by default · Zero API key needed',
    heroOutcomes: [
      {
        key: 'guard',
        label: 'Zero-fabrication guard',
        detail: 'Verifies every number and ownership level against source facts',
      },
      {
        key: 'export',
        label: 'Searchable vector export',
        detail: 'Exact 210×297mm ISO A4 vector PDF & native `.docx`',
      },
      {
        key: 'master',
        label: 'One master, many roles',
        detail: 'Branch role-tailored editions per JD without version chaos',
      },
    ],
    heroPresetsLabel: 'Or open a realistic sample directly in the studio:',
    stageUseTemplate: 'Use this template in Studio',
    dropStripTitle:
      'Drop your PDF / Word résumé — dress it in this flagship layout + free 6D ATS audit in 10s (100% local)',
    dropStripButton: 'Choose file & check',
    dropStripErrorType: 'Only PDF, DOCX, JSON, TXT, or MD résumé files are supported.',
    dropStripErrorSize: 'File exceeds the 10 MB limit. Compress it or paste plain text on the ATS page.',
    bentoEyebrow: 'Core Capabilities',
    bentoTitle: 'Four precision engines built for real hiring funnels',
    bentoSubtitle: 'Editorial typography, deterministic audits, and zero hallucination—all running locally first.',
    bentoMasterTitle: 'Master-to-Tailored × Multi-JD Win-Rate Radar',
    bentoMasterDesc:
      'Maintain one grounded master résumé, score 3–10 target JDs locally, recover omitted experience evidence, and branch tailored editions in one click.',
    bentoMasterBadge: 'Zero-Fabrication Recall',
    bentoPaginationTitle: 'True 297mm Pagination × One-Click Fit to 1 Page',
    bentoPaginationDesc:
      'Measures real ISO 210×297mm sheet geometry to prevent orphan headings and converge slight overflow cleanly onto a balanced single page.',
    bentoPaginationBadge: 'Prepress Geometry',
    bentoAtsTitle: 'Deterministic 6D ATS × Human vs. Machine X-Ray',
    bentoAtsDesc:
      'Parses PDF & Word locally with no login required, detects broken PDF CMap encoding automatically, and previews linearized ATS parsing.',
    bentoAtsBadge: 'No Sign-Up · CMap Guard',
    bentoPackTitle: 'Zero-Key Delivery Pack × One-Click Privacy Masking',
    bentoPackDesc:
      'Bundle role-tailored `.docx`, change receipt, grounded cover letter, and targeted interview prompts offline—with full redaction for discreet searches.',
    bentoPackBadge: 'Offline ZIP Bundle',
    templatesEyebrow: '21 ISO A4 Editorial Layouts',
    templatesTitle: '5 flagship editions, live-rendered on real A4 paper',
    templatesSubtitle:
      'Tuned for CJK/Latin typography, crisp print margins, and ATS readability. Click any flagship card to open it straight in the studio.',
    templatesFlagshipLabel: '5 Flagship Editorial Series · Click to try in Studio',
    templatesFreeLabel: 'Forever-Free MIT Edition · 4 ATS-first single-column layouts',
    templatesMoreToggleOpen: 'Explore 12 more specialist layouts (Tech / Campus / Biz / Design / Bilingual / Academic)',
    templatesMoreToggleClose: 'Collapse 12 specialist layouts',
    templatesFontTitle: 'Zero-network system stacks · Optional R2 subset web fonts',
    templatesFontBody:
      'Crisp system typography works offline out of the box, with optional subset CJK fonts loaded on demand inside the studio.',
    templatesBrowseCta: 'Browse all 21 in Studio',
    pricingEyebrow: 'Transparent Pricing',
    pricingTitle: 'Core exports stay free forever. Upgrade once if you need more.',
    pricingSubtitle: 'No watermarks on free exports, no auto-renewing subscriptions—just clear, honest tiers.',
    pricingCaption: 'Full feature comparison between CV-Tailor Free MIT edition and Hosted Pro',
    pricingColCapability: 'Capability',
    pricingColFree: '¥0 MIT Free',
    pricingColPro: 'Pro (¥8.8/mo or ¥28.8 lifetime)',
    pricingFreeTitle: 'Free Foundation',
    pricingFreeBadge: 'Free forever · No watermark',
    pricingFreePrice: '¥0',
    pricingFreeUnit: 'Forever',
    pricingFreeDesc: 'Full local workflow and MIT source code—audit, edit, and export cleanly without an account.',
    pricingFreePoints: [
      'Watermark-free searchable vector PDF & native `.docx`',
      '4 classic single-column ATS templates + 12 palettes',
      '6D deterministic audit + PDF CMap garble guard',
      '1 master + 1 tailored edition · 2 version snapshots',
      'Single-bullet BYOK polish & offline basic interview outline',
    ],
    pricingMonthlyTitle: 'Pro Monthly',
    pricingMonthlyBadge: 'Job Sprint',
    pricingMonthlyPrice: '¥8.8',
    pricingMonthlyUnit: '/ mo',
    pricingMonthlySub: '≈ ¥0.29/day · One-time code, no auto-renewal',
    pricingMonthlyDesc: 'Built for focused 30-day job-search sprints with full multi-role velocity and flagship craft.',
    pricingMonthlyPoints: [
      'All 21 editorial templates (incl. 5 flagship series)',
      '24 curated palettes + custom brand hex color',
      'Zero-key Job Delivery Pack ZIP download',
      'Unlimited tailored résumés + cross-version diff + 30 snapshots',
      'Full-résumé batch polish, bilingual sync & deep interview prep (BYOK)',
    ],
    pricingLifetimeTitle: 'Pro Lifetime',
    pricingLifetimeBadge: 'Recommended',
    pricingLifetimePrice: '¥28.8',
    pricingLifetimeUnit: 'One-time',
    pricingLifetimeSub: 'Pay once · Includes future flagship layouts',
    pricingLifetimeDesc: 'Keep the entire publication-grade workbench forever across future career moves.',
    pricingLifetimePoints: [
      'Every local and BYOK Pro capability included permanently',
      'One-time unlock with device-transfer recovery code',
      'All upcoming flagship layouts and color palettes included',
      'Full Markdown ATS audit report export',
      'Supports independent open-source development',
    ],
    pricingZeroKeyTitle: 'Zero API Key · Ready Immediately on Unlock',
    pricingZeroKeyItems: [
      'All 21 ISO A4 templates (incl. 5 flagship editions) & 24 curated palettes',
      'Zero-key Job Delivery Pack ZIP (`.docx` + change receipt + cover letter + interview prompts)',
      'Unlimited role-tailored résumés, cross-version word diff & 30 history snapshots',
      'Exportable Markdown ATS audit report',
    ],
    pricingByokTitle: 'Enhanced with Optional BYOK Key (Zero Markup)',
    pricingByokItems: [
      'Full-résumé batch XYZ/STAR/CAR rewrite with post-LLM risk verification',
      'Incremental English / bilingual block translation with locked terminology',
      'Deep role-specific mock interview Q&A anchored to your edits',
      'Works with DeepSeek, Qwen, Kimi, Claude, Gemini, OpenAI & local Ollama',
    ],
    pricingTableToggleOpen: 'Inspect full feature comparison matrix',
    pricingTableToggleClose: 'Hide full feature comparison matrix',
    pricingRows: [
      {
        capability: 'Vector PDF & native OOXML `.docx` export',
        free: 'Watermark-free, 100% searchable',
        pro: 'Watermark-free, 100% searchable',
      },
      {
        capability: 'A4 templates & editorial palettes',
        free: '4 classic single-column templates · 12 palettes',
        pro: 'All 21 templates (incl. 5 flagship series) · 24 palettes + custom hex',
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
        capability: 'Zero-key Job Delivery Pack ZIP',
        free: 'In-studio preview & single-file export',
        pro: '1-click ZIP: `.docx` + receipt + cover letter + interview prep',
      },
      {
        capability: 'BYOK editing, translation & interview prep',
        free: 'Single-bullet coaching rewrite & offline basic outline',
        pro: 'Full-résumé batch polish · Incremental English edition · Deep interview prep',
      },
    ],
    mitPromiseTitle: 'An honest MIT open-source commitment',
    mitPromiseBody:
      'The complete CV-Tailor codebase is MIT-licensed—audit or self-host freely. Hosted Pro (¥8.8/mo or ¥28.8 lifetime) supports ongoing template craft without ever watermarking free exports or locking in your local data.',
    guardrailsEyebrow: 'Privacy & Open Source',
    guardrailsTitle: 'Five architectural boundaries we never cross',
    guardrailsSubtitle: 'Enforced in code across the workbench and optional edge relay—not marketing claims.',
    guardrails: [
      {
        index: '01',
        title: 'No account database',
        body: 'Start immediately without signing up. We never operate a cloud database of user résumés.',
      },
      {
        index: '02',
        title: 'No scraping or auto-spam',
        body: 'We never scrape job boards or blast applications. Every role and edit stays under your control.',
      },
      {
        index: '03',
        title: 'No bloated desktop wrapper',
        body: 'Pure web pressroom—open a tab and get identical ISO A4 layout across macOS, Windows, and Linux.',
      },
      {
        index: '04',
        title: 'Zero key storage & zero logs',
        body: 'API keys stay on your device. The optional CORS relay enforces SSRF checks with zero logging.',
      },
      {
        index: '05',
        title: 'Zero fabrication, zero watermarks',
        body: 'Post-LLM verification flags ungrounded claims; free vector PDF and Word exports stay watermark-free.',
      },
    ],
    devTransparencyTitle: 'Developer Transparency · 5 Standard BYOK Protocols',
    devTransparencySubtitle:
      'Parsing, 6-dimension audits, and offline diffs require zero API keys. Connect your own key across 5 protocols anytime with zero token markup.',
    devAccordionByokTitle: 'Inspect 5 Standard BYOK Protocols & Endpoints (Optional)',
    devAccordionByokDesc: 'OpenAI Chat & Responses, Anthropic Messages, Google Gemini, and local Ollama',
    devAccordionProxyTitle: 'Browser-Direct First · Stateless SSRF-Guarded Edge Relay',
    devAccordionProxyDesc: 'Drafts and keys stay local; stateless relay runs only when explicitly opted in',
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
        models: 'Local Qwen, Llama, and DeepSeek models with zero cloud egress',
        badge: '100% local',
      },
      {
        name: 'Google Gemini Native',
        endpoint: 'generateContent',
        models: 'Direct Gemini multimodal and long-context endpoint',
        badge: 'Official native',
      },
    ],
    protocolsProxyBody:
      'Connects directly from your browser whenever the model endpoint allows CORS. Only when a custom gateway requires CORS relay and you explicitly opt in, the stateless edge relay forwards with private/metadata IP SSRF blocking and zero payload logging.',
    closingTitle: 'Ship an honest, publication-grade A4 résumé on your next application',
    closingSubtitle: 'Run a 10-second local ATS check with flagship try-on, or step straight into the studio.',
    footerNavTitle: 'Product',
    footerResourcesTitle: 'Open Source',
    footerSecurityTitle: 'Privacy & Security',
    footerSecurityLabel: 'Security disclosure',
    footerDeploy: 'Deploy with Vercel',
    footerLicense: 'MIT License',
    footerLocalNote: 'Local-first · Zero forced accounts',
    tierCommunity: 'Free',
    tierPro: 'Pro',
  },
};
