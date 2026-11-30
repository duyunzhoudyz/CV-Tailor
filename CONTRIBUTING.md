# 贡献指南 / Contributing Guide

感谢你关注 **CV-Tailor（简小匠）**（官网：[https://cv-tailor.win](https://cv-tailor.win)）！无论你是修复一个 A4 分页边缘问题、贡献一套新简历模板、扩充行业 ATS 词库，还是完善中英文文档，我们都非常欢迎（支持中文与英文 Issue / PR）。

---

## 1. 先确认五条产品边界（避免无效投入）

在开始编写代码前，请先查阅 [`docs/ROADMAP.md`](./docs/ROADMAP.md) 中的五条不可突破边界：

1. **不建重后端与账号数据库**：坚守 Local-First，不做用户登录中心或云端简历存储库；
2. **不做招聘平台外延功能**：不做职位爬虫、岗位推荐流、自动投递机器人或求职社区；
3. **专注 Web 浏览器**：不做原生 App、小程序或桌面客户端；
4. **纯粹 BYOK 与零日志**：严禁预置模型私钥、硬编码第三方商业中转或打印用户 Key/简历日志；
5. **真实履历与无水印基础导出**：严禁凭空编造量化指标，免费基础 PDF 导出坚持可检索矢量且无水印。

如果不确定某项新特性是否在边界内，请先提交 Feature Request Issue 讨论。

---

## 2. 5 分钟本地上手

### 环境要求
- Node.js `>=22.13.0`（推荐 `.nvmrc` 指定的 22 系列）
- npm `>= 10`

### 安装与启动
```bash
git clone https://github.com/duyunzhoudyz/CV-Tailor.git
cd CV-Tailor
npm ci
npm run dev
```

### 本地开发关键说明
- **内置本地 API 中间件**：`vite.config.ts` 的 `localApiRelayPlugin` 会在 `npm run dev` 时自动挂载 `/api/byok-proxy` 与 `/api/license`，无需启动单独后端。
- **本地授权测试数据**：开发态下 `/api/license` 将临时状态保存在系统临时目录 `os.tmpdir()/jianjiang-license-store-v1.json`，删除该文件即可重置本地核销状态。
- **本地联调环境变量**：如需测试真实 Ed25519 签发或 R2 字体，请复制 `.env.example` 为 `.env.local`（已被 `.gitignore` 忽略，切勿提交）。
- **监听模式单测**：开发过程中可使用 `npm run test:watch` 实时运行关联测试。

---

## 3. 代码目录职责与改动约束

| 目录 / 文件 | 核心职责 | 改动红线与注意项 |
| --- | --- | --- |
| `src/core/` | `ResumeDocument` Schema、双槽防丢存储、导入/导出（含 OOXML）、路由、i18n、授权客户端 | 修改 Schema 必须保证 `migrateResumeDocument` 向后兼容；不得破坏本地存储键兼容性 |
| `src/methodology/` | 6 维确定性体检、职业阶段画像与行业词库、多 JD 批量队列、Prompt 优化、Risk Guard、面试准备 | 规则体检函数必须保持相同输入 100% 确定性；严禁放宽反幻觉守卫 |
| `src/templates/` | 21 套 A4 模板、24 套色板与双字体 Token、R2 切片字体加载器、物理标尺分页与隔离打印 | 默认态严禁引入外部 Web Fonts CDN；新增模板须同时更新 `templateCatalog.ts`、`templateManifest.ts`、`ResumeSheetRenderer.tsx` 与 `docs/TEMPLATES_AND_METHODOLOGY.md`（详见 [`docs/TEMPLATE_AUTHORING.md`](./docs/TEMPLATE_AUTHORING.md)） |
| `src/byok/` | 5 大模型协议构造/解析、12 预设、CORS 代理回退、视觉探测与 Prompt Nonce 防注入 | 禁止硬编码真实 API Key 或第三方商业中转；新增协议/预设须同步 `docs/BYOK_PROVIDERS.md` |
| `src/components/` & `src/pages/` | 工作台组件、Landing Page、独立 ATS 体检页、批量 JD 队列弹窗 | 必须遵循根目录 [`AGENTS.md`](./AGENTS.md) 的 BoardUI 设计规范：使用语义色 Token、`cx()`、`@remixicon/react` 与 BoardUI 基础组件，禁止新增裸色阶类名 |
| `api/` | Vercel Serverless 无状态接口（`byok-proxy.ts`、`license.ts`、`_http.ts`） | 保持 Fail-Closed、DNS 固定 SSRF 拦截与零日志；由 `.github/CODEOWNERS` 强制复审 |
| `scripts/` | 静态检查 `lint-check.mjs` 与文档防漂移检查 `docs-check.mjs` | 保持纯 Node 零额外重依赖，快速稳定执行 |

---

## 4. 提交前必过质量门禁

所有 PR 在合入前都必须通过与 CI（`.github/workflows/ci-deploy.yml`）完全一致的本地全量检查：

```bash
npm run typecheck        # 0 TypeScript errors
npm run lint             # BoardUI 语义色 / 密钥泄露 / 禁中转 / 调试代码检查
npm run docs:check       # 模板、协议、预设、环境变量与文档相对链接防漂移校验
npm test                 # Vitest 全量单测与 UI 集成测试
npm run build            # 生产构建
npm run check:pdf-assets # 确认 dist/pdfjs CMap 与 standard_fonts 资产完整
```

---

## 5. Commit、PR 与视觉截图规范

- **Conventional Commits**：提交信息遵循 `<type>(<scope>): <summary>`，常用类型：`feat`、`fix`、`docs`、`refactor`、`test`、`chore`。
- **单 PR 单主题**：尽量将功能改动与无关重构拆分为独立 PR，方便审查与回滚。
- **UI 与 A4 打印变更截图**：
  - 涉及工作台、Landing Page 或独立 ATS 页改动时，请在 PR 描述中附上浅色与深色模式截图；
  - 涉及模板或分页打印改动时，请额外验证 `210mm × 297mm` A4 预览与浏览器 `@media print` 矢量输出，确认无孤行标题、无条目腰斩且深色侧栏跨页背景连续。
- **双语文档同步**：若新增环境变量、BYOK 协议或 A4 模板，请一并更新对应 `docs/` 文档与 `.env.example`，确保 `npm run docs:check` 全绿。
