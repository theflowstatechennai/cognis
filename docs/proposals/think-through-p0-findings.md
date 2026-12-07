# Think-through: P0 findings (feasibility, dependencies, risks)

**Date:** 2026-10-16. **Phase:** P0 (read-only). No source files were changed.
**Companion docs:** `docs/adrs/ADR-025-think-through-side-panel.md`, `docs/proposals/constitution-v1.2-amendment-draft.md`, `docs/evaluation/think-through-evaluation-plan.md`.

Evidence labels: **VERIFIED-CODE** (read in this repo), **VERIFIED-DOC** (read in vendor docs), **UNVERIFIED** (needs a live browser or a legal read), **GAP** (a problem found).

## 0. Verdict

| Question | Verdict |
|---|---|
| Can a panel-originated interaction flow through the existing event system into projections? | **Yes, with 4 registration changes** (F1). There is a working precedent, but no bridge test exists. |
| Can the ghost-text modules be deleted safely? | **Yes, after rewiring 3 consumers and handling 2 stray dependencies** (F2). History stays replayable if the legacy contracts are kept. |
| Can the panel insert text into ChatGPT/Claude composers? | **Mechanism exists and needs no new permissions, but it is UNVERIFIED in a live browser, and provider terms are not unambiguously permissive** (F4). Revised design: copy-to-clipboard is always available, and "Add to my prompt" is gated per provider on a live check. |
| Can the user be told about pending questions without a notification? | **Yes: a toolbar badge, with no new permission** (F5). The panel still cannot be opened automatically. |
| Is the answers-never-leave-memory rule enforceable? | **Yes, but it needs 2 mapper/logging changes and a sentinel test**. One existing log would otherwise leak inserted answers (F6). |

Nothing found requires abandoning Direction A. Three design changes are proposed: (1) the clipboard tier (F4); (2) a `thinkthrough.viewed` event for a valid denominator (F5, eval plan); (3) removing the raw-prompt log (F6).

## F1. Event architecture

**How a panel event travels (VERIFIED-CODE, `ExtensionEventBridge.ts`, `sidepanel/runtime/bootstrap.ts`, `background/index.ts`):**

1. The panel publishes on its own `EventBus`. For every type in the panel's `BRIDGED_EVENTS` list, the bridge posts an envelope over the persistent port `cognis-event-bridge`.
2. The background receives it in `handleIncomingMessage`, stamps it `origin: 'remote'`, and publishes it on the background bus.
3. On that bus, `EventStoreSubscriber` persists it, and `ProjectionManager` routes it to builders by `consumedEvents`.
4. The background then rebroadcasts to all ports and to every tab except the originating one.

**Precedent:** `identity.onboarding.completed` is panel-originated and bridged the same way. **Caveat found during P1 prep:** its payload (`OnboardingCompletedPayload`: `answer1..3`) carries user-authored free text over the bridge to the background. It is a precedent for the route, not for privacy, and it is outside this migration's scope; it is recorded as a known issue.

**Findings:**

