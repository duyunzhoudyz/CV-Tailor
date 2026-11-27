import { type ProviderLogoId } from '@/byok/providerLogos';
import { type UiLocale } from '@/core/i18n';
import { type TemplateCategory } from '@/templates/templateCatalog';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ALLOWED_EXTENSIONS = ['pdf', 'docx', 'json', 'txt', 'md'] as const;

export const SAMPLE_PRESET_LABELS_EN: Record<string, string> = {
  'swe-diagnostic': 'Senior Frontend & AI',
  'campus-grad': 'Campus Graduate',
  'product-growth': 'Commercial PM & Growth',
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

export const SWATCH_LABELS_EN: Record<string, string> = {
  'oxford-burgundy': 'Oxford Burgundy',
  'graphite-black': 'Graphite Black',
  'klein-blue': 'Klein Blue',
  'royal-navy': 'Royal Navy',
  'teal-jade': 'Teal Jade',
};

export function formatPaletteName(
  palette: { id: string; name: string },
  locale: UiLocale,
): string {
  if (locale === 'en-US') return SWATCH_LABELS_EN[palette.id] ?? palette.name;
  return palette.name;
}

export interface LandingMetricItem {
  value: string;
  label: string;
  detail: string;
}

export interface LandingFaqItem {
  id: string;
  question: string;
  answer: string;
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
  heroPresetsLabel: string;
  heroBezelSpec: string;
  stageUseTemplate: string;
  dropStripTitle: string;
  dropStripSub: string;
  dropStripButton: string;
  dropStripErrorType: string;
  dropStripErrorSize: string;
  metricsRailAriaLabel: string;
  metricsItems: ReadonlyArray<LandingMetricItem>;
  bentoEyebrow: string;
  bentoTitle: string;
  bentoSubtitle: string;
  bentoMasterTitle: string;
  bentoMasterDesc: string;
  bentoMasterBadge: string;
  bentoMiningTitle: string;
  bentoMiningDesc: string;
  bentoMiningBadge: string;
  bentoPaginationTitle: string;
  bentoPaginationDesc: string;
  bentoPaginationBadge: string;
  bentoXrayTitle: string;
  bentoXrayDesc: string;
  bentoXrayBadge: string;
  templatesEyebrow: string;
  templatesTitle: string;
  templatesSubtitle: string;
  templatesUseCurrentCta: string;
  templatesBrowseCta: string;
  templatesAllToggleOpen: string;
  templatesAllToggleClose: string;
  templatesFontTitle: string;
  templatesFontBody: string;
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
  privacyEyebrow: string;
  privacyTitle: string;
  privacySubtitle: string;
  privacyPillars: ReadonlyArray<{
    index: string;
    badge: string;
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
  faqTitle: string;
  faqSubtitle: string;
  faqItems: ReadonlyArray<LandingFaqItem>;
  closingEyebrow: string;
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
    navExperience: '核心能力',
    navTemplates: '21 套版式',
    navPricing: '透明定价',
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
    heroBadge: 'CV-Tailor 简小匠 · 出版级 A4 简历工坊 · 本地优先 MIT 开源',
    heroTitleLine1: '一份真实母版，',
    heroTitleLine2: '精排出版级 A4 简历',
    heroSubtitle:
      '零强制注册、零编造事实。以印前出版级 210×297mm 排印引擎打磨唯一母版，按岗位一键派生定向版本，导出永久无水印的可检索矢量 PDF 与原生 Word。',
    heroPrimaryNew: '免费开始制作',
    heroPrimaryResume: '继续编辑本地简历',
    heroSecondaryAts: '30 秒免费 ATS 体检',
    heroTrustLine: '基础单份永久免费无水印 · 纯本地存储 · 无需 AI 密钥',
    heroPresetsLabel: '一键载入真实求职者示例进入工作台：',
    heroBezelSpec: 'ISO 216 · A4 210 × 297 MM · VECTOR PRESSROOM',
    stageUseTemplate: '在工作台使用此模板',
    dropStripTitle: '拖入本地 PDF / Word 简历，10 秒试穿当前旗舰版式 + 免费 6 维 ATS 体检',
    dropStripSub: '支持 PDF / DOCX / JSON / TXT / MD · 最大 10 MB · 纯浏览器本地解析绝不上传',
    dropStripButton: '选择文件直通体检',
    dropStripErrorType: '仅支持 PDF、DOCX、JSON、TXT 或 MD 格式简历文件。',
    dropStripErrorSize: '文件体积超过 10 MB 上限，请压缩后重试或改用粘贴文本。',
    metricsRailAriaLabel: 'CV-Tailor 核心能力指标',
    metricsItems: [
      {
        value: '21 套',
        label: 'ISO A4 出版级版式',
        detail: '含 5 套出版/硅谷旗舰系列与 4 套永久免费 ATS 经典单栏',
      },
      {
        value: '0 虚构',
        label: '逐字数字与职级核验',
        detail: 'Post-LLM 事实围栏实时拦截编造数字与协作句越级夸大',
      },
      {
        value: '6 秒',
        label: 'HR 首屏 + ATS 双透视',
        detail: '同步检视 6 秒黄金扫读动线与 PDF CMap 零乱码线性提取',
      },
      {
        value: '100%',
        label: '纯本地优先 · 永久无水印',
        detail: '履历默认仅存浏览器本地，基础单份矢量导出永久无水印',
      },
    ],
    bentoEyebrow: '核心能力剧场',
    bentoTitle: '面向真实求职漏斗的 4 大交互引擎',
    bentoSubtitle:
      '以下 4 块展板均可直接点选试玩：母版实证召回、零 Key 三风格重铸、297mm 物理收口与投递包脱敏。',
    bentoMasterTitle: '一母多投 × JD 硬门槛分层胜率雷达',
    bentoMasterDesc:
      '维护唯一全量母版，纯本地批量对照多份目标 JD 区分硬门槛与加分项；自动召回母版中被遗漏的真实经历实证，零编造一键派生定向版。',
    bentoMasterBadge: '0 虚构证据召回',
    bentoMiningTitle: '4 维量化挖掘 × 零 Key 三风格重铸',
    bentoMiningDesc:
      '围绕规模、性能、业务、效率 4 个维度锁定事实锚点；不配 AI 密钥即可切换 XYZ / CAR / 极简一页三种句式结构，严禁虚构新数字。',
    bentoMiningBadge: '零密钥 · 3 风格重铸',
    bentoPaginationTitle: '297mm 真实物理分页 × 孤行省行猎手',
    bentoPaginationDesc:
      '按 ISO 210×297mm 真实像素高度精准识别孤行尾词与超页溢尾，一键无损脱水微调行距，收敛至清爽均衡的 1 页纸。',
    bentoPaginationBadge: '印前级分页引擎',
    bentoXrayTitle: 'HR 6 秒视线 × ATS CMap 透视 × 一岗投递包',
    bentoXrayDesc:
      '一套工作台串联人眼 6 秒热区、招聘系统线性抽取与零 Key 岗位投递包 ZIP（定制 Word、零编造求职信、面试追问与在职一键脱敏）。',
    bentoXrayBadge: '人机双透视 · 本地打包',
    templatesEyebrow: '21 套出版级 A4 版式画廊',
    templatesTitle: '出版级纸张聚光灯展台，所见即所得',
    templatesSubtitle:
      '按求职赛道筛选版式，在实景 A4 纸张上即时切换出版印色，一键带入工作台。',
    templatesUseCurrentCta: '立即用此版式进入工作台',
    templatesBrowseCta: '浏览全部 21 套版式',
    templatesAllToggleOpen: '展开查阅全部 21 套版式完整索引与字体引擎',
    templatesAllToggleClose: '收起全部 21 套版式完整索引',
    templatesFontTitle: '离线高清系统字体栈开箱即用 · 可选 R2 切片印刷字体按需加载',
    templatesFontBody:
      '默认零外网依赖渲染本机清晰字形；工作台内支持按需加载思源宋体/黑体字形分片，网络异常时自动无感回退。',
    pricingEyebrow: '透明定价与权益边界',
    pricingTitle: '核心闭环永久免费，Pro 按需一次解锁',
    pricingSubtitle:
      '不把基础矢量导出锁进付费墙，也不做任何自动续费订阅；免费起步，冲刺或买断透明可选。',
    pricingCaption: 'CV-Tailor 简小匠免费开源版与 Pro 版本完整权益对照表',
    pricingColCapability: '核心能力',
    pricingColFree: '¥0 免费开源版',
    pricingColPro: 'Pro（¥8.8/月 或 ¥28.8 买断）',
    pricingFreeTitle: '免费开源版',
    pricingFreeBadge: '永久免费 · 无水印',
    pricingFreePrice: '¥0',
    pricingFreeUnit: '永久可用',
    pricingFreeDesc:
      'MIT 开源代码与完整本地闭环，免注册打开浏览器即可完成诊断、精修与无水印矢量导出。',
    pricingFreePoints: [
      '基础单份永久免费无水印矢量 PDF & 原生 .docx 导出',
      '4 套永久免费 ATS 经典单栏版式 + 12 套出版色板',
      '完整 6 维确定性体检 + 4 维量化挖掘 + 零 Key 三风格重铸',
      '孤行省行猎手 + HR 6 秒视线透视 + PDF CMap 乱码熔断',
      '1 份母版 + 1 份定向版 · 2 份历史快照 · BYOK 单条精修',
    ],
    pricingMonthlyTitle: 'Pro 月卡',
    pricingMonthlyBadge: '30 天求职冲刺',
    pricingMonthlyPrice: '¥8.8',
    pricingMonthlyUnit: '/ 月',
    pricingMonthlySub: '约 ¥0.29/天 · 单次核销无自动续费',
    pricingMonthlyDesc:
      '适合春招 / 秋招 / 社招集中冲刺期，30 天解锁全 21 套出版版式与一母多投全套效率工具。',
    pricingMonthlyPoints: [
      '全部 21 套精排版式（含 5 套出版/硅谷旗舰系列）',
      '24 套出版色板 + 自定义品牌主题色',
      '无限岗位定向派生 + 跨版本词级 Diff + 30 份历史快照',
      '零 Key 一岗投递包 ZIP（Word + 回执 + 求职信 + 追问）',
      '解锁全篇批量精修 / 增量双语精译 / 深度面试（BYOK）',
    ],
    pricingLifetimeTitle: 'Pro 永久买断',
    pricingLifetimeBadge: '最推荐 · 一次买断覆盖后续旗舰',
    pricingLifetimePrice: '¥28.8',
    pricingLifetimeUnit: '永久有效',
    pricingLifetimeSub: '告别订阅焦虑 · 含后续新增旗舰版式',
    pricingLifetimeDesc:
      '一次付费长期保有完整出版级简历工坊与未来模板迭代，每次换岗晋升随时复用。',
    pricingLifetimePoints: [
      '永久包含 Pro 月卡全部本地与 BYOK 增强权益',
      '后续新增旗舰出版版式与精选色板免费同步解锁',
      '支持换机恢复口令迁移，本地履历始终归你掌控',
      '完整 ATS 诊断审计单 Markdown 导出',
      '支持独立开源项目长期持续打磨与维护',
    ],
    pricingZeroKeyTitle: '无需 API Key · 核销即刻本地生效',
    pricingZeroKeyItems: [
      '全 21 套 ISO A4 出版版式（含 5 套旗舰系列）与 24 套色板',
      '零 Key 一岗投递包 ZIP（原生 .docx + 变更回执 + 零编造求职信 + 面试提纲）',
      '无限岗位定向版、跨版本词级 Diff 与 30 份历史版本快照',
      '完整 Markdown ATS 体检审计单导出',
    ],
    pricingByokTitle: '搭配自备 BYOK 密钥增强（零平台加价）',
    pricingByokItems: [
      '全篇批量方法论精修（XYZ / STAR / CAR）+ Post-LLM 逐条反幻觉复核',
      '中英 / 英文分块增量精译与固定译名术语锁定',
      '围绕改写亮点的深度模拟面试追问与回答结构',
      '直连 DeepSeek / 通义千问 / Kimi / Claude / Gemini / 本机 Ollama',
    ],
    pricingTableToggleOpen: '展开完整功能边界对照表',
    pricingTableToggleClose: '收起完整功能边界对照表',
    pricingRows: [
      {
        capability: '矢量 PDF & 原生 OOXML .docx 导出',
        free: '基础单份永久无水印、100% 可检索',
        pro: '全版式永久无水印、100% 可检索',
      },
      {
        capability: 'ISO A4 精排版式与出版色板',
        free: '4 套 ATS 经典单栏版式 · 12 套出版色板',
        pro: '全 21 套版式（含 5 套旗舰）· 24 套色板与自定义色',
      },
      {
        capability: '6 维体检 / 4 维量化挖掘 / 孤行猎手 / HR 6 秒视线',
        free: '完整开放（含 PDF CMap 乱码熔断检测）',
        pro: '完整开放 + ATS 审计报告 Markdown 导出',
      },
      {
        capability: '一母多投文档库 & 版本快照',
        free: '2 份文档（1 母版 + 1 定向版）· 2 份快照',
        pro: '无限岗位定向版 · 30 份历史快照 · 跨版本 Diff 对比',
      },
      {
        capability: '零 Key 一岗投递包 ZIP',
        free: '工作台在线预览与单文件导出',
        pro: '一键打包 .docx + 回执 + 零编造求职信 + 面试追问',
      },
      {
        capability: '自备密钥 BYOK 润色、整份英译与深度面试',
        free: '5 大协议单条精准改写 & 离线基础面试提纲',
        pro: '全篇批量精修 · 增量整份英译双语 · 深度定制面试弹药库',
      },
    ],
    mitPromiseTitle: '坦诚的 MIT 开源承诺',
    mitPromiseBody:
      'CV-Tailor（简小匠）全部代码以 MIT 协议开源，欢迎公开审计或一键自托管部署。官方托管 Pro（¥8.8/月 或 ¥28.8 永久买断）服务于希望省心直用与支持持续打磨的用户，基础导出永远无水印，本地数据永远属于你自己。',
    privacyEyebrow: '隐私与开源架构',
    privacyTitle: '写进每一行代码的本地优先与零编造原则',
    privacySubtitle:
      '不是空泛的营销口号，而是浏览器本地存储、零日志边缘防护与 MIT 源码可审计的工程底座。',
    privacyPillars: [
      {
        index: '01',
        badge: 'LOCAL-FIRST',
        title: '纯本地存储 · 不建云端账号库',
        body: '免注册免登录打开即用；简历正文、快照与岗位派生版本默认仅保存在你的浏览器本地，不上传第三方数据库。',
      },
      {
        index: '02',
        badge: 'BYOK DIRECT',
        title: '5 大协议直连 · 零日志 SSRF 阻断',
        body: '可选自备模型密钥直接从浏览器发起请求（含本机 Ollama 零出站）；仅在用户显式开启跨域中继时无状态转发并阻断私网 SSRF。',
      },
      {
        index: '03',
        badge: 'ZERO FABRICATION',
        title: '0 虚构围栏 · 永久无水印开源',
        body: 'Post-LLM 逐条核验原始数字与职级边界，拦截擅自夸大；完整源码遵循 MIT 协议，基础矢量 PDF / Word 导出永不加水印。',
      },
    ],
    devTransparencyTitle: '开发者透明协议栈 · 8 大模型生态零加价直连',
    devTransparencySubtitle:
      '文件解析、6 维体检、4 维挖掘与离线 Diff 均零 Key 本地运行；进阶语义精修支持 5 大标准协议直连。',
    devAccordionByokTitle: '5 大标准 BYOK 协议与端点规范（可选自备密钥）',
    devAccordionByokDesc: '支持 OpenAI Chat / Responses、Anthropic、Google Gemini 与本机离线 Ollama',
    devAccordionProxyTitle: '浏览器直连优先 · 无状态零日志 SSRF 边缘中继说明',
    devAccordionProxyDesc: '简历正文与 API Key 严格不落盘，仅在用户显式启用自定义网关跨域时透传',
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
    faqTitle: '常见问题与隐私承诺',
    faqSubtitle: '关于数据安全、免费导出边界、BYOK 原理与开源许可的坦诚回答。',
    faqItems: [
      {
        id: 'faq-local-storage',
        question: '我的简历会上传到服务器吗？换设备怎么迁移？',
        answer:
          '不会。CV-Tailor（简小匠）默认采用纯本地浏览器存储，简历解析、6 维体检与导出全部在你的设备内完成，不维护云端简历库。换设备时可随时一键导出完整 JSON 备份包，在新浏览器无损导入恢复。',
      },
      {
        id: 'faq-no-login',
        question: '需要注册账号或绑定手机号吗？不配 AI 密钥能完整使用吗？',
        answer:
          '完全不需要注册登录，也不需要提前配置任何 AI API Key。打开工作台即可免费完成旧简历解析、6 维体检、4 维量化挖掘、零 Key 三风格重铸、孤行压页与无水印 PDF / Word 导出。',
      },
      {
        id: 'faq-byok',
        question: 'BYOK（自带密钥）如何保障安全？平台会抽成 Token 费用吗？',
        answer:
          '零抽成、零加价。你的 API Key 仅保存在本机浏览器环境中，优先直接从浏览器请求模型官方接口（也支持本机 Ollama 完全离线）。如使用不支持 CORS 的自定义网关，仅在你明确授权后经无状态零日志边缘代理转发，且内置私网 SSRF 阻断。',
      },
      {
        id: 'faq-watermark',
        question: '免费版导出真的永久无水印吗？月卡会自动续费吗？',
        answer:
          '基础单份简历的矢量 PDF 与原生 .docx 导出永久免费且 100% 无水印、文字可检索。Pro 月卡（¥8.8/月）采用单次核销制，绝无自动续费扣款；如需长期使用也可选择 ¥28.8 永久买断并覆盖后续新增旗舰版式。',
      },
      {
        id: 'faq-mit',
        question: 'MIT 开源版和官方托管 Pro 是什么关系？',
        answer:
          '全部代码以 MIT 协议公开在 GitHub，你可以自由审阅隐私实现或一键部署到自己的 Vercel 实例。官方托管 Pro 用于覆盖站点运营并支持长期打磨 21+ 出版级版式与求职工程体验。',
      },
    ],
    closingEyebrow: 'READY FOR PRESS · ISO A4',
    closingTitle: '用诚实锋利的出版级简历，开启下一次高胜率面试',
    closingSubtitle:
      '10 秒完成本地 ATS 体检并实景试穿 5 套旗舰版式，或直接进入工作台打磨你的真实母版。',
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
    heroBadge: 'CV-Tailor · Publication-Grade A4 Atelier · Local-First MIT',
    heroTitleLine1: 'One Truthful Master.',
    heroTitleLine2: 'Publication-Grade A4 Resumes.',
    heroSubtitle:
      'Zero forced sign-up, zero fabrication. Craft one grounded master résumé on a precision 210×297mm pressroom engine, branch role-tailored editions per JD, and export watermark-free vector PDF & Word.',
    heroPrimaryNew: 'Start building free',
    heroPrimaryResume: 'Resume local draft',
    heroSecondaryAts: '30-sec free ATS check',
    heroTrustLine: 'Free forever watermark-free export · Pure local storage · Zero AI key required',
    heroPresetsLabel: 'Load a realistic candidate preset directly in the studio:',
    heroBezelSpec: 'ISO 216 · A4 210 × 297 MM · VECTOR PRESSROOM',
    stageUseTemplate: 'Use this template in Studio',
    dropStripTitle:
      'Drop your PDF / Word résumé — try this flagship layout + free 6D ATS audit in 10s',
    dropStripSub: 'PDF / DOCX / JSON / TXT / MD · Up to 10 MB · Parsed 100% locally in your browser',
    dropStripButton: 'Choose file & check',
    dropStripErrorType: 'Only PDF, DOCX, JSON, TXT, or MD résumé files are supported.',
    dropStripErrorSize:
      'File exceeds the 10 MB limit. Compress it or paste plain text on the ATS page.',
    metricsRailAriaLabel: 'CV-Tailor core capability metrics',
    metricsItems: [
      {
        value: '21',
        label: 'ISO A4 Editorial Layouts',
        detail: '5 flagship publication series plus 4 forever-free ATS single-column editions',
      },
      {
        value: '0',
        label: 'Fabrication · Live Risk Guard',
        detail: 'Verifies every metric and catches collaborative-to-solo ownership escalation',
      },
      {
        value: '6s',
        label: 'Recruiter Scan & ATS X-Ray',
        detail: 'Dual inspection for 6-second visual hierarchy and CMap-clean linear extraction',
      },
      {
        value: '100%',
        label: 'Local-First · Zero Watermarks',
        detail: 'Stored locally in your browser with forever-free watermark-free exports',
      },
    ],
    bentoEyebrow: 'Interactive Capabilities',
    bentoTitle: 'Four precision engines built for real hiring funnels',
    bentoSubtitle:
      'Click every tile below to test the live engines—from master evidence recall and zero-key rewrites to 297mm fit-to-page and privacy masking.',
    bentoMasterTitle: 'One Master × Hard-Gate JD Win-Rate Radar',
    bentoMasterDesc:
      'Maintain a single master résumé, separate must-have gates from bonus skills across target JDs locally, and recall omitted proof bullets without fabrication.',
    bentoMasterBadge: 'Zero-Fabrication Recall',
    bentoMiningTitle: '4D Metric Mining × Zero-Key 3-Style Recast',
    bentoMiningDesc:
      'Anchor facts across scale, speed, business, and efficiency—switch between XYZ, CAR, and concise one-page phrasing offline without inventing a single digit.',
    bentoMiningBadge: 'Zero-Key · 3 Styles',
    bentoPaginationTitle: 'True 297mm Pagination × Orphan Line Hunter',
    bentoPaginationDesc:
      'Measures real ISO 210×297mm sheet geometry, eliminates stray 2-word widow lines, and converges slight page overflow onto a balanced single page.',
    bentoPaginationBadge: 'Prepress Geometry',
    bentoXrayTitle: '6s HR Eye-Track × ATS CMap X-Ray × Delivery ZIP',
    bentoXrayDesc:
      'Inspect recruiter 6-second focus zones, verify CMap-safe ATS parsing, and bundle role-tailored Word, cover letter, and stealth redaction offline.',
    bentoXrayBadge: 'Dual X-Ray · Offline ZIP',
    templatesEyebrow: '21 ISO A4 Editorial Layouts',
    templatesTitle: 'Live A4 spotlight gallery—what you see is what prints',
    templatesSubtitle:
      'Filter by career track, test curated pressroom inks on a full-clarity A4 sheet, and launch straight into the studio.',
    templatesUseCurrentCta: 'Launch Studio with this layout',
    templatesBrowseCta: 'Browse all 21 layouts',
    templatesAllToggleOpen: 'Inspect full 21-layout index & font engine',
    templatesAllToggleClose: 'Collapse 21-layout index',
    templatesFontTitle: 'Zero-network system stacks · Optional R2 subset print fonts',
    templatesFontBody:
      'Crisp local typography works offline out of the box, with optional subset CJK print fonts loaded on demand inside the studio.',
    pricingEyebrow: 'Transparent Pricing',
    pricingTitle: 'Core exports stay free forever. Upgrade once if you need more.',
    pricingSubtitle:
      'No watermarks on free exports, no auto-renewing subscriptions—just clear, honest tiers.',
    pricingCaption: 'Full feature comparison between CV-Tailor MIT Free edition and Hosted Pro',
    pricingColCapability: 'Capability',
    pricingColFree: '¥0 MIT Free',
    pricingColPro: 'Pro (¥8.8/mo or ¥28.8 lifetime)',
    pricingFreeTitle: 'Free Open Source',
    pricingFreeBadge: 'Free forever · No watermark',
    pricingFreePrice: '¥0',
    pricingFreeUnit: 'Forever',
    pricingFreeDesc:
      'MIT open-source codebase and full local workflow—audit, polish, and export cleanly without signing up.',
    pricingFreePoints: [
      'Watermark-free searchable vector PDF & native .docx export',
      '4 classic single-column ATS layouts + 12 pressroom palettes',
      'Full 6D audit + 4D metric mining + zero-key 3-style recast',
      'Orphan line hunter + 6s HR scan view + PDF CMap garble guard',
      '1 master + 1 tailored edition · 2 snapshots · Single-bullet BYOK',
    ],
    pricingMonthlyTitle: 'Pro Monthly',
    pricingMonthlyBadge: '30-Day Job Sprint',
    pricingMonthlyPrice: '¥8.8',
    pricingMonthlyUnit: '/ mo',
    pricingMonthlySub: '≈ ¥0.29/day · Single code, no auto-renewal',
    pricingMonthlyDesc:
      'Built for focused 30-day job-search sprints with all 21 layouts and unlimited multi-role velocity.',
    pricingMonthlyPoints: [
      'All 21 editorial layouts (incl. 5 flagship series)',
      '24 curated palettes + custom brand hex color',
      'Unlimited tailored editions + cross-version diff + 30 snapshots',
      'Zero-key Job Delivery Pack ZIP (.docx + receipt + letter + Q&A)',
      'Full-résumé batch polish, bilingual sync & deep interview prep (BYOK)',
    ],
    pricingLifetimeTitle: 'Pro Lifetime',
    pricingLifetimeBadge: 'Best value · Includes future flagships',
    pricingLifetimePrice: '¥28.8',
    pricingLifetimeUnit: 'One-time',
    pricingLifetimeSub: 'Pay once · Future flagship layouts included',
    pricingLifetimeDesc:
      'Own the entire publication-grade workbench permanently across every future career step.',
    pricingLifetimePoints: [
      'Every local and BYOK Pro capability unlocked permanently',
      'All upcoming flagship editorial layouts & palettes included',
      'Device-transfer recovery code with 100% local data ownership',
      'Full Markdown ATS audit report export',
      'Directly funds independent open-source development',
    ],
    pricingZeroKeyTitle: 'Zero API Key · Ready Immediately on Unlock',
    pricingZeroKeyItems: [
      'All 21 ISO A4 templates (incl. 5 flagship editions) & 24 curated palettes',
      'Zero-key Job Delivery Pack ZIP (.docx + change receipt + cover letter + interview prompts)',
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
        capability: 'Vector PDF & native OOXML .docx export',
        free: 'Watermark-free, 100% searchable',
        pro: 'Watermark-free, 100% searchable',
      },
      {
        capability: 'ISO A4 editorial layouts & color palettes',
        free: '4 classic single-column layouts · 12 palettes',
        pro: 'All 21 layouts (incl. 5 flagship series) · 24 palettes + custom hex',
      },
      {
        capability: '6D audit / 4D metric mining / Orphan hunter / 6s HR scan',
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
        pro: '1-click ZIP: .docx + receipt + cover letter + interview prep',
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
    privacyEyebrow: 'Privacy & Open Architecture',
    privacyTitle: 'Local-first privacy and zero-fabrication enforced in code',
    privacySubtitle:
      'Not marketing copy—verifiable architectural guarantees built into every local module and optional edge relay.',
    privacyPillars: [
      {
        index: '01',
        badge: 'LOCAL-FIRST',
        title: 'Pure browser storage · Zero account DB',
        body: 'Open and ship without registering. Your master résumé, tailored editions, and snapshots stay on your own device by default.',
      },
      {
        index: '02',
        badge: 'BYOK DIRECT',
        title: '5 direct protocols · Zero-log SSRF guard',
        body: 'Connect your own model key straight from the browser (or local Ollama offline). Optional CORS relay is stateless, zero-log, and blocks private IPs.',
      },
      {
        index: '03',
        badge: 'ZERO FABRICATION',
        title: 'Fact guardrails · Watermark-free MIT',
        body: 'Post-LLM verification flags invented metrics and ownership inflation. Full MIT source code and forever watermark-free basic exports.',
      },
    ],
    devTransparencyTitle: 'Developer Transparency · 5 Standard BYOK Protocols',
    devTransparencySubtitle:
      'Parsing, 6-dimension audits, and offline diffs run locally with zero API keys. Connect your own key anytime with zero token markup.',
    devAccordionByokTitle: 'Inspect 5 Standard BYOK Protocols & Endpoints (Optional)',
    devAccordionByokDesc:
      'OpenAI Chat & Responses, Anthropic Messages, Google Gemini, and local Ollama',
    devAccordionProxyTitle: 'Browser-Direct First · Stateless SSRF-Guarded Edge Relay',
    devAccordionProxyDesc:
      'Drafts and keys stay local; stateless relay runs only when explicitly opted in',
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
    faqTitle: 'Frequently Asked Questions',
    faqSubtitle: 'Direct answers on local privacy, free export bounds, BYOK keys, and MIT licensing.',
    faqItems: [
      {
        id: 'faq-local-storage',
        question: 'Is my résumé uploaded to a server? How do I move across devices?',
        answer:
          'No. CV-Tailor stores résumés locally in your browser by default—parsing, 6D audits, and vector PDF/DOCX exports run entirely on your device. Export a full JSON backup anytime to restore seamlessly on another computer.',
      },
      {
        id: 'faq-no-login',
        question: 'Do I need an account or an AI API key to use CV-Tailor?',
        answer:
          'Neither is required. You can parse existing résumés, run 6D ATS audits, mine metrics, recast bullets across 3 styles offline, eliminate orphan lines, and export watermark-free PDF/Word without logging in or entering a key.',
      },
      {
        id: 'faq-byok',
        question: 'How does BYOK protect my API key? Is there any token markup?',
        answer:
          'Zero markup. Your key stays in local storage and calls provider APIs directly from your browser (including 100% offline Ollama). If a custom gateway needs CORS forwarding, our opt-in edge relay is stateless, zero-log, and blocks private/metadata IP ranges.',
      },
      {
        id: 'faq-watermark',
        question: 'Are free exports really watermark-free forever? Does Pro auto-renew?',
        answer:
          'Yes—searchable vector PDF and native .docx exports for your free résumé are forever watermark-free. Pro Monthly (¥8.8/mo) uses a single-use redemption code with zero auto-renewal, or choose ¥28.8 Lifetime including future flagship layouts.',
      },
      {
        id: 'faq-mit',
        question: 'How does the MIT open-source repository relate to Hosted Pro?',
        answer:
          'The full codebase is open source under the MIT license on GitHub for auditing or self-hosting. Hosted Pro funds ongoing development of new editorial A4 layouts, typography tooling, and deterministic ATS checks.',
      },
    ],
    closingEyebrow: 'READY FOR PRESS · ISO A4',
    closingTitle: 'Ship an honest, publication-grade A4 résumé on your next application',
    closingSubtitle:
      'Run a 10-second local ATS audit with live flagship try-on, or step straight into the editorial workbench.',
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
