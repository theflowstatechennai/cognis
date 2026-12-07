# ADR-020: Beta Platform Scope (Gemini Exclusion)

- **Status:** 🟢 ACTIVE
- **Date:** 2026-10
- **Context:** An adapter for Google Gemini (`GeminiAdapter.ts`) exists in `src/platforms/gemini/`. However, live Chromium testing and DOM mutation behavior had not been validated against Google's dynamic Web Components architecture.
- **Decision:**
  1. Remove `*://gemini.google.com/*` from `manifest.json` content script matches.
  2. Restrict Beta 1 platform scope exclusively to ChatGPT (`*://chatgpt.com/*`) and Claude (`*://claude.ai/*`).
  3. Retain `src/platforms/gemini/GeminiAdapter.ts` in source for future development, but do not inject it into user sessions.
- **Consequences:**
  - *Positive:* Eliminates unvalidated DOM failure risks during the private beta. Focuses QA on the two primary AI chat platforms.
  - *Negative:* Users cannot use Cognis on Gemini during Beta 1.
- **Prerequisites for Reversal:** Full manual and automated DOM verification on live `gemini.google.com` in Chromium.
- **References:** `manifest.json`, `src/platforms/gemini/GeminiAdapter.ts`.

> **Note (2026-10-16):** The manifest change is a working-tree edit and is not yet committed (HEAD `d987237` still lists `gemini.google.com`). `src/content/content-script.ts` (~line 48) still whitelists the Gemini hostname.
