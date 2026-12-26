'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { loadConfig } = require('./config');
const {
  setSecurityHeaders,
  applyCors,
  sendJson,
  checkAuthToken,
  createRateLimiter,
  defaultLogger,
} = require('./middleware/security');
const { handleHealth } = require('./routes/health');
const { handleStyles } = require('./routes/styles');
const { handleGenerateReply } = require('./routes/reply');

const PUBLIC_DIR = path.resolve(__dirname, 'public');
const PWA_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; " +
  "img-src 'self' data:; manifest-src 'self'; worker-src 'self'; base-uri 'self'";

// Strict static route allowlist prevents any path-traversal access outside backend/public/.
const STATIC_ROUTES = new Map([
  ['/', { file: 'index.html', contentType: 'text/html; charset=utf-8', csp: PWA_CSP, cache: 'no-store' }],
  ['/index.html', { file: 'index.html', contentType: 'text/html; charset=utf-8', csp: PWA_CSP, cache: 'no-store' }],
  ['/styles.css', { file: 'styles.css', contentType: 'text/css; charset=utf-8', csp: PWA_CSP, cache: 'public, max-age=300' }],
  ['/app.js', { file: 'app.js', contentType: 'application/javascript; charset=utf-8', csp: PWA_CSP, cache: 'public, max-age=300' }],
  ['/manifest.webmanifest', { file: 'manifest.webmanifest', contentType: 'application/manifest+json; charset=utf-8', csp: PWA_CSP, cache: 'public, max-age=300' }],
  ['/sw.js', { file: 'sw.js', contentType: 'application/javascript; charset=utf-8', csp: PWA_CSP, cache: 'no-cache' }],
  ['/icons/icon-192.png', { file: path.join('icons', 'icon-192.png'), contentType: 'image/png', csp: PWA_CSP, cache: 'public, max-age=86400' }],
  ['/icons/icon-512.png', { file: path.join('icons', 'icon-512.png'), contentType: 'image/png', csp: PWA_CSP, cache: 'public, max-age=86400' }],
]);

function serveStaticAsset(res, routeSpec) {
  const fullPath = path.join(PUBLIC_DIR, routeSpec.file);
  if (!fs.existsSync(fullPath)) return false;
  const body = fs.readFileSync(fullPath);
  res.statusCode = 200;
  res.setHeader('Content-Type', routeSpec.contentType);
  res.setHeader('Content-Length', body.length);
  res.setHeader('Content-Security-Policy', routeSpec.csp);
  res.setHeader('Cache-Control', routeSpec.cache);
  res.end(body);
  return true;
}

function createApp(options = {}) {
  const config = options.config || loadConfig(options);
  const logger = options.logger || defaultLogger;
  const checkLimit = createRateLimiter({
    windowMs: config.limits.rateLimitWindowMs,
    maxRequests: config.limits.rateLimitMaxRequests,
  });

  const server = http.createServer(async (req, res) => {
    const startedAt = Date.now();
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`).pathname;
    } catch {
      pathname = '/';
    }

    setSecurityHeaders(res);

    const corsAllowed = applyCors(req, res, config.allowedOrigins);
    if (!corsAllowed) {
      sendJson(res, 403, { ok: false, error: 'Origin not allowed.', code: 'CORS_FORBIDDEN' });
      logger({ method: req.method, path: pathname, status: 403, durationMs: Date.now() - startedAt, errorCode: 'CORS_FORBIDDEN' });
      return;
    }

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    if (req.method === 'GET' && STATIC_ROUTES.has(pathname)) {
      const served = serveStaticAsset(res, STATIC_ROUTES.get(pathname));
      if (served) {
        logger({ method: req.method, path: pathname, status: 200, durationMs: Date.now() - startedAt });
        return;
      }
    }

    if (req.method === 'GET' && pathname === '/api/health') {
      handleHealth(req, res, config);
      logger({ method: req.method, path: pathname, status: 200, durationMs: Date.now() - startedAt });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/styles') {
      handleStyles(req, res);
      logger({ method: req.method, path: pathname, status: 200, durationMs: Date.now() - startedAt });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/generate-reply') {
      if (!checkAuthToken(req, config.authToken)) {
        sendJson(res, 401, { ok: false, error: 'Unauthorized request.', code: 'UNAUTHORIZED' });
        logger({ method: req.method, path: pathname, status: 401, durationMs: Date.now() - startedAt, errorCode: 'UNAUTHORIZED' });
        return;
      }

      const clientKey = req.socket?.remoteAddress || 'local';
      const limit = checkLimit(clientKey);
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec));
        sendJson(res, 429, { ok: false, error: 'Too many requests. Please wait a moment and try again.', code: 'RATE_LIMITED' });
        logger({ method: req.method, path: pathname, status: 429, durationMs: Date.now() - startedAt, errorCode: 'RATE_LIMITED' });
        return;
      }

      const meta = await handleGenerateReply(req, res, config, {
        fetchImpl: options.fetchImpl,
        providerFactory: options.providerFactory,
      });
      logger({
        method: req.method,
        path: pathname,
        status: meta.status,
        durationMs: Date.now() - startedAt,
        messageCount: meta.messageCount,
        style: meta.style,
        provider: meta.provider,
        errorCode: meta.errorCode,
      });
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Route not found.', code: 'NOT_FOUND' });
    logger({ method: req.method, path: pathname, status: 404, durationMs: Date.now() - startedAt, errorCode: 'NOT_FOUND' });
  });

  return { server, config };
}

module.exports = { createApp };
