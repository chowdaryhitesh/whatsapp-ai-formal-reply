'use strict';

const { JSDOM } = require('jsdom');
const reader = require('../../extension/content/whatsapp-reader');
const { LONG_CONVERSATION_30 } = require('../fixtures/conversations');

function buildWhatsAppDom(messagesHtml, title = 'Project Lead') {
  const html = `
    <div id="main" data-testid="conversation-panel-wrapper">
      <header>
        <span data-testid="conversation-info-header-chat-title" title="${title}">${title}</span>
      </header>
      <div data-testid="conversation-panel-body">${messagesHtml}</div>
      <footer>
        <div contenteditable="true" role="textbox" data-testid="conversation-compose-box-input"></div>
      </footer>
    </div>
  `;
  return new JSDOM(html, { url: 'https://web.whatsapp.com/' });
}

function makeBubble({ id, dir, text, quoted = '', time = '09:30', extra = '' }) {
  const cls = dir === 'out' ? 'message-out' : 'message-in';
  const check = dir === 'out' ? '<span data-testid="msg-dblcheck">✓✓</span>' : '';
  const quotedHtml = quoted ? `<div data-testid="quoted-message">${quoted}</div>` : '';
  return `
    <div role="row">
      <div class="${cls}" data-id="${id}">
        <div data-testid="msg-container">
          ${quotedHtml}
          <div class="selectable-text copyable-text"><span data-testid="msg-text">${text}</span></div>
          ${extra}
          <div data-testid="msg-meta">${time}${check}</div>
        </div>
      </div>
    </div>
  `;
}

