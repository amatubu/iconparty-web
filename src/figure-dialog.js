import { MAX_FIGURE_DOTS } from './figure.js';
import { setUpCancel, showDialog } from './size-dialogs.js';

/**
 * 描く図形、太さ、不透明度を決める画面。決まると draw({kind, name, dots, opacity, replaces}) を呼ぶ。
 * opacity は選んだ % で、初めの値のままなら null。キャンセルすると、不透明度の設定は変わらない。
 */
export class FigureDialog {
  #dialog;
  #form;

  /** @param {{kind: string, dots: number}} initial 初めに選んでおく図形と太さ */
  constructor(dialog, { kind, dots }, draw) {
    this.#dialog = dialog;
    this.#form = dialog.querySelector('form');
    const { elements } = this.#form;
    elements.kind.value = kind;
    elements.dots.value = dots;
    elements.dots.max = MAX_FIGURE_DOTS;
    for (const input of elements.opacity) {
      input.addEventListener('change', () => this.#showOpacity(input.value));
    }
    this.#form.addEventListener('submit', () => {
      const chosen = this.#form.querySelector('[name="kind"]:checked');
      draw({
        kind: chosen.value,
        name: chosen.closest('label').textContent,
        dots: elements.dots.valueAsNumber,
        opacity: elements.opacity.value === '' ? null : Number(elements.opacity.value),
        replaces: elements.replaces.checked,
      });
    });
    setUpCancel(dialog);
  }

  /**
   * @param {{target: string, opacity: number, blends: boolean, erases: boolean}} options
   *   target は描く所の説明。opacity と blends は今の設定。
   *   erases は前景色が透明なことで、元アプリと同じく不透明度を選べなくする
   */
  open({ target, opacity, blends, erases }) {
    const { elements } = this.#form;
    this.#dialog.querySelector('.figure-target').textContent = target;
    for (const input of elements.opacity) {
      input.checked = Number(input.value) === opacity;
      input.disabled = erases;
    }
    elements.replaces.checked = !blends;
    elements.replaces.disabled = erases;
    this.#showOpacity(opacity);
    showDialog(this.#dialog, elements.dots);
  }

  #showOpacity(percent) {
    this.#dialog.querySelector('output').textContent = `${percent}%`;
  }
}
