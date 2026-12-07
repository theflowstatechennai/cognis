# ADR-001: EventBus as Sole Module Integration Mechanism

- **Status:** 🟢 ACTIVE
- **Date:** 2026-06
- **Context:** Early architectural design for Cognis required a communication model between Perception (DOM observers), Domain Engines (Gap, State, GhostText), Storage, and Presentation.
- **Decision:**
  1. All modules communicate strictly by publishing and subscribing to typed domain events on an in-process `EventBus`.
  2. Modules are strictly prohibited from holding direct references to other modules across layers (Constitution §3).
  3. All event types must be drawn from `src/core/event-bus/registry.ts`.
  4. Events are constructed using `createDomainEvent()` and frozen at runtime (`Object.freeze`).
- **Consequences:**
  - *Positive:* Decouples domain logic from Chrome APIs and UI components. Enables headless testing via `MockHarness`.
  - *Negative:* Increases boilerplate; requires compile-time typing through `CognisEventMap`.
- **References:** `src/core/event-bus/EventBus.ts`, `docs/COGNIS_ENGINEERING_CONSTITUTION.md` §3.
