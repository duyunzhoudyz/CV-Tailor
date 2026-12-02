<!-- README_SYNC: source=working-tree; updated=2026-12-02 -->

<div align="center">

简体中文 · [English](./README.en.md)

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

**一份母版，按岗位 JD 零编造定制可检索的 A4 简历。**

面向技术人、产品商业岗与双语求职者的本地优先（Local-First）Web 简历工作台：免注册、数据默认只存浏览器；先用确定性规则引擎跑完六维 ATS 体检与 JD 缺口分析，再按需接入你自己的模型密钥（BYOK）做防编造改写与增量双语翻译，最后按真实 `210mm × 297mm` 物理标尺导出可检索矢量 A4 PDF、原生 OOXML `.docx` 与单岗位投递包。

作者：[duyunzhoudyz](https://github.com/duyunzhoudyz) · 全仓源码以 [MIT 协议](./LICENSE) 开源，支持自由自托管与二次开发；官方托管站 [cv-tailor.win](https://cv-tailor.win) 免注册即开即用（商业边界透明声明见 [`LICENSING.md`](./LICENSING.md)）。

如果这个项目帮你在改简历时少踩了坑，点一个 [Star](https://github.com/duyunzhoudyz/CV-Tailor/stargazers)，方便下次换工作时随时找回，也让更多正在投简历的人看到它。

[![GitHub stars](https://img.shields.io/github/stars/duyunzhoudyz/CV-Tailor?style=flat&logo=github&label=Stars)](https://github.com/duyunzhoudyz/CV-Tailor/stargazers)
[![Official Site](https://img.shields.io/badge/Website-cv--tailor.win-0F172A.svg)](https://cv-tailor.win)
[![CI & Pages](https://github.com/duyunzhoudyz/CV-Tailor/actions/workflows/ci-deploy.yml/badge.svg)](https://github.com/duyunzhoudyz/CV-Tailor/actions/workflows/ci-deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node-%3E%3D22.13.0-339933.svg?logo=node.js&logoColor=white)](./.nvmrc)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg?logo=typescript&logoColor=white)](./tsconfig.json)
[![Tests](https://img.shields.io/badge/tests-940_passing-2EA043.svg)](./docs/VERIFICATION_REPORT.md)
[![Deploy](https://img.shields.io/badge/Deploy-Cloudflare_Pages_%7C_Vercel_%7C_GitHub_Pages-111827.svg)](#三平台自托管能力对照)

[在线体验](https://cv-tailor.win) · [本质区别](#解决什么问题和常见方案有什么不同) · [五大核心引擎](#工作台实景与五大核心引擎) · [快速开始](#快速开始与三平台部署) · [Free vs Pro](#免费基础版-vs-官方托管-pro) · [21 套模板](#21-套-a4-模板库概览) · [Agent 速查](#agent--developer-quick-reference) · [文档导航](#项目文档导航)

</div>

> **先看结论**：这不是「把简历丢给 AI 重写一遍」的套壳工具。它把简历优化拆成两层——**能离线跑完的确定性规则层**（六维体检、JD 缺口分析、0 秒离线试修、双轨 ATS 透视、A4 精排与导出）和**按需接入的模型层**（自带 BYOK 密钥）。没有 Key，第一层整套照样能用；配了 Key，也不会允许模型凭空编造你的数字。

<div align="center">

<img src="./docs/assets/landing-hero.png" width="880" alt="CV-Tailor 官网首屏：交互式实时 A4 模板与色板预览，无需登录即可进入工作台或独立 ATS 体检" />

*官网首屏（`#/`）支持直接切换真实 A4 模板与出版级色板；所有履历数据默认仅保存在你的浏览器本地。*

</div>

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

## 解决什么问题，和常见方案有什么不同

直接让聊天 AI 改简历，问题不在文笔，而在**你没法验证它顺手补上的「QPS 提升 300%」和把「参与」吹成的「主导」**；用 Word 或订阅制模板站，问题不在模板多不多，而在**改出十几个岗位版本后弄丢母版细节，导出时还要么碰上付费水印、要么拿到一张 ATS 读成空白的截图 PDF**。

CV-Tailor 把母版管理、确定性体检、防编造改写、双轨机筛和物理 A4 印前导出收进同一个免注册的纯前端工作台：

| 关键维度 | 直接让通用聊天 AI 改 | 订阅制在线简历模板站 | CV-Tailor（简小匠） |
| --- | --- | --- | --- |
| **隐私与数据归属** | 履历与联系方式进入第三方对话日志 | 强制手机号/邮箱注册，简历入云端库 | **Local-First 纯浏览器存储**：免注册、零云端简历库；校验和双槽滚动写入（`primary` + `last_good` + 3 份损坏冷备），证件照隔离存于 IndexedDB |
| **一母多投可追溯** | 对话刷新即失忆，上一版措辞找不回 | 多份草稿按份数锁死，改完无法跨版回流 | **1 份母版 → 批量 JD 队列**：按岗位派生定向版，支持重排感知字段/词级 Diff 回合并（Pro）与本地版本快照回滚 |
| **防编造与指标真实性** | 缺数就编百分比，满屏「抓手/赋能」，把「参与」拔成「主导」 | 纯空白文本框，或无风控的一键扩写 | **单一方法论契约 + `aiRiskGuard`**：封禁 5 类空话、锁定 3 档职责归属，候选先过涨分预演门禁；跨经历隔离数字，缺数一律输出 `[待补充指标: ...]` |
| **JD 关键词与确定性打分** | 凭语感判断「像不像」，同份简历结论每次漂移 | 缺少稳定体检基线，难以定位硬性技能缺口 | **纯函数六维体检 + 符号感知词法**：按 8 类求职阶段动态调权，同份简历永远同分；精准匹配 `.NET`/`C++17`/`Go` 与 40 组同义词，拆分「母版可召回」与「真缺口」 |
| **措辞精修与离线试修** | 改完只能整篇重读、肉眼比对差异 | 很少提供结构化措辞精简或离线改写预览 | **不配 Key 也能先看红绿 Diff**：重复动词分散、孤行裁切与时间线/时态审计；0 秒本地生成 XYZ / CAR / 紧凑 3 套试修方案 |
| **海内外双轨 ATS 与投递** | 只出纯文本，不感知排版串栏与网申字段 | 花哨双栏/进度条干扰机筛，海内外一版通投 | **国内/海外双轨仿真 + 一键投递**：国内校验教育四要素与全职/实习切分（北森/Moka/Boss），海外校验双语 EEO 合规与双栏串行（Workday/Greenhouse/Lever）；配双轨网申复制、Boss `<=120` 字招呼语及单岗位 ZIP 投递包（Pro） |
| **中英双语增量维护** | 整篇重译冲掉手改段落，数字与单位易漂移 | 中英文拆成两份文件手工同步，改一处漏一处 | **Block 级增量精译工作台（Pro）**：按模块指纹仅重译改动块，支持手动加锁已确认段落、术语表保真与中英数值量纲核验，可一键派生独立英文版 |
| **A4 排印、导出与 BYOK 成本** | 改完手工转贴 Word/LaTeX 调边距，反复贴提示词 | 免费导出加水印或伪截图 PDF，绑定单一模型卖积分 | **ISO `210mm × 297mm` 引擎 + 模型无关 BYOK**：21 套模板（4 套免费无水印、17 套 Pro 真简历实时试穿）、全彩/黑白省墨双模矢量 PDF + 原生 `.docx`；5 协议 × 12 预设自带 Key 或连本地 Ollama，零中间商加价 |

### 可核实的仓库证据与坦诚边界

**可核实的证据：**

- **单一事实源（SSOT）防漂移**：打分、6 秒 F 型速读与孤行精简共用 [`src/methodology/methodologyContract.ts`](./src/methodology/methodologyContract.ts)；21 套模板（[`src/templates/templateCatalog.ts`](./src/templates/templateCatalog.ts)）与 5 大 BYOK 协议（[`src/byok/byokProtocols.ts`](./src/byok/byokProtocols.ts)）在 CI 由 `npm run docs:check` 持续校验对齐。
- **测试与 7 道 CI 门禁兜底**：当前 **36 个 Vitest 测试套件 / 940 项单元与集成测试全部通过**，CI 串联 `npm audit --omit=dev`（生产依赖 **0 高危漏洞**）、`typecheck`、`lint`、`docs:check`、`test`、`build`、`check:pdf-assets` 7 道门禁。
- **确定性规则层 100% 离线可跑**：六维评分、JD 缺口分析、双轨 ATS 透视、0 秒离线试修、A4 排版与单份导出均不依赖网络或 API Key；断网打开 `#/ats` 也能完成完整诊断。

**把已知边界说在前面：**

1. **离线 ATS 体检是确定性结构模拟，不是商业 ATS 私有算法**：`0–100` 诊断分衡量结构可解析度、STAR/XYZ 完整度、量化密度与 JD 实证对齐度，不等于录用率，也不能保证北森 / Moka / Workday 等厂商的最终内部打分。
2. **不内置免费大模型额度**：规则层无需 Key 且永久免费；需要模型参与改写、批量精修或双语翻译时，请自带 BYOK 密钥或连接本机 Ollama。
3. **矢量 PDF 依赖桌面浏览器原生打印管线**：推荐桌面端 Chrome / Edge 120+（打印边距设「无」、勾选「背景图形」）。单岗位投递包 ZIP 刻意只打包原生 `.docx` 与 3 份 Markdown 文档，拒绝塞入模糊且不可检索的前端截图伪 PDF。
4. **纯静态托管无 Serverless 运行时**：部署在 GitHub Pages 时，`/api/byok-proxy` 与 `/api/license` 不可用；支持浏览器 CORS 直连的服务商与本机 Ollama 仍完整可用。
5. **只产出可审阅候选材料，不做自动海投**：不爬招聘网站、不代为批量海投；最终投递内容的事实准确性由求职者本人把关。

---

## 工作台实景与五大核心引擎

| 主工作台双栏精排与物理标尺（`#/studio`） | 独立免登录 ATS 免费体检台（`#/ats`） | 纯前端多 JD 批量队列诊断 |
| :---: | :---: | :---: |
| ![主工作台双栏精排与物理标尺](./docs/assets/studio-workspace.png) | ![独立免登录 ATS 免费体检台](./docs/assets/ats-standalone.png) | ![纯前端多 JD 批量队列诊断](./docs/assets/batch-jd-queue.png) |
| 左栏编辑与方法论诊室联动，右栏按 `210mm × 297mm` 实时测高分页 | 拖入 PDF / DOCX 或粘贴文本即刻六维诊断与 CMap 乱码检测 | 一次粘贴多份岗位 JD，按匹配度排序并拆分「母版可召回」与「真缺口」 |

### 1. Local-First 一母多投底座（Master → 批量 JD 队列 → 重排级 Diff）

- **1 份全量母版 + 批量 JD 队列**：把全部历史项目沉淀进 1 份母版简历，在批量队列中用 `---`、`===` 或 `# 岗位：` 一次粘贴多份 JD，浏览器本地实时算分、按匹配度排序并支持随时中止。缺失关键词会对照母版拆分为**「母版已有实证、可一键零编造召回」**与**「真实能力缺口」**。
- **重排感知跨版本 Diff 与防丢存储**：派生岗位定向版后，`versionDiff.ts` 通过「稳定 ID 优先 + 语义键回退」双趟配对，精准标出字段/词级增删与**条目/要点顺序重排**，支持把打磨好的要点按条回合并至母版。底层由校验和 `StorageEnvelope` 双槽滚动写入（`primary` + `last_good` + 最多 3 份损坏冷备）与本地快照兜底，证件照独立存至 IndexedDB。

### 2. 零编造方法论优化引擎（不配 API Key 也能跑）

- **单一契约与涨分预演门禁**：`methodologyContract.ts` 统一约束打分、6 秒 F 型速读（`recruiterSkimEngine.ts`）与精简引擎——硬封禁 `抓手`/`赋能`/`闭环`/`沉淀`/`撬动` 5 类空话，锁定「协同参与 / 独立承担 / 带队主导」3 档职责归属（原句「参与/协助」绝不越级吹成「主导」）。候选展示前先跑 `simulateBulletScoreDelta`，凡引入套话、弱化动词或造出超 2.5 行文字墙的直接扣分拦截。
- **两阶段 STAR / XYZ / CAR 证据槽微追问与 0 秒离线试修**：`quantificationCoach.ts` 自动揪出缺失的「规模（Scale）/ 机制（Mechanism）/ 结果（Impact）」槽位，提供点选微追问胶囊与校招压测预设。填入真实前后数据后，严格区分**绝对百分点（`+pp`）**与**相对变化率（`+%`）**；无需联网或 Key，0 秒本地生成 **XYZ 量化成果、CAR 疑难攻坚、一页紧凑精简** 3 套红绿词级 Diff。
- **跨经历作用域数字隔离（`aiRiskGuard`）**：启用大模型改写时，Post-LLM 风控按 `targetRef`（`section:itemId:bulletId`）隔离各段经历事实，杜绝把 A 项目延迟串写进 B 公司；同步拦截指标张冠李戴（`METRIC_OBJECT_SWAPPED`）与未证实硬技能硬塞（`UNVERIFIED_SKILL_ADDED`）。基于精确非百分比基线算出的派生比例标为 `DERIVED_RATIO`（默认不自动勾选，需人工确认），无依据处强制保留 `[待补充指标: ...]`。
- **符号感知词法、40 组同义词图谱与时间线/时态审计**：`techLexicon.ts` 完整保留 `.NET`、`C++17`、`C#`、`Node.js`、`CI/CD`、`HTTP/2` 与 `Vue3 ↔ Vue 3`，严防把 `C端`/`C轮`/`B2C`/`Objective-C` 误判为 `C` 语言，或把 `ready to go`/`go live`/`go-to` 误判为 `Go` 语言；内置 40 组海内外 ATS 等价词（如 `K8s ↔ Kubernetes`、`RAG ↔ 检索增强生成`）。`resumeAuditEngine.ts` 同步检查时间倒挂、全职经历重叠（预留 1 个月交接容差）与英文离职经历误用现在时。

### 3. 海内外双轨投递闭环与中英增量精译

- **双轨 ATS 透视（`AtsXrayInspector`）**：内置 PDF 字体 CMap / 私有区乱码自动熔断，并提供一键切换的双轨仿真——**国内轨**检查北森、Moka、Boss 直聘关注的**教育四要素（院校 / 学历 / 专业 / 精确年月）**与全职/实习年限切分；**海外轨**检查 Workday、Greenhouse、Lever 审查的双语 EEO 反歧视红线（拦截年龄、出生日期、婚育、政治面貌与证件照风险，同时豁免「目标用户年龄 25–35 岁」等业务描述）、英文标题/日期规范，以及按当前模板实时模拟的双栏横向串行结果。
- **双轨网申一键复制与 Boss 120 字招呼语**：`QuickApplyCopyModal.tsx` 将界面语言与投递包解耦——海外包对未翻译中文字段严格留空，绝不混入汉字污染英文网申表；国内包自动从已证实技能与无占位符的量化句组装 `<=120` 字 Boss 直聘零编造招呼语，绝不腰斩数字。
- **一岗一包 ZIP 投递包（`jobDeliveryPack.ts`，Pro）**：单岗位一键打包 4 份文件——原生可编辑 `.docx`、`01-change-receipt.md`（含对照基线核验的**零幻觉证据锁收据卡**）、`02-cover-letter.md`（仅引用真实匹配经历的求职信）与 `03-interview-prep.md`（绑定已采纳量化句与版本 Diff 的面试深挖提纲）。
- **增量双语翻译工作台（`bilingualTranslator.ts`，Pro）**：按区块哈希指纹仅重译改动块，支持手动锁定已润色段落（`lockedBlockIds`）、公司/职级术语表保真与中英数值量纲核验，支持一键派生独立英文版。

### 4. ISO A4 印前排版引擎与智能隐私脱敏

- **21 套 A4 模板与 24 套色板**：内置 4 套 MIT 免费 + 12 套 Pro 行业 + 5 套 Pro 旗舰模板（全部 17 套 Pro 支持在画廊用本人真实简历免费实时试穿），配 24 套三联色板（12 免费 + 12 Pro）与离线跨端双字体栈（可选接入自有 Cloudflare R2 `cn-font-split` 切片字体，`2500ms` 超时静默回退）。
- **物理毫米标尺、单趟分页与一键压至 1 页**：`A4PageCanvas.tsx` 用 `210mm × 297mm` 物理标尺实测当前 DPI；`paginationEngine.ts` 执行单趟 `O(N)` 防断页推挤，保证标题 `keepWithNext` 不孤悬页底，4 条以上要点的长经历支持按单条 `<li>` 细粒度自然跨页。`onePageFitter.ts` 在 `<=7` 步二分内压至 1 页并严守中文字号 `>=8.5pt`、行高 `>=1.28`、上下边距 `>=9.5mm` 底线，联动 `proseTightenerEngine.ts` 裁切仅溢出两三字的孤行。
- **原彩 / 省墨双模打印与多格式无损导出**：`printChannel.ts` 通过隔离 `<iframe>` 输出可检索矢量 PDF，默认电子投递原彩，一键开启办公黑白激光省墨模式（`inkSafePrint`）；同步支持原生三骨架 OOXML `.docx`、JSON Resume v1 与 Markdown。
- **保护高校与技术词边界的隐私脱敏**：`importExport.ts` 在预览、PDF、`.docx` 与 ZIP 导出中同步擦除姓名、电话、邮箱、主页、雇主与头像，并通过边界保护确保中国高校名称与拉丁技术复合词不被误伤截断。

### 5. 模型无关 BYOK（5 协议 × 12 预设）与双端无日志中继

API Key 默认只存当前标签页 `sessionStorage`（关闭即销毁），并与 `protocol + origin + basePath` 目标身份强绑定，切换网关不会泄露原 Key：

| 规范协议 ID（[`src/byok/byokProtocols.ts`](./src/byok/byokProtocols.ts)） | 端点路径 | 鉴权头 | 覆盖服务与预设（共 12 个开箱预设） |
| --- | --- | --- | --- |
| `openai-chat-completions` | `/chat/completions` | `Authorization: Bearer` | DeepSeek、通义千问、Kimi、智谱 GLM、MiniMax、硅基流动、OpenAI、自定义兼容网关 |
| `openai-responses` | `/responses` | `Authorization: Bearer` | OpenAI Responses API（`gpt-4.1`、`gpt-4.1-mini`、`o4-mini` 等） |
| `anthropic-messages` | `/messages` | `x-api-key` + `anthropic-version` | Anthropic Claude 原生接口（支持浏览器直连与可选中继回退） |
| `ollama-chat` | `/api/chat` | 本地免鉴权 | 本机 Ollama 离线推理（`http://localhost:11434`，NDJSON 流式） |
| `gemini-generate-content` | `/v1beta/models/{model}:generateContent` | `x-goog-api-key` | Google Gemini 原生接口（SSE 流式 `:streamGenerateContent?alt=sse`） |

- **推理链清洗、HTTP `400` 自动降级与视觉实测**：`jsonExtractor.ts` 安全剥离 `<think>` / `<thought>` 思考块而不破坏 JSON 字符串；当模型或网关返回 HTTP `400` 拒绝 `temperature`、`top_p`、`seed`、`response_format`、`responseMimeType` 或 `thinking` 等可选字段时，`byokClient.ts` 自动剥离被拒字段并重试（最多 3 次）。内置双色互换 PNG + 无图对照的三步视觉能力实测探针。
- **Vercel 与 Cloudflare Pages 双端同构零日志中继**：同时内置 Vercel（`api/byok-proxy.ts`）与 Cloudflare Pages Functions（`functions/api/byok-proxy.ts`）两套防 SSRF 零日志代理，强制 DNS 解析固定、私网与云元数据 IPv4/IPv6 全阻断、Origin 白名单、`60 req/min` 限流与 `4 MiB` 上限。完整配置见 [`docs/BYOK_PROVIDERS.md`](./docs/BYOK_PROVIDERS.md)。

---

## 快速开始与三平台部署

### 在线即用与三入口路由

不想装环境？直接打开 **[https://cv-tailor.win](https://cv-tailor.win)**，或直奔 **[`#/ats`](https://cv-tailor.win/#/ats)** 跑一次完整六维体检——免注册，也不用填 Key。双兼容路由（`src/core/appRouter.ts`）提供三个入口：

| Hash 路由 | Path 路由（Cloudflare / Vercel） | 用途 | 登录 / API Key |
| --- | --- | --- | --- |
| `#/` | `/` | 官网首页：实时切换 A4 模板与色板、加载 4 套求职样本 | 免登录 / 无需 Key |
| `#/studio` | `/studio` | 主工作台：母版管理、批量 JD 队列、方法论诊室、翻译与导出 | 免登录（仅在线 AI 改写/精译需自有 Key） |
| `#/ats` | `/ats` | 独立 ATS 体检台：拖入 PDF/DOCX 或粘贴文本即刻六维诊断并一键导入工作台 | 免登录 / 无需 Key |

### 本地开发启动（3 行命令）

环境要求：**Node.js `>=22.13.0`**（根目录 [`.nvmrc`](./.nvmrc) 已锁定 22）、**npm `>=10.0.0`**。

```bash
git clone https://github.com/duyunzhoudyz/CV-Tailor.git && cd CV-Tailor
npm ci
npm run dev
```

打开终端输出地址（默认 `http://localhost:5173`）。开发模式下 `vite.config.ts` 会自动挂载 `/api/byok-proxy` 与 `/api/license` 中间件，无需额外启动后端。

### 三平台自托管能力对照

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fduyunzhoudyz%2FCV-Tailor)

| 能力项 | Cloudflare Pages（官方主站同构） | Vercel 全栈部署 | GitHub Pages 纯静态镜像 |
| --- | --- | --- | --- |
| `#/`、`#/studio`、`#/ats` 路由 | 完整支持（Path + Hash） | 完整支持（Path + Hash） | 完整支持（自动 Hash，零 404） |
| 六维体检、双轨 ATS、批量 JD、离线试修、A4 导出 | 完整支持（纯前端本地执行） | 完整支持（纯前端本地执行） | 完整支持（纯前端本地执行） |
| CORS 直连 BYOK 服务商与本机 Ollama | 完整支持 | 完整支持 | 完整支持 |
| `/api/byok-proxy` 零日志防 SSRF 中继 | **开箱内置**（`functions/api/byok-proxy.ts`） | **开箱内置**（`api/byok-proxy.ts`） | 不可用（无 Serverless 运行时） |
| `/api/license` 卡密核销与换机迁移 | **开箱内置**（`functions/api/license.ts` + Upstash Redis） | **开箱内置**（`api/license.ts` + Upstash Redis） | 不可用（运行社区免费版） |
| `CSP` / `HSTS` / `X-Frame-Options` 安全响应头 | 自动下发（[`public/_headers`](./public/_headers)） | 自动下发（`vercel.json`） | GitHub Pages 默认头 |
| R2 `cn-font-split` 切片字体（可选） | 原生 Cloudflare R2（`2500ms` 回退） | 可选（自建 R2 / CDN） | 可选（自建 R2 / CDN） |

环境变量与运维说明见 [`.env.example`](./.env.example)、[`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md)、[`docs/LICENSE_AND_SHOP_OPERATIONS.md`](./docs/LICENSE_AND_SHOP_OPERATIONS.md) 与 [`docs/R2_FONT_SPLIT.md`](./docs/R2_FONT_SPLIT.md)。

---

## 免费基础版 vs 官方托管 Pro

全仓源码（含 21 套模板渲染器、方法论引擎、导出管线与 Serverless 接口）均按 **[MIT 协议](./LICENSE)** 开放，不做代码混淆；Pro 属于官方托管站点提供的增值服务，定价与权限边界严格对照 [`src/core/editionManager.ts`](./src/core/editionManager.ts) 与 [`LICENSING.md`](./LICENSING.md)：

| 能力维度 | 免费基础版（¥0 永久免费） | 官方托管 Pro（¥8.8/月 或 ¥28.8 永久买断） |
| --- | --- | --- |
| **A4 精排模板** | 4 套 MIT 基础模板永久无水印导出；**画廊支持用本人真实简历免费实时试穿全部 17 套 Pro 模板** | 解锁全部 21 套模板（4 基础 + 12 行业高阶 + 5 出版级旗舰）无水印导出 |
| **色板与双字体栈** | 12 套精选色板 + 全部离线双字体栈与 5 套配对 + 可选 R2 切片字体 | 全部 24 套出版色板 + 自定义任意 Hex 品牌主色自动推导 |
| **文档库与跨版本 Diff** | 2 份文档（1 份母版 + 1 份定向版） | **无限**岗位定向版 + 跨版本重排感知字段/词级 Diff 回合并 |
| **本地版本快照** | 2 份历史快照回滚 | 30 份历史快照回滚 |
| **确定性体检、离线试修与导入** | 完整六维评分、独立 `#/ats`、双轨 X-Ray、多 JD 批量队列、0 秒三风格离线试修、老简历 PDF/DOCX 解析导入 | 同左 + **ATS X-Ray 完整诊断报告导出** |
| **BYOK 在线改写与双语** | 单条经历 BYOK 精修、微追问胶囊与跨作用域 `aiRiskGuard` 校验 | **全篇批量改写**、**Block 级增量双语翻译工作台**（均需自备 BYOK 密钥） |
| **单份导出 vs 一岗一包交付** | **单份永久无水印**：全彩/省墨矢量 PDF、原生 `.docx`、JSON Resume v1、Markdown、双轨网申一键复制 | 同左（覆盖全部 21 套版式）+ **一岗一包（ZIP）投递包**与**面试深挖弹药库** |

> **本地开发评估说明**：本地执行 `npm run dev` 时，「版本与权益」弹窗会开放开发者预览开关与演示激活码（`RMP-PRO-2026-OPEN`），便于调试全部 21 套模板与 Pro 链路；生产构建中自动彻底移除。

---

## 21 套 A4 模板库概览

21 套模板的精确 ID、布局骨架与压缩曲线以 [`src/templates/templateCatalog.ts`](./src/templates/templateCatalog.ts) 与 [`docs/TEMPLATES_AND_METHODOLOGY.md`](./docs/TEMPLATES_AND_METHODOLOGY.md) 为单一事实源；新增自定义模板的 4 步清单见 [`docs/TEMPLATE_AUTHORING.md`](./docs/TEMPLATE_AUTHORING.md)：

| 分类 | 数量（免费 / Pro） | 模板 ID 与典型适用人群 |
| --- | --- | --- |
| **研发 / AI 工程** | 4（2 / 2） | `ats-standard`（免费）、`silicon-architect`（免费）、`geek-sample-programmer`、`ai-architect-pro` — 大厂前后端、系统架构、大模型与 Agent 工程 |
| **校招 / 实习** | 3（1 / 2） | `campus-scholar`（免费）、`chinese-latex-clean`、`campus-honors-pro` — 教育置顶、硕博秋招春招、名校管培与选调 |
| **双语 / 外企** | 2（1 / 1） | `bilingual-modern`（免费）、`global-bilingual-pro` — 外企 MNC、跨境出海、跨国远程团队 |
| **产品 / 商科 / 投行** | 3（0 / 3） | `product-growth-pro`、`geek-pm-classic`、`finance-consulting-pro` — 增长/商业化 PM、商业分析、MBB 咨询与纯黑 WSO 金融投研 |
| **设计 / 创意** | 2（0 / 2） | `sidebar-ink-pro`、`swiss-minimal` — UI/UX 设计、设计工程、包豪斯网格品牌创意 |
| **管理 / 学术** | 2（0 / 2） | `executive-slate-pro`、`academic-research-pro` — 业务总监/VP、博士后与教职（含 `[1][2]` 期刊悬挂编号） |
| **旗舰惊艳系列（Signature）** | 5（0 / 5） | `editorial-monograph-pro`、`deedy-modern-pro`、`atelier-swiss-pro`、`executive-ivory-pro`、`kinetic-tech-pro` — 出版衬线专著、30/70 现代硅谷双栏、建筑序号网格与前沿深空科技旗舰 |

---

## Agent / Developer Quick Reference

本节面向 AI Coding Agent、代码审查工具与二次开发者，提供零歧义的机器可读索引、门禁命令与架构不变量（BoardUI 设计规范详见根目录 [`AGENTS.md`](./AGENTS.md)）。

### 1. 项目元数据（Project Metadata）

| 属性 | 已核实事实值 | 权威来源 |
| --- | --- | --- |
| **架构形态** | Local-First 纯前端 React SPA + 可选无状态 Serverless API | [`package.json`](./package.json) · [`vite.config.ts`](./vite.config.ts) |
| **运行时要求** | Node.js `>=22.13.0` · npm `>=10.0.0` | [`.nvmrc`](./.nvmrc) · [`package.json`](./package.json) |
| **核心技术栈** | React `19.1` · TypeScript `5.8` · Vite `6.3` · Tailwind CSS `4.1` · React Aria / BoardUI · Zod `4.6` | [`package.json`](./package.json) · [`tsconfig.json`](./tsconfig.json) |
| **文档与密码学库** | `pdfjs-dist`（本地 `cmaps` + `standard_fonts`）· `mammoth` · `jszip` · `@noble/curves`（Ed25519） | [`package.json`](./package.json) |
| **资产规模基线** | `21` 套 A4 模板 · `24` 套色板 · `5` 大 BYOK 协议 · `12` 个服务商预设 | [`scripts/docs-check.mjs`](./scripts/docs-check.mjs) |
| **自动化验证基线** | `36` 个 Vitest 套件 / `940` 项测试通过 · `npm audit --omit=dev` `0` 高危漏洞 | [`docs/VERIFICATION_REPORT.md`](./docs/VERIFICATION_REPORT.md) · [`.github/workflows/ci-deploy.yml`](./.github/workflows/ci-deploy.yml) |
| **源码许可证** | MIT License（商标与托管 Pro 边界见 `LICENSING.md`） | [`LICENSE`](./LICENSE) · [`LICENSING.md`](./LICENSING.md) |

### 2. 仓库与模块路径地图（Repository & Module Map）

```text
CV-Tailor/
├── src/
│   ├── App.tsx                          # 主工作台容器（#/studio）与全局状态编排
│   ├── core/
│   │   ├── resumeSchema.ts              # ResumeDocument Zod Schema、迁移归一化与确定性哈希
│   │   ├── storageRepository.ts         # 校验和 StorageEnvelope 双槽存储、3 份冷备与多文档库
│   │   ├── versionDiff.ts               # 稳定 ID + 语义键配对、字段/词级与重排感知 Diff
│   │   ├── bilingualTranslator.ts       # Block 哈希增量译、lockedBlockIds 保护、术语表与量纲核验
│   │   ├── importExport.ts              # 原生三骨架 OOXML .docx、JSON Resume v1 与边界保护脱敏
│   │   ├── jobDeliveryPack.ts           # 单岗位 ZIP 投递包（.docx + 证据锁收据 + 求职信 + 面试提纲）
│   │   ├── editionManager.ts            # Free vs Pro 权益目录（EDITION_CATALOG SSOT）
│   │   ├── licenseService.ts            # 客户端 Ed25519 同步验签与设备指纹绑定
│   │   ├── documentParser/              # PDF.js CMap 乱码熔断提取、DOCX 解析与规则/AI 映射
│   │   └── appRouter.ts / i18n.tsx      # Path + Hash 路由 (#/, #/studio, #/ats) 与 zh-CN / en-US
│   ├── methodology/
│   │   ├── methodologyContract.ts       # 单一方法论契约：禁用空话、3 档职责词库与涨分预演门禁
│   │   ├── resumeAuditEngine.ts         # 确定性六维体检（8 阶段动态权重）、时间线与英文过去时审计
│   │   ├── techLexicon.ts               # 符号感知词法 (.NET/C++17/Go/C 防误判) 与 40 组 ATS 同义词图谱
│   │   ├── quantificationCoach.ts       # STAR/XYZ 三槽微追问、pp vs % 换算与 0 秒三风格离线试修
│   │   ├── aiRiskGuard.ts               # Post-LLM 风控：targetRef 跨经历数字隔离、张冠李戴与未证实技能拦截
│   │   ├── proseTightenerEngine.ts      # 重复动词分散、孤行保义省行与技能前缀清洗
│   │   ├── jdGapAnalyzer.ts             # JD 拆解、母版实证可召回 vs 真实缺口分级
│   │   └── batchJdQueue.ts              # 纯前端多 JD 分隔解析、可中止并发队列与定向版派生
│   ├── byok/
│   │   ├── byokProtocols.ts             # 5 大原生协议构造、推理采样豁免与流式帧解析
│   │   ├── byokClient.ts                # 12 预设、目标绑定密钥、HTTP 400 自动降级重试与视觉探针
│   │   ├── jsonExtractor.ts             # 引号安全 <think>/<thought> 剥离与平衡 JSON 提取
│   │   └── promptSecurity.ts            # 零宽/双向控制符清洗与随机 Nonce 防注入围栏
│   ├── templates/
│   │   ├── templateCatalog.ts           # 21 套 A4 模板目录（SSOT）
│   │   ├── designTokens.ts              # 24 套出版色板（12 免费 + 12 Pro）与双字体栈/5 配对
│   │   ├── AtsXrayInspector.tsx         # 国内/海外双轨 ATS 检查、EEO 红线与双栏串行模拟
│   │   ├── r2FontLoader.ts              # 可选 Cloudflare R2 cn-font-split 加载与 2500ms 回退
│   │   └── renderer/                    # templateManifest、A4PageCanvas 物理标尺、paginationEngine、
│   │                                    # onePageFitter 二分压页/弹性满版、printChannel 原彩/省墨打印
│   ├── components/                      # QuickApplyCopyModal、工作台面板与 BoardUI 基础组件库
│   ├── pages/                           # LandingPage.tsx (#/) 与 StandaloneAtsPage.tsx (#/ats)
│   └── __tests__/                       # 36 个 Vitest 单元与 UI 集成测试套件（940 项测试）
├── api/                                 # Vercel Serverless：byok-proxy.ts、license.ts
├── functions/api/                       # Cloudflare Pages Functions 同构接口：byok-proxy.ts、license.ts
├── docs/                                # 全部架构、方法论、BYOK、部署与运维文档
└── scripts/                             # lint-check.mjs、docs-check.mjs、卡密生成与管理 CLI
```

### 3. 7 项一键验证门禁（7-Gate Verification Suite）

提交代码或文档变更前，按 [`.github/workflows/ci-deploy.yml`](./.github/workflows/ci-deploy.yml) 顺序跑通全部 7 项门禁：

```bash
npm audit --omit=dev --audit-level=high
npm run typecheck
npm run lint
npm run docs:check
npm test
npm run build
npm run check:pdf-assets
```

| 门禁命令 | 校验目标与阻断红线 |
| --- | --- |
| `npm audit --omit=dev --audit-level=high` | 审计生产依赖树，阻断任何 High / Critical 级别已知漏洞 |
| `npm run typecheck` | 运行 `tsc --noEmit`，覆盖 `src/`、`api/` 与 `vite.config.ts`，要求 0 错误 |
| `npm run lint` | 运行 `scripts/lint-check.mjs`：强制 BoardUI 语义色 Token，拦截密钥泄露、禁中转残留与 `console.log`/`debugger` |
| `npm run docs:check` | 运行 `scripts/docs-check.mjs`：对齐 21 模板 ID、5 协议 / 12 预设、`.env.example` 全量变量、4 张截图、品牌资产与全仓相对链接 |
| `npm test` | 运行 `vitest run`，覆盖全部 36 个测试套件（940 项单元与集成测试） |
| `npm run build` | 运行 `tsc -b && vite build`，验证生产分包编译与 `pdfjs-dist` 资产拷贝 |
| `npm run check:pdf-assets` | 核验 `dist/pdfjs/cmaps`（`>= 160` 个 `.bcmap`）与 `dist/pdfjs/standard_fonts`（`>= 14` 个字体）齐全 |

### 4. 核心架构与安全不变量（Core Invariants）

1. **纯函数计算/渲染分离与 Local-First 存储兼容**：评分、缺口分析与改写校验均为无 DOM 依赖的纯函数，可在 Node 直接单测；禁止引入云端简历表或登录墙；升级 `ResumeDocument` 字段必须在 `migrateResumeDocument` 提供默认值并保留现有存储键前缀（`rmp_*`、`jj_device_fingerprint_v1`、`jianjiang_assets_v1`）。
2. **零预置密钥与目标强绑定**：严禁硬编码任何计费 API Key 或非官方中转地址；`rmp_byok_secret_v1` 默认仅存 `sessionStorage`，读取前必须校验 `v: 1` 与当前 `protocol + origin + basePath` 一致。
3. **跨作用域事实隔离与 Nonce 防注入围栏**：所有外部输入进 Prompt 前必须经 `promptSecurity.ts` 清洗控制符并包裹随机 Nonce 标签；`aiRiskGuard.ts` 校验单条要点时按 `targetRef` 严格隔离，严禁跨条目混用 `verifiedFacts` 或合并全局技能池。
4. **BoardUI 语义 Token 纪律**：遵循 [`AGENTS.md`](./AGENTS.md)，统一使用语义颜色与复合排版工具类，禁止裸写 `bg-white`、`text-gray-*` 或原始色值破坏深浅色自动切换。
5. **Fail-Closed 授权与 DNS 固定 SSRF 中继**：`/api/license` 缺签名密钥或 Upstash Redis 不可达时必须返回 `500`/`503`（绝不降级内存 Map）；`api/byok-proxy.ts` 与 `functions/api/byok-proxy.ts` 必须维持 DNS 固定、HTTPS 强制与私网/云元数据 IPv4/IPv6 全拦截。
6. **代码与文档 SSOT 同步**：变更模板、BYOK 协议/预设或 `env.*` 环境变量时，同步更新 `docs/TEMPLATES_AND_METHODOLOGY.md`、`docs/BYOK_PROVIDERS.md` 与 `.env.example`，保持 `npm run docs:check` 绿灯。

### 5. 明确 Non-Goals 与已知工程局限

- **明确不做的事（详见 [`docs/ROADMAP.md`](./docs/ROADMAP.md)）**：
  - 不做账号体系、云端简历托管库或跨设备云同步；
  - 不做招聘网站爬虫、职位流、自动海投脚本或求职社区；
  - 不做原生 App、小程序或 Electron 壳，专注现代桌面与响应式 Web 浏览器；
  - 代理层零正文日志，不留存 API Key、简历内容或 JD；
  - 不编造项目指标，也不靠给免费导出加水印或转低清位图倒逼付费。
- **已知工程局限**：
  - 纯图片扫描型旧 PDF 不含底层文本流，本地规则解析器会熔断提示，需改用支持视觉的 BYOK 模型提取或手动粘贴文本；
  - 隐私脱敏基于已填字段变体与启发式正则，外发脱敏稿前建议人工复核自由叙述段落；
  - 不同浏览器打印分页存在细微差异，正式矢量 PDF 导出建议使用桌面端 Chromium（Chrome / Edge 120+）。

---

## 项目文档导航

| 分层 | 文档 | 内容范围 |
| --- | --- | --- |
| **上手与方法论** | [`docs/BYOK_PROVIDERS.md`](./docs/BYOK_PROVIDERS.md) | 5 大协议报文规范、12 预设端点表、本机 Ollama `OLLAMA_ORIGINS`、视觉探测与排错 |
| | [`docs/TEMPLATES_AND_METHODOLOGY.md`](./docs/TEMPLATES_AND_METHODOLOGY.md) | 21 套 A4 模板清单（SSOT）、24 色板/双字体规范、XYZ/STAR/CAR/ATS 决策树与 8 阶段动态权重 |
| | [`docs/FAQ.md`](./docs/FAQ.md) | 高频问题：真简历试穿、一母多投 vs 快照、PDF CMap 熔断、原彩/省墨打印与损坏恢复 |
| **部署与扩展** | [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) | Cloudflare Pages（`cv-tailor.win`）、Vercel 与 GitHub Pages 部署、安全头与环境变量 |
| | [`docs/LICENSE_AND_SHOP_OPERATIONS.md`](./docs/LICENSE_AND_SHOP_OPERATIONS.md) | 自托管 Pro 卡密生成（`generate-shop-keys.mjs`）、Ed25519 密钥对、核销运维与换机迁移 |
| | [`docs/R2_FONT_SPLIT.md`](./docs/R2_FONT_SPLIT.md) | 可选 Cloudflare R2 + `cn-font-split` 切片字体部署与 `2500ms` 静默回退 |
| | [`docs/TEMPLATE_AUTHORING.md`](./docs/TEMPLATE_AUTHORING.md) | 新增自定义 A4 模板 4 步清单、行业词库扩展与 JSON Resume v1 字段映射 |
| **架构与治理** | [`docs/ARCHITECTURE_AND_DECISIONS.md`](./docs/ARCHITECTURE_AND_DECISIONS.md) | 分层系统架构图、开源项目对标与架构决策记录（ADR-01 ~ ADR-11） |
| | [`docs/VERIFICATION_REPORT.md`](./docs/VERIFICATION_REPORT.md) | CI 质量门禁清单、Vitest 测试覆盖矩阵与手动 A4 打印验收清单 |
| | [`docs/ROADMAP.md`](./docs/ROADMAP.md) | 五条产品红线、已交付里程碑与 `v1.1+` 社区共建方向 |
| | [`SECURITY.md`](./SECURITY.md) · [`LICENSING.md`](./LICENSING.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`CHANGELOG.md`](./CHANGELOG.md) · [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) | 安全漏洞私密披露、MIT + 托管 Pro 透明声明、贡献指南、版本日志与行为准则 |

---

## 关注与交流

- 遇到解析边缘案例、分页瑕疵或有新需求：欢迎直接提交 [Issue](https://github.com/duyunzhoudyz/CV-Tailor/issues/new/choose) 或 PR（贡献流程见 [`CONTRIBUTING.md`](./CONTRIBUTING.md)）。
- 如果 CV-Tailor 帮你在求职季省了时间，欢迎点个 **[Star](https://github.com/duyunzhoudyz/CV-Tailor/stargazers)** 或点击右上角 **Watch → Releases** 关注后续版本。
- 安全边界与漏洞问题请走 [`SECURITY.md`](./SECURITY.md) 的私密披露渠道，请勿开启公开 Issue。

---

## 致谢

感谢 React、Vite、Tailwind CSS、React Aria / BoardUI、Zod、PDF.js、mammoth、JSZip、`@noble/curves` 等开源项目的维护者。完整依赖清单见 [`package.json`](./package.json)，各依赖遵循其各自许可证。

---

## 作者的其他开源项目

| 项目 | 简介 |
|---|---|
| [dyz-gongwen-skills](https://github.com/duyunzhoudyz/dyz-gongwen-skills)（公文写作 Skills） | 给机关、学校、企事业单位写材料的 22 个 AI Skill：事实只用给定素材，格式按 GB/T 9704 国标，13 类机检规则把关，涉密内容先停手提醒；支持 7 种 Agent 工具、网页大模型提示词版与政务内网离线使用。 |
| [dyz-plain-talk-decoder](https://github.com/duyunzhoudyz/dyz-plain-talk-decoder)（人话解码器） | 信息降噪与实质提炼助手。用 AI Agent 自动抓取、分类、祛魅与核查文章、通稿和视频，剥离废话与利益方滤镜，讲清事实、潜台词和建议。 |
| [dyz-med-paper-skills](https://github.com/duyunzhoudyz/dyz-med-paper-skills)（医学论文写作 Skills） | 面向中国医生与医学研究生的医学论文写作 Agent Skills，32 个技能覆盖 PubMed 文献检索、统计分析、中英写作、选刊投稿与审稿修回，适用于 Claude Code、Codex。 |
| [dyz-patent-copyright-skills](https://github.com/duyunzhoudyz/dyz-patent-copyright-skills)（专利与软著 Skills） | 专利、软件著作权与技术标准工作的 Agent Skills 与本地工具，只按给定材料起草和核对，产出为待专业审阅的内部候选。 |

---

## 许可证

本仓库全部源码以 **[MIT 协议](./LICENSE)** 开源，可自由克隆、审计、修改与商业自托管；官方品牌名称、Logo 资产及官方托管站 Pro 服务的边界说明见 [`LICENSING.md`](./LICENSING.md)。
