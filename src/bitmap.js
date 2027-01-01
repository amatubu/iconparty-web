/**
 * 色は {r, g, b} (各 0〜255 の整数)。透明は null。
 * @typedef {{r: number, g: number, b: number} | null} Color
 */

const packBytes = new Uint8ClampedArray(4);
const packWord = new Uint32Array(packBytes.buffer);

/** 色を 1 画素分の値にする。透明は元アプリと同じく 1 ビットで、0,0,0,0 にそろえる。 */
export function packColor(color) {
  if (color) packBytes.set([color.r, color.g, color.b, 255]);
  else packBytes.fill(0);
  return packWord[0];
}

/**
 * 半透明の画素は、不透明な同じ色として扱う。
 * @returns {Color}
 */
export function unpackColor(pixel) {
  packWord[0] = pixel;
  const [r, g, b, a] = packBytes;
  return a === 0 ? null : { r, g, b };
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
 * 描く色は不透明か透明だけだが、開いた画像の半透明の画素はそのまま持つ。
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