- **GAP-1: `EventStoreSubscriber.subscribeToAll()` does not cover every namespace.** Its list is Session, Prompt, Cognitive, GhostText, Response, Insight, Hardware. It omits **Identity and Adaptation**, so those events are not appended to the event store. A new `ThinkThroughEvents` namespace must be added there, or `thinkthrough.*` would be projected live but never stored, and could not be replayed. (This corrects my earlier note that the store subscribes to every namespace.)
- **GAP-2: four bridge/registration points must change** (all in protected `core/`, `storage/`): `registry.ts` (namespace and `EventType` union), `contracts.ts` (payloads and `CognisEventMap`), the three `eventsToBridge`/`BRIDGED_EVENTS` lists (content script, background, panel), and `DefaultPersistenceMapper.allowedFields` (allowlist for each new type).
- **GAP-3: there is no bridge test.** No selftest exercises `ExtensionEventBridge`. P4 must add a round-trip test with a stubbed `chrome.runtime` (panel → background → projection) before any projection depends on it.
- **Multi-tab behaviour (VERIFIED-CODE):** the session is global, not tab-bound, and the background broadcasts every event to all tabs. A content script on any ChatGPT/Claude tab can therefore feed the single panel. The panel must show which tab a question came from, and insertion must target the active tab only (F4).
- **Where state lives:** the question engine runs in the content script (like `GhostTextEngine`). It publishes `thinkthrough.suggested` with ids only. The panel resolves question text from the bundled bank using `questionId`. A new `thinkthrough-session-v1` projection plus a `QUERY_THINKTHROUGH` handler lets a panel opened later hydrate pending items. Question text never needs to be persisted.
- **Replay (VERIFIED-CODE):** `rebuildForSession` only replays sessions whose history starts at `session.started`. Legacy `ghosttext.*` events keep feeding `GapProfileProjectionBuilder` on replay, so its legacy `case` branches must stay.

**Proposed event family (draft contracts, no free-text field in any):**

| Event | Producer | Key fields |
|---|---|---|
| `thinkthrough.suggested` | engine (content script) | `interventionId`, `gapType`, `questionId` |
| `thinkthrough.viewed` | panel | `interventionId` (card visible while the panel is visible ≥ a minimum dwell) |
| `thinkthrough.answered` | panel | `interventionId`, `gapType`, `answerLengthBucket` |
| `thinkthrough.skipped` | panel | `interventionId`, `gapType` |
| `thinkthrough.dismissed` | panel / engine | `interventionId`, `gapType`, `reason` ∈ not_relevant, expired, superseded, session_ended |
| `thinkthrough.added_to_prompt` | panel | `interventionId`, `gapType`, `method` ∈ insert, clipboard, `outcome` ∈ ok, failed |
| `thinkthrough.rated` (optional) | panel | `interventionId`, `helpful: boolean` |
| `thinkthrough.withheld` | engine | `gapType`, `questionId`, `reason` ∈ assigned_off, user_disabled (an eligible question not shown because the session is assigned `off`, or the user switched questions off) |
| `thinkthrough.condition_assigned` | background | `assigned` ∈ on, off, none; `mechanism` (e.g. block-v1); `stratum` (task category). See the evaluation plan §4. |
| `thinkthrough.condition_overridden` | panel | `to` ∈ enabled, disabled |

The registry would grow from 32 to 42 events. The legacy `ghosttext.*` and `adaptation.*` entries stay.

## F2. Deletion dependency audit

Method: `grep` for each symbol across `src/`, `scripts/`, `package.json`, `vite.config.ts` and the tsconfigs. Nothing was deleted.

