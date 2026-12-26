# Testing Guide & Verification Report

This document summarizes the automated testing architecture, how to run every test suite, the exact verified results, and the boundary between automated mock verification and live WhatsApp Web / Gmail / external AI testing.

## Test Stack

- **Unit & Integration Tests:** Vitest (`v2.1.9`) + `jsdom` (`v25.0.1`)
- **Real-Browser E2E Tests:** `playwright-core` (`v1.49.1`) running real Google Chrome (`Extensions.loadUnpacked` CDP API, loading the built `dist/` Manifest V3 extension)
- **Build & Static Verification:** Manifest V3 validator (`scripts/validate-manifest.mjs`), Node syntax checks (`node --check`), and secret scanner (`scripts/scan-secrets.mjs`)

## Running Tests

```bash
# Validate MV3 manifest (including optional_host_permissions)
npm run validate:manifest

# Build dist/ and scan output for secrets
npm run build

# Scan repository (or staged changes with --staged) for secrets
npm run scan:secrets

# Run all Vitest unit and integration tests (83 tests)
npm test

# Run unit tests only (73 tests)
npm run test:unit

# Run backend API integration tests only (10 tests)
npm run test:integration

# Run Playwright Chromium E2E tests (13 tests)
npm run test:e2e

# Run full validation, build, secret scan, Vitest, and E2E suite
npm run test:all
```

## Automated Test Results Summary

| Suite | File | Tests | Last Verified Result |
| --- | --- | ---: | --- |
| Category A — Message Extraction & Detection | `tests/unit/whatsapp-reader.test.js` | 13 | 13 passed, 0 failed |
| Category B — AI Prompt Builder, Providers & Errors | `tests/unit/prompt-and-ai.test.js` | 20 | 20 passed, 0 failed |
| Category C — Message Insertion & Draft Protection | `tests/unit/whatsapp-input.test.js` | 11 | 11 passed, 0 failed |
| Category D — Privacy & Security Guarantees | `tests/unit/security.test.js` | 12 | 12 passed, 0 failed |
| Category E — User Interface (Popup, Panel & Settings) | `tests/unit/ui.test.js` | 10 | 10 passed, 0 failed |
| Gmail Reader, Composer & Email Prompt | `tests/unit/gmail.test.js` | 7 | 7 passed, 0 failed |
| Backend API Integration | `tests/integration/backend-api.test.js` | 10 | 10 passed, 0 failed |
| **Vitest Total** | | **83** | **83 passed, 0 failed** |
| Playwright Real-Browser E2E (`dist/`) | `tests/e2e/run-e2e.mjs` | 13 | Not re-run after latest edits (run `npm run test:e2e` locally) |
| **Combined Suite Total** | | **96** | **83 executed & passed; 13 E2E defined** |

## Real-Browser E2E Test Matrix (`tests/e2e/run-e2e.mjs`)

All 13 browser E2E tests load the built `dist/` MV3 extension into real Google Chrome using a local mock OpenAI-compatible provider behind the real `backend/app.js` HTTP server and intercept `https://web.whatsapp.com/**` with `tests/fixtures/whatsapp-mock.html` and `https://mail.google.com/**` with `tests/fixtures/gmail-mock.html` (zero traffic to live WhatsApp/Gmail servers and zero paid API usage).

| # | TEST NAME | EXPECTED RESULT |
| ---: | --- | --- |
| 1 | MV3 Extension Load & Service Worker | Built `dist/` extension loads cleanly into real Chrome via CDP `Extensions.loadUnpacked` with active service worker |
| 2 | Settings Page Save & Backend Health | Saves custom local backend URL, shows toast, and confirms live `/api/health` |
| 3 | Popup Page Loads & Detects Backend | Popup renders controls and displays backend status badge `ok` |
| 4 | WhatsApp Detection & Single Panel Injection | Content script activates on `web.whatsapp.com` and injects Shadow DOM panel exactly once |
| 5 | Privacy: No Upload Before User Click | `0` AI requests sent on load before clicking Generate |
| 6 | Message Extraction & AI Reply Generation | Extracts Alice chat (excluding deleted/media/quotes/name) and returns expected Highly Formal reply |
| 7 | Reply Editing, Regenerate, Copy & Theme Toggle | Regenerate completes, reply accepts edits, Copy triggers, and light theme applies cleanly |
| 8 | Draft Protection & Confirmed Append | Existing unsent draft triggers confirmation warning without overwrite, then appends when confirmed |
| 9 | Confirmed Draft Replace & Zero Auto-Send | Replaces draft only after explicit click and records `sendClicks=0`, `enterKeyCount=0` |
| 10 | Conversation Switching Detection | Switching to Bob clears Alice reply and updates active chat status |
| 11 | One-Click Generate & Send (Direct Only) | When opted in, direct `@c.us` chat sends once and group `@g.us` chat skips auto-send |
| 12 | Gmail Thread Extraction, Reply Insert & Switch | Panel injects once on `mail.google.com`, reads thread on click only (with subject, no quote trail), inserts with `sendClicks=0` and `enterCount=0`, and resets on thread switch |
| 13 | Backend Log Privacy Verification | Backend logs contain operational metadata only, zero message/reply content |

## Mock Testing vs. Live Verification

- **Verified via Vitest in this branch (83/83 passing):** All DOM detection/extraction rules (including `"Doe, John"` direct-chat comma safety), all 7 reply style prompts, XML delimiter escaping and CR/LF subject stripping, OpenAI/Gemini/Anthropic/Ollama/Custom provider adapters (including empty `GEMINI_FALLBACK_MODEL=` disabling fallback and quote-first `sanitizeReplyOutput()`), draft protection, MV3 manifest validation (including `optional_host_permissions`), secret scanning, `sender.tab` redaction/allowlist, IPv6 loopback URLs, explicit empty `customInstructions`, `matchesOrigin` suffix-bypass prevention, SHA-256 timing-safe Bearer auth, `TRUST_PROXY`-aware rate limiting, invalid `model` regex rejection (`400`), oversized payload handling (`413`), and Shadow DOM UI behavior.
- **Not executed in this environment:**
  - **Playwright real-browser E2E (`npm run test:e2e`, 13 tests):** Includes the new `window.__gmailEnterCount === 0` check; run locally on a machine with Chrome/Chromium/Edge to refresh screenshots under `test-results/`.
  - **Live `web.whatsapp.com` / `mail.google.com` sessions:** Intentionally skipped so no automated script touches personal accounts or contacts.
  - **Live paid LLM API calls:** Tests mock external AI endpoints so they run deterministically offline without API charges.
