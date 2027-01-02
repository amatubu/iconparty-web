// PNG の読み込み。
//
// ブラウザの <img> と canvas を通すと、半透明の画素の色がアルファ乗算で
// ずれたり、色補正で値が変わったりするため、自前で画素を取り出す。

import {
  CHANNELS, GRAY, GRAY_ALPHA, INDEXED, MAX_SIDE, PngError, RGB, RGBA, SIGNATURE, crc32, isPng, paeth,
} from './format.js';
import { t } from '../i18n.js';

const ALLOWED_DEPTHS = {
  [GRAY]: [1, 2, 4, 8, 16],
  [RGB]: [8, 16],
  [INDEXED]: [1, 2, 4, 8],
  [GRAY_ALPHA]: [8, 16],
  [RGBA]: [8, 16],
};

// Adam7 インターレースの各パス: [x開始, y開始, x間隔, y間隔]
const ADAM7 = [
  [0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2],
];

/**
 * PNG を読み込む。
 *
 * @param {ArrayBuffer | Uint8Array} source
 * @param {object} [options]
 * @param {'keep' | 'binary' | 'opaque'} [options.alpha] 半透明の扱い。
 *   keep: そのまま残す(既定)。
 *   binary: アルファ 128 未満を透明、それ以外を不透明にする。
 *   opaque: 元の IconParty と同じ。アルファつきの画像はアルファを捨て、
 *     透過色の指定は、完全な透明だけを残す。
 * @param {number} [options.maxPixels] 受け付ける画素数の上限
 * @returns {Promise<{
 *   image: {width: number, height: number, data: Uint8ClampedArray},
 *   info: {hasTransparency: boolean, hasPartialAlpha: boolean, reducedFrom16Bit: boolean, animated: boolean}
 * }>}
 *   image は ImageData と同じ並びの RGBA(アルファ乗算なし)。完全に透明な画素は 0,0,0,0 にそろえる。
 *   info は alpha の処理をする前の、ファイルの中身を表す。
 */
export async function decodePng(source, { alpha = 'keep', maxPixels = 4096 * 4096 } = {}) {
  if (!['keep', 'binary', 'opaque'].includes(alpha)) throw new TypeError(`unknown alpha mode: ${alpha}`);
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  const file = parseChunks(bytes, maxPixels);
  const raw = await inflate(file.idat, imageDataSize(file));
  const data = toRgba(file, raw);

  const info = {
    hasTransparency: false,
    hasPartialAlpha: false,
    reducedFrom16Bit: file.depth === 16,
    animated: file.animated,
  };
  const dropAlpha = alpha === 'opaque' && (file.type === GRAY_ALPHA || file.type === RGBA);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 255) continue;
    info.hasTransparency = true;
    if (a !== 0) info.hasPartialAlpha = true;

    if (dropAlpha) data[i + 3] = 255;
    else if (alpha === 'opaque') data[i + 3] = a === 0 ? 0 : 255;
    else if (alpha === 'binary') data[i + 3] = a < 128 ? 0 : 255;
    if (data[i + 3] === 0) data[i] = data[i + 1] = data[i + 2] = 0;
  }
  return { image: { width: file.width, height: file.height, data }, info };
}

function broken(detail) {
  return new PngError('broken', t`PNG ファイルが壊れています(${detail})。`);
}

function parseChunks(bytes, maxPixels) {
  if (!isPng(bytes)) {
    throw new PngError('not-png', t('PNG ファイルではありません。'));
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const file = { palette: null, trns: null, idat: [], animated: false };
  let ended = false;

  for (let pos = 8; !ended; ) {
    // IEND がなくても、画像データがそろっていれば読めるようにする
    if (pos + 12 > bytes.length) break;
    const length = view.getUint32(pos);
    const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    const end = pos + 8 + length;
    if (end + 4 > bytes.length) throw broken(t('途中で切れています'));
    const body = bytes.subarray(pos + 8, end);

    const affectsPixels = type === 'tRNS' || type[0] < 'a';
    if (affectsPixels && crc32(bytes.subarray(pos + 4, end)) !== view.getUint32(end)) {
      throw broken(t`${type} の検査値が合いません`);
    }
    if (pos === 8 && type !== 'IHDR') throw broken(t('IHDR がありません'));

    switch (type) {
      case 'IHDR':
        if (pos !== 8 || length !== 13) throw broken(t('IHDR が不正です'));
        Object.assign(file, readHeader(body, maxPixels));
        break;
      case 'PLTE':
        if (length === 0 || length % 3 !== 0 || length > 768) throw broken(t('パレットが不正です'));
        file.palette = body;
        break;
      case 'tRNS':
        file.trns = body;
        break;
      case 'IDAT':
        file.idat.push(body);
        break;
      case 'acTL':
        file.animated = true;
        break;
      case 'IEND':
        ended = true;
        break;
      default:
        // 先頭が大文字のチャンクは、知らなければ正しく表示できない
        if (type[0] < 'a') throw new PngError('unsupported', t`対応していない PNG です(${type})。`);
    }
    pos = end + 4;
  }

  if (file.width === undefined) throw broken(t('IHDR がありません'));
  if (file.idat.length === 0) throw broken(t('画像データがありません'));
  if (file.type === INDEXED && !file.palette) throw broken(t('パレットがありません'));
  if (file.trns && file.type !== INDEXED && file.trns.length < CHANNELS[file.type] * 2) file.trns = null;
  return file;
}

function readHeader(body, maxPixels) {
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const width = view.getUint32(0);
  const height = view.getUint32(4);
  const [depth, type, compression, filter, interlace] = body.subarray(8);
  if (width === 0 || height === 0) throw broken(t('大きさが 0 です'));
  if (!ALLOWED_DEPTHS[type]?.includes(depth) || compression !== 0 || filter !== 0 || interlace > 1) {
    throw broken(t('IHDR の値が不正です'));
  }
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > maxPixels) {
    throw new PngError('too-large', t`画像が大きすぎます(${width}×${height})。`);
  }
  return { width, height, depth, type, interlaced: interlace === 1 };
}

