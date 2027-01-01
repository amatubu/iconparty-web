import { Bitmap, copyRect, packColor, pasteRect, unpackColor } from './bitmap.js';
import { drawLine, fillRect, floodFill, replaceColor, stamp } from './drawing.js';
import { History } from './history.js';

const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };

/** コピー元と同じ位置に貼るときに、重ならないようにずらすドット数 (元アプリの「複製」と同じ) */
const PASTE_OFFSET = 3;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

function rectContains(rect, { x, y }) {
  return (
    x >= rect.left && y >= rect.top && x < rect.left + rect.width && y < rect.top + rect.height
  );
}

function rectsOverlap(a, b) {
  return (
    a.left < b.left + b.width && b.left < a.left + a.width &&
    a.top < b.top + b.height && b.top < a.top + a.height
  );
}

/** start から先に動いた向き (縦か横) に固定した点を返す関数を作る。 */
function axisLock(start) {
  let axis = null;
  return ({ x, y }) => {
    if (!axis) {
      if (x === start.x && y === start.y) return start;
      axis = Math.abs(x - start.x) < Math.abs(y - start.y) ? 'vertical' : 'horizontal';
    }
    return axis === 'vertical' ? { x: start.x, y } : { x, y: start.y };
  };
}

/**
 * 選択範囲。作ったあとは中身を変えず、変えるときは新しく作る。
 * floating は、動かしたか貼り付けて下の絵から浮いている絵で、base はその下にある画像全体の画素。
 * 浮いている間も、bitmap は重ねたあとの絵を持つ。浮いていなければ、範囲は必ず画像の中にある。
 * @typedef {{left: number, top: number, width: number, height: number,
 *   floating: {pixels: Uint32Array, base: Uint32Array} | null}} Selection
 */

/**
 * 画面に依存しない編集の中心。ツールの動きは元アプリ (amatubu/iconparty) の source/Paint.c の仕様に合わせる。
 *
 * イベント:
 * - change: 画像、選択範囲、または取り消しの状態が変わった
 * - load: 別の画像に替わった (続けて change も出る)
 * - colorpick: スポイトが色を拾った。detail は {color, previous}。previous は拾い始める前の色
 */
export class Editor extends EventTarget {
  #history;
  #lastPoint = null;
  /** コピーした絵と、その位置。別の画像を開いても残す。{left, top, width, height, pixels} */
  #clipboard = null;
  /** 矢印キーで動かした最後の段階 */
  #nudgeStep = null;

  constructor(width = 96, height = 64) {
    super();
    this.bitmap = new Bitmap(width, height, WHITE);
    this.#history = new History(this.bitmap);
    this.tool = 'pencil';
    this.colors = { fore: BLACK, back: WHITE };
    this.penSizes = {
      pencil: { width: 1, height: 1 },
      eraser: { width: 2, height: 2 },
    };
    this.replaceMode = false;
    /** 選択範囲があるとき、その中だけに描く (元アプリの selectionMasking)。false なら、描くと選択をやめる */
    this.masksToSelection = true;
    /** @type {Selection | null} */
    this.selection = null;
  }

  get canPaste() {
    return this.#clipboard !== null;
  }

  get canUndo() {
    return this.#history.canUndo;
  }

  get canRedo() {
    return this.#history.canRedo;
  }

  /** 今の画像の状態を表す目印。保存したあとに変わったかどうかを調べるために使う。 */
  get revision() {
    return this.#history.revision;
  }

  /**
   * 画像を差し替える。前の画像には戻せない。
   * @param {{width: number, height: number, data: Uint8ClampedArray}} image
   */
  load({ width, height, data }) {
    this.bitmap = new Bitmap(width, height);
    this.bitmap.data.set(data);
    this.#history = new History(this.bitmap);
    this.#lastPoint = null;
    this.selection = null;
    this.dispatchEvent(new Event('load'));
    this.#changed();
  }

  undo() {
    const step = this.#history.undo();
    if (step) this.selection = step.selection.before;
    this.#lastPoint = null;
    this.#changed();
  }

