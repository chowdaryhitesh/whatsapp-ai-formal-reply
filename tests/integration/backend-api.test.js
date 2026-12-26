'use strict';

const { createApp } = require('../../backend/app');
const { loadConfig } = require('../../backend/config');
const { PROJECT_UPDATE_CONVERSATION, LONG_CONVERSATION_30, MOCK_STYLE_REPLIES } = require('../fixtures/conversations');

const activeServers = [];

async function startTestServer(options = {}) {
  const logs = [];
  const config = loadConfig({
    skipEnvFiles: true,
    env: {
      PORT: '0',
      HOST: '127.0.0.1',
      AI_PROVIDER: 'openai',
      OPENAI_API_KEY: 'test-only-placeholder-key-000000',
      OPENAI_MODEL: 'gpt-4o-mini',
      ALLOWED_ORIGINS: 'chrome-extension://*,http://127.0.0.1:*',
      RATE_LIMIT_MAX_REQUESTS: '10',
      RATE_LIMIT_WINDOW_MS: '60000',
      ...(options.env || {}),
    },
  });

  const { server } = createApp({
    config,
    fetchImpl: options.fetchImpl,
    logger: (entry) => logs.push(entry),
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  activeServers.push(server);
  const { port } = server.address();
  return { baseUrl: `http://127.0.0.1:${port}`, logs };
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const s = activeServers.pop();
    await new Promise((resolve) => s.close(resolve));
  }
});

