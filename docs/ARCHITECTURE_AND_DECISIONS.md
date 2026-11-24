# 架构设计与关键决策记录（Architecture & ADR）

本文档记录 **简匠（JianJiang / resumemaker-pro）** 的产品定位、GitHub 优秀开源项目对标、技术选型以及截至 P0 阶段的全部核心工程架构决策（ADR）。

---

## 一、需求边界与核心产品定位

### 1.1 核心定位：「一母多投的岗位定制与面试弹药中枢」
**简匠（JianJiang / resumemaker-pro）** 坚持 **Local-First 纯 Web SPA + 轻量 Vercel Serverless（`/api/byok-proxy` 与 `/api/license`）** 架构，兼容 **GitHub Pages** 与 **Vercel** 双平台部署，聚焦把「母版沉淀 → 岗位精准定制 → 高保真 A4 导出 → 面试深挖弹药」闭环做深做透：

- **六维确定性简历体检引擎**：不依赖大模型，通过纯函数词法与结构分析实时计算「ATS 解析友好度、STAR/XYZ 方法论完整度、量化指标密度、行动动词力度、篇幅与行长均衡度、目标 JD 关键词对齐度」，精准定位到具体模块与条目。
- **四大专业方法论内置引导**：将 **Google XYZ 法则**、**STAR 情境行为法则**、**CAR 高阶破局法则**、**ATS 语义对齐与去水词规范**固化进编辑器诊断、三步填空向导与优化 Prompt 编译器。
- **模型无关强制 BYOK 引擎**：统一抽象为 **`openai-compatible` 与 `ollama`** 两类协议，内置 **8 个国内/国际与本地预设**（DeepSeek、阿里云百炼 · 通义千问、月之暗面 · Kimi、智谱清言 · GLM、MiniMax、硅基流动、OpenAI 兼容网关、Ollama 本地模型）。API Key 仅保存在用户浏览器端（支持 `sessionStorage` 会话保存或 `localStorage` 持久化保存），绝不内置平台模型私钥；海外/自定义网关跨域拦截时自动走同源无日志 `/api/byok-proxy` 中继。
- **反幻觉、防注入与可复现结构化输出**：常规模型锁定 `temperature: 0`、`top_p: 1` 与内容指纹派生 `seed`，配合 Zod 严格 JSON Schema 校验、文本归一化与 `[待补充指标: ...]` 反幻觉占位守卫；所有外部简历与 JD 输入均经随机 Nonce 围栏防 Prompt 注入隔离。
- **逐条 Diff 审阅、16 套模板与高精度 A4 印前导出**：优化建议以「原文 vs 改写稿」词级对比呈现，支持单条采纳或回滚；提供 **16 套场景化模板（4 套免费基础版 + 12 套商业增强版 Pro）**，依托真实 `210mm × 297mm` 物理标尺、单趟防断页算法与隔离 `<iframe>` 打印通道输出原生矢量 PDF。

### 1.2 我们坚决不做什么（五条不碰红线摘要）
完整路线图与红线约束见 [`docs/ROADMAP.md`](./docs/ROADMAP.md)：
- **不做重后端与账号数据库**：不建用户登录中心、不做云端简历存储库，坚守 Local-First 数据主权。
- **不做原生 App、小程序或桌面端**：专注桌面与平板/响应式 Web 浏览器体验。
- **不扩展边缘招聘功能**：不做职位爬虫、岗位推荐流、自动群发海投机器人、投递进度看板或求职社交社区。
- **不留存用户 Key 与简历原文、不编造履历、不靠截图 PDF 或勒索水印逼迫付费**。

---

## 二、GitHub 优秀开源项目调研、借鉴与差异

在方案设计阶段，我们重点研究了 GitHub 上简历构建与优化领域的代表性开源项目：

