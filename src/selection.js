import { Bitmap, alphaOf, copyRect, packColor } from './bitmap.js';
import { drawLine, floodFill } from './drawing.js';

/**
 * 浮いている絵の重ね方。clearsWhite は白い所で下の絵を見せること (元アプリの「透明」)、
 * blends は下の絵と半分ずつ混ぜること (元アプリの「ブレンド」)。両方を一緒に使える。
 * @typedef {{clearsWhite: boolean, blends: boolean}} Overlay
 */

/**
 * 選択範囲。作ったあとは中身を変えず、変えるときは新しく作る。
 *
 * left、top、width、height は範囲を囲む矩形。mask は矩形の中の 1 ドットごとに、選んでいれば 1、
 * いなければ 0。矩形の全部を選んでいれば null。
 * floating は、動かしたか貼り付けて下の絵から浮いている絵で、base はその下にある画像全体の画素。
 * overlay は重ね方で、なければ、どちらもしない。
 * 浮いている間も、Editor の bitmap は重ねたあとの絵を持つ。浮いていなければ、範囲は必ず画像の中にある。
 * @typedef {{left: number, top: number, width: number, height: number, mask: Uint8Array | null,
 *   floating: {pixels: Uint32Array, base: Uint32Array} | null, overlay?: Overlay}} Selection
 */

/** 画像の座標の点を選んでいるかどうか */
export function isSelected({ left, top, width, height, mask }, { x, y }) {
  const column = x - left;
  const row = y - top;
  if (column < 0 || row < 0 || column >= width || row >= height) return false;
  return mask === null || mask[row * width + column] === 1;
}

