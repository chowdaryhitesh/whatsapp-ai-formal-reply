(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.WAAIReply = root.WAAIReply || {};
  Object.assign(root.WAAIReply, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PANEL_HOST_ID = 'wa-ai-formal-reply-host';

  const DEFAULT_STYLES = [
    { id: 'highly_formal', label: 'Highly Formal' },
    { id: 'professional', label: 'Professional' },
    { id: 'polite_respectful', label: 'Polite and Respectful' },
    { id: 'short_direct', label: 'Short and Direct' },
    { id: 'friendly_professional', label: 'Friendly Professional' },
    { id: 'apologetic', label: 'Apologetic' },
    { id: 'request_followup', label: 'Request / Follow-up' },
  ];

  const PANEL_CSS = `
    :host {
      --bg: #111b21;
      --surface: #182329;
      --surface-elev: #202c33;
      --border: rgba(255, 255, 255, 0.11);
      --text: #e9edef;
      --muted: #9eb0ba;
      --accent: #00a884;
      --accent-hover: #06be96;
      --accent-ink: #07221b;
      --danger-bg: rgba(239, 68, 68, 0.14);
      --danger-border: rgba(239, 68, 68, 0.4);
      --danger-text: #fca5a5;
      --warn-bg: rgba(245, 158, 11, 0.14);
      --warn-border: rgba(245, 158, 11, 0.42);
      --warn-text: #fcd34d;
      --ok-bg: rgba(0, 168, 132, 0.15);
      --ok-text: #6ee7b7;
      --shadow: 0 18px 44px rgba(0, 0, 0, 0.45), 0 2px 10px rgba(0, 0, 0, 0.3);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Helvetica, Arial, sans-serif;
      color: var(--text);
      font-size: 13px;
      line-height: 1.4;
    }

    :host([data-theme="light"]) {
      --bg: #ffffff;
      --surface: #f4f7f6;
      --surface-elev: #edf2f0;
      --border: rgba(17, 27, 33, 0.13);
      --text: #111b21;
      --muted: #54656f;
      --accent: #008069;
      --accent-hover: #016c58;
      --accent-ink: #ffffff;
      --danger-bg: rgba(220, 38, 38, 0.08);
      --danger-border: rgba(220, 38, 38, 0.28);
      --danger-text: #991b1b;
      --warn-bg: rgba(217, 119, 6, 0.1);
      --warn-border: rgba(217, 119, 6, 0.32);
      --warn-text: #92400e;
      --ok-bg: rgba(0, 128, 105, 0.1);
      --ok-text: #065f46;
      --shadow: 0 16px 38px rgba(17, 27, 33, 0.18), 0 2px 8px rgba(17, 27, 33, 0.08);
    }

    *, *::before, *::after {
      box-sizing: border-box;
    }

    .waai-fab {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      padding: 9px 14px;
      border-radius: 999px;
      box-shadow: var(--shadow);
      cursor: pointer;
      font-size: 13px;
      font-weight: 600;
      transition: transform 0.15s ease, border-color 0.15s ease, background 0.15s ease;
    }

    .waai-fab:hover {
      transform: translateY(-1px);
      border-color: var(--accent);
    }

    .waai-fab-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--accent);
      box-shadow: 0 0 0 3px var(--ok-bg);
    }

    .waai-panel {
      width: 356px;
      max-width: calc(100vw - 28px);
      max-height: calc(100vh - 116px);
      overflow-y: auto;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 16px;
      box-shadow: var(--shadow);
      color: var(--text);
      display: flex;
      flex-direction: column;
    }

    .waai-panel[hidden], .waai-fab[hidden], [hidden] {
      display: none !important;
    }

    .waai-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 14px;
      border-bottom: 1px solid var(--border);
      background: var(--surface);
      border-radius: 16px 16px 0 0;
    }

    .waai-brand {
      display: flex;
      align-items: center;
      gap: 9px;
      min-width: 0;
    }

    .waai-logo {
      width: 26px;
      height: 26px;
      border-radius: 8px;
      background: var(--accent);
      color: var(--accent-ink);
      display: grid;
      place-items: center;
      font-weight: 800;
      font-size: 12px;
      flex-shrink: 0;
    }

    .waai-title-wrap {
      min-width: 0;
    }

    .waai-title {
      font-size: 13px;
      font-weight: 700;
      margin: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .waai-chat-status {
      font-size: 11px;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .waai-header-actions {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .waai-icon-btn {
      border: 1px solid transparent;
      background: transparent;
      color: var(--muted);
      width: 28px;
      height: 28px;
      border-radius: 8px;
      cursor: pointer;
      display: grid;
      place-items: center;
      font-size: 13px;
      transition: background 0.14s ease, color 0.14s ease;
    }

    .waai-icon-btn:hover {
      background: var(--surface-elev);
      color: var(--text);
    }

    .waai-body {
      padding: 12px 14px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .waai-privacy {
      display: flex;
      align-items: flex-start;
      gap: 7px;
      padding: 8px 10px;
      border-radius: 10px;
      background: var(--ok-bg);
      color: var(--ok-text);
      font-size: 11px;
      line-height: 1.35;
    }

    .waai-field {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .waai-label-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .waai-label {
      font-size: 11px;
      font-weight: 600;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .waai-char-count {
      font-size: 11px;
      color: var(--muted);
    }

    .waai-select,
    .waai-input,
    .waai-textarea {
      width: 100%;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--surface-elev);
      color: var(--text);
      padding: 8px 10px;
      font-size: 13px;
      font-family: inherit;
      outline: none;
      transition: border-color 0.15s ease;
    }

    .waai-select:focus,
    .waai-input:focus,
    .waai-textarea:focus {
      border-color: var(--accent);
    }

    .waai-textarea {
      min-height: 98px;
      resize: vertical;
      line-height: 1.45;
    }

    .waai-btn-row {
      display: flex;
      gap: 8px;
    }

    .waai-btn {
      flex: 1;
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 9px 12px;
      font-size: 12.5px;
      font-weight: 600;
      font-family: inherit;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      background: var(--surface-elev);
      color: var(--text);
      transition: background 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
    }

    .waai-btn:hover:not(:disabled) {
      border-color: var(--accent);
    }

    .waai-btn:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }

    .waai-btn-primary {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-ink);
    }

    .waai-btn-primary:hover:not(:disabled) {
      background: var(--accent-hover);
      border-color: var(--accent-hover);
    }

    .waai-btn-secondary {
      flex: 0 0 auto;
    }

    .waai-btn-sm {
      padding: 6px 9px;
      font-size: 11.5px;
    }

    .waai-loading {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 10px;
      background: var(--surface);
      border: 1px solid var(--border);
      color: var(--muted);
      font-size: 12px;
    }

    .waai-spinner {
      width: 14px;
      height: 14px;
      border: 2px solid var(--border);
      border-top-color: var(--accent);
      border-radius: 50%;
      animation: waai-spin 0.8s linear infinite;
      flex-shrink: 0;
    }

    @keyframes waai-spin {
      to { transform: rotate(360deg); }
    }

    .waai-alert {
      padding: 9px 11px;
      border-radius: 10px;
      font-size: 12px;
      line-height: 1.4;
      border: 1px solid transparent;
    }

    .waai-alert-error {
      background: var(--danger-bg);
      border-color: var(--danger-border);
      color: var(--danger-text);
    }

    .waai-alert-warn {
      background: var(--warn-bg);
      border-color: var(--warn-border);
      color: var(--warn-text);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .waai-alert-ok {
      background: var(--ok-bg);
      border-color: rgba(0, 168, 132, 0.35);
      color: var(--ok-text);
    }

    .waai-draft-preview {
      font-size: 11.5px;
      padding: 6px 8px;
      border-radius: 7px;
      background: rgba(0, 0, 0, 0.14);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    :host([data-theme="light"]) .waai-draft-preview {
      background: rgba(0, 0, 0, 0.05);
    }

    .waai-autosend-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 9px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--surface);
      font-size: 11.5px;
      color: var(--muted);
      cursor: pointer;
    }

    .waai-autosend-row[data-active="true"] {
      border-color: var(--warn-border);
      background: var(--warn-bg);
      color: var(--warn-text);
    }

    .waai-autosend-row input {
      accent-color: #d97706;
      margin: 0;
    }

    .waai-meta-footer {
      font-size: 11px;
      color: var(--muted);
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-top: 2px;
    }
  `;

  function resolveTheme(theme) {
    if (theme === 'light' || theme === 'dark') return theme;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    return 'dark';
  }

  function createFloatingPanel(options = {}) {
    const doc = options.doc || (typeof document !== 'undefined' ? document : null);
    if (!doc || !doc.body) {
      throw new Error('Document body is required to mount the floating panel.');
    }

    // Singleton guard: prevent duplicate panel injection.
    const existingHost = doc.getElementById(PANEL_HOST_ID);
    if (existingHost && existingHost.__waaiPanelApi) {
      return existingHost.__waaiPanelApi;
    }
    if (existingHost) {
      existingHost.remove();
    }

    const styles = Array.isArray(options.styles) && options.styles.length > 0 ? options.styles : DEFAULT_STYLES;
    const callbacks = options.callbacks || {};
    const labels = {
      ariaLabel: 'WhatsApp AI Formal Reply Assistant',
      fabText: 'AI Formal Reply',
      title: 'Formal Reply Assistant',
      waitingText: 'Waiting for active chat',
      privacyText: 'Reads the active conversation only when you click Generate. Sends anonymized turns to your configured AI backend. Never auto-sends.',
      generateText: 'Generate Formal Reply',
      insertText: 'Insert into WhatsApp',
      editorPlaceholder: 'Your generated reply will appear here. Review and edit before inserting.',
      activePrefix: 'Active',
      ...(options.labels || {}),
    };

    let currentTheme = options.theme || 'dark';
    let collapsed = Boolean(options.collapsed);
    let busy = false;
    let hasReply = false;

    const host = doc.createElement('div');
    host.id = PANEL_HOST_ID;
    host.setAttribute('data-theme', resolveTheme(currentTheme));

    const shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

    const styleEl = doc.createElement('style');
    styleEl.textContent = PANEL_CSS;
    shadow.appendChild(styleEl);

    // Collapsed launcher pill
    const fab = doc.createElement('button');
    fab.type = 'button';
    fab.className = 'waai-fab';
    fab.setAttribute('aria-label', 'Open WhatsApp AI Formal Reply Assistant');
    fab.innerHTML = '<span class="waai-fab-dot" aria-hidden="true"></span><span>AI Formal Reply</span>';
    shadow.appendChild(fab);

    // Expanded floating panel
    const panel = doc.createElement('section');
    panel.className = 'waai-panel';
    panel.setAttribute('aria-label', 'WhatsApp AI Formal Reply Assistant');
    panel.innerHTML = `
      <header class="waai-header">
        <div class="waai-brand">
          <div class="waai-logo" aria-hidden="true">AI</div>
          <div class="waai-title-wrap">
            <h2 class="waai-title">Formal Reply Assistant</h2>
            <div class="waai-chat-status" data-role="chat-status">Waiting for active chat</div>
          </div>
        </div>
        <div class="waai-header-actions">
          <button type="button" class="waai-icon-btn" data-action="toggle-theme" title="Switch theme" aria-label="Switch light or dark theme">&#9790;</button>
          <button type="button" class="waai-icon-btn" data-action="open-settings" title="Open settings" aria-label="Open settings">&#9881;</button>
          <button type="button" class="waai-icon-btn" data-action="collapse" title="Minimize panel" aria-label="Minimize panel">&minus;</button>
        </div>
      </header>
      <div class="waai-body">
        <div class="waai-privacy" role="note" data-role="privacy-indicator">
          <span aria-hidden="true">&#128274;</span>
          <span>Reads the active conversation only when you click Generate. Sends anonymized turns to your configured AI backend. Never auto-sends.</span>
        </div>

        <div class="waai-field">
          <label class="waai-label" for="waai-style-select">Reply Style</label>
          <select id="waai-style-select" class="waai-select" data-role="style-select"></select>
        </div>

        <div class="waai-field">
          <label class="waai-label" for="waai-custom-input">Custom Instructions (Optional)</label>
          <input id="waai-custom-input" class="waai-input" data-role="custom-instructions" type="text" maxlength="500" placeholder="e.g., Mention I will share the report by Friday">
        </div>

        <div class="waai-btn-row">
          <button type="button" class="waai-btn waai-btn-primary" data-action="generate">Generate Formal Reply</button>
          <button type="button" class="waai-btn waai-btn-secondary" data-action="regenerate" title="Regenerate reply" aria-label="Regenerate reply" disabled>Regenerate</button>
        </div>

        <label class="waai-autosend-row" data-role="autosend-wrap" hidden>
          <span>Auto-send on Generate (direct chats only)</span>
          <input type="checkbox" data-role="autosend-toggle" aria-label="Auto-send after Generate on direct chats only">
        </label>

        <div class="waai-loading" data-role="loading" hidden>
          <span class="waai-spinner" aria-hidden="true"></span>
          <span data-role="loading-text">Generating context-aware reply...</span>
        </div>

        <div class="waai-alert waai-alert-error" data-role="error" role="alert" hidden></div>
        <div class="waai-alert waai-alert-ok" data-role="status" role="status" hidden></div>

        <div class="waai-alert waai-alert-warn" data-role="draft-confirm" role="alertdialog" hidden>
          <div><strong>Unsent draft detected.</strong> Choose how to proceed without losing your text:</div>
          <div class="waai-draft-preview" data-role="draft-preview"></div>
          <div class="waai-btn-row">
            <button type="button" class="waai-btn waai-btn-sm waai-btn-primary" data-action="confirm-replace">Replace</button>
            <button type="button" class="waai-btn waai-btn-sm" data-action="confirm-append">Append</button>
            <button type="button" class="waai-btn waai-btn-sm" data-action="cancel-replace">Cancel</button>
          </div>
        </div>

        <div class="waai-field">
          <div class="waai-label-row">
            <label class="waai-label" for="waai-reply-editor">Generated Reply</label>
            <span class="waai-char-count" data-role="char-count">0 chars</span>
          </div>
          <textarea id="waai-reply-editor" class="waai-textarea" data-role="reply-editor" placeholder="Your generated reply will appear here. Review and edit before inserting."></textarea>
        </div>

        <div class="waai-btn-row">
          <button type="button" class="waai-btn" data-action="copy" disabled>Copy</button>
          <button type="button" class="waai-btn waai-btn-primary" data-action="insert" disabled>Insert into WhatsApp</button>
        </div>

        <div class="waai-meta-footer">
          <span data-role="meta-info">Manual send required</span>
          <span>On-demand mode</span>
        </div>
      </div>
    `;
    shadow.appendChild(panel);

    const els = {
      chatStatus: panel.querySelector('[data-role="chat-status"]'),
      styleSelect: panel.querySelector('[data-role="style-select"]'),
      customInput: panel.querySelector('[data-role="custom-instructions"]'),
      generateBtn: panel.querySelector('[data-action="generate"]'),
      regenerateBtn: panel.querySelector('[data-action="regenerate"]'),
      autoSendWrap: panel.querySelector('[data-role="autosend-wrap"]'),
      autoSendToggle: panel.querySelector('[data-role="autosend-toggle"]'),
      loading: panel.querySelector('[data-role="loading"]'),
      loadingText: panel.querySelector('[data-role="loading-text"]'),
      error: panel.querySelector('[data-role="error"]'),
      status: panel.querySelector('[data-role="status"]'),
      draftConfirm: panel.querySelector('[data-role="draft-confirm"]'),
      draftPreview: panel.querySelector('[data-role="draft-preview"]'),
      editor: panel.querySelector('[data-role="reply-editor"]'),
      charCount: panel.querySelector('[data-role="char-count"]'),
      copyBtn: panel.querySelector('[data-action="copy"]'),
      insertBtn: panel.querySelector('[data-action="insert"]'),
      themeBtn: panel.querySelector('[data-action="toggle-theme"]'),
      settingsBtn: panel.querySelector('[data-action="open-settings"]'),
      collapseBtn: panel.querySelector('[data-action="collapse"]'),
      confirmReplaceBtn: panel.querySelector('[data-action="confirm-replace"]'),
      confirmAppendBtn: panel.querySelector('[data-action="confirm-append"]'),
      cancelReplaceBtn: panel.querySelector('[data-action="cancel-replace"]'),
      metaInfo: panel.querySelector('[data-role="meta-info"]'),
    };

    for (const s of styles) {
      const opt = doc.createElement('option');
      opt.value = s.id;
      opt.textContent = s.label;
      els.styleSelect.appendChild(opt);
    }
    if (options.defaultStyle) {
      els.styleSelect.value = options.defaultStyle;
    }
    if (options.customInstructionsDefault) {
      els.customInput.value = options.customInstructionsDefault;
    }

    function syncCollapseState() {
      fab.hidden = !collapsed;
      panel.hidden = collapsed;
    }

    function syncThemeIcon() {
      const resolved = resolveTheme(currentTheme);
      host.setAttribute('data-theme', resolved);
      els.themeBtn.innerHTML = resolved === 'dark' ? '&#9728;' : '&#9790;';
      els.themeBtn.setAttribute('title', resolved === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    }

    function syncEditorButtons() {
      const len = els.editor.value.length;
      const hasText = els.editor.value.trim().length > 0;
      els.charCount.textContent = `${len} char${len === 1 ? '' : 's'}`;
      els.copyBtn.disabled = busy || !hasText;
      els.insertBtn.disabled = busy || !hasText;
      els.regenerateBtn.disabled = busy || (!hasReply && !hasText);
    }

    function clearAlerts() {
      els.error.hidden = true;
      els.error.textContent = '';
      els.status.hidden = true;
      els.status.textContent = '';
    }

    function hideDraftConfirm() {
      els.draftConfirm.hidden = true;
      els.draftPreview.textContent = '';
    }

    function setLoading(isLoading, message) {
      busy = Boolean(isLoading);
      els.loading.hidden = !busy;
      if (message) els.loadingText.textContent = message;
      els.generateBtn.disabled = busy;
      els.styleSelect.disabled = busy;
      els.customInput.disabled = busy;
      syncEditorButtons();
    }

    function setError(message) {
      els.status.hidden = true;
      els.error.textContent = String(message || 'Something went wrong.');
      els.error.hidden = false;
    }

    function setStatus(message) {
      els.error.hidden = true;
      els.status.textContent = String(message || '');
      els.status.hidden = !message;
    }

    function setReply(replyText, meta) {
      els.editor.value = String(replyText || '');
      hasReply = els.editor.value.trim().length > 0;
      hideDraftConfirm();
      syncEditorButtons();
      if (meta) {
        const count = Number(meta.messagesUsed) || 0;
        const provider = meta.provider ? ` · ${meta.provider}` : '';
        const sendMode = enableAutoSendToggle && autoSendEnabled ? 'Direct-chat auto-send ON' : 'Manual send';
        els.metaInfo.textContent = count > 0
          ? `${count} msg${count === 1 ? '' : 's'} used${provider} · ${sendMode}`
          : `${sendMode}${provider}`;
      }
    }

    function setConversationState(info) {
      if (info && info.active) {
        // Show only transient label locally inside Shadow DOM; never sent or logged.
        els.chatStatus.textContent = info.title ? `${labels.activePrefix}: ${info.title}` : 'Active conversation detected';
      } else {
        els.chatStatus.textContent = labels.waitingText;
      }
    }

    function showDraftConfirmation(existingDraft) {
      const safeDraft = String(existingDraft ?? '');
      const preview = safeDraft.slice(0, 120);
      els.draftPreview.textContent = `"${preview}${safeDraft.length > 120 ? '...' : ''}"`;
      els.draftConfirm.hidden = false;
    }

    function resetForConversationSwitch(info) {
      setConversationState(info);
      els.editor.value = '';
      hasReply = false;
      clearAlerts();
      hideDraftConfirm();
      els.metaInfo.textContent = 'Conversation switched · Ready';
      syncEditorButtons();
    }

    function setTheme(theme) {
      currentTheme = theme === 'light' || theme === 'dark' || theme === 'system' ? theme : 'dark';
      syncThemeIcon();
    }

    let autoSendEnabled = Boolean(options.autoSendOnGenerate);
    const enableAutoSendToggle = Boolean(options.enableAutoSendToggle);
    const privacySpans = panel.querySelectorAll('[data-role="privacy-indicator"] span');

    function syncAutoSendUi() {
      if (!enableAutoSendToggle) {
        els.autoSendWrap.hidden = true;
        els.generateBtn.textContent = labels.generateText;
        if (privacySpans[1]) privacySpans[1].textContent = labels.privacyText;
        return;
      }
      els.autoSendWrap.hidden = false;
      els.autoSendToggle.checked = autoSendEnabled;
      els.autoSendWrap.dataset.active = autoSendEnabled ? 'true' : 'false';
      els.generateBtn.textContent = autoSendEnabled ? 'Generate & Send' : labels.generateText;
      if (privacySpans[1]) {
        privacySpans[1].textContent = autoSendEnabled
          ? 'Reads the active chat only when you click Generate & Send. Auto-send is ON for direct chats only (skips groups and unsent drafts).'
          : labels.privacyText;
      }
      if (!hasReply) {
        els.metaInfo.textContent = autoSendEnabled ? 'Auto-send ON (direct chats only)' : 'Manual send required';
      }
    }

    function setCollapsed(nextCollapsed) {
      collapsed = Boolean(nextCollapsed);
      syncCollapseState();
    }

    // Event bindings
    fab.addEventListener('click', () => setCollapsed(false));
    els.collapseBtn.addEventListener('click', () => setCollapsed(true));
    els.themeBtn.addEventListener('click', () => {
      const next = resolveTheme(currentTheme) === 'dark' ? 'light' : 'dark';
      setTheme(next);
      if (typeof callbacks.onThemeChange === 'function') callbacks.onThemeChange(next);
    });
    els.settingsBtn.addEventListener('click', () => {
      if (typeof callbacks.onOpenSettings === 'function') callbacks.onOpenSettings();
    });
    els.editor.addEventListener('input', () => {
      hideDraftConfirm();
      syncEditorButtons();
    });
    els.autoSendToggle.addEventListener('change', () => {
      autoSendEnabled = Boolean(els.autoSendToggle.checked);
      syncAutoSendUi();
      if (typeof callbacks.onAutoSendChange === 'function') {
        callbacks.onAutoSendChange(autoSendEnabled);
      }
    });
    els.generateBtn.addEventListener('click', () => {
      clearAlerts();
      hideDraftConfirm();
      if (typeof callbacks.onGenerate === 'function') {
        callbacks.onGenerate({
          style: els.styleSelect.value,
          customInstructions: els.customInput.value.trim(),
          regenerate: false,
          autoSend: enableAutoSendToggle && autoSendEnabled,
        });
      }
    });
    els.regenerateBtn.addEventListener('click', () => {
      clearAlerts();
      hideDraftConfirm();
      if (typeof callbacks.onGenerate === 'function') {
        callbacks.onGenerate({
          style: els.styleSelect.value,
          customInstructions: els.customInput.value.trim(),
          regenerate: true,
        });
      }
    });
    els.copyBtn.addEventListener('click', () => {
      if (typeof callbacks.onCopy === 'function') {
        callbacks.onCopy(els.editor.value);
      }
    });
    els.insertBtn.addEventListener('click', () => {
      clearAlerts();
      if (typeof callbacks.onInsert === 'function') {
        callbacks.onInsert({ text: els.editor.value, mode: 'replace', confirmReplace: false });
      }
    });
    els.confirmReplaceBtn.addEventListener('click', () => {
      hideDraftConfirm();
      if (typeof callbacks.onInsert === 'function') {
        callbacks.onInsert({ text: els.editor.value, mode: 'replace', confirmReplace: true });
      }
    });
    els.confirmAppendBtn.addEventListener('click', () => {
      hideDraftConfirm();
      if (typeof callbacks.onInsert === 'function') {
        callbacks.onInsert({ text: els.editor.value, mode: 'append', confirmReplace: true });
      }
    });
    els.cancelReplaceBtn.addEventListener('click', () => {
      hideDraftConfirm();
      setStatus('Existing draft preserved.');
    });

    // Apply customizable channel labels safely via textContent (supports WhatsApp Web & Gmail).
    fab.setAttribute('aria-label', `Open ${labels.ariaLabel}`);
    panel.setAttribute('aria-label', labels.ariaLabel);
    const fabSpan = fab.querySelectorAll('span')[1];
    if (fabSpan) fabSpan.textContent = labels.fabText;
    const titleEl = panel.querySelector('.waai-title');
    if (titleEl) titleEl.textContent = labels.title;
    els.chatStatus.textContent = labels.waitingText;
    if (privacySpans[1]) privacySpans[1].textContent = labels.privacyText;
    els.generateBtn.textContent = labels.generateText;
    els.insertBtn.textContent = labels.insertText;
    els.editor.placeholder = labels.editorPlaceholder;

    syncCollapseState();
    syncThemeIcon();
    syncAutoSendUi();
    syncEditorButtons();
    doc.body.appendChild(host);

    const api = {
      host,
      shadow,
      elements: els,
      getStyle: () => els.styleSelect.value,
      setStyle: (styleId) => { els.styleSelect.value = styleId; },
      getCustomInstructions: () => els.customInput.value.trim(),
      setCustomInstructions: (val) => { els.customInput.value = String(val || ''); },
      getReply: () => els.editor.value,
      setReply,
      getTheme: () => resolveTheme(currentTheme),
      setTheme,
      isCollapsed: () => collapsed,
      setCollapsed,
      setLoading,
      setError,
      setStatus,
      clearAlerts,
      setConversationState,
      showDraftConfirmation,
      hideDraftConfirm,
      resetForConversationSwitch,
      setAutoSend: (enabled) => {
        autoSendEnabled = Boolean(enabled);
        syncAutoSendUi();
      },
      isAutoSendEnabled: () => enableAutoSendToggle && autoSendEnabled,
      applySettings: (settings) => {
        if (!settings) return;
        if (settings.theme) setTheme(settings.theme);
        if (settings.defaultStyle) els.styleSelect.value = settings.defaultStyle;
        if (typeof settings.autoSendOnGenerate === 'boolean') {
          autoSendEnabled = settings.autoSendOnGenerate;
          syncAutoSendUi();
        }
        if (typeof settings.customInstructionsDefault === 'string' && !els.customInput.value) {
          els.customInput.value = settings.customInstructionsDefault;
        }
      },
      destroy: () => {
        host.remove();
      },
    };

    host.__waaiPanelApi = api;
    return api;
  }

  return {
    PANEL_HOST_ID,
    DEFAULT_STYLES,
    resolveTheme,
    createFloatingPanel,
  };
});
