# Testing Guide & Verification Report

This document summarizes the automated testing architecture, how to run every test suite, the exact verified results, and the boundary between automated mock verification and live WhatsApp Web / external AI testing.

## Test Stack

- **Unit & Integration Tests:** Vitest (`v2.1.9`) + `jsdom` (`v25.0.1`)
- **Real-Browser E2E Tests:** `playwright-core` (`v1.49.1`) running real Google Chrome (`Extensions.loadUnpacked` CDP API, loading the built `dist/` Manifest V3 extension)
- **Build & Static Verification:** Manifest V3 validator (`scripts/validate-manifest.mjs`), Node syntax checks (`node --check`), and secret scanner (`scripts/scan-secrets.mjs`)

## Running Tests

```bash
# Validate MV3 manifest
npm run validate:manifest

# Build dist/ and scan output for secrets
npm run build

# Scan repository (or staged changes with --staged) for secrets
npm run scan:secrets

# Run all Vitest unit and integration tests (73 tests)
npm test

# Run unit tests only
npm run test:unit

# Run backend API integration tests only
npm run test:integration

# Run Playwright Chromium E2E tests (12 tests)
npm run test:e2e

# Run full validation, build, secret scan, Vitest, and E2E suite
npm run test:all
```

## Automated Test Results Summary

| Suite | File | Executed | Passed | Failed | Skipped |
| --- | --- | ---: | ---: | ---: | ---: |
| Category A — Message Extraction & Detection | `tests/unit/whatsapp-reader.test.js` | 12 | 12 | 0 | 0 |
| Category B — AI Prompt Builder, Providers & Errors | `tests/unit/prompt-and-ai.test.js` | 18 | 18 | 0 | 0 |
| Category C — Message Insertion & Draft Protection | `tests/unit/whatsapp-input.test.js` | 10 | 10 | 0 | 0 |
| Category D — Privacy & Security Guarantees | `tests/unit/security.test.js` | 9 | 9 | 0 | 0 |
| Category E — User Interface (Popup, Panel & Settings) | `tests/unit/ui.test.js` | 9 | 9 | 0 | 0 |
| Gmail Reader, Composer & Email Prompt | `tests/unit/gmail.test.js` | 7 | 7 | 0 | 0 |
| Backend API Integration | `tests/integration/backend-api.test.js` | 8 | 8 | 0 | 0 |
| Playwright Real-Browser E2E (Chrome 160 + `dist/`) | `tests/e2e/run-e2e.mjs` | 12 | 12 | 0 | 0 |
| **Total** | | **85** | **85** | **0** | **0** |

## Real-Browser E2E Test Report (`tests/e2e/run-e2e.mjs`)

All browser E2E tests load the built `dist/` MV3 extension into real Google Chrome using a local mock OpenAI-compatible provider behind the real `backend/app.js` HTTP server and intercept `https://web.whatsapp.com/**` with `tests/fixtures/whatsapp-mock.html` (zero traffic to live WhatsApp servers and zero paid API usage).

| TEST NAME | EXPECTED RESULT | ACTUAL RESULT | STATUS | NOTES |
| --- | --- | --- | --- | --- |
| MV3 Extension Load & Service Worker | Built `dist/` extension loads cleanly into real Chrome | Extension loaded via CDP `Extensions.loadUnpacked` with active service worker | PASS | Chrome 160 (`ignoreDefaultArgs: ['--disable-extensions']`) |
| Settings Page Save & Backend Health | Saves backend URL and confirms live `/api/health` | Settings saved and toast shown; `Connected · Provider: custom (mock-model-v1)` | PASS | Verified full-page screenshot |
| Popup Page Loads & Detects Backend | Popup renders controls and reports live backend status | Backend status badge rendered `custom` | PASS | No unrelated tabs queried |
| WhatsApp Detection & Single Panel Injection | Content script activates on `web.whatsapp.com` and injects panel once | Panel host count = `1` | PASS | Shadow DOM isolated |
| Privacy: No Upload Before User Click | `0` AI requests sent on load before clicking Generate | AI request count = `0` | PASS | On-demand gate verified |
| Message Extraction & AI Reply Generation | Extracts Alice chat (excluding deleted/media/quotes/name) and returns Highly Formal reply | Returned expected Highly Formal reply; payload excluded deleted placeholder and contact name | PASS | Real end-to-end flow |
| Reply Editing, Regenerate, Copy & Theme Toggle | Regenerate runs, editor accepts edits, Copy triggers, light theme applies cleanly | `Theme="light"`, `copyBg="rgb(237, 242, 240)"`, edited length `97` | PASS | Verified settled light-theme screenshot |
| Draft Protection & Confirmed Append | Existing unsent draft triggers confirmation warning without overwrite, then appends when confirmed | Draft preserved prior to confirmation; appended cleanly after clicking Append | PASS | Prevents accidental loss |
| Confirmed Draft Replace & Zero Auto-Send | Replaces draft only after explicit click and never sends message | Composer matched edited reply; `sendClicks=0`, `enterKeyCount=0` | PASS | Manual send enforced |
| Conversation Switching Detection | Switching to Bob clears Alice reply and updates active chat status | Status updated to `Active: Bob Martinez` and editor cleared | PASS | Prevents cross-chat replies |
| Backend Log Privacy Verification | Backend logs contain operational metadata only, zero message content | `Entries=4`, `leaked=false` | PASS | Verified no message/reply strings |

## Mock Testing vs. Live Verification

- **Verified via automated mock testing (85/85 passing):** All DOM detection/extraction rules, all 7 reply style prompts, OpenAI/Gemini/Anthropic/Ollama/Custom provider adapters, error/timeout/empty/network handling, draft protection, MV3 manifest validity, secret scanning, backend security controls (CORS, rate limits, auth token, size caps, privacy-safe logging), Shadow DOM UI, and full real-Chrome MV3 extension lifecycle against `tests/fixtures/whatsapp-mock.html`.
- **Not executed (requires user authentication / external credentials):**
  - **Live `web.whatsapp.com` DOM session:** Testing against your authenticated WhatsApp Web account was intentionally skipped so no automated script touches your personal account or contacts. WhatsApp occasionally updates internal CSS/DOM attributes; selectors in `extension/content/whatsapp-reader.js` and `extension/content/whatsapp-input.js` include multi-selector fallbacks, and live verification should be done manually with a safe test chat without sending unintended messages.
  - **Live paid LLM API calls:** Unit, integration, and E2E tests mock external AI endpoints so tests run deterministically offline without API charges. Live generation works once you add your provider API key to `.env` (or run Ollama locally).
