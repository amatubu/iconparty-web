import { t } from './i18n.js';
import { MAX_IMAGE_SIDE, fromDots, isValidSide, toDots } from './resize.js';

/** 新規作成の画面に並べる、よく使う大きさ */
const PRESETS = [16, 32, 48, 64, 128, 256];

/** 開いている間に初めの欄へ数を打てるようにする。指の端末では、画面のキーボードが出るので選ばない。 */
export function showDialog(dialog, input) {
  dialog.showModal();
  if (matchMedia('(pointer: fine)').matches) input.select();
}

/** 使えない大きさのときは、送信をブラウザに止めてもらい、理由を出す。 */
function checkSide(input, side, current) {
  const max = Math.max(MAX_IMAGE_SIDE, current ?? 0);
  input.setCustomValidity(
    input.value !== '' && isValidSide(side, current) ? '' : t`1〜${max} ドットになるように入れてください。`,
  );
}

export function setUpCancel(dialog) {
  dialog.querySelector('.cancel').addEventListener('click', () => dialog.close());
}

/** 新規作成の画面。決まると create({width, height, fill}) を呼ぶ。false が返ったら開いたままにする。 */
export class NewImageDialog {
  #dialog;
  #fields;

  /** @param {{width: number, height: number, fill: string}} initial 初めに入れておく値 */
  constructor(dialog, initial, create) {
    this.#dialog = dialog;
    const form = dialog.querySelector('form');
    const { width, height, fill } = form.elements;
    this.#fields = { width, height, fill };
    width.value = initial.width;
    height.value = initial.height;
    fill.value = initial.fill;

    for (const side of PRESETS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${side}×${side}`;
      button.addEventListener('click', () => {
        width.value = side;
        height.value = side;
        this.#check();
      });
      dialog.querySelector('.size-presets').append(button);
    }
    form.addEventListener('input', () => this.#check());
    form.addEventListener('submit', (event) => {
      const created = create({
        width: width.valueAsNumber, height: height.valueAsNumber, fill: fill.value,
      });
      if (!created) event.preventDefault();
    });
    setUpCancel(dialog);
  }

  open() {
    this.#check();
    showDialog(this.#dialog, this.#fields.width);
  }

  #check() {
    for (const input of [this.#fields.width, this.#fields.height]) checkSide(input, input.valueAsNumber);
  }
}

/**
 * 画像サイズの画面。決まると resize({width, height, scale, horizontal, vertical, fill}) を呼ぶ。
 * 変え方、単位、位置、余白の色は、ページを開いている間だけ覚える。
 */
export class ResizeDialog {
  #dialog;
  #form;
  /** 今の大きさ */
  #current = { width: 1, height: 1 };
  #unit = 'dots';

  constructor(dialog, resize) {
    this.#dialog = dialog;
    this.#form = dialog.querySelector('form');
    const { width, height, unit } = this.#form.elements;
    this.#form.addEventListener('input', ({ target }) => {
      if (target === unit) this.#changeUnit();
      else if (target === height) this.#keepRatio('height', 'width');
      else if (target === width || target.name === 'ratio' || target.name === 'method') {
        this.#keepRatio('width', 'height');
      }
      this.#update();
    });
    this.#form.addEventListener('submit', () => {
      const { position, fill } = this.#form.elements;
      const [horizontal, vertical] = position.value.split(' ').map(Number);
      resize({ ...this.#size, scale: this.#scales, horizontal, vertical, fill: fill.value });
    });
    setUpCancel(dialog);
  }

  /** @param {{width: number, height: number}} current 今の大きさ */
  open({ width, height }) {
    this.#current = { width, height };
    this.#setSide('width', width);
    this.#setSide('height', height);
    this.#update();
    showDialog(this.#dialog, this.#form.elements.width);
  }

  get #scales() {
    return this.#form.elements.method.value === 'scale';
  }

  #side(name) {
    return toDots(this.#form.elements[name].valueAsNumber, this.#unit, this.#current[name]);
  }

  get #size() {
    return { width: this.#side('width'), height: this.#side('height') };
  }

  #setSide(name, dots) {
    this.#form.elements[name].value = fromDots(dots, this.#unit, this.#current[name]);
  }

  #changeUnit() {
    const { width, height } = this.#size;
    this.#unit = this.#form.elements.unit.value;
    if (width) this.#setSide('width', width);
    if (height) this.#setSide('height', height);
  }

  /** 縦横の比を保つときは、片方に合わせてもう片方を変える。 */
  #keepRatio(from, to) {
    const { elements } = this.#form;
    const value = elements[from].valueAsNumber;
    if (!this.#scales || !elements.ratio.checked || !(value > 0)) return;
    // % は四捨五入する前の数をそのまま写す
    if (this.#unit === 'percent') elements[to].value = value;
    else this.#setSide(to, Math.max(Math.round((value * this.#current[to]) / this.#current[from]), 1));
  }

  #update() {
    const { width, height, fill } = this.#form.elements;
    const size = this.#size;
    const current = this.#current;
    // % は小数も使えるが、ドットは整数だけ
    for (const input of [width, height]) {
      input.step = this.#unit === 'percent' ? 'any' : '1';
      checkSide(input, size[input.name], current[input.name]);
    }
    for (const element of this.#dialog.querySelectorAll('[data-method]')) {
      element.hidden = element.dataset.method !== (this.#scales ? 'scale' : 'canvas');
    }
    // 元アプリと同じく、余白ができないときは色を選べない
    fill.disabled = !(size.width > current.width || size.height > current.height);
    const valid = width.validity.valid && height.validity.valid;
    const result = valid ? `${size.width}×${size.height}` : '?';
    this.#dialog.querySelector('.size-result').textContent =
      t`${current.width}×${current.height} → ${result} ドット`;
    const uneven = valid && ['width', 'height'].some((name) => size[name] % current[name] !== 0);
    this.#dialog.querySelector('.uneven').classList.toggle('shown', uneven);
  }
}
