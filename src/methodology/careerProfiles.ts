import { ResumeSectionKey, parseDateToMonthIndex } from '../core/resumeSchema';
import type {
  CareerStage,
  RoleCategory,
  RoleLevel,
  StrategyFocus,
} from '../core/resumeSchema';
import { matchesGoLanguageInText } from './techLexicon';

export interface CascaderOption {
  value: string;
  label: string;
  children?: CascaderOption[];
}

export interface TreeOption {
  id: string;
  label: string;
  children?: TreeOption[];
}

export interface CareerStageProfile {
  id: CareerStage;
  label: string;
  labelEn?: string;
  shortLabel: string;
  shortLabelEn?: string;
  description: string;
  recommendedSectionOrder: ResumeSectionKey[];
  defaultMethodology: 'XYZ' | 'STAR' | 'CAR';
  quantificationTargetRatio: number; // 0.45 - 0.70
  maxRecommendedPageFill: number; // e.g., 105 (1 page) or 195 (2 pages)
  dimensionWeights: {
    ats: number;
    methodology: number;
    quantification: number;
    verbs: number;
    layout: number;
    jdAlignment: number;
  };
  defaultFocuses: StrategyFocus[];
  promptGuidance: string;
  recommendedTemplateFallback: string;
}

export interface RoleCategoryProfile {
  id: RoleCategory;
  label: string;
  labelEn?: string;
  description: string;
  subcategories: Array<{ value: string; label: string }>;
  defaultMethodology: 'XYZ' | 'STAR' | 'CAR';
  recommendedTemplateId: string;
  quantificationTargetAdjust: number; // additive adjustment, e.g. -0.15 for design
  requiresPortfolioLink?: boolean;
  domainKeywordsZh: string[];
  domainKeywordsEn: string[];
  synonyms: Record<string, string[]>;
  extraStrongVerbs: string[];
  extraStrongVerbsEn?: string[];
  kpiPlaceholderHint: string;
  kpiPlaceholderHintEn?: string;
  promptGuidance: string;
}

export const STRATEGY_FOCUS_OPTIONS: Array<{
  id: StrategyFocus;
  label: string;
  description: string;
}> = [
  { id: 'quantify-impact', label: '强量化成果', description: '突出核心前后对比数字、营收/性能/效率提升' },
  { id: 'architecture-depth', label: '技术与架构深度', description: '聚焦高并发约束、系统瓶颈、根因治理与长期演进' },
  { id: 'transferable-skills', label: '可迁移能力映射', description: '弱化旧行业黑话，放大目标岗通用的交付与方法论能力' },
  { id: 'leadership-scope', label: '管理半径与损益', description: '放大团队规模、跨线统筹、预算与 P&L 商业产出' },
  { id: 'campus-potential', label: '校招潜质与学术荣誉', description: '突出 GPA/排名、顶会/竞赛、独立项目与快速学习能力' },
  { id: 'gap-mitigation', label: '空窗期持续产出', description: '用独立项目/开源/认证证明连续成长，克制专业不致歉' },
  { id: 'confidential-mask', label: '在职信息脱敏', description: '用相对比例/量级区间替代未公开营收绝对值与客户全称' },
];

export const ROLE_LEVEL_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'intern', label: '实习生 / 暑期实习' },
  { value: 'junior', label: '应届 / 初级（0–2 年）' },
  { value: 'mid', label: '中级骨干（2–5 年）' },
  { value: 'senior', label: '高级 / 资深专家（5–8 年）' },
  { value: 'staff-lead', label: '架构师 / Tech Lead / 主管' },
  { value: 'director-exec', label: '总监 / VP / 业务负责人' },
];

export const CAREER_STAGE_PROFILES: Record<CareerStage, CareerStageProfile> = {
  'campus-intern': {
    id: 'campus-intern',
    label: '在校找实习',
    shortLabel: '找实习',
    description: '教育置顶、严格一页、突出系统级课程项目/开源/竞赛与个人独立分工',
    recommendedSectionOrder: ['education', 'projects', 'experience', 'skills', 'certifications', 'summary'],
    defaultMethodology: 'STAR',
    quantificationTargetRatio: 0.45,
    maxRecommendedPageFill: 104,
    dimensionWeights: {
      ats: 0.16,
      methodology: 0.22,
      quantification: 0.14,
      verbs: 0.12,
      layout: 0.16,
      jdAlignment: 0.2,
    },
    defaultFocuses: ['campus-potential'],
    promptGuidance:
      '候选人处于在校找实习阶段：1) 突出个人独立实现边界，避免写“我们小组参与”；2) 合理采用压测数据、实验基准、算法精度、代码覆盖率或竞赛排名作为量化证据，不强求商业营收；3) 强调整体工程素养与快速落地能力。',
    recommendedTemplateFallback: 'campus-scholar',
  },
  'campus-grad': {
    id: 'campus-grad',
    label: '应届校招（秋招/春招）',
    shortLabel: '应届校招',
    description: '教育与核心实习置顶、严格一页，凸显 GPA/奖学金/实习产出与目标 JD 贴合度',
    recommendedSectionOrder: ['education', 'experience', 'projects', 'skills', 'certifications', 'summary'],
    defaultMethodology: 'STAR',
    quantificationTargetRatio: 0.5,
    maxRecommendedPageFill: 105,
    dimensionWeights: {
      ats: 0.15,
      methodology: 0.22,
      quantification: 0.16,
      verbs: 0.12,
      layout: 0.15,
      jdAlignment: 0.2,
    },
    defaultFocuses: ['campus-potential', 'quantify-impact'],
    promptGuidance:
      '候选人为应届毕业生：1) 突出在实习或高含金量项目中的独立核心贡献与从0到1学习落地能力；2) 善用压测吞吐、延迟改善、实验指标、竞赛名次等可信量化；3) 避免夸大为团队管理者口吻。',
    recommendedTemplateFallback: 'campus-scholar',
  },
  'employed-passive': {
    id: 'employed-passive',
    label: '在职看机会（保守跳槽）',
    shortLabel: '在职看机会',
    description: '强化核心壁垒与架构/商业价值，自动提示在职敏感数据脱敏（用比例/量级区间替代）',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    defaultMethodology: 'CAR',
    quantificationTargetRatio: 0.62,
    maxRecommendedPageFill: 115,
    dimensionWeights: {
      ats: 0.12,
      methodology: 0.26,
      quantification: 0.25,
      verbs: 0.15,
      layout: 0.1,
      jdAlignment: 0.12,
    },
    defaultFocuses: ['quantify-impact', 'confidential-mask'],
    promptGuidance:
      '候选人在职看机会：1) 强调相对基线提升（如延迟降低 X%、转化提升 Y%、千万级流量）而非泄露未公开绝对财务数字或具体客户全称；2) 突出职级匹配度、跨团队影响力与架构/业务壁垒；3) 语气沉稳克制。',
    recommendedTemplateFallback: 'ats-standard',
  },
  'employed-active': {
    id: 'employed-active',
    label: '在职积极跳槽 / 涨薪',
    shortLabel: '在职跳槽',
    description: '高密度量化成果与目标 JD 精准卡位并重，对标高一档职级要求，快速拉升面试邀约率',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    defaultMethodology: 'XYZ',
    quantificationTargetRatio: 0.68,
    maxRecommendedPageFill: 108,
    dimensionWeights: {
      ats: 0.14,
      methodology: 0.23,
      quantification: 0.26,
      verbs: 0.13,
      layout: 0.06,
      jdAlignment: 0.18,
    },
    defaultFocuses: ['quantify-impact', 'architecture-depth'],
    promptGuidance:
      '候选人在职积极求职：1) 突出近 2–3 年最硬核的量化业务/技术成果与复杂攻坚能力；2) 主动对齐目标岗位核心 JD 硬技能，展现即战力与向更高职级跃迁的证据。',
    recommendedTemplateFallback: 'ats-standard',
  },
  'unemployed-immediate': {
    id: 'unemployed-immediate',
    label: '已离职 · 随时到岗',
    shortLabel: '离职急聘',
    description: '拉高 ATS 与 JD 命中权重冲破初筛，突出即战力与「可随时到岗」响应优势',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    defaultMethodology: 'XYZ',
    quantificationTargetRatio: 0.62,
    maxRecommendedPageFill: 108,
    dimensionWeights: {
      ats: 0.18,
      methodology: 0.2,
      quantification: 0.2,
      verbs: 0.12,
      layout: 0.08,
      jdAlignment: 0.22,
    },
    defaultFocuses: ['quantify-impact'],
    promptGuidance:
      '候选人已离职可随时到岗：1) 强聚焦目标 JD 必备能力与过往直接可复用的成功案例，提高初筛通过率；2) 语气专业自信，不主动为离职原因做冗长解释或致歉。',
    recommendedTemplateFallback: 'ats-standard',
  },
  'career-gap': {
    id: 'career-gap',
    label: '离职空窗期复出（>3个月）',
    shortLabel: '空窗期复出',
    description: '重点核查时间轴断层与空窗期独立项目/开源/认证，用持续产出对冲空窗焦虑',
    recommendedSectionOrder: ['summary', 'projects', 'experience', 'skills', 'certifications', 'education'],
    defaultMethodology: 'CAR',
    quantificationTargetRatio: 0.58,
    maxRecommendedPageFill: 114,
    dimensionWeights: {
      ats: 0.17,
      methodology: 0.24,
      quantification: 0.19,
      verbs: 0.12,
      layout: 0.08,
      jdAlignment: 0.2,
    },
    defaultFocuses: ['gap-mitigation', 'quantify-impact'],
    promptGuidance:
      '候选人存在职业空窗期：1) 严禁使用卑微、致歉或防御性解释空窗期的语句；2) 强力突出空窗期间的独立项目、开源贡献、新技术实践或考证成果，证明专业手感在线；3) 优先用目标 JD 关键词强化机筛命中。',
    recommendedTemplateFallback: 'ats-standard',
  },
  'career-switch': {
    id: 'career-switch',
    label: '跨行 / 转岗求职',
    shortLabel: '跨行转岗',
    description: '技能与目标岗相关项目置前，拉满 JD 权重（25%），重构过往经历为可迁移能力',
    recommendedSectionOrder: ['summary', 'skills', 'projects', 'experience', 'education', 'certifications'],
    defaultMethodology: 'STAR',
    quantificationTargetRatio: 0.55,
    maxRecommendedPageFill: 110,
    dimensionWeights: {
      ats: 0.15,
      methodology: 0.2,
      quantification: 0.18,
      verbs: 0.12,
      layout: 0.1,
      jdAlignment: 0.25,
    },
    defaultFocuses: ['transferable-skills'],
    promptGuidance:
      '候选人正在跨行或转岗：1) 弱化旧行业专有黑话，使用目标岗位通用术语重构过往工作（凸显数据分析、项目交付、跨部门协同、工程落地等可迁移能力）；2) 放大与目标岗位直接相关的实战项目或作品集证明。',
    recommendedTemplateFallback: 'ats-standard',
  },
  'management-upgrade': {
    id: 'management-upgrade',
    label: '管理晋升 / 资深专家',
    shortLabel: '管理/高管',
    description: '放大管理半径、组织梯队与商业损益（P&L），放宽篇幅支持 1–2 页',
    recommendedSectionOrder: ['summary', 'experience', 'projects', 'education', 'certifications', 'skills'],
    defaultMethodology: 'CAR',
    quantificationTargetRatio: 0.68,
    maxRecommendedPageFill: 195,
    dimensionWeights: {
      ats: 0.12,
      methodology: 0.26,
      quantification: 0.28,
      verbs: 0.14,
      layout: 0.06,
      jdAlignment: 0.14,
    },
    defaultFocuses: ['leadership-scope', 'quantify-impact'],
    promptGuidance:
      '候选人冲击管理岗或资深专家：1) 弱化底层单点执行细节，强调团队管理规模（带队人数/产线数）、技术/业务路线决策、跨部门资源统筹与最终 P&L/降本增效商业结果；2) 使用统筹、构建梯队、主导转型等战略动词。',
    recommendedTemplateFallback: 'executive-slate-pro',
  },
};

