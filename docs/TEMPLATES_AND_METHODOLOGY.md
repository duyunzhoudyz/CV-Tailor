# 简历模板清单、视觉色板/字体规范与方法论指南（Templates & Methodology Guide）

本文档详细列明 **简匠（JianJiang / resumemaker-pro）** 内置的 **21 套场景化 A4 精排模板**清单（4 套免费基础版 + 17 套商业增强版 Pro，含 5 套旗舰惊艳系列）、**24 套出版级专业色板**、**8 套离线跨端系统字体栈与 5 套大师配对预设**，以及四大专业简历优化方法论规范。全部模板 ID、名称、布局变体、默认主色及色板/字体元数据严格与 `src/templates/templateCatalog.ts` 和 `src/templates/designTokens.ts` 一致。

---

## 一、21 套场景化精排模板完整清单（4 免费 + 17 Pro，含 5 套旗舰惊艳系列）

所有模板均遵循统一的 `ResumeDocument` 数据标准，**任意切换模板 100% 保留全部履历数据，不丢失任何字段**，并默认匹配该场景推荐的分区顺序；字体统一采用零外链的系统稳态中英字体栈，通过 `A4PageCanvas` 物理标尺与 `paginationEngine.ts` 防断页引擎保障屏幕与打印一致。

### 1.1 免费基础版模板（Community Edition · 4 套 · MIT 永久免费无水印）

| 模板 ID | 模板名称 | 英文代号 | 布局变体 (`layoutVariant`) | 分类 | ATS 兼容度 | 默认主色 | 目标人群与投递场景 | 排版与视觉特征 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `ats-standard` | **标准网申 · ATS 经典** | `ATS Classic` | `classic-single` | 研发/AI | 极高 | `#1E40AF` | 大厂网申 / 社招通用 | 100% 线性单栏，右侧等宽时间轴对齐 |
| `campus-scholar` | **青衿校招 · 教育置顶** | `Campus First` | `scholar-ruled` | 校招/实习 | 极高 | `#0F766E` | 应届生 / 暑期实习 / 保研 | 教育背景置顶，清晰突出 GPA 与奖项 |
| `silicon-architect` | **极客矩阵 · 基础工程** | `Engineering Matrix` | `tech-modular` | 研发/AI | 极高 | `#0F172A` | 研发工程师 / 全栈 / 算法 | 模块化方块眉标 + 技术栈标签 |
| `bilingual-modern` | **双语标准 · 国际单栏** | `Bilingual Standard` | `bilingual-dual` | 双语/外企 | 极高 | `#0369A1` | 外企 / 出海 / 跨国远程 | 简洁双语版式，兼容国际网申机筛 |

### 1.2 商业增强版高阶设计师模板（Pro Edition · 12 套 · ¥8/月 或 ¥28 永久买断）

