# ADR-021: Reasoning Depth Evaluator Descope & Confidence Ceiling

- **Status:** 🟢 ACTIVE
- **Date:** 2026-09
- **Context:** The original design for `V1ReasoningDepthEvaluator` proposed a linear regression over per-response `reasoningScore` metrics. However, `ReasoningContext.getEventHistory()` currently only exposes event timestamps (`readonly number[]`), not payload values.
- **Decision:**
  1. Descope the evaluator to measure the trend in frequency of substantial responses triggering full analysis (`response.analysis.completed`), honestly labeled as an engagement frequency proxy.
  2. Set the base confidence to `0.60`.
  3. Retain `InsightValidator.MINIMUM_CONFIDENCE = 0.75` without lowering it.
  4. Preserve the evaluator in code rather than hacking the validator or inventing fake scores.
- **Consequences:**
  - *Positive:* Preserves architectural integrity. Candidate insights from this evaluator will not be prematurely published to user-facing sidepanel views until the underlying payload API is upgraded.
  - *Negative:* Only 2 of the 3 V1 evaluators (`V1PromptingPatternEvaluator` and `V1GapResolutionEvaluator`) will publish insights in Beta 1.
- **References:** `src/engines/insights/strategies/V1ReasoningDepthEvaluator.ts`, `src/engines/insights/InsightValidator.ts`.

> **Note (2026-10-16):** `ReasoningContext` now also exposes `GlobalAnalyticalProfile` count/timestamp trackers, but still no per-response scores, so the descoping rationale above still holds in substance.
