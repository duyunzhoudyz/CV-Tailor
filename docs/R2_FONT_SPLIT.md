[← 返回首页](../README.md) · [English](../README.en.md) · [模板与方法论](./TEMPLATES_AND_METHODOLOGY.md) · [部署指南](./DEPLOYMENT.md) · [FAQ](./FAQ.md)

# 可选 Cloudflare R2 `cn-font-split` 切片字体部署指南

默认情况下，CV-Tailor（简小匠）**零外部网络字体依赖**，完全使用跨端稳态离线系统字体栈（macOS 苹方/宋体、Windows 微软雅黑/宋体、Linux Noto CJK），确保国内弱网、内网与离线环境下首屏无闪烁、打印不漂移。

如果你希望在自托管站点上为简历提供跨平台完全一致的出版级中文字体（例如在 Windows 上也能渲染出思源黑体、思源宋体或霞鹜文楷），可以按本文可选接入自有 **Cloudflare R2（或任意 HTTPS CDN）+ `cn-font-split` 按需切片字体**。

全部加载逻辑见源码 [`src/templates/r2FontLoader.ts`](../src/templates/r2FontLoader.ts)。

---

## 一、工作原理与 2500ms 静默回退机制

```mermaid
flowchart LR
  A["用户启用 R2 切片字体<br/>(VITE_R2_FONT_BASE_URL 或面板配置)"] --> B{"URL 校验 & 在线检查"}
  B -->|"留空 / 未配置"| S["disabled: 直接使用离线系统字体栈"]
  B -->|"非 HTTPS 或离网"| F["fallback: 静默回退系统字体栈"]
  B -->|"合法 HTTPS 且在线"| C["注入 <link rel=stylesheet referrerpolicy=no-referrer><br/>加载 /fonts/<packId>/result.css"]
  C --> D["Promise.race:<br/>document.fonts.load 探测单字切片<br/>vs 2500ms 硬超时定时器"]
  D -->|"<= 2500ms 就绪"| OK["loaded: 仅按简历实际用字按需下载 WOFF2 切片"]
  D -->|"超时 / 样式表报错 / 无字形"| F2["立即移除 <link><br/>静默回退系统字体栈，不阻塞排版与打印"]
```

核心设计保障：
1. **单字探测、按需下载**：加载器只探测单字（中文包测 `简`，拉丁包测 `A`），其余几十 KB 级 WOFF2 切片由浏览器根据 `unicode-range` 按简历实际出现的汉字按需加载，避免传统中文字体 8–15MB 整包阻塞。
2. **2500ms 超时熔断（`R2_FONT_TIMEOUT_MS = 2500`）**：网络抖动、R2 欠费或跨域失败超过 2.5 秒时自动取消并移除 `<link>`，无缝回退至对应风格的系统稳态字体栈。
3. **安全协议校验**：生产环境严格只接受 `https://` 基址（禁止内嵌凭据、查询参数与锚点），本地开发 `localhost` 才放行 `http://`。
4. **用户随时可关闭**：即便站点通过 `VITE_R2_FONT_BASE_URL` 配置了构建期默认基址，用户也可在工作台「切片字体」面板将基址留空（写入 `rmp_r2_font_config_v1 = ""`）显式关闭远程字体。

---

## 二、内置 4 套字体包与目录约定

客户端固定按 `<baseUrl> + <cssPath>` 拼接样式表路径，与 `R2_FONT_PACKS` 严格对应：

| 字体包 ID | 中文名 | 英文名 | CSS `font-family` | 约定路径（`cssPath`） | 失败/超时回退栈 |
| --- | --- | --- | --- | --- | --- |
| `noto-sans-sc` | 思源黑体 | Noto Sans SC | `Noto Sans SC` | `/fonts/noto-sans-sc/result.css` | `modern-sans` 系统无衬线栈 |
| `noto-serif-sc` | 思源宋体 | Noto Serif SC | `Noto Serif SC` | `/fonts/noto-serif-sc/result.css` | `classic-serif` 系统衬线栈 |
| `lxgw-wenkai` | 霞鹜文楷 | LXGW WenKai | `LXGW WenKai` | `/fonts/lxgw-wenkai/result.css` | `kaiti-scholar` 系统楷/衬线栈 |
| `inter-latin` | Inter 拉丁正文 | Inter Latin | `Inter` | `/fonts/inter-latin/result.css` | `neo-grotesk` 系统无衬线栈 |

