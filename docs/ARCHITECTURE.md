# Architecture Overview

WhatsApp AI Formal Reply Assistant is a privacy-first **Manifest V3 Chrome Extension** paired with a zero-dependency **Node.js Multi-Provider AI Backend**, supporting both **WhatsApp Web** and **Gmail**.

## High-Level Design

```mermaid
flowchart LR
    WA["WhatsApp Web DOM (web.whatsapp.com)"] --> WAReader["whatsapp-reader.js (on-demand)"]
    GM["Gmail Thread DOM (mail.google.com)"] --> GMReader["gmail-reader.js (on-demand)"]
    WAReader --> WAContent["content.js"]
    GMReader --> GMContent["gmail-content.js"]
    WAContent <--> Panel["floating-panel.js (Shadow DOM UI)"]
    GMContent <--> Panel
    WAContent --> WAInput["whatsapp-input.js (draft-safe; opt-in direct send)"]
    GMContent --> GMInput["gmail-input.js (draft-safe; manual send only)"]
    WAContent <-->|"chrome.runtime.sendMessage (redacted)"| SW["service-worker.js (MV3 Background)"]
    GMContent <-->|"chrome.runtime.sendMessage (redacted)"| SW
    Popup["popup.html / popup.js"] <--> SW
    Settings["settings.html / settings.js"] <--> SW
    SW -->|"POST /api/generate-reply"| Backend["backend/app.js (Node.js HTTP / Docker / Render)"]
    Backend --> Prompt["prompt-builder.js (7 styles + delimiter escaping)"]
    Prompt --> Providers["OpenAI / Gemini (+ fallback) / Anthropic / Ollama / Custom"]
```

## Trust Boundaries

1. **Content scripts (`sender.tab` present)** run in host page processes (`web.whatsapp.com`, `mail.google.com`). When communicating with `service-worker.js`:
   - `GET_SETTINGS` redacts `backendAuthToken` and returns `hasBackendAuthToken` (boolean) instead.
   - `SAVE_SETTINGS` accepts only allowlisted UI keys (`theme`, `autoSendOnGenerate`, `panelCollapsedByDefault`) and rejects attempts to alter `backendUrl`, `backendAuthToken`, or provider settings.
2. **Extension pages (`popup`, `options`)** run in the privileged extension origin with no `sender.tab` and manage backend URL, optional `backendAuthToken`, and remote HTTPS host permission requests.
3. **Backend API (`backend/app.js`)** treats all client input and extracted conversation/email text as untrusted data: validates schemas/limits/model regex, checks CORS and optional `BACKEND_AUTH_TOKEN` (SHA-256 + `crypto.timingSafeEqual`), escapes XML delimiter tags inside `<subject>`, `<conversation>`, and `<user_instructions>`, and strips secrets from upstream errors.

## Module Responsibilities

### Chrome Extension (`extension/`)

| File | Responsibility |
| --- | --- |
| `manifest.json` | MV3 manifest using least-privilege permissions (`storage`, `activeTab`), host permissions limited to `web.whatsapp.com`, `mail.google.com`, and `localhost`/`127.0.0.1`, optional host permission `https://*/*` only (no `http://*/*`), and strict CSP (`script-src 'self'`). |
| `extension/background/service-worker.js` | Central message router enforcing `sender.id === chrome.runtime.id`, `sender.tab` redaction/allowlist, `userInitiated === true`, HTTPS-or-loopback (`localhost`, `127.0.0.1`, `::1`, `[::1]`) backend URLs, request timeouts via `AbortController`, metadata stripping, optional `Authorization: Bearer <backendAuthToken>`, explicit empty `customInstructions` preservation, and transient memory clearing. |
| `extension/content/whatsapp-reader.js` | Resilient multi-selector DOM reader for WhatsApp Web. Extracts incoming/outgoing text turns chronologically (latest 20 by default, clamped 1–50), strips quotes/timestamps/reaction pills/deleted placeholders/media-only bubbles, deduplicates by `data-id`, detects group chats (`@g.us`, multi-author bubbles, participant subtitles), and watches conversation switches via a debounced `MutationObserver` that never reads or uploads messages. |
| `extension/content/whatsapp-input.js` | Draft-safe composer locator/inserter (`DRAFT_EXISTS` protection, single accepted strategy among `execCommand`, synthetic `paste`, and plain-text DOM fallback). Also provides `sendComposerMessage()`, strictly gated behind `allowAutoSend === true`, `!isGroup`, verified `expectedText`, and non-microphone Send button detection. |
| `extension/content/gmail-reader.js` | On-demand Gmail thread reader (`mail.google.com`). Strips quoted trails (`blockquote.gmail_quote`, `.gmail_quote`) and signatures, extracts thread `subject`, classifies incoming/outgoing locally via account email without transmitting addresses, deduplicates by `data-message-id`, and detects thread switches via `MutationObserver` + `hashchange`. |
| `extension/content/gmail-input.js` | Draft-safe Gmail compose box inserter with single-insert protection and zero send-button or Enter-key logic (Gmail is always manual-send). |
| `extension/content/floating-panel.js` | Singleton Shadow DOM floating assistant UI with channel-aware `aria-label`s, light/dark themes, 7 reply styles, optional custom instructions, Generate/Regenerate (`Regenerate` disabled until a reply exists), editable reply box with live character count, Copy, Insert, null-safe draft-overwrite confirmation dialog, loading indicator, error banner, opt-in WhatsApp direct-chat auto-send toggle with dynamic privacy banner, and conversation-switch reset. |
| `extension/content/content.js` | WhatsApp Web orchestrator enforcing `sendInFlight`, immediate loading state, cross-chat race-condition guards (verifying active `conversationId` after generation and again after the pre-send delay, plus re-checking `isGroupConversation` before auto-send), pending-insert status messaging, and transient cleanup in `finally`. |
| `extension/content/gmail-content.js` | Gmail orchestrator enforcing `sendInFlight`, immediate loading state, thread-switch race-condition guard after generation, pending-insert status messaging, manual-send-only flow, and transient cleanup in `finally`. |
| `extension/popup/*` | Compact toolbar popup scoped strictly to `https://web.whatsapp.com/*` and `https://mail.google.com/*`, showing site & backend health badges, quick style selector, theme toggle, Open Panel button, and Settings shortcut. |
| `extension/options/*` | Full Settings & AI Configuration page for theme, default style, message limit, default custom instructions, WhatsApp direct-chat auto-send preference, backend URL, optional `backendAuthToken`, provider preference, model override, timeout, and live Test Backend Connection. |

