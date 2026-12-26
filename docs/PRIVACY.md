# Privacy & Security Policy

This document describes the concrete technical privacy and security protections implemented in **WhatsApp AI Formal Reply Assistant**.

## Core Privacy Commitments

1. **Active Conversation / Open Thread Only**
   The content scripts execute strictly on `https://web.whatsapp.com/*` and `https://mail.google.com/*`. On WhatsApp Web, only the active chat pane (`#main`) is inspected; on Gmail, only the currently open email thread is inspected. Chat lists, inbox lists, and inactive threads are never scanned.

2. **Explicit On-Demand Reading Only**
   No message or email text is read or transmitted on page load, thread switch, or incoming message arrival. The `MutationObserver` (and Gmail `hashchange` listener) checks only whether the conversation/thread ID changed (to clear stale drafts) and whether the floating panel remains mounted. Extraction runs **only** inside the click handler for **Generate** or **Regenerate**.

3. **Minimal, Anonymized Context Transmission**
   - Messages are stripped down to `{ role: "incoming" | "outgoing", text }` and capped to the latest `N` turns (default `20`, maximum `50`).
   - Contact names, phone numbers, JIDs, email addresses (used only locally on Gmail to detect outgoing vs incoming), avatars, timestamps, quotes, email signatures, and read receipts are **not** transmitted to the AI provider.
   - On **Gmail**, the open thread `subject` (control characters stripped, max `200` chars) is included inside `<subject>...</subject>` to provide email reply context.

4. **No Persistent Message Storage**
   Neither the extension (`chrome.storage.local`) nor the backend stores conversation text, email subjects, or generated replies. Only user preferences (theme, default style, message limit, backend URL, optional `backendAuthToken`, provider preference, model override, timeout, default custom instructions, panel collapsed state, and WhatsApp auto-send toggle) are stored locally in `chrome.storage.local`.

5. **Content-Script Trust Boundary & Token Isolation**
   When a content script (`sender.tab` present) calls the MV3 service worker:
   - `backendAuthToken` is redacted from `GET_SETTINGS` (replaced with boolean `hasBackendAuthToken`).
   - `SAVE_SETTINGS` allows only UI keys (`theme`, `autoSendOnGenerate`, `panelCollapsedByDefault`) and rejects edits to `backendUrl`, `backendAuthToken`, or provider settings.
   - Only privileged extension pages (`popup`, `options`) can view or modify `backendUrl` and `backendAuthToken`.

6. **Immediate Memory Clearing & Cross-Chat Race Protection**
   - Temporary message arrays and prompt strings are cleared inside `finally` blocks in `content.js`, `gmail-content.js`, `service-worker.js`, and `backend/routes/reply.js`.
   - In-flight `conversationId` / thread ID checks discard replies if you switched chats or threads during generation, and WhatsApp auto-send re-verifies both conversation ID and `isGroupConversation()` right before clicking Send.

7. **No Unrelated Browsing Data**
   The manifest omits `tabs`, `history`, `cookies`, `bookmarks`, `clipboardRead`, `webRequest`, `<all_urls>`, and `http://*/*`. The popup queries active tabs strictly for `https://web.whatsapp.com/*` and `https://mail.google.com/*`.

8. **No AI API Keys in Frontend Code**
   Provider API keys (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `CUSTOM_AI_API_KEY`) live exclusively in backend environment variables (`.env`, excluded by `.gitignore`, or host secret storage). The optional `backendAuthToken` stored in `chrome.storage.local` is strictly a shared access token for authenticating your extension to your own remote backend — never an LLM provider key.

9. **Zero Message Content in Logs**
   - Extension source files contain no `console.log`/`info`/`debug`/`warn`/`error` statements.
   - The backend structured logger emits strictly operational fields: timestamp, HTTP method, route path, status code, duration (ms), integer message count, style ID, provider name, and error code. Message text, email subjects, replies, contact names, and custom instructions are never logged.

