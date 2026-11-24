import type { EditionTier } from '../core/editionManager';

export type PaletteGroupId = 'executive' | 'tech' | 'editorial' | 'avantgarde';

export interface ColorPaletteOption {
  id: string;
  name: string;
  group: PaletteGroupId;
  accent: string;
  softBg: string;
  ink: string;
  tier: EditionTier;
  description: string;
}

export interface PaletteGroupMeta {
  id: PaletteGroupId;
  label: string;
  subtitle: string;
}

export interface ResolvedPaletteTokens {
  id: string;
  name: string;
  accent: string;
  softBg: string;
  ink: string;
  isCustom: boolean;
}

export type ResumeFontRole = 'both' | 'heading' | 'body';

export interface ResumeFontOption {
  id: string;
  name: string;
  englishName: string;
  role: ResumeFontRole;
  styleTag: string;
  cssStack: string;
  description: string;
}

export interface FontPairingPreset {
  id: string;
  name: string;
  englishName: string;
  headingFont: string;
  bodyFont: string;
  description: string;
}

export const PALETTE_GROUPS: PaletteGroupMeta[] = [
  { id: 'executive', label: '商务权威', subtitle: '大厂社招 / 管理层 / 咨询投行' },
  { id: 'tech', label: '科技工程', subtitle: '研发架构 / 算法 AI / 工程效能' },
  { id: 'editorial', label: '莫兰迪文艺', subtitle: '编辑出版 / 学术设计 / 温润高级' },
  { id: 'avantgarde', label: '高对比先锋', subtitle: '旗舰吸睛 / 增长商业 / 品牌创意' },
];

/**
 * 24 套出版级专业色板（4 大语义分组 × 6 套）：
 * 12 套社区免费版（完整保留原有 6 套核心主色名称与 Hex）+ 12 套高阶出版 Pro 色板。
 */
