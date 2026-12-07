# ADR-025: Think-through: move gap suggestions from the in-page overlay to the side panel

- **Status:** 🟢 ACTIVE (approved 2026-10-16; P0 documents reviewed, P1 authorised with the conditions in §8).
- **Date:** 2026-10
- **Supersedes (when accepted):** the in-page ghost-text delivery model and the adaptation/measurement decisions listed in §4. Companion documents: `../proposals/constitution-v1.2-amendment-draft.md`, `../proposals/think-through-p0-findings.md`, `../evaluation/think-through-evaluation-plan.md`.

## 1. Context

Cognis currently surfaces gap-targeted sentence stems as a ghost-text overlay drawn over ChatGPT's or Claude's composer. That has three structural problems:

1. It is an invisible layer modifying another product's interface. It depends on provider DOM, caret geometry and `execCommand` across three adapters.
2. The adaptation loop (M8–M11) learns from signals that exist only because the suggestion sits over the input box: `continued_typing`, `caret_moved`, `lost_focus`, `node_removed`, continuation latency, lexical overlap and edit distance against the typed text. They measure typing behaviour around an overlay, not whether the user thought more.
3. The M12 block (ADR-024) exists because those signals confound aversion with stem quality. The study they were meant to feed has not produced a usable result.

Direction A (approved) moves the suggestion experience into Cognis's own side panel. The panel shows what is missing from the user's thinking and lets the user work through it there.

## 2. Decision

1. **Name.** The user-facing feature is **Think-through**. Its event family is `thinkthrough.*`. "Ghost text" is retired from user-facing and new code.
2. **Text source (V1).** Keep the existing `TypingObserver`, `GapDetectionEngine` and the manually selected task from the 47-profile TaskPicker. Only the suggestion experience moves to the panel.
   - Out of scope: automatic browsing-based task detection and a separate in-panel draft box. They are not introduced in this phase.
3. **Experience.** For the current task, Think-through shows up to N missing dimensions (the existing 8 gap types) as questions. The user can answer, skip, or mark one not relevant, and may add an answer to their prompt (see 5).
4. **Adaptation loop removed from V1.** The in-page suppression, probing and M11 measurement machinery are retired from the active implementation. Their signals are not ported.
5. **Copy and "Add to my prompt".** **Copy** works independently of any provider DOM and is always available. **"Add to my prompt"** inserts the user's answer into the chat composer only on a deliberate click. It shows exactly what text will be inserted and into which provider's composer, appends and never replaces, and never submits.
   - Direct insertion is enabled **per provider** only when **both** (a) a live-browser test shows it works reliably on that provider **and** (b) a policy and terms-of-use review supports the implementation. If either is unresolved, direct insertion is disabled for that provider and Copy remains. Technical feasibility and existing permissions are not evidence of policy compliance.
   - Both gates default to *closed* in the shipped configuration.
6. **Deterministic and local.** No LLM, no network, no automatic submission. Questions come from a versioned JSON bank selected by gap type.
   - **Scope boundary:** model-backed reasoning and user-selectable inference providers are a *separate architectural decision* with its own ADR. They are not part of this migration, and V1 code must not introduce provider abstractions, API keys, network calls or model hooks in anticipation of them.
7. **Privacy.** Answers are transient UI state. They never appear in events, persistent storage, read models, or logs (ADR-019 extended; see §6).
8. **Compatibility.** Historical `ghosttext.*` event contracts and stored events remain readable and replayable. Nothing new produces them.

## 3. What changes and what does not

| Area | Disposition |
|---|---|
| `TypingObserver`, `GapDetectionEngine`, `StateEngine`, enrichment (`SubmitInterceptor`, `EnrichmentEngine`) | Unchanged in function. |
| `GhostTextObserver`, `GhostTextMeasurementObserver`, `caret-utils`, `GhostTextEngine`, `SurfaceAPipeline`, `GhostTextAdaptor`, `ghosttext_stems.*`, `ghosttext-stems-loader`, and their selftests | Retired (P1), after the dependency audit in the findings doc. |
| `ghosttext.*` payload types, registry entries, historical rows | Kept as legacy, read-only (`@deprecated`). |
| `adaptation_preferences` store (v4), `AdaptationPreferenceRepository`, `adaptation.*` events | Store kept (migrations are forward-only); unused by V1. Events kept as legacy. |
| `GapProfileProjectionBuilder`, `GlobalAnalyticalProfileProjectionBuilder`, `V1GapResolutionEvaluator` | Rewired to `thinkthrough.*` (P4), still reading legacy events so history is not lost. |
| Side panel | New Think-through section (P3); the direct-IndexedDB "Export Telemetry" button is removed. |

## 4. Decisions and assumptions this retires

