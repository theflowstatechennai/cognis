# ADR-022: Automaticity UI Deferral

- **Status:** 🟢 ACTIVE, except decision 2, replaced by [ADR-027](ADR-027-panel-redesign.md)
- **Date:** 2026-10
- **Context:** Surface B previously rendered an "Automaticity" card and a dashed transition marker on `MotorProgressChart`. An audit revealed that the underlying automaticity transition threshold was research-grade and uncalibrated, risking presenting speculative conclusions to beta users.
- **Decision:**
  1. Audit all references to `motorProgress` across Surface B to ensure non-automaticity functionality is not damaged.
  2. Preserve `MotorProgressChart` and its multi-region activation data points (Prefrontal Cortex, Motor Cortex M1, Supplementary Motor Area SMA, Cerebellum).
  3. Remove the speculative `transition` line and the `Automaticity` progress card from `ProgressPanel.tsx` and `MotorProgressChart.tsx`.
- **Consequences:**
  - *Positive:* Beta users see legitimate motor/cognitive progress charts without speculative or misleading transition claims.
  - *Negative:* Automaticity features remain deferred until statistical research validates the transition curve.
- **References:** `src/sidepanel/features/progress/ProgressPanel.tsx`, `src/sidepanel/features/progress/components/MotorProgressChart.tsx`.