export const ROLE_CATEGORY_PROFILES: Record<RoleCategory, RoleCategoryProfile> = {
  backend: {
    id: 'backend',
    label: '后端 / 基础架构',
    description: '分布式系统、高并发服务、微服务、云原生与数据库内核',
    subcategories: [
      { value: 'go-distributed', label: 'Go / 分布式系统' },
      { value: 'java-microservice', label: 'Java / 微服务架构' },
      { value: 'cloud-native-devops', label: '云原生 / DevOps / SRE' },
      { value: 'storage-database', label: '数据库 / 存储引擎 / 中间件' },
      { value: 'python-backend', label: 'Python / 数据后端服务' },
    ],
    defaultMethodology: 'CAR',
    recommendedTemplateId: 'silicon-architect',
    quantificationTargetAdjust: 0.03,
    domainKeywordsZh: [
      '高并发', '微服务', '分布式事务', '分布式存储', '分布式一致性', '分库分表', '读写分离',
      '消息队列', '服务治理', '容灾多活', '可观测性', '容器化', '性能调优', '缓存击穿',
      '限流熔断', '稳定性治理', '监控告警', '链路追踪', '内核优化', '网络编程',
    ],
    domainKeywordsEn: [
      'Go', 'Golang', 'Java', 'Rust', 'C++', 'Python', 'Kubernetes', 'K8s', 'Docker',
      'Redis', 'Kafka', 'MySQL', 'PostgreSQL', 'gRPC', 'RPC', 'Protobuf', 'etcd',
      'Raft', 'Prometheus', 'JVM', 'Spring Boot', 'Microservices', 'SLA', 'QPS', 'TPS', 'P99', 'API', 'SDK',
    ],
    synonyms: {
      k8s: ['kubernetes', 'k8s'],
      kubernetes: ['kubernetes', 'k8s'],
      golang: ['go', 'golang'],
      go: ['go', 'golang'],
      mq: ['kafka', 'rocketmq', 'rabbitmq', '消息队列'],
      '消息队列': ['kafka', 'rocketmq', 'rabbitmq', '消息队列'],
      rpc: ['grpc', 'rpc', 'thrift'],
      '高并发': ['高并发', 'qps', 'tps', '并发'],
    },
    extraStrongVerbs: ['压测', '扩容', '解耦', '隔离', '熔断', '治理', '重构', '调度'],
    kpiPlaceholderHint: '如 QPS 提升 X%、P99 延迟由 A ms 降至 B ms、SLA 达 99.99% 或节省服务器成本 X%',
    promptGuidance: '后端/架构岗位重点呈现系统规模约束（并发 QPS、数据量级、实例数）、根因定位与工程改造手段（缓存/索引/锁/异步化）及 P99/SLA/成本量化收益。',
  },
  frontend: {
    id: 'frontend',
    label: '前端 / 客户端 / 全栈',
    description: '现代 Web 工作台、设计工程、性能体验（CWV）与全栈应用',
    subcategories: [
      { value: 'react-workbench', label: 'React / 复杂工作台架构' },
      { value: 'ai-frontend', label: 'AI 应用前端 / 全栈工程' },
      { value: 'vue-engineering', label: 'Vue / 工程化与组件库' },
      { value: 'mobile-cross', label: '移动端 / 跨端 / 小程序' },
      { value: 'design-engineer', label: 'Design Engineer / 交互动效' },
    ],
    defaultMethodology: 'XYZ',
    recommendedTemplateId: 'ats-standard',
    quantificationTargetAdjust: 0,
    domainKeywordsZh: [
      '性能优化', '工程化', '前端架构', '可访问性', '无障碍', '首屏加载', '流式交互',
      '结构化输出', '状态管理', '自动化测试', '单元测试', '组件库', '微前端', '跨端',
      '代码分割', '虚拟化', '包体积', '构建提效', '监控告警', '响应式布局', '全栈开发',
    ],
    domainKeywordsEn: [
      'TypeScript', 'JavaScript', 'React', 'React 19', 'Next.js', 'Vue', 'Vite', 'Webpack',
      'Tailwind CSS', 'CSS', 'HTML5', 'Web Worker', 'WebGL', 'Canvas', 'SSR', 'Monorepo',
      'pnpm', 'Zod', 'Vitest', 'Playwright', 'CI/CD', 'LCP', 'INP', 'CLS', 'FCP', 'WCAG', 'SSE', 'Web', 'UI', 'API', 'SDK',
    ],
    synonyms: {
      ts: ['typescript', 'ts'],
      typescript: ['typescript', 'ts'],
      js: ['javascript', 'js'],
      cwv: ['lcp', 'inp', 'cls', 'core web vitals', '首屏加载'],
      '无障碍': ['无障碍', '可访问性', 'wcag', 'a11y'],
      '可访问性': ['无障碍', '可访问性', 'wcag', 'a11y'],
      '流式交互': ['流式交互', 'sse', 'stream', '流式渲染'],
    },
    extraStrongVerbs: ['构建', '封装', '提速', '虚拟化', '重构', '统一', '落地', '保障'],
    kpiPlaceholderHint: '如 LCP 由 A s 降至 B s、INP 降至 X ms、包体积减少 X% 或研发交付提速 Y%',
    promptGuidance: '前端/全栈岗位重点突出用户体验指标（LCP/INP/CLS/FPS/崩溃率）、组件复用与工程化提效，以及复杂状态/流式交互的可维护性。',
  },
  'ai-algorithm': {
    id: 'ai-algorithm',
    label: '算法 / AI 工程 / 数据科学',
    description: '大模型微调、RAG/Agent 系统、推理加速、推荐搜索与多模态算法',
    subcategories: [
      { value: 'llm-agent-rag', label: '大模型应用 / RAG / Agent' },
      { value: 'llm-posttrain', label: '模型微调 / SFT / RLHF' },
      { value: 'inference-infra', label: 'AI Infra / 推理加速 / 量化' },
      { value: 'recsys-search', label: '推荐 / 搜索 / 广告算法' },
      { value: 'cv-multimodal', label: '计算机视觉 / 多模态 / NLP' },
    ],
    defaultMethodology: 'CAR',
    recommendedTemplateId: 'academic-research-pro',
    quantificationTargetAdjust: 0,
    domainKeywordsZh: [
      '大模型', '微调', '推理加速', '量化剪枝', '向量检索', '评测集', '幻觉抑制',
      '召回', '精排', '多模态', '提示工程', '知识图谱', '强化学习', '特征工程',
      '数据飞轮', '工作流编排', '函数调用', '上下文压缩', '顶会论文', '模型压缩',
    ],
    domainKeywordsEn: [
      'AI', 'LLM', 'RAG', 'Agent', 'Prompt', 'Prompt Engineering', 'SFT', 'RLHF', 'LoRA', 'DPO',
      'PyTorch', 'Transformers', 'vLLM', 'TensorRT', 'CUDA', 'LangGraph', 'MCP',
      'AUC', 'NDCG', 'F1', 'Recall@K', 'BLEU', 'TTFT', 'TPOT', 'Python', 'ONNX', 'Triton',
    ],
    synonyms: {
      llm: ['大模型', 'llm', '大语言模型'],
      '大模型': ['大模型', 'llm', '大语言模型'],
      rag: ['rag', '检索增强', '向量检索'],
      agent: ['agent', '智能体'],
      prompt: ['prompt', '提示词', '提示工程'],
    },
    extraStrongVerbs: ['训练', '微调', '蒸馏', '对齐', '评测', '复现', '抑制', '提点'],
    kpiPlaceholderHint: '如 Recall@K / AUC 提升 X pt、幻觉率降至 Y%、TTFT 降低 Z% 或显存占用下降 W%',
    promptGuidance: '算法/AI 工程岗位重点呈现模型基线与数据集规模、核心方法改进（SFT/RAG/评测/推理加速）以及离线/在线指标增益或顶会论文产出。',
  },
  product: {
    id: 'product',
    label: '产品经理 / 商业化',
    description: 'B2B SaaS、C 端增长、AI 产品、策略商业化与数据产品',
    subcategories: [
      { value: 'ai-pm', label: 'AI 产品经理（Copilot / Agent）' },
      { value: 'saas-b2b-pm', label: 'B2B SaaS / 企业级产品' },
      { value: 'growth-monetization', label: '商业化 / PLG 增长产品' },
      { value: 'consumer-pm', label: 'C 端核心产品 / 社区电商' },
      { value: 'data-strategy-pm', label: '数据 / 策略产品经理' },
    ],
    defaultMethodology: 'STAR',
    recommendedTemplateId: 'product-growth-pro',
    quantificationTargetAdjust: 0,
    domainKeywordsZh: [
      '需求洞察', '产品规划', '商业化', '订阅制', '增长漏斗', '留存归因', '实验设计',
      '北极星指标', '定价策略', '用户生命周期', '竞品分析', '用户访谈', '商业闭环',
      '激活路径', '付费转化', '客单价', '产品矩阵', '跨部门协同', '路线图', '评测集',
    ],
    domainKeywordsEn: [
      'SaaS', 'B2B', 'PLG', 'MVP', 'GTM', 'PRD', 'ARR', 'MRR', 'NDR', 'NRR',
      'GMV', 'DAU', 'MAU', 'ARPU', 'LTV', 'CAC', 'NPS', 'A/B Testing', 'A/B', 'SQL', 'Figma', 'Amplitude', 'AI',
    ],
    synonyms: {
      plg: ['plg', '产品驱动增长', '自助增长'],
      'a/b': ['a/b', 'ab实验', 'a/b实验', '实验设计'],
      ndr: ['ndr', 'nrr', '净收入留存'],
      arr: ['arr', 'mrr', '年度经常性收入'],
    },
    extraStrongVerbs: ['洞察', '孵化', '规划', '操盘', '驱动', '验证', '推进', '定义'],
    kpiPlaceholderHint: '如 ARR 增至 $XM、付费转化率提升 X%、次留/7日留存提升 Y pp 或 NDR 达 Z%',
    promptGuidance: '产品经理岗位弱化技术实现流水账，重点体现「用户/业务洞察 → 关键产品决策与取舍 → 可验证的商业或留存北极星指标结果」。',
  },
  design: {
    id: 'design',
    label: 'UI / UX / 交互设计',
    description: '体验设计、Design System、品牌视觉与交互原型架构',
    subcategories: [
      { value: 'product-ux', label: '产品体验 / UX 交互设计' },
      { value: 'design-system', label: '设计系统 / Design Token' },
      { value: 'brand-visual', label: '品牌 / 视觉 / 动效设计' },
      { value: 'ai-interaction', label: 'AI 交互范式 / 创意设计' },
    ],
    defaultMethodology: 'STAR',
    recommendedTemplateId: 'swiss-minimal',
    quantificationTargetAdjust: -0.18,
    requiresPortfolioLink: true,
    domainKeywordsZh: [
      '设计系统', '交互架构', '信息架构', '可用性测试', '用户旅程', '视觉规范', '品牌升级',
      '无障碍', '原型验证', '设计走查', '动效规范', '设计语言', '体验度量', '多端适配',
      '组件规范', '用户体验', '界面改版', '视觉层级',
    ],
    domainKeywordsEn: [
      'UI', 'UX', 'Figma', 'Sketch', 'Design System', 'Design Token', 'WCAG', 'Prototype',
      'Wireframe', 'SUS', 'Motion', 'Responsive', 'Interaction', 'Framer', 'Lottie',
    ],
    synonyms: {
      '设计系统': ['设计系统', 'design system', '组件规范', 'design token'],
      ux: ['ux', '用户体验', '交互设计'],
      ui: ['ui', '界面设计', '视觉规范'],
    },
    extraStrongVerbs: ['提炼', '重塑', '定义', '搭建', '梳理', '验证', '统一', '规范'],
    kpiPlaceholderHint: '如任务完成率提升 X%、操作步数减少 Y 步、组件复用率达 Z% 或改版后点击率提升 W%',
    promptGuidance: '设计岗位避免生硬编造营收数字，重点凸显信息架构重组、设计系统复用率、可用性测试验证、研发还原度与交互效率提升。',
  },
  operations: {
    id: 'operations',
    label: '商业运营 / 增长 / 市场',
    description: '用户增长、私域精细化、活动策划、内容营销与渠道投放',
    subcategories: [
      { value: 'user-growth-ops', label: '用户增长 / 生命周期运营' },
      { value: 'content-community', label: '内容 / 社区 / 品牌营销' },
      { value: 'ecommerce-live', label: '电商 / 商业化 / 渠道运营' },
      { value: 'b2b-marketing', label: 'B2B 市场 / 线索增长 / GTM' },
    ],
    defaultMethodology: 'XYZ',
    recommendedTemplateId: 'product-growth-pro',
    quantificationTargetAdjust: 0.02,
    domainKeywordsZh: [
      '拉新裂变', '私域运营', '活动策划', '投放优化', '渠道拓展', '内容矩阵', '转化漏斗',
      '人群分层', '精细化运营', '品牌声量', '复购率', '核销率', '获客成本', '线索转化',
      '爆款打造', '招商拓展', '用户召回', '留存体系', '商业变现',
    ],
    domainKeywordsEn: [
      'GMV', 'ROI', 'ROAS', 'CTR', 'CVR', 'CPA', 'CAC', 'LTV', 'SOP', 'SEO', 'SEM', 'CRM', 'GTM', 'KOL',
    ],
    synonyms: {
      '获客成本': ['获客成本', 'cac', 'cpa'],
      '转化率': ['转化率', 'cvr', '付费转化'],
      sop: ['sop', '标准化流程', '作业规范'],
    },
    extraStrongVerbs: ['操盘', '策划', '裂变', '拓展', '构建', '打通', '盘活', '放量'],
    kpiPlaceholderHint: '如 GMV 达成 X 万、ROI 提升至 Y、获客成本下降 Z% 或复购率提升 W%',
    promptGuidance: '运营/市场岗位强商业结果与渠道效率导向，突出人群分层策略、渠道/内容执行方案、可复制 SOP 流程建设以及 GMV/ROI/CAC/复购率等核心结果。',
  },
  management: {
    id: 'management',
    label: '管理层 / 总监 / 业务负责人',
    description: 'Tech Lead、研发总监、VP/CTO、业务线 GM 与 PMO',
    subcategories: [
      { value: 'eng-director', label: '研发总监 / Tech Lead / VP' },
      { value: 'product-director', label: '产品总监 / 产研负责人' },
      { value: 'business-gm', label: '业务线 GM / 商业负责人' },
      { value: 'pmo-delivery', label: 'PMO / 大型项目群交付管理' },
    ],
    defaultMethodology: 'CAR',
    recommendedTemplateId: 'executive-slate-pro',
    quantificationTargetAdjust: 0.05,
    domainKeywordsZh: [
      '组织建设', '梯队培养', '技术战略', '商业模式', '损益管理', '预算管控', '跨部门协同',
      '研发效能', '交付治理', '合规风控', '商业闭环', '降本增效', '战略规划', '绩效体系',
      '业务转型', '组织变革', '核心骨干', '年度营收',
    ],
    domainKeywordsEn: ['P&L', 'OKR', 'KPI', 'ROI', 'ARR', 'GMV', 'PMO', 'SLA', 'VP', 'CTO', 'GM', 'Org'],
    synonyms: {
      '损益管理': ['p&l', '损益', '利润率', '营收'],
      '研发效能': ['研发效能', '交付周期', '人效'],
    },
    extraStrongVerbs: ['统筹', '主导', '组建', '掌舵', '扭亏', '确立', '重构', '驱动'],
    kpiPlaceholderHint: '如统筹 X 人跨职能团队、负责 Y 千万业务盘子、人效提升 Z% 或年度成本节降 W 万',
    promptGuidance: '管理岗位必须呈现管理半径（带队人数/跨线范围）、战略决策取舍、组织梯队建设与最终商业损益（P&L/营收/利润/人效）成果。',
  },
  'general-function': {
    id: 'general-function',
    label: '通用职能 / 咨询 / 金融',
    description: 'HR、财务、法务、供应链、战略咨询与综合运营支持',
    subcategories: [
      { value: 'hr-talent', label: 'HRBP / 招聘 / 组织发展' },
      { value: 'finance-audit', label: '财务分析 / 审计 / 投研' },
      { value: 'legal-compliance', label: '法务 / 合规 / 风控' },
      { value: 'supply-chain', label: '供应链 / 采购 / 行政运营' },
      { value: 'consulting-biz', label: '战略咨询 / 商业分析' },
    ],
    defaultMethodology: 'STAR',
    recommendedTemplateId: 'ats-standard',
    quantificationTargetAdjust: -0.05,
    domainKeywordsZh: [
      '制度建设', '流程优化', '合规风控', '降本增效', '预算编制', '财务建模', '尽职调查',
      '招聘转化', '雇主品牌', '绩效体系', '合同审核', '供应链协同', '账期优化', '成本节降',
      '审计合规', '跨部门协调', '供应商管理', '风险防控',
    ],
    domainKeywordsEn: ['HRBP', 'ERP', 'SAP', 'SQL', 'Excel', 'BI', 'CPA', 'CFA', 'PMP', 'SOP', 'KPI', 'OKR'],
    synonyms: {
      '降本增效': ['降本增效', '成本节降', '审批提速'],
      '合规风控': ['合规', '风控', '零差错', '审计'],
    },
    extraStrongVerbs: ['建立', '梳理', '优化', '压降', '把控', '推进', '落地', '保障'],
    kpiPlaceholderHint: '如审批周期缩短 X 天、采购/人力成本节降 Y%、招聘到面率提升 Z% 或合规审计零差错',
    promptGuidance: '通用职能岗位突出制度与流程标准化、风险合规把控、跨部门服务规模及成本/周期节约等可量化运营效率。',
  },
  'general-business': {
    id: 'general-business',
    label: '通用专业岗 / 泛行业业务',
    labelEn: 'General Professional & Cross-Industry',
    description: '医疗临床、教育教研、机械制造、建筑工程、综合项目及跨行业专业岗位',
    subcategories: [
      { value: 'healthcare-clinical', label: '医疗卫生 / 临床 / 医药专业岗' },
      { value: 'education-training', label: '教育教学 / 教研 / 培训师' },
      { value: 'manufacturing-eng', label: '智能制造 / 机械 / 电气 / 质量工程' },
      { value: 'project-delivery', label: '项目管理 / 交付实施 / 客户成功' },
      { value: 'cross-industry-pro', label: '综合专业技术与行业顾问' },
    ],
    defaultMethodology: 'STAR',
    recommendedTemplateId: 'ats-standard',
    quantificationTargetAdjust: -0.06,
    domainKeywordsZh: [
      '项目交付', '质量管控', '流程标准化', '安全合规', '服务满意度', '客户成功',
      '成本控制', '周期优化', '跨部门协同', '现场实施', '方案评审', '风险排查',
      '良率提升', '诊疗规范', '课程研发', '培训覆盖', '验收合格率',
    ],
    domainKeywordsEn: ['SOP', 'KPI', 'OKR', 'ROI', 'SLA', 'PMP', 'ISO', 'QA', 'QC', 'EHS', 'GMP'],
    synonyms: {
      '质量管控': ['质量管控', '质量保障', 'qa', 'qc', '良率提升', '验收合格率'],
      '流程标准化': ['流程标准化', 'sop', '作业规范'],
    },
    extraStrongVerbs: ['推进', '构建', '优化', '保障', '梳理', '落实', '把控', '交付'],
    extraStrongVerbsEn: ['delivered', 'standardized', 'streamlined', 'coordinated', 'improved'],
    kpiPlaceholderHint: '如服务/接诊/授课规模达 X 人次、交付周期缩短 Y%、一次验收合格率达 Z% 或差错率下降 W%',
    kpiPlaceholderHintEn: 'e.g. served X+ clients/patients/learners, shortened delivery cycle by Y%, or achieved Z% pass/compliance rate',
    promptGuidance: '泛行业专业岗位严禁套用互联网前端/后端专有指标（如 LCP/QPS），应围绕本行业真实工作量级、质量合格率、服务覆盖规模、安全合规记录与效率改善展开阐述。',
  },
};