export const CURATED_COLOR_PALETTES: ColorPaletteOption[] = [
  // ================= 商务权威（executive，6 套） =================
  {
    id: 'graphite-black',
    name: '石墨黑',
    group: 'executive',
    accent: '#0F172A',
    softBg: '#F1F5F9',
    ink: '#090E1A',
    tier: 'community',
    description: '极致克制的印刷级墨黑，适配所有高阶岗位与投行咨询',
  },
  {
    id: 'engineering-blue',
    name: '工程蓝',
    group: 'executive',
    accent: '#1E40AF',
    softBg: '#EFF6FF',
    ink: '#172554',
    tier: 'community',
    description: '理性专业的大厂标准蓝，兼具阅读稳定感与视觉锚点',
  },
  {
    id: 'royal-navy',
    name: '皇室藏蓝',
    group: 'executive',
    accent: '#1B365D',
    softBg: '#EEF3F9',
    ink: '#10233F',
    tier: 'community',
    description: '深邃典雅的国际期刊藏蓝，适合战略管理与旗舰叙事',
  },
  {
    id: 'oxford-burgundy',
    name: '牛津酒红',
    group: 'executive',
    accent: '#7F1D1D',
    softBg: '#FEF2F2',
    ink: '#450A0A',
    tier: 'community',
    description: '沉稳厚重的学院酒红，彰显董事会与资深专家气场',
  },
  {
    id: 'deep-pine',
    name: '深邃松绿',
    group: 'executive',
    accent: '#14532D',
    softBg: '#F0FDF4',
    ink: '#052E16',
    tier: 'pro',
    description: '低调奢华的森林松绿，在金融与ESG领域辨识度极佳',
  },
  {
    id: 'charcoal-gold',
    name: '黑金炭褐',
    group: 'executive',
    accent: '#292524',
    softBg: '#F5F5F4',
    ink: '#1C1917',
    tier: 'pro',
    description: '温润暖黑炭褐色，替代纯黑带来画册级高级纸墨质感',
  },

  // ================= 科技工程（tech，6 套） =================
  {
    id: 'ocean-blue',
    name: '深海蓝',
    group: 'tech',
    accent: '#0369A1',
    softBg: '#F0F9FF',
    ink: '#0C4A6E',
    tier: 'community',
    description: '清澈通透的云原生蓝，外企与跨国研发团队高频首选',
  },
  {
    id: 'indigo-core',
    name: '靛蓝',
    group: 'tech',
    accent: '#4338CA',
    softBg: '#EEF2FF',
    ink: '#312E81',
    tier: 'community',
    description: '锐利前卫的 AI 与大模型工程靛蓝，科技感与秩序兼具',
  },
  {
    id: 'teal-jade',
    name: '青衿绿',
    group: 'tech',
    accent: '#0F766E',
    softBg: '#F0FDFA',
    ink: '#134E4A',
    tier: 'community',
    description: '清爽明快的校招与研发青绿色，降低长篇阅读视觉疲劳',
  },
  {
    id: 'geek-cyan',
    name: '极客青',
    group: 'tech',
    accent: '#0E7490',
    softBg: '#ECFEFF',
    ink: '#164E63',
    tier: 'community',
    description: '冷静精准的冷调青蓝，突出基础设施与底层系统气质',
  },
  {
    id: 'quantum-violet',
    name: '量子紫',
    group: 'tech',
    accent: '#5B21B6',
    softBg: '#F5F3FF',
    ink: '#3B0764',
    tier: 'pro',
    description: '前沿科研与生成式 AI 领域的标志性深紫，高贵不浮夸',
  },
  {
    id: 'matrix-slate',
    name: '矩阵蓝灰',
    group: 'tech',
    accent: '#334155',
    softBg: '#F1F5F9',
    ink: '#0F172A',
    tier: 'pro',
    description: '瑞士建筑感中性冷灰蓝，适配高信息密度的现代网格版式',
  },

  // ================= 莫兰迪文艺（editorial，6 套） =================
  {
    id: 'ochre-brown',
    name: '赭石棕',
    group: 'editorial',
    accent: '#7C2D12',
    softBg: '#FFF7ED',
    ink: '#431407',
    tier: 'community',
    description: '古籍学术与人文出版赭石棕，契合科研 CV 与文化创意',
  },
  {
    id: 'morandi-mist',
    name: '莫兰迪雾蓝',
    group: 'editorial',
    accent: '#475569',
    softBg: '#F1F5F9',
    ink: '#1E293B',
    tier: 'community',
    description: '低饱和度雾感灰蓝，呈现内敛克制的当代设计师审美',
  },
  {
    id: 'sage-olive',
    name: '鼠尾草绿',
    group: 'editorial',
    accent: '#3F6212',
    softBg: '#F7FEE7',
    ink: '#1A2E05',
    tier: 'pro',
    description: '柔和雅致的植物鼠尾草绿，清新脱俗且纸面打印友好',
  },
  {
    id: 'terracotta',
    name: '陶土砖红',
    group: 'editorial',
    accent: '#9A3412',
    softBg: '#FFF7ED',
    ink: '#431407',
    tier: 'pro',
    description: '温暖干练的建筑陶土砖红，赋予设计/品牌履历独特记忆点',
  },
  {
    id: 'smoky-plum',
    name: '烟熏紫灰',
    group: 'editorial',
    accent: '#581C87',
    softBg: '#FAF5FF',
    ink: '#3B0764',
    tier: 'pro',
    description: '神秘沉静的深熏梅紫，高级杂志感强且黑白打印层次清晰',
  },
  {
    id: 'warm-camel',
    name: '暖沙驼棕',
    group: 'editorial',
    accent: '#78350F',
    softBg: '#FFFBEB',
    ink: '#451A03',
    tier: 'pro',
    description: '温柔典雅的暖沙驼色，搭配衬线标题营造画册级从容质感',
  },

  // ================= 高对比先锋（avantgarde，6 套） =================
  {
    id: 'klein-blue',
    name: '克莱因蓝',
    group: 'avantgarde',
    accent: '#1D4ED8',
    softBg: '#EFF6FF',
    ink: '#1E3A8A',
    tier: 'community',
    description: '高饱和国际克莱因蓝，首屏 6 秒抓眼球且极具现代张力',
  },
  {
    id: 'emerald-jewel',
    name: '翡翠祖母绿',
    group: 'avantgarde',
    accent: '#047857',
    softBg: '#ECFDF5',
    ink: '#064E3B',
    tier: 'community',
    description: '明净锐利的祖母绿，管培增长与新能源赛道亮眼之选',
  },
  {
    id: 'vermilion-red',
    name: '朱砂红',
    group: 'avantgarde',
    accent: '#B91C1C',
    softBg: '#FEF2F2',
    ink: '#7F1D1D',
    tier: 'pro',
    description: '东方印章级正朱砂红，用于商业化、市场与创意总监简历',
  },
  {
    id: 'amber-gold',
    name: '琥珀深金',
    group: 'avantgarde',
    accent: '#B45309',
    softBg: '#FFFBEB',
    ink: '#78350F',
    tier: 'pro',
    description: '兼具活力与厚度的琥珀暗金，白纸黑字下对比度稳健清晰',
  },
  {
    id: 'peacock-teal',
    name: '孔雀靛青',
    group: 'avantgarde',
    accent: '#155E75',
    softBg: '#ECFEFF',
    ink: '#083344',
    tier: 'pro',
    description: '深邃锐利的孔雀蓝青，在暗色横幅与数据高亮中质感出众',
  },
  {
    id: 'midnight-purple',
    name: '午夜绛紫',
    group: 'avantgarde',
    accent: '#6D28D9',
    softBg: '#F5F3FF',
    ink: '#4C1D95',
    tier: 'pro',
    description: '高对比先锋电光绛紫，契合产品创意与前沿 AI 旗舰模板',
  },
];

