import { penRect } from './drawing.js';
import { DEFAULT_SIZE } from './resize.js';
import { isSelected, outlinePath } from './selection.js';
import { isMouseWheel } from './wheel.js';

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 16;

/** まだ倍率を選んでいないときの倍率 */
const DEFAULT_ZOOM = 8;
/** 1 ドットごとのグリッドを出す最小の倍率 (元アプリと同じ) */
const MIN_GRID_ZOOM = 4;
const WHEEL_ZOOM_STEP = 40;
const WHEEL_BURST_MS = 150;
const WHEEL_NOTCH_MS = 100;
const PINCH_ZOOM_STEP = 1.5;
const PEN_ERASER_BUTTONS = 32;
const IS_MAC = /^Mac/.test(navigator.platform);

/**
 * 鉛筆を同じ色の所から始めたとき、消しゴムにするか。
 * 指と、iPad などの画面に直接描くペンでは、もう塗ってある所か見分けにくいので、誤って消さないようにする。
 * パソコンにつないだペンタブレットは、マウスと同じにする。iPad は Mac と名乗るので、主な入力の細かさで見分ける。
 */
function erasesSame({ pointerType }) {
  if (pointerType === 'pen') return matchMedia('(pointer: fine)').matches;
  return pointerType === 'mouse';
}

/**
 * 画像の表示と、マウス、ペン、指の入力。
 * 倍率が変わると zoomchange、見えている範囲が変わると viewchange イベントを出す。
 */
export class CanvasView extends EventTarget {
  #editor;
  #viewport;
  #stage;
  #canvas;
  #grid;
  #penFrame;
  #dotFrame;
  #ruler;
  #selectionFrame;
  #lassoFrame;
  /** 枠の線を作ったときの選択範囲 */
  #outlined = null;
  /** 最後にマウスかペンがあった位置。画像の外や指のときは null。{clientX, clientY, altKey} */
  #hover = null;
  /** ルーラーで示す位置。{clientX, clientY}。描いている指も含む。画像の外では null */
  #rulerPoint = null;
  #showsRuler = false;
  #zoom = DEFAULT_ZOOM;
  #preferredZoom;
  #renderRequested = false;
  #wheelDelta = 0;
  /** 直前のホイール操作。{time, isMouse, zoomedAt} */
  #wheelBurst = { time: -Infinity, isMouse: false, zoomedAt: -Infinity };
  /** 進行中の操作。{pointerId, tool, move, end, cancel}。tool は描画のときだけ */
  #action = null;
  #touches = new Map();
  #pinch = null;
  #penSeen = false;
  #showsSelection = true;

