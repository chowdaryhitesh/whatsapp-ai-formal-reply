'use strict';

const { buildPrompt, getStyleById } = require('../services/prompt-builder');
const { createProvider } = require('../services/providers');
const { ProviderError } = require('../services/providers/base-provider');
const { readJsonBody, sendJson } = require('../middleware/security');

const MODEL_NAME_REGEX = /^[a-zA-Z0-9._:/-]{1,100}$/;

function validateAndSanitizePayload(body, config) {
  const { limits } = config;
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    throw new ProviderError('messages must be a non-empty array.', 'INVALID_MESSAGES', 400);
  }
  if (body.messages.length > limits.maxMessages) {
    throw new ProviderError(`A maximum of ${limits.maxMessages} messages is allowed per request.`, 'TOO_MANY_MESSAGES', 400);
  }

  const sanitizedMessages = [];
  let totalChars = 0;

  for (const item of body.messages) {
    if (!item || typeof item !== 'object') {
      throw new ProviderError('Each message must be an object with role and text.', 'INVALID_MESSAGE_ITEM', 400);
    }
    const role = item.role;
    if (role !== 'incoming' && role !== 'outgoing') {
      throw new ProviderError('Message role must be "incoming" or "outgoing".', 'INVALID_MESSAGE_ROLE', 400);
    }
    if (typeof item.text !== 'string') {
      throw new ProviderError('Message text must be a string.', 'INVALID_MESSAGE_TEXT', 400);
    }
    const text = item.text.trim();
    if (!text) continue;
    if (text.length > limits.maxMessageChars) {
      throw new ProviderError(`Individual message exceeds ${limits.maxMessageChars} characters.`, 'MESSAGE_TOO_LONG', 400);
    }
    totalChars += text.length;
    if (totalChars > limits.maxTotalChars) {
      throw new ProviderError(`Total conversation text exceeds ${limits.maxTotalChars} characters.`, 'CONVERSATION_TOO_LARGE', 400);
    }
    // Keep strictly role and text — drop any extraneous fields.
    sanitizedMessages.push({ role, text });
  }

  if (sanitizedMessages.length === 0) {
    throw new ProviderError('No readable text messages were provided.', 'EMPTY_MESSAGES', 400);
  }

  const styleId = typeof body.style === 'string' && body.style.trim() ? body.style.trim() : 'professional';
  if (!getStyleById(styleId)) {
    throw new ProviderError(`Unsupported reply style "${styleId}".`, 'INVALID_STYLE', 400);
  }

  const customInstructions = typeof body.customInstructions === 'string' ? body.customInstructions.trim() : '';
  if (customInstructions.length > limits.maxCustomInstructionChars) {
    throw new ProviderError(
      `Custom instructions exceed ${limits.maxCustomInstructionChars} characters.`,
      'INSTRUCTIONS_TOO_LONG',
      400
    );
  }

  if (body.provider !== undefined && body.provider !== null && typeof body.provider !== 'string') {
    throw new ProviderError('Provider override must be a string.', 'INVALID_PROVIDER', 400);
  }
  const providerName = typeof body.provider === 'string' && body.provider.trim()
    ? body.provider.trim().toLowerCase()
    : config.aiProvider;

  let model = '';
  if (body.model !== undefined && body.model !== null && body.model !== '') {
    if (typeof body.model !== 'string') {
      throw new ProviderError('Model override must be a string.', 'INVALID_MODEL', 400);
    }
    const trimmedModel = body.model.trim();
    if (trimmedModel) {
      if (!MODEL_NAME_REGEX.test(trimmedModel)) {
        throw new ProviderError('Model name contains invalid characters or exceeds 100 characters.', 'INVALID_MODEL', 400);
      }
      model = trimmedModel;
    }
  }
  const regenerate = Boolean(body.regenerate);
  const channel = body.channel === 'gmail' ? 'gmail' : 'whatsapp';
  const subject = channel === 'gmail' && typeof body.subject === 'string'
    ? body.subject.replace(/\s+/g, ' ').trim().slice(0, 200)
    : '';

  return {
    messages: sanitizedMessages,
    styleId,
    customInstructions,
    providerName,
    model,
    regenerate,
    channel,
    subject,
  };
}

async function handleGenerateReply(req, res, config, options = {}) {
  let body = null;
  let validated = null;
  let promptData = null;

  try {
    body = await readJsonBody(req, config.limits.maxBodyBytes);
    validated = validateAndSanitizePayload(body, config);

    const providerFactory = options.providerFactory || createProvider;
    const provider = providerFactory(validated.providerName, config);

    promptData = buildPrompt({
      messages: validated.messages,
      style: validated.styleId,
      customInstructions: validated.customInstructions,
      regenerate: validated.regenerate,
      channel: validated.channel,
      subject: validated.subject,
    });

    const result = await provider.generateReply({
      systemPrompt: promptData.systemPrompt,
      userPrompt: promptData.userPrompt,
      model: validated.model || undefined,
      regenerate: validated.regenerate,
      timeoutMs: config.limits.requestTimeoutMs,
      fetchImpl: options.fetchImpl,
    });

    const reply = typeof result?.reply === 'string' ? result.reply.trim() : '';
    if (!reply) {
      throw new ProviderError('The AI provider returned an empty response.', 'EMPTY_PROVIDER_REPLY', 502);
    }

    const meta = {
      status: 200,
      messageCount: validated.messages.length,
      style: validated.styleId,
      provider: result.provider || provider.name,
    };

    sendJson(res, 200, {
      ok: true,
      reply,
      style: validated.styleId,
      provider: meta.provider,
      model: result.model || '',
      messagesUsed: meta.messageCount,
    });
    return meta;
  } catch (err) {
    const status = Number(err?.statusCode) || 500;
    const code = err?.code || 'INTERNAL_ERROR';
    const message = err?.statusCode ? err.message : 'An unexpected error occurred while generating the reply.';

    if (status === 413) {
      res.setHeader('Connection', 'close');
    }
    sendJson(res, status, { ok: false, error: message, code });
    return {
      status,
      messageCount: validated?.messages?.length,
      style: validated?.styleId,
      provider: validated?.providerName,
      errorCode: code,
    };
  } finally {
    // Clear transient conversation data immediately after processing.
    if (validated?.messages) {
      validated.messages.length = 0;
      validated.messages = null;
    }
    if (body && Array.isArray(body.messages)) {
      body.messages.length = 0;
      body.messages = null;
    }
    if (promptData) {
      promptData.userPrompt = '';
      promptData.systemPrompt = '';
      promptData = null;
    }
    body = null;
    validated = null;
  }
}

module.exports = {
  validateAndSanitizePayload,
  handleGenerateReply,
};
