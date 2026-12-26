# WhatsApp AI Formal Reply Assistant

A privacy-first **Manifest V3 Chrome Extension** with a configurable multi-provider Node.js AI backend that reads the active **WhatsApp Web** conversation or open **Gmail** thread **only when you click Generate** and drafts context-aware professional replies directly into your message composer—**manual send by default**, with optional direct-chat auto-send on WhatsApp Web only.

## Features

- **On-Demand Active Chat & Email Reading:** Uses visible DOM only on `https://web.whatsapp.com/*` and `https://mail.google.com/*`. Never uses unofficial WhatsApp APIs, Google OAuth, or background scraping.
- **Gmail Reply Email Generation:** Reads the open Gmail thread (stripping quoted trails and signatures), includes thread subject context (control characters stripped, XML delimiters escaped), drafts polished email replies with all 7 styles, inserts safely into Gmail's compose box (with draft protection and single-insert logic), and clears stale drafts on thread switch.
- **Smart Message Extraction:** Identifies incoming and outgoing messages in chronological order, extracts the latest 20 relevant text messages (configurable 1–50), strips quotes/timestamps/reaction pills/deleted notices/media-only bubbles, deduplicates messages, and preserves emojis.
- **7 Professional Reply Styles:**
  1. **Highly Formal**
  2. **Professional**
  3. **Polite and Respectful**
  4. **Short and Direct**
  5. **Friendly Professional**
  6. **Apologetic**
  7. **Request / Follow-up**
- **Custom Instructions:** Optionally guide the tone or details (e.g., *"Mention I will share the report by Friday"*). Clearing the field per reply sends `""` instead of silently reverting to your saved default.
- **Multi-Provider AI Backend:** Supports **OpenAI**, **Google Gemini** (with optional `GEMINI_FALLBACK_MODEL` failover on transient `503`/timeout errors), **Anthropic Claude**, **Ollama** (local private LLM), and any **Custom OpenAI-compatible** endpoint.
- **Shadow DOM Floating Panel:** Modern, unobtrusive UI isolated from WhatsApp Web and Gmail styles with **Light** and **Dark** themes, channel-aware accessibility labels, collapsible compact pill button, inline reply editor with live character count, Regenerate (enabled after a reply exists), Copy, Insert, loading spinner, error banner, and dynamic privacy badge.
- **Draft Protection & Manual Send by Default (Optional One-Click Direct Send):** Detects existing unsent text in the composer and asks whether to **Replace**, **Append**, or **Cancel** before touching your draft. Verifies text insertion and defaults to manual send. On WhatsApp Web, you can optionally opt into **Auto-send on Generate (direct chats only)** — clicking **Generate & Send** skips group chats (`@g.us`, multi-author bubbles, participant subtitles), skips unsent drafts, and re-verifies the active chat ID and group status right before sending. **Gmail** and **Regenerate** always remain manual-send.
- **Conversation & Thread Switch Safety:** Automatically clears stale generated replies when you switch chats/threads and discards any in-flight AI response if the conversation changed while generating.
- **Popup & Settings Pages:** Quick status popup scoped strictly to `https://web.whatsapp.com/*` and `https://mail.google.com/*`, plus a full Settings & AI Configuration page with live **Test Backend Connection**.
- **Strict Privacy & Security:** Zero AI API keys in frontend code, content-script trust boundary (`sender.tab` redacts `backendAuthToken` and allowlists `SAVE_SETTINGS`), no persistent message storage, no message content in logs, HTTPS enforced for remote backends, boundary-safe CORS allowlist, SHA-256 + `crypto.timingSafeEqual` Bearer token check, payload size caps (`413`), rate limiting (with configurable `TRUST_PROXY`), prompt-delimiter escaping, and strict `model` override validation.

## Technology Stack

- **Extension:** Chrome Manifest V3, Vanilla JavaScript (UMD dual-mode modules), Shadow DOM, CSS Custom Properties
- **Backend:** Node.js 20+ (zero runtime dependencies — built-in `node:http`, `fetch`, `AbortController`, `node:crypto`), Docker (`node:22-alpine`), Render Blueprint
- **Testing & CI:** Vitest, `jsdom`, `playwright-core` (real Chrome MV3 E2E testing), GitHub Actions CI, Dependabot

