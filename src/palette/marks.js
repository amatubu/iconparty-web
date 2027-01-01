// カラーパレットの色に付ける印。元アプリの「カラーパレット」のサブメニューにあたる。

import { fromHex, toHex } from './colors.js';
import { DEFAULT_FAVORITES } from './favorites.js';

/** 元アプリの clut 131。assets/palettes.json の color16 と同じ */
const SIXTEEN_COLORS = [
  'ffffff', 'ffff00', 'ff6600', 'dd0000', 'ff0099', '330099', '0000dd', '0099ff',
  '00bb00', '006600', '663300', '996633', 'cccccc', '888888', '444444', '000000',
].map(fromHex);

function marksFor(colors) {
  const marked = new Set(colors.map(toHex));
  return { has: (color) => color !== null && marked.has(toHex(color)) };
}

/** 決まった色に付ける印。お気に入りの初めの色は、Apple Icon Colors と同じ。 */
export const FIXED_MARKS = {
  appleIcon: marksFor(DEFAULT_FAVORITES),
  color16: marksFor(SIXTEEN_COLORS),
};

/** 印の種類。used は、選んでいるレイヤーで使っている色 */
export const MARK_KINDS = ['none', ...Object.keys(FIXED_MARKS), 'used'];

const keyOf = (r, g, b) => (r << 16) | (g << 8) | b;

/** 画像で使っている色に付ける印。半透明の画素は、不透明な同じ色として扱う。 */
export function usedMarks({ data, pixels }) {
  // 写真のように色が多くても速いように、全部の色について 1 ビットずつ持つ
  const used = new Uint32Array(2 ** 24 / 32);
  let transparent = false;
  let last = null;
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] === last) continue;
    last = pixels[i];
    const at = i * 4;
    if (data[at + 3] === 0) {
      transparent = true;
    } else {
      const key = keyOf(data[at], data[at + 1], data[at + 2]);
      used[key >> 5] |= 1 << (key & 31);
    }
  }
  return {
    has(color) {
      if (color === null) return transparent;
      const key = keyOf(color.r, color.g, color.b);
      return (used[key >> 5] & (1 << (key & 31))) !== 0;
    },
  };
}
