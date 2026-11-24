# 简匠（JianJiang / resumemaker-pro）

> **一母多投的岗位定制与面试弹药中枢 · 方法论驱动 · 模型无关 BYOK · ISO A4 印前精排**

**简匠（JianJiang / resumemaker-pro）** 是一款围绕**「一母多投的岗位定制与面试弹药中枢」**定位打造的 **Local-First 纯 Web SPA + 轻量 Vercel Serverless** 专业简历工作台。它融合了 **STAR / Google XYZ / CAR / ATS 语义对齐**四大专业简历方法论，内置 **100% 确定性的六维健康度体检引擎**、**21 套高精度 A4 场景化模板库（4 套免费基础版 + 17 套商业增强版 Pro，含 5 套旗舰惊艳系列）**与 **24 套出版级色板 / 标题与正文双字体独立切换体系**，采用纯粹的 **BYOK（自带 API Key）** 架构，原生兼容 **GitHub Pages** 与 **Vercel** 部署。

---

## 核心特性一览

1. **聚焦「一母多投的岗位定制与面试弹药中枢」（严控边界）**
   - **老简历 × JD 联合初诊**：导入 PDF / DOCX / JSON 老简历时可同步粘贴目标 JD，一次性产出硬技能命中/缺口、经历相关度排序与优先精修清单；内置 **PDF 乱码 CMap 自动熔断检测**，识别异常字形或缺失 CMap 时主动阻断脏数据污染母版。
   - **一母多投文档库与跨版本 Diff**：围绕「1 份全量母版（Master）→ N 份岗位定向版（Tailored）」组织多文档库，免费版支持 2 份（1 母版 + 1 定向版），Pro 解锁无限岗位派生版与字段级/词级跨版本 Diff 合并。
   - **整份一键英译 + Block 级增量手修与独立英文版派生**：支持整份简历一键专业英译，按单段/单条 Block 独立重译或人工增量微调，不覆盖已确认段落，并可一键派生独立英文版文档纳入多文档库管理。
   - **3 问情景深挖 + Post-LLM Risk Guard + SSE 流式 + Pro 面试弹药库**：针对缺失量化或薄弱表述发起最多 3 问高信息密度情景深挖，全程 **SSE 流式响应**并支持随时中止；生成结果经 **Post-LLM Risk Guard 反幻觉风控层**自动比对数字、百分比与实体溯源；Pro 同步基于当前定向简历与目标 JD 生成专属 **面试弹药库**（高频深挖追问、答题骨架与防御话术）。
   - **坚守产品红线**：不做小程序/原生 App，不做重后端账号数据库，不掺杂职位爬虫、岗位猎手推荐、自动群发海投机器人或求职社区等边缘功能。
2. **视觉审美体系：21 套模板 × 24 套出版色板 × 双字体独立切换**
   - **21 套精选 A4 精排模板**：涵盖 **4 套免费基础版**与 **17 套商业增强版 Pro**（其中包含 **5 套旗舰惊艳系列**：编辑部典藏、现代 Deedy、瑞士画廊、典藏象牙、深空微光），切换模板 100% 无损保留全部字段。
   - **24 套出版级色板**：按「商务权威 / 科技工程 / 莫兰迪文艺 / 高对比先锋」4 大语义分组提供 24 套（12 免费 + 12 Pro）经印前校准的 `accent / softBg / ink` 三联色板，Pro 另支持自定义 Hex 自动推导协调浅底与深墨色。
   - **标题 / 正文双字体独立切换**：彻底移除外部 Google Fonts 依赖，内置 **8 套 100% 离线跨端稳态系统字体栈**与 **5 套大师级字体配对预设**，支持标题与正文字体独立配置，在离线与弱网环境下屏幕预览与导出完全一致。
