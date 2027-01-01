import { setUpCancel } from './size-dialogs.js';

/** 減色の種類とディザを決める画面。決まると reduce({kind, dither}) を呼ぶ。 */
export class ReduceDialog {
  #dialog;
  #form;

  /** @param {{kind: string, dither: boolean}} initial 初めに選んでおく種類とディザ */
  constructor(dialog, { kind, dither }, reduce) {
    this.#dialog = dialog;
    this.#form = dialog.querySelector('form');
    const { elements } = this.#form;
    elements.kind.value = kind;
    elements.dither.checked = dither;
    this.#form.addEventListener('submit', () => {
      reduce({ kind: elements.kind.value, dither: elements.dither.checked });
    });
    setUpCancel(dialog);
  }

  /** @param {string} target かける所の説明 */
  open(target) {
    this.#dialog.querySelector('.reduce-target').textContent = target;
    this.#dialog.showModal();
    this.#form.querySelector('[name="kind"]:checked').focus();
  }
}
