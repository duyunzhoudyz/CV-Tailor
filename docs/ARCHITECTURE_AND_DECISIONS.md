[← 返回首页](../README.md) · [English](../README.en.md) · [BYOK 接入](./BYOK_PROVIDERS.md) · [模板与方法论](./TEMPLATES_AND_METHODOLOGY.md) · [部署指南](./DEPLOYMENT.md) · [路线图](./ROADMAP.md)

# 架构设计与关键决策记录（Architecture & ADR）

本文档记录 **CV-Tailor（简小匠）**（官网：[https://cv-tailor.win](https://cv-tailor.win)）的产品定位、系统分层架构、开源项目对标拆解，以及覆盖 **P0 → P3** 的完整工程架构决策记录（ADR-01 ~ ADR-11）。

---

## 一、产品定位与系统架构总览

### 1.1 核心定位
**CV-Tailor（简小匠）** 是一个 **Local-First 纯 Web SPA + 轻量无状态边缘/Serverless** 专业简历工作台，同时兼容 **Cloudflare Pages（`cv-tailor.win`）**、**Vercel 全栈部署**与 **GitHub Pages 纯静态镜像**三种部署形态，围绕「**一份全量母版（Master）→ 多份岗位定向版（Tailored）→ 可检索 A4 导出与面试准备**」构建闭环：

- **三入口双兼容路由（`src/core/appRouter.ts`）**：官网 Landing Page（`#/`）、主工作台（`#/studio`）与独立免登录 ATS 免费体检台（`#/ats`），支持中英双语 UI（`src/core/i18n.tsx`）；
- **确定性六维体检引擎**：纯函数词法与结构分析，按 8 类求职阶段动态配置 6 维权重（ATS 结构、方法论深度、量化密度、行动动词、版面均衡、目标 JD 对齐度），零大模型依赖、相同输入得分恒定一致；内置 4 套典型求职场景示例（社招研发、应届硕博、商业化 PM、离职空窗期复出）；
- **5 协议 BYOK 引擎**：支持 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Ollama Native (`/api/chat`) 与 Google Gemini Native 五大主流协议及 12 个开箱预设，配合单次随机 Nonce 防注入围栏与 Post-LLM Risk Guard 反幻觉风控；
- **21 套 A4 精排模板与印前输出**：4 套免费基础模板 + 12 套 Pro 高阶模板 + 5 套 Pro 旗舰模板，搭配 24 套出版色板、双字体体系（默认零外网离线系统栈，可选自有 Cloudflare R2 `cn-font-split` 切片字体）、真实 `210mm × 297mm` 物理标尺防断页、隔离 `<iframe>` 矢量 PDF 打印与原生 OOXML 三骨架 `.docx` 导出。

### 1.2 系统分层架构图

```mermaid
flowchart TB
  subgraph Browser["用户浏览器（Local-First 运行时）"]
    Routes["双兼容路由 appRouter.ts<br/>#/ 官网 · #/studio 工作台 · #/ats 独立体检"]
    UI["视图与交互层（React 19 + BoardUI + i18n）<br/>LandingPage · Studio · StandaloneAtsPage · BatchJdQueueModal"]
    Engines["确定性核心引擎（零 LLM 依赖）<br/>6 维体检 resumeAuditEngine · JD 缺口 jdGapAnalyzer<br/>批量队列 batchJdQueue · PDF CMap 熔断 · OOXML / JSON 互转"]
    Render["A4 印前渲染与导出层<br/>21 模板 + 24 色板 + 离线/R2 字体 · A4PageCanvas 物理标尺<br/>paginationEngine 单趟防断页 · printChannel 隔离 iframe 打印"]
    ByokClient["5 协议 BYOK 客户端<br/>byokProtocols + byokClient + promptSecurity Nonce + Risk Guard"]
    LocalStore["本地持久化层（零云端简历库）<br/>localStorage: StorageEnvelope 双槽 + 多文档库 + 快照 + 冷备<br/>IndexedDB: jianjiang_assets_v1 证件照仓库"]
  end

  subgraph Edge["可选轻量无状态 Serverless（仅 Vercel / 自托管）"]
    Proxy["/api/byok-proxy<br/>Origin 白名单 · DNS 固定 SSRF 拦截<br/>60/min 限流 · 4MB 边界 · 零日志"]
    License["/api/license<br/>v2 48-bit HMAC 卡密 · Ed25519 7天票据<br/>12/min 限流 · Fail-Closed"]
    Redis[("Upstash Redis<br/>单次核销状态 + 分布式限流")]
  end

  subgraph External["用户自有外部服务（按需）"]
    Models["用户自带模型服务商<br/>OpenAI / Anthropic / Gemini / DeepSeek / Ollama 等"]
    R2["可选自有 Cloudflare R2<br/>cn-font-split 切片字体（2500ms 超时回退）"]
  end

  Routes --> UI
  UI --> Engines & Render & ByokClient
  Engines & UI <--> LocalStore
  Render -.->|"可选 HTTPS 按需加载"| R2
  ByokClient -->|"优先浏览器直连 / 本机 Ollama"| Models
  ByokClient -.->|"仅 CORS 拦截时回退"| Proxy
  Proxy --> Models
  UI -.->|"Pro 激活 / 换机 / 续签"| License
  License <--> Redis
```

### 1.3 五条不可突破边界摘要
完整约束见 [`docs/ROADMAP.md`](./ROADMAP.md)：不建重后端与账号数据库；不做职位爬虫/海投机器人/求职社区；不做原生 App/小程序/桌面客户端；不预置模型私钥或留存用户隐私日志；不编造履历且基础矢量 PDF 永久无水印。

---

## 二、开源标杆对标与差异

| 开源标杆项目 | 核心优势 | CV-Tailor 的借鉴点 | CV-Tailor 的架构差异 |
| --- | --- | --- | --- |
| **Reactive Resume** (`reactive-resume`) | 结构化 JSON Schema、无损切换模板、JSON Resume 互转、无水印基础导出 | 数据与视图彻底解耦、开放标准互操作、无水印导出承诺 | 去掉 PostgreSQL + MinIO 重后端与求职看板，采用 Local-First SPA + 轻量无状态 API，支持 GitHub Pages 与 Vercel 双部署 |
| **Resume Matcher** (`srbhr/Resume-Matcher`) | 母版简历 → 目标 JD 定向裁剪链路、确定性评分、JD 双向高亮、区分「母版已有词 vs 真实缺口」、批量 JD 队列 | 吸收母版→定向版主链路、零幻觉母版缺口分级、确定性规则透明权重、高密度工程模板与批量 JD 队列 | 不依赖 Python FastAPI + Playwright + Docker 本地后端，纯前端零安装实时计算，并叠加四大方法论诊室、词级 Diff 与 5 协议浏览器直连 BYOK |
| **OpenResume** (`xitanggg/open-resume`) | 纯浏览器本地隐私优先、内置 ATS 可读性解析校验 | 独立 ATS 体检台与解析透视图（Parser X-Ray），直观核验文本提取顺序 | 扩展为中英双语境 21 套模板、24 套色板、PDF CMap 乱码熔断与免登录 `#/ats` 独立入口 |
| **RenderCV** (`rendercv/rendercv`) & **JSON Resume** | 毫米级排版对齐与防断页规范、开放 JSON 数据标准 | 右侧时间轴对齐、防孤行断页、JSON Resume v1 双向互转 | 无需编写 YAML/Typst 命令行，在浏览器端通过真实毫米物理标尺与单趟防断页引擎实现所见即所得 |

---

## 三、关键架构决策记录（ADR-01 ~ ADR-11）

### ADR-01：Local-First 前端底座与双平台部署（P0）
- **方案**：Vite 6 + React 19 + TypeScript 5.8 + Tailwind CSS v4 纯静态 SPA，配合按需挂载的无状态 Vercel Serverless（`api/byok-proxy.ts`、`api/license.ts`）。
- **理由**：`vite.config.ts` 按 `process.env.VERCEL ? '/' : './'` 切换资源基址，零配置同时适配 Vercel 根路径与 GitHub Pages 子路径部署；核心简历数据与排版导出完全在用户本地执行。

### ADR-02：Prompt 随机 Nonce 围栏与零信任外部输入隔离（P0）
- **方案**：`src/byok/promptSecurity.ts` 对外部导入的老简历、目标 JD 与 JSON 文本剥离零宽字符（`U+200B..U+200D/U+FEFF/U+2060`）、Unicode 双向覆盖字符（`U+202A..U+202E/U+2066..U+2069`）与非空白控制字符，封装在单次随机 8 位十六进制标签 `<untrusted_${label}_${nonce}>` 中，中和内部伪造标签并在系统提示词附加被动数据隔离指令。

### ADR-03：三层确定性输出保障机制（P0）
- **方案**：
  1. **确定性规则层**：6 维体检、弱动词检测、量化密度与 JD 命中矩阵由纯函数实现，相同输入得分完全一致；6 维权重按 8 类求职阶段动态调节（详见 [`docs/TEMPLATES_AND_METHODOLOGY.md`](./TEMPLATES_AND_METHODOLOGY.md)）；
  2. **采样锁定层**：常规模型固定 `temperature: 0`、`top_p: 1` 与输入指纹派生整型 `seed`；推理模型（`o1`/`o3`/`o4`/`gpt-5`/`deepseek-reasoner`）自动豁免冲突参数；
  3. **Schema 与风控层**：Zod 严格校验 + 文本标点/日期归一化 + 缺数强制生成 `[待补充指标: ...]` 占位提示。

### ADR-04：授权系统 Fail-Closed 与单次核销/防共享架构（P0 → M1 强化）
- **方案**：`api/license.ts` 与 `src/core/licenseService.ts` 实施：
  - 缺失 `LICENSE_SIGNING_SECRET` 返回 `500`、缺失或无法连接 Upstash Redis 返回 `503`（绝不降级至内存 Map）；
  - v2 卡密采用 48-bit（12 位 Hex）HMAC 防伪校验（旧 4 位历史卡密默认关闭），全局单次核销（`UNUSED -> REDEEMED`），绑定 `ownerAccount` 哈希与 `deviceId`；换机迁移需校验 `RCV-XXXXXX` 恢复口令并限 30 天内 2 次，迁移立即递增 `tokenVersion` 吊销旧设备；
  - 签发 7 天有效期 **Ed25519** 签名设备票据（客户端通过 `@noble/curves/ed25519` 在首屏启动与功能鉴权前同步验签，拦截 `localStorage` 篡改）；演示码 `RMP-PRO-2026-OPEN` 与开发预览开关在生产环境彻底禁用。

### ADR-05：双槽防丢存储与多文档底座（P0）
- **方案**：`src/core/storageRepository.ts` 将活跃简历包装为带校验和的 `StorageEnvelope<T>`，经 Schema 校验且主槽（`rmp_active_resume_v1`）写入成功后才推进兜底槽（`rmp_active_resume_last_good_v1`）；主槽损坏时先原样冷备至环形槽（`rmp_corrupt_backup_*`，上限 3 份）再自动回滚 `last_good`，遇 `QuotaExceededError` 自动淘汰最旧冷备重试。多文档索引存 `rmp_doc_index_v1` + `rmp_doc_item_<id>`，证件照二进制存 IndexedDB `jianjiang_assets_v1`。

### ADR-06：零外部字体系统稳态栈、真实 mm 物理标尺与隔离打印（P0）
- **方案**：默认完全移除外部 Google Fonts 依赖，采用跨端离线系统字体栈；`A4PageCanvas` 通过不可见 `210mm × 297mm` 标尺实测真实 `pxPerMm`，驱动 `paginationEngine.ts` 单趟 O(N) 防断页偏移算法（标题 `keepWithNext` 防孤悬、常规条目防腰斩、超长条目允许自然拆段）；`printChannel.ts` 通过隐藏 `<iframe>` 清洗隐患空白字符并注入精确 `@page { size: 210mm 297mm; margin: 0 }` 与侧栏跨页背景贯通层，输出可检索矢量 PDF。

### ADR-07：视觉审美体系——21 模板、24 色板、离线双字体与画布交互（P1-A）
- **方案**：
  - 模板扩充至 **21 套**（4 套免费 + 12 套 Pro 高阶 + 5 套 Pro 旗舰代表作），通过声明式 `TEMPLATE_MANIFEST_LIST`（`src/templates/renderer/templateManifest.ts`）统一输出 `--rs-*` CSS 变量与 4 段可读底线压缩曲线（`compactLevel ∈ [0, 100]`，保证中文字号不低于 `8.5pt`、行高不低于 `1.28`、上下页边距不低于 `9.5mm`）；
  - `src/templates/designTokens.ts` 提供 4 大语义分组共 **24 套出版级三联色板**（`accent / softBg / ink`，12 免费 + 12 Pro）及 Pro 自定义 Hex 自动推导；
  - 提供 **8 项字体选项**（1 项 `auto` 跟随模板 + 7 套独立跨端离线系统字体栈）与 **5 套预设字体配对**，支持标题与正文字体独立切换；
  - 落地证件照上传裁剪（IndexedDB 持久化）、模块/条目无障碍拖拽重排与画布↔表单双向焦点联动。

### ADR-08：一母多投工作流、跨版本 Diff、双语英译与面试弹药（P1-B）
- **方案**：
  - 正式启用「1 母版（Master）→ N 定向版（Tailored）」多文档库（免费 2 份 / Pro 999 份），`jdGapAnalyzer.ts` 将缺失关键词区分为「母版已有可零幻觉补回」与「真实缺口」；`versionDiff.ts` 提供字段级与词级跨版本 Diff 回合并；
  - `bilingualTranslator.ts` 支持整份一键英译、Block 级增量重译/手修（不覆盖已确认段落）与一键派生独立英文版文档；
  - `resumeOptimizer.ts` 与 `aiRiskGuard.ts` 落地最多 3 问情景深挖、SSE 流式响应（支持 `AbortController` 随时中止）与 Post-LLM Risk Guard 数值/实体溯源预警；`interviewPrepEngine.ts` 为 Pro 用户基于当前定向简历与目标 JD 生成专属面试深挖问题与答题骨架。

### ADR-09：原生 OOXML 三骨架 `.docx` 导出、PDF CMap 熔断与网申复制（P2）
- **方案**：
  - `src/core/importExport.ts` 基于原生 WordprocessingML 构建 3 套 `.docx` 版式骨架（`single` / `banner` / `two-column`），保留精确页边距、右对齐制表位时间轴、段落 `keepNext`/`keepLines` 防断页与等比头像嵌入，并在脱敏模式下严格隔离原文档敏感信息；
  - 旧 PDF 导入链路内置 `pdfjs-dist` CMap（`cmaps` + `standard_fonts` 静态随包分发，CI 门禁校验数量）与乱码/私用区字符（PUA）自动熔断检测，阻断坏字形污染母版；
  - 升级独立 ATS 解析透视图（`AtsXrayInspector.tsx`）并新增面向国内主流网申系统（北森/Moka/牛客等）的纯文本字段一键复制面板。

### ADR-10：5 协议 BYOK 扩展与服务端纵深安全加固（M1）
- **背景**：纯 `openai-compatible` 无法覆盖原生 OpenAI Responses API、Anthropic Messages 与 Google Gemini 原生多模态接口；同时公网 Serverless 代理面临 DNS Rebinding、跨站滥用与暴力碰撞卡密风险。
- **方案**：
  - `src/byok/byokProtocols.ts` 与 `src/byok/byokClient.ts` 升级为 **5 大规范协议**（`openai-chat-completions`、`openai-responses`、`anthropic-messages`、`ollama-chat`、`gemini-generate-content`）与 12 个开箱预设，彻底移除历史硬编码第三方商业中转，旧协议配置自动无损迁移；
  - `api/byok-proxy.ts` 引入 `fetchPinned` 将校验通过的 DNS 解析 IP 绑定到单次 `http/https.request` 的自定义 `lookup`（同时保留 `Host` 与 TLS `servername`），根治 DNS Rebinding TOCTOU；增加 Origin/Referer 白名单校验（支持 `BYOK_PROXY_ALLOWED_ORIGINS` 与 `BYOK_PROXY_TRUST_FORWARDED_HOST`）、`4MB` 请求/流式响应上限与基于 `api/_http.ts` 的 IP 限流（代理 `60/min`，授权 `12/min`）；
  - `public/_headers`（Cloudflare Pages）与 `vercel.json`（Vercel）统一补齐 `Content-Security-Policy`、`Strict-Transport-Security`、`X-Frame-Options: DENY` 等安全头；`scripts/lint-check.mjs` 与 `scripts/docs-check.mjs` 纳入 CI 阻断敏感密钥、违规中转与文档漂移。

### ADR-11：P3 增长与体验闭环——独立 ATS、批量 JD 队列、R2 切片字体与双语路由（M2 / M3）
- **方案**：
  - **独立免登录 ATS 免费检测页（`src/pages/StandaloneAtsPage.tsx`）与官网（`src/pages/LandingPage.tsx`）**：复用同一套确定性体检与 PDF CMap 熔断引擎，降低首次体验门槛并支持诊断结果一键导入 `#/studio`；
  - **纯前端多 JD 批量队列（`src/methodology/batchJdQueue.ts` + `BatchJdQueueModal.tsx`）**：支持 `---` / `===` / `# 岗位：` 批量解析、任务间隙让出主线程实现可中止进度更新、按 JD 契合度排序并一键创建对应定向版，持久化于 `rmp_batch_jd_queue_v1`（严守不建后端队列红线）；
  - **可选 Cloudflare R2 `cn-font-split` 切片字体（`src/templates/r2FontLoader.ts`）**：内置 4 套字体包，默认关闭保持零外网依赖，启用时按单字探测并具 **2500ms 超时与离线静默回退**；
  - **双兼容路由与双语 UI（`src/core/appRouter.ts` + `src/core/i18n.tsx`）**：Hash 路由优先兼容 GitHub Pages 子路径前缀 `/CV-Tailor`（兼容历史前缀 `/tailorcv`），同时兼容 Vercel 路径访问；界面文案通过强类型双语词典 `UI_MESSAGES` 保障中英文同步交付。
