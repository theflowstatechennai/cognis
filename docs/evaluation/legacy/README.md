# Legacy ghost-text export (2026-10-16)

One-off, descriptive, **not comparable to Think-through** (different surface, denominator and signals; see `../think-through-evaluation-plan.md` §1). Taken from the maintainer's own install before P1 removed the in-page overlay and its measurement code.

## What it shows

- 17 `ghosttext.*` events in total: 4 generated, 4 displayed, 4 dismissed, 5 measurement records. The numbers do not match (generated = displayed = dismissed = 4, measurement = 5), so the capture was incomplete or partly replayed. They are reported as recorded.
- All events fall in **one session on one day** (about 2 minutes), and all in **one gap type** (`intentionality`).
- **No suggestion was accepted.** All four dismissals were `caret_moved` (2) or `continued_typing` (2). Measurement confidence was `unknown` (3) or `low` (2).
- `adaptation_preferences` is empty: the M10 persisted-evidence store holds no records.

## What it does not show

It is not evidence about acceptance rates, quality, the M8 suppression rule, or whether ghost text helped. The sample is a single short session, probably the developer's own testing. The M11/M12 data was never large enough to support the analyses those milestones planned, so there is **no usable legacy baseline**. Think-through's baseline is its within-user control condition.
