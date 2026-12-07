# ADR-023: Deprecation & Removal of Behavioral Strategy

- **Status:** 🟢 ACTIVE
- **Date:** 2026-10
- **Context:** An early behavioral insight strategy existed in `src/engines/insights/strategies/`. A repository-wide static analysis revealed that it had zero active runtime consumers in the Insight Engine pipeline and produced redundant metrics.
- **Decision:**
  1. Formally remove the dead behavioral strategy class and its obsolete selftest file.
  2. Stabilize the test suite at 42 clean, passing selftest files (down from 43).
- **Consequences:**
  - *Positive:* Eliminates dead code and prevents developer confusion regarding which evaluators are active in production.
  - *Negative:* None.
- **References:** `git commit cf59c8f`, `git commit d987237`.

> **Note (2026-10-16):** Commit `cf59c8f` actually removed three strategies: `V1AutomaticityEvaluator`, `FormulationGapTrendStrategy` and `CognitiveStateProxyStrategy`, not one. The `AutomaticityProjectionBuilder` projection remains.
