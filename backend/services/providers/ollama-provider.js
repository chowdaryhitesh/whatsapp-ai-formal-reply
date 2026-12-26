'use strict';

const { ProviderError, sanitizeReplyOutput, fetchJsonWithTimeout } = require('./base-provider');

function createOllamaProvider(providerConfig) {
  const baseUrl = providerConfig.baseUrl || 'http://127.0.0.1:11434';
  const defaultModel = providerConfig.model || 'llama3.2';

  return {
    name: 'ollama',
    defaultModel,
    isConfigured() {
      return Boolean(baseUrl && defaultModel);
    },
    async generateReply({ systemPrompt, userPrompt, model, regenerate, timeoutMs, fetchImpl }) {
      const targetModel = model || defaultModel;
      const body = {
        model: targetModel,
        stream: false,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        options: {
          temperature: regenerate ? 0.65 : 0.35,
          num_predict: 300,
        },
      };

      const data = await fetchJsonWithTimeout(
        `${baseUrl}/api/chat`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
        { timeoutMs, fetchImpl }
      );

      const rawText = data?.message?.content;
      if (typeof rawText !== 'string') {
        throw new ProviderError('Ollama returned an unexpected response payload.', 'INVALID_PROVIDER_RESPONSE', 502);
      }

      const reply = sanitizeReplyOutput(rawText);
      if (!reply) {
        throw new ProviderError('Ollama returned an empty reply.', 'EMPTY_PROVIDER_REPLY', 502);
      }

      return { reply, model: targetModel, provider: 'ollama' };
    },
  };
}

module.exports = { createOllamaProvider };
