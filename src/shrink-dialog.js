import { DEFAULT_SHRUNK_SIDE, openingSizes } from './image-size.js';
import { setUpCancel } from './size-dialogs.js';

/** 大きい画像を開く前に、縮小する大きさを選ぶ画面 */
export class ShrinkDialog {
  #dialog;
  #select;

  constructor(dialog) {
    this.#dialog = dialog;
    this.#select = dialog.querySelector('select');
    setUpCancel(dialog);
  }

  /** @returns {Promise<{width: number, height: number} | null>} 選んだ大きさ。取りやめたときは null */
  ask({ width, height }) {
    const sizes = openingSizes({ width, height });
    this.#dialog.querySelector('.original-size').textContent = `${width}×${height}`;
    this.#select.replaceChildren(...sizes.map((size, i) => {
      const note = size.width === width ? ' (そのまま)' : '';
      const initial = size.side === DEFAULT_SHRUNK_SIDE;
      return new Option(`${size.width}×${size.height}${note}`, i, initial, initial);
    }));
    this.#dialog.returnValue = '';
    this.#dialog.showModal();
    return new Promise((resolve) => {
      this.#dialog.addEventListener('close', () => {
        resolve(this.#dialog.returnValue === 'open' ? sizes[this.#select.value] : null);
      }, { once: true });
    });
  }
}
