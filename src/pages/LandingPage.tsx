import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  RiArrowDownSLine,
  RiArrowRightLine,
  RiArrowRightUpLine,
  RiArrowUpSLine,
  RiCloseLine,
  RiCodeSSlashLine,
  RiFileSearchLine,
  RiFileTextLine,
  RiFileUploadLine,
  RiFileWord2Line,
  RiGitBranchLine,
  RiGithubLine,
  RiGlobalLine,
  RiLayoutGridLine,
  RiLock2Line,
  RiMenuLine,
  RiMoonLine,
  RiServerLine,
  RiShieldCheckLine,
  RiSparkling2Line,
  RiStackLine,
  RiSunLine,
  RiUploadCloud2Line,
} from '@remixicon/react';
import { Accordion, AccordionItem } from '@/components/base/accordion/accordion';
import { Button, ButtonLink } from '@/components/base/buttons/button';
import { IconButton, IconLinkButton } from '@/components/base/buttons/icon-button';
import { Chip } from '@/components/base/badges/chip';
import { Divider } from '@/components/base/divider/divider';
import {
  BeforeAfterCurtainStage,
  FLAGSHIP_CRAFT_TAGS,
  HERO_FLAGSHIP_TEMPLATES,
  setPendingAtsFileHandoff,
} from '@/components/aha/BeforeAfterCurtainStage';
import {
  BRAND_REPO_URL,
  BRAND_SECURITY_EMAIL,
  BrandLogoMark,
  BrandWordmark,
} from '@/components/BrandMark';
import { ProviderLogo, type ProviderLogoId } from '@/byok/providerLogos';
import { useI18n, type UiLocale } from '@/core/i18n';
import { type ResumeDocument } from '@/core/resumeSchema';
import { SAMPLE_PRESETS } from '@/core/sampleResumes';
import { ResumeSheetRenderer } from '@/templates/ResumeSheetRenderer';
import { R2_FONT_PACKS } from '@/templates/r2FontLoader';
import {
  RESUME_TEMPLATES,
  TEMPLATE_CATEGORIES,
  getTemplateById,
  type ResumeTemplateMeta,
  type TemplateCategory,
} from '@/templates/templateCatalog';
import { cx } from '@/utils/cx';

export interface LandingPageProps {
  onEnterStudio: (options?: {
    sampleId?: string;
    templateId?: string;
    accentColor?: string;
  }) => void;
  onOpenAts: (previewTemplateId?: string) => void;
  initialTemplateId?: string;
  hasExistingLocalData?: boolean;
  isDark?: boolean;
  onToggleDark?: () => void;
}

const VERCEL_DEPLOY_URL = `https://vercel.com/new/clone?repository-url=${encodeURIComponent(BRAND_REPO_URL)}`;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['pdf', 'docx', 'json', 'txt', 'md'] as const;
const A4_BASE_WIDTH_PX = 794;
const A4_ASPECT_RATIO = 297 / 210;

const SAMPLE_PRESET_LABELS_EN: Record<string, string> = {
  'swe-diagnostic': 'Senior Frontend & AI',
  'campus-grad': 'Campus Graduate (Systems)',
  'product-growth': 'B2B SaaS Product Growth',
  'career-gap-return': 'Career Returner (AI / RAG)',
};

const CATEGORY_LABELS_EN: Record<TemplateCategory, string> = {
  all: 'All',
  signature: 'Flagship',
  tech: 'Engineering / AI',
  campus: 'Campus',
  'product-biz': 'Product / Biz',
  design: 'Design',
  bilingual: 'Bilingual',
  'executive-academic': 'Executive / Academic',
};

const formatAtsCompat = (compat: '极高' | '高', locale: UiLocale): string => {
  if (locale === 'en-US') return compat === '极高' ? 'Very High' : 'High';
  return compat;
};

interface MiniTemplateCardProps {
  template: ResumeTemplateMeta;
  document: ResumeDocument;
  craftTag: string;
  locale: UiLocale;
  onSelect: () => void;
}

