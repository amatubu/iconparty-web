import { t } from './i18n.js';
import {
  DEFAULT_SHRUNK_SIDE, MAX_PIXELS, enlargementOf, fitInside, openingSizes,
} from './image-size.js';
import { MAX_IMAGE_SIDE } from './resize.js';
import { setUpCancel } from './size-dialogs.js';

const sameSize = (a, b) => a.width === b.width && a.height === b.height;

/** 一覧にない大きさを、数で決めているときの項目 */
const CUSTOM = 'custom';

/**
 * 絵の大きさと縮め方を選ぶ画面。大きい画像を開くとき、大きい絵を貼り付けるとき、選んだ絵の大きさを変えるときに使う。
 * @typedef {{width: number, height: number, smooth: boolean}} Choice
 */
export class ShrinkDialog {
  #dialog;
  #fields;
  /** 今尋ねていること */
  #request = null;

  constructor(dialog) {
    this.#dialog = dialog;
    const { elements } = dialog.querySelector('form');
    const { preset, width, height, ratio, method } = elements;
    this.#fields = { preset, width, height, ratio, method };
    preset.addEventListener('change', () => {
      if (preset.value !== CUSTOM) this.#setSize(this.#request.sizes[preset.value]);
      this.#update();
    });
    width.addEventListener('input', () => this.#sideChanged(width, height));
    height.addEventListener('input', () => this.#sideChanged(height, width));
    ratio.addEventListener('change', () => this.#sideChanged(width, height));
    for (const input of method) input.addEventListener('change', () => this.#update());
    setUpCancel(dialog);
  }

  /**
   * 大きい画像を開く大きさを尋ねる。
   * @param {{width: number, height: number}} image
   * @param {(choice: Choice) => {width: number, height: number, data: Uint8ClampedArray}} render 見本を作る
   * @param {{enlargement?: number}} options enlargement は、ドット絵を拡大した絵ならその倍率
   * @returns {Promise<Choice | null>} 取りやめたときは null
   */
  askToOpen(image, render, { enlargement = 1 } = {}) {
    const sizes = openingSizes(image);
    const initial = sizes.find(({ side }) => side === DEFAULT_SHRUNK_SIDE) ?? sizes[0];
    return this.#ask({
      title: t('大きい画像を開く'),
      note: t('大きいままだと、描くのが遅くなることがあります。'),
      action: t('開く'),
      image,
      sizes,
      initial,
      enlargement,
      render,
    });
  }

  /**
   * 今の画像 canvas より大きい絵を、どの大きさで貼り付けるかを尋ねる。
   * @param {import('./bitmap.js').Bitmap} picture
   */
  askToPaste(picture, canvas, render) {
    const fitted = { ...fitInside(picture, canvas), note: t('今の画像に収まる') };
    return this.#ask({
      title: t('大きい絵を貼り付ける'),
      note: t`今の画像は ${canvas.width}×${canvas.height} ドットです。`,
      action: t('貼り付け'),
      image: picture,
      sizes: [
        { width: picture.width, height: picture.height, note: t('そのまま。はみ出す') },
        fitted,
      ],
      initial: fitted,
      enlargement: enlargementOf(picture),
      render,
    });
  }

