<div align="center">

简体中文 | [English](./README.en.md)

<p>
  <a href="https://cv-tailor.win">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./public/brand/cv-tailor-horizontal-white.svg" />
      <source media="(prefers-color-scheme: light)" srcset="./public/brand/cv-tailor-horizontal-dark.svg" />
      <img alt="CV-Tailor" src="./public/brand/cv-tailor-horizontal-dark.svg" width="320" />
    </picture>
  </a>
</p>

# CV-Tailor（简小匠）

**一份母版，面向不同岗位定制可检索的 A4 简历。**

免注册、默认只存本地浏览器的 Web 简历工作台：先用确定性规则引擎做完六维 ATS 体检与 JD 缺口分析，再按需接入你自己的大模型密钥（BYOK）做防编造改写与双语翻译，最后按真实 `210mm × 297mm` 物理标尺导出可检索矢量 PDF 与原生 OOXML `.docx`。

[![Official Site](https://img.shields.io/badge/Website-cv--tailor.win-0F172A.svg)](https://cv-tailor.win)
[![CI & Pages](https://github.com/duyunzhoudyz/CV-Tailor/actions/workflows/ci-deploy.yml/badge.svg)](https://github.com/duyunzhoudyz/CV-Tailor/actions/workflows/ci-deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node-%3E%3D22.13.0-339933.svg?logo=node.js&logoColor=white)](./.nvmrc)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg?logo=typescript&logoColor=white)](./tsconfig.json)
[![Tests](https://img.shields.io/badge/tests-940_passing-2EA043.svg)](./docs/VERIFICATION_REPORT.md)
[![Deploy](https://img.shields.io/badge/Deploy-Cloudflare_Pages_%7C_Vercel_%7C_GitHub_Pages-111827.svg)](#部署与在线体验)

[官方主站](https://cv-tailor.win) · [快速开始](#快速开始) · [应用路由](#应用路由入口) · [BYOK 协议](#byok-五大协议支持) · [Free vs Pro](#免费基础版-vs-商业增强版-pro) · [部署差异](#部署平台能力差异) · [文档导航](#项目文档导航)

</div>

---

> **先看结论**：这不是「把简历丢给 AI 重写一遍」的套壳工具。它把简历优化拆成两层——**能离线跑完的确定性规则层**（体检、缺口分析、防编造改写建议、版面引擎、导出）和**需要时才会用到的模型层**（你带自己的 Key）。没有 Key，前面那一整套照样能用；有 Key，也不会让模型凭空编造你的数字。

---

## 界面预览

| 官网首屏与实时 A4 模板切换（`#/`） | 主工作台双栏精排与物理标尺（`#/studio`） |
| :---: | :---: |
| ![官网首屏与实时 A4 模板切换](./docs/assets/landing-hero.png) | ![主工作台双栏精排与物理标尺](./docs/assets/studio-workspace.png) |
| **独立免登录 ATS 免费体检台（`#/ats`）** | **纯前端多 JD 批量队列诊断** |
| ![独立免登录 ATS 免费体检台](./docs/assets/ats-standalone.png) | ![纯前端多 JD 批量队列诊断](./docs/assets/batch-jd-queue.png) |

<!-- AD-SLOT -->
## 广告赞助

<table>
<tr>
<td width="180"><a href="https://www.16688.store/shop/SUB4AI"><img src="docs/assets/sponsors/sub4ai.png" alt="Sub4AI" width="150"></a></td>
<td><a href="https://www.16688.store/shop/SUB4AI">Sub4AI</a>：主营 AI 订阅与数字权益（主流 AI 订阅直充、AI 成品号、工具与软件权益），支持自助选购，多数商品自动发货。团队与机构采购见 <a href="https://sub4ai.com">sub4ai.com</a>，支持对公结算与开票。</td>
</tr>
<tr>
<td width="180"><a href="https://1keyapi.com"><img src="docs/assets/sponsors/1keyapi.png" alt="1KeyAPI" width="150"></a></td>
<td><a href="https://1keyapi.com">1KeyAPI</a>：稳若基建，并发无阻，专为科研评测与生产构建；一个 Key 接入国内外主流模型，兼容 OpenAI 与 Anthropic 协议，人民币按 Token 计费，支持对公转账、开具发票。中国大陆用户请按所在地法律法规与平台服务条款按需使用。</td>
</tr>
</table>
<!-- /AD-SLOT -->

---

## 这是什么，和直接让 AI 写 / 传统简历工具有什么不同

直接让 AI 写简历，问题不在「写得好不好看」，而在**你没法验证它写的每一句是不是真的**；用传统简历工具，问题不在「模板多不多」，而在**改完一份，下一个岗位还得从头再来一遍**。CV-Tailor 把这两件事拆开处理：

| 环节 | 直接让 AI 写 | 用 CV-Tailor |
|---|---|---|
| **数字与成果** | 模型会「顺手」补上看起来合理但你没做过的量化指标，事后极难逐条核对 | 单条方法论契约（XYZ / STAR / CAR）约束产出；改写建议先过**评分增益闸门**，涨分不够就不推到编辑器；`aiRiskGuard` 做跨经历数值隔离栅栏，缺数一律输出 `[待补充指标: ...]` 占位，绝不填假数 |
| **改动可追溯** | 一段对话刷新完，上一版说什么已经找不回 | 一母多投：1 份全量母版派生多个定向版，字段级 / 词级 Diff 可回合并，快照可回滚 |
| **JD 关键词** | 凭语感判断「像不像」，容易漏掉硬性技能词 | 技术词法本体 + 国内外 ATS 同义词图：`.NET`、`ASP.NET`、`C++17`、`Vue3`、`Go`、`K8s ↔ Kubernetes` 等按 exact / version-equivalent / synonym 三档命中，并区分「母版已有可零编造补回」与「真实缺口」 |
| **体检口径** | 没有稳定基准，每次结论都不一样 | 六维确定性体检（ATS 结构、方法论深度、量化密度、动词力度、A4 版面均衡、JD 契合），按 8 类求职阶段动态调权，同一份简历永远同一份结论 |
| **改完能不能看** | 改完只能整篇重排、肉眼比对 | 措辞精修（重复动词拆解、孤行裁切）+ **0 秒离线试修**：不联网、不调模型，直接给 3 条真实红绿 Diff 先看效果 |
| **投递适配** | 国内国外一版通投，字段经常对不上 | 国内（北森 / Moka / BOSS 直聘）与海外（Workday / Greenhouse / Lever）双轨 ATS 模拟器；国内校验教育四要素与全职 / 实习分离，海外校验双语 EEO 反歧视合规 |
| **排版与导出** | 导出 PDF 靠浏览器打印，页码和孤行全凭运气 | 21 套模板 + 真实 `210mm × 297mm` 物理标尺 + 单趟 `O(N)` 防断页 + `<li>` 级孤行控制，可一键压到 1 页；同时导出全彩 PDF、办公黑白激光省墨 PDF 与原生 OOXML `.docx` |
| **隐私与成本** | 简历全文上传到别人服务器，还要买额度 | 免注册、Local-First：简历数据与 API Key 都留在本地浏览器；BYOK 自带密钥，不绑定任何一家模型厂商，也没有内置免费额度 |

**可核实的证据：**

- **规则可溯源**：每条改写建议都挂在具体方法论条目上（`src/methodology/methodologyContract.ts` 是单一事实源），不是模型自由发挥。
- **有测试兜底**：仓库当前 **36 个测试文件 / 940 项单元与集成测试**，覆盖分页、导出、注入防护、存储回滚与双语链路。
- **有质量门禁**：CI 串起 7 道闸门——`npm audit --omit=dev`（当前 **0 高危漏洞**）、`typecheck`、`lint`、`docs:check`、`test`、`build`、`check:pdf-assets`。
- **能离线跑**：体检、缺口分析、离线试修、排版与导出全程不联网；断网状态下打开 `#/ats` 也能完成完整诊断。
- **局限写在明处**：见下方「能力边界」。

---

## 核心能力

- **一母多投文档库与批量 JD 队列**：维护 1 份全量母版，按目标岗位派生独立定向版，支持跨版本字段 / 词级 Diff 回合并；内置纯前端多 JD 批量体检队列（支持 `---` / `===` / `# 岗位：` 批量粘贴、随时中止与按匹配度排序），区分「母版已有可零编造补回」与「真实缺口」。
- **确定性六维 ATS 体检与独立落地页**：纯函数实时评估 ATS 结构可读性、方法论深度（XYZ / STAR / CAR）、量化指标密度、行动动词力度、A4 版面均衡度与目标 JD 契合度（按 8 类求职阶段动态调权），内置 PDF 字体 CMap 乱码自动熔断保护。体检与解析完全在浏览器本地完成，无需登录或 API Key。
- **反幻觉与防注入 BYOK 改写链路**：覆盖 5 大主流协议与 12 个开箱预设；支持最多 3 问情景深挖（两阶段 STAR / XYZ / CAR 证据槽微追问）、SSE 流式输出与中止、Post-LLM Risk Guard 数值溯源检查（缺数强制输出 `[待补充指标: ...]`）、跨经历数值隔离栅栏，以及基于单次随机 Nonce 围栏的 Prompt 注入隔离。
- **措辞精修与 0 秒离线试修**：重复动词拆解、孤行裁切、简历时间线审计与英文时态审校；离线试修不需要任何 API Key，直接产出 3 条真实红绿 Diff 供你先看再决定。
- **双轨 ATS 模拟与一键投递**：国内轨道按「教育四要素」（院校 / 学历 / 专业 / 精确年月）校验并分离全职与实习经历；海外轨道校验双语 EEO 反歧视合规与英文标题日期规范。双轨一键复制——国内给出 BOSS 直聘 120 字内零编造招呼语微摘要，海外输出纯英文、无斜杠的网申字段与项目链接。
- **一岗一包（ZIP）投递包**：一次导出原生 `.docx`、带「零幻觉证据锁收据卡」的变更回执（依据真实基线核验生成）、求职信与绑定已采纳量化句子的面试深挖弹药库。
- **真实 A4 印前排版与多格式无损导出**：内置 21 套 A4 模板（4 套 MIT 免费 + 17 套 Pro，含 5 套旗舰）、24 套色板与双字体体系（默认零外网依赖系统字体栈，可选自有 Cloudflare R2 `cn-font-split` 切片字体并具 2500ms 超时静默回退）；依托 `210mm × 297mm` 物理标尺、单趟 O(N) 防断页引擎与隔离 `<iframe>` 通道输出可检索、无水印矢量 PDF，支持全彩 PDF 与办公黑白激光省墨 PDF 双导出、一键压到 1 页，并支持原生 OOXML 三骨架 `.docx`、JSON Resume v1、Markdown 及网申字段一键复制。
- **一键隐私脱敏**：导出前抹除手机号、邮箱等敏感字段，并特别保护中国高校名与技术复合词不被误伤。
- **双语增量翻译工作台**：Block 级手动锁定、术语表保真、数值量级审计，支持整份一键英译与逐块人工修订。
- **Local-First 防丢存储与中英双语 UI**：界面支持简体中文 / English 实时切换，覆盖完整双语 UI；活跃文档采用带校验和的 `StorageEnvelope` 双槽滚动写入（主槽 + `last_good` 兜底槽 + 最多 3 份损坏冷备），证件照独立存至 IndexedDB。

---

## 快速开始

环境要求：Node.js `>=22.13.0`（仓库 `.nvmrc` 指定 22 系列）、npm `>= 10`。

```bash
git clone https://github.com/duyunzhoudyz/CV-Tailor.git && cd CV-Tailor
npm ci
npm run dev
```

启动后访问终端输出地址（默认 `http://localhost:5173`）。本地开发模式下 `vite.config.ts` 会自动挂载 `/api/byok-proxy` 与 `/api/license` 中间件，无需额外起后端服务。

**不想装环境？** 直接打开 [cv-tailor.win](https://cv-tailor.win)，或进 [`#/ats`](https://cv-tailor.win/#/ats) 白嫖一次完整六维体检——不用注册，也不用填 Key。

### 部署与在线体验

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fduyunzhoudyz%2FCV-Tailor)

- **Cloudflare Pages（`https://cv-tailor.win`）**：仓库连到 Cloudflare Pages，构建产物 `dist/`，自动应用 [`public/_headers`](./public/_headers) 的安全响应头与不可变资源缓存；可选接入 Pages Functions / Workers API 与 Cloudflare R2 切片字体。
- **Vercel（全栈）**：零配置 SPA，外加无状态 `/api/byok-proxy`（DNS 固定、防 SSRF 加固的 CORS 中转）与 `/api/license`（Upstash Redis Fail-Closed 核销 + Ed25519 设备票据）。
- **GitHub Pages（纯静态镜像）**：推送到 `main` 后在 `Settings -> Pages` 选择 **GitHub Actions**。Hash 路由开箱即用，零 404。
- 环境变量与密钥生成命令见 [`.env.example`](./.env.example) 与 [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md)。

---

## 应用路由入口

| 路由（兼容 GitHub Pages / Cloudflare / Vercel） | 用途 |
|---|---|
| `#/` | 官网首屏：交互式 A4 模板与色板实时预览、能力总览 |
| `#/studio` | 主工作台：母版编辑、定向版派生、六维体检、翻译与导出 |
| `#/ats` | 独立免登录 ATS 免费体检台：拖入 PDF / DOCX 或粘贴文本即可诊断，一键导入主工作台 |

---

## BYOK 五大协议支持

自带密钥，不绑定厂商。5 种标准协议 × 12 个开箱预设：

| 协议 ID | 适配范围 | 说明 |
|---|---|---|
| `openai-chat-completions` | OpenAI、DeepSeek、通义千问、Kimi、智谱、硅基流动、OpenRouter 等 | 覆盖面最广的标准对话协议 |
| `openai-responses` | OpenAI Responses API | 新版 Responses 端点 |
| `anthropic-messages` | Anthropic Claude 系列 | 原生 Messages 协议 |
| `ollama-chat` | 本地 Ollama | 完全离线、数据不出本机 |
| `gemini-generate-content` | Google Gemini | 原生 generateContent 协议 |

工程细节：自动剥离 ` thinking` 推理链、400 参数不兼容时自动降级重试、可选的零日志边缘代理（Vercel / Cloudflare Pages 双适配器）。密钥默认存 `sessionStorage`（会话级），关闭标签页即失效。完整清单见 [`docs/BYOK_PROVIDERS.md`](./docs/BYOK_PROVIDERS.md)。

---

## 免费基础版 vs 商业增强版 Pro

| 维度 | 免费基础版 | 商业增强版 Pro |
|---|---|---|
| 模板 | 4 套基础模板 | 21 套（含 5 套旗舰） |
| 文档数量 | 2 份（1 母版 + 1 定向版） | 无限 |
| 版本快照 | 2 份 | 30 份 |
| 单份矢量 PDF / DOCX 导出 | ✅ 永久免费、无水印 | ✅ 无水印 |
| 六维 ATS 体检、JD 缺口分析、离线试修 | ✅ 完整可用 | ✅ 完整可用 |
| 老简历解析导入 | ✅ | ✅ |
| 全篇批量改写 | — | ✅ |
| 跨版本 Diff 回合并 | — | ✅ |
| 双语翻译工作台 | — | ✅（需自备 BYOK 密钥） |
| 一岗一包投递包 / 面试弹药库 | — | ✅ |
| ATS 体检报告导出 / 自定义品牌主色 | — | ✅ |
| 定价 | ¥0 永久免费 | ¥8.8 / 月 或 ¥28.8 买断 |

免费版不是阉割的试用版：**单份简历的导出、体检、离线试修永久免费且无水印**。Pro 解锁的是「多份投递矩阵」和「模型增强链路」这类规模化能力，且模型部分仍需自备 BYOK 密钥。定价与授权细节见 [`LICENSING.md`](./LICENSING.md)。

---

## 部署平台能力差异

| 能力 | Cloudflare Pages | Vercel | GitHub Pages |
|---|---|---|---|
| 静态站点 | ✅ | ✅ | ✅ |
| `/api/byok-proxy` 中转 | 需接 Functions / Workers | ✅ 内置 | — |
| `/api/license` 核销 | 需接 Functions / Workers | ✅ 内置 | — |
| 安全响应头 | ✅ `public/_headers` | ✅ `vercel.json` | 受限 |
| R2 切片字体 | ✅ | 需自建 | 需自建 |

---

## 模板库概览（21 套）

- **4 套 MIT 免费模板**：单栏经典、双栏紧凑、学术、极简，覆盖大多数通用场景。
- **12 套 Pro 高阶模板**：按行业与职级细分（技术、产品、设计、金融、制造、医疗等）。
- **5 套 Pro 旗舰模板**：带装饰性版式与印刷级细节，适配正式投递与作品集场景。

全部模板共享 `24` 套三联色板与物理标尺分页引擎；新增模板的 4 步清单见 [`docs/TEMPLATE_AUTHORING.md`](./docs/TEMPLATE_AUTHORING.md)。

---

## 本地校验与质量门禁

```bash
npm run typecheck       # TypeScript 全量类型检查
npm run lint            # 语义色 / 密钥 / 禁中转 / PDF 资产门禁
npm run docs:check      # 文档一致性、相对链接与协议预设防漂移
npm test                # 940 项单元与集成测试
npm run build           # 生产构建
npm run check:pdf-assets # 校验 dist 内 PDF.js 资产完整性
```

CI 串联以上 7 道闸门（额外含 `npm audit --omit=dev`），任一失败即阻断部署。

---

## 能力边界

如实说明，避免误用：

- **离线 ATS 体检是确定性结构模拟**，基于公开的招聘解析规则与自建规则库，不是任何商业 ATS（北森 / Moka / Workday 等）的私有算法。它能告诉你「结构上哪里会被机器判负」，但不能保证某家厂商的最终打分。
- **不内置免费大模型额度**。所有涉及模型的增强能力都需要你自己的 API Key；没有 Key 时，规则层能力（体检、缺口分析、离线试修、排版、导出）仍然完整可用。
- **Pro 模板与部分增强能力**在官方托管站通过授权核销解锁；自部署的 MIT 版本包含全部源码，Pro 属于服务而非代码阉割。
- **不做投递代运营**。工具产出的是可审阅的候选材料，最终事实准确性仍由你本人负责。

---

## 项目文档导航

| 分类 | 文档 | 内容 |
|---|---|---|
| **上手与厂商** | [`docs/BYOK_PROVIDERS.md`](./docs/BYOK_PROVIDERS.md) | 5 大协议 × 12 个预设的配置示例、参数差异与常见报错 |
| | [`docs/FAQ.md`](./docs/FAQ.md) | 高频问题：隐私、密钥、导出格式、模板授权 |
| | [`docs/TEMPLATES_AND_METHODOLOGY.md`](./docs/TEMPLATES_AND_METHODOLOGY.md) | 21 套模板清单、六维体检口径与方法论依据 |
| **运维与扩展** | [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) | Cloudflare `cv-tailor.win`、Vercel、GitHub Pages 三平台部署与环境变量 |
| | [`docs/R2_FONT_SPLIT.md`](./docs/R2_FONT_SPLIT.md) | 可选 Cloudflare R2 + `cn-font-split` 切片字体部署与 2500ms 静默回退机制 |
| | [`docs/TEMPLATE_AUTHORING.md`](./docs/TEMPLATE_AUTHORING.md) | 新增 A4 模板 4 步清单、贡献行业词库与 JSON Resume 字段映射说明 |
| **架构与质量** | [`docs/ARCHITECTURE_AND_DECISIONS.md`](./docs/ARCHITECTURE_AND_DECISIONS.md) | 系统架构图、开源项目对标与全量架构决策记录（ADR-01 ~ ADR-11） |
| | [`docs/VERIFICATION_REPORT.md`](./docs/VERIFICATION_REPORT.md) | CI 质量门禁清单、自动化测试矩阵手册与渲染自检指南 |
| | [`docs/ROADMAP.md`](./docs/ROADMAP.md) | P0 → P3 已交付里程碑、五条产品红线与 v1.1+ 社区共建方向 |
| **合规与社区** | [`SECURITY.md`](./SECURITY.md) · [`LICENSING.md`](./LICENSING.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`CHANGELOG.md`](./CHANGELOG.md) · [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) | 安全披露与信任边界、MIT + 托管 Pro 透明声明、贡献指南、版本日志与行为准则 |

---

## 给 AI Agent / 开发者的速查

如果你是 Agent 或第一次读这个仓库的开发者，下面这几张表能省掉大半翻代码的时间。

### 仓库地图

| 路径 | 是什么 |
|---|---|
| `src/core/` | 领域核心：`resumeSchema`（数据模型与迁移）、`storageRepository`（双槽存储）、`importExport`（PDF / DOCX / JSON Resume）、`versionDiff`、`bilingualTranslator`、`jobDeliveryPack`、`appRouter`、`i18n` |
| `src/methodology/` | 规则引擎层：`resumeAuditEngine`（六维体检）、`jdGapAnalyzer`、`resumeOptimizer`、`aiRiskGuard`（数值溯源与隔离栅栏）、`methodologyContract`（方法论单一事实源）、`quantificationCoach`、`proseTightenerEngine`、`techLexicon`、`interviewPrepEngine`、`batchJdQueue` |
| `src/byok/` | 模型接入层：`byokProtocols`（5 协议定义）、`byokClient`（流式与降级）、`promptSecurity`（注入围栏）、`jsonExtractor` |
| `src/templates/` | 排版层：`templateCatalog`（21 套模板元数据）、`ResumeSheetRenderer`、`renderer/paginationEngine`、`renderer/printChannel`、`r2FontLoader`、`AtsXrayInspector` |
| `src/components/` | UI 层：编辑器、模板画廊、批量队列、翻译台、导出决策等面板 |
| `src/pages/` | 三个入口页：`LandingPage`、`StandaloneAtsPage` 与主工作台 |
| `api/` | 边缘函数：`byok-proxy`（DNS 固定中转）、`license`（Ed25519 票据核销） |
| `docs/` | 全部工程文档；`scripts/` 下是 lint 与 docs 门禁脚本 |

### 常用命令

| 命令 | 作用 |
|---|---|
| `npm run dev` | 本地开发（自动挂载 `/api/*` 中间件） |
| `npm run build` | 生产构建（`tsc -b` + `vite build`） |
| `npm test` | 全量单元与集成测试 |
| `npm run typecheck` / `npm run lint` / `npm run docs:check` | 三道静态门禁 |
| `npm run check:pdf-assets` | 校验 PDF.js 资产完整性 |

### 架构边界与安全不变量

- **渲染与计算分离**：所有评分、缺口分析与改写建议都是纯函数，可在 Node 环境直接测试，不依赖 DOM。
- **无服务端状态**：静态托管即可完整运行；`api/` 下的两个函数是无状态的，且都可缺省——缺省时前端自动降级为纯本地模式。
- **密钥边界**：BYOK 密钥默认只进 `sessionStorage`；代理层为零日志，不做任何持久化。
- **注入防护**：所有模型输入经 `promptSecurity` 清洗零宽 / 双向控制字符，并用单次随机 Nonce 围栏包裹。
- **真实性闸门**：任何进入编辑器的改写建议都必须先通过 `aiRiskGuard` 的数值溯源与 `estimatedScoreDelta` 增益闸门；缺数据一律保留 `[待补充指标: ...]` 占位。
- **存储兼容**：`StorageEnvelope` 与 `ResumeDocument` 的 schema 变更必须提供默认值与迁移函数，不允许要求用户清空浏览器数据。

### 技术栈与环境契约

| 项 | 约定 |
|---|---|
| 运行时 | Node.js `>=22.13.0`、npm `>= 10` |
| 框架 | React 19 + Vite 6 + TypeScript 5.8（`strict`） |
| 样式 | Tailwind CSS v4 + 语义色 Token（禁裸色值） |
| 校验 | Zod 4（所有外部输入先过 Schema） |
| 测试 | Vitest + Testing Library（jsdom） |
| 部署 | Cloudflare Pages / Vercel / GitHub Pages 三选一 |

---

## 关注与交流

- 遇到 Bug 或有功能建议：[提交 Issue](https://github.com/duyunzhoudyz/CV-Tailor/issues/new/choose)
- 觉得有用的话，点个 [Star](https://github.com/duyunzhoudyz/CV-Tailor/stargazers) 是最实在的支持
- 安全问题请走 [`SECURITY.md`](./SECURITY.md) 的私下披露渠道，不要开公开 Issue

---

## 作者的其他开源项目

| 项目 | 简介 |
|---|---|
| [dyz-gongwen-skills](https://github.com/duyunzhoudyz/dyz-gongwen-skills) | 公文写作 Skills：22 个 AI 公文套件，面向机关、公立医院、国企、高校、中小学与基层；只用给定素材防编造、GB/T 9704 国标排版、13 类规则机检与涉密闸门、7 种 Agent 支持、网页提示词与信创内网离线工具箱。 |
| [dyz-plain-talk-decoder](https://github.com/duyunzhoudyz/dyz-plain-talk-decoder) | 人话解码器：信息降噪与实质提炼助手。用 AI Agent 自动抓取、分类、祛魅与核查文章、通稿和视频，剥离废话与利益方滤镜，讲清事实、潜台词和建议。 |
| [dyz-med-paper-skills](https://github.com/duyunzhoudyz/dyz-med-paper-skills) | 医学论文写作 Skills：面向中国医生与医学研究生的医学论文写作 Agent Skills，32 个技能覆盖 PubMed 文献检索、统计分析、中英写作、选刊投稿与审稿修回，适用于 Claude Code、Codex。 |
| [dyz-patent-copyright-skills](https://github.com/duyunzhoudyz/dyz-patent-copyright-skills) | 专利与软著 Skills：专利、软件著作权与技术标准工作的 Agent Skills 与本地工具，只按给定材料起草和核对，产出为待专业审阅的内部候选。 |

---

## 致谢

感谢 React、Vite、Tailwind CSS、Zod、PDF.js、mammoth、JSZip、`@noble/curves` 等开源项目的作者。完整依赖清单见 [`package.json`](./package.json)，各自的许可证以对应包内声明为准。

---

## 许可证

本项目源码以 [MIT 协议](./LICENSE) 开源，可自由使用、修改与分发（含商业自部署）。官方托管站点的 Pro 订阅属独立商业服务，详见 [`LICENSING.md`](./LICENSING.md)。