3. **输出质量稳定、相同输入结构 100% 可复现**
   - **确定性规则体检与独立 ATS 体检台**：六维评分（ATS 解析完整度、STAR/XYZ 结构深度、量化指标密度、行动动词力度、A4 版面均衡度、目标 JD 契合度）由纯函数驱动，配合独立 ATS 体检台与 JD 双向高亮，相同简历输入在任何时间得分恒定一致。
   - **可复现 BYOK 改写管道**：常规模型固定 `temperature: 0`、`top_p: 1` 与内容指纹派生整型 `seed`（推理模型自动适配），配合 Zod 严格 JSON Schema 校验、Post-LLM Risk Guard 与标点/日期归一化器。
   - **反幻觉与防 Prompt 注入护栏**：原句缺失具体数据时强制生成 `[待补充指标: ...]` 醒目占位提示，严禁大模型凭空编造业绩数字；外部导入的简历与 JD 经 `promptSecurity.ts` 剥离零宽/双向控制字符并封装在单次随机 Nonce 围栏（`<untrusted_*_${nonce}>`）内，阻断提示词注入。
4. **模型无关强制 BYOK（8 个国内/国际预设 + 无日志 SSRF 代理）**
   - 统一支持 **`openai-compatible` 与 `ollama`** 两类协议，内置 **8 个开箱即用预设**：**DeepSeek 深度求索、阿里云百炼 · 通义千问、月之暗面 · Kimi、智谱清言 · GLM、MiniMax 稀宇科技、硅基流动 · SiliconFlow、OpenAI 兼容网关、Ollama 本地模型**。
   - 默认浏览器直连模型端点；遇海外或自定义中转网关跨域拦截时，自动回退至同源无日志 Serverless 代理 `/api/byok-proxy`（仅放行 `/models`、`/chat/completions`、`/api/tags`，全量拦截 IPv4/IPv6/云元数据 SSRF 与 3xx 重定向，绝不记录 Key 或正文）。
   - 支持「仅当前标签页会话保存（`sessionStorage`）」与「本机持久化保存（`localStorage`）」，随时一键销毁密钥。
5. **Local-First 防丢存储与 Open-Core 双轨架构**
   - **双槽防丢与冷备恢复**：`storageRepository.ts` 为活跃简历引入带校验和的版本化信封与双槽滚动写入（主槽 `rmp_active_resume_v1` + 兜底槽 `rmp_active_resume_last_good_v1`），损坏时先冷备原始文本（最多保留 3 份）再回滚至最后完好版本；支持多文档母版/定向版索引与 IndexedDB 证件照本地存储。
   - **免费基础版（MIT 开源 / ¥0 永久免费）**：开放完整 6 维体检、老简历×JD 联合初诊、方法论三步填空工坊、单条经历 BYOK 改写与 3 问情景深挖、**4 套基础场景模板**、12 套社区出版色板、独立 ATS 体检台、**免费 2 份文档（1 母版 + 1 定向版）**、2 份版本快照，以及 **100% 无水印**矢量 PDF / 原生 OOXML `.docx` / JSON Resume / Markdown 导出与网申字段一键复制。
   - **商业增强版 Pro（¥8/月 或 ¥28 永久买断）**：解锁 **全部 21 套模板（17 套 Pro 含 5 套旗舰惊艳系列）**、**无限岗位派生版 + 跨版本 Diff**、**Pro 面试弹药库**、整份协同 Diff 批量精修、整份一键英译与 Block 级增量手修/独立英文版派生、12 套高阶出版色板与自定义品牌主色、ATS X-Ray 导出报告及最多 30 份版本快照。授权接口 `/api/license` 强制 Upstash Redis 持久化存储（fail-closed）与 7 天有效期 Ed25519（兼容 HS256）设备绑定票据，支持单次核销与防共享换机迁移。
