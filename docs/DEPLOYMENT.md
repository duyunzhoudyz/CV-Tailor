[← 返回首页](../README.md) · [English](../README.en.md) · [BYOK 接入](./BYOK_PROVIDERS.md) · [R2 切片字体](./R2_FONT_SPLIT.md) · [安全策略](../SECURITY.md) · [FAQ](./FAQ.md)

# 部署与运维指南（Deployment Guide）

TailorCV（简匠）同时支持 **Vercel 全功能部署**、**GitHub Pages 纯静态镜像**与 **自有 Node/反向代理自托管**。本文覆盖全部部署路径、15 个环境变量、Ed25519 密钥对生成、卡密签发与安全核对清单。

构建、本地联调和 Node 自托管均要求 Node.js `>=22.13.0`（`.nvmrc` 指定 22 系列）。

---

## 一、部署形态选型

| 部署方式 | 路由能力 | `/api/byok-proxy` | `/api/license` | 适用人群 |
| --- | --- | --- | --- | --- |
| **Vercel（推荐主站）** | Path（`/studio`, `/ats`）+ Hash 双兼容 | 支持 | 支持（配 Upstash Redis + 密钥） | 个人主力自建、团队或官方托管站点 |
| **GitHub Pages（纯静态）** | 自动 Hash（`#/`, `#/studio`, `#/ats`），零 404 | 不可用 | 不可用（仅社区免费能力） | 零运维免费静态镜像、配合直连 CORS 模型或 Ollama |
| **自有服务器 / Docker** | 静态托管 + Node 运行 `api/*.ts` | 支持（需配 Origin 与代理头） | 支持 | 需接入自有域名与企业内网反向代理 |

---

## 二、方案 A：部署至 Vercel（完整功能）

仓库根目录已内置 [`vercel.json`](../vercel.json)，包含 SPA 重写规则（放行 `/api/*`）、API `Cache-Control: no-store` 以及全局 CSP / HSTS / `X-Frame-Options: DENY` 安全响应头。

### 1. 基础导入
1. Fork 本仓库或点击 README 中的 **Deploy with Vercel** 按钮；
2. Framework Preset 保持 `Vite`，Build Command 为 `npm run build`，Output Directory 为 `dist`；
3. 如仅需要纯前端 + 同源 `/api/byok-proxy`（不启用商业授权系统），**无需配置任何环境变量**即可直接部署上线。

### 2. 启用正式 Pro 授权服务（可选）
在 Vercel `Project Settings -> Environment Variables` 配置以下核心变量并重新部署：
- `LICENSE_SIGNING_SECRET`
- `UPSTASH_REDIS_REST_URL` 与 `UPSTASH_REDIS_REST_TOKEN`（推荐通过 Vercel Marketplace 免费层一键创建 Upstash Redis）
- `LICENSE_ED25519_PRIVATE_KEY` 与 `LICENSE_ED25519_PUBLIC_KEY`（并同步配置 `VITE_LICENSE_ED25519_PUBLIC_KEY`）
- 确保 `ALLOW_DEMO_LICENSE=false`、`LICENSE_ALLOW_HS256=false`、`LICENSE_ALLOW_LEGACY_SHOP_KEYS=false`

> **自动公钥注入提示**：`vite.config.ts` 会在构建期检测 `LICENSE_ED25519_PUBLIC_KEY`——如果构建环境已设置该变量且未显式设置 `VITE_LICENSE_ED25519_PUBLIC_KEY`，会自动校验并向客户端打包注入 `import.meta.env.VITE_LICENSE_ED25519_PUBLIC_KEY`。但在 Vercel 上仍建议两者都显式配置，确保预览/生产环境一致。

本地联调可从 [`.env.example`](../.env.example) 创建 `.env.local`。Vite 只把授权密钥、Redis 配置、演示开关、HS256 开关与代理 Origin 白名单传给本地 API；宿主环境值优先，客户端只接收公开验签密钥。配置 Redis 时使用该存储，不要用正式生产库做联调。

---

## 三、方案 B：部署至 GitHub Pages（纯静态镜像）

仓库已内置 [`.github/workflows/ci-deploy.yml`](../.github/workflows/ci-deploy.yml)：