export const ROLE_CASCADER_TREE: CascaderOption[] = (
  Object.values(ROLE_CATEGORY_PROFILES) as RoleCategoryProfile[]
).map((cat) => ({
  value: cat.id,
  label: cat.label,
  children: cat.subcategories.map((sub) => ({
    value: sub.value,
    label: sub.label,
  })),
}));

export const CITY_CASCADER_TREE: CascaderOption[] = [
  {
    value: '热门城市',
    label: '一线 / 热门城市',
    children: [
      { value: '北京 · 海淀区', label: '北京 · 海淀区' },
      { value: '北京 · 朝阳区', label: '北京 · 朝阳区' },
      { value: '上海 · 徐汇区', label: '上海 · 徐汇区' },
      { value: '上海 · 浦东新区', label: '上海 · 浦东新区' },
      { value: '深圳 · 南山区', label: '深圳 · 南山区' },
      { value: '深圳 · 福田区', label: '深圳 · 福田区' },
      { value: '广州 · 天河区', label: '广州 · 天河区' },
      { value: '杭州 · 余杭区', label: '杭州 · 余杭区' },
      { value: '杭州 · 滨江区', label: '杭州 · 滨江区' },
    ],
  },
  {
    value: '新一线城市',
    label: '新一线城市',
    children: [
      { value: '成都 · 高新区', label: '成都 · 高新区' },
      { value: '南京 · 雨花台区', label: '南京 · 雨花台区' },
      { value: '苏州 · 工业园区', label: '苏州 · 工业园区' },
      { value: '武汉 · 东湖高新区', label: '武汉 · 东湖高新区' },
      { value: '西安 · 高新区', label: '西安 · 高新区' },
      { value: '重庆 · 渝北区', label: '重庆 · 渝北区' },
      { value: '厦门 · 思明区', label: '厦门 · 思明区' },
    ],
  },
  {
    value: '海外与远程',
    label: '海外 / 远程办公',
    children: [
      { value: '远程办公 / Remote', label: '远程办公 / Remote' },
      { value: '香港 / Hong Kong', label: '香港 / Hong Kong' },
      { value: '新加坡 / Singapore', label: '新加坡 / Singapore' },
      { value: '东京 / Tokyo', label: '东京 / Tokyo' },
      { value: '旧金山 / San Francisco', label: '旧金山 / San Francisco' },
      { value: '伦敦 / London', label: '伦敦 / London' },
    ],
  },
];

function buildSkillLeaves(labels: string[]): TreeOption[] {
  return labels.map((label) => ({ id: label, label }));
}

