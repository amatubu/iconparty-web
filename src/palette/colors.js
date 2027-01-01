// 色の値とパレットの並び。色は {r, g, b} (0〜255 の整数)、透明は null で表す。
// 並びと計算は元の IconParty (github.com/amatubu/iconparty) の source/Window.c に合わせている。

export const BLACK = Object.freeze({ r: 0, g: 0, b: 0 });
export const WHITE = Object.freeze({ r: 255, g: 255, b: 255 });

export function sameColor(a, b) {
  if (a === null || b === null) return a === b;
  return a.r === b.r && a.g === b.g && a.b === b.b;
}

export function toHex({ r, g, b }) {
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new TypeError(`色の形式が正しくありません: ${hex}`);
  return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) };
}

// 外から受け取った色を確かめ、複製して返す。
export function normalizeColor(color) {
  if (color === null) return null;
  const { r, g, b } = color ?? {};
  if (![r, g, b].every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) {
    throw new TypeError('色は {r, g, b} (0〜255 の整数) か null で指定してください');
  }
  return { r, g, b };
}

// カラーパレット1: 216色。6行36列で、6列ごとに赤が1段ずつ下がる。
export const WEB_COLUMNS = 36;
export const WEB_COLORS = Array.from({ length: 6 * WEB_COLUMNS }, (_, i) => {
  const row = Math.floor(i / WEB_COLUMNS);
  const col = i % WEB_COLUMNS;
  return {
    r: (5 - Math.floor(col / 6)) * 0x33,
    g: (5 - row) * 0x33,
    b: (5 - (col % 6)) * 0x33,
  };
});

// カラーパレット2: 赤、緑、青、灰色の各16段階。赤の列のいちばん下は透明。
export const BASIC_COLUMNS = 4;
export const BASIC_COLORS = Array.from({ length: 16 * BASIC_COLUMNS }, (_, i) => {
  const v = (15 - Math.floor(i / BASIC_COLUMNS)) * 0x11;
  switch (i % BASIC_COLUMNS) {
    case 0: return v === 0 ? null : { r: v, g: 0, b: 0 };
    case 1: return { r: 0, g: v, b: 0 };
    case 2: return { r: 0, g: 0, b: v };
    default: return { r: v, g: v, b: v };
  }
});

const mapChannels = (fn) => ({ r: fn('r'), g: fn('g'), b: fn('b') });

function shift(color, amount) {
  return mapChannels((k) => Math.min(255, Math.max(0, color[k] + amount)));
}

// 明るさの 1 段階。画像を明るく、暗くするときにも使う。
export const TONE_STEP = 0x22;

// ブレンドパレットの中身。tones は明暗5段階、mix は current から previous への5段階。
// 元のアプリと同じく、透明は白として混ぜ、16ビットで平均してから8ビットに切り捨てる。
export function blendTiles(current, previous) {
  const cur = current ?? WHITE;
  const prev = previous ?? WHITE;
  const wide = (c) => mapChannels((k) => c[k] * 0x101);
  const half = (a, b) => mapChannels((k) => (a[k] >> 1) + (b[k] >> 1));
  const narrow = (c) => mapChannels((k) => c[k] >> 8);
  const middle = half(wide(cur), wide(prev));
  return {
    tones: [2, 1, 0, -1, -2].map((n) => shift(cur, n * TONE_STEP)),
    mix: [
      { ...cur },
      narrow(half(middle, wide(cur))),
      narrow(middle),
      narrow(half(middle, wide(prev))),
      { ...prev },
    ],
  };
}
