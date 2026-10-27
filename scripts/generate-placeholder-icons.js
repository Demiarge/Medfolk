// Placeholder icon and splash PNGs (a plain pill) until there's a real icon.
// Usage: node scripts/generate-placeholder-icons.js
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const INK_LIGHT = [0x17, 0x17, 0x17]; // primary
const INK_DARK = [0xed, 0xed, 0xed]; // primary-dark
const WHITE = [0xff, 0xff, 0xff]; // background
const NOTIFY_WHITE = [0xff, 0xff, 0xff]; // Android tints small icons; only alpha matters

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(size, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Anti-aliased coverage (0..1) of a diagonal capsule with a gap in the middle.
// scale = capsule length as a fraction of the canvas.
function pillCoverage(px, py, size, scale) {
  const c = size / 2;
  const half = (size * scale) / 2;
  const r = half * 0.36;
  const reach = half - r;
  const ux = Math.SQRT1_2;
  const uy = -Math.SQRT1_2;
  const dx = px - c;
  const dy = py - c;
  const along = dx * ux + dy * uy;
  const clamped = Math.max(-reach, Math.min(reach, along));
  const qx = dx - clamped * ux;
  const qy = dy - clamped * uy;
  const dist = Math.hypot(qx, qy) - r;
  const body = Math.max(0, Math.min(1, 0.5 - dist));
  const gapHalf = Math.max(1, size * 0.012);
  const gap = Math.max(0, Math.min(1, Math.abs(along) - gapHalf + 0.5));
  return body * gap;
}

function render(size, { scale, ink, background }) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = pillCoverage(x + 0.5, y + 0.5, size, scale);
      const i = (y * size + x) * 4;
      if (background) {
        for (let k = 0; k < 3; k++) {
          rgba[i + k] = Math.round(ink[k] * a + background[k] * (1 - a));
        }
        rgba[i + 3] = 255;
      } else {
        rgba[i] = ink[0];
        rgba[i + 1] = ink[1];
        rgba[i + 2] = ink[2];
        rgba[i + 3] = Math.round(a * 255);
      }
    }
  }
  return encodePng(size, rgba);
}

const out = path.join(__dirname, '..', 'assets', 'images');
const files = {
  'icon.png': render(1024, { scale: 0.62, ink: INK_LIGHT, background: WHITE }),
  // adaptive foreground has to stay inside the 66/108 safe zone
  'android-icon-foreground.png': render(1024, { scale: 0.5, ink: INK_LIGHT }),
  'android-icon-monochrome.png': render(1024, { scale: 0.5, ink: INK_LIGHT }),
  'splash-icon.png': render(512, { scale: 0.8, ink: INK_LIGHT }),
  'splash-icon-dark.png': render(512, { scale: 0.8, ink: INK_DARK }),
  'notification-icon.png': render(96, { scale: 0.8, ink: NOTIFY_WHITE }),
};

for (const [name, png] of Object.entries(files)) {
  fs.writeFileSync(path.join(out, name), png);
  console.log(`wrote assets/images/${name} (${png.length} bytes)`);
}
