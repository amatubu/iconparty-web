const clamp = (value, max) => Math.min(Math.max(value, 0), max);

/** 透明な所の後ろに見せる背景と、その名前。ボタンを押すとこの順に変わる */
const BACKGROUNDS = { checker: '市松模様', white: '白', gray: 'グレー', black: '黒' };
/** ボタンの上で押しても、これより動けば小窓の移動とみなす (px) */
const MOVE_THRESHOLD = 4;

/**
 * 絵を実寸か、その数倍で見せる、動かせる小窓。元アプリのプレビューウィンドウにあたる。
 * 絵の全体が画面に収まらないときは小窓を小さくし、編集画面の中央に見えている所に合わせてスクロールする。
 *
 * 位置は、動ける範囲の中の割合 {x, y} (0〜1) で表す。画面や絵の大きさが変わっても外に出ず、
 * 端に寄せた小窓は端に残る。まだ動かしていなければ null で、編集画面の右上に置く。
 * 位置、倍率、背景が変わると change イベントを出す。
 */
export class Preview extends EventTarget {
  #element;
  #area;
  #editor;
  #view;
  #box;
  #canvas;
  #zoomSelect;
  #backgroundButton;
  #renderRequested = false;
  /** 帯を押している間の状態。x と y は小窓の左上から押した点までの距離 */
  #grip = null;
  /** 直前に帯を押したとき、小窓を動かしたか */
  #moved = false;

  /**
   * @param {HTMLElement} element 小窓
   * @param {HTMLElement} area 編集画面
   * @param {{position: {x: number, y: number} | null, zoom: number, background: string}} options
   *   zoom は 1 ドットを CSS の何 px で見せるか、background は BACKGROUNDS のどれか
   */
  constructor(element, area, editor, view, { position, zoom, background }) {
    super();
    this.#element = element;
    this.#area = area;
    this.#editor = editor;
    this.#view = view;
    this.#box = element.querySelector('.preview-box');
    this.#canvas = element.querySelector('canvas');
    this.#zoomSelect = element.querySelector('.preview-zoom');
    this.#backgroundButton = element.querySelector('.preview-background');
    this.position = position;
    this.zoom = zoom;
    this.background = background;
    this.#showOptions();

    editor.addEventListener('change', () => this.#requestRender());
    view.addEventListener('viewchange', () => this.#follow());
    const bar = element.querySelector('.preview-bar');
    bar.addEventListener('pointerdown', (event) => this.#startMove(event));
    window.addEventListener('pointermove', (event) => this.#move(event, bar));
    for (const type of ['pointerup', 'pointercancel']) {
      window.addEventListener(type, (event) => this.#endMove(event));
    }
    // ボタンの上から動かしたときは、ボタンを押したことにしない
    bar.addEventListener('click', (event) => {
      if (this.#moved && event.detail > 0) event.stopPropagation();
    }, { capture: true });
    this.#zoomSelect.addEventListener('change', () => {
      this.zoom = Number(this.#zoomSelect.value);
      this.#optionsChanged();
    });
    this.#backgroundButton.addEventListener('click', () => {
      const names = Object.keys(BACKGROUNDS);
      this.background = names[(names.indexOf(this.background) + 1) % names.length];
      this.#optionsChanged();
    });

    // 表示したときと、絵や画面の大きさが変わったとき
    const refit = () => {
      this.#limitSize();
      this.#place();
      this.#follow();
    };
    const observer = new ResizeObserver(refit);
    observer.observe(element);
    observer.observe(area);
    window.addEventListener('resize', refit);
    this.#requestRender();
  }

  #optionsChanged() {
    this.#showOptions();
    this.#follow();
    this.dispatchEvent(new Event('change'));
  }

  #showOptions() {
    this.#zoomSelect.value = this.zoom;
    const label = `プレビューの背景: ${BACKGROUNDS[this.background]}`;
    this.#backgroundButton.title = label;
    this.#backgroundButton.setAttribute('aria-label', label);
    this.#element.dataset.background = this.background;
    this.#resizeCanvas();
  }

  #resizeCanvas() {
    const { width, height } = this.#editor.bitmap;
    this.#canvas.style.width = `${width * this.zoom}px`;
    this.#canvas.style.height = `${height * this.zoom}px`;
    this.#limitSize();
  }

  /** 絵の全体を出すと画面からはみ出すかどうかを調べ、はみ出すなら小窓を小さくする。スクロールの位置は失われるので、あとで #follow を呼ぶ。 */
  #limitSize() {
    const element = this.#element;
    element.classList.remove('too-large');
    const { offsetWidth, offsetHeight } = element;
    const { clientWidth, clientHeight } = document.documentElement;
    element.classList.toggle('too-large', offsetWidth > clientWidth || offsetHeight > clientHeight);
  }

  #requestRender() {
    if (this.#renderRequested) return;
    this.#renderRequested = true;
    requestAnimationFrame(() => {
      this.#renderRequested = false;
      const { data, width, height } = this.#editor.bitmap;
      const resized = this.#canvas.width !== width || this.#canvas.height !== height;
      if (resized) {
        this.#canvas.width = width;
        this.#canvas.height = height;
        this.#resizeCanvas();
      }
      this.#canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
      if (resized) this.#follow();
    });
  }

  #follow() {
    const { x, y } = this.#view.centerInImage;
    this.#box.scrollTo(
      x * this.zoom - this.#box.clientWidth / 2,
      y * this.zoom - this.#box.clientHeight / 2,
    );
  }

  /** 小窓の左上が動ける範囲 */
  get #range() {
    const { clientWidth, clientHeight } = document.documentElement;
    return {
      x: Math.max(clientWidth - this.#element.offsetWidth, 0),
      y: Math.max(clientHeight - this.#element.offsetHeight, 0),
    };
  }

  #place() {
    const range = this.#range;
    let left;
    let top;
    if (this.position) {
      left = this.position.x * range.x;
      top = this.position.y * range.y;
    } else {
      const area = this.#area.getBoundingClientRect();
      const margin = 8;
      left = clamp(area.right - this.#element.offsetWidth - margin, range.x);
      top = clamp(area.top + margin, range.y);
    }
    this.#element.style.left = `${Math.round(left)}px`;
    this.#element.style.top = `${Math.round(top)}px`;
  }

  #startMove(event) {
    if (event.button !== 0 || this.#grip || event.target === this.#zoomSelect) return;
    const { left, top } = this.#element.getBoundingClientRect();
    this.#grip = {
      pointerId: event.pointerId,
      x: event.clientX - left,
      y: event.clientY - top,
      startX: event.clientX,
      startY: event.clientY,
    };
    this.#moved = false;
  }

  #move(event, bar) {
    if (this.#grip?.pointerId !== event.pointerId) return;
    if (!this.#moved) {
      const { startX, startY } = this.#grip;
      if (Math.hypot(event.clientX - startX, event.clientY - startY) < MOVE_THRESHOLD) return;
      this.#moved = true;
      // 先に捕まえると、ボタンのクリックが届かなくなる
      bar.setPointerCapture(event.pointerId);
    }
    const range = this.#range;
    this.position = {
      x: clamp(event.clientX - this.#grip.x, range.x) / (range.x || 1),
      y: clamp(event.clientY - this.#grip.y, range.y) / (range.y || 1),
    };
    this.#place();
  }

  #endMove(event) {
    if (this.#grip?.pointerId !== event.pointerId) return;
    this.#grip = null;
    if (this.#moved) this.dispatchEvent(new Event('change'));
  }
}