10. **Manual Send by Default (Optional One-Click Direct Send on WhatsApp Only)**
    By default (`autoSendOnGenerate: false`), the extension never sends messages automatically. If you explicitly toggle **Auto-send on Generate (direct chats only)** in the WhatsApp floating panel or Settings, clicking **Generate & Send** generates a reply, inserts it, verifies the composer text, re-checks the conversation ID and group status after the editor settle delay, and clicks Send once. Auto-send remains strictly **disabled** for group chats (`@g.us`, multi-author headers, participant subtitles), whenever an unsent draft exists, on **Regenerate**, and across all of **Gmail** (which is always manual-send).

11. **What Leaves Your Computer**
    When you click **Generate** (or **Regenerate**):
    - Anonymized latest turns (plus Gmail `subject` on Gmail) and optional custom instructions are sent to your configured backend URL (default `http://127.0.0.1:8787`).
    - If using **OpenAI**, **Google Gemini**, **Anthropic**, or a **Custom remote provider**, that backend forwards the formatted prompt under that provider's API privacy policy.
    - If using **Ollama** locally, inference stays on your machine.

## Security Hardening Controls

| Control | Implementation |
| --- | --- |
| Least-privilege MV3 manifest | `permissions: ["storage", "activeTab"]`; host permissions for `web.whatsapp.com`, `mail.google.com`, and loopback only; optional host permission restricted to `https://*/*` (no `http://*/*`). |
| Strict CSP | `script-src 'self'; object-src 'self'; base-uri 'self'` (no `unsafe-eval`, no `unsafe-inline`). |
| Transport security | `normalizeBackendUrl()` rejects non-local `http://` URLs; loopback accepts `localhost`, `127.0.0.1`, `::1`, and `[::1]`. |
| Internal trust boundary | Service worker checks `sender.id === chrome.runtime.id`, redacts `backendAuthToken` and allowlists `SAVE_SETTINGS` when `sender.tab` is set, and enforces `userInitiated === true`. |
| CORS allowlist | Boundary-safe `matchesOrigin()` rejects host-suffix bypasses (`https://example.com*` will not match `https://example.com.evil.com`); untrusted origins return `403`. |
| Optional backend auth | `BACKEND_AUTH_TOKEN` checked via case-insensitive `Bearer ` scheme, SHA-256 hashing of both sides, and `crypto.timingSafeEqual` (eliminates length side-channel). |
| Input validation & caps | Validates JSON object schema, roles, styles, model override regex (`/^[a-zA-Z0-9._:/-]{1,100}$/`), max body size (`413` with `req.destroy()`), max messages (`50`), per-message chars (`1500`), total chars (`16000`), and instruction chars (`500`). |
| Fixed-origin URL parsing | Backend parses `req.url` against fixed origin `http://localhost` rather than untrusted `req.headers.host`. |
| Rate limiting | Sliding-window limiter returning `429` with `Retry-After`. Honors `X-Forwarded-For` first hop **only** when `TRUST_PROXY=true`. |
| Secret redaction | Provider error handler strips API keys and `sk-*` / `AIza*` patterns before returning sanitized messages. |
| Prompt injection mitigation | Strips CR/LF control characters from Gmail `subject` and escapes `<subject>`, `<conversation>`, and `<user_instructions>` XML delimiter tags (including closing/attribute/unclosed variants) inside untrusted text before prompt assembly. |
| Production startup warnings | Logs explicit warnings when `NODE_ENV=production` and `HOST=0.0.0.0` with empty `BACKEND_AUTH_TOKEN` or wildcard `ALLOWED_ORIGINS`. |
| Automated secret scanning | `scripts/scan-secrets.mjs` uses `execFileSync`, scans source/config/Dockerfile/scripts (skipping local untracked `.env` in workspace scans while blocking staged `.env` files in `--staged`), and scans `dist/` on every build. |