  /** @param {{zoom?: number | null}} options zoom は前回使った倍率 */
  constructor(viewport, editor, { zoom = null } = {}) {
    super();
    this.#preferredZoom = zoom;
    this.#viewport = viewport;
    this.#editor = editor;
    this.#stage = viewport.querySelector('.stage');
    this.#canvas = viewport.querySelector('canvas');
    this.#grid = viewport.querySelector('.grid');
    this.#penFrame = viewport.querySelector('.pen-frame');
    this.#dotFrame = viewport.querySelector('.dot-frame');
    this.#ruler = viewport.querySelector('.ruler');
    this.#selectionFrame = viewport.querySelector('.selection-frame');
    this.#lassoFrame = viewport.querySelector('.lasso-frame');

    editor.addEventListener('change', () => this.#requestRender());
    editor.addEventListener('dotmove', () => this.#showDot());
    editor.addEventListener('load', () => this.#showNewImage());
    editor.addEventListener('resize', () => this.#showResizedImage());
    viewport.addEventListener('pointerdown', (event) => this.#pointerDown(event));
    viewport.addEventListener('pointermove', (event) => this.#pointerMove(event));
    viewport.addEventListener('pointerup', (event) => this.#pointerEnd(event, 'end'));
    viewport.addEventListener('pointercancel', (event) => this.#pointerEnd(event, 'cancel'));
    viewport.addEventListener('pointerleave', () => this.#setHover(null));
    viewport.addEventListener('scroll', () => {
      this.updatePenFrame();
      this.dispatchEvent(new Event('viewchange'));
    });
    viewport.addEventListener('wheel', (event) => this.#wheel(event), { passive: false });
    viewport.addEventListener('contextmenu', (event) => event.preventDefault());

    const { width, height } = editor.bitmap;
    if (zoom && width <= DEFAULT_SIZE.width && height <= DEFAULT_SIZE.height) {
      // 小さい絵なら、前回の続きとして、収まらなくてもそのままの倍率で始める
      this.#zoom = zoom;
      this.#layout();
    } else {
      this.#showNewImage();
    }
    this.#requestRender();
  }

  get zoom() {
    return this.#zoom;
  }

  /** 利用者が最後に選んだ倍率。まだなければ null。収めるための縮小では変わらない。 */
  get preferredZoom() {
    return this.#preferredZoom;
  }

  /** 表示の中央にある点。画像の座標 (端数あり) */
  get centerInImage() {
    const { x, y } = this.#center();
    const { left, top } = this.#stage.getBoundingClientRect();
    return { x: (x - left) / this.#zoom, y: (y - top) / this.#zoom };
  }

  /** 選択範囲の枠を見せるかどうか */
  get showsSelection() {
    return this.#showsSelection;
  }

  set showsSelection(shown) {
    if (shown === this.#showsSelection) return;
    this.#showsSelection = shown;
    this.#updateSelectionFrame();
  }

  /** 画像の中の見えている範囲。端の欠けたドットも含む。 */
  get visibleRect() {
    const area = this.#viewport.getBoundingClientRect();
    const image = this.#stage.getBoundingClientRect();
    const { width, height } = this.#editor.image;
    const left = Math.max(Math.floor((area.left - image.left) / this.#zoom), 0);
    const top = Math.max(Math.floor((area.top - image.top) / this.#zoom), 0);
    const right = Math.min(Math.ceil((area.right - image.left) / this.#zoom), width);
    const bottom = Math.min(Math.ceil((area.bottom - image.top) / this.#zoom), height);
    return { left, top, width: right - left, height: bottom - top };
  }

  /** 操作の途中かどうか。途中で取り消しなどをすると画像と履歴がずれる。 */
  get busy() {
    return this.#action !== null;
  }

  /** 操作の途中なら、始める前に戻す。 */
  cancelAction() {
    this.#finish('cancel');
  }

  /** 倍率を変える。anchor (画面上の点、省略時は表示の中央) の下の画素は動かさない。 */
  setZoom(zoom, anchor = this.#center()) {
    zoom = Math.min(Math.max(zoom, MIN_ZOOM), MAX_ZOOM);
    if (zoom === this.#zoom) return;
    const before = this.#stage.getBoundingClientRect();
    const x = (anchor.x - before.left) / this.#zoom;
    const y = (anchor.y - before.top) / this.#zoom;
    this.#zoom = zoom;
    this.#preferredZoom = zoom;
    this.#layout();
    const after = this.#stage.getBoundingClientRect();
    this.#viewport.scrollLeft += after.left + x * zoom - anchor.x;
    this.#viewport.scrollTop += after.top + y * zoom - anchor.y;
    this.dispatchEvent(new Event('zoomchange'));
    this.dispatchEvent(new Event('viewchange'));
  }

  /** @param {{dots: boolean, guide: number}} grid guide は区切り線の間隔 (ドット数)。0 はなし */
  setGrid({ dots, guide }) {
    this.#grid.classList.toggle('show-dots', dots);
    this.#grid.classList.toggle('show-guide', guide > 0);
    this.#grid.style.setProperty('--guide', guide);
  }

  /** マウスやペンのある行と列を、画像の端まで示すかどうか */
  setRuler(shown) {
    this.#showsRuler = shown;
    this.#updateRuler();
  }

  /** 最後に選んだ倍率か既定の倍率で表示し、収まらなければ収まるまで縮小する。 */
  #showNewImage() {
    this.#zoom = this.#preferredZoom ?? DEFAULT_ZOOM;
    this.#layout();
    while (this.#zoom > MIN_ZOOM && this.#overflows()) {
      this.#zoom /= 2;
      this.#layout();
    }
    this.#viewport.scrollTo(0, 0);
    this.dispatchEvent(new Event('zoomchange'));
  }

  /** 全体が見えていたか、収めるために縮小していたなら、収まるように倍率を選び直す。拡大して描いていたなら変えない。 */
  #showResizedImage() {
    if (!this.#overflows() || this.#zoom !== (this.#preferredZoom ?? DEFAULT_ZOOM)) {
      this.#showNewImage();
    } else {
      this.#layout();
    }
  }

  /**
   * 鉛筆と消しゴムで塗られる範囲を、マウスやペンの位置に枠で示す。
   * ツールや太さを変えたときは外から呼ぶ。
   */
  updatePenFrame() {
    this.#updateDotFrame();
    this.#updateRuler();
    const hover = this.#hover;
    const tool = this.#action ? this.#action.tool : hover?.altKey ? 'eyedropper' : this.#editor.tool;
    const pen = this.#editor.penSizes[tool];
    this.#penFrame.hidden = !hover || !pen;
    if (this.#penFrame.hidden) return;
    this.#placeFrame(this.#penFrame, { ...penRect(this.#toImage(hover), pen), ...pen });
  }

  /** キーで打つ点を、塗られる大きさの点滅する枠で示す。 */
  #updateDotFrame() {
    const { dotPoint, tool, penSizes } = this.#editor;
    const pen = penSizes[tool];
    this.#dotFrame.hidden = !dotPoint || !pen;
    if (!this.#dotFrame.hidden) this.#placeFrame(this.#dotFrame, { ...penRect(dotPoint, pen), ...pen });
  }

  /** 動いた点を示し、見えない所に出たら、見えるまでスクロールする。 */
  #showDot() {
    this.#updateDotFrame();
    if (this.#dotFrame.hidden) return;
    this.#dotFrame.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    // 動かしたすぐあとに、点滅で消えている間にならないようにする
    for (const animation of this.#dotFrame.getAnimations()) animation.currentTime = 0;
  }

  #updateRuler() {
    this.#ruler.hidden = !this.#showsRuler || !this.#rulerPoint;
    if (this.#ruler.hidden) return;
    const { x, y } = this.#toImage(this.#rulerPoint);
    const { width, height } = this.#editor.image;
    const [row, column] = this.#ruler.children;
    this.#placeFrame(row, { left: 0, top: y, width, height: 1 });
    this.#placeFrame(column, { left: x, top: 0, width: 1, height });
  }

  /** 選択範囲と、なげなわでなぞっている線を示す。 */
  #updateSelectionFrame() {
    const { selection, lassoPoints, image: bitmap } = this.#editor;
    this.#lassoFrame.hidden = !lassoPoints;
    if (lassoPoints) {
      this.#placeFrame(this.#lassoFrame, { left: 0, top: 0, width: bitmap.width, height: bitmap.height });
      const line = lassoPoints.map(({ x, y }) => `${x + 0.5} ${y + 0.5}`).join('L');
      this.#drawOutline(this.#lassoFrame, bitmap, `M${line}`);
    }
    this.#selectionFrame.hidden = !selection || !this.#showsSelection;
    if (this.#selectionFrame.hidden) return;
    this.#placeFrame(this.#selectionFrame, selection);
    const { width, height, mask } = selection;
    const last = this.#outlined;
    this.#outlined = selection;
    if (last?.mask === mask && last.width === width && last.height === height) return;
    this.#drawOutline(this.#selectionFrame, selection, outlinePath(selection));
  }

  #drawOutline(frame, { width, height }, path) {
    frame.firstElementChild.setAttribute('viewBox', `0 0 ${width} ${height}`);
    for (const line of frame.querySelectorAll('path')) line.setAttribute('d', path);
  }

  #placeFrame({ style }, { left, top, width, height }) {
    style.left = `${left * this.#zoom}px`;
    style.top = `${top * this.#zoom}px`;
    style.width = `${width * this.#zoom}px`;
    style.height = `${height * this.#zoom}px`;
  }

  /** 選択ツールで選択範囲の中にあるときは、動かせることをカーソルで示す。 */
  #updateCursor(event) {
    if (this.#action) return;
    const { tool, combineMode } = this.#editor;
    const grabs =
      tool === 'select' && combineMode === 'new' && !event.shiftKey && this.#isOnSelection(event);
    this.#viewport.classList.toggle('on-selection', grabs);
    this.#viewport.classList.toggle('duplicates', grabs && event.altKey);
  }

  #isOnSelection(event) {
    const { selection } = this.#editor;
    return selection !== null && isSelected(selection, this.#toImage(event));
  }

  #setHover(event) {
    const onImage = event && (this.#action?.tool || this.#stage.contains(event.target));
    this.#hover =
      onImage && event.pointerType !== 'touch'
        ? { clientX: event.clientX, clientY: event.clientY, altKey: event.altKey }
        : null;
    const draws = Boolean(this.#action?.tool);
    this.#rulerPoint = onImage && (draws || event.pointerType !== 'touch')
      ? { clientX: event.clientX, clientY: event.clientY }
      : null;
    this.updatePenFrame();
  }

  #overflows() {
    const { scrollWidth, clientWidth, scrollHeight, clientHeight } = this.#viewport;
    return scrollWidth > clientWidth || scrollHeight > clientHeight;
  }

  #center() {
    const rect = this.#viewport.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }

  #layout() {
    const { width, height } = this.#editor.image;
    this.#stage.style.width = `${width * this.#zoom}px`;
    this.#stage.style.height = `${height * this.#zoom}px`;
    this.#grid.style.setProperty('--zoom', `${this.#zoom}px`);
    this.#grid.classList.toggle('too-small', this.#zoom < MIN_GRID_ZOOM);
    this.updatePenFrame();
    this.#updateSelectionFrame();
  }

  #requestRender() {
    if (this.#renderRequested) return;
    this.#renderRequested = true;
    requestAnimationFrame(() => {
      this.#renderRequested = false;
      const { data, width, height } = this.#editor.image;
      if (this.#canvas.width !== width || this.#canvas.height !== height) {
        this.#canvas.width = width;
        this.#canvas.height = height;
      }
      this.#canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
      this.#updateSelectionFrame();
    });
  }

  #toImage(event) {
    const rect = this.#stage.getBoundingClientRect();
    return {
      x: Math.floor((event.clientX - rect.left) / this.#zoom),
      y: Math.floor((event.clientY - rect.top) / this.#zoom),
    };
  }

  #pointerDown(event) {
    if (this.#isOnScrollbar(event)) return;
    if (event.pointerType === 'pen') this.#penSeen = true;
    if (event.pointerType === 'touch') {
      // ペンで描いている間に触れた手のひらは無視する
      if (this.#action && !this.#touches.has(this.#action.pointerId)) return;
      this.#touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.#touches.size === 2) {
        this.#finish('cancel');
        this.#pinch = this.#measurePinch();
      }
      if (this.#touches.size > 1) return;
    }
    if (this.#action) {
      // 手のひらが先に触れていても、ペンを優先する
      if (event.pointerType !== 'pen') return;
      this.#finish('cancel');
    }

    const action = this.#createAction(event);
    if (!action) return;
    event.preventDefault();
    this.#viewport.setPointerCapture(event.pointerId);
    this.#action = { pointerId: event.pointerId, ...action };
    this.#setHover(event);
  }

  #createAction(event) {
    const command = event.metaKey || event.ctrlKey;
    const onImage = this.#stage.contains(event.target);
    const isPenEraser = event.pointerType === 'pen' && (event.buttons & PEN_ERASER_BUTTONS) !== 0;
    const pans =
      event.button === 1 ||
      (event.button === 0 && event.altKey && command) ||
      // ペンを使う人の指、または画像の外に触れた指は、表示を動かす
      (event.pointerType === 'touch' && (this.#penSeen || !onImage));
    if (pans) return this.#panAction(event);
    // Mac では Control + クリックも右クリックになる
    const isRightClick = event.button === 2 || (IS_MAC && event.button === 0 && event.ctrlKey);
    if (event.button !== 0 && !isRightClick && !isPenEraser) return null;

    let tool = this.#editor.tool;
    if (isPenEraser) tool = 'eraser';
    // 選択ツールの Alt は、絵を残して動かすために使う
    else if (isRightClick || (event.altKey && tool !== 'select')) tool = 'eyedropper';
    // 端まで選びやすいように、選択だけは画像の外からも始められる
    if (!onImage && tool !== 'select') return null;
    const gesture = this.#editor.begin(this.#toImage(event), {
      tool,
      constrain: event.shiftKey,
      replace: command || undefined,
      trim: command || undefined,
      duplicate: event.altKey,
      combine: event.shiftKey ? (event.altKey ? 'subtract' : 'add') : undefined,
      erasesSame: erasesSame(event),
    });
    return {
      tool,
      move: (moveEvent) => {
        const events = moveEvent.getCoalescedEvents?.() ?? [];
        for (const e of events.length > 0 ? events : [moveEvent]) {
          gesture.move(this.#toImage(e), { constrain: e.shiftKey });
        }
      },
      end: gesture.end,
      cancel: gesture.cancel,
    };
  }

  #panAction(start) {
    let { clientX, clientY } = start;
    return {
      move: (event) => {
        this.#viewport.scrollLeft -= event.clientX - clientX;
        this.#viewport.scrollTop -= event.clientY - clientY;
        ({ clientX, clientY } = event);
      },
      end() {},
      cancel() {},
    };
  }

  #pointerMove(event) {
    if (this.#touches.has(event.pointerId)) {
      this.#touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.#pinch) this.#movePinch();
    }
    if (this.#action?.pointerId === event.pointerId) this.#action.move(event);
    this.#setHover(event);
    this.#updateCursor(event);
  }

  #pointerEnd(event, how) {
    this.#touches.delete(event.pointerId);
    if (this.#touches.size < 2) this.#pinch = null;
    if (this.#action?.pointerId === event.pointerId) this.#finish(how);
    if (event.pointerType === 'touch' && !this.#action) this.#setHover(null);
  }

  #finish(how) {
    const action = this.#action;
    this.#action = null;
    action?.[how]();
    this.updatePenFrame();
  }

  #measurePinch() {
    const [a, b] = this.#touches.values();
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      distance: Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1),
    };
  }

  /** 2 本指: 動かすと表示を移動し、間隔を広げたり狭めたりすると倍率を変える。 */
  #movePinch() {
    const now = this.#measurePinch();
    this.#viewport.scrollLeft -= now.x - this.#pinch.x;
    this.#viewport.scrollTop -= now.y - this.#pinch.y;
    const scale = now.distance / this.#pinch.distance;
    if (scale >= PINCH_ZOOM_STEP) this.setZoom(this.#zoom * 2, now);
    else if (scale <= 1 / PINCH_ZOOM_STEP) this.setZoom(this.#zoom / 2, now);
    else now.distance = this.#pinch.distance;
    this.#pinch = now;
  }

  /**
   * マウスのホイールと、トラックパッドのピンチ (ctrlKey が付いて届く) は倍率を変える。
   * トラックパッドの 2 本指のスクロールと Shift + ホイールは、ブラウザのスクロールに任せる。
   */
  #wheel(event) {
    const burst = this.#wheelBurst;
    // 1 回の操作の途中で判定が変わらないよう、続いている間は最初の判定を使う
    if (event.timeStamp - burst.time > WHEEL_BURST_MS) burst.isMouse = isMouseWheel(event);
    burst.time = event.timeStamp;

    const isMouseZoom = burst.isMouse && !event.ctrlKey && !event.shiftKey;
    if (!isMouseZoom && !event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    if (isMouseZoom) {
      // ホイールの 1 目盛りが複数のイベントに分かれて届いても、1 段階だけ変える
      if (event.deltaY === 0 || event.timeStamp - burst.zoomedAt < WHEEL_NOTCH_MS) return;
      burst.zoomedAt = event.timeStamp;
      this.#zoomByWheel(event, event.deltaY);
      return;
    }
    this.#wheelDelta += event.deltaY;
    if (Math.abs(this.#wheelDelta) < WHEEL_ZOOM_STEP) return;
    this.#zoomByWheel(event, this.#wheelDelta);
    this.#wheelDelta = 0;
  }

  #zoomByWheel(event, delta) {
    const zoom = delta < 0 ? this.#zoom * 2 : this.#zoom / 2;
    this.setZoom(zoom, { x: event.clientX, y: event.clientY });
  }

  #isOnScrollbar(event) {
    const rect = this.#viewport.getBoundingClientRect();
    return (
      event.clientX >= rect.left + this.#viewport.clientLeft + this.#viewport.clientWidth ||
      event.clientY >= rect.top + this.#viewport.clientTop + this.#viewport.clientHeight
    );
  }
}
