'use strict';

const { isPlaceholderKey } = require('../../config');
const { ProviderError, sanitizeReplyOutput, fetchJsonWithTimeout } = require('./base-provider');

function createGeminiProvider(providerConfig) {
  const apiKey = providerConfig.apiKey || '';
  const baseUrl = providerConfig.baseUrl || 'https://generativelanguage.googleapis.com/v1beta';
  const defaultModel = providerConfig.model || 'gemini-3.8-flash';

  return {
    name: 'gemini',
    defaultModel,
    isConfigured() {
      return Boolean(baseUrl && defaultModel && !isPlaceholderKey(apiKey));
    },
    async generateReply({ systemPrompt, userPrompt, model, regenerate, timeoutMs, fetchImpl }) {
      const targetModel = model || defaultModel;
      if (isPlaceholderKey(apiKey)) {
        throw new ProviderError('Gemini API key is not configured in backend environment variables.', 'PROVIDER_NOT_CONFIGURED', 503);
      }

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
    },
  };
}

module.exports = { createGeminiProvider };