| 开源标杆项目 | 核心优势 | 简匠（resumemaker-pro）的借鉴点 | 简匠（resumemaker-pro）的核心差异与演进 |
| --- | --- | --- | --- |
| **Reactive Resume** (`reactive-resume/reactive-resume`, 45k+ Stars) | 结构化 JSON 模型、多模板实时切换不丢数据、无强制水印勒索、支持 JSON Resume 互转 | 借鉴其**数据与视图彻底解耦**的单源状态设计、多模板即时预览机制，以及基础导出不加勒索水印的原则 | Reactive Resume v4 依赖 PostgreSQL + MinIO + 后端容器，无法纯静态部署至 GitHub Pages，且包含求职看板等外延模块；本项目采用 **Local-First 纯 Web SPA + 轻量无状态 API**，同时兼容 GitHub Pages 与 Vercel |
| **Resume Matcher** (`srbhr/Resume-Matcher`, 29.1k+ Stars, **核心重点对标**) | 「母版简历（Master Resume）+ 目标 JD 定向裁剪」主链路、纯代码确定性 ATS 评分与双向关键词高亮、区分「母版已有但未入选」关键词实现零幻觉补齐、PDF 文本回读式 ATS Check、10 套工程向模板（含 Deedy / LaTeX / 瑞士风）、批量 JD 裁剪队列、Cover Letter / 面试准备与 MCP/Coding Agent 协同 | 重点吸收其**母版→定向版工作流**、**JD 与简历并排关键词双向高亮**、**「母版已有词 vs 纯缺失词」分级缺口提示**、**纯代码可解释 ATS 评分公式**、**严格禁编造护栏**及**瑞士网格/工程模板视觉秩序** | Resume Matcher 依赖本地 Python FastAPI + Next.js + Playwright + SQLite/Docker 运行；本项目坚持 **Local-First 纯前端静态架构**（GitHub Pages / Vercel 零成本直达），把确定性体检、逐条词级 Diff 审阅、四大方法论追问诊室与浏览器直连 BYOK 做成零安装闭环 |
| **OpenResume** (`xitanggg/open-resume`, 9k+ Stars) | 纯浏览器本地存储保护隐私、内置北美 ATS 解析器可读性校验 | 借鉴其 **ATS 可读性透视思想**，内置「ATS 机器解析 X-Ray 透视图」，直观检验字段提取顺序与无损程度 | OpenResume 仅一套美式模板且无 AI 优化工作流；本项目扩展为 **中英双语境 16 套专业模板 + STAR/XYZ 方法论追问诊室 + BYOK 优化流水线** |
| **RenderCV** (`rendercv/rendercv`, 18k+ Stars) & **JSON Resume** (`jsonresume`) | 极致的工程级排版对齐一致性、版本控制友好、开放 JSON 标准 | 借鉴 RenderCV 的**基线/日期严格右对齐、防孤行断页规范**与 JSON Resume 标准格式互操作能力 | RenderCV 需命令行编写 YAML/Typst；本项目在 Web 端通过 **A4 物理毫米标尺、单趟防断页引擎与隔离 iframe 矢量打印**提供零门槛所见即所得体验 |

### 2.1 重点参考项目深度拆解：`srbhr/Resume-Matcher`（v1.4）

`srbhr/Resume-Matcher`（Apache-2.0，29.1k+ Stars）的产品方向与 **简匠（resumemaker-pro）** 最为接近，已列入本项目核心参考基准。后续迭代按「直接吸收 / 轻量化适配 / 明确取舍」三类转化（具体排期见 [`docs/ROADMAP.md`](./docs/ROADMAP.md)）：

- **高优先级直接吸收（高度契合纯前端定位）**：
  1. **母版简历 → 定向岗位版（Master Resume → Tailored Resume）**：建立唯一全量母版，针对每个目标 JD 派生定向版本，避免多份简历手动拷贝漂移（P0 已在 `storageRepository.ts` 落地多文档索引与 `master/tailored` 元数据底座）。
  2. **「母版已有但当前版漏掉」的零幻觉缺口提示**：JD 缺失词区分为「母版简历已包含（可直接零编造补回）」与「真实缺口（需确认或留待补充）」，与本项目的反幻觉铁律天然互补。
  3. **JD Match 并排双向高亮与透明 ATS 权重**：并排展示 JD 与简历并高亮命中词；确定性 ATS 评分公开权重（参考配比：关键词 40% / 技能覆盖 20% / 职级标题 15% / 章节完整 15% / 日期一致性 10%）。
  4. **章节拖拽重排与高密度工程模板**：支持按岗位拖拽调整区块顺序，补充旗舰高审美单页工程与商科排版。
- **中期按需评估（保持聚焦、克制扩展）**：
  1. **基于同一份定制简历的简历深挖面试弹药库（Interview Prep）**：严格基于已有履历与 JD，聚焦面试官高频追问与答题骨架，不新增招聘抓取/投递看板。
- **明确不照搬（坚守架构边界）**：
  - 不引入 Python FastAPI + Playwright + Docker 重型后端与本地 CLI/账号转发依赖，坚持浏览器端 **Local-First + 静态部署 + BYOK** 的零门槛体验。

---

## 三、关键技术选型与架构决策记录（ADR）

