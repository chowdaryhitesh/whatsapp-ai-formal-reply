'use strict';

const { isPlaceholderKey } = require('../../config');
const { ProviderError, sanitizeReplyOutput, fetchJsonWithTimeout } = require('./base-provider');

function createAnthropicProvider(providerConfig) {
  const apiKey = providerConfig.apiKey || '';
  const baseUrl = providerConfig.baseUrl || 'https://api.anthropic.com/v1';
  const defaultModel = providerConfig.model || 'claude-3-5-haiku-latest';

  return {
    name: 'anthropic',
    defaultModel,
    isConfigured() {
      return Boolean(baseUrl && defaultModel && !isPlaceholderKey(apiKey));
    },
    async generateReply({ systemPrompt, userPrompt, model, regenerate, timeoutMs, fetchImpl }) {
      const targetModel = model || defaultModel;
      if (isPlaceholderKey(apiKey)) {
        throw new ProviderError('Anthropic API key is not configured in backend environment variables.', 'PROVIDER_NOT_CONFIGURED', 503);
      }

      const body = {
        model: targetModel,
        max_tokens: 300,
        temperature: regenerate ? 0.65 : 0.35,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      };

      const data = await fetchJsonWithTimeout(
        `${baseUrl}/messages`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify(body),
        },
        { timeoutMs, fetchImpl, secretToRedact: apiKey }
      );

      if (!Array.isArray(data?.content)) {
        throw new ProviderError('Anthropic returned an unexpected response payload.', 'INVALID_PROVIDER_RESPONSE', 502);
      }

      const rawText = data.content
        .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('');
      const reply = sanitizeReplyOutput(rawText);
      if (!reply) {
        throw new ProviderError('Anthropic returned an empty reply.', 'EMPTY_PROVIDER_REPLY', 502);
      }

      return { reply, model: targetModel, provider: 'anthropic' };
    },
  };
}

module.exports = { createAnthropicProvider };