| Item | Source | Status after acceptance |
|---|---|---|
| In-page overlay as the delivery surface for gap suggestions | Constitution §1 (Surface A "Generate Ghost Text"), §2 latency table | Replaced by Think-through (amendment A1, A2). |
| M8 suppression rule (≥4 exposures and ≥75% explicit rejection) | M8 plan/overview | Retired from active use. |
| M9 reversible ACTIVE / SUPPRESSED / PROBING state machine | M9 plan/overview | Retired from active use. |
| M10 persisted adaptation evidence, key `profileId::gapType` | M10; `adaptation_preferences` | Store retained, unused. |
| M11 measurement features: continuationLatencyMs, lexicalOverlap, editDistance, dismissal reasons | `docs/audits/m11-*`, `ghosttext.measurement.computed` | Retired. **Existing M11 results are not comparable to Think-through.** |
| ADR-024 / M12: block on context-partitioned ghost-text keys; the GLMM gate | ADR-024, `m12-*` audits | Moot for V1: there is no ghost-text adaptation key to partition. The reasoning is preserved as history. Any future adaptation for Think-through needs its own ADR and the evaluation plan's evidence. |
| Roadmap M13 (closed-loop outcome optimisation) and M14 (global intervention tolerance) | `post-m10-roadmap-audit.md` | Built on M11/M12. Deferred, to be re-planned from the Think-through evaluation. |
| "Accepted" as the resolution signal for `V1GapResolutionEvaluator` | `gapEventMarkers.ts` (`ghosttext.accepted:<gap>`) | Redefined: "answered" (and optionally "added to prompt"). Answered ≠ resolved, so the insight copy must say so. |
| `ghostTextCompletions` as an enrichment input | `EnrichmentEngineContract` | Always `[]` today. Left in place and unused; do not route answers into it (raw-text path). |

**Not retired:** ADR-019 (strengthened), ADR-020 (Gemini out of manifest), ADR-021 (0.60 < 0.75), ADR-022 (no Automaticity UI). ADR-001 and 002 are unchanged.

## 5. Consequences

- **Positive:** removes provider-DOM coupling for suggestions; gives the feature a coherent, measurable interaction (suggested → viewed → answered / skipped / dismissed → added to prompt); the measurement signals become meaningful.
- **Negative:**
  - The user must have the panel open. Chrome allows `sidePanel.open()` only from a user gesture, so a closed panel means no nudges. Mitigation: a quiet toolbar badge (findings F5).
  - Loses the zero-friction in-flow nudge.
  - The M12 pilot data does not carry over, so the study restarts.
  - Insertion into provider composers depends on `execCommand` (deprecated but working) and live verification. Provider terms are not unambiguously permissive (F4), so the clipboard fallback is first-class.
- **Protected areas touched:** `core/` (registry, contracts, bridge lists), `platforms/` (adapter cleanup, a composer-writer helper, the `SubmitInterceptor.ts:136` raw-prompt log), `storage/` (namespace registration, mapper allowlist, projections). Approved on 2026-10-16, limited to the documented scope (§8).

## 6. Privacy invariants (testable)

1. No `thinkthrough.*` payload has a free-text field. Allowed fields: ids, `gapType`, `questionId`, enums, numeric length bucket, timestamps.
2. Each `thinkthrough.*` type is on the `DefaultPersistenceMapper` allowlist, so unknown fields are dropped.
3. Answers live only in the panel's in-memory React state, cleared on resolve, on session end, and on panel unload. Never in `localStorage`, `sessionStorage`, `chrome.storage` or IndexedDB.
4. The insert message (`panel → content script`, `chrome.tabs.sendMessage`) is a transient command, not a domain event. Neither side logs its body.
5. The raw-prompt `console.log` at `SubmitInterceptor.ts:136` is removed in V1, because inserted answers become composer text and would otherwise be logged on submit.
6. Selftests assert 1–5 with a sentinel string over a real `EventBus` + `EventStoreSubscriber` + mapper and a captured console (design in the findings doc, F6).

## 7. Evaluation boundary

The evaluation plan (`../evaluation/think-through-evaluation-plan.md` §4) separates the *assigned* condition, the user's *override* and *actual exposure*. Participation in randomisation is opt-in and explicit. Users always keep control. The primary analysis is intention-to-treat on the assignment. Sessions the user switches on are never pooled with randomly assigned `on` sessions. Engagement rates use *viewed* as the denominator, and answer, skip and not-relevant rates are always reported together. No engagement metric alone establishes success. This adds `withheld`, `condition_assigned` and `condition_overridden` (plus the optional `rated`) to the event family in the findings doc.

## 8. Approval record and conditions on P1

Approved 2026-10-16 with: protected-area changes limited to the documented scope (`core/`, `platforms/`, `storage/`), preserving unrelated functionality, historical replay and forward-only migrations; direct tests for `GapProfileProjectionBuilder` and `GlobalAnalyticalProfileProjectionBuilder` **before** they are rewired; bridge and persistence tests for the new events; a one-off descriptive export of legacy `ghosttext.*` data **before** any P1 deletion (labelled not comparable); mandatory removal of the raw-prompt log; all six privacy invariants implemented and sentinel-tested; the insertion command transient and unlogged on both sides; and no claim of completion until TypeScript, the full test suite, selftests and a manual Chromium run on ChatGPT and Claude (panel open and closed, bridging, persistence, privacy, insertion fallbacks) have passed and are documented. A new blocker that requires changing this architecture stops the work and is reported first.

## 9. Implementation status (2026-10-16)

P1–P4 implemented and covered by automated checks; see the implementation record in `../proposals/think-through-p0-findings.md`. **Not complete:** the manual Chromium validation, direct insertion for any provider (both gates closed), and the cross-session evaluation report.

## 10. Open items

Open items before acceptance (closed by the approval above, except as noted):

- Live-browser verification of composer insertion on ChatGPT and Claude (cannot be done by unit tests; jsdom has no `execCommand`). **Still open; gates direct insertion per provider.**
- Legal/ToS read of the insertion feature. **Still open; gates direct insertion per provider.**

- Panel-visibility instrumentation (`thinkthrough.viewed`) so answer rates have a valid denominator.

## References

`docs/proposals/think-through-p0-findings.md`, `docs/evaluation/think-through-evaluation-plan.md`, ADR-019, ADR-024, `docs/COGNIS_ENGINEERING_CONSTITUTION.md`.