/** すべての点を含む矩形。両端を含む。 */
export function boundsOf(points) {
  let { x: left, y: top } = points[0];
  let [right, bottom] = [left, top];
  for (const { x, y } of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/** 矩形を、画像 (width と height を持つもの) の中に切り取る。重ならなければ null */
function clip(area, image) {
  const left = Math.max(area.left, 0);
  const top = Math.max(area.top, 0);
  const width = Math.min(area.left + area.width, image.width) - left;
  const height = Math.min(area.top + area.height, image.height) - top;
  return width > 0 && height > 0 ? { left, top, width, height } : null;
}

/** @returns {Selection | null} */
export function selectRect(area, image) {
  const rect = clip(area, image);
  return rect && { ...rect, mask: null, floating: null };
}

/**
 * area の中で、test(x, y) が真になる所を選ぶ。画像の外は切り捨てる。
 * @returns {Selection | null} 選ぶ所がなければ null
 */
export function selectWhere(area, image, test) {
  const rect = clip(area, image);
  if (!rect) return null;
  const points = [];
  const selected = new Uint8Array(rect.width * rect.height);
  for (let row = 0; row < rect.height; row++) {
    let first = -1;
    let last = -1;
    for (let column = 0; column < rect.width; column++) {
      if (!test(rect.left + column, rect.top + row)) continue;
      selected[row * rect.width + column] = 1;
      if (first < 0) first = column;
      last = column;
    }
    if (first >= 0) points.push({ x: first, y: row }, { x: last, y: row });
  }
  if (points.length === 0) return null;
  const { left, top, width, height } = boundsOf(points);
  const mask = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const start = (top + row) * rect.width + left;
    mask.set(selected.subarray(start, start + width), row * width);
  }
  return {
    left: rect.left + left,
    top: rect.top + top,
    width,
    height,
    mask: mask.includes(0) ? mask : null,
    floating: null,
  };
}

/** area に内接する楕円を選ぶ。ドットの中心が楕円の中にあれば選ぶ。 */
export function selectEllipse(area, image) {
  const radiusX = area.width / 2;
  const radiusY = area.height / 2;
  return selectWhere(area, image, (x, y) => {
    const dx = (x + 0.5 - area.left) / radiusX - 1;
    const dy = (y + 0.5 - area.top) / radiusY - 1;
    return dx * dx + dy * dy <= 1;
  });
}

const DOT = { width: 1, height: 1 };

/** 点を順につなぎ、終わりと始めを直線で結んで、囲んだ所を選ぶ。線の上のドットも含む。 */
export function selectLasso(points, image) {
  const area = boundsOf(points);
  // 周りに 1 ドットの余白を付けて、角から線の外側を塗る。塗られなかった所が、線の上と内側になる
  const [inside, line, outside] = [0, 1, 2];
  const canvas = new Bitmap(area.width + 2, area.height + 2);
  const toCanvas = ({ x, y }) => ({ x: x - area.left + 1, y: y - area.top + 1 });
  canvas.pixels.fill(inside);
  const fillLine = (from, to) => canvas.pixels.fill(line, from, to);
  points.forEach((point, i) => {
    drawLine(canvas, toCanvas(points.at(i - 1)), toCanvas(point), DOT, fillLine);
  });
  floodFill(canvas, 0, 0, outside);
  return selectWhere(area, image, (x, y) => {
    const at = toCanvas({ x, y });
    return canvas.get(at.x, at.y) !== outside;
  });
}

/**
 * 画像の点と同じ色の所を選ぶ。点は画像の中にあること。
 * @param {boolean} apart 真なら離れた所も選び、偽なら上下左右につながった所だけを選ぶ
 */
export function selectColor(bitmap, { x, y }, apart) {
  const color = bitmap.get(x, y);
  const area = { left: 0, top: 0, width: bitmap.width, height: bitmap.height };
  if (apart) return selectWhere(area, bitmap, (px, py) => bitmap.get(px, py) === color);
  const filled = new Bitmap(bitmap.width, bitmap.height);
  filled.pixels.set(bitmap.pixels);
  const marker = (color ^ 1) >>> 0;
  floodFill(filled, x, y, marker);
  return selectWhere(
    area, bitmap, (px, py) => bitmap.get(px, py) === color && filled.get(px, py) === marker,
  );
}

/**
 * 浮いている絵を固定した選択範囲。画像の外の所は切り捨てる。
 * @returns {Selection | null} 画像の中に選んだ所がなければ null
 */
export function settleSelection(selection, image) {
  if (!selection.floating) return selection;
  return selectWhere(selection, image, (x, y) => isSelected(selection, { x, y }));
}

/**
 * 画像から選んだ所を切り抜く。大きさは選択範囲を囲む矩形で、選んでいない所は透明にする。
 * @returns {Bitmap | null} 画像の中に選んだ所がなければ null
 */
export function cropToSelection(image, selection) {
  const area = settleSelection(selection, image);
  if (!area) return null;
  const { width, height, mask } = area;
  const cropped = new Bitmap(width, height);
  const pixels = copyRect(image.pixels, image.width, area);
  for (let i = 0; i < pixels.length; i++) {
    if (mask === null || mask[i] === 1) cropped.pixels[i] = pixels[i];
  }
  return cropped;
}

const WHITE = packColor({ r: 255, g: 255, b: 255 });

/**
 * 範囲の外側から続く白と透明を除き、絵の輪郭に沿わせる。絵に囲まれた内側の白と透明は残す。
 * @returns {Selection | null} 白と透明だけなら null
 */
export function trimBlank(selection, bitmap) {
  const { left, top, width, height } = selection;
  // 周りに 1 ドットの余白を付けて、角から塗る。塗られた所が、除く所になる
  const [blank, drawn, outside] = [0, 1, 2];
  const canvas = new Bitmap(width + 2, height + 2);
  canvas.pixels.fill(blank);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const point = { x: left + x, y: top + y };
      if (!isSelected(selection, point)) continue;
      const pixel = bitmap.get(point.x, point.y);
      if (pixel !== WHITE && alphaOf(pixel) !== 0) canvas.pixels[(y + 1) * canvas.width + x + 1] = drawn;
    }
  }
  floodFill(canvas, 0, 0, outside);
  return selectWhere(selection, bitmap, (x, y) =>
    isSelected(selection, { x, y }) && canvas.get(x - left + 1, y - top + 1) !== outside);
}

/** 同じ所を選んでいるかどうか。浮いているかどうかは比べない。 */
export function sameArea(a, b) {
  return (
    a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height &&
    (a.mask === b.mask ||
      (a.mask !== null && b.mask !== null && a.mask.every((value, i) => value === b.mask[i])))
  );
}

/**
 * 選択範囲 base に、piece を加えるか、piece を除く。範囲が変わるときは、浮いた絵を固定する。
 * @param {Selection | null} base
 * @param {Selection | null} piece
 * @param {'add' | 'subtract'} mode
 * @returns {Selection | null} 変わらなければ base をそのまま返す。何も残らなければ null
 */
