const MAX_STEPS = 200;
const MAX_BYTES = 64 * 1024 * 1024;

/** before と after で違う画素を囲む矩形。違いがなければ null。 */
function changedRect(before, after, width) {
  let left = width;
  let right = -1;
  let top = -1;
  let bottom = -1;
  for (let i = 0; i < after.length; i++) {
    if (before[i] === after[i]) continue;
    const x = i % width;
    const y = (i - x) / width;
    if (x < left) left = x;
    if (x > right) right = x;
    if (top < 0) top = y;
    bottom = y;
  }
  return right < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 };
}

function copyRect(pixels, stride, rect) {
  const copy = new Uint32Array(rect.width * rect.height);
  for (let row = 0; row < rect.height; row++) {
    const start = (rect.top + row) * stride + rect.left;
    copy.set(pixels.subarray(start, start + rect.width), row * rect.width);
  }
  return copy;
}

function pasteRect(pixels, stride, rect, source) {
  for (let row = 0; row < rect.height; row++) {
    const line = source.subarray(row * rect.width, (row + 1) * rect.width);
    pixels.set(line, (rect.top + row) * stride + rect.left);
  }
}

/** 多段の取り消しとやり直し。変わった矩形だけを覚える。 */
export class History {
  #undoSteps = [];
  #redoSteps = [];
  #bytes = 0;
  /** 取り消せる最初の段階より前の状態を表す目印 */
  #base = {};

  constructor(bitmap) {
    this.bitmap = bitmap;
  }

  get canUndo() {
    return this.#undoSteps.length > 0;
  }

  get canRedo() {
    return this.#redoSteps.length > 0;
  }

  /** 今の状態を表す目印。同じ状態に戻ると同じ値になる。 */
  get revision() {
    return this.#undoSteps.at(-1) ?? this.#base;
  }

  /** before (操作前の全画素) から今の画像への変化を 1 段階として記録する。 */
  record(before) {
    const { pixels, width } = this.bitmap;
    const rect = changedRect(before, pixels, width);
    if (!rect) return;
    for (const step of this.#redoSteps) this.#bytes -= sizeOf(step);
    this.#redoSteps = [];
    const step = {
      rect,
      before: copyRect(before, width, rect),
      after: copyRect(pixels, width, rect),
    };
    this.#undoSteps.push(step);
    this.#bytes += sizeOf(step);
    while (
      this.#undoSteps.length > MAX_STEPS ||
      (this.#bytes > MAX_BYTES && this.#undoSteps.length > 1)
    ) {
      this.#base = this.#undoSteps.shift();
      this.#bytes -= sizeOf(this.#base);
    }
  }

  undo() {
    const step = this.#undoSteps.pop();
    if (!step) return;
    pasteRect(this.bitmap.pixels, this.bitmap.width, step.rect, step.before);
    this.#redoSteps.push(step);
  }

  redo() {
    const step = this.#redoSteps.pop();
    if (!step) return;
    pasteRect(this.bitmap.pixels, this.bitmap.width, step.rect, step.after);
    this.#undoSteps.push(step);
  }
}

function sizeOf(step) {
  return step.before.byteLength + step.after.byteLength;
}
