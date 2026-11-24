import {
  ResumeDocument,
  getResumeContentFingerprint,
  normalizeResumeDocument,
} from './resumeSchema';

function buildSampleDoc(doc: ResumeDocument): ResumeDocument {
  const normalized = normalizeResumeDocument(doc);
  if (!normalized.enTranslation) return normalized;
  return {
    ...normalized,
    enTranslation: {
      ...normalized.enTranslation,
      sourceFingerprint: getResumeContentFingerprint({ ...normalized, locale: 'zh-CN' }),
    },
  };
}

export interface SamplePreset {
  id: string;
  label: string;
  audience: string;
  recommendedTemplate: string;
  description: string;
  document: ResumeDocument;
}

const RAW_BACKEND_SAMPLE: ResumeDocument = {
  schemaVersion: '1.1',
  id: 'sample-swe-need-polish',
  title: '高级全栈/前端架构工程师简历（含典型待优化痛点）',
  locale: 'zh-CN',
  targetRole: '高级前端架构师 / AI 应用工程负责人',
  targetProfile: {
    careerStage: 'employed-active',
    roleCategory: 'frontend',
    roleSubcategory: 'ai-frontend',
    roleLevel: 'senior',
    targetIndustry: '企业级 AI / SaaS',
    availabilityStatus: '在职 · 月内到岗',
    strategyFocus: ['quantify-impact', 'architecture-depth'],
    preferredMethodology: 'XYZ',
    preferredPageLimit: '1-page',
  },
  customSections: [],
  unmappedNotes: '',
  targetJd: `岗位职责：
1. 负责企业级 AI 工作台与高并发 Web 应用的前端架构设计、性能优化与工程化体系建设；
2. 主导 TypeScript、React 19 核心业务组件体系沉淀，保障复杂富交互页面的可访问性与首屏加载体验；
3. 设计多模型 LLM 流式交互、结构化输出校验（JSON Schema / Zod）及前端状态管理方案；
4. 推动自动化测试（Vitest / Playwright）、CI/CD 流水线与线上监控告警闭环，带领小组完成技术攻坚。

任职要求：
- 4 年以上前端或全栈研发经验，精通 TypeScript、React、现代浏览器渲染机制与 Web 性能调优；
- 具备可量化的性能优化、稳定性治理或工程效能提升实战成果；
- 熟悉大模型应用工程（Prompt Engineering、流式渲染、BYOK/网关容错）优先。`,
  updatedAt: '2026-11-23T09:00:00.000Z',
  basics: {
    fullName: '林知远',
    headline: '高级前端与 AI 应用工程师',
    email: 'zhiyuan.lin@example.com',
    phone: '138-0013-8000',
    location: '上海 · 徐汇区',
    website: 'https://linzhiyuan.dev',
    github: 'github.com/linzhiyuan-dev',
    yearsOfExperience: '5 年经验',
    summary:
      '5 年大型 Web 应用与工程化研发经验，专注于 TypeScript + React 复杂工作台架构与大模型工程落地。曾主导日活 18 万研发协同平台重构与多模型 AI 辅助编程工作台建设，将核心工作台 LCP 从 3.4s 降至 1.2s，构建覆盖 90+ 团队的前端质量门禁体系。',
  },
  experience: [
    {
      id: 'exp-1',
      company: '云矩智能科技有限公司',
      role: '高级前端工程师（AI 工作台核心组）',
      department: '基础研发部',
      location: '上海',
      employmentType: 'full-time',
      startDate: '2023.04',
      endDate: '至今',
      techStack: ['TypeScript', 'React 19', 'Vite', 'Zod', 'Tailwind CSS', 'Web Worker'],
      bullets: [
        {
          id: 'exp-1-b1',
          // Deliberately weak bullet so user immediately sees diagnostic detection & 1-click optimization value
          text: '负责公司 AI 智能文档工作台的前端页面开发和日常维护工作，配合后端联调多模型流式接口并按时上线。',
          methodologyTag: 'RAW',
        },
        {
          id: 'exp-1-b2',
          text: '主导富文本与双栏实时预览渲染管线重构，通过增量虚拟化与 Web Worker 异步排版计算，将万字长文档键入延迟（INP）从 280ms 降至 42ms，崩溃率下降 92%。',
          methodologyTag: 'XYZ',
        },
        {
          id: 'exp-1-b3',
          text: '参与团队前端自动化测试和 CI/CD 流程建设，写了不少组件单元测试，提高了代码质量和发版效率。',
          methodologyTag: 'RAW',
        },
      ],
    },
    {
      id: 'exp-2',
      company: '星瀚数科信息技术有限公司',
      role: '前端研发工程师',
      department: '企业云平台事业部',
      location: '杭州',
      employmentType: 'full-time',
      startDate: '2021.07',
      endDate: '2023.03',
      techStack: ['TypeScript', 'React', 'Monorepo', 'pnpm', 'ECharts'],
      bullets: [
        {
          id: 'exp-2-b1',
          text: '重构供应链多维经营看板首屏加载链路，实施路由级代码分割、请求瀑布流预取与静态资源预压缩，使首屏 LCP 由 3.4s 缩短至 1.2s，周留存提升 14.5%。',
          methodologyTag: 'XYZ',
        },
        {
          id: 'exp-2-b2',
          text: '设计并落地基于 pnpm Workspace 的跨业务线组件库（46 个无障碍基础组件），统一 6 条产品线交互规范，新页面研发交付周期缩短 35%。',
          methodologyTag: 'STAR',
        },
      ],
    },
  ],
  projects: [
    {
      id: 'proj-1',
      name: 'SchemaFlow — 多模型结构化输出与 Diff 审阅引擎',
      role: '核心架构与维护者',
      projectType: 'open-source',
      link: 'https://github.com/linzhiyuan-dev/schemaflow',
      startDate: '2024.06',
      endDate: '2026.08',
      summary: '面向生产级 AI 应用的流式 JSON 修复、Zod 契约校验与细粒度词级 Diff 开源工具库。',
      techStack: ['TypeScript', 'Zod', 'SSE Stream', 'Vitest'],
      bullets: [
        {
          id: 'proj-1-b1',
          text: '针对异构大模型返回 JSON 截断与格式漂移痛点，实现容错状态机解析器与确定性字段归一化器，将结构化解析成功率从 83.4% 提升至 99.6%。',
          methodologyTag: 'CAR',
        },
        {
          id: 'proj-1-b2',
          text: '负责开源仓库文档编写与社区推广，帮助很多开发者接入了多模型应用。',
          methodologyTag: 'RAW',
        },
      ],
    },
  ],
  skills: [
    {
      id: 'sk-1',
      category: '核心技术栈',
      items: ['TypeScript', 'React 19', 'Next.js', 'Vite', 'HTML5 / CSS3 Print Grid', 'Tailwind CSS'],
    },
    {
      id: 'sk-2',
      category: '架构与性能',
      items: ['Core Web Vitals (LCP/INP/CLS)', 'Web Worker 并发计算', 'Monorepo 工程化', 'WCAG 无障碍设计'],
    },
    {
      id: 'sk-3',
      category: 'AI 应用工程与质量',
      items: ['LLM 流式交互 (SSE)', 'Prompt 结构化约束', 'Zod Schema 校验', 'Vitest / CI/CD 流水线'],
    },
  ],
  education: [
    {
      id: 'edu-1',
      school: '华东理工大学',
      degree: '本科 · 工学学士',
      major: '计算机科学与技术',
      location: '上海',
      startDate: '2017.09',
      endDate: '2021.06',
      gpa: '3.78 / 4.0（专业前 8%）',
      honors: '校级优秀毕业生、ACM-ICPC 区域赛铜奖',
    },
  ],
  certifications: ['CET-6 (612分，可无障碍阅读英文 RFC 与技术文档)', 'AWS Certified Solutions Architect – Associate'],
  enTranslation: {
    basics: {
      fullName: 'Zhiyuan Lin',
      headline: 'Senior Frontend & AI Application Engineer',
      location: 'Shanghai, China',
      yearsOfExperience: '5 Years Exp.',
      summary:
        '5 years of experience architecting large-scale TypeScript/React web workbenches and production LLM applications. Led the re-architecture of a 180K-DAU engineering collaboration suite and a multi-model AI coding workbench, cutting core LCP from 3.4s to 1.2s and establishing quality gates adopted by 90+ engineers.',
    },
    experience: {
      'exp-1': {
        company: 'CloudMatrix AI Technologies',
        role: 'Senior Frontend Engineer (AI Workbench Core)',
        department: 'Platform Engineering',
        location: 'Shanghai',
        bullets: {
          'exp-1-b1':
            'Developed and maintained frontend modules for the enterprise AI document workbench, collaborating with backend engineers to integrate multi-model streaming APIs on schedule.',
          'exp-1-b2':
            'Spearheaded a rich-text and split-pane preview rendering pipeline overhaul via incremental virtualization and Web Worker async layout, reducing 10k-word typing INP from 280ms to 42ms and crash rate by 92%.',
          'exp-1-b3':
            'Contributed to frontend automated testing and CI/CD pipelines, authoring component unit tests to improve code quality and release efficiency.',
        },
      },
      'exp-2': {
        company: 'StarVantage Digital Tech',
        role: 'Frontend Software Engineer',
        department: 'Enterprise Cloud Division',
        location: 'Hangzhou',
        bullets: {
          'exp-2-b1':
            'Re-architected the supply-chain analytics dashboard critical rendering path with route-level code splitting, waterfall prefetching, and asset pre-compression, slashing LCP from 3.4s to 1.2s and lifting weekly retention by 14.5%.',
          'exp-2-b2':
            'Designed and shipped a pnpm Workspace cross-team UI library (46 WCAG-compliant primitives) across 6 product lines, shortening new feature delivery cycles by 35%.',
        },
      },
    },
    projects: {
      'proj-1': {
        name: 'SchemaFlow — Multi-Model Structured Output & Diff Engine',
        role: 'Lead Architect & Maintainer',
        summary:
          'Open-source streaming JSON repair, Zod contract validation, and token-level diff engine for production LLM apps.',
        bullets: {
          'proj-1-b1':
            'Engineered a fault-tolerant state-machine parser and deterministic normalizer to handle truncated LLM JSON streams, raising first-pass structured parse success from 83.4% to 99.6%.',
          'proj-1-b2':
            'Authored open-source documentation and drove community adoption, helping developers integrate multi-model workflows.',
        },
      },
    },
    skills: {
      'sk-1': {
        category: 'Core Frontend Stack',
        items: ['TypeScript', 'React 19', 'Next.js', 'Vite', 'HTML5 / CSS3 Print Grid', 'Tailwind CSS'],
      },
      'sk-2': {
        category: 'Architecture & Performance',
        items: ['Core Web Vitals (LCP/INP/CLS)', 'Web Worker Concurrency', 'Monorepo Engineering', 'WCAG Accessibility'],
      },
      'sk-3': {
        category: 'AI Application & Quality',
        items: ['LLM Streaming (SSE)', 'Structured Prompting', 'Zod Schema Validation', 'Vitest / CI/CD'],
      },
    },
    education: {
      'edu-1': {
        school: 'East China University of Science and Technology',
        degree: 'B.Eng.',
        major: 'Computer Science and Technology',
        location: 'Shanghai',
        gpa: '3.78 / 4.0 (Top 8%)',
        honors: 'Outstanding Graduate, ACM-ICPC Regional Bronze Medalist',
      },
    },
    certifications: [
      'CET-6 (612/710, fluent reading of English RFCs & technical specs)',
      'AWS Certified Solutions Architect – Associate',
    ],
  },
  layout: {
    templateId: 'ats-standard',
    density: 'standard',
    accentColor: '#1E40AF',
    fontScale: 'md',
    sectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    showMethodologyBadgesInPreview: false,
  },
};

