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
});
