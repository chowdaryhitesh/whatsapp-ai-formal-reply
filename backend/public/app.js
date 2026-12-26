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

  const THEME_KEY = 'waai_pwa_theme';
  const STYLE_KEY = 'waai_pwa_style';
  const TOKEN_KEY = 'waai_pwa_backend_token';

  const els = {
    statusLine: document.getElementById('status-line'),
    installBtn: document.getElementById('install-btn'),
    themeBtn: document.getElementById('theme-btn'),
    incomingText: document.getElementById('incoming-text'),
    pasteBtn: document.getElementById('paste-btn'),
    clearBtn: document.getElementById('clear-btn'),
    styleSelect: document.getElementById('style-select'),
    styleChips: document.getElementById('style-chips'),
    customInstructions: document.getElementById('custom-instructions'),
    generateBtn: document.getElementById('generate-btn'),
    regenerateBtn: document.getElementById('regenerate-btn'),
    loading: document.getElementById('loading'),
    loadingText: document.getElementById('loading-text'),
    errorBox: document.getElementById('error-box'),
    statusBox: document.getElementById('status-box'),
    replyOutput: document.getElementById('reply-output'),
    charCount: document.getElementById('char-count'),
    copyBtn: document.getElementById('copy-btn'),
    tokenDetails: document.getElementById('token-details'),
    tokenInput: document.getElementById('token-input'),
    rememberToken: document.getElementById('remember-token'),
    metaLine: document.getElementById('meta-line'),
  };

  let busy = false;
  let deferredInstallPrompt = null;

  function applyTheme(theme) {
    const resolved = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', resolved);
    els.themeBtn.innerHTML = resolved === 'dark' ? '&#9728;' : '&#9790;';
    els.themeBtn.setAttribute('title', resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    try { localStorage.setItem(THEME_KEY, resolved); } catch {}
  }

  function showError(msg) {
    els.statusBox.hidden = true;
    els.errorBox.textContent = String(msg || 'Something went wrong.');
    els.errorBox.hidden = false;
  }

  function showStatus(msg) {
    els.errorBox.hidden = true;
    els.statusBox.textContent = String(msg || '');
    els.statusBox.hidden = !msg;
  }

  function clearAlerts() {
    els.errorBox.hidden = true;
    els.errorBox.textContent = '';
    els.statusBox.hidden = true;
    els.statusBox.textContent = '';
  }

  function setLoading(loading, label) {
    busy = Boolean(loading);
    els.loading.hidden = !busy;
    if (label) els.loadingText.textContent = label;
    els.generateBtn.disabled = busy;
    els.styleSelect.disabled = busy;
    syncOutputButtons();
  }

  function syncOutputButtons() {
    const len = els.replyOutput.value.length;
    const hasReply = els.replyOutput.value.trim().length > 0;
    els.charCount.textContent = `${len} char${len === 1 ? '' : 's'}`;
    els.copyBtn.disabled = busy || !hasReply;
    els.regenerateBtn.disabled = busy || !els.incomingText.value.trim();
  }

  function renderStyles(styles, selectedId) {
    els.styleSelect.innerHTML = '';
    els.styleChips.innerHTML = '';
    for (const s of styles) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.label;
      els.styleSelect.appendChild(opt);

      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `style-chip${s.id === selectedId ? ' active' : ''}`;
      chip.dataset.styleId = s.id;
      chip.textContent = s.label;
      chip.addEventListener('click', () => selectStyle(s.id));
      els.styleChips.appendChild(chip);
    }
    els.styleSelect.value = selectedId || 'professional';
  }

  function selectStyle(styleId) {
    els.styleSelect.value = styleId;
    for (const chip of els.styleChips.querySelectorAll('.style-chip')) {
      chip.classList.toggle('active', chip.dataset.styleId === styleId);
    }
    try { localStorage.setItem(STYLE_KEY, styleId); } catch {}
  }

  function loadStoredToken() {
    try {
      const persisted = localStorage.getItem(TOKEN_KEY);
      if (persisted) {
        els.tokenInput.value = persisted;
        els.rememberToken.checked = true;
        return;
      }
      const sessionTok = sessionStorage.getItem(TOKEN_KEY);
      if (sessionTok) els.tokenInput.value = sessionTok;
    } catch {}
  }

  function saveStoredToken() {
    const tok = els.tokenInput.value.trim();
    try {
      if (els.rememberToken.checked && tok) {
        localStorage.setItem(TOKEN_KEY, tok);
        sessionStorage.removeItem(TOKEN_KEY);
      } else {
        localStorage.removeItem(TOKEN_KEY);
        if (tok) sessionStorage.setItem(TOKEN_KEY, tok);
        else sessionStorage.removeItem(TOKEN_KEY);
      }
    } catch {}
  }

  function parseMessages(rawText) {
    const cleaned = String(rawText || '').trim();
    if (!cleaned) return [];
    // Treat pasted message cleanly as incoming context (truncated to backend's per-message cap).
    return [{ role: 'incoming', text: cleaned.slice(0, 1500) }];
  }

  async function generateReply(regenerate) {
    clearAlerts();
    const messages = parseMessages(els.incomingText.value);
    if (messages.length === 0) {
      showError('Paste or share an incoming WhatsApp message first.');
      els.incomingText.focus();
      return;
    }

    const headers = { 'Content-Type': 'application/json' };
    const token = els.tokenInput.value.trim();
    if (token) headers.Authorization = `Bearer ${token}`;

    setLoading(true, regenerate ? 'Regenerating reply...' : 'Generating formal reply...');
    try {
      const res = await fetch('/api/generate-reply', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          messages,
          style: els.styleSelect.value,
          customInstructions: els.customInstructions.value.trim(),
          regenerate: Boolean(regenerate),
        }),
      });

      let data = null;
      try {
        data = await res.json();
      } catch {
        throw new Error('Server returned an invalid response.');
      }

      if (res.status === 401) {
        els.tokenDetails.open = true;
        throw new Error('Access token required. Open "Backend Access Token" below and enter your server token.');
      }
      if (!res.ok || !data?.reply) {
        throw new Error(data?.error || `Failed to generate reply (HTTP ${res.status}).`);
      }

      els.replyOutput.value = data.reply;
      els.metaLine.textContent = `Provider: ${data.provider || 'ai'}${data.model ? ` (${data.model})` : ''} · Manual send`;
      showStatus('Reply ready. Review, tap Copy Reply, and paste into WhatsApp.');
    } catch (err) {
      showError(err?.message || 'Could not reach the backend server.');
    } finally {
      messages.length = 0;
      setLoading(false);
    }
  }

  async function copyReply() {
    const text = els.replyOutput.value.trim();
    if (!text) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        els.replyOutput.focus();
        els.replyOutput.select();
        document.execCommand('copy');
      }
      showStatus('Copied! Tap "Open WhatsApp" and paste it into your chat.');
    } catch {
      showError('Copy failed. Long-press the reply text and copy manually.');
    }
  }

  async function pasteIncoming() {
    clearAlerts();
    if (!navigator.clipboard?.readText) {
      showError('Clipboard paste button is unavailable here. Long-press inside the message box and tap Paste.');
      els.incomingText.focus();
      return;
    }
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip || !clip.trim()) {
        showError('Your clipboard is empty.');
        return;
      }
      els.incomingText.value = clip.trim();
      syncOutputButtons();
    } catch {
      showError('Clipboard permission denied. Long-press inside the message box and tap Paste.');
    }
  }

  function applySharedTextFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const sharedText = params.get('text') || params.get('title') || '';
    if (sharedText.trim()) {
      els.incomingText.value = sharedText.trim();
      // Remove shared text from address bar immediately so history stays clean.
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }

  async function initBackendMeta() {
    let preferredStyle = 'professional';
    try { preferredStyle = localStorage.getItem(STYLE_KEY) || 'professional'; } catch {}

    try {
      const res = await fetch('/api/health');
      if (!res.ok) throw new Error('unhealthy');
      const data = await res.json();
      const styles = Array.isArray(data.styles) && data.styles.length > 0 ? data.styles : FALLBACK_STYLES;
      renderStyles(styles, preferredStyle);
      els.statusLine.textContent = data.configured
        ? `Ready · ${data.provider}${data.model ? ` (${data.model})` : ''}`
        : `Connected · Missing ${data.provider} API key`;
    } catch {
      renderStyles(FALLBACK_STYLES, preferredStyle);
      els.statusLine.textContent = 'Offline — check server connection';
    }
  }

  // Events
  els.themeBtn.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') || 'dark';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });
  els.styleSelect.addEventListener('change', () => selectStyle(els.styleSelect.value));
  els.incomingText.addEventListener('input', syncOutputButtons);
  els.replyOutput.addEventListener('input', syncOutputButtons);
  els.pasteBtn.addEventListener('click', pasteIncoming);
  els.clearBtn.addEventListener('click', () => {
    els.incomingText.value = '';
    els.replyOutput.value = '';
    clearAlerts();
    syncOutputButtons();
  });
  els.generateBtn.addEventListener('click', () => generateReply(false));
  els.regenerateBtn.addEventListener('click', () => generateReply(true));
  els.copyBtn.addEventListener('click', copyReply);
  els.tokenInput.addEventListener('change', saveStoredToken);
  els.rememberToken.addEventListener('change', saveStoredToken);

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    els.installBtn.hidden = false;
  });
  els.installBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try { await deferredInstallPrompt.userChoice; } catch {}
    deferredInstallPrompt = null;
    els.installBtn.hidden = true;
  });

  // Init
  let savedTheme = 'dark';
  try { savedTheme = localStorage.getItem(THEME_KEY) || 'dark'; } catch {}
  applyTheme(savedTheme);
  loadStoredToken();
  applySharedTextFromUrl();
  initBackendMeta();
  syncOutputButtons();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
})();
