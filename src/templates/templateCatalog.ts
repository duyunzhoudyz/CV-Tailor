import { EditionTier } from '../core/editionManager';
import { ResumeSectionKey } from '../core/resumeSchema';

export type TemplateLayoutVariant =
  | 'classic-single'
  | 'scholar-ruled'
  | 'tech-modular'
  | 'swiss-grid'
  | 'geek-ribbon'
  | 'sidebar-ink'
  | 'timeline-dot'
  | 'bilingual-dual'
  | 'executive-serif'
  | 'metric-split'
  | 'academic-cv'
  | 'global-hybrid'
  | 'ai-matrix'
  | 'biz-card'
  | 'mbb-classic'
  | 'campus-accent'
  | 'editorial-monograph'
  | 'deedy-modern'
  | 'atelier-swiss'
  | 'executive-ivory'
  | 'kinetic-tech';

export type TemplateCategory =
  | 'all'
  | 'signature'
  | 'tech'
  | 'campus'
  | 'product-biz'
  | 'design'
  | 'executive-academic'
  | 'bilingual';

export interface ResumeTemplateMeta {
  id: string;
  name: string;
  englishCode: string;
  category: Exclude<TemplateCategory, 'all'>;
  sourceInspiration: string;
  tier: EditionTier;
  layoutVariant: TemplateLayoutVariant;
  defaultAccent: string;
  targetPersonas: string;
  atsCompatibility: '极高' | '高';
  recommendedSectionOrder: ResumeSectionKey[];
  designHighlight: string;
}

/**
 * 21 套精选 A4 精排模板（4 套免费基础版 + 17 套商业增强版 Pro，含 5 套旗舰惊艳系列）
 * 甄选融合 geekcompany/ResumeSample、zheyuye/resume-chinese、mmmlllnnn/ResumeCollection、
 * billryan/resume、Deedy-Resume 与 Jake's Resume 经典版式，适配国内网申/校招/大厂/外企/双语与高管学术全场景。
 */