  /** 選んだ絵の大きさを、いくつにするかを尋ねる。 */
  askToResize(picture, canvas, render) {
    const { width, height } = picture;
    const times = (scale, note) => ({
      width: Math.max(Math.round(width * scale), 1), height: Math.max(Math.round(height * scale), 1), note,
    });
    const current = times(1, t('そのまま'));
    const sizes = [times(4, t('4倍')), times(3, t('3倍')), times(2, t('2倍')), current, times(0.5, t('半分')), times(0.25, t('4分の1'))]
      .filter((size) => Math.max(size.width, size.height) <= Math.max(MAX_IMAGE_SIDE, width, height));
    const fitted = { ...fitInside(picture, canvas), note: t('今の画像に収まる') };
    if (!sizes.some((size) => sameSize(size, fitted))) sizes.push(fitted);
    return this.#ask({
      title: t('選んだ絵の大きさ'),
      note: '',
      action: t('変更'),
      image: picture,
      sizes,
      initial: current,
      enlargement: enlargementOf(picture),
      free: true,
      render,
    });
  }

  /**
   * enlargement が 2 以上なら、ドット絵を拡大した絵として、元のドットの大きさも選べるようにし、ドットのまま縮める。
   * free なら、縦横の比を変えることと、拡大もできる。
   */
  #ask({ title, note, action, image, sizes, initial, enlargement, free = false, render }) {
    const { width, height } = image;
    if (enlargement > 1) {
      const dots = { width: width / enlargement, height: height / enlargement, note: t`元のドットの大きさ。${enlargement}分の1` };
      // 収める大きさより細かければ、崩れずに戻る、元のドットの大きさを勧める
      if (!sizes.some((size) => sameSize(size, dots))) sizes.push(dots);
      if (!free && dots.width <= initial.width) initial = sizes.find((size) => sameSize(size, dots));
    }
    sizes.sort((a, b) => b.width - a.width);
    const max = free ? Math.max(MAX_IMAGE_SIDE, width, height) : Infinity;
    this.#request = {
      image, sizes, free, render,
      maxWidth: free ? max : width,
      maxHeight: free ? max : height,
    };
    const find = (selector) => this.#dialog.querySelector(selector);
    find('h2').textContent = title;
    find('.original-size').textContent = `${width}×${height}`;
    find('.note').textContent = note;
    find('[type="submit"]').textContent = action;
    find('.keeps-ratio').hidden = !free;
    const { preset, ratio, method } = this.#fields;
    preset.replaceChildren(...sizes.map((size, i) => {
      const text = size.note ?? (size.width === width ? t('そのまま') : '');
      return new Option(`${size.width}×${size.height}${text && ` (${text})`}`, i);
    }), new Option(t('数で決める'), CUSTOM));
    ratio.checked = true;
    // 選んだ絵は、ここで描いたドット絵のことが多い
    method.value = free || enlargement > 1 ? 'dots' : 'smooth';
    this.#setSize(initial);
    this.#update();
    this.#dialog.returnValue = '';
    this.#dialog.showModal();
    // 勧める大きさのままでよければ、Enter だけで決められるようにする
    find('[type="submit"]').focus();
    return new Promise((resolve) => {
      this.#dialog.addEventListener('close', () => {
        const choice = this.#dialog.returnValue === 'ok' ? this.#choice : null;
        this.#request = null;
        resolve(choice);
      }, { once: true });
    });
  }

  get #choice() {
    const { width, height, method } = this.#fields;
    return { width: width.valueAsNumber, height: height.valueAsNumber, smooth: method.value === 'smooth' };
  }

  #setSize({ width, height }) {
    this.#fields.width.value = width;
    this.#fields.height.value = height;
  }

  /** 縦横の比を保つときは、変えた辺に合わせてもう片方を変える。 */
  #sideChanged(changed, other) {
    const { image } = this.#request;
    const value = changed.valueAsNumber;
    if (this.#fields.ratio.checked && value > 0) {
      other.value = Math.max(Math.round((value * image[other.name]) / image[changed.name]), 1);
    }
    this.#update();
  }

  #update() {
    const { image, sizes, maxWidth, maxHeight, render } = this.#request;
    const { preset, width, height, method } = this.#fields;
    const choice = this.#choice;
    width.max = maxWidth;
    height.max = maxHeight;
    const tooMany = choice.width * choice.height > MAX_PIXELS;
    width.setCustomValidity(tooMany ? t('画素が多すぎます。もっと小さくしてください。') : '');
    const index = sizes.findIndex((size) => sameSize(size, choice));
    preset.value = index < 0 ? CUSTOM : index;
    const shrinks = choice.width < image.width || choice.height < image.height;
    for (const input of method) input.disabled = !shrinks;
    const sample = this.#dialog.querySelector('.size-sample');
    const valid = width.validity.valid && height.validity.valid;
    // とても大きいままの見本は、作るのに時間がかかるので出さない
    sample.classList.toggle('unavailable', !valid || choice.width * choice.height > MAX_IMAGE_SIDE ** 2);
    if (sample.classList.contains('unavailable')) return;
    const { data } = render(choice);
    sample.width = choice.width;
    sample.height = choice.height;
    sample.getContext('2d').putImageData(new ImageData(data, choice.width, choice.height), 0, 0);
  }
}
