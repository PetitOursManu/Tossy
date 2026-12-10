// Génère les icônes de Tossy (SVG + PNG) sans dépendance : une balle lancée
// en arc pointillé sur un fond corail. Lancer : npm run icons
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
fs.mkdirSync(OUT, { recursive: true });

const C1 = [0xff, 0x8a, 0x3d];
const C2 = [0xff, 0x4f, 0x6d];
const BALL = { x: 0.67, y: 0.35, r: 0.135 };
// Arc pointillé (courbe de Bézier quadratique) qui mène à la balle.
const P0 = [0.2, 0.8], P1 = [0.22, 0.36], P2 = [0.5, 0.33];
const DOTS = Array.from({ length: 5 }, (_, k) => {
  const t = k / 4.6;
  const x = (1 - t) ** 2 * P0[0] + 2 * (1 - t) * t * P1[0] + t * t * P2[0];
  const y = (1 - t) ** 2 * P0[1] + 2 * (1 - t) * t * P1[1] + t * t * P2[1];
  return { x, y, r: 0.026 + 0.014 * (k / 4), a: 0.5 + 0.4 * (k / 4) };
});

function shapes(scale) {
  // scale < 1 : contenu réduit autour du centre (zone sûre des icônes « maskable »)
  const tr = (v) => 0.5 + (v - 0.5) * scale;
  return [
    ...DOTS.map((d) => ({ x: tr(d.x), y: tr(d.y), r: d.r * scale, a: d.a })),
    { x: tr(BALL.x), y: tr(BALL.y), r: BALL.r * scale, a: 1 },
  ];
}

function svg() {
  const circles = shapes(1).map((s) => `<circle cx="${(s.x * 512).toFixed(1)}" cy="${(s.y * 512).toFixed(1)}" r="${(s.r * 512).toFixed(1)}" fill="#fff"${s.a < 1 ? ` fill-opacity="${s.a.toFixed(2)}"` : ''}/>`).join('\n  ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8a3d"/><stop offset="1" stop-color="#ff4f6d"/></linearGradient></defs>
  <rect width="512" height="512" rx="113" fill="url(#g)"/>
  ${circles}
</svg>
`;
}

function raster(size, { rounded, scale }) {
  const px = Buffer.alloc(size * size * 4);
  const SS = 4;
  const R = 0.22;
  const list = shapes(scale);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = (x + (sx + 0.5) / SS) / size;
          const v = (y + (sy + 0.5) / SS) / size;
          if (rounded) {
            const dx = Math.max(Math.abs(u - 0.5) - (0.5 - R), 0);
            const dy = Math.max(Math.abs(v - 0.5) - (0.5 - R), 0);
            if (dx * dx + dy * dy > R * R) continue;
          }
          const t = (u + v) / 2;
          let cr = C1[0] + (C2[0] - C1[0]) * t;
          let cg = C1[1] + (C2[1] - C1[1]) * t;
          let cb = C1[2] + (C2[2] - C1[2]) * t;
          for (const s of list) {
            if ((u - s.x) ** 2 + (v - s.y) ** 2 <= s.r * s.r) {
              cr += (255 - cr) * s.a; cg += (255 - cg) * s.a; cb += (255 - cb) * s.a;
            }
          }
          r += cr; g += cg; b += cb; a += 255;
        }
      }
      const n = SS * SS;
      const i = (y * size + x) * 4;
      const cov = a / 255;
      px[i] = cov ? Math.round(r / cov) : 0;
      px[i + 1] = cov ? Math.round(g / cov) : 0;
      px[i + 2] = cov ? Math.round(b / cov) : 0;
      px[i + 3] = Math.round(a / n);
    }
  }
  return png(size, size, px);
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

fs.writeFileSync(path.join(OUT, 'icon.svg'), svg());
fs.writeFileSync(path.join(OUT, 'icon-192.png'), raster(192, { rounded: true, scale: 1 }));
fs.writeFileSync(path.join(OUT, 'icon-512.png'), raster(512, { rounded: true, scale: 1 }));
fs.writeFileSync(path.join(OUT, 'icon-maskable-512.png'), raster(512, { rounded: false, scale: 0.78 }));
console.log('Icônes générées dans', OUT);