const CAMPUS_GRADUATE_SAMPLE: ResumeDocument = {
  schemaVersion: '1.1',
  id: 'sample-campus-grad',
  title: '2027 届应届生校招简历（后端 / 分布式系统方向）',
  locale: 'zh-CN',
  targetRole: '2027 届校招后端研发工程师（Go / 分布式存储）',
  targetProfile: {
    careerStage: 'campus-grad',
    roleCategory: 'backend',
    roleSubcategory: 'go-distributed',
    roleLevel: 'junior',
    targetIndustry: '互联网基础设施 / 云原生',
    availabilityStatus: '2027 届应届 · 可提前实习',
    strategyFocus: ['campus-potential', 'architecture-depth'],
    preferredMethodology: 'STAR',
    preferredPageLimit: '1-page',
  },
  customSections: [],
  unmappedNotes: '',
  targetJd: `面向应届毕业生招聘后端研发工程师：
1. 扎实的计算机科学基础（数据结构与算法、操作系统、计算机网络、数据库内核）；
2. 熟悉 Go / Rust / C++ 或 Java 至少一门语言，理解高并发缓存、RPC 框架或分布式一致性协议；
3. 有高质量开源贡献、高含金量实习经历或系统级课程项目者优先。`,
  updatedAt: '2026-11-23T09:00:00.000Z',
  basics: {
    fullName: '周予安',
    headline: '2027 届硕士应届生 · 分布式存储与 Go 后端研发',
    email: 'yuan.zhou@campus.edu.cn',
    phone: '139-2200-7788',
    location: '北京 · 海淀区',
    website: '',
    github: 'github.com/zhouyuan-sys',
    yearsOfExperience: '2027 届应届硕士',
    summary:
      '计算机系统结构硕士应届生，具备 2 段头部互联网核心基础架构实习经历。熟悉 Go 高并发网络编程、LSM-Tree 存储引擎与 Raft 一致性协议，曾在字节跳动基础架构实习期间优化配置下发尾延迟 46%。',
  },
  experience: [
    {
      id: 'c-exp-1',
      company: '字节跳动（实习）',
      role: '基础架构研发实习生',
      department: '服务网格与配置中心团队',
      location: '北京',
      employmentType: 'internship',
      startDate: '2026.05',
      endDate: '2026.10',
      techStack: ['Go', 'gRPC', 'etcd', 'Prometheus', 'pprof'],
      bullets: [
        {
          id: 'c-exp-1-b1',
          text: '针对十万级实例订阅场景下配置全量推送导致的内存尖峰问题，基于增量快照分片与 zero-copy 序列化改造推送链路，使服务端 P99 延迟下降 46%，单机内存占用降低 31%。',
          methodologyTag: 'CAR',
        },
        {
          id: 'c-exp-1-b2',
          text: '通过 pprof 火焰图定位高频锁竞争热点，将全局读写锁拆分为 64 分片并发 Map，压测吞吐量由 4.2万 QPS 提升至 9.8万 QPS。',
          methodologyTag: 'XYZ',
        },
      ],
    },
  ],
  projects: [
    {
      id: 'c-proj-1',
      name: 'TinyKV-Go — 支持快照恢复的分布式强一致键值存储引擎',
      role: '独立设计与实现',
      projectType: 'open-source',
      link: 'https://github.com/zhouyuan-sys/tinykv-go',
      startDate: '2025.10',
      endDate: '2026.03',
      summary: '基于 Multi-Raft 与 Bitcask 存储模型实现的教学级分布式 KV 存储系统，通过全部线性一致性故障注入测试。',
      techStack: ['Go', 'Raft', 'Bitcask', 'Linearizability Test'],
      bullets: [
        {
          id: 'c-proj-1-b1',
          text: '完整实现 Leader 选举、日志复制、Log Compaction 与成员动态变更，在网络分区与节点随机宕机混沌测试下通过 500 轮 Jepsen 风格线性一致性校验。',
          methodologyTag: 'STAR',
        },
      ],
    },
  ],
  skills: [
    {
      id: 'c-sk-1',
      category: '编程语言与系统基础',
      items: ['Go (精通)', 'C++17', 'Linux 系统编程', 'TCP/IP 与 epoll 网络模型', 'MySQL / InnoDB 事务与索引'],
    },
    {
      id: 'c-sk-2',
      category: '分布式与云原生',
      items: ['Raft 一致性协议', 'gRPC / Protobuf', 'etcd / Redis', 'Docker', 'pprof 性能剖析'],
    },
  ],
  education: [
    {
      id: 'c-edu-1',
      school: '北京邮电大学',
      degree: '硕士研究生',
      major: '计算机科学与技术（系统结构方向）',
      location: '北京',
      startDate: '2024.09',
      endDate: '2027.06',
      gpa: '3.89 / 4.0（专业前 5%）',
      honors: '国家奖学金（2025）、研究生一等学业奖学金',
    },
    {
      id: 'c-edu-2',
      school: '北京邮电大学',
      degree: '本科 · 工学学士',
      major: '软件工程',
      location: '北京',
      startDate: '2020.09',
      endDate: '2024.06',
      gpa: '3.82 / 4.0（保研本校）',
      honors: '蓝桥杯全国软件大赛国赛一等奖',
    },
  ],
  certifications: ['CCF CSP 认证 420 分（前 1.2%）', 'CET-6 (635分)'],
  enTranslation: {
    basics: {
      fullName: "Yu'an Zhou",
      headline: 'M.S. CS Candidate (2027) · Distributed Storage & Go Backend',
      location: 'Beijing, China',
      yearsOfExperience: 'Class of 2027 (M.S.)',
      summary:
        'Computer Systems M.S. candidate with two core infrastructure internships at top tech firms. Proficient in high-concurrency Go networking, LSM-Tree storage engines, and Raft consensus; cut config-push P99 tail latency by 46% during ByteDance Infrastructure internship.',
    },
    experience: {
      'c-exp-1': {
        company: 'ByteDance (Internship)',
        role: 'Infrastructure Engineering Intern',
        department: 'Service Mesh & Config Center',
        location: 'Beijing',
        bullets: {
          'c-exp-1-b1':
            'Eliminated memory spikes during 100k-instance full config pushes by redesigning incremental snapshot sharding and zero-copy serialization, lowering server P99 latency by 46% and per-node memory by 31%.',
          'c-exp-1-b2':
            'Pinpointed lock-contention hotspots via pprof flamegraphs and sharded the global RWMutex into a 64-way concurrent map, boosting benchmark throughput from 42k to 98k QPS.',
        },
      },
    },
    projects: {
      'c-proj-1': {
        name: 'TinyKV-Go — Strongly Consistent Distributed KV Engine',
        role: 'Sole Author',
        summary:
          'Multi-Raft + Bitcask distributed KV store passing full linearizability fault-injection suites.',
        bullets: {
          'c-proj-1-b1':
            'Implemented Leader election, log replication, compaction, and dynamic membership changes, passing 500 Jepsen-style linearizability rounds under network partitions and random node crashes.',
        },
      },
    },
    skills: {
      'c-sk-1': {
        category: 'Languages & Systems',
        items: ['Go (Proficient)', 'C++17', 'Linux Systems Programming', 'TCP/IP & epoll', 'MySQL / InnoDB'],
      },
      'c-sk-2': {
        category: 'Distributed & Cloud Native',
        items: ['Raft Consensus', 'gRPC / Protobuf', 'etcd / Redis', 'Docker', 'pprof Profiling'],
      },
    },
    education: {
      'c-edu-1': {
        school: 'Beijing University of Posts and Telecommunications',
        degree: 'M.S.',
        major: 'Computer Science (Systems Architecture)',
        location: 'Beijing',
        gpa: '3.89 / 4.0 (Top 5%)',
        honors: 'National Scholarship (2025), First-Class Graduate Scholarship',
      },
      'c-edu-2': {
        school: 'Beijing University of Posts and Telecommunications',
        degree: 'B.Eng.',
        major: 'Software Engineering',
        location: 'Beijing',
        gpa: '3.82 / 4.0 (Direct Graduate Admission)',
        honors: 'First Prize, Lanqiao Cup National Software Contest',
      },
    },
    certifications: ['CCF CSP Certification 420 (Top 1.2%)', 'CET-6 (635/710)'],
  },
  layout: {
    templateId: 'campus-scholar',
    density: 'standard',
    accentColor: '#0F766E',
    fontScale: 'md',
    sectionOrder: ['education', 'experience', 'projects', 'skills', 'summary', 'certifications'],
    showMethodologyBadgesInPreview: false,
  },
};

