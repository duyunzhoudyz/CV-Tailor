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

本地优先（Local-First）Web 简历工作台 · 确定性六维 ATS 体检 · 5 协议 BYOK · 原生矢量 PDF 与 OOXML `.docx`

[![Official Site](https://img.shields.io/badge/Website-cv--tailor.win-0F172A.svg)](https://cv-tailor.win)
[![CI & Pages](https://github.com/duyunzhoudyz/CV-Tailor/actions/workflows/ci-deploy.yml/badge.svg)](https://github.com/duyunzhoudyz/CV-Tailor/actions/workflows/ci-deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node-%3E%3D22.13.0-339933.svg?logo=node.js&logoColor=white)](./.nvmrc)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg?logo=typescript&logoColor=white)](./tsconfig.json)
[![Deploy](https://img.shields.io/badge/Deploy-Cloudflare_Pages_%7C_Vercel_%7C_GitHub_Pages-111827.svg)](#部署与在线体验)

[官方主站](https://cv-tailor.win) · [快速开始](#快速开始) · [在线路由](#应用路由入口) · [BYOK 协议](#byok-五大协议支持) · [Free vs Pro](#免费基础版-vs-商业增强版-pro) · [部署差异](#部署平台能力差异) · [文档导航](#项目文档导航)

</div>

---

**CV-Tailor（简小匠）**（官网：[https://cv-tailor.win](https://cv-tailor.win)）是一个免注册、默认本地存储的纯 Web 简历工作台。它围绕「**全量母版（Master）→ 岗位定向版（Tailored）**」工作流设计：先用纯函数规则引擎完成六维 ATS 体检与 JD 缺口分析，再按需接入你自己的大模型密钥（BYOK）进行防编造改写与双语翻译，最终以真实 `210mm × 297mm` 物理标尺输出可检索矢量 PDF 与原生 OOXML Word 文档。

> **开源与商业透明声明（MIT + 官方托管 Pro）**：本仓库全部源码以 [MIT 协议](./LICENSE) 开源，支持个人自由自部署、学习与二次开发；官方托管站点的 Pro 订阅（¥8.8/月 或 ¥28.8 永久买断）对应免运维托管、授权核销与持续模板维护支持。详见 [LICENSING.md](./LICENSING.md)。

---

## 界面预览

| 官网首屏与实时 A4 模板切换（`#/`） | 主工作台双栏精排与物理标尺（`#/studio`） |
| :---: | :---: |
| ![官网首屏与实时 A4 模板切换](./docs/assets/landing-hero.png) | ![主工作台双栏精排与物理标尺](./docs/assets/studio-workspace.png) |
| **独立免登录 ATS 免费体检台（`#/ats`）** | **纯前端多 JD 批量队列诊断** |
| ![独立免登录 ATS 免费体检台](./docs/assets/ats-standalone.png) | ![纯前端多 JD 批量队列诊断](./docs/assets/batch-jd-queue.png) |

---

## 核心能力

- **一母多投文档库与批量 JD 队列**：维护 1 份全量母版，按目标岗位派生独立定向版，支持跨版本字段/词级 Diff 回合并；内置纯前端多 JD 批量体检队列（支持 `---` / `===` / `# 岗位：` 批量粘贴、随时中止与按匹配度排序），区分「母版已有可零编造补回」与「真实缺口」。
- **确定性六维 ATS 体检与独立落地页**：纯函数实时评估 ATS 结构可读性、方法论深度、量化指标密度、行动动词力度、A4 版面均衡度与目标 JD 契合度（按 8 类求职阶段动态调权），内置 PDF 字体 CMap 乱码自动熔断保护。体检与解析完全在浏览器本地完成，无需登录或 API Key。
- **反幻觉与防注入 BYOK 改写链路**：覆盖 5 大主流协议与 12 个开箱预设；支持最多 3 问情景深挖、SSE 流式输出与中止、Post-LLM Risk Guard 数值溯源检查（缺数强制输出 `[待补充指标: ...]`）、以及基于单次随机 Nonce 围栏的 Prompt 注入隔离。
- **真实 A4 印前排版与多格式无损导出**：内置 21 套 A4 模板、24 套色板与双字体体系（默认零外网依赖系统字体栈，可选自有 Cloudflare R2 `cn-font-split` 切片字体并具 2500ms 超时静默回退）；依托 `210mm × 297mm` 物理标尺、单趟 O(N) 防断页引擎与隔离 `<iframe>` 通道输出可检索、无水印矢量 PDF，并支持原生 OOXML 三骨架 `.docx`、JSON Resume v1、Markdown 及网申字段一键复制。
- **Local-First 防丢存储与中英双语 UI**：界面支持简体中文 / English 实时切换；活跃文档采用带校验和的 `StorageEnvelope` 双槽滚动写入（主槽 + `last_good` 兜底槽 + 最多 3 份损坏冷备），证件照独立存至 IndexedDB。

---

## 快速开始

环境要求：Node.js `>=22.13.0`（仓库 `.nvmrc` 指定 22 系列）、npm `>= 10`。

```bash
git clone https://github.com/duyunzhoudyz/CV-Tailor.git && cd CV-Tailor
npm ci
npm run dev
```

启动后访问终端输出地址（默认 `http://localhost:5173`）。本地开发模式下 `vite.config.ts` 会自动挂载 `/api/byok-proxy` 与 `/api/license` 中间件，无需额外起后端服务。

### 部署与在线体验

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fduyunzhoudyz%2FCV-Tailor)

- **Cloudflare Pages 官方主站（`https://cv-tailor.win`）**：连接仓库构建 `dist/`，自动应用 [`public/_headers`](./public/_headers) 安全响应头与静态长期缓存，并可按需配合 Cloudflare Pages Functions / Workers 与 Cloudflare R2 切片字体联动。
- **Vercel 全栈部署**：导入仓库即可开箱构建完整功能（含 `/api/byok-proxy` 无日志中继与 `/api/license` 核销接口）。
- **GitHub Pages 静态镜像**：推送 `main` 分支并在仓库 `Settings -> Pages` 选择 **GitHub Actions**，自动发布纯静态镜像（采用 Hash 路由，零 404）。
- 详细环境变量、Cloudflare `cv-tailor.win` 接入与密钥配置见 [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) 与 [`.env.example`](./.env.example)。

---

## 应用路由入口

前端路由（`src/core/appRouter.ts`）同时兼容 Cloudflare Pages / Vercel 路径重写与 GitHub Pages 子路径 Hash 访问：

| 入口路径（Hash） | Cloudflare / Vercel 兼容路径 | 用途说明 | 是否需要登录 / Key |
| --- | --- | --- | --- |
| `#/` | `/` | 官网 Landing Page，含实时 A4 模板交互预览、能力总览与场景示例直达 | 免登录 / 无需 Key |
| `#/studio` | `/studio` | 主工作台：双栏编辑、一母多投文档库、多 JD 批量队列、BYOK 精修、A4 印前与导出 | 免登录（AI 精修需自带 Key） |
| `#/ats` | `/ats` | 独立 ATS 免费体检台：拖入 PDF/DOCX 或粘贴文本即可获取六维体检、CMap 检测并一键导入工作台 | 免登录 / 无需 Key |

---

## BYOK 五大协议支持

CV-Tailor 不内置平台模型私钥、不经中间商加价。客户端支持以下 5 种标准协议（兼容旧配置别名 `openai-compatible` / `ollama` 自动迁移），内置 **12 个国内外与本地模型预设**：

| 协议 ID（`src/byok/byokProtocols.ts`） | 端点路径 | 鉴权方式 | 典型适配服务 |
| --- | --- | --- | --- |
| `openai-chat-completions` | `/chat/completions` | `Authorization: Bearer` | DeepSeek、通义千问、Kimi、智谱 GLM、MiniMax、硅基流动、OpenAI、自定义兼容网关 |
| `openai-responses` | `/responses` | `Authorization: Bearer` | OpenAI Responses API（`gpt-4.1` / `o4-mini` 等） |
| `anthropic-messages` | `/messages` | `x-api-key` + `anthropic-version` | Anthropic Claude 官方接口（支持浏览器直连与代理回退） |
| `ollama-chat` | `/api/chat` | 本地免鉴权 | 本地 Ollama 离线推理（`http://localhost:11434`，支持 NDJSON 流式） |
| `gemini-generate-content` | `/v1beta/models/{model}:generateContent` | `x-goog-api-key` | Google Gemini 原生多模态接口（流式走 `:streamGenerateContent?alt=sse`） |

完整 12 预设端点表、Ollama 各平台 `OLLAMA_ORIGINS=*` 配置、视觉探测与推理模型参数适配见 [`docs/BYOK_PROVIDERS.md`](./docs/BYOK_PROVIDERS.md)。

---

## 免费基础版 vs 商业增强版 Pro

全仓源码采用 MIT 许可证开源（详见 [LICENSING.md](./LICENSING.md)）。在官方托管环境中，免费基础版与商业增强版 Pro 边界清晰：

| 能力维度 | 免费基础版（¥0 永久免费） | 商业增强版 Pro（¥8.8/月 或 ¥28.8 永久买断） |
| --- | --- | --- |
| **A4 精排模板** | 4 套基础模板无水印导出；**支持在画廊实时试穿预览全部 17 套 Pro 模板** | 解锁全部 21 套模板（含 5 套旗舰系列）无水印导出 |
| **色板与双字体** | 12 套精选色板 + 全部离线双字体与 5 套配对 + 可选 R2 切片字体 | 全部 24 套色板 + 自定义 Hex 品牌主色自动推导 |
| **一母多投文档库** | 2 份文档（1 母版 + 1 岗位定向版） | 无限岗位定向版（上限 999）+ 跨版本字段/词级 Diff 合并 |
| **版本快照** | 2 份历史快照回滚 | 30 份历史快照回滚 |
| **确定性 ATS 体检与批量 JD** | 完整 6 维体检、独立 `#/ats` 页面、PDF CMap 熔断、多 JD 批量队列诊断 | 同左 + ATS X-Ray 诊断报告导出 |
| **BYOK AI 精修与双语** | 单条经历 BYOK 改写、3 问情景深挖、Risk Guard 溯源核验 | 整份协同 Diff 批量精修、整份一键英译 + Block 级手修与英文版派生、岗位面试弹药库 |
| **无损导出** | 无水印矢量 PDF、原生 OOXML `.docx`、JSON Resume、Markdown、网申一键复制 | 同左（含全量模板与脱敏导出） |

> **两种体验路径区分**：
> - **生产站点普通用户**：无需激活即可在模板画廊直接点击任意 Pro 模板**实时试穿预览**，确认版式效果后再按需激活单次卡密（导出时若未解锁 Pro 将提示切换或回退至免费模板）。
> - **本地开发评估人员**：在 `npm run dev` 开发环境中，「版本与权益」弹窗会额外展示「预览体验开关」与本地演示码入口（`RMP-PRO-2026-OPEN`）；该入口在生产构建中默认彻底关闭。

---

## 部署平台能力差异

| 能力项 | Cloudflare Pages（`cv-tailor.win`） | Vercel 全栈部署 | GitHub Pages 纯静态镜像 |
| --- | --- | --- | --- |
| 官网 `#/`、主工作台 `#/studio`、独立 `#/ats` 体检 | 完整支持（Path 与 Hash 双兼容） | 完整支持（Path 与 Hash 双兼容） | 完整支持（自动 Hash 路由，零 404） |
| 确定性六维体检、PDF/DOCX 导入、CMap 熔断、多 JD 批量队列 | 完整支持（纯前端执行） | 完整支持（纯前端执行） | 完整支持（纯前端执行） |
| 无水印矢量 PDF、原生 OOXML `.docx`、JSON / Markdown 导出 | 完整支持 | 完整支持 | 完整支持 |
| 浏览器支持 CORS 直连的 BYOK 厂商与本地 Ollama | 完整支持 | 完整支持 | 完整支持 |
| `/api/byok-proxy`（跨域模型无日志 SSRF 防护中继） | 需搭配 Cloudflare Pages Functions / Workers 或反向代理 | **开箱支持**（DNS 固定 + Origin 校验 + 限流） | 不可用（纯静态无 Serverless 函数） |
| `/api/license`（Pro 卡密单次核销、设备绑定与换机迁移） | 需搭配 Workers / Functions 或绑定后端 API 路由 | **开箱支持**（需配置 Upstash Redis + 密钥） | 不可用（仅运行社区免费版能力） |
| `CSP` / `HSTS` / `X-Frame-Options` 安全响应头 | 自动下发（见 [`public/_headers`](./public/_headers)） | 自动下发（见 `vercel.json`） | 由 GitHub Pages 默认响应头托管 |

---

## 模板库概览（21 套）

为避免文档多处维护造成漂移，全部 21 套模板（4 套免费 + 12 套 Pro 高阶 + 5 套 Pro 旗舰）的完整 ID、布局变体、默认主色及 24 色板/双字体规范，均以 [`docs/TEMPLATES_AND_METHODOLOGY.md`](./docs/TEMPLATES_AND_METHODOLOGY.md) 和源码 [`src/templates/templateCatalog.ts`](./src/templates/templateCatalog.ts) 为唯一事实源，并由 `npm run docs:check` 在 CI 中持续校验。

| 模板分类 | 数量（免费 / Pro） | 代表模板与典型场景 |
| --- | --- | --- |
| **研发 / AI 工程** | 4（2 / 2） | `ats-standard`、`silicon-architect`、`geek-sample-programmer`、`ai-architect-pro`（大厂研发、架构与算法） |
| **校招 / 实习** | 3（1 / 2） | `campus-scholar`、`chinese-latex-clean`、`campus-honors-pro`（教育置顶、硕博校招、管培选调） |
| **双语 / 外企** | 2（1 / 1） | `bilingual-modern`、`global-bilingual-pro`（出海、MNC、跨国远程） |
| **产品 / 商科 / 投行** | 3（0 / 3） | `product-growth-pro`、`geek-pm-classic`、`finance-consulting-pro`（增长 PM、商业分析、MBB 咨询与金融） |
| **设计 / 创意** | 2（0 / 2） | `sidebar-ink-pro`、`swiss-minimal`（设计工程、UI/UX、品牌创意） |
| **管理 / 学术** | 2（0 / 2） | `executive-slate-pro`、`academic-research-pro`（总监/VP、博士科研与教职） |
| **旗舰系列（Signature）** | 5（0 / 5） | `editorial-monograph-pro`、`deedy-modern-pro`、`atelier-swiss-pro`、`executive-ivory-pro`、`kinetic-tech-pro` |

---

## 本地校验与质量门禁

```bash
npm run typecheck        # TypeScript 全量严格类型检查（覆盖 src/、api/、vite.config.ts）
npm run lint             # 静态规范检查（BoardUI 语义色、敏感密钥、禁用中转与调试残留）
npm run docs:check       # 文档防漂移校验（21 模板、5 协议/12 预设、环境变量与链接一致性）
npm test                 # Vitest 自动化测试套件（完整矩阵见 docs/VERIFICATION_REPORT.md）
npm run build            # 生产静态构建（含 pdfjs CMap 与标准字体拷贝）
npm run check:pdf-assets # 校验 dist/pdfjs 资产完整性
```

---

## 项目文档导航

| 分层 | 文档 | 核心内容 |
| --- | --- | --- |
| **上手与配置** | [`docs/BYOK_PROVIDERS.md`](./docs/BYOK_PROVIDERS.md) | 5 大协议规范、12 预设端点表、Ollama 跨域配置、视觉探测与报错排查 |
| | [`docs/TEMPLATES_AND_METHODOLOGY.md`](./docs/TEMPLATES_AND_METHODOLOGY.md) | 21 模板清单（SSOT）、24 色板/双字体规范、四大方法论决策树与 6 维动态权重 |
| | [`docs/FAQ.md`](./docs/FAQ.md) | 部署差异、试穿预览、文档库 vs 快照、CMap 熔断、打印设置与数据恢复 |
| **部署与扩展** | [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) | Cloudflare Pages (`cv-tailor.win`) / Vercel / GitHub Pages 部署、安全清单、环境变量与 Ed25519 发卡运维 |
| | [`docs/R2_FONT_SPLIT.md`](./docs/R2_FONT_SPLIT.md) | 可选 Cloudflare R2 + `cn-font-split` 切片字体部署与 2500ms 静默回退机制 |
| | [`docs/TEMPLATE_AUTHORING.md`](./docs/TEMPLATE_AUTHORING.md) | 新增 A4 模板 4 步清单、贡献行业词库与 JSON Resume 字段映射说明 |
| **架构与质量** | [`docs/ARCHITECTURE_AND_DECISIONS.md`](./docs/ARCHITECTURE_AND_DECISIONS.md) | 系统架构图、开源项目对标与全量架构决策记录（ADR-01 ~ ADR-11） |
| | [`docs/VERIFICATION_REPORT.md`](./docs/VERIFICATION_REPORT.md) | CI 质量门禁清单、自动化测试矩阵手册与渲染自检指南 |
| | [`docs/ROADMAP.md`](./docs/ROADMAP.md) | P0 → P3 已交付里程碑、五条产品红线与 v1.1+ 社区共建方向 |
| **合规与社区** | [`SECURITY.md`](./SECURITY.md) · [`LICENSING.md`](./LICENSING.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`CHANGELOG.md`](./CHANGELOG.md) · [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) | 安全披露与信任边界、MIT + 托管 Pro 透明声明、贡献指南、版本日志与行为准则 |
