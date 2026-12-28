# ADR-028: Event history is bounded, and read models are its summary

- **Status:** 🟢 ACTIVE
- **Date:** 2026-12-28
- **Subsystem:** Storage
- **Amends:** ADR-005 ("never deleted"), for raw events older than 90 days only.

## Context
Nothing was ever deleted. The daily retention job always refused, because the weekly and monthly summaries it waited for were never defined. Meanwhile `prompt.typed` was stored up to ten times a second and `response.chunk` once per frame, though no code read either back.

The job could also miss its alarm: the listener was added only after the database had opened, and Chrome drops an alarm that finds no listener when it wakes the worker.

## Decision
1. **The per-session read models are the summary.** Everything the panel, the insights and the badge show comes from them. They are finer than a weekly summary, a few kilobytes per session, and are kept.
2. **Raw events older than 90 days are deleted once a day,** in batches of 500, and only for sessions that have ended and have a read model. Events of any other session stay.
3. **`response.chunk` is not stored, and `prompt.typed` is stored at most once per ten seconds per session.** Every live subscriber still receives all of them.
4. The alarm listener is registered in the worker's first turn.

## Consequences
- A session older than 90 days can no longer be rebuilt from its events. `ProjectionManager.rebuildForSession` already refuses that and keeps the existing read model.
- An analysis that needs raw events must run within 90 days, or export first (Settings → Save a copy). This includes the Think-through evaluation.
- Weekly or monthly roll-ups of the read models can still be added later. Nothing they would need is lost.