1. Fork 本仓库并推送至 `main` 分支；
2. 进入 GitHub 仓库 `Settings -> Pages -> Build and deployment -> Source`，选择 **GitHub Actions**；
3. 每次合并至 `main` 后，流水线将自动依次执行：
   `npm ci` → `npm run typecheck` → `npm run lint` → `npm run docs:check` → `npm test` → `npm run build`（相对路径 `./`）→ `npm run check:pdf-assets` → 发布 `./dist` 至 GitHub Pages。
4. `src/core/appRouter.ts` 会自动兼容 `/tailorcv/` 等仓库子路径前缀并统一采用 Hash 路由（`#/`、`#/studio`、`#/ats`），刷新页面不会出现 404。

---

## 四、全量环境变量参考（共 15 项）

完整模板见根目录 [`.env.example`](../.env.example)，`npm run docs:check` 会自动扫描 `api/`、`src/` 与 `vite.config.ts` 确保无任何遗漏。

### 4.1 服务端授权变量（`api/license.ts` / `api/_http.ts`）

| 变量名 | 是否必需（启用授权时） | 默认值 | 说明 |
| --- | --- | --- | --- |
| `LICENSE_SIGNING_SECRET` | **必需** | 无（缺失返回 `500`） | 用于 16688 卡密 HMAC 防伪校验及 HS256 兜底签名，建议 `>= 32` 字节随机 Hex |
| `UPSTASH_REDIS_REST_URL` | **必需** | 无（缺失返回 `503`） | Upstash Redis REST API 地址，用于授权持久化与限流（fail-closed） |
| `UPSTASH_REDIS_REST_TOKEN` | **必需** | 无（缺失返回 `503`） | Upstash Redis REST 鉴权 Token |
| `LICENSE_ED25519_PRIVATE_KEY` | **正式核销必需** | 无 | PKCS#8 PEM 格式 Ed25519 私钥（`\n` 转义），用于签发 7 天离线设备票据 |
| `LICENSE_ED25519_PUBLIC_KEY` | **正式核销必需** | 无 | SPKI PEM 格式 Ed25519 公钥（`\n` 转义），与私钥必须严格成对 |
| `LICENSE_ALLOW_HS256` | 可选 | `false` | 启用 Ed25519 后是否允许校验旧版 HS256 票据（仅灰度迁移期临时开启） |
| `LICENSE_ALLOW_LEGACY_SHOP_KEYS` | 可选 | `false` | 是否允许旧版 4 位 Hex 签名的历史卡密（默认关闭，仅接受 v2 12 位 Hex 签名卡密） |
| `ALLOW_DEMO_LICENSE` | 可选 | 本地 dev 默认允许 | 仅本地开发接受演示码 `RMP-PRO-2026-OPEN`。Vercel（含预览）、CI 和生产环境硬关闭，设 `true` 也无效 |

### 4.2 服务端 BYOK 代理变量（`api/byok-proxy.ts`）

| 变量名 | 是否必需 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `BYOK_PROXY_ALLOWED_ORIGINS` | 可选 | 空（仅允许同源） | 逗号分隔的额外允许跨域来源白名单，例如 `https://a.example.com,https://b.example.com` |
| `BYOK_PROXY_TRUST_FORWARDED_HOST` | 可选 | `false`（Vercel 自动为 `true`） | 非 Vercel 自托管位于可信反代（Nginx / Caddy / Cloudflare）后时设为 `true`，以识别 `X-Forwarded-Host` / `X-Forwarded-Proto` |

云中继只接收 **HTTPS 上游**，公网 HTTP 返回 `400 HTTPS_REQUIRED`。Ollama 协议及本机、私有地址始终由浏览器直连，从不回退云中继。Origin 白名单只约束浏览器来源，**不是用户鉴权**；需要访问控制时，另配反向代理认证或网络访问策略。

### 4.3 客户端构建期变量（`VITE_*`，会打包进浏览器代码，绝不可放私钥）

