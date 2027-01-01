import { Bitmap } from './bitmap.js';
import { drawLine } from './drawing.js';

/**
 * 図形の線。どれも矩形いっぱいに描き、線は矩形の中に収まる。元アプリの「図形入力」と同じ種類がある。
 * 印は矩形の中の 1 ドットごとに、線があれば 1、なければ 0 で表す。
 */

/** 線の太さの上限 (ドット数) */
export const MAX_FIGURE_DOTS = 64;

/**
 * 印の付いた所の、内側の縁。外側のいちばん近いドットまでの距離が dots 以内の所で、どの向きでも同じ太さになる。
 * @param {Uint8Array | null} area 矩形の全部なら null
 */
function innerEdge(area, width, height, dots) {
  // 縦に見たときの、外側のドットまでの距離。矩形の外も外側に数える
  const distance = new Uint32Array(width * height);
  const isOutside = (i) => area !== null && area[i] === 0;
  for (let x = 0; x < width; x++) {
    for (let y = 0, far = 0; y < height; y++) {
      const i = y * width + x;
      far = isOutside(i) ? 0 : far + 1;
      distance[i] = far;
    }
    for (let y = height - 1, far = 0; y >= 0; y--) {
      const i = y * width + x;
      far = isOutside(i) ? 0 : far + 1;
      distance[i] = Math.min(distance[i], far);
    }
  }
  const isNear = (x, y) => {
    for (let dx = -dots; dx <= dots; dx++) {
      const column = x + dx;
      const dy = column < 0 || column >= width ? 0 : distance[y * width + column];
      if (dx * dx + dy * dy <= dots * dots) return true;
    }
    return false;
  };
  const marks = new Uint8Array(width * height);
  for (let i = 0; i < marks.length; i++) {
    if (!isOutside(i) && isNear(i % width, Math.floor(i / width))) marks[i] = 1;
  }
  return marks;
}

/** 矩形に内接する楕円の中。ドットの中心が楕円の中にあれば含める。 */
function ellipseArea(width, height) {
  const area = new Uint8Array(width * height);
  for (let i = 0; i < area.length; i++) {
    const dx = ((i % width) * 2 + 1) / width - 1;
    const dy = (Math.floor(i / width) * 2 + 1) / height - 1;
    if (dx * dx + dy * dy <= 1) area[i] = 1;
  }
  return area;
}

/**
 * 点を順につなぐ線を、dots 四方のペンで引く。点はペンの左上の位置で表す。
 * @param {{horizontal?: boolean, vertical?: boolean}} mirror
 *   左右対称か上下対称になるように、引いた線を反転したものも重ねる
 */
function lines(width, height, dots, points, { horizontal = false, vertical = false } = {}) {
  const canvas = new Bitmap(width, height);
  const pen = { width: Math.min(dots, width), height: Math.min(dots, height) };
  // drawLine は、点をペンの中央として描く
  const center = ({ x, y }) => ({ x: x + Math.floor(pen.width / 2), y: y + Math.floor(pen.height / 2) });
  for (let i = 1; i < points.length; i++) {
    drawLine(canvas, center(points[i - 1]), center(points[i]), pen, (from, to) => canvas.pixels.fill(1, from, to));
  }
  return Uint8Array.from(canvas.pixels, (mark, i) => {
    const x = i % width;
    const y = Math.floor(i / width);
    const at = (column, row) => canvas.get(column, row) === 1;
    const [right, bottom] = [width - 1 - x, height - 1 - y];
    return mark === 1 || (horizontal && at(right, y)) || (vertical && at(x, bottom)) ||
      (horizontal && vertical && at(right, bottom)) ? 1 : 0;
  });
}

const FIGURES = {
  edge: ({ width, height, dots, mask }) => innerEdge(mask, width, height, dots),
  ellipse: ({ width, height, dots }) => innerEdge(ellipseArea(width, height), width, height, dots),
  triangle: ({ width, height, dots, right, bottom }) => lines(
    width, height, dots,
    [{ x: Math.floor(right / 2), y: 0 }, { x: 0, y: bottom }, { x: right, y: bottom }],
    { horizontal: true },
  ),
  invertedTriangle: ({ width, height, dots, right, bottom }) => lines(
    width, height, dots,
    [{ x: Math.floor(right / 2), y: bottom }, { x: 0, y: 0 }, { x: right, y: 0 }],
    { horizontal: true },
  ),
  diamond: ({ width, height, dots, right, bottom }) => lines(
    width, height, dots,
    [{ x: Math.floor(right / 2), y: 0 }, { x: 0, y: Math.floor(bottom / 2) }],
    { horizontal: true, vertical: true },
  ),
  fallingDiagonal: ({ width, height, dots, right, bottom }) => lines(
    width, height, dots, [{ x: 0, y: 0 }, { x: right, y: bottom }],
  ),
  risingDiagonal: ({ width, height, dots, right, bottom }) => lines(
    width, height, dots, [{ x: right, y: 0 }, { x: 0, y: bottom }],
  ),
};

export const FIGURE_KINDS = Object.keys(FIGURES);

/**
 * 図形の線の印を作る。
 * @param {string} kind FIGURE_KINDS のどれか。edge は、印 mask の形に沿った内側の枠線
 * @param {{width: number, height: number, dots: number, mask?: Uint8Array | null}} options
 *   dots は線の太さ。mask は矩形の中で選んでいる所で、全部なら null
 * @returns {Uint8Array}
 */
export function figureMarks(kind, { width, height, dots, mask = null }) {
  // ペンの左上が動ける、右と下の端
  const right = Math.max(width - dots, 0);
  const bottom = Math.max(height - dots, 0);
  return FIGURES[kind]({ width, height, dots, mask, right, bottom });
}
