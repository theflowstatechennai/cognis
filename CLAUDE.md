# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Cognis is a Chrome MV3 browser extension (Vite + `@crxjs/vite-plugin`, React 19, strict TypeScript) that observes human–AI chat interactions. The README covers product goals and the folder tree. `docs/COGNIS_ENGINEERING_CONSTITUTION.md` is the highest-authority engineering reference. Read it before architectural changes.

## Product in brief

Cognis is the software half of HYLE's Arc neuro-wearable platform. It targets "cognitive debt" (accepting AI output without doing the thinking) with four local, deterministic mechanisms, none of which call an LLM: (1) **Think-through** (ADR-025): on a typing pause of ≥1200 ms, a fixed question about one missing dimension (one of 8 gap types: intentionality, audience, constraint, stakes, assumption, mechanism, temporal, second-order) is shown in the side panel; the in-page ghost-text overlay was retired; (2) 5-layer prompt enrichment plus a state-dependent suffix on submit; (3) heuristic response-quality scoring while the user reads; (4) a side-panel dashboard (brain map, progress, insights). The intended spec is `docs/sprint plans/Cognis - Software Build Brief.md`; the shipped slice is narrower than it (see mismatches below).

The build followed the nine-week sprint plans in `docs/sprint plans/` (15 Jun – 15 Aug 2026; owners: Naren = architecture/core/platforms/enrichment, Suchit = storage/state/perception/profile, Riya = Surface B/insights/answer-analysis ML, Yogesh = gap engine/ghost text, now Think-through, owner to be assigned). v0.1 scope: Arc hooks only (no live hardware), Claude + ChatGPT only, Identity + Gap Profile only, universal insights only, session-level logging only. Standing sprint rules: tunable numbers and text live in versioned JSON config (`src/core/config/`), Think-through question selection <200 ms and enrichment <100 ms, store hashes never text, and label every software-mode output as a prediction or estimate, never a measurement.

## Commands

- `npm run build` — `vite build`; output goes to `dist/` (load unpacked in Chrome). Also builds the mock runtime page `src/runtime/mock/index.html` as an extra rollup input.
- `npm test` — runs `validate:schemas` (Ajv checks `src/core/config/*.json` against their `*.schema.json`; the pairs are listed in `scripts/validate-schemas.mjs`) and `build:brain-maps` (generates and verifies the brain-map SVGs). It does **not** run the selftests.
- `npm run selftest` — `scripts/run-selftests.ts` finds every `*.selftest.ts` under `src/`, runs each with `npx tsx <file>` (30s timeout), and judges pass/fail by exit code. Currently 50 files, all passing.
- Single test: `npx tsx path/to/Thing.selftest.ts`. There is deliberately no Jest/Vitest. Tests are standalone scripts that throw or exit 1 on failure.
- `npm run eval:analyzers` — response-analyzer regression bands (`docs/benchmarks/`).
- `npm run benchmark:intelligence` — runs the six response analyzers against the 85 human-labelled entries in `src/tests/evaluation/datasets/response-analyzer-dataset.json` and reports MAE and issue-flag precision/recall/F1, broken down by platform, prompt category, length and `containsCode`. This measures accuracy against human labels, unlike `eval:analyzers`. It overwrites `docs/benchmarks/latest-run.json` (gitignored). Not run by CI.
- Typecheck: `npx tsc --noEmit` (strict, `noEmit`). There is no lint script.
- CI (`.github/workflows/ci.yml`, Node 22 and 24 matrix; `engines` and `.nvmrc` require Node 22.13+, `actions/*@v7`): `npm ci` → `tsc --noEmit` → `npm run test` → `npm run selftest` → `npm run build` on pushes to `main` and on PRs. No branch protection is configured on `main`.
- Beta release gate: automated checks pass, but the final manual Chromium run is pending. Protocol: `docs/beta-release-gate.md`. ChatGPT was verified live in Chrome during milestones M1–M6 (Aug 2026), but the code has changed since. Claude has only jsdom mock coverage (`MockClaudeDOM`), and Gemini's selectors are marked UNVERIFIED.

