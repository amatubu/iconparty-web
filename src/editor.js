import {
  Bitmap, alphaOf, blendPixels, copyRect, packColor, pasteRect, shiftPixel,
  unpackColor,
} from './bitmap.js';
import { blur } from './blur.js';
import { drawLine, markSameColor, stamp } from './drawing.js';
import { figureMarks } from './figure.js';
import { History } from './history.js';
import { t } from './i18n.js';
import { Composite, createLayer, flatten } from './layers.js';
import { TONE_STEP } from './palette/colors.js';
import { SOLID, isForeAt } from './patterns.js';
import { pointillize } from './pointillize.js';
import { reduceColors } from './reduce.js';
import { repeatLine, turnShape } from './repeat.js';
import { DEFAULT_SIZE, resizeCanvas, scaleImage } from './resize.js';
import {
  boundsOf, combineSelections, cropToSelection, expandSelection, invertSelection, isSelected, sameArea,
  selectBorder, selectColor, selectEllipse, selectLasso, selectRect, selectWhere, settleSelection,
  shrinkSelection, trimBlank,
} from './selection.js';
import { flipPicture, rotatePicture, transformBitmap } from './transform.js';
import { wind } from './wind.js';

/** @typedef {import('./selection.js').Selection} Selection */
/** @typedef {import('./layers.js').Layer} Layer */

const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };

/** コピー元と同じ位置に貼るときに、重ならないようにずらすドット数 (元アプリの「複製」と同じ) */
const PASTE_OFFSET = 3;

const TRANSPARENT = packColor(null);

/** 選んだばかりの絵の重ね方 */
const OPAQUE = { clearsWhite: false, blends: false };

/** 何もしない操作 */
const NO_ACTION = { move() {}, end() {}, cancel() {} };

/** 初めからあるレイヤーの名前 */
const BACKGROUND_NAME = t('背景');

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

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
 * 画面に依存しない編集の中心。描く、選ぶ、動かすは、選んでいるレイヤー (activeLayer) だけが対象になる。
 * ツールの動きは元アプリ (amatubu/iconparty) の source/Paint.c の仕様に合わせる。
 *
 * イベント:
 * - change: 画像、選択範囲、または取り消しの状態が変わった
 * - load: 別の画像に替わった (続けて change も出る)
 * - resize: サイズの変更か、その取り消しとやり直しで、画像の大きさが変わった (続けて change も出る)
 * - dotmove: キーで打つ点が動いたか、出たか、消えた
 * - blocked: 選んでいるレイヤーが隠れているので、描くなどの操作をしなかった
 * - colorpick: スポイトが色を拾った。detail は {color, alpha, previous}。previous は拾い始める前の色
 */
export class Editor extends EventTarget {
  #history;
  #lastPoint = null;
  /** コピーした絵と、その位置。別の画像を開いても残す。{left, top, width, height, mask, pixels} */
  #clipboard = null;
  /** 矢印キーで動かした最後の段階 */
  #nudgeStep = null;
  /** レイヤーの不透明度などを変えた最後の段階 */
  #layerStep = null;
  /** 最後に回した段階。{step, bitmap, before, selection, angle}。before と selection は回す前の画素と選択範囲 */
  #rotation = null;
  /**
   * 最後に鉛筆、消しゴム、バケツで描いた段階と、そのレイヤーの画像と、描いた所。
   * {step, bitmap, area}。area は浮いていない選択範囲
   */
  #painted = null;
  /** キーで打つ点。打つ間だけある */
  #dotPoint = null;
  /** キーで打った段階と、その前後の点の位置。取り消しで点も戻す @type {WeakMap<object, {before: object, after: object}>} */
  #dotSteps = new WeakMap();
  /** 次にキーで形をくり返す向き。最後に動いた方向で決まる */
  #heading = { x: 2, y: 1 };
  /** 重ねた画像。変わったあとは、次に使うときに作り直す */
  #image = null;
  #composite = new Composite();
  /** 最後に変わったときに選んでいたレイヤー */
  #composedId = null;
  #imageIsStale = true;
  /** 最後に知らせた画像の大きさ */
  #size;

  /** @param {import('./bitmap.js').Color} fill 初めの絵の背景 */
  constructor(width = DEFAULT_SIZE.width, height = DEFAULT_SIZE.height, fill = WHITE) {
    super();
    this.#setLayers([createLayer(BACKGROUND_NAME, new Bitmap(width, height, fill))]);
    this.tool = 'pencil';
    this.colors = { fore: BLACK, back: WHITE };
    this.penSizes = {
      pencil: { width: 1, height: 1 },
      eraser: { width: 2, height: 2 },
    };
    /** 鉛筆とバケツの不透明度 (1〜255)。消しゴムには効かない */
    this.alpha = 255;
    /** 下の色と混ぜて塗る (元アプリの「鉛筆の不透明度」の動き)。false なら、半透明の色で置き換える */
    this.blends = false;
    /** バケツと塗りつぶしの模様 @type {import('./patterns.js').Pattern} */
    this.pattern = SOLID;
    this.replaceMode = false;
    /** 鉛筆と消しゴムでくり返す形。ふつうの線なら null @type {import('./repeat.js').RepeatShape | null} */
    this.repeatShape = null;
    /** 選択範囲があるとき、その中だけに描く (元アプリの selectionMasking)。false なら、描くと選択をやめる */
    this.masksToSelection = true;
    /** 選択ツールの選び方。'rect' (四角)、'ellipse' (楕円)、'lasso' (なげなわ)、'color' (同じ色) */
    this.selectShape = 'rect';
    /** 新しく選ぶ ('new') か、今の範囲に加える ('add') か、今の範囲から除く ('subtract') か */
    this.combineMode = 'new';
    /** 同じ色を選ぶとき、つながっていない所も選ぶ */
    this.selectsApart = false;
    /** 囲んで選ぶとき、外側の白と透明を除く (元アプリの、Command を押しながらの選択) */
    this.trimsBlank = false;
    /** @type {Selection | null} */
    this.selection = null;
    /** なげなわで囲んでいる途中の点。囲んでいなければ null */
    this.lassoPoints = null;
  }

  /** 下から順に並べたレイヤー @returns {readonly Layer[]} */
  get layers() {
    return this.#history.layers;
  }

  get activeLayer() {
    return this.layers[this.#activeIndex];
  }

  /** 選んでいるレイヤーの画像 */
  get bitmap() {
    return this.activeLayer.bitmap;
  }

  /** 見えているレイヤーを重ねた画像。描かないこと。 */
  get image() {
    if (this.#imageIsStale) {
      this.#image = this.#composite.update(this.layers, this.bitmap);
      this.#imageIsStale = false;
    }
    return this.#image;
  }

  get #activeIndex() {
    return this.layers.findIndex(({ id }) => id === this.#history.activeId);
  }

  /** 消した所の画素。いちばん下のレイヤーでは背景色、その上のレイヤーでは下の絵が見えるように透明にする。 */
  get #erasedPixel() {
    return this.#activeIndex === 0 ? packColor(this.colors.back) : TRANSPARENT;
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
    const bitmap = new Bitmap(width, height);
    bitmap.data.set(data);
    this.loadLayers([createLayer(BACKGROUND_NAME, bitmap)]);
  }

