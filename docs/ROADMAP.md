[← 返回首页](../README.md) · [English](../README.en.md) · [架构决策](./ARCHITECTURE_AND_DECISIONS.md) · [模板与方法论](./TEMPLATES_AND_METHODOLOGY.md) · [贡献指南](../CONTRIBUTING.md)

# CV-Tailor（简小匠）产品路线图（Roadmap）

> **官方主站**：[https://cv-tailor.win](https://cv-tailor.win)  
> **核心定位**：一母多投的岗位定制与面试准备中枢  
> **技术底盘**：Local-First 纯 Web SPA + 轻量无状态边缘/Serverless（`/api/byok-proxy`、`/api/license`），原生支持 Cloudflare Pages、Vercel 全栈与 GitHub Pages 静态镜像多平台部署。

本文档记录 **CV-Tailor（简小匠）** 不可突破的 5 条产品边界、`v1.0.0` 已完整落地的 **P0 → P3** 里程碑，以及面向 `v1.1+` 的社区共建方向。

---

## 一、五条不碰红线（Hard Guardrails）

任何版本的迭代与社区 PR 都必须遵守以下 5 条边界：

1. **不建重后端与账号数据库**：不做登录注册中心、不做云端简历托管与跨设备账号同步；全部履历数据默认保存在用户浏览器本地（Local-First），服务端仅保留无状态的 `/api/byok-proxy` 与授权核销 `/api/license`。
2. **不做招聘平台外延功能**：不做职位爬虫、岗位推荐信息流、招聘平台自动打招呼/海投机器人、求职看板（Job Kanban）或社交社区。
3. **专注 Web 浏览器**：不做原生 App、小程序或独立桌面客户端，持续打磨桌面精排与窄屏响应式 Web 体验，保持打开网页即可使用。
4. **不预置平台模型私钥、不留存用户隐私日志**：坚持纯粹 BYOK（自带 API Key）与 `/api/byok-proxy` 零日志原则，绝不记录或留存用户的 API Key、简历原文与 JD 内容。
5. **不编造虚假履历、不以低质导出逼迫付费**：大模型改写严禁凭空捏造数字或经历（缺数一律占位提示）；基础矢量 PDF 导出保持可检索复制且永久无水印，拒绝截图位图 PDF。

---

## 二、里程碑总览

| 阶段 | 核心主题 | 状态 | 关键交付 |
| --- | --- | --- | --- |
| **P0** | 安全红线、防丢存储与 A4 印前底座 | **已交付 (`v1.0.0`)** | 授权 Fail-Closed + Ed25519 7 天票据、SSRF 拦截代理、Prompt Nonce 围栏、双槽冷备存储、零 Google Fonts 系统栈、真实 mm 标尺防断页、隔离 `<iframe>` 矢量打印 |
| **P1-A** | 视觉审美与画布交互体系 | **已交付 (`v1.0.0`)** | 21 套 A4 模板（含 5 套旗舰系列）、24 套出版色板、8 项离线字体选项与 5 套配对、证件照本地裁剪（IndexedDB）、拖拽重排与画布↔表单双向定位 |
| **P1-B** | 一母多投核心工作流与面试准备 | **已交付 (`v1.0.0`)** | 老简历 × JD 联合初诊、一母多投文档库与跨版本 Diff、整份一键英译 + Block 级增量手修与独立英文版派生、3 问情景深挖 + Post-LLM Risk Guard + SSE 流式 + Pro 面试弹药库 |
| **P2** | 深度文档导出、解析加固与质量门禁 | **已交付 (`v1.0.0`)** | 原生 OOXML 三骨架 `.docx` 导出、PDF 字体 CMap 乱码自动熔断、ATS 结构透视台、网申字段一键复制与 CI 资产门禁 |
| **P3** | 多协议 BYOK、增长入口与多 JD 批处理 | **已交付 (`v1.0.0`)** | 5 大 BYOK 协议（12 预设）与 DNS 固定代理加固、官网 Landing Page（`#/`）、独立免登录 ATS 体检页（`#/ats`）、纯前端多 JD 批量队列、可选 R2 `cn-font-split` 切片字体、中英双语 UI 与 `docs:check` 防漂移门禁 |
| **v1.1+** | 社区生态与持续打磨 | **开放共建** | 更多垂直行业模板与词库、高级 ATS 诊断维度、打印与无障碍体验深化 |

---

## 三、`v1.0.0` 已交付阶段详情（P0 → P3）

### P0 · 安全红线、防丢存储与 A4 印前底座
- **授权与代理纵深安全**：`api/license.ts` 移除硬编码回退密钥（Fail-Closed `500`/`503`），强制 Upstash Redis 持久化与限流，签发 7 天有效期 Ed25519 票据，客户端同步验签拦截本地篡改；`api/byok-proxy.ts` 实施 DNS 固定（`fetchPinned`）、Origin 白名单、路径白名单、全量 IPv4/IPv6/云元数据 SSRF 拦截与 4MB 体积边界；`src/byok/promptSecurity.ts` 提供隐形字符清洗与随机 Nonce 围栏。
- **双槽防丢持久化**：`src/core/storageRepository.ts` 落地 `StorageEnvelope` 校验和信封、`primary` + `last_good` 双槽滚动写入、损坏原文环形冷备（最多 3 份）与配额超限自动淘汰恢复。
- **物理标尺与矢量打印**：`A4PageCanvas.tsx` + `paginationEngine.ts` + `printChannel.ts` 实现 `210mm × 297mm` 真实标尺测高、单趟 O(N) 防断页偏移与隔离 `<iframe>` 原生矢量打印。

### P1-A · 视觉审美与画布交互体系
- 扩展至 **21 套 A4 精排模板**（4 套免费 + 12 套 Pro 高阶 + 5 套 Pro 旗舰）与 **24 套出版色板**（12 免费 + 12 Pro + 自定义 Hex 推导）。
- 构建标题/正文双字体独立切换体系（1 项模板自动 + 7 套离线跨端稳态字体栈 + 5 套预设配对）。
- 落地证件照上传裁剪（IndexedDB `jianjiang_assets_v1` 隔离存储）、模块拖拽/键盘重排与点击画布直达表单编辑。

### P1-B · 一母多投核心工作流与面试准备
- **老简历 × JD 联合初诊**与 **一母多投文档库**（免费 2 份 / Pro 无限），支持区分「母版已有可零编造补回」与「真实缺口」，并提供跨版本字段/词级 Diff 合并。
- **整份一键英译 + Block 级增量手修**，支持不覆盖已确认段落并一键派生独立英文版文档。
- **3 问情景深挖 + Post-LLM Risk Guard + SSE 流式响应**与 **Pro 面试弹药库**（高频深挖追问、答题骨架与薄弱点防御话术）。

### P2 · 深度文档导出、解析加固与质量门禁
- **原生 OOXML 三骨架 `.docx` 导出**（`single` / `banner` / `two-column`），支持脱敏隔离与等比头像嵌入。
- **PDF CMap 乱码自动熔断**、`pdfjs-dist` 完整 CMap 与标准字体随包校验，以及面向国内网申系统的纯文本字段一键复制。

### P3 · 多协议 BYOK、增长入口与多 JD 批处理
- **5 大主流 BYOK 协议与 12 预设**：全面覆盖 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Ollama Native (`/api/chat`) 与 Google Gemini Native。
- **独立免登录 ATS 体检页（`#/ats`）与官网（`#/`）**：基于确定性引擎提供零门槛 PDF/DOCX 体检并一键导入 `#/studio`。
- **纯前端多 JD 批量队列**：支持批量粘贴解析、随时中止、按匹配度排序并一键创建对应定向版。
- **可选 Cloudflare R2 `cn-font-split` 切片字体**：内置 4 套字体包，默认关闭零外网依赖，支持 2500ms 超时与离线静默回退。
- **中英双语 UI（`zh-CN` / `en-US`）与双兼容路由**：同步支持 Vercel 与 GitHub Pages，并通过 `npm run docs:check` 持续守护文档与代码一致。

---

## 四、`v1.1+` 社区共建方向（严守五条红线）

欢迎开发者通过 Issue 与 PR 共同推进以下方向（开发规范详见 [`CONTRIBUTING.md`](../CONTRIBUTING.md) 与 [`docs/TEMPLATE_AUTHORING.md`](./TEMPLATE_AUTHORING.md)）：

1. **垂直行业词库与同义词扩展**：补充嵌入式/芯片、生物医药、新能源、跨境出海、法务合规与传统制造等行业的 `careerProfiles.ts` 词库与强动词集合；
2. **社区 A4 模板贡献**：基于 `templateCatalog.ts` + `templateManifest.ts` 扩充单页高密度学术、律师/财务、创意作品集等开源社区模板；
3. **JSON Resume 与多格式导入增强**：进一步完善多语言简历导入启发式与复杂表格 DOCX 结构还原；
4. **可访问性与键盘流深化**：持续提升高密度工作台的屏幕阅读器语义、快捷键导航与高对比度主题体验；
5. **自动化视觉回归与基准样本库**：扩充中英文混排、超长单段与双栏跨页的黄金测试样本。
