# WhatsApp AI Formal Reply Assistant

A privacy-first **Manifest V3 Chrome Extension** with a configurable multi-provider Node.js AI backend that reads the active WhatsApp Web conversation **only when you click Generate** and drafts context-aware professional replies directly into your message composer—**never sending messages automatically**.

## Features

- **On-Demand Active Chat Reading:** Uses visible WhatsApp Web DOM only (`https://web.whatsapp.com/*`). Never runs unofficial WhatsApp APIs or background scraping.
- **Smart Message Extraction:** Identifies incoming and outgoing messages in chronological order, extracts the latest 20 relevant text messages (configurable 1–50), strips quotes/timestamps/reaction pills/deleted notices/media-only bubbles, deduplicates messages, and preserves emojis.
- **7 Professional Reply Styles:**
  1. **Highly Formal**
  2. **Professional**
  3. **Polite and Respectful**
  4. **Short and Direct**
  5. **Friendly Professional**
  6. **Apologetic**
  7. **Request / Follow-up**
- **Custom Instructions:** Optionally guide the tone or details (e.g., *"Mention I will share the report by Friday"*).
- **Multi-Provider AI Backend:** Supports **OpenAI**, **Google Gemini**, **Anthropic Claude**, **Ollama** (local private LLM), and any **Custom OpenAI-compatible** endpoint.
- **Shadow DOM Floating Panel:** Modern, unobtrusive UI isolated from WhatsApp Web styles with **Light** and **Dark** themes, collapsible compact pill button, inline reply editor with live character count, Regenerate, Copy, Insert into WhatsApp, loading spinner, error banner, and privacy badge.
- **Draft Protection & Manual Send Only:** Detects existing unsent text in WhatsApp's composer and asks whether to **Replace**, **Append**, or **Cancel** before touching your draft. Verifies text insertion and **never** clicks Send or presses Enter.
- **Conversation Switch Safety:** Automatically clears stale generated replies when you switch to another chat.
- **Popup & Settings Pages:** Quick status popup (scoped strictly to `web.whatsapp.com`) and a full Settings & AI Configuration page with live **Test Backend Connection**.
- **Strict Privacy & Security:** Zero API keys in frontend code, no persistent message storage, no message content in logs, HTTPS enforced for remote backends, CORS allowlist, payload size caps, rate limiting, and optional Bearer token auth.

## Technology Stack

- **Extension:** Chrome Manifest V3, Vanilla JavaScript (UMD dual-mode modules), Shadow DOM, CSS Custom Properties
- **Backend:** Node.js 20+ (zero runtime dependencies — built-in `node:http`, `fetch`, `AbortController`, `node:crypto`)
- **Testing:** Vitest, `jsdom`, `playwright-core` (real Chrome MV3 E2E testing)

## Project Structure

