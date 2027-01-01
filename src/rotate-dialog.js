import { setUpCancel, showDialog } from './size-dialogs.js';

/** よく使う角度 */
const PRESETS = [15, 30, 45, 60];

/** 角度を決めて回す画面。決まると rotate(angle) を呼ぶ。angle は時計回りの度。入れた値は、ページを開いている間だけ覚える。 */
export class RotateDialog {
  #dialog;
  #angle;

  constructor(dialog, rotate) {
    this.#dialog = dialog;
    const form = dialog.querySelector('form');
    const { angle, direction } = form.elements;
    this.#angle = angle;
    for (const preset of PRESETS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${preset}°`;
      button.addEventListener('click', () => { angle.value = preset; });
      dialog.querySelector('.angle-presets').append(button);
    }
    form.addEventListener('submit', () => {
      rotate(direction.value === 'left' ? -angle.valueAsNumber : angle.valueAsNumber);
    });
    setUpCancel(dialog);
  }

  open() {
    showDialog(this.#dialog, this.#angle);
  }
}
