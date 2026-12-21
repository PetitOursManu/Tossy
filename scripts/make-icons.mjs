// Génère les icônes de l'appli à partir du logo source (assets/logo-source.webp).
// Usage : npm run icons   (sharp est une dépendance de développement)
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../assets/logo-source.webp', import.meta.url));
const OUT = fileURLToPath(new URL('../public/icons/', import.meta.url));

// Logo nettoyé : l'intérieur devient parfaitement opaque, les coins restent transparents.
async function cleanLogo() {
  const { data, info } = await sharp(SRC).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 3; i < data.length; i += 4) if (data[i] > 235) data[i] = 255;
  return { data, info };
}

// Couleur du dégradé, lue juste à l'intérieur des coins arrondis.
function sample(data, info, x, y) {
  const i = (y * info.width + x) * 4;
  return [data[i], data[i + 1], data[i + 2]];
}

// Fond plein (sans coins) au dégradé du logo, pour les icônes « maskable » et Apple.
function gradient(size, c) {
  const buf = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / (size - 1), v = y / (size - 1), i = (y * size + x) * 3;
    for (let k = 0; k < 3; k++) {
      const top = c.tl[k] * (1 - u) + c.tr[k] * u, bot = c.bl[k] * (1 - u) + c.br[k] * u;
      buf[i + k] = Math.round(top * (1 - v) + bot * v);
    }
  }
  return sharp(buf, { raw: { width: size, height: size, channels: 3 } });
}

// Le dessin blanc seul, sur fond transparent : l'opacité vient
// de la « blancheur » de chaque pixel (le fond dégradé n'a jamais ses trois canaux hauts).
function whiteMark(logo) {
  const { data, info } = logo;
  const out = Buffer.alloc(info.width * info.height * 4);
  for (let p = 0; p < info.width * info.height; p++) {
    const i = p * 4, min = Math.min(data[i], data[i + 1], data[i + 2]);
    const a = Math.max(0, Math.min(1, (min - 130) / (245 - 130))) * (data[i + 3] / 255);
    out[i] = out[i + 1] = out[i + 2] = 255; out[i + 3] = Math.round(a * 255);
  }
  return { data: out, info };
}

// Icône pleine (sans coins arrondis) : dégradé + dessin blanc réduit à `scale`,
// pour rester dans la zone sûre des icônes « maskable » d'Android.
async function fullBleed(mark, colors, size, scale) {
  const inner = Math.round(size * scale);
  const scaled = await sharp(mark.data, { raw: mark.info }).resize(inner, inner).png().toBuffer();
  const off = Math.round((size - inner) / 2);
  return gradient(size, colors).composite([{ input: scaled, left: off, top: off }]).png();
}

await mkdir(OUT, { recursive: true });
const logo = await cleanLogo();
const m = Math.round(logo.info.width * 0.07), w = logo.info.width - 1 - m;
const colors = {
  tl: sample(logo.data, logo.info, m, m), tr: sample(logo.data, logo.info, w, m),
  bl: sample(logo.data, logo.info, m, w), br: sample(logo.data, logo.info, w, w),
};
const raw = () => sharp(logo.data, { raw: logo.info });

await raw().resize(512, 512).png().toFile(OUT + 'icon-512.png');
await raw().resize(192, 192).png().toFile(OUT + 'icon-192.png');
await raw().resize(64, 64).png().toFile(OUT + 'favicon-64.png');
const mark = whiteMark(logo);
await (await fullBleed(mark, colors, 512, 0.84)).toFile(OUT + 'icon-maskable-512.png');
await (await fullBleed(mark, colors, 180, 1)).toFile(OUT + 'apple-touch-180.png');
console.log('Icônes générées dans', OUT);

