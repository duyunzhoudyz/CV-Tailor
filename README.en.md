<div align="center">

[简体中文](./README.md) | English

<p>
  <a href="https://cv-tailor.win">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./public/brand/cv-tailor-horizontal-white.svg" />
      <source media="(prefers-color-scheme: light)" srcset="./public/brand/cv-tailor-horizontal-dark.svg" />
      <img alt="CV-Tailor" src="./public/brand/cv-tailor-horizontal-dark.svg" width="320" />
    </picture>
  </a>
</p>

# CV-Tailor (简小匠)

**One master résumé. A tailored, searchable A4 version for every role.**

Local-First Web Résumé Studio · Deterministic 6-Dim ATS X-Ray · 5-Protocol BYOK · Vector A4 Print & Native OOXML `.docx`

[![Official Site](https://img.shields.io/badge/Website-cv--tailor.win-0F172A.svg)](https://cv-tailor.win)
[![CI & Pages](https://github.com/duyunzhoudyz/CV-Tailor/actions/workflows/ci-deploy.yml/badge.svg)](https://github.com/duyunzhoudyz/CV-Tailor/actions/workflows/ci-deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node-%3E%3D22.13.0-339933.svg?logo=node.js&logoColor=white)](./.nvmrc)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg?logo=typescript&logoColor=white)](./tsconfig.json)
[![Deploy](https://img.shields.io/badge/Deploy-Cloudflare_Pages_%7C_Vercel_%7C_GitHub_Pages-111827.svg)](#deployment-options)

[Official Site](https://cv-tailor.win) · [Quick Start](#quick-start) · [Routes](#application-routes) · [5-Protocol BYOK](#5-protocol-byok-engine) · [Free vs Pro](#free-vs-pro-and-open-source-licensing) · [Deployment Matrix](#deployment-platform-comparison) · [Docs](#documentation)

</div>

---

**CV-Tailor (简小匠)** ([https://cv-tailor.win](https://cv-tailor.win)) is a local-first web studio built around the **Master-to-Tailored** résumé workflow. Your résumé data stays in your browser by default—no sign-up and no cloud résumé database. Start with a deterministic, zero-LLM 6-dimension ATS audit, optionally connect your own model API key (BYOK) for grounded rewrites and bilingual translation, and export searchable vector A4 PDFs or native OOXML `.docx` files.

> **Open-Source & Commercial Transparency (MIT + Optional Hosted Pro)**: The entire source tree is open source under the [MIT License](./LICENSE)—you can freely self-host, study, and customize it. Optional paid Pro plans on the hosted deployment (¥8.8/mo or ¥28.8 one-time) fund managed hosting, zero-ops licensing, and ongoing template maintenance. See [LICENSING.md](./LICENSING.md).

---

## Interface Preview

| Landing Page & Live A4 Template Switcher (`#/`) | Dual-Pane Studio & Physical A4 Ruler (`#/studio`) |
| :---: | :---: |
| ![Landing page with live A4 template preview](./docs/assets/landing-hero.png) | ![Studio workbench with physical A4 ruler](./docs/assets/studio-workspace.png) |
| **Standalone No-Login ATS Check (`#/ats`)** | **Client-Side Batch JD Queue** |
| ![Standalone ATS check workspace](./docs/assets/ats-standalone.png) | ![Client-side multi-JD batch queue](./docs/assets/batch-jd-queue.png) |

---

## Key Capabilities

- **Local-First Privacy & Crash-Safe Storage**: No account system or remote résumé storage. Active résumés are written to versioned checksummed envelopes (`StorageEnvelope`) with dual-slot rollover (`primary` + `last_good`) and up to 3 corrupt-payload cold backups, while avatars stay isolated in IndexedDB.
- **Deterministic 6-Dimension ATS X-Ray & Standalone Page (`#/ats`)**: Pure functions score ATS structure, methodology depth (XYZ/STAR/CAR), measurable outcome density, action verb strength, A4 layout balance, and JD alignment—using dynamic weights across 8 career stages. Includes a PDF CMap garble circuit breaker to stop corrupted CID fonts from polluting your master copy.
- **Master-to-Tailored Library & Multi-JD Batch Queue**: Maintain one master résumé and derive per-role tailored drafts with field-level/word-level diff merging. Paste multiple JDs into the browser-local batch queue to rank role fit, separate *master-recoverable keywords* from *true gaps*, and spawn tailored drafts in one click.
- **5-Protocol Model-Agnostic BYOK**: Native support for **OpenAI Chat Completions**, **OpenAI Responses**, **Anthropic Messages**, **Ollama Native (`/api/chat`)**, and **Google Gemini Native**, shipping with 12 presets and zero hardcoded third-party relays. Keys default to `sessionStorage` (`session-only`). Includes 3-question context deep-dive, SSE streaming with cancellation, Post-LLM Risk Guard hallucination checks, and random-nonce prompt injection fences.
- **Precision ISO A4 Vector Print & Native OOXML `.docx`**: Built-in invisible `210mm × 297mm` physical ruler measures real device `pxPerMm`, paired with a single-pass `O(N)` page-break engine and isolated `<iframe>` vector printing—always searchable and watermark-free. Export editable `.docx` across 3 native WordprocessingML layout skeletons, JSON Resume v1, Markdown, or copy clean application fields.
- **Offline Typography + Optional R2 Sliced Web Fonts**: Ships with zero external font CDN calls by default (8 cross-platform system font options + 5 curated pairings). Self-hosters can optionally enable Cloudflare R2 `cn-font-split` sliced CJK/Latin web fonts with a 2500ms timeout and silent fallback.
- **Bilingual UI (zh-CN / en-US)**: Full interface language toggle persisted locally, plus per-block English translation and standalone English résumé derivation.

---

## Quick Start

Requirements: Node.js `>=22.13.0` (`.nvmrc` selects 22.x) and npm `>= 10`.

```bash
git clone https://github.com/duyunzhoudyz/CV-Tailor.git && cd CV-Tailor
npm ci
npm run dev
```

Open the local URL printed by Vite (default `http://localhost:5173`). During local development, `vite.config.ts` mounts local middleware for `/api/byok-proxy` and `/api/license` automatically.

### Deployment Options

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fduyunzhoudyz%2FCV-Tailor)

- **Cloudflare Pages (`https://cv-tailor.win`)**: Connect the repository to build `dist/`, automatically applying [`public/_headers`](./public/_headers) security headers and immutable asset caching, with optional Cloudflare Pages Functions / Workers API integration and Cloudflare R2 sliced web fonts.
- **Vercel (Full Stack)**: Zero-config SPA plus stateless `/api/byok-proxy` (DNS-pinned SSRF-hardened CORS relay) and `/api/license` (Upstash Redis fail-closed redemption + Ed25519 device tickets).
- **GitHub Pages (Pure Static Mirror)**: Push to `main` and select **GitHub Actions** under `Settings -> Pages`. Hash routing works out of the box with zero 404s.
- See [`.env.example`](./.env.example) and [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) for Cloudflare `cv-tailor.win` setup, environment variables, and key generation commands.

---

## Application Routes

| Hash Route (GitHub Pages, Cloudflare & Vercel) | Path Alias (Cloudflare & Vercel) | Purpose |
| --- | --- | --- |
| `#/` | `/` | Product landing page with interactive A4 template preview |
| `#/studio` | `/studio` | Main dual-pane studio, multi-document library, batch JD queue, BYOK & export |
| `#/ats` | `/ats` | Standalone no-login ATS checker (PDF/DOCX upload or text paste -> one-click studio import) |

---

## 5-Protocol BYOK Engine

CV-Tailor ships without bundled model credentials and never marks up API costs:

| Canonical Protocol ID | Endpoint | Auth Header | Typical Providers |
| --- | --- | --- | --- |
| `openai-chat-completions` | `/chat/completions` | `Authorization: Bearer` | OpenAI, DeepSeek, Qwen (DashScope), Moonshot Kimi, Zhipu GLM, MiniMax, SiliconFlow, Custom Gateways |
| `openai-responses` | `/responses` | `Authorization: Bearer` | OpenAI Responses API (`gpt-4.1`, `o4-mini`, etc.) |
| `anthropic-messages` | `/messages` | `x-api-key` + `anthropic-version` | Anthropic Claude (direct browser access or proxy fallback) |
| `ollama-chat` | `/api/chat` | None (local loopback) | Local Ollama (`http://localhost:11434`, NDJSON streaming) |
| `gemini-generate-content` | `/v1beta/models/{model}:generateContent` | `x-goog-api-key` | Google Gemini Native (SSE via `:streamGenerateContent?alt=sse`) |

See [`docs/BYOK_PROVIDERS.md`](./docs/BYOK_PROVIDERS.md) for all 12 preset endpoints, `OLLAMA_ORIGINS=*` setup per OS, 3-tier vision capability probing, and reasoning model parameter handling.

---

## Free vs Pro and Open-Source Licensing

All code in this repository is licensed under **MIT** ([`LICENSE`](./LICENSE), [`LICENSING.md`](./LICENSING.md)). On the hosted service, edition boundaries are kept straightforward:

| Capability | Free Edition (¥0 Forever) | Hosted Pro (¥8.8/mo or ¥28.8 One-Time) |
| --- | --- | --- |
| **A4 Templates** | 4 core templates watermark-free; **live try-on preview of all 17 Pro templates** | All 21 templates (including 5 Signature layouts) for export |
| **Color Palettes & Fonts** | 12 palettes + all offline dual-font options & optional R2 web fonts | All 24 palettes + custom Hex brand accent derivation |
| **Multi-Doc Library** | 2 documents (1 Master + 1 Tailored) | Unlimited tailored résumés (up to 999) + cross-version Diff merge |
| **Snapshots** | 2 local snapshots | 30 local snapshots |
| **ATS Check & Batch JD** | Full 6-dim audit, standalone `#/ats`, CMap breaker, multi-JD batch queue | Same + ATS X-Ray diagnostic report export |
| **BYOK AI Workflows** | Single-bullet rewrite, 3-question deep-dive, Risk Guard verification | Full-document batch Diff polish, full English translation + block editing, Interview Prep |
| **Exports** | Watermark-free vector PDF, native OOXML `.docx`, JSON Resume, Markdown, quick-copy fields | Same across all 21 templates |

> **Previewing Pro**: Production users can try on any Pro template directly inside the Template Gallery before deciding to activate a license. Developers evaluating locally under `npm run dev` also have a dev-only preview toggle and local demo key (`RMP-PRO-2026-OPEN`), both automatically disabled in production builds.

---

## Deployment Platform Comparison

| Feature | Cloudflare Pages (`cv-tailor.win`) | Vercel (Full) | GitHub Pages (Static Mirror) |
| --- | --- | --- | --- |
| `#/` Landing, `#/studio` Workbench, `#/ats` Standalone Check | Yes (Path + Hash) | Yes (Path + Hash) | Yes (Hash routing, 0 404s) |
| 6-Dim ATS Audit, PDF/DOCX Parsing, CMap Breaker, Batch JD Queue | Yes | Yes | Yes |
| Vector PDF Print, Native OOXML `.docx`, JSON Resume, Markdown | Yes | Yes | Yes |
| Direct-CORS BYOK Providers & Local Ollama | Yes | Yes | Yes |
| `/api/byok-proxy` (Zero-Log DNS-Pinned SSRF-Hardened Relay) | Optional via Pages Functions / Workers or upstream proxy | **Built-in** | Not available |
| `/api/license` (Single-Use Redemption, Device Binding & Transfer) | Optional via Pages Functions / Workers + Upstash Redis | **Built-in** (requires Upstash Redis + keys) | Not available (Community tier only) |
| Security Headers (`CSP` / `HSTS` / `X-Frame-Options`) | Automatic via [`public/_headers`](./public/_headers) | Automatic via `vercel.json` | GitHub Pages defaults |

---

## Template Catalog Summary

The 21 built-in A4 templates (4 Free + 12 Pro + 5 Signature Pro) span Engineering/AI, Campus/Internship, Bilingual/Global, Product/Finance, Design, and Executive/Academic roles. The single source of truth lives in [`src/templates/templateCatalog.ts`](./src/templates/templateCatalog.ts) and [`docs/TEMPLATES_AND_METHODOLOGY.md`](./docs/TEMPLATES_AND_METHODOLOGY.md), continuously checked by `npm run docs:check`.

---

## Verification & Quality Gates

```bash
npm run typecheck        # Strict TypeScript check across src/, api/, vite.config.ts
npm run lint             # Semantic token, secret leak, forbidden relay & debug checks
npm run docs:check       # Anti-drift check (templates, protocols, presets, env vars, links)
npm test                 # Vitest unit & UI integration suites (see docs/VERIFICATION_REPORT.md)
npm run build            # Production static build with pdfjs CMap & standard_fonts assets
npm run check:pdf-assets # Verify dist/pdfjs asset integrity
```

---

## Documentation

- **Getting Started & Providers**: [`docs/BYOK_PROVIDERS.md`](./docs/BYOK_PROVIDERS.md) · [`docs/FAQ.md`](./docs/FAQ.md) · [`docs/TEMPLATES_AND_METHODOLOGY.md`](./docs/TEMPLATES_AND_METHODOLOGY.md)
- **Operations & Extensibility**: [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) · [`docs/R2_FONT_SPLIT.md`](./docs/R2_FONT_SPLIT.md) · [`docs/TEMPLATE_AUTHORING.md`](./docs/TEMPLATE_AUTHORING.md)
- **Architecture & Quality**: [`docs/ARCHITECTURE_AND_DECISIONS.md`](./docs/ARCHITECTURE_AND_DECISIONS.md) · [`docs/VERIFICATION_REPORT.md`](./docs/VERIFICATION_REPORT.md) · [`docs/ROADMAP.md`](./docs/ROADMAP.md)
- **Governance & Trust**: [`SECURITY.md`](./SECURITY.md) · [`LICENSING.md`](./LICENSING.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`CHANGELOG.md`](./CHANGELOG.md) · [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md)
