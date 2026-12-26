'use strict';

const fs = require('node:fs');
const path = require('node:path');
const worker = require('../../extension/background/service-worker');
const { isPlaceholderKey } = require('../../backend/config');

const ROOT = path.resolve(__dirname, '../..');

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

describe('Category D — Privacy & Security Guarantees', () => {
  const extFiles = walkFiles(path.join(ROOT, 'extension')).filter((f) => /\.(js|html|css)$/.test(f));

  it('1. contains no hardcoded API keys or secret tokens in extension code', () => {
    const patterns = [
      /\bsk-[A-Za-z0-9_-]{20,}\b/,
      /\bsk-proj-[A-Za-z0-9_-]{20,}\b/,
      /\bsk-ant-[A-Za-z0-9_-]{20,}\b/,
      /\bAIza[0-9A-Za-z_-]{30,}\b/,
      /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
    ];
    for (const file of extFiles) {
      const content = fs.readFileSync(file, 'utf8');
      for (const p of patterns) {
        expect(p.test(content), `Found secret pattern in ${file}`).toBe(false);
      }
      expect(content).not.toMatch(/OPENAI_API_KEY|GEMINI_API_KEY|ANTHROPIC_API_KEY/);
    }
  });

  it('2. ignores .env files in .gitignore while keeping .env.example', () => {
    const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
    expect(gitignore).toMatch(/^\.env$/m);
    expect(gitignore).toContain('!.env.example');
    expect(isPlaceholderKey('your_openai_api_key_here')).toBe(true);
    expect(isPlaceholderKey('your_gemini_api_key_here')).toBe(true);
  });

  it('3. never calls extractMessages inside MutationObserver or on load', () => {
    const readerSrc = fs.readFileSync(path.join(ROOT, 'extension/content/whatsapp-reader.js'), 'utf8');
    const observerFnStart = readerSrc.indexOf('function createConversationObserver');
    const observerBody = readerSrc.slice(observerFnStart);
    expect(observerBody).not.toContain('extractMessages(');

    const gmailReaderSrc = fs.readFileSync(path.join(ROOT, 'extension/content/gmail-reader.js'), 'utf8');
    const gmailObsStart = gmailReaderSrc.indexOf('function createGmailObserver');
    expect(gmailReaderSrc.slice(gmailObsStart)).not.toContain('extractGmailMessages(');

    const contentSrc = fs.readFileSync(path.join(ROOT, 'extension/content/content.js'), 'utf8');
    const initFnStart = contentSrc.indexOf('async function init()');
    const initBody = contentSrc.slice(initFnStart);
    expect(initBody).not.toContain('extractMessages(');
    expect(initBody).not.toContain('GENERATE_REPLY');

    const gmailContentSrc = fs.readFileSync(path.join(ROOT, 'extension/content/gmail-content.js'), 'utf8');
    const gmailInitStart = gmailContentSrc.indexOf('async function init()');
    const gmailInitBody = gmailContentSrc.slice(gmailInitStart);
    expect(gmailInitBody).not.toContain('extractGmailMessages(');
    expect(gmailInitBody).not.toContain('GENERATE_REPLY');
  });

  it('4. does not request broad permissions or access unrelated tabs', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    expect(manifest.permissions).not.toContain('tabs');
    expect(manifest.permissions).not.toContain('history');
    expect(manifest.permissions).not.toContain('cookies');
    expect(manifest.host_permissions).not.toContain('<all_urls>');
    expect(manifest.host_permissions).not.toContain('*://*/*');

    const popupSrc = fs.readFileSync(path.join(ROOT, 'extension/popup/popup.js'), 'utf8');
    expect(popupSrc).toContain("https://web.whatsapp.com/*");
    expect(popupSrc).toContain("https://mail.google.com/*");
    expect(popupSrc).not.toContain('<all_urls>');
  });

  it('5. defaults auto-send to OFF, keeps Gmail manual-only, and gates WhatsApp send behind opt-in and group checks', () => {
    expect(worker.DEFAULT_SETTINGS.autoSendOnGenerate).toBe(false);

    // Gmail and shared UI/popup/settings must contain zero auto-send calls.
    for (const file of extFiles) {
      if (file.endsWith('whatsapp-input.js')) continue;
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `Unexpected direct send click in ${file}`).not.toMatch(/sendBtn\.click|\[data-testid="send"\]\.click|\.submit\(\)|key:\s*['"]Enter['"]/);
    }

    const gmailInputSrc = fs.readFileSync(path.join(ROOT, 'extension/content/gmail-input.js'), 'utf8');
    expect(gmailInputSrc).not.toMatch(/querySelector\([^)]*send/i);

    const waInputSrc = fs.readFileSync(path.join(ROOT, 'extension/content/whatsapp-input.js'), 'utf8');
    expect(waInputSrc).toContain('options.allowAutoSend !== true');
    expect(waInputSrc).toContain('options.isGroup === true');
    const insertStart = waInputSrc.indexOf('function insertTextIntoComposer');
    const insertEnd = waInputSrc.indexOf('const SEND_BUTTON_SELECTORS');
    expect(waInputSrc.slice(insertStart, insertEnd)).not.toContain('sendBtn');

    const waContentSrc = fs.readFileSync(path.join(ROOT, 'extension/content/content.js'), 'utf8');
    expect(waContentSrc).toContain('isGroupConversation');
    expect(waContentSrc).toContain('if (isGroup)');
  });

  it('6. contains no console.log statements that could leak conversation text', () => {
    for (const file of extFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `Unexpected console.log in ${file}`).not.toMatch(/\bconsole\.(log|info|debug|warn|error)\(/);
    }
  });

  it('rejects insecure non-local http:// backend URLs', () => {
    expect(worker.normalizeBackendUrl('http://127.0.0.1:8787')).toBe('http://127.0.0.1:8787');
    expect(worker.normalizeBackendUrl('http://localhost:8787/')).toBe('http://localhost:8787');
    expect(worker.normalizeBackendUrl('https://api.example.com/v1/')).toBe('https://api.example.com/v1');
    expect(() => worker.normalizeBackendUrl('http://remote-server.example.com')).toThrow(/HTTPS/i);
    expect(() => worker.normalizeBackendUrl('javascript:alert(1)')).toThrow();
  });

  it('strips sensitive metadata fields before uploading messages', () => {
    const cleaned = worker.sanitizeMessagesForUpload([
      { role: 'incoming', text: 'Hello', sender: 'Alice', phone: '+91-99999', dataId: 'false_123' },
      { role: 'system', text: 'Should be dropped' },
    ], 20);
    expect(cleaned).toEqual([{ role: 'incoming', text: 'Hello' }]);
  });

  it('enforces strict MV3 CSP without unsafe-eval or unsafe-inline', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    const csp = manifest.content_security_policy.extension_pages;
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain('unsafe-inline');
  });
});
