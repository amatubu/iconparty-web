/**
 * 塗りの模様。8×8 ドットのくり返しで、8 個の数が上からの行、各行の最上位ビットが左端を表す。
 * ビットが 1 の所は前景色、0 の所は背景色で塗る。
 * @typedef {Uint8Array} Pattern
 */

/** 16 進 16 桁の文字列 (assets/patterns.json の形) を模様にする。 @returns {Pattern} */
export function parsePattern(hex) {
  return Uint8Array.from(hex.match(/../g), (row) => parseInt(row, 16));
}

/** 前景色だけの模様 */
export const SOLID = parsePattern('ffffffffffffffff');

export const isSolid = (pattern) => pattern.every((row) => row === 0xff);

/** 画像の座標の点が前景色になるかどうか。別々に塗ってもつながるように、模様の位置は画像にそろえる。 */
export function isForeAt(pattern, x, y) {
  return ((pattern[y & 7] >> (7 - (x & 7))) & 1) === 1;
}