| Module | Consumers found | Tests | Replay / history | Disposition |
|---|---|---|---|---|
| `GhostTextObserver` | ChatGPT, Claude and Gemini adapters only | none of its own | emits `ghosttext.displayed/accepted/dismissed` (legacy rows stay) | Delete. **First extract** its `execCommand('insertText')` insertion into a shared composer-writer (see F4). |
| `GhostTextMeasurementObserver` | the same three adapters; payload type in `contracts.ts` | `.selftest.ts` | emits `ghosttext.measurement.computed` (stored) | Delete code. Keep the payload type and registry entry (legacy). |
| `caret-utils.ts` | `GhostTextObserver` only | none | none | Delete. |
| `GhostTextEngine` | `content-script.ts`, `content/index.ts`, `SurfaceAPipeline`, 2 adaptor selftests; a comment in `TypingObserver` | `.selftest.ts` | emits `ghosttext.generated` (legacy) | Delete. |
| `SurfaceAPipeline` | its own selftest only | `.selftest.ts` | none | Delete. |
| `ghosttext_stems.json`, `.schema.json`, `ghosttext-stems-loader.ts` | `GhostTextEngine` (+ selftest), `core/config/index.ts` export, **`scripts/validate-schemas.mjs` pair** | via engine selftest | none | Delete, **and** remove the `validate-schemas.mjs` pair and the `config/index.ts` export. Replace with `think_through_questions.json` plus schema. |
| `GhostTextAdaptor` | `background/index.ts`, `runtime/mock/bootstrap.ts`; 2 selftests | 2 selftests | writes `adaptation_preferences`; publishes `adaptation.*` | Delete code. Keep store, `AdaptationPreferenceRepository`, `adaptation.types`, and registry entries as dormant. |
| `AdaptationPreferenceRepository` | adaptor + its persistent selftest only | none of its own | reads/writes v4 store | **Keep** dormant (`@deprecated`), so stored evidence stays reachable. Needs its own small selftest, or a decision to delete it later. |
| `AdaptationQueryHandler` / `QueryAdaptationState` | `background/index.ts`, **`src/content/index.ts`** | `AdaptationQueryHandler.selftest.ts` | reads `UserProfileRecord` | **Not part of the ghost loop.** Keep. |
| `SessionProfileUpdater` | `background/index.ts` | selftest | gap-profile updates | **Unrelated. Keep.** |
| `simulate_m12_pilot.ts` | nothing | none | imports the measurement payload type | Delete. |
| `SurfaceB.tsx` "Export Telemetry" | local | none | **opens `cognis_v1` directly from the panel and filters `ghosttext.measurement.computed`** | Remove (constitutional violation: Presentation must not open IndexedDB; amendment A6). |
| `GapProfileProjectionBuilder`, `GlobalAnalyticalProfileProjectionBuilder` | consume `ghosttext.displayed/accepted/dismissed` | **no direct builder selftest**; covered only indirectly by `GapProfileQueryHandler.selftest` and `InsightEngine.e2e.selftest` | read legacy events on replay | **Keep legacy `case`s. Add `thinkthrough.*` handling** (P4), with new direct builder selftests that also pin the legacy behaviour. |
| `V1GapResolutionEvaluator`, `gapEventMarkers.ts` | resolution marker string `ghosttext.accepted:<gap>`; evaluator reads `gaps[g].resolution` tracker | evaluator selftest, `insight-strategy-dataset.json` | n/a | Rename marker and redefine "resolution = answered", update the selftest and dataset. |
| `EnrichmentEngineContract.ghostTextCompletions` | `ContentScriptEnricher` (always `[]`), enrichment selftest | selftest | none | Leave in place, unused (amendment A9). |
| Copy / comments | `OnboardingFlow.tsx` ("ghost-text interventions"), `gap-rules-loader.ts`, `GapDetectionEngine.ts`, `GapHeuristics.ts`, `TypingObserver.ts` (idle threshold comment) | n/a | n/a | Text-only edits. Keep the 1250 ms idle threshold, which belongs to typing detection. |

**Findings from the audit:**

- **GAP-4: `src/content/index.ts` is a second content entry.** It wires `GhostTextEngine`, `AdaptationEvents` and `QueryAdaptationState`, but it is not in `manifest.json`, `vite.config.ts` or any import. Only `Hydration.selftest.ts` mirrors its logic in a comment. It looks dead. P1 should confirm that and delete it or edit it.
- **Selftest count:** deleting the five ghost-related selftests takes 42 → 37. P1–P4 add new ones, so CLAUDE.md's count must be updated at the end.
- **Replay safety:** nothing in P1 touches the `events` table, migrations, or `GhostTextEvents` in the registry and `EventStoreSubscriber`, so old sessions replay unchanged.
- **Gemini:** its adapter also constructs the observers. Edit it too, even though Gemini is out of the manifest (ADR-020).

## F3. What to extract before deleting

The only reusable piece in the overlay stack is the **composer-write technique** (focus → select → `document.execCommand('insertText', false, text)`), used by `GhostTextObserver.ts:369` (insert at caret) and `SubmitInterceptor.ts:83-100` (select-all and replace). P1 should move this into one `ComposerWriter` in `platforms/` before the observer is deleted, with an append-at-caret mode and a clipboard fallback. The `SubmitInterceptor` replace behaviour must not be reused for "Add to my prompt", since it would overwrite what the user already wrote.

