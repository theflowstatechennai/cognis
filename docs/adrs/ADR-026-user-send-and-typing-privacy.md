# ADR-026: Prompt enrichment is opt-in, and typing carries no text hash

- **Status:** 🟢 ACTIVE
- **Date:** 2026-12-28
- **Subsystem:** Platforms, Content script, Storage / privacy

## Context
An audit found that:
1. Every prompt was wrapped in draft template text ("DO NOT output code blocks…"), with no way to switch it off.
2. `SubmitInterceptor` blocked Enter before knowing whether it could send. With no usable send button the message was never sent, but was recorded as sent.
3. `prompt.typed` stored an unsalted hash of the text about every 100 ms. The prompt could be rebuilt from those rows, a few characters at a time. No code read the hash.

## Decision
1. **Enrichment is off until the user turns it on** (panel → settings → Prompt enrichment; `cognis.enrichment.enabled` in `chrome.storage.local`). Anything other than a stored `true` means off. Changing the default needs a replacement ADR and finished template text.
2. **The user's send never depends on Cognis.** With enrichment off, the send is observed and never blocked. With it on, the send is held back only when a usable send button exists. If that button then disappears, the user's own text is restored and Enter is replayed.
3. **`prompt.sent` is recorded only for a real send:** a usable button existed, or the composer was seen to empty.
4. **`prompt.typed` carries counts only, never a hash.** One hash per *sent* prompt stays, to match a response to its prompt.
5. **Migration v6** removes the stored typing hashes. It also removes the blank onboarding answers an old bug wrote, so onboarding is offered again. Events are otherwise append-only (ADR-005); this is a one-time privacy exception.

## Consequences
- With enrichment off, no `prompt.enriched` events are produced and `wasEnriched` is false. Do not compare enriched and plain sessions across this change.
- The hash of a sent prompt is still unsalted, so a very short prompt could be guessed from it. It cannot be rebuilt step by step.
- The layer templates are still drafts, and their order does not yet match Constitution §7. Fix both before recommending enrichment to users.
