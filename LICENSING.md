# 开源许可与商业权益透明声明 / Licensing & Commercial Transparency

本文件用于明确 **CV-Tailor（简小匠）**（官网：[https://cv-tailor.win](https://cv-tailor.win)）的开源许可证边界与官方托管商业版 Pro 的关系，确保开发者、自托管用户与付费支持者享有完全透明的预期（设计参考 Cal.com、Plausible 等全开源 + 托管增值项目的透明披露实践）。

---

## 1. 源码许可证：全仓 MIT 开源

- 本仓库（`https://github.com/duyunzhoudyz/CV-Tailor`）内的全部源代码均依据根目录 [`LICENSE`](./LICENSE) 文件以 **MIT License** 开源发布。
- 在遵守 MIT 许可证版权与免责声明条款的前提下，你可以自由地：
  - 克隆、学习、研究与审计全部前端及 Serverless 接口代码；
  - 将项目部署在个人 Cloudflare Pages、Vercel、GitHub Pages 或自有服务器用于个人求职与团队内部使用；
  - 修改代码、定制模板或提交社区 Pull Request。

---

## 2. 官方托管 Pro（¥8.8/月 或 ¥28.8 永久买断）对应什么？

虽然仓库源码完全以 MIT 协议开放，但对于不希望自行搭建环境、维护 Redis 授权存储或跟进上游更新的求职者，我们在官方主站 [https://cv-tailor.win](https://cv-tailor.win) 提供官方托管的 **CV-Tailor（简小匠）Pro** 服务：

| 维度 | 自行开源部署（MIT） | 官方托管 Pro（¥8.8/月 或 ¥28.8 永久买断） |
| --- | --- | --- |
| **使用方式** | 自行 Fork / 部署至个人 Cloudflare Pages、Vercel 或静态主机 | 开箱即用（`https://cv-tailor.win`），无需配置环境、域名与存储 |
| **运维成本** | 自行承担构建、域名、Upstash Redis 与版本升级 | 免运维托管，包含稳定 `/api/byok-proxy` 中继与授权核销服务 |
| **功能与模板更新** | 自行同步上游提交并重新部署 | 持续自动获取全部 21 套模板、后续新增 Pro 版式与导出优化 |
| **授权与防共享机制** | 可按需配置自有签名密钥或关闭授权检查 | 官方一次性卡密核销 + 单设备 Ed25519 票据 + 30 天 2 次换机迁移支持 |

> **为什么坦诚说明？**
> 我们不通过混淆前端代码或设置「伪开源限制」来制造信息差。你付费购买官方托管 Pro，本质上是在为**免运维体验、长期持续的模板与排版打磨、以及独立开源项目的可持续发展**买单。如果你是开发者且更偏好自托管，欢迎直接 `git clone` 并给我们点一颗 Star，或在有余力时通过 Pro 卡密支持项目维护。

---

## 3. 商标与品牌使用边界

- MIT 许可证授予的是代码使用权，不包含「**CV-Tailor**」「**简小匠**」品牌名称、官方域名（`cv-tailor.win`）、官方定制 Logo 套件（`public/brand/*` / `BrandLogoMark`）以及官方商城背书的独占使用权。
- 如果你基于本仓库二次分发面向公众的托管站点，请替换为你自己的品牌名称、图标资产、域名与联系渠道，避免与官方托管站点产生混淆。

---

## 4. 第三方开源依赖致谢

CV-Tailor 的实现离不开以下优秀的开源生态项目（各依赖遵循其各自许可证，详见 `package.json` 与 `package-lock.json`）：

- **UI 与交互框架**：[React](https://react.dev/) (MIT)、[Vite](https://vite.dev/) (MIT)、[Tailwind CSS](https://tailwindcss.com/) (MIT)、[React Aria Components](https://react-spectrum.adobe.com/react-aria/) (Apache-2.0)、[BoardUI](https://www.boardui.com/)、[Motion](https://motion.dev/) (MIT)、[Remix Icon](https://remixicon.com/) (Apache-2.0)
- **文档解析与导出**：[PDF.js (`pdfjs-dist`)](https://mozilla.github.io/pdf.js/) (Apache-2.0)、[Mammoth](https://github.com/mwilliamson/mammoth.js) (BSD-2-Clause)、[JSZip](https://stuk.github.io/jszip/) (MIT / GPLv3 dual-licensed, used under MIT)
- **密码学与数据校验**：[`@noble/curves`](https://github.com/paulmillr/noble-curves) (MIT)、[Zod](https://zod.dev/) (MIT)
- **可选切片字体工具链**：[`cn-font-split`](https://github.com/KonghaYao/cn-font-split) (Apache-2.0)
- **测试工具链**：[Vitest](https://vitest.dev/) (MIT)、[Testing Library](https://testing-library.com/) (MIT)、[jsdom](https://github.com/jsdom/jsdom) (MIT)
