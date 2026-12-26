'use strict';

const { createProvider, SUPPORTED_PROVIDERS } = require('../services/providers');
const { getPublicStyles } = require('../services/prompt-builder');
const { sendJson } = require('../middleware/security');

function handleHealth(_req, res, config) {
  let providerName = config.aiProvider;
  let configured = false;
  let model = '';

  try {
    const provider = createProvider(config.aiProvider, config);
    providerName = provider.name;
    configured = provider.isConfigured();
    model = provider.defaultModel || '';
  } catch {
    configured = false;
  }

  sendJson(res, 200, {
    ok: true,
    status: 'healthy',
    provider: providerName,
    model,
    configured,
    supportedProviders: SUPPORTED_PROVIDERS,
    styles: getPublicStyles(),
    limits: {
      maxMessages: config.limits.maxMessages,
      maxMessageChars: config.limits.maxMessageChars,
      maxTotalChars: config.limits.maxTotalChars,
      maxCustomInstructionChars: config.limits.maxCustomInstructionChars,
    },
  });
}

module.exports = { handleHealth };
