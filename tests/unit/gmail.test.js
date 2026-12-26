'use strict';

const { JSDOM } = require('jsdom');
const gmailReader = require('../../extension/content/gmail-reader');
const gmailInput = require('../../extension/content/gmail-input');
const { buildPrompt } = require('../../backend/services/prompt-builder');

function buildGmailDom({ subject = 'Q4 Project Update', messagesHtml = '', composerHtml = '', threadId = 'thread-f:101', selfEmail = 'me@example.com' } = {}) {
  return new JSDOM(`
    <html><body>
      <a aria-label="Google Account: User (${selfEmail})"></a>
      <div role="main" data-thread-perm-id="${threadId}">
        <h2 class="hP">${subject}</h2>
        ${messagesHtml}
        <div class="Am Al editable" contenteditable="true" role="textbox" g_editable="true" aria-label="Message Body">${composerHtml}</div>
        <button id="gmail-send" aria-label="Send">Send</button>
      </div>
    </body></html>
  `, { url: 'https://mail.google.com/mail/u/0/#inbox/abc123' });
}

function makeEmail({ id, email, body, quote = '', signature = '' }) {
  return `
    <div role="listitem" data-message-id="${id}">
      <span class="gD" email="${email}">${email}</span>
      <div class="a3s aiL">
        ${body}
        ${quote ? `<blockquote class="gmail_quote">${quote}</blockquote>` : ''}
        ${signature ? `<div class="gmail_signature">${signature}</div>` : ''}
      </div>
    </div>
  `;
}

