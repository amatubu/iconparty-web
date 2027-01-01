/**
 * 色は {r, g, b} (各 0〜255 の整数)。透明は null。
 * @typedef {{r: number, g: number, b: number} | null} Color
 */

const packBytes = new Uint8ClampedArray(4);
const packWord = new Uint32Array(packBytes.buffer);

/**
 * 色を 1 画素分の値にする。透明は 0,0,0,0 にそろえる。
 * @param {Color} color
 * @param {number} alpha 不透明度 (1〜255 の整数)。透明のときは使わない
 */
export function packColor(color, alpha = 255) {
  if (color) packBytes.set([color.r, color.g, color.b, alpha]);
  else packBytes.fill(0);
  return packWord[0];
}

/**
 * 半透明の画素は、不透明な同じ色として扱う。不透明度は alphaOf で調べる。
 * @returns {Color}
 */
export function unpackColor(pixel) {
  packWord[0] = pixel;
  const [r, g, b, a] = packBytes;
  return a === 0 ? null : { r, g, b };
}

/** 画素の不透明度 (0〜255) */
export function alphaOf(pixel) {
  packWord[0] = pixel;
  return packBytes[3];
}

/** 画素 over を画素 under の上に重ねて混ぜた画素。透明の上なら over のままになる。 */
export function blendPixels(over, under) {
  packWord[0] = under;
  const [underR, underG, underB, underAlpha] = packBytes;
  packWord[0] = over;
  const [r, g, b, alpha] = packBytes;
  if (alpha === 255 || underAlpha === 0) return over;
  if (alpha === 0) return under;
  const rest = (underAlpha * (255 - alpha)) / 255;
  const total = alpha + rest;
  const mix = (a, b) => (a * alpha + b * rest) / total;
  // Uint8ClampedArray に入れるときに、四捨五入される
  packBytes.set([mix(r, underR), mix(g, underG), mix(b, underB), total]);
  return packWord[0];
}

/** 不透明度を半分にした画素 */
export function fadePixel(pixel) {
  packWord[0] = pixel;
  // 切り上げて、ごく薄い色も 0 にはしない
  packBytes[3] = Math.ceil(packBytes[3] / 2);
  return packWord[0];
}

/** 赤、緑、青のそれぞれに amount を足した画素。不透明度は変えず、透明は透明のままにする。 */
export function shiftPixel(pixel, amount) {
  if (alphaOf(pixel) === 0) return pixel;
  const [r, g, b] = packBytes;
  // Uint8ClampedArray に入れるときに、0〜255 に収まる
  packBytes.set([r + amount, g + amount, b + amount]);
  return packWord[0];
}

/** 横幅 stride の画素の並びから、矩形の中を写し取る。矩形は画像の中に収まっていること。 */
export function copyRect(pixels, stride, rect) {
  const copy = new Uint32Array(rect.width * rect.height);
  for (let row = 0; row < rect.height; row++) {
    const start = (rect.top + row) * stride + rect.left;
    copy.set(pixels.subarray(start, start + rect.width), row * rect.width);
  }
  return copy;
}

/** copyRect で写し取った画素を、矩形の中に書き戻す。 */
export function pasteRect(pixels, stride, rect, source) {
  for (let row = 0; row < rect.height; row++) {
    const line = source.subarray(row * rect.width, (row + 1) * rect.width);
    pixels.set(line, (rect.top + row) * stride + rect.left);
  }
}

/**
 * ImageData と同じ並び (RGBA、乗算なし) の画像。pixels は同じ領域を 1 画素 1 要素で見たもの。
 */
export class Bitmap {
  constructor(width, height, color = null) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
    this.pixels = new Uint32Array(this.data.buffer);
    this.pixels.fill(packColor(color));
  }

  contains(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  get(x, y) {
    return this.pixels[y * this.width + x];
  }
}
