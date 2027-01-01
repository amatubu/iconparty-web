import { setUpCancel } from './size-dialogs.js';

/** ラジオボタンの組から 1 つずつ選ぶ画面。決まると、組の名前をキーにした値で apply(choices) を呼ぶ。 */
export class ChoiceDialog {
  #dialog;
  #names;

  /** @param {Record<string, string>} initial 組の名前と、初めに選んでおく値 */
  constructor(dialog, initial, apply) {
    this.#dialog = dialog;
    this.#names = Object.keys(initial);
    const form = dialog.querySelector('form');
    const { elements } = form;
    for (const name of this.#names) elements[name].value = initial[name];
    form.addEventListener('submit', () => {
      apply(Object.fromEntries(this.#names.map((name) => [name, elements[name].value])));
    });
    setUpCancel(dialog);
  }

  /** @param {string} target かける所の説明 */
  open(target) {
    this.#dialog.querySelector('.effect-target').textContent = target;
    this.#dialog.showModal();
    this.#dialog.querySelector(`[name="${this.#names[0]}"]:checked`).focus();
  }
}
