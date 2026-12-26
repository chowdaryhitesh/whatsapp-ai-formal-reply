(function () {
  'use strict';

  const FALLBACK_STYLES = [
    { id: 'highly_formal', label: 'Highly Formal' },
    { id: 'professional', label: 'Professional' },
    { id: 'polite_respectful', label: 'Polite and Respectful' },
    { id: 'short_direct', label: 'Short and Direct' },
    { id: 'friendly_professional', label: 'Friendly Professional' },
    { id: 'apologetic', label: 'Apologetic' },
    { id: 'request_followup', label: 'Request / Follow-up' },
  ];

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

  const els = {
    form: document.getElementById('settings-form'),
    toast: document.getElementById('toast'),
    themeQuickBtn: document.getElementById('theme-quick-btn'),
    themeSelect: document.getElementById('theme-select'),
    collapsedCheckbox: document.getElementById('collapsed-checkbox'),
    autoSendCheckbox: document.getElementById('autosend-checkbox'),
    defaultStyleSelect: document.getElementById('default-style-select'),
    messageLimitInput: document.getElementById('message-limit-input'),
    customInstructionsInput: document.getElementById('custom-instructions-input'),
    backendUrlInput: document.getElementById('backend-url-input'),
    backendTokenInput: document.getElementById('backend-token-input'),
    providerSelect: document.getElementById('provider-select'),
    modelOverrideInput: document.getElementById('model-override-input'),
    timeoutInput: document.getElementById('timeout-input'),
    testConnectionBtn: document.getElementById('test-connection-btn'),
    connectionResult: document.getElementById('connection-result'),
    resetBtn: document.getElementById('reset-btn'),
    saveBtn: document.getElementById('save-btn'),
  };

  function sendRuntime(message) {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        resolve({ ok: false, error: 'Extension runtime unavailable.' });
        return;
      }
      chrome.runtime.sendMessage(message, (res) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve(res || { ok: false, error: 'No response from service worker.' });
      });
    });
  }

  function applyTheme(theme) {
    const resolved = theme === 'system'
      ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      : (theme === 'light' ? 'light' : 'dark');
    document.documentElement.setAttribute('data-theme', resolved);
  }

  function showToast(message, type = 'ok') {
    els.toast.textContent = message;
    els.toast.dataset.type = type;
    els.toast.hidden = false;
  }

  function fillForm(settings) {
    els.themeSelect.value = settings.theme || 'dark';
    els.collapsedCheckbox.checked = Boolean(settings.panelCollapsedByDefault);
    if (els.autoSendCheckbox) els.autoSendCheckbox.checked = Boolean(settings.autoSendOnGenerate);
    els.defaultStyleSelect.value = settings.defaultStyle || 'professional';
    els.messageLimitInput.value = String(settings.messageLimit || 20);
    els.customInstructionsInput.value = settings.customInstructionsDefault || '';
    els.backendUrlInput.value = settings.backendUrl || DEFAULT_SETTINGS.backendUrl;
    if (els.backendTokenInput) els.backendTokenInput.value = settings.backendAuthToken || '';
    els.providerSelect.value = settings.providerPreference || 'auto';
    els.modelOverrideInput.value = settings.modelOverride || '';
    els.timeoutInput.value = String(settings.requestTimeoutMs || 25000);
    applyTheme(els.themeSelect.value);
  }

  function readForm() {
    return {
      theme: els.themeSelect.value,
      panelCollapsedByDefault: els.collapsedCheckbox.checked,
      autoSendOnGenerate: els.autoSendCheckbox ? els.autoSendCheckbox.checked : false,
      defaultStyle: els.defaultStyleSelect.value,
      messageLimit: Number(els.messageLimitInput.value),
      customInstructionsDefault: els.customInstructionsInput.value.trim(),
      backendUrl: els.backendUrlInput.value.trim(),
      backendAuthToken: els.backendTokenInput ? els.backendTokenInput.value.trim() : '',
      providerPreference: els.providerSelect.value,
      modelOverride: els.modelOverrideInput.value.trim(),
      requestTimeoutMs: Number(els.timeoutInput.value),
    };
  }

  async function ensureHostPermissionIfRemote(backendUrl) {
    let parsed;
    try {
      parsed = new URL(backendUrl);
    } catch {
      return true;
    }
    const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1' || parsed.hostname === '[::1]';
    if (isLocal) return true;
    if (typeof chrome === 'undefined' || !chrome.permissions?.request) return true;

    const originPattern = `${parsed.origin}/*`;
    const alreadyGranted = await chrome.permissions.contains({ origins: [originPattern] });
    if (alreadyGranted) return true;
    return chrome.permissions.request({ origins: [originPattern] });
  }

  async function notifyWhatsAppTabs(settings) {
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) return;
    try {
      const tabs = await chrome.tabs.query({ url: ['https://web.whatsapp.com/*', 'https://mail.google.com/*'] });
      for (const tab of tabs) {
        if (typeof tab.id === 'number') {
          chrome.tabs.sendMessage(tab.id, { type: 'SETTINGS_UPDATED', settings }, () => {
            void chrome.runtime.lastError;
          });
        }
      }
    } catch {
      // Ignore unavailable tabs.
    }
  }

  function populateStyles(styles) {
    els.defaultStyleSelect.innerHTML = '';
    for (const s of styles) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.label;
      els.defaultStyleSelect.appendChild(opt);
    }
  }

  async function init() {
    const [stylesRes, settingsRes] = await Promise.all([
      sendRuntime({ type: 'GET_STYLES' }),
      sendRuntime({ type: 'GET_SETTINGS' }),
    ]);

    const styles = stylesRes.ok && Array.isArray(stylesRes.styles) ? stylesRes.styles : FALLBACK_STYLES;
    populateStyles(styles);
    fillForm(settingsRes.ok && settingsRes.settings ? settingsRes.settings : DEFAULT_SETTINGS);
  }

  els.themeSelect.addEventListener('change', () => applyTheme(els.themeSelect.value));
  els.themeQuickBtn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    const next = current === 'dark' ? 'light' : 'dark';
    els.themeSelect.value = next;
    applyTheme(next);
  });

  els.testConnectionBtn.addEventListener('click', async () => {
    const url = els.backendUrlInput.value.trim();
    els.connectionResult.textContent = 'Testing connection...';
    els.connectionResult.dataset.state = '';
    els.testConnectionBtn.disabled = true;

    try {
      await ensureHostPermissionIfRemote(url);
      const res = await sendRuntime({ type: 'CHECK_BACKEND_HEALTH', backendUrl: url });
      if (res.ok) {
        const modelInfo = res.model ? ` (${res.model})` : '';
        els.connectionResult.textContent = res.configured
          ? `Connected · Provider: ${res.provider}${modelInfo}`
          : `Connected · Provider ${res.provider} is missing API key in backend .env`;
        els.connectionResult.dataset.state = res.configured ? 'ok' : 'warn';
      } else {
        els.connectionResult.textContent = res.error || 'Could not reach backend.';
        els.connectionResult.dataset.state = 'err';
      }
    } finally {
      els.testConnectionBtn.disabled = false;
    }
  });

  els.form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const candidate = readForm();

    try {
      const granted = await ensureHostPermissionIfRemote(candidate.backendUrl);
      if (!granted) {
        showToast('Permission for the remote backend URL was denied. Settings were not saved.', 'error');
        return;
      }
    } catch (err) {
      showToast(err?.message || 'Failed to request host permission.', 'error');
      return;
    }

    els.saveBtn.disabled = true;
    try {
      const res = await sendRuntime({ type: 'SAVE_SETTINGS', settings: candidate });
      if (!res.ok) {
        showToast(res.error || 'Failed to save settings.', 'error');
        return;
      }
      fillForm(res.settings);
      await notifyWhatsAppTabs(res.settings);
      showToast('Settings saved and applied to open WhatsApp Web and Gmail tabs.');
    } finally {
      els.saveBtn.disabled = false;
    }
  });

  els.resetBtn.addEventListener('click', async () => {
    const res = await sendRuntime({ type: 'SAVE_SETTINGS', settings: DEFAULT_SETTINGS });
    if (res.ok) {
      fillForm(res.settings);
      await notifyWhatsAppTabs(res.settings);
      showToast('Default settings restored.');
    } else {
      showToast(res.error || 'Could not reset defaults.', 'error');
    }
  });

  init();
})();
