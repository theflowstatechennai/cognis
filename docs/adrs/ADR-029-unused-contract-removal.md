# ADR-029: Removal of unused contracts and projections

- **Status:** 🟢 ACTIVE
- **Date:** 2026-12-28
- **Subsystem:** Core, Storage, Background

## Context
Several parts were connected but had no reader or no input, so they cost work and hid what the product does.

## Decision
Removed:
1. **`enrichment.leverageGap`** and its question file. Event names are immutable (Constitution §5) so that stored history stays readable. This event was never stored, never bridged and never consumed, so no history mentions it.
2. **`QUERY_ADAPTATION_STATE`**, `AdaptationQueryHandler` and `AdaptationPreferenceRepository`. Nothing called them. The empty `adaptation_preferences` store stays until a migration has another reason to run.
3. **The automaticity and identity projections.** The first never received an event; the second copied insights that nothing read.
4. **The `scripting` permission,** which no code used.
5. **The `AIPlatformAdapter` interface file.** No class implemented it. The abstraction Constitution §6 requires is `PlatformAdapter` (`src/platforms/interfaces/PlatformAdapter.ts`), which all three site adapters implement. The Constitution's text still uses the old name; the law itself is unchanged.

Kept on purpose:
- `ghosttext.*` and `adaptation.*` contracts (stored history), and the hardware, `automaticity.*` and state contracts that Constitution §9 reserves for Arc.
- `foldedSessions` and the longitudinal gap states in `user_profiles`. Nothing reads them yet, but they are the only long-term evidence of a user changing.
- The mock harness, labelled datasets and the Gemini adapter (ADR-020).

## Consequences
- The registry has 41 events.
- `tsc` now fails on unused locals and imports.
