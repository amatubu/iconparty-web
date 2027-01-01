const clamp = (value, max) => Math.min(Math.max(value, 0), max);

/** ボタンの上で押しても、これより動けば小窓の移動とみなす (px) */
const MOVE_THRESHOLD = 4;

/**
 * 画面の上に浮かぶ小窓を、帯のドラッグで動かす。
 *
 * 位置は、動ける範囲の中の割合 {x, y} (0〜1) で表す。画面や小窓の大きさが変わっても外に出ず、
 * 端に寄せた小窓は端に残る。まだ動かしていなければ null で、defaultPlace の位置に置く。
 * 動かし終えると move、置き直したあとに place イベントを出す。
 */
export class FloatingWindow extends EventTarget {
  #element;
  #defaultPlace;
  /** 帯を押している間の状態。x と y は小窓の左上から押した点までの距離 */
  #grip = null;
  /** 直前に帯を押したとき、小窓を動かしたか */
  #moved = false;

  /**
   * @param {HTMLElement} element 小窓
   * @param {HTMLElement} bar 動かすときにつかむ帯
   * @param {{position: {x: number, y: number} | null, defaultPlace: () => {left: number, top: number},
   *   watched: HTMLElement[], fit?: () => void}} options
   *   watched は、大きさが変わると小窓を置き直す要素。fit は、そのとき置き直す前に呼ぶ関数で、小窓の大きさを画面に合わせる
   */
  constructor(element, bar, { position, defaultPlace, watched, fit = () => {} }) {
    super();
    this.#element = element;
    this.#defaultPlace = defaultPlace;
    this.position = position;
    bar.addEventListener('pointerdown', (event) => this.#startMove(event));
    window.addEventListener('pointermove', (event) => this.#move(event, bar));
    for (const type of ['pointerup', 'pointercancel']) {
      window.addEventListener(type, (event) => this.#endMove(event));
    }
    // ボタンの上から動かしたときは、ボタンを押したことにしない
    bar.addEventListener('click', (event) => {
      if (this.#moved && event.detail > 0) event.stopPropagation();
    }, { capture: true });
    const refit = () => {
      fit();
      this.place();
    };
    const observer = new ResizeObserver(refit);
    for (const each of [element, ...watched]) observer.observe(each);
    window.addEventListener('resize', refit);
  }

  /** 小窓の左上が動ける範囲 */
  get #range() {
    const { clientWidth, clientHeight } = document.documentElement;
    return {
      x: Math.max(clientWidth - this.#element.offsetWidth, 0),
      y: Math.max(clientHeight - this.#element.offsetHeight, 0),
    };
  }

  place() {
    const range = this.#range;
    const { left, top } = this.position
      ? { left: this.position.x * range.x, top: this.position.y * range.y }
      : this.#defaultPlace();
    this.#element.style.left = `${Math.round(clamp(left, range.x))}px`;
    this.#element.style.top = `${Math.round(clamp(top, range.y))}px`;
    this.dispatchEvent(new Event('place'));
  }

  #startMove(event) {
    if (event.button !== 0 || this.#grip || event.target instanceof HTMLSelectElement) return;
    // 画面に組み込んで見せているときは動かさない
    if (getComputedStyle(this.#element).position !== 'fixed') return;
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
    this.place();
  }

  #endMove(event) {
    if (this.#grip?.pointerId !== event.pointerId) return;
    this.#grip = null;
    if (this.#moved) this.dispatchEvent(new Event('move'));
  }
}
