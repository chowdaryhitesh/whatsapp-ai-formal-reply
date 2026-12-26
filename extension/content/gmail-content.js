(function (root) {
  'use strict';

  const gmail = root.WAAIReplyGmail || {};
  const ui = root.WAAIReply || {};
  const {
    isGmail,
    getGmailThreadInfo,
    extractGmailMessages,
    sanitizeForTransmission,
    createGmailObserver,
    insertTextIntoGmailComposer,
  } = gmail;
  const { createFloatingPanel, PANEL_HOST_ID } = ui;

  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!isGmail(window.location)) return;
  if (root.__WAAI_GMAIL_INITIALIZED__) return;
  root.__WAAI_GMAIL_INITIALIZED__ = true;

  let settings = {
    defaultStyle: 'professional',
    messageLimit: 20,
    theme: 'dark',
    customInstructionsDefault: '',
    panelCollapsedByDefault: false,
  };

  let panel = null;
  let observer = null;
  let sendInFlight = false;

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
      panel.setStatus('Reply email copied to clipboard.');
    } catch {
      panel.setError('Clipboard copy failed. Please select the reply text and copy manually.');
    }
  }

  async function handleGenerate({ style, customInstructions, regenerate }) {
    if (sendInFlight) return;
    sendInFlight = true;

    let extraction = null;
    let payloadMessages = null;

    panel.setLoading(true, regenerate ? 'Regenerating reply email...' : 'Reading open email thread...');

    try {
      const latestSettingsRes = await sendRuntimeMessage({ type: 'GET_SETTINGS' });
      if (latestSettingsRes.ok && latestSettingsRes.settings) {
        settings = { ...settings, ...latestSettingsRes.settings };
      }

      extraction = extractGmailMessages(document, { limit: settings.messageLimit || 20, location: window.location });
      if (!extraction.active) {
        panel.setError('No open Gmail thread detected. Open an email conversation first.');
        return;
      }

      const initialThreadId = extraction.conversationId || getGmailThreadInfo(document, window.location).id;

      payloadMessages = sanitizeForTransmission(extraction.messages, settings.messageLimit || 20);
      if (payloadMessages.length === 0) {
        panel.setError('No readable email text was found in this thread. Expand the email message and try again.');
        return;
      }

      const response = await sendRuntimeMessage({
        type: 'GENERATE_REPLY',
        payload: {
          userInitiated: true,
          channel: 'gmail',
          subject: extraction.subject || '',
          messages: payloadMessages,
          style,
          customInstructions,
          regenerate: Boolean(regenerate),
        },
      });

      const threadAfterGenerate = getGmailThreadInfo(document, window.location).id;
      if (!initialThreadId || threadAfterGenerate !== initialThreadId) {
        panel.setStatus('Email thread changed while generating — reply discarded.');
        return;
      }

      if (!response.ok) {
        panel.setError(response.error || 'Could not generate a reply email. Please try again.');
        return;
      }

      panel.setReply(response.reply, {
        messagesUsed: response.messagesUsed || payloadMessages.length,
        provider: response.provider || '',
      });
      panel.setStatus('Draft ready. Review, click Reply in Gmail if closed, then insert.');
    } catch {
      panel.setError('Unexpected error while generating reply email. Check your backend connection.');
    } finally {
      if (payloadMessages) payloadMessages.length = 0;
      payloadMessages = null;
      if (extraction?.messages) extraction.messages.length = 0;
      extraction = null;
      sendInFlight = false;
      panel.setLoading(false);
    }
  }

  function handleInsert({ text, mode, confirmReplace }) {
    const result = insertTextIntoGmailComposer(text, {
      doc: document,
      mode: mode === 'append' ? 'append' : 'replace',
      confirmReplace: Boolean(confirmReplace),
    });

    if (result.ok) {
      if (result.pending) {
        panel.setStatus('Draft pasted — please verify in Gmail before sending.');
        return;
      }
      panel.setStatus(
        result.mode === 'append'
          ? 'Reply appended to Gmail draft. Review and click Send manually.'
          : 'Reply inserted into Gmail draft. Review and click Send manually.'
      );
      return;
    }

    if (result.reason === 'DRAFT_EXISTS') {
      panel.showDraftConfirmation(result.existingDraft);
      return;
    }

    panel.setError(result.message || 'Could not insert reply into Gmail compose box.');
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
      labels: {
        ariaLabel: 'Gmail AI Formal Email Reply Assistant',
        fabText: 'AI Email Reply',
        title: 'Formal Email Reply',
        waitingText: 'Open an email thread to begin',
        privacyText: 'Reads the open Gmail thread only when you click Generate. Sends anonymized text to your configured AI backend. Never auto-sends.',
        generateText: 'Generate Reply Email',
        insertText: 'Insert into Gmail',
        editorPlaceholder: 'Your generated reply email will appear here. Review and edit before inserting.',
        activePrefix: 'Email',
      },
      callbacks: {
        onGenerate: handleGenerate,
        onCopy: copyReplyText,
        onInsert: handleInsert,
        onThemeChange: handleThemeChange,
        onOpenSettings: () => sendRuntimeMessage({ type: 'OPEN_OPTIONS' }),
      },
    });
    panel.setConversationState(getGmailThreadInfo(document, window.location));
  }

  async function init() {
    const res = await sendRuntimeMessage({ type: 'GET_SETTINGS' });
    if (res.ok && res.settings) {
      settings = { ...settings, ...res.settings };
    }

    mountPanel();

    observer = createGmailObserver(document, {
      onEnsureUI: () => {
        if (!document.getElementById(PANEL_HOST_ID)) {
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
          if (!document.getElementById(PANEL_HOST_ID)) mountPanel();
          panel.setCollapsed(false);
          panel.setConversationState(getGmailThreadInfo(document, window.location));
          sendResponse({ ok: true, activeChat: getGmailThreadInfo(document, window.location).active });
          return false;
        }
        if (msg?.type === 'SETTINGS_UPDATED' && msg.settings) {
          settings = { ...settings, ...msg.settings };
          if (panel) panel.applySettings(settings);
          sendResponse({ ok: true });
          return false;
        }
        if (msg?.type === 'GET_PAGE_STATUS') {
          const info = getGmailThreadInfo(document, window.location);
          sendResponse({ ok: true, isGmail: true, activeChat: info.active });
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