  redo() {
    const step = this.#history.redo();
    if (step) this.selection = step.selection.after;
    this.#lastPoint = null;
    this.#changed();
  }

  selectAll() {
    const { width, height } = this.bitmap;
    this.#select({ left: 0, top: 0, width, height, floating: null });
  }

  /** 選択をやめる。浮いている絵はその場所に固定する。 */
  deselect() {
    if (this.selection) this.#select(null);
  }

  /** 選んだ絵を、あとで貼り付けるために写し取る。 */
  copySelection() {
    if (!this.selection) return;
    const { left, top, width, height } = this.selection;
    this.#clipboard = { left, top, width, height, pixels: this.#selectedPixels() };
  }

  /** 選んだ絵を消す。浮いていれば下の絵に戻し、浮いていなければ背景色で塗る。 */
  deleteSelection() {
    if (!this.selection) return;
    const transaction = this.#transaction();
    const { left, top, width, height, floating } = this.selection;
    if (floating) this.bitmap.pixels.set(floating.base);
    else fillRect(this.bitmap, left, top, width, height, packColor(this.colors.back));
    this.selection = null;
    transaction.commit();
  }

  /**
   * コピーした絵を、コピーした位置に浮かせて貼る。今の選択範囲とぴったり重なるときは少しずらす。
   * @param {{left: number, top: number, width: number, height: number}} visible
   *   画像の中の見えている範囲。コピーした位置がここから外れていれば、この中央に貼る
   */
  paste(visible) {
    if (!this.#clipboard) return;
    const { width, height, pixels } = this.#clipboard;
    let { left, top } = this.#clipboard;
    const current = this.selection;
    if (current?.left === left && current.top === top && current.width === width && current.height === height) {
      left += PASTE_OFFSET;
      top += PASTE_OFFSET;
    }
    if (!rectsOverlap({ left, top, width, height }, visible)) {
      left = Math.floor(visible.left + (visible.width - width) / 2);
      top = Math.floor(visible.top + (visible.height - height) / 2);
    }
    const transaction = this.#transaction();
    this.#float({ pixels, base: this.bitmap.pixels.slice() }, { left, top, width, height });
    // 続けて貼ると、さらにずれていくようにする
    ({ left, top } = this.selection);
    this.#clipboard = { left, top, width, height, pixels };
    transaction.commit();
  }

  /**
   * 選んだ絵を動かす。
   * @param {{merge?: boolean}} options merge は、直前もこの操作なら取り消しの 1 段階にまとめる
   */
  nudge(dx, dy, { merge = false } = {}) {
    if (!this.selection) return;
    const { left, top, width, height } = this.selection;
    if (merge && this.#nudgeStep && this.#nudgeStep === this.#history.lastStep) {
      this.selection = this.#history.undo().selection.before;
    }
    const transaction = this.#transaction();
    this.#float(this.#lift(), { left: left + dx, top: top + dy, width, height });
    transaction.commit();
    this.#nudgeStep = this.#history.lastStep;
  }

  /**
   * 押してから離すまでの操作を始める。
   * 返す操作は move(point) と end() で進め、cancel() で始める前に戻す。
   * @param {{x: number, y: number}} point 画像の座標
   * @param {{tool?: string, constrain?: boolean, replace?: boolean, duplicate?: boolean}} options
   *   constrain は縦横の固定と直線 (Shift)、replace は同じ色の置き換え (Command / Ctrl)、
   *   duplicate は選んだ絵を元の場所に残して動かす (Option / Alt)
   */
  begin(
    point,
    { tool = this.tool, constrain = false, replace = this.replaceMode, duplicate = false } = {},
  ) {
    switch (tool) {
      case 'select':
        return this.selection && rectContains(this.selection, point)
          ? this.#beginMove(point, constrain, duplicate)
          : this.#beginMarquee(point);
      case 'eyedropper':
        return this.#beginPick(point);
      case 'bucket':
        return this.#beginFill(point, replace);
      default:
        return this.#beginStroke(point, tool, constrain);
    }
  }

  #changed() {
    this.dispatchEvent(new Event('change'));
  }