## Project Structure

```text
whatsapp-ai-formal-reply/
├── .editorconfig                   # Consistent editor formatting rules
├── .env.example                    # Placeholder backend env configuration
├── .gitignore                      # Ignores .env, node_modules, dist, test-results
├── .github/
│   ├── workflows/ci.yml            # Validate, build, secret scan, test & Docker build
│   ├── dependabot.yml              # Weekly npm, docker & github-actions updates
│   ├── pull_request_template.md
│   └── ISSUE_TEMPLATE/             # Bug report & feature request templates
├── CONTRIBUTING.md                 # Contribution guidelines & security checklist
├── SECURITY.md                     # Vulnerability reporting & hardening guide
├── LICENSE                         # MIT License
├── Dockerfile                      # Production container (node:22-alpine, non-root)
├── render.yaml                     # Render Blueprint deployment config
├── manifest.json                   # MV3 extension manifest (least privilege)
├── package.json                    # Root scripts & test dependencies
├── vitest.config.js                # Vitest test runner configuration
├── scripts/
│   ├── autostart.mjs               # Silent background auto-start (Win/macOS/Linux)
│   ├── build.mjs                   # Builds dist/, syntax-checks & secret-scans
│   ├── generate-icons.mjs          # Generates 16/32/48/128 PNG icons
│   ├── validate-manifest.mjs       # Validates MV3 manifest & host permissions
│   └── scan-secrets.mjs            # Scans repo / staged files / dist for secrets
├── extension/
│   ├── background/
│   │   └── service-worker.js       # MV3 router, sender.tab boundary, backend client
│   ├── content/
│   │   ├── whatsapp-reader.js      # Active WA chat detection, group check & DOM reader
│   │   ├── whatsapp-input.js       # Draft-safe WA insert + opt-in direct-chat send
│   │   ├── content.js              # WA orchestrator & race-condition guards
│   │   ├── gmail-reader.js         # Open Gmail thread reader & switch observer
│   │   ├── gmail-input.js          # Draft-safe Gmail insert (manual send only)
│   │   ├── gmail-content.js        # Gmail orchestrator & in-flight/switch guards
│   │   ├── floating-panel.js       # Shared Shadow DOM floating UI (light/dark themes)
│   │   └── styles.css              # Minimal host container positioning
│   ├── popup/
│   │   └── popup.html / .js / .css # Toolbar popup (WhatsApp Web & Gmail)
│   ├── options/
│   │   └── settings.html / .js / .css # Settings & AI configuration page
│   └── assets/                     # Extension PNG icons (16/32/48/128)
├── backend/
│   ├── package.json
│   ├── server.js                   # HTTP server entrypoint
│   ├── app.js                      # Testable createApp() server factory
│   ├── config.js                   # Safe .env loader, TRUST_PROXY & warnings
│   ├── middleware/security.js      # CORS, headers, SHA-256 auth, rate limit, logger
│   ├── routes/                     # /api/health, /api/styles, /api/generate-reply
│   └── services/
│       ├── prompt-builder.js       # 7 styles, WA/Gmail rules, delimiter escaping
│       └── providers/              # OpenAI, Gemini, Anthropic, Ollama, Custom
├── tests/
│   ├── fixtures/                   # Mock WhatsApp Web & Gmail DOMs + conversations
│   ├── unit/                       # Categories A–E + Gmail unit tests (73 tests)
│   ├── integration/                # Backend API HTTP integration tests (10 tests)
│   └── e2e/                        # Playwright real-Chrome MV3 E2E runner (13 tests)
└── docs/
    ├── ARCHITECTURE.md             # System design, trust boundaries & data flow
    ├── API.md                      # HTTP endpoints, schemas, limits & error codes
    ├── DEPLOYMENT.md               # Local auto-start, Docker & Render deployment
    ├── TESTING.md                  # Test matrix & verification report
    └── PRIVACY.md                  # Privacy commitments & security hardening controls
```

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — System design, trust boundaries, and on-demand data flow
- [docs/API.md](docs/API.md) — Backend endpoints, headers, request/response schemas, limits, and error codes
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — Local auto-start, Docker, Render Blueprint, `TRUST_PROXY`, TLS, and token rotation
- [docs/TESTING.md](docs/TESTING.md) — Test matrix and verification summary
- [docs/PRIVACY.md](docs/PRIVACY.md) — Concrete privacy commitments and security controls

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
| `gemini` | `GEMINI_API_KEY` | `gemini-3.5-flash-lite` *(fallback: `gemini-3.1-flash-lite`; set `GEMINI_FALLBACK_MODEL=` empty to disable)* |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-3-5-haiku-latest` |
| `ollama` | `OLLAMA_BASE_URL` (no API key needed) | `llama3.2` |
| `custom` | `CUSTOM_AI_BASE_URL`, `CUSTOM_AI_MODEL` (optional `CUSTOM_AI_API_KEY`) | *(configured via env)* |

### 3. Start the backend server

**Quick manual start:**
```bash
npm run start:backend
```

By default it listens on `http://127.0.0.1:8787`. Verify health:

