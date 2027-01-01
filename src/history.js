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
 * レイヤーの並びと、多段の取り消しとやり直し。描いた段階は、変わった矩形だけを覚える。
 * レイヤーの並び (layers) は中身を変えずに差し替えるので、並べ替えや画像サイズの変更は、前と後の並びへの参照で覚える。
 * 選んでいるレイヤー (activeId) と選択範囲 (Editor の selection) も一緒に戻す。
 * @typedef {import('./layers.js').Layer} Layer
 */
export class History {
  #undoSteps = [];
  #redoSteps = [];
  #bytes = 0;
  /** 取り消せる最初の段階より前の状態を表す目印 */
  #base = {};

  /** @param {Layer[]} layers */
  constructor(layers, activeId) {
    this.layers = layers;
    this.activeId = activeId;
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
   * 選んでいるレイヤーの、操作前から今への変化を 1 段階として記録する。
   * @param {import('./bitmap.js').Bitmap} bitmap 選んでいるレイヤーの画像
   * @param {Uint32Array} before 操作前の全画素
   * @param {{before: object | null, after: object | null}} selection 操作前と今の選択範囲
   */
  record(bitmap, before, selection) {
    const { pixels, width } = bitmap;
    const rect = changedRect(before, pixels, width);
    if (!rect && selection.before === selection.after) return;
    this.#push({
      bitmap,
      rect,
      before: rect && copyRect(before, width, rect),
      after: rect && copyRect(pixels, width, rect),
      activeId: { before: this.activeId, after: this.activeId },
      selection,
      revision: rect ? {} : this.revision,
    });
  }

  /**
   * レイヤーの並びか、選んでいるレイヤーを替える。選ぶレイヤーだけを替えるときは、段階を作らない。
   * @param {{layers?: Layer[], activeId?: number}} next
   */
  change({ layers = this.layers, activeId = this.activeId }, selection) {
    const step = {
      layers: { before: this.layers, after: layers },
      activeId: { before: this.activeId, after: activeId },
      selection,
      revision: layers === this.layers ? this.revision : {},
    };
    if (layers !== this.layers || selection.before !== selection.after) this.#push(step);
    this.layers = layers;
    this.activeId = activeId;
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
    this.#restore(step, 'before');
    this.#redoSteps.push(step);
    return step;
  }

  /** 1 段階進め、進めた段階を返す。なければ undefined */
  redo() {
    const step = this.#redoSteps.pop();
    if (!step) return undefined;
    this.#restore(step, 'after');
    this.#undoSteps.push(step);
    return step;
  }

  #restore(step, side) {
    if (step.layers) this.layers = step.layers[side];
    if (step.rect) pasteRect(step.bitmap.pixels, step.bitmap.width, step.rect, step[side]);
    this.activeId = step.activeId[side];
  }
}

function sizeOf({ rect, before, after, layers, selection }) {
  let bytes = rect ? before.byteLength + after.byteLength : 0;
  if (layers) {
    // 前と後の両方にある画像は、この段階のために持つものではない
    const bitmaps = [layers.before, layers.after].map((side) => new Set(side.map(({ bitmap }) => bitmap)));
    for (const bitmap of new Set([...bitmaps[0], ...bitmaps[1]])) {
      if (bitmaps[0].has(bitmap) !== bitmaps[1].has(bitmap)) bytes += bitmap.data.byteLength;
    }
  }
  // 浮いた絵とその下の絵は、マスクは、同じものを持つ段階が続くので、現れた段階だけで数える
  const mask = selection.after?.mask;
  if (mask && mask !== selection.before?.mask) bytes += mask.byteLength;
  for (const part of ['pixels', 'base']) {
    const data = selection.after?.floating?.[part];
    if (data && data !== selection.before?.floating?.[part]) bytes += data.byteLength;
  }
  return bytes;
}
