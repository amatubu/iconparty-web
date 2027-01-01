import { Bitmap } from './bitmap.js';
import { boundsOf } from './selection.js';

/**
 * 反転したり回したりする絵。left、top、width、height、mask の意味は選択範囲 (Selection) と同じで、
 * pixels は矩形の中の画素。
 * @typedef {{left: number, top: number, width: number, height: number, mask: Uint8Array | null,
 *   pixels: Uint32Array}} Picture
 */

/**
 * rect の各ドットに、from(x, y) が返す番号の画素を移した絵を返す。色は混ぜない。
 * 番号が負の所と、元の絵で選んでいない所は、選んでいない透明な所になる。
 * @returns {Picture}
 */
function remap(picture, { left, top, width, height }, from) {
  const pixels = new Uint32Array(width * height);
  const mask = new Uint8Array(width * height);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const source = from(x, y);
      if (source < 0 || (picture.mask && !picture.mask[source])) continue;
      pixels[i] = picture.pixels[source];
      mask[i] = 1;
    }
  }
  return { left, top, width, height, mask: mask.includes(0) ? mask : null, pixels };
}

/** その場で左右に、vertical なら上下に反転する。 */
export function flipPicture(picture, { vertical = false } = {}) {
  const { width, height } = picture;
  return remap(picture, picture, vertical
    ? (x, y) => (height - 1 - y) * width + x
    : (x, y) => y * width + width - 1 - x);
}

/**
 * 矩形の中心の周りに、時計回りに angle 度だけ回す。いちばん近い画素をそのまま使うので、色は混ざらない。
 * 90 度の倍数では、どのドットも欠けたり増えたりしない。
 */
export function rotatePicture(picture, angle) {
  const turn = ((angle % 360) + 360) % 360;
  return turn % 90 === 0 ? rotateQuarters(picture, turn / 90) : rotateFreely(picture, turn);
}

function rotateQuarters(picture, quarters) {
  const { left, top, width, height } = picture;
  const last = width * height - 1;
  if (quarters === 0) return picture;
  if (quarters === 2) return remap(picture, picture, (x, y) => last - (y * width + x));
  // 縦横の差が奇数だと中心が半ドットずれる。続けて 2 回回すと元の位置に戻るように、0 の側へ丸める
  const shift = Math.trunc((width - height) / 2);
  const rect = { left: left + shift, top: top - shift, width: height, height: width };
  return remap(picture, rect, quarters === 1
    ? (x, y) => (height - 1 - x) * width + y
    : (x, y) => x * width + width - 1 - y);
}

/** ドットの境目にちょうど重なる所が、計算の誤差でばらばらに分かれないように足す、ごく小さな数 */
const EPSILON = 1e-9;

function rotateFreely(picture, angle) {
  const { left, top, width, height } = picture;
  const radians = (angle * Math.PI) / 180;
  const [sin, cos] = [Math.sin(radians), Math.cos(radians)];
  // 回したあとの絵が必ず入るように、四方に余白を付けた矩形。中心は元の矩形と同じ
  const margin = Math.ceil(Math.hypot(width, height) / 2);
  const box = { width: width + margin * 2, height: height + margin * 2 };
  /** box のドットに来る、元の絵の画素の番号。なければ -1 */
  const from = (x, y) => {
    const dx = x + 0.5 - box.width / 2;
    const dy = y + 0.5 - box.height / 2;
    const column = Math.floor(dx * cos + dy * sin + width / 2 + EPSILON);
    const row = Math.floor(dy * cos - dx * sin + height / 2 + EPSILON);
    return column >= 0 && row >= 0 && column < width && row < height ? row * width + column : -1;
  };
  const corners = [];
  for (let y = 0; y < box.height; y++) {
    let first = -1;
    let last = -1;
    for (let x = 0; x < box.width; x++) {
      const source = from(x, y);
      if (source < 0 || (picture.mask && !picture.mask[source])) continue;
      if (first < 0) first = x;
      last = x;
    }
    if (first >= 0) corners.push({ x: first, y }, { x: last, y });
  }
  // 1 ドットだけ選んだ所が、どのドットの中心にも来ないことがある
  if (corners.length === 0) return picture;
  const inner = boundsOf(corners);
  const rect = { ...inner, left: left - margin + inner.left, top: top - margin + inner.top };
  return remap(picture, rect, (x, y) => from(x + inner.left, y + inner.top));
}

/** 画像の全体を convert (flipPicture か rotatePicture を使う関数) で変えた、新しい画像を返す。 */
export function transformBitmap({ width, height, pixels }, convert) {
  const picture = convert({ left: 0, top: 0, width, height, mask: null, pixels });
  const bitmap = new Bitmap(picture.width, picture.height);
  bitmap.pixels.set(picture.pixels);
  return bitmap;
}
