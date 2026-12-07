# Constitution v1.2 amendment (APPLIED: change record)

**Status:** APPLIED 2026-10-16 to `docs/COGNIS_ENGINEERING_CONSTITUTION.md` (v1.2). This file is kept as the change record. Applied changes are marked `[v1.2]` in the Constitution. ADR-025 is ACTIVE.
**Owner:** Architecture Lead.

Line references are to Constitution v1.1.

| # | Where (v1.1) | Current text | Proposed text | Why |
|---|---|---|---|---|
| A1 | §1 Surface A, l. 55 | "Generate Ghost Text" | "Detect cognitive gaps and publish Think-through questions" | Suggestions are no longer drawn in the host page. |
| A2 | §1 Surface A, intro | Surface A is the "AI Co-Pilot" | Add: "Surface A never renders UI over a third-party product. Its output is events. Think-through questions are presented in Cognis's own side panel (Surface B)." | Codifies the Direction A boundary. |
| A3 | §1 Surface B, responsibilities | Task tracking, cognitive mapping, automaticity modelling, progress | Add "Think-through: presenting and recording the user's work on missing task dimensions" | The panel gains an interactive feature, not only visualisation. |
| A4 | §2 Deterministic Runtime, l. 174 | "Ghost Text: < 200 ms" | "Think-through question selection (gap/pause event to `thinkthrough.suggested` published): < 200 ms. Panel render: next frame after event delivery." | The budget is retargeted to the engine. The overlay is gone. |
| A5 | §3 layer list, l. 252 | "Ghost Text Engine" | "Think-through Engine" | Rename. |
| A6 | §3 Presentation | Presentation reads projections via query handlers and never talks to engines | Add: "Presentation MAY publish user-intent facts (for example `thinkthrough.answered`) on its local bus for bridging to the background. Such events carry no user-authored text. Presentation MUST NOT open IndexedDB." | Matches the existing precedent (`identity.onboarding.completed`) and prohibits the direct IndexedDB read in `SurfaceB.tsx` ("Export Telemetry"). |
| A7 | §4 Current Event Count, l. 308-316 | "Canonical Event Count: 25" | "The canonical count is whatever `registry.ts` defines. Documentation must not hard-code it." | v1.1 says 25; the code has 32, and the amendment adds more. |
| A8 | §4 Supported Domains, l. 350 | "Ghost Text" | Replace with "Think-through". Add: "The `ghosttext.*` domain is frozen as LEGACY. Contracts remain for replay. No new producers." | Immutable event names; history stays valid. |
| A9 | §7 Enrichment inputs, l. 506 | "GhostTextCompletions" | "Reserved. Unused in v1.2. Do not populate with Think-through answers." | Prevents a raw-text path into enrichment. |
| A10 | New, §8 Storage / Local First | (absent) | "Transient user-authored text (prompts, Think-through answers) is held in memory only. It is never placed on an event, persisted, projected, logged or exported. Persistence mappers use allowlists for every event type that could be adjacent to user text." | ADR-019 generalised beyond response chunks. |
| A11 | §10 Ownership, l. 636-644 | "Yogesh: gap engine, ghost text" | "Gap engine, Think-through engine: owner to be assigned" | The ghost-text work is retired, so this is for you to assign. |

## Not amended

Event immutability and append-only law, single-writer projections, layering direction, deterministic runtime and no-LLM stance, Arc readiness (§9), type-safety law.
