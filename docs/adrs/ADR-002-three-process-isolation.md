# ADR-002: Three-Process MV3 Partitioning & ExtensionEventBridge

- **Status:** 🟢 ACTIVE
- **Date:** 2026-06
- **Context:** Chrome Manifest V3 executes extensions across isolated execution contexts: Content Scripts (page context), Background Service Worker (ephemeral background), and Side Panel (HTML page context).
- **Decision:**
  1. Each process instantiates its own isolated `EventBus`.
  2. Cross-process event relaying is handled exclusively via `ExtensionEventBridge` over persistent Chrome ports (`cognis-bridge`).
  3. The Background Service Worker acts as the central host router.
  4. Content Script and Side Panel bridges declare strict allowlists (`eventsToBridge`) to avoid bridging unneeded events.
- **Consequences:**
  - *Positive:* Prevents DOM memory leaks from affecting the background; background service worker dormancy does not crash the content script co-pilot.
  - *Negative:* Chrome IPC introduces serializing overhead ($\sim 1\text{–}2\text{ ms}$). Handled by keeping high-frequency typing events local to content script.
- **References:** `src/core/event-bus/ExtensionEventBridge.ts`, `src/content/content-script.ts`, `src/background/index.ts`.
