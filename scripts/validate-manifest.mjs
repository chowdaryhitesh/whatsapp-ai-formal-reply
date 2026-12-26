import fs from 'node:fs';
import path from 'node:path';

const targetDir = path.resolve(process.argv[2] || '.');
const manifestPath = path.join(targetDir, 'manifest.json');

const errors = [];
const warnings = [];

function checkFileExists(relPath, label) {
  if (!relPath || typeof relPath !== 'string') {
    errors.push(`${label} must be a non-empty path string.`);
    return;
  }
  const full = path.join(targetDir, relPath);
  if (!fs.existsSync(full)) {
    errors.push(`Missing file referenced by ${label}: ${relPath}`);
  }
}

if (!fs.existsSync(manifestPath)) {
  console.error(`manifest.json not found at ${manifestPath}`);
  process.exit(1);
}

let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
} catch (err) {
  console.error(`Invalid JSON in manifest.json: ${err.message}`);
  process.exit(1);
}

if (manifest.manifest_version !== 3) {
  errors.push(`manifest_version must be 3 (got ${manifest.manifest_version}).`);
}
if (!manifest.name || typeof manifest.name !== 'string') {
  errors.push('manifest.name is required.');
}
if (!manifest.version || !/^\d+\.\d+\.\d+(\.\d+)?$/.test(manifest.version)) {
  errors.push(`manifest.version must be valid Chrome version format (got ${manifest.version}).`);
}
if (!manifest.description || typeof manifest.description !== 'string') {
  errors.push('manifest.description is required.');
}

// Least-privilege permission checks
const forbiddenPerms = new Set(['tabs', 'history', 'cookies', 'webRequest', 'webRequestBlocking', 'browsingData', 'clipboardRead', 'bookmarks', 'management']);
for (const perm of manifest.permissions || []) {
  if (forbiddenPerms.has(perm)) {
    errors.push(`Over-privileged permission disallowed by project security policy: ${perm}`);
  }
}
for (const host of manifest.host_permissions || []) {
  if (host === '<all_urls>' || host === '*://*/*' || host === 'https://*/*' || host === 'http://*/*') {
    errors.push(`Broad host_permission disallowed by project security policy: ${host}`);
  }
}
for (const host of manifest.optional_host_permissions || []) {
  if (host === '<all_urls>' || host === '*://*/*' || host === 'http://*/*') {
    errors.push(`Broad or insecure optional_host_permission disallowed by project security policy: ${host}`);
  }
}

// Verify background service worker
if (manifest.background?.service_worker) {
  checkFileExists(manifest.background.service_worker, 'background.service_worker');
} else {
  errors.push('background.service_worker is required for MV3.');
}

// Verify action popup and icons
if (manifest.action?.default_popup) {
  checkFileExists(manifest.action.default_popup, 'action.default_popup');
}
for (const [size, iconPath] of Object.entries(manifest.action?.default_icon || {})) {
  checkFileExists(iconPath, `action.default_icon.${size}`);
}
for (const [size, iconPath] of Object.entries(manifest.icons || {})) {
  checkFileExists(iconPath, `icons.${size}`);
}

// Verify options page
if (manifest.options_ui?.page) {
  checkFileExists(manifest.options_ui.page, 'options_ui.page');
} else if (manifest.options_page) {
  checkFileExists(manifest.options_page, 'options_page');
}

// Verify content scripts
if (!Array.isArray(manifest.content_scripts) || manifest.content_scripts.length === 0) {
  errors.push('At least one content_scripts entry is required.');
} else {
  for (let i = 0; i < manifest.content_scripts.length; i++) {
    const cs = manifest.content_scripts[i];
    if (!Array.isArray(cs.matches) || cs.matches.length === 0) {
      errors.push(`content_scripts[${i}].matches must be non-empty.`);
    }
    for (const jsFile of cs.js || []) {
      checkFileExists(jsFile, `content_scripts[${i}].js`);
    }
    for (const cssFile of cs.css || []) {
      checkFileExists(cssFile, `content_scripts[${i}].css`);
    }
  }
}

// Verify CSP
const csp = manifest.content_security_policy?.extension_pages || '';
if (!csp.includes("script-src 'self'")) {
  warnings.push("content_security_policy.extension_pages should include script-src 'self'.");
}
if (csp.includes('unsafe-eval') || csp.includes('unsafe-inline')) {
  errors.push('content_security_policy.extension_pages must not allow unsafe-eval or unsafe-inline.');
}

if (warnings.length > 0) {
  for (const w of warnings) console.warn(`Warning: ${w}`);
}

if (errors.length > 0) {
  console.error(`Manifest validation FAILED for ${manifestPath}:`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(`Manifest validation passed for ${manifest.name} v${manifest.version} (${path.relative(process.cwd(), manifestPath) || 'manifest.json'}).`);
