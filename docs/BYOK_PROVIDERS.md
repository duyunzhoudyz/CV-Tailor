[← 返回首页](../README.md) · [English](../README.en.md) · [模板与方法论](./TEMPLATES_AND_METHODOLOGY.md) · [部署指南](./DEPLOYMENT.md) · [R2 切片字体](./R2_FONT_SPLIT.md) · [FAQ](./FAQ.md)

# BYOK 模型接入指南（5 大协议 + 12 预设 + Ollama 离线）

CV-Tailor（简小匠，官网：[https://cv-tailor.win](https://cv-tailor.win)）采用纯粹的 **BYOK（Bring Your Own Key）** 架构：仓库不预置模型私钥、不经中间商加价、不在服务端留存你的 API Key 或简历正文。确定性六维体检与独立 `#/ats` 页面**无需任何 API Key**；仅在使用 AI 改写、3 问深挖、整份英译或 Pro 面试弹药库时才需要配置模型。

全部协议与预设均以源码 [`src/byok/byokProtocols.ts`](../src/byok/byokProtocols.ts) 和 [`src/byok/byokClient.ts`](../src/byok/byokClient.ts) 为准，并由 `npm run docs:check` 持续校验防漂移。

---

## 一、5 大主流 BYOK 协议规范

客户端默认兼容旧配置别名（读取 `rmp_byok_meta_v1` 时自动将历史 `openai-compatible` 迁移为 `openai-chat-completions`，`ollama` 迁移为 `ollama-chat`）：

| 协议 ID | 展示名称 | 推理端点路径 | 拉取模型列表端点 | 鉴权 Header | 流式格式 |
| --- | --- | --- | --- | --- | --- |
| `openai-chat-completions` | OpenAI Chat Completions | `/chat/completions` | `GET /models` | `Authorization: Bearer <key>` | SSE (`text/event-stream`) |
| `openai-responses` | OpenAI Responses API | `/responses` | `GET /models` | `Authorization: Bearer <key>` | SSE (`response.output_text.delta` / `response.completed`) |
| `anthropic-messages` | Anthropic Messages API | `/messages` | `GET /models`（不支持时回退内置列表） | `x-api-key: <key>` + `anthropic-version: 2023-06-01`（浏览器直连自动附 `anthropic-dangerous-direct-browser-access: true`） | SSE (`content_block_delta` / `message_stop`) |
| `ollama-chat` | Ollama Chat | `/api/chat` | `GET /api/tags` | 本地免鉴权（若填写 Base URL 末尾含 `/v1` 客户端会自动剥离） | NDJSON (`application/x-ndjson`) |
| `gemini-generate-content` | Gemini GenerateContent | `/v1beta/models/{model}:generateContent`（流式走 `:streamGenerateContent?alt=sse`） | `GET /v1beta/models` | `x-goog-api-key: <key>`（若 Base URL 含 `/v1beta` 客户端会自动规整） | SSE (`text/event-stream`) |

> **直连优先 + 自动无日志代理回退**：浏览器先直连（`credentials: 'omit'`、`redirect: 'error'`）。仅公网 HTTPS 上游遇到 CORS、网络异常或 opaque 响应时，才可回退同源 `/api/byok-proxy`。Ollama 协议及本机/私有地址始终直连，失败不会把 Key、JD 或简历发送给中继。自建中继需要 Node.js `>=22.13.0`；Origin 校验不是用户鉴权。详见 [部署指南](./DEPLOYMENT.md)。

---

## 二、12 个内置厂商预设一览

下表与 `src/byok/byokClient.ts` 中的 `PROVIDER_PRESETS` 严格一致：

| 预设 ID | 厂商名称 | 分组 | 协议 ID | 默认 Base URL | 默认与推荐模型 | 浏览器直连 / 代理说明 | 官方控制台 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `deepseek` | **DeepSeek 深度求索** | 国内 | `openai-chat-completions` | `https://api.deepseek.com/v1` | `deepseek-v4.1-flash`（推荐：`deepseek-chat`、`deepseek-reasoner`、`deepseek-v4-pro`） | 支持浏览器直连 | `https://platform.deepseek.com` |
| `qwen` | **阿里云百炼 · 通义千问** | 国内 | `openai-chat-completions` | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen3.5-plus`（推荐：`qwen3.6-plus`、`qwen3.7-plus`、`qwen-max`） | 支持浏览器直连 | `https://bailian.console.aliyun.com` |
| `moonshot` | **月之暗面 · Kimi** | 国内 | `openai-chat-completions` | `https://api.moonshot.cn/v1` | `kimi-k2.5`（推荐：`kimi-k2.6`、`kimi-k2-0711-preview`） | 遇跨域时自动回退 `/api/byok-proxy` | `https://platform.moonshot.cn` |
| `zhipu` | **智谱清言 · GLM** | 国内 | `openai-chat-completions` | `https://open.bigmodel.cn/api/paas/v4` | `glm-5`（推荐：`glm-5.2`、`glm-4.7`） | 支持浏览器直连 | `https://open.bigmodel.cn` |
| `minimax` | **MiniMax 稀宇科技** | 国内 | `openai-chat-completions` | `https://api.minimax.chat/v1` | `MiniMax-M2.5`（推荐：`MiniMax-M2.7`） | 遇跨域时自动回退 `/api/byok-proxy` | `https://platform.minimaxi.com` |
| `siliconflow` | **硅基流动 · SiliconFlow** | 国内 | `openai-chat-completions` | `https://api.siliconflow.cn/v1` | `deepseek-ai/DeepSeek-V4.1-Flash`（推荐：`Qwen/Qwen3.5-72B-Instruct`、`Pro/deepseek-ai/DeepSeek-V4-Pro`） | 支持浏览器直连 | `https://cloud.siliconflow.cn` |
| `openai` | **OpenAI · Chat Completions** | 国际 / 网关 | `openai-chat-completions` | `https://api.openai.com/v1` | `gpt-4.1-mini`（推荐：`gpt-4.1`、`gpt-4o`） | 支持直连或在代理下中继 | `https://platform.openai.com` |
| `openai-responses` | **OpenAI · Responses API** | 国际 / 网关 | `openai-responses` | `https://api.openai.com/v1` | `gpt-4.1-mini`（推荐：`gpt-4.1`、`o4-mini`） | 支持直连或在代理下中继，默认 `store: false` 不落盘对话 | `https://platform.openai.com` |
| `anthropic` | **Anthropic · Claude** | 国际 / 网关 | `anthropic-messages` | `https://api.anthropic.com/v1` | `claude-sonnet-4-6`（推荐：`claude-opus-4-6`、`claude-haiku-4-5`） | 浏览器直连附 `anthropic-dangerous-direct-browser-access: true`，遇阻时回退 `/api/byok-proxy` | `https://console.anthropic.com` |
| `gemini` | **Google · Gemini** | 国际 / 网关 | `gemini-generate-content` | `https://generativelanguage.googleapis.com/v1beta` | `gemini-2.5-flash`（推荐：`gemini-2.5-pro`） | 支持浏览器直连或代理回退 | `https://aistudio.google.com` |
| `openai-gateway` | **自定义 OpenAI 兼容网关** | 国际 / 网关 | `openai-chat-completions` | `https://api.openai.com/v1`（按需替换为自建或企业网关） | `gpt-4.1-mini`（推荐：`deepseek-chat` 或任意兼容模型） | 仅填写你信任的 HTTPS 端点；不支持内网/元数据 IP 通过云端代理访问 | 对应服务商或自建网关 |
| `ollama` | **Ollama 本地模型** | 本地离线 | `ollama-chat` | `http://localhost:11434` | `qwen3:14b`（推荐：`deepseek-r1:14b`、`llama3.3:8b`） | 浏览器直连本机回环地址，**不经过云端代理**，需配置 `OLLAMA_ORIGINS` | `https://ollama.com` |

> **纯静态镜像提示**：GitHub Pages（以及未挂载 API Functions / Worker 路由的纯静态 Cloudflare Pages）没有 `/api/byok-proxy` 接口。使用纯静态站点时，请选择原生放行浏览器 CORS 的服务商（如 DeepSeek、通义千问、智谱、硅基流动、OpenAI、Anthropic、Gemini）或本机 Ollama；若依赖需中继的网关，请部署至带 Workers/Functions API 的 Cloudflare 或 Vercel。

---

## 三、Ollama 本机离线配置指南（跨平台 `OLLAMA_ORIGINS`）

Base URL 指向本机时，Ollama 请求不离开本机；填写局域网地址时，请求由浏览器直达该地址，不经过云中继。若浏览器遇到 CORS 或 Ollama 返回 HTTP `403`，请按操作系统放行来源后重启 Ollama：

### 1. 拉取模型
```bash
ollama pull qwen3:14b
```

### 2. 配置跨域来源并重启服务

> **安全建议**：优先填写准确的站点来源，例如 `https://cv-tailor.win,http://localhost:5173`；`*` 只用于临时本地排查，不建议长期开放。

- **Windows（PowerShell 临时启动）**：
  ```powershell
  $env:OLLAMA_ORIGINS="*"
  ollama serve
  ```
  *永久生效*：在「系统属性 → 环境变量 → 用户变量」新建 `OLLAMA_ORIGINS`，值填 `*`（或站点 Origin 列表），完全退出并重启 Ollama Desktop。

- **macOS（桌面端）**：
  ```bash
  launchctl setenv OLLAMA_ORIGINS "*"
  ```
  执行后彻底退出状态栏中的 Ollama 应用并重新打开。

- **Linux（systemd 服务）**：
  ```bash
  sudo systemctl edit ollama.service
  ```
  在覆盖配置中加入：
  ```ini
  [Service]
  Environment="OLLAMA_ORIGINS=*"
  ```
  然后重载并重启：
  ```bash
  sudo systemctl daemon-reload
  sudo systemctl restart ollama
  ```

### 3. 在工作台完成连接
打开工作台右上角「模型配置」→ 选择预设 **Ollama 本地模型** → Base URL 保持 `http://localhost:11434`、API Key 留空 → 点击「刷新模型列表」并执行「测试连通」。

---

## 四、进阶机制：视觉能力探测与推理模型参数适配

### 4.1 三级视觉多模态探测（`probeVisionCapability`）
用于判断当前模型是否支持「扫描件 / 图片老简历视觉直读」，在「模型配置」中支持 3 种模式（`visionOverride`）：

1. **`auto`（默认自动实测）**：
   - 先查 7 天本地缓存（`rmp_byok_vision_probe_v1`，按 `protocol::baseUrl::model` 键索引）；
   - 未命中时向模型发送一张 1×1 透明 PNG（`maxTokens: 1`）做真实探测；
   - 返回 `2xx` 记为支持视觉并缓存 7 天；返回 `400`/`422` 且响应文本明确提示不支持图片/多模态时记为纯文本并缓存 7 天；
   - **永不负缓存临时故障**：遇到 `401`/`403`/`429`/`5xx` 或网络超时不会写入负缓存，而是按启发式模型名匹配（`isLikelyVisionModel`）给出临时提示。
2. **`supported`（强制视觉模式）**：跳过探测，直接允许发送多模态图片。
3. **`text-only`（强制纯文本）**：如果你仅导入 DOCX/文本型 PDF，可设为纯文本省去探测请求。

### 4.2 推理模型参数豁免与 400 自动重试
- **确定性采样**：常规模型默认固定 `temperature: 0`、`top_p: 1` 及由输入内容哈希派生的整型 `seed`，保证相同输入下的改写结构高度稳定。
- **推理模型自动豁免**：当模型名命中 `/^(?:o[134](?:\b|[-_])|gpt-5(?:\b|[-_]))/i` 或 `/deepseek-reasoner/i` 时（见 `src/byok/byokProtocols.ts`）：
  - 自动跳过冲突的 `temperature`、`top_p`、`seed` 与不兼容的 `response_format`；
  - 在 `openai-chat-completions` 协议下自动将 `max_tokens` 切换为 `max_completion_tokens`；
  - 流式解析会分离 `reasoning_content` / `thinking` 思考链与最终输出正文，避免把思考过程污染进简历 JSON。
- **HTTP 400 干净重试**：若某些兼容网关不支持 `response_format`/`seed`（Chat Completions）或 `text`（Responses）导致返回 `400`，客户端会自动剥离这些可选字段重试一次。

---

## 五、常见错误码与排查速查

| 客户端错误码（`ByokClientError`） | 典型现象 | 排查与解决方法 |
| --- | --- | --- |
| `MISSING_KEY` | 提示「尚未填写模型 API Key」 | 填入对应服务商 API Key；若使用本地模型请将协议设为 `ollama-chat` 且 Base URL 为回环地址 |
| `AUTH_FAILED` | HTTP `401` / `403` | 检查 API Key 是否有多余空格、是否已过期或余额不足、协议是否与端点匹配（如 Anthropic Key 勿选 OpenAI 协议） |
| `CORS_OR_NETWORK` | `Failed to fetch`、超时、或 Ollama 返回 `403` | ① Ollama 请确认服务已启动且配置 `OLLAMA_ORIGINS=*`；② 检查 Base URL 是否误带 `/chat/completions` 或查询参数；③ GitHub Pages 下换用支持浏览器 CORS 直连的服务商或改用 Vercel 部署 |
| `HTTPS_REQUIRED` | 中继拒绝 HTTP 上游 | 改用可信的 HTTPS Base URL；本地 Ollama 继续用浏览器直连 |
| `INCOMPLETE_RESPONSE` / `CONTENT_BLOCKED` | 模型未正常结束或服务商安全拦截 | 已显示的流片段不会作为有效改写写入；检查输出限制、输入内容和服务商政策后重试 |
| `RATE_LIMIT` | HTTP `429` | 触发上游服务商 RPM/TPM 配额限制，或触发 `/api/byok-proxy` 单 IP 每分钟 60 次限流，稍等 `Retry-After` 秒后重试 |
| `UPSTREAM_ERROR` | HTTP `400`/`404`/`5xx` 或流式中断 | 核对模型 ID 是否准确（先点击「拉取模型列表」确认可用名）；确认服务商是否支持当前协议路径 |

更多密钥存储安全与代理防护边界见 [`SECURITY.md`](../SECURITY.md)，通用问题见 [`docs/FAQ.md`](./FAQ.md)。