describe('Backend API Integration Tests', () => {
  it('GET /api/health returns provider status, limits, security headers, and NO secrets', async () => {
    const { baseUrl } = await startTestServer();
    const res = await fetch(`${baseUrl}/api/health`);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(body.ok).toBe(true);
    expect(body.provider).toBe('openai');
    expect(body.configured).toBe(true);
    expect(body.styles).toHaveLength(7);
    expect(JSON.stringify(body)).not.toContain('test-only-placeholder-key-000000');
  });

  it('GET /api/styles returns all 7 reply styles', async () => {
    const { baseUrl } = await startTestServer();
    const res = await fetch(`${baseUrl}/api/styles`);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.styles).toHaveLength(7);
  });

  it('POST /api/generate-reply succeeds and logs zero conversation content', async () => {
    const { baseUrl, logs } = await startTestServer({
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: MOCK_STYLE_REPLIES.professional } }] }),
      }),
    });

    const secretMessageText = 'Confidential project Phoenix budget is $42,000.';
    const res = await fetch(`${baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'chrome-extension://abcdefghijklmnop',
      },
      body: JSON.stringify({
        messages: [...PROJECT_UPDATE_CONVERSATION, { role: 'incoming', text: secretMessageText }],
        style: 'professional',
        customInstructions: 'Secret instruction xyz987',
      }),
    });

    const body = await res.json();
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('chrome-extension://abcdefghijklmnop');
    expect(body.reply).toBe(MOCK_STYLE_REPLIES.professional);
    expect(body.messagesUsed).toBe(4);

    const logBlob = JSON.stringify(logs);
    expect(logBlob).not.toContain('Phoenix');
    expect(logBlob).not.toContain('42,000');
    expect(logBlob).not.toContain('xyz987');
    expect(logBlob).not.toContain(MOCK_STYLE_REPLIES.professional);
  });

  it('rejects disallowed CORS origins with 403', async () => {
    const { baseUrl } = await startTestServer();
    const res = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://untrusted-site.example' },
    });
    expect(res.status).toBe(403);
  });

  it('validates invalid JSON, empty messages, >50 messages, invalid style, and oversized body', async () => {
    const { baseUrl } = await startTestServer({ env: { MAX_BODY_BYTES: '1024' } });

    const malformed = await fetch(`${baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad-json',
    });
    expect(malformed.status).toBe(400);

    const empty = await fetch(`${baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [], style: 'professional' }),
    });
    expect(empty.status).toBe(400);

    const tooMany = await fetch(`${baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [...LONG_CONVERSATION_30, ...LONG_CONVERSATION_30], style: 'professional' }),
    });
    expect([400, 413]).toContain(tooMany.status);

    const badStyle = await fetch(`${baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: PROJECT_UPDATE_CONVERSATION, style: 'pirate' }),
    });
    expect(badStyle.status).toBe(400);

    const oversize = await fetch(`${baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'incoming', text: 'a'.repeat(1500) }], style: 'professional' }),
    });
    expect(oversize.status).toBe(413);
  });

  it('enforces optional BACKEND_AUTH_TOKEN when configured', async () => {
    const { baseUrl } = await startTestServer({
      env: { BACKEND_AUTH_TOKEN: 'shared-secret-token-for-test' },
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: 'Authorized reply.' } }] }),
      }),
    });

    const denied = await fetch(`${baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: PROJECT_UPDATE_CONVERSATION, style: 'professional' }),
    });
    expect(denied.status).toBe(401);

    const authHeader = `Bearer ${'shared-secret-token-for-test'}`;
    const allowed = await fetch(`${baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeader },
      body: JSON.stringify({ messages: PROJECT_UPDATE_CONVERSATION, style: 'professional' }),
    });
    expect(allowed.status).toBe(200);
  });

  it('enforces rate limiting with 429 and Retry-After', async () => {
    const { baseUrl } = await startTestServer({
      env: { RATE_LIMIT_MAX_REQUESTS: '2', RATE_LIMIT_WINDOW_MS: '60000' },
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: 'Ok.' } }] }),
      }),
    });
    const reqInit = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: PROJECT_UPDATE_CONVERSATION, style: 'short_direct' }),
    };

    expect((await fetch(`${baseUrl}/api/generate-reply`, reqInit)).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/generate-reply`, reqInit)).status).toBe(200);
    const blocked = await fetch(`${baseUrl}/api/generate-reply`, reqInit);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBeTruthy();
  });

  it('maps provider timeout to 504 and empty response to 502', async () => {
    const timeoutSrv = await startTestServer({
      env: { REQUEST_TIMEOUT_MS: '1000' },
      fetchImpl: async () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        throw err;
      },
    });
    const tRes = await fetch(`${timeoutSrv.baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: PROJECT_UPDATE_CONVERSATION, style: 'professional' }),
    });
    expect(tRes.status).toBe(504);

    const emptySrv = await startTestServer({
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: '' } }] }),
      }),
    });
    const eRes = await fetch(`${emptySrv.baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: PROJECT_UPDATE_CONVERSATION, style: 'professional' }),
    });
    expect(eRes.status).toBe(502);
  });

  it('rejects invalid model override with 400 and accepts valid model + case-insensitive bearer token', async () => {
    const { baseUrl } = await startTestServer({
      env: { BACKEND_AUTH_TOKEN: 'integration-secret-token' },
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: 'Validated reply.' } }] }),
      }),
    });

    const lowercaseBearer = ['bearer', 'integration-secret-token'].join(' ');
    const badModel = await fetch(`${baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: lowercaseBearer },
      body: JSON.stringify({
        messages: PROJECT_UPDATE_CONVERSATION,
        style: 'professional',
        model: 'bad model; rm -rf /',
      }),
    });
    expect(badModel.status).toBe(400);
    expect((await badModel.json()).code).toBe('INVALID_MODEL');

    const okModel = await fetch(`${baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: lowercaseBearer },
      body: JSON.stringify({
        messages: PROJECT_UPDATE_CONVERSATION,
        style: 'professional',
        model: 'openai/gpt-4o-mini:latest',
      }),
    });
    expect(okModel.status).toBe(200);
  });

  it('respects TRUST_PROXY for X-Forwarded-For rate-limit bucketing', async () => {
    const trusted = await startTestServer({
      env: { TRUST_PROXY: 'true', RATE_LIMIT_MAX_REQUESTS: '1', RATE_LIMIT_WINDOW_MS: '60000' },
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: 'Ok.' } }] }),
      }),
    });

    const payload = JSON.stringify({ messages: PROJECT_UPDATE_CONVERSATION, style: 'short_direct' });
    const ip1 = await fetch(`${trusted.baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.1, 10.0.0.1' },
      body: payload,
    });
    const ip2 = await fetch(`${trusted.baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.2, 10.0.0.1' },
      body: payload,
    });
    const ip1Again = await fetch(`${trusted.baseUrl}/api/generate-reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.1, 10.0.0.1' },
      body: payload,
    });
    expect(ip1.status).toBe(200);
    expect(ip2.status).toBe(200);
    expect(ip1Again.status).toBe(429);
  });
});