const PRODUCT_GROWTH_SAMPLE: ResumeDocument = {
  schemaVersion: '1.1',
  id: 'sample-pm-growth',
  title: '资深 B2B SaaS 产品经理简历（商业增长与 AI 商业化）',
  locale: 'zh-CN',
  targetRole: '高级商业化产品经理 / AI SaaS 产品负责人',
  targetProfile: {
    careerStage: 'employed-passive',
    roleCategory: 'product',
    roleSubcategory: 'growth-monetization',
    roleLevel: 'senior',
    targetIndustry: '全球化 SaaS / AI 工具',
    availabilityStatus: '在职看机会 · 需保密沟通',
    strategyFocus: ['quantify-impact', 'confidential-mask'],
    preferredMethodology: 'XYZ',
    preferredPageLimit: '1-page',
  },
  customSections: [],
  unmappedNotes: '',
  targetJd: `岗位要求：
1. 5 年以上 SaaS 或工具类产品经验，主导过 PLG（产品驱动增长）漏斗优化、订阅制定价与商业化变现闭环；
2. 强数据驱动意识，精通留存归因、A/B 实验设计与北极星指标拆解；
3. 有海外或双语产品落地经验、熟悉生成式 AI 产品交互范式者优先。`,
  updatedAt: '2026-11-23T09:00:00.000Z',
  basics: {
    fullName: '陈思遥',
    headline: '资深 AI SaaS 与 PLG 商业化产品经理',
    email: 'siyao.chen@product.io',
    phone: '186-1199-3344',
    location: '深圳 · 南山区',
    website: 'https://siyaoproduct.notion.site',
    github: '',
    yearsOfExperience: '6 年经验',
    summary:
      '6 年效率工具与全球化 AI SaaS 产品经验，擅长 PLG 自助增长飞轮与分层订阅商业化体系设计。曾从 0 到 1 孵化 ARR 超 $4.8M 的智能协作插件，付费转化率提升 2.3 倍，净收入留存率（NDR）达 118%。',
  },
  experience: [
    {
      id: 'p-exp-1',
      company: 'FlowCraft Global Inc.',
      role: '高级商业化产品经理',
      department: 'Growth & Monetization',
      location: '深圳',
      employmentType: 'full-time',
      startDate: '2022.08',
      endDate: '至今',
      techStack: ['PLG 漏斗优化', 'Stripe 订阅计费', 'Amplitude', 'A/B Testing', 'AI Copilot 工作流'],
      bullets: [
        {
          id: 'p-exp-1-b1',
          text: '重构注册首日 Aha Moment 激活路径，通过模板冷启动引导与交互式检查清单（Onboarding Checklist），将新用户首周核心功能激活率由 24.0% 提升至 47.5%。',
          methodologyTag: 'XYZ',
        },
        {
          id: 'p-exp-1-b2',
          text: '主导从单一席位费向「基础免费 + Pro 用量阶梯包」混合商业模式转型，经过 3 轮价格弹性 A/B 实验，驱动季度新签付费率提升 82%，ARR 突破 $4.8M。',
          methodologyTag: 'STAR',
        },
      ],
    },
  ],
  projects: [
    {
      id: 'p-proj-1',
      name: 'AI 会议纪要与行动项商业化套件',
      role: '产品负责人（带 8 人跨职能产研小组）',
      projectType: 'work',
      link: '',
      startDate: '2024.02',
      endDate: '2025.09',
      summary: '面向欧美中小团队的多语种会议结构化摘要与 CRM 自动回写商业增值包。',
      techStack: ['User Research', 'Pricing Strategy', 'Prompt Evaluation', 'GTM 协同'],
      bullets: [
        {
          id: 'p-proj-1-b1',
          text: '建立 200 条真实会议语料的黄金评测集约束摘要幻觉率（低于 1.5%），上线 6 个月内渗透 34% 存量团队客户，贡献全年净增营收的 41%。',
          methodologyTag: 'CAR',
        },
      ],
    },
  ],
  skills: [
    {
      id: 'p-sk-1',
      category: '产品与商业化方法论',
      items: ['PLG 增长飞轮', 'SaaS 订阅定价与分层', '北极星指标拆解', 'A/B 实验归因', 'JTBD 用户访谈'],
    },
    {
      id: 'p-sk-2',
      category: '数据与 AI 能力',
      items: ['SQL 留存与队列分析', 'Amplitude / Mixpanel', 'AI 评测集构建', 'Figma 高保真原型', '商务英语流利'],
    },
  ],
  education: [
    {
      id: 'p-edu-1',
      school: '中山大学',
      degree: '本科 · 管理学学士',
      major: '信息管理与信息系统',
      location: '广州',
      startDate: '2016.09',
      endDate: '2020.06',
      gpa: '3.75 / 4.0',
      honors: '优秀学生奖学金一等奖',
    },
  ],
  certifications: ['雅思 IELTS 7.5（可作为跨国团队工作语言）', 'Reforge Growth Series 认证学员'],
  enTranslation: {
    basics: {
      fullName: 'Siyao Chen',
      headline: 'Senior AI SaaS & PLG Monetization Product Manager',
      location: 'Shenzhen, China',
      yearsOfExperience: '6 Years Exp.',
      summary:
        '6 years building global productivity and AI SaaS products with deep expertise in PLG self-serve growth loops and tiered subscription pricing. Incubated an AI collaboration add-on from 0 to $4.8M ARR, lifting paid conversion 2.3x with 118% Net Dollar Retention.',
    },
    experience: {
      'p-exp-1': {
        company: 'FlowCraft Global Inc.',
        role: 'Senior Monetization Product Manager',
        department: 'Growth & Monetization',
        location: 'Shenzhen',
        techStack: ['PLG Funnel Optimization', 'Stripe Billing', 'Amplitude', 'A/B Testing', 'AI Copilot Workflows'],
        bullets: {
          'p-exp-1-b1':
            'Rebuilt Day-1 Aha-Moment activation with template cold-starts and an interactive onboarding checklist, lifting Week-1 core activation from 24.0% to 47.5%.',
          'p-exp-1-b2':
            'Led transition from flat seat licensing to a hybrid Freemium + Pro usage-pack model across 3 pricing elasticity A/B tests, driving 82% higher quarterly paid conversion and $4.8M ARR.',
        },
      },
    },
    projects: {
      'p-proj-1': {
        name: 'AI Meeting Brief & CRM Action-Item Commercial Suite',
        role: 'Product Lead (8-person Cross-Functional Squad)',
        summary:
          'Multilingual meeting summarization and automated CRM sync add-on for US/EU SMB teams.',
        techStack: ['User Research', 'Pricing Strategy', 'Prompt Evaluation', 'GTM Alignment'],
        bullets: {
          'p-proj-1-b1':
            'Built a 200-transcript golden evaluation set capping hallucination rate below 1.5%, reaching 34% active team penetration within 6 months and contributing 41% of net new annual revenue.',
        },
      },
    },
    skills: {
      'p-sk-1': {
        category: 'Product & Monetization',
        items: ['PLG Growth Loops', 'SaaS Pricing & Packaging', 'North-Star Metrics', 'A/B Attribution', 'JTBD Research'],
      },
      'p-sk-2': {
        category: 'Data & AI Craft',
        items: ['SQL Cohort Analysis', 'Amplitude / Mixpanel', 'AI Eval Datasets', 'Figma Prototyping', 'Fluent Business English'],
      },
    },
    education: {
      'p-edu-1': {
        school: 'Sun Yat-sen University',
        degree: 'B.Mgt.',
        major: 'Information Management and Information Systems',
        location: 'Guangzhou',
        gpa: '3.75 / 4.0',
        honors: 'First-Class Academic Excellence Scholarship',
      },
    },
    certifications: ['IELTS 7.5 (Full Professional Working Proficiency)', 'Reforge Growth Series Alumni'],
  },
  layout: {
    templateId: 'ats-standard',
    density: 'standard',
    accentColor: '#1E3A8A',
    fontScale: 'md',
    sectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
    showMethodologyBadgesInPreview: false,
  },
};