export const SKILL_CATEGORY_TREE: TreeOption[] = [
  {
    id: 'cat-frontend',
    label: '前端与跨端开发',
    children: [
      {
        id: 'sub-fe-core',
        label: '语言与核心框架',
        children: buildSkillLeaves([
          'TypeScript',
          'JavaScript (ES2024+)',
          'HTML5 / 语义化标签',
          'CSS3 / Grid / Flexbox',
          'React 19',
          'Next.js (App Router)',
          'Vue 3',
          'Nuxt 3',
          'Angular',
          'Svelte / SvelteKit',
          'SolidJS',
          'Astro',
          'Tailwind CSS',
          'Redux Toolkit / Zustand',
          'TanStack Query / Router',
        ]),
      },
      {
        id: 'sub-fe-build',
        label: '构建工程与性能优化',
        children: buildSkillLeaves([
          'Vite',
          'Webpack 5',
          'Rspack / Turbopack',
          'Rollup / esbuild',
          'Monorepo (pnpm / Turborepo)',
          '微前端 (qiankun / Module Federation)',
          'SSR / SSG / ISR / RSC',
          'Core Web Vitals (LCP/INP/CLS)',
          'Web Worker / Service Worker',
          'PWA 离线应用',
          'WebAssembly (Wasm)',
          '首屏渲染与包体积优化',
          '虚拟列表与大数据渲染',
          'WebSocket / SSE 流式交互',
          'GraphQL / tRPC / OpenAPI',
        ]),
      },
      {
        id: 'sub-fe-graphics',
        label: '图形可视化与多媒体',
        children: buildSkillLeaves([
          'Canvas 2D',
          'SVG 矢量图形',
          'WebGL / WebGPU',
          'Three.js',
          'ECharts',
          'D3.js',
          'AntV (G2/G6/X6)',
          'WebRTC 实时音视频',
          'FFmpeg.wasm / WebCodecs',
          '富文本编辑器 (ProseMirror / Lexical / TipTap)',
          '低代码 / 可视化搭建引擎',
          '协同编辑 (CRDT / Yjs)',
        ]),
      },
      {
        id: 'sub-fe-cross',
        label: '跨端与客户端 / 小程序',
        children: buildSkillLeaves([
          'React Native',
          'Flutter / Dart',
          'Swift / SwiftUI (iOS)',
          'Kotlin / Jetpack Compose (Android)',
          'HarmonyOS / ArkTS (鸿蒙)',
          'Electron 桌面端',
          'Tauri (Rust 桌面端)',
          '微信小程序',
          'UniApp / Taro 多端框架',
          'Capacitor / Ionic',
          'Hybrid H5 / JSBridge',
          '移动端适配与手势交互',
          '端智能 / 离线缓存架构',
          'App 性能监控与崩溃治理',
        ]),
      },
      {
        id: 'sub-fe-quality',
        label: '前端测试、无障碍与工程规范',
        children: buildSkillLeaves([
          'Vitest',
          'Jest',
          'Playwright',
          'Cypress',
          'Storybook 组件文档',
          'WCAG 无障碍设计 (a11y)',
          'i18n 国际化与 RTL 布局',
          'Design Token 工程化',
          'ESLint / Biome / Prettier',
          '前端监控与埋点 (Sentry / RUM)',
          'Zod / Valibot 运行时校验',
          '浏览器安全 (XSS / CSRF / CSP)',
        ]),
      },
    ],
  },
  {
    id: 'cat-backend',
    label: '后端与分布式架构',
    children: [
      {
        id: 'sub-be-lang',
        label: '编程语言与 Web 框架',
        children: buildSkillLeaves([
          'Go (Golang)',
          'Java',
          'Spring Boot / Spring Cloud',
          'Python',
          'FastAPI / Django',
          'Node.js (NestJS / Express / Hono)',
          'Rust (Axum / Tokio)',
          'C++ (Modern C++17/20)',
          'C# / .NET Core',
          'PHP / Laravel',
          'Ruby on Rails',
          'Kotlin (Ktor / Spring)',
          'Elixir / Phoenix',
          'JVM 调优与 GC 排查',
          'Linux 系统编程与性能分析',
          '并发编程与协程调度',
        ]),
      },
      {
        id: 'sub-be-distributed',
        label: '分布式与微服务架构',
        children: buildSkillLeaves([
          '微服务架构设计',
          'gRPC / Protobuf',
          'Thrift / Dubbo',
          'RESTful API 设计',
          '服务注册与发现 (Nacos / Consul / etcd)',
          'API 网关 (Kong / Envoy / APISIX)',
          '分布式事务 (Seata / Saga / TCC)',
          '分布式锁与幂等设计',
          '分布式一致性 (Raft / Paxos)',
          '分布式调度 (XXL-JOB / Temporal)',
          '限流熔断与降级 (Sentinel / Resilience4j)',
          '异地多活与单元化架构',
          '领域驱动设计 (DDD)',
          '事件驱动架构 (EDA / CQRS)',
        ]),
      },
      {
        id: 'sub-be-db',
        label: '数据库与存储引擎',
        children: buildSkillLeaves([
          'MySQL / InnoDB 内核调优',
          'PostgreSQL',
          'SQLite / LibSQL',
          'Oracle Database',
          'SQL Server',
          'Redis 集群与高可用',
          'MongoDB',
          'Elasticsearch / OpenSearch',
          'ClickHouse',
          'TiDB 分布式数据库',
          'OceanBase',
          'Cassandra / ScyllaDB',
          'DynamoDB',
          'Neo4j 图数据库',
          '对象存储 (S3 / OSS / MinIO)',
          '分库分表与读写分离',
        ]),
      },
      {
        id: 'sub-be-mq',
        label: '中间件与消息队列',
        children: buildSkillLeaves([
          'Apache Kafka',
          'Apache RocketMQ',
          'RabbitMQ',
          'Apache Pulsar',
          'NATS JetStream',
          'Nginx / OpenResty',
          'HAProxy / LVS',
          '消息顺序性与积压治理',
          'CDC 数据变更捕获 (Debezium / Canal)',
          '缓存穿透/击穿/雪崩治理',
          '搜索引擎相关性调优',
          '协议编解码 (Netty / QUIC / HTTP3)',
        ]),
      },
      {
        id: 'sub-be-highperf',
        label: '高并发与系统稳定性设计',
        children: buildSkillLeaves([
          '高并发秒杀与流量削峰',
          '全链路压测与容量规划',
          'SQL 慢查询与索引优化',
          '内存泄漏与火焰图排查 (pprof / Arthas)',
          '多级缓存架构设计',
          '灰度发布与蓝绿部署',
          '数据一致性校验与对账',
          '支付/账务系统架构',
          'IM 即时通讯架构',
          '开放平台与 SDK 架构',
          '身份认证与权限模型 (OAuth2 / OIDC / RBAC / ABAC)',
          'SLA / 高可用容灾演练',
        ]),
      },
    ],
  },
  {
    id: 'cat-ai',
    label: 'AI / 大模型与算法工程',
    children: [
      {
        id: 'sub-ai-llm-train',
        label: 'LLM 预训练与后训练微调',
        children: buildSkillLeaves([
          'PyTorch',
          'Hugging Face Transformers',
          'SFT 监督微调',
          'LoRA / QLoRA 高效微调',
          'RLHF 人类反馈强化学习',
          'DPO / ORPO 偏好对齐',
          'GRPO / 推理强化学习',
          'DeepSpeed (ZeRO)',
          'Megatron-LM / FSDP 分布式训练',
          '模型蒸馏与剪枝',
          '长上下文扩展 (RoPE / YaRN)',
          '合成数据构造与清洗',
          'LLM 评测基准 (MMLU / GSM8K / Eval)',
          '幻觉检测与安全护栏 (Guardrails)',
        ]),
      },
      {
        id: 'sub-ai-infer',
        label: '推理加速与 AI Infra',
        children: buildSkillLeaves([
          'vLLM',
          'SGLang',
          'TensorRT-LLM',
          'llama.cpp / Ollama',
          'CUDA / Triton 算子开发',
          'FlashAttention / PagedAttention',
          '模型量化 (FP8 / INT4 / AWQ / GPTQ)',
          'Speculative Decoding 投机解码',
          'ONNX Runtime',
          'Triton Inference Server',
          'GPU 集群调度与显存优化',
          'TTFT / TPOT 推理延迟优化',
          'KV Cache 压缩与前缀复用',
        ]),
      },
      {
        id: 'sub-ai-agent',
        label: 'RAG、Agent 与应用工程',
        children: buildSkillLeaves([
          'RAG 检索增强生成',
          'Hybrid Search (BM25 + 向量召回)',
          'Rerank 重排优化',
          '向量数据库 (Milvus / Qdrant / pgvector / Pinecone)',
          'Prompt Engineering 提示工程',
          'Structured Output (JSON Schema / Function Calling)',
          'Agent 工作流编排',
          'LangChain / LangGraph',
          'LlamaIndex',
          'AutoGen / CrewAI 多智能体',
          'MCP (Model Context Protocol)',
          'AI Coding / Tool Use 集成',
          '知识图谱与 GraphRAG',
          'Agent 评测与 Trace 可观测 (Langfuse / LangSmith)',
        ]),
      },
      {
        id: 'sub-ai-multimodal',
        label: '多模态、CV、NLP 与语音',
        children: buildSkillLeaves([
          '计算机视觉 (目标检测 / YOLO / 分割)',
          'OpenCV',
          'Diffusion / Flux 图像生成',
          '视频生成与多模态理解 (VLM)',
          'OCR 文档版面解析',
          'NLP 信息抽取与文本分类',
          'ASR 语音识别 (Whisper / FunASR)',
          'TTS 语音合成与实时语音交互',
          '3D 视觉 / NeRF / 3D Gaussian Splatting',
          'Embodied AI 具身智能基础',
          'AIGC 工作流引擎 (ComfyUI)',
          '音频信号处理与降噪',
        ]),
      },
      {
        id: 'sub-ai-ml',
        label: '传统机器学习与搜广推',
        children: buildSkillLeaves([
          'Scikit-learn',
          'XGBoost / LightGBM / CatBoost',
          '特征工程与特征平台',
          '搜索相关性与 Query 理解',
          '推荐系统 (召回 / 粗排 / 精排 / 重排)',
          'CTR / CVR 预估建模',
          '广告竞价与出价策略 (oCPC / RTA)',
          '时间序列预测 (Prophet / PatchTST)',
          '异常检测与图神经网络 (GNN)',
          '运筹优化与线性规划 (OR-Tools / Gurobi)',
          '强化学习 (PPO / SAC)',
        ]),
      },
      {
        id: 'sub-ai-mlops',
        label: 'MLOps 与模型工程治理',
        children: buildSkillLeaves([
          'MLflow / Weights & Biases',
          'Kubeflow / Ray 分布式计算',
          '数据版本与血缘 (DVC / LakeFS)',
          '模型注册与灰度上线',
          '离线/在线特征一致性',
          '训练集群容错与 Checkpoint 管理',
          'AI 合规与隐私计算 (联邦学习)',
          '大模型成本路由与 Token 优化',
        ]),
      },
    ],
  },
  {
    id: 'cat-data',
    label: '数据工程 / 分析与 BI',
    children: [
      {
        id: 'sub-data-warehouse',
        label: '数据仓库、湖仓一体与实时计算',
        children: buildSkillLeaves([
          'SQL 高级分析与窗口函数',
          'Apache Spark',
          'Apache Flink 实时计算',
          'Apache Hive',
          'Apache Doris',
          'StarRocks',
          'Trino / Presto',
          'Snowflake',
          'BigQuery',
          'Databricks / Delta Lake',
          'Apache Iceberg / Hudi',
          'dbt 数据建模转化',
          '维度建模 (星型 / 雪花模型)',
          '数仓分层架构 (ODS / DWD / DWS / ADS)',
          '实时数仓与流批一体',
        ]),
      },
      {
        id: 'sub-data-bi',
        label: '商业智能（BI）与数据可视化',
        children: buildSkillLeaves([
          'Tableau',
          'Microsoft Power BI',
          'Apache Superset',
          'Looker / Looker Studio',
          'FineBI / Quick BI / 观远数据',
          'Metabase',
          'Excel (透视表 / Power Query / VBA)',
          'Python 数据分析 (Pandas / Polars / NumPy)',
          'Jupyter / DuckDB 本地分析',
          '自动化经营日报与看板体系',
          '自助取数与指标口径治理',
        ]),
      },
      {
        id: 'sub-data-stats',
        label: '统计推断、因果分析与 A/B 实验',
        children: buildSkillLeaves([
          'A/B 实验设计与假设检验',
          'CUPED 方差缩减',
          '因果推断 (DID / PSM / 工具变量 / Uplift)',
          '贝叶斯统计分析',
          '归因模型 (MTA / MMM 营销组合建模)',
          '用户留存与队列分析 (Cohort)',
          '漏斗转化与路径分析',
          'RFM 与用户分群建模',
          'LTV 预测与流失预警',
          '样本量估算与统计功效分析',
          '实验分流正交与 SRM 排查',
          'R 语言统计建模',
        ]),
      },
      {
        id: 'sub-data-gov',
        label: '数据调度、集成与数据治理',
        children: buildSkillLeaves([
          'Apache Airflow',
          'DolphinScheduler',
          'Dagster / Prefect',
          'Apache SeaTunnel / DataX / Flink CDC',
          'Fivetran / Airbyte',
          '数据质量监控与告警',
          '元数据管理与数据血缘 (DataHub / OpenMetadata)',
          '主数据管理与数据安全脱敏',
          '统一指标平台与语义层',
          '埋点方案设计与事件追踪规范',
          '数据资产盘点与降本治理',
          'ETL / ELT 管道架构设计',
        ]),
      },
    ],
  },
  {
    id: 'cat-cloud-sec',
    label: '云原生 / DevOps / SRE 与信息安全',
    children: [
      {
        id: 'sub-cloud-k8s',
        label: '容器化与服务网格',
        children: buildSkillLeaves([
          'Docker 容器化与镜像优化',
          'Kubernetes (K8s)',
          'Helm Chart 管理',
          'Kustomize',
          'Istio / Linkerd 服务网格',
          'Containerd / CRI-O',
          'Kubernetes Operator / CRD 开发',
          'Karpenter / HPA / VPA 弹性伸缩',
          'Harbor 镜像仓库',
          'Argo Rollouts 渐进式交付',
          '多集群联邦与边缘 K3s',
          '容器运行时安全与隔离',
        ]),
      },
      {
        id: 'sub-cloud-vendor',
        label: '公有云、Serverless 与边缘计算',
        children: buildSkillLeaves([
          'AWS (EC2 / EKS / RDS / Lambda / IAM)',
          '阿里云 (ECS / ACK / OSS / 函数计算)',
          '腾讯云 (CVM / TKE / COS / SCF)',
          '华为云 / 字节火山引擎',
          'Google Cloud (GCP)',
          'Microsoft Azure',
          'Cloudflare Workers / Pages / R2 / D1',
          'Vercel / Netlify 边缘部署',
          'CDN 加速与全球 DNS 调度',
          'Serverless 无服务器架构',
          'FinOps 云成本优化治理',
          '混合云与多云网络互联',
          'VPC / NAT / 负载均衡架构',
        ]),
      },
      {
        id: 'sub-cloud-iac',
        label: 'IaC、CI/CD 与平台工程',
        children: buildSkillLeaves([
          'Terraform / OpenTofu',
          'Pulumi',
          'Ansible 自动化运维',
          'GitHub Actions',
          'GitLab CI/CD',
          'Jenkins 流水线',
          'Argo CD / Flux GitOps',
          'Linux Shell / Bash 脚本',
          'Packer 镜像构建',
          '制品库管理 (Nexus / Artifactory)',
          '内部开发者平台 (IDP / Backstage)',
          '研发效能度量 (DORA 指标)',
        ]),
      },
      {
        id: 'sub-cloud-obs',
        label: '可观测性与 SRE 稳定性工程',
        children: buildSkillLeaves([
          'Prometheus / VictoriaMetrics',
          'Grafana 监控大盘',
          'OpenTelemetry 全链路规范',
          'Jaeger / Tempo / SkyWalking 链路追踪',
          'ELK / Loki 日志平台',
          'Datadog / New Relic',
          'SLI / SLO / Error Budget 治理',
          '告警收敛与值班响应 (On-Call)',
          '故障复盘 (Postmortem / COE)',
          '容量评估与弹性灾备',
          '内核网络排障 (eBPF / tcpdump / ss)',
          '高可用自动化自愈',
        ]),
      },
      {
        id: 'sub-cloud-sec',
        label: '网络与应用信息安全',
        children: buildSkillLeaves([
          'OWASP Top 10 安全防护',
          '零信任架构 (Zero Trust / mTLS)',
          'Web 应用防火墙 (WAF / DDoS 防护)',
          '渗透测试与漏洞挖掘 (Burp Suite)',
          '代码安全审计 (SAST / DAST / SCA)',
          '软件供应链安全 (SBOM / 签名验签)',
          '密钥管理与机密治理 (Vault / KMS)',
          '数据加密与 PKI 证书体系',
          '云安全态势管理 (CSPM / IAM 最小权限)',
          '等保 2.0 / ISO 27001 合规落地',
          '隐私合规 (GDPR / 个人信息保护法)',
          '安全应急响应与日志取证 (SIEM / SOC)',
          'DevSecOps 安全左移',
        ]),
      },
    ],
  },
  {
    id: 'cat-qa',
    label: '测试开发与质量保障（QA）',
    children: [
      {
        id: 'sub-qa-auto',
        label: 'Web、移动端与接口自动化',
        children: buildSkillLeaves([
          '接口自动化测试 (Pytest / RestAssured)',
          'Postman / Apifox / Bruno',
          'Selenium WebDriver',
          'Appium 移动端自动化',
          'Airtest / Poco 图像识别测试',
          'UI 视觉回归测试 (Percy / Chromatic)',
          'Mock 服务与流量录制回放 (WireMock / Goreplay)',
          '测试数据工厂与环境治理',
          '页面对象模型 (POM) 框架设计',
          '跨浏览器与真机云测试矩阵',
          '微信小程序自动化测试',
          'AI 辅助用例生成与自愈测试',
        ]),
      },
      {
        id: 'sub-qa-perf',
        label: '性能压测与稳定性验证',
        children: buildSkillLeaves([
          'Apache JMeter',
          'k6 现代性能测试',
          'Locust (Python 压测)',
          'Gatling',
          '全链路压测与瓶颈定位',
          '弱网与极限并发测试',
          '移动端功耗 / 帧率 / 内存专项测试',
          '数据库与缓存极限压测',
          '长稳烤机测试 (Soak Testing)',
          '容量模型与性能基线管理',
        ]),
      },
      {
        id: 'sub-qa-shift',
        label: '契约测试、混沌工程与专项测试',
        children: buildSkillLeaves([
          '契约测试 (Pact)',
          '混沌工程与故障注入 (Chaos Mesh / ChaosBlade)',
          '精准测试与代码覆盖率分析 (JaCoCo / Istanbul)',
          '灰度验证与线上巡检',
          '安全漏洞扫描与 Fuzz 模糊测试',
          '大模型 / AI 输出质量自动化评测',
          '兼容性与国际化专项测试',
          '数据一致性与对账测试',
          '分布式事务异常场景测试',
          '探索性测试与边界值分析',
        ]),
      },
      {
        id: 'sub-qa-process',
        label: '质量体系、门禁与工程效能',
        children: buildSkillLeaves([
          '测试左移与测试右移实践',
          'CI/CD 质量门禁建设',
          '测试策略与发布准出评审',
          '缺陷生命周期与根因分析 (Escape Rate)',
          '测试平台开发 (QA Engineering)',
          '敏捷迭代测试协作 (BDD / Cucumber)',
          '线上故障漏测复盘与防呆建设',
          '需求可测性评审与用例评审',
          '质量度量看板与研发交付效能',
          '外包与众测团队质量管理',
        ]),
      },
    ],
  },
  {
    id: 'cat-product',
    label: '产品管理与商业增长',
    children: [
      {
        id: 'sub-pm-b2b',
        label: 'B 端 SaaS 与企业级产品',
        children: buildSkillLeaves([
          'B2B SaaS 产品架构',
          '企业级权限与多租户设计',
          '工作流与审批引擎产品设计',
          'ERP / CRM / OA 业务系统规划',
          '开放平台与 API 产品化',
          '大客户定制与标品抽象平衡',
          '行业解决方案与售前支持',
          '客户成功与续约留存 (NDR / NRR)',
          '低代码 / BI 平台产品规划',
          '数据中台与策略产品设计',
          '政企信创与合规产品落地',
        ]),
      },
      {
        id: 'sub-pm-growth',
        label: 'C 端产品、PLG 与用户增长',
        children: buildSkillLeaves([
          'PLG 产品驱动增长',
          'AARRR 增长漏斗搭建',
          '新用户引导与激活路径优化 (Onboarding)',
          '用户留存体系与防流失策略',
          '北极星指标拆解与 KPI 体系',
          '裂变与社交传播机制设计',
          '社区内容生态与激励体系',
          '搜索推荐与分发策略产品',
          '电商交易链路与履约体验',
          '会员积分与忠诚度体系',
          '出海与全球化产品本地化',
        ]),
      },
      {
        id: 'sub-pm-ai',
        label: 'AI 产品设计与评测闭环',
        children: buildSkillLeaves([
          'AI Copilot / Agent 产品设计',
          'AI 交互范式与人机协同设计',
          '大模型场景选型与成本收益测算',
          'RAG 知识库与引用溯源产品设计',
          'AI 评测集构建与 Badcase 闭环',
          'Prompt 模板化与工作流产品化',
          '模型效果与延迟体验平衡',
          'AI 内容安全与可控性产品机制',
          '多模态 AI 创作工具产品',
          '数据飞轮与用户反馈闭环设计',
        ]),
      },
      {
        id: 'sub-pm-monetize',
        label: '商业化定价与市场策略',
        children: buildSkillLeaves([
          'SaaS 订阅制与阶梯定价策略',
          'Freemium 免费增值转化设计',
          '按量计费 (Usage-Based / Credits)',
          'GTM (Go-To-Market) 上市策略',
          '商业模式画布与单位经济模型 (LTV/CAC)',
          '广告变现与商业化流量平衡',
          '支付转化与收银台体验优化',
          '竞品深度调研与市场定位',
          '商业化营收预测与 ARR/MRR 拆解',
          '生态合作与渠道商业化',
        ]),
      },
      {
        id: 'sub-pm-exec',
        label: '需求规划、原型与项目管理',
        children: buildSkillLeaves([
          'PRD 需求文档与业务流程图',
          '产品路线图 (Roadmap) 与优先级排序 (RICE)',
          'Axure RP 高保真原型',
          '墨刀 / 蓝湖 / MasterGo',
          '用户访谈与需求洞察 (JTBD)',
          'Amplitude / Mixpanel / 神策行为分析',
          '敏捷开发管理 (Scrum / Kanban)',
          'Jira / Linear / 飞书项目',
          '跨部门产研运协同推动',
          'MVP 最小可行产品快速验证',
        ]),
      },
    ],
  },
  {
    id: 'cat-design',
    label: 'UI/UX 与视觉品牌设计',
    children: [
      {
        id: 'sub-des-ui',
        label: '界面设计与设计系统',
        children: buildSkillLeaves([
          'Figma (Auto Layout / Variables)',
          'Sketch',
          'Design System 设计系统搭建',
          'Design Tokens 跨端规范',
          '响应式与多端自适应布局',
          'B 端复杂数据表格与工作台设计',
          '移动端规范 (iOS HIG / Material 3)',
          '深色模式与主题色板体系',
          '信息架构 (IA) 与导航设计',
          '设计走查与前端像素级还原协作',
          '字体排印与版式网格系统',
          '微文案与 UX Writing',
        ]),
      },
      {
        id: 'sub-des-motion',
        label: '交互原型与动效设计',
        children: buildSkillLeaves([
          '交互流程图与线框图 (Wireframe)',
          'Figma Prototyping 交互原型',
          'ProtoPie 高保真传感交互',
          'Framer 交互网站搭建',
          'After Effects (AE) 动效设计',
          'Rive 实时交互动画',
          'Lottie / SVGA 动效交付',
          'Principle / Origami Studio',
          '微交互与转场物理曲线设计',
          '手势交互与多模态体验设计',
          '设计工程化 (Design Engineering)',
        ]),
      },
      {
        id: 'sub-des-3d-ai',
        label: '3D、视觉创意与 AIGC 设计',
        children: buildSkillLeaves([
          'Blender 3D 建模与渲染',
          'Cinema 4D (C4D)',
          'Spline Web 3D 交互',
          'Adobe Photoshop',
          'Adobe Illustrator',
          'Adobe Premiere / DaVinci Resolve',
          'Midjourney / Stable Diffusion 辅助出图',
          'AI 视觉风格训练与品牌资产生成',
          '商业插画与图标绘制 (Iconography)',
          '营销运营主视觉 (KV) 设计',
          '数据可视化视觉美化',
        ]),
      },
      {
        id: 'sub-des-brand-uxr',
        label: '品牌 VI 与用户研究',
        children: buildSkillLeaves([
          '品牌视觉识别系统 (VI / Brand Guidelines)',
          'Logo 与品牌字体设计',
          '包装设计与线下物料规范',
          '可用性测试 (Usability Testing)',
          '用户旅程地图 (User Journey Map)',
          '服务设计蓝图 (Service Blueprint)',
          '用户画像与定性深访',
          '问卷设计与定量体验调研',
          '体验度量模型 (HEART / SUS / NPS)',
          '眼动与热力图行为分析',
          '无障碍视觉对比度规范',
          '设计评审与创意提案表达',
        ]),
      },
    ],
  },
  {
    id: 'cat-marketing',
    label: '运营 / 市场与新媒体增长',
    children: [
      {
        id: 'sub-mkt-user',
        label: '用户生命周期与私域运营',
        children: buildSkillLeaves([
          '用户分层与精细化运营',
          '私域流量池搭建 (企微 / SCRM)',
          '社群冷启动与活跃留存',
          '会员体系与复购提升',
          '沉默用户召回与触达策略 (Push / 短信 / EDM)',
          '大促与节点活动策划执行',
          '用户裂变与转介绍增长',
          '客户旅程自动化营销 (MA)',
          'UGC 社区内容氛围治理',
          '客服体验联动与口碑管理',
        ]),
      },
      {
        id: 'sub-mkt-content',
        label: '内容矩阵与新媒体增长',
        children: buildSkillLeaves([
          '小红书种草与爆文运营',
          '抖音短视频策划与算法推荐',
          'B 站中长视频内容运营',
          '微信公众号与视频号生态',
          '知乎专业问答与口碑营销',
          'LinkedIn / X (Twitter) / YouTube 海外社媒',
          '爆款选题与高转化文案撰写',
          'KOL / KOC 达人建联与投放管理',
          '内容矩阵搭建与多平台分发',
          '内容数据复盘与 IP 人设打造',
        ]),
      },
      {
        id: 'sub-mkt-paid',
        label: '效果广告与付费投放',
        children: buildSkillLeaves([
          '巨量引擎 / 千川信息流投放',
          '腾讯广告 (广点通 / 朋友圈)',
          '小红书聚光投放',
          'Google Ads (Search / PMax / YouTube)',
          'Meta Ads (Facebook / Instagram)',
          'TikTok Ads 跨境投流',
          'Apple Search Ads (ASA)',
          '投放素材迭代与 A/B 测图',
          'ROAS / ROI / CPA 出价与预算控制',
          '投放防作弊与渠道归因分析',
        ]),
      },
      {
        id: 'sub-mkt-seo',
        label: 'SEO、SEM 与搜索增长',
        children: buildSkillLeaves([
          'SEO 搜索引擎优化 (站内/外链/技术 SEO)',
          'GEO / AI 搜索内容优化',
          'SEM 关键词矩阵与着陆页优化',
          'Google Analytics 4 (GA4) / Search Console',
          'Ahrefs / Semrush 关键词竞品洞察',
          '内容营销漏斗与线索培育',
          '应用商店优化 (ASO)',
          '转化率优化 (CRO)',
        ]),
      },
      {
        id: 'sub-mkt-ecom-b2b',
        label: '电商直播、跨境与 B2B 市场',
        children: buildSkillLeaves([
          '直播电商策划与控场转化',
          '货架电商运营 (天猫 / 京东 / 拼多多)',
          '跨境独立站运营 (Shopify / WooCommerce)',
          'Amazon 亚马逊选品与站内推广',
          '选品测款与定价促销策略',
          'B2B 市场获客与线索孵化 (MQL / SQL)',
          'ABM 大客户精准营销',
          '品牌公关 (PR) 与危机公关',
          '行业峰会 / 发布会与生态展会筹办',
          '内容白皮书与标杆客户案例包装',
        ]),
      },
    ],
  },
  {
    id: 'cat-finance-legal',
    label: '金融 / 咨询 / 商业分析与财法',
    children: [
      {
        id: 'sub-fin-ib',
        label: '投行、投研与估值建模',
        children: buildSkillLeaves([
          '三表联动财务建模',
          'DCF 现金流折现估值',
          'LBO 杠杆收购建模',
          '可比公司 / 交易估值 (Comps)',
          'IPO 上市与并购重组 (M&A)',
          '行业研究与公司深度报告',
          '商业与财务尽职调查 (DD)',
          '一级市场股权投融资 (VC / PE)',
          '投资备忘录 (IC Memo) 撰写',
          '宏观经济与二级市场策略研究',
        ]),
      },
      {
        id: 'sub-fin-consult',
        label: '战略咨询与商业分析',
        children: buildSkillLeaves([
          'MECE 结构化问题拆解',
          '金字塔原理与高层汇报 (Slide Deck)',
          '市场规模测算 (TAM / SAM / SOM)',
          '商业模式诊断与竞争战略',
          '波特五力与价值链分析',
          '经营分析与年度预算规划 (FP&A)',
          '组织变革与运营流程重塑',
          '供应链降本与采购寻源策略',
          '数字化转型规划与落地',
          '跨国市场进入策略 (Market Entry)',
        ]),
      },
      {
        id: 'sub-fin-quant',
        label: '量化、风控与金融科技',
        children: buildSkillLeaves([
          '信用评分卡与风控建模',
          '反欺诈规则引擎与图风控',
          '量化因子挖掘与策略回测',
          '衍生品定价与波动率建模',
          '资产配置与组合风险管理 (VaR)',
          '反洗钱 (AML) 与 KYC 合规风控',
          '巴塞尔协议与资本充足率管理',
          '信贷审批与贷后资产管理',
          '高频交易系统与低延迟执行',
          '区块链与数字资产合规研究',
        ]),
      },
      {
        id: 'sub-fin-tools',
        label: '金融数据终端与财会系统',
        children: buildSkillLeaves([
          'Wind 万得金融终端',
          'Bloomberg 彭博终端',
          'FactSet / Capital IQ',
          'Choice / 同花顺 iFinD',
          'SAP FICO / ERP 财务模块',
          'Oracle NetSuite / 用友 / 金蝶',
          'Power Query / SQL 财务自动化',
          '财务报表分析与比率洞察',
        ]),
      },
      {
        id: 'sub-fin-audit-legal',
        label: '财务审计、税务与企业法务',
        children: buildSkillLeaves([
          '企业会计准则 (CAS / IFRS / US GAAP)',
          '合并报表编制与财务决算',
          '内部控制与 SOX 合规审计',
          '全面预算管理与成本核算',
          '税务筹划与跨境税制合规',
          '商事合同起草与风险审查',
          '知识产权与专利侵权防控',
          '数据合规与网络安全法务',
          '公司治理与股权激励方案',
          '商事诉讼仲裁与劳动法实务',
        ]),
      },
    ],
  },
  {
    id: 'cat-hardware',
    label: '硬件 / 嵌入式 / 芯片与机器人',
    children: [
      {
        id: 'sub-hw-embedded',
        label: 'MCU、RTOS 与嵌入式 Linux',
        children: buildSkillLeaves([
          '嵌入式 C / C++ 开发',
          'ARM Cortex-M / STM32 / ESP32',
          'FreeRTOS / RT-Thread / Zephyr',
          'Embedded Linux 驱动与内核裁剪',
          'Yocto / Buildroot 系统构建',
          'U-Boot / Bootloader 移植',
          '低功耗电源管理与睡眠唤醒',
          'OTA 远程固件升级架构',
          '中断调度与 DMA 性能优化',
          '硬件抽象层 (HAL / BSP) 开发',
          '车载 AUTOSAR / QNX 实时系统',
        ]),
      },
      {
        id: 'sub-hw-chip',
        label: 'IC 芯片设计与 FPGA 开发',
        children: buildSkillLeaves([
          'Verilog / SystemVerilog',
          'FPGA 开发 (Xilinx Vivado / Altera)',
          'UVM 芯片功能验证',
          'RTL 数字前端设计与时序收敛',
          'SoC 架构与 AMBA (AXI / AHB) 总线',
          'DFT 可测性设计与后端 STA',
          '模拟电路 / 射频 IC 设计 (Cadence Virtuoso)',
          'DSP 数字信号处理',
          '边缘 NPU 部署与算子加速',
          '芯片流片 Bring-up 与板级验证',
        ]),
      },
      {
        id: 'sub-hw-pcb',
        label: '硬件电路、PCB 与测试调试',
        children: buildSkillLeaves([
          '原理图与高速 PCB 设计 (Altium / Cadence Allegro / KiCad)',
          '信号完整性 (SI) 与电源完整性 (PI) 仿真',
          'EMC / EMI 电磁兼容设计与整改',
          '开关电源与电源树设计',
          '示波器 / 逻辑分析仪 / 频谱仪调试',
          'BOM 选型与元器件降本替代',
          '硬件 DFM / DFT 可制造性评审',
          '热仿真与结构散热协同',
          '可靠性与环境安规认证测试 (CCC / CE / FCC)',
        ]),
      },
      {
        id: 'sub-hw-iot',
        label: '工业通信与物联网协议',
        children: buildSkillLeaves([
          'CAN / CAN-FD / LIN 车载总线',
          'SPI / I2C / UART / RS485',
          'MQTT / CoAP 物联网协议',
          'BLE 低功耗蓝牙 / Wi-Fi / Zigbee',
          'Matter / Thread 智能家居协议',
          'LoRa / NB-IoT / 5G 模组开发',
          'Modbus / EtherCAT / PROFINET 工业总线',
          'USB / PCIe / Ethernet 高速接口',
          '边缘网关与工业 PLC 集成',
        ]),
      },
      {
        id: 'sub-hw-robotics',
        label: '机器人、SLAM 与自动驾驶',
        children: buildSkillLeaves([
          'ROS / ROS 2 机器人中间件',
          '激光 / 视觉 SLAM 建图定位',
          '多传感器融合 (LiDAR / IMU / Camera)',
          '路径规划与运动控制 (A* / MPC / PID)',
          '自动驾驶感知与 BEV / Occupancy',
          '决策规划与规控仿真 (CARLA / Gazebo)',
          '运动学 / 动力学建模与伺服控制',
          '机械臂抓取与视觉伺服',
          '端到端自动驾驶与 VLA 模型',
        ]),
      },
    ],
  },
  {
    id: 'cat-research-bio',
    label: '科研学术 / 生物医药与临床',
    children: [
      {
        id: 'sub-res-ebm',
        label: '文献循证与系统综述',
        children: buildSkillLeaves([
          'PubMed / Web of Science / Embase 文献检索',
          '系统综述与 Meta 分析 (PRISMA)',
          '循证医学证据分级 (GRADE)',
          'RevMan / R metafor 统计合成',
          '临床指南解读与研究方案设计 (PICO)',
          '文献计量学分析 (CiteSpace / VOSviewer)',
          '真实世界研究 (RWS / RWE)',
          '流行病学队列与病例对照研究',
        ]),
      },
      {
        id: 'sub-res-biostat',
        label: '生物统计与科研计算',
        children: buildSkillLeaves([
          'SPSS 医学统计分析',
          'Stata 计量与临床统计',
          'SAS 临床试验统计编程',
          'GraphPad Prism 科研绘图',
          'MATLAB 科学计算与仿真',
          '生存分析 (Kaplan-Meier / Cox 回归)',
          '多因素回归与倾向性评分匹配',
          '临床预测模型 (Nomogram / ROC / DCA)',
          '孟德尔随机化 (MR) 与公开库挖掘 (NHANES / SEER)',
        ]),
      },
      {
        id: 'sub-res-clinical',
        label: '临床试验、注册与医药合规',
        children: buildSkillLeaves([
          '临床试验管理规范 (ICH-GCP)',
          '临床试验方案 (Protocol) 与 CRF 设计',
          'EDC 电子数据采集与数据管理 (DM)',
          '临床监查 (CRA) 与研究中心协调 (CRC)',
          '药物警戒 (PV) 与不良事件报告',
          '新药注册申报 (IND / NDA / NMPA / FDA)',
          'CDISC (SDTM / ADaM) 临床数据标准',
          '医学伦理审批 (IRB) 与试验注册 (ClinicalTrials / ChiCTR)',
          '医疗器械临床评价与 ISO 13485',
        ]),
      },
      {
        id: 'sub-res-bioinfo',
        label: '生物信息学与湿实验技术',
        children: buildSkillLeaves([
          '单细胞测序分析 (scRNA-seq / Seurat / Scanpy)',
          '转录组与多组学分析 (RNA-seq / ATAC-seq)',
          '基因组变异检测与生信流程 (GATK / Nextflow)',
          '蛋白质结构预测与分子对接 (AlphaFold / AutoDock)',
          '细胞培养与基因编辑 (CRISPR-Cas9)',
          '分子克隆与定量检测 (qPCR / Western Blot / ELISA)',
          '流式细胞术与免疫荧光成像',
          '高通量测序建库 (NGS)',
          '动物实验模型构建与表型评估',
          '质谱分析与代谢组学',
        ]),
      },
      {
        id: 'sub-res-writing',
        label: '学术写作、基金申报与知识产权',
        children: buildSkillLeaves([
          'LaTeX 学术论文排版',
          'EndNote / Zotero 文献管理',
          'SCI 英文论文撰写与审稿回复',
          '科研配图与信息可视化 (Adobe Illustrator / BioRender)',
          '国家自然科学基金 (NSFC) 与课题申报',
          '学术会议报告与 Poster 制作',
          '发明专利撰写与技术交底书',
          '同行评议与实验可复现性规范',
        ]),
      },
    ],
  },
  {
    id: 'cat-management-general',
    label: '通用管理 / 协作 / 语言与高含金量资质',
    children: [
      {
        id: 'sub-mgmt-lead',
        label: '团队管理、战略与项目治理',
        children: buildSkillLeaves([
          '技术/研发团队梯队建设与招聘',
          'P&L 损益管理与年度预算管控',
          'OKR 目标对齐与绩效辅导',
          '大型复杂项目群管理 (PMO / PgMP)',
          '跨部门资源统筹与向上管理',
          '组织变革与文化建设',
          '供应商招投标与外包交付管控',
          '风险管理与应急决策',
          '客户高层汇报与商业谈判',
          '人才培养与技术分享机制',
          '创业 0 到 1 团队搭建',
          '业务复盘与标准化 SOP 沉淀',
        ]),
      },
      {
        id: 'sub-mgmt-collab',
        label: '现代协作与效率工具',
        children: buildSkillLeaves([
          'Notion / 飞书文档知识库',
          'Confluence / Jira 研发协作',
          'Miro / FigJam 线上白板',
          'Git / GitHub / GitLab 协作流',
          'Markdown / Mermaid 文档可视化',
          '飞书多维表格 / Airtable 自动化',
          'Zapier / Make / n8n 工作流自动化',
          'AI 办公提效与自动化脚本',
          'Slack / Teams 跨时区异步协作',
          '演示汇报设计 (Keynote / PowerPoint)',
        ]),
      },
      {
        id: 'sub-mgmt-lang',
        label: '商务外语与跨文化沟通',
        children: buildSkillLeaves([
          '英语流利工作语言 (全英文面试/汇报)',
          '商务英语 (BEC / 邮件与谈判)',
          '技术英文文档撰写与阅读',
          '雅思 IELTS 7.0+',
          '托福 TOEFL 100+',
          '英语专业八级 (TEM-8) / CATTI',
          '日语商务沟通 (JLPT N1 / N2)',
          '德语 / 法语 / 西班牙语沟通',
          '韩语沟通 (TOPIK 高级)',
          '跨文化全球团队协作',
        ]),
      },
      {
        id: 'sub-mgmt-cert',
        label: '高含金量专业认证与资质',
        children: buildSkillLeaves([
          'PMP 项目管理专业人士认证',
          'CKA / CKAD Kubernetes 认证',
          'AWS / 阿里云架构师认证',
          'CISSP / CISP 信息安全认证',
          'CFA 特许金融分析师',
          'CPA 注册会计师',
          'FRM 金融风险管理师',
          '国家法律职业资格证',
          '软考高级 (系统架构设计师 / 高项)',
          'NPDP 产品经理国际认证',
          'ISTQB 软件测试工程师认证',
          '执业医师 / 执业药师资格',
        ]),
      },
    ],
  },
];

