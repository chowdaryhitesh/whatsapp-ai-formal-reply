'use strict';

const { ProviderError } = require('./base-provider');
const { createOpenAICompatibleProvider } = require('./openai-provider');
const { createGeminiProvider } = require('./gemini-provider');
const { createAnthropicProvider } = require('./anthropic-provider');
const { createOllamaProvider } = require('./ollama-provider');

const SUPPORTED_PROVIDERS = ['openai', 'gemini', 'anthropic', 'ollama', 'custom'];

function createProvider(providerName, config) {
  const name = String(providerName || config.aiProvider || 'openai').trim().toLowerCase();
  const providersCfg = config.providers || {};

  switch (name) {
    case 'openai':
      return createOpenAICompatibleProvider('openai', providersCfg.openai || {});
    case 'custom':
      return createOpenAICompatibleProvider('custom', providersCfg.custom || {});
    case 'gemini':
      return createGeminiProvider(providersCfg.gemini || {});
    case 'anthropic':
      return createAnthropicProvider(providersCfg.anthropic || {});
    case 'ollama':
      return createOllamaProvider(providersCfg.ollama || {});
    default:
      throw new ProviderError(
        `Unsupported AI provider "${name}". Supported: ${SUPPORTED_PROVIDERS.join(', ')}.`,
        'UNSUPPORTED_PROVIDER',
        400
      );
  }
}

module.exports = {
  SUPPORTED_PROVIDERS,
  createProvider,
};
