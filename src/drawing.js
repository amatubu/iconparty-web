import { Bitmap, blendPixels, fadePixel, packColor } from './bitmap.js';

const TRANSPARENT = packColor(null);
const WHITE = packColor({ r: 255, g: 255, b: 255 });

/**
 * ペンが (x, y) にあるときに塗る範囲の左上。
 * 元アプリと同じく、幅と高さの半分 (切り捨て) だけ左上にずらす。
 */
export function penRect({ x, y }, pen) {
  return { left: x - Math.floor(pen.width / 2), top: y - Math.floor(pen.height / 2) };
}

/** 左上が (x, y) の矩形を塗る。画像の外は切り捨てる。 */
function fillRect(bitmap, x, y, width, height, fillRow) {
  const left = Math.max(x, 0);
  const right = Math.min(x + width, bitmap.width);
  if (left >= right) return;
  const bottom = Math.min(y + height, bitmap.height);
  for (let row = Math.max(y, 0); row < bottom; row++) {
    fillRow(row * bitmap.width + left, row * bitmap.width + right);
  }
}

/**
 * 矩形の画素 (width × height) を重ねる。透明な所は下を残し、画像の外は切り捨てる。
 * @param {Partial<import('./selection.js').Overlay>} overlay 重ね方
 */
export function stamp(bitmap, { left, top, width, height }, pixels, { clearsWhite = false, blends = false } = {}) {
  const right = Math.min(width, bitmap.width - left);
  const bottom = Math.min(height, bitmap.height - top);
  for (let y = Math.max(-top, 0); y < bottom; y++) {
    for (let x = Math.max(-left, 0); x < right; x++) {
      const pixel = pixels[y * width + x];
      if (pixel === TRANSPARENT || (clearsWhite && pixel === WHITE)) continue;
      const at = (top + y) * bitmap.width + left + x;
      bitmap.pixels[at] = blends ? blendPixels(fadePixel(pixel), bitmap.pixels[at]) : pixel;
    }
  }
}

/**
 * from から to まで、pen の大きさの線を引く。
 * @param {(start: number, end: number) => void} fillRow 画素の番号 start から end の手前までを塗る。
 *   線の中で重なる所は何度も塗るので、同じ結果になるようにする
 */
export function drawLine(bitmap, from, to, pen, fillRow) {
  const dx = Math.abs(to.x - from.x);
  const dy = Math.abs(to.y - from.y);
  const stepX = from.x < to.x ? 1 : -1;
  const stepY = from.y < to.y ? 1 : -1;
  let { x, y } = from;
  let error = dx - dy;
  for (;;) {
    const { left, top } = penRect({ x, y }, pen);
    fillRect(bitmap, left, top, pen.width, pen.height, fillRow);
    if (x === to.x && y === to.y) return;
    const doubled = error * 2;
    if (doubled > -dy) {
      error -= dy;
      x += stepX;
    }
    if (doubled < dx) {
      error += dx;
      y += stepY;
    }
  }
}

/**
 * (x, y) と同じ色で上下左右につながった範囲を塗る。
 * @param {Uint8Array | null} mask 塗ってよい画素が 1 のマスク。0 の画素は越えて広がらない
 */
export function floodFill(bitmap, x, y, pixel, mask = null) {
  const { width, height, pixels } = bitmap;
  const target = bitmap.get(x, y);
  if (target === pixel) return;
  const fillable = (i) => pixels[i] === target && (mask === null || mask[i] === 1);
  const stack = [y * width + x];
  while (stack.length > 0) {
    const index = stack.pop();
    if (!fillable(index)) continue;
    const rowStart = index - (index % width);
    const rowEnd = rowStart + width;
    let left = index;
    while (left > rowStart && fillable(left - 1)) left--;
    let right = index + 1;
    while (right < rowEnd && fillable(right)) right++;
    pixels.fill(pixel, left, right);
    for (const neighbor of [-width, width]) {
      if (rowStart + neighbor < 0 || rowStart + neighbor >= width * height) continue;
      for (let i = left + neighbor; i < right + neighbor; i++) {
        // 連続した区間は先頭だけを積む
        if (fillable(i) && (i === left + neighbor || !fillable(i - 1))) {
          stack.push(i);
        }
      }
    }
  }
}

/**
 * (x, y) と同じ色の所に印を付ける。画像は変えない。
 * @param {{apart?: boolean, mask?: Uint8Array | null}} options
 *   apart なら離れた所も含め、そうでなければ上下左右につながった所だけにする。mask は floodFill と同じ
 * @returns {Uint8Array} 1 画素ごとに、同じ色の所なら 1、ほかは 0
 */
export function markSameColor(bitmap, x, y, { apart = false, mask = null } = {}) {
  const { width, height, pixels } = bitmap;
  const target = bitmap.get(x, y);
  if (apart) return Uint8Array.from(pixels, (pixel) => (pixel === target ? 1 : 0));
  const filled = new Bitmap(width, height);
  filled.pixels.set(pixels);
  const marker = (target ^ 1) >>> 0;
  floodFill(filled, x, y, marker, mask);
  return Uint8Array.from(pixels, (pixel, i) => (pixel === target && filled.pixels[i] === marker ? 1 : 0));
}
