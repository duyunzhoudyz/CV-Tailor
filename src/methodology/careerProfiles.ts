import { ResumeSectionKey } from '../core/resumeSchema';
import type {
  CareerStage,
  RoleCategory,
  StrategyFocus,
} from '../core/resumeSchema';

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
  shortLabel: string;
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
  kpiPlaceholderHint: string;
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
    promptGuidance: '后端/架构岗位重点呈现系统规模约束（并发 QPS、数据量级、实例数）、根因剖析抓手（缓存/索引/锁/异步化）与 P99/SLA/成本量化收益。',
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
    extraStrongVerbs: ['沉淀', '封装', '提速', '虚拟化', '重构', '统一', '落地', '保障'],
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
    extraStrongVerbs: ['洞察', '孵化', '规划', '操盘', '撬动', '验证', '推进', '定义'],
    kpiPlaceholderHint: '如 ARR 增至 $XM、付费转化率提升 X%、次留/7日留存提升 Y pp 或 NDR 达 Z%',
    promptGuidance: '产品经理岗位弱化技术实现流水账，重点体现「用户/业务洞察 → 关键产品决策与取舍 → 可验证的商业或留存北极星指标闭环」。',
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
    extraStrongVerbs: ['提炼', '重塑', '定义', '搭建', '梳理', '验证', '统一', '赋能'],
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
      '爆款打造', '招商赋能', '用户召回', '留存体系', '商业变现',
    ],
    domainKeywordsEn: [
      'GMV', 'ROI', 'ROAS', 'CTR', 'CVR', 'CPA', 'CAC', 'LTV', 'SOP', 'SEO', 'SEM', 'CRM', 'GTM', 'KOL',
    ],
    synonyms: {
      '获客成本': ['获客成本', 'cac', 'cpa'],
      '转化率': ['转化率', 'cvr', '付费转化'],
      sop: ['sop', '标准化流程', '作业规范'],
    },
    extraStrongVerbs: ['操盘', '策划', '裂变', '撬动', '沉淀', '打通', '盘活', '放量'],
    kpiPlaceholderHint: '如 GMV 达成 X 万、ROI 提升至 Y、获客成本下降 Z% 或复购率提升 W%',
    promptGuidance: '运营/市场岗位强商业结果与渠道效率导向，突出人群分层策略、渠道/内容抓手、可复制 SOP 沉淀以及 GMV/ROI/CAC/复购率等核心结果。',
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
    extraStrongVerbs: ['统筹', '主导', '组建', '掌舵', '扭亏', '确立', '重构', '赋能'],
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

