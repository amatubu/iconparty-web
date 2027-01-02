import { t } from './i18n.js';
import { GRID_SIDE, MAX_SHAPES, createShape, placeOnGrid, sameShape } from './repeat.js';
import { drawSample } from './shape-picker.js';
import { setUpCancel } from './size-dialogs.js';

/** 初めに置いておく形。山と谷のある飾り線 */
const EXAMPLE = {
  dots: [{ x: 0, y: 2 }, { x: 1, y: 3 }, { x: 2, y: 4 }, { x: 3, y: 3 }],
  next: { x: 4, y: 2 },
};

/**
 * くり返す形をマス目で作る画面。自分の形を消す、書き出す、読み込むのもここで行う。
 * 形の一覧は持たず、add、remove、exportAll、importFile に任せる。
 */
export class ShapeDialog {
  #dialog;
  #cells;
  #dots;
  #next;
  #actions;

  /**
   * @param {{getShapes: () => import('./repeat.js').RepeatShape[], getSelected: () => import('./repeat.js').RepeatShape | null,
   *   isKnown: (shape: import('./repeat.js').RepeatShape) => boolean,
   *   add: (shape: import('./repeat.js').RepeatShape) => void, removeSelected: () => void,
   *   exportAll: () => Promise<string | void>, importFile: () => Promise<string | void>}} actions
   *   exportAll と importFile は、知らせることがあれば返す
   */
  constructor(dialog, actions) {
    this.#dialog = dialog;
    this.#actions = actions;
    this.#cells = Array.from({ length: GRID_SIDE ** 2 }, (_, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.addEventListener('click', () => this.#press({ x: i % GRID_SIDE, y: Math.floor(i / GRID_SIDE) }));
      return button;
    });
    dialog.querySelector('.shape-grid').append(...this.#cells);
    dialog.querySelector('form').addEventListener('submit', (event) => {
      const shape = this.#shape;
      const problem = this.#problemOf(shape);
      if (problem) {
        event.preventDefault();
        this.#say(problem);
      } else {
        actions.add(shape);
      }
    });
    dialog.querySelector('.clear-shape').addEventListener('click', () => {
      this.#dots = [];
      this.#show();
    });
    dialog.querySelector('.remove-shape').addEventListener('click', () => {
      if (!confirm(t('選んでいる自分の形を消しますか? 元には戻せません。'))) return;
      actions.removeSelected();
      this.#show();
      this.#say(t('消しました。'));
    });
    dialog.querySelector('.export-shapes').addEventListener('click', () => this.#run(actions.exportAll));
    dialog.querySelector('.import-shapes').addEventListener('click', () => this.#run(actions.importFile));
    setUpCancel(dialog);
  }

  /** 選んでいる形を置いて開くので、少し変えた形を作れる。 */
  open() {
    const { dots, next } = placeOnGrid(this.#actions.getSelected() ?? EXAMPLE);
    // 上端に寄せると上へ伸ばせないので、縦は中央に置く
    const bottom = Math.max(next.y, ...dots.map(({ y }) => y));
    const top = Math.floor((GRID_SIDE - 1 - bottom) / 2);
    const move = ({ x, y }) => ({ x, y: y + top });
    this.#dots = dots.map(move);
    this.#next = move(next);
    this.#dialog.querySelector('[name="press"][value="dot"]').checked = true;
    this.#show();
    this.#dialog.showModal();
  }

  get #shape() {
    return createShape(this.#dots, this.#next);
  }

  #problemOf(shape) {
    if (this.#dots.length === 0) return t('点を 1 つ以上打ってください。');
    if (!shape) return t('「次の始まり」は、左端の点とは別のマスに置いてください。');
    if (this.#actions.isKnown(shape)) return t('同じ形がもうあります。');
    if (this.#actions.getShapes().length >= MAX_SHAPES) return t`自分の形は ${MAX_SHAPES} 個までです。`;
    return null;
  }

  #press(cell) {
    const isCell = ({ x, y }) => x === cell.x && y === cell.y;
    if (this.#dialog.querySelector('[name="press"]:checked').value === 'next') this.#next = cell;
    else if (this.#dots.some(isCell)) this.#dots = this.#dots.filter((each) => !isCell(each));
    else this.#dots = [...this.#dots, cell];
    this.#show();
  }

  #show() {
    this.#cells.forEach((button, i) => {
      const [x, y] = [i % GRID_SIDE, Math.floor(i / GRID_SIDE)];
      const filled = this.#dots.some((each) => each.x === x && each.y === y);
      const isNext = this.#next.x === x && this.#next.y === y;
      button.classList.toggle('filled', filled);
      button.classList.toggle('next', isNext);
      button.setAttribute(
        'aria-label',
        [t`横 ${x + 1}、縦 ${y + 1}`, ...(filled ? [t('点あり')] : []), ...(isNext ? [t('次の始まり')] : [])].join(t('、')),
      );
    });
    drawSample(this.#dialog.querySelector('.shape-sample'), this.#shape);
    const own = this.#actions.getShapes();
    const selected = this.#actions.getSelected();
    this.#dialog.querySelector('.remove-shape').disabled = !selected || !own.some((each) => sameShape(each, selected));
    this.#dialog.querySelector('.export-shapes').disabled = own.length === 0;
    this.#say('');
  }

  async #run(action) {
    const note = await action();
    this.#show();
    this.#say(note ?? '');
  }

  #say(text) {
    this.#dialog.querySelector('output').textContent = text;
  }
}
