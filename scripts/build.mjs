import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const DIST = path.join(ROOT, 'dist');

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function collectFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function runBuild() {
  // Ensure icons exist before copying
  const icon128 = path.join(ROOT, 'extension', 'assets', 'icon-128.png');
  if (!fs.existsSync(icon128)) {
    execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'generate-icons.mjs')], { stdio: 'inherit' });
  }

  // Validate source manifest first
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'validate-manifest.mjs'), ROOT], { stdio: 'inherit' });

  // Clean and recreate dist/
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  // Copy manifest.json and extension/ ONLY (never backend/ or .env!)
  fs.copyFileSync(path.join(ROOT, 'manifest.json'), path.join(DIST, 'manifest.json'));
  copyDir(path.join(ROOT, 'extension'), path.join(DIST, 'extension'));

  // Syntax-check every JS file in dist/
  const jsFiles = collectFiles(DIST).filter((f) => f.endsWith('.js'));
  for (const jsFile of jsFiles) {
    execFileSync(process.execPath, ['--check', jsFile], { stdio: 'inherit' });
  }

  // Validate built manifest and verify dist/ contains no secrets or backend files
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'validate-manifest.mjs'), DIST], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'scan-secrets.mjs'), DIST], { stdio: 'inherit' });

  const allDistFiles = collectFiles(DIST);
  const totalBytes = allDistFiles.reduce((acc, f) => acc + fs.statSync(f).size, 0);
  console.log(`Build succeeded: dist/ (${allDistFiles.length} files, ${(totalBytes / 1024).toFixed(1)} KB).`);
}

runBuild();
