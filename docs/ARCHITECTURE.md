# Architecture Overview

WhatsApp AI Formal Reply Assistant is a privacy-first **Manifest V3 Chrome Extension** paired with a zero-dependency **Node.js Multi-Provider AI Backend**.

## High-Level Design

```mermaid
flowchart LR
    WA["WhatsApp Web DOM (web.whatsapp.com)"] --> Reader["whatsapp-reader.js (on-demand only)"]
    Reader --> Content["content.js"]
    Content <--> Panel["floating-panel.js (Shadow DOM UI)"]
    Content --> Input["whatsapp-input.js (draft-safe insert, no send)"]
    Content <-->|"chrome.runtime.sendMessage"| SW["service-worker.js (MV3 Background)"]
    Popup["popup.html / popup.js"] <--> SW
    Settings["settings.html / settings.js"] <--> SW
    SW -->|"POST /api/generate-reply"| Backend["backend/app.js (Node.js HTTP)"]
    Backend --> Prompt["prompt-builder.js (7 styles + grounding)"]
    Prompt --> Providers["OpenAI / Gemini / Anthropic / Ollama / Custom"]
```

## Module Responsibilities

### Chrome Extension (`extension/`)

| File | Responsibility |
| --- | --- |
| `manifest.json` | MV3 manifest using least-privilege permissions (`storage`, `activeTab`), host permissions limited to `web.whatsapp.com` + `localhost`/`127.0.0.1`, optional host permissions for user-configured HTTPS backends, and strict CSP (`script-src 'self'`). |
| `extension/background/service-worker.js` | Central message router enforcing `sender.id === chrome.runtime.id`, `userInitiated === true`, HTTPS-or-localhost backend URLs, request timeouts via `AbortController`, metadata stripping, and transient memory clearing. Never logs messages or persists replies. |
| `extension/content/whatsapp-reader.js` | Resilient multi-selector DOM reader. Extracts incoming/outgoing text turns chronologically (latest 20 by default, clamped 1–50), strips quotes/timestamps/reaction pills/deleted placeholders/media-only bubbles, deduplicates by `data-id`, and detects conversation switches via a debounced `MutationObserver` that never reads or uploads messages. |
| `extension/content/whatsapp-input.js` | Safe composer locator and inserter. Protects existing unsent drafts by returning `DRAFT_EXISTS` unless confirmed (`replace` or `append`). Uses `execCommand('insertText')`, synthetic `paste`, and plain-text DOM + `InputEvent` fallbacks, then verifies the text appears in the composer. Contains zero send-button clicking or `Enter` key dispatch logic. |
| `extension/content/floating-panel.js` | Singleton Shadow DOM floating assistant UI supporting light and dark themes, 7 reply styles, optional custom instructions, Generate/Regenerate, editable reply box with live character count, Copy, Insert into WhatsApp, inline draft overwrite confirmation dialog, loading indicator, error banner, and privacy notice. |
| `extension/content/content.js` | Orchestrates explicit click-to-generate flow, transient cleanup in `finally`, theme sync, conversation switch reset, and panel re-mount guard if WhatsApp Web re-renders the DOM. |
| `extension/popup/*` | Compact toolbar popup showing WhatsApp Web tab detection (filtered strictly to `https://web.whatsapp.com/*`), backend health badge, quick style selector, theme toggle, Open Panel button, and Settings shortcut. |
| `extension/options/*` | Full Settings & AI Configuration page for theme, default style, message context limit, default custom instructions, backend URL, provider preference, model override, timeout, and live Test Backend Connection. |

### Backend Server (`backend/`)

Zero runtime dependencies — built directly on Node.js 20+ standard APIs (`node:http`, `fetch`, `AbortController`, `node:crypto`).

| File | Responsibility |
| --- | --- |
| `backend/server.js` | Entrypoint that starts the HTTP server with safe startup output (no secrets printed) and graceful `SIGINT`/`SIGTERM` shutdown. |
| `backend/app.js` | Testable `createApp()` factory mounting security headers, CORS validation, rate limiting, optional Bearer authentication, and routes. |
| `backend/config.js` | Safe `.env` loader and validated config defaults; detects placeholder keys cleanly. |
| `backend/middleware/security.js` | CORS origin matcher (supports `chrome-extension://*`), security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`), timing-safe token check, sliding-window rate limiter, body size cap (`413`), and privacy-safe operational logger. |
| `backend/routes/health.js` | `GET /api/health` — reports provider name, model, configuration state, supported styles, and limits (never API keys). |
| `backend/routes/styles.js` | `GET /api/styles` — returns the 7 reply style definitions. |
| `backend/routes/reply.js` | `POST /api/generate-reply` — strictly validates messages, roles, lengths, style, and custom instructions; invokes the selected provider; clears conversation buffers in `finally`. |
| `backend/services/prompt-builder.js` | Constructs grounded, style-specific system prompts and delimited `<conversation>` / `<user_instructions>` payloads to prevent hallucinations and prompt injection. |
| `backend/services/providers/*` | Extensible provider adapters for **OpenAI**, **Google Gemini**, **Anthropic Claude**, **Ollama** (local LLM), and **Custom OpenAI-compatible** endpoints, with secret redaction, timeout mapping (`504`), and response normalization (`502` on empty/malformed output). |

## Data Flow on Explicit Generate

1. User clicks **Generate Formal Reply** or **Regenerate** in the Shadow DOM floating panel.
2. `content.js` invokes `whatsapp-reader.extractMessages(document, { limit })`.
3. `sanitizeForTransmission()` strips message IDs and keeps only `{ role: 'incoming' | 'outgoing', text }`.
4. `service-worker.js` verifies `userInitiated === true`, validates backend URL (HTTPS or localhost), and sends `POST /api/generate-reply`.
5. Backend validates limits, builds the grounded prompt, calls the configured AI provider, strips any wrapper artifacts, returns the draft reply, and clears message arrays in `finally`.
6. User reviews/edits the reply in the panel, optionally copies it, or clicks **Insert into WhatsApp**.
7. `whatsapp-input.js` checks for unsent draft text, asks for confirmation (`Replace` / `Append` / `Cancel`) if present, inserts and verifies text in the composer, and leaves final sending strictly to the user.

## Design Decisions

- **No unofficial WhatsApp APIs or protocol reverse-engineering**: Interacts strictly with the visible rendered DOM.
- **Dual-mode UMD modules in `extension/content/`**: Content scripts load natively in Manifest V3 without complex bundler runtime overhead and can also be imported directly by Vitest/jsdom tests.
- **Shadow DOM isolation**: Keeps WhatsApp Web styles and extension styles completely isolated from one another.
- **Zero API keys in frontend**: Browser extension stores preferences only; credentials stay in backend environment variables.
