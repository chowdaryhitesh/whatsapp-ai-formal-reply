# Privacy & Security Policy

This document describes the concrete technical privacy and security protections implemented in **WhatsApp AI Formal Reply Assistant**.

## Core Privacy Commitments

1. **Active Conversation Only**
   The content script executes strictly on `https://web.whatsapp.com/*` and inspects only the currently active chat pane (`#main`). It does not scan your chat list or inactive conversations.

2. **Explicit On-Demand Reading Only**
   No message text is read or transmitted when you open WhatsApp Web, switch chats, or receive new messages. The `MutationObserver` checks only whether the conversation header switched (to clear stale draft replies) and whether the floating panel remains mounted. Message extraction runs **only** inside the click handler for **Generate Formal Reply** or **Regenerate**.

3. **Minimal, Anonymized Context Transmission**
   Before leaving the content script (and again in the service worker and backend validator), extracted messages are stripped down to `{ role: "incoming" | "outgoing", text }` and capped to the latest `N` messages (default `20`, maximum `50`). Contact names, phone numbers, JIDs, avatars, timestamps, quotes, and read receipts are **not** transmitted to the AI provider.

4. **No Persistent Message Storage**
   Neither the extension (`chrome.storage.local`) nor the backend database/filesystem stores conversation text or generated replies. Only user preferences (theme, default style, message limit, backend URL, provider preference, model override, timeout) are persisted locally in the browser.

5. **Immediate Memory Clearing**
   Temporary message arrays and prompt strings are explicitly cleared inside `finally` blocks in `content.js`, `service-worker.js`, and `backend/routes/reply.js` after each request completes or fails.

6. **No Unrelated Browsing Data**
   The extension manifest omits `tabs`, `history`, `cookies`, `bookmarks`, `clipboardRead`, `webRequest`, and `<all_urls>`. The popup queries tabs strictly with `{ active: true, currentWindow: true, url: 'https://web.whatsapp.com/*' }`.

7. **No Secrets in Frontend Code**
   API keys are never embedded in `extension/`, `dist/`, `manifest.json`, or Chrome storage. All AI provider credentials reside exclusively in backend environment variables (`.env`, excluded by `.gitignore`).

8. **Zero Message Content in Logs**
   - Extension source files contain no `console.log`/`info`/`debug`/`warn`/`error` statements.
   - The backend structured logger emits strictly operational fields: timestamp, HTTP method, route path, status code, duration (ms), integer message count, style ID, provider name, and error code. Message text, replies, contact names, and custom instructions are never logged.

9. **Manual Send by Default (Optional One-Click Direct Send on WhatsApp Only)**
   By default (`autoSendOnGenerate: false`), the extension never sends messages automatically — users review, edit, insert (with draft-overwrite protection), and press Send manually. If you explicitly toggle **Auto-send on Generate (direct chats only)** inside the WhatsApp floating panel or Settings, clicking **Generate & Send** reads the active direct chat, generates a reply, inserts it, verifies the composer text, and clicks Send once. Auto-send remains strictly **disabled** for group chats (`@g.us`, multi-author headers), whenever an unsent draft exists, on **Regenerate**, and across all of **Gmail** (which is always manual-send).

10. **What Leaves Your Computer**
    When you click **Generate Formal Reply** (or **Regenerate**):
    - The anonymized latest messages from the active chat and any optional custom instructions are sent to your configured backend URL (default: `http://127.0.0.1:8787`).
    - If your backend uses **OpenAI**, **Google Gemini**, **Anthropic**, or a **Custom remote provider**, that backend forwards the formatted prompt to the chosen provider under that provider's API privacy policy.
    - If you configure **Ollama**, inference runs locally on your machine and no conversation text leaves your computer.

## Security Hardening Controls

| Control | Implementation |
| --- | --- |
| Least-privilege MV3 manifest | `permissions: ["storage", "activeTab"]`; no broad host permissions; optional host permissions requested only if the user configures a remote HTTPS backend. |
| Strict CSP | `script-src 'self'; object-src 'self'; base-uri 'self'` (no `unsafe-eval`, no `unsafe-inline`). |
| Transport security | `normalizeBackendUrl()` rejects non-local `http://` URLs; remote backends must use `https://`. |
| Sender validation | Service worker verifies `sender.id === chrome.runtime.id` and `userInitiated === true` before calling the backend. |
| CORS allowlist | Backend validates `Origin` against `ALLOWED_ORIGINS` (supports `chrome-extension://*`) and returns `403` for untrusted origins. |
| Optional backend auth | Set `BACKEND_AUTH_TOKEN` when hosting remotely; validated using constant-time `crypto.timingSafeEqual`. |
| Input validation & caps | Enforces JSON object schema, valid role enums, valid style IDs, max body size (`413`), max messages (`50`), max per-message chars (`1500`), max total chars (`16000`), and max custom instruction chars (`500`). |
| Rate limiting | Sliding-window limiter returning `429` with `Retry-After`. |
| Secret redaction | Provider error handler strips API keys and `sk-*` / `AIza*` patterns before returning sanitized messages. |
| Prompt injection mitigation | Conversation transcript and custom instructions are wrapped in explicit `<conversation>` and `<user_instructions>` tags with strict grounding rules. |
| Automated secret scanning | `scripts/scan-secrets.mjs` checks `dist/` on every build and supports `--staged` scans before commits. |
