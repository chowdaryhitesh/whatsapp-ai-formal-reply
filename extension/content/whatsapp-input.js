(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.WAAIReply = root.WAAIReply || {};
  Object.assign(root.WAAIReply, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const COMPOSER_SELECTORS = [
    '#main footer div[contenteditable="true"][role="textbox"]',
    '#main footer [data-testid="conversation-compose-box-input"]',
    '[data-testid="conversation-panel-wrapper"] footer div[contenteditable="true"]',
    '[data-testid="conversation-compose-box-input"]',
    'footer div[contenteditable="true"][data-tab]',
    'footer div[contenteditable="true"][role="textbox"]',
    'footer [contenteditable="true"]',
  ];

  function normalizeComposerText(value) {
    return String(value || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .replace(/\r\n?/g, '\n')
      .trim();
  }

  function findComposer(doc) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || typeof d.querySelector !== 'function') return null;

    for (const selector of COMPOSER_SELECTORS) {
      const el = d.querySelector(selector);
      if (el && el.getAttribute?.('contenteditable') !== 'false') {
        return el;
      }
    }
    return null;
  }

  function extractComposerNodeText(node) {
    if (!node) return '';
    if (node.nodeType === 3) return node.nodeValue || '';
    if (node.nodeType !== 1) return '';
    const tag = node.tagName ? node.tagName.toUpperCase() : '';
    if (tag === 'BR') return '\n';
    let out = '';
    for (const child of node.childNodes || []) {
      out += extractComposerNodeText(child);
    }
    if (tag === 'P' || tag === 'DIV') {
      return `${out}\n`;
    }
    return out;
  }

  function readComposerText(composer) {
    if (!composer) return '';
    if (composer.tagName === 'TEXTAREA' || composer.tagName === 'INPUT') {
      return normalizeComposerText(composer.value);
    }
    if (typeof composer.innerText === 'string') {
      return normalizeComposerText(composer.innerText);
    }
    return normalizeComposerText(extractComposerNodeText(composer));
  }

  function selectAllContents(doc, el) {
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    if (!win || typeof win.getSelection !== 'function' || typeof doc.createRange !== 'function') return;
    const selection = win.getSelection();
    if (!selection) return;
    const range = doc.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function collapseToEnd(doc, el) {
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    if (!win || typeof win.getSelection !== 'function' || typeof doc.createRange !== 'function') return;
    const selection = win.getSelection();
    if (!selection) return;
    const range = doc.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function dispatchInputEventOnly(el) {
    const win = el.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    const Evt = win?.Event || (typeof Event !== 'undefined' ? Event : null);
    // Intentionally do NOT dispatch beforeinput(insertText) after mutating the DOM,
    // because Lexical/React editors treat beforeinput as a second insertion command.
    if (Evt) {
      el.dispatchEvent(new Evt('input', { bubbles: true }));
    }
  }

  function verifyInsertedText(composer, expectedText) {
    const actual = readComposerText(composer);
    const expected = normalizeComposerText(expectedText);
    if (!expected) return false;
    return actual === expected || actual.includes(expected);
  }

  function applyDomFallback(doc, composer, finalText) {
    if (composer.tagName === 'TEXTAREA' || composer.tagName === 'INPUT') {
      composer.value = finalText;
      dispatchInputEventOnly(composer);
      return;
    }

    // Clear existing content cleanly and write plain text (never innerHTML with untrusted text).
    while (composer.firstChild) {
      composer.removeChild(composer.firstChild);
    }

    const lines = finalText.split('\n');
    const isLexicalLike = Boolean(composer.hasAttribute?.('data-lexical-editor'));

    if (isLexicalLike) {
      for (const line of lines) {
        const p = doc.createElement('p');
        p.className = 'selectable-text copyable-text';
        const span = doc.createElement('span');
        span.setAttribute('data-lexical-text', 'true');
        span.textContent = line;
        p.appendChild(span);
        composer.appendChild(p);
      }
    } else {
      for (let i = 0; i < lines.length; i++) {
        composer.appendChild(doc.createTextNode(lines[i]));
        if (i < lines.length - 1) {
          composer.appendChild(doc.createElement('br'));
        }
      }
    }

    dispatchInputEventOnly(composer);
  }

  function tryExecCommandInsert(doc, composer, finalText) {
    if (typeof doc.execCommand !== 'function') return false;
    try {
      selectAllContents(doc, composer);
      const inserted = doc.execCommand('insertText', false, finalText);
      return Boolean(inserted);
    } catch {
      return false;
    }
  }

  function tryPasteFallback(doc, composer, finalText) {
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    const DT = win?.DataTransfer || (typeof DataTransfer !== 'undefined' ? DataTransfer : null);
    const CE = win?.ClipboardEvent || (typeof ClipboardEvent !== 'undefined' ? ClipboardEvent : null);
    if (!DT || !CE) return { dispatched: false, handled: false };
    try {
      selectAllContents(doc, composer);
      const dt = new DT();
      dt.setData('text/plain', finalText);
      const pasteEvent = new CE('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt,
      });
      const notCancelled = composer.dispatchEvent(pasteEvent);
      // Lexical/React editors call event.preventDefault() when they consume the paste asynchronously.
      const handled = !notCancelled || Boolean(pasteEvent.defaultPrevented);
      return { dispatched: true, handled };
    } catch {
      return { dispatched: false, handled: false };
    }
  }

  /**
   * Inserts generated text into the active WhatsApp Web message composer.
   * GUARANTEES:
   *  - Never clicks Send.
   *  - Never dispatches Enter key events.
   *  - Preserves existing unsent draft unless explicitly confirmed or appended.
   *  - Verifies inserted text actually appears in the composer.
   */
  function insertTextIntoComposer(text, options = {}) {
    const doc = options.doc || (typeof document !== 'undefined' ? document : null);
    const cleaned = String(text || '').replace(/\r\n?/g, '\n').trim();
    if (!cleaned) {
      return { ok: false, reason: 'EMPTY_REPLY', message: 'There is no reply text to insert.' };
    }

    const composer = options.composer || findComposer(doc);
    if (!composer || !composer.isConnected) {
      return {
        ok: false,
        reason: 'COMPOSER_NOT_FOUND',
        message: 'WhatsApp message composer was not found. Open an active conversation and try again.',
      };
    }

    const existingDraft = readComposerText(composer);
    const mode = options.mode === 'append' ? 'append' : 'replace';

    if (existingDraft && mode === 'replace' && options.confirmReplace !== true) {
      if (typeof options.onBeforeReplace === 'function') {
        const approved = Boolean(options.onBeforeReplace(existingDraft));
        if (!approved) {
          return {
            ok: false,
            reason: 'USER_CANCELLED',
            existingDraft,
            message: 'Draft preserved. Existing unsent text was not replaced.',
          };
        }
      } else {
        return {
          ok: false,
          reason: 'DRAFT_EXISTS',
          existingDraft,
          message: 'An unsent draft already exists in the composer. Confirm before replacing it.',
        };
      }
    }

    const finalText = mode === 'append' && existingDraft
      ? `${existingDraft}\n${cleaned}`
      : cleaned;

    if (typeof composer.focus === 'function') {
      composer.focus();
    }

    let method = 'none';
    let verified = false;

    // IMPORTANT: Never run more than one insertion strategy that was accepted by the editor.
    // WhatsApp Web's Lexical editor commits updates asynchronously; running a fallback immediately
    // after an accepted execCommand or prevented paste event causes duplicate/triple text insertion.

    // Strategy 1: Native browser execCommand (best compatibility with React/Lexical editors).
    if (composer.tagName !== 'TEXTAREA' && composer.tagName !== 'INPUT') {
      const execAccepted = tryExecCommandInsert(doc, composer, finalText);
      verified = verifyInsertedText(composer, finalText);
      if (execAccepted || verified) {
        method = 'execCommand';
      }
    }

    // Strategy 2: Synthetic ClipboardEvent paste (only when execCommand was unavailable/rejected).
    if (method === 'none' && composer.tagName !== 'TEXTAREA' && composer.tagName !== 'INPUT') {
      const pasteRes = tryPasteFallback(doc, composer, finalText);
      verified = verifyInsertedText(composer, finalText);
      if (pasteRes.handled || verified) {
        method = 'paste';
      }
    }

    // Strategy 3: Direct plain-text DOM update + input event only (no beforeinput duplicate trigger).
    if (method === 'none') {
      applyDomFallback(doc, composer, finalText);
      verified = verifyInsertedText(composer, finalText);
      if (verified) {
        method = 'dom';
      }
    }

    if (method === 'none') {
      return {
        ok: false,
        reason: 'INSERT_VERIFICATION_FAILED',
        message: 'Inserted text could not be verified in the WhatsApp composer. Please copy and paste manually.',
      };
    }

    collapseToEnd(doc, composer);

    return {
      ok: true,
      mode,
      method,
      verified,
      pending: !verified,
      length: finalText.length,
      insertedText: readComposerText(composer),
    };
  }

  return {
    COMPOSER_SELECTORS,
    findComposer,
    readComposerText,
    insertTextIntoComposer,
  };
});