```bash
curl http://127.0.0.1:8787/api/health
```

**Silent background auto-start or cloud deployment:**
- **Local auto-start:** `npm run autostart:install` (`status` / `uninstall` supported on Windows, macOS, and Linux).
- **Docker / Render Blueprint:** See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for `Dockerfile` and `render.yaml` instructions, pinning `ALLOWED_ORIGINS`, setting `BACKEND_AUTH_TOKEN`, `TRUST_PROXY`, and handling Render free-tier cold starts.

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
7. Open `https://web.whatsapp.com` (select a chat) **or** `https://mail.google.com` (open an email thread), pick a reply style, and click **Generate Formal Reply** / **Generate Reply Email**. For Gmail, click **Reply** in Gmail first before clicking **Insert into Gmail**.

## Running Tests

```bash
npm run validate:manifest   # Validate MV3 manifest & least-privilege permissions
npm run build               # Build & secret-scan dist/
npm run scan:secrets        # Scan repository for accidental API keys
npm test                    # Run 83 Vitest unit & integration tests
npm run test:e2e            # Run 13 Playwright real-Chrome MV3 E2E tests
npm run test:all            # Run everything above
```

See [docs/TESTING.md](docs/TESTING.md) for the complete test matrix and results.

## Privacy & Security

See [docs/PRIVACY.md](docs/PRIVACY.md) and [SECURITY.md](SECURITY.md). Highlights:
- Reads only the active WhatsApp Web chat or open Gmail thread **on explicit click**.
- Sends anonymized `{ role, text }` turns only (plus Gmail thread `subject` on Gmail).
- Zero AI API keys in frontend code or Chrome storage; `backendAuthToken` is redacted from content scripts.
- Zero message contents in logs or persistent storage.
- Manual send by default; optional WhatsApp direct-chat auto-send skips groups and unsent drafts, and Gmail is always manual-send.

## Screenshots

Screenshots are **not** committed to the repository (`test-results/` is excluded via `.gitignore`). Running `npm run test:e2e` locally generates fresh screenshots under `test-results/`:
- `test-results/e2e-floating-panel-dark.png` — Floating reply assistant in dark theme over the mock WhatsApp Web fixture
- `test-results/e2e-floating-panel-light.png` — Floating reply assistant in light theme after editing the generated reply
- `test-results/e2e-gmail-dark.png` — Floating email assistant over the mock Gmail thread fixture
- `test-results/e2e-popup.png` — Toolbar popup with site and backend health indicators
- `test-results/e2e-settings.png` — Full Settings & AI Configuration page with live connection check

## Known Limitations

- WhatsApp Web and Gmail periodically change their internal DOM structure; selectors include resilient fallbacks, but future redesigns may require selector updates.
- Automated E2E tests run against local mock fixtures (`tests/fixtures/whatsapp-mock.html`, `tests/fixtures/gmail-mock.html`) and a mocked provider so no personal account data or paid API credentials are required.
- Live WhatsApp Web / Gmail DOM behavior and live third-party AI provider responses should be verified manually with your own backend `.env` credentials before heavy daily use.
- Remote backend deployments must use **HTTPS** (non-local `http://` URLs are rejected by design) and should set `BACKEND_AUTH_TOKEN` and a pinned `ALLOWED_ORIGINS` extension ID.

## License

Licensed under the [MIT License](LICENSE).
