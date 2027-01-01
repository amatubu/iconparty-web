import { copyRect, pasteRect } from './bitmap.js';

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

/**
 * 多段の取り消しとやり直し。画像は変わった矩形だけを覚える。
 * 画像サイズを変えた段階は、変える前と後の Bitmap をそのまま持つ。戻したときは bitmap が別のものに替わる。
 * 選択範囲 (Editor の selection) も一緒に戻す。中身は変えないので、参照だけを持つ。
 */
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

  /** 最後の段階。なければ undefined */
  get lastStep() {
    return this.#undoSteps.at(-1);
  }

  /** 今の画像を表す目印。同じ画像に戻ると同じ値になり、選択範囲だけの変化では変わらない。 */
  get revision() {
    return this.lastStep?.revision ?? this.#base;
  }

  /**
   * 操作前から今への変化を 1 段階として記録する。
   * @param {Uint32Array} before 操作前の全画素
   * @param {{before: object | null, after: object | null}} selection 操作前と今の選択範囲
   */
  record(before, selection) {
    const { pixels, width } = this.bitmap;
    const rect = changedRect(before, pixels, width);
    if (!rect && selection.before === selection.after) return;
    this.#push({
      rect,
      before: rect && copyRect(before, width, rect),
      after: rect && copyRect(pixels, width, rect),
      selection,
      revision: rect ? {} : this.revision,
    });
  }

  /**
   * 大きさの違う画像への差し替えを 1 段階として記録する。今の画像は、戻すときのためにそのまま残す。
   * @param {Bitmap} bitmap 新しい画像
   */
  replaceBitmap(bitmap, selection) {
    const bitmaps = { before: this.bitmap, after: bitmap };
    this.bitmap = bitmap;
    this.#push({ rect: null, bitmaps, selection, revision: {} });
  }

  #push(step) {
    for (const undone of this.#redoSteps) this.#bytes -= sizeOf(undone);
    this.#redoSteps = [];
    this.#undoSteps.push(step);
    this.#bytes += sizeOf(step);
    while (
      this.#undoSteps.length > MAX_STEPS ||
      (this.#bytes > MAX_BYTES && this.#undoSteps.length > 1)
    ) {
      const dropped = this.#undoSteps.shift();
      this.#base = dropped.revision;
      this.#bytes -= sizeOf(dropped);
    }
  }

  /** 1 段階戻し、戻した段階を返す。なければ undefined */
  undo() {
    const step = this.#undoSteps.pop();
    if (!step) return undefined;
    if (step.bitmaps) this.bitmap = step.bitmaps.before;
    if (step.rect) pasteRect(this.bitmap.pixels, this.bitmap.width, step.rect, step.before);
    this.#redoSteps.push(step);
    return step;
  }

  /** 1 段階進め、進めた段階を返す。なければ undefined */
  redo() {
    const step = this.#redoSteps.pop();
    if (!step) return undefined;
    if (step.bitmaps) this.bitmap = step.bitmaps.after;
    if (step.rect) pasteRect(this.bitmap.pixels, this.bitmap.width, step.rect, step.after);
    this.#undoSteps.push(step);
    return step;
  }
}

function sizeOf({ rect, before, after, bitmaps, selection }) {
  let bytes = rect ? before.byteLength + after.byteLength : 0;
  if (bitmaps) bytes += bitmaps.before.data.byteLength + bitmaps.after.data.byteLength;
  // 浮いた絵とその下の絵は、マスクは、同じものを持つ段階が続くので、現れた段階だけで数える
  const mask = selection.after?.mask;
  if (mask && mask !== selection.before?.mask) bytes += mask.byteLength;
  for (const part of ['pixels', 'base']) {
    const data = selection.after?.floating?.[part];
    if (data && data !== selection.before?.floating?.[part]) bytes += data.byteLength;
  }
  return bytes;
}
