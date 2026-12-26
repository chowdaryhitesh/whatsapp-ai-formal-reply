(function (root) {
  'use strict';

  const ns = root.WAAIReply || {};
  const {
    isWhatsAppWeb,
    getActiveConversationInfo,
    isGroupConversation,
    extractMessages,
    sanitizeForTransmission,
    createConversationObserver,
    insertTextIntoComposer,
    sendComposerMessage,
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
    autoSendOnGenerate: false,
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
      panel.setStatus('Reply copied to clipboard.');
    } catch {
      panel.setError('Clipboard copy failed. Please select the reply text and copy manually.');
    }
  }

  /**
   * Explicit user-triggered generation ONLY.
   * Messages are never read or transmitted outside this click handler.
   */
  async function handleGenerate({ style, customInstructions, regenerate, autoSend }) {
    if (sendInFlight) return;
    sendInFlight = true;

    let extraction = null;
    let payloadMessages = null;

    panel.setLoading(
      true,
      regenerate
        ? 'Regenerating formal reply...'
        : 'Reading active chat and generating reply...'
    );

    try {
      const latestSettingsRes = await sendRuntimeMessage({ type: 'GET_SETTINGS' });
      if (latestSettingsRes.ok && latestSettingsRes.settings) {
        settings = { ...settings, ...latestSettingsRes.settings };
      }

      const shouldAutoSend = Boolean(autoSend && !regenerate && settings.autoSendOnGenerate);
      if (shouldAutoSend) {
        panel.setLoading(true, 'Generating & preparing to send...');
      }

      extraction = extractMessages(document, { limit: settings.messageLimit || 20 });
      if (!extraction.active) {
        panel.setError('No active conversation detected. Please open a WhatsApp chat first.');
        return;
      }

      const initialConvId = extraction.conversationId || getActiveConversationInfo(document).id;
      const isGroup = typeof isGroupConversation === 'function' ? isGroupConversation(document) : false;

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

      const convAfterGenerate = getActiveConversationInfo(document).id;
      if (!initialConvId || convAfterGenerate !== initialConvId) {
        panel.setStatus('Conversation changed while generating — reply discarded to prevent cross-chat send.');
        return;
      }

      if (!response.ok) {
        panel.setError(response.error || 'Could not generate a reply. Please try again.');
        return;
      }

      panel.setReply(response.reply, {
        messagesUsed: response.messagesUsed || payloadMessages.length,
        provider: response.provider || '',
      });

      if (!shouldAutoSend) {
        panel.setStatus('Draft ready. Review carefully, then insert into WhatsApp.');
        return;
      }

      if (isGroup) {
        panel.setStatus('Group chat detected — auto-send skipped. Review and send manually.');
        return;
      }

      const insertRes = insertTextIntoComposer(response.reply, {
        doc: document,
        mode: 'replace',
        confirmReplace: false,
      });

      if (insertRes.reason === 'DRAFT_EXISTS') {
        panel.showDraftConfirmation(insertRes.existingDraft);
        panel.setStatus('Unsent draft detected — auto-send paused to protect your existing text.');
        return;
      }

      if (!insertRes.ok) {
        panel.setError(insertRes.message || 'Could not insert reply. Auto-send cancelled.');
        return;
      }

      // Brief delay so WhatsApp Web's async Lexical editor commits the inserted text & enables Send.
      await new Promise((resolve) => setTimeout(resolve, 220));

      const convBeforeSend = getActiveConversationInfo(document).id;
      if (convBeforeSend !== initialConvId) {
        panel.setStatus('Conversation changed before sending — auto-send cancelled.');
        return;
      }

      const isGroupAfterDelay = typeof isGroupConversation === 'function' ? isGroupConversation(document) : false;
      if (isGroupAfterDelay) {
        panel.setStatus('Group chat detected — auto-send skipped. Review and send manually.');
        return;
      }

      const sendRes = sendComposerMessage({
        doc: document,
        allowAutoSend: true,
        isGroup: isGroupAfterDelay,
        expectedText: response.reply,
      });

      if (!sendRes.ok) {
        panel.setError(sendRes.message || 'Reply inserted, but auto-send did not complete. Please send manually.');
        return;
      }

      panel.setStatus('Reply generated and sent.');
    } catch {
      panel.setError('Unexpected error while generating reply. Check your backend connection.');
    } finally {
      // Immediately clear transient conversation text from memory.
      if (payloadMessages) payloadMessages.length = 0;
      payloadMessages = null;
      if (extraction?.messages) extraction.messages.length = 0;
      extraction = null;
      sendInFlight = false;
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
      if (result.pending) {
        panel.setStatus('Draft pasted — please verify in composer before sending.');
        return;
      }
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

  async function handleAutoSendChange(enabled) {
    settings.autoSendOnGenerate = Boolean(enabled);
    await sendRuntimeMessage({ type: 'SAVE_SETTINGS', settings: { autoSendOnGenerate: settings.autoSendOnGenerate } });
  }

  function mountPanel() {
    panel = createFloatingPanel({
      doc: document,
      theme: settings.theme,
      defaultStyle: settings.defaultStyle,
      customInstructionsDefault: settings.customInstructionsDefault,
      collapsed: settings.panelCollapsedByDefault,
      enableAutoSendToggle: true,
      autoSendOnGenerate: settings.autoSendOnGenerate,
      callbacks: {
        onGenerate: handleGenerate,
        onCopy: copyReplyText,
        onInsert: handleInsert,
        onThemeChange: handleThemeChange,
        onAutoSendChange: handleAutoSendChange,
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
