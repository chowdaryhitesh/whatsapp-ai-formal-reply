'use strict';

class ProviderError extends Error {
  constructor(message, code, statusCode = 502, httpStatus = null) {
    super(message);
    this.name = 'ProviderError';
    this.code = code || 'PROVIDER_ERROR';
    this.statusCode = statusCode;
    this.httpStatus = httpStatus;
  }
}

function redactSecrets(text, secret) {
  let out = String(text || '');
  if (secret && secret.length >= 6) {
    out = out.split(secret).join('[REDACTED]');
  }
  out = out.replace(/\b(sk-[A-Za-z0-9_-]{10,}|AIza[0-9A-Za-z_-]{15,})\b/g, '[REDACTED]');
  return out;
}

function sanitizeReplyOutput(raw) {
  let text = String(raw || '').trim();
  if (!text) return '';

  // Strip a single pair of wrapping double quotes first so quoted prefixes are also removed.
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"') && text.indexOf('"', 1) === text.length - 1) {
    text = text.slice(1, -1).trim();
  }

  // Remove common LLM wrapper prefixes if emitted accidentally.
  text = text.replace(/^(?:suggested\s+reply|draft\s+reply|reply|response)\s*:\s*/i, '').trim();

  return text;
}

async function fetchJsonWithTimeout(url, init, options = {}) {
  const timeoutMs = Number(options.timeoutMs) || 25000;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const secretToRedact = options.secretToRedact || '';

  if (typeof fetchImpl !== 'function') {
    throw new ProviderError('Fetch implementation is unavailable on the server.', 'FETCH_UNAVAILABLE', 500);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetchImpl(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new ProviderError('AI provider request timed out.', 'PROVIDER_TIMEOUT', 504);
    }
    throw new ProviderError(
      redactSecrets(`Network error contacting AI provider: ${err?.message || 'connection failed'}`, secretToRedact),
      'PROVIDER_NETWORK_ERROR',
      502
    );
  } finally {
    clearTimeout(timer);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    if (!response.ok) {
      throw new ProviderError(
        `AI provider returned HTTP ${response.status} with an unreadable response.`,
        'PROVIDER_HTTP_ERROR',
        502
      );
    }
    throw new ProviderError('AI provider returned invalid JSON.', 'INVALID_PROVIDER_RESPONSE', 502);
  }

  if (!response.ok) {
    const providerMsg = redactSecrets(data?.error?.message || data?.message || `HTTP ${response.status}`, secretToRedact);
    const code = response.status === 401 || response.status === 403
      ? 'PROVIDER_AUTH_ERROR'
      : response.status === 429
        ? 'PROVIDER_RATE_LIMITED'
        : 'PROVIDER_HTTP_ERROR';
    throw new ProviderError(
      `AI provider error: ${providerMsg}`,
      code,
      response.status === 429 ? 429 : 502,
      response.status
    );
  }

  return data;
}

module.exports = {
  ProviderError,
  redactSecrets,
  sanitizeReplyOutput,
  fetchJsonWithTimeout,
};