export const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: 'swe-diagnostic',
    label: '社招研发工程师（含待优化原稿示例）',
    audience: '3–8 年社招技术骨干 / 架构研发',
    recommendedTemplate: 'ats-standard',
    description: '内置真实目标 JD 以及 3 条典型的“流水账弱表达”，方便一键体验 6 维体检与 STAR/XYZ 对比改写。',
    document: buildSampleDoc(RAW_BACKEND_SAMPLE),
  },
  {
    id: 'campus-grad',
    label: '应届硕博校招（教育背景置顶）',
    audience: '本科 / 硕士 / 博士校招及暑期实习',
    recommendedTemplate: 'campus-scholar',
    description: '突出教育荣誉、基础架构实习与系统级课程项目，采用教育置顶顺序。',
    document: buildSampleDoc(CAMPUS_GRADUATE_SAMPLE),
  },
  {
    id: 'product-growth',
    label: '在职看机会 · 商业化产品经理（指标与增长导向）',
    audience: '产品经理 / 运营增长 / 商业分析',
    recommendedTemplate: 'product-growth-pro',
    description: '聚焦 ARR、转化漏斗、A/B 实验与跨团队商业结果闭环，含在职敏感数据脱敏策略。',
    document: buildSampleDoc(PRODUCT_GROWTH_SAMPLE),
  },
  {
    id: 'career-gap-return',
    label: '离职空窗期复出 · AI 算法/全栈（含时间断层预警）',
    audience: '离职求职 / 空窗期复出 / 独立项目对冲',
    recommendedTemplate: 'ats-standard',
    description: '演示空窗期自动检测、开源/独立项目对冲策略与高权重 JD 匹配打分。',
    document: buildSampleDoc({
      schemaVersion: '1.1',
      id: 'sample-career-gap',
      title: '离职复出 AI 应用工程师简历（空窗期专项优化示例）',
      locale: 'zh-CN',
      targetRole: '高级 AI 应用工程师（RAG / Agent 工程化）',
      targetJd: `岗位职责：
1. 负责企业级知识库 RAG 检索增强、Agent 工作流编排与大模型评测集建设；
2. 优化推理延迟（TTFT）、降低模型幻觉率并构建可观测的 Prompt 工程流水线。
任职要求：
- 精通 Python / TypeScript，有 LLM、RAG、Agent、向量检索实战落地经验；
- 熟悉 vLLM 推理加速或 MCP 协议开发优先。`,
      targetProfile: {
        careerStage: 'career-gap',
        roleCategory: 'ai-algorithm',
        roleSubcategory: 'llm-agent-rag',
        roleLevel: 'senior',
        targetIndustry: 'AI 应用 / 知识工程',
        availabilityStatus: '已离职 · 随时到岗',
        strategyFocus: ['gap-mitigation', 'quantify-impact'],
        preferredMethodology: 'CAR',
        preferredPageLimit: '1-page',
      },
      customSections: [],
      unmappedNotes: '',
      updatedAt: '2026-11-23T09:00:00.000Z',
      basics: {
        fullName: '陆清和',
        headline: '高级 AI 应用与 RAG 架构工程师 · 可随时到岗',
        email: 'qinghe.lu@example.com',
        phone: '137-5566-8899',
        location: '北京 · 朝阳区',
        website: '',
        github: 'github.com/luqinghe-ai',
        yearsOfExperience: '5 年经验',
        summary:
          '5 年 Python/TypeScript 后端与大模型应用工程经验，专注企业级 RAG 知识库与多智能体工作流编排。离职休整期间持续开源 MCP 文档解析与评测框架（680+ Stars），随时可到岗投入生产交付。',
      },
      experience: [
        {
          id: 'g-exp-1',
          company: '明策智能数据有限公司',
          role: '高级算法应用工程师',
          department: '智能搜索与知识引擎部',
          location: '北京',
          employmentType: 'full-time',
          startDate: '2022.03',
          endDate: '2026.02',
          techStack: ['Python', 'LLM', 'RAG', '向量检索', 'FastAPI', 'Redis'],
          bullets: [
            {
              id: 'g-exp-1-b1',
              text: '面对百万级行业研报检索召回率不足与大模型幻觉频发难题，重构混合检索引擎（BM25 + 向量检索 + Rerank）与引用溯源约束，使 Recall@5 由 68% 提升至 91.4%，幻觉率降至 2.1%。',
              methodologyTag: 'CAR',
            },
            {
              id: 'g-exp-1-b2',
              text: '负责团队内部 Prompt 管理后台的开发和维护，配合测试完成上线。',
              methodologyTag: 'RAW',
            },
          ],
        },
      ],
      projects: [
        {
          id: 'g-proj-1',
          name: 'EvalMCP — 开源 RAG 评测集与多模型推理压测套件',
          role: '独立作者（空窗期持续产出）',
          projectType: 'open-source',
          link: 'https://github.com/luqinghe-ai/eval-mcp',
          startDate: '2026.04',
          endDate: '2026.11',
          summary: '基于 MCP 协议与 Python 异步管线的自动化 RAG 幻觉评测与 TTFT 基准测试工具。',
          techStack: ['Python', 'MCP', 'Agent', 'RAG', 'vLLM'],
          bullets: [
            {
              id: 'g-proj-1-b1',
              text: '独立构建覆盖 1200 条真实长文档问答的开源评测集与并发压测器，帮助开发者将 RAG 首字延迟（TTFT）平均优化 38%，获得 GitHub 680+ Stars。',
              methodologyTag: 'XYZ',
            },
          ],
        },
      ],
      skills: [
        { id: 'g-sk-1', category: 'AI 与大模型工程', items: ['LLM', 'RAG', 'Agent', 'Prompt Engineering', '向量检索', 'MCP', 'vLLM'] },
        { id: 'g-sk-2', category: '研发语言与基础设施', items: ['Python', 'TypeScript', 'FastAPI', 'PostgreSQL', 'Redis', 'Docker'] },
      ],
      education: [
        {
          id: 'g-edu-1',
          school: '哈尔滨工业大学',
          degree: '本科 · 工学学士',
          major: '软件工程',
          location: '哈尔滨',
          startDate: '2017.09',
          endDate: '2021.06',
          gpa: '3.68 / 4.0',
          honors: '二等人民奖学金',
        },
      ],
      certifications: ['CET-6 (590分)'],
      enTranslation: {
        basics: {
          fullName: 'Qinghe Lu',
          headline: 'Senior AI Application & RAG Architect · Available Immediately',
          location: 'Beijing, China',
          yearsOfExperience: '5 Years Exp.',
          summary:
            '5 years in Python/TypeScript backend and LLM application engineering, specializing in enterprise RAG knowledge bases and multi-agent workflows. Authored an open-source MCP document evaluation suite (680+ GitHub Stars) during career break; immediately available to start.',
        },
        experience: {
          'g-exp-1': {
            company: 'MindPulse Intelligence Data Co.',
            role: 'Senior AI Application Engineer',
            department: 'Search & Knowledge Engine',
            location: 'Beijing',
            techStack: ['Python', 'LLM', 'RAG', 'Vector Search', 'FastAPI', 'Redis'],
            bullets: {
              'g-exp-1-b1':
                'Overhauled hybrid retrieval (BM25 + vector search + reranking) with strict citation grounding for 1M+ research reports, lifting Recall@5 from 68% to 91.4% and cutting hallucination rate to 2.1%.',
              'g-exp-1-b2':
                'Built and maintained the internal prompt management portal in coordination with QA for production releases.',
            },
          },
        },
        projects: {
          'g-proj-1': {
            name: 'EvalMCP — Open-Source RAG Benchmark & Inference Load Suite',
            role: 'Creator & Maintainer',
            summary:
              'Async Python + MCP evaluation harness for long-context RAG faithfulness and TTFT latency profiling.',
            bullets: {
              'g-proj-1-b1':
                'Curated a 1,200-query long-document QA benchmark and concurrent load runner, helping developers reduce average RAG TTFT by 38% and earning 680+ GitHub Stars.',
            },
          },
        },
        skills: {
          'g-sk-1': {
            category: 'AI & LLM Engineering',
            items: ['LLM', 'RAG', 'Agent', 'Prompt Engineering', 'Vector Search', 'MCP', 'vLLM'],
          },
          'g-sk-2': {
            category: 'Languages & Infrastructure',
            items: ['Python', 'TypeScript', 'FastAPI', 'PostgreSQL', 'Redis', 'Docker'],
          },
        },
        education: {
          'g-edu-1': {
            school: 'Harbin Institute of Technology',
            degree: 'B.Eng.',
            major: 'Software Engineering',
            location: 'Harbin',
            gpa: '3.68 / 4.0',
            honors: 'Second-Class People Scholarship',
          },
        },
        certifications: ['CET-6 (590/710)'],
      },
      layout: {
        templateId: 'ats-standard',
        density: 'standard',
        accentColor: '#1E40AF',
        fontScale: 'md',
        sectionOrder: ['summary', 'experience', 'projects', 'skills', 'education', 'certifications'],
        showMethodologyBadgesInPreview: false,
      },
    }),
  },
];

export const DEFAULT_RESUME_DOCUMENT: ResumeDocument = SAMPLE_PRESETS[0].document;
