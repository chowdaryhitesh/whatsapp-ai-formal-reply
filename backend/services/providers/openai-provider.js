'use strict';

const { isPlaceholderKey } = require('../../config');
const { ProviderError, sanitizeReplyOutput, fetchJsonWithTimeout } = require('./base-provider');

function createOpenAICompatibleProvider(name, providerConfig) {
  const apiKey = providerConfig.apiKey || '';
  const baseUrl = providerConfig.baseUrl || '';
  const defaultModel = providerConfig.model || '';
  const requiresKey = name === 'openai';

  return {
    name,
    defaultModel,
    isConfigured() {
      if (!baseUrl || !defaultModel) return false;
      if (requiresKey) return !isPlaceholderKey(apiKey);
      return true;
    },
    async generateReply({ systemPrompt, userPrompt, model, regenerate, timeoutMs, fetchImpl }) {
      const targetModel = model || defaultModel;
      if (!baseUrl || !targetModel) {
        throw new ProviderError(`Provider "${name}" is missing base URL or model configuration.`, 'PROVIDER_NOT_CONFIGURED', 503);
      }
      if (requiresKey && isPlaceholderKey(apiKey)) {
        throw new ProviderError(`Provider "${name}" API key is not configured in backend environment variables.`, 'PROVIDER_NOT_CONFIGURED', 503);
      }

      const headers = { 'Content-Type': 'application/json' };
      if (!isPlaceholderKey(apiKey)) {
        headers.Authorization = `Bearer ${apiKey}`;
      }

      const body = {
        model: targetModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: regenerate ? 0.65 : 0.35,
        max_tokens: 300,
      };

      const data = await fetchJsonWithTimeout(
        `${baseUrl}/chat/completions`,
        { method: 'POST', headers, body: JSON.stringify(body) },
        { timeoutMs, fetchImpl, secretToRedact: apiKey }
      );

      const rawText = data?.choices?.[0]?.message?.content;
      if (typeof rawText !== 'string') {
        throw new ProviderError(`Provider "${name}" returned an unexpected response payload.`, 'INVALID_PROVIDER_RESPONSE', 502);
      }

      const reply = sanitizeReplyOutput(rawText);
      if (!reply) {
        throw new ProviderError(`Provider "${name}" returned an empty reply.`, 'EMPTY_PROVIDER_REPLY', 502);
      }

      return { reply, model: targetModel, provider: name };
    },
  };
}

module.exports = { createOpenAICompatibleProvider };
