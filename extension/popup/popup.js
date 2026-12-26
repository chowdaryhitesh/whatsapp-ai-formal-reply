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

  const els = {
    themeToggle: document.getElementById('theme-toggle'),
    waStatus: document.getElementById('wa-status'),
    backendStatus: document.getElementById('backend-status'),
    styleSelect: document.getElementById('style-select'),
    pageNotice: document.getElementById('page-notice'),
    openPanelBtn: document.getElementById('open-panel-btn'),
    openSettingsBtn: document.getElementById('open-settings-btn'),
  };

  let activeWhatsAppTabId = null;
  let currentTheme = 'dark';

  function sendRuntime(message) {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        resolve({ ok: false, error: 'Runtime unavailable.' });
        return;
      }
      chrome.runtime.sendMessage(message, (res) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        resolve(res || { ok: false });
      });
    });
  }

  function applyTheme(theme) {
    const resolved = theme === 'system'
      ? (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
      : (theme === 'light' ? 'light' : 'dark');
    currentTheme = resolved;
    document.documentElement.setAttribute('data-theme', resolved);
    els.themeToggle.innerHTML = resolved === 'dark' ? '&#9728;' : '&#9790;';
    els.themeToggle.setAttribute('aria-label', resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  }

  async function notifyWhatsAppTabs(settings) {
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) return;
    try {
      // Strictly query ONLY WhatsApp Web tabs — never inspect unrelated tabs.
      const tabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' });
      for (const tab of tabs) {
        if (typeof tab.id === 'number') {
          chrome.tabs.sendMessage(tab.id, { type: 'SETTINGS_UPDATED', settings }, () => {
            void chrome.runtime.lastError;
          });
        }
      }
    } catch {
      // Ignore if tab is not ready.
    }
  }

  async function detectActiveWhatsAppTab() {
    if (typeof chrome === 'undefined' || !chrome.tabs?.query) {
      els.waStatus.textContent = 'Unavailable';
      els.waStatus.dataset.state = 'warn';
      return;
    }
    try {
      // Privacy guard: filter strictly by web.whatsapp.com so unrelated tabs are never accessed.
      const tabs = await chrome.tabs.query({
        active: true,
        currentWindow: true,
        url: 'https://web.whatsapp.com/*',
      });
      if (tabs && tabs.length > 0 && typeof tabs[0].id === 'number') {
        activeWhatsAppTabId = tabs[0].id;
        els.waStatus.textContent = 'Connected';
        els.waStatus.dataset.state = 'ok';
        els.openPanelBtn.disabled = false;
        els.pageNotice.textContent = 'WhatsApp Web detected. Open the floating panel and click Generate when ready.';
      } else {
        activeWhatsAppTabId = null;
        els.waStatus.textContent = 'Not Active';
        els.waStatus.dataset.state = 'warn';
        els.openPanelBtn.disabled = true;
        els.pageNotice.textContent = 'Switch to an open web.whatsapp.com tab to generate formal replies.';
      }
    } catch {
      els.waStatus.textContent = 'Not Active';
      els.waStatus.dataset.state = 'warn';
    }
  }

  async function checkBackend() {
    const health = await sendRuntime({ type: 'CHECK_BACKEND_HEALTH' });
    if (health.ok) {
      els.backendStatus.textContent = health.configured ? health.provider : 'Needs Key';
      els.backendStatus.dataset.state = health.configured ? 'ok' : 'warn';
    } else {
      els.backendStatus.textContent = 'Offline';
      els.backendStatus.dataset.state = 'err';
    }
  }

  function populateStyles(styles, selected) {
    els.styleSelect.innerHTML = '';
    for (const s of styles) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.label;
      els.styleSelect.appendChild(opt);
    }
    els.styleSelect.value = selected || 'professional';
  }

  async function init() {
    const [stylesRes, settingsRes] = await Promise.all([
      sendRuntime({ type: 'GET_STYLES' }),
      sendRuntime({ type: 'GET_SETTINGS' }),
    ]);

    const styles = stylesRes.ok && Array.isArray(stylesRes.styles) ? stylesRes.styles : FALLBACK_STYLES;
    const settings = settingsRes.ok && settingsRes.settings ? settingsRes.settings : {};

    applyTheme(settings.theme || 'dark');
    populateStyles(styles, settings.defaultStyle || 'professional');

    await Promise.all([detectActiveWhatsAppTab(), checkBackend()]);
  }

  els.themeToggle.addEventListener('click', async () => {
    const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
    applyTheme(nextTheme);
    const res = await sendRuntime({ type: 'SAVE_SETTINGS', settings: { theme: nextTheme } });
    if (res.ok && res.settings) {
      await notifyWhatsAppTabs(res.settings);
    }
  });

  els.styleSelect.addEventListener('change', async () => {
    const res = await sendRuntime({ type: 'SAVE_SETTINGS', settings: { defaultStyle: els.styleSelect.value } });
    if (res.ok && res.settings) {
      await notifyWhatsAppTabs(res.settings);
    }
  });

  els.openPanelBtn.addEventListener('click', async () => {
    if (activeWhatsAppTabId === null || typeof chrome === 'undefined' || !chrome.tabs?.sendMessage) return;
    chrome.tabs.sendMessage(activeWhatsAppTabId, { type: 'OPEN_PANEL' }, () => {
      if (chrome.runtime.lastError) {
        els.pageNotice.textContent = 'Please refresh the WhatsApp Web tab to activate the assistant.';
        return;
      }
      window.close();
    });
  });

  els.openSettingsBtn.addEventListener('click', () => {
    sendRuntime({ type: 'OPEN_OPTIONS' });
  });

  init();
})();