### ADR-01：前端架构与双平台部署选型
- **采用方案**：Vite 6 + React 19 + TypeScript 5.8 + Tailwind CSS v4（Local-First 纯静态 SPA）+ 轻量无状态 Vercel Serverless（`api/byok-proxy.ts`、`api/license.ts`）。
- **决策理由**：
  - 通过 `vite.config.ts` 自适应构建路径，在 GitHub Pages 下支持 `/<repo-name>/` 子路径零配置静态托管，在 Vercel 下自动挂载同源无状态 API。
  - 核心简历数据、确定性体检与 PDF 导出 100% 在用户浏览器本地执行，无重后端和账号数据库运维成本。

### ADR-02：统一 BYOK 协议栈、无日志 SSRF 代理与 Prompt 随机 Nonce 防注入
- **采用方案**：
  1. **协议收敛**：`src/byok/byokClient.ts` 收敛为 **`openai-compatible` 与 `ollama`** 两种标准协议，覆盖 8 个国内/国际与本地预设（DeepSeek、通义千问、Kimi、智谱 GLM、MiniMax、硅基流动、OpenAI 兼容网关、Ollama），移除维护成本高且跨域受限的第三方私有直连分支。
  2. **自动 CORS 代理与 SSRF 纵深拦截**：默认优先浏览器直连，遇 CORS 预检失败或 opaque 响应时自动回退至同源 `/api/byok-proxy`（`api/byok-proxy.ts`）。代理端严格白名单路径（`/models`、`/chat/completions`、`/api/tags`），禁止 URL 查询参数/锚点/内嵌凭据，禁止 3xx 重定向（`redirect: 'manual'`），并拦截点分/八进制/十六进制/整数/简写 IPv4、IPv6 回环/链路本地/ULA/IPv4-mapped/NAT64 与云元数据地址（`169.254.169.254`、`metadata.goog` 等），全程零日志不落盘 Key 或内容。
  3. **Prompt 随机 Nonce 围栏**：`src/byok/promptSecurity.ts` 对不可信外部文本（老简历、目标 JD、导入 JSON）清洗零宽字符（`U+200B..U+200D/U+FEFF/U+2060`）、Unicode 双向覆盖字符（`U+202A..U+202E/U+2066..U+2069`）与非空白控制字符，包裹于单次随机 8 位十六进制标签 `<untrusted_${label}_${nonce}>...</untrusted_${label}_${nonce}>` 中，中和内部伪造闭合标签，并在系统提示词注入强制数据隔离指令。

### ADR-03：相同输入下输出结构可复现保障机制
- **解决方案（三层确定性防线）**：
  1. **确定性规则评估层（零随机性）**：6 维评分、弱动词检测、量化密度统计、JD 词汇命中矩阵完全由纯函数实现，相同输入输出 100% 一致。
  2. **采样锁定与请求指纹层**：常规模型固定 `temperature: 0`、`top_p: 1` 与内容指纹派生整型 `seed`（对不接受 `response_format`/`seed` 的网关具备 HTTP 400 自动干净重试降级；对推理模型自动豁免冲突参数）。
  3. **Zod 契约校验与排版归一化层**：模型输出经 JSON 提取与 Schema 校验、标点与日期归一化，缺失数字强制标出 `[待补充指标: ...]` 占位提示，严禁编造。

### ADR-04：商业授权安全红线（Upstash Redis Fail-Closed + Ed25519 7 天离线票据）
- **背景与风险**：早期纯内存回退或硬编码回退密钥会导致 Serverless 冷启动丢失核销状态、卡密被反复盗刷或离线永久绕过验证。
- **决策与实现（P0-1 已落地，`api/license.ts` + `src/core/licenseService.ts`）**：
  1. **零硬编码密钥（Fail-Closed 500）**：移除全部默认回退密钥；未配置 `LICENSE_SIGNING_SECRET` 时直接抛出 `LicenseConfigError` 返回 HTTP `500 SERVER_MISCONFIGURED`。
  2. **强制持久化存储（Fail-Closed 503）**：未配置 `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` 时抛出 `LicenseStoreUnavailableError` 返回 HTTP `503 KV_NOT_CONFIGURED`，拒绝降级至内存 Map；KV 读写异常同样 fail-closed，防止吊销状态被绕过。
  3. **单次核销 + 防共享换机 + 7 天有效期签名票据**：16688 小铺卡密（`JJ-PRO-M-*` 月卡 ¥8 / `JJ-PRO-L-*` 永久买断 ¥28）采用 HMAC 防伪校验与全局单次核销（`UNUSED -> REDEEMED`），绑定 `ownerAccount` 哈希与 `deviceId`；换机迁移需校验恢复口令并限制 30 天内最多 2 次，迁移立即递增 `tokenVersion` 吊销旧设备。签发的设备票据有效期固定 **7 天（`DEVICE_TOKEN_TTL_SEC = 7 * 86400`）**，优先使用 **Ed25519** 非对称签名（配置 `LICENSE_ED25519_PRIVATE_KEY` / `PUBLIC_KEY` 时启用，未配置时回退 HS256）；客户端 `licenseService.ts` 在离线时强制解析票据 `exp` 字段，超期立即退回免费基础版并提示联网续签。演示码 `RMP-PRO-2026-OPEN` 仅限非生产环境或显式开启 `ALLOW_DEMO_LICENSE=true`。

