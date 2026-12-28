# Beta 1 release gate: manual Chromium run

Automated checks (`npx tsc --noEmit`, `npm test`, `npm run selftest`) pass against the mock DOMs. The **manual Chromium run below is still pending**, and Beta 1 should not be tagged until it passes. ChatGPT was verified live during milestones M1–M6, but the code has changed since. Claude has only jsdom mock coverage, and Gemini is out of scope (ADR-020).

**Scope:** ChatGPT (`chatgpt.com`) and Claude (`claude.ai`). Surface A (pause detection at 1200 ms, ghost text, 5-layer enrichment) and Surface B (side panel). Gemini, Perplexity, live Arc hardware, and the Automaticity line/card (ADR-022) are excluded.

## Steps
1. **Build.** `npm run build` completes with 0 errors and writes `dist/`.
2. **Install.** In `chrome://extensions/`, enable Developer mode, click **Load unpacked**, and select `dist/`. The "Cognis" icon appears in the toolbar.
3. **Onboarding.** Clicking the icon opens the side panel on the onboarding flow. Submit it, then confirm in DevTools (Application → IndexedDB → `cognis_v1` → `user_profiles`) that an identity profile is stored. The onboarding fields are still placeholders (`answer1/2/3`).
4. **ChatGPT.** On `chatgpt.com`, type a multi-sentence prompt and pause for more than 1.2 s.
   - A low-opacity ghost-text stem appears inline.
   - Typing on or pressing Space dismisses it without deleting user text.
   - Press Enter. With prompt enrichment off (the default), the message sends normally and contains only what you typed.
   - Turn on **Prompt enrichment** in the panel's settings menu and send again, without reloading. The sent prompt carries the 5-layer prefix. Also check what the visible thread shows (see open item below).
   - While a reply is streaming, type and press Enter. The site behaves as it does without Cognis, and your text is not changed.
   - While the response streams, open the side panel. The `ResponseMetricsHUD` should show live structure, reasoning and completeness scores.
5. **Claude.** On `claude.ai`, repeat the pause test in the ProseMirror editor. Check caret and ghost-text alignment, and that submitting causes no DOM corruption.
6. **Persistence.** Close the side panel, reload the tab, and reopen the panel. Session metrics and history hydrate from IndexedDB.

## Checklist (status as of 2026-10-16)
| Item | Status |
|---|---|
| tsc strict, `npm test`, 42/42 selftests | passing |
| ADR-019 mapper drops raw text | passing (unit level) |
| Manifest permissions: `sidePanel`, `storage`, `tabs`, `scripting`, `alarms`; no `host_permissions` | recorded; `tabs`/`scripting` are broader than needed |
| Real Chromium manual run (steps 1–6) | **pending** |
| Beta release approval | blocked on the manual run |

## Known gaps to watch during the run
- After updating from an older build, check `cognis_v1` is at version 6 and no `prompt.typed` event has a `currentTextHash` (ADR-026).
- Retention is blocked (`summarizeBeforeDeletion()` returns false), so no events are ever pruned. Do not report 90-day pruning as working.
- Open item: the enriched prompt may remain visible in the input box and thread. Brief and ADR-017 promise the user keeps seeing their original prompt.

## Think-through additions (ADR-025): manual matrix

Required in addition to steps 1–6. Run on both ChatGPT and Claude. Status: **not yet run** (the automated checks passed on 2026-10-16; no browser was driven).

1. **Suggestion path.** Open the side panel, start a session, type a vague multi-sentence prompt, pause for more than 1.2 s. A card appears on the **Think** tab with a question. The page itself shows no overlay or ghost text.
2. **Panel closed.** Close the panel, repeat step 1. The toolbar badge shows a count and nothing else (no sound, no pop-up). Opening the panel clears the badge and shows the pending cards.
3. **Answer flow.** Type an answer, press **Done**, then **Copy**, and paste it somewhere to confirm. Closing and reopening the panel drops the answer text.
4. **Evaluation.** Join the study, start several sessions, and confirm the assignment alternates in blocks of two. Hide or show questions and confirm the override is recorded without changing the assignment. In an `off` session, no cards appear.
5. **Persistence and bridging.** In DevTools (background worker), confirm the `thinkthrough.*` events are in the `events` store and that no stored event contains your answer. Reload the tab and confirm the panel rehydrates pending questions.
6. **Privacy.** With DevTools open on the page, the panel and the service worker, submit a prompt after answering a card. The console must not show the prompt or the answer anywhere.
7. **Insertion (only while testing a gate).** With a gate temporarily set to true in a local build: composer empty, with text, multi-line, caret mid-text, undo (`Ctrl+Z` reverts it), nothing submits, and the preview text matches the inserted text exactly. A gate may be committed as true only with a recorded result and the terms review in its `evidence` field.
8. **Regression.** Ghost text must no longer appear; enrichment on submit, response scoring and the other tabs must behave as before.