  /** 取り消しの 1 段階になる操作。確定するまでは元に戻せる。 */
  #transaction() {
    const before = this.bitmap.pixels.slice();
    const selectionBefore = this.selection;
    return {
      commit: () => {
        this.#history.record(before, { before: selectionBefore, after: this.selection });
        this.#changed();
      },
      rollback: () => {
        this.bitmap.pixels.set(before);
        this.selection = selectionBefore;
        this.#changed();
      },
    };
  }

  #select(selection) {
    const transaction = this.#transaction();
    this.selection = selection;
    transaction.commit();
  }

  #selectedPixels() {
    const { selection } = this;
    return selection.floating?.pixels ?? copyRect(this.bitmap.pixels, this.bitmap.width, selection);
  }

  /** 選んだ絵を浮かせる。元の場所は背景色で塗るが、duplicate なら今の絵のまま残す。 */
  #lift(duplicate = false) {
    const { left, top, width, height, floating } = this.selection;
    if (floating && !duplicate) return floating;
    const pixels = this.#selectedPixels();
    if (!duplicate) fillRect(this.bitmap, left, top, width, height, packColor(this.colors.back));
    return { pixels, base: this.bitmap.pixels.slice() };
  }

  /** 浮いた絵を rect の位置に重ねる。見失わないように、画像の中に 1 ドットは残す。 */
  #float(floating, { left, top, width, height }) {
    this.selection = {
      left: clamp(left, 1 - width, this.bitmap.width - 1),
      top: clamp(top, 1 - height, this.bitmap.height - 1),
      width,
      height,
      floating,
    };
    this.bitmap.pixels.set(floating.base);
    stamp(this.bitmap, this.selection, floating.pixels);
  }

  /** a と b を角とする矩形。両端を含み、画像の外は切り捨てる。空なら null */
  #rectBetween(a, b) {
    const left = Math.max(Math.min(a.x, b.x), 0);
    const top = Math.max(Math.min(a.y, b.y), 0);
    const width = Math.min(Math.max(a.x, b.x) + 1, this.bitmap.width) - left;
    const height = Math.min(Math.max(a.y, b.y) + 1, this.bitmap.height) - top;
    return width > 0 && height > 0 ? { left, top, width, height, floating: null } : null;
  }

  /** 囲んで選ぶ。動かさずに離すと、選択をやめるだけになる。 */
  #beginMarquee(start) {
    const transaction = this.#transaction();
    let current = start;
    this.selection = null;
    this.#changed();
    return {
      move: (point) => {
        if (point.x === current.x && point.y === current.y) return;
        current = point;
        this.selection = this.#rectBetween(start, point);
        this.#changed();
      },
      end: transaction.commit,
      cancel: transaction.rollback,
    };
  }

  #beginMove(start, constrain, duplicate) {
    const transaction = this.#transaction();
    const origin = this.selection;
    const lock = constrain ? axisLock(start) : (point) => point;
    let floating = null;
    return {
      move: (point) => {
        const { x, y } = lock(point);
        if (!floating) {
          if (x === start.x && y === start.y) return;
          floating = this.#lift(duplicate);
        }
        const left = origin.left + x - start.x;
        const top = origin.top + y - start.y;
        this.#float(floating, { ...origin, left, top });
        this.#changed();
      },
      end: () => {
        // 全体を選ぶと外側を押せないので、中を押すだけで選択をやめる
        const { width, height } = this.bitmap;
        const coversAll =
          origin.left <= 0 && origin.top <= 0 &&
          origin.left + origin.width >= width && origin.top + origin.height >= height;
        if (!floating && coversAll) this.selection = null;
        transaction.commit();
      },
      cancel: transaction.rollback,
    };
  }

  /**
   * 描く先を決める。マスクが有効なら選んだ絵だけの画像に描くので、範囲の外には塗りも広がらない。
   * 浮いた絵に描くと、そのあと動かしても一緒に動く。
   * @returns {{bitmap: Bitmap, left: number, top: number, show: () => void, finish: () => void}}
   *   left と top は描く先の左上。描いたら show で画面の絵に反映し、確定の前に finish を呼ぶ
   */
  #paintTarget() {
    const origin = this.selection;
    if (!origin || !this.masksToSelection) {
      this.selection = null;
      return { bitmap: this.bitmap, left: 0, top: 0, show() {}, finish() {} };
    }
    const { left, top, width, height, floating } = origin;
    const original = this.#selectedPixels();
    const bitmap = new Bitmap(width, height);
    bitmap.pixels.set(original);
    const show = floating
      ? () => this.#float({ pixels: bitmap.pixels, base: floating.base }, origin)
      : () => pasteRect(this.bitmap.pixels, this.bitmap.width, origin, bitmap.pixels);
    const finish = () => {
      // 何も変わらなければ、取り消しの段階を作らない
      if (bitmap.pixels.every((pixel, i) => pixel === original[i])) this.selection = origin;
    };
    return { bitmap, left, top, show, finish };
  }

  #strokeColor(point, tool) {
    const { fore, back } = this.colors;
    if (tool === 'eraser') return back;
    // 1×1 の鉛筆で描画色と同じ色の点から描き始めると、消しゴムになる
    const pen = this.penSizes.pencil;
    const startsOnSameColor =
      fore !== null &&
      pen.width === 1 &&
      pen.height === 1 &&
      this.bitmap.contains(point.x, point.y) &&
      this.bitmap.get(point.x, point.y) === packColor(fore);
    return startsOnSameColor ? back : fore;
  }

  #beginStroke(start, tool, constrain) {
    const transaction = this.#transaction();
    const target = this.#paintTarget();
    const pixel = packColor(this.#strokeColor(start, tool));
    const pen = { ...this.penSizes[tool] };
    const lock = constrain ? axisLock(start) : (point) => point;
    let current = start;
    let moved = false;

    const toTarget = ({ x, y }) => ({ x: x - target.left, y: y - target.top });
    const lineTo = (from, to) => {
      drawLine(target.bitmap, toTarget(from), toTarget(to), pen, pixel);
      target.show();
      this.#changed();
    };
    lineTo(start, start);

    return {
      move: (point) => {
        const next = lock(point);
        if (next.x === current.x && next.y === current.y) return;
        moved = true;
        lineTo(current, next);
        current = next;
      },
      end: () => {
        // Shift を押して動かさずに離したら、前に描き終えた点から直線を引く
        if (constrain && !moved && this.#lastPoint) lineTo(this.#lastPoint, start);
        this.#lastPoint = current;
        target.finish();
        transaction.commit();
      },
      cancel: transaction.rollback,
    };
  }

  #beginFill({ x, y }, replace) {
    const transaction = this.#transaction();
    const target = this.#paintTarget();
    const [targetX, targetY] = [x - target.left, y - target.top];
    // 浮いた絵は画像の外にも続くので、押した点が画像の中にあることも確かめる
    if (this.bitmap.contains(x, y) && target.bitmap.contains(targetX, targetY)) {
      const fill = replace ? replaceColor : floodFill;
      fill(target.bitmap, targetX, targetY, packColor(this.colors.fore));
      target.show();
      this.#changed();
    }
    return {
      move() {},
      end: () => {
        target.finish();
        transaction.commit();
      },
      cancel: transaction.rollback,
    };
  }

  #beginPick(start) {
    const original = this.colors.fore;
    const pick = (color) => {
      this.colors.fore = color;
      this.dispatchEvent(new CustomEvent('colorpick', { detail: { color, previous: original } }));
    };
    const move = ({ x, y }) => {
      if (this.bitmap.contains(x, y)) pick(unpackColor(this.bitmap.get(x, y)));
    };
    move(start);
    return { move, end() {}, cancel: () => pick(original) };
  }
}