export const SKILL_CATEGORY_TREE: TreeOption[] = [
  {
    id: 'cat-frontend',
    label: '前端与客户端工程',
    children: [
      { id: 'TypeScript', label: 'TypeScript' },
      { id: 'React 19', label: 'React 19' },
      { id: 'Next.js', label: 'Next.js' },
      { id: 'Vue 3', label: 'Vue 3' },
      { id: 'Vite', label: 'Vite' },
      { id: 'Tailwind CSS', label: 'Tailwind CSS' },
      { id: 'Web Worker', label: 'Web Worker' },
      { id: 'Core Web Vitals (LCP/INP)', label: 'Core Web Vitals (LCP/INP)' },
      { id: 'WCAG 无障碍设计', label: 'WCAG 无障碍设计' },
      { id: 'Playwright / Vitest', label: 'Playwright / Vitest' },
    ],
  },
  {
    id: 'cat-backend',
    label: '后端与分布式架构',
    children: [
      { id: 'Go', label: 'Go' },
      { id: 'Java / Spring Boot', label: 'Java / Spring Boot' },
      { id: 'Python', label: 'Python' },
      { id: 'Rust', label: 'Rust' },
      { id: 'MySQL / InnoDB', label: 'MySQL / InnoDB' },
      { id: 'PostgreSQL', label: 'PostgreSQL' },
      { id: 'Redis', label: 'Redis' },
      { id: 'Kafka', label: 'Kafka' },
      { id: 'gRPC / Protobuf', label: 'gRPC / Protobuf' },
      { id: 'Kubernetes (K8s)', label: 'Kubernetes (K8s)' },
      { id: 'Docker / CI/CD', label: 'Docker / CI/CD' },
    ],
  },
  {
    id: 'cat-ai',
    label: 'AI / 大模型应用工程',
    children: [
      { id: 'LLM 流式交互 (SSE)', label: 'LLM 流式交互 (SSE)' },
      { id: 'Prompt Engineering', label: 'Prompt Engineering' },
      { id: 'RAG 向量检索', label: 'RAG 向量检索' },
      { id: 'Agent 工作流编排', label: 'Agent 工作流编排' },
      { id: 'Zod / JSON Schema 校验', label: 'Zod / JSON Schema 校验' },
      { id: 'PyTorch', label: 'PyTorch' },
      { id: 'vLLM / 推理加速', label: 'vLLM / 推理加速' },
      { id: 'SFT / LoRA 微调', label: 'SFT / LoRA 微调' },
      { id: 'MCP 协议开发', label: 'MCP 协议开发' },
    ],
  },
  {
    id: 'cat-product',
    label: '产品 / 增长 / 商业分析',
    children: [
      { id: 'PLG 增长飞轮', label: 'PLG 增长飞轮' },
      { id: 'SaaS 订阅定价', label: 'SaaS 订阅定价' },
      { id: 'A/B 实验归因', label: 'A/B 实验归因' },
      { id: 'SQL 数据分析', label: 'SQL 数据分析' },
      { id: 'Amplitude / Mixpanel', label: 'Amplitude / Mixpanel' },
      { id: '北极星指标拆解', label: '北极星指标拆解' },
      { id: 'GTM 商业化协同', label: 'GTM 商业化协同' },
    ],
  },
  {
    id: 'cat-design',
    label: '设计 / 职能与通用资质',
    children: [
      { id: 'Figma', label: 'Figma' },
      { id: 'Design System / Token', label: 'Design System / Token' },
      { id: '可用性测试', label: '可用性测试' },
      { id: 'P&L 损益管理', label: 'P&L 损益管理' },
      { id: 'OKR / 团队梯队建设', label: 'OKR / 团队梯队建设' },
      { id: 'Excel / BI 建模', label: 'Excel / BI 建模' },
      { id: 'SAP / ERP', label: 'SAP / ERP' },
    ],
  },
];

export const COMMON_CERTIFICATIONS = [
  'CET-6（英语六级）',
  'IELTS 雅思 7.0+',
  'TOEFL 托福 100+',
  'AWS Certified Solutions Architect',
  'CKA (Kubernetes Administrator)',
  'PMP 项目管理专业人士',
  '软考高级系统架构设计师',
  'CCF CSP 认证',
  'CPA 注册会计师',
  '法律职业资格证',
];

export const DEGREE_OPTIONS = [
  { value: '本科 · 工学学士', label: '本科 · 工学学士' },
  { value: '本科 · 理学学士', label: '本科 · 理学学士' },
  { value: '本科 · 管理学学士', label: '本科 · 管理学学士' },
  { value: '本科 · 文学/艺术学士', label: '本科 · 文学/艺术学士' },
  { value: '硕士研究生', label: '硕士研究生' },
  { value: '博士研究生', label: '博士研究生' },
  { value: 'MBA / EMBA', label: 'MBA / EMBA' },
  { value: '专科', label: '专科' },
];

export function getCareerStageProfile(stage: CareerStage): CareerStageProfile {
  return CAREER_STAGE_PROFILES[stage] || CAREER_STAGE_PROFILES['employed-active'];
}

export function getRoleCategoryProfile(category: RoleCategory): RoleCategoryProfile {
  return ROLE_CATEGORY_PROFILES[category] || ROLE_CATEGORY_PROFILES.frontend;
}