## F4. Provider composer insertion

**Current state (VERIFIED-CODE):**

- Composer selectors: ChatGPT `#prompt-textarea`; Claude `[contenteditable="true"].ProseMirror`.
- Both write paths use `execCommand('insertText')`.
- The manifest already has `tabs` and `scripting`, so no new permission is needed for tab-targeted messaging.

**Proposed transport (design; UNVERIFIED end to end):** the panel reads the active tab with `chrome.tabs.query`, checks its URL against the supported hosts, and sends `chrome.tabs.sendMessage(tabId, { type: 'THINKTHROUGH_INSERT', requestId, text })`. The content script's existing `onMessage` listener (the bridge) ignores messages without `originContext`, so there is no collision. The insert message is a command, not a domain event, so it is never persisted. The panel is global, not tab-bound, so the button must name its target ("Add to ChatGPT prompt") and be disabled when the active tab is not a supported provider.

**What could not be verified here:**

- **UNVERIFIED (live):** that `insertText` appends correctly in both composers today. jsdom has no `document.execCommand` (checked), so unit tests can only stub it. Real behaviour needs a manual matrix: empty composer, existing text, multi-line text, caret mid-text, undo (`Ctrl+Z` should revert the insert), and that nothing submits. The code has changed since the M1–M6 live verification, and Claude has never been live-verified.
- **`execCommand` is deprecated** but still functional in Chromium. If it fails, `ComposerWriter` returns `failed` and the UI falls back to copy.

**Policy position (not legal advice):**

- **Chrome Web Store (VERIFIED-DOC):** a user-initiated edit inside the disclosed single purpose is not prohibited. Obligations are disclosure, no deceptive behaviour, and limited use of user data. The listing and privacy disclosure must describe this feature.
- **Anthropic Consumer Terms, effective Oct 8, 2025 (VERIFIED-DOC), §3:** prohibit accessing the Services "through automated or non-human means, whether through a bot, script, or otherwise" (except via an API key or explicit permission) and crawling or scraping. Extensions are not mentioned. A click-triggered insert is a human action, but this is not explicitly permitted either.
- **OpenAI Terms: UNVERIFIED.** The official page returned HTTP 403. A third-party tracker reports a prohibition on using automated or programmatic methods to extract data or output. That concerns extraction, which the existing response observers arguably touch.
- **Pre-existing, closer to the line:** `SubmitInterceptor` programmatically clicks Send after enrichment, and the response observers read assistant output. The new button adds little beyond that. A legal review (already required by the Build Brief §12 and not recorded) should cover all three.

**Revised design (proposed because the premise "supported mechanism" is not established):**

1. **Tier 1, always available: "Copy".** It puts the answer on the clipboard with a visible confirmation. No provider DOM is touched.
2. **Tier 2: "Add to my prompt".** It is built behind a per-provider flag that turns on only after the live matrix passes for that provider. It appends at the end of the composer (never replaces), shows a confirmation of what was inserted, never submits, and falls back to Tier 1 on any failure. It records `added_to_prompt` with `method` and `outcome`.

## F5. Panel visibility

**Constraint (VERIFIED-DOC):** `chrome.sidePanel.open()` "may only be called in response to a user action". The existing `openPanelOnActionClick: true` already opens the panel on a toolbar click. No gesture-free way to open it is documented, and I would not look for one.

**Badge (VERIFIED-DOC):** `manifest.action` already exists. `chrome.action.setBadgeText` and `setBadgeBackgroundColor` need no further permission, can be global or per-tab, and fit about 4 characters. Calling them from the service worker is implied by the docs' examples, but not stated.

**Proposed non-intrusive behaviour:**