// Dessin blanc recadré sur ses bords (petites icônes : notification, premier plan de l'icône Android).
function cropMark(mark) {
  const { data, info } = mark;
  let x0 = info.width, y0 = info.height, x1 = 0, y1 = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    if (data[(y * info.width + x) * 4 + 3] > 20) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  const side = Math.max(x1 - x0, y1 - y0) + 1, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const left = Math.max(0, Math.round(cx - side / 2)), top = Math.max(0, Math.round(cy - side / 2));
  return sharp(data, { raw: info }).extract({ left, top, width: Math.min(side, info.width - left), height: Math.min(side, info.height - top) }).png().toBuffer();
}
const markOnly = await cropMark(mark);
const placed = async (size, part) => {
  const inner = Math.round(size * part), off = Math.round((size - inner) / 2);
  const img = await sharp(markOnly).resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: img, left: off, top: off }]).png();
};

// Appli Android : icône adaptative (fond dégradé + dessin blanc, aussi utilisé pour l'icône
// monochrome des thèmes Android 13+) et logo de l'écran d'accueil.
const RES = fileURLToPath(new URL('../android/app/src/main/res/', import.meta.url));
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [name, k] of Object.entries(DENSITIES)) {
  const size = Math.round(108 * k);
  const dir = `${RES}mipmap-${name}/`;
  await mkdir(dir, { recursive: true });
  // Zone sûre d'une icône adaptative : cercle de 66 dp sur 108 ; le dessin occupe 52 dp.
  await (await placed(size, 52 / 108)).toFile(dir + 'ic_launcher_foreground.png');
  await gradient(size, colors).png().toFile(dir + 'ic_launcher_background.png');
  // Petite icône de notification : blanc sur transparent, 24 dp (dessin sur 22 dp).
  const ndir = `${RES}drawable-${name}/`;
  await mkdir(ndir, { recursive: true });
  await (await placed(Math.round(24 * k), 22 / 24)).toFile(ndir + 'ic_stat_tossy.png');
}
await mkdir(RES + 'drawable-nodpi/', { recursive: true });
await raw().resize(288, 288).png().toFile(RES + 'drawable-nodpi/logo.png');
console.log('Icônes Android générées dans', RES);

// Appli Windows : fichier .ico au format habituel : petites tailles en BMP 32 bits, 256 px en PNG.
// (Un .ico tout en PNG est inhabituel et fait réagir certains antivirus.)
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 256];
async function icoEntry(size) {
  if (size >= 256) return raw().resize(size, size).png().toBuffer();
  const { data } = await raw().resize(size, size).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const maskRow = Math.ceil(size / 32) * 4;
  const bmp = Buffer.alloc(40 + size * size * 4 + maskRow * size);
  bmp.writeUInt32LE(40, 0); bmp.writeInt32LE(size, 4); bmp.writeInt32LE(size * 2, 8);
  bmp.writeUInt16LE(1, 12); bmp.writeUInt16LE(32, 14);
  bmp.writeUInt32LE(size * size * 4 + maskRow * size, 20);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const src = ((size - 1 - y) * size + x) * 4, dst = 40 + (y * size + x) * 4; // lignes de bas en haut, BGRA
    bmp[dst] = data[src + 2]; bmp[dst + 1] = data[src + 1]; bmp[dst + 2] = data[src]; bmp[dst + 3] = data[src + 3];
  }
  return bmp; // masque ET laissé à zéro : la transparence vient du canal alpha
}
const entries = await Promise.all(ICO_SIZES.map(icoEntry));
const header = Buffer.alloc(6 + 16 * entries.length);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(entries.length, 4);
let offset = header.length;
entries.forEach((img, i) => {
  const e = 6 + 16 * i, s = ICO_SIZES[i];
  header.writeUInt8(s >= 256 ? 0 : s, e); header.writeUInt8(s >= 256 ? 0 : s, e + 1);
  header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(img.length, e + 8); header.writeUInt32LE(offset, e + 12);
  offset += img.length;
});
const WIN = fileURLToPath(new URL('../windows/', import.meta.url));
await mkdir(WIN, { recursive: true });
await writeFile(WIN + 'Tossy.ico', Buffer.concat([header, ...entries]));
console.log('Icône Windows générée dans', WIN);
