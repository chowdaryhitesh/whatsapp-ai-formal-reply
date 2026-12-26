# Security Policy

## Reporting a Vulnerability

If you discover a security or privacy vulnerability in **WhatsApp AI Formal Reply Assistant**, please **do not** open a public issue containing exploit details, credentials, or user data.

Instead, report it privately via GitHub Security Advisories (**Security -> Report a vulnerability** on the repository) with:
- A concise description of the issue and potential impact
- Reproduction steps or a minimal proof of concept
- Affected file paths or versions

We will acknowledge reports and coordinate remediation as promptly as possible.

## Supported Versions

Only the latest release on the default branch receives security fixes.

## Hardening Recommendations for Self-Hosters

- Keep the backend bound to `127.0.0.1` for local-only use.
- When deploying publicly (`NODE_ENV=production`, `HOST=0.0.0.0`):
  - Serve strictly over **HTTPS**.
  - Set a strong random `BACKEND_AUTH_TOKEN` and rotate it periodically.
  - Pin `ALLOWED_ORIGINS` to your exact Chrome extension ID (`chrome-extension://<id>`) instead of `chrome-extension://*`.
  - Set `TRUST_PROXY=true` only behind a reverse proxy you control (e.g., Render, Cloud Run, Nginx).
  - Never commit `.env` files or place provider API keys in extension storage.