```text
whatsapp-ai-formal-reply/
├── manifest.json                   # MV3 extension manifest (least privilege)
├── package.json                    # Root scripts & test dependencies
├── .env.example                    # Placeholder backend env configuration
├── .gitignore                      # Ignores .env, node_modules, dist, logs
├── scripts/
│   ├── build.mjs                   # Builds dist/, syntax-checks & secret-scans
│   ├── generate-icons.mjs          # Generates 16/32/48/128 PNG icons
│   ├── validate-manifest.mjs       # Validates MV3 manifest & permissions
│   └── scan-secrets.mjs            # Scans repo / staged files / dist for secrets
├── extension/
│   ├── background/
│   │   └── service-worker.js       # MV3 router, validation, backend client
│   ├── content/
│   │   ├── whatsapp-reader.js      # Active chat detection & DOM reader
│   │   ├── whatsapp-input.js       # Draft-safe composer insertion (no auto-send)
│   │   ├── floating-panel.js       # Shadow DOM floating UI (light/dark themes)
│   │   ├── content.js              # Orchestrator & lifecycle guard
│   │   └── styles.css              # Minimal host container positioning
│   ├── popup/
│   │   ├── popup.html / .js / .css # Toolbar popup
│   ├── options/
│   │   ├── settings.html / .js / .css # Settings & AI configuration page
│   └── assets/                     # Extension PNG icons (16/32/48/128)
├── backend/
│   ├── package.json
│   ├── server.js                   # HTTP server entrypoint
│   ├── app.js                      # Testable createApp() server factory
│   ├── config.js                   # Safe .env loader & validated config
│   ├── middleware/security.js      # CORS, headers, rate limit, body limit, logger
│   ├── routes/                     # /api/health, /api/styles, /api/generate-reply
│   └── services/
│       ├── prompt-builder.js       # 7 reply styles + grounding rules
│       └── providers/              # OpenAI, Gemini, Anthropic, Ollama, Custom
├── tests/
│   ├── fixtures/                   # Mock WhatsApp Web DOM & conversations
│   ├── unit/                       # Categories A, B, C, D, E unit tests
│   ├── integration/                # Backend API HTTP integration tests
│   └── e2e/                        # Playwright real-Chrome MV3 E2E runner
└── docs/
    ├── ARCHITECTURE.md
    ├── TESTING.md
    └── PRIVACY.md
```

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full component diagram, module responsibilities, and on-demand data flow.

## Installation & Setup

### 1. Clone and install test/dev dependencies

```bash
git clone https://github.com/chowdaryhitesh/whatsapp-ai-formal-reply.git
cd whatsapp-ai-formal-reply
npm install
```

*(Note: the `backend/` server has zero runtime dependencies and runs directly with Node.js 20+.)*

### 2. Configure environment variables (Backend)

Copy `.env.example` to `.env` (never commit `.env`):

```bash
cp .env.example .env
```

Set `AI_PROVIDER` and the corresponding provider settings in `.env`:

| `AI_PROVIDER` | Required variables | Default model |
| --- | --- | --- |
| `openai` | `OPENAI_API_KEY` | `gpt-4o-mini` |
| `gemini` | `GEMINI_API_KEY` | `gemini-3.5-flash-lite` *(fallback: `gemini-3.1-flash-lite`)* |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-3-5-haiku-latest` |
| `ollama` | `OLLAMA_BASE_URL` (no API key needed) | `llama3.2` |
| `custom` | `CUSTOM_AI_BASE_URL`, `CUSTOM_AI_MODEL` (optional `CUSTOM_AI_API_KEY`) | *(configured via env)* |

### 3. Start the backend server (or eliminate manual restarts)

**Quick manual start:**
```bash
npm run start:backend
```

By default it listens on `http://127.0.0.1:8787`. Verify health:

```bash
curl http://127.0.0.1:8787/api/health
```

**Never start it manually again — pick one:**

- **Option A — Silent background auto-start on your own PC (free, 100% local):**
  ```bash
  npm run autostart:install   # Starts hidden now & on every login (Windows, macOS, Linux)
  npm run autostart:status    # Check whether auto-start & backend are active
  npm run autostart:uninstall # Remove auto-start entry
  ```
- **Option B — Host once in the cloud (no local server on any computer):**
  Deploy this repo using the included `Dockerfile` and `render.yaml` (e.g., Render Blueprint, Railway, Fly.io, or Cloud Run). Set `GEMINI_API_KEY` (or another provider key) and note the auto-generated `BACKEND_AUTH_TOKEN`. Then enter your `https://...` URL and **Backend Access Token** once in the extension's **Settings & AI Configuration** page.

*(Optional: set `GEMINI_FALLBACK_MODEL` in `.env` for automatic fallback after transient `503` high-demand retries.)*

### 4. Build the Chrome extension

```bash
npm run build
```

This validates `manifest.json`, copies only extension files into `dist/`, syntax-checks every JS file, and runs a secret scan against `dist/`.

### 5. Load the extension in Chrome

