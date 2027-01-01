import { packColor } from './bitmap.js';

const TRANSPARENT = packColor(null);

/**
 * ペンが (x, y) にあるときに塗る範囲の左上。
 * 元アプリと同じく、幅と高さの半分 (切り捨て) だけ左上にずらす。
 */
export function penRect({ x, y }, pen) {
  return { left: x - Math.floor(pen.width / 2), top: y - Math.floor(pen.height / 2) };
}

/** 左上が (x, y) の矩形を塗る。画像の外は切り捨てる。 */
export function fillRect(bitmap, x, y, width, height, pixel) {
  const left = Math.max(x, 0);
  const right = Math.min(x + width, bitmap.width);
  if (left >= right) return;
  const bottom = Math.min(y + height, bitmap.height);
  for (let row = Math.max(y, 0); row < bottom; row++) {
    bitmap.pixels.fill(pixel, row * bitmap.width + left, row * bitmap.width + right);
  }
}

/** 矩形の画素 (width × height) を重ねる。透明な所は下を残し、画像の外は切り捨てる。 */
export function stamp(bitmap, { left, top, width, height }, pixels) {
  const right = Math.min(width, bitmap.width - left);
  const bottom = Math.min(height, bitmap.height - top);
  for (let y = Math.max(-top, 0); y < bottom; y++) {
    for (let x = Math.max(-left, 0); x < right; x++) {
      const pixel = pixels[y * width + x];
      if (pixel !== TRANSPARENT) bitmap.pixels[(top + y) * bitmap.width + left + x] = pixel;
    }
  }
}

/** from から to まで、pen の大きさの線を引く。 */
export function drawLine(bitmap, from, to, pen, pixel) {
  const dx = Math.abs(to.x - from.x);
  const dy = Math.abs(to.y - from.y);
  const stepX = from.x < to.x ? 1 : -1;
  const stepY = from.y < to.y ? 1 : -1;
  let { x, y } = from;
  let error = dx - dy;
  for (;;) {
    const { left, top } = penRect({ x, y }, pen);
    fillRect(bitmap, left, top, pen.width, pen.height, pixel);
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

/** (x, y) と同じ色で上下左右につながった範囲を塗る。 */
export function floodFill(bitmap, x, y, pixel) {
  const { width, height, pixels } = bitmap;
  const target = bitmap.get(x, y);
  if (target === pixel) return;
  const stack = [y * width + x];
  while (stack.length > 0) {
    const index = stack.pop();
    if (pixels[index] !== target) continue;
    const rowStart = index - (index % width);
    const rowEnd = rowStart + width;
    let left = index;
    while (left > rowStart && pixels[left - 1] === target) left--;
    let right = index + 1;
    while (right < rowEnd && pixels[right] === target) right++;
    pixels.fill(pixel, left, right);
    for (const neighbor of [-width, width]) {
      if (rowStart + neighbor < 0 || rowStart + neighbor >= width * height) continue;
      for (let i = left + neighbor; i < right + neighbor; i++) {
        // 連続した区間は先頭だけを積む
        if (pixels[i] === target && (i === left + neighbor || pixels[i - 1] !== target)) {
          stack.push(i);
        }
      }
    }
  }
}

/** 画像全体で、(x, y) と同じ色をすべて置き換える。 */
export function replaceColor(bitmap, x, y, pixel) {
  const target = bitmap.get(x, y);
  const { pixels } = bitmap;
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] === target) pixels[i] = pixel;
  }
}
