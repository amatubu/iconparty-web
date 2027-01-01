/**
 * 選択範囲。作ったあとは中身を変えず、変えるときは新しく作る。
 *
 * left、top、width、height は範囲を囲む矩形。mask は矩形の中の 1 ドットごとに、選んでいれば 1、
 * いなければ 0。矩形の全部を選んでいれば null。
 * floating は、動かしたか貼り付けて下の絵から浮いている絵で、base はその下にある画像全体の画素。
 * 浮いている間も、Editor の bitmap は重ねたあとの絵を持つ。浮いていなければ、範囲は必ず画像の中にある。
 * @typedef {{left: number, top: number, width: number, height: number, mask: Uint8Array | null,
 *   floating: {pixels: Uint32Array, base: Uint32Array} | null}} Selection
 */

/** 画像の座標の点を選んでいるかどうか */
export function isSelected({ left, top, width, height, mask }, { x, y }) {
  const column = x - left;
  const row = y - top;
  if (column < 0 || row < 0 || column >= width || row >= height) return false;
  return mask === null || mask[row * width + column] === 1;
}

/**
 * 幅 width、高さ height の画像で、選んだ所と選んでいない所を入れ替える。浮いた絵は固定する。
 * @returns {Selection | null} 何も残らなければ null
 */
export function invertSelection(selection, width, height) {
  let left = width;
  let right = -1;
  let top = -1;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (isSelected(selection, { x, y })) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (top < 0) top = y;
      bottom = y;
    }
  }
  if (right < 0) return null;
  const area = { left, top, width: right - left + 1, height: bottom - top + 1 };
  const mask = Uint8Array.from({ length: area.width * area.height }, (_, i) => {
    const column = i % area.width;
    const point = { x: left + column, y: top + (i - column) / area.width };
    return isSelected(selection, point) ? 0 : 1;
  });
  return { ...area, mask: mask.includes(0) ? mask : null, floating: null };
}

/** 範囲の境目を表す SVG のパス。座標は矩形の左上が原点で、1 ドットが 1 */
export function outlinePath({ width, height, mask }) {
  if (!mask) return `M0 0h${width}v${height}h${-width}z`;
  const at = (x, y) => (x >= 0 && y >= 0 && x < width && y < height ? mask[y * width + x] : 0);
  let path = '';
  // 境目が続く所は、1 本の線にまとめる
  for (let y = 0; y <= height; y++) {
    for (let x = 0, start = 0; x <= width; x++) {
      if (x < width && at(x, y - 1) !== at(x, y)) continue;
      if (x > start) path += `M${start} ${y}h${x - start}`;
      start = x + 1;
    }
  }
  for (let x = 0; x <= width; x++) {
    for (let y = 0, start = 0; y <= height; y++) {
      if (y < height && at(x - 1, y) !== at(x, y)) continue;
      if (y > start) path += `M${x} ${start}v${y - start}`;
      start = y + 1;
    }
  }
  return path;
}
