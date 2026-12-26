(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.WAAIReplyGmail = root.WAAIReplyGmail || {};
  Object.assign(root.WAAIReplyGmail, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const GMAIL_COMPOSER_SELECTORS = [
    'div[contenteditable="true"][aria-label*="Message Body" i]',
    'div[role="textbox"][g_editable="true"]',
    '.Am.Al.editable[contenteditable="true"]',
    '.editable[contenteditable="true"][role="textbox"]',
    '[contenteditable="true"][aria-label*="Reply" i]',
  ];

  function normalizeText(value) {
    return String(value || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .replace(/\r\n?/g, '\n')
      .trim();
  }

  function extractNodeText(node) {
    if (!node) return '';
    if (node.nodeType === 3) return node.nodeValue || '';
    if (node.nodeType !== 1) return '';
    const tag = node.tagName ? node.tagName.toUpperCase() : '';
    if (tag === 'BR') return '\n';
    let out = '';
    for (const child of node.childNodes || []) {
      out += extractNodeText(child);
    }
    if (tag === 'P' || tag === 'DIV') {
      return `${out}\n`;
    }
    return out;
  }

  function findGmailComposer(doc) {
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || typeof d.querySelectorAll !== 'function') return null;

    for (const selector of GMAIL_COMPOSER_SELECTORS) {
      const candidates = Array.from(d.querySelectorAll(selector)).filter(
        (el) => el.getAttribute?.('contenteditable') !== 'false' && el.isConnected
      );
      if (candidates.length > 0) {
        // Prefer the last matching visible compose box (most recently opened inline reply).
        return candidates[candidates.length - 1];
      }
    }
    return null;
  }

  function readGmailComposerText(composer) {
    if (!composer) return '';
    if (composer.tagName === 'TEXTAREA' || composer.tagName === 'INPUT') {
      return normalizeText(composer.value);
    }
    if (typeof composer.innerText === 'string') {
      return normalizeText(composer.innerText);
    }
    return normalizeText(extractNodeText(composer));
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

  function verifyInsertedText(composer, expectedText) {
    const actual = readGmailComposerText(composer);
    const expected = normalizeText(expectedText);
    if (!expected) return false;
    return actual === expected || actual.includes(expected);
  }

  function tryExecCommandInsert(doc, composer, finalText) {
    if (typeof doc.execCommand !== 'function') return false;
    try {
      selectAllContents(doc, composer);
      return Boolean(doc.execCommand('insertText', false, finalText));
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
      return { dispatched: true, handled: !notCancelled || Boolean(pasteEvent.defaultPrevented) };
    } catch {
      return { dispatched: false, handled: false };
    }
  }

  function applyDomFallback(doc, composer, finalText) {
    if (composer.tagName === 'TEXTAREA' || composer.tagName === 'INPUT') {
      composer.value = finalText;
    } else {
      while (composer.firstChild) {
        composer.removeChild(composer.firstChild);
      }
      const lines = finalText.split('\n');
      for (let i = 0; i < lines.length; i++) {
        composer.appendChild(doc.createTextNode(lines[i]));
        if (i < lines.length - 1) {
          composer.appendChild(doc.createElement('br'));
        }
      }
    }
    const win = composer.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    const Evt = win?.Event || (typeof Event !== 'undefined' ? Event : null);
    if (Evt) {
      composer.dispatchEvent(new Evt('input', { bubbles: true }));
    }
  }

  /**
   * Inserts a generated reply email into Gmail's active compose box.
   * GUARANTEES:
   *  - Never clicks Gmail's Send button.
   *  - Never dispatches Enter / Ctrl+Enter key events.
   *  - Preserves existing unsent draft unless explicitly confirmed or appended.
   *  - Executes at most one accepted insertion strategy (no duplicate pasting).
   */
  function insertTextIntoGmailComposer(text, options = {}) {
    const doc = options.doc || (typeof document !== 'undefined' ? document : null);
    const cleaned = String(text || '').replace(/\r\n?/g, '\n').trim();
    if (!cleaned) {
      return { ok: false, reason: 'EMPTY_REPLY', message: 'There is no reply text to insert.' };
    }

    const composer = options.composer || findGmailComposer(doc);
    if (!composer || !composer.isConnected) {
      return {
        ok: false,
        reason: 'COMPOSER_NOT_FOUND',
        message: 'Gmail reply compose box was not found. Click Reply or Compose in Gmail first, then try again.',
      };
    }

    const existingDraft = readGmailComposerText(composer);
    const mode = options.mode === 'append' ? 'append' : 'replace';

    if (existingDraft && mode === 'replace' && options.confirmReplace !== true) {
      if (typeof options.onBeforeReplace === 'function') {
        const approved = Boolean(options.onBeforeReplace(existingDraft));
        if (!approved) {
          return {
            ok: false,
            reason: 'USER_CANCELLED',
            existingDraft,
            message: 'Draft preserved. Existing email text was not replaced.',
          };
        }
      } else {
        return {
          ok: false,
          reason: 'DRAFT_EXISTS',
          existingDraft,
          message: 'An unsent email draft already exists. Confirm before replacing it.',
        };
      }
    }

    const finalText = mode === 'append' && existingDraft
      ? `${existingDraft}\n\n${cleaned}`
      : cleaned;

    if (typeof composer.focus === 'function') {
      composer.focus();
    }

    let method = 'none';
    let verified = false;

    const execAccepted = tryExecCommandInsert(doc, composer, finalText);
    verified = verifyInsertedText(composer, finalText);
    if (execAccepted || verified) {
      method = 'execCommand';
    }

    if (method === 'none') {
      const pasteRes = tryPasteFallback(doc, composer, finalText);
      verified = verifyInsertedText(composer, finalText);
      if (pasteRes.handled || verified) {
        method = 'paste';
      }
    }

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
        message: 'Inserted text could not be verified in Gmail. Please copy and paste manually.',
      };
    }

    return {
      ok: true,
      mode,
      method,
      verified,
      pending: !verified,
      length: finalText.length,
      insertedText: readGmailComposerText(composer),
    };
  }

  return {
    GMAIL_COMPOSER_SELECTORS,
    findGmailComposer,
    readGmailComposerText,
    insertTextIntoGmailComposer,
  };
});