| 模板 ID | 模板名称 | 英文代号 | 布局变体 (`layoutVariant`) | 分类 | ATS 兼容度 | 默认主色 | 目标人群与投递场景 | 排版与视觉特征 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `sidebar-ink-pro` | **墨韵侧栏 · 深蓝名片版** | `Ink Sidebar Pro` | `sidebar-ink` | 设计 | 高 | `#1E3A8A` | 设计工程 / 资深社招 / 品牌 | 58mm 深海蓝名片侧栏 + 右侧高对比叙事流（打印态跨页背景贯通） |
| `geek-sample-programmer` | **极客色带 · 大厂研发专版** | `Geek Ribbon Pro` | `geek-ribbon` | 研发/AI | 极高 | `#0F766E` | 后端 / 前端 / 移动架构 | 通栏深色标题色带 + 胶囊眉标视觉锚点 |
| `product-growth-pro` | **增长领航 · 商业双栏版** | `Growth Impact Pro` | `metric-split` | 产品/商科 | 高 | `#1D4ED8` | 商业化 PM / 增长 / 运营 | 主叙事栏 + 58mm 能力速览侧栏，指标醒目高亮 |
| `swiss-minimal` | **瑞士网格 · 国际主义版** | `Swiss Grid Pro` | `swiss-grid` | 设计 | 高 | `#334155` | UI/UX 设计 / 创意 / 咨询 | 36mm 左导索引列 + 瑞士现代排版留白网格 |
| `executive-slate-pro` | **高管战略 · 典雅衬线版** | `Executive Pro` | `executive-serif` | 管理/学术 | 极高 | `#1E293B` | 总监 / VP / 战略咨询 | 居中权威双线衬线眉栏，放大管理半径与 P&L |
| `chinese-latex-clean` | **清雅时间轨 · XeLaTeX 版** | `Timeline LaTeX Pro` | `timeline-dot` | 校招/实习 | 极高 | `#1D4ED8` | 硕博校招 / 研发 / 算法 | 左侧时间节点导轨 + 精致中文混排间距 |
| `academic-research-pro` | **学术科研 · 期刊悬挂编号** | `Academic CV Pro` | `academic-cv` | 管理/学术 | 极高 | `#7C2D12` | AI 研究员 / 博士 / 教职 | LaTeX 期刊衬线比例 + `[1][2]` 学术悬挂编号 |
| `global-bilingual-pro` | **跨国精英 · 顶栏双语版** | `Global Hybrid Pro` | `global-hybrid` | 双语/外企 | 极高 | `#0369A1` | MNC / 海外研发 / 远程 | 顶部浅色通栏名片卡 + 全篇中英双语混排调校 |
| `ai-architect-pro` | **大模型架构 · 极客矩阵版** | `AI Matrix Pro` | `ai-matrix` | 研发/AI | 极高 | `#4338CA` | AI 架构 / Agent / 算法工程 | 左侧竖标强调头 + 顶部技能矩阵胶囊带 |
| `geek-pm-classic` | **商业策略 · 浅灰双栏卡** | `Biz Card Pro` | `biz-card` | 产品/商科 | 高 | `#0F172A` | 高级产品 / 商业分析 / 运营 | 温润浅灰左栏 + 顶部核心战功摘要卡片 |
| `finance-consulting-pro` | **投行咨询 · MBB 权威版** | `MBB Finance Pro` | `mbb-classic` | 产品/商科 | 极高 | `#111827` | 金融投研 / 咨询 / 财务 | 高密度黑白细线权威表头，教育与战功并重 |
| `campus-honors-pro` | **名校管培 · 翠绿顶栏版** | `Elite Campus Pro` | `campus-accent` | 校招/实习 | 极高 | `#047857` | 管培生 / 选调 / 央国企 | 顶部翠绿饰条 + 高亮学历与荣誉聚焦栏 |

### 1.3 旗舰惊艳系列模板（Signature Pro · 5 套出版级 / 硅谷级代表作）

| 模板 ID | 模板名称 | 英文代号 | 布局变体 (`layoutVariant`) | 分类 | ATS 兼容度 | 默认主色 | 目标人群与投递场景 | 排版与视觉特征 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `editorial-monograph-pro` | **编辑部典藏 · 衬线叙事旗舰** | `Editorial Monograph` | `editorial-monograph` | 旗舰惊艳 | 极高 | `#1B365D` | 资深专家 / 品牌内容 / 学术出版 | 26pt 高对比衬线大标 + 出版双横线 + 左 26% 轻墨章节导览 |
| `deedy-modern-pro` | **现代 Deedy · 硅谷高密旗舰** | `Modern Deedy Pro` | `deedy-modern` | 旗舰惊艳 | 高 | `#0F172A` | 硅谷研发 / 全栈架构 / 顶尖校招 | 姓轻名重印刷反差 + 32%/68% 精密非对称双栏 + 等宽技术栈标 |
| `atelier-swiss-pro` | **瑞士画廊 · 建筑网格旗舰** | `Atelier Swiss Pro` | `atelier-swiss` | 旗舰惊艳 | 高 | `#334155` | 设计总监 / 产品建筑师 / 战略咨询 | 12 栏建筑级网格 + 超大淡墨序号 01–06 + 70/30 非对称名片头 |
| `executive-ivory-pro` | **典藏象牙 · 董事会战略旗舰** | `Executive Ivory Pro` | `executive-ivory` | 旗舰惊艳 | 极高 | `#7F1D1D` | VP / 总监 / 投行合伙人 / 业务一号位 | 温润象牙双线权威眉栏 + 首屏 3 列核心履历 KPI 锚点速览条 |
| `kinetic-tech-pro` | **深空微光 · 前沿 AI 旗舰** | `Kinetic Tech Pro` | `kinetic-tech` | 旗舰惊艳 | 极高 | `#1D4ED8` | AI 架构 / Agent 工程师 / 技术负责人 | 深墨渐变微光工程师横幅 + 竖向指标轴线 + 结构化技能矩阵卡 |

