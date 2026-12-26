(function (root) {
  'use strict';

  const ns = root.WAAIReply || {};
  const {
    isWhatsAppWeb,
    getActiveConversationInfo,
    extractMessages,
    sanitizeForTransmission,
    createConversationObserver,
    insertTextIntoComposer,
    createFloatingPanel,
  } = ns;

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!isWhatsAppWeb(window.location)) return;
  if (root.__WAAI_CONTENT_INITIALIZED__) return;
  root.__WAAI_CONTENT_INITIALIZED__ = true;

  let settings = {
    defaultStyle: 'professional',
    messageLimit: 20,
    theme: 'dark',
    customInstructionsDefault: '',
    panelCollapsedByDefault: false,
  };

  let panel = null;
  let observer = null;

  function sendRuntimeMessage(message) {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
        resolve({ ok: false, error: 'Extension runtime unavailable.' });
        return;
      }
      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          resolve(response || { ok: false, error: 'No response from extension service worker.' });
        });
      } catch (err) {
        resolve({ ok: false, error: err?.message || 'Failed to message extension background.' });
      }
    });
  }

  async function copyReplyText(text) {
    const cleaned = String(text || '').trim();
    if (!cleaned) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(cleaned);
      } else {
        const helper = document.createElement('textarea');
        helper.value = cleaned;
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.focus();
        helper.select();
        document.execCommand('copy');
        helper.remove();
      }
      panel.setStatus('Reply copied to clipboard.');
    } catch {
      panel.setError('Clipboard copy failed. Please select the reply text and copy manually.');
    }
  }

  /**
   * Explicit user-triggered generation ONLY.
   * Messages are never read or transmitted outside this click handler.
   */
  async function handleGenerate({ style, customInstructions, regenerate }) {
    const latestSettingsRes = await sendRuntimeMessage({ type: 'GET_SETTINGS' });
    if (latestSettingsRes.ok && latestSettingsRes.settings) {
      settings = { ...settings, ...latestSettingsRes.settings };
    }

    let extraction = null;
    let payloadMessages = null;

    panel.setLoading(true, regenerate ? 'Regenerating formal reply...' : 'Reading active chat and generating reply...');

    try {
      extraction = extractMessages(document, { limit: settings.messageLimit || 20 });
      if (!extraction.active) {
        panel.setError('No active conversation detected. Please open a WhatsApp chat first.');
        return;
      }

      payloadMessages = sanitizeForTransmission(extraction.messages, settings.messageLimit || 20);
      if (payloadMessages.length === 0) {
        panel.setError('No readable text messages were found in the active conversation.');
        return;
      }

      const response = await sendRuntimeMessage({
        type: 'GENERATE_REPLY',
        payload: {
          userInitiated: true,
          messages: payloadMessages,
          style,
          customInstructions,
          regenerate: Boolean(regenerate),
        },
      });

      if (!response.ok) {
        panel.setError(response.error || 'Could not generate a reply. Please try again.');
        return;
      }

      panel.setReply(response.reply, {
        messagesUsed: response.messagesUsed || payloadMessages.length,
        provider: response.provider || '',
      });
      panel.setStatus('Draft ready. Review carefully, then insert into WhatsApp.');
    } catch {
      panel.setError('Unexpected error while generating reply. Check your backend connection.');
    } finally {
      // Immediately clear transient conversation text from memory.
      if (payloadMessages) payloadMessages.length = 0;
      payloadMessages = null;
      if (extraction?.messages) extraction.messages.length = 0;
      extraction = null;
      panel.setLoading(false);
    }
  }

  function handleInsert({ text, mode, confirmReplace }) {
    const result = insertTextIntoComposer(text, {
      doc: document,
      mode: mode === 'append' ? 'append' : 'replace',
      confirmReplace: Boolean(confirmReplace),
    });

    if (result.ok) {
      panel.setStatus(
        result.mode === 'append'
          ? 'Reply appended to the composer. Press Send manually in WhatsApp when ready.'
          : 'Reply inserted into the composer. Press Send manually in WhatsApp when ready.'
      );
      return;
    }

    if (result.reason === 'DRAFT_EXISTS') {
      panel.showDraftConfirmation(result.existingDraft);
      return;
    }

    panel.setError(result.message || 'Could not insert reply into WhatsApp composer.');
  }

  async function handleThemeChange(nextTheme) {
    settings.theme = nextTheme;
    await sendRuntimeMessage({ type: 'SAVE_SETTINGS', settings: { theme: nextTheme } });
  }

  function mountPanel() {
    panel = createFloatingPanel({
      doc: document,
      theme: settings.theme,
      defaultStyle: settings.defaultStyle,
      customInstructionsDefault: settings.customInstructionsDefault,
      collapsed: settings.panelCollapsedByDefault,
      callbacks: {
        onGenerate: handleGenerate,
        onCopy: copyReplyText,
        onInsert: handleInsert,
        onThemeChange: handleThemeChange,
        onOpenSettings: () => sendRuntimeMessage({ type: 'OPEN_OPTIONS' }),
      },
    });
    panel.setConversationState(getActiveConversationInfo(document));
  }

  async function init() {
    const res = await sendRuntimeMessage({ type: 'GET_SETTINGS' });
    if (res.ok && res.settings) {
      settings = { ...settings, ...res.settings };
    }

    mountPanel();

    // Watch ONLY for conversation switching and panel detachment — never read messages continuously.
    observer = createConversationObserver(document, {
      onEnsureUI: () => {
        if (!document.getElementById(ns.PANEL_HOST_ID)) {
          mountPanel();
        }
      },
      onConversationSwitch: (info) => {
        if (panel) {
          panel.resetForConversationSwitch(info);
        }
      },
    });

    if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
      chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (msg?.type === 'OPEN_PANEL') {
          if (!document.getElementById(ns.PANEL_HOST_ID)) mountPanel();
          panel.setCollapsed(false);
          panel.setConversationState(getActiveConversationInfo(document));
          sendResponse({ ok: true, activeChat: getActiveConversationInfo(document).active });
          return false;
        }
        if (msg?.type === 'SETTINGS_UPDATED' && msg.settings) {
          settings = { ...settings, ...msg.settings };
          if (panel) panel.applySettings(settings);
          sendResponse({ ok: true });
          return false;
        }
        if (msg?.type === 'GET_PAGE_STATUS') {
          const info = getActiveConversationInfo(document);
          sendResponse({ ok: true, isWhatsAppWeb: true, activeChat: info.active });
          return false;
        }
        return false;
      });
    }

    window.addEventListener('beforeunload', () => {
      if (observer) observer.disconnect();
    }, { once: true });
  }

  init();
})(typeof globalThis !== 'undefined' ? globalThis : this);