export function combineSelections(base, piece, mode, image) {
  if (!base) return mode === 'add' ? piece : null;
  if (!piece) return base;
  const area = { ...base };
  if (mode === 'add') {
    area.left = Math.min(base.left, piece.left);
    area.top = Math.min(base.top, piece.top);
    area.width = Math.max(base.left + base.width, piece.left + piece.width) - area.left;
    area.height = Math.max(base.top + base.height, piece.top + piece.height) - area.top;
  }
  let changed = false;
  const combined = selectWhere(area, image, (x, y) => {
    const inBase = isSelected(base, { x, y });
    const result = mode === 'add'
      ? inBase || isSelected(piece, { x, y })
      : inBase && !isSelected(piece, { x, y });
    if (result !== inBase) changed = true;
    return result;
  });
  return changed ? combined : base;
}

/**
 * 画像の中で、選んだ所と選んでいない所を入れ替える。浮いた絵は固定する。
 * @returns {Selection | null} 何も残らなければ null
 */
export function invertSelection(selection, image) {
  const area = { left: 0, top: 0, width: image.width, height: image.height };
  return selectWhere(area, image, (x, y) => !isSelected(selection, { x, y }));
}

/**
 * 選択範囲の周りに dots ドットの余白を付けた矩形の中で、印を dots ドット分だけ隣へ広げる。
 * @param {boolean} marked 選んだ所の印を広げるなら真、選んでいない所の印を広げるなら偽
 * @param {boolean} corners 真なら斜めの隣にも、偽なら上下左右の隣だけに広げる
 * @returns {{area: {left: number, top: number, width: number, height: number},
 *   has: (x: number, y: number) => boolean}} has は画像の座標の点に印があるかどうか
 */
function spread(selection, marked, dots, corners) {
  const area = {
    left: selection.left - dots,
    top: selection.top - dots,
    width: selection.width + dots * 2,
    height: selection.height + dots * 2,
  };
  const { left, top, width, height } = area;
  let marks = new Uint8Array(width * height);
  for (let i = 0; i < marks.length; i++) {
    const point = { x: left + (i % width), y: top + Math.floor(i / width) };
    marks[i] = isSelected(selection, point) === marked ? 1 : 0;
  }
  const reach = (x, y) => (corners ? Math.max(Math.abs(x), Math.abs(y)) : Math.abs(x) + Math.abs(y));
  const neighbors = [-1, 0, 1]
    .flatMap((y) => [-1, 0, 1].map((x) => ({ x, y })))
    .filter(({ x, y }) => reach(x, y) === 1);
  for (let step = 0; step < dots; step++) {
    const next = marks.slice();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!marks[y * width + x]) continue;
        for (const near of neighbors) {
          const column = x + near.x;
          const row = y + near.y;
          if (column >= 0 && row >= 0 && column < width && row < height) next[row * width + column] = 1;
        }
      }
    }
    marks = next;
  }
  return { area, has: (x, y) => marks[(y - top) * width + x - left] === 1 };
}

/** 選択範囲を dots ドット分だけ広げる。画像の外は切り捨て、浮いた絵は固定する。 */
export function expandSelection(selection, image, { dots, corners }) {
  const { area, has } = spread(selection, true, dots, corners);
  return selectWhere(area, image, has);
}

/**
 * 選択範囲を dots ドット分だけ狭める。画像の端に接した側も狭める。浮いた絵は固定する。
 * @returns {Selection | null} 何も残らなければ null
 */
export function shrinkSelection(selection, image, { dots, corners }) {
  const { area, has } = spread(selection, false, dots, corners);
  return selectWhere(area, image, (x, y) => !has(x, y));
}

/**
 * 選択範囲のすぐ外側を、dots ドットの幅で選ぶ。中の絵にかからないので、塗るとふちどりになる。
 * @returns {Selection | null} 画像の中に外側がなければ null
 */
export function selectBorder(selection, image, { dots, corners }) {
  const { area, has } = spread(selection, true, dots, corners);
  return selectWhere(area, image, (x, y) => has(x, y) && !isSelected(selection, { x, y }));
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
