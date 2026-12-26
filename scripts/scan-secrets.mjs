import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SECRET_PATTERNS = [
  { name: 'OpenAI API key', regex: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { name: 'OpenAI project key', regex: /\bsk-proj-[A-Za-z0-9_-]{20,}\b/g },
  { name: 'Anthropic API key', regex: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { name: 'Google AI / Gemini API key', regex: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { name: 'GitHub PAT', regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { name: 'AWS Access Key', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'Private key block', regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g },
  { name: 'Hardcoded Bearer token', regex: /Authorization["']?\s*[:=]\s*["']Bearer\s+[A-Za-z0-9._-]{24,}["']/gi },
];

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'playwright-report', 'test-results']);
const IGNORE_FILES = new Set(['scan-secrets.mjs', 'security.test.js']);
const TEXT_EXTS = new Set([
  '.js', '.mjs', '.cjs', '.json', '.html', '.css', '.md', '.txt',
  '.yml', '.yaml', '.example', '.sh', '.ps1', '.bat', '.toml', '.xml',
]);

function isLocalEnvFile(fileName) {
  return fileName === '.env' || (fileName.startsWith('.env.') && fileName !== '.env.example');
}

function listFiles(rootDir) {
  const results = [];
  if (!fs.existsSync(rootDir)) return results;
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFiles(full));
    } else if (entry.isFile()) {
      if (IGNORE_FILES.has(entry.name)) continue;
      // Skip local untracked .env files during full workspace scans; --staged still blocks them.
      if (isLocalEnvFile(entry.name)) continue;
      if (
        TEXT_EXTS.has(path.extname(entry.name).toLowerCase()) ||
        entry.name === 'Dockerfile' ||
        entry.name.startsWith('Dockerfile.') ||
        entry.name === '.env.example'
      ) {
        results.push(full);
      }
    }
  }
  return results;
}

function getStagedFiles() {
  const out = execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR'], { encoding: 'utf8' });
  return out
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const args = process.argv.slice(2);
const stagedOnly = args.includes('--staged');
const targetArg = args.find((a) => !a.startsWith('--'));
const files = stagedOnly
  ? getStagedFiles()
  : targetArg
    ? listFiles(path.resolve(targetArg))
    : listFiles(process.cwd());

const findings = [];

for (const filePath of files) {
  const base = path.basename(filePath);
  if (isLocalEnvFile(base) && stagedOnly) {
    findings.push({ file: filePath, rule: 'Staged .env file forbidden', line: 0 });
    continue;
  }
  if (!fs.existsSync(filePath) || IGNORE_FILES.has(base)) continue;
  const stat = fs.statSync(filePath);
  if (stat.size > 2 * 1024 * 1024) continue;

  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  for (const rule of SECRET_PATTERNS) {
    rule.regex.lastIndex = 0;
    for (let i = 0; i < lines.length; i++) {
      rule.regex.lastIndex = 0;
      if (rule.regex.test(lines[i])) {
        findings.push({ file: path.relative(process.cwd(), filePath), rule: rule.name, line: i + 1 });
      }
    }
  }
}

if (findings.length > 0) {
  console.error('Secret scan FAILED:');
  for (const f of findings) {
    console.error(`  - ${f.file}${f.line ? `:${f.line}` : ''} [${f.rule}]`);
  }
  process.exit(1);
}

console.log(`Secret scan passed (${files.length} file${files.length === 1 ? '' : 's'} checked${stagedOnly ? ', staged only' : ''}).`);