export const COMMON_CERTIFICATIONS = [
  // 语言与国际化考试
  'CET-6（英语六级）',
  'CET-4（英语四级）',
  'TEM-8（英语专业八级）',
  'IELTS 雅思 7.0+',
  'TOEFL 托福 100+',
  'BEC 高级商务英语',
  'GRE / GMAT 高分成绩',
  'JLPT N1（日本语能力测试一级）',
  'JLPT N2（日本语能力测试二级）',
  'CATTI 二级笔译 / 口译',
  // 云原生、架构与软件研发
  'AWS Certified Solutions Architect (SAA / SAP)',
  'AWS Certified DevOps Engineer',
  'AWS Certified Machine Learning Specialty',
  'CKA (Certified Kubernetes Administrator)',
  'CKAD (Certified Kubernetes Application Developer)',
  'CKS (Certified Kubernetes Security Specialist)',
  '阿里云 ACP / ACE 云计算架构师',
  '腾讯云 TCP / TCA 架构师认证',
  'Google Cloud Professional Cloud Architect',
  'Microsoft Azure Solutions Architect Expert',
  'HashiCorp Certified: Terraform Associate',
  '软考高级 · 系统架构设计师',
  '软考高级 · 信息系统项目管理师',
  'CCF CSP 计算机软件能力认证',
  // 信息安全、测试与数据 AI
  'CISSP 注册信息系统安全专家',
  'CISP 注册信息安全专业人员',
  'OSCP 渗透测试专家认证',
  'CISA 注册信息系统审计师',
  'ISTQB 国际软件测试工程师认证',
  'CDA 数据分析师认证',
  'Databricks Certified Data Engineer',
  'SnowPro Core / Architect 认证',
  'NVIDIA Deep Learning / Generative AI 认证',
  '华为 HCIE 专家级认证',
  // 项目管理、产品与敏捷
  'PMP 项目管理专业人士',
  'PgMP 项目集管理专业人士',
  'CSM / PSM 敏捷 Scrum Master 认证',
  'PMI-ACP 敏捷项目管理认证',
  'NPDP 国际产品经理认证',
  '精益六西格玛黑带 / 绿带 (Lean Six Sigma)',
  'ITIL 4 Foundation / Managing Professional',
  // 金融、财会、审计与法务
  'CFA 特许金融分析师（三级 / 持证）',
  'CPA 注册会计师',
  'ACCA 特许公认会计师',
  'AICPA 美国注册会计师',
  'FRM 金融风险管理师',
  'CMA 美国注册管理会计师',
  'CIA 国际注册内部审计师',
  '中级会计师 / 高级会计师',
  '基金 / 证券 / 期货从业资格',
  '法律职业资格证（A证）',
  '专利代理师资格证',
  // 医药临床、质量与数字营销
  'ICH-GCP 药物临床试验质量管理规范认证',
  '国家执业医师资格证',
  '国家执业药师资格证',
  'ISO 13485 / ISO 9001 质量体系内审员',
  '一级 / 二级注册建造师',
  'HRBP / 企业人力资源管理师认证',
  'Google Analytics (GA4) 官方认证',
  'Meta / Google Ads 官方投放认证',
];

