'use strict';

const fs = require('node:fs');
const path = require('node:path');

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    if (!/^[A-Z_][A-Z0-9_]*$/i.test(key)) continue;
    let value = line.slice(eqIdx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function loadEnvFiles() {
  const backendEnv = path.resolve(__dirname, '.env');
  const rootEnv = path.resolve(__dirname, '..', '.env');
  parseEnvFile(backendEnv);
  parseEnvFile(rootEnv);
}

function toPositiveInt(value, fallback, min, max) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function loadConfig(overrides = {}) {
  if (overrides.skipEnvFiles !== true) {
    loadEnvFiles();
  }
  const env = { ...process.env, ...(overrides.env || {}) };

  const allowedOriginsRaw = env.ALLOWED_ORIGINS || 'chrome-extension://*,http://localhost:8787,http://127.0.0.1:8787';
  const allowedOrigins = allowedOriginsRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const host = env.HOST || '127.0.0.1';
  const nodeEnv = env.NODE_ENV || 'development';
  const authToken = String(env.BACKEND_AUTH_TOKEN || '').trim();
  const trustProxy = String(env.TRUST_PROXY || '').trim().toLowerCase() === 'true';

  const hasGeminiFallback = Object.prototype.hasOwnProperty.call(env, 'GEMINI_FALLBACK_MODEL');
  const geminiFallbackModel = hasGeminiFallback
    ? String(env.GEMINI_FALLBACK_MODEL || '').trim()
    : 'gemini-3.1-flash-lite';

  if (nodeEnv === 'production' && host === '0.0.0.0') {
    const hasWildcardOrigin = allowedOrigins.some((o) => o === '*' || o === 'chrome-extension://*');
    if (!authToken) {
      console.warn(
        '[whatsapp-ai-formal-reply] SECURITY WARNING: NODE_ENV=production and HOST=0.0.0.0 with empty BACKEND_AUTH_TOKEN. ' +
        'Set BACKEND_AUTH_TOKEN before exposing this backend publicly.'
      );
    }
    if (hasWildcardOrigin) {
      console.warn(
        '[whatsapp-ai-formal-reply] SECURITY WARNING: NODE_ENV=production and HOST=0.0.0.0 with wildcard ALLOWED_ORIGINS. ' +
        'Pin ALLOWED_ORIGINS to your specific chrome-extension://<extension-id> in production.'
      );
    }
  }

  return {
    port: toPositiveInt(env.PORT, 8787, 1, 65535),
    host,
    nodeEnv,
    trustProxy,
    aiProvider: String(env.AI_PROVIDER || 'openai').trim().toLowerCase(),
    allowedOrigins,
    authToken,
    limits: {
      maxMessages: toPositiveInt(env.MAX_MESSAGES, 50, 1, 50),
      maxMessageChars: toPositiveInt(env.MAX_MESSAGE_CHARS, 1500, 100, 4000),
      maxTotalChars: toPositiveInt(env.MAX_TOTAL_CHARS, 16000, 500, 64000),
      maxCustomInstructionChars: toPositiveInt(env.MAX_CUSTOM_INSTRUCTION_CHARS, 500, 50, 1500),
      maxBodyBytes: toPositiveInt(env.MAX_BODY_BYTES, 65536, 1024, 262144),
      requestTimeoutMs: toPositiveInt(env.REQUEST_TIMEOUT_MS, 25000, 1000, 60000),
      rateLimitWindowMs: toPositiveInt(env.RATE_LIMIT_WINDOW_MS, 60000, 1000, 600000),
      rateLimitMaxRequests: toPositiveInt(env.RATE_LIMIT_MAX_REQUESTS, 30, 1, 500),
    },
    providers: {
      openai: {
        apiKey: String(env.OPENAI_API_KEY || '').trim(),
        model: String(env.OPENAI_MODEL || 'gpt-4o-mini').trim(),
        baseUrl: String(env.OPENAI_BASE_URL || 'https://api.openai.com/v1').trim().replace(/\/+$/, ''),
      },
      gemini: {
        apiKey: String(env.GEMINI_API_KEY || '').trim(),
        model: String(env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
        fallbackModel: geminiFallbackModel,
        baseUrl: String(env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').trim().replace(/\/+$/, ''),
      },
      anthropic: {
        apiKey: String(env.ANTHROPIC_API_KEY || '').trim(),
        model: String(env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest').trim(),
        baseUrl: String(env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com/v1').trim().replace(/\/+$/, ''),
      },
      ollama: {
        apiKey: '',
        model: String(env.OLLAMA_MODEL || 'llama3.2').trim(),
        baseUrl: String(env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').trim().replace(/\/+$/, ''),
      },
      custom: {
        apiKey: String(env.CUSTOM_AI_API_KEY || '').trim(),
        model: String(env.CUSTOM_AI_MODEL || '').trim(),
        baseUrl: String(env.CUSTOM_AI_BASE_URL || '').trim().replace(/\/+$/, ''),
      },
    },
  };
}

function isPlaceholderKey(value) {
  if (!value) return true;
  return /^your_[a-z0-9_]+_here$/i.test(value);
}

module.exports = {
  parseEnvFile,
  loadConfig,
  isPlaceholderKey,
};
