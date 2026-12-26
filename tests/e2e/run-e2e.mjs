import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';

const require = createRequire(import.meta.url);
const { createApp } = require('../../backend/app');
const { loadConfig } = require('../../backend/config');
const { MOCK_STYLE_REPLIES } = require('../fixtures/conversations');

const ROOT = path.resolve(import.meta.dirname, '../..');
const DIST = path.join(ROOT, 'dist');
const MOCK_HTML = fs.readFileSync(path.join(ROOT, 'tests/fixtures/whatsapp-mock.html'), 'utf8');
const GMAIL_MOCK_HTML = fs.readFileSync(path.join(ROOT, 'tests/fixtures/gmail-mock.html'), 'utf8');
const RESULTS_DIR = path.join(ROOT, 'test-results');

const CHROME_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
];

function findBrowserExecutable() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

const report = [];
function record(name, expected, actual, passed, notes = '') {
  report.push({ name, expected, actual, status: passed ? 'PASS' : 'FAIL', notes });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${name} — ${actual}${notes ? ` (${notes})` : ''}`);
}

async function runMockProviderServer() {
  let requestCount = 0;
  let lastBody = null;

  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      let data = '';
      req.on('data', (chunk) => { data += chunk; });
      req.on('end', () => {
        requestCount += 1;
        lastBody = JSON.parse(data);
        const sys = lastBody?.messages?.[0]?.content || '';
        let reply = MOCK_STYLE_REPLIES.professional;
        if (sys.includes('Highly Formal')) reply = MOCK_STYLE_REPLIES.highly_formal;
        else if (sys.includes('Polite and Respectful')) reply = MOCK_STYLE_REPLIES.polite_respectful;
        else if (sys.includes('Short and Direct')) reply = MOCK_STYLE_REPLIES.short_direct;
        else if (sys.includes('Friendly Professional')) reply = MOCK_STYLE_REPLIES.friendly_professional;
        else if (sys.includes('Apologetic')) reply = MOCK_STYLE_REPLIES.apologetic;
        else if (sys.includes('Request / Follow-up')) reply = MOCK_STYLE_REPLIES.request_followup;

        const out = JSON.stringify({ choices: [{ message: { content: reply } }] });
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(out);
      });
      return;
    }
    res.statusCode = 404;
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    server,
    url: `http://127.0.0.1:${port}/v1`,
    getRequestCount: () => requestCount,
    getLastBody: () => lastBody,
  };
}