/** 画像をパスに分ける。インターレースなしなら1つだけ。 */
function passes({ width, height, interlaced }) {
  return (interlaced ? ADAM7 : [[0, 0, 1, 1]])
    .map(([x0, y0, dx, dy]) => ({
      x0, y0, dx, dy, w: Math.ceil((width - x0) / dx), h: Math.ceil((height - y0) / dy),
    }))
    .filter(({ w, h }) => w > 0 && h > 0);
}

function rowSize({ depth, type }, width) {
  return Math.ceil((width * CHANNELS[type] * depth) / 8);
}

function imageDataSize(file) {
  return passes(file).reduce((sum, { w, h }) => sum + h * (1 + rowSize(file, w)), 0);
}

/** 必要な大きさだけ展開する。それを超える分は読まないので、巨大に膨らむデータでも安全。 */
async function inflate(parts, size) {
  const out = new Uint8Array(size);
  let filled = 0;
  const reader = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  try {
    while (filled < size) {
      const { done, value } = await reader.read();
      if (done) break;
      out.set(value.subarray(0, size - filled), filled);
      filled += Math.min(value.length, size - filled);
    }
  } catch {
    throw broken(t('画像データを展開できません'));
  }
  reader.cancel().catch(() => {});
  if (filled < size) throw broken(t('画像データが足りません'));
  return out;
}

/** 行ごとの予測フィルターを、その場で元に戻す */
function unfilter(filter, row, prev, bpp) {
  for (let i = 0; i < row.length; i++) {
    const a = i >= bpp ? row[i - bpp] : 0;
    const b = prev ? prev[i] : 0;
    switch (filter) {
      case 0: return;
      case 1: row[i] += a; break;
      case 2: row[i] += b; break;
      case 3: row[i] += (a + b) >> 1; break;
      case 4: row[i] += paeth(a, b, prev && i >= bpp ? prev[i - bpp] : 0); break;
      default: throw broken(t('フィルターが不正です'));
    }
  }
}

function toRgba(file, raw) {
  const { width, height, depth, type } = file;
  const channels = CHANNELS[type];
  const bpp = Math.max(1, (channels * depth) >> 3);
  const out = new Uint8ClampedArray(width * height * 4);
  const writePixel = pixelWriter(file, out);
  const mask = (1 << depth) - 1;
  const samples = [0, 0, 0, 0];
  let pos = 0;

  for (const { x0, y0, dx, dy, w, h } of passes(file)) {
    const size = rowSize(file, w);
    let prev = null;
    for (let y = 0; y < h; y++) {
      const filter = raw[pos];
      const row = raw.subarray(pos + 1, pos + 1 + size);
      pos += 1 + size;
      unfilter(filter, row, prev, bpp);
      prev = row;

      for (let x = 0, n = 0; x < w; x++) {
        for (let c = 0; c < channels; c++, n++) {
          if (depth === 8) samples[c] = row[n];
          else if (depth === 16) samples[c] = (row[n * 2] << 8) | row[n * 2 + 1];
          else {
            const bit = n * depth;
            samples[c] = (row[bit >> 3] >> (8 - depth - (bit & 7))) & mask;
          }
        }
        writePixel(((y0 + y * dy) * width + x0 + x * dx) * 4, samples);
      }
    }
  }
  return out;
}

/** 値の並びを RGBA の1画素として書く関数を、画像の種類に合わせて作る */
function pixelWriter({ type, depth, palette, trns }, out) {
  if (type === INDEXED) {
    return (o, [index]) => {
      // 範囲外の番号は、ほかの実装と同じく不透明の黒にする
      const p = index * 3;
      const inRange = p < palette.length;
      out[o] = inRange ? palette[p] : 0;
      out[o + 1] = inRange ? palette[p + 1] : 0;
      out[o + 2] = inRange ? palette[p + 2] : 0;
      out[o + 3] = inRange && trns && index < trns.length ? trns[index] : 255;
    };
  }

  // 16ビットは、元の IconParty と同じく上位8ビットを使う
  const to8 = depth === 16 ? (v) => v >> 8 : (v) => (v * 255) / ((1 << depth) - 1);
  const isGray = type === GRAY || type === GRAY_ALPHA;
  const colors = isGray ? 1 : 3;
  const hasAlpha = type === GRAY_ALPHA || type === RGBA;
  const key = !hasAlpha && trns
    ? Array.from({ length: colors }, (_, i) => ((trns[i * 2] << 8) | trns[i * 2 + 1]) & (2 ** depth - 1))
    : null;

  return (o, s) => {
    out[o] = to8(s[0]);
    out[o + 1] = to8(s[isGray ? 0 : 1]);
    out[o + 2] = to8(s[isGray ? 0 : 2]);
    if (hasAlpha) out[o + 3] = to8(s[colors]);
    else out[o + 3] = key && key.every((v, i) => v === s[i]) ? 0 : 255;
  };
}