function normalizeHexColor(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const stripped = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(stripped)) {
    const expanded = stripped
      .split('')
      .map((ch) => ch + ch)
      .join('')
      .toUpperCase();
    return `#${expanded}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(stripped)) {
    return `#${stripped.toUpperCase()}`;
  }
  return null;
}

function parseRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
}

function mixHex(baseHex: string, targetHex: string, ratioToTarget: number): string {
  const [r1, g1, b1] = parseRgb(baseHex);
  const [r2, g2, b2] = parseRgb(targetHex);
  const w = Math.max(0, Math.min(1, ratioToTarget));
  const r = r1 * (1 - w) + r2 * w;
  const g = g1 * (1 - w) + g2 * w;
  const b = b1 * (1 - w) + b2 * w;
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

const PALETTE_BY_HEX = new Map<string, ColorPaletteOption>(
  CURATED_COLOR_PALETTES.map((p) => [p.accent.toUpperCase(), p])
);

/**
 * 解析主色三联 Token（accent / softBg / ink）：
 * 命中 24 套出版色板时直接返回精调三联；自定义取色时自动推导高协调印前浅底与深墨色；
 * 异常输入安全回退至默认工程蓝。
 */
export function resolvePaletteByHex(hex: string): ResolvedPaletteTokens {
  const normalized = normalizeHexColor(hex) || '#1E40AF';
  const preset = PALETTE_BY_HEX.get(normalized);
  if (preset) {
    return {
      id: preset.id,
      name: preset.name,
      accent: preset.accent,
      softBg: preset.softBg,
      ink: preset.ink,
      isCustom: false,
    };
  }

  return {
    id: 'custom',
    name: '自定义主题色',
    accent: normalized,
    softBg: mixHex(normalized, '#FFFFFF', 0.92),
    ink: mixHex(normalized, '#0F172A', 0.55),
    isCustom: true,
  };
}

// ================= 独立正文 / 标题双字体体系（100% 离线跨端稳态系统字体栈） =================

export const RESUME_FONT_OPTIONS: ResumeFontOption[] = [
  {
    id: 'auto',
    name: '跟随模板原配',
    englishName: 'Template Auto',
    role: 'both',
    styleTag: '智能推荐',
    cssStack: '',
    description: '自动匹配当前模板设计师调校的专属字体搭配',
  },
  {
    id: 'modern-sans',
    name: '现代无衬线',
    englishName: 'Modern Sans',
    role: 'both',
    styleTag: '清晰百搭',
    cssStack:
      '"PingFang SC", "Source Han Sans SC", "Noto Sans CJK SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    description: '苹方 / 思源黑体跨端稳态黑体栈，屏幕与 PDF 锐度最佳',
  },
  {
    id: 'classic-serif',
    name: '权威出版衬线',
    englishName: 'Classic Serif',
    role: 'both',
    styleTag: '典雅厚重',
    cssStack:
      'Georgia, "Times New Roman", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", "STSong", "SimSun", serif',
    description: '思源宋 / 宋体与 Georgia 经典书刊衬线，适配管理、金融与学术',
  },
  {
    id: 'editorial-display',
    name: '杂志高对比衬线',
    englishName: 'Editorial Display',
    role: 'heading',
    styleTag: '旗舰大标',
    cssStack:
      'Didot, "Bodoni MT", Baskerville, "Palatino Linotype", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", "STSong", serif',
    description: 'Didot / Baskerville 高对比笔画张力，大字号姓名与章标极其惊艳',
  },
  {
    id: 'humanist-sans',
    name: '人文细腻黑体',
    englishName: 'Humanist Sans',
    role: 'both',
    styleTag: '温润耐读',
    cssStack:
      '"Helvetica Neue", "Hiragino Sans GB", "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI", sans-serif',
    description: '冬青黑与 Helvetica Neue 人文比例，兼顾高密排版与亲和力',
  },
  {
    id: 'kaiti-scholar',
    name: '书卷楷体',
    englishName: 'Kaiti Scholar',
    role: 'heading',
    styleTag: '文雅书卷',
    cssStack:
      'Georgia, "STKaiti", "Kaiti SC", "KaiTi", "FangSong", "Songti SC", serif',
    description: '华文楷体融合经典西文衬线，适合文化、教育、学术与人文标题',
  },
  {
    id: 'neo-grotesk',
    name: '瑞士工业无衬线',
    englishName: 'Neo-Grotesk',
    role: 'both',
    styleTag: '冷峻秩序',
    cssStack:
      '"Inter", "SF Pro Display", "SF Pro Text", "Helvetica Neue", "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, sans-serif',
    description: '瑞士国际主义几何比例，数字与英文混排极具建筑秩序感',
  },
  {
    id: 'mono-tech',
    name: '极客等宽',
    englishName: 'Mono Tech',
    role: 'heading',
    styleTag: '工程数据',
    cssStack:
      '"SFMono-Regular", "JetBrains Mono", "Cascadia Code", Consolas, Menlo, "PingFang SC", "Microsoft YaHei", monospace',
    description: '工程级等宽字符节奏，突出研发副标、技术栈与量化指标',
  },
];

export const CURATED_FONT_PAIRINGS: FontPairingPreset[] = [
  {
    id: 'wallstreet-modern',
    name: '华尔街衬线配现代黑',
    englishName: 'Wall St. Editorial',
    headingFont: 'classic-serif',
    bodyFont: 'modern-sans',
    description: '权威衬线标题叠加现代黑体正文，投行咨询与资深社招黄金组合',
  },
  {
    id: 'silicon-swiss',
    name: '硅谷极客瑞士黑',
    englishName: 'Silicon Swiss',
    headingFont: 'neo-grotesk',
    bodyFont: 'modern-sans',
    description: '冷峻几何秩序标题配清晰无衬线正文，大厂研发与 AI 架构首选',
  },
  {
    id: 'academic-serif',
    name: '学术典雅全衬线',
    englishName: 'Academic Monograph',
    headingFont: 'classic-serif',
    bodyFont: 'classic-serif',
    description: '全篇书刊衬线一以贯之，适配硕博科研、教职与高管履历',
  },
  {
    id: 'editorial-contrast',
    name: '国际编辑部高对比',
    englishName: 'Editorial Contrast',
    headingFont: 'editorial-display',
    bodyFont: 'humanist-sans',
    description: '杂志高对比大标碰撞温润人文黑体，一眼出挑的旗舰视觉张力',
  },
  {
    id: 'scholar-humanist',
    name: '书卷人文温润配',
    englishName: 'Scholar Humanist',
    headingFont: 'kaiti-scholar',
    bodyFont: 'humanist-sans',
    description: '楷体书卷气息融入细腻现代正文，文化教育与品牌创意相得益彰',
  },
];

const FONT_OPTION_MAP = new Map<string, ResumeFontOption>(
  RESUME_FONT_OPTIONS.map((opt) => [opt.id, opt])
);

const FALLBACK_FONT_STACKS: Record<'sans' | 'serif' | 'mono', string> = {
  sans: FONT_OPTION_MAP.get('modern-sans')!.cssStack,
  serif: FONT_OPTION_MAP.get('classic-serif')!.cssStack,
  mono: FONT_OPTION_MAP.get('mono-tech')!.cssStack,
};

/**
 * 将字体 ID 解析为跨端零外网 CSS font-family 栈；
 * `'auto'` 或未识别 ID 自动回退至模板指定的 `sans` / `serif` / `mono` 稳态栈。
 */
export function resolveFontStack(
  fontId: string | undefined,
  fallbackKind: 'sans' | 'serif' | 'mono'
): string {
  if (!fontId || fontId === 'auto') {
    return FALLBACK_FONT_STACKS[fallbackKind];
  }
  const hit = FONT_OPTION_MAP.get(fontId);
  if (hit && hit.cssStack) {
    return hit.cssStack;
  }
  return FALLBACK_FONT_STACKS[fallbackKind];
}
