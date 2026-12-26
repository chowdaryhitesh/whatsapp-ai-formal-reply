(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.WAAIReplyGmail = root.WAAIReplyGmail || {};
  Object.assign(root.WAAIReplyGmail, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_MESSAGE_LIMIT = 20;
  const MAX_MESSAGE_LIMIT = 50;
  const DEFAULT_MAX_MESSAGE_CHARS = 1500;
  const MAX_SUBJECT_CHARS = 200;

  const SUBJECT_SELECTORS = [
    'h2.hP',
    '[data-thread-perm-id] h2',
    '[role="main"] h2[data-legacy-thread-id]',
    '.ha h2',
  ];

  const MESSAGE_BODY_SELECTORS = [
    '[data-message-id] .a3s.aiL',
    '[data-message-id] .a3s',
    '[role="listitem"] .a3s.aiL',
    '[role="listitem"] .a3s',
    '.a3s.aiL',
    '.a3s',
  ];

  const NOISE_SELECTORS = [
    'blockquote.gmail_quote',
    '.gmail_quote',
    '.gmail_attr',
    '.gmail_extra',
    '.gmail_signature',
    '[data-smartmail="gmail_signature"]',
    '.im',
    '.yj6qo',
    '.ajR',
    'button',
    'svg',
    'script',
    'style',
  ];

  function hashIdentifier(value) {
    const str = String(value || '');
    let hash = 2166136261;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return `gmail_${(hash >>> 0).toString(16).padStart(8, '0')}`;
  }

  function isGmail(locationLike) {
    const loc = locationLike || (typeof globalThis.location !== 'undefined' ? globalThis.location : null);
    if (!loc || typeof loc.hostname !== 'string') return false;
    return loc.hostname.toLowerCase() === 'mail.google.com';
  }

  function extractSelfEmailForLocalComparison(doc) {
    // Kept strictly in local memory to classify outgoing vs incoming emails; never logged or transmitted.
    if (!doc || typeof doc.querySelector !== 'function') return '';
    const acctEl = doc.querySelector('a[aria-label*="Google Account" i], button[aria-label*="Google Account" i]');
    const label = acctEl?.getAttribute?.('aria-label') || '';
    const match = label.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    return match ? match[0].toLowerCase() : '';
  }

  function extractThreadSubject(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return '';
    for (const selector of SUBJECT_SELECTORS) {
      const el = doc.querySelector(selector);
      if (!el) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) return text.slice(0, MAX_SUBJECT_CHARS);
    }
    return '';
  }

  function getGmailThreadInfo(doc, locationLike) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    const loc = locationLike || (typeof globalThis.location !== 'undefined' ? globalThis.location : null);
    if (!d || typeof d.querySelector !== 'function') {
      return { active: false, id: null, title: null, subject: '' };
    }

    const subject = extractThreadSubject(d);
    const threadEl = d.querySelector('[data-thread-perm-id], [data-legacy-thread-id]');
    const threadKey =
      threadEl?.getAttribute?.('data-thread-perm-id') ||
      threadEl?.getAttribute?.('data-legacy-thread-id') ||
      '';
    const hasMessageBody = Boolean(d.querySelector('.a3s, [data-message-id]'));
    const hasComposer = Boolean(
      d.querySelector('div[contenteditable="true"][aria-label*="Message Body" i], div[role="textbox"][g_editable="true"]')
    );

    if (!subject && !threadKey && !hasMessageBody && !hasComposer) {
      return { active: false, id: null, title: null, subject: '' };
    }

    const hashPart = loc?.hash || '';
    const signatureSource = `${threadKey}|${hashPart}|${subject}`;
    return {
      active: true,
      id: signatureSource === '||' ? 'gmail_active_thread' : hashIdentifier(signatureSource),
      title: subject || null,
      subject,
    };
  }

  function getMessageWrapper(bodyEl) {
    if (!bodyEl || typeof bodyEl.closest !== 'function') return bodyEl;
    return bodyEl.closest('[data-message-id]') || bodyEl.closest('[role="listitem"]') || bodyEl.closest('.gs') || bodyEl;
  }

  function detectEmailDirection(wrapper, selfEmail) {
    if (!wrapper) return 'incoming';

    const explicit = (wrapper.getAttribute?.('data-direction') || '').toLowerCase();
    if (explicit === 'out' || explicit === 'outgoing') return 'outgoing';
    if (explicit === 'in' || explicit === 'incoming') return 'incoming';

    if (selfEmail && typeof wrapper.querySelector === 'function') {
      const senderEl = wrapper.querySelector('.gD[email], [data-hovercard-id*="@"], .go');
      const senderEmail = (
        senderEl?.getAttribute?.('email') ||
        senderEl?.getAttribute?.('data-hovercard-id') ||
        ''
      ).toLowerCase();
      if (senderEmail && senderEmail === selfEmail) {
        return 'outgoing';
      }
    }

    const aria = wrapper.getAttribute?.('aria-label') || '';
    if (/^you\b|^sent by you/i.test(aria.trim())) return 'outgoing';

    const senderText = (wrapper.querySelector?.('.gD')?.textContent || '').trim();
    if (/^me$/i.test(senderText)) return 'outgoing';

    return 'incoming';
  }

  function serializeEmailNode(node) {
    if (!node) return '';
    if (node.nodeType === 3) return node.nodeValue || '';
    if (node.nodeType !== 1) return '';
    const tag = node.tagName ? node.tagName.toUpperCase() : '';
    if (tag === 'BR') return '\n';
    let out = '';
    for (const child of node.childNodes || []) {
      out += serializeEmailNode(child);
    }
    if (tag === 'P' || tag === 'DIV' || tag === 'LI' || tag === 'TR') {
      return `${out}\n`;
    }
    return out;
  }

  function normalizeEmailText(raw, maxChars) {
    const cleaned = String(raw || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (!cleaned) return '';
    const cap = Math.max(50, Number(maxChars) || DEFAULT_MAX_MESSAGE_CHARS);
    return cleaned.length > cap ? cleaned.slice(0, cap).trim() : cleaned;
  }

  function extractEmailBodyText(bodyEl, maxChars) {
    if (!bodyEl || typeof bodyEl.cloneNode !== 'function') return '';
    const clone = bodyEl.cloneNode(true);
    for (const sel of NOISE_SELECTORS) {
      const nodes = clone.querySelectorAll(sel);
      for (const n of nodes) n.remove();
    }
    return normalizeEmailText(serializeEmailNode(clone), maxChars);
  }

  function collectEmailBodyElements(doc) {
    const seen = new Set();
    const collected = [];
    for (const selector of MESSAGE_BODY_SELECTORS) {
      const matches = doc.querySelectorAll(selector);
      for (const el of matches) {
        if (seen.has(el)) continue;
        if (collected.some((existing) => existing.contains(el) || el.contains(existing))) continue;
        seen.add(el);
        collected.push(el);
      }
    }
    collected.sort((a, b) => {
      if (a === b || typeof a.compareDocumentPosition !== 'function') return 0;
      const pos = a.compareDocumentPosition(b);
      if (pos & 4) return -1;
      if (pos & 2) return 1;
      return 0;
    });
    return collected;
  }

  function extractGmailMessages(doc, options = {}) {
    const limit = Math.max(1, Math.min(MAX_MESSAGE_LIMIT, Math.round(Number(options.limit) || DEFAULT_MESSAGE_LIMIT)));
    const maxMessageChars = Math.max(50, Math.min(4000, Number(options.maxMessageChars) || DEFAULT_MAX_MESSAGE_CHARS));

    const info = getGmailThreadInfo(doc, options.location);
    if (!info.active) {
      return {
        active: false,
        conversationId: null,
        subject: '',
        messages: [],
        totalScanned: 0,
        skippedCount: 0,
        truncated: false,
      };
    }

    const selfEmail = extractSelfEmailForLocalComparison(doc);
    const bodyElements = collectEmailBodyElements(doc);
    const seenIds = new Set();
    const extracted = [];
    let skippedCount = 0;

    for (let i = 0; i < bodyElements.length; i++) {
      const bodyEl = bodyElements[i];
      const wrapper = getMessageWrapper(bodyEl);
      const msgId = wrapper?.getAttribute?.('data-message-id') || '';
      const stableKey = msgId ? `gm:${msgId}` : '';

      if (stableKey && seenIds.has(stableKey)) {
        skippedCount += 1;
        continue;
      }

      const text = extractEmailBodyText(bodyEl, maxMessageChars);
      if (!text) {
        skippedCount += 1;
        continue;
      }

      if (stableKey) seenIds.add(stableKey);
      extracted.push({
        id: stableKey || `gm_dom_${i}_${hashIdentifier(text)}`,
        role: detectEmailDirection(wrapper, selfEmail),
        text,
      });
    }

    const truncated = extracted.length > limit;
    const latest = truncated ? extracted.slice(-limit) : extracted;

    return {
      active: true,
      conversationId: info.id,
      subject: info.subject,
      messages: latest,
      totalScanned: bodyElements.length,
      skippedCount,
      truncated,
    };
  }

  function sanitizeForTransmission(messages, limit = DEFAULT_MESSAGE_LIMIT) {
    if (!Array.isArray(messages)) return [];
    const cap = Math.max(1, Math.min(MAX_MESSAGE_LIMIT, Number(limit) || DEFAULT_MESSAGE_LIMIT));
    return messages
      .filter((m) => m && (m.role === 'incoming' || m.role === 'outgoing') && typeof m.text === 'string' && m.text.trim())
      .map((m) => ({ role: m.role, text: m.text.trim().slice(0, DEFAULT_MAX_MESSAGE_CHARS) }))
      .slice(-cap);
  }

  /**
   * Lightweight MutationObserver + hashchange watcher that ONLY detects:
   *  1) Thread switching (hash or subject change)
   *  2) Floating panel detachment
   * It NEVER reads or uploads email content automatically.
   */
  function createGmailObserver(doc, callbacks = {}, options = {}) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    const win = d?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (!d || !d.body || typeof MutationObserver === 'undefined') {
      return { disconnect() {}, checkNow() { return null; } };
    }

    const debounceMs = Math.max(30, Number(options.debounceMs) || 180);
    let lastInfo = getGmailThreadInfo(d, win?.location);
    let timer = null;

    function runCheck() {
      const info = getGmailThreadInfo(d, win?.location);
      if (typeof callbacks.onEnsureUI === 'function') {
        callbacks.onEnsureUI();
      }
      if (info.id !== lastInfo.id || info.active !== lastInfo.active) {
        const previousId = lastInfo.id;
        lastInfo = info;
        if (typeof callbacks.onConversationSwitch === 'function') {
          callbacks.onConversationSwitch({
            previousId,
            conversationId: info.id,
            active: info.active,
            title: info.title,
          });
        }
      }
      return info;
    }

    function scheduleCheck() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        runCheck();
      }, debounceMs);
    }

    const observer = new MutationObserver(scheduleCheck);
    observer.observe(d.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-thread-perm-id', 'data-legacy-thread-id'],
    });

    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('hashchange', scheduleCheck);
    }

    return {
      checkNow: runCheck,
      disconnect() {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        observer.disconnect();
        if (win && typeof win.removeEventListener === 'function') {
          win.removeEventListener('hashchange', scheduleCheck);
        }
      },
    };
  }

  return {
    DEFAULT_MESSAGE_LIMIT,
    MAX_MESSAGE_LIMIT,
    DEFAULT_MAX_MESSAGE_CHARS,
    MAX_SUBJECT_CHARS,
    isGmail,
    getGmailThreadInfo,
    extractGmailMessages,
    sanitizeForTransmission,
    createGmailObserver,
  };
});