6. **ISO 216 A4 印前精排、原生 OOXML 三骨架 DOCX 与网申一键复制**
   - `A4PageCanvas` 内置不可见 `210mm × 297mm` 物理标尺实测当前设备真实 `pxPerMm` 与页高，配合 `paginationEngine.ts` 单趟 O(N) 防断页推挤算法与实时物理页缝线，杜绝标题孤悬页底与条目腰斩；支持证件照裁剪、模块拖拽重排与画布双向点击定位。
   - `printChannel.ts` 通过隐藏隔离 `<iframe>` 清洗隐患空白字符、注入精确 `@page { size: 210mm 297mm; margin: 0 }` 与侧栏跨页贯通背景层，直出 **100% 纯矢量、ATS 可检索复制**的高清 PDF。
   - **原生 OOXML 三骨架 DOCX 导出 + 网申字段一键复制**：基于原生 WordprocessingML 直出三类版式骨架的可编辑 `.docx`（保留页边距、右对齐制表位时间轴与防断页属性），并提供面向北森/Moka/牛客等网申系统的单字段/整模块纯文本一键复制面板。

---

## 对标 GitHub 优秀开源项目的借鉴与差异

详细分析见 [`docs/ARCHITECTURE_AND_DECISIONS.md`](./docs/ARCHITECTURE_AND_DECISIONS.md)：

- **借鉴 Reactive Resume (`reactive-resume`)**：单源结构化 JSON Schema、切换模板零数据丢失、JSON Resume 开放标准无损导入导出、无水印良心导出。**差异**：去除重型 PostgreSQL/MinIO 后端与求职看板，改为 Local-First 纯前端静态架构 + 轻量无状态 API，原生支持 GitHub Pages 与 Vercel。
- **重点借鉴 Resume Matcher (`srbhr/Resume-Matcher`)**：核心方向最接近的标杆项目，重点参考其「母版简历 → 目标 JD 定向裁剪」主链路、纯代码确定性 ATS 评分、JD 并排双向关键词高亮、区分「母版已有词 vs 纯缺失词」的零幻觉缺口提示，以及瑞士网格/工程向模板体系。**差异**：不依赖本地 Python FastAPI / Playwright / Docker 后端，纯前端零安装实时完成诊断，并叠加四大方法论诊室、词级 Diff 审阅与浏览器直连 BYOK。
- **借鉴 OpenResume (`xitanggg/open-resume`)**：本地隐私优先与 ATS 解析可读性校验，内置 **独立 ATS 体检台与解析透视图（Parser X-Ray）**。**差异**：从单一美式模板升级为中英双语境 **21 套场景模板（含 5 套旗舰惊艳系列）**、24 套出版色板与方法论教练体系。
- **借鉴 RenderCV (`rendercv/rendercv`)**：毫米级右侧时间轴对齐与防跨页孤行截断。**差异**：无需编写命令行 YAML/Typst，在网页端通过真实物理标尺与单趟防断页引擎实现所见即所得。

---

## 模板库速览（共 21 套：4 免费 + 17 Pro，含 5 套旗舰惊艳系列）

完整说明、24 色板/双字体规格与方法论手册见 [`docs/TEMPLATES_AND_METHODOLOGY.md`](./docs/TEMPLATES_AND_METHODOLOGY.md)，全部元数据以 `src/templates/templateCatalog.ts` 为准：