export const DEGREE_OPTIONS = [
  { value: '本科 · 工学学士', label: '本科 · 工学学士' },
  { value: '本科 · 理学学士', label: '本科 · 理学学士' },
  { value: '本科 · 管理学学士', label: '本科 · 管理学学士' },
  { value: '本科 · 文学/艺术学士', label: '本科 · 文学/艺术学士' },
  { value: '本科 · 医学/法学/教育/经济学士', label: '本科 · 医学/法学/教育/经济学士' },
  { value: '硕士研究生', label: '硕士研究生' },
  { value: '博士研究生', label: '博士研究生' },
  { value: '博士后', label: '博士后' },
  { value: 'MBA / EMBA', label: 'MBA / EMBA' },
  { value: '专科', label: '专科' },
  { value: '中专 / 技校', label: '中专 / 技校' },
  { value: '高中', label: '高中' },
];

export function getCareerStageProfile(stage: CareerStage): CareerStageProfile {
  return CAREER_STAGE_PROFILES[stage] || CAREER_STAGE_PROFILES['employed-active'];
}

export function getRoleCategoryProfile(category: RoleCategory): RoleCategoryProfile {
  return ROLE_CATEGORY_PROFILES[category] || ROLE_CATEGORY_PROFILES['general-business'];
}

const ZH_DIGIT_YEARS: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
};

const ZH_YEARS_NUM_PATTERN =
  '(?:[一二两三四]十[一二三四五六七八九]?|十[一二三四五六七八九]?|[一二两三四五六七八九])';

function parseZhYearsNumber(raw: string): number | null {
  const token = raw.trim();
  if (!token) return null;
  if (token === '十') return 10;
  if (token.length === 1) {
    return ZH_DIGIT_YEARS[token] ?? null;
  }
  const tenIdx = token.indexOf('十');
  if (tenIdx === -1) return null;
  const tensPart = token.slice(0, tenIdx);
  const onesPart = token.slice(tenIdx + 1);
  const tens = tensPart ? ZH_DIGIT_YEARS[tensPart] : 1;
  const ones = onesPart ? ZH_DIGIT_YEARS[onesPart] : 0;
  if (tens === undefined || ones === undefined) return null;
  const value = tens * 10 + ones;
  return value > 0 && value <= 50 ? value : null;
}

export const PRESENT_END_DATE_REGEX =
  /^(?:至今|至\s*今|迄今|目前|现在|目前在职|仍在职|在职|截至目前|present|current|currently|ongoing|to\s+date|up\s+to\s+now|now)$/i;

const EXPLICIT_UNEMPLOYED_OR_LEFT_REGEX =
  /(?:已?离职|待业|空窗|随时到岗|脱产|\bunemployed\b|\bavailable\s+immediately\b)/i;