### Backend Server (`backend/`) & Deployment

Zero runtime dependencies — built directly on Node.js 20+ standard APIs (`node:http`, `fetch`, `AbortController`, `node:crypto`). Can run locally via `npm run start:backend` / `scripts/autostart.mjs` or remotely via `Dockerfile` + `render.yaml` behind HTTPS (see [docs/DEPLOYMENT.md](DEPLOYMENT.md)).

| File | Responsibility |
| --- | --- |
| `backend/server.js` | Entrypoint starting the HTTP server with safe startup output (no secrets printed) and graceful `SIGINT`/`SIGTERM` shutdown. |
| `backend/app.js` | Testable `createApp()` factory parsing paths against a fixed origin (`http://localhost`), mounting security headers, CORS validation, `TRUST_PROXY`-aware rate limiting, optional Bearer authentication, and routes. |
| `backend/config.js` | Safe `.env` loader and validated config defaults (`TRUST_PROXY`, empty `GEMINI_FALLBACK_MODEL=` support, placeholder key detection, and production misconfiguration warnings when `NODE_ENV=production` and `HOST=0.0.0.0`). |
| `backend/middleware/security.js` | Boundary-safe CORS origin matcher (no arbitrary host-suffix bypass), security headers, SHA-256 + `crypto.timingSafeEqual` case-insensitive Bearer token verification, sliding-window rate limiter, body size cap (`413` with `req.destroy()`), and privacy-safe operational logger. |
| `backend/routes/health.js` | `GET /api/health` — reports provider, model, configuration state, supported styles, and limits (never API keys). |
| `backend/routes/styles.js` | `GET /api/styles` — returns the 7 reply style definitions. |
| `backend/routes/reply.js` | `POST /api/generate-reply` — validates messages, roles, lengths, style, custom instructions, provider, and strict `model` regex; invokes selected provider; clears conversation buffers in `finally`. |
| `backend/services/prompt-builder.js` | Constructs grounded, channel-aware (WhatsApp / Gmail) style prompts; strips CR/LF control chars from `subject`; escapes `<subject>`, `<conversation>`, and `<user_instructions>` XML delimiter tags inside untrusted text to mitigate prompt injection. |
| `backend/services/providers/*` | Adapters for **OpenAI**, **Google Gemini** (with transient `503`/timeout retry budget and configurable `GEMINI_FALLBACK_MODEL`), **Anthropic Claude**, **Ollama**, and **Custom OpenAI-compatible** endpoints, with secret redaction, timeout mapping (`504`), and quote-first `sanitizeReplyOutput()`. |

## Data Flow on Explicit Generate

1. User clicks **Generate** (or **Regenerate**) in the Shadow DOM floating panel.
2. `content.js` / `gmail-content.js` sets `sendInFlight = true`, displays loading state, refreshes redacted settings, captures the active `conversationId` / thread ID, and extracts visible messages on demand.
3. `sanitizeForTransmission()` strips message IDs and keeps only `{ role: 'incoming' | 'outgoing', text }` (plus Gmail `subject` when on Gmail).
4. `service-worker.js` verifies `sender.id` and `userInitiated === true`, validates the backend URL, attaches `Authorization: Bearer <backendAuthToken>` if configured, preserves explicit empty `customInstructions`, and sends `POST /api/generate-reply`.
5. Backend validates payload limits and model format, neutralizes prompt delimiters, invokes the configured AI provider (with optional Gemini fallback within total timeout budget), sanitizes output, returns the draft reply, and clears buffers in `finally`.
6. Content script verifies the active conversation/thread ID still matches before updating the panel (discarding stale replies on switch).
7. User reviews/edits and inserts the reply (draft-protected). On WhatsApp Web only, if opted into **Auto-send on Generate (direct chats only)** and not regenerating, the script re-verifies `conversationId`, `isGroupConversation`, unsent draft absence, and composer text after a short async editor settle delay before clicking Send once. Gmail is always manual-send.
