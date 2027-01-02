import { alphaOf, blendPixels, copyRect, packColor, unpackColor } from './bitmap.js';
import { MAX_IMAGE_SIDE } from './resize.js';

/** 文字の大きさの範囲 (ドット数) */
export const MIN_TEXT_SIZE = 4;
export const MAX_TEXT_SIZE = 256;

/** なめらかにしないとき、ドットにする濃さの下限 (1〜255)。低いほど線が太くなる */
const THRESHOLDS = { thin: 128, normal: 88, thick: 56 };
export const TEXT_WEIGHTS = Object.keys(THRESHOLDS);

/** 行の揃え方と、いちばん長い行との幅の差のうち、左に空ける割合 */
const ALIGNMENTS = { left: 0, center: 1 / 2, right: 1 };
export const TEXT_ALIGNMENTS = Object.keys(ALIGNMENTS);

/** フォントを選ぶ前から使える名前。CSS の総称 */
export const GENERIC_FONTS = ['sans-serif', 'serif', 'monospace'];

/** 袋文字や影文字が、字からはみ出す分の余白 */
const MARGIN = 4;

/**
 * 文字の形と、その飾り。
 * @typedef {{font: string, size: number, bold: boolean, italic: boolean, underline: boolean, outline: boolean,
 *   shadow: boolean, smooth: boolean, weight: string, fills: boolean, align: string}} TextStyle
 *   smooth は縁をなめらかにするかどうか、weight はなめらかにしないときの線の太さ (TEXT_WEIGHTS)、
 *   fills は背景色で四角く塗るかどうか、align は 2 行以上のときの揃え方 (TEXT_ALIGNMENTS)
 */

const cssFont = ({ font, size, bold, italic }) => {
  const family = GENERIC_FONTS.includes(font) ? font : `${JSON.stringify(font)}, sans-serif`;
  return `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${family}`;
};

/** 行を揃えるために、左に空けるドット数。字の形が崩れないように、ドットの区切りに合わせる。 */
export const indentFor = (align, width, widest) => Math.floor((widest - width) * ALIGNMENTS[align]);

const graphemes = new Intl.Segmenter('ja');

/**
 * ブラウザのフォントで文字を描き、1 ドットごとの濃さ (0〜255) を返す。まわりに余白がある。
 * @param {string} text 改行で行を分ける
 * @param {TextStyle} style
 * @returns {{width: number, height: number, coverage: Uint8Array}}
 */
function rasterizeText(text, style) {
  const { size, underline, smooth, align } = style;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.font = cssFont(style);
  const { fontBoundingBoxAscent, fontBoundingBoxDescent } = context.measureText('');
  const ascent = Math.ceil(fontBoundingBoxAscent);
  const lineHeight = ascent + Math.ceil(fontBoundingBoxDescent);

  // なめらかにしないときは、同じ字がどこでも同じ形になるように、1 字ずつドットの区切りに合わせて置く
  const lines = text.split('\n').map((line) => {
    const parts = smooth ? [line] : Array.from(graphemes.segment(line), ({ segment }) => segment);
    let x = 0;
    const placed = parts.map((part) => {
      const at = x;
      x += Math.round(context.measureText(part).width);
      return { part, x: at };
    });
    return { placed, width: x };
  });

  // 斜体や飾りの多いフォントは、字の枠からはみ出す
  const pad = MARGIN + Math.ceil(size / 2);
  const widest = Math.max(...lines.map(({ width }) => width));
  canvas.width = Math.min(widest + pad * 2, MAX_IMAGE_SIDE);
  canvas.height = Math.min(lines.length * lineHeight + pad * 2, MAX_IMAGE_SIDE);
  // 大きさを変えると、設定も消える
  context.font = cssFont(style);
  const thickness = Math.max(Math.round(size / 16), 1);
  lines.forEach(({ placed, width }, row) => {
    const baseline = pad + row * lineHeight + ascent;
    const left = pad + indentFor(align, width, widest);
    for (const { part, x } of placed) context.fillText(part, left + x, baseline);
    if (underline) context.fillRect(left, baseline + thickness, width, thickness);
  });
  const { width, height } = canvas;
  const { data } = context.getImageData(0, 0, width, height);
  return { width, height, coverage: Uint8Array.from({ length: width * height }, (_, i) => data[i * 4 + 3]) };
}

/** 濃さを、まわりの 8 ドットまで広げる。 */
function spread(source, width, height) {
  const result = new Uint8Array(source.length);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (source[i] === 0) continue;
      for (let toY = Math.max(y - 1, 0); toY <= Math.min(y + 1, height - 1); toY++) {
        for (let toX = Math.max(x - 1, 0); toX <= Math.min(x + 1, width - 1); toX++) {
          const to = toY * width + toX;
          if (result[to] < source[i]) result[to] = source[i];
        }
      }
    }
  }
  return result;
}

