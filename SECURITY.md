# 安全策略 / Security Policy

CV-Tailor（简小匠，官方主站：[https://cv-tailor.win](https://cv-tailor.win)）直接处理求职者的个人履历信息与用户自带的大模型 API Key。我们将隐私隔离、最小暴露与纵深防御视为核心工程底线。

---

## 1. 支持的安全维护版本

| 版本 | 安全补丁支持 |
| --- | --- |
| `1.x` (`main`) | 支持 |
| `< 1.0.0` | 不再支持 |

---

## 2. 漏洞私密披露渠道与响应 SLA

如发现安全漏洞（尤其是 SSRF 绕过、XSS / API Key 泄露、授权绕过、Prompt 注入绕过、依赖高危漏洞等），**请勿在公开 Issue 或 Discussion 中披露**，请通过以下私密通道联系维护者：

- **首选通道**：[GitHub Security Advisories](https://github.com/duyunzhoudyz/CV-Tailor/security/advisories/new)（仓库页面 `Security -> Report a vulnerability`）
- **官方安全邮箱**：`security@cv-tailor.win`

提交报告时请尽量包含：受影响路径或接口、最小复现步骤、影响范围评估以及（如有）建议修复方向。

### 响应 SLA
- **48 小时内**：确认收到报告并分配安全编号；
- **7 个工作日内**：完成根因核验，给出修复计划、缓解建议或发布安全补丁；
- 修复发布后，在征得报告人同意的前提下于 Release Notes / Advisory 中致谢。

---

## 3. 架构信任边界与数据隐私承诺

### 3.1 Local-First 履历数据主权
- 用户的简历文档、多文档库索引（`rmp_doc_index_v1` / `rmp_doc_item_*`）、版本快照（`rmp_snapshots_v1`）、批量 JD 队列（`rmp_batch_jd_queue_v1`）与损坏冷备均保存在用户浏览器本地 `localStorage`；证件照二进制文件隔离存储在浏览器本地 IndexedDB（`jianjiang_assets_v1`）。
- 本项目不设用户注册中心，服务端不存储任何用户简历正文、JD 文本或上传的 PDF/DOCX 文件。

### 3.2 BYOK API Key 存储风险矩阵

客户端 `src/byok/byokClient.ts` 提供两种密钥持久化策略，请按使用环境审慎选择：

| 存储模式 | 存储位置 | 生命周期 | 适用场景 | 风险提示与建议 |
| --- | --- | --- | --- | --- |
| **`session-only`（默认）** | `sessionStorage`（`rmp_byok_secret_v1`） | 关闭当前浏览器标签页即自动销毁 | 公共电脑、临时使用、日常安全默认 | 推荐默认使用；配合同域 CSP 显著降低持久化窃取面 |
| **`local-persistent`** | `localStorage`（`rmp_byok_secret_v1`） | 跨会话长期保留，直至手动清除或点击销毁密钥 | 仅限个人受信任设备的个人浏览器配置文件 | **切勿在公用设备或安装了不可信浏览器扩展的环境启用**；任何同源脚本若突破防护均可读取 `localStorage` |

**通用密钥安全建议**：
1. 为简历优化单独创建低预算限额、可随时吊销的专用子 Key；
2. 优先对隐私高度敏感的履历使用本机离线 **Ollama**（`http://localhost:11434`），全链路零外网传输；
3. 使用完毕后可在「模型配置」点击「清除密钥」，立即抹除 `sessionStorage` 与 `localStorage` 中的 `rmp_byok_secret_v1`。

### 3.3 无日志 CORS 代理边界（`/api/byok-proxy`）

仅当浏览器直连模型端点被 CORS 拦截时，客户端才会自动回退至同源 Serverless 函数 `api/byok-proxy.ts`。代理层强制执行以下纵深控制：

1. **来源白名单（Origin / Referer 校验）**：仅放行同源请求、本地开发回环地址（仅非 Vercel 非 CI 的 `development` 模式）以及 `BYOK_PROXY_ALLOWED_ORIGINS` 显式配置的 Origin；拒绝缺失可信来源的跨站滥用。
2. **严格路径与方法白名单**：仅放行 `GET`（`/models`、`/v1beta/models`、`/api/tags`）与 `POST`（`/chat/completions`、`/responses`、`/messages`、`/api/chat`、`/api/generate`、以及受正则约束的 Gemini `:generateContent` / `:streamGenerateContent?alt=sse`）。拒绝 Base URL 中的查询参数、锚点、内嵌凭据与路径穿越。
3. **DNS 固定（DNS-Pinned）与全量 SSRF 防御**：先校验主机名，再执行 DNS 解析验证全部返回记录，并直接将校验通过的 IP 固定到 `http.request` / `https.request` 的自定义 `lookup` 回调（同时保留原始 `Host` 与 TLS `servername` SNI），消除 DNS Rebinding TOCTOU 窗口；拦截私有/回环/CGNAT/链路本地/云元数据（`169.254.169.254`、`metadata.goog` 等）、非标准进制 IPv4（八进制/十六进制/整数/简写）、IPv6 回环/ULA/IPv4-mapped/SIIT/NAT64/6to4；强制阻断 3xx 上游重定向。
4. **体积与速率限制**：请求体与上游响应体（含 SSE/NDJSON 流）均限制在 `4MB` 以内，单请求超时 `90s`；默认按客户端 IP 限流 `60 次 / 分钟`（优先使用 Upstash Redis 分布式计数，不可用时回退实例本地预算）。
5. **零日志原则**：绝不向控制台或外部日志系统打印用户的 `Authorization` / `x-api-key` / `x-goog-api-key` 或请求/响应正文；响应统一带 `Cache-Control: no-store` 与 `X-Content-Type-Options: nosniff`。

### 3.4 商业授权接口边界（`/api/license`）
- **Fail-Closed 架构**：缺少 `LICENSE_SIGNING_SECRET` 返回 `500`；缺少或无法连接 Upstash Redis 返回 `503`（绝不静默降级至内存存储）；按 IP 强制基于 Redis 的分布式限流（`12 次 / 分钟`）。
- **卡密与票据防伪**：v2 卡密采用 48-bit（12 位 Hex）HMAC 防伪签名（旧 4 位历史卡密默认禁用）；设备票据采用 7 天有效期 **Ed25519** 非对称签名，客户端通过 `@noble/curves/ed25519` 在启动与功能鉴权前同步完成本地验签，拒绝篡改 `localStorage` 伪造 Pro 状态。

### 3.5 Prompt 注入隔离（`src/byok/promptSecurity.ts`）
- 所有外部不可信输入（老简历原文、导入的 PDF/DOCX/JSON、目标岗位 JD）进入 LLM 提示词前，均经 `sanitizeUntrustedText` 剥离零宽字符（`U+200B..U+200D` / `U+FEFF` / `U+2060`）、Unicode 双向覆盖字符（`U+202A..U+202E` / `U+2066..U+2069`）与非空白控制字符；
- 经 `wrapUntrustedData` 包裹于单次随机 8 位十六进制 Nonce 围栏（`<untrusted_<label>_<nonce>>...</untrusted_<label>_<nonce>>`），并转义文本内试图伪造或闭合 `<untrusted_*>` 的标签；
- 系统提示词末尾注入 `buildUntrustedDataGuard` 强隔离指令，将围栏内容严格限定为被动待处理数据，配合 Zod Schema 与 Post-LLM Risk Guard 防止指令越狱与指标编造。

### 3.6 浏览器安全响应头（`public/_headers` & `vercel.json`）
Cloudflare Pages（通过 [`public/_headers`](./public/_headers)）与 Vercel（通过 [`vercel.json`](./vercel.json)）均对静态页面下发统一的 `Content-Security-Policy`（限制 `script-src 'self'`、`object-src 'none'`、`frame-ancestors 'none'`）、`Strict-Transport-Security`、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff` 与 `Referrer-Policy: strict-origin-when-cross-origin`。
