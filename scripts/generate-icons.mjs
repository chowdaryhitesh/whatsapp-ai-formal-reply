import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ASSETS_DIR = path.resolve('extension/assets');
const PWA_ICONS_DIR = path.resolve('backend/public/icons');
const SIZES = [16, 32, 48, 128];
const PWA_SIZES = [192, 512];

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function drawRoundedRectAlpha(x, y, w, h, r) {
  const cx = Math.max(r, Math.min(w - r, x));
  const cy = Math.max(r, Math.min(h - r, y));
  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.hypot(dx, dy);
  return Math.max(0, Math.min(1, r + 0.6 - dist));
}

function blend(dst, r, g, b, a) {
  const srcA = Math.max(0, Math.min(1, a));
  const inv = 1 - srcA;
  dst[0] = Math.round(r * srcA + dst[0] * inv);
  dst[1] = Math.round(g * srcA + dst[1] * inv);
  dst[2] = Math.round(b * srcA + dst[2] * inv);
  dst[3] = Math.round(Math.min(1, srcA + dst[3] / 255 * inv) * 255);
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4, 0);
  const pad = size * 0.04;
  const radius = size * 0.24;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const idx = (y * size + x) * 4;
      const col = [0, 0, 0, 0];

      // Background rounded square with deep emerald-to-teal gradient
      const bgA = drawRoundedRectAlpha(px - pad, py - pad, size - pad * 2, size - pad * 2, radius);
      if (bgA > 0) {
        const t = (x + y) / (2 * size);
        const r = Math.round(11 + t * 8);
        const g = Math.round(122 + t * 56);
        const b = Math.round(92 + t * 34);
        blend(col, r, g, b, bgA);
      }

      // Speech bubble body
      const bx = px / size;
      const by = py / size;
      const bubbleDx = (bx - 0.49) / 0.29;
      const bubbleDy = (by - 0.47) / 0.24;
      const bubbleDist = Math.hypot(bubbleDx, bubbleDy);
      const bubbleA = Math.max(0, Math.min(1, (1 - bubbleDist) * size * 0.22));
      if (bubbleA > 0) {
        blend(col, 255, 255, 255, bubbleA * 0.96);
      }

      // Speech bubble tail (bottom-left triangle)
      if (bx >= 0.24 && bx <= 0.42 && by >= 0.58 && by <= 0.77) {
        const normX = (bx - 0.25) / 0.16;
        const normY = (by - 0.59) / 0.16;
        if (normY <= 1 - normX * 0.65 && normX >= normY * 0.35 - 0.15) {
          blend(col, 255, 255, 255, 0.96);
        }
      }

      // Three subtle lines inside bubble representing formal text
      const lineSpecs = [
        { y0: 0.40, x1: 0.64 },
        { y0: 0.48, x1: 0.59 },
        { y0: 0.56, x1: 0.50 },
      ];
      for (const spec of lineSpecs) {
        if (bx >= 0.34 && bx <= spec.x1 && Math.abs(by - spec.y0) <= 0.022) {
          blend(col, 13, 128, 96, 0.9);
        }
      }

      // Gold/mint 4-point sparkle accent (top right) for AI cue
      const sx = Math.abs(bx - 0.74);
      const sy = Math.abs(by - 0.25);
      const sparkle = (sx + sy) < 0.12 && (sx * sy < 0.0014 || sx + sy < 0.045);
      if (sparkle) {
        blend(col, 217, 255, 198, 1);
      }

      rgba[idx] = col[0];
      rgba[idx + 1] = col[1];
      rgba[idx + 2] = col[2];
      rgba[idx + 3] = col[3];
    }
  }

  return encodePng(size, size, rgba);
}

fs.mkdirSync(ASSETS_DIR, { recursive: true });
for (const size of SIZES) {
  const outPath = path.join(ASSETS_DIR, `icon-${size}.png`);
  fs.writeFileSync(outPath, renderIcon(size));
  console.log(`Generated ${outPath}`);
}

fs.mkdirSync(PWA_ICONS_DIR, { recursive: true });
for (const size of PWA_SIZES) {
  const outPath = path.join(PWA_ICONS_DIR, `icon-${size}.png`);
  fs.writeFileSync(outPath, renderIcon(size));
  console.log(`Generated ${outPath}`);
}
