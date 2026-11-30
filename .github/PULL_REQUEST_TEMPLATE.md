## Summary / 变更摘要

<!-- Describe what this PR changes and why. / 简述本次修改的内容与动机。 -->

- Fixes #

## Category / 变更类型

- [ ] `feat`: New feature / 新功能
- [ ] `fix`: Bug fix / 缺陷修复
- [ ] `docs`: Documentation only / 文档更新
- [ ] `refactor`: Code refactoring / 重构
- [ ] `test`: Tests / 测试补充
- [ ] `chore`: Tooling, CI, or dependencies / 工程与依赖

## Pre-Submit Checklist / 提交前检查

- [ ] Checked against CV-Tailor's 5 guardrails (`docs/ROADMAP.md`) / 已确认未突破五条产品与安全红线
- [ ] Passed all local quality gates:
  - `npm run typecheck`
  - `npm run lint`
  - `npm run docs:check`
  - `npm test`
  - `npm run build`
  - `npm run check:pdf-assets`
- [ ] No real API keys, private resumes, or hardcoded third-party relays introduced / 未引入真实密钥或第三方中转地址
- [ ] Updated related documentation (`.env.example`, `docs/TEMPLATES_AND_METHODOLOGY.md`, `docs/BYOK_PROVIDERS.md`, etc.) if applicable / 相关文档已同步

## Visual & Print Verification / UI 与 A4 打印自检（如涉及页面或模板改动）

- [ ] Desktop viewport & dark mode verified (using BoardUI semantic tokens per `AGENTS.md`)
- [ ] A4 preview (`210mm × 297mm`) & `@media print` checked for clean page breaks
- [ ] Attached before/after screenshots below (if UI changed)