| 版本层级 | 模板名称 | 模板 ID | 分类 | 核心适用场景 |
| --- | --- | --- | --- | --- |
| 免费基础版 | 标准网申 · ATS 经典 | `ats-standard` | 研发/AI | 大厂网申 / 社招通用 |
| 免费基础版 | 青衿校招 · 教育置顶 | `campus-scholar` | 校招/实习 | 应届生 / 暑期实习 / 保研 |
| 免费基础版 | 极客矩阵 · 基础工程 | `silicon-architect` | 研发/AI | 研发工程师 / 全栈 / 算法 |
| 免费基础版 | 双语标准 · 国际单栏 | `bilingual-modern` | 双语/外企 | 外企 / 出海 / 跨国远程 |
| 商业增强版 Pro | 墨韵侧栏 · 深蓝名片版 | `sidebar-ink-pro` | 设计 | 设计工程 / 资深社招 / 品牌 |
| 商业增强版 Pro | 极客色带 · 大厂研发专版 | `geek-sample-programmer` | 研发/AI | 后端 / 前端 / 移动架构 |
| 商业增强版 Pro | 增长领航 · 商业双栏版 | `product-growth-pro` | 产品/商科 | 商业化 PM / 增长 / 运营 |
| 商业增强版 Pro | 瑞士网格 · 国际主义版 | `swiss-minimal` | 设计 | UI/UX 设计 / 创意 / 咨询 |
| 商业增强版 Pro | 高管战略 · 典雅衬线版 | `executive-slate-pro` | 管理/学术 | 总监 / VP / 战略咨询 |
| 商业增强版 Pro | 清雅时间轨 · XeLaTeX 版 | `chinese-latex-clean` | 校招/实习 | 硕博校招 / 研发 / 算法 |
| 商业增强版 Pro | 学术科研 · 期刊悬挂编号 | `academic-research-pro` | 管理/学术 | AI 研究员 / 博士 / 教职 |
| 商业增强版 Pro | 跨国精英 · 顶栏双语版 | `global-bilingual-pro` | 双语/外企 | MNC / 海外研发 / 远程 |
| 商业增强版 Pro | 大模型架构 · 极客矩阵版 | `ai-architect-pro` | 研发/AI | AI 架构 / Agent / 算法工程 |
| 商业增强版 Pro | 商业策略 · 浅灰双栏卡 | `geek-pm-classic` | 产品/商科 | 高级产品 / 商业分析 / 运营 |
| 商业增强版 Pro | 投行咨询 · MBB 权威版 | `finance-consulting-pro` | 产品/商科 | 金融投研 / 咨询 / 财务 |
| 商业增强版 Pro | 名校管培 · 翠绿顶栏版 | `campus-honors-pro` | 校招/实习 | 管培生 / 选调 / 央国企 |
| 旗舰惊艳 Pro | 编辑部典藏 · 衬线叙事旗舰 | `editorial-monograph-pro` | 旗舰惊艳 | 资深专家 / 品牌内容 / 学术出版 |
| 旗舰惊艳 Pro | 现代 Deedy · 硅谷高密旗舰 | `deedy-modern-pro` | 旗舰惊艳 | 硅谷研发 / 全栈架构 / 顶尖校招 |
| 旗舰惊艳 Pro | 瑞士画廊 · 建筑网格旗舰 | `atelier-swiss-pro` | 旗舰惊艳 | 设计总监 / 产品建筑师 / 战略咨询 |
| 旗舰惊艳 Pro | 典藏象牙 · 董事会战略旗舰 | `executive-ivory-pro` | 旗舰惊艳 | VP / 总监 / 投行合伙人 / 业务一号位 |
| 旗舰惊艳 Pro | 深空微光 · 前沿 AI 旗舰 | `kinetic-tech-pro` | 旗舰惊艳 | AI 架构 / Agent 工程师 / 技术负责人 |

---

## 快速开始（本地运行、测试与构建）

### 1. 环境要求
- Node.js `>= 20`（推荐 `v22` 或 `v24`）
- npm `>= 10`

### 2. 安装与启动开发工作台
```bash
npm install
npm run dev
```
打开浏览器访问终端输出的本地地址（默认 `http://localhost:5173`）即可进入工作台。

### 3. 运行类型检查、自动化测试与生产构建
```bash
# TypeScript 全量严格类型检查
npm run typecheck

# 运行 Vitest 全量自动化测试（14 套件 / 149 用例，覆盖安全红线、防丢存储、模板/色板/字体、工作流、OOXML 导出与 UI 集成）
npm test

# 构建可部署静态产物至 dist/
npm run build

# 本地预览生产构建产物
npm run preview
```

---

## 使用指南

