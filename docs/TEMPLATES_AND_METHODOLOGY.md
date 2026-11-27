[← 返回首页](../README.md) · [English](../README.en.md) · [BYOK 接入](./BYOK_PROVIDERS.md) · [模板开发指南](./TEMPLATE_AUTHORING.md) · [R2 切片字体](./R2_FONT_SPLIT.md) · [FAQ](./FAQ.md)

# 简历模板清单、色板/字体规范与方法论实战指南（SSOT）

本文档是 **CV-Tailor（简小匠）**（官网：[https://cv-tailor.win](https://cv-tailor.win)）内置 **21 套 A4 精排模板**、**24 套出版级色板**、**双字体系统**以及 **四大方法论与 6 维动态权重**的唯一事实源（Single Source of Truth）。全部模板 ID、布局变体、默认主色与色板/字体元数据严格对齐源码 [`src/templates/templateCatalog.ts`](../src/templates/templateCatalog.ts) 与 [`src/templates/designTokens.ts`](../src/templates/designTokens.ts)，并由 `npm run docs:check` 自动校验。

---

## 一、21 套场景化 A4 精排模板完整清单（4 免费 + 17 Pro）

所有模板共享同一份 `ResumeDocument` 数据结构，**切换任意模板 100% 保留全部履历字段**；生产环境免费用户可在模板画廊点击全部 17 套 Pro 模板实时试穿预览。

### 1.1 免费基础版模板（Community Edition · 4 套 · 永久免费无水印导出）

| 模板 ID | 模板名称 | 英文代号 | 布局变体 (`layoutVariant`) | 分类 | ATS 兼容度 | 默认主色 | 目标人群与投递场景 | 排版与视觉特征 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `ats-standard` | **标准网申 · ATS 经典** | `ATS Classic` | `classic-single` | 研发/AI | 极高 | `#1E40AF` | 大厂网申 / 社招通用 | 线性单栏，右侧等宽时间轴对齐 |
| `campus-scholar` | **青衿校招 · 教育置顶** | `Campus First` | `scholar-ruled` | 校招/实习 | 极高 | `#0F766E` | 应届生 / 暑期实习 / 保研 | 教育背景置顶，清晰突出 GPA 与奖项 |
| `silicon-architect` | **极客矩阵 · 基础工程** | `Engineering Matrix` | `tech-modular` | 研发/AI | 极高 | `#0F172A` | 研发工程师 / 全栈 / 算法 | 模块化方块眉标 + 技术栈标签 |
| `bilingual-modern` | **双语标准 · 国际单栏** | `Bilingual Standard` | `bilingual-dual` | 双语/外企 | 极高 | `#0369A1` | 外企 / 出海 / 跨国远程 | 简洁双语版式，兼容国际网申机筛 |

### 1.2 商业增强版高阶模板（Pro Edition · 12 套 · ¥8.8/月 或 ¥28.8 永久买断）

| 模板 ID | 模板名称 | 英文代号 | 布局变体 (`layoutVariant`) | 分类 | ATS 兼容度 | 默认主色 | 目标人群与投递场景 | 排版与视觉特征 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `sidebar-ink-pro` | **墨韵侧栏 · 深蓝名片版** | `Ink Sidebar Pro` | `sidebar-ink` | 设计 | 高 | `#1E3A8A` | 设计工程 / 资深社招 / 品牌 | 48mm 浅蓝灰侧栏 + 3.5mm 深海蓝装订竖条，打印省墨锐利 |
| `geek-sample-programmer` | **极客色带 · 大厂研发专版** | `Geek Ribbon Pro` | `geek-ribbon` | 研发/AI | 极高 | `#0F766E` | 后端 / 前端 / 移动架构 | Staff 终端工程风：3px 深青冠线 + 等宽 `//` 章节眉标 |
| `product-growth-pro` | **增长领航 · 商业双栏版** | `Growth Impact Pro` | `metric-split` | 产品/商科 | 高 | `#1D4ED8` | 商业化 PM / 增长 / 运营 | 主叙事栏 + 46mm 紧凑能力侧栏，业务量化指标醒目突出 |
| `swiss-minimal` | **瑞士网格 · 国际主义版** | `Swiss Grid Pro` | `swiss-grid` | 设计 | 高 | `#1E293B` | UI/UX 设计 / 创意 / 咨询 | 28mm 纯黑白包豪斯左索引网格，极致清晰秩序感 |
| `executive-slate-pro` | **高管战略 · 典雅衬线版** | `Executive Pro` | `executive-serif` | 管理/学术 | 极高 | `#1E293B` | 总监 / VP / 战略咨询 | 居中衬线大标 + 对称双细线章节眉标，隐藏冗余代码胶囊 |
| `chinese-latex-clean` | **清雅时间轨 · XeLaTeX 版** | `Timeline LaTeX Pro` | `timeline-dot` | 校招/实习 | 极高 | `#1E293B` | 硕博校招 / 研发 / 算法 | 左侧 24mm 等宽年份列 + 0.5pt 竖轨圆点，深墨黛蓝克制混排 |
| `academic-research-pro` | **学术科研 · 期刊悬挂编号** | `Academic CV Pro` | `academic-cv` | 管理/学术 | 极高 | `#7C2D12` | AI 研究员 / 博士 / 教职 | 全衬线牛津深棕学术风 + 论文/专利专属 `[1][2]` 悬挂编号 |
| `global-bilingual-pro` | **跨国精英 · 顶栏双语版** | `Global Hybrid Pro` | `global-hybrid` | 双语/外企 | 极高 | `#0369A1` | MNC / 海外研发 / 远程 | 3px 国际蓝顶冠线 + 原生中英双栏章节眉标（中文 + 英文副标） |
| `ai-architect-pro` | **大模型架构 · 极客矩阵版** | `AI Matrix Pro` | `ai-matrix` | 研发/AI | 极高 | `#4338CA` | AI 架构 / Agent / 算法工程 | 2.5px 靛蓝竖标强调头 + 零重复无框双列架构技能矩阵 |
| `geek-pm-classic` | **商业策略 · 浅灰双栏卡** | `Biz Card Pro` | `biz-card` | 产品/商科 | 高 | `#0F172A` | 高级产品 / 商业分析 / 运营 | 48mm 温润浅灰侧栏 + 左侧 2.5px 强调竖线商科导语条 |
| `finance-consulting-pro` | **投行咨询 · MBB 权威版** | `MBB Finance Pro` | `mbb-classic` | 产品/商科 | 极高 | `#000000` | 金融投研 / 咨询 / 财务 | 100% 纯黑零彩色 + 正宗 WSO 四象限双行表头，高密精排 |
| `campus-honors-pro` | **名校管培 · 翠绿顶栏版** | `Elite Campus Pro` | `campus-accent` | 校招/实习 | 极高 | `#047857` | 管培生 / 选调 / 央国企 | 2.5px 翠绿顶冠线 + 增强型教育模块（右侧高亮等宽 GPA 与荣誉） |

### 1.3 旗舰系列模板（Signature Pro · 5 套出版与工程代表版式）

| 模板 ID | 模板名称 | 英文代号 | 布局变体 (`layoutVariant`) | 分类 | ATS 兼容度 | 默认主色 | 目标人群与投递场景 | 排版与视觉特征 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `editorial-monograph-pro` | **编辑部典藏 · 衬线叙事旗舰** | `Editorial Monograph` | `editorial-monograph` | 旗舰系列 | 极高 | `#1B365D` | 资深专家 / 品牌内容 / 学术出版 | 25px 高对比衬线大标 + 出版双横线 + 左 24mm 轻墨章节导览 |
| `deedy-modern-pro` | **现代 Deedy · 硅谷高密旗舰** | `Modern Deedy Pro` | `deedy-modern` | 旗舰系列 | 高 | `#0F172A` | 硅谷研发 / 全栈架构 / 顶尖校招 | 30%/70% 智能配重非对称双栏 + 纯墨中文大标 + 等宽斜杠技术栈 |
| `atelier-swiss-pro` | **瑞士画廊 · 建筑网格旗舰** | `Atelier Swiss Pro` | `atelier-swiss` | 旗舰系列 | 高 | `#334155` | 设计总监 / 产品建筑师 / 战略咨询 | 瑞士三栏紧凑信息头 + 28mm 实色等宽序号 01–06 建筑网格 |
| `executive-ivory-pro` | **典藏象牙 · 董事会战略旗舰** | `Executive Ivory Pro` | `executive-ivory` | 旗舰系列 | 极高 | `#7F1D1D` | VP / 总监 / 投行合伙人 / 业务一号位 | 克制象牙双线权威眉栏 + 纯黑量化排版，打印自动转省墨白底 |
| `kinetic-tech-pro` | **深空微光 · 前沿 AI 旗舰** | `Kinetic Tech Pro` | `kinetic-tech` | 旗舰系列 | 极高 | `#1D4ED8` | AI 架构 / Agent 工程师 / 技术负责人 | 紧凑深空工程师横幅 + 经历专属科技轴线 + 自适应无残格技能矩阵 |

---

## 二、24 套出版色板与双字体体系

全部色板与字体定义于 [`src/templates/designTokens.ts`](../src/templates/designTokens.ts)。默认采用离线跨端系统字体栈，如需在自托管站点加载跨平台一致的思源黑体/思源宋体/霞鹜文楷/Inter，可按 [`docs/R2_FONT_SPLIT.md`](./R2_FONT_SPLIT.md) 可选启用 R2 切片字体。

### 2.1 24 套专业色板（4 语义分组 × 6 套：12 免费 + 12 Pro）

每套色板包含印前校准的三联 Token（`accent` 主色、`softBg` 浅底、`ink` 深墨字色）；Pro 用户输入任意自定义 Hex 时，`resolvePaletteByHex` 自动按比例混合推导协调浅底与深墨色，非法值安全回退至工程蓝 `#1E40AF`。

| 语义分组 | 适用场景 | 免费基础版色板（12 套） | 商业增强版 Pro 色板（12 套） |
| --- | --- | --- | --- |
| **商务权威** (`executive`) | 大厂社招 / 管理层 / 咨询投行 | 石墨黑 `#0F172A`、工程蓝 `#1E40AF`、皇室藏蓝 `#1B365D`、牛津酒红 `#7F1D1D` | 深邃松绿 `#14532D`、黑金炭褐 `#292524` |
| **科技工程** (`tech`) | 研发架构 / 算法 AI / 工程效能 | 深海蓝 `#0369A1`、靛蓝 `#4338CA`、青衿绿 `#0F766E`、极客青 `#0E7490` | 量子紫 `#5B21B6`、矩阵蓝灰 `#334155` |
| **莫兰迪文艺** (`editorial`) | 编辑出版 / 学术设计 / 温润高级 | 赭石棕 `#7C2D12`、莫兰迪雾蓝 `#475569` | 鼠尾草绿 `#3F6212`、陶土砖红 `#9A3412`、烟熏紫灰 `#581C87`、暖沙驼棕 `#78350F` |
| **高对比先锋** (`avantgarde`) | 旗舰吸睛 / 增长商业 / 品牌创意 | 克莱因蓝 `#1D4ED8`、翡翠祖母绿 `#047857` | 朱砂红 `#B91C1C`、琥珀深金 `#B45309`、孔雀靛青 `#155E75`、午夜绛紫 `#6D28D9` |

### 2.2 双字体选项（1 项模板自动 + 7 套离线系统字体栈）与 5 套预设配对

标题字体与正文字体支持独立配置；`editorial-display`、`kaiti-scholar`、`mono-tech` 仅开放用于标题槽位（`role: 'heading'`），避免长段落正文可读性下降：

| 字体 ID | 名称 | 英文代号 | 适用槽位 (`role`) | 说明 |
| --- | --- | --- | --- | --- |
| `auto` | 跟随模板原配 | `Template Auto` | `both` | 自动采用当前模板 Manifest 指定的标题/正文组合 |
| `modern-sans` | 现代无衬线 | `Modern Sans` | `both` | 苹方 / 思源黑体 / 微软雅黑稳态无衬线栈 |
| `classic-serif` | 权威出版衬线 | `Classic Serif` | `both` | Georgia / 思源宋 / 宋体书刊衬线栈 |
| `editorial-display` | 杂志高对比衬线 | `Editorial Display` | `heading` | Didot / Baskerville 高对比标题衬线栈 |
| `humanist-sans` | 人文细腻黑体 | `Humanist Sans` | `both` | Helvetica Neue / 冬青黑 / 苹方人文黑体栈 |
| `kaiti-scholar` | 书卷楷体 | `Kaiti Scholar` | `heading` | Georgia / 华文楷体 / 仿宋文雅标题栈 |
| `neo-grotesk` | 瑞士工业无衬线 | `Neo-Grotesk` | `both` | Inter / SF Pro / 苹方中性几何无衬线栈 |
| `mono-tech` | 极客等宽 | `Mono Tech` | `heading` | SFMono / JetBrains Mono / Consolas 工程等宽栈 |

**5 套一键字体配对（`CURATED_FONT_PAIRINGS`）**：
- `wallstreet-modern`（华尔街衬线配现代黑）：`classic-serif` + `modern-sans` — 投行咨询与资深社招
- `silicon-swiss`（硅谷极客瑞士黑）：`neo-grotesk` + `modern-sans` — 大厂研发与 AI 架构
- `academic-serif`（学术典雅全衬线）：`classic-serif` + `classic-serif` — 硕博科研、教职与高管
- `editorial-contrast`（国际编辑部高对比）：`editorial-display` + `humanist-sans` — 品牌与高阶专家
- `scholar-humanist`（书卷人文温润配）：`kaiti-scholar` + `humanist-sans` — 文化教育与创意设计

---

## 三、四大简历方法论实战与 6 维动态评分体系

四大方法论编码于 [`src/methodology/resumeAuditEngine.ts`](../src/methodology/resumeAuditEngine.ts) 的确定性体检与工作台「方法论工坊」中，而非泛泛的文字润色。

### 3.1 方法论选型决策树

```mermaid
flowchart TD
  Start["你要改写哪类经历或准备投递？"] --> Q1{"即将投递大厂/外企网申系统？"}
  Q1 -->|"先过机筛基线"| ATS["ATS 语义对齐规范<br/>标准分区标题 + 矢量文本 + JD 硬技能自然融入"]
  Q1 -->|"优化具体经历条目"| Q2{"该条目最核心的亮点是什么？"}
  Q2 -->|"有明确前后指标对比<br/>(性能/转化/成本/效率)"| XYZ["Google XYZ 法则<br/>完成 X，通过 Y，实现量化提升 Z"]
  Q2 -->|"0→1 立项 / 跨部门协同 /<br/>校招实习界定独立贡献"| STAR["STAR 情境闭环法则<br/>针对 S/T，个人主导 A，交付价值 R"]
  Q2 -->|"高并发故障攻坚 /<br/>架构重构 / 极端约束破局"| CAR["CAR 架构破局法则<br/>面对极端约束 C，根因改造 A，达成稳定收益 R"]
```

### 3.2 四大方法论公式、反模式与 Before / After 实例

以下实例直接取自 `src/methodology/resumeAuditEngine.ts` 内置诊室语料：

| 方法论 | 标准公式与典型反模式 | Before（常见弱表达） | After（规范改写示例） |
| --- | --- | --- | --- |
| **Google XYZ** | **公式**：`完成了 [X 核心产出]，通过 [Y 关键手段]，实现了 [Z 可度量提升]`<br/>**反模式**：只写「负责日常开发与维护」或用「大幅提升」代替数字 | 负责订单查询接口性能优化工作，改了缓存逻辑，查询速度变快了很多。 | 重构高并发订单查询链路（X），引入 Redis 多级本地缓存与读写分离索引优化（Y），使核心接口 P99 延迟由 420ms 降至 38ms，大促数据库 CPU 峰值下降 54%（Z）。 |
| **STAR** | **公式**：`针对 [S/T 复杂背景与目标]，主导执行 [A 系统动作]，最终交付 [R 可验证价值]`<br/>**反模式**：背景占大半篇幅，或混用「我们团队参与」模糊个人贡献 | 参与公司跨业务线前端组件库建设，和设计师一起制定规范并推广给其他团队使用。 | 针对 6 条业务线交互碎片化与重复造轮子痛点（S/T），主导搭建基于 pnpm Monorepo 的 46 个 WCAG 无障碍组件与自动化视觉回归流水线（A），覆盖 90+ 研发成员并将新页面交付周期缩短 35%（R）。 |
| **CAR** | **公式**：`面对 [C 线上瓶颈/极端挑战]，实施 [A 根因治理与架构改造]，达成 [R 稳定性与长期收益]`<br/>**反模式**：把常规 CRUD 包装成架构攻坚，或只写修了 Bug 不写根因治理 | 解决大模型返回 JSON 经常解析报错的问题，提高了系统稳定性。 | 针对异构大模型流式输出截断与格式漂移导致生产报错的瓶颈（C），自研容错状态机解析器与 Zod 确定性归一化管线（A），将结构化输出一次解析成功率由 83.4% 提升至 99.6%（R）。 |
| **ATS 规范** | **公式**：`标准分区标题 + 原生矢量文本 + JD 核心硬技能自然融入`<br/>**反模式**：用星级进度条标精通度、导出截图 PDF、塞隐藏白字刷关键词 | 熟悉主流前端框架和工程化工具，做过相关 AI 页面。 | 精通 TypeScript 与 React 19 复杂工作台架构，具备 Vite 工程化体系、SSE 流式交互及 Zod Schema 结构化校验实战经验。 |

> **反幻觉与 3 问情景深挖**：当原句缺少真实数据时，不要让模型编造指标。在「方法论工坊」中可通过最多 3 轮情景追问补齐你的真实口述；若仍无数据，系统会强制保留 `[待补充指标: ...]` 占位块，并由 **Post-LLM Risk Guard** 自动比对数字、百分比、职级与专有名词溯源。

### 3.3 六维体检动态权重表（按 8 类求职阶段自动调整）

与固定权重不同，`src/methodology/careerProfiles.ts` 依据候选人所处求职阶段动态调节 6 个维度的评分权重（总和均为 `100%`）：

| 求职阶段 (`CareerStage`) | 默认方法论 | 推荐页数上限 | ATS 结构 | 方法论深度 | 量化密度 | 行动动词 | A4 版面 | JD 契合度 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **在校找实习** (`campus-intern`) | STAR | 1 页（104%） | 16% | 22% | 14% | 12% | 16% | 20% |
| **应届校招** (`campus-grad`) | STAR | 1 页（105%） | 15% | 22% | 16% | 12% | 15% | 20% |
| **在职看机会** (`employed-passive`) | CAR | 1 页（115%） | 12% | 26% | 25% | 15% | 10% | 12% |
| **在职积极跳槽** (`employed-active`) | XYZ | 1 页（108%） | 14% | 23% | 26% | 13% | 6% | 18% |
| **已离职 · 随时到岗** (`unemployed-immediate`) | XYZ | 1 页（108%） | 18% | 20% | 20% | 12% | 8% | 22% |
| **空窗期复出 >3 个月** (`career-gap`) | CAR | 1 页（114%） | 17% | 24% | 19% | 12% | 8% | 20% |
| **跨行 / 转岗求职** (`career-switch`) | STAR | 1 页（110%） | 15% | 20% | 18% | 12% | 10% | **25%** |
| **管理晋升 / 资深专家** (`management-upgrade`) | CAR | 1–2 页（195%） | 12% | 26% | **28%** | 14% | 6% | 14% |

---

## 四、「一母多投文档库」与「版本快照」协作指南

推荐的日常求职操作闭环：
1. **维护唯一全量母版（Master）**：把过去全部核心项目、量化成果、技术栈与英文译文完整沉淀在母版中；
2. **多 JD 批量体检与派生定向版（Tailored）**：在顶栏打开「多岗位批量体检」，一次粘贴多个目标 JD 排序评估匹配度，看到「可从母版补回」的关键词后一键创建对应定向版；
3. **跨版本 Diff 与快照兜底**：对定向版做大幅删减前，随手存一份版本快照；若母版新增了最新项目，用跨版本 Diff 选择性回合并至指定定向版。

| 维度 | 一母多投文档库（顶栏「文档库」） | 版本快照（左侧「版本历史」Tab） |
| --- | --- | --- |
| **定位** | 跨岗位的并行简历矩阵（1 母版 → N 岗位定向版） | 单份简历的纵向时间轴回滚点 |
| **本地存储键** | `rmp_doc_index_v1` + `rmp_doc_item_<id>` | `rmp_snapshots_v1` |
| **免费 / Pro 上限** | 免费 2 份（1 母版 + 1 定向版） / Pro 999 份 | 免费 2 份 / Pro 30 份 |
| **特色联动** | 支持 `parentId` 血缘追踪、跨版本 Diff、多 JD 批量队列直出 | 记录保存时间、确定性指纹与当时体检总分 |