1. Open `chrome://extensions` in Google Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select the built `dist/` directory inside `whatsapp-ai-formal-reply/`.
5. (Optional) Pin **WhatsApp AI Formal Reply** to the Chrome toolbar.
6. Open the extension's **Settings & AI Configuration** page, confirm the backend URL (`http://127.0.0.1:8787`), and click **Test Backend Connection**.
7. Open `https://web.whatsapp.com`, select a conversation, pick a reply style, and click **Generate Formal Reply**.

## Android & Mobile Setup (Installable PWA)

The backend server also hosts a mobile-first **Progressive Web App (PWA)** at `/` with **Android Web Share Target** support — no sideloading, no API keys on the phone, and works directly alongside the native WhatsApp app:

1. **Deploy the backend once over HTTPS** (e.g., Render Blueprint via `render.yaml`, Railway, Fly.io, or Cloud Run) with your `GEMINI_API_KEY` (or another provider key) set in the host's environment variables. Note the auto-generated `BACKEND_AUTH_TOKEN`.
2. **Open your HTTPS URL in Chrome on Android** (or Safari on iPhone).
3. Tap **Install** (or Chrome menu **⋮ → Add to Home screen / Install app**).
4. Use it in either of two ways:
   - **Share Sheet (fastest):** In WhatsApp, select the message → **Share → Formal Reply** (the incoming message pre-fills automatically).
   - **Copy & Paste:** Copy the message → open **Formal Reply** → tap **Paste**.
5. Pick one of the 7 reply styles → tap **Generate Formal Reply** → tap **Copy Reply** → tap **Open WhatsApp** and paste/send manually.
6. *(Remote server only)* Open **Backend Access Token** once and paste your server's `BACKEND_AUTH_TOKEN` (never your AI API key).

## Running Tests

```bash
npm run validate:manifest   # Validate MV3 manifest & least-privilege permissions
npm run build               # Build & secret-scan dist/
npm run scan:secrets        # Scan repository for accidental API keys
npm test                    # Run 62 Vitest unit & integration tests
npm run test:e2e            # Run 11 Playwright real-Chrome MV3 E2E tests
npm run test:all            # Run everything above
```

See [docs/TESTING.md](docs/TESTING.md) for the complete test matrix and results.

## Privacy & Security

See [docs/PRIVACY.md](docs/PRIVACY.md). Highlights:
- Reads only the active WhatsApp Web chat **on explicit click**.
- Sends anonymized `{ role, text }` turns only (no contact names, phone numbers, JIDs, quotes, or timestamps).
- Zero API keys in frontend code or Chrome storage.
- Zero message contents in logs or persistent storage.
- Zero automatic message sending; unsent drafts are protected by confirmation.

## Screenshots

Automated E2E verification generates screenshots in `test-results/` (excluded from Git via `.gitignore`) when you run `npm run test:e2e`:
- `test-results/e2e-floating-panel-dark.png` — Floating reply assistant in dark theme over the mock WhatsApp Web fixture
- `test-results/e2e-floating-panel-light.png` — Floating reply assistant in light theme after editing the generated reply
- `test-results/e2e-popup.png` — Toolbar popup with WhatsApp Web and backend health indicators
- `test-results/e2e-settings.png` — Full Settings & AI Configuration page with live connection check

## Known Limitations

- WhatsApp Web periodically changes its internal DOM structure; selectors include resilient fallbacks, but future WhatsApp Web redesigns may require selector updates.
- Automated E2E tests run against a realistic local mock WhatsApp Web fixture (`tests/fixtures/whatsapp-mock.html`) and a mocked provider so no personal account data or paid API credentials are required.
- Live WhatsApp Web DOM behavior and live third-party AI provider responses should be verified manually with your own backend `.env` credentials before heavy daily use.
- Remote backend deployments must use **HTTPS** (non-local `http://` URLs are rejected by design) and should set `BACKEND_AUTH_TOKEN` and a pinned `ALLOWED_ORIGINS` extension ID.

## License

MIT
