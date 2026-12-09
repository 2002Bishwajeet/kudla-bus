import { writeFileSync } from 'node:fs';
import QRCode from 'qrcode';
import { UPI_LINK, UPI_QR } from '../src/support.ts';

const QUIET = 4;

function qrSvg(text) {
  const { size, data } = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules;
  const side = size + 2 * QUIET;
  let d = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!data[y * size + x]) continue;
      let run = 1;
      while (x + run < size && data[y * size + x + run]) run++;
      d += `M${x + QUIET} ${y + QUIET}h${run}v1h-${run}z`;
      x += run;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><rect width="${side}" height="${side}" fill="#fff"/><path d="${d}"/></svg>\n`;
}

const svg = qrSvg(UPI_LINK);
if (process.argv.includes('--stdout')) process.stdout.write(svg);
else writeFileSync(new URL(`../public/${UPI_QR}`, import.meta.url), svg);
