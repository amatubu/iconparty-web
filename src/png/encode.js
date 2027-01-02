// PNG の保存。
//
// canvas.toBlob() は半透明の画素の色がずれることがあり、パレット形式でも
// 保存できないため、自前で書き出す。

import { CHANNELS, INDEXED, MAX_SIDE, PngError, RGB, RGBA, SIGNATURE, crc32, paeth } from './format.js';
import { t } from '../i18n.js';

/**
 * 画像を PNG にする。見える画素の値は変えない。完全に透明な画素の色は 0,0,0 にそろえる。
 * 256色以下ならパレット形式(1/2/4/8ビット)、それより多ければ RGB か RGBA で書き出す。
 *
 * @param {{width: number, height: number, data: Uint8ClampedArray | Uint8Array}} image
 *   ImageData と同じ並びの RGBA(アルファ乗算なし)
 * @returns {Promise<Uint8Array>}
 */
export async function encodePng({ width, height, data }, { indexed: allowsIndexed = true } = {}) {
  const validSide = (n) => Number.isInteger(n) && n > 0 && n <= MAX_SIDE;
  if (!validSide(width) || !validSide(height) || data.length !== width * height * 4) {
    throw new PngError('bad-image', t('画像の大きさが正しくないため、PNG にできません。'));
  }

  const indexed = allowsIndexed ? toIndexed(width, height, data) : null;
  const { type, depth, rows } = indexed ?? toTrueColor(width, height, data);

  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = depth;
  header[9] = type;

  const chunks = [chunk('IHDR', header)];
  if (indexed) {
    chunks.push(chunk('PLTE', indexed.palette));
    if (indexed.trns.length > 0) chunks.push(chunk('tRNS', indexed.trns));
  }
  // 元の IconParty が書いていた gAMA(0.55555)は、ブラウザなどで色が変わって見えるため書かない
  chunks.push(chunk('tEXt', new TextEncoder().encode('Software\0IconParty')));
  chunks.push(chunk('IDAT', await deflate(rows)));
  chunks.push(chunk('IEND', new Uint8Array(0)));
  return concat([SIGNATURE, ...chunks]);
}

/** 画素を1つの整数にする。完全に透明なら、色によらず 0。 */
function pixelKey(data, i) {
  if (data[i + 3] === 0) return 0;
  return ((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | data[i + 3]) >>> 0;
}

function toIndexed(width, height, data) {
  const seen = new Set();
  for (let i = 0; i < data.length; i += 4) {
    seen.add(pixelKey(data, i));
    if (seen.size > 256) return null;
  }
  // 不透明でない色を前に集めると、tRNS をその数だけで済ませられる
  const colors = [...seen].sort((a, b) => ((a & 255) === 255) - ((b & 255) === 255));
  const palette = Uint8Array.from(colors.flatMap((c) => [c >>> 24, (c >>> 16) & 255, (c >>> 8) & 255]));
  const trns = Uint8Array.from(colors.map((c) => c & 255).filter((a) => a !== 255));
  const indexOf = new Map(colors.map((c, i) => [c, i]));

  const depth = colors.length > 16 ? 8 : colors.length > 4 ? 4 : colors.length > 2 ? 2 : 1;
  const stride = 1 + Math.ceil((width * depth) / 8);
  const rows = new Uint8Array(stride * height); // 各行の先頭はフィルターなし(0)
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      const bit = x * depth;
      rows[y * stride + 1 + (bit >> 3)] |= indexOf.get(pixelKey(data, i)) << (8 - depth - (bit & 7));
    }
  }
  return { type: INDEXED, depth, palette, trns, rows };
}

function toTrueColor(width, height, data) {
  let type = RGB;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 255) { type = RGBA; break; }
  }
  const bpp = CHANNELS[type];
  const size = width * bpp;
  const rows = new Uint8Array((1 + size) * height);
  let prev = new Uint8Array(size);
  let row = new Uint8Array(size);
  const trial = new Uint8Array(size);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const visible = data[i + 3] !== 0;
      for (let c = 0; c < bpp; c++) row[x * bpp + c] = visible ? data[i + c] : 0;
    }
    // 差の合計がいちばん小さいフィルターを選ぶ(libpng と同じ考え方)
    const start = y * (1 + size);
    let best = Infinity;
    for (let filter = 0; filter <= 4; filter++) {
      const score = applyFilter(filter, row, prev, bpp, trial);
      if (score < best) {
        best = score;
        rows[start] = filter;
        rows.set(trial, start + 1);
      }
    }
    [prev, row] = [row, prev];
  }
  return { type, depth: 8, rows };
}

function applyFilter(filter, row, prev, bpp, out) {
  let score = 0;
  for (let i = 0; i < row.length; i++) {
    const a = i >= bpp ? row[i - bpp] : 0;
    const b = prev[i];
    let guess = 0;
    if (filter === 1) guess = a;
    else if (filter === 2) guess = b;
    else if (filter === 3) guess = (a + b) >> 1;
    else if (filter === 4) guess = paeth(a, b, i >= bpp ? prev[i - bpp] : 0);
    out[i] = row[i] - guess;
    score += out[i] < 128 ? out[i] : 256 - out[i];
  }
  return score;
}

async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function chunk(type, body) {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const part of parts) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}
