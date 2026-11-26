# Changelog / 变更日志

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 规范与 [语义化版本（Semantic Versioning）](https://semver.org/lang/zh-CN/)。

---

## [1.0.0] - 2026-11-25

**CV-Tailor（简小匠）首个公开发布版本**（官方主站：`https://cv-tailor.win`），涵盖定制品牌视觉套件、Cloudflare Pages / Vercel / GitHub Pages 部署体系，以及从安全与印前底座（P0）、视觉与交互体系（P1-A）、一母多投工作流（P1-B）、原生导出与解析加固（P2）到多协议与 P3 增长引擎的完整能力。

### Added

- **多页面入口与中英双语界面（P3）**
  - 新增官网 Landing Page（`#/`），提供交互式 A4 实时模板与色板预览。
  - 新增独立免登录 ATS 免费体检页（`#/ats`），支持拖入 PDF/DOCX 或粘贴文本即刻完成六维诊断与 CMap 检测，并一键导入主工作台（`#/studio`）。
  - 新增双兼容路由 `src/core/appRouter.ts`（同时适配 Vercel Path 重写与 GitHub Pages Hash 子路径访问）。
  - 新增中英双语界面国际化的 `I18nProvider`（`src/core/i18n.tsx`，持久化键 `rmp_ui_lang_v1`）。
  - 新增纯前端多 JD 批量队列引擎（`src/methodology/batchJdQueue.ts`）与交互面板（`BatchJdQueueModal`），支持批量分隔解析、可中止分析、匹配度排序与一键派生定向版。
  - 新增可选 Cloudflare R2 `cn-font-split` 切片字体加载器（`src/templates/r2FontLoader.ts`），内置 4 套字体包，默认零外网依赖，支持 2500ms 超时与离线静默回退至系统字体栈。
- **5 大主流 BYOK 协议与纵深安全加固**
  - `src/byok/byokProtocols.ts` 与 `src/byok/byokClient.ts` 扩展至 5 种标准协议：`openai-chat-completions`、`openai-responses`、`anthropic-messages`、`ollama-chat`、`gemini-generate-content`，覆盖 12 个国内/国际/本地预设（移除历史第三方硬编码中转）。
  - `api/byok-proxy.ts` 升级为 DNS 固定（`fetchPinned`）防 DNS Rebinding 请求路径，补充 Origin 白名单（`BYOK_PROXY_ALLOWED_ORIGINS`）、分布式/本地双层限流（60 req/min）、4MB 上游体积与 SSE/NDJSON 流式边界控制。
  - `api/license.ts` 与 `src/core/licenseService.ts` 升级为同步 Ed25519 本地启动验签（`@noble/curves/ed25519`）、v2 48-bit HMAC 卡密防伪签名、Upstash Redis Fail-Closed 持久化与限流（12 req/min）。
  - `vercel.json` 补齐 `Content-Security-Policy`、`Strict-Transport-Security`、`X-Frame-Options: DENY` 等响应头。
  - `src/byok/promptSecurity.ts` 提供零宽/双向控制字符清洗与单次随机 Nonce 围栏防 Prompt 注入。
- **深度导出、解析与一母多投闭环（P1–P2）**
  - 21 套 A4 场景化模板（4 套免费 + 12 套 Pro 高阶 + 5 套 Pro 旗舰）、24 套出版级三联色板、8 项离线系统字体选项与 5 套字体配对预设。
  - 真实 `210mm × 297mm` 物理标尺、单趟 O(N) 防断页引擎（`paginationEngine.ts`）与隔离 `<iframe>` 原生矢量 PDF 打印通道（`printChannel.ts`）。
  - 原生 WordprocessingML 三骨架 `.docx` 导出（`single` / `banner` / `two-column`，含脱敏模式隔离与头像等比嵌入）、JSON Resume v1 无损互转、Markdown 导出及网申字段一键复制。
  - PDF 字体 CMap 乱码自动熔断保护、老简历 × JD 联合初诊、一母多投文档库（免费 2 份 / Pro 无限）、跨版本 Diff、整份一键英译与 Block 级手修、3 问情景深挖 + Post-LLM Risk Guard + SSE 流式 + Pro 面试弹药库。
- **品牌定名、定制 Logo 套件与 Cloudflare 部署支撑**
  - 正式定名 **CV-Tailor（简小匠）** 并接入官方主站域名 `https://cv-tailor.win` 与联系邮箱 `security@cv-tailor.win`（官方托管 Pro 方案定价：月卡 ¥8.8/月、永久买断 ¥28.8）。
  - 归位全套定制矢量与位图品牌资产至 `public/favicon.svg` 与 `public/brand/*`（含亮/暗色横版、竖版、纯图形标、文字标、单色印章、App Icon 与 Open Graph 封面图）。
  - 新增 Cloudflare Pages 安全与缓存响应头配置 `public/_headers`，并补充 Cloudflare Pages + 自定义域名 `cv-tailor.win` / Pages Functions / Workers / R2 联动部署指南。
- **开源治理与工程质量门禁**
  - 新增 `scripts/lint-check.mjs`（语义色/密钥/禁中转/PDF 资产门禁）与 `scripts/docs-check.mjs`（模板/协议/预设/环境变量/链接防漂移门禁）。
  - 补齐 `.env.example`、`README.en.md`、`SECURITY.md`、`LICENSING.md`、`CONTRIBUTING.md`、`CODE_OF_CONDUCT.md`、`.github/` 治理模板与自动发版工作流 `release.yml`。

### Storage Schema & Compatibility Policy

CV-Tailor 采用 Local-First 持久化策略，所有本地存储变更遵循严格的向后兼容原则：

- **`StorageEnvelope<T>`**（当前 `STORAGE_ENVELOPE_VERSION = 1`）：封装 `schemaVersion`、`updatedAt`、`checksum` 与 `data`；读取时自动兼容历史未封装的纯 JSON 文本，校验失败时先冷备原始坏文本（最多保留 3 份）再回滚至 `rmp_active_resume_last_good_v1`。
- **`ResumeDocument`**（当前 `schemaVersion = '1.1'`）：字段新增一律提供默认值并通过 `migrateResumeDocument` 与 `normalizeResumeDocument` 平滑升级，不要求用户清空浏览器数据。
- **BYOK 配置迁移**：历史 `protocol: 'openai-compatible'` 与 `'ollama'` 在读取 `rmp_byok_meta_v1` 时自动迁移至 `'openai-chat-completions'` 与 `'ollama-chat'`。
- **存储键保留**：为保护已有用户的浏览器本地履历不丢失，品牌正式定名为 CV-Tailor 后仍保留兼容存储键前缀（`rmp_*`、`jj_device_fingerprint_v1`、`jianjiang_assets_v1`）。
