import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const SERVER_SCRIPT = path.join(ROOT, 'backend', 'server.js');
const NODE_BIN = process.execPath;
const APP_ID = 'com.whatsapp-ai-formal-reply.backend';
const WIN_VBS_NAME = 'WhatsAppAIFormalReplyBackend.vbs';

function getPortFromEnv() {
  for (const envPath of [path.join(ROOT, 'backend', '.env'), path.join(ROOT, '.env')]) {
    if (!fs.existsSync(envPath)) continue;
    const match = fs.readFileSync(envPath, 'utf8').match(/^PORT\s*=\s*(\d+)/m);
    if (match) return Number(match[1]);
  }
  return Number(process.env.PORT) || 8787;
}

function getStartupTarget() {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', WIN_VBS_NAME);
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'LaunchAgents', `${APP_ID}.plist`);
  }
  return path.join(os.homedir(), '.config', 'systemd', 'user', 'whatsapp-ai-formal-reply-backend.service');
}

function escapeVbs(str) {
  return String(str).replace(/"/g, '""');
}

function buildWindowsVbs() {
  const cmd = `"${NODE_BIN}" "${SERVER_SCRIPT}"`;
  return [
    'Set WshShell = CreateObject("WScript.Shell")',
    `WshShell.CurrentDirectory = "${escapeVbs(ROOT)}"`,
    `WshShell.Run "${escapeVbs(cmd)}", 0, False`,
    '',
  ].join('\r\n');
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildMacPlist() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${escapeXml(APP_ID)}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${escapeXml(NODE_BIN)}</string>
    <string>${escapeXml(SERVER_SCRIPT)}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${escapeXml(ROOT)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
</dict>
</plist>
`;
}

function buildSystemdUnit() {
  return `[Unit]
Description=WhatsApp AI Formal Reply Backend
After=network.target

[Service]
Type=simple
WorkingDirectory=${ROOT}
ExecStart="${NODE_BIN}" "${SERVER_SCRIPT}"
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
`;
}

async function checkHealth(port) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: controller.signal });
    if (!res.ok) return { running: false };
    const data = await res.json();
    return { running: true, provider: data.provider, model: data.model, configured: Boolean(data.configured) };
  } catch {
    return { running: false };
  } finally {
    clearTimeout(timer);
  }
}

async function startDetachedIfNeeded(port) {
  const health = await checkHealth(port);
  if (health.running) {
    console.log(`Backend is already running on http://127.0.0.1:${port} (provider=${health.provider}, model=${health.model}).`);
    return;
  }
  const child = spawn(NODE_BIN, [SERVER_SCRIPT], {
    cwd: ROOT,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
  await new Promise((resolve) => setTimeout(resolve, 900));
  const after = await checkHealth(port);
  if (after.running) {
    console.log(`Started backend silently in background (http://127.0.0.1:${port}, provider=${after.provider}, model=${after.model}, configured=${after.configured}).`);
  } else {
    console.log(`Launched backend process in background. Verify shortly with: npm run autostart:status`);
  }
}

async function install() {
  const target = getStartupTarget();
  const port = getPortFromEnv();
  fs.mkdirSync(path.dirname(target), { recursive: true });

  if (process.platform === 'win32') {
    fs.writeFileSync(target, buildWindowsVbs(), 'utf8');
    console.log(`Installed Windows silent auto-start launcher:\n  ${target}`);
    await startDetachedIfNeeded(port);
    return;
  }

  if (process.platform === 'darwin') {
    fs.writeFileSync(target, buildMacPlist(), 'utf8');
    try { execFileSync('launchctl', ['unload', target], { stdio: 'ignore' }); } catch {}
    execFileSync('launchctl', ['load', '-w', target], { stdio: 'inherit' });
    console.log(`Installed macOS LaunchAgent:\n  ${target}`);
    return;
  }

  fs.writeFileSync(target, buildSystemdUnit(), 'utf8');
  execFileSync('systemctl', ['--user', 'daemon-reload'], { stdio: 'inherit' });
  execFileSync('systemctl', ['--user', 'enable', '--now', 'whatsapp-ai-formal-reply-backend.service'], { stdio: 'inherit' });
  console.log(`Installed Linux systemd user service:\n  ${target}`);
}

function uninstall() {
  const target = getStartupTarget();
  if (process.platform === 'darwin' && fs.existsSync(target)) {
    try { execFileSync('launchctl', ['unload', target], { stdio: 'ignore' }); } catch {}
  } else if (process.platform === 'linux' && fs.existsSync(target)) {
    try { execFileSync('systemctl', ['--user', 'disable', '--now', 'whatsapp-ai-formal-reply-backend.service'], { stdio: 'ignore' }); } catch {}
  }

  if (fs.existsSync(target)) {
    fs.unlinkSync(target);
    console.log(`Removed auto-start entry:\n  ${target}`);
  } else {
    console.log(`No auto-start entry found at:\n  ${target}`);
  }
}

async function status() {
  const target = getStartupTarget();
  const port = getPortFromEnv();
  const installed = fs.existsSync(target);
  const health = await checkHealth(port);
  console.log(`Auto-start installed: ${installed ? 'YES' : 'NO'} (${target})`);
  if (health.running) {
    console.log(`Backend running: YES (http://127.0.0.1:${port}, provider=${health.provider}, model=${health.model}, configured=${health.configured})`);
  } else {
    console.log(`Backend running: NO (http://127.0.0.1:${port})`);
  }
}

const cmd = process.argv[2] || 'status';
if (cmd === 'install') {
  await install();
} else if (cmd === 'uninstall') {
  uninstall();
} else if (cmd === 'status') {
  await status();
} else {
  console.error('Usage: node scripts/autostart.mjs <install|uninstall|status>');
  process.exit(1);
}
