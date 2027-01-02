import { choosePalette } from './adaptive-palette.js';
import { WEB_COLORS, fromHex } from './palette/colors.js';
import { t } from './i18n.js';

const grays = (count) => Array.from({ length: count }, (_, i) => {
  const v = 255 - (i * 255) / (count - 1);
  return { r: v, g: v, b: v };
});

const colorsOf = (hexes) => hexes.split(' ').map(fromHex);

/**
 * 減色の種類。max があれば、絵に合わせて max 色以下を選ぶ。なければ colors の決まった色を使う。
 * gray は先に明るさだけにすること。決まった色は元アプリの素材 (assets/palettes.json の colorModes) と同じ。
 */
export const REDUCTIONS = {
  adaptive256: { name: t('絵に合わせた256色'), max: 256 },
  adaptive32: { name: t('絵に合わせた32色'), max: 32 },
  adaptive16: { name: t('絵に合わせた16色'), max: 16 },
  web216: { name: t('Webセーフカラー'), colors: WEB_COLORS },
  appleIcon: {
    name: 'Apple Icon Colors',
    colors: colorsOf(
      'ffffcc ffcc99 cc9966 ff6633 33ff99 00bb00 339966 336666 99ffff 0099ff 0000dd 330099 '
      + 'ccccff 9999ff 6666cc 333366 ff66cc 990066 996699 ffffff eeeeee dddddd cccccc bbbbbb '
      + 'aaaaaa 888888 777777 555555 444444 222222 111111 000000 ffff00 dd0000',
    ),
  },
  color16: {
    name: t('16色カラー'),
    colors: colorsOf(
      'ffffff ffff00 ff6600 dd0000 ff0099 330099 0000dd 0099ff '
      + '00bb00 006600 663300 996633 cccccc 888888 444444 000000',
    ),
  },
  gray16: { name: t('16色グレー'), colors: grays(16), gray: true },
  mono: { name: t('白黒'), colors: grays(2), gray: true },
};

/** いちばん近い色の番号を返す関数を作る。同じ色は、一度だけ調べる。 */
function nearestIn(colors) {
  /** 色ごとの、番号に 1 を足した値。0 はまだ調べていない */
  const known = new Uint16Array(1 << 24);
  return (r, g, b) => {
    const key = (r << 16) | (g << 8) | b;
    if (known[key] === 0) {
      let least = Infinity;
      colors.forEach((color, i) => {
        const distance = (color.r - r) ** 2 + (color.g - g) ** 2 + (color.b - b) ** 2;
        if (distance >= least) return;
        least = distance;
        known[key] = i + 1;
      });
    }
    return known[key] - 1;
  };
}

/**
 * 画素の色を、種類ごとの色のうち、いちばん近いものに替える。不透明度は変えず、透明な所はそのままにする。
 * @param {import('./bitmap.js').Bitmap} bitmap
 * @param {Uint8Array | null} mask 1 の所だけを替える。null なら全体
 * @param {{kind: keyof typeof REDUCTIONS, dither?: boolean}} options
 *   dither は、替えた色との差をまだ替えていない隣に配って、足りない色を細かい点で表すこと (Floyd–Steinberg 法)。
 *   差は、範囲の外と透明な所には配らない
 */
export function reduceColors({ width, height, data }, mask, { kind, dither = false }) {
  const { max, colors = choosePalette(data, mask, max), gray = false } = REDUCTIONS[kind];
  const nearest = nearestIn(colors);
  // 今の行と次の行に配られた差。両端に 1 画素ずつ余りを付ける
  let errors = new Float32Array((width + 2) * 3);
  let nextErrors = new Float32Array((width + 2) * 3);
  const channels = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    // 1 行ごとに向きを替えて、点が斜めに流れて見えないようにする
    const step = dither && y % 2 === 1 ? -1 : 1;
    for (let n = 0, x = step === 1 ? 0 : width - 1; n < width; n++, x += step) {
      const i = y * width + x;
      const at = i * 4;
      if ((mask && !mask[i]) || data[at + 3] === 0) continue;
      const slot = (x + 1) * 3;
      if (gray) channels.fill(data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114);
      else for (let c = 0; c < 3; c++) channels[c] = data[at + c];
      for (let c = 0; c < 3; c++) {
        // 範囲を超えた分は捨てて、表せない鮮やかな色の差がたまり続けないようにする
        channels[c] = Math.round(Math.min(Math.max(channels[c] + errors[slot + c], 0), 255));
      }
      const color = colors[nearest(channels[0], channels[1], channels[2])];
      data[at] = color.r;
      data[at + 1] = color.g;
      data[at + 2] = color.b;
      if (!dither) continue;
      const rest = [channels[0] - color.r, channels[1] - color.g, channels[2] - color.b];
      for (let c = 0; c < 3; c++) {
        errors[slot + step * 3 + c] += (rest[c] * 7) / 16;
        nextErrors[slot - step * 3 + c] += (rest[c] * 3) / 16;
        nextErrors[slot + c] += (rest[c] * 5) / 16;
        nextErrors[slot + step * 3 + c] += rest[c] / 16;
      }
    }
    [errors, nextErrors] = [nextErrors, errors];
    nextErrors.fill(0);
  }
}
