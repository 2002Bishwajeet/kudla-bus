import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const YELLOW = '#ffc928';
const PLATE = '#141414';
const TILE = '#b5532f';
const RIB = '#7a3522';
const CREAM = '#fff8ec';
const RIVER = '#3b6f86';
const MUTED = '#b9b2a6';
const BOLD = 'font-family="DejaVu Sans" font-weight="bold"';
const TAGLINE = 'Ride Mangalore like a local.';

const at = (path) => new URL(`../${path}`, import.meta.url);
const glyph = JSON.parse(readFileSync(at('src/ui/brand-glyph.json'), 'utf8'));
const num = (v) => Math.round(v * 100) / 100;
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;

function plate(cx, cy, h) {
  const w = h * 1.65;
  const s = (h * 0.7) / glyph.height;
  return (
    `<rect x="${num(cx - w / 2)}" y="${num(cy - h / 2)}" width="${num(w)}" height="${h}" rx="${num(h * 0.15)}" fill="${PLATE}"/>` +
    `<path transform="translate(${num(cx - (glyph.width * s) / 2)} ${num(cy - (glyph.height * s) / 2)}) scale(${num(s)})" fill="${YELLOW}" fill-rule="evenodd" d="${glyph.d}"/>`
  );
}

function roof(x, eave, width, count, height, inset = 0) {
  const r = width / count / 2;
  const depth = Math.min(r, height * 0.45);
  const top = eave - height;
  const arcs = `a${num(r)} ${num(depth)} 0 0 1 ${num(-2 * r)} 0`.repeat(count);
  const ribs = Array.from({ length: count }, (_, i) => `M${num(x + r + 2 * r * i)} ${num(top)}V${num(eave + depth * 0.55)}`).join('');
  const shape = `M${num(x + inset)} ${num(top)}H${num(x + width - inset)}L${num(x + width)} ${num(eave)}${arcs}Z`;
  return (
    `<clipPath id="roof"><path d="${shape}"/></clipPath><path fill="${TILE}" d="${shape}"/>` +
    `<path clip-path="url(#roof)" stroke="${RIB}" stroke-width="${num(r * 0.16)}" stroke-linecap="round" d="${ribs}"/>`
  );
}

function rivers(branches, trunk, w) {
  return (
    `<path fill="none" stroke="${RIVER}" stroke-opacity=".3" stroke-width="${w * 4}" stroke-linecap="round" d="${branches}${trunk}"/>` +
    `<path fill="none" stroke="${PLATE}" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="0 ${num(w * 2.4)}" d="${branches}"/>` +
    `<path fill="none" stroke="${PLATE}" stroke-width="${w}" stroke-linecap="round" d="${trunk}"/>`
  );
}

function icon({ scallops, scale, corner = 0 }) {
  const art = plate(256, 285, 170) + roof(106, 200, 300, scallops, 55, 60);
  return svg(512, 512, `<rect width="512" height="512" rx="${corner}" fill="${YELLOW}"/><g transform="translate(256 258) scale(${scale}) translate(-256 -258)">${art}</g>`);
}

const og = svg(
  1200,
  630,
  `<rect width="1200" height="630" fill="${CREAM}"/>${roof(0, 66, 1200, 20, 66)}<rect y="580" width="1200" height="50" fill="${YELLOW}"/>` +
    rivers('M-20 150C70 160 90 280 150 338M-20 530C70 520 90 396 150 338', 'M150 338H245', 12) +
    plate(360, 338, 140) +
    `<text x="524" y="305" ${BOLD} font-size="72" fill="${PLATE}">Mangalore Bus</text>` +
    `<text x="526" y="365" font-family="Noto Sans Kannada" font-weight="bold" font-size="40" fill="${TILE}">ಮಂಗಳೂರು ಬಸ್</text>` +
    `<text x="526" y="421" font-family="DejaVu Sans" font-size="30" fill="${PLATE}">${TAGLINE}</text>`,
);

const banner = svg(
  1280,
  320,
  `<rect width="1280" height="320" fill="${CREAM}"/>${roof(0, 44, 1280, 32, 44)}<rect y="300" width="1280" height="20" fill="${YELLOW}"/>` +
    rivers('M-20 95C80 100 130 150 180 182M-20 270C80 265 130 214 180 182', 'M180 182H288', 8) +
    plate(370, 182, 100) +
    `<text x="500" y="178" ${BOLD} font-size="72" fill="${PLATE}">Mangalore Bus</text>` +
    `<text x="502" y="228" font-family="DejaVu Sans" font-size="28" fill="${PLATE}">${TAGLINE}</text>`,
);

