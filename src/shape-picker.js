import { t } from './i18n.js';
import { BUILT_IN_SHAPES, repeatLine, sameShape } from './repeat.js';

/** 見本の一辺 (ドット数) */
const SAMPLE_SIDE = 13;
const DOT = { width: 1, height: 1 };

/** 形をくり返した見本を、canvas の中央に描く。 */
export function drawSample(canvas, shape, color = '#1c2026') {
  const { width, height } = canvas;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, width, height);
  if (!shape) return;
  const { next } = shape;
  const far = { x: next.x * width, y: next.y * width };
  const fits = repeatLine(shape, { x: 0, y: 0 }, far, DOT).points
    .filter(({ x, y }) => Math.abs(x) < width && Math.abs(y) < height);
  // 続く向きの中央に来るように、見えている所の真ん中を合わせる
  const middle = (values) => Math.floor((Math.min(...values) + Math.max(...values)) / 2);
  const left = Math.floor(width / 2) - middle(fits.map(({ x }) => x));
  const top = Math.floor(height / 2) - middle(fits.map(({ y }) => y));
  context.fillStyle = color;
  for (const { x, y } of fits) context.fillRect(left + x, top + y, 1, 1);
}

/**
 * 線の形を選ぶマス目。ふつうの線、元からある形、自分の形の順に並べる。
 * 選ぶと change が出る。
 */
export class ShapePicker extends EventTarget {
  /** 選んでいる形。ふつうの線なら null @type {import('./repeat.js').RepeatShape | null} */
  shape = null;
  #element;
  #normal;
  #cells = [];

  /** @param {HTMLElement} element マス目。ふつうの線のマスと、形を作るボタンが入っている */
  constructor(element, shapes) {
    super();
    this.#element = element;
    this.#normal = element.querySelector('input');
    this.#normal.addEventListener('change', () => this.pick(null));
    element.addEventListener('keydown', (event) => this.#moveByRow(event));
    this.update(shapes);
  }

  /** 自分の形を並べ直す。選んでいた形がなくなったら、ふつうの線に戻す。 */
  update(shapes) {
    for (const { label } of this.#cells) label.remove();
    const own = shapes.map((shape, i) => ({ name: t`自分の形 ${i + 1}`, shape }));
    this.#cells = [...BUILT_IN_SHAPES, ...own].map(({ name, shape }) => {
      const label = document.createElement('label');
      label.title = name;
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = this.#normal.name;
      input.setAttribute('aria-label', name);
      input.addEventListener('change', () => this.pick(shape));
      const canvas = document.createElement('canvas');
      canvas.width = SAMPLE_SIDE;
      canvas.height = SAMPLE_SIDE;
      drawSample(canvas, shape);
      label.append(input, canvas);
      return { shape, label, input };
    });
    this.#element.querySelector('button').before(...this.#cells.map(({ label }) => label));
    const kept = this.shape && this.#cells.some(({ shape }) => sameShape(shape, this.shape));
    this.pick(kept ? this.shape : null);
  }

  pick(shape) {
    this.shape = shape;
    const cell = shape && this.#cells.find((each) => sameShape(each.shape, shape));
    (cell?.input ?? this.#normal).checked = true;
    this.dispatchEvent(new Event('change'));
  }

  /** ラジオボタンの矢印キーは 1 列の並びとして動くので、上下はマス目の行に合わせる。 */
  #moveByRow(event) {
    const direction = { ArrowUp: -1, ArrowDown: 1 }[event.key];
    if (!direction || !event.target.matches('input')) return;
    event.preventDefault();
    const columns = getComputedStyle(this.#element).gridTemplateColumns.split(' ').length;
    const inputs = [this.#normal, ...this.#cells.map(({ input }) => input)];
    const index = inputs.indexOf(event.target) + direction * columns;
    if (!inputs[index]) return;
    inputs[index].focus();
    this.pick(index === 0 ? null : this.#cells[index - 1].shape);
  }
}
