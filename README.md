<h1 align="center">Ta (「祂」) — Long-Memory AI</h1>

<p align="center">
  <strong>Cross-platform Long-Memory AI Application (Android <code>v2.1.4</code> + Web PWA)</strong><br>
  Directory-First Two-Pass Retrieval · Four-Subject Memory Isolation · Worldview Era Tool Gating
</p>

<p align="center">
  English &nbsp;·&nbsp; <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="https://ssrqy.cn/ta/app/"><img src="https://img.shields.io/badge/Try_Web_PWA-ssrqy.cn%2Fta%2Fapp-2f6fed?style=flat-square" alt="Web PWA"></a>
  <a href="https://ssrqy.cn/en/projects/ta/"><img src="https://img.shields.io/badge/Architecture-ssrqy.cn%2Fen%2Fprojects%2Fta-27272a?style=flat-square" alt="Architecture"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/OSS_Core-MIT_License-27272a?style=flat-square" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Runtime-Zero_Dependency_ESM-27272a?style=flat-square" alt="Zero Dependency ESM">
</p>

> **Product & Open-Source Boundary:** **Ta (「祂」)** is a shipped Android (`v2.1.4`, Expo 58 + React Native 0.88.1 + `expo-sqlite`) and Web PWA (`IndexedDB` + same-origin proxy) application available live at [**ssrqy.cn/ta/app/**](https://ssrqy.cn/ta/app/). This repository publishes the **MIT-licensed zero-dependency engineering core modules** (`src/`: directory-first two-pass retrieval, budget allocation, and worldview era tool gating) plus full system design specs; full client UI, keystore glue, and hosted proxy code stay private.

---

## Reproduce the retrieval example

Run `node examples/demo.mjs` with Node.js 18 or later. The coffee shop fixture uses a local keyword selector and a simulated model. Its first query uses an estimated 1,448 tokens including the catalog, compared with 2,164 for the full text. These figures describe one example. Actual provider token counts and costs vary.

[Read the example](examples/demo.mjs) · [Inspect the budget tests](test/resident-budget.test.mjs)

## Live Application Screenshots

<table>
  <tr>
    <td align="center" width="33%">
      <img src="assets/screenshots/ta-home.webp" alt="Ta Multi-Character and Worldview Home" width="100%"><br>
      <sub><strong>Character &amp; Worldview Matrix</strong><br>Independent eras, personas, and memory scopes</sub>
    </td>
    <td align="center" width="33%">
      <img src="assets/screenshots/ta-chat.webp" alt="Ta Worldview Tool Gating Conversation" width="100%"><br>
      <sub><strong>Worldview Era Tool Gating</strong><br>Removes modern web search in historical eras</sub>
    </td>
    <td align="center" width="33%">
      <img src="assets/screenshots/ta-memory.webp" alt="Ta Four-Subject Memory Store" width="100%"><br>
      <sub><strong>4-Subject Memory &amp; User Locks</strong><br>Manual corrections supersede extracted rows</sub>
    </td>
  </tr>
</table>

---

## Key Problems & Engineering Design

| Problem in Long-Term LLM Conversations | Design Choice in Ta (「祂」) | Core Mechanism |
| --- | --- | --- |
| Full memory injection blows past context limits; raw chunk RAG loses attribution | **3 Resident + 11 Episodic Directory Catalog** | Injects 3 pinned anchors (`address`, `relationship`, `speaking_style`) and routes the remaining 11 scenario groups via conditional 2-pass / 3-pass catalog selection within a **70% configured context budget**. |
| User edits collide with later background memory extraction | **4-Subject Isolation + `factKey` Overrides** | Separates `user`, `character`, `shared`, and `world`; `applyCorrections()` resolves normalized stems so user-locked notes mark stale extracted rows as `superseded` while preserving raw provenance. |
| Historical / fantasy characters break immersion using search tools or modern clocks | **`worldviewGuard` Tool Pruning + Suffix Time** | Strips `web_search` from the model tool schema outside allowed eras, injects `unknownModernConcepts` rules, and appends timestamps or 8-phase sky cues only at the **user turn suffix** so static system prefixes stay stable. |
| Large exported chat archives crash browser/mobile RAM during import | **Central-Dir ZIP Preflight + Sliding Chunks** | Uses `fflate` to inspect ZIP central directories & `manifest v3`, walks `current_message_id -> parent_id` to extract the main thread, deduplicates turns, and chunks LLM summarization in 60k-char windows with 500-char overlap. |

---

## Architecture Breakdown

1. **Multi-Turn Ingestion & Session Coalescing**: Pre-checks text (`<= 30k` chars) & images (`<= 3` per turn, aspect ratio guard), persists local turns before calling remote providers, and coalesces rapid user messages (`800ms` window, `2000ms` max) per session.
2. **Conditional 2-Pass vs. 3-Pass Retrieval Chain**:
   - **Fits within 70% window**: Runs direct sub-catalog selection (`<= 40` topics) + reply generation (2 LLM calls).
   - **Catalog exceeds window**: Routes across 11 group summaries first (`4,096` token judge cap, `8s` timeout fallback to local bigram matcher), then expands only selected sub-topics.
   - **Trim priority on budget overrun**: Evicts oldest chat history first, tail retrieval evidence second, then further history trimming — aborting before dispatch if fixed base + current turn exceed budget.
3. **Cross-Platform Client Security**:
   - **Android**: Per-provider secret binding in `Android Keystore` over `expo-sqlite` JSON + sequence indexes.
   - **Web PWA**: Chat history is stored in IndexedDB. Online requests include the current message and relevant history or memories. For supported providers, a same-origin proxy forwards the request and the supplied API key. The local demo uses simulated replies. Some providers check for models when a key is entered, before saving. Search and usage diagnostics are enabled by default and can be turned off in Settings.

Deep architecture blueprints and scenario trace walkthroughs: [**ssrqy.cn/en/projects/ta/**](https://ssrqy.cn/en/projects/ta/)

---

## Open-Source Core Modules (`src/`, Zero Dependencies, MIT)

| Module | Responsibility | Key Exports |
| --- | --- | --- |
| [`src/catalog.mjs`](src/catalog.mjs) | Deterministic token estimation & Pass-1 summary formatting (keeps raw bodies isolated) | `buildCatalog`, `formatCatalogForPrompt`, `estimateTokens` |
| [`src/select.mjs`](src/select.mjs) | CJK/Latin bigram selector & allowlist-enforced LLM JSON group router | `createKeywordSelector`, `createLlmSelector`, `normalizeSelection` |
| [`src/fetch.mjs`](src/fetch.mjs) | Requires the full resident prefix to fit before adding optional groups | `fetchBudgetedGroups` |
| [`src/pipeline.mjs`](src/pipeline.mjs) | End-to-end two-pass orchestrator with token-savings telemetry & execution trace | `runRetrievalPipeline`, `formatTraceSummary` |
| [`src/worldview-guard.mjs`](src/worldview-guard.mjs) | Era-aware OpenAI tool pruning, anachronism guards & 8-phase user-tail time cues | `defaultWorldviewFor`, `allowedToolsFor`, `buildTimeContext`, `buildWorldviewRules` |

### Required context and small budgets

Check `result.status` after `fetchBudgetedGroups` or `runRetrievalPipeline`. A `ready` result includes every resident group in full. Optional groups may be shortened or omitted. If the resident prefix cannot fit after reservations, `insufficient_resident_budget` returns empty context and no loaded groups. Stop before generating a reply. Reduce required content or increase the available budget and try again.

The fetch result's `budget.requiredResidentTokens` and `budget.residentShortfallTokens` report the size and deficit. Blocked runs report null savings. The default estimator approximates token counts. For provider-specific accounting, use the same deterministic `tokenEstimator` when building the catalog and fetching context. This contract covers the MIT modules in this repository.

### Run Locally (`Node >= 18`, Zero `npm install` Needed)

```bash
git clone https://github.com/qy70/ta-long-memory.git
cd ta-long-memory
node --test test/*.test.mjs
node examples/demo.mjs
```

---

## License

- Core open-source modules in this repository (`src/`, `test/`, `examples/`) are licensed under the **[MIT License](LICENSE)**.
- The shipped Ta Android (`v2.1.4`) and Web PWA frontend/proxy source code are proprietary and not redistributed here.