const chip = (x, label) => {
  const w = label.length * 12.6 + 52;
  return [`<rect x="${x}" y="452" width="${num(w)}" height="48" rx="24" fill="none" stroke="${YELLOW}" stroke-width="2"/><text x="${num(x + w / 2)}" y="484" text-anchor="middle" font-family="DejaVu Sans" font-size="22" fill="${CREAM}">${label}</text>`, x + w + 16];
};
const chips = (labels) => labels.reduce(([out, x], label) => { const [svgChip, next] = chip(x, label); return [out + svgChip, next]; }, ['', 520])[0];

const github = svg(
  1280,
  640,
  `<rect width="1280" height="640" fill="${PLATE}"/>${roof(0, 70, 1280, 20, 70)}<rect y="600" width="1280" height="40" fill="${YELLOW}"/>` +
    `<rect x="150" y="180" width="300" height="300" rx="64" fill="${YELLOW}"/>` +
    plate(300, 330, 150) +
    `<text x="520" y="250" font-family="DejaVu Sans Mono" font-size="28" fill="${MUTED}">2002Bishwajeet/mangalore-bus</text>` +
    `<text x="516" y="335" ${BOLD} font-size="76" fill="${CREAM}">Mangalore Bus</text>` +
    `<text x="520" y="395" font-family="DejaVu Sans" font-size="30" fill="${CREAM}">Open-source, offline bus app for Mangaluru</text>` +
    chips(['PWA', 'Works offline', 'OpenStreetMap', 'MIT']) +
    `<text x="520" y="568" font-family="DejaVu Sans" font-weight="bold" font-size="26" fill="${YELLOW}">mangalorebus.in</text>`,
);

const png = (art, size, path) =>
  execFileSync('rsvg-convert', ['--width', String(size[0]), '--height', String(size[1]), '--output', fileURLToPath(at(path))], { input: art });

const maskable = icon({ scallops: 6, scale: 1 });
const any = icon({ scallops: 6, scale: 1.15 });
writeFileSync(at('public/favicon.svg'), icon({ scallops: 3, scale: 1.55, corner: 96 }));
png(any, [192, 192], 'public/icons/icon-192.png');
png(any, [512, 512], 'public/icons/icon-512.png');
png(maskable, [512, 512], 'public/icons/icon-maskable-512.png');
png(any, [180, 180], 'public/icons/apple-touch-icon.png');
png(og, [1200, 630], 'public/og.png');
png(banner, [1280, 320], 'docs/brand/banner.png');
png(github, [1280, 640], 'docs/brand/github-preview.png');

const FONT = /--font: ([^;]+);/.exec(readFileSync(at('src/styles/tokens.css'), 'utf8'))[1];
const SPLASH_SCHEMES = {
  light: { field: YELLOW, art: PLATE, text: PLATE },
  dark: { field: '#171309', art: YELLOW, text: '#ebe1d1' },
};
const SPLASH_SIZES = JSON.parse(readFileSync(at('src/splash-sizes.json'), 'utf8'));

function splash(w, h, { field, art, text }) {
  const gw = w * 0.25;
  const gh = (gw * glyph.height) / glyph.width;
  const font = w * 0.075;
  const top = (h - gh - font * 2) / 2;
  return svg(
    w,
    h,
    `<rect width="${w}" height="${h}" fill="${field}"/>` +
      `<path transform="translate(${num((w - gw) / 2)} ${num(top)}) scale(${num(gw / glyph.width)})" fill="${art}" fill-rule="evenodd" d="${glyph.d}"/>` +
      `<text x="${w / 2}" y="${num(top + gh + font * 2)}" text-anchor="middle" font-family="${FONT}" font-weight="500" font-size="${num(font)}" fill="${text}">Mangalore Bus</text>`,
  );
}

for (const [w, h] of SPLASH_SIZES) {
  for (const [scheme, colours] of Object.entries(SPLASH_SCHEMES)) {
    const path = fileURLToPath(at(`public/splash/${w}x${h}-${scheme}.png`));
    const full = execFileSync('rsvg-convert', ['--width', String(w), '--height', String(h)], { input: splash(w, h, colours) });
    execFileSync('magick', ['png:-', '-colors', '32', '-strip', `PNG8:${path}`], { input: full });
  }
}
