const clamp = (value, max) => Math.min(Math.max(value, 0), max);

/**
 * 絵を実寸 (1 ドット = CSS の 1px) で見せる、動かせる小窓。元アプリのプレビューウィンドウにあたる。
 * 絵が小窓より大きいときは、編集画面の中央に見えている所に合わせてスクロールする。
 *
 * 位置は、動ける範囲の中の割合 {x, y} (0〜1) で表す。画面や絵の大きさが変わっても外に出ず、
 * 端に寄せた小窓は端に残る。まだ動かしていなければ null で、編集画面の右上に置く。
 * 動かし終えると move イベントを出す。
 */
export class Preview extends EventTarget {
  #element;
  #area;
  #editor;
  #view;
  #box;
  #canvas;
  #renderRequested = false;
  /** 動かしている間の、小窓の左上から押した点までの距離 */
  #grip = null;

  /**
   * @param {HTMLElement} element 小窓
   * @param {HTMLElement} area 編集画面
   */
  constructor(element, area, editor, view, position) {
    super();
    this.#element = element;
    this.#area = area;
    this.#editor = editor;
    this.#view = view;
    this.#box = element.querySelector('.preview-box');
    this.#canvas = element.querySelector('canvas');
    this.position = position;

    editor.addEventListener('change', () => this.#requestRender());
    view.addEventListener('viewchange', () => this.#follow());
    const bar = element.querySelector('.preview-bar');
    bar.addEventListener('pointerdown', (event) => this.#startMove(event, bar));
    bar.addEventListener('pointermove', (event) => this.#move(event));
    bar.addEventListener('lostpointercapture', () => this.#endMove());

    // 表示したときと、絵や画面の大きさが変わったとき
    const observer = new ResizeObserver(() => {
      this.#place();
      this.#follow();
    });
    observer.observe(element);
    observer.observe(area);
    window.addEventListener('resize', () => this.#place());
    this.#requestRender();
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
      }
      this.#canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
      if (resized) this.#follow();
    });
  }

  #follow() {
    const { x, y } = this.#view.centerInImage;
    this.#box.scrollTo(x - this.#box.clientWidth / 2, y - this.#box.clientHeight / 2);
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

  #startMove(event, bar) {
    if (event.button !== 0 || this.#grip || event.target.closest('button')) return;
    event.preventDefault();
    const { left, top } = this.#element.getBoundingClientRect();
    this.#grip = { pointerId: event.pointerId, x: event.clientX - left, y: event.clientY - top };
    bar.setPointerCapture(event.pointerId);
  }

  #move(event) {
    if (this.#grip?.pointerId !== event.pointerId) return;
    const range = this.#range;
    this.position = {
      x: clamp(event.clientX - this.#grip.x, range.x) / (range.x || 1),
      y: clamp(event.clientY - this.#grip.y, range.y) / (range.y || 1),
    };
    this.#place();
  }

  #endMove() {
    this.#grip = null;
    this.dispatchEvent(new Event('move'));
  }
}