/** 右下に dots だけずらしながら重ねる。 */
function dropShadow(source, width, height, dots) {
  const result = source.slice();
  for (let y = 1, i = width; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      for (let d = 1; d <= Math.min(dots, x, y); d++) {
        result[i] = Math.max(result[i], source[i - d * (width + 1)]);
      }
    }
  }
  return result;
}

/** 画素 under の上に、濃さ coverage で色を塗る。色が透明なら、その濃さだけ消す。 */
function paint(under, color, coverage) {
  if (coverage === 0) return under;
  if (color) return blendPixels(packColor(color, coverage), under);
  const alpha = Math.round((alphaOf(under) * (255 - coverage)) / 255);
  return alpha === 0 ? packColor(null) : packColor(unpackColor(under), alpha);
}

/**
 * 文字の濃さに色を付けて、字のある所だけを切り抜いた絵にする。
 * 袋文字と影文字は、元アプリ (昔の Mac) と同じく、縁を前景色にして中を抜く。中は背景色になる。
 * @param {{width: number, height: number, coverage: Uint8Array}} raster
 * @param {TextStyle} style
 * @param {{fore: import('./bitmap.js').Color, back: import('./bitmap.js').Color}} colors
 * @returns {{width: number, height: number, pixels: Uint32Array} | null} 見える所がなければ null
 */
export function composeText({ width, height, coverage }, style, { fore, back }) {
  const { outline, shadow, smooth, weight, fills } = style;
  const glyphs = smooth ? coverage : coverage.map((value) => (value >= THRESHOLDS[weight] ? 255 : 0));
  const isHollow = outline || shadow;
  let edge = glyphs;
  if (isHollow) edge = spread(edge, width, height);
  if (shadow) edge = dropShadow(edge, width, height, outline ? 2 : 1);

  let [left, top, right, bottom] = [width, height, -1, -1];
  const base = packColor(fills ? back : null);
  const pixels = new Uint32Array(width * height);
  let isVisible = false;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      pixels[i] = paint(base, fore, edge[i]);
      if (isHollow) pixels[i] = paint(pixels[i], back, glyphs[i]);
      if (edge[i] === 0) continue;
      isVisible ||= fills ? base !== 0 || pixels[i] !== 0 : pixels[i] !== 0;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (!isVisible) return null;
  // 背景を塗るときは、字のまわりを 1 ドット空ける
  const gap = fills ? 1 : 0;
  left = Math.max(left - gap, 0);
  top = Math.max(top - gap, 0);
  const rect = {
    left, top,
    width: Math.min(right + gap, width - 1) - left + 1,
    height: Math.min(bottom + gap, height - 1) - top + 1,
  };
  return { width: rect.width, height: rect.height, pixels: copyRect(pixels, width, rect) };
}

/** 文字を絵にする。見える所がなければ null。引数は rasterizeText と composeText と同じ */
export function drawText(text, style, colors) {
  return composeText(rasterizeText(text, style), style, colors);
}

/** 使えることが多いフォント。この中から、実際に入っているものだけを見せる */
const COMMON_FONTS = [
  'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Hiragino Maru Gothic ProN', 'Hiragino Mincho ProN', 'Osaka',
  'YuGothic', 'Yu Gothic', 'YuMincho', 'Yu Mincho', 'Meiryo', 'MS Gothic', 'MS PGothic', 'MS Mincho', 'BIZ UDGothic',
  'Noto Sans JP', 'Noto Sans CJK JP', 'DotGothic16',
  'Geneva', 'Monaco', 'Menlo', 'Chicago', 'Helvetica', 'Arial', 'Arial Black', 'Verdana', 'Tahoma', 'Trebuchet MS',
  'Times New Roman', 'Georgia', 'Palatino', 'Courier New', 'Consolas', 'Comic Sans MS', 'Impact',
];

/** フォントが入っているか。入っていなければ代わりのフォントの幅になることで見分ける。 */
export function hasFont(font) {
  if (GENERIC_FONTS.includes(font)) return true;
  const context = document.createElement('canvas').getContext('2d');
  const widthOf = (family) => {
    context.font = `72px ${family}`;
    return context.measureText('mmmwwwiiillWAV0123&@').width;
  };
  return GENERIC_FONTS.some((generic) =>
    widthOf(`${JSON.stringify(font)}, ${generic}`) !== widthOf(generic));
}

export const findCommonFonts = () => COMMON_FONTS.filter(hasFont);

/** 入っているフォントの全部を調べられるブラウザか (Chrome、Edge など) */
export const canListFonts = 'queryLocalFonts' in globalThis;

/**
 * 入っているフォントの名前を、全部調べる。初めてのときは、ブラウザが許可を求める。
 * @returns {Promise<string[]>} 許可されなければ空
 */
export async function listFonts() {
  try {
    const fonts = await globalThis.queryLocalFonts();
    return [...new Set(fonts.map(({ family }) => family))].sort((a, b) => a.localeCompare(b, 'ja'));
  } catch (error) {
    if (error instanceof DOMException) return [];
    throw error;
  }
}
