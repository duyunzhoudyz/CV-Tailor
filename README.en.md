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

# CV-Tailor

**One master résumé, tailored into searchable A4 PDFs for every role you apply to.**

A no-signup, local-first web résumé studio: a deterministic rules engine handles the six-dimension ATS checkup and JD gap analysis first, then your own model key (BYOK) steps in only when you want rewriting or translation. Export ends as a searchable vector PDF laid out on a real `210mm × 297mm` ruler, plus a native OOXML `.docx`.

[![Official Site](https://img.shields.io/badge/Website-cv--tailor.win-0F172A.svg)](https://cv-tailor.win)
[![CI & Pages](https://github.com/duyunzhoudyz/CV-Tailor/actions/workflows/ci-deploy.yml/badge.svg)](https://github.com/duyunzhoudyz/CV-Tailor/actions/workflows/ci-deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node-%3E%3D22.13.0-339933.svg?logo=node.js&logoColor=white)](./.nvmrc)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg?logo=typescript&logoColor=white)](./tsconfig.json)
[![Tests](https://img.shields.io/badge/tests-940_passing-2EA043.svg)](./docs/VERIFICATION_REPORT.md)
[![Deploy](https://img.shields.io/badge/Deploy-Cloudflare_Pages_%7C_Vercel_%7C_GitHub_Pages-111827.svg)](#deployment-options)

[Website](https://cv-tailor.win) · [Quick Start](#quick-start) · [Routes](#application-routes) · [BYOK Protocols](#5-protocol-byok-engine) · [Free vs Pro](#free-vs-pro-and-open-source-licensing) · [Deployment](#deployment-platform-comparison) · [Docs](#documentation)

</div>

---

> **The short version**: this is not a wrapper that pastes your résumé into a model and prints whatever comes back. Work is split into two layers — a **deterministic rules layer that runs fully offline** (scoring, gap analysis, fabrication-proof rewrite suggestions, pagination, export) and a **model layer you opt into** with your own key. Without a key, everything in the first layer still works. With a key, the model is never allowed to invent your numbers.

---

## Interface Preview

| Landing page with live A4 template switching (`#/`) | Studio workspace: two-column precision layout & physical ruler (`#/studio`) |
| :---: | :---: |
| ![Landing page with live A4 template switching](./docs/assets/landing-hero.png) | ![Studio workspace with two-column layout and physical ruler](./docs/assets/studio-workspace.png) |
| **Standalone, no-login ATS checkup (`#/ats`)** | **Browser-only multi-JD batch queue** |
| ![Standalone no-login ATS checkup](./docs/assets/ats-standalone.png) | ![Browser-only multi-JD batch queue](./docs/assets/batch-jd-queue.png) |

<!-- AD-SLOT -->
## Sponsors

<table>
<tr>
<td width="180"><a href="https://www.16688.store/shop/SUB4AI"><img src="docs/assets/sponsors/sub4ai.png" alt="Sub4AI" width="150"></a></td>
<td><a href="https://www.16688.store/shop/SUB4AI">Sub4AI</a>: AI subscriptions and digital memberships (direct top-ups for major AI plans, ready-made AI accounts, and tool or software memberships), with self-service checkout and automatic delivery on the majority of items. Team and institutional procurement is available at <a href="https://sub4ai.com">sub4ai.com</a>, supporting corporate bank settlement and invoicing.</td>
</tr>
<tr>
<td width="180"><a href="https://1keyapi.com"><img src="docs/assets/sponsors/1keyapi.png" alt="1KeyAPI" width="150"></a></td>
<td><a href="https://1keyapi.com">1KeyAPI</a>: Steady as infrastructure with smooth concurrency, built for research benchmarks and production; one key connects major Chinese and international models via OpenAI and Anthropic protocols, with per-token RMB billing, corporate bank transfers, and invoicing. Mainland China users should use the service as needed under local laws, regulations, and platform terms.</td>
</tr>
</table>
<!-- /AD-SLOT -->

---

## Why not just ask an AI, or use a résumé builder?

Asking a model to write your résumé fails on one point: **you cannot verify whether each sentence it produced is true**. Traditional résumé builders fail on another: **you finish one version, then start over for the next role**. CV-Tailor separates the two problems.

| Stage | Just ask an AI | With CV-Tailor |
|---|---|---|
| **Numbers & outcomes** | Models "helpfully" add plausible metrics you never achieved, and they are near-impossible to audit afterwards | A single methodology contract (XYZ / STAR / CAR) constrains output; every suggestion must clear a **score-gain gate** before it reaches the editor; `aiRiskGuard` fences numbers across experience entries and emits a `[needs metric: ...]` placeholder instead of inventing a figure |
| **Traceability** | After one chat refreshes the text, the previous version is gone | Master-to-Tailored: derive multiple targeted versions from one master, merge back with field-level and word-level diffs, roll back via snapshots |
| **JD keywords** | "Does it feel similar?" — hard requirements get missed | A technical lexicon plus a domestic/international ATS synonym graph: `.NET`, `ASP.NET`, `C++17`, `Vue3`, `Go`, `K8s ↔ Kubernetes` matched as exact / version-equivalent / synonym, and *master-recoverable* keywords are separated from *true gaps* |
| **Scoring baseline** | No stable basis; conclusions drift run to run | Six deterministic dimensions (ATS structure, methodology depth, quantified density, verb strength, A4 layout balance, JD alignment) with weights that shift across 8 career stages — the same résumé always yields the same score |
| **Seeing the change** | Rewrite the whole document and eyeball the difference | Wording refinement (duplicate-verb splitting, orphan-line trimming) plus a **0-second offline trial fix**: no network, no model, three real red/green diffs to review first |
| **Application fit** | One version for every portal; fields never line up | Dual-track ATS simulators — domestic (Beisen / Moka / BOSS Zhipin) and overseas (Workday / Greenhouse / Lever). Domestic checks education's four required elements and full-time vs. internship separation; overseas checks bilingual EEO anti-discrimination compliance |
| **Layout & export** | Browser print, with pagination and widows left to luck | 21 templates on a real `210mm × 297mm` ruler, single-pass `O(N)` pagination, `<li>`-level orphan control, one-click compress to one page; export full-color PDF, ink-saving mono-laser PDF, and native OOXML `.docx` |
| **Privacy & cost** | Your full résumé goes to someone else's server, and you buy credits | No signup, local-first: résumé data and API keys stay in your browser; BYOK means no vendor lock-in and no bundled quota |

**Verifiable evidence:**

- **Traceable rules**: every suggestion hangs off a named methodology clause — `src/methodology/methodologyContract.ts` is the single source of truth, not the model's mood.
- **Test-backed**: currently **36 test files / 940 unit and integration tests**, covering pagination, export, injection hardening, storage rollback, and the bilingual pipeline.
- **Gated in CI**: seven gates — `npm audit --omit=dev` (currently **0 vulnerabilities**), `typecheck`, `lint`, `docs:check`, `test`, `build`, `check:pdf-assets`.
- **Runs offline**: scoring, gap analysis, offline trial fixes, layout, and export need no network. Open `#/ats` with the network off and the full diagnosis still completes.
- **Limits stated plainly**: see Boundaries below.

---

## Key Capabilities

- **Master-to-Tailored library & multi-JD batch queue**: keep one complete master, derive independent targeted versions per role, merge changes back with field-level and word-level diffs. The browser-only batch queue accepts `---` / `===` / `# Role:` separated pastes, can be cancelled mid-run, sorts by fit, and separates *master-recoverable, zero-fabrication keywords* from *true gaps*.
- **Deterministic six-dimension ATS checkup & standalone page**: pure functions score ATS structural readability, methodology depth (XYZ / STAR / CAR), quantified-metric density, action-verb strength, A4 layout balance, and JD alignment — with weights that shift across 8 career stages. Includes a PDF font CMap garble circuit breaker. Everything runs locally; no login, no API key.
- **Fabrication-proof, injection-hardened BYOK pipeline**: 5 mainstream protocols and 12 ready presets; up to 3 deep-dive questions (two-stage STAR / XYZ / CAR evidence-slot follow-ups), SSE streaming with cancellation, a post-LLM risk guard that traces every number (missing data forces a `[needs metric: ...]` placeholder), a cross-experience numeric isolation fence, and prompt-injection isolation built on a single-use random nonce fence.
- **Wording refinement & 0-second offline trial fix**: duplicate-verb splitting, orphan-line trimming, résumé timeline audit, and English tense review. The offline trial fix needs no API key and produces three real red/green diffs so you can judge before committing.
- **Dual-track ATS simulation & one-click apply copy**: the domestic track checks the four required education elements (institution / degree / major / exact year-month) and separates full-time from internship experience; the overseas track verifies bilingual EEO anti-discrimination compliance plus English heading and date conventions. One-click copy for both tracks — a ≤120-character, zero-fabrication BOSS Zhipin greeting on the domestic side, and pure-English, slash-free application fields with project links on the overseas side.
- **One-role one-package (ZIP) delivery pack**: exports a native `.docx`, a change receipt with a zero-hallucination evidence lock (generated from a real baseline verification), a cover letter, and an interview deep-probe ammunition library bound to the quantified sentences you actually adopted.
- **Real A4 prepress layout & lossless multi-format export**: 21 A4 templates (4 MIT free + 17 Pro, including 5 flagship), 24 palettes, and a dual font system (zero external font CDN by default; optional self-hosted Cloudflare R2 `cn-font-split` sliced fonts with a 2500ms timeout and silent fallback). Backed by the `210mm × 297mm` physical ruler, a single-pass `O(N)` page-break engine, and an isolated `<iframe>` channel that yields searchable, watermark-free vector PDFs — with full-color and ink-saving mono-laser PDF exports, one-click compression to a single page, native three-skeleton OOXML `.docx`, JSON Resume v1, Markdown, and copyable application fields.
- **One-click privacy redaction**: strips phone numbers, emails, and other sensitive fields before export, with special handling so Chinese university names and technical compound words are not mangled.
- **Bilingual incremental translation workbench**: block-level manual locks, glossary fidelity, and numeric magnitude auditing, supporting whole-document English translation with per-block manual revision.
- **Local-first crash-safe storage & bilingual UI (zh-CN / en-US)**: full interface language switching with complete bilingual coverage. The active document is written through a checksummed `StorageEnvelope` with dual-slot rollover (primary + `last_good` + up to 3 corrupt cold backups), while avatars stay isolated in IndexedDB.

---

## Quick Start

Requirements: Node.js `>=22.13.0` (`.nvmrc` selects the 22.x line) and npm `>= 10`.

```bash
git clone https://github.com/duyunzhoudyz/CV-Tailor.git && cd CV-Tailor
npm ci
npm run dev
```

Open the URL Vite prints (default `http://localhost:5173`). During local development, `vite.config.ts` mounts `/api/byok-proxy` and `/api/license` middleware automatically — no separate backend to start.

**No local setup?** Open [cv-tailor.win](https://cv-tailor.win), or jump straight to [`#/ats`](https://cv-tailor.win/#/ats) for a complete six-dimension checkup — no account, no key.

### Deployment Options

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fduyunzhoudyz%2FCV-Tailor)

- **Cloudflare Pages (`https://cv-tailor.win`)**: point the repository at Cloudflare Pages, build `dist/`, and [`public/_headers`](./public/_headers) applies security headers and immutable asset caching automatically. Optional integration with Pages Functions / Workers and Cloudflare R2 sliced fonts.
- **Vercel (full stack)**: zero-config SPA plus a stateless `/api/byok-proxy` (DNS-pinned, SSRF-hardened CORS relay) and `/api/license` (Upstash Redis fail-closed redemption with Ed25519 device tickets).
- **GitHub Pages (pure static mirror)**: push to `main`, then choose **GitHub Actions** under `Settings -> Pages`. Hash routing works out of the box with zero 404s.
- Environment variables and key-generation commands live in [`.env.example`](./.env.example) and [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md).

---

## Application Routes

| Route (works on GitHub Pages / Cloudflare / Vercel) | Purpose |
|---|---|
| `#/` | Landing page: live A4 template and palette preview, capability overview |
| `#/studio` | Studio: master editing, targeted-version derivation, six-dimension scoring, translation, export |
| `#/ats` | Standalone no-login ATS checkup: drop a PDF / DOCX or paste text, then import into the studio in one click |

---

## 5-Protocol BYOK Engine

Bring your own key; no vendor lock-in. 5 standard protocols across 12 ready presets:

| Protocol ID | Coverage | Notes |
|---|---|---|
| `openai-chat-completions` | OpenAI, DeepSeek, Qwen (DashScope), Kimi, Zhipu, SiliconFlow, OpenRouter, and more | The widest-reach standard chat protocol |
| `openai-responses` | OpenAI Responses API | The newer Responses endpoint |
| `anthropic-messages` | Anthropic Claude models | Native Messages protocol |
| `ollama-chat` | Local Ollama | Fully offline; data never leaves your machine |
| `gemini-generate-content` | Google Gemini | Native generateContent protocol |

Implementation details: ` thinking` reasoning chains are stripped automatically, incompatible 400-level parameters trigger an automatic degradation retry, and an optional zero-log edge proxy ships with both a Vercel and a Cloudflare Pages adapter. Keys default to `sessionStorage` (session-only) and expire when the tab closes. The full list is in [`docs/BYOK_PROVIDERS.md`](./docs/BYOK_PROVIDERS.md).

---

## Free vs Pro and Open-Source Licensing

| Dimension | Free | Pro |
|---|---|---|
| Templates | 4 base templates | All 21 (including 5 flagship) |
| Documents | 2 (1 master + 1 tailored) | Unlimited |
| Version snapshots | 2 | 30 |
| Vector PDF / DOCX export per document | ✅ Free forever, no watermark | ✅ No watermark |
| Six-dimension ATS checkup, JD gap analysis, offline trial fix | ✅ Fully available | ✅ Fully available |
| Legacy résumé import | ✅ | ✅ |
| Whole-document batch rewrite | — | ✅ |
| Cross-version diff merge-back | — | ✅ |
| Translation workbench | — | ✅ (your own BYOK key required) |
| One-role delivery pack / interview ammunition library | — | ✅ |
| ATS report export / custom brand accent | — | ✅ |
| Price | ¥0, free forever | ¥8.8 / month or ¥28.8 one-time |

The free tier is not a crippled trial: **export, scoring, and offline trial fixes for a single résumé stay free forever and carry no watermark**. Pro unlocks scale — a multi-document application matrix and model-backed pipelines — and the model portions still require your own BYOK key. See [`LICENSING.md`](./LICENSING.md) for pricing and licensing details.

---

## Deployment Platform Comparison

| Capability | Cloudflare Pages | Vercel | GitHub Pages |
|---|---|---|---|
| Static site | ✅ | ✅ | ✅ |
| `/api/byok-proxy` relay | Needs Functions / Workers | ✅ Built in | — |
| `/api/license` redemption | Needs Functions / Workers | ✅ Built in | — |
| Security headers | ✅ `public/_headers` | ✅ `vercel.json` | Limited |
| R2 sliced fonts | ✅ | Self-hosted | Self-hosted |

---

## Template Library at a Glance (21 templates)

- **4 MIT templates**: single-column classic, compact two-column, academic, and minimal — enough for most general applications.
- **12 Pro templates**: segmented by industry and seniority (engineering, product, design, finance, manufacturing, healthcare, and more).
- **5 Pro flagship templates**: decorative layouts with print-grade detail for formal applications and portfolio use.

Every template shares the same 24 three-tone palettes and the physical-ruler pagination engine. The four-step checklist for adding one is in [`docs/TEMPLATE_AUTHORING.md`](./docs/TEMPLATE_AUTHORING.md).

---

## Local Verification & Quality Gates

```bash
npm run typecheck        # Full TypeScript type check
npm run lint             # Semantic colors / secrets / forbidden relays / PDF assets
npm run docs:check       # Doc consistency, relative links, protocol and preset drift
npm test                 # 940 unit and integration tests
npm run build            # Production build
npm run check:pdf-assets # Verify PDF.js assets inside dist
```

CI chains these seven gates (plus `npm audit --omit=dev`); any failure blocks deployment.

---

## Boundaries

Stated plainly so the tool is not misused:

- **The offline ATS checkup is a deterministic structural simulation.** It is built on publicly documented parsing rules and an in-house rule library — not the private algorithms of any commercial ATS (Beisen / Moka / Workday, etc.). It tells you where structure will cost you points, but it cannot guarantee any specific vendor's final score.
- **No bundled free model quota.** Every model-backed enhancement needs your own API key. Without one, the entire rules layer — checkups, gap analysis, offline trial fixes, layout, and export — remains fully usable.
- **Pro templates and some enhancements** unlock on the official hosted site through license redemption. The self-hosted MIT build contains all source code; Pro is a service, not a crippled codebase.
- **Not an application-submission service.** The output is reviewable candidate material; factual accuracy remains your responsibility.

---

## Documentation

| Category | Document | Contents |
|---|---|---|
| **Getting started & providers** | [`docs/BYOK_PROVIDERS.md`](./docs/BYOK_PROVIDERS.md) | Configuration examples, parameter differences, and common errors for the 5 protocols × 12 presets |
| | [`docs/FAQ.md`](./docs/FAQ.md) | Frequent questions: privacy, keys, export formats, template licensing |
| | [`docs/TEMPLATES_AND_METHODOLOGY.md`](./docs/TEMPLATES_AND_METHODOLOGY.md) | The 21-template catalog, six-dimension scoring definitions, and methodology sources |
| **Operations & extensibility** | [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) | Deploying to Cloudflare `cv-tailor.win`, Vercel, and GitHub Pages, plus environment variables |
| | [`docs/R2_FONT_SPLIT.md`](./docs/R2_FONT_SPLIT.md) | Optional Cloudflare R2 + `cn-font-split` sliced fonts, with the 2500ms silent-fallback mechanism |
| | [`docs/TEMPLATE_AUTHORING.md`](./docs/TEMPLATE_AUTHORING.md) | Four-step checklist for new A4 templates, contributing industry lexicons, JSON Resume field mapping |
| **Architecture & quality** | [`docs/ARCHITECTURE_AND_DECISIONS.md`](./docs/ARCHITECTURE_AND_DECISIONS.md) | System diagrams, open-source benchmarks, and the full decision record (ADR-01 to ADR-11) |
| | [`docs/VERIFICATION_REPORT.md`](./docs/VERIFICATION_REPORT.md) | The CI gate list, the automated test matrix, and the rendering self-check guide |
| | [`docs/ROADMAP.md`](./docs/ROADMAP.md) | Delivered P0 → P3 milestones, the five product red lines, and v1.1+ community directions |
| **Governance & community** | [`SECURITY.md`](./SECURITY.md) · [`LICENSING.md`](./LICENSING.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md) · [`CHANGELOG.md`](./CHANGELOG.md) · [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) | Security disclosure and trust boundaries, the MIT + hosted Pro statement, contribution guide, changelog, and code of conduct |

---

## Agent / Developer Quick Reference

If you are an agent or a developer opening this repository for the first time, these tables save most of the code spelunking.

### Repository Map

| Path | What it is |
|---|---|
| `src/core/` | Domain core: `resumeSchema` (model and migrations), `storageRepository` (dual-slot storage), `importExport` (PDF / DOCX / JSON Resume), `versionDiff`, `bilingualTranslator`, `jobDeliveryPack`, `appRouter`, `i18n` |
| `src/methodology/` | Rules layer: `resumeAuditEngine` (six dimensions), `jdGapAnalyzer`, `resumeOptimizer`, `aiRiskGuard` (numeric tracing and isolation fence), `methodologyContract` (single source of truth), `quantificationCoach`, `proseTightenerEngine`, `techLexicon`, `interviewPrepEngine`, `batchJdQueue` |
| `src/byok/` | Model access: `byokProtocols` (5 protocol definitions), `byokClient` (streaming and degradation), `promptSecurity` (injection fence), `jsonExtractor` |
| `src/templates/` | Layout: `templateCatalog` (21-template metadata), `ResumeSheetRenderer`, `renderer/paginationEngine`, `renderer/printChannel`, `r2FontLoader`, `AtsXrayInspector` |
| `src/components/` | UI: editor, template gallery, batch queue, translation workbench, export decision panels |
| `src/pages/` | Three entry points: `LandingPage`, `StandaloneAtsPage`, and the studio |
| `api/` | Edge functions: `byok-proxy` (DNS-pinned relay), `license` (Ed25519 ticket redemption) |
| `docs/` | All engineering docs; `scripts/` holds the lint and docs gates |

### Common Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Local development (auto-mounts `/api/*` middleware) |
| `npm run build` | Production build (`tsc -b` + `vite build`) |
| `npm test` | Full unit and integration suite |
| `npm run typecheck` / `npm run lint` / `npm run docs:check` | The three static gates |
| `npm run check:pdf-assets` | Verify PDF.js asset integrity |

### Architecture Boundaries & Security Invariants

- **Rendering and computation are separate.** All scoring, gap analysis, and rewrite suggestions are pure functions testable directly in Node, with no DOM dependency.
- **No server-side state.** Static hosting runs the whole product; the two functions under `api/` are stateless and optional — when absent, the frontend degrades to pure local mode.
- **Key boundary.** BYOK keys default to `sessionStorage` only; the proxy layer is zero-log and persists nothing.
- **Injection defense.** All model input passes through `promptSecurity` to strip zero-width and bidi control characters, then is wrapped in a single-use random nonce fence.
- **Truthfulness gate.** Any suggestion reaching the editor must first pass `aiRiskGuard` numeric tracing and the `estimatedScoreDelta` gain gate; missing data always survives as a `[needs metric: ...]` placeholder.
- **Storage compatibility.** Any schema change to `StorageEnvelope` or `ResumeDocument` must ship default values and a migration — users are never asked to clear browser data.

### Tech Stack & Environment Contract

| Item | Contract |
|---|---|
| Runtime | Node.js `>=22.13.0`, npm `>= 10` |
| Framework | React 19 + Vite 6 + TypeScript 5.8 (`strict`) |
| Styling | Tailwind CSS v4 + semantic color tokens (no raw color literals) |
| Validation | Zod 4 (every external input passes a schema first) |
| Testing | Vitest + Testing Library (jsdom) |
| Deployment | Cloudflare Pages, Vercel, or GitHub Pages |

---

## Community

- Found a bug or have a feature request? [Open an issue](https://github.com/duyunzhoudyz/CV-Tailor/issues/new/choose)
- If this is useful, a [star](https://github.com/duyunzhoudyz/CV-Tailor/stargazers) is the most concrete support
- For security issues, use the private disclosure channel in [`SECURITY.md`](./SECURITY.md) — please do not open a public issue

---

## Other open-source projects by the author

| Project | Summary |
|---|---|
| [dyz-gongwen-skills](https://github.com/duyunzhoudyz/dyz-gongwen-skills) | Chinese official document skills: 22 AI document kits for government agencies, public hospitals, state-owned enterprises, universities, schools, and grassroots offices. Drafts only from supplied material, follows the GB/T 9704 national layout standard, runs 13 rule-based checks plus a classified-information gate, supports 7 agents, and ships a web prompt kit and an offline intranet toolbox. |
| [dyz-plain-talk-decoder](https://github.com/duyunzhoudyz/dyz-plain-talk-decoder) | Plain-talk decoder: an information de-noising and substance-extraction assistant. AI agents fetch, classify, demystify, and fact-check articles, press releases, and videos — stripping filler and stakeholder filters to state the facts, the subtext, and the recommendation. |
| [dyz-med-paper-skills](https://github.com/duyunzhoudyz/dyz-med-paper-skills) | Medical paper writing skills: agent skills for Chinese physicians and medical graduate students, with 32 skills covering PubMed search, statistics, Chinese and English writing, journal selection, submission, and peer-review responses. Works with Claude Code and Codex. |
| [dyz-patent-copyright-skills](https://github.com/duyunzhoudyz/dyz-patent-copyright-skills) | Patent and software-copyright skills: agent skills and local tools for patents, software copyright registration, and technical standards work. Drafts and cross-checks only against supplied material, and treats output as internal candidates pending professional review. |

---

## Acknowledgements

Thanks to the authors of React, Vite, Tailwind CSS, Zod, PDF.js, mammoth, JSZip, `@noble/curves`, and the other open-source projects this repository depends on. The full dependency list is in [`package.json`](./package.json); each package's own license applies.

---

## License

Source code is released under the [MIT license](./LICENSE) — free to use, modify, and distribute, including commercial self-hosting. The Pro subscription on the official hosted site is a separate commercial service; see [`LICENSING.md`](./LICENSING.md).