> **关键要求**：切片产物中的 `@font-face` 的 `font-family` 名称必须与上表 `CSS font-family` 完全一致（区分大小写），否则 `document.fonts.load` 探测会判定为 `font-unavailable` 并自动回退。

---

## 三、使用 `cn-font-split` 本地切分字体

准备开源合规的原始 `.ttf` / `.otf` 字体文件（如 SIL OFL 协议的思源黑体、思源宋体、霞鹜文楷、Inter），执行切片：

```bash
# 使用 cn-font-split CLI（Node.js >= 20）
npx cn-font-split -i ./raw-fonts/NotoSansSC-Regular.ttf -o ./font-dist/fonts/noto-sans-sc --css.fontFamily "Noto Sans SC"
npx cn-font-split -i ./raw-fonts/NotoSerifSC-Regular.ttf -o ./font-dist/fonts/noto-serif-sc --css.fontFamily "Noto Serif SC"
npx cn-font-split -i ./raw-fonts/LXGWWenKai-Regular.ttf -o ./font-dist/fonts/lxgw-wenkai --css.fontFamily "LXGW WenKai"
npx cn-font-split -i ./raw-fonts/Inter-Regular.ttf -o ./font-dist/fonts/inter-latin --css.fontFamily "Inter"
```

> 如需在同一家族下同时支持常规（400）与粗体（700），可分别输出子目录后合并 `result.css` 中的 `@font-face`（保留相同 `font-family` 并区分 `font-weight: 400` / `700`）。

确认输出目录结构如下：
```text
font-dist/
└── fonts/
    ├── noto-sans-sc/
    │   ├── result.css
    │   └── *.woff2
    ├── noto-serif-sc/
    │   ├── result.css
    │   └── *.woff2
    ├── lxgw-wenkai/
    │   ├── result.css
    │   └── *.woff2
    └── inter-latin/
        ├── result.css
        └── *.woff2
```

---

## 四、上传至 Cloudflare R2 并配置 CORS 与缓存

### 1. 创建 Bucket 并绑定自定义域名
在 Cloudflare Dashboard 创建 R2 Bucket（例如 `cv-tailor-fonts`），绑定公开 HTTPS 自定义域名（例如 `https://fonts.cv-tailor.win`）。

### 2. 配置 R2 CORS 规则
在 Bucket 的 `Settings -> CORS Policy` 添加：
```json
[
  {
    "AllowedOrigins": [
      "https://cv-tailor.win",
      "http://localhost:5173"
    ],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "MaxAgeSeconds": 86400
  }
]
```

### 3. 批量上传并设置长期缓存头
使用 `rclone` 或 AWS CLI（S3 兼容模式）上传至 R2：
```bash
# 示例：使用 aws cli 对接 Cloudflare R2
aws s3 sync ./font-dist/fonts s3://cv-tailor-fonts/fonts \
  --endpoint-url "https://<ACCOUNT_ID>.r2.cloudflarestorage.com" \
  --cache-control "public, max-age=31536000, immutable"
```

> 若后续更新了 `result.css`，建议单独对 `result.css` 使用较短缓存（如 `max-age=3600`），或将版本号放在自定义路径前缀中（如 `https://fonts.cv-tailor.win/v1`）。

---

## 五、在 CV-Tailor 中启用

支持两种配置方式，优先级为**用户在界面保存的配置（`localStorage['rmp_r2_font_config_v1']`） > 构建期环境变量（`VITE_R2_FONT_BASE_URL`）**：

1. **站点全局默认启用**：在 Cloudflare Pages、Vercel 环境变量或 `.env.local` 中设置：
   ```dotenv
   VITE_R2_FONT_BASE_URL=https://fonts.cv-tailor.win
   ```
   重新构建后，站点即可直接按需加载。
2. **个人浏览器按需启用**：打开工作台顶栏「切片字体」面板，填入你的 HTTPS 基址并选择字体包即可生效；清空基址即可切回纯离线系统字体。

> **CSP 兼容性说明**：仓库 [`public/_headers`](../public/_headers)（Cloudflare Pages）与 [`vercel.json`](../vercel.json)（Vercel）中的 `style-src` 与 `font-src` 均已允许 `https:` 来源，启用自有 HTTPS R2 域名无需修改 CSP 配置。