---

## 二、24 套出版级色板与标题 / 正文双字体体系

全部色板与字体 Token 定义于 `src/templates/designTokens.ts`，彻底摆脱外部网络字体依赖，保障离线与打印态零闪烁、零回退漂移。

### 2.1 24 套出版级专业色板（4 大语义分组 × 6 套：12 免费 + 12 Pro）

每套色板均内置精调三联 Token（`accent` 主强调色、`softBg` 印前浅底、`ink` 深墨标题色）；Pro 用户输入任意自定义 Hex 主题色时，`resolvePaletteByHex` 自动按比例混合推导高协调浅底与深墨色，异常输入安全回退至默认工程蓝 `#1E40AF`。

| 语义分组 | 适用场景 | 免费社区版色板（12 套） | 商业增强版 Pro 色板（12 套） |
| --- | --- | --- | --- |
| **商务权威** (`executive`) | 大厂社招 / 管理层 / 咨询投行 | 石墨黑 `#0F172A`、工程蓝 `#1E40AF`、皇室藏蓝 `#1B365D`、牛津酒红 `#7F1D1D` | 深邃松绿 `#14532D`、黑金炭褐 `#292524` |
| **科技工程** (`tech`) | 研发架构 / 算法 AI / 工程效能 | 深海蓝 `#0369A1`、靛蓝 `#4338CA`、青衿绿 `#0F766E`、极客青 `#0E7490` | 量子紫 `#5B21B6`、矩阵蓝灰 `#334155` |
| **莫兰迪文艺** (`editorial`) | 编辑出版 / 学术设计 / 温润高级 | 赭石棕 `#7C2D12`、莫兰迪雾蓝 `#475569` | 鼠尾草绿 `#3F6212`、陶土砖红 `#9A3412`、烟熏紫灰 `#581C87`、暖沙驼棕 `#78350F` |
| **高对比先锋** (`avantgarde`) | 旗舰吸睛 / 增长商业 / 品牌创意 | 克莱因蓝 `#1D4ED8`、翡翠祖母绿 `#047857` | 朱砂红 `#B91C1C`、琥珀深金 `#B45309`、孔雀靛青 `#155E75`、午夜绛紫 `#6D28D9` |

### 2.2 8 套离线跨端系统字体与 5 套大师级配对预设

画布支持独立设置**标题字体**与**正文字体**；`editorial-display`、`kaiti-scholar` 与 `mono-tech` 专为标题/副标设计以防止长段落正文可读性下降。

| 字体 ID | 名称 | 英文代号 | 适用槽位 (`role`) | 风格标签 | 核心说明 |
| --- | --- | --- | --- | --- | --- |
| `auto` | 跟随模板原配 | `Template Auto` | `both` | 智能推荐 | 自动匹配当前模板设计师调校的专属字体搭配 |
| `modern-sans` | 现代无衬线 | `Modern Sans` | `both` | 清晰百搭 | 苹方 / 思源黑体跨端稳态黑体栈，屏幕与 PDF 锐度最佳 |
| `classic-serif` | 权威出版衬线 | `Classic Serif` | `both` | 典雅厚重 | 思源宋 / 宋体与 Georgia 经典书刊衬线，适配管理、金融与学术 |
| `editorial-display` | 杂志高对比衬线 | `Editorial Display` | `heading` | 旗舰大标 | Didot / Baskerville 高对比笔画张力，大字号姓名与章标出众 |
| `humanist-sans` | 人文细腻黑体 | `Humanist Sans` | `both` | 温润耐读 | 冬青黑与 Helvetica Neue 人文比例，兼顾高密排版与亲和力 |
| `kaiti-scholar` | 书卷楷体 | `Kaiti Scholar` | `heading` | 文雅书卷 | 华文楷体融合经典西文衬线，适合文化、教育、学术与人文标题 |
| `neo-grotesk` | 瑞士工业无衬线 | `Neo-Grotesk` | `both` | 冷峻秩序 | 瑞士国际主义几何比例，数字与英文混排极具建筑秩序感 |
| `mono-tech` | 极客等宽 | `Mono Tech` | `heading` | 工程数据 | 工程级等宽字符节奏，突出研发副标、技术栈与量化指标 |