- The badge shows only the **count of pending questions** (for example `2`) in a neutral colour. There is no sound, no `notifications` permission, no auto-open and no animation.
- It updates only when the count changes, and clears when the panel is open (the background already tracks connected panel ports, VERIFIED-CODE: `connectedPorts`), when the session ends, or when the questions are resolved.
- It is capped (for example `3+`) and can be switched off in settings (the `storage` permission exists).
- Whether even this distracts is an empirical question. The evaluation plan tracks badge-on versus badge-off and panel-open latency.

## F6. Protecting user input (design, with the tests that will prove it)

**Pre-existing leak that affects this feature (VERIFIED-CODE):** `SubmitInterceptor.ts:136` logs `rawText` on every send. If a user inserts an answer into the composer, the answer becomes composer text, and it would be logged to the page console on submit. **Removing that line is part of V1** (protected `platforms/` file; needs approval).

**Other sources checked:** `TypingObserver` logs lengths only. `ExtensionEventBridge` logs event type, id and session only. `GapDetectionEngine` logs gap types only.

**Controls:**

1. No free-text field on any `thinkthrough.*` payload, enforced by the type, an allowlist entry in `DefaultPersistenceMapper` for each type, and a contract test that fails if a string-typed non-enum field is added.
2. Answers live only in panel React state: no `localStorage`, `sessionStorage`, `chrome.storage` or IndexedDB. State is cleared on resolve, on session end, and on unload.
3. The insert message is a transient command and is not logged by either side.
4. The raw-prompt log is removed.

**Tests to write (they must exist and pass before P3 is accepted):**

- **Sentinel round trip.** Drive the whole lifecycle with the answer `SENTINEL-ANSWER-7f3a` through a real `EventBus`, a real `EventStoreSubscriber` and mapper, and the projection builders. Assert that the sentinel appears in no persisted DTO and no read-model JSON.
- **Console capture.** Spy on `console.log/info/debug/warn/error` for the same run and assert no sentinel.
- **Storage scan.** In the panel selftest, scan `localStorage`, `sessionStorage` and a fake `chrome.storage` for the sentinel after answering.
- **Contract test.** Assert every `thinkthrough.*` payload key is on the allowlist and none is free text.
- **Insert path.** Assert the `THINKTHROUGH_INSERT` handler never triggers submit and never logs `text`.

## F7. Build and release implications

- Protected areas to be touched (need your approval of ADR-025 itself): `core/` (registry, contracts, bridge lists), `platforms/` (adapter cleanup, `ComposerWriter`, the log removal), `storage/` (subscriber namespaces, mapper allowlist, projections).
- A new JSON bank and schema must be added to `scripts/validate-schemas.mjs`.
- CLAUDE.md, README, `docs/README.md` and the memory notes need updating at P5. A manual Chromium run is still required, and now also covers the F4 matrix.

## Proposed gate before P1

P1 (destructive) should start only after you have:

1. Accepted ADR-025 and the Constitution amendment (or sent corrections).
2. Approved the protected-area changes in F7.
3. Chosen between the two insertion tiers (F4: ship Tier 2 behind a live-verification flag, or Tier 1 only for V1). **Decision recorded:** Copy plus a provider-gated "Add to my prompt". Direct insertion is enabled per provider only when BOTH a live-browser matrix passes AND a policy/terms review supports it. If either is unresolved for a provider, insertion is disabled for it and Copy remains.
4. Said whether to take a local export of the existing `ghosttext.*` events first, using the current Export Telemetry button, which P1 removes, as a one-off descriptive reference (not a baseline for comparison).

## Resolution of the P1 gate (2026-10-16)

The user approved P1 with the decisions recorded in ADR-025 §8. The legacy export was taken and recorded in `docs/evaluation/legacy/` before any deletion. It holds 17 events from one short session and one gap type, with no accepted suggestion, so there is no usable legacy baseline.

## Implementation record (P1–P4, 2026-10-16)