const ZH_YOE_SUFFIX_RE = new RegExp(
  `(?<![一二两三四五六七八九十零〇])(${ZH_YEARS_NUM_PATTERN})\\s*余?\\s*(?:年|载)\\s*(半)?`
);
const ZH_TEXT_EXP_SUFFIX_RE = new RegExp(
  `(?<![一二两三四五六七八九十零〇])(${ZH_YEARS_NUM_PATTERN})\\s*余?\\s*(?:年|载)\\s*(半)?[\\u4e00-\\u9fa5A-Za-z\\s]{0,10}(?:工作|研发|开发|从业|临床|诊疗|教学|执教|护理|产品|设计|运营|管理|算法|实战|一线)?经验`
);
const ZH_WORK_PREFIX_RE = new RegExp(
  `(?:从医|行医|教龄|工龄|驾龄|执业|护龄|从业|临床工作|临床一线工作|教学工作|护理工作)\\s*(?:满|近|约|超|超过|逾)?\\s*(${ZH_YEARS_NUM_PATTERN})\\s*余?\\s*(?:年|载)\\s*(半)?`
);
const ZH_PARTY_PREFIX_RE = new RegExp(
  `党龄\\s*(?:满|近|约|超|超过|逾)?\\s*(${ZH_YEARS_NUM_PATTERN})\\s*余?\\s*(?:年|载)\\s*(半)?`
);

export function parseExplicitYearsOfExperience(yoeRaw: string, combinedText = ''): number | null {
  const cleanedYoe = yoeRaw.trim();
  if (cleanedYoe) {
    const bareNum = cleanedYoe.match(/^(\d+(?:\.\d+)?)\+?$/);
    if (bareNum) {
      const val = Number.parseFloat(bareNum[1]);
      if (Number.isFinite(val) && val >= 0 && val <= 50) return val;
    }
    const yoeNum = cleanedYoe.match(
      /(?<!\d)(\d+(?:\.\d+)?)\s*\+?\s*(?:(?:余?年|载)\s*(半)?|years?\b|yrs?\b)/i
    );
    if (yoeNum) {
      const base = Number.parseFloat(yoeNum[1]);
      const val = base + (yoeNum[2] && Number.isInteger(base) ? 0.5 : 0);
      if (Number.isFinite(val) && val >= 0 && val <= 50) return val;
    }
    const zhYoe = cleanedYoe.match(ZH_YOE_SUFFIX_RE);
    if (zhYoe) {
      const parsed = parseZhYearsNumber(zhYoe[1]);
      if (parsed !== null) {
        const val = parsed + (zhYoe[2] ? 0.5 : 0);
        if (val <= 50) return val;
      }
    }
    if (
      /^(?:约|近|满|超|超过|逾|工作|从业|执业|从医|行医|教龄|工龄|护龄|驾龄)?\s*半\s*(?:年|载)(?:\s*(?:左右|上下|以上|多|余|[\u4e00-\u9fa5]{0,6}经验)?)?$/.test(
        cleanedYoe
      )
    ) {
      return 0.5;
    }
  }

  const textNum = combinedText.match(
    /(?<!\d)(\d{1,2}(?:\.\d+)?)\s*\+?\s*(?:余?(?:年|载)\s*(半)?[\u4e00-\u9fa5A-Za-z\s]{0,12}(?:工作|研发|开发|从业|临床|诊疗|教学|执教|护理|产品|设计|运营|管理|算法|实战|一线)?经验|years?\s+(?:of\s+)?experience)/i
  );
  if (textNum) {
    const base = Number.parseFloat(textNum[1]);
    const val = base + (textNum[2] && Number.isInteger(base) ? 0.5 : 0);
    if (Number.isFinite(val) && val >= 0 && val <= 50) return val;
  }

  const arabicPrefixNum = combinedText.match(
    /(?:从医|行医|教龄|工龄|驾龄|执业|护龄|从业|临床工作|临床一线工作|教学工作|护理工作)\s*(?:满|近|约|超|超过|逾)?\s*(\d{1,2}(?:\.\d+)?)\s*\+?\s*余?(?:年|载)\s*(半)?/i
  );
  if (arabicPrefixNum) {
    const base = Number.parseFloat(arabicPrefixNum[1]);
    const val = base + (arabicPrefixNum[2] && Number.isInteger(base) ? 0.5 : 0);
    if (Number.isFinite(val) && val >= 0 && val <= 50) return val;
  }

  const zhText = combinedText.match(ZH_TEXT_EXP_SUFFIX_RE);
  if (zhText) {
    const parsed = parseZhYearsNumber(zhText[1]);
    if (parsed !== null) {
      const val = parsed + (zhText[2] ? 0.5 : 0);
      if (val <= 50) return val;
    }
  }

  const zhPrefix = combinedText.match(ZH_WORK_PREFIX_RE);
  if (zhPrefix) {
    const parsed = parseZhYearsNumber(zhPrefix[1]);
    if (parsed !== null) {
      const val = parsed + (zhPrefix[2] ? 0.5 : 0);
      if (val <= 50) return val;
    }
  }

  if (
    /(?<![一二两三四五六七八九十零〇\d])半\s*(?:年|载)(?:[\u4e00-\u9fa5A-Za-z\s]{0,8}(?:工作|研发|开发|从业|临床|诊疗|教学|执教|护理|产品|设计|运营|管理|算法|实战|一线)经验)/.test(
      combinedText
    ) ||
    /(?:从医|行医|教龄|工龄|驾龄|执业|护龄|从业|临床工作|临床一线工作|教学工作|护理工作)\s*(?:满|近|约|超|超过|逾)?\s*半\s*(?:年|载)/.test(
      combinedText
    )
  ) {
    return 0.5;
  }

  const arabicPartyNum = combinedText.match(
    /党龄\s*(?:满|近|约|超|超过|逾)?\s*(\d{1,2}(?:\.\d+)?)\s*\+?\s*余?(?:年|载)\s*(半)?/i
  );
  if (arabicPartyNum) {
    const base = Number.parseFloat(arabicPartyNum[1]);
    const val = base + (arabicPartyNum[2] && Number.isInteger(base) ? 0.5 : 0);
    if (Number.isFinite(val) && val >= 0 && val <= 50) return val;
  }

  const zhParty = combinedText.match(ZH_PARTY_PREFIX_RE);
  if (zhParty) {
    const parsed = parseZhYearsNumber(zhParty[1]);
    if (parsed !== null) {
      const val = parsed + (zhParty[2] ? 0.5 : 0);
      if (val <= 50) return val;
    }
  }

  return null;
}

function parseCareerDateToMonthIndex(raw: string): number | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  if (PRESENT_END_DATE_REGEX.test(trimmed)) {
    const now = new Date();
    return now.getFullYear() * 12 + (now.getMonth() + 1);
  }
  return parseDateToMonthIndex(trimmed);
}

function mergeMonthIntervals(intervals: Array<[number, number]>): number {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const [s, e] of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && s <= prev[1]) {
      prev[1] = Math.max(prev[1], e);
    } else {
      merged.push([s, e]);
    }
  }
  return merged.reduce((sum, [s, e]) => sum + Math.max(1, e - s + 1), 0);
}

function estimateFullTimeExperienceYears(
  experienceDates: Array<{ startDate: string; endDate: string; role?: string; employmentType?: string }> | undefined,
  explicitYears: number | null,
): number | null {
  if (!experienceDates?.length) return explicitYears;
  const fullTimeIntervals: Array<[number, number]> = [];
  const freelanceIntervals: Array<[number, number]> = [];
  let internOrPartTimeCount = 0;
  let freelanceCount = 0;

  for (const item of experienceDates) {
    const roleText = item.role || '';
    const isInternOrPartTime =
      item.employmentType === 'internship' ||
      item.employmentType === 'part-time' ||
      /(?:实习|兼职|\bintern(?:ship)?\b|\bpart[- ]time\b)/i.test(roleText);
    if (isInternOrPartTime) {
      internOrPartTimeCount += 1;
      continue;
    }

    const isFreelance =
      item.employmentType === 'freelance' ||
      /(?:自由职业|独立顾问|独立设计师|\bfreelance\b)/i.test(roleText);

    const startIdx = parseCareerDateToMonthIndex(item.startDate || '');
    const endIdx = parseCareerDateToMonthIndex(item.endDate || '');

    if (isFreelance) {
      freelanceCount += 1;
      if (startIdx !== null && endIdx !== null && endIdx >= startIdx) {
        freelanceIntervals.push([startIdx, endIdx]);
      }
      continue;
    }

    if (startIdx !== null && endIdx !== null && endIdx >= startIdx) {
      fullTimeIntervals.push([startIdx, endIdx]);
    }
  }

  const totalFullTimeMonths = mergeMonthIntervals(fullTimeIntervals);
  const totalFreelanceMonths = mergeMonthIntervals(freelanceIntervals);

  // Pure freelance / project-based professionals: distinguish professional practice years from contract full-time years
  // and never zero out explicit yearsOfExperience or computable freelance duration.
  if (freelanceCount > 0 && freelanceCount === experienceDates.length) {
    if (explicitYears !== null) return explicitYears;
    return totalFreelanceMonths > 0 ? totalFreelanceMonths / 12 : null;
  }

  if (freelanceCount > 0) {
    if (internOrPartTimeCount === 0 && explicitYears !== null) return explicitYears;
    const combinedPracticeMonths = mergeMonthIntervals([
      ...fullTimeIntervals,
      ...freelanceIntervals,
    ]);
    if (combinedPracticeMonths > 0) return combinedPracticeMonths / 12;
    return internOrPartTimeCount === 0 ? explicitYears : 0;
  }

  // With internship/part-time roles excluded, prefer dated full-time work; otherwise keep stated years if a full-time role exists.
  if (!internOrPartTimeCount && explicitYears !== null) return explicitYears;
  if (totalFullTimeMonths) return totalFullTimeMonths / 12;
  return internOrPartTimeCount === experienceDates.length ? 0 : explicitYears;
}

/**
 * Infers an initial CareerStage + RoleCategory + RoleLevel from imported text or JSON Resume fields
 * so old resumes immediately receive tailored auditing instead of misleading tech defaults.
 */
