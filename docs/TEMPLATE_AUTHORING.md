[← 返回首页](../README.md) · [English](../README.en.md) · [模板与方法论](./TEMPLATES_AND_METHODOLOGY.md) · [贡献指南](../CONTRIBUTING.md) · [架构决策](./ARCHITECTURE_AND_DECISIONS.md)

# 模板开发、行业词库与 JSON Resume 互操作指南

本文面向希望为 **CV-Tailor（简小匠）**（官网：[https://cv-tailor.win](https://cv-tailor.win)）贡献新 A4 简历模板、扩充行业 ATS 词库，或对接 `JSON Resume` 开放标准的社区贡献者与开发者。

---

## 一、新增 1 套 A4 模板的 4 步清单

CV-Tailor 采用「声明式元数据（Catalog）+ 布局契约（Manifest）+ 渲染壳层（Renderer）」三层解耦架构，任意模板切换均 100% 保留用户字段。新增 1 套模板只需完成以下 4 步：

### 第 1 步：在 `src/templates/templateCatalog.ts` 注册模板元数据
1. 将新布局变体名加入 `TemplateLayoutVariant` 联合类型；
2. 在 `RESUME_TEMPLATES` 数组中新增一条 `ResumeTemplateMeta` 记录：
   - `id`：全小写短横线命名（如 `hardware-compact`），一旦发布请勿随意更名（避免影响用户已保存简历）；
   - `tier`：`'community'`（免费基础版）或 `'pro'`（商业增强版）；
   - `category`：匹配 7 个分类之一（`signature` / `tech` / `campus` / `product-biz` / `design` / `executive-academic` / `bilingual`）；
   - `recommendedSectionOrder`：覆盖全部 6 个标准模块键（`summary`, `experience`, `projects`, `skills`, `education`, `certifications`）。

### 第 2 步：在 `src/templates/renderer/templateManifest.ts` 定义渲染清单
在 `TEMPLATE_MANIFEST_LIST` 中添加 1:1 对应的 `TemplateRenderManifest`：
- 选择布局壳层 `shell`：`'single'`（线性单栏）、`'sidebar'`（带背景侧栏）、`'banner'`（顶部通栏横幅）或 `'split'`（非对称双栏）；
- 指定 `headerStyle`、`sectionTitleStyle`、`fontFamily`（`'sans'` 或 `'serif'`）及 `tokens`（`defaultAccent`、`pagePadXMm`、`pagePadYMm`、可选 `defaultHeadingFont` / `defaultBodyFont`）；
- 若为 `sidebar` 或 `split`，配置 `sidebarWidthMm`、`sidebarSide`（`'left' | 'right'`）与 `sidebarBgMode`（`'accent' | 'tinted' | 'neutral'`），`A4PageCanvas` 与 `printChannel.ts` 会自动处理打印态跨页侧栏背景贯通。

### 第 3 步：在 `src/templates/ResumeSheetRenderer.tsx` 接入视图分支
- 如果复用了已有 `headerStyle` / `sectionTitleStyle` 与 `shell`，无需改动渲染器即可生效；
- 如果引入了新的头部或章节标题样式，在 `ResumeSheetRenderer.tsx` 对应 `switch` 分支中实现，并务必遵守：
  - 使用 CSS 变量（`var(--rs-accent)`、`var(--rs-accent-soft)`、`var(--rs-ink)`、`var(--rs-font-heading)`、`var(--rs-font-body)`、`var(--rs-fs)`、`var(--rs-lh)`、`var(--rs-gap-sec)`）以自动兼容 24 色板、双字体切换与「一键压至一页」`compactLevel`；
  - 严禁引入外部 Web Fonts URL，且不在文档节点上破坏 `data-pagination-block` / `data-keep-with-next` 属性，以保证 `paginationEngine.ts` 防断页正常工作；
  - 仅在单页 A4 印前样式层使用打印色值，工作台壳层组件仍严格遵循根目录 [`AGENTS.md`](../AGENTS.md)。

### 第 4 步：同步 SSOT 文档与回归门禁
1. 在 [`docs/TEMPLATES_AND_METHODOLOGY.md`](./TEMPLATES_AND_METHODOLOGY.md) 第一节对应表格中补充该模板行；
2. 补充或更新渲染单测（`src/__tests__/p1aVisualAndTemplates.test.ts` 与 `src/__tests__/formsAndControls.test.tsx`）；
3. 运行全套验证门禁：
   ```bash
   npm run docs:check && npm run lint && npm run typecheck && npm test && npm run build
   ```
4. 在桌面端与 `@media print` 模式下核对 1 页与 2 页跨页效果，并在 PR 中附截图。

---

## 二、向 `src/methodology/careerProfiles.ts` 贡献新行业/岗位词库

当前内置 8 大职类画像（`backend`、`frontend`、`ai-algorithm`、`product`、`design`、`operations`、`management`、`general-function`）。如果你想扩充已有职类（如补充嵌入式、生物医药、芯片 IC、法务合规等细分方向）或新增职类：

1. **扩充已有职类（最轻量的 Good First PR）**：
   - 在 `ROLE_CATEGORY_PROFILES[<category>]` 中补充：
     - `subcategories`：新增二级岗位标签；
     - `domainKeywordsZh` / `domainKeywordsEn`：新增目标 JD 高频硬技能词（去重、保持标准拼写）；
     - `synonyms`：建立中英文/缩写同义词组（例如 `k8s: ['kubernetes', 'k8s']`），确保简历写了缩写、JD 写全称时仍能准确命中；
     - `extraStrongVerbs`：该行业高频强行动动词；
   - 在 `SKILL_CATEGORY_TREE` 中同步补充对应技能树节点。
2. **新增独立一级职类**：
   - 先在 `src/core/resumeSchema.ts` 的 `RoleCategory` 联合类型与 Zod 校验枚举中添加新 ID；
   - 在 `src/methodology/careerProfiles.ts` 的 `ROLE_CATEGORY_PROFILES` 中补充完整配置（含 `defaultMethodology`、`recommendedTemplateId`、`quantificationTargetAdjust`、`kpiPlaceholderHint`、`promptGuidance`），并在 `inferTargetProfileFromContent` 增加文本自动识别规则；
   - 在 `src/methodology/batchJdQueue.ts` 的 `roleTitlePatterns` 补充标题匹配正则；
   - 补齐 `src/__tests__/coreAndMethodology.test.ts` 确定性测试，确保相同输入得分稳定可复现。

---

## 三、JSON Resume 开放标准字段映射说明

CV-Tailor 在 [`src/core/importExport.ts`](../src/core/importExport.ts) 中内置了与 [JSON Resume v1 (`schema.json`)](https://jsonresume.org/schema/) 的双向互操作函数（`exportToJsonResume` 与 `importFromJsonPayload`），确保用户随时可无锁定迁入或迁出数据。

### 字段映射对照表

| CV-Tailor (`ResumeDocument`) | JSON Resume v1 (`JsonResumeStandard`) | 互转说明与细节 |
| --- | --- | --- |
| `basics.fullName` | `basics.name` | 按当前 `locale` 解析中/英/双语文本 |
| `basics.headline` | `basics.label` | 导入时同步初始化 `targetRole` |
| `basics.email` / `basics.phone` | `basics.email` / `basics.phone` | 原样映射 |
| `basics.website` | `basics.url` | 空值导出时省略 |
| `basics.location` | `basics.location.city`（导入兼容 `region`） | 导入优先取 `city`，缺省回退 `region` |
| `basics.github` | `basics.profiles[]`（`network: "GitHub"`） | 导出自动补全 `https://`；导入按 `/github/i` 匹配提取 |
| `basics.summary` | `basics.summary` | 原样映射 |
| `experience[]` | `work[]` | `company <-> name`、`role <-> position`、`startDate/endDate`（`至今 <-> Present`）、`bullets[].text <-> highlights[]`；导入时若 `work.summary` 不在 `highlights` 中会自动前置为首条要点；含「实习/intern」自动识别为 `employmentType: 'internship'` |
| `projects[]` | `projects[]` | `name <-> name`、`role <-> roles[0]`、`link <-> url`、`summary <-> description`、`techStack <-> keywords[]`、`bullets[].text <-> highlights[]` |
| `education[]` | `education[]` | `school <-> institution`、`major <-> area`、`degree <-> studyType`、`gpa <-> score`、`startDate/endDate` |
| `skills[]` | `skills[]` | `category <-> name`、`items[] <-> keywords[]` |
| `certifications[]` | `certificates[].name` | 字符串数组与对象数组无损互转 |
| `customSections[]` | `publications[].name` | **无损往返编码**：导出时将自定义区块格式化为 `"[<区块标题>] <条目内容>"` 写入 `publications`；导入时通过 `/^\[([^\]]+)\]\s*(.+)$/` 还原回 `customSections`（无标签条目归入「发表论文与扩展成果」） |

### 已知差异与无损建议
- **专有字段**：JSON Resume v1 标准本身不包含 CV-Tailor 的版式配置（`layout`）、目标岗位 JD（`targetJd`）、方法论标签（`methodologyTag`）、双语平行译文（`enTranslation`）和本地证件照（IndexedDB）。
- **迁移建议**：跨浏览器迁移完整 CV-Tailor 工作状态时，请导出原生 **CV-Tailor JSON**（包含完整 `ResumeDocument` Schema）；向 Reactive Resume、RenderCV 等第三方生态迁移时，请导出 **JSON Resume v1**。