**Removed (P1).** `GhostTextObserver`, `GhostTextMeasurementObserver`, `caret-utils`, `GhostTextEngine`, `SurfaceAPipeline`, `GhostTextAdaptor`, the `ghosttext_stems` config, schema and loader, `simulate_m12_pilot.ts`, the dead `src/content/index.ts`, the direct-IndexedDB "Export Telemetry" button in the panel, and five selftests. The raw-prompt `console.log` in `SubmitInterceptor` was removed. Kept: the `ghosttext.*` and `adaptation.*` registry entries and payload types (LEGACY), the event-store subscription to `GhostTextEvents`, the legacy `case` branches in both profile projections, `AdaptationPreferenceRepository` and the `adaptation_preferences` store (unused), `AdaptationQueryHandler` and `SessionProfileUpdater` (unrelated). No migration was added or changed.

**Added.**
- Events and storage: 10 `thinkthrough.*` events (registry 32 → 42), mapper allowlists, event-store namespace, three bridge lists, `ThinkThroughSessionProjectionBuilder`, `QUERY_THINKTHROUGH_SESSION`.
- Engine and content: question bank + schema + loader (`think_through_questions.*`), `ThinkThroughEngine`, `ComposerWriter`, `ComposerInsertHandler`.
- Background: `ConditionAssigner` (opt-in, permuted blocks of 2 per task category, persisted queue), `BadgeController`.
- Panel: the Think tab, `useThinkThrough`, `ViewDwellTracker`, composer / settings / query gateways, and the evaluation-study opt-in and badge settings.
- Gating: `composer_insertion_gates.json` (both gates false for ChatGPT and Claude).
- Rewired: `GapProfileProjectionBuilder` (separate `thinkThrough` counters), `GlobalAnalyticalProfileProjectionBuilder` (`thinkthrough.answered` feeds `resolution`), `V1GapResolutionEvaluator` marker and copy.

**Verified by automated checks** (all passing at the time of writing): `tsc --noEmit` clean; `npm test` (schemas incl. the two new configs; brain-map assets); `npm run selftest` 49/49; `npm run eval:analyzers` 15/15; `npm run build`. New tests: direct tests for both profile builders; a bridge round-trip with a fake IPC network (mutation-checked); engine, projection, condition assigner, badge controller, dwell tracker, composer writer, insert handler; a rendered-UI test of the panel; and the end-to-end privacy test with a sentinel string through the real engine, bridge, event store, projection, React hook and DOM (mutation-checked with a deliberate leak).

**NOT verified (open):**
1. **Manual Chromium run on ChatGPT and Claude.** No browser was driven. Panel open / closed behaviour, the badge in a real toolbar, real IPC across a service-worker suspension, `IntersectionObserver` for `viewed`, layout, and the existing M1–M6 flows after these changes are all unverified. Protocol: `docs/beta-release-gate.md`.
2. **Direct insertion.** Both gates are closed, so only Copy works. The live-browser matrix and the terms review that would open a gate have not been done. Nothing in jsdom proves `execCommand('insertText')` works in either composer.
3. **Evaluation reporting.** Per-session counters exist in the projection, but no cross-session evaluation report or query was built, and the minimum dwell (1000 ms) and the minimum sessions per user are provisional.
4. The clipboard path uses `navigator.clipboard` with a legacy fallback; neither was exercised in a real side panel.

**Known limitations.**
- Between `session.started` and `thinkthrough.condition_assigned` (milliseconds) the engine treats the session as `none` and could show a question in an `off` session. It would be recorded as `suggested` in an `off` session and is visible in the compliance report.
- A user override applies to the current session only. It is not persisted across sessions.
- Two chat tabs: a remote `suggested` suppresses a local duplicate (tested), but the panel is global and is not tab-bound.
- `withheld` opportunities are counted per gap type per cooldown window, which approximates but does not equal the number of `suggested` opportunities in `on` sessions.
- `OnboardingCompletedPayload` still carries free text (known issue, out of scope).