describe('Category A — WhatsApp Message Extraction & Detection', () => {
  it('detects WhatsApp Web hostname strictly', () => {
    expect(reader.isWhatsAppWeb({ hostname: 'web.whatsapp.com' })).toBe(true);
    expect(reader.isWhatsAppWeb({ hostname: 'mail.google.com' })).toBe(false);
    expect(reader.isWhatsAppWeb({ hostname: 'fake-web.whatsapp.com.evil.test' })).toBe(false);
  });

  it('1 & 2. detects incoming and outgoing messages accurately', () => {
    const dom = buildWhatsAppDom(
      makeBubble({ id: 'false_1_a', dir: 'in', text: 'Can you share the update?' }) +
      makeBubble({ id: 'true_1_b', dir: 'out', text: 'Yes, preparing it now.' })
    );
    const result = reader.extractMessages(dom.window.document);
    expect(result.active).toBe(true);
    expect(result.messages).toHaveLength(2);
    expect(result.messages[0]).toMatchObject({ role: 'incoming', text: 'Can you share the update?' });
    expect(result.messages[1]).toMatchObject({ role: 'outgoing', text: 'Yes, preparing it now.' });
  });

  it('detects direction from data-id prefix even without class names', () => {
    const dom = buildWhatsAppDom(`
      <div data-id="false_99_1"><span data-testid="msg-text">Incoming via id</span></div>
      <div data-id="true_99_2"><span data-testid="msg-text">Outgoing via id</span></div>
    `);
    const result = reader.extractMessages(dom.window.document);
    expect(result.messages.map((m) => m.role)).toEqual(['incoming', 'outgoing']);
  });

  it('3. maintains strict chronological order', () => {
    const dom = buildWhatsAppDom(
      makeBubble({ id: 'false_1_1', dir: 'in', text: 'First message' }) +
      makeBubble({ id: 'true_1_2', dir: 'out', text: 'Second message' }) +
      makeBubble({ id: 'false_1_3', dir: 'in', text: 'Third message' }) +
      makeBubble({ id: 'true_1_4', dir: 'out', text: 'Fourth message' })
    );
    const result = reader.extractMessages(dom.window.document);
    expect(result.messages.map((m) => m.text)).toEqual([
      'First message',
      'Second message',
      'Third message',
      'Fourth message',
    ]);
  });

  it('4. extracts only the latest 20 relevant messages by default', () => {
    const html = LONG_CONVERSATION_30.map((m, i) =>
      makeBubble({ id: `${m.role === 'outgoing' ? 'true' : 'false'}_long_${i}`, dir: m.role === 'outgoing' ? 'out' : 'in', text: m.text })
    ).join('');
    const dom = buildWhatsAppDom(html);
    const result = reader.extractMessages(dom.window.document);
    expect(result.truncated).toBe(true);
    expect(result.messages).toHaveLength(20);
    expect(result.messages[0].text).toContain('Message number 11');
    expect(result.messages[19].text).toContain('Message number 30');
  });

  it('5. handles empty conversations gracefully', () => {
    const dom = buildWhatsAppDom('');
    const result = reader.extractMessages(dom.window.document);
    expect(result.active).toBe(true);
    expect(result.messages).toEqual([]);
  });

  it('6. detects conversation switching via MutationObserver', async () => {
    vi.useFakeTimers();
    const dom = buildWhatsAppDom(makeBubble({ id: 'false_alice_1', dir: 'in', text: 'Hello from Alice' }), 'Alice');
    const onSwitch = vi.fn();
    const onEnsureUI = vi.fn();

    // Stub MutationObserver using jsdom window implementation
    const origMO = globalThis.MutationObserver;
    globalThis.MutationObserver = dom.window.MutationObserver;
    try {
      const observer = reader.createConversationObserver(dom.window.document, {
        onConversationSwitch: onSwitch,
        onEnsureUI,
      }, { debounceMs: 40 });

      const header = dom.window.document.querySelector('[data-testid="conversation-info-header-chat-title"]');
      header.setAttribute('title', 'Bob');
      header.textContent = 'Bob';

      await Promise.resolve();
      vi.advanceTimersByTime(60);

      expect(onEnsureUI).toHaveBeenCalled();
      expect(onSwitch).toHaveBeenCalledTimes(1);
      expect(onSwitch.mock.calls[0][0].title).toBe('Bob');
      observer.disconnect();
    } finally {
      globalThis.MutationObserver = origMO;
      vi.useRealTimers();
    }
  });

  it('7. handles missing DOM elements cleanly', () => {
    const dom = new JSDOM('<div>No WhatsApp main pane rendered yet</div>');
    const info = reader.getActiveConversationInfo(dom.window.document);
    const result = reader.extractMessages(dom.window.document);
    expect(info.active).toBe(false);
    expect(result.active).toBe(false);
    expect(result.messages).toEqual([]);
  });

  it('8. ignores unsupported message structures, deleted placeholders, quotes, and timestamps', () => {
    const dom = buildWhatsAppDom(
      '<div data-testid="msg-notification-container">Messages and calls are end-to-end encrypted.</div>' +
      '<div class="message-in" data-id="false_1_media"><div data-testid="image-thumb">Photo</div></div>' +
      '<div class="message-in" data-id="false_1_sticker"><div data-testid="sticker"></div></div>' +
      makeBubble({ id: 'false_1_del', dir: 'in', text: 'This message was deleted' }) +
      makeBubble({ id: 'false_1_real', dir: 'in', text: 'Please confirm Friday', quoted: 'Old quote text', time: '11:45' })
    );
    const result = reader.extractMessages(dom.window.document);
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0].text).toBe('Please confirm Friday');
    expect(result.messages[0].text).not.toContain('Old quote text');
    expect(result.messages[0].text).not.toContain('11:45');
  });

  it('9. prevents duplicate extraction for identical data-id nodes', () => {
    const dom = buildWhatsAppDom(
      makeBubble({ id: 'false_dup_1', dir: 'in', text: 'Same message once' }) +
      makeBubble({ id: 'false_dup_1', dir: 'in', text: 'Same message once' })
    );
    const result = reader.extractMessages(dom.window.document);
    expect(result.messages).toHaveLength(1);
    expect(result.skippedCount).toBeGreaterThanOrEqual(1);
  });

  it('10. picks up dynamic DOM updates on explicit re-extraction', () => {
    const dom = buildWhatsAppDom(makeBubble({ id: 'false_dyn_1', dir: 'in', text: 'Initial message' }));
    expect(reader.extractMessages(dom.window.document).messages).toHaveLength(1);

    const body = dom.window.document.querySelector('[data-testid="conversation-panel-body"]');
    body.insertAdjacentHTML('beforeend', makeBubble({ id: 'false_dyn_2', dir: 'in', text: 'Follow-up update' }));

    const updated = reader.extractMessages(dom.window.document);
    expect(updated.messages).toHaveLength(2);
    expect(updated.messages[1].text).toBe('Follow-up update');
  });

  it('preserves emoji alt text and strips message IDs during sanitization', () => {
    const dom = buildWhatsAppDom(
      makeBubble({
        id: 'false_emoji_1',
        dir: 'in',
        text: 'Thanks <img alt="😊" src="data:image/png;base64,abc">',
      })
    );
    const extracted = reader.extractMessages(dom.window.document).messages;
    expect(extracted[0].text).toBe('Thanks 😊');

    const payload = reader.sanitizeForTransmission(extracted);
    expect(payload).toEqual([{ role: 'incoming', text: 'Thanks 😊' }]);
    expect(payload[0]).not.toHaveProperty('id');
  });

  it('distinguishes WhatsApp group chats from direct chats', () => {
    const directDom = buildWhatsAppDom(makeBubble({ id: 'false_111@c.us_1', dir: 'in', text: 'Hello' }), 'Alice');
    expect(reader.isGroupConversation(directDom.window.document)).toBe(false);

    const groupJidDom = buildWhatsAppDom(makeBubble({ id: 'false_999@g.us_1', dir: 'in', text: 'Team ping' }), 'Engineering');
    expect(reader.isGroupConversation(groupJidDom.window.document)).toBe(true);

    const groupAuthorDom = buildWhatsAppDom(
      makeBubble({ id: 'false_123_1', dir: 'in', text: 'Hi all', extra: '<span data-testid="author">Bob</span>' }),
      'Ops'
    );
    expect(reader.isGroupConversation(groupAuthorDom.window.document)).toBe(true);

    // Direct contact named "Doe, John" must not be misclassified as a group chat.
    const commaNameDirectDom = buildWhatsAppDom(
      makeBubble({ id: 'false_555@c.us_1', dir: 'in', text: 'Following up' }),
      'Doe, John'
    );
    expect(reader.isGroupConversation(commaNameDirectDom.window.document)).toBe(false);

    // Group subtitle with participant list IS classified as a group chat.
    const groupSubtitleDom = new JSDOM(`
      <div id="main">
        <header>
          <span data-testid="conversation-info-header-chat-title" title="Project Sync">Project Sync</span>
          <span data-testid="conversation-info-header-chat-subtitle" title="Alice, Bob, You">Alice, Bob, You</span>
        </header>
      </div>
    `, { url: 'https://web.whatsapp.com/' });
    expect(reader.isGroupConversation(groupSubtitleDom.window.document)).toBe(true);
  });
});