**5 套大师级一键配对预设（`CURATED_FONT_PAIRINGS`）**：
- **华尔街衬线配现代黑** (`wallstreet-modern`)：`classic-serif` 标题 + `modern-sans` 正文（投行咨询与资深社招黄金组合）
- **硅谷极客瑞士黑** (`silicon-swiss`)：`neo-grotesk` 标题 + `modern-sans` 正文（大厂研发与 AI 架构首选）
- **学术典雅全衬线** (`academic-serif`)：`classic-serif` 标题 + `classic-serif` 正文（硕博科研、教职与高管履历）
- **国际编辑部高对比** (`editorial-contrast`)：`editorial-display` 标题 + `humanist-sans` 正文（旗舰视觉张力）
- **书卷人文温润配** (`scholar-humanist`)：`kaiti-scholar` 标题 + `humanist-sans` 正文（文化教育与品牌创意）

---

## 三、内置四大专业简历优化方法论

**简匠（JianJiang / resumemaker-pro）** 不做泛泛的“AI 润色文字”，而是将招聘界公认的四大履历工程方法论直接编码进 **确定性体检引擎（`src/methodology/resumeAuditEngine.ts`）** 与 **BYOK 结构化改写器（`src/methodology/resumeOptimizer.ts`）**：

1. **Google XYZ 量化成果法则**
   - **标准句式**：`完成了 [X 核心产出]，通过 [Y 具体技术/业务抓手]，实现了 [Z 可度量的相对/绝对提升]`。
   - **解决痛点**：根治“负责某某系统日常开发与维护”式流水账。
2. **STAR 情境与跨团队闭环法则**
   - **标准句式**：`针对 [S/T 复杂背景与目标挑战]，主导执行 [A 系统性拆解动作]，最终交付 [R 可验证价值]`。
   - **解决痛点**：清晰界定候选人在跨部门项目或校招实习中的**独立主导贡献**，告别模糊的“我们团队参与了……”。
3. **CAR 疑难攻坚与架构破局法则**
   - **标准句式**：`面对 [Challenge 极端约束/线上瓶颈]，实施 [Action 根因治理与架构改造]，达成 [Result 稳定性与长期收益]`。
   - **解决痛点**：凸显高级工程师、架构师与业务负责人的技术深度与根因治理能力。
4. **ATS 机器解析与目标 JD 语义对齐规范**
   - **核心机制**：实时提取目标岗位 JD 硬技能词表，在独立 ATS 体检台呈现命中率、母版已有词 vs 纯缺失词分层提示与双向高亮，并检验纯矢量文本抽取顺序。
   - **3 问情景深挖、Post-LLM Risk Guard 与防注入三道铁律**：
     - 当原简历缺失具体数字或技术抓手时，支持发起最多 3 问情景深挖，无真实输入时强制保留 `[待补充指标: ...]` 占位块；
     - 所有大模型改写稿合入前经 **Post-LLM Risk Guard** 核验数字、百分比、职级与专有名词溯源，无法溯源的新增断言标红预警；
     - 外部导入的简历文本与 JD 统一经 `src/byok/promptSecurity.ts` 清洗隐形控制字符并加装随机 Nonce 围栏隔离，防止第三方文本中的恶意指令篡改改写结果。