/**
 * Infers an initial CareerStage + RoleCategory from imported text or JSON Resume fields
 * so old resumes immediately receive tailored auditing instead of generic defaults.
 */
export function inferTargetProfileFromContent(input: {
  headline?: string;
  targetRole?: string;
  summary?: string;
  yearsOfExperience?: string;
  experienceDates?: Array<{ startDate: string; endDate: string; role?: string }>;
  educationEndYear?: number | null;
}): {
  careerStage: CareerStage;
  roleCategory: RoleCategory;
  roleSubcategory: string;
} {
  const combined = `${input.targetRole || ''} ${input.headline || ''} ${input.summary || ''}`.toLowerCase();

  let roleCategory: RoleCategory = 'frontend';
  let roleSubcategory = '';

  if (/(大模型|llm|rag|agent|算法|机器学习|深度学习|pytorch|nlp|cv|推荐算法|研究员)/i.test(combined)) {
    roleCategory = 'ai-algorithm';
    roleSubcategory = 'llm-agent-rag';
  } else if (/(前端|react|vue|typescript|客户端|ios|android|全栈|web|小程序)/i.test(combined)) {
    roleCategory = 'frontend';
    roleSubcategory = /(ai|大模型|llm)/i.test(combined) ? 'ai-frontend' : 'react-workbench';
  } else if (/(后端|golang|\bgo\b|java|分布式|微服务|架构师|sre|devops|云原生|数据库|c\+\+|rust)/i.test(combined)) {
    roleCategory = 'backend';
    roleSubcategory = /(go|分布式)/i.test(combined) ? 'go-distributed' : 'java-microservice';
  } else if (/(产品经理|产品负责人|\bpm\b|saas|plg|商业化|prd)/i.test(combined)) {
    roleCategory = 'product';
    roleSubcategory = /(ai|大模型)/i.test(combined) ? 'ai-pm' : 'saas-b2b-pm';
  } else if (/(ui|ux|交互设计|视觉设计|设计系统|figma|品牌设计)/i.test(combined)) {
    roleCategory = 'design';
    roleSubcategory = 'product-ux';
  } else if (/(运营|增长|市场|投放|gmv|roi|私域|电商|新媒体)/i.test(combined)) {
    roleCategory = 'operations';
    roleSubcategory = 'user-growth-ops';
  } else if (/(总监|vp|cto|gm|负责人|经理|主管|p&l|团队管理)/i.test(combined)) {
    roleCategory = 'management';
    roleSubcategory = 'eng-director';
  } else if (/(hr|招聘|财务|法务|合规|供应链|采购|咨询|行政|审计)/i.test(combined)) {
    roleCategory = 'general-function';
    roleSubcategory = 'hr-talent';
  }

  let careerStage: CareerStage = 'employed-active';
  const yoe = (input.yearsOfExperience || '').toLowerCase();
  const currentYear = new Date().getFullYear();

  if (/(实习|大三|研一|研二|intern)/i.test(`${combined} ${yoe}`)) {
    careerStage = 'campus-intern';
  } else if (
    /(应届|校招|202[5-9]届|graduate)/i.test(`${combined} ${yoe}`) ||
    (input.educationEndYear && input.educationEndYear >= currentYear)
  ) {
    careerStage = 'campus-grad';
  } else if (/(总监|vp|cto|gm|带队|管理半径|p&l)/i.test(combined)) {
    careerStage = 'management-upgrade';
  } else if (/(转岗|跨行|转行)/i.test(combined)) {
    careerStage = 'career-switch';
  } else if (input.experienceDates && input.experienceDates.length > 0) {
    const latest = input.experienceDates[0];
    if (latest.endDate && !/^(至今|现在|目前|在职|present|current|now)$/i.test(latest.endDate.trim())) {
      careerStage = 'unemployed-immediate';
    }
  }

  return { careerStage, roleCategory, roleSubcategory };
}
