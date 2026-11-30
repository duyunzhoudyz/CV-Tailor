[← 返回首页](../README.md) · [English](../README.en.md) · [贡献指南](../CONTRIBUTING.md) · [架构决策](./ARCHITECTURE_AND_DECISIONS.md) · [部署指南](./DEPLOYMENT.md)

# 质量门禁与自动化测试矩阵手册（Quality Gates & Testing Guide）

本文档面向开源贡献者与自托管运维人员，系统说明 **CV-Tailor（简小匠）**（官网：[https://cv-tailor.win](https://cv-tailor.win)）的 6 项 CI 自动化门禁、全部 Vitest 测试套件覆盖范围，以及 UI / A4 打印回归自检清单。实时构建与测试状态以仓库顶部的 [CI & Pages](https://github.com/duyunzhoudyz/CV-Tailor/actions/workflows/ci-deploy.yml) 流水线为准。

---

## 一、CI 全量质量门禁（6 道必过检查）

[`.github/workflows/ci-deploy.yml`](../.github/workflows/ci-deploy.yml) 与发版流水线 [`.github/workflows/release.yml`](../.github/workflows/release.yml) 强制串行执行以下 6 项命令，本地提交 PR 前应完整跑通：

| 门禁步骤 | 执行命令 | 校验范围与阻断目标 |
| --- | --- | --- |
| **1. 严格类型检查** | `npm run typecheck` | 运行 `tsc --noEmit`，覆盖 `src/`、`api/` 与 `vite.config.ts`，要求 0 Error |
| **2. 静态规范检查** | `npm run lint` | 运行 `scripts/lint-check.mjs`：校验 BoardUI 语义色预算（防止新增裸色阶）、阻断真实 API Key/密钥泄露、阻断违规第三方中转与 `console.log`/`debugger` 调试残留 |
| **3. 文档防漂移检查** | `npm run docs:check` | 运行 `scripts/docs-check.mjs`：校验 `templateCatalog.ts` 与 `docs/TEMPLATES_AND_METHODOLOGY.md` 模板 ID 集合完全一致、5 协议与 12 预设全覆盖 `docs/BYOK_PROVIDERS.md`、代码消费的全部环境变量全覆盖 `.env.example`、核心品牌与部署资产（`public/favicon.svg`、`public/_headers`、`public/brand/*`）非空、必需治理文档齐全且无断链 |
| **4. 自动化单测与集成测试** | `npm test` | 运行 `vitest run`（`jsdom` + Testing Library），覆盖全部 16 个测试文件 |
| **5. 生产静态构建** | `npm run build` | 运行 `tsc -b && vite build`，校验路由代码分割、`pdfjs-dist` 资产拷贝与产物构建零错误 |
| **6. PDF.js 资产完整性** | `npm run check:pdf-assets` | 运行 `scripts/lint-check.mjs --pdf-assets`，核验 `dist/pdfjs/cmaps`（`>= 160` 个 `.bcmap`）与 `dist/pdfjs/standard_fonts`（`>= 14` 个字体文件）完整就绪，防止中文 CID PDF 导入乱码 |

---

## 二、Vitest 自动化测试矩阵（共 16 个测试套件）

全部测试文件位于 `src/__tests__/`（公共初始化位于 `src/__tests__/setup.ts`），开发调试可使用 `npm run test:watch`：

| 领域分类 | 测试套件文件 | 核心覆盖内容 |
| --- | --- | --- |
| **安全红线与授权** | `src/__tests__/p0Security.test.ts` | `/api/license` Fail-Closed `500`/`503`、v2 48-bit HMAC 卡密防伪与历史卡密关闭、Ed25519 7 天票据同步验签与防篡改、Redis/本地限流；`/api/byok-proxy` DNS 固定 SSRF 拦截（IPv4/IPv6/非标准进制/SIIT/NAT64/6to4/3xx/4MB 上限/Origin 白名单）；`promptSecurity.ts` 隐形字符清洗与 Nonce 围栏 |
| **5 协议 BYOK 引擎** | `src/__tests__/byokProtocols.test.ts` | OpenAI Chat Completions、OpenAI Responses、Anthropic Messages、Ollama Native (`/api/chat`) 与 Gemini Native 请求构造、流式 SSE/NDJSON 解析、推理模型参数豁免、旧协议别名迁移与视觉能力三级探测 |
| **防丢存储底座** | `src/__tests__/p0StorageRepository.test.ts` | `StorageEnvelope` 校验和、旧版纯 JSON 升级、损坏原文冷备（最多 3 份）与 `last_good` 自动回滚、`QuotaExceededError` 自动淘汰重试、StrictMode 幂等恢复、多文档索引同步 |
| **A4 分页与隔离打印** | `src/__tests__/p0RendererAndPagination.test.ts` | 单趟 O(N) 防断页推挤算法（`keepWithNext` / `allowSplit` / 瑞士网格整行）、隐患空白字符清洗、隐藏 `<iframe>` 样式表保序注入与侧栏跨页背景贯通 |
| **核心体检与方法论** | `src/__tests__/coreAndMethodology.test.ts` | 6 维确定性评分可复现性、8 类求职阶段动态权重、8 大职类词库/同义词命中、BYOK 预设与权限边界 |
| **视觉系统与 21 模板** | `src/__tests__/p1aVisualAndTemplates.test.ts` | 21 套模板与 Manifest 1:1 映射、24 套色板与自定义 Hex 推导、双字体回退栈与 4 段 `compactLevel` 可读底线压缩 |
| **画布与表单交互** | `src/__tests__/p1aInteractions.test.tsx` | 拖拽与键盘无障碍重排、画布点击双向定位、证件照状态与排版切换联动 |
| **联合初诊与一母多投** | `src/__tests__/p1bJdAndMaster.test.ts` | 老简历 × JD 联合初诊、「母版已有可补回 vs 真实缺口」分级、跨版本字段/词级 Diff 与单项回合并 |
| **双语英译与 Block 手修** | `src/__tests__/p1bBilingualBlocks.test.ts` | 整份英译、单 Block 增量重译/手修保护已确认段落、独立英文版文档派生 |
| **风控护栏与面试弹药** | `src/__tests__/p1bAiGuardAndInterview.test.ts` | 3 问情景深挖、Post-LLM Risk Guard 数值/实体溯源预警、SSE 流式中止、Pro 面试弹药库生成 |
| **原生 OOXML `.docx`** | `src/__tests__/p2DocxExport.test.ts` | 三骨架 WordprocessingML 生成、OOXML 元素顺序合规、隐私脱敏隔离、等比头像嵌入与 ZIP 校验 |
| **文档解析与 CMap 熔断** | `src/__tests__/p2ParserHardening.test.ts` | PDF CJK 文本清洗、缺失 CMap / PUA 乱码自动熔断、DOCX 与 JSON Resume v1 双向无损互转 |
| **独立 ATS 与黄金样本** | `src/__tests__/p2AtsAndGoldenSamples.test.ts` | ATS 结构可读性检查、4 套内置场景示例与黄金简历样本回归稳定性 |
| **P3 引擎全链路** | `src/__tests__/p3Engines.test.ts` | `batchJdQueue.ts` 批量分隔解析/可中止分析/匹配排序/定向版构建、`r2FontLoader.ts` 协议校验/2500ms 超时与离线回退、`appRouter.ts` 双兼容路由、`i18n.tsx` 中英双语完整性 |
| **组件与工作台 UI 集成** | `src/__tests__/formsAndControls.test.tsx`<br/>`src/__tests__/workspaceUi.test.tsx` | BoardUI 基础表单控件、21 模板渲染、脱敏/高亮开关、损坏恢复横幅与端到端工作台交互回归 |

> **关于外部模型调用测试边界**：仓库严格遵守 BYOK 安全红线，不包含任何真实计费 API Key。自动化测试使用可复现 Mock 覆盖 5 大协议报文、代理回退、SSE/NDJSON 分帧与错误映射；线上真实推理调用由用户填入自有 Key 后触发。

---

## 三、手动视觉、A4 打印与路由验收清单

涉及页面交互、模板布局或打印样式的改动，建议在本地运行 `npm run build && npm run preview` 后逐项核查：

1. **三入口路由与语言切换**：
   - 分别访问 `#/`（官网）、`#/studio`（工作台）、`#/ats`（独立 ATS 体检页），验证浅色/深色模式与中英文切换无文字截断或溢出；
2. **A4 物理尺寸与分页精度**：
   - 检查 `#resume-a4-sheet` 宽度为 `210mm`（96DPI 下约 `794px`），分页虚线与真实页高（`297mm` ≈ `1123px`）吻合；
   - 切换单栏、顶栏、双栏（如 `sidebar-ink-pro`、`deedy-modern-pro`、`editorial-monograph-pro`）模板并调整「一键压至一页」，确认无孤悬章节标题与条目腰斩；
3. **默认零外网字体请求**：
   - 在浏览器 DevTools `Network` 面板确认未配置 R2 基址时，零外部 `fonts.googleapis.com` / `fonts.gstatic.com` 请求；
4. **`@media print` 矢量输出检查**：
   - 触发打印并选择「另存为 PDF」（A4 / 边距无 / 勾选背景图形 / 取消页眉页脚），验证输出 PDF 文字可选中复制、无水印、双栏侧栏背景跨页连贯；
5. **批量 JD 队列与 CMap 熔断验证**：
   - 在批量 JD 队列粘贴 3 份由 `---` 分隔的 JD，验证进度更新、随时中止与一键派生定向版；
   - 在 `#/ats` 上传样本或粘贴简历后点击「一键导入工作台」，确认完整落盘并跳转 `#/studio`。