export function inferTargetProfileFromContent(input: {
  headline?: string;
  targetRole?: string;
  summary?: string;
  yearsOfExperience?: string;
  experienceDates?: Array<{ startDate: string; endDate: string; role?: string; employmentType?: string }>;
  educationEndYear?: number | null;
}): {
  careerStage: CareerStage;
  roleCategory: RoleCategory;
  roleSubcategory: string;
  roleLevel: RoleLevel;
} {
  const rawCombined = `${input.targetRole || ''} ${input.headline || ''} ${input.summary || ''}`;
  const combined = rawCombined.toLowerCase();
  const roleLead = `${input.targetRole || ''} ${input.headline || ''}`.toLowerCase();
  const hasGoSignal = matchesGoLanguageInText(rawCombined, false);

  let roleCategory: RoleCategory = 'general-business';
  let roleSubcategory = '';

  const hasExplicitTechLead =
    /(?:前端|后端|服务端|全栈|算法|大模型|机器学习|深度学习|人工智能|架构师|开发工程师|研发工程师|软件工程师|程序员|运维|测试|\bdevops\b|\bsre\b|\bdba\b|\bfront[ -]?end\b|\bback[ -]?end\b|\bfull[ -]?stack\b|software\s+engineer|ai\s+engineer|ml\s+engineer|algorithm|data\s+scientist)/i.test(
      roleLead
    );
  const hasExplicitLegalLead = /(?:法务|律师|合规经理|合规主管|合规总监|合规专员|法务总监)/i.test(roleLead);
  const hasClinicalRoleLead =
    /(?:主治医师|住院医师|住院医|副主任医师|主任医师|执业医师|临床医师|临床医生|全科医师|医师|医生|护士长|护理部主任|护理部|主任护师|副主任护师|主管护师|护师|护士|主任药师|副主任药师|主管药师|临床药师|执业药师|主任技师|副主任技师|主管技师|消化内科|心内科|神经内科|呼吸内科|内分泌科|普外科|骨科|妇产科|儿科|急诊科|重症医学|麻醉科|超声科|放射科|口腔科|眼科|皮肤科|中医科|医务科|医务处|\bphysician\b|attending\s+doctor|resident\s+physician|\bclinician\b|registered\s+nurse)/i.test(
      roleLead
    );
  const hasClinicalContext =
    /(?:三甲医院|三级甲等|人民医院|附属医院|医院|临床一线|临床诊疗|消化内科|心内科|普外科|骨科|外科|内科|门诊|病房|主刀|查房|病历|规培|执业医师|护理部)/i.test(
      combined
    );
  const hasEmbeddedHardwareSignal =
    /(?:嵌入式|固件|单片机|车规|车载|\bbms\b|\bmcu\b|\bfpga\b|\basic\b|\bpcb\b|\bstm32\b|\bfreertos\b|\brtos\b|\bcan\s*总线\b|汽车电子|工业自动化|\bplc\b)/i.test(
      combined
    );
  const hasNonSoftwarePmSignal =
    /(?:产线|施工|建筑|土木|基建|厂房|工程项目|制造|机电|硬件|车规|新能源|临床|医疗|医药|试验|市政|\bepc\b)/i.test(
      combined
    ) &&
    /(?:\bpm\b|项目经理|项目主管|项目总监)/i.test(combined) &&
    !/(?:产品经理|产品负责人|\bproduct\s+manager\b|\bsaas\b|\bplg\b|\bprd\b)/i.test(combined);
  const hasFunctionalRoleLead =
    /(?:财务|会计|税务|审计|\bcfo\b|\bcpa\b|\bcfa\b|法务|律师|合规|风控|人力资源|\bhr\b|\bhrd\b|\bhrbp\b|招聘|薪酬|绩效|供应链|采购|行政|投研|宏观经济|行业研究|证券分析|战略咨询|管理咨询)/i.test(
      roleLead
    );
  const hasEducationRoleLead =
    /(?:教师|老师|教研|教研组长|班主任|讲师|副教授|教授|辅导员|校长|教导主任|年级组长|助教|培训师)/i.test(
      roleLead
    );
  const hasManufacturingRoleLead =
    /(?:机械|电气|自动化|硬件|结构工程|工艺|制造|土木|建筑工程|车间主任|班组长|厂长|生产经理|生产总监|制造总监|数控|电工|焊工|技师|质量工程|造价|监理)/i.test(
      roleLead
    );

  const isAiResearcher =
    /(?:ai|人工智能|算法|大模型|llm|rag|机器学习|深度学习|多模态|nlp|自然语言|计算机视觉|computer\s+vision|强化学习|pytorch|数据科学)[\s\S]{0,18}研究员|研究员[\s\S]{0,18}(?:ai|人工智能|算法|大模型|llm|rag|机器学习|深度学习|多模态|nlp|自然语言|计算机视觉|computer\s+vision|强化学习|pytorch)/i.test(
      combined,
    );
  const hasAiDomainSignal =
    /(?:大模型|\bllm\b|\brag\b|\bai\s*agent\b|智能体|推荐算法|搜索算法|广告算法|算法工程|算法专家|机器学习|深度学习|pytorch|\bnlp\b|计算机视觉|computer\s+vision|\bcv\s*(?:算法|模型|方向|工程)|\bsft\b|\brlhf\b|\bvllm\b)/i.test(
      combined,
    ) || isAiResearcher;

  if (
    hasClinicalRoleLead ||
    (hasClinicalContext &&
      /(?:医师|医生|主治|住院医|护师|护士|药师|消化内科|心内科|外科|临床)/i.test(combined) &&
      !hasExplicitTechLead &&
      !hasExplicitLegalLead)
  ) {
    roleCategory = 'general-business';
    roleSubcategory = 'healthcare-clinical';
  } else if (
    hasEmbeddedHardwareSignal &&
    !/(?:后端|服务端|\bback[ -]?end\b|微服务|分布式存储|云原生|kubernetes|\bk8s\b|前端|\bfront[ -]?end\b)/i.test(
      roleLead
    )
  ) {
    roleCategory = 'general-business';
    roleSubcategory = 'manufacturing-eng';
  } else if (hasNonSoftwarePmSignal) {
    roleCategory = 'general-business';
    roleSubcategory = /(?:临床|医疗|医药|试验)/i.test(combined)
      ? 'healthcare-clinical'
      : 'manufacturing-eng';
  } else if (hasAiDomainSignal) {
    roleCategory = 'ai-algorithm';
    roleSubcategory = 'llm-agent-rag';
  } else if (
    /(?:前端|\bfront[ -]?end\b|\bfull[ -]?stack\b|\breact\b|\bvue\b|\btypescript\b|客户端|\bios\b|\bandroid\b|全栈|\bweb\s*(?:前端|开发|工程|应用|架构)|小程序|next\.js)/i.test(
      combined,
    )
  ) {
    roleCategory = 'frontend';
    roleSubcategory = /(?:\bai\b|大模型|\bllm\b)/i.test(combined) ? 'ai-frontend' : 'react-workbench';
  } else if (
    hasGoSignal ||
    /(?:后端|服务端|\bback[ -]?end\b|golang|\bjava\b|分布式|微服务|(?<!交互|信息|视觉|品牌|组织)架构师|云原生|\bsre\b|\bdevops\b|(?<!万得|wind\s*|临床|医药|文献|材料|基因组?|生物|化学|科学|科研|学术|实验|病例|样本|专利|药理|分子|蛋白|公共|行业)数据库|\bdba\b|c\+\+|\brust\b)/i.test(
      combined,
    )
  ) {
    roleCategory = 'backend';
    roleSubcategory =
      hasGoSignal || /(?:golang|分布式)/i.test(combined)
        ? 'go-distributed'
        : /(?:(?<!万得|wind\s*|临床|医药|文献|材料|基因组?|生物|化学|科学|科研|学术|实验|病例|样本|专利|药理|分子|蛋白|公共|行业)数据库|\bdba\b)/i.test(
              combined
            )
          ? 'storage-database'
          : 'java-microservice';
  } else if (/(?:产品经理|产品负责人|\bpm\b|\bsaas\b|\bplg\b|商业化产品|\bprd\b)/i.test(combined)) {
    roleCategory = 'product';
    roleSubcategory = /(?:\bai\b|大模型)/i.test(combined) ? 'ai-pm' : 'saas-b2b-pm';
  } else if (/(?:\bui\b|\bux\b|交互设计|视觉设计|设计系统|figma|品牌设计)/i.test(combined)) {
    roleCategory = 'design';
    roleSubcategory = 'product-ux';
  } else if (
    /(?:用户运营|内容运营|活动运营|增长运营|新媒体运营|电商运营|私域|投放|\bgmv\b|\broas\b|市场营销|渠道运营)/i.test(
      combined
    ) ||
    (/(?:运营|增长|市场)/i.test(roleLead) &&
      !/(?:医院运营|临床|财务|审计|制造|车间|产线|施工)/i.test(combined))
  ) {
    roleCategory = 'operations';
    roleSubcategory = 'user-growth-ops';
  } else if (hasFunctionalRoleLead) {
    roleCategory = 'general-function';
    roleSubcategory = /(?:财务|会计|税务|审计|\bcfo\b|\bcpa\b|\bcfa\b|投研|宏观经济|行业研究|证券)/i.test(
      combined
    )
      ? 'finance-audit'
      : /(?:法务|合规|律师|风控)/i.test(combined)
        ? 'legal-compliance'
        : /(?:供应链|采购|行政)/i.test(combined)
          ? 'supply-chain'
          : /(?:战略咨询|管理咨询)/i.test(combined)
            ? 'consulting-biz'
            : 'hr-talent';
  } else if (hasEducationRoleLead) {
    roleCategory = 'general-business';
    roleSubcategory = 'education-training';
  } else if (hasManufacturingRoleLead) {
    roleCategory = 'general-business';
    roleSubcategory = 'manufacturing-eng';
  } else if (
    /(?:总监|\bvp\b|\bcto\b|\bgm\b|事业部负责人|研发负责人|产研负责人|技术负责人|\bp&l\b|团队管理)/i.test(
      combined
    )
  ) {
    roleCategory = 'management';
    roleSubcategory = /(?:研发|技术|\bcto\b|工程|\bengineering\b|架构|基础架构)/i.test(combined)
      ? 'eng-director'
      : /(?:产品|产研|\bcpo\b)/i.test(combined)
        ? 'product-director'
        : /(?:\bpmo\b|项目群|交付管理|项目总监)/i.test(combined)
          ? 'pmo-delivery'
          : 'business-gm';
  } else if (
    /(?:\bhr\b|hrbp|人力资源|招聘|财务|会计|税务|审计|\bcpa\b|\bcfa\b|法务|合规|律师|供应链|采购|战略咨询|管理咨询|投研|宏观经济|行业研究|证券分析|风控|行政)/i.test(
      combined
    )
  ) {
    roleCategory = 'general-function';
    roleSubcategory = /(?:财务|会计|税务|审计|\bcpa\b|\bcfa\b|投研|宏观经济|行业研究|证券)/i.test(
      combined
    )
      ? 'finance-audit'
      : /(?:法务|合规|律师|风控)/i.test(combined)
        ? 'legal-compliance'
        : 'hr-talent';
  } else if (/(?:医生|医师|临床|护理|药师|医药|医院)/i.test(combined)) {
    roleCategory = 'general-business';
    roleSubcategory = 'healthcare-clinical';
  } else if (/(?:教师|老师|教研|讲师|班主任|教学|课程)/i.test(combined)) {
    roleCategory = 'general-business';
    roleSubcategory = 'education-training';
  } else if (/(?:机械|电气|自动化|硬件|结构工程|工艺|制造|土木|建筑工程|车间|班组|数控|焊工|电工|技师)/i.test(combined)) {
    roleCategory = 'general-business';
    roleSubcategory = 'manufacturing-eng';
  }

  let careerStage: CareerStage = 'employed-active';
  const yoe = (input.yearsOfExperience || '').toLowerCase();
  const stageCorpus = `${combined} ${yoe}`;
  const currentYear = new Date().getFullYear();

  const explicitGradMatch =
    /应届|校招|秋招|春招|管培生|\b(?:fresh|new|recent)\s+grad(?:uate)?\b/i.test(stageCorpus) ||
    Array.from(stageCorpus.matchAll(/(?<!\d)(\d{4})\s*届/g), (match) => Number(match[1])).some(
      (year) => year >= currentYear - 1 && year <= currentYear + 3
    );
  const explicitInternMatch =
    /(找实习|暑期实习|日常实习|实习生|在读|大二|大三|研一|研二|博一|博二|\bintern(?:ship)?\b)/i.test(
      stageCorpus
    ) && !explicitGradMatch;

  const explicitYears = parseExplicitYearsOfExperience(input.yearsOfExperience || '', combined);
  const effectiveYears = estimateFullTimeExperienceYears(input.experienceDates, explicitYears);
  const hasCampusExperienceRange = effectiveYears === null || effectiveYears < 2;

  if (
    (explicitInternMatch && hasCampusExperienceRange) ||
    (input.educationEndYear &&
      input.educationEndYear > currentYear &&
      !explicitGradMatch &&
      (effectiveYears === null || effectiveYears < 1))
  ) {
    careerStage = 'campus-intern';
  } else if (
    (explicitGradMatch && hasCampusExperienceRange) ||
    (input.educationEndYear &&
      input.educationEndYear >= currentYear &&
      (effectiveYears === null || effectiveYears < 1.5))
  ) {
    careerStage = 'campus-grad';
  } else if (/(总监|\bvp\b|\bsvp\b|\bcto\b|\bgm\b|带队|管理半径|p&l)/i.test(combined)) {
    careerStage = 'management-upgrade';
  } else if (/(转岗|跨行|转行)/i.test(combined)) {
    careerStage = 'career-switch';
  } else if (input.experienceDates && input.experienceDates.length > 0) {
    const hasOngoingExperience = input.experienceDates.some((entry) =>
      PRESENT_END_DATE_REGEX.test((entry.endDate || '').trim())
    );
    const hasUndatedLatestOrFullTime =
      !(input.experienceDates[0]?.endDate || '').trim() ||
      input.experienceDates.some(
        (entry) =>
          entry.employmentType !== 'internship' &&
          !(entry.endDate || '').trim()
      );
    if (!hasOngoingExperience && !hasUndatedLatestOrFullTime) {
      const nowDate = new Date();
      const nowMonthIdx = nowDate.getFullYear() * 12 + (nowDate.getMonth() + 1);
      const validEndIndices = input.experienceDates
        .map((entry) => parseCareerDateToMonthIndex((entry.endDate || '').trim()))
        .filter((idx): idx is number => idx !== null);
      const hasAnyNonEmptyEndDate = input.experienceDates.some(
        (entry) => (entry.endDate || '').trim().length > 0
      );
      if (validEndIndices.length > 0) {
        const latestEndIdx = Math.max(...validEndIndices);
        const hasInSchoolSignal = Boolean(
          (input.educationEndYear && input.educationEndYear > currentYear) ||
            /(?:在读|攻读|脱产进修|enrolled|pursuing)/i.test(stageCorpus)
        );
        if (latestEndIdx <= nowMonthIdx) {
          const monthsSinceLastEnd = nowMonthIdx - latestEndIdx;
          if (monthsSinceLastEnd >= 4 && !hasInSchoolSignal) {
            careerStage = 'career-gap';
          } else {
            careerStage = 'unemployed-immediate';
          }
        }
      } else if (hasAnyNonEmptyEndDate) {
        const endDateTexts = input.experienceDates.map((entry) => entry.endDate || '').join(' ');
        if (EXPLICIT_UNEMPLOYED_OR_LEFT_REGEX.test(`${stageCorpus} ${endDateTexts}`)) {
          careerStage = 'unemployed-immediate';
        } else {
          careerStage = 'employed-active';
        }
      }
    }
  }

  let roleLevel: RoleLevel = 'mid';
  const roleTitleSource = roleLead.trim() || combined;
  if (careerStage === 'campus-intern') {
    roleLevel = 'intern';
  } else if (careerStage === 'campus-grad') {
    roleLevel = 'junior';
  } else if (
    /(总监|副总裁|\bvp\b|\bsvp\b|\bcto\b|\bcfo\b|\bceo\b|\bcpo\b|\bgm\b|总经理|事业部负责人|业务线负责人|\bdirector\b|head\s+of|p&l)/i.test(
      combined
    ) ||
    /(?:(?<!副)主任(?:医师|护师|药师|技师)|正高级)/i.test(roleTitleSource)
  ) {
    roleLevel = 'director-exec';
  } else if (
    /(首席|架构师|tech\s*lead|team\s*lead|\bstaff\b|\bprincipal\b|技术负责人|研发负责人|产研负责人|团队负责人|副主任(?:医师|护师|药师|技师)|副高级|主管(?!护师|药师|技师)|护理部主任|科室主任|车间主任|厂长|engineering\s*manager|(?<!产品|客户|项目|运营|商务|公关|渠道|销售|招聘|财务|人事|行政)经理)/i.test(
      roleTitleSource
    )
  ) {
    roleLevel = 'staff-lead';
  } else if (/(高级|资深|专家|\bsenior\b|\bsr\.?\b)/i.test(roleLead) || (effectiveYears !== null && effectiveYears >= 5)) {
    roleLevel = 'senior';
  } else if (
    /(初级|助理|\bjunior\b|\bjr\.?\b|entry[- ]level)/i.test(roleLead) ||
    (effectiveYears !== null && effectiveYears < 2)
  ) {
    roleLevel = 'junior';
  } else if (effectiveYears !== null && effectiveYears >= 2 && effectiveYears < 5) {
    roleLevel = 'mid';
  } else if (/(高级|资深|专家|\bsenior\b)/i.test(combined)) {
    roleLevel = 'senior';
  } else {
    roleLevel = 'mid';
  }

  return { careerStage, roleCategory, roleSubcategory, roleLevel };
}
