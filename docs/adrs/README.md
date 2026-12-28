# Architecture Decision Records

The Constitution (`../COGNIS_ENGINEERING_CONSTITUTION.md`) outranks every ADR. An active ADR may only be reversed by a reviewed replacement ADR.

| ADR | Title | Date | Subsystem |
|---|---|---|---|
| [001](ADR-001-event-bus-architecture.md) | EventBus as the sole module integration mechanism | 2026-06 | Core |
| [002](ADR-002-three-process-isolation.md) | Three-process MV3 partitioning and `ExtensionEventBridge` | 2026-06 | MV3 |
| [005](ADR-005-data-classification.md) | Data classification and pseudonymous hashes | 2026-07 | Privacy |
| [019](ADR-019-transient-response-text.md) | Transient response text and transport sanitisation | 2026-07 | Storage / privacy |
| [020](ADR-020-beta-platform-scope-gemini-exclusion.md) | Beta scope: Gemini excluded from the manifest | 2026-10 | Platforms |
| [021](ADR-021-reasoning-depth-evaluator-descope.md) | Reasoning-depth evaluator descope (base 0.60 < validator 0.75) | 2026-09 | Insights |
| [022](ADR-022-automaticity-ui-deferral.md) | No Automaticity line/card in Surface B | 2026-10 | Surface B |
| [023](ADR-023-behavioral-strategy-deprecation.md) | Removal of unused behavioural strategies | 2026-10 | Insights |
| [024](ADR-024-block-m12-context-adaptation.md) | M12 context-aware adaptation blocked | 2026-08 | Adaptation |
| [025](ADR-025-think-through-side-panel.md) | Think-through: gap suggestions move to the side panel | 2026-10 | Surface A/B |
| [026](ADR-026-user-send-and-typing-privacy.md) | Prompt enrichment is opt-in; typing carries no text hash | 2026-12 | Platforms / privacy |
| [027](ADR-027-panel-redesign.md) | Panel redesign: only real data; web preview replaces the mock runtime | 2026-12 | Surface B |
| [028](ADR-028-bounded-event-history.md) | Raw events kept 90 days; read models are the summary | 2026-12 | Storage |
| [029](ADR-029-unused-contract-removal.md) | Unused contracts, projections and permission removed | 2026-12 | Core / storage |

ADR-003 and ADR-004 have no surviving source file. ADR-006 to ADR-018 were written inline in the archived implementation plans:

- ADR-006..012 (append-only events, EventBus isolation, IndexedDB, repository pattern, forward-only migrations, replay, projection separation): `../archive/implementation-plans/week1-indexeddb-event-store-implementation-plan.md`
- ADR-013..015 (ErrorReporter hierarchy, composition roots, platform adapter wiring): the week-2 foundation-gaps plan
- ADR-016/017 (layer precedence config, non-intrusive submit interception): the enrichment plan
- ADR-018 (projection builders): the projection-builders plan
