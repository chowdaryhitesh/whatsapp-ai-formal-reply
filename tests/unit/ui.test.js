'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const ui = require('../../extension/content/floating-panel');

const ROOT = path.resolve(__dirname, '../..');

function createDom() {
  return new JSDOM('<!DOCTYPE html><html><body><div id="main"></div></body></html>', {
    url: 'https://web.whatsapp.com/',
  });
}

describe('Category E — User Interface (Popup, Floating Panel & Settings)', () => {
  it('1. extension popup HTML contains required controls and privacy note', () => {
    const html = fs.readFileSync(path.join(ROOT, 'extension/popup/popup.html'), 'utf8');
    const dom = new JSDOM(html);
    const doc = dom.window.document;
    expect(doc.getElementById('style-select')).toBeTruthy();
    expect(doc.getElementById('open-panel-btn')).toBeTruthy();
    expect(doc.getElementById('open-settings-btn')).toBeTruthy();
    expect(doc.getElementById('theme-toggle')).toBeTruthy();
    expect(doc.getElementById('wa-status')).toBeTruthy();
    expect(doc.getElementById('backend-status')).toBeTruthy();
    expect(doc.body.textContent).toContain('no auto-send');
  });

  it('2. floating panel mounts once inside Shadow DOM and prevents duplicates', () => {
    const dom = createDom();
    const p1 = ui.createFloatingPanel({ doc: dom.window.document });
    const p2 = ui.createFloatingPanel({ doc: dom.window.document });
    expect(p1).toBe(p2);
    expect(dom.window.document.querySelectorAll(`#${ui.PANEL_HOST_ID}`)).toHaveLength(1);
    expect(p1.host.shadowRoot).toBeTruthy();
  });

  it('3. reply style selector includes all 7 styles and passes chosen style on generate', () => {
    const dom = createDom();
    const onGenerate = vi.fn();
    const panel = ui.createFloatingPanel({ doc: dom.window.document, callbacks: { onGenerate } });
    const options = Array.from(panel.elements.styleSelect.options).map((o) => o.textContent);
    expect(options).toHaveLength(7);
    expect(options).toContain('Highly Formal');
    expect(options).toContain('Apologetic');
    expect(options).toContain('Request / Follow-up');

    panel.setStyle('highly_formal');
    panel.setCustomInstructions('Keep it under two sentences.');
    panel.elements.generateBtn.click();

    expect(onGenerate).toHaveBeenCalledWith({
      style: 'highly_formal',
      customInstructions: 'Keep it under two sentences.',
      regenerate: false,
      autoSend: false,
    });
  });

  it('4 & 5. generated text can be edited and copied', () => {
    const dom = createDom();
    const onCopy = vi.fn();
    const panel = ui.createFloatingPanel({ doc: dom.window.document, callbacks: { onCopy } });

    panel.setReply('Initial AI reply', { messagesUsed: 3, provider: 'openai' });
    expect(panel.elements.copyBtn.disabled).toBe(false);
    expect(panel.elements.insertBtn.disabled).toBe(false);

    panel.elements.editor.value = 'Edited formal reply.';
    panel.elements.editor.dispatchEvent(new dom.window.Event('input'));
    expect(panel.elements.charCount.textContent).toBe('20 chars');

    panel.elements.copyBtn.click();
    expect(onCopy).toHaveBeenCalledWith('Edited formal reply.');
  });

  it('6. insert button and draft-overwrite confirmation buttons fire expected callbacks', () => {
    const dom = createDom();
    const onInsert = vi.fn();
    const panel = ui.createFloatingPanel({ doc: dom.window.document, callbacks: { onInsert } });
    panel.setReply('Please find the update attached.');

    panel.elements.insertBtn.click();
    expect(onInsert).toHaveBeenLastCalledWith({
      text: 'Please find the update attached.',
      mode: 'replace',
      confirmReplace: false,
    });

    panel.showDraftConfirmation('Unsent draft here');
    expect(panel.elements.draftConfirm.hidden).toBe(false);
    expect(panel.elements.draftPreview.textContent).toContain('Unsent draft here');

    panel.elements.confirmAppendBtn.click();
    expect(onInsert).toHaveBeenLastCalledWith({
      text: 'Please find the update attached.',
      mode: 'append',
      confirmReplace: true,
    });

    panel.showDraftConfirmation('Unsent draft here');
    panel.elements.confirmReplaceBtn.click();
    expect(onInsert).toHaveBeenLastCalledWith({
      text: 'Please find the update attached.',
      mode: 'replace',
      confirmReplace: true,
    });
  });

  it('7. displays error messages and loading state cleanly', () => {
    const dom = createDom();
    const panel = ui.createFloatingPanel({ doc: dom.window.document });

    panel.setLoading(true, 'Generating...');
    expect(panel.elements.loading.hidden).toBe(false);
    expect(panel.elements.generateBtn.disabled).toBe(true);

    panel.setLoading(false);
    expect(panel.elements.loading.hidden).toBe(true);

    panel.setError('Backend server is unreachable.');
    expect(panel.elements.error.hidden).toBe(false);
    expect(panel.elements.error.textContent).toBe('Backend server is unreachable.');
  });

  it('8. supports light and dark theme switching and collapse/expand', () => {
    const dom = createDom();
    const onThemeChange = vi.fn();
    const panel = ui.createFloatingPanel({
      doc: dom.window.document,
      theme: 'dark',
      callbacks: { onThemeChange },
    });

    expect(panel.getTheme()).toBe('dark');
    panel.elements.themeBtn.click();
    expect(panel.getTheme()).toBe('light');
    expect(panel.host.getAttribute('data-theme')).toBe('light');
    expect(onThemeChange).toHaveBeenCalledWith('light');

    panel.elements.collapseBtn.click();
    expect(panel.isCollapsed()).toBe(true);
    panel.shadow.querySelector('.waai-fab').click();
    expect(panel.isCollapsed()).toBe(false);
  });

  it('clears stale generated reply on conversation switch', () => {
    const dom = createDom();
    const panel = ui.createFloatingPanel({ doc: dom.window.document });
    panel.setReply('Reply for Alice');
    panel.resetForConversationSwitch({ active: true, title: 'Bob' });
    expect(panel.getReply()).toBe('');
    expect(panel.elements.chatStatus.textContent).toContain('Bob');
  });

  it('settings page contains AI backend configuration and privacy guarantees', () => {
    const html = fs.readFileSync(path.join(ROOT, 'extension/options/settings.html'), 'utf8');
    const dom = new JSDOM(html);
    const doc = dom.window.document;
    expect(doc.getElementById('backend-url-input')).toBeTruthy();
    expect(doc.getElementById('provider-select')).toBeTruthy();
    expect(doc.getElementById('model-override-input')).toBeTruthy();
    expect(doc.getElementById('message-limit-input')).toBeTruthy();
    expect(doc.getElementById('timeout-input')).toBeTruthy();
    expect(doc.getElementById('test-connection-btn')).toBeTruthy();
    expect(doc.body.textContent).toContain('No API keys are ever stored in this browser extension');
  });

  it('disables Regenerate until a reply exists, null-guards draft preview, and updates aria/privacy labels', () => {
    const dom = createDom();
    const panel = ui.createFloatingPanel({
      doc: dom.window.document,
      enableAutoSendToggle: true,
      labels: { ariaLabel: 'Gmail AI Formal Email Reply Assistant' },
    });

    expect(panel.elements.regenerateBtn.disabled).toBe(true);
    expect(panel.shadow.querySelector('.waai-panel').getAttribute('aria-label')).toBe('Gmail AI Formal Email Reply Assistant');

    panel.setReply('Draft reply');
    expect(panel.elements.regenerateBtn.disabled).toBe(false);

    expect(() => panel.showDraftConfirmation(null)).not.toThrow();
    expect(panel.elements.draftPreview.textContent).toBe('""');

    panel.resetForConversationSwitch({ active: true, title: 'Next Chat' });
    expect(panel.elements.regenerateBtn.disabled).toBe(true);

    panel.elements.autoSendToggle.checked = true;
    panel.elements.autoSendToggle.dispatchEvent(new dom.window.Event('change'));
    const privacyText = panel.shadow.querySelector('[data-role="privacy-indicator"]').textContent;
    expect(privacyText).toContain('Auto-send is ON');
    expect(panel.elements.metaInfo.textContent).toContain('Auto-send ON');
  });
});
