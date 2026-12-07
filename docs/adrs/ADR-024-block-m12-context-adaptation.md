# ADR-024: Blocking M12 Context-Aware Adaptation

- **Status:** 🟢 ACTIVE
- **Date:** 2026-08
- **Context:** Milestone 12 proposed partitioning ghost-text suppression keys by `origin + domRole` (e.g., suppressing in ChatGPT while remaining active in Claude). Pre-implementation architectural audits revealed that `origin + domRole` is fragile, fragments user preference profiles, and confounds user aversion with suggestion quality.
- **Decision:**
  1. Formally block M12 implementation.
  2. Maintain the M10 single global preference key (`profileId::gapType`) in `AdaptationPreferenceRepository`.
  3. Require a longitudinal statistical pilot powered by a Hierarchical Generalized Linear Mixed Model (GLMM) to prove significant within-user cross-context divergence before altering the adaptation control loop.
- **Consequences:**
  - *Positive:* Prevents profile fragmentation, avoids cold-start annoyance in new textareas, and keeps adaptation logic robust and interpretable.
  - *Negative:* Cognis cannot yet adapt independently to different platforms for the same user.
- **References:** `docs/audits/m12-context-adaptation-audit.md`, `docs/audits/m11-m12-statistical-validation-audit.md`, `docs/archive/implementation-plans/post-m11-m12-readiness.md`.