## Architecture

**Three extension contexts, each with its own composition root and its own in-process `EventBus`:**
content script (`src/content/content-script.ts`), background service worker (`src/background/index.ts`), and side panel (`src/sidepanel`). `ExtensionEventBridge` (`src/core/event-bus/`, port name `cognis-event-bridge`) forwards a whitelisted set of event types between contexts over Chrome IPC. The content script and the background each declare their own `eventsToBridge` list. A new event type must be added to the right list(s) or it will not cross contexts.

**Events are the only integration mechanism.** `src/core/event-bus/registry.ts` is the canonical source of event names (42 events; the Constitution no longer hard-codes a count), payload types are in `contracts.ts`, and events are built with `createDomainEvent` (frozen). Modules never call each other directly.

**Layering (Constitution §3):** Perception (`platforms/`, observe only) → EventBus (route only) → Engines (`engines/`, the only place decisions are made) → Storage (`storage/`, consumes events and builds projections) → Presentation (side panel, which reads projections via background query handlers and never talks to engines).

- **Surface A (in the content script):** `PlatformManager` + per-site adapters (chatgpt/claude/gemini) → stateless translators → state, gap, Think-through, and enrichment engines. Surface A renders no UI over the host page; its output is events.
- **Background pipeline:** `EventStoreSubscriber` → IndexedDB `cognis_v1` → `ProjectionManager` + projection builders → read models. Stores by migration: v1 `events`, `user_profiles`, `read_models`; v2 `signal_frame`, `state_score` (empty, reserved for Arc hardware); v3 re-keys `read_models` to `projectionId`; v4 `adaptation_preferences`; v5 deletes `signal_frame`/`state_score`. The live schema is v5 with four stores: `events`, `user_profiles`, `read_models`, `adaptation_preferences`. A new migration goes last in `src/storage/migrations/index.ts`. `RETENTION_STORES` in `RetentionPolicy` must name only stores that survive the chain and have a `by-timestamp` index (checked by `v5.selftest.ts`). The Response and Insight engines, `SessionProfileUpdater`, and the Think-through `ConditionAssigner` and toolbar `BadgeController` (`src/background/thinkthrough/`) also run here. The old ghost-text adaptation loop (`GhostTextAdaptor`) was retired by ADR-025; the `adaptation_preferences` store (v4) remains, unused. Query handlers in `src/background/handlers/` serve the side panel (IPC types in `src/core/ipc/messages.ts`). Only projection builders write read models. **Retention is blocked:** `RetentionPolicy.summarizeBeforeDeletion()` always returns false because the weekly/monthly summary schemas are undefined, so the daily alarm deletes nothing and `events`/`read_models` grow without bound. Insight strategies read the `global-analytical-profile-v1` read model (counts and timestamps, not per-response scores).
- **Surface B:** the feature-sliced React side panel (`src/sidepanel/features/*`), including the **Think** tab (`features/think-through`; `useThinkThrough`, `ThinkThroughPanel`). The brain map is a static lookup from `activation_profiles.json`, not live sensor data.
- **Mock runtime** (`src/runtime/mock`, `src/mock/harness`): runs the same stack in a plain page with `ScenarioPlayer` scenarios, for working without a live AI site.
- **This is event-driven with an event-logged audit trail, not pure event sourcing:** text is stripped before persistence and adaptation preferences are written directly. `ProjectionManager.rebuildForSession` replays only sessions whose history starts at `session.started`.

## Rules that are easy to violate