| 变量名 | 是否必需 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `VITE_LICENSE_ED25519_PUBLIC_KEY` | **启用正式授权时强烈推荐** | 构建期自动从 `LICENSE_ED25519_PUBLIC_KEY` 派生 | 客户端 `@noble/curves/ed25519` 同步验签 7 天离线票据所用的公开 SPKI 公钥 |
| `VITE_R2_FONT_BASE_URL` | 可选 | 空（关闭远程字体） | 自有 Cloudflare R2 / CDN 切片字体 HTTPS 基址；详见 [`docs/R2_FONT_SPLIT.md`](./R2_FONT_SPLIT.md) |
| `VITE_STORE_16688_URL` | 可选 | 空 | 商城默认直达链接占位（留空时回退为「复制商品名搜索」） |
| `VITE_STORE_16688_MONTHLY_URL` | 可选 | 空 | Pro 月卡专属发卡链接占位 |
| `VITE_STORE_16688_LIFETIME_URL` | 可选 | 空 | Pro 永久买断专属发卡链接占位 |

---

## 五、密钥生成、Vercel `\n` 转义与卡密签发运维

### 5.1 生成 `LICENSE_SIGNING_SECRET`
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 5.2 生成 Ed25519 密钥对（自动转义为单行 `\n`）
`api/license.ts` 与 `src/core/licenseService.ts` 均会自动把单行 `\n` 还原为标准 PEM 换行：
```bash
node -e "
const crypto = require('node:crypto');
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519', {
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
console.log('LICENSE_ED25519_PRIVATE_KEY=' + JSON.stringify(privateKey));
console.log('LICENSE_ED25519_PUBLIC_KEY=' + JSON.stringify(publicKey));
console.log('VITE_LICENSE_ED25519_PUBLIC_KEY=' + JSON.stringify(publicKey));
"
```
在 Vercel 面板粘贴时，**去掉最外层的双引号**，保留内部的 `\n`（例如 `-----BEGIN PUBLIC KEY-----\nMCowBQY...\n-----END PUBLIC KEY-----\n`）。

### 5.3 批量签发 v2 防伪卡密（48-bit HMAC）
新 v2 卡密格式为 `JJ-PRO-M-<8位字母数字种子>-<12位Hex签名>`（月卡）或 `JJ-PRO-L-<8位字母数字种子>-<12位Hex签名>`（买断）；已签发的 4 位种子 v2 卡密仍有效。使用与生产一致的 `LICENSE_SIGNING_SECRET` 在可信环境签发：

```bash
node -e "
const crypto = require('node:crypto');
const secret = process.env.LICENSE_SIGNING_SECRET;
if (!secret?.trim()) throw new Error('LICENSE_SIGNING_SECRET is required');
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
function issue(plan) {
  const prefix = plan === 'monthly' ? 'JJ-PRO-M' : 'JJ-PRO-L';
  const seed = Array.from({ length: 8 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
  const tag = crypto.createHmac('sha256', secret.trim())
    .update('shop-key-v2:' + prefix + ':' + seed)
    .digest('hex').slice(0, 12).toUpperCase();
  return prefix + '-' + seed + '-' + tag;
}
console.log('Monthly :', issue('monthly'));
console.log('Lifetime:', issue('lifetime'));
"
```

随机种子仍有小概率碰撞。发货前应对**完整卡密**做批内去重，并用跨批次共享台账的唯一约束原子登记；碰撞就重生成，登记成功后才导入店铺，不能只检查当前批次。

---

## 六、自托管上线安全核对清单

上线前请逐项确认：
- [ ] `.env` / `.env.local` 未提交进 Git 仓库；
- [ ] `ALLOW_DEMO_LICENSE` 未设为 `true`，且生产构建通过 `npm run build`（`NODE_ENV=production`）；
- [ ] 已为 Vercel 或反代启用 HTTPS，并保留 `vercel.json` 中的 `Content-Security-Policy`、`Strict-Transport-Security`、`X-Frame-Options: DENY`；
- [ ] 若前端与 `/api/byok-proxy` 不同域，已将前端精确 Origin 写入 `BYOK_PROXY_ALLOWED_ORIGINS`（切勿开放任意来源）；
- [ ] 若在 Nginx / Caddy 后自托管且开启 `BYOK_PROXY_TRUST_FORWARDED_HOST=true`，确认反代已强制覆写 `X-Forwarded-Host` 与 `X-Forwarded-Proto` 防止客户端伪造；
- [ ] 已配置 Upstash Redis，并验证未带合法密钥时 `/api/license` 正常拦截且具备每分钟 12 次 IP 限流；
- [ ] 已运行 `npm run check:pdf-assets`，确认 `dist/pdfjs/cmaps`（`>= 160`）与 `dist/pdfjs/standard_fonts`（`>= 14`）随静态产物完整发布。
