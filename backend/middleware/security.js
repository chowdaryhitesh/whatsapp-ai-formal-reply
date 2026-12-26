'use strict';

const crypto = require('node:crypto');

function matchesOrigin(origin, allowedPatterns) {
  if (!origin) return true; // Non-browser local health checks / curl
  for (const pattern of allowedPatterns || []) {
    if (pattern === '*') return true;
    if (pattern === origin) return true;
    if (pattern.endsWith('*')) {
      const prefix = pattern.slice(0, -1);
      if (origin.startsWith(prefix)) return true;
    }
  }
  return false;
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'");
}

function isSameOrigin(origin, hostHeader) {
  if (!origin || !hostHeader) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host.toLowerCase() === String(hostHeader).toLowerCase();
  } catch {
    return false;
  }
}

function applyCors(req, res, allowedOrigins) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (isSameOrigin(origin, req.headers.host)) {
    return true;
  }
  if (!matchesOrigin(origin, allowedOrigins)) {
    return false;
  }
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '600');
  return true;
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(body));
  res.end(body);
}

function checkAuthToken(req, expectedToken) {
  if (!expectedToken) return true;
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return false;
  const provided = auth.slice('Bearer '.length).trim();
  const a = Buffer.from(provided);
  const b = Buffer.from(expectedToken);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function createRateLimiter({ windowMs, maxRequests }) {
  const buckets = new Map();

  return function checkLimit(clientKey) {
    const now = Date.now();
    const key = clientKey || 'local';
    let entry = buckets.get(key);
    if (!entry || now - entry.windowStart >= windowMs) {
      entry = { windowStart: now, count: 0 };
      buckets.set(key, entry);
    }
    entry.count += 1;

    // Periodic cleanup to avoid unbounded map growth.
    if (buckets.size > 500) {
      for (const [k, v] of buckets) {
        if (now - v.windowStart >= windowMs) buckets.delete(k);
      }
    }

    const allowed = entry.count <= maxRequests;
    const retryAfterSec = allowed ? 0 : Math.ceil((entry.windowStart + windowMs - now) / 1000);
    return { allowed, retryAfterSec };
  };
}

function readJsonBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
        aborted = true;
        const err = new Error('Request payload exceeds maximum allowed size.');
        err.code = 'PAYLOAD_TOO_LARGE';
        err.statusCode = 413;
        reject(err);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      const raw = Buffer.concat(chunks).toString('utf8');
      chunks.length = 0;
      if (!raw.trim()) {
        const err = new Error('Request body must be valid JSON.');
        err.code = 'INVALID_JSON';
        err.statusCode = 400;
        reject(err);
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('Request body must be a JSON object.');
          err.code = 'INVALID_BODY';
          err.statusCode = 400;
          reject(err);
          return;
        }
        resolve(parsed);
      } catch {
        const err = new Error('Request body contains malformed JSON.');
        err.code = 'INVALID_JSON';
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', () => {
      if (aborted) return;
      const err = new Error('Failed to read request body.');
      err.code = 'READ_ERROR';
      err.statusCode = 400;
      reject(err);
    });
  });
}

function defaultLogger(event) {
  // Privacy guarantee: log strictly non-sensitive operational metadata — never message text or replies.
  const safe = {
    ts: new Date().toISOString(),
    method: event.method,
    path: event.path,
    status: event.status,
    durationMs: event.durationMs,
  };
  if (typeof event.messageCount === 'number') safe.messageCount = event.messageCount;
  if (event.style) safe.style = event.style;
  if (event.provider) safe.provider = event.provider;
  if (event.errorCode) safe.errorCode = event.errorCode;
  process.stdout.write(`${JSON.stringify(safe)}\n`);
}

module.exports = {
  matchesOrigin,
  setSecurityHeaders,
  applyCors,
  sendJson,
  checkAuthToken,
  createRateLimiter,
  readJsonBody,
  defaultLogger,
};