- Engines must not touch the DOM, adapter implementations, or browser APIs. Site-specific selectors live only in `platforms/`.
- Never persist raw prompt or response text. `chunkText` is transport-only (ADR-019): the persistence mapper strips it, and it must never reach projections, logs, telemetry, or replay. Never mutate or `delete` fields on a published event. Do not add `console.log` of prompt or response text.
- `core/`, `platforms/`, `storage/`, and `mock/` are protected foundation areas. Feature code adapts to their contracts, not the reverse.
- Every module ships a `*.selftest.ts` that runs standalone.
- Beta-scope decisions (all in `docs/adrs/`; do not reverse without a replacement ADR):
  - Do not add `gemini.google.com` to `manifest.json` matches until the adapter is validated in a live browser (ADR-020).
  - Do not lower `InsightValidator.MINIMUM_CONFIDENCE` (0.75) to make `V1ReasoningDepthEvaluator` (base 0.60) publish (ADR-021).
  - Do not restore the Automaticity transition line or card in Surface B (ADR-022).
  - ADR-024 (no context-partitioned ghost-text adaptation keys; M12 blocked) is moot: ADR-025 retired the ghost-text adaptation loop. Do not revive it, and any future adaptation of Think-through needs its own ADR and the evidence in `docs/evaluation/think-through-evaluation-plan.md`.
  - **Think-through (ADR-025, Constitution v1.2):** deterministic and local; no LLM, no network, no provider abstractions (model-backed inference is a separate future ADR). Event payloads carry ids, enums and buckets only; the user's answers are transient React state and must never reach an event, storage, projection, log or export (enforced by `src/tests/privacy/ThinkThroughPrivacy.selftest.ts`; keep it passing). Question text is resolved from the bundled bank by `questionId`; ids are immutable.
  - **"Add to my prompt"** is gated per provider in `src/core/config/composer_insertion_gates.json`: it needs BOTH `liveVerified` and `termsReviewed` true with evidence. Both are false, so only Copy works today. Insertion appends only and never submits. Do not open a gate without a recorded live-browser test and terms review.
  - The `ghosttext.*` and `adaptation.*` event contracts are LEGACY: keep them so stored history replays, but nothing may produce them.

## Hardware status

No Arc integration exists: there is no `navigator.bluetooth` code, and no EDA, fNIRS, EEG, PPG or IMU processing anywhere in `src/` or `docs/`. Only the `hardware.*` event contracts remain. The empty `signal_frame`/`state_score` stores were removed by the v5 migration, so a hardware integration needs a new migration for its storage. Cognis infers coasting/stretch/overload from a keyboard-dynamics proxy (`src/engines/state/StateEvaluator.ts`). WebBluetooth is unavailable in MV3 service workers, so a future integration needs an offscreen document. BLE UUIDs and packet layout are an unresolved external dependency (Build Brief §8.4, §12).

## Where truth lives

