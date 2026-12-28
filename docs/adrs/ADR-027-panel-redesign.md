# ADR-027: Panel redesign, and showing only what is true of the user

- **Status:** 🟢 ACTIVE
- **Date:** 2026-12-28
- **Subsystem:** Surface B, Background, Content script, Enrichment
- **Replaces:** ADR-022 decision 2 (keep `MotorProgressChart`). ADR-022's removal of the Automaticity line and card still stands.

## Context
The old panel mixed real data with placeholders. Its progress curves were computed from how good the *AI's* answers looked and were drawn as if they were the user's own brain regions improving. Its brain maps were grids of rectangles. The mock page played scripted scenarios, so it could drift from the extension.

## Decision
1. **The panel is rebuilt with three views and settings:** Now, Think, Record. Every element shows real data or is absent.
2. **`MotorProgressChart`, the progress query and the response scores in the panel are removed.** Progress is the user's own record: which gaps came up, and which they thought through.
3. **Estimates say so.** The typing-pace state is labelled an estimate. The region figure is labelled as expected for the kind of task, the same for everyone. Answer checks are labelled as based on wording only.
4. **Enrichment states only what is known** (task, the user's own answers, gaps seen this session). The draft layer text is gone. It stays opt-in (ADR-026).
5. **An action that cannot be used is not shown.** "Add to my prompt" appears only when its provider gate is open.
6. **One implementation, two hosts.** `BackgroundServices` and `ContentRuntime` hold all work that does not need Chrome. The extension and the web preview (`npm run web`) both start them. This replaces the mock runtime.
7. **One session per page.** The page follows a session named in the panel. A session untouched for three hours ends at its last activity.
8. **The user can export or erase everything** from settings.

## Consequences
- Typeface (Instrument Serif, OFL) and images are bundled. The panel makes no network requests.
- The panel no longer shows how good an answer is, only what to check in it.
- The web preview's chat is a stand-in with pre-written replies. It proves the panel and engines, not that ChatGPT's or Claude's page still matches our selectors. `docs/beta-release-gate.md` is still required.
