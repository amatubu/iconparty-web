import { Bitmap, packColor } from './bitmap.js';
import { t } from './i18n.js';
import { SOLID, isForeAt, parsePattern } from './patterns.js';

/** 見本の一辺 (ドット数)。1 ドットを CSS の 1px で見せ、マスからはみ出す分は隠す */
const SAMPLE_SIDE = 32;

/**
 * 塗りの模様を選ぶマス目。元アプリのパターンパレットと同じ並びで、今の前景色と背景色で見せる。
 * 模様を選ぶか、種類を切り替えると change が出る。切り替えると、元アプリと同じく前景色だけの模様に戻る。
 */
export class PatternPicker extends EventTarget {
  pattern = SOLID;
  #element;
  #setSelect;
  #colors;
  /** 種類ごとの {columns, patterns}。読み込むまでは null */
  #sets = null;
  /** 並んでいるマス。{pattern, input, canvas} */
  #cells = [];

  /**
   * @param {HTMLElement} element マス目を入れる要素
   * @param {HTMLSelectElement} setSelect 種類の切り替え
   * @param {{fore: import('./bitmap.js').Color, back: import('./bitmap.js').Color}} colors
   */
  constructor(element, setSelect, set, colors) {
    super();
    this.#element = element;
    this.#setSelect = setSelect;
    this.#colors = { ...colors };
    setSelect.value = set;
    setSelect.addEventListener('change', () => {
      this.#build();
      this.#pick(SOLID);
    });
    element.addEventListener('keydown', (event) => this.#moveByRow(event));
    this.#load();
  }

  /** 種類。'standard' (24 種) か 'hyperCard' (40 種) */
  get set() {
    return this.#setSelect.value;
  }

  /** 見本の色を替える。 */
  update({ fore, back }) {
    this.#colors = { fore, back };
    this.#draw();
  }

  async #load() {
    const response = await fetch(new URL('../assets/patterns.json', import.meta.url));
    const { fill, fillHyperCard } = await response.json();
    const parse = ({ patterns }) => patterns.map(parsePattern);
    this.#sets = { standard: parse(fill), hyperCard: parse(fillHyperCard) };
    this.#build();
  }

  #build() {
    if (!this.#sets) return;
    const patterns = this.#sets[this.set];
    this.#element.classList.toggle('many', this.set === 'hyperCard');
    this.#cells = patterns.map((pattern, i) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'pattern';
      input.setAttribute('aria-label', t`模様 ${i + 1}`);
      input.addEventListener('change', () => this.#pick(pattern));
      const canvas = document.createElement('canvas');
      canvas.width = SAMPLE_SIDE;
      canvas.height = SAMPLE_SIDE;
      label.append(input, canvas);
      return { pattern, label, input, canvas };
    });
    this.#element.replaceChildren(...this.#cells.map(({ label }) => label));
    const solid = this.#cells.find(({ pattern }) => pattern.every((row, i) => row === SOLID[i]));
    solid.input.checked = true;
    this.#draw();
  }

  #pick(pattern) {
    this.pattern = pattern;
    this.dispatchEvent(new Event('change'));
  }

  #draw() {
    const fore = packColor(this.#colors.fore);
    const back = packColor(this.#colors.back);
    for (const { pattern, canvas } of this.#cells) {
      const { width, height, data, pixels } = new Bitmap(SAMPLE_SIDE, SAMPLE_SIDE);
      for (let i = 0; i < pixels.length; i++) {
        pixels[i] = isForeAt(pattern, i % width, Math.floor(i / width)) ? fore : back;
      }
      canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
    }
  }

  /** ラジオボタンの矢印キーは 1 列の並びとして動くので、上下はマス目の行に合わせる。 */
  #moveByRow(event) {
    const direction = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!direction) return;
    event.preventDefault();
    const columns = getComputedStyle(this.#element).gridTemplateColumns.split(' ').length;
    const index = this.#cells.findIndex(({ input }) => input.checked) + direction * columns;
    const next = this.#cells[index];
    if (!next) return;
    next.input.checked = true;
    next.input.focus();
    this.#pick(next.pattern);
  }
}