describe('Gmail Reader, Composer Insertion & Email Prompt Builder', () => {
  it('detects mail.google.com hostname strictly', () => {
    expect(gmailReader.isGmail({ hostname: 'mail.google.com' })).toBe(true);
    expect(gmailReader.isGmail({ hostname: 'web.whatsapp.com' })).toBe(false);
    expect(gmailReader.isGmail({ hostname: 'mail.google.com.evil.test' })).toBe(false);
  });

  it('extracts incoming/outgoing emails chronologically and strips quotes & signatures', () => {
    const dom = buildGmailDom({
      subject: 'Q4 Budget Review',
      messagesHtml:
        makeEmail({
          id: 'm1',
          email: 'boss@company.example',
          body: 'Please share the Q4 budget status before Friday.',
          quote: 'Older quoted text that should be stripped',
          signature: 'Best regards, Boss Signature',
        }) +
        makeEmail({
          id: 'm2',
          email: 'me@example.com',
          body: 'Thank you, I will prepare the numbers.',
        }),
    });

    const result = gmailReader.extractGmailMessages(dom.window.document, { location: dom.window.location });
    expect(result.active).toBe(true);
    expect(result.subject).toBe('Q4 Budget Review');
    expect(result.messages).toHaveLength(2);
    expect(result.messages[0]).toMatchObject({ role: 'incoming', text: 'Please share the Q4 budget status before Friday.' });
    expect(result.messages[0].text).not.toContain('Older quoted text');
    expect(result.messages[0].text).not.toContain('Boss Signature');
    expect(result.messages[1]).toMatchObject({ role: 'outgoing', text: 'Thank you, I will prepare the numbers.' });

    const sanitized = gmailReader.sanitizeForTransmission(result.messages);
    expect(sanitized[0]).not.toHaveProperty('id');
  });

  it('deduplicates identical message IDs and caps to latest 20 emails', () => {
    const many = Array.from({ length: 25 }, (_, i) =>
      makeEmail({ id: `m_${i}`, email: i % 2 === 0 ? 'a@x.com' : 'me@example.com', body: `Email number ${i + 1}` })
    ).join('') + makeEmail({ id: 'm_24', email: 'a@x.com', body: 'Duplicate last email' });

    const dom = buildGmailDom({ messagesHtml: many });
    const result = gmailReader.extractGmailMessages(dom.window.document, { location: dom.window.location });
    expect(result.truncated).toBe(true);
    expect(result.messages).toHaveLength(20);
    expect(result.messages[0].text).toBe('Email number 6');
    expect(result.messages[19].text).toBe('Email number 25');
  });

  it('returns inactive when no Gmail thread is open', () => {
    const dom = new JSDOM('<div>Gmail Inbox List Only</div>', { url: 'https://mail.google.com/mail/u/0/#inbox' });
    const res = gmailReader.extractGmailMessages(dom.window.document, { location: dom.window.location });
    expect(res.active).toBe(false);
    expect(res.messages).toEqual([]);
  });

  it('detects thread switching via Gmail observer', async () => {
    vi.useFakeTimers();
    const dom = buildGmailDom({ subject: 'First Thread', threadId: 't1', messagesHtml: makeEmail({ id: '1', email: 'a@b.com', body: 'Hi' }) });
    const onSwitch = vi.fn();
    const origMO = globalThis.MutationObserver;
    globalThis.MutationObserver = dom.window.MutationObserver;
    try {
      const obs = gmailReader.createGmailObserver(dom.window.document, { onConversationSwitch: onSwitch }, { debounceMs: 30 });
      dom.window.document.querySelector('[data-thread-perm-id]').setAttribute('data-thread-perm-id', 't2');
      dom.window.document.querySelector('h2.hP').textContent = 'Second Thread';
      await Promise.resolve();
      vi.advanceTimersByTime(60);
      expect(onSwitch).toHaveBeenCalledTimes(1);
      expect(onSwitch.mock.calls[0][0].title).toBe('Second Thread');
      obs.disconnect();
    } finally {
      globalThis.MutationObserver = origMO;
      vi.useRealTimers();
    }
  });

  it('inserts reply email safely, protects existing drafts, inserts only once, and never sends', () => {
    const emptyDom = buildGmailDom();
    let sendClicks = 0;
    emptyDom.window.document.getElementById('gmail-send').addEventListener('click', () => { sendClicks += 1; });

    const okRes = gmailInput.insertTextIntoGmailComposer('Hello,\n\nI will share the update shortly.\n\nBest regards,', { doc: emptyDom.window.document });
    expect(okRes.ok).toBe(true);
    expect(sendClicks).toBe(0);
    expect(gmailInput.readGmailComposerText(gmailInput.findGmailComposer(emptyDom.window.document))).toContain('I will share the update shortly.');

    const draftDom = buildGmailDom({ composerHtml: 'Existing email draft.' });
    const draftRes = gmailInput.insertTextIntoGmailComposer('New email reply.', { doc: draftDom.window.document });
    expect(draftRes.ok).toBe(false);
    expect(draftRes.reason).toBe('DRAFT_EXISTS');
    expect(gmailInput.readGmailComposerText(gmailInput.findGmailComposer(draftDom.window.document))).toBe('Existing email draft.');

    // Async execCommand acceptance must never fall through to paste/DOM fallback
    const asyncDom = buildGmailDom();
    const composer = gmailInput.findGmailComposer(asyncDom.window.document);
    let execCount = 0;
    let pasteCount = 0;
    asyncDom.window.document.execCommand = () => { execCount += 1; return true; };
    composer.addEventListener('paste', () => { pasteCount += 1; });
    const asyncRes = gmailInput.insertTextIntoGmailComposer('Single email insert.', { doc: asyncDom.window.document });
    expect(asyncRes.ok).toBe(true);
    expect(execCount).toBe(1);
    expect(pasteCount).toBe(0);

    const noComposerDom = new JSDOM('<div>No compose box open</div>');
    expect(gmailInput.insertTextIntoGmailComposer('Hi', { doc: noComposerDom.window.document }).reason).toBe('COMPOSER_NOT_FOUND');
  });

  it('builds Gmail-specific prompt with subject context and email rules', () => {
    const prompt = buildPrompt({
      channel: 'gmail',
      subject: 'Q4 Budget Approval',
      messages: [{ role: 'incoming', text: 'Could you confirm the status?' }],
      style: 'highly_formal',
    });
    expect(prompt.channel).toBe('gmail');
    expect(prompt.systemPrompt).toContain('reply email');
    expect(prompt.systemPrompt).toContain('Do NOT include a "Subject:" header');
    expect(prompt.userPrompt).toContain('<subject>\nQ4 Budget Approval\n</subject>');
  });
});