const MiniTemplateCard = React.memo<MiniTemplateCardProps>(
  ({ template, document, craftTag, locale, onSelect }) => {
    const isEn = locale === 'en-US';
    const previewBoxRef = useRef<HTMLDivElement | null>(null);
    const [boxWidth, setBoxWidth] = useState<number>(210);

    useEffect(() => {
      const node = previewBoxRef.current;
      if (!node) return;
      const update = () => {
        const w = Math.round(node.getBoundingClientRect().width);
        if (w > 0) setBoxWidth(w);
      };
      update();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(update);
      observer.observe(node);
      return () => observer.disconnect();
    }, []);

    const scale = Math.max(0.18, Math.min(0.42, boxWidth / A4_BASE_WIDTH_PX));
    const previewHeight = Math.round(boxWidth * A4_ASPECT_RATIO * 0.84);

    return (
      <button
        type="button"
        onClick={onSelect}
        className="group flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default text-start shadow-card transition-[border-color,box-shadow,transform] duration-200 motion-reduce:transition-none hover:border-accent-500 hover:shadow-md [@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-0.5 outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
      >
        {/* Real scaled miniature A4 preview */}
        <div
          ref={previewBoxRef}
          className="relative w-full overflow-hidden border-b border-separator-border bg-background-tertiary-default/60"
          style={{ height: `${previewHeight}px`, colorScheme: 'only light' }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none origin-top-left select-none transition-transform duration-300 motion-reduce:transition-none [@media(hover:hover)_and_(pointer:fine)]:group-hover:scale-[1.015]"
            style={{
              width: `${A4_BASE_WIDTH_PX}px`,
              transform: `scale(${scale})`,
            }}
          >
            <ResumeSheetRenderer
              document={document}
              previewTemplateId={template.id}
              previewAccentColor={template.defaultAccent}
              highlightMetrics
            />
          </div>

          <span className="pointer-events-none absolute start-2.5 top-2.5 inline-flex items-center rounded-full border border-separator-border bg-background-primary-default/92 px-2 py-0.5 text-caption-2-semibold text-text-primary shadow-xs backdrop-blur-xs">
            {craftTag}
          </span>
        </div>

        {/* Metadata & hover affordance */}
        <div className="flex flex-1 flex-col justify-between gap-2 p-3.5">
          <div>
            <div className="flex items-center justify-between gap-1.5">
              <span className="truncate text-body-2-semibold text-text-primary">
                {isEn ? template.englishCode : template.name.split(' · ')[0]}
              </span>
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full ring-1 ring-border-button-default"
                style={{ backgroundColor: template.defaultAccent }}
              />
            </div>
            <p className="mt-1 line-clamp-2 text-caption-1-regular text-text-secondary">
              {isEn ? template.sourceInspiration : template.targetPersonas}
            </p>
          </div>
          <div className="flex items-center justify-between border-t border-separator-border pt-2 text-caption-2-semibold text-accent-600">
            <span>{isEn ? 'Try in Studio' : '试穿进入工作台'}</span>
            <RiArrowRightUpLine
              className="size-3.5 transition-transform duration-150 motion-reduce:transition-none [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </div>
        </div>
      </button>
    );
  },
);

MiniTemplateCard.displayName = 'MiniTemplateCard';

interface LandingCopy {
  skipToContent: string;
  navAriaLabel: string;
  navWorkflow: string;
  navTemplates: string;
  navPricing: string;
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
  heroTrustLine: string;
  heroOutcomes: readonly [
    { label: string; detail: string },
    { label: string; detail: string },
    { label: string; detail: string },
  ];
  heroPresetsLabel: string;
  stageUseTemplate: string;
  dropStripTitle: string;
  dropStripButton: string;
  dropStripErrorType: string;
  dropStripErrorSize: string;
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
  templatesFlagshipLabel: string;
  templatesFreeLabel: string;
  templatesMoreToggleOpen: string;
  templatesMoreToggleClose: string;
  templatesFontTitle: string;
  templatesFontBody: string;
  templatesBrowseCta: string;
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
  protocolsVendorsTitle: string;
  protocolsProxyBody: string;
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
    navWorkflow: '使用流程',
    navTemplates: '21 套模板',
    navPricing: '免费与 Pro',
    navPrivacy: '隐私与开源',
    openMenu: '展开导航菜单',
    closeMenu: '收起导航菜单',
    toggleDarkLabel: '切换至暗色外观',
    toggleLightLabel: '切换至亮色外观',
    githubLabel: '在 GitHub 查看 CV-Tailor 简小匠仓库',
    continueEditing: '继续编辑',
    enterStudio: '进入工作台',
    freeAtsCta: '免费 ATS 体检',
    heroBadge: '出版级 A4 精排 · 0 虚构风控',
    heroTitle: '一份母版，10 秒变身出版级 A4 简历 · 零编造精准命中岗位',
    heroSubtitle:
      '拖入旧简历即刻看清 ATS 机筛视角的盲点，一键试穿 5 套旗舰出版版式；在同一份真实履历上按岗位派生定向版，直接导出可检索无水印矢量 PDF 与原生 Word。',
    heroPrimaryNew: '免费开始制作简历',
    heroPrimaryResume: '继续编辑本地简历',
    heroSecondaryAts: '30 秒免费 ATS 体检',
    heroTrustLine: '基础版永久免费无水印导出 · 默认纯本地存储 · 零门槛无需先配 AI 密钥',
    heroOutcomes: [
      { label: '0 虚构核验', detail: '只挖真实战功与数字，拦截夸大编造' },
      { label: '100% 可检索导出', detail: '真实 210×297mm A4 矢量 PDF & Word' },
      { label: '一母多投定向', detail: '一份母版按岗位 JD 秒出专属版本' },
    ],
    heroPresetsLabel: '或直接加载场景示例进入工作台：',
    stageUseTemplate: '在工作台使用此模板',
    dropStripTitle: '拖入你的 PDF / Word 简历，10 秒看它穿上这套旗舰版式 + 免费 6 维体检（本地解析不上传）',
    dropStripButton: '选择文件直通体检',
    dropStripErrorType: '仅支持 PDF、DOCX、JSON、TXT 或 MD 格式简历文件。',
    dropStripErrorSize: '文件体积超过 10 MB 上限，请压缩后重试或改用粘贴文本。',
    workflowTitle: '从真实履历到高命中投递的 4 步闭环',
    workflowSubtitle: '拒绝空泛套话与失真排版，每一步都有确定性诊断和清晰修改边界。',
    workflowSteps: [
      {
        step: '01',
        title: '老简历 × JD 联合初诊',
        summary:
          '本地解析 PDF、Word 与纯文本，自动熔断 PDF 乱码与双栏错行，一眼定位弱动词与岗位关键词缺口。',
        highlight: 'PDF 乱码熔断 + 6 维确定性打分',
      },
      {
        step: '02',
        title: '一母多投库 & 多 JD 排行',
        summary:
          '维护一份完整真实母版，一次批量对照 3–10 个岗位 JD 匹配度，零编造补回遗漏经历后派生定向版。',
        highlight: '纯本地批量排行 + 一键派生定向版',
      },
      {
        step: '03',
        title: '情景深挖 + 词级 Diff 审阅',
        summary:
          '围绕 XYZ / STAR / CAR 引导补齐真实业务指标；改写结果逐字红删绿增对照，严守 0 编造红线。',
        highlight: '离线即刻可用 + 可选自带密钥深修',
      },
      {
        step: '04',
        title: '出版级 A4 PDF & 原生 Word',
        summary:
          '按 210×297mm 真实物理页高防断页孤行，无水印导出矢量 PDF 与标准 `.docx`，配套网申字段一键复制。',
        highlight: '零水印可检索 + 网申分段复制',
      },
    ],
    templatesTitle: '21 套出版级 A4 模板，真实渲染所见即所得',
    templatesSubtitle:
      '先看 5 套旗舰出版系列实景质感，点击任意卡片即可带着该版式直接进入工作台试穿；另有 4 套经典免费单栏与 12 套细分行业版式。',
    templatesFlagshipLabel: '5 套旗舰出版系列 · 点击直接试穿',
    templatesFreeLabel: '永久免费基础版 · 4 套 ATS 经典线性单栏',
    templatesMoreToggleOpen: '展开浏览其余 12 套细分场景版式（研发 / 校招 / 商业 / 设计 / 双语 / 学术）',
    templatesMoreToggleClose: '收起其余 12 套细分场景版式',
    templatesFontTitle: '离线系统字体开箱即用 + 可选 R2 切片字体按需加载',
    templatesFontBody:
      '默认零外网依赖直接渲染本机字体；如需印刷级思源宋体/黑体，可在工作台按需加载切片字形分片，超时自动无感回退。',
    templatesBrowseCta: '在工作台浏览全部 21 套',
    devTransparencyTitle: '开发者与隐私透明度',
    devTransparencySubtitle:
      '基础解析、6 维体检与离线词级 Diff 均零密钥纯本地运行；进阶语义精修支持自带模型密钥按需直连，零平台加价。',
    devAccordionByokTitle: '5 大标准 BYOK 协议与端点规范（自带密钥按需接入）',
    devAccordionByokDesc: '面向需要查看协议路径、模型兼容与本地 Ollama 离线直连的进阶用户与开发者',
    devAccordionProxyTitle: '浏览器直连优先 · 零日志 SSRF 防护边缘代理说明',
    devAccordionProxyDesc: '数据默认仅留在浏览器本地存储，不建云端账号库，不记录 API Key 与简历内容',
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
    protocolsProxyBody:
      '支持直接从浏览器请求允许 CORS 的模型端；仅在需要跨域中转且用户显式确认时，通过无状态边缘代理转发（内置内网段与云元数据 IP 阻断 SSRF 防护），严格不落盘、不记录 API Key 与简历正文。',
    pricingTitle: '透明清晰的 Free 与 Pro 边界',
    pricingSubtitle: '核心求职闭环与无水印导出永久免费；Pro 仅服务高频多投效率与旗舰版式。',
    pricingCaption: 'CV-Tailor 简小匠免费基础版与官方托管 Pro 权益对照表',
    pricingColCapability: '核心能力',
    pricingColFree: '¥0 MIT 社区基础版',
    pricingColPro: '官方托管 Pro（¥8.8/月 或 ¥28.8 永久买断）',
    pricingFreeBadge: '永久免费 · 无水印',
    pricingFreePrice: '¥0',
    pricingFreeMeta: '个人直接可用 · 源码 MIT 开放',
    pricingProBadge: '月卡冲刺 / 永久买断',
    pricingProPrice: '¥8.8/月 或 ¥28.8 永久买断',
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
        capability: '自带密钥 AI 润色、整份英译与面试弹药',
        free: '5 大协议单条精准改写 & 3 问深挖',
        pro: '整篇批量精修 · 增量整份英译双语 · 岗位面试弹药库',
      },
    ],
    mitPromiseTitle: '坦诚的 MIT 开源承诺',
    mitPromiseBody:
      'CV-Tailor 简小匠全部源码以 MIT 协议开源，欢迎审计或自行部署。官方托管 Pro（¥8.8/月 或 ¥28.8 永久买断）面向希望省心直用与支持持续迭代的用户，我们绝不在基础导出加水印或锁死你的本地数据。',
    guardrailsTitle: '五条写进架构的产品红线',
    guardrailsSubtitle: '不是口号，而是每一行代码都遵守的克制边界。',
    guardrails: [
      {
        title: '不建账号库',
        body: '免注册即可开始，不维护云端个人简历库，完整履历默认仅存在本机浏览器中。',
      },
      {
        title: '不做爬虫海投',
        body: '不抓取第三方招聘站点，不做自动化海投；每一个岗位与修改都由你亲手确认。',
      },
      {
        title: '不做原生壳',
        body: '专注现代 Web 工作台，免下载安装包，在桌面与移动浏览器保持一致排版。',
      },
      {
        title: '不存 Key 零日志',
        body: '模型 API Key 仅保存于本机环境，边缘代理严格零日志记录且内置 SSRF 防护。',
      },
      {
        title: '不编造不加水印',
        body: 'Post-LLM 事实验证拦截虚构数字与公司；基础版矢量 PDF 与 Word 始终无水印。',
      },
    ],
    closingTitle: '从一份诚实而锋利的简历开始下一次投递',
    closingSubtitle: '10 秒跑完本地 ATS 体检并试穿旗舰版式，或直接进入工作台打磨母版。',
    footerDeploy: 'Deploy with Vercel',
    footerSecurityNote: '安全披露邮箱（占位）',
    footerLicense: 'MIT License',
    tierCommunity: '免费',
    tierPro: 'Pro',
  },
  'en-US': {
    skipToContent: 'Skip to main content',
    navAriaLabel: 'Primary',
    navWorkflow: 'How it works',
    navTemplates: '21 Templates',
    navPricing: 'Free & Pro',
    navPrivacy: 'Privacy & Open Source',
    openMenu: 'Open navigation menu',
    closeMenu: 'Close navigation menu',
    toggleDarkLabel: 'Switch to dark mode',
    toggleLightLabel: 'Switch to light mode',
    githubLabel: 'View CV-Tailor on GitHub',
    continueEditing: 'Continue editing',
    enterStudio: 'Open studio',
    freeAtsCta: 'Free ATS check',
    heroBadge: 'Publication-Grade A4 · Zero-Fabrication Guard',
    heroTitle: 'One master résumé. Publication-grade A4 in 10 seconds—zero fabrication, matched to every role.',
    heroSubtitle:
      'Drop your existing résumé to inspect ATS blind spots and preview 5 flagship editorial layouts live. Branch role-specific editions from one grounded master and export searchable, watermark-free PDF and Word files.',
    heroPrimaryNew: 'Start building for free',
    heroPrimaryResume: 'Resume local draft',
    heroSecondaryAts: '30-second free ATS check',
    heroTrustLine: 'Free forever with watermark-free export · Local browser storage by default · No API key required to start',
    heroOutcomes: [
      { label: 'Zero fabrication', detail: 'Surfaces real impact and blocks invented numbers' },
      { label: 'Searchable export', detail: 'True 210×297mm vector PDF & native `.docx`' },
      { label: 'One master, many roles', detail: 'Tailor editions per JD without version chaos' },
    ],
    heroPresetsLabel: 'Or open a realistic sample directly in the studio:',
    stageUseTemplate: 'Use this template in Studio',
    dropStripTitle:
      'Drop your PDF / Word résumé — see it dressed in this flagship layout + free 6D ATS audit in 10s (100% local, zero upload)',
    dropStripButton: 'Choose file & check now',
    dropStripErrorType: 'Only PDF, DOCX, JSON, TXT, or MD résumé files are supported.',
    dropStripErrorSize: 'File exceeds the 10 MB limit. Compress it or paste plain text on the ATS page.',
    workflowTitle: 'Four crisp steps from raw history to role-ready output',
    workflowSubtitle: 'Deterministic diagnostics and clean pagination instead of generic boilerplate.',
    workflowSteps: [
      {
        step: '01',
        title: 'Résumé × JD Instant Diagnosis',
        summary:
          'Parse PDF, Word, or text locally with automatic PDF CMap garble detection and two-column risk checks alongside JD keyword recall.',
        highlight: 'CMap garble guard + 6D deterministic score',
      },
      {
        step: '02',
        title: 'Master Library & Batch JD Ranking',
        summary:
          'Keep one grounded master résumé, score 3–10 job descriptions locally, surface omitted real experience, and branch tailored copies.',
        highlight: 'Local batch ranking + zero-fabrication branching',
      },
      {
        step: '03',
        title: 'Deep-Dive Prompts & Word-Level Diff',
        summary:
          'Guided XYZ, STAR, and CAR prompts draw out real metrics; review every edit as red/green word-level diffs with anti-hallucination checks.',
        highlight: 'Works offline + optional BYOK polishing',
      },
      {
        step: '04',
        title: 'ISO A4 Vector PDF & Native Word',
        summary:
          'Measured 210×297mm guides prevent orphan headings and awkward breaks. Export watermark-free vector PDFs, `.docx`, and portal-ready fields.',
        highlight: 'Watermark-free + 1-click portal copy',
      },
    ],
    templatesTitle: '21 publication-grade A4 templates, rendered live',
    templatesSubtitle:
      'Inspect the 5 flagship editions in real miniature A4 below—click any card to try it in the studio. Plus 4 forever-free single-column layouts and 12 specialist tracks.',
    templatesFlagshipLabel: '5 Flagship Editorial Series · Click to try in Studio',
    templatesFreeLabel: 'Forever-Free MIT Edition · 4 ATS-first single-column layouts',
    templatesMoreToggleOpen: 'Explore 12 more specialist layouts (Tech / Campus / Biz / Design / Bilingual / Academic)',
    templatesMoreToggleClose: 'Collapse 12 specialist layouts',
    templatesFontTitle: 'Zero-network system stacks + optional R2 subset web fonts',
    templatesFontBody:
      'Crisp system typography works offline out of the box, with optional subset CJK fonts loaded on demand inside the studio.',
    templatesBrowseCta: 'Browse all 21 in Studio',
    devTransparencyTitle: 'Developer & Privacy Transparency',
    devTransparencySubtitle:
      'Parsing, 6-dimension audits, and offline word-level diffs need zero API keys. When you want deeper AI rewrites, connect your own key across 5 standard BYOK protocols.',
    devAccordionByokTitle: '5 Standard BYOK Protocols & Endpoint Specs (Optional)',
    devAccordionByokDesc: 'Inspect protocol endpoints, compatible providers, and local Ollama offline connectivity',
    devAccordionProxyTitle: 'Browser-Direct First · Stateless SSRF-Guarded CORS Relay',
    devAccordionProxyDesc: 'Drafts stay in local browser storage by default—no account database, zero key or résumé logging',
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
    protocolsVendorsTitle: 'Built-in provider presets',
    protocolsProxyBody:
      'Connects directly from your browser whenever the model endpoint allows CORS. Only when a custom gateway requires CORS relay and you explicitly opt in, the stateless edge relay forwards with private/metadata IP SSRF blocking and zero payload logging.',
    pricingTitle: 'Transparent Free vs. Pro boundaries',
    pricingSubtitle: 'Core tailoring, ATS audits, and watermark-free exports stay free forever. Pro unlocks multi-role velocity and flagship craft.',
    pricingCaption: 'Comparison of CV-Tailor Free MIT edition and Hosted Pro features',
    pricingColCapability: 'Capability',
    pricingColFree: '¥0 MIT Community Free',
    pricingColPro: 'Hosted Pro (¥8.8/mo or ¥28.8 lifetime)',
    pricingFreeBadge: 'Free forever · No watermark',
    pricingFreePrice: '¥0',
    pricingFreeMeta: 'Ready in browser · Full MIT source',
    pricingProBadge: 'Monthly / Lifetime',
    pricingProPrice: '¥8.8/mo or ¥28.8 lifetime',
    pricingProMeta: 'One-time code, no auto-renewal · Includes future templates',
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
        capability: 'BYOK editing, translation & interview prep',
        free: 'Single-bullet coaching rewrite across all 5 protocols',
        pro: 'Full-résumé batch polish · Incremental English edition · Interview prep pack',
      },
    ],
    mitPromiseTitle: 'An honest MIT open-source commitment',
    mitPromiseBody:
      'The complete CV-Tailor codebase is MIT-licensed—audit it or self-host freely. Hosted Pro (¥8.8/mo or ¥28.8 lifetime) supports ongoing template craft without ever watermarking basic exports or locking in your files.',
    guardrailsTitle: 'Five architectural commitments we never cross',
    guardrailsSubtitle: 'Built into the codebase, not just landing-page copy.',
    guardrails: [
      {
        title: 'No account database',
        body: 'Start immediately without signing up. We never host a cloud database of user résumés.',
      },
      {
        title: 'No scraping or mass auto-apply',
        body: 'We do not scrape job boards or spam applications. Every role stays under your judgment.',
      },
      {
        title: 'No heavy desktop wrapper',
        body: 'Pure modern web workbench—open a tab and work identically across macOS, Windows, and Linux.',
      },
      {
        title: 'Zero key storage & zero logs',
        body: 'API keys stay in your browser. The optional CORS relay enforces SSRF checks with zero logging.',
      },
      {
        title: 'Zero fabrication, zero watermarks',
        body: 'Post-LLM verification flags ungrounded numbers; free PDF and Word exports stay watermark-free.',
      },
    ],
    closingTitle: 'Ship an honest, sharply aligned résumé on your next application',
    closingSubtitle: 'Run a 10-second local ATS check with flagship try-on, or step straight into the studio.',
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
  initialTemplateId,
  hasExistingLocalData = false,
  isDark = false,
  onToggleDark,
}) => {
  const { locale, toggleLocale, t } = useI18n();
  const isEn = locale === 'en-US';
  const copy = LANDING_COPY[locale];

  const defaultHeroMeta = useMemo(
    () => getTemplateById(initialTemplateId || HERO_FLAGSHIP_TEMPLATES[0]),
    [initialTemplateId],
  );

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeTemplateId, setActiveTemplateId] = useState<string>(defaultHeroMeta.id);
  const [activeAccentHex, setActiveAccentHex] = useState<string>(defaultHeroMeta.defaultAccent);

  // Inline 10-second direct drop strip state
  const dropInputRef = useRef<HTMLInputElement | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [dropError, setDropError] = useState<string | null>(null);

  // Expandable 12 specialist templates state
  const [showMoreTemplates, setShowMoreTemplates] = useState(false);
  const [specialistCategory, setSpecialistCategory] = useState<TemplateCategory>('all');

  const gallerySampleDocument = useMemo<ResumeDocument>(() => {
    const base = SAMPLE_PRESETS[0].document;
    return {
      ...base,
      locale: locale === 'en-US' ? 'en-US' : 'zh-CN',
    };
  }, [locale]);

  const flagshipTemplates = useMemo(
    () => HERO_FLAGSHIP_TEMPLATES.map((id) => getTemplateById(id)),
    [],
  );

  const freeTemplates = useMemo(
    () => RESUME_TEMPLATES.filter((item) => item.tier === 'community'),
    [],
  );

  const specialistProTemplates = useMemo(
    () => RESUME_TEMPLATES.filter((item) => item.tier === 'pro' && item.category !== 'signature'),
    [],
  );

  const filteredSpecialistTemplates = useMemo(() => {
    if (specialistCategory === 'all') return specialistProTemplates;
    return specialistProTemplates.filter((item) => item.category === specialistCategory);
  }, [specialistProTemplates, specialistCategory]);

  const specialistCategories = useMemo(
    () => TEMPLATE_CATEGORIES.filter((cat) => cat.id !== 'signature'),
    [],
  );

  const handleOpenAtsWithTemplate = () => {
    onOpenAts(activeTemplateId);
  };

  const handleDirectDropFile = (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!ALLOWED_EXTENSIONS.includes(ext as (typeof ALLOWED_EXTENSIONS)[number])) {
      setDropError(copy.dropStripErrorType);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setDropError(copy.dropStripErrorSize);
      return;
    }
    setDropError(null);
    setPendingAtsFileHandoff({
      file,
      previewTemplateId: activeTemplateId,
      previewAccentColor: activeAccentHex,
    });
    onOpenAts(activeTemplateId);
  };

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
    { id: 'pricing', label: copy.navPricing },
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
              onClick={() => {
                const prefersReduced =
                  typeof window !== 'undefined' &&
                  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
                window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
              }}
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
              icon={RiGlobalLine}
              onClick={toggleLocale}
              aria-label={t('common.switchLanguage')}
              className="sm:hidden"
            />
            <Button
              variant="secondary"
              size="small"
              leadingIcon={RiGlobalLine}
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
              onClick={handleOpenAtsWithTemplate}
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

        {/* Collapsible Mobile Navigation Drawer */}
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
                    <RiArrowRightLine
                      className="size-4 text-foreground-icon-tertiary"
                      aria-hidden="true"
                    />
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
                  handleOpenAtsWithTemplate();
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
        {/* 1. Split Hero: Outcome-Driven Narrative + Before/After Live Curtain Stage + 10s Direct Drop Strip */}
        <section className="mx-auto max-w-7xl px-4 pt-10 pb-16 sm:px-6 lg:px-8 lg:pt-14 lg:pb-20">
          <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-10">
            {/* Left narrative column */}
            <div className="flex min-w-0 flex-col lg:col-span-5 lg:pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <Chip color="blue" variant="caption" className="gap-1.5">
                  <RiShieldCheckLine className="size-3.5" aria-hidden="true" />
                  {copy.heroBadge}
                </Chip>
              </div>

              <h1 className="mt-5 text-display-4-semibold tracking-tight text-text-primary sm:text-display-3-semibold">
                {copy.heroTitle}
              </h1>

              <p className="mt-4 text-body-regular text-text-secondary sm:text-headline-regular">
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
                  onClick={handleOpenAtsWithTemplate}
                  className="h-11 px-4"
                >
                  {copy.heroSecondaryAts}
                </Button>
              </div>

              {/* Restrained 1-line factual trust sub-bar */}
              <p className="mt-4 flex items-center gap-2 text-caption-1-medium text-text-secondary">
                <RiLock2Line
                  className="size-3.5 shrink-0 text-status-lime-text"
                  aria-hidden="true"
                />
                <span>{copy.heroTrustLine}</span>
              </p>

              {/* Compact 3 outcome proofs */}
              <ul className="mt-6 grid grid-cols-1 gap-2.5 border-t border-separator-border pt-6 sm:grid-cols-3 lg:grid-cols-1">
                {copy.heroOutcomes.map((item) => (
                  <li
                    key={item.label}
                    className="flex items-start gap-3 rounded-2xl border border-separator-border bg-background-secondary-default/70 px-3.5 py-2.5"
                  >
                    <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-lg bg-status-blue-background text-status-blue-text">
                      <RiSparkling2Line className="size-3.5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <span className="text-body-2-semibold text-text-primary">{item.label}</span>
                      <span className="ms-2 text-caption-1-regular text-text-secondary">
                        {item.detail}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>

              {/* Direct sample preset entry */}
              <div className="mt-6">
                <p className="text-caption-1-medium text-text-secondary">{copy.heroPresetsLabel}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {SAMPLE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onEnterStudio({ sampleId: preset.id })}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border-button-hover bg-background-secondary-default px-3 py-1 text-caption-1-medium text-text-primary transition-colors duration-150 hover:border-accent-500 hover:bg-background-secondary-hover outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                    >
                      <span>
                        {locale === 'en-US'
                          ? SAMPLE_PRESET_LABELS_EN[preset.id] || preset.id
                          : preset.label.split('（')[0]}
                      </span>
                      <RiArrowRightUpLine
                        className="size-3.5 text-foreground-icon-secondary"
                        aria-hidden="true"
                      />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right signature column: Before / After Live Curtain Theater + Inline 10s Drop Strip */}
            <div className="flex min-w-0 flex-col gap-3.5 lg:col-span-7">
              <BeforeAfterCurtainStage
                locale={locale}
                activeTemplateId={activeTemplateId}
                activeAccentHex={activeAccentHex}
                onSelectTemplate={(tplId, defaultAccent) => {
                  setActiveTemplateId(tplId);
                  setActiveAccentHex(defaultAccent);
                }}
                onSelectAccent={setActiveAccentHex}
                onUseTemplate={() =>
                  onEnterStudio({
                    templateId: activeTemplateId,
                    accentColor: activeAccentHex,
                  })
                }
                useTemplateLabel={copy.stageUseTemplate}
              />

              {/* Compact Inline 10-Second Direct Drop Strip */}
              <div
                role="button"
                tabIndex={0}
                data-testid="landing-direct-drop-strip"
                aria-label={copy.dropStripTitle}
                onClick={() => dropInputRef.current?.click()}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    dropInputRef.current?.click();
                  }
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDropActive(true);
                }}
                onDragLeave={(event) => {
                  const nextTarget = event.relatedTarget as Node | null;
                  if (nextTarget && event.currentTarget.contains(nextTarget)) return;
                  setDropActive(false);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setDropActive(false);
                  const dropped = event.dataTransfer.files?.[0];
                  if (dropped) handleDirectDropFile(dropped);
                }}
                className={cx(
                  'group flex cursor-pointer flex-col items-start justify-between gap-3 rounded-2xl border-2 border-dashed px-4 py-3 transition-colors duration-150 motion-reduce:transition-none sm:flex-row sm:items-center outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                  dropActive
                    ? 'border-accent-500 bg-status-blue-background/45'
                    : 'border-border-button-hover bg-background-secondary-default hover:border-accent-500 hover:bg-background-secondary-hover',
                )}
              >
                <input
                  ref={dropInputRef}
                  type="file"
                  accept={ALLOWED_EXTENSIONS.map((ext) => `.${ext}`).join(',')}
                  aria-label={copy.dropStripButton}
                  tabIndex={-1}
                  className="sr-only"
                  onChange={(event) => {
                    const selected = event.target.files?.[0];
                    event.target.value = '';
                    if (selected) handleDirectDropFile(selected);
                  }}
                />

                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-status-blue-background text-status-blue-text">
                    <RiUploadCloud2Line className="size-4.5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-body-2-medium text-text-primary">{copy.dropStripTitle}</p>
                    {dropError ? (
                      <p role="alert" className="mt-0.5 text-caption-1-medium text-text-error-primary">
                        {dropError}
                      </p>
                    ) : null}
                  </div>
                </div>

                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-border-button-default bg-background-primary-default px-3 py-1.5 text-caption-1-semibold text-text-primary transition-colors group-hover:border-accent-500 group-hover:text-accent-600">
                  <span>{copy.dropStripButton}</span>
                  <RiArrowRightLine className="size-3.5" aria-hidden="true" />
                </span>
              </div>
            </div>
          </div>
        </section>

        <Divider />

        {/* 2. 4-Step Differentiated Workflow */}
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
                      <span className="font-mono text-caption-1-semibold text-text-tertiary tabular-nums">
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

        {/* 3. 21 Publication-Grade A4 Templates — Live Miniature Flagship Gallery + Expandable 16 */}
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

            {/* 5 Signature Flagship Real Miniature Cards */}
            <div className="mt-8">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-headline-semibold text-text-primary">
                  {copy.templatesFlagshipLabel}
                </h3>
                <Chip color="blue" variant="caption">
                  {flagshipTemplates.length} {copy.tierPro}
                </Chip>
              </div>

              <div
                data-testid="landing-flagship-gallery"
                className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5"
              >
                {flagshipTemplates.map((tpl) => {
                  const craft =
                    FLAGSHIP_CRAFT_TAGS[tpl.id as (typeof HERO_FLAGSHIP_TEMPLATES)[number]];
                  return (
                    <MiniTemplateCard
                      key={tpl.id}
                      template={tpl}
                      document={gallerySampleDocument}
                      craftTag={isEn ? craft.en : craft.zh}
                      locale={locale}
                      onSelect={() =>
                        onEnterStudio({
                          templateId: tpl.id,
                          accentColor: tpl.defaultAccent,
                        })
                      }
                    />
                  );
                })}
              </div>
            </div>

            {/* 4 Forever-Free Classic Layouts */}
            <div className="mt-6 rounded-3xl border border-border-button-default bg-background-primary-default p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-headline-medium text-text-primary">{copy.templatesFreeLabel}</h3>
                <Chip color="lime" variant="caption">
                  {freeTemplates.length} {copy.tierCommunity}
                </Chip>
              </div>
              <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {freeTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() =>
                      onEnterStudio({
                        templateId: tpl.id,
                        accentColor: tpl.defaultAccent,
                      })
                    }
                    className="flex min-w-0 cursor-pointer flex-col justify-between gap-2 rounded-2xl border border-separator-border bg-background-secondary-default/70 p-3.5 text-start transition-colors duration-150 hover:border-border-button-hover hover:bg-background-primary-hover outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="truncate text-body-2-semibold text-text-primary">
                        {isEn ? tpl.englishCode : tpl.name.split(' · ')[0]}
                      </span>
                      <Chip color="lime" variant="caption" className="shrink-0">
                        ATS {formatAtsCompat(tpl.atsCompatibility, locale)}
                      </Chip>
                    </div>
                    <p className="truncate text-caption-1-regular text-text-secondary">
                      {isEn ? tpl.sourceInspiration : tpl.designHighlight}
                    </p>
                  </button>
                ))}
              </div>

              {/* Expandable 12 Specialist Pro Layouts */}
              <div className="mt-4 border-t border-separator-border pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="secondary"
                    size="small"
                    trailingIcon={showMoreTemplates ? RiArrowUpSLine : RiArrowDownSLine}
                    aria-expanded={showMoreTemplates}
                    onClick={() => setShowMoreTemplates((prev) => !prev)}
                  >
                    {showMoreTemplates
                      ? copy.templatesMoreToggleClose
                      : copy.templatesMoreToggleOpen}
                  </Button>
                  <div className="flex flex-wrap items-center gap-1.5 text-caption-1-regular text-text-secondary">
                    <RiFileTextLine className="size-3.5 text-accent-600" aria-hidden="true" />
                    <span>{copy.templatesFontTitle}</span>
                  </div>
                </div>

                {showMoreTemplates ? (
                  <div className="mt-4 space-y-3.5">
                    <div className="flex flex-wrap gap-1.5">
                      {specialistCategories.map((cat) => {
                        const active = specialistCategory === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setSpecialistCategory(cat.id)}
                            aria-pressed={active}
                            className={cx(
                              'cursor-pointer rounded-full border px-3 py-1 text-caption-1-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                              active
                                ? 'border-accent-500 bg-status-blue-background text-status-blue-text'
                                : 'border-separator-border bg-background-secondary-default text-text-secondary hover:border-border-button-hover hover:text-text-primary',
                            )}
                          >
                            {isEn ? CATEGORY_LABELS_EN[cat.id] : cat.label}
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      {filteredSpecialistTemplates.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() =>
                            onEnterStudio({
                              templateId: tpl.id,
                              accentColor: tpl.defaultAccent,
                            })
                          }
                          className="flex min-w-0 cursor-pointer items-center justify-between gap-2.5 rounded-2xl border border-separator-border bg-background-secondary-default/55 px-3.5 py-2.5 text-start transition-colors hover:border-border-button-hover hover:bg-background-primary-hover outline-none focus-visible:ring-2 focus-visible:ring-border-focus-ring"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-body-2-medium text-text-primary">
                              {isEn ? tpl.englishCode : tpl.name}
                            </div>
                            <div className="truncate text-caption-2-regular text-text-secondary">
                              {isEn ? tpl.sourceInspiration : tpl.targetPersonas}
                            </div>
                          </div>
                          <span
                            aria-hidden="true"
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: tpl.defaultAccent }}
                          />
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-separator-border bg-background-secondary-default p-3.5">
                      <p className="text-caption-1-regular text-text-secondary">
                        {copy.templatesFontBody}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {R2_FONT_PACKS.map((pack) => (
                          <Chip key={pack.id} color="soft" variant="caption">
                            {locale === 'zh-CN' ? pack.labelZh : pack.labelEn}
                          </Chip>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        {/* 4. Free vs Pro Transparent Comparison Table (¥8.8/月 或 ¥28.8 永久买断) */}
        <section id="pricing" className="scroll-mt-20 mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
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
                  <h3 className="text-title-3-semibold text-text-primary">{copy.pricingColFree}</h3>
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
                  <tr key={row.capability} className="border-b border-border-table last:border-b-0">
                    <th
                      scope="row"
                      className="px-5 py-3.5 text-start text-body-2-medium text-text-primary"
                    >
                      {row.capability}
                    </th>
                    <td className="px-5 py-3.5 text-body-2-regular text-text-secondary">
                      {row.free}
                    </td>
                    <td className="px-5 py-3.5 text-body-2-medium text-text-primary">{row.pro}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Honest MIT Open-Source Pledge */}
          <div className="mt-6 flex flex-col items-start justify-between gap-4 rounded-3xl border border-border-button-default bg-background-secondary-default/65 p-5 sm:flex-row sm:items-center">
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
        </section>

        {/* 5. Five Local-First Commitments + Compact Collapsible Developer & Privacy Transparency */}
        <section
          id="privacy"
          className="scroll-mt-20 border-t border-separator-border bg-background-secondary-default/45"
        >
          <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
            <div className="max-w-2xl">
              <h2 className="text-title-1-semibold text-text-primary sm:text-display-4-semibold">
                {copy.guardrailsTitle}
              </h2>
              <p className="mt-3 text-body-regular text-text-secondary sm:text-headline-regular">
                {copy.guardrailsSubtitle}
              </p>
            </div>

            <ul className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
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

            {/* De-noised Compact Collapsible Developer & Privacy Transparency Area */}
            <div
              id="protocols"
              className="scroll-mt-20 mt-10 rounded-3xl border border-border-button-default bg-background-primary-default p-5 shadow-card"
            >
              <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <RiCodeSSlashLine className="size-4 text-accent-600" aria-hidden="true" />
                    <h3 className="text-headline-semibold text-text-primary">
                      {copy.devTransparencyTitle}
                    </h3>
                  </div>
                  <p className="mt-1 text-body-2-regular text-text-secondary">
                    {copy.devTransparencySubtitle}
                  </p>
                </div>

                {/* Compact single-row supported vendor chips */}
                <ul className="flex flex-wrap gap-1.5">
                  {VENDOR_PRESETS.map((vendor) => (
                    <li
                      key={vendor.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-separator-border bg-background-secondary-default px-2.5 py-1 text-caption-2-medium text-text-primary"
                    >
                      <ProviderLogo providerId={vendor.id} className="size-3.5 shrink-0" />
                      <span translate="no">{vendor.label}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-4">
                <Accordion variant="separated" allowsMultipleExpanded>
                  <AccordionItem
                    id="byok-protocols"
                    icon={RiCodeSSlashLine}
                    title={copy.devAccordionByokTitle}
                    description={copy.devAccordionByokDesc}
                  >
                    <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-5">
                      {copy.protocolsList.map((proto) => (
                        <li
                          key={proto.name}
                          className="flex flex-col justify-between rounded-2xl border border-separator-border bg-background-secondary-default/75 p-3.5"
                        >
                          <div>
                            <Chip color="neutral" variant="caption">
                              {proto.badge}
                            </Chip>
                            <div
                              translate="no"
                              className="mt-2 text-body-2-semibold text-text-primary"
                            >
                              {proto.name}
                            </div>
                            <code
                              dir="ltr"
                              className="mt-1 inline-block rounded-md bg-background-primary-default px-1.5 py-0.5 font-mono text-caption-2-medium text-accent-600"
                            >
                              {proto.endpoint}
                            </code>
                          </div>
                          <p className="mt-2.5 text-caption-2-regular text-text-secondary">
                            {proto.models}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </AccordionItem>

                  <AccordionItem
                    id="proxy-security"
                    icon={RiServerLine}
                    title={copy.devAccordionProxyTitle}
                    description={copy.devAccordionProxyDesc}
                  >
                    <p className="text-body-2-regular text-text-secondary">
                      {copy.protocolsProxyBody}
                    </p>
                  </AccordionItem>
                </Accordion>
              </div>
            </div>
          </div>
        </section>

        {/* 6. Closing CTA Band */}
        <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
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
                onClick={handleOpenAtsWithTemplate}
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
            <BrandWordmark showChineseBadge={locale === 'zh-CN'} size="sm" />
            <p className="text-caption-1-regular text-text-secondary">
              {locale === 'en-US' ? 'CV-Tailor' : 'CV-Tailor 简小匠'} · {t('landing.footer.tagline')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-caption-1-medium text-text-secondary">
            <a
              href="https://cv-tailor.win"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-text-primary outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-border-focus-ring"
            >
              <RiGlobalLine className="size-4" aria-hidden="true" />
              <span translate="no">https://cv-tailor.win</span>
            </a>
            <a
              href={BRAND_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-text-primary outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-border-focus-ring"
            >
              <RiGithubLine className="size-4" aria-hidden="true" />
              <span translate="no">GitHub · CV-Tailor</span>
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
            <span>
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
