# Deployment Guide

You can run the backend strictly on `127.0.0.1` (recommended for maximum privacy) or deploy it once as a lightweight Docker container behind HTTPS so any device running your extension can use it without starting a local server.

## Option 1: Local Silent Auto-Start

```bash
cp .env.example .env       # configure AI_PROVIDER and API key (or Ollama)
npm run autostart:install  # starts hidden now & on every login (Windows/macOS/Linux)
npm run autostart:status
```

Uninstall anytime with `npm run autostart:uninstall`.

## Option 2: Docker (Self-Hosted)

The included `Dockerfile` uses `node:22-alpine`, runs as the non-root `node` user, copies only `backend/`, and configures a `/api/health` container health check.

```bash
docker build -t whatsapp-ai-formal-reply-backend .
docker run -d \
  --name waai-backend \
  -p 127.0.0.1:8787:8787 \
  -e NODE_ENV=production \
  -e HOST=0.0.0.0 \
  -e AI_PROVIDER=gemini \
  -e GEMINI_API_KEY="your-real-key" \
  -e BACKEND_AUTH_TOKEN="$(openssl rand -hex 32)" \
  -e ALLOWED_ORIGINS="chrome-extension://<your-extension-id>" \
  whatsapp-ai-formal-reply-backend
```

Put a TLS-terminating reverse proxy (Caddy, Nginx, Cloudflare Tunnel, etc.) in front of port `8787` and set `TRUST_PROXY=true` so rate limiting keys off the client's `X-Forwarded-For` first hop rather than the proxy IP.

## Option 3: Render Blueprint (`render.yaml`)

1. Push/connect the repository to Render as a Blueprint (`render.yaml`).
2. Supply your provider API key (`GEMINI_API_KEY` is marked `sync: false`).
3. Render auto-generates `BACKEND_AUTH_TOKEN` and sets `TRUST_PROXY=true`.
4. **Pin `ALLOWED_ORIGINS`:** After loading the extension in Chrome (`chrome://extensions`), copy your 32-character Extension ID and update `ALLOWED_ORIGINS` in Render from `chrome-extension://*` to:
   ```text
   chrome-extension://<your-32-char-extension-id>
   ```
5. In the extension's **Settings & AI Configuration** page, enter your `https://<service>.onrender.com` URL and the generated `BACKEND_AUTH_TOKEN`, then click **Test Backend Connection**.

### Cold Starts on Render Free Tier

Render's `free` plan spins down web services after inactivity. The first request after idle may take **30–60 seconds** (exceeding the default `25000` ms extension timeout). Either:
- Increase **Request Timeout** in extension Settings (up to `60000` ms), or
- Retry once after the service wakes up, or upgrade to an always-on instance plan.

## Production Security Checklist

- **HTTPS only:** The extension rejects non-local `http://` URLs (`localhost`, `127.0.0.1`, `::1` / `[::1]` only).
- **Required token:** Always set a strong random `BACKEND_AUTH_TOKEN` when `HOST=0.0.0.0` in production. The backend logs a startup warning if `NODE_ENV=production` and `HOST=0.0.0.0` with an empty token or wildcard `ALLOWED_ORIGINS`.
- **Token rotation:** To rotate `BACKEND_AUTH_TOKEN`, update the env var on the host, redeploy, and paste the new token into extension Settings. Note: content scripts cannot read or modify `backendAuthToken`.
- **Trust proxy:** Keep `TRUST_PROXY=false` when exposed directly without a reverse proxy so callers cannot spoof `X-Forwarded-For` to bypass rate limits.
- **Disabling Gemini fallback:** Set `GEMINI_FALLBACK_MODEL=` (empty) if you strictly want calls routed only to `GEMINI_MODEL`.
