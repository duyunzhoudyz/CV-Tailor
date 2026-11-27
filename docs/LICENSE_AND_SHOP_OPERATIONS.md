# CV-Tailor 小铺发卡与授权运维

月卡 ¥8.8，自首次核销起 30 天有效。买断卡 ¥28.8，核销后永久有效。两个套餐统一打开 [SUB4AI 小铺首页](https://www.16688.com.cn/shop/SUB4AI)，买家在店内选择商品，下单后返回站点粘贴自动发货卡密。`VITE_STORE_16688_URL` 是两个入口共用的构建变量，留空使用该首页。兑换区也提供小铺外链。

## 在本机签发和检查库存

```powershell
node scripts/generate-shop-keys.mjs --monthly 100 --lifetime 100 --out secrets/shop-keys-output
node scripts/admin-license-cli.mjs verify-stock secrets/shop-keys-output/16688-monthly-8.8.txt --expect-plan monthly
node scripts/admin-license-cli.mjs verify-stock secrets/shop-keys-output/16688-lifetime-28.8.txt --expect-plan lifetime
```

1. 首批签发会生成 32 字节随机 HMAC 密钥与 Ed25519 密钥对。后续批次先在本机加载已部署的 `LICENSE_SIGNING_SECRET` 和 `LICENSE_ED25519_PRIVATE_KEY`，再用新的输出目录签发。可用 `--batch A2` 指定两位防混淆批次前缀。脚本逐条验签、检查批内重复，并保护已有批次文件。
2. `server-env-secrets.env` 包含服务端密钥和前端公钥，按下节配置。`issued-key-hashes.json` 仅包含 SHA-256 哈希与套餐。`USAGE.txt` 提供本地交接说明。
3. CLI 需要 Node.js 22.18 或更新版本。使用 Node.js 22.13 至 22.17 时，在 `node` 后加 `--experimental-strip-types`。在本机设置签发密钥和 Upstash REST 凭据后运行 `verify-stock`。它验证签名、套餐、重复行及 Redis 核销状态。Redis 白名单开启时，先录入哈希再校验库存。
4. 只将通过校验的 `16688-monthly-8.8.txt` 和 `16688-lifetime-28.8.txt` 分别导入小铺相应商品的自动发货库存（仅补货单一套餐时，脚本只生成该套餐对应的文本文件，不输出 0 字节空文件）。文件为 UTF-8、无 BOM、LF 换行，每行一张，末尾无空行。每笔订单发一张，已导入批次须在本机标记，以免重发尚未核销的库存。
5. 明文库存、私钥和买家备份均须限制访问。交接仅开放给负责发卡和部署的人员。用 `git check-ignore secrets/shop-keys-output/server-env-secrets.env` 检查默认路径。仓库 lint 扫描已跟踪文件和未忽略的新文件，报告匹配位置。

## 部署 Cloudflare Pages

在 `cv-tailor.win` 的 Pages 项目使用 `npm run build`，输出目录为 `dist`，以仓库根目录的 `functions/` 部署 API。Production 与 Preview 分别设置各自资源，预览使用独立测试密钥和 Redis 库。

1. 在 Functions 设置 Node.js 兼容性，选择 `2025-09-01` 或更新的兼容日期，启用 `nodejs_compat` 和 `global_fetch_strictly_public`。BYOK 代理复用同源、HTTPS、目标路径、DNS 和响应大小检查，并依赖 Workers 公网 Fetch 访问上游。Wrangler 对应设置如下。

   ```toml
   compatibility_date = "2025-09-01"
   compatibility_flags = ["nodejs_compat", "global_fetch_strictly_public"]
   ```

2. 在 Variables and Secrets 配置 `LICENSE_SIGNING_SECRET`、`LICENSE_ED25519_PRIVATE_KEY` 和 `LICENSE_ED25519_PUBLIC_KEY`。每个 PEM 值按单行粘贴，保留字面的 `\n`。前端构建变量 `VITE_LICENSE_ED25519_PUBLIC_KEY` 填对应公钥。公钥变更后重新构建，私钥只设置在服务端。
3. 设置 `UPSTASH_REDIS_REST_URL` 和 `UPSTASH_REDIS_REST_TOKEN`。Pages 和 Vercel 的所有正式入口共用同一个权威 Redis 库及密钥。使用支持 Lua `EVAL` 的数据库并保留核销记录，避免依赖可被淘汰的缓存。核销、迁移、吊销和限流通过 Redis Lua 条件更新实现。Upstash 未配置或不可用时，正式授权返回 HTTP 503。
4. 可选绑定 `LICENSE_KV` 作为首次核销白名单的补充读取来源。Workers KV 具有跨地区传播延迟。核销状态、设备迁移和限流始终由 Upstash 决定。正式环境保持 `ALLOW_DEMO_LICENSE=false`。静态镜像可引导买家回官方站核销。

平台设置可查阅 [Pages Functions 绑定](https://developers.cloudflare.com/pages/functions/bindings/)、[兼容性标志](https://developers.cloudflare.com/workers/configuration/compatibility-flags/) 和 [Workers KV 一致性](https://developers.cloudflare.com/kv/concepts/how-kv-works/)。

## 可选发卡白名单

默认通过 HMAC 验签即可首次核销，核销时才创建使用记录。若启用 `LICENSE_REQUIRE_ISSUED_HASH=true`，把批次 JSON 中每条 `sha256` 对应的 `issued:<sha256>` 写入权威 Redis，值可用 `1`。Pages 还可从 `LICENSE_KV` 读取相同键。CLI 和 Vercel 从 Redis 检查白名单，所以跨平台部署应将 Redis 作为清单来源。启用前补录仍在售的旧库存。使用 KV 补充清单时，预留传播时间并在开放库存前校验。

## 买家授权和恢复规则

- `CVT-M` 和 `CVT-L` 卡密使用 8 位防混淆随机字符与 12 位 HMAC-SHA256 十六进制校验段，服务端以恒定时间比较签名。`JJ-PRO` 保留旧签发域和既有核销记录。本地开发可使用演示授权。
- 首次核销原子绑定归属账号和设备。CVT 使用记录按卡密哈希寻址，保存脱敏归属、设备证明哈希和口令哈希。可配置独立 `LICENSE_OWNER_HASH_SECRET`，留空沿用签发密钥。改变有效归属 HMAC 密钥前先计划迁移，以维持已激活用户的账号核验及反查。
- 确认手机号或邮箱后，保存凭证卡、私密备份 JSON 或恢复凭证文本。备份含可用于恢复的卡密和口令，请和简历文件分开保存。清缓存、换浏览器或换机后可导入 JSON 回填，补输完整原绑定账号再办理恢复。在应用内置浏览器、无痕或 Safari 环境优先在系统浏览器激活，或及时备份授权和简历。
- 原设备激活响应丢失后，用同一浏览器、卡密和账号尽快重试。10 分钟内，同设备及同次激活标识可取回原口令。真实换机后恢复口令轮换，旧备份随即失效。请保存新备份。五次连续输入错误会锁定该卡恢复请求 15 分钟。
- 换机额度为滚动 30 天最多 3 次、90 天最多 6 次，买断卡另有滚动 365 天最多 12 次。同设备恢复不计入迁移。月卡可直接升级买断，已生效的买断卡具有月卡降级保护。新月卡自重新核销之日起算 30 天。
- 正式首次核销提供 24 小时签名票据，首签窗口结束后在线验票可获得 7 天滑动续签。脱网时按已验签票据和购买期限判断授权。换机、退款吊销或异常网段熔断后，旧设备在下一次在线验票时失效。离线设备使用至原票据和购买期限中较早的一项。客户端以已验签服务端时间抑制本机时间倒拨。
- 服务端每 IP 每分钟分别允许验票 60 次、核销 10 次、换机 5 次。IPv6 限流按 `/64` 聚合。单授权 24 小时内超过 6 个验证网段时，旧绑定停用，买家可凭最新恢复口令重新绑定。诊断仅使用 IPv4 `/24` 或 IPv6 `/64` 前缀的 HMAC。

## 客服核身、退款与吊销

| 命令 | 处理方式 |
| --- | --- |
| `inspect <CODE>` | 查看核销状态、套餐、归属提示、核销时间、到期日、迁移额度、锁定与验票审计。 |
| `find-by-owner <手机或邮箱>` | 通过归属哈希索引查找当前格式记录，返回脱敏卡密提示，用于匹配发货记录。旧记录完成归属升级后进入索引。 |
| `reset-recovery <CODE> --confirm-owner <账号提示>` | 核对 16688 订单及买家提供的绑定手机号后四位或邮箱脱敏前缀后，重置口令、解除误锁并释放旧设备绑定。 |
| `reset-transfers <CODE>` | 核身后恢复 30 天迁移额度，保留 90 天和年度风控计数。 |
| `revoke <CODE> --reason refund` | 退款或泄漏时永久标记作废，下一次在线验票失效。保留记录防止再次核销。 |

在受控本机执行 `node scripts/admin-license-cli.mjs` 加上述命令。卡密参数也可通过本机 `LICENSE_ADMIN_CODE` 提供，减少命令历史暴露。客服核身同时核验订单和绑定提示。重置后只向已核验买家私下交付新口令。Redis 不可用时暂停新卡销售，恢复后先核对存量状态。疑似密钥泄漏时暂停受影响库存、保留核销及作废记录，安排未核销订单换发，并同步服务端与构建时的票据公钥。

## 上线验证

用 Preview 独立测试库存完成月卡和买断卡核销、同卡再次核销拒绝、同设备断网恢复、凭证下载和导入、迁移后旧口令和设备失效、票据续签以及退款吊销。检查两种购买按钮和兑换区链接都指向 SUB4AI 小铺首页。上线时由站长在本机单独签发正式批次。
