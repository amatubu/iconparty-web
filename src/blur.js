import { packColor } from './bitmap.js';

/**
 * 画素を、上下左右の隣と混ぜてぼかす。元アプリと同じく、自分の色を 1/2、隣の 4 つを合わせて 1/2 の割合にする。
 * 画像や範囲の外にある隣は数えず、残りの隣で 1/2 を分けるので、端だけ色が変わることはない。
 * 透明な隣とは不透明度を混ぜるので、絵の縁は半透明になる。透明な所の色は混ざらない。
 * @param {import('./bitmap.js').Bitmap} bitmap
 * @param {Uint8Array | null} mask 1 の所だけをぼかし、0 の所の色は混ぜない。null なら全体
 */
export function blur({ width, height, data, pixels }, mask) {
  const source = data.slice();
  const near = new Int32Array(4);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (mask && !mask[i]) continue;
      let count = 0;
      if (x > 0 && (!mask || mask[i - 1])) near[count++] = i - 1;
      if (x < width - 1 && (!mask || mask[i + 1])) near[count++] = i + 1;
      if (y > 0 && (!mask || mask[i - width])) near[count++] = i - width;
      if (y < height - 1 && (!mask || mask[i + width])) near[count++] = i + width;
      if (count === 0) continue;
      // 自分を count 回、隣を 1 回ずつ足すと、割合が 1/2 ずつになる
      let alpha = source[i * 4 + 3] * count;
      let r = source[i * 4] * alpha;
      let g = source[i * 4 + 1] * alpha;
      let b = source[i * 4 + 2] * alpha;
      for (let n = 0; n < count; n++) {
        const at = near[n] * 4;
        const weight = source[at + 3];
        alpha += weight;
        r += source[at] * weight;
        g += source[at + 1] * weight;
        b += source[at + 2] * weight;
      }
      const mixedAlpha = Math.round(alpha / (count * 2));
      pixels[i] = mixedAlpha === 0
        ? packColor(null)
        : packColor({ r: r / alpha, g: g / alpha, b: b / alpha }, mixedAlpha);
    }
  }
}