### ADR-05：Local-First 双槽防丢存储与多文档底座
- **决策与实现（P0-2 已落地，`src/core/storageRepository.ts`）**：
  1. **版本化校验信封**：所有核心写入封装为 `StorageEnvelope<T>`（`schemaVersion`、`updatedAt`、`checksum`、`data`），读取时先校验 JSON 与校验和再执行 `migrateResumeDocument`，自动向后兼容升级历史纯 JSON。
  2. **双槽滚动写入与冷备恢复**：活跃简历仅在 Schema 校验与主槽 `rmp_active_resume_v1` 写入成功后，才同步推进兜底槽 `rmp_active_resume_last_good_v1`。若主槽损坏，先将原始坏文本原样归档至环形冷备槽（`rmp_corrupt_backup_*`，上限 3 份）以便用户导出抢救，再自动回滚至 `last_good`；发生 `QuotaExceededError` 时自动淘汰最旧冷备后重试一次。
  3. **多文档与头像存储预留**：同步建立 `rmp_doc_index_v1` + `rmp_doc_item_<id>` 多文档索引（支持 `role: 'master' | 'tailored'`、`parentId`、`targetJobTitle`）与 IndexedDB 头像仓库（`jianjiang_assets_v1` / `avatars`），为 P1 一母多投与证件照能力提供无破坏升级底座。

### ADR-06：零外部字体系统稳态栈、真实 mm 物理标尺防断页与隔离 iframe 矢量打印
- **决策与实现（P0-3 已落地，`src/index.css` + `src/templates/renderer/A4PageCanvas.tsx` + `paginationEngine.ts` + `printChannel.ts`）**：
  1. **去除 Google Fonts，切换系统稳态字体栈**：`index.html` 与 `src/index.css` 不再请求外部 Google Fonts CDN，统一使用覆盖 macOS / Windows / Linux 的原生中英字体栈（无衬线 `PingFang SC / Hiragino Sans GB / Microsoft YaHei / Noto Sans CJK SC`；衬线 `Songti SC / STSong / SimSun / Noto Serif CJK SC`；等宽 `JetBrains Mono / SFMono-Regular / Consolas`），彻底消除国内网络字体超时、FOUT 抖动与断页漂移。
  2. **真实 210mm × 297mm 标尺与单趟 O(N) 防断页**：`A4PageCanvas` 挂载不可见 `.a4-mm-ruler` 实测设备真实 `pxPerMm` 与页高（即使外层经过 `transform: scale(...)` 缩放也能准确还原），结合 `ResizeObserver` + `document.fonts.ready`（120ms 防抖）运行 `applyDomPaginationPass`。核心算法 `computePageBreakPushOffsets` 脱离 DOM、单趟 O(N) 计算最小 `marginTop` 推挤偏移：标题块（`keepWithNext`）与后续首行联合防孤悬，常规原子条目防腰斩，超长条目（`allowSplit`）允许自然跨页不造整页留白，并在预览态按实测 `pageHeightPx` 整数倍绘制真实物理分页虚线。
  3. **隔离 `<iframe>` 原生矢量打印通道**：坚持浏览器原生矢量打印（拒绝 `html2canvas` 截图位图 PDF 破坏 ATS 文本检索）。`printChannel.ts` 带 2500ms 字体超时门禁等待就绪，在隐藏 `<iframe>` 中一次性克隆 A4 画布、清洗 `\u00A0` / 软连字符 / 零宽字符（`sanitizePrintableText`）、注入精确 `@page { size: 210mm 297mm; margin: 0 }` 与侧栏 `position: fixed` 跨页背景贯通层，打印后通过 `afterprint`（及 60s 兜底）自动回收 `<iframe>`，彻底隔离 React Aria / BoardUI Portal 与工作台壳层。

---

## 四、演进路线图索引

P0 安全/存储/排版底座收官后，后续 **P1-A（视觉审美与交互升级）→ P1-B（一母多投、英译与面试弹药中枢）→ P2（原生 OOXML DOCX、乱码 CMap 熔断、独立 ATS 体检台与 E2E 门禁）** 全量规划与 5 条不碰红线，详见 [`docs/ROADMAP.md`](./docs/ROADMAP.md)。