async function main() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const executablePath = findBrowserExecutable();
  if (!executablePath) {
    throw new Error('No Chromium/Chrome/Edge browser found for Playwright E2E tests.');
  }

  const mockProvider = await runMockProviderServer();
  const backendLogs = [];
  const backendConfig = loadConfig({
    skipEnvFiles: true,
    env: {
      PORT: '0',
      HOST: '127.0.0.1',
      AI_PROVIDER: 'custom',
      CUSTOM_AI_BASE_URL: mockProvider.url,
      CUSTOM_AI_API_KEY: 'mock-e2e-key-placeholder',
      CUSTOM_AI_MODEL: 'mock-model-v1',
      ALLOWED_ORIGINS: 'chrome-extension://*,http://127.0.0.1:*',
    },
  });
  const { server: backendServer } = createApp({
    config: backendConfig,
    logger: (entry) => backendLogs.push(entry),
  });
  await new Promise((resolve) => backendServer.listen(0, '127.0.0.1', resolve));
  const backendPort = backendServer.address().port;
  const backendUrl = `http://127.0.0.1:${backendPort}`;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'waai-e2e-'));
  let context = null;

  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      executablePath,
      headless: false,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: [
        '--headless=new',
        '--enable-unsafe-extension-debugging',
        '--no-sandbox',
        '--disable-gpu',
      ],
      viewport: { width: 1280, height: 800 },
    });

    // 1. Load the built MV3 extension via official Browser CDP Extensions.loadUnpacked
    //    (supported on Chrome 137+ where --load-extension was deprecated on branded Chrome).
    let extId = null;
    try {
      const browserCdp = await context.browser().newBrowserCDPSession();
      const loaded = await browserCdp.send('Extensions.loadUnpacked', { path: DIST });
      extId = loaded?.id || null;
    } catch {
      // Fallback: if launched with Chromium / Chrome for Testing, read ID from service worker URL.
      let [existingSw] = context.serviceWorkers();
      if (!existingSw) {
        existingSw = await context.waitForEvent('serviceworker', { timeout: 10000 });
      }
      extId = new URL(existingSw.url()).host;
    }

    if (!extId) {
      throw new Error('Could not determine loaded extension ID.');
    }

    record(
      'MV3 Extension Load & Service Worker',
      'Built dist/ extension loads cleanly into real Chrome',
      `Extension loaded (id=${extId})`,
      Boolean(extId)
    );

    // 2. Test Settings page & live backend health check (also activates MV3 service worker)
    const settingsPage = await context.newPage();
    await settingsPage.goto(`chrome-extension://${extId}/extension/options/settings.html`);
    await settingsPage.waitForSelector('#backend-url-input', { timeout: 8000 });
    await settingsPage.fill('#backend-url-input', backendUrl);
    await settingsPage.click('#save-btn');
    await settingsPage.waitForSelector('#toast:not([hidden])');
    const toastText = await settingsPage.textContent('#toast');
    await settingsPage.click('#test-connection-btn');
    await settingsPage.waitForFunction(() => {
      const el = document.getElementById('connection-result');
      return el && el.dataset.state === 'ok';
    }, { timeout: 8000 });
    const connText = await settingsPage.textContent('#connection-result');
    await settingsPage.screenshot({ path: path.join(RESULTS_DIR, 'e2e-settings.png'), fullPage: true });
    record(
      'Settings Page Save & Backend Health',
      'Saves custom local backend URL and connects cleanly',
      `${toastText} | ${connText}`,
      toastText.includes('saved') && connText.includes('Connected')
    );

    // 3. Test Popup page
    const popupPage = await context.newPage();
    await popupPage.goto(`chrome-extension://${extId}/extension/popup/popup.html`);
    await popupPage.waitForFunction(() => {
      const el = document.getElementById('backend-status');
      return el && el.dataset.state === 'ok';
    }, { timeout: 8000 });
    const popupBackendState = await popupPage.textContent('#backend-status');
    await popupPage.screenshot({ path: path.join(RESULTS_DIR, 'e2e-popup.png') });
    record(
      'Popup Page Loads & Detects Backend',
      'Popup displays backend status ok and privacy controls',
      `Backend status badge="${popupBackendState}"`,
      popupBackendState.trim().length > 0
    );

    // 4. Intercept https://web.whatsapp.com/ with realistic mock DOM fixture
    //    (Zero connection to real WhatsApp servers!)
    const waPage = await context.newPage();
    await waPage.route('https://web.whatsapp.com/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: MOCK_HTML,
      });
    });

    await waPage.goto('https://web.whatsapp.com/', { waitUntil: 'domcontentloaded' });
    await waPage.waitForSelector('#wa-ai-formal-reply-host', { timeout: 10000 });

    const hostCount = await waPage.locator('#wa-ai-formal-reply-host').count();
    record(
      'WhatsApp Detection & Single Panel Injection',
      'Content script activates on web.whatsapp.com and injects panel exactly once',
      `Panel host count=${hostCount}`,
      hostCount === 1
    );

    // 5. Verify ZERO uploads before explicit Generate click
    await waPage.waitForTimeout(400);
    record(
      'Privacy: No Upload Before User Click',
      '0 AI requests sent on load before Generate is clicked',
      `AI request count=${mockProvider.getRequestCount()}`,
      mockProvider.getRequestCount() === 0
    );

    // Helper to access elements inside Shadow DOM
    const panelHost = waPage.locator('#wa-ai-formal-reply-host');
    const styleSelect = panelHost.locator('[data-role="style-select"]');
    const generateBtn = panelHost.locator('[data-action="generate"]');
    const editor = panelHost.locator('[data-role="reply-editor"]');
    const insertBtn = panelHost.locator('[data-action="insert"]');
    const themeBtn = panelHost.locator('[data-action="toggle-theme"]');
    const chatStatus = panelHost.locator('[data-role="chat-status"]');

    // 6. Select Highly Formal & click Generate Formal Reply
    await styleSelect.selectOption('highly_formal');
    await generateBtn.click();
    await waPage.waitForFunction(() => {
      const host = document.getElementById('wa-ai-formal-reply-host');
      const ed = host?.shadowRoot?.querySelector('[data-role="reply-editor"]');
      return ed && ed.value.trim().length > 0;
    }, { timeout: 10000 });

    const generated = await editor.inputValue();
    const sentPrompt = JSON.stringify(mockProvider.getLastBody());
    await waPage.screenshot({ path: path.join(RESULTS_DIR, 'e2e-floating-panel-dark.png') });
    record(
      'Message Extraction & AI Reply Generation',
      'Extracts Alice chat (excluding deleted/media/quotes) and returns Highly Formal reply',
      `Reply="${generated}"`,
      generated === MOCK_STYLE_REPLIES.highly_formal &&
        sentPrompt.includes('Can you send me the project update?') &&
        !sentPrompt.includes('This message was deleted') &&
        !sentPrompt.includes('Alice Johnson')
    );

    // 7. Edit generated reply, test Regenerate, Copy, & Light/Dark Theme toggle
    const regenBtn = panelHost.locator('[data-action="regenerate"]');
    const copyBtn = panelHost.locator('[data-action="copy"]');
    await regenBtn.click();
    await waPage.waitForFunction(() => {
      const host = document.getElementById('wa-ai-formal-reply-host');
      const loading = host?.shadowRoot?.querySelector('[data-role="loading"]');
      return loading && loading.hidden;
    }, { timeout: 8000 });

    const editedReply = `${generated} Thank you for your patience.`;
    await editor.fill(editedReply);
    await copyBtn.click();
    await themeBtn.click();
    await waPage.waitForTimeout(250);
    const themeAttr = await panelHost.getAttribute('data-theme');
    const copyBg = await copyBtn.evaluate((el) => getComputedStyle(el).backgroundColor);
    await waPage.screenshot({ path: path.join(RESULTS_DIR, 'e2e-floating-panel-light.png') });
    record(
      'Reply Editing, Regenerate, Copy & Theme Toggle',
      'Regenerate completes, reply accepts edits, copy runs, and light theme applies cleanly',
      `Theme="${themeAttr}", copyBg="${copyBg}", editedLen=${editedReply.length}`,
      themeAttr === 'light' && copyBg === 'rgb(237, 242, 240)'
    );

    // 8. Draft protection test (seed unsent draft -> click Insert -> verify confirmation -> Append -> Replace)
    const composer = waPage.locator('[data-testid="conversation-compose-box-input"]');
    await composer.focus();
    await composer.type('Existing draft:');
    await insertBtn.click();

    await waPage.waitForFunction(() => {
      const host = document.getElementById('wa-ai-formal-reply-host');
      const warn = host?.shadowRoot?.querySelector('[data-role="draft-confirm"]');
      return warn && !warn.hidden;
    }, { timeout: 5000 });

    const composerBeforeConfirm = await composer.innerText();
    await panelHost.locator('[data-action="confirm-append"]').click();
    const composerAfterAppend = await composer.innerText();

    record(
      'Draft Protection & Confirmed Append',
      'Existing draft triggers warning without overwrite, then appends when confirmed',
      `Before="${composerBeforeConfirm.trim()}" | After="${composerAfterAppend.trim().slice(0, 60)}..."`,
      composerBeforeConfirm.includes('Existing draft:') &&
        composerAfterAppend.includes('Existing draft:') &&
        composerAfterAppend.includes('Thank you for your patience.')
    );

    // Test confirmed replace
    await insertBtn.click();
    await panelHost.locator('[data-action="confirm-replace"]').click();
    const composerAfterReplace = await composer.innerText();
    record(
      'Confirmed Draft Replace & Zero Auto-Send',
      'Replaces draft after explicit click and never sends message',
      `Composer="${composerAfterReplace.trim()}", sendClicks=${await waPage.evaluate(() => window.__waSendClickCount)}`,
      composerAfterReplace.trim() === editedReply &&
        (await waPage.evaluate(() => window.__waSendClickCount)) === 0 &&
        (await waPage.evaluate(() => window.__waEnterKeyCount)) === 0
    );

    // 9. Conversation switching clears stale reply & updates active chat status
    await waPage.click('#chat-bob');
    await waPage.waitForFunction(() => {
      const host = document.getElementById('wa-ai-formal-reply-host');
      const status = host?.shadowRoot?.querySelector('[data-role="chat-status"]');
      const ed = host?.shadowRoot?.querySelector('[data-role="reply-editor"]');
      return status && status.textContent.includes('Bob') && ed && ed.value === '';
    }, { timeout: 5000 });

    const bobStatus = await chatStatus.textContent();
    record(
      'Conversation Switching Detection',
      'Switching to Bob clears Alice reply and updates active chat status',
      `Status="${bobStatus}"`,
      bobStatus.includes('Bob') && (await editor.inputValue()) === ''
    );

    // 9b. One-click Generate & Send (opt-in, direct chats only; skips group chats)
    const autoSendToggle = panelHost.locator('[data-role="autosend-toggle"]');
    await autoSendToggle.check();
    const generateBtnLabel = await generateBtn.textContent();
    // Clear composer before one-click send on Bob (direct @c.us chat)
    await composer.evaluate((el) => { el.innerHTML = ''; });
    await generateBtn.click();
    await waPage.waitForFunction(() => window.__waSendClickCount === 1, { timeout: 10000 });
    const afterDirectSendClicks = await waPage.evaluate(() => window.__waSendClickCount);

    // Switch to Group chat (@g.us) -> must generate draft cleanly and NOT auto-send
    await waPage.click('#chat-group');
    await waPage.waitForFunction(() => {
      const host = document.getElementById('wa-ai-formal-reply-host');
      const status = host?.shadowRoot?.querySelector('[data-role="chat-status"]');
      return status && status.textContent.includes('Engineering Team');
    }, { timeout: 5000 });
    await composer.evaluate((el) => { el.innerHTML = ''; });
    await generateBtn.click();
    await waPage.waitForFunction(() => {
      const host = document.getElementById('wa-ai-formal-reply-host');
      const status = host?.shadowRoot?.querySelector('[data-role="status"]');
      return status && status.textContent.includes('Group chat detected');
    }, { timeout: 10000 });
    const afterGroupSendClicks = await waPage.evaluate(() => window.__waSendClickCount);
    await autoSendToggle.uncheck();

    record(
      'One-Click Generate & Send (Direct Only)',
      'When opted in, direct chat sends once and group chat skips auto-send',
      `btn="${generateBtnLabel}", directClicks=${afterDirectSendClicks}, groupClicks=${afterGroupSendClicks}`,
      generateBtnLabel === 'Generate & Send' && afterDirectSendClicks === 1 && afterGroupSendClicks === 1
    );

    // 10. Gmail E2E verification via mocked https://mail.google.com/** route
    const gmailPage = await context.newPage();
    await gmailPage.route('https://mail.google.com/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: GMAIL_MOCK_HTML,
      });
    });

    const reqCountBeforeGmail = mockProvider.getRequestCount();
    await gmailPage.goto('https://mail.google.com/mail/u/0/#inbox/thread1001', { waitUntil: 'domcontentloaded' });
    await gmailPage.waitForSelector('#wa-ai-formal-reply-host', { timeout: 10000 });
    await gmailPage.waitForTimeout(300);

    const gmailHost = gmailPage.locator('#wa-ai-formal-reply-host');
    const gmailHostCount = await gmailHost.count();
    const gmailNoPreUpload = mockProvider.getRequestCount() === reqCountBeforeGmail;
    await gmailHost.locator('[data-action="generate"]').click();
    await gmailPage.waitForFunction(() => {
      const host = document.getElementById('wa-ai-formal-reply-host');
      const ed = host?.shadowRoot?.querySelector('[data-role="reply-editor"]');
      return ed && ed.value.trim().length > 0;
    }, { timeout: 10000 });

    const gmailSentPayload = JSON.stringify(mockProvider.getLastBody());
    await gmailHost.locator('[data-action="insert"]').click();
    await gmailPage.waitForTimeout(150);
    const gmailComposerText = await gmailPage.locator('[aria-label="Message Body"]').innerText();
    const gmailSendClicks = await gmailPage.evaluate(() => window.__gmailSendClicks);
    const gmailEnterCount = await gmailPage.evaluate(() => window.__gmailEnterCount);
    await gmailPage.click('#switch-thread-btn');
    await gmailPage.waitForFunction(() => {
      const host = document.getElementById('wa-ai-formal-reply-host');
      const status = host?.shadowRoot?.querySelector('[data-role="chat-status"]');
      const ed = host?.shadowRoot?.querySelector('[data-role="reply-editor"]');
      return status && status.textContent.includes('Invoice Follow-up') && ed && ed.value === '';
    }, { timeout: 5000 });

    await gmailPage.screenshot({ path: path.join(RESULTS_DIR, 'e2e-gmail-dark.png') });
    record(
      'Gmail Thread Extraction, Reply Insert & Switch',
      'Panel injects once on mail.google.com, reads thread on click only, inserts once with 0 sends/Enters, and resets on thread switch',
      `hostCount=${gmailHostCount}, noPreUpload=${gmailNoPreUpload}, sendClicks=${gmailSendClicks}, enterCount=${gmailEnterCount}, hasSubject=${gmailSentPayload.includes('Q4 Project Review Meeting')}`,
      gmailHostCount === 1 &&
        gmailNoPreUpload &&
        gmailSentPayload.includes('Q4 Project Review Meeting') &&
        !gmailSentPayload.includes('old quoted email trail') &&
        gmailComposerText.trim().length > 0 &&
        gmailSendClicks === 0 &&
        gmailEnterCount === 0
    );

    // 11. Verify backend logs never recorded conversation text
    const logText = JSON.stringify(backendLogs);
    const leaked = logText.includes('Can you send me the project update') || logText.includes('Alice') || logText.includes('Certainly');
    record(
      'Backend Log Privacy Verification',
      'Backend logs contain operational metadata only, zero message content',
      `Entries=${backendLogs.length}, leaked=${leaked}`,
      !leaked
    );

    const failed = report.filter((r) => r.status === 'FAIL');
    console.log('\n=== E2E TEST REPORT SUMMARY ===');
    console.log(`Total: ${report.length} | Passed: ${report.length - failed.length} | Failed: ${failed.length}`);
    fs.writeFileSync(path.join(RESULTS_DIR, 'e2e-report.json'), JSON.stringify(report, null, 2));

    if (failed.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    if (context) await context.close();
    await new Promise((resolve) => backendServer.close(resolve));
    await new Promise((resolve) => mockProvider.server.close(resolve));
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('E2E runner failed:', err);
  process.exit(1);
});