export const RESUME_TEMPLATES: ResumeTemplateMeta[] = [
  // ================= 免费基础版模板（4 套经典实用单栏，零花哨） =================
  {
    id: 'ats-standard',
    name: '标准网申 · ATS 经典',
    englishCode: 'ATS Classic',
    category: 'tech',
    sourceInspiration: "Jake's Resume / OpenResume",
    tier: 'community',
    layoutVariant: 'classic-single',
    defaultAccent: '#1E40AF',
    targetPersonas: '大厂网申 / 社招通用',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    designHighlight: '100% 线性单栏，右侧等宽时间轴对齐',
  },
  {
    id: 'campus-scholar',
    name: '青衿校招 · 教育置顶',
    englishCode: 'Campus First',
    category: 'campus',
    sourceInspiration: 'mmmlllnnn/ResumeCollection',
    tier: 'community',
    layoutVariant: 'scholar-ruled',
    defaultAccent: '#0F766E',
    targetPersonas: '应届生 / 暑期实习 / 保研',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['education', 'experience', 'projects', 'skills', 'certifications', 'summary'],
    designHighlight: '教育背景置顶，清晰突出 GPA 与奖项',
  },
  {
    id: 'silicon-architect',
    name: '极客矩阵 · 基础工程',
    englishCode: 'Engineering Matrix',
    category: 'tech',
    sourceInspiration: 'billryan/resume',
    tier: 'community',
    layoutVariant: 'tech-modular',
    defaultAccent: '#0F172A',
    targetPersonas: '研发工程师 / 全栈 / 算法',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications'],
    designHighlight: '模块化方块眉标 + 技术栈标签',
  },
  {
    id: 'bilingual-modern',
    name: '双语标准 · 国际单栏',
    englishCode: 'Bilingual Standard',
    category: 'bilingual',
    sourceInspiration: 'zheyuye/resume-chinese',
    tier: 'community',
    layoutVariant: 'bilingual-dual',
    defaultAccent: '#0369A1',
    targetPersonas: '外企 / 出海 / 跨国远程',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    designHighlight: '简洁双语版式，兼容国际网申机筛',
  },

  // ================= 商业增强版 Pro 高阶设计师模板（12 套，显著拉高视觉与排版质感） =================
  {
    id: 'sidebar-ink-pro',
    name: '墨韵侧栏 · 深蓝名片版',
    englishCode: 'Ink Sidebar Pro',
    category: 'design',
    sourceInspiration: 'zheyuye/resume-chinese',
    tier: 'pro',
    layoutVariant: 'sidebar-ink',
    defaultAccent: '#1E3A8A',
    targetPersonas: '设计工程 / 资深社招 / 品牌',
    atsCompatibility: '高',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    designHighlight: '48mm 浅蓝灰侧栏 + 3.5mm 深海蓝装订竖条，默认电子投递原彩 PDF，导出时可按需开启办公黑白激光省墨模式',
  },
  {
    id: 'geek-sample-programmer',
    name: '极客色带 · 大厂研发专版',
    englishCode: 'Geek Ribbon Pro',
    category: 'tech',
    sourceInspiration: 'geekcompany/ResumeSample',
    tier: 'pro',
    layoutVariant: 'geek-ribbon',
    defaultAccent: '#0F766E',
    targetPersonas: '后端 / 前端 / 移动架构',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    designHighlight: 'Staff 终端工程风：3px 深青冠线 + 等宽 // 章节眉标',
  },
  {
    id: 'product-growth-pro',
    name: '增长领航 · 商业双栏版',
    englishCode: 'Growth Impact Pro',
    category: 'product-biz',
    sourceInspiration: 'geekcompany/ResumeSample',
    tier: 'pro',
    layoutVariant: 'metric-split',
    defaultAccent: '#1D4ED8',
    targetPersonas: '商业化 PM / 增长 / 运营',
    atsCompatibility: '高',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    designHighlight: '主叙事栏 + 46mm 紧凑能力侧栏，业务量化指标醒目突出',
  },
  {
    id: 'swiss-minimal',
    name: '瑞士网格 · 国际主义版',
    englishCode: 'Swiss Grid Pro',
    category: 'design',
    sourceInspiration: 'mmmlllnnn/ResumeCollection',
    tier: 'pro',
    layoutVariant: 'swiss-grid',
    defaultAccent: '#1E293B',
    targetPersonas: 'UI/UX 设计 / 创意 / 咨询',
    atsCompatibility: '高',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'education', 'skills', 'certifications'],
    designHighlight: '28mm 纯黑白包豪斯左索引网格，极致清晰秩序感',
  },
  {
    id: 'executive-slate-pro',
    name: '高管战略 · 典雅衬线版',
    englishCode: 'Executive Pro',
    category: 'executive-academic',
    sourceInspiration: 'mmmlllnnn/ResumeCollection',
    tier: 'pro',
    layoutVariant: 'executive-serif',
    defaultAccent: '#1E293B',
    targetPersonas: '总监 / VP / 战略咨询',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'education', 'certifications', 'skills'],
    designHighlight: '居中衬线大标 + 对称双细线章节眉标，隐藏冗余代码胶囊',
  },
  {
    id: 'chinese-latex-clean',
    name: '清雅时间轨 · XeLaTeX 版',
    englishCode: 'Timeline LaTeX Pro',
    category: 'campus',
    sourceInspiration: 'zheyuye/resume-chinese',
    tier: 'pro',
    layoutVariant: 'timeline-dot',
    defaultAccent: '#1E293B',
    targetPersonas: '硕博校招 / 研发 / 算法',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['education', 'experience', 'projects', 'skills', 'summary', 'certifications'],
    designHighlight: '左侧 24mm 等宽年份列 + 0.5pt 竖轨圆点，深墨黛蓝克制混排',
  },
  {
    id: 'academic-research-pro',
    name: '学术科研 · 期刊悬挂编号',
    englishCode: 'Academic CV Pro',
    category: 'executive-academic',
    sourceInspiration: 'billryan/resume',
    tier: 'pro',
    layoutVariant: 'academic-cv',
    defaultAccent: '#7C2D12',
    targetPersonas: 'AI 研究员 / 博士 / 教职',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['education', 'summary', 'projects', 'experience', 'certifications', 'skills'],
    designHighlight: '全衬线牛津深棕学术风 + 论文/专利专属 [1][2] 悬挂编号',
  },
  {
    id: 'global-bilingual-pro',
    name: '跨国精英 · 顶栏双语版',
    englishCode: 'Global Hybrid Pro',
    category: 'bilingual',
    sourceInspiration: "Jake's Resume / MNC",
    tier: 'pro',
    layoutVariant: 'global-hybrid',
    defaultAccent: '#0369A1',
    targetPersonas: 'MNC / 海外研发 / 远程',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    designHighlight: '3px 国际蓝顶冠线 + 原生中英双栏章节眉标（中文 + 英文副标）',
  },
  {
    id: 'ai-architect-pro',
    name: '大模型架构 · 极客矩阵版',
    englishCode: 'AI Matrix Pro',
    category: 'tech',
    sourceInspiration: 'AI Engineering Spec',
    tier: 'pro',
    layoutVariant: 'ai-matrix',
    defaultAccent: '#4338CA',
    targetPersonas: 'AI 架构 / Agent / 算法工程',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications'],
    designHighlight: '2.5px 靛蓝竖标强调头 + 零重复无框双列架构技能矩阵',
  },
  {
    id: 'geek-pm-classic',
    name: '商业策略 · 浅灰双栏卡',
    englishCode: 'Biz Card Pro',
    category: 'product-biz',
    sourceInspiration: 'Executive Portfolio',
    tier: 'pro',
    layoutVariant: 'biz-card',
    defaultAccent: '#0F172A',
    targetPersonas: '高级产品 / 商业分析 / 运营',
    atsCompatibility: '高',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    designHighlight: '48mm 温润浅灰侧栏 + 左侧 2.5px 强调竖线商科导语条',
  },
  {
    id: 'finance-consulting-pro',
    name: '投行咨询 · MBB 权威版',
    englishCode: 'MBB Finance Pro',
    category: 'product-biz',
    sourceInspiration: 'MBB Standard',
    tier: 'pro',
    layoutVariant: 'mbb-classic',
    defaultAccent: '#000000',
    targetPersonas: '金融投研 / 咨询 / 财务',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['education', 'experience', 'projects', 'skills', 'certifications', 'summary'],
    designHighlight: '100% 纯黑零彩色 + 正宗 WSO 四象限双行表头，高密精排',
  },
  {
    id: 'campus-honors-pro',
    name: '名校管培 · 翠绿顶栏版',
    englishCode: 'Elite Campus Pro',
    category: 'campus',
    sourceInspiration: 'Elite Graduate Spec',
    tier: 'pro',
    layoutVariant: 'campus-accent',
    defaultAccent: '#047857',
    targetPersonas: '管培生 / 选调 / 央国企',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['education', 'experience', 'projects', 'certifications', 'skills', 'summary'],
    designHighlight: '2.5px 翠绿顶冠线 + 增强型教育模块（右侧高亮等宽 GPA 与荣誉）',
  },

  // ================= 旗舰惊艳系列 Pro（5 套出版级 / 硅谷级代表作） =================
  {
    id: 'editorial-monograph-pro',
    name: '编辑部典藏 · 衬线叙事旗舰',
    englishCode: 'Editorial Monograph',
    category: 'signature',
    sourceInspiration: 'Swiss & NYT Editorial Monograph',
    tier: 'pro',
    layoutVariant: 'editorial-monograph',
    defaultAccent: '#1B365D',
    targetPersonas: '资深专家 / 品牌内容 / 学术出版',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    designHighlight: '25px 高对比衬线大标 + 出版双横线 + 左 24mm 轻墨章节导览',
  },
  {
    id: 'deedy-modern-pro',
    name: '现代 Deedy · 硅谷高密旗舰',
    englishCode: 'Modern Deedy Pro',
    category: 'signature',
    sourceInspiration: 'Deedy-Resume Modern Spec',
    tier: 'pro',
    layoutVariant: 'deedy-modern',
    defaultAccent: '#0F172A',
    targetPersonas: '硅谷研发 / 全栈架构 / 顶尖校招',
    atsCompatibility: '高',
    recommendedSectionOrder: ['experience', 'projects', 'education', 'skills', 'summary', 'certifications'],
    designHighlight: '30%/70% 智能配重非对称双栏 + 纯墨中文大标 + 等宽斜杠技术栈',
  },
  {
    id: 'atelier-swiss-pro',
    name: '瑞士画廊 · 建筑网格旗舰',
    englishCode: 'Atelier Swiss Pro',
    category: 'signature',
    sourceInspiration: 'International Typographic Style',
    tier: 'pro',
    layoutVariant: 'atelier-swiss',
    defaultAccent: '#334155',
    targetPersonas: '设计总监 / 产品建筑师 / 战略咨询',
    atsCompatibility: '高',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    designHighlight: '瑞士三栏紧凑信息头 + 28mm 实色等宽序号 01–06 建筑网格',
  },
  {
    id: 'executive-ivory-pro',
    name: '典藏象牙 · 董事会战略旗舰',
    englishCode: 'Executive Ivory Pro',
    category: 'signature',
    sourceInspiration: 'Boardroom Executive Folio',
    tier: 'pro',
    layoutVariant: 'executive-ivory',
    defaultAccent: '#7F1D1D',
    targetPersonas: 'VP / 总监 / 投行合伙人 / 业务一号位',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'education', 'certifications', 'skills'],
    designHighlight: '克制象牙双线权威眉栏 + 纯黑量化排版，默认电子投递原彩 PDF，导出时可按需开启办公黑白激光省墨模式',
  },
  {
    id: 'kinetic-tech-pro',
    name: '深空微光 · 前沿 AI 旗舰',
    englishCode: 'Kinetic Tech Pro',
    category: 'signature',
    sourceInspiration: 'Frontier AI Engineering Spec',
    tier: 'pro',
    layoutVariant: 'kinetic-tech',
    defaultAccent: '#1D4ED8',
    targetPersonas: 'AI 架构 / Agent 工程师 / 技术负责人',
    atsCompatibility: '极高',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    designHighlight: '紧凑深空工程师横幅 + 经历专属科技轴线 + 自适应无残格技能矩阵',
  },
];

export const TEMPLATE_CATEGORIES: Array<{
  id: TemplateCategory;
  label: string;
  englishLabel: string;
}> = [
  { id: 'all', label: '全部', englishLabel: 'All' },
  { id: 'signature', label: '旗舰惊艳', englishLabel: 'Flagship' },
  { id: 'tech', label: '研发/AI', englishLabel: 'Eng / AI' },
  { id: 'campus', label: '校招/实习', englishLabel: 'Campus' },
  { id: 'product-biz', label: '产品/商科', englishLabel: 'Product / Biz' },
  { id: 'design', label: '设计', englishLabel: 'Design' },
  { id: 'bilingual', label: '双语/外企', englishLabel: 'Bilingual' },
  { id: 'executive-academic', label: '管理/学术', englishLabel: 'Exec / Academic' },
];

export function getTemplateById(id: string): ResumeTemplateMeta {
  return RESUME_TEMPLATES.find((t) => t.id === id) || RESUME_TEMPLATES[0];
}
