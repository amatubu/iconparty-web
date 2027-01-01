import { alphaOf, blendPixels, packColor, unpackColor } from './bitmap.js';

/** 点の量と、横に隣り合う点の間隔の最小。間隔はここから 0〜2 ドット、でたらめに広がる (元アプリと同じ) */
const SPACINGS = { many: 4, normal: 6, few: 8, sparse: 10 };
export const DOT_AMOUNTS = Object.keys(SPACINGS);

/** 点の下になる背景。paleSource は、元の絵を白と半分ずつ混ぜて薄くしたもの */
export const DOT_BACKGROUNDS = ['white', 'transparent', 'fore', 'source', 'paleSource'];

const WHITE = { r: 255, g: 255, b: 255 };

/** 点のまわりの 8 ドットと、点の色を混ぜる割合。上下左右は 1/2、斜めは 1/4 */
const AROUND = [
  [-1, -1, 1 / 4], [0, -1, 1 / 2], [1, -1, 1 / 4], [-1, 0, 1 / 2],
  [1, 0, 1 / 2], [-1, 1, 1 / 4], [0, 1, 1 / 2], [1, 1, 1 / 4],
];

/** 画素の不透明度を ratio 倍にする。 */
const fade = (pixel, ratio) => {
  const alpha = Math.round(alphaOf(pixel) * ratio);
  return alpha === 0 ? packColor(null) : packColor(unpackColor(pixel), alpha);
};

/**
 * 元の絵から拾った色の点を散らして、点描風にする (元アプリの「点描」)。透明な所からは点を拾わない。
 * @param {import('./bitmap.js').Bitmap} bitmap
 * @param {Uint8Array | null} mask 1 の所だけを変え、0 の所の色は使わない。null なら全体
 * @param {{amount: string, background: string, fore: import('./bitmap.js').Color, random?: () => number}} options
 *   amount は DOT_AMOUNTS、background は DOT_BACKGROUNDS のどれか。fore は背景に使う前景色
 */
export function pointillize({ width, height, pixels }, mask, { amount, background, fore, random = Math.random }) {
  const source = pixels.slice();
  const isInside = (i) => mask === null || mask[i] === 1;
  const jitter = () => Math.floor(random() * 3);

  const halfWhite = packColor(WHITE, 128);
  const paint = {
    white: () => packColor(WHITE),
    transparent: () => packColor(null),
    fore: () => packColor(fore),
    source: (pixel) => pixel,
    paleSource: (pixel) => {
      const color = unpackColor(pixel);
      return color && packColor(unpackColor(blendPixels(halfWhite, packColor(color))), alphaOf(pixel));
    },
  }[background];
  for (let i = 0; i < pixels.length; i++) if (isInside(i)) pixels[i] = paint(source[i]) ?? source[i];

  const dots = [];
  const gap = () => SPACINGS[amount] + jitter();
  for (let y = 0; y < height; y++) {
    // 行ごとに始まりをずらして、点が縦に並ばないようにする
    let x = width + (y % 3) * 3 + jitter();
    while (x >= width) x -= gap();
    for (; x >= 0; x -= gap()) {
      const i = y * width + x;
      if (isInside(i) && alphaOf(source[i]) !== 0) dots.push([x, y, source[i]]);
    }
  }

  for (const [x, y, pixel] of dots) pixels[y * width + x] = pixel;
  for (const [dx, dy, ratio] of AROUND) {
    for (const [x, y, pixel] of dots) {
      const [toX, toY] = [x + dx, y + dy];
      const i = toY * width + toX;
      if (toX < 0 || toY < 0 || toX >= width || toY >= height || !isInside(i)) continue;
      pixels[i] = blendPixels(fade(pixel, ratio), pixels[i]);
    }
  }
}
