import { MAX_IMAGE_SIDE } from './resize.js';

/** 開ける画素数の上限。PNG と同じで、iPad の Safari が canvas で扱える上限でもある */
export const MAX_PIXELS = 4096 * 4096;

/** 縮小して開くときに選べる、長い辺のドット数 */
const SHRUNK_SIDES = [2048, 1024, 512, 256, 128];
/** 初めに選んでおく、長い辺のドット数 */
export const DEFAULT_SHRUNK_SIDE = 1024;

/** 開く前に、縮小するかどうかを尋ねる大きさか */
export const isLarge = ({ width, height }) => Math.max(width, height) > MAX_IMAGE_SIDE;

/** 縦横の比を保ち、長い辺を side にした大きさ */
export function fitTo({ width, height }, side) {
  const ratio = side / Math.max(width, height);
  const scale = (length) => Math.max(Math.round(length * ratio), 1);
  return { width: scale(width), height: scale(height) };
}

/** 縦横の比を保ち、box からはみ出さない、いちばん大きい大きさ。box より小さければそのまま */
export function fitInside({ width, height }, box) {
  const ratio = Math.min(box.width / width, box.height / height, 1);
  const scale = (length) => Math.max(Math.round(length * ratio), 1);
  return { width: scale(width), height: scale(height) };
}

const greatestDivisor = (a, b) => {
  while (b !== 0) [a, b] = [b, a % b];
  return a;
};

/**
 * ドット絵を整数倍に拡大した絵なら、その倍率。そうでなければ 1。
 * 色の変わり目が、どれも左上から同じ間隔に並ぶことで見分ける。
 * @param {import('./bitmap.js').Bitmap} bitmap
 */
export function enlargementOf({ width, height, pixels }) {
  const found = greatestDivisor(width, height);
  let size = found;
  let plain = true;
  for (let y = 0; y < height && size > 1; y++) {
    for (let x = 0; x < width && size > 1; x++) {
      const i = y * width + x;
      const changesAcross = x > 0 && pixels[i] !== pixels[i - 1];
      const changesDown = y > 0 && pixels[i] !== pixels[i - width];
      if (!changesAcross && !changesDown) continue;
      plain = false;
      if (changesAcross) size = greatestDivisor(size, x);
      if (changesDown) size = greatestDivisor(size, y);
    }
  }
  return plain ? 1 : size;
}

/** 大きい画像を開くときに選べる大きさ。大きい順で、開けるならそのままの大きさも入れる。 */
export function openingSizes({ width, height }) {
  const sizes = SHRUNK_SIDES.filter((side) => side < Math.max(width, height))
    .map((side) => ({ side, ...fitTo({ width, height }, side) }));
  if (width * height <= MAX_PIXELS) sizes.unshift({ side: Math.max(width, height), width, height });
  return sizes;
}