1. **老简历 × JD 联合初诊或新建母版**：通过顶部「场景示例」切换社招研发、应届校招或商业化产品经理样例，或导入 PDF / DOCX / `JSON Resume` / 简匠 JSON 文件并同步粘贴目标 JD；若旧 PDF 命中 CMap 乱码熔断阈值，系统会自动提示安全替代方案。
2. **一母多投定向定制与跨版本 Diff**：将完整履历沉淀为母版（Master），按目标岗位派生定向版（Tailored），在独立 ATS 体检台查看 6 维评分与 JD 双向高亮缺口；Pro 用户可无限派生定向版并执行跨版本 Diff 合并。
3. **配置 BYOK 模型、3 问深挖与双语英译**：打开「模型配置」，从 DeepSeek、通义千问、Kimi、智谱 GLM、MiniMax、硅基流动、OpenAI 兼容网关或本地 Ollama 中任选预设填入个人 API Key。支持 SSE 流式单条精修、3 问情景深挖（自动经过 Post-LLM Risk Guard 核验）、整份一键英译 + Block 级增量手修及独立英文版派生；Pro 还可一键生成该岗位专属面试弹药库。
4. **视觉精调与 Pro 体验**：自由切换 21 套模板（含 5 套旗舰惊艳系列）、24 套出版色板及标题/正文双字体组合；在开发/测试环境可通过「评审预览开关」（或演示码 `RMP-PRO-2026-OPEN`）体验全部 Pro 能力，生产环境使用官方签发一次性卡密联网核销。
5. **印前检查、多格式导出与网申复制**：查看右侧 A4 物理标尺测得的真实页数、填充率与分页虚线，经隔离打印通道输出 100% 矢量可检索 PDF，或导出原生 OOXML 三骨架 `.docx`；投递国内网申系统时可直接打开「网申字段一键复制」面板免错行填报。

---

## 部署指南（Vercel 与 GitHub Pages）

- **部署至 Vercel（完整功能，含 `/api/byok-proxy` 与 `/api/license`）**：仓库根目录已内置 [`vercel.json`](./vercel.json)，在 Vercel 导入仓库即可自动构建。启用正式 Pro 授权服务需配置环境变量 `LICENSE_SIGNING_SECRET`、`UPSTASH_REDIS_REST_URL`、`UPSTASH_REDIS_REST_TOKEN`（推荐额外配置 `LICENSE_ED25519_PRIVATE_KEY` 与 `LICENSE_ED25519_PUBLIC_KEY` 以签发 Ed25519 7 天离线票据；未配置时接口按 fail-closed 原则返回 `500`/`503`）。
- **部署至 GitHub Pages（纯静态版）**：仓库已内置 [`.github/workflows/ci-deploy.yml`](./.github/workflows/ci-deploy.yml)。推送到 `main` 分支并在 `Settings -> Pages -> Source` 选择 **GitHub Actions**，流水线将自动完成类型检查、单测、相对路径打包并发布上线（纯静态部署下支持浏览器直连的 BYOK 端点与全部本地体检/排版导出能力）。

---

## 项目文档索引

- [`docs/ARCHITECTURE_AND_DECISIONS.md`](./docs/ARCHITECTURE_AND_DECISIONS.md) — 产品定位、开源项目对标拆解与架构决策记录（ADR）
- [`docs/TEMPLATES_AND_METHODOLOGY.md`](./docs/TEMPLATES_AND_METHODOLOGY.md) — 21 套模板完整清单（含 5 套旗舰）、24 色板与双字体规范及四大优化方法论
- [`docs/ROADMAP.md`](./docs/ROADMAP.md) — P0 → P1-A → P1-B → P2 已交付里程碑、P3 远期可选演进与 5 条不碰红线
- [`docs/VERIFICATION_REPORT.md`](./docs/VERIFICATION_REPORT.md) — P0 → P1-A → P1-B → P2 四轮里程碑全量验收轨迹与门禁记录
- [`LICENSE`](./LICENSE) — MIT 开源许可证
