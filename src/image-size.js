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

/** 大きい画像を開くときに選べる大きさ。大きい順で、開けるならそのままの大きさも入れる。 */
export function openingSizes({ width, height }) {
  const sizes = SHRUNK_SIDES.filter((side) => side < Math.max(width, height))
    .map((side) => ({ side, ...fitTo({ width, height }, side) }));
  if (width * height <= MAX_PIXELS) sizes.unshift({ side: Math.max(width, height), width, height });
  return sizes;
}
