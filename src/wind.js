import { packColor } from './bitmap.js';

/** 風の強さと、絵が流れる長さ (ドット数)。「弱い」は元アプリと同じ */
const LENGTHS = { weak: 4, normal: 8, strong: 16 };
export const WIND_POWERS = Object.keys(LENGTHS);
export const WIND_DIRECTIONS = ['right', 'left'];

/** 風の線を引く行の割合と、線の次に必ず空ける行の数 (元アプリと同じ) */
const LINE_RATIO = 1 / 4;
const LINE_GAP = 2;

/**
 * ところどころの行の絵を横に流して、風が吹いているようにする (元アプリの「風」)。
 * 透明な所へは、半透明になって流れる。
 * @param {import('./bitmap.js').Bitmap} bitmap
 * @param {Uint8Array | null} mask 1 の所だけを変え、0 の所の色は使わない。null なら全体
 * @param {{direction: string, power: string, random?: () => number}} options
 *   direction は WIND_DIRECTIONS、power は WIND_POWERS のどれか
 */
export function wind({ width, height, data, pixels }, mask, { direction, power, random = Math.random }) {
  const length = LENGTHS[power];
  const step = direction === 'right' ? 1 : -1;
  // 長く流すほど 1 回に混ぜる割合を減らして、先のほうまで色が届くようにする。長さ 4 で元アプリと同じ 5/16
  const ratio = 1 - (11 / 16) ** (LENGTHS.weak / length);
  const isInside = (i) => mask === null || mask[i] === 1;

  /** 流しても変わらない、一色の行でないか。 */
  const hasPicture = (y) => {
    for (let i = y * width + 1; i < (y + 1) * width; i++) {
      if (isInside(i) && isInside(i - 1) && pixels[i] !== pixels[i - 1]) return true;
    }
    return false;
  };

  const blow = (y) => {
    const start = y * width;
    const source = data.slice(start * 4, (start + width) * 4);
    for (let x = 0; x < width; x++) {
      if (!isInside(start + x)) continue;
      // 色は不透明度を掛けてから混ぜる。遠くの絵から順に重ね、最後に元の絵を重ねる
      const mixed = [0, 0, 0, 0];
      const mix = (from, share) => {
        const alpha = source[from * 4 + 3];
        for (let c = 0; c < 3; c++) mixed[c] += (source[from * 4 + c] * alpha - mixed[c]) * share;
        mixed[3] += (alpha - mixed[3]) * share;
      };
      mix(x, 1);
      for (let shift = length; shift >= 0; shift--) {
        const from = x - shift * step;
        if (from >= 0 && from < width && isInside(start + from)) mix(from, ratio);
      }
      const [r, g, b, sum] = mixed;
      const alpha = Math.round(sum);
      pixels[start + x] = alpha === 0 ? packColor(null) : packColor({ r: r / sum, g: g / sum, b: b / sum }, alpha);
    }
  };

  const rows = [];
  for (let y = 0; y < height; y++) if (hasPicture(y)) rows.push(y);
  const blown = [];
  for (const y of rows) {
    if (blown.length > 0 && y - blown.at(-1) <= LINE_GAP) continue;
    if (random() < LINE_RATIO) blown.push(y);
  }
  // 小さい絵でも、1 行は流す
  if (blown.length === 0 && rows.length > 0) blown.push(rows[Math.floor(random() * rows.length)]);
  blown.forEach(blow);
}
