# Beta 1 release gate: manual Chromium run

Automated checks (`npx tsc --noEmit`, `npm test`, `npm run selftest`) pass against the mock DOMs. The **manual Chromium run below is still pending**, and Beta 1 should not be tagged until it passes. ChatGPT was verified live during milestones M1–M6, but the code has changed since. Claude has only jsdom mock coverage, and Gemini is out of scope (ADR-020).

**Scope:** ChatGPT (`chatgpt.com`) and Claude (`claude.ai`). Surface A (pause detection at 1200 ms, optional enrichment) and Surface B (side panel). Gemini, Perplexity, live Arc hardware, and the Automaticity line/card (ADR-022) are excluded. The web preview (`npm run web`) does not count towards this gate: its chat page is a stand-in.

## Steps
1. **Build.** `npm run build` completes with 0 errors and writes `dist/`.
2. **Install.** In `chrome://extensions/`, enable Developer mode, click **Load unpacked**, and select `dist/`. The "Cognis" icon appears in the toolbar.
3. **First run.** Clicking the icon opens the introduction. Answer one question and skip the rest. The answer appears in Settings → About you.
4. **ChatGPT.** With a `chatgpt.com` tab that was open *before* installing, the panel asks to reload the page. After reloading, the header says "With ChatGPT". Type a vague multi-sentence prompt and pause for more than 1.2 s.
   - A question appears in the panel. The page itself shows nothing.
   - Press Enter. With "Add context to my prompts" off (the default), the message contains only what you typed.
   - Turn it on in Settings and send again, without reloading. The sent prompt starts with the added context, then "### My request" and your text. Check the blank lines look right, and what the visible thread shows (see open item below).
   - While a reply is streaming, type and press Enter. The site behaves as it does without Cognis.
   - Now shows "Being written…" during the reply, then what to check in it.
   - Write for about a minute. Your pace moves on from "Settling in".
5. **Sessions.** Choose a task: the clock restarts and the page follows it. Pause: writing in the chat asks nothing. End: the review shows, and the session is in Record.
6. **Claude.** Repeat step 4 on `claude.ai`.
7. **Persistence.** Close the panel, reload the tab, reopen the panel. The session continues. Leave Chrome idle for five minutes, then type again: the panel still follows.
8. **Your data.** Save a copy and search it for words from your prompts: none. Delete everything: the introduction returns.

## Checklist (status as of 2026-12-28)
| Item | Status |
|---|---|
| tsc strict, `npm test`, all selftests | passing |
| ADR-019 mapper drops raw text | passing (unit level) |
| Manifest permissions: `sidePanel`, `storage`, `tabs`, `scripting`, `alarms`; no `host_permissions` | recorded; `tabs`/`scripting` are broader than needed |
| Built extension in Chromium with stand-in chat pages (first run, question, naming, reopening, ending, switching sites) | passing |
| Real Chromium manual run on the live sites (steps 1–8) | **pending** |
| Beta release approval | blocked on the manual run |

## Known gaps to watch during the run
- After updating from an older build, check `cognis_v1` is at version 6 and no `prompt.typed` event has a `currentTextHash` (ADR-026).
- Retention is blocked (`summarizeBeforeDeletion()` returns false), so no events are ever pruned. Do not report 90-day pruning as working.
- Open item: the enriched prompt may remain visible in the input box and thread. Brief and ADR-017 promise the user keeps seeing their original prompt.

## Think-through additions (ADR-025): manual matrix

Required in addition to steps 1–8. Run on both ChatGPT and Claude. Status: **not yet run** (the automated checks passed on 2026-10-16; no browser was driven).

1. **Suggestion path.** Open the side panel, start a session, type a vague multi-sentence prompt, pause for more than 1.2 s. A card appears on the **Think** tab with a question. The page itself shows no overlay or ghost text.
2. **Panel closed.** Close the panel, repeat step 1. The toolbar badge shows a count and nothing else (no sound, no pop-up). Opening the panel clears the badge and shows the pending cards.
3. **Answer flow.** Type an answer, press **Done**, then **Copy**, and paste it somewhere to confirm. Closing and reopening the panel drops the answer text.
4. **Evaluation.** Join the study, start several sessions, and confirm the assignment alternates in blocks of two. Hide or show questions and confirm the override is recorded without changing the assignment. In an `off` session, no cards appear.
5. **Persistence and bridging.** In DevTools (background worker), confirm the `thinkthrough.*` events are in the `events` store and that no stored event contains your answer. Reload the tab and confirm the panel rehydrates pending questions.
6. **Privacy.** With DevTools open on the page, the panel and the service worker, submit a prompt after answering a card. The console must not show the prompt or the answer anywhere.
7. **Insertion (only while testing a gate).** With a gate temporarily set to true in a local build: composer empty, with text, multi-line, caret mid-text, undo (`Ctrl+Z` reverts it), nothing submits, and the preview text matches the inserted text exactly. A gate may be committed as true only with a recorded result and the terms review in its `evidence` field.
8. **Regression.** Ghost text must no longer appear; enrichment on submit, answer checks and the other views must behave as before.
