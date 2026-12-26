'use strict';

const { isPlaceholderKey } = require('../../config');
const { ProviderError, sanitizeReplyOutput, fetchJsonWithTimeout } = require('./base-provider');

const TRANSIENT_STATUSES = new Set([429, 500, 502, 503, 504]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createGeminiProvider(providerConfig) {
  const apiKey = providerConfig.apiKey || '';
  const baseUrl = providerConfig.baseUrl || 'https://generativelanguage.googleapis.com/v1beta';
  const defaultModel = providerConfig.model || 'gemini-3.5-flash-lite';
  const fallbackModel = providerConfig.fallbackModel === undefined
    ? 'gemini-3.1-flash-lite'
    : String(providerConfig.fallbackModel || '').trim();

  async function callModel(targetModel, { systemPrompt, userPrompt, regenerate, timeoutMs, fetchImpl }) {
    const url = `${baseUrl}/models/${encodeURIComponent(targetModel)}:generateContent`;
    const body = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: regenerate ? 0.65 : 0.35,
        maxOutputTokens: 300,
      },
    };

    const data = await fetchJsonWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
      },
      { timeoutMs, fetchImpl, secretToRedact: apiKey }
    );

    const parts = data?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) {
      throw new ProviderError('Gemini returned an unexpected response payload.', 'INVALID_PROVIDER_RESPONSE', 502);
    }

    const rawText = parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('');
    const reply = sanitizeReplyOutput(rawText);
    if (!reply) {
      throw new ProviderError('Gemini returned an empty reply.', 'EMPTY_PROVIDER_REPLY', 502);
    }

    return { reply, model: targetModel, provider: 'gemini' };
  }

  return {
    name: 'gemini',
    defaultModel,
    isConfigured() {
      return Boolean(baseUrl && defaultModel && !isPlaceholderKey(apiKey));
    },
    async generateReply({ systemPrompt, userPrompt, model, regenerate, timeoutMs, fetchImpl, retryDelaysMs }) {
      const targetModel = model || defaultModel;
      if (isPlaceholderKey(apiKey)) {
        throw new ProviderError('Gemini API key is not configured in backend environment variables.', 'PROVIDER_NOT_CONFIGURED', 503);
      }

      const delays = Array.isArray(retryDelaysMs) ? retryDelaysMs : [500, 1000];
      const candidates = [targetModel];
      if (!model && fallbackModel && fallbackModel !== targetModel) {
        candidates.push(fallbackModel);
      }

      const totalBudgetMs = Math.max(1000, Math.min(Number(timeoutMs) || 25000, 60000));
      const deadline = Date.now() + totalBudgetMs;
      const perAttemptCap = candidates.length > 1
        ? Math.min(totalBudgetMs, 10000)
        : totalBudgetMs;

      let lastErr = null;
      for (const candidateModel of candidates) {
        const isLastModel = candidateModel === candidates[candidates.length - 1];
        for (let attempt = 0; attempt <= delays.length; attempt++) {
          const remainingMs = deadline - Date.now();
          if (remainingMs <= 0) {
            throw lastErr || new ProviderError('AI provider request timed out.', 'PROVIDER_TIMEOUT', 504);
          }
          const attemptTimeoutMs = Math.max(1, Math.min(perAttemptCap, remainingMs));
          try {
            return await callModel(candidateModel, {
              systemPrompt,
              userPrompt,
              regenerate,
              timeoutMs: attemptTimeoutMs,
              fetchImpl,
            });
          } catch (err) {
            lastErr = err;
            const isTimeout = err?.code === 'PROVIDER_TIMEOUT';
            const retryable = isTimeout || TRANSIENT_STATUSES.has(err?.httpStatus);
            if (!retryable) throw err;
            // On timeout, fail over immediately to the fallback model instead of stalling on the same one.
            if (isTimeout && !isLastModel) break;
            if (!isTimeout && attempt < delays.length) {
              const budgetLeft = Math.max(0, deadline - Date.now());
              const delayMs = Math.max(0, Number(delays[attempt]) || 0);
              if (delayMs > 0 && delayMs >= budgetLeft) {
                break;
              }
              if (delayMs > 0) await sleep(delayMs);
              continue;
            }
            if (isTimeout) break;
          }
        }
      }

      throw lastErr;
    },
  };
}

module.exports = { createGeminiProvider };
