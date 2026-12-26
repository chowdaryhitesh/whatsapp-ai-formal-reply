'use strict';

const http = require('node:http');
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
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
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

      let clientKey = req.socket?.remoteAddress || 'local';
      if (config.trustProxy) {
        const forwarded = req.headers['x-forwarded-for'];
        if (typeof forwarded === 'string' && forwarded.trim()) {
          clientKey = forwarded.split(',')[0].trim();
        }
      }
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