  /**
   * レイヤーのある画像に差し替える。前の画像には戻せない。
   * @param {Layer[]} layers 下から順に並べた、1 枚以上のレイヤー
   */
  loadLayers(layers, active = layers.at(-1)) {
    this.#setLayers(layers, active);
    this.#lastPoint = null;
    this.selection = null;
    this.#imageIsStale = true;
    this.dispatchEvent(new Event('load'));
    this.#changed();
  }

  #setLayers(layers, active = layers[0]) {
    this.#history = new History(layers, active.id);
    const { width, height } = active.bitmap;
    this.#size = { width, height };
  }

  undo() {
    const step = this.#history.undo();
    if (step) this.selection = step.selection.before;
    this.#lastPoint = null;
    this.#restoreDotPoint(step, 'before');
    this.#notifyResize();
    this.#changed();
  }

  redo() {
    const step = this.#history.redo();
    if (step) this.selection = step.selection.after;
    this.#lastPoint = null;
    this.#restoreDotPoint(step, 'after');
    this.#notifyResize();
    this.#changed();
  }

  /**
   * 画像の大きさを変える。元アプリと同じく、浮いている絵はその場所に固定し、選択をやめる。
   * @param {{width: number, height: number, scale?: boolean, horizontal?: number, vertical?: number,
   *   fill?: import('./bitmap.js').Color}} options
   *   scale なら絵ごと拡大縮小し、そうでなければ余白を足すか切り取る。ほかは resizeCanvas と同じ
   */
  resize({ scale = false, ...options }) {
    const { width, height } = this.bitmap;
    if (options.width === width && options.height === height) return;
    const { fill = null, ...rest } = options;
    const convert = scale ? scaleImage : resizeCanvas;
    // 上のレイヤーの余白は、下の絵が見えるように透明にする
    const layers = this.layers.map((layer, i) => (
      { ...layer, bitmap: convert(layer.bitmap, { ...rest, fill: i === 0 ? fill : null }) }
    ));
    this.#changeLayers({ layers }, null);
  }

  /** 画像の大きさが変わっていたら知らせる。 */
  #notifyResize() {
    const { width, height } = this.bitmap;
    if (width === this.#size.width && height === this.#size.height) return;
    this.#size = { width, height };
    this.#imageIsStale = true;
    this.dispatchEvent(new Event('resize'));
  }

  /** レイヤーの並びか、選んでいるレイヤーを替える。 */
  #changeLayers(next, selection = this.selection) {
    this.#history.change(next, { before: this.selection, after: selection });
    this.selection = selection;
    this.#lastPoint = null;
    this.#notifyResize();
    this.#changed();
  }

  /** 浮いている絵をその場所に固定した選択範囲。範囲の形は、別のレイヤーでも使えるように残す。 */
  get #settled() {
    return this.selection && settleSelection(this.selection, this.bitmap);
  }

  /** @param {number} id */
  selectLayer(id) {
    if (id !== this.#history.activeId) this.#changeLayers({ activeId: id }, this.#settled);
  }

  /** 選んでいるレイヤーの上に、透明なレイヤーを加えて選ぶ。 */
  addLayer() {
    this.#insertLayer(this.#createEmptyLayer());
  }

  /** まだ使っていない番号の名前の、透明なレイヤー */
  #createEmptyLayer() {
    const { width, height } = this.bitmap;
    let number = 1;
    while (this.layers.some(({ name }) => name === t`レイヤー${number}`)) number += 1;
    return createLayer(t`レイヤー${number}`, new Bitmap(width, height));
  }

  /** 選んでいるレイヤーの写しを、その上に加えて選ぶ。 */
  duplicateLayer() {
    const { name, bitmap, visible, opacity } = this.activeLayer;
    const copy = new Bitmap(bitmap.width, bitmap.height);
    copy.pixels.set(bitmap.pixels);
    this.#insertLayer(createLayer(t`${name}のコピー`, copy, { visible, opacity }));
  }

  /** 透明なレイヤー layer に絵を浮かせて、今のレイヤーの上に加えて選ぶ。取り消しの 1 段階になる。 */
  #insertFloating(layer, { pixels, ...area }) {
    const floating = { pixels, base: layer.bitmap.pixels.slice() };
    const selection = { ...this.#keepInside(area), floating };
    stamp(layer.bitmap, selection, pixels);
    this.#insertLayer(layer, selection);
  }

  #insertLayer(layer, selection = this.#settled) {
    const layers = this.layers.toSpliced(this.#activeIndex + 1, 0, layer);
    this.#changeLayers({ layers, activeId: layer.id }, selection);
  }

  /** 選んでいるレイヤーを消して、すぐ下のレイヤーを選ぶ。最後の 1 枚は消さない。 */
  deleteLayer() {
    if (this.layers.length === 1) return;
    const index = this.#activeIndex;
    const layers = this.layers.toSpliced(index, 1);
    this.#changeLayers({ layers, activeId: layers[Math.max(index - 1, 0)].id }, this.#settled);
  }

  /** @param {number} index 動かしたあとの番号。いちばん下が 0 */
  moveLayer(id, index) {
    const from = this.layers.findIndex((layer) => layer.id === id);
    const to = clamp(index, 0, this.layers.length - 1);
    if (from === to) return;
    this.#changeLayers({ layers: this.layers.toSpliced(from, 1).toSpliced(to, 0, this.layers[from]) });
  }

  /**
   * レイヤーの名前、表示、不透明度を変える。
   * @param {{name?: string, visible?: boolean, opacity?: number}} changes
   * @param {{merge?: boolean}} options merge は、直前もこの操作なら取り消しの 1 段階にまとめる
   */
  updateLayer(id, changes, { merge = false } = {}) {
    if (merge && this.#layerStep && this.#layerStep === this.#history.lastStep) this.#history.undo();
    const layer = this.layers.find((each) => each.id === id);
    if (Object.entries(changes).every(([key, value]) => layer[key] === value)) {
      this.#changed();
      return;
    }
    const layers = this.layers.map((each) => (each === layer ? { ...layer, ...changes } : each));
    this.#changeLayers({ layers });
    this.#layerStep = this.#history.lastStep;
  }

  /** すぐ下のレイヤーとまとめられるか。隠れたレイヤーは、まとめると見た目が変わるので含めない。 */
  get canMergeDown() {
    const index = this.#activeIndex;
    return index > 0 && this.layers[index].visible && this.layers[index - 1].visible;
  }

  get canMergeVisible() {
    return this.layers.filter(({ visible }) => visible).length > 1;
  }

  /** 選んでいるレイヤーを、すぐ下のレイヤーとまとめる。 */
  mergeDown() {
    const index = this.#activeIndex;
    if (this.canMergeDown) this.#merge(this.layers.slice(index - 1, index + 1));
  }

  /** 見えているレイヤーを、そのいちばん下の 1 枚にまとめる。隠れているレイヤーは残す。 */
  mergeVisible() {
    if (this.canMergeVisible) this.#merge(this.layers.filter(({ visible }) => visible));
  }

  /** まとめる前と同じに見えるように、不透明度は画素に移して 100% にする。 */
  #merge(parts) {
    const merged = { ...parts[0], opacity: 100, bitmap: flatten(parts) };
    const layers = this.layers
      .filter((layer) => layer === parts[0] || !parts.includes(layer))
      .map((layer) => (layer === parts[0] ? merged : layer));
    this.#changeLayers({ layers, activeId: merged.id }, this.#settled);
  }

  /** 画像の全体を選ぶ選択範囲 */
  get #wholeArea() {
    return selectRect({ left: 0, top: 0, width: this.bitmap.width, height: this.bitmap.height }, this.bitmap);
  }

  selectAll() {
    this.#select(this.#wholeArea);
  }

  /**
   * 元アプリの「自動選択」。直前に鉛筆、消しゴム、バケツで描いていれば、描いた所を選ぶ。
   * その絵は下の絵から浮かせるので、動かすと、描く前の絵が元のまま見える。
   * そうでなければ、選択範囲か画像の全体から、外側の白と透明を除いて選ぶ。
   * @returns {'painted' | 'trimmed' | null} 何をもとに選んだか。選ぶ所がなければ、変えずに null を返す
   */
  autoSelect() {
    const { bitmap } = this;
    const { lastStep } = this.#history;
    if (this.#painted && this.#painted.step === lastStep && this.#painted.bitmap === bitmap) {
      const { area } = this.#painted;
      const { mask } = area;
      const pixels = copyRect(bitmap.pixels, bitmap.width, area)
        .map((pixel, i) => (mask === null || mask[i] ? pixel : TRANSPARENT));
      // 透明に塗った所は、浮かせると描く前の絵が見えてしまうので、範囲を選ぶだけにする
      const erased = pixels.some((pixel, i) => (mask === null || mask[i]) && alphaOf(pixel) === 0);
      if (erased) {
        this.#select(area);
      } else {
        const base = bitmap.pixels.slice();
        if (lastStep.rect) pasteRect(base, bitmap.width, lastStep.rect, lastStep.before);
        this.#select({ ...area, floating: { pixels, base } });
      }
      return 'painted';
    }
    const from = this.selection ?? this.#wholeArea;
    const trimmed = trimBlank(from, bitmap);
    if (!trimmed) return null;
    if (!this.selection || !sameArea(trimmed, from)) this.#select(trimmed);
    return 'trimmed';
  }

  /**
   * 見えている絵から、選んだ所を切り抜いた画像。選んでいない所は透明になる。
   * @returns {Bitmap | null} 画像の中に選んだ所がなければ null
   */
  cropSelected() {
    return this.selection && cropToSelection(this.image, this.selection);
  }

  /** 選んだ所と選んでいない所を入れ替える。浮いている絵はその場所に固定する。 */
  invertSelection() {
    if (!this.selection) return;
    this.#select(invertSelection(this.selection, this.bitmap));
  }

  /**
   * 選択範囲を広げる ('expand')、狭める ('shrink')、すぐ外側の縁だけにする ('border')。
   * 浮いている絵は、範囲が変わるときにその場所に固定する。
   * @param {{dots?: number, corners?: boolean}} options corners は、斜めの隣も含めるかどうか
   * @returns {boolean} 範囲が変わったかどうか。選ぶ所がなくなるときは、変えずに false を返す
   */
  reshapeSelection(kind, { dots = 1, corners = false } = {}) {
    if (!this.selection) return false;
    const reshape = { expand: expandSelection, shrink: shrinkSelection, border: selectBorder }[kind];
    const reshaped = reshape(this.selection, this.bitmap, { dots, corners });
    if (!reshaped || sameArea(reshaped, this.selection)) return false;
    this.#select(reshaped);
    return true;
  }

  /**
   * 選んだ所を、不透明度と模様の設定に合わせて塗る。選んでいなければ画像の全体を塗る (元アプリの「塗りつぶし」)。
   * 浮いた絵は浮いたまま塗る。
   * @returns {boolean} 塗ったかどうか
   */
  fill() {
    if (!this.#canEdit()) return false;
    const transaction = this.#transaction();
    const target = this.#paintTarget(true);
    const { mask, show, finish } = target;
    this.#paintPattern(target, (i) => mask === null || mask[i] === 1);
    show();
    finish();
    transaction.commit();
    return true;
  }

  /**
   * 選んだ所を囲む矩形いっぱいに、不透明度の設定に合わせて描画色で図形の線を描く。選んでいなければ画像の全体に描く。
   * 線は選んだ所の外にはみ出さず、浮いた絵は浮いたまま描く (元アプリの「図形入力」)。
   * @param {string} kind 図形の種類 (figure.js の FIGURE_KINDS)
   * @param {{dots?: number}} options dots は線の太さ
   * @returns {boolean} 描いたかどうか
   */
  drawFigure(kind, { dots = 1 } = {}) {
    if (!this.#canEdit()) return false;
    const transaction = this.#transaction();
    const { bitmap, mask, show, finish } = this.#paintTarget(true);
    const { width, height } = bitmap;
    const marks = figureMarks(kind, { width, height, dots, mask });
    this.#paintWhere(bitmap, (i) => marks[i] === 1);
    show();
    finish();
    transaction.commit();
    return true;
  }

  /**
   * 選んだ所を 1 段階 (TONE_STEP) 明るくするか、暗くする。選んでいなければ、レイヤーの全体にかける。
   * 透明な所は透明のままで、浮いた絵は浮いたまま変える。
   * @param {1 | -1} direction 1 で明るく、-1 で暗く
   * @returns {boolean} 変わったかどうか
   */
  shade(direction) {
    return this.#filter(({ pixels }, mask) => {
      for (let i = 0; i < pixels.length; i++) {
        if (mask === null || mask[i] === 1) pixels[i] = shiftPixel(pixels[i], direction * TONE_STEP);
      }
    });
  }

  /**
   * 選んだ所を上下左右の隣と混ぜてぼかす。範囲の外の色は混ぜない。選んでいなければ、レイヤーの全体にかける。
   * @returns {boolean} 変わったかどうか
   */
  blur() {
    return this.#filter(blur);
  }

  /**
   * 選んだ所の色を、決まった色だけに減らす。選んでいなければ、レイヤーの全体にかける。
   * @param {{kind: string, dither?: boolean}} options reduceColors と同じ
   * @returns {boolean} 変わったかどうか
   */
  reduceColors(options) {
    return this.#filter((bitmap, mask) => reduceColors(bitmap, mask, options));
  }

  /**
   * 選んだ所を点描風にする。選んでいなければ、レイヤーの全体にかける。点の位置は、かけるたびに変わる。
   * @param {{amount: string, background: string}} options pointillize と同じ
   * @returns {boolean} 変わったかどうか
   */
  pointillize(options) {
    return this.#filter((bitmap, mask) => pointillize(bitmap, mask, { ...options, fore: this.colors.fore }));
  }

  /**
   * 選んだ所に風を吹かせる。選んでいなければ、レイヤーの全体にかける。流れる行は、かけるたびに変わる。
   * @param {{direction: string, power: string}} options wind と同じ
   * @returns {boolean} 変わったかどうか
   */
  wind(options) {
    return this.#filter((bitmap, mask) => wind(bitmap, mask, options));
  }

  /**
   * 選んだ所か、選んでいなければレイヤーの全体の色を変える。浮いた絵は浮いたまま変える。
   * @param {(bitmap: Bitmap, mask: Uint8Array | null) => void} convert mask が 0 の所は変えないこと
   * @returns {boolean} 変わったかどうか
   */
  #filter(convert) {
    if (!this.#canEdit()) return false;
    const transaction = this.#transaction();
    const { bitmap, mask, show, finish } = this.#paintTarget(true);
    const before = bitmap.pixels.slice();
    convert(bitmap, mask);
    const changed = bitmap.pixels.some((pixel, i) => pixel !== before[i]);
    show();
    finish();
    transaction.commit();
    return changed;
  }

  /**
   * 選んだ絵をその場で左右に、vertical なら上下に反転する。選んでいなければ、レイヤーの全体を反転する。
   * @param {{vertical?: boolean}} options
   * @returns {boolean} 反転したかどうか
   */
  flip({ vertical = false } = {}) {
    if (!this.#canEdit()) return false;
    const transaction = this.#transaction();
    const before = this.selection;
    this.selection ??= this.#wholeArea;
    this.#transformSelected((picture) => flipPicture(picture, { vertical }));
    if (!before) this.selection = null;
    transaction.commit();
    return true;
  }

  /**
   * 選んだ絵を、その中心の周りに時計回りに回す。選んでいなければ、レイヤーの全体を回す。画像の大きさは変えない。
   * 形が変わった絵は、選んだまま浮かせる。
   * 続けて回すと、回す前の絵から合計の角度で作り直すので、ドットの欠けが重ならない (元アプリと同じ)。
   * @param {number} angle 度。負なら反時計回り
   * @returns {boolean} 回したかどうか
   */
  rotate(angle) {
    if (angle % 360 === 0 || !this.#canEdit()) return false;
    const { bitmap } = this;
    const last = this.#rotation;
    const continues = last !== null && last.step === this.#history.lastStep && last.bitmap === bitmap;
    const transaction = this.#transaction();
    const { before, selection } = continues
      ? last
      : { before: bitmap.pixels.slice(), selection: this.selection };
    const total = ((continues ? last.angle : 0) + angle) % 360;
    bitmap.pixels.set(before);
    this.selection = selection ?? this.#wholeArea;
    if (total !== 0) this.#transformSelected((picture) => rotatePicture(picture, total));
    if (!selection && !this.selection.floating) this.selection = null;
    transaction.commit();
    this.#rotation = { step: this.#history.lastStep, bitmap, before, selection, angle: total };
    return true;
  }

  /** 全部のレイヤーを左右に、vertical なら上下に反転する。浮いている絵はその場所に固定し、選択をやめる。 */
  flipImage({ vertical = false } = {}) {
    this.#transformImage((picture) => flipPicture(picture, { vertical }));
  }

  /**
   * 全部のレイヤーを、画像の縦横ごと時計回りに回す。浮いている絵はその場所に固定し、選択をやめる。
   * @param {number} angle 度。90 の倍数
   */
  rotateImage(angle) {
    this.#transformImage((picture) => rotatePicture(picture, angle));
  }

  #transformImage(convert) {
    const layers = this.layers.map((layer) => ({ ...layer, bitmap: transformBitmap(layer.bitmap, convert) }));
    this.#changeLayers({ layers }, null);
  }

  /** 浮いている絵に、画像の外にはみ出した所があるか。透明な所は数えない。 */
  get hidesFloating() {
    if (!this.selection?.floating) return false;
    const { left, top, width, floating } = this.selection;
    return floating.pixels.some((pixel, i) =>
      alphaOf(pixel) !== 0 && !this.bitmap.contains(left + (i % width), top + Math.floor(i / width)));
  }

  /**
   * 選んだ所のすぐ外側を、不透明度の設定に合わせて描画色で塗る。選択範囲は、塗った所まで広げる。
   * 浮いている絵はその場所に固定する。
   * @param {{dots?: number, corners?: boolean}} options corners は、斜めの隣も含めるかどうか
   * @returns {boolean} 塗ったかどうか。画像の中に外側がなければ、何もせずに false を返す
   */
  outlineSelection({ dots = 1, corners = false } = {}) {
    if (!this.selection || !this.#canEdit()) return false;
    const border = selectBorder(this.selection, this.bitmap, { dots, corners });
    if (!border) return false;
    const expanded = expandSelection(this.selection, this.bitmap, { dots, corners });
    const { width } = this.bitmap;
    const transaction = this.#transaction();
    this.#paintWhere(this.bitmap, (i) =>
      isSelected(border, { x: i % width, y: Math.floor(i / width) }));
    this.selection = expanded;
    transaction.commit();
    return true;
  }

  /** 選択をやめる。浮いている絵はその場所に固定する。 */
  deselect() {
    if (this.selection) this.#select(null);
  }

  /**
   * 選んだ絵の重ね方を変える。浮いている絵にはすぐに効き、浮いていなければ、動かしたときから効く。
   * 元の絵は変えないので、選択をやめるまでは何度でも変えられる。
   * @param {Partial<import('./selection.js').Overlay>} changes
   */
  setOverlay(changes) {
    if (!this.selection || !this.#canEdit()) return;
    const overlay = { ...this.overlay, ...changes };
    const transaction = this.#transaction();
    this.selection = { ...this.selection, overlay };
    if (this.selection.floating) this.#float(this.selection.floating, this.selection);
    transaction.commit();
  }

  /** 選んだ絵の重ね方 @returns {import('./selection.js').Overlay} */
  get overlay() {
    return this.selection?.overlay ?? OPAQUE;
  }

  /**
   * 浮いている絵と、その下の絵を入れ替える。画像からはみ出した所は変えない (元アプリの「フロート範囲入れ替え」)。
   * @returns {boolean} 入れ替えたかどうか。浮いている絵がなければ、何もせずに false を返す
   */
  exchange() {
    if (!this.selection?.floating || !this.#canEdit()) return false;
    const { left, top, width, mask, floating } = this.selection;
    const transaction = this.#transaction();
    const pixels = floating.pixels.slice();
    const base = floating.base.slice();
    for (let i = 0; i < pixels.length; i++) {
      const x = left + (i % width);
      const y = top + Math.floor(i / width);
      if ((mask !== null && mask[i] === 0) || !this.bitmap.contains(x, y)) continue;
      const at = y * this.bitmap.width + x;
      [pixels[i], base[at]] = [base[at], pixels[i]];
    }
    this.#float({ pixels, base }, this.selection);
    transaction.commit();
    return true;
  }

  /**
   * 選んだ所を消す。選んでいなければ、レイヤーの全体を消す (元アプリの、消しゴムのダブルクリック)。
   * 消した所は消しゴムと同じ色になり、選択範囲は残る。
   * @returns {boolean} 消したかどうか
   */
  eraseAll() {
    if (!this.#canEdit()) return false;
    const transaction = this.#transaction();
    const { bitmap: { pixels }, mask, show, finish } = this.#paintTarget(true);
    const back = this.#erasedPixel;
    for (let i = 0; i < pixels.length; i++) {
      if (mask === null || mask[i] === 1) pixels[i] = back;
    }
    show();
    finish();
    transaction.commit();
    return true;
  }

  /** コピーした絵。なければ null @returns {Bitmap | null} */
  get copied() {
    if (!this.#clipboard) return null;
    const { width, height, pixels } = this.#clipboard;
    const bitmap = new Bitmap(width, height);
    bitmap.pixels.set(pixels);
    return bitmap;
  }

  /** 選んだ絵を、あとで貼り付けるために写し取る。 */
  copySelection() {
    if (!this.selection) return;
    const { left, top, width, height, mask } = this.selection;
    this.#clipboard = { left, top, width, height, mask, pixels: this.#selectedPixels() };
  }

  /** 選んだ絵を消す。浮いていれば下の絵に戻し、浮いていなければ背景色で塗る。 */
  deleteSelection() {
    if (!this.selection || !this.#canEdit()) return;
    const transaction = this.#transaction();
    const { floating } = this.selection;
    if (floating) this.bitmap.pixels.set(floating.base);
    else this.#clearSelected();
    this.selection = null;
    transaction.commit();
  }

  /**
   * コピーした絵を、コピーした位置に浮かせて貼る。今の選択範囲とぴったり重なるときは少しずらす。
   * @param {{left: number, top: number, width: number, height: number}} visible
   *   画像の中の見えている範囲。コピーした位置がここから外れていれば、この中央に貼る。
   *   中央に収まらない絵は、左上をそろえる
   * @param {Bitmap | null} picture ほかのアプリでコピーした絵。あれば、コピーした絵の代わりに中央に貼る
   * @param {{newLayer?: boolean}} options newLayer なら、今のレイヤーの上に新しいレイヤーを加えて、そこに貼る。
   *   下の絵は変わらないので、重なってもずらさない
   */
  paste(visible, picture = null, { newLayer = false } = {}) {
    if ((!this.#clipboard && !picture) || (!newLayer && !this.#canEdit())) return;
    const { width, height, pixels, mask = null } = picture ?? this.#clipboard;
    const current = newLayer ? null : this.selection;
    const isSameSize = current?.width === width && current.height === height;
    // ほかのアプリの絵には位置がない。続けて貼ったときは、前に貼った絵からずらし、そうでなければ中央に置く
    const unplaced = isSameSize && current.floating ? current : { left: -width, top: -height };
    let { left, top } = picture ? unplaced : this.#clipboard;
    if (current?.left === left && current.top === top && current.width === width && current.height === height) {
      left += PASTE_OFFSET;
      top += PASTE_OFFSET;
    }
    if (!rectsOverlap({ left, top, width, height }, visible)) {
      left = visible.left + Math.max(Math.floor((visible.width - width) / 2), 0);
      top = visible.top + Math.max(Math.floor((visible.height - height) / 2), 0);
    }
    if (newLayer) {
      this.#insertFloating(this.#createEmptyLayer(), { left, top, width, height, mask, pixels });
      return;
    }
    const transaction = this.#transaction();
    this.#float({ pixels, base: this.bitmap.pixels.slice() }, { left, top, width, height, mask });
    // 続けて貼ると、さらにずれていくようにする
    ({ left, top } = this.selection);
    if (!picture) this.#clipboard = { left, top, width, height, mask, pixels };
    transaction.commit();
  }

  /** 選んだ絵。矩形の中でも、選んでいない所は透明にする。なければ null @returns {Bitmap | null} */
  get selectedPicture() {
    if (!this.selection) return null;
    const { width, height } = this.selection;
    const bitmap = new Bitmap(width, height);
    bitmap.pixels.set(this.#selectedPixels());
    return bitmap;
  }

  /**
   * 選んだ絵を、大きさを変えた絵に替える。中心は動かさず、選んだまま浮かせる。
   * @param {Bitmap} resized selectedPicture の大きさを変えたもの
   * @returns {boolean} 替えたかどうか
   */
  resizeSelected(resized) {
    if (!this.selection || !this.#canEdit()) return false;
    const { left, top, width, height, mask } = this.selection;
    const shape = mask && scaleImage({ width, height, pixels: mask }, resized);
    // なめらかに縮めると、選んだ形のすぐ外にも色がにじむので、そこも選ぶ
    const selected = shape && Uint8Array.from(
      shape.pixels, (inside, i) => (inside || alphaOf(resized.pixels[i]) !== 0 ? 1 : 0),
    );
    const transaction = this.#transaction();
    this.#transformSelected(() => ({
      left: left + Math.floor((width - resized.width) / 2),
      top: top + Math.floor((height - resized.height) / 2),
      width: resized.width,
      height: resized.height,
      mask: selected?.includes(0) ? selected : null,
      pixels: resized.pixels,
    }));
    transaction.commit();
    return true;
  }

  /**
   * 新しい絵を浮かせて入れる。選んだ所があればその中央、なければ見えている範囲の中央に置く。
   * @param {{width: number, height: number, pixels: Uint32Array}} picture
   * @param {{left: number, top: number, width: number, height: number}} visible 画像の中の見えている範囲
   * @param {{layerName?: string}} options layerName があれば、その名前の新しいレイヤーを今のレイヤーの上に加えて、そこに入れる
   * @returns {boolean} 入れたかどうか
   */
  insert({ width, height, pixels }, visible, { layerName } = {}) {
    if (layerName === undefined && !this.#canEdit()) return false;
    const area = this.selection ?? visible;
    const left = Math.floor(area.left + (area.width - width) / 2);
    const top = Math.floor(area.top + (area.height - height) / 2);
    if (layerName !== undefined) {
      const layer = createLayer(layerName, new Bitmap(this.bitmap.width, this.bitmap.height));
      this.#insertFloating(layer, { left, top, width, height, mask: null, pixels });
      return true;
    }
    const transaction = this.#transaction();
    this.#float({ pixels, base: this.bitmap.pixels.slice() }, { left, top, width, height, mask: null });
    transaction.commit();
    return true;
  }

  /**
   * 選んだ絵を動かす。
   * @param {{merge?: boolean}} options merge は、直前もこの操作なら取り消しの 1 段階にまとめる
   */
  nudge(dx, dy, { merge = false } = {}) {
    if (!this.selection || !this.#canEdit()) return;
    const { left, top } = this.selection;
    if (merge && this.#nudgeStep && this.#nudgeStep === this.#history.lastStep) {
      this.selection = this.#history.undo().selection.before;
    }
    const transaction = this.#transaction();
    this.#float(this.#lift(), { ...this.selection, left: left + dx, top: top + dy });
    transaction.commit();
    this.#nudgeStep = this.#history.lastStep;
  }

  /** キーで打つ点の位置。打たないときは null。画像が小さくなっても中に収める。 */
  get dotPoint() {
    return this.#dotPoint && this.#clampToImage(this.#dotPoint);
  }

  set dotPoint(point) {
    this.#dotPoint = point && this.#clampToImage(point);
    this.dispatchEvent(new Event('dotmove'));
  }

  #clampToImage({ x, y }) {
    return { x: clamp(x, 0, this.bitmap.width - 1), y: clamp(y, 0, this.bitmap.height - 1) };
  }

  #restoreDotPoint(step, side) {
    const points = step && this.#dotSteps.get(step);
    if (this.#dotPoint && points) this.dotPoint = points[side];
  }

  /** キーで打つ点を、ペンの大きさずつ動かす (元アプリと同じ)。画像の外に出るときは動かさない。 */
  moveDot(dx, dy) {
    const pen = this.penSizes[this.tool];
    const { x, y } = this.dotPoint;
    const point = { x: x + dx * pen.width, y: y + dy * pen.height };
    if (this.bitmap.contains(point.x, point.y)) this.dotPoint = point;
    this.#turnHeading(dx, dy);
  }

  /** 縦か横だけに動いたら、もう片方の向きは前のまま残す。上、右と動いたあとは、右上に進む緩い斜めになる。 */
  #turnHeading(dx, dy) {
    const { x, y } = this.#heading;
    const wide = dx !== 0 && dy !== 0 ? Math.abs(x) > Math.abs(y) : dx !== 0;
    this.#heading = {
      x: (Math.sign(dx) || Math.sign(x)) * (wide ? 2 : 1),
      y: (Math.sign(dy) || Math.sign(y)) * (wide ? 1 : 2),
    };
  }

  /** キーで打つ点の所に、1 回だけ描く。 */
  strokeDot() {
    if (!this.#canEdit()) return;
    const { dotPoint } = this;
    this.#beginStroke(dotPoint, this.tool, false).end();
    this.#rememberDotStep(dotPoint);
  }

  /** キーで打つ点の所から形を 1 回描き、続きの始まる所へ点を動かす (元アプリのコマンドの再生)。 */
  repeatDot() {
    if (!this.repeatShape || !this.#canEdit()) return;
    const { dotPoint } = this;
    this.#beginRepeat(dotPoint, this.tool, false, this.#heading).end();
    this.#rememberDotStep(dotPoint);
  }

  #rememberDotStep(before) {
    // 何も変わらないときの lastStep は前の段階なので、上書きしない
    const { lastStep } = this.#history;
    if (lastStep && !this.#dotSteps.has(lastStep)) this.#dotSteps.set(lastStep, { before, after: this.dotPoint });
  }

  /**
   * 押してから離すまでの操作を始める。
   * 返す操作は move(point) と end() で進め、cancel() で始める前に戻す。
   * 選んだ絵を動かすときは、move(point, {constrain: true}) の間だけ縦か横に固定する。
   * @param {{x: number, y: number}} point 画像の座標
   * @param {{tool?: string, constrain?: boolean, replace?: boolean, duplicate?: boolean,
   *   combine?: 'new' | 'add' | 'subtract', trim?: boolean, erasesSame?: boolean}} options
   *   constrain は線の縦横の固定と直線 (Shift)、replace は離れた所も含めて同じ色をすべて対象にすること
   *   (Command / Ctrl。バケツと、同じ色の選択で使う)、
   *   duplicate は選んだ絵を元の場所に残して動かす (Option / Alt)、
   *   combine は選んだ所を今の範囲にどう合わせるか (Shift で add、Shift と Option / Alt で subtract)、
   *   trim は囲んで選ぶときに外側の白と透明を除くこと (Command / Ctrl)、
   *   erasesSame は鉛筆を描画色と同じ色の点から始めたら消しゴムにすること
   */
  begin(
    point,
    {
      tool = this.tool,
      constrain = false,
      replace = tool === 'select' ? this.selectsApart : this.replaceMode,
      duplicate = false,
      combine = this.combineMode,
      trim = this.trimsBlank,
      erasesSame = true,
    } = {},
  ) {
    switch (tool) {
      case 'select':
        if (combine === 'new' && this.selection && isSelected(this.selection, point)) {
          if (!this.#canEdit()) return NO_ACTION;
          return this.#beginMove(point, duplicate, replace);
        }
        if (this.selectShape === 'color') return this.#beginColorSelect(point, combine, replace);
        return this.selectShape === 'lasso'
          ? this.#beginLasso(point, combine, trim)
          : this.#beginMarquee(point, combine, trim);
      case 'eyedropper':
        return this.#beginPick(point);
      case 'bucket':
        if (!this.#canEdit()) return NO_ACTION;
        return this.#beginFill(point, replace);
      default:
        if (!this.#canEdit()) return NO_ACTION;
        return this.repeatShape
          ? this.#beginRepeat(point, tool, constrain)
          : this.#beginStroke(point, tool, constrain, erasesSame);
    }
  }

  #changed() {
    this.#imageIsStale = true;
    if (this.#composedId !== this.#history.activeId) this.#composite.reset();
    this.#composedId = this.#history.activeId;
    this.dispatchEvent(new Event('change'));
  }

  /** 選んでいるレイヤーの絵を変えてよいか。隠れていて見えないときは、変えずに知らせる。 */
  #canEdit() {
    if (this.activeLayer.visible) return true;
    this.dispatchEvent(new Event('blocked'));
    return false;
  }

  /** 取り消しの 1 段階になる操作。確定するまでは元に戻せる。 */
  #transaction() {
    const { bitmap } = this;
    const before = bitmap.pixels.slice();
    const selectionBefore = this.selection;
    return {
      commit: () => {
        this.#history.record(bitmap, before, { before: selectionBefore, after: this.selection });
        this.#changed();
      },
      rollback: () => {
        bitmap.pixels.set(before);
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

  /** 選んだ絵の画素。矩形の中でも、選んでいない所は透明にする。 */
  #selectedPixels() {
    const { floating, mask } = this.selection;
    if (floating) return floating.pixels;
    const pixels = copyRect(this.bitmap.pixels, this.bitmap.width, this.selection);
    return mask ? pixels.map((pixel, i) => (mask[i] ? pixel : TRANSPARENT)) : pixels;
  }

  /** 選んだ所を消す。浮いていないときに使う。 */
  #clearSelected() {
    const { mask } = this.selection;
    const back = this.#erasedPixel;
    const pixels = copyRect(this.bitmap.pixels, this.bitmap.width, this.selection);
    const cleared = pixels.map((pixel, i) => (mask === null || mask[i] ? back : pixel));
    pasteRect(this.bitmap.pixels, this.bitmap.width, this.selection, cleared);
  }

  /** 選んだ絵を浮かせる。元の場所は背景色で塗るが、duplicate なら今の絵のまま残す。 */
  #lift(duplicate = false) {
    const { floating } = this.selection;
    if (floating && !duplicate) return floating;
    const pixels = this.#selectedPixels();
    if (!duplicate) this.#clearSelected();
    return { pixels, base: this.bitmap.pixels.slice() };
  }

  /** 矩形の 1 ドットが画像の中に残るように、選択範囲と同じ形の area の位置を直す。 */
  #keepInside({ left, top, width, height, mask, overlay = OPAQUE }) {
    return {
      left: clamp(left, 1 - width, this.bitmap.width - 1),
      top: clamp(top, 1 - height, this.bitmap.height - 1),
      width,
      height,
      mask,
      overlay,
    };
  }

  /** 浮いた絵を、選択範囲と同じ形の area の位置に重ねる。 */
  #float(floating, area) {
    this.selection = { ...this.#keepInside(area), floating };
    this.bitmap.pixels.set(floating.base);
    stamp(this.bitmap, this.selection, floating.pixels, this.selection.overlay);
  }

  /**
   * 選んだ絵を、convert で作った絵に替える。範囲の形が変わるときは浮かせる。
   * 変わらないときは画素を入れ替えるだけにして、透明な所が背景色にならないようにする。
   * @param {(picture: import('./transform.js').Picture) => import('./transform.js').Picture} convert
   */
  #transformSelected(convert) {
    const { selection, bitmap } = this;
    const picture = convert({ ...selection, pixels: this.#selectedPixels() });
    if (selection.floating || !sameArea(picture, selection)) {
      const { base } = this.#lift();
      this.#float({ pixels: picture.pixels, base }, { ...picture, overlay: selection.overlay });
      return;
    }
    const { mask } = selection;
    const pixels = copyRect(bitmap.pixels, bitmap.width, selection)
      .map((pixel, i) => (mask === null || mask[i] ? picture.pixels[i] : pixel));
    pasteRect(bitmap.pixels, bitmap.width, selection, pixels);
  }

  /** 今の選択範囲に、新しく選んだ所 (なければ null) を combine の方法で合わせる関数を作る。 */
  #combiner(combine) {
    const base = this.selection;
    return (piece) => {
      this.selection =
        combine === 'new' ? piece : combineSelections(base, piece, combine, this.bitmap);
      this.#changed();
    };
  }

  /** 囲んで選ぶ。新しく選ぶときに動かさずに離すと、選択をやめるだけになる。 */
  #beginMarquee(start, combine, trim) {
    const transaction = this.#transaction();
    const apply = this.#combiner(combine);
    const select = this.selectShape === 'ellipse' ? selectEllipse : selectRect;
    let current = start;
    let piece = null;
    apply(null);
    return {
      move: (point) => {
        if (point.x === current.x && point.y === current.y) return;
        current = point;
        piece = select(boundsOf([start, point]), this.bitmap);
        apply(piece);
      },
      end: () => {
        // 囲んでいる間は囲んだ形を見せ、離したときに輪郭に沿わせる
        if (trim && piece) apply(trimBlank(piece, this.bitmap));
        transaction.commit();
      },
      cancel: transaction.rollback,
    };
  }

  /** なぞった線で囲んで選ぶ。囲んでいる間は lassoPoints に線を持ち、離したときに選ぶ。 */
  #beginLasso(start, combine, trim) {
    const transaction = this.#transaction();
    const apply = this.#combiner(combine);
    const points = [start];
    this.lassoPoints = points;
    apply(null);
    return {
      move: (point) => {
        const last = points.at(-1);
        if (point.x === last.x && point.y === last.y) return;
        points.push(point);
        this.#changed();
      },
      end: () => {
        this.lassoPoints = null;
        if (points.length > 1) {
          const piece = selectLasso(points, this.bitmap);
          apply(trim && piece ? trimBlank(piece, this.bitmap) : piece);
        }
        transaction.commit();
      },
      cancel: () => {
        this.lassoPoints = null;
        transaction.rollback();
      },
    };
  }

  /** 押した点と同じ色の所を選ぶ。新しく選ぶときに画像の外を押すと、選択をやめるだけになる。 */
  #beginColorSelect(point, combine, apart) {
    const transaction = this.#transaction();
    const apply = this.#combiner(combine);
    const onImage = this.bitmap.contains(point.x, point.y);
    apply(onImage ? selectColor(this.bitmap, point, apart) : null);
    return { move() {}, end: transaction.commit, cancel: transaction.rollback };
  }

  #beginMove(start, duplicate, apart) {
    const transaction = this.#transaction();
    const origin = this.selection;
    /** 縦か横に固定している間だけある。Shift を押し直すと、向きを選び直せる */
    let lock = null;
    let floating = null;
    return {
      move: (point, { constrain = false } = {}) => {
        lock = constrain ? (lock ?? axisLock(start)) : null;
        const { x, y } = lock ? lock(point) : point;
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
        // 同じ色を選ぶときは、選んだ所の中でも、押すだけで選び直せる
        const reselected =
          this.selectShape === 'color' && !origin.floating && !floating &&
          this.bitmap.contains(start.x, start.y)
            ? selectColor(this.bitmap, start, apart)
            : origin;
        // 全体を選ぶと外側を押せないので、中を押すだけで選択をやめる
        const { width, height } = this.bitmap;
        const coversAll =
          origin.mask === null &&
          origin.left <= 0 && origin.top <= 0 &&
          origin.left + origin.width >= width && origin.top + origin.height >= height;
        if (!sameArea(reselected, origin)) this.selection = reselected;
        else if (!floating && coversAll) this.selection = null;
        transaction.commit();
      },
      cancel: transaction.rollback,
    };
  }

  /**
   * 描く先を決める。masks が真なら選んだ絵だけの画像に描くので、範囲の外には塗りも広がらない。
   * 浮いた絵に描くと、そのあと動かしても一緒に動く。
   * @returns {{bitmap: Bitmap, left: number, top: number, mask: Uint8Array | null,
   *   accepts: (point: {x: number, y: number}) => boolean, show: () => void, finish: () => void}}
   *   left と top は描く先の左上。accepts は画像の点に描けるかどうか。描いたら show で画面の絵に反映し、確定の前に finish を呼ぶ
   */
  #paintTarget(masks = this.masksToSelection) {
    const origin = this.selection;
    if (!origin || !masks) {
      this.selection = null;
      return {
        bitmap: this.bitmap, left: 0, top: 0, mask: null, accepts: () => true, show() {}, finish() {},
      };
    }
    const { left, top, width, height, mask, floating } = origin;
    const original =
      floating?.pixels ?? copyRect(this.bitmap.pixels, this.bitmap.width, origin);
    const bitmap = new Bitmap(width, height);
    bitmap.pixels.set(original);
    const show = () => {
      // 矩形の中でも、選んでいない所は描く前に戻す
      mask?.forEach((selected, i) => {
        if (!selected) bitmap.pixels[i] = original[i];
      });
      if (floating) this.#float({ pixels: bitmap.pixels, base: floating.base }, origin);
      else pasteRect(this.bitmap.pixels, this.bitmap.width, origin, bitmap.pixels);
    };
    const finish = () => {
      // 何も変わらなければ、取り消しの段階を作らない
      if (bitmap.pixels.every((pixel, i) => pixel === original[i])) this.selection = origin;
    };
    const accepts = (point) => isSelected(origin, point);
    return { bitmap, left, top, mask, accepts, show, finish };
  }

  /** 不透明度の設定に合わせて、画素 under の上に色を塗ったあとの画素 */
  #paintOver(under, color = this.colors.fore) {
    const pixel = packColor(color, this.alpha);
    return this.blends && color ? blendPixels(pixel, under) : pixel;
  }

  /** bitmap の画素のうち、test(番号) が真になる所を塗る。 */
  #paintWhere({ pixels }, test) {
    for (let i = 0; i < pixels.length; i++) {
      if (test(i)) pixels[i] = this.#paintOver(pixels[i]);
    }
  }

  /** #paintTarget で決めた描く先のうち、test(番号) が真になる所を、前景色と背景色の模様で塗る。 */
  #paintPattern({ bitmap: { pixels, width }, left, top }, test) {
    const { fore, back } = this.colors;
    for (let i = 0; i < pixels.length; i++) {
      if (!test(i)) continue;
      const isFore = isForeAt(this.pattern, left + (i % width), top + Math.floor(i / width));
      pixels[i] = this.#paintOver(pixels[i], isFore ? fore : back);
    }
  }

  /** 1×1 の鉛筆で描画色と同じ色の点から描き始めると、消しゴムになる。元アプリと同じく、半透明では働かない。 */
  #startsErasing(point) {
    const { fore } = this.colors;
    const pen = this.penSizes.pencil;
    return (
      fore !== null &&
      this.alpha === 255 &&
      pen.width === 1 &&
      pen.height === 1 &&
      this.bitmap.contains(point.x, point.y) &&
      this.bitmap.get(point.x, point.y) === packColor(fore)
    );
  }

  /** bitmap に線を引くときの、drawLine に渡す塗り方 */
  #strokeFill(bitmap, erases) {
    const { pixels } = bitmap;
    if (erases) {
      const back = this.#erasedPixel;
      return (from, to) => pixels.fill(back, from, to);
    }
    // 描き始める前の絵と混ぜるので、1 回のドラッグの中では重なっても濃くならない
    const original = pixels.slice();
    return (from, to) => {
      for (let i = from; i < to; i++) pixels[i] = this.#paintOver(original[i]);
    };
  }

  #beginStroke(start, tool, constrain, erasesSame = true) {
    const transaction = this.#transaction();
    const target = this.#paintTarget();
    const erases = tool === 'eraser' || (erasesSame && this.#startsErasing(start));
    const fill = this.#strokeFill(target.bitmap, erases);
    const painted = new Uint8Array(target.bitmap.pixels.length);
    const fillRow = (from, to) => {
      fill(from, to);
      painted.fill(1, from, to);
    };
    const pen = { ...this.penSizes[tool] };
    const lock = constrain ? axisLock(start) : (point) => point;
    let current = start;
    let moved = false;

    const toTarget = ({ x, y }) => ({ x: x - target.left, y: y - target.top });
    const lineTo = (from, to) => {
      drawLine(target.bitmap, toTarget(from), toTarget(to), pen, fillRow);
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
        this.#commitPainted(transaction, target, (i) => painted[i] === 1);
        if (this.#dotPoint) this.dotPoint = current;
      },
      cancel: transaction.rollback,
    };
  }

  /**
   * 形をくり返して描く。動かすたびに初めの絵から描き直すので、離すまで向きと長さを変えられる。
   * 線の端から続けて描けるように、同じ色の点から始めても消しゴムにはしない。
   * @param {{x: number, y: number} | null} heading 動かさないときの形の向き。null なら登録した向き
   */
  #beginRepeat(start, tool, constrain, heading = null) {
    const transaction = this.#transaction();
    const target = this.#paintTarget();
    const { bitmap } = target;
    const original = bitmap.pixels.slice();
    const fill = this.#strokeFill(bitmap, tool === 'eraser');
    const painted = new Uint8Array(original.length);
    const fillRow = (from, to) => {
      fill(from, to);
      painted.fill(1, from, to);
    };
    const pen = { ...this.penSizes[tool] };
    const shape = heading ? turnShape(this.repeatShape, heading) : this.repeatShape;
    let current = start;
    let line;
    const draw = (from, to) => {
      bitmap.pixels.set(original);
      painted.fill(0);
      line = repeatLine(shape, from, to, pen);
      for (const { x, y } of line.points) {
        const point = { x: x - target.left, y: y - target.top };
        drawLine(bitmap, point, point, pen, fillRow);
      }
      target.show();
      this.#changed();
    };
    draw(start, start);

    return {
      move: (point) => {
        if (point.x === current.x && point.y === current.y) return;
        current = point;
        draw(start, point);
      },
      end: () => {
        // Shift を押して動かさずに離したら、前の線の続きから押した点まで描く
        const unmoved = current.x === start.x && current.y === start.y;
        if (constrain && unmoved && this.#lastPoint) draw(this.#lastPoint, start);
        this.#lastPoint = line.next;
        this.#turnHeading(line.step.x, line.step.y);
        target.finish();
        this.#commitPainted(transaction, target, (i) => painted[i] === 1);
        if (this.#dotPoint) this.dotPoint = line.next;
      },
      cancel: transaction.rollback,
    };
  }

  #beginFill({ x, y }, replace) {
    const transaction = this.#transaction();
    const target = this.#paintTarget();
    const [targetX, targetY] = [x - target.left, y - target.top];
    const original = target.bitmap.pixels.slice();
    // 浮いた絵は画像の外にも続くので、押した点が画像の中にあることも確かめる
    if (this.bitmap.contains(x, y) && target.accepts({ x, y })) {
      const { bitmap, mask } = target;
      const marks = markSameColor(bitmap, targetX, targetY, { apart: replace, mask });
      this.#paintPattern(target, (i) => marks[i] === 1);
      target.show();
      this.#changed();
    }
    return {
      move() {},
      end: () => {
        target.finish();
        this.#commitPainted(transaction, target, (i) => target.bitmap.pixels[i] !== original[i]);
      },
      cancel: transaction.rollback,
    };
  }

  /**
   * 描いた段階を確定し、自動選択のために描いた所を覚える。
   * @param {(index: number) => boolean} isPainted 描く先の画素の番号が、描いた所かどうか
   */
  #commitPainted(transaction, { bitmap: { width, height }, left, top, mask }, isPainted) {
    const { lastStep } = this.#history;
    transaction.commit();
    // 何も変わらなければ段階ができないので、前に描いた所を覚えたままにする
    if (this.#history.lastStep === lastStep) return;
    const area = selectWhere({ left, top, width, height }, this.bitmap, (x, y) => {
      const i = (y - top) * width + x - left;
      return isPainted(i) && (mask === null || mask[i] === 1);
    });
    this.#painted = area && { step: this.#history.lastStep, bitmap: this.bitmap, area };
  }

  #beginPick(start) {
    const original = this.colors.fore;
    const originalAlpha = this.alpha;
    const pick = (color, alpha) => {
      this.colors.fore = color;
      this.alpha = alpha;
      this.dispatchEvent(
        new CustomEvent('colorpick', { detail: { color, alpha, previous: original } }),
      );
    };
    const move = ({ x, y }) => {
      if (!this.bitmap.contains(x, y)) return;
      const pixel = this.image.get(x, y);
      // 透明には不透明度がないので、拾い始める前のままにする
      pick(unpackColor(pixel), alphaOf(pixel) || originalAlpha);
    };
    move(start);
    return { move, end() {}, cancel: () => pick(original, originalAlpha) };
  }
}
