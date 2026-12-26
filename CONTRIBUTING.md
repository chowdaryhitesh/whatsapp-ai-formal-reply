# Contributing

Thank you for your interest in improving **WhatsApp AI Formal Reply Assistant**.

## Local Development Setup

1. Node.js 20+ (22 recommended) and npm.
2. Clone the repository and install dev/test dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env` for local backend testing (never commit `.env`).
4. Run the verification suite:
   ```bash
   npm run validate:manifest
   npm run build
   npm run scan:secrets
   npm test
   npm run test:e2e   # requires Chrome/Chromium/Edge installed locally
   ```

## Security & Privacy Rules for Pull Requests

- **Zero secrets in extension code:** API keys live strictly in backend environment variables.
- **Least privilege:** Do not add broad permissions (`tabs`, `history`, `cookies`, `<all_urls>`, `http://*/*`) to `manifest.json`.
- **On-demand DOM access only:** Never read messages inside `MutationObserver` callbacks or on page load.
- **Manual send by default:** Gmail must stay strictly manual-send. WhatsApp auto-send must remain opt-in, direct-chat only, and draft-safe.
- **No message content in logs:** Never log message text, email subjects, replies, or custom instructions in either extension or backend code.
- **Run secret scan on staged changes** before committing:
  ```bash
  node scripts/scan-secrets.mjs --staged
  ```

## Pull Request Process

1. Fork or create a focused branch from `main`.
2. Add or update unit/integration tests for your changes (use mocked providers and fixture DOMs; do not require live credentials).
3. Update relevant documentation (`README.md`, `docs/*.md`) when behavior, limits, or configuration changes.
4. Open a PR using the PR template and ensure CI passes.
