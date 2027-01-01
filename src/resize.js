import { Bitmap } from './bitmap.js';

/**
 * 新しく作るときと、サイズを変えるときの、縦横それぞれの上限。
 * 描くたびに画像全体を写し取るので、タブレットでも無理なく描ける大きさにする。
 */
export const MAX_IMAGE_SIDE = 2048;

/** まだ「新規」を使っていないときの、絵の大きさ */
export const DEFAULT_SIZE = { width: 96, height: 64 };

/** 幅か高さとして使えるか。上限より大きい絵を開いているときは、今の大きさ (current) までは使える。 */
export function isValidSide(side, current = 0) {
  return Number.isInteger(side) && side >= 1 && side <= Math.max(MAX_IMAGE_SIDE, current);
}

/** 欄に入れた数を、ドット数にする。unit は 'dots' か 'percent'、side は今のドット数 */
export function toDots(value, unit, side) {
  return unit === 'percent' ? Math.round((side * value) / 100) : value;
}

/** ドット数を、欄に入れる数にする。% は小数第2位まで */
export function fromDots(dots, unit, side) {
  return unit === 'percent' ? Math.round((dots / side) * 10000) / 100 : dots;
}

/**
 * 余白を足したり切り取ったりして、大きさを変えた新しい画像を返す。
 * @param {{width: number, height: number, horizontal?: number, vertical?: number,
 *   fill?: import('./bitmap.js').Color}} options
 *   horizontal と vertical は元の絵を置く位置で、0 が左と上、0.5 が中央、1 が右と下。fill は余白の色
 */
export function resizeCanvas(bitmap, { width, height, horizontal = 0, vertical = 0, fill = null }) {
  const resized = new Bitmap(width, height, fill);
  const left = Math.floor((width - bitmap.width) * horizontal);
  const top = Math.floor((height - bitmap.height) * vertical);
  const from = Math.max(-left, 0);
  const to = Math.min(bitmap.width, width - left);
  for (let y = Math.max(-top, 0); y < Math.min(bitmap.height, height - top); y++) {
    const row = y * bitmap.width;
    resized.pixels.set(bitmap.pixels.subarray(row + from, row + to), (top + y) * width + left + from);
  }
  return resized;
}

/** 絵ごと拡大縮小した新しい画像を返す。いちばん近い画素をそのまま使うので、色は混ざらない。 */
export function scaleImage(bitmap, { width, height }) {
  const scaled = new Bitmap(width, height, null);
  const nearest = (i, size, original) => Math.floor(((i + 0.5) * original) / size);
  const columns = Array.from({ length: width }, (_, x) => nearest(x, width, bitmap.width));
  for (let y = 0; y < height; y++) {
    const row = nearest(y, height, bitmap.height) * bitmap.width;
    for (let x = 0; x < width; x++) scaled.pixels[y * width + x] = bitmap.pixels[row + columns[x]];
  }
  return scaled;
}
