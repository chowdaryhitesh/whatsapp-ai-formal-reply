(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.WAAIReply = root.WAAIReply || {};
  Object.assign(root.WAAIReply, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_MESSAGE_LIMIT = 20;
  const MAX_MESSAGE_LIMIT = 50;
  const DEFAULT_MAX_MESSAGE_CHARS = 1500;

  const CONVERSATION_ROOT_SELECTORS = [
    '#main',
    '[data-testid="conversation-panel-wrapper"]',
    '[data-testid="conversation-panel-body"]',
    'main[role="main"]',
  ];

  const HEADER_TITLE_SELECTORS = [
    '[data-testid="conversation-info-header-chat-title"]',
    'header [data-testid="conversation-info-header-chat-title"] span',
    'header span[dir="auto"][title]',
    'header h1 span',
    'header h2 span',
    'header h1',
    'header h2',
    'header span[dir="auto"]',
  ];

  const MESSAGE_CANDIDATE_SELECTORS = [
    '[data-testid="msg-container"]',
    '.message-in, .message-out',
    '[role="row"] [data-id]',
    '[data-id^="true_"], [data-id^="false_"]',
  ];

  const TEXT_CONTAINER_SELECTORS = [
    '[data-testid="msg-text"]',
    '.selectable-text.copyable-text',
    '.copyable-text .selectable-text',
    '[data-lexical-text="true"]',
  ];

  const NOISE_SELECTORS = [
    '[data-testid="quoted-message"]',
    '.quoted-mention',
    '[data-testid="msg-meta"]',
    '[data-testid="reactions-bubble"]',
    '[data-testid="reaction-bubble"]',
    '[data-testid="author"]',
    '[data-testid="msg-notification-container"]',
    '[data-testid="msg-dblcheck"]',
    '[data-testid="msg-check"]',
    '[data-testid="msg-time"]',
    '[data-testid="audio-play"]',
    '[data-testid="audio-player"]',
    '[data-testid="image-thumb"]',
    '[data-testid="video-thumb"]',
    '[data-testid="sticker"]',
    '[data-testid="document-thumb"]',
    '[data-testid="media-caption-placeholder"]',
    'button',
    'svg',
  ];

  const UNSUPPORTED_TEXT_PATTERNS = [
    /^this message was deleted\.?$/i,
    /^you deleted this message\.?$/i,
    /^waiting for this message\.?$/i,
    /^messages and calls are end-to-end encrypted/i,
  ];

  function hashIdentifier(value) {
    const str = String(value || '');
    let hash = 2166136261;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return `conv_${(hash >>> 0).toString(16).padStart(8, '0')}`;
  }

  function isWhatsAppWeb(locationLike) {
    const loc = locationLike || (typeof globalThis.location !== 'undefined' ? globalThis.location : null);
    if (!loc || typeof loc.hostname !== 'string') return false;
    return loc.hostname.toLowerCase() === 'web.whatsapp.com';
  }

  function getConversationRoot(doc) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || typeof d.querySelector !== 'function') return null;
    for (const selector of CONVERSATION_ROOT_SELECTORS) {
      const el = d.querySelector(selector);
      if (el) return el;
    }
    return null;
  }

  function extractChatJidPrefix(root) {
    if (!root || typeof root.querySelector !== 'function') return '';
    const node = root.querySelector('[data-id^="true_"], [data-id^="false_"]');
    if (!node) return '';
    const dataId = node.getAttribute('data-id') || '';
    const parts = dataId.split('_');
    return parts.length >= 2 ? parts[1] : '';
  }

  function getActiveConversationInfo(doc) {
    const root = getConversationRoot(doc);
    if (!root) {
      return { active: false, id: null, title: null };
    }

    let rawTitle = '';
    for (const selector of HEADER_TITLE_SELECTORS) {
      const el = root.querySelector(selector);
      if (!el) continue;
      const text = (el.getAttribute('title') || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) {
        rawTitle = text;
        break;
      }
    }

    const jidPart = extractChatJidPrefix(root);
    const hasMessagesOrComposer = Boolean(
      root.querySelector('[data-testid="msg-container"], .message-in, .message-out, footer [contenteditable="true"]')
    );

    if (!rawTitle && !jidPart && !hasMessagesOrComposer) {
      return { active: false, id: null, title: null };
    }

    const signatureSource = `${jidPart}|${rawTitle}`;
    return {
      active: true,
      id: signatureSource === '|' ? 'conv_active_unnamed' : hashIdentifier(signatureSource),
      // Title is kept strictly for transient local UI display; never logged or sent to AI.
      title: rawTitle || null,
    };
  }

  function isGroupConversation(doc) {
    const root = getConversationRoot(doc);
    if (!root) return false;

    // 1. Most reliable signal: WhatsApp group JIDs end with @g.us in data-id attributes.
    if (root.querySelector?.('[data-id*="@g.us"]')) {
      return true;
    }

    // 2. Explicit author labels inside incoming bubbles only appear in group chats.
    const authors = root.querySelectorAll?.('[data-testid="msg-container"] [data-testid="author"]');
    if (authors && authors.length > 0) {
      return true;
    }

    // 3. Header metadata hints (participant list or "Group info" label).
    const header = root.querySelector?.('header');
    if (header) {
      const headerAria = (header.getAttribute?.('aria-label') || '').toLowerCase();
      if (headerAria.includes('group')) return true;
      const subtitle = header.querySelector?.('[data-testid="conversation-info-header-chat-subtitle"]');
      if (subtitle) {
        const subText = (subtitle.getAttribute?.('title') || subtitle.textContent || '').trim();
        const commaCount = (subText.match(/,/g) || []).length;
        if (/\bparticipants?\b|\bmembers?\b|\bgroup\b/i.test(subText) || commaCount >= 2 || (commaCount >= 1 && /\byou\b/i.test(subText))) {
          return true;
        }
      }
    }

    return false;
  }

  function hasActiveConversation(doc) {
    return getActiveConversationInfo(doc).active;
  }

  function getCanonicalMessageElement(el) {
    if (!el || typeof el.closest !== 'function') return el;
    const outerDataId = el.closest('[data-id^="true_"], [data-id^="false_"]');
    if (outerDataId) return outerDataId;
    const outerBubble = el.closest('.message-in, .message-out');
    if (outerBubble) return outerBubble;
    const container = el.closest('[data-testid="msg-container"]');
    return container || el;
  }

  function getMessageStableKey(el) {
    if (!el) return '';
    const ownId = el.getAttribute?.('data-id');
    if (ownId) return `id:${ownId}`;
    const ancestor = el.closest?.('[data-id]');
    if (ancestor?.getAttribute('data-id')) return `id:${ancestor.getAttribute('data-id')}`;
    const child = el.querySelector?.('[data-id]');
    if (child?.getAttribute('data-id')) return `id:${child.getAttribute('data-id')}`;
    return '';
  }

  function detectMessageDirection(el) {
    if (!el) return null;

    // 1. Check bubble classes on element or closest ancestors/descendants.
    if (el.classList?.contains('message-out') || el.closest?.('.message-out')) return 'outgoing';
    if (el.classList?.contains('message-in') || el.closest?.('.message-in')) return 'incoming';

    // 2. Check WhatsApp data-id prefix (true_ = sent by self, false_ = received).
    const dataId =
      el.getAttribute?.('data-id') ||
      el.closest?.('[data-id]')?.getAttribute?.('data-id') ||
      el.querySelector?.('[data-id]')?.getAttribute?.('data-id') ||
      '';
    if (dataId.startsWith('true_')) return 'outgoing';
    if (dataId.startsWith('false_')) return 'incoming';

    // 3. Check explicit data-testid / data-direction hints.
    const explicitDir = (el.getAttribute?.('data-direction') || '').toLowerCase();
    if (explicitDir === 'out' || explicitDir === 'outgoing') return 'outgoing';
    if (explicitDir === 'in' || explicitDir === 'incoming') return 'incoming';

    if (el.querySelector?.('[data-testid="tail-out"], [data-testid="msg-check"], [data-testid="msg-dblcheck"]')) {
      return 'outgoing';
    }
    if (el.querySelector?.('[data-testid="tail-in"]')) {
      return 'incoming';
    }

    // 4. Fallback aria-label hint (e.g., "You: ...").
    const aria = el.getAttribute?.('aria-label') || el.querySelector?.('[aria-label]')?.getAttribute?.('aria-label') || '';
    if (/^you:/i.test(aria.trim())) return 'outgoing';

    return null;
  }

  function serializeNodeWithEmoji(node) {
    if (!node) return '';
    if (node.nodeType === 3) return node.nodeValue || '';
    if (node.nodeType !== 1) return '';

    const tag = node.tagName ? node.tagName.toUpperCase() : '';
    if (tag === 'BR') return '\n';
    if (tag === 'IMG') {
      const alt = node.getAttribute('alt') || '';
      // Preserve emoji alts while ignoring generic labels like "image".
      if (alt && !/^(image|photo|video|sticker|avatar|profile picture)$/i.test(alt.trim())) {
        return alt;
      }
      return '';
    }

    let out = '';
    for (const child of node.childNodes || []) {
      out += serializeNodeWithEmoji(child);
    }
    if (tag === 'P' || tag === 'DIV' || tag === 'LI') {
      return `${out}\n`;
    }
    return out;
  }

  function normalizeExtractedText(raw, maxChars) {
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
    for (const pattern of UNSUPPORTED_TEXT_PATTERNS) {
      if (pattern.test(cleaned)) return '';
    }

    const cap = Math.max(1, Number(maxChars) || DEFAULT_MAX_MESSAGE_CHARS);
    return cleaned.length > cap ? cleaned.slice(0, cap).trim() : cleaned;
  }

  function extractMessageText(el, maxChars) {
    if (!el || typeof el.cloneNode !== 'function') return '';
    const clone = el.cloneNode(true);

    // Strip quotes, timestamps, reaction pills, icons, buttons, and media placeholders from clone.
    for (const sel of NOISE_SELECTORS) {
      const nodes = clone.querySelectorAll(sel);
      for (const n of nodes) n.remove();
    }

    let textNodes = [];
    for (const sel of TEXT_CONTAINER_SELECTORS) {
      const matches = clone.querySelectorAll(sel);
      if (matches && matches.length > 0) {
        // Keep only outermost matching containers to prevent duplicating nested spans.
        textNodes = Array.from(matches).filter((n) => !Array.from(matches).some((o) => o !== n && o.contains(n)));
        break;
      }
    }

    let raw = '';
    if (textNodes.length > 0) {
      raw = textNodes.map((n) => serializeNodeWithEmoji(n)).join('\n');
    } else {
      // If no known text container exists, reject nodes that only look like media/stickers/system pills.
      const hasMediaMarker = Boolean(
        el.querySelector?.('[data-testid="image-thumb"], [data-testid="video-thumb"], [data-testid="audio-play"], [data-testid="sticker"], [data-testid="document-thumb"]')
      );
      if (hasMediaMarker) return '';
      // Accept plain paragraph/span inside a verified bubble element only if it is marked copyable.
      const fallback = clone.querySelector('[dir="ltr"], [dir="auto"], span');
      raw = fallback ? serializeNodeWithEmoji(fallback) : '';
    }

    return normalizeExtractedText(raw, maxChars);
  }

  function collectCandidateMessageElements(root) {
    const seen = new Set();
    const collected = [];
    for (const selector of MESSAGE_CANDIDATE_SELECTORS) {
      const matches = root.querySelectorAll(selector);
      for (const match of matches) {
        const canonical = getCanonicalMessageElement(match);
        if (!canonical || seen.has(canonical)) continue;
        // Avoid adding an outer wrapper that already contains a matched message or vice versa.
        if (collected.some((existing) => existing.contains(canonical) || canonical.contains(existing))) {
          continue;
        }
        seen.add(canonical);
        collected.push(canonical);
      }
    }
    // Sort in strict document order (chronological top-to-bottom).
    collected.sort((a, b) => {
      if (a === b) return 0;
      if (typeof a.compareDocumentPosition !== 'function') return 0;
      const pos = a.compareDocumentPosition(b);
      if (pos & 4) return -1; // DOCUMENT_POSITION_FOLLOWING
      if (pos & 2) return 1; // DOCUMENT_POSITION_PRECEDING
      return 0;
    });
    return collected;
  }

  function extractMessages(doc, options = {}) {
    const limit = Math.max(1, Math.min(MAX_MESSAGE_LIMIT, Math.round(Number(options.limit) || DEFAULT_MESSAGE_LIMIT)));
    const maxMessageChars = Math.max(50, Math.min(4000, Number(options.maxMessageChars) || DEFAULT_MAX_MESSAGE_CHARS));

    const root = getConversationRoot(doc);
    if (!root) {
      return {
        active: false,
        conversationId: null,
        messages: [],
        totalScanned: 0,
        skippedCount: 0,
        truncated: false,
      };
    }

    const convInfo = getActiveConversationInfo(doc);
    const candidates = collectCandidateMessageElements(root);
    const seenKeys = new Set();
    const extracted = [];
    let skippedCount = 0;

    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      const stableKey = getMessageStableKey(el);
      if (stableKey && seenKeys.has(stableKey)) {
        skippedCount += 1;
        continue;
      }

      const role = detectMessageDirection(el);
      if (!role) {
        skippedCount += 1;
        continue;
      }

      const text = extractMessageText(el, maxMessageChars);
      if (!text) {
        skippedCount += 1;
        continue;
      }

      if (stableKey) seenKeys.add(stableKey);
      extracted.push({
        id: stableKey || `dom_${i}_${hashIdentifier(`${role}:${text}`)}`,
        role,
        text,
      });
    }

    const truncated = extracted.length > limit;
    const latest = truncated ? extracted.slice(-limit) : extracted;

    return {
      active: convInfo.active || latest.length > 0,
      conversationId: convInfo.id,
      messages: latest,
      totalScanned: candidates.length,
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
   * Lightweight MutationObserver that ONLY watches for:
   *  1) Conversation switching (header ID change)
   *  2) Floating panel detachment (so UI stays mounted without duplicates)
   * It NEVER reads or uploads message contents automatically.
   */
  function createConversationObserver(doc, callbacks = {}, options = {}) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || !d.body || typeof MutationObserver === 'undefined') {
      return { disconnect() {}, checkNow() { return null; } };
    }

    const debounceMs = Math.max(30, Number(options.debounceMs) || 150);
    const initialInfo = getActiveConversationInfo(d);
    let lastConversationId = initialInfo.id;
    let lastActive = initialInfo.active;
    let timer = null;

    function runCheck() {
      const info = getActiveConversationInfo(d);
      if (typeof callbacks.onEnsureUI === 'function') {
        callbacks.onEnsureUI();
      }
      if (info.id !== lastConversationId || info.active !== lastActive) {
        const previousId = lastConversationId;
        lastConversationId = info.id;
        lastActive = info.active;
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

    const observer = new MutationObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        runCheck();
      }, debounceMs);
    });

    observer.observe(d.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['title', 'data-testid'],
    });

    return {
      checkNow: runCheck,
      disconnect() {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        observer.disconnect();
      },
    };
  }

  return {
    DEFAULT_MESSAGE_LIMIT,
    MAX_MESSAGE_LIMIT,
    DEFAULT_MAX_MESSAGE_CHARS,
    hashIdentifier,
    isWhatsAppWeb,
    getConversationRoot,
    getActiveConversationInfo,
    isGroupConversation,
    hasActiveConversation,
    detectMessageDirection,
    extractMessageText,
    extractMessages,
    sanitizeForTransmission,
    createConversationObserver,
  };
});
