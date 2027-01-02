import { FloatingWindow } from './floating-window.js';
import { t } from './i18n.js';

/** 透明な所の後ろに見せる背景と、その名前。ボタンを押すとこの順に変わる */
const BACKGROUNDS = { checker: t('市松模様'), white: t('白'), gray: t('グレー'), black: t('黒') };

/**
 * 絵を実寸か、その数倍で見せる、動かせる小窓。元アプリのプレビューウィンドウにあたる。
 * 絵の全体が画面に収まらないときは小窓を小さくし、編集画面の中央に見えている所に合わせてスクロールする。
 *
 * 初めは編集画面の右上に置く。位置の表し方は FloatingWindow と同じ。
 * 位置、倍率、背景が変わると change イベントを出す。
 */
export class Preview extends EventTarget {
  #element;
  #editor;
  #view;
  #box;
  #canvas;
  #zoomSelect;
  #backgroundButton;
  #renderRequested = false;
  #window;

  /**
   * @param {HTMLElement} element 小窓
   * @param {HTMLElement} area 編集画面
   * @param {{position: {x: number, y: number} | null, zoom: number, background: string}} options
   *   zoom は 1 ドットを CSS の何 px で見せるか、background は BACKGROUNDS のどれか
   */
  constructor(element, area, editor, view, { position, zoom, background }) {
    super();
    this.#element = element;
    this.#editor = editor;
    this.#view = view;
    this.#box = element.querySelector('.preview-box');
    this.#canvas = element.querySelector('canvas');
    this.#zoomSelect = element.querySelector('.preview-zoom');
    this.#backgroundButton = element.querySelector('.preview-background');
    this.zoom = zoom;
    this.background = background;
    this.#showOptions();

    editor.addEventListener('change', () => this.#requestRender());
    view.addEventListener('viewchange', () => this.#follow());
    this.#zoomSelect.addEventListener('change', () => {
      this.zoom = Number(this.#zoomSelect.value);
      this.#optionsChanged();
    });
    this.#backgroundButton.addEventListener('click', () => {
      const names = Object.keys(BACKGROUNDS);
      this.background = names[(names.indexOf(this.background) + 1) % names.length];
      this.#optionsChanged();
    });

    this.#window = new FloatingWindow(element, element.querySelector('.preview-bar'), {
      position,
      watched: [area],
      fit: () => this.#limitSize(),
      defaultPlace: () => {
        const margin = 8;
        const { right, top } = area.getBoundingClientRect();
        return { left: right - element.offsetWidth - margin, top: top + margin };
      },
    });
    this.#window.addEventListener('place', () => this.#follow());
    this.#window.addEventListener('move', () => this.dispatchEvent(new Event('change')));
    this.#requestRender();
  }

  get position() {
    return this.#window.position;
  }

  #optionsChanged() {
    this.#showOptions();
    this.#follow();
    this.dispatchEvent(new Event('change'));
  }

  #showOptions() {
    this.#zoomSelect.value = this.zoom;
    const label = t`プレビューの背景: ${BACKGROUNDS[this.background]}`;
    this.#backgroundButton.title = label;
    this.#backgroundButton.setAttribute('aria-label', label);
    this.#element.dataset.background = this.background;
    this.#resizeCanvas();
  }

  #resizeCanvas() {
    const { width, height } = this.#editor.image;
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
      const { data, width, height } = this.#editor.image;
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
}