Precedence when sources disagree: Constitution > ADRs > code (`registry.ts`, `contracts.ts`, `manifest.json`) > everything else. `docs/README.md` indexes the live docs; `docs/archive/` holds the build history (implementation plans, overviews, milestone summaries). It, `docs/audits/`, `docs/sprint plans/` and four `docs/evaluation/` reports are untracked and exist only locally (listed in `.git/info/exclude`; upstream deleted them), so a fresh clone will not have them. The archive goes stale, so check the code before relying on it. Known stale claims there:
- any "ToS compliant" claim (the Brief calls for a legal review that has not been recorded);
- manifest descriptions that mention `activeTab`, `host_permissions` or a CSP (the real manifest requests `sidePanel, storage, tabs, scripting, alarms`, has no `host_permissions`, no CSP key, and makes `src/runtime/mock/index.html` web-accessible to `<all_urls>`);
- the claim that 90-day retention works (it is blocked, see above) and that `ConfidenceCalculator` uses stepped decay (it is a smooth 30-day half-life with a 0.1 floor since v0.2);
- the claim that the Hardware Integration Map is an external dependency (the Week-8 plan makes it the Architecture Lead's deliverable, and it does not exist yet).

`docs/adrs/` holds ADR-001, 002, 005, 019 and 020–025 (index in `docs/adrs/README.md`). ADR-006..012, 013..015, 016/017 and 018 were written inline in the archived plans under `docs/archive/implementation-plans/`; ADR-003/004 have no source file. `docs/` was read in full on 2026-10-16: `audits/` (M11/M12 reasoning), `research/` + `evaluation/` + `benchmarks/` (intern analyzer, confidence and insight-strategy studies), `archive/` (per-milestone history). Constitution v1.2 defers the event count to the registry; it still says 3 stores where the code has 4, and implementation wins.

## Known doc/code mismatches

- The repo lives at `github.com/theflowstatechennai/cognis` (moved from `prajein/cognis`, which redirects). Work happens on `main`. The Think-through migration, the Gemini and Automaticity removals, ADR-001/002/020–025 and the docs reorganisation landed on `main` in `19adbb6`/`68e684b` (2026-12-12). The ~25 other remote branches are old teammate branches whose work is already on `main` or superseded; they are left in place on purpose. `manifest.json` content-script `matches` covers only chatgpt.com and claude.ai.
- `AGENTS.md` (for Codex) is a copy of `CLAUDE.md`; only the first three lines differ. Keep the two in step when editing either. "Claude" in the body means the AI provider claude.ai, so never find-and-replace it.
- `src/content/content-script.ts` (line ~53) still whitelists `gemini.google.com`, as does `platforms/gemini`.
- README mentions DB `cognis_v3`. The code and Constitution use `cognis_v1` (the v3 refers to the schema migration).
- The Build Brief says Arc/BLE first, with a pre-flight LLM meta-call and an on-device model. The code has none of these (local heuristics only). Brief features whose status is unverified include state-gated depth UX, Full/Guided/Shadow modes (only Full works), cloud sync, and computing the north-star metric.
- Sprint-plan items with no code: weekly digest, AI-dependency check, weekly/monthly retention summaries, the transfer regression monitor (>40%), and the automaticity transition marker (removed by ADR-022). The onboarding fields are still placeholders (`answer1/2/3`) with 15 open product decisions.
- Defects found by the intern research that are still present: `StructureAnalyzer` ignores code blocks when computing density/flags (`StructureAnalyzer.ts:22`); `GapHeuristics` caps output at `maxSignals: 3`, which starves the lower-baseline gap types, and `.trim()` at `GapHeuristics.ts:128` defeats trailing-space markers; `ReasoningAnalyzer` hard-caps terse answers to 0.3. Decide with the owner before "fixing" them: the research docs (`docs/evaluation/`) route changes through review.
- The `m11-final` tag (Claude adapter + unified panel, 2026-08-11) and "M11 Attribution & Measurement" are two different milestones. The `eval:analyzers` bands are regression bands derived from the analyzers' own output, not human-labelled accuracy.
- Think-through (Direction A, ADR-025 ACTIVE, Constitution v1.2): implemented P1–P4 on 2026-10-16 (overlay and adaptation loop removed; engine, question bank, panel, bridge, projections, condition assignment, badge, tests). **Not yet done: the manual Chromium run on ChatGPT and Claude (`docs/beta-release-gate.md`), the per-provider live insertion test and the terms review that would open the insertion gates.** Read `docs/adrs/ADR-025-think-through-side-panel.md`, `docs/proposals/think-through-p0-findings.md` (including its implementation record) and `docs/evaluation/think-through-evaluation-plan.md`. Legacy ghost-text history: `docs/evaluation/legacy/` (one short session; not a baseline).
- `EventStoreSubscriber.subscribeToAll()` does not cover every namespace: it omits `IdentityEvents` and `AdaptationEvents`, so those events are not appended to the event store. Any new event namespace must be added there.
- `OnboardingCompletedPayload` (`answer1..3`) carries user-authored text over the bridge to the background (identity events are not appended to the event store, but `IdentityProfileWriter` stores it in `user_profiles`). This predates and is outside the Think-through migration.
- `EnrichmentEngine.enrich(rawText)` and `GapDetectionEngine.analyze(text)` receive raw text directly from perception (the "sensory-input edge"), bypassing the bus. This is a documented, transient-only exception; do not extend it and never put that text on an event.

Further context: `docs/README.md`, `docs/adrs/`, `docs/audits/`, `docs/archive/implementation-overviews/` (per-milestone design notes).
