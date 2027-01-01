import { Bitmap, packColor, unpackColor } from './bitmap.js';
import { drawLine, floodFill, replaceColor } from './drawing.js';
import { History } from './history.js';

const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };

/**
 * 画面に依存しない編集の中心。ツールの動きは元アプリ (amatubu/iconparty) の source/Paint.c の仕様に合わせる。
 *
 * イベント:
 * - change: 画像、または取り消しの状態が変わった
 * - load: 別の画像に替わった (続けて change も出る)
 * - colorpick: スポイトが色を拾った。detail は {color, previous}。previous は拾い始める前の色
 */
export class Editor extends EventTarget {
  #history;
  #lastPoint = null;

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
    this.dispatchEvent(new Event('load'));
    this.#changed();
  }

  undo() {
    this.#history.undo();
    this.#lastPoint = null;
    this.#changed();
  }

  redo() {
    this.#history.redo();
    this.#lastPoint = null;
    this.#changed();
  }

  /**
   * 押してから離すまでの操作を始める。
   * 返す操作は move(point) と end() で進め、cancel() で始める前に戻す。
   * @param {{x: number, y: number}} point 画像の座標
   * @param {{tool?: string, constrain?: boolean, replace?: boolean}} options
   *   constrain は縦横の固定と直線 (Shift)、replace は同じ色の置き換え (Command / Ctrl)
   */
  begin(point, { tool = this.tool, constrain = false, replace = this.replaceMode } = {}) {
    switch (tool) {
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
    return {
      commit: () => {
        this.#history.record(before);
        this.#changed();
      },
      rollback: () => {
        this.bitmap.pixels.set(before);
        this.#changed();
      },
    };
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
    const pixel = packColor(this.#strokeColor(start, tool));
    const pen = { ...this.penSizes[tool] };
    let current = start;
    let axis = null;

    const lineTo = (from, to) => {
      drawLine(this.bitmap, from, to, pen, pixel);
      this.#changed();
    };
    lineTo(start, start);

    return {
      move: ({ x, y }) => {
        if (constrain) {
          if (!axis) {
            if (x === start.x && y === start.y) return;
            axis = Math.abs(x - start.x) < Math.abs(y - start.y) ? 'vertical' : 'horizontal';
          }
          if (axis === 'vertical') x = start.x;
          else y = start.y;
        }
        if (x === current.x && y === current.y) return;
        const next = { x, y };
        lineTo(current, next);
        current = next;
      },
      end: () => {
        // Shift を押して動かさずに離したら、前に描き終えた点から直線を引く
        if (constrain && !axis && this.#lastPoint) lineTo(this.#lastPoint, start);
        this.#lastPoint = current;
        transaction.commit();
      },
      cancel: transaction.rollback,
    };
  }

  #beginFill({ x, y }, replace) {
    const transaction = this.#transaction();
    if (this.bitmap.contains(x, y)) {
      const fill = replace ? replaceColor : floodFill;
      fill(this.bitmap, x, y, packColor(this.colors.fore));
      this.#changed();
    }
    return { move() {}, end: transaction.commit, cancel: transaction.rollback };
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
