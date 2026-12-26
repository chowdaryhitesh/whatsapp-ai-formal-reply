'use strict';

const { JSDOM } = require('jsdom');
const waInput = require('../../extension/content/whatsapp-input');

function buildComposerDom(existingText = '', lexical = true) {
  const inner = existingText
    ? (lexical ? `<p><span data-lexical-text="true">${existingText}</span></p>` : existingText)
    : '';
  const dom = new JSDOM(`
    <div id="main">
      <footer>
        <div
          contenteditable="true"
          role="textbox"
          ${lexical ? 'data-lexical-editor="true"' : ''}
          data-testid="conversation-compose-box-input"
        >${inner}</div>
        <button id="send-btn" data-testid="send" aria-label="Send">Send</button>
      </footer>
    </div>
  `, { url: 'https://web.whatsapp.com/' });

  let sendClicks = 0;
  let enterPresses = 0;
  dom.window.document.getElementById('send-btn').addEventListener('click', () => { sendClicks += 1; });
  dom.window.document.querySelector('[data-testid="conversation-compose-box-input"]').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') enterPresses += 1;
  });

  return {
    dom,
    doc: dom.window.document,
    getSendClicks: () => sendClicks,
    getEnterPresses: () => enterPresses,
  };
}

describe('Category C — WhatsApp Message Insertion & Draft Protection', () => {
  it('1. inserts generated text into an empty composer and verifies it', () => {
    const { doc, getSendClicks, getEnterPresses } = buildComposerDom('');
    const res = waInput.insertTextIntoComposer('Certainly. I will share the update shortly.', { doc });
    expect(res.ok).toBe(true);
    expect(res.verified).toBe(true);
    expect(waInput.readComposerText(waInput.findComposer(doc))).toBe('Certainly. I will share the update shortly.');
    expect(getSendClicks()).toBe(0);
    expect(getEnterPresses()).toBe(0);
  });

  it('2. preserves existing unsent draft and requests confirmation by default', () => {
    const { doc } = buildComposerDom('Half-typed important draft');
    const res = waInput.insertTextIntoComposer('New formal reply', { doc });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('DRAFT_EXISTS');
    expect(res.existingDraft).toBe('Half-typed important draft');
    expect(waInput.readComposerText(waInput.findComposer(doc))).toBe('Half-typed important draft');
  });

  it('3. prevents accidental overwrite when confirmation callback returns false', () => {
    const { doc } = buildComposerDom('Keep me safe');
    const onBeforeReplace = vi.fn(() => false);
    const res = waInput.insertTextIntoComposer('Replacement reply', { doc, onBeforeReplace });
    expect(onBeforeReplace).toHaveBeenCalledWith('Keep me safe');
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('USER_CANCELLED');
    expect(waInput.readComposerText(waInput.findComposer(doc))).toBe('Keep me safe');
  });

  it('replaces existing draft only when confirmReplace is true, and supports append mode', () => {
    const first = buildComposerDom('Original draft');
    const replaced = waInput.insertTextIntoComposer('Confirmed replacement', { doc: first.doc, confirmReplace: true });
    expect(replaced.ok).toBe(true);
    expect(waInput.readComposerText(waInput.findComposer(first.doc))).toBe('Confirmed replacement');

    const second = buildComposerDom('First part.');
    const appended = waInput.insertTextIntoComposer('Second part.', { doc: second.doc, mode: 'append' });
    expect(appended.ok).toBe(true);
    expect(waInput.readComposerText(waInput.findComposer(second.doc))).toContain('First part.');
    expect(waInput.readComposerText(waInput.findComposer(second.doc))).toContain('Second part.');
  });

  it('4. handles missing composer element cleanly', () => {
    const dom = new JSDOM('<div id="main"><p>No composer here</p></div>');
    const res = waInput.insertTextIntoComposer('Hello', { doc: dom.window.document });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('COMPOSER_NOT_FOUND');
  });

  it('5. handles DOM changes by re-querying the live composer', () => {
    const { doc } = buildComposerDom('');
    const footer = doc.querySelector('footer');
    footer.innerHTML = '<div contenteditable="true" role="textbox"></div><button data-testid="send">Send</button>';
    const res = waInput.insertTextIntoComposer('Updated composer reply', { doc });
    expect(res.ok).toBe(true);
    expect(waInput.readComposerText(waInput.findComposer(doc))).toBe('Updated composer reply');
  });

  it('6. never triggers Send button click or Enter keydown even on multiline replies', () => {
    const { doc, getSendClicks, getEnterPresses } = buildComposerDom('');
    const res = waInput.insertTextIntoComposer('Hello,\n\nI will share the report shortly.\n\nBest regards,', { doc });
    expect(res.ok).toBe(true);
    expect(getSendClicks()).toBe(0);
    expect(getEnterPresses()).toBe(0);
  });

  it('rejects empty reply text cleanly', () => {
    const { doc } = buildComposerDom('');
    const res = waInput.insertTextIntoComposer('   ', { doc });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('EMPTY_REPLY');
  });

  it('inserts exactly once on async Lexical editors when execCommand returns true', () => {
    const { doc } = buildComposerDom('');
    const composer = waInput.findComposer(doc);
    let insertCalls = 0;
    let pasteCalls = 0;
    let beforeInputCalls = 0;

    doc.execCommand = vi.fn((cmd, _ui, val) => {
      if (cmd === 'insertText') {
        insertCalls += 1;
        // Simulate async Lexical commit (DOM is still empty synchronously right after execCommand).
        setTimeout(() => { composer.textContent = val; }, 0);
        return true;
      }
      return false;
    });
    composer.addEventListener('paste', () => { pasteCalls += 1; });
    composer.addEventListener('beforeinput', () => { beforeInputCalls += 1; });

    const res = waInput.insertTextIntoComposer('Single formal reply only.', { doc });
    expect(res.ok).toBe(true);
    expect(res.method).toBe('execCommand');
    expect(insertCalls).toBe(1);
    expect(pasteCalls).toBe(0);
    expect(beforeInputCalls).toBe(0);
  });

  it('inserts via paste only once and never triggers DOM fallback when paste is prevented', () => {
    const { doc } = buildComposerDom('');
    const composer = waInput.findComposer(doc);
    let pasteCalls = 0;
    let beforeInputCalls = 0;

    // Polyfill minimal ClipboardEvent/DataTransfer for jsdom
    doc.defaultView.DataTransfer = class {
      constructor() { this.store = {}; }
      setData(k, v) { this.store[k] = v; }
      getData(k) { return this.store[k] || ''; }
    };
    doc.defaultView.ClipboardEvent = class extends doc.defaultView.Event {
      constructor(type, init = {}) {
        super(type, init);
        this.clipboardData = init.clipboardData;
      }
    };
    composer.addEventListener('paste', (e) => {
      pasteCalls += 1;
      e.preventDefault(); // Async Lexical handler consumes paste
    });
    composer.addEventListener('beforeinput', () => { beforeInputCalls += 1; });

    const res = waInput.insertTextIntoComposer('Paste once reply.', { doc });
    expect(res.ok).toBe(true);
    expect(res.method).toBe('paste');
    expect(pasteCalls).toBe(1);
    expect(beforeInputCalls).toBe(0);
    // DOM fallback must not have mutated composer synchronously
    expect(waInput.readComposerText(composer)).toBe('');
  });

  it('sendComposerMessage strictly requires opt-in, direct chat, verified text, and non-mic button', () => {
    const { doc, getSendClicks } = buildComposerDom('Certainly. Sending shortly.');

    expect(waInput.sendComposerMessage({ doc, expectedText: 'Certainly. Sending shortly.' }).reason).toBe('AUTO_SEND_DISABLED');
    expect(getSendClicks()).toBe(0);

    expect(waInput.sendComposerMessage({ doc, allowAutoSend: true, isGroup: true, expectedText: 'Certainly. Sending shortly.' }).reason).toBe('GROUP_CHAT_BLOCKED');
    expect(getSendClicks()).toBe(0);

    expect(waInput.sendComposerMessage({ doc, allowAutoSend: true, isGroup: false, expectedText: 'Different text' }).reason).toBe('SEND_VERIFICATION_FAILED');
    expect(getSendClicks()).toBe(0);

    const sent = waInput.sendComposerMessage({ doc, allowAutoSend: true, isGroup: false, expectedText: 'Certainly. Sending shortly.' });
    expect(sent.ok).toBe(true);
    expect(sent.sent).toBe(true);
    expect(getSendClicks()).toBe(1);

    // Must never click the microphone / voice-note button
    const micDom = new JSDOM(`
      <div id="main"><footer>
        <div contenteditable="true" role="textbox">Ready</div>
        <button data-testid="ptt" aria-label="Voice message">Mic</button>
      </footer></div>
    `);
    expect(waInput.sendComposerMessage({ doc: micDom.window.document, allowAutoSend: true, isGroup: false, expectedText: 'Ready' }).reason).toBe('SEND_BUTTON_NOT_FOUND');
  });
});
