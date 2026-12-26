(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.WAAIReplyWorker = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const REPLY_STYLES = [
    { id: 'highly_formal', label: 'Highly Formal', description: 'Executive, polished, and formally structured phrasing.' },
    { id: 'professional', label: 'Professional', description: 'Clear, balanced business communication.' },
    { id: 'polite_respectful', label: 'Polite and Respectful', description: 'Courteous, considerate, and diplomatic tone.' },
    { id: 'short_direct', label: 'Short and Direct', description: 'Concise, crisp, and straight to the point.' },
    { id: 'friendly_professional', label: 'Friendly Professional', description: 'Warm, approachable, yet workplace-appropriate.' },
    { id: 'apologetic', label: 'Apologetic', description: 'Sincere, accountable, and solution-oriented apology.' },
    { id: 'request_followup', label: 'Request / Follow-up', description: 'Polite nudge, status check, or clear next-step request.' },
  ];

  const VALID_STYLE_IDS = new Set(REPLY_STYLES.map((s) => s.id));

  const DEFAULT_SETTINGS = {
    backendUrl: 'http://127.0.0.1:8787',
    backendAuthToken: '',
    defaultStyle: 'professional',
    messageLimit: 20,
    theme: 'dark',
    providerPreference: 'auto',
    modelOverride: '',
    customInstructionsDefault: '',
    requestTimeoutMs: 25000,
    panelCollapsedByDefault: false,
    autoSendOnGenerate: false,
  };

  const MAX_MESSAGES_HARD = 50;
  const MAX_MESSAGE_CHARS = 1500;
  const MAX_CUSTOM_INSTRUCTION_CHARS = 500;
  const STORAGE_KEY = 'waai_settings_v1';

  function isLocalHostname(hostname) {
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]';
  }

  function normalizeBackendUrl(rawUrl) {
    const candidate = String(rawUrl || DEFAULT_SETTINGS.backendUrl).trim();
    let parsed;
    try {
      parsed = new URL(candidate);
    } catch {
      throw new Error('Backend URL is invalid. Use http://127.0.0.1:8787 or an https:// URL.');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('Backend URL must use https:// (or http:// for localhost only).');
    }
    if (parsed.protocol === 'http:' && !isLocalHostname(parsed.hostname)) {
      throw new Error('Remote backend URLs must use HTTPS for conversation privacy.');
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  }

  function sanitizeSettings(input) {
    const raw = input && typeof input === 'object' ? input : {};
    const merged = { ...DEFAULT_SETTINGS, ...raw };

    const messageLimit = Math.max(1, Math.min(MAX_MESSAGES_HARD, Math.round(Number(merged.messageLimit) || 20)));
    const requestTimeoutMs = Math.max(3000, Math.min(60000, Math.round(Number(merged.requestTimeoutMs) || 25000)));
    const theme = merged.theme === 'light' || merged.theme === 'dark' || merged.theme === 'system' ? merged.theme : 'dark';
    const defaultStyle = VALID_STYLE_IDS.has(merged.defaultStyle) ? merged.defaultStyle : 'professional';
    const allowedProviders = new Set(['auto', 'openai', 'gemini', 'anthropic', 'ollama', 'custom']);
    const providerPreference = allowedProviders.has(merged.providerPreference) ? merged.providerPreference : 'auto';
    const modelOverride = String(merged.modelOverride || '').trim().slice(0, 120);
    const backendAuthToken = String(merged.backendAuthToken || '').trim().slice(0, 256);
    const customInstructionsDefault = String(merged.customInstructionsDefault || '').trim().slice(0, MAX_CUSTOM_INSTRUCTION_CHARS);

    let backendUrl = DEFAULT_SETTINGS.backendUrl;
    if (raw.backendUrl !== undefined) {
      backendUrl = normalizeBackendUrl(raw.backendUrl);
    }

    return {
      backendUrl,
      backendAuthToken,
      defaultStyle,
      messageLimit,
      theme,
      providerPreference,
      modelOverride,
      customInstructionsDefault,
      requestTimeoutMs,
      panelCollapsedByDefault: Boolean(merged.panelCollapsedByDefault),
      autoSendOnGenerate: Boolean(merged.autoSendOnGenerate),
    };
  }

  function sanitizeMessagesForUpload(messages, limit) {
    if (!Array.isArray(messages)) return [];
    const maxItems = Math.max(1, Math.min(MAX_MESSAGES_HARD, Number(limit) || 20));
    const cleaned = [];
    for (const msg of messages) {
      if (!msg || typeof msg !== 'object') continue;
      const role = msg.role === 'outgoing' ? 'outgoing' : msg.role === 'incoming' ? 'incoming' : null;
      if (!role) continue;
      const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, MAX_MESSAGE_CHARS) : '';
      if (!text) continue;
      // Intentionally transmit ONLY role and text (no sender names, phone numbers, JIDs, or timestamps).
      cleaned.push({ role, text });
    }
    return cleaned.slice(-maxItems);
  }

  function getStorageArea() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      return chrome.storage.local;
    }
    return null;
  }

  async function loadSettings() {
    const storage = getStorageArea();
    if (!storage) return { ...DEFAULT_SETTINGS };
    const result = await storage.get(STORAGE_KEY);
    try {
      return sanitizeSettings(result ? result[STORAGE_KEY] : {});
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  async function saveSettings(partial) {
    const current = await loadSettings();
    const next = sanitizeSettings({ ...current, ...(partial || {}) });
    const storage = getStorageArea();
    if (storage) {
      await storage.set({ [STORAGE_KEY]: next });
    }
    return next;
  }

  async function fetchWithTimeout(url, options, timeoutMs, fetchImpl) {
    const doFetch = fetchImpl || globalThis.fetch;
    if (typeof doFetch !== 'function') {
      throw new Error('Fetch API is unavailable in this environment.');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await doFetch(url, { ...options, signal: controller.signal });
    } catch (err) {
      if (err && err.name === 'AbortError') {
        const timeoutErr = new Error('The AI backend request timed out. Please try again.');
        timeoutErr.code = 'REQUEST_TIMEOUT';
        throw timeoutErr;
      }
      const netErr = new Error('Could not reach the AI backend server. Ensure it is running and check Settings.');
      netErr.code = 'NETWORK_ERROR';
      throw netErr;
    } finally {
      clearTimeout(timer);
    }
  }

  async function checkBackendHealth(overrideUrl, options = {}) {
    const settings = await loadSettings();
    const baseUrl = normalizeBackendUrl(overrideUrl || settings.backendUrl);
    const timeoutMs = Math.min(10000, settings.requestTimeoutMs || 10000);
    const response = await fetchWithTimeout(`${baseUrl}/api/health`, { method: 'GET' }, timeoutMs, options.fetchImpl);

    let data = null;
    try {
      data = await response.json();
    } catch {
      throw new Error('Backend returned an invalid health response.');
    }
    if (!response.ok) {
      throw new Error(data?.error || `Backend health check failed (HTTP ${response.status}).`);
    }
    return {
      ok: true,
      backendUrl: baseUrl,
      provider: data.provider || 'unknown',
      model: data.model || '',
      configured: Boolean(data.configured),
      maxMessages: data.limits?.maxMessages || MAX_MESSAGES_HARD,
      stylesCount: Array.isArray(data.styles) ? data.styles.length : REPLY_STYLES.length,
    };
  }

  async function requestReplyGeneration(payload, options = {}) {
    if (!payload || payload.userInitiated !== true) {
      const err = new Error('Reply generation must be explicitly triggered by the user.');
      err.code = 'NOT_USER_INITIATED';
      throw err;
    }

    const settings = options.settings ? sanitizeSettings(options.settings) : await loadSettings();
    const baseUrl = normalizeBackendUrl(settings.backendUrl);
    const style = VALID_STYLE_IDS.has(payload.style) ? payload.style : settings.defaultStyle;
    const rawInstructions = payload.customInstructions !== undefined
      ? payload.customInstructions
      : (settings.customInstructionsDefault || '');
    const customInstructions = String(rawInstructions)
      .trim()
      .slice(0, MAX_CUSTOM_INSTRUCTION_CHARS);

    let sanitizedMessages = sanitizeMessagesForUpload(payload.messages, settings.messageLimit);
    if (sanitizedMessages.length === 0) {
      const err = new Error('No readable text messages were found in the active conversation.');
      err.code = 'NO_MESSAGES';
      throw err;
    }

    const channel = payload.channel === 'gmail' ? 'gmail' : 'whatsapp';
    const subject = channel === 'gmail'
      ? String(payload.subject || '').replace(/\s+/g, ' ').trim().slice(0, 200)
      : '';

    const bodyObj = {
      messages: sanitizedMessages,
      style,
      customInstructions,
      regenerate: Boolean(payload.regenerate),
      channel,
    };
    if (subject) {
      bodyObj.subject = subject;
    }
    if (settings.providerPreference && settings.providerPreference !== 'auto') {
      bodyObj.provider = settings.providerPreference;
    }
    if (settings.modelOverride) {
      bodyObj.model = settings.modelOverride;
    }

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (settings.backendAuthToken) {
        headers.Authorization = `Bearer ${settings.backendAuthToken}`;
      }
      const response = await fetchWithTimeout(
        `${baseUrl}/api/generate-reply`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(bodyObj),
        },
        settings.requestTimeoutMs,
        options.fetchImpl
      );

      let data = null;
      try {
        data = await response.json();
      } catch {
        const parseErr = new Error('The AI backend returned an invalid response format.');
        parseErr.code = 'INVALID_RESPONSE';
        throw parseErr;
      }

      if (!response.ok) {
        const apiErr = new Error(data?.error || `Reply generation failed (HTTP ${response.status}).`);
        apiErr.code = data?.code || `HTTP_${response.status}`;
        throw apiErr;
      }

      const replyText = typeof data?.reply === 'string' ? data.reply.trim() : '';
      if (!replyText) {
        const emptyErr = new Error('The AI provider returned an empty reply. Please regenerate.');
        emptyErr.code = 'EMPTY_REPLY';
        throw emptyErr;
      }

      return {
        ok: true,
        reply: replyText,
        style: data.style || style,
        provider: data.provider || settings.providerPreference,
        model: data.model || settings.modelOverride || '',
        messagesUsed: Number(data.messagesUsed) || sanitizedMessages.length,
      };
    } finally {
      // Clear transient conversation data immediately after request processing.
      sanitizedMessages.length = 0;
      sanitizedMessages = null;
      if (Array.isArray(bodyObj.messages)) bodyObj.messages.length = 0;
      bodyObj.messages = null;
    }
  }

  const CONTENT_SCRIPT_ALLOWED_SETTINGS = new Set(['theme', 'autoSendOnGenerate', 'panelCollapsedByDefault']);

  function isContentScriptSender(sender) {
    return Boolean(sender && sender.tab);
  }

  function redactSettingsForContentScript(settings) {
    const { backendAuthToken, ...safe } = settings || {};
    return {
      ...safe,
      hasBackendAuthToken: Boolean(backendAuthToken),
    };
  }

  function filterContentScriptSettings(partial) {
    if (!partial || typeof partial !== 'object') return {};
    const filtered = {};
    for (const key of CONTENT_SCRIPT_ALLOWED_SETTINGS) {
      if (Object.prototype.hasOwnProperty.call(partial, key)) {
        filtered[key] = partial[key];
      }
    }
    return filtered;
  }

  function handleRuntimeMessage(message, sender, sendResponse) {
    // Only accept messages from our own extension context.
    if (typeof chrome !== 'undefined' && chrome.runtime && sender && sender.id !== chrome.runtime.id) {
      sendResponse({ ok: false, error: 'Unauthorized sender.' });
      return false;
    }

    const type = message?.type;
    const fromContentScript = isContentScriptSender(sender);

    if (type === 'GET_STYLES') {
      sendResponse({ ok: true, styles: REPLY_STYLES });
      return false;
    }

    if (type === 'GET_SETTINGS') {
      loadSettings()
        .then((settings) => sendResponse({
          ok: true,
          settings: fromContentScript ? redactSettingsForContentScript(settings) : settings,
        }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (type === 'SAVE_SETTINGS') {
      if (fromContentScript) {
        const allowedPatch = filterContentScriptSettings(message.settings);
        if (Object.keys(allowedPatch).length === 0) {
          sendResponse({ ok: false, error: 'Content scripts may only update allowed UI preferences.' });
          return false;
        }
        saveSettings(allowedPatch)
          .then((settings) => sendResponse({ ok: true, settings: redactSettingsForContentScript(settings) }))
          .catch((err) => sendResponse({ ok: false, error: err.message }));
        return true;
      }
      saveSettings(message.settings)
        .then((settings) => sendResponse({ ok: true, settings }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (type === 'CHECK_BACKEND_HEALTH') {
      checkBackendHealth(message.backendUrl)
        .then((health) => sendResponse(health))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (type === 'GENERATE_REPLY') {
      requestReplyGeneration(message.payload)
        .then((result) => sendResponse(result))
        .catch((err) => sendResponse({ ok: false, error: err.message, code: err.code || 'GENERATION_FAILED' }));
      return true;
    }

    if (type === 'OPEN_OPTIONS') {
      if (typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage) {
        chrome.runtime.openOptionsPage();
      }
      sendResponse({ ok: true });
      return false;
    }

    sendResponse({ ok: false, error: 'Unsupported message type.' });
    return false;
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener(handleRuntimeMessage);
  }

  return {
    REPLY_STYLES,
    DEFAULT_SETTINGS,
    MAX_MESSAGES_HARD,
    MAX_MESSAGE_CHARS,
    MAX_CUSTOM_INSTRUCTION_CHARS,
    CONTENT_SCRIPT_ALLOWED_SETTINGS,
    normalizeBackendUrl,
    sanitizeSettings,
    sanitizeMessagesForUpload,
    redactSettingsForContentScript,
    filterContentScriptSettings,
    loadSettings,
    saveSettings,
    checkBackendHealth,
    requestReplyGeneration,
    handleRuntimeMessage,
  };
});
