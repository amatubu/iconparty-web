import { setUpCancel, showDialog } from './size-dialogs.js';
import {
  GENERIC_FONTS, MAX_TEXT_SIZE, MIN_TEXT_SIZE, canListFonts, drawText, findCommonFonts, hasFont, listFonts,
} from './text.js';

const GENERIC_NAMES = { 'sans-serif': 'ゴシック体 (標準)', serif: '明朝体 (標準)', monospace: '等幅 (標準)' };
const FLAGS = ['bold', 'italic', 'underline', 'outline', 'shadow', 'smooth', 'fills'];
const MAX_PREVIEW_ZOOM = 8;

/**
 * 入れる文字、フォント、飾りを決める画面。入れる絵と同じものを、その場で見せる。
 * 決まると insert(picture, style) を呼ぶ。文字は、ページを開いている間だけ覚える。
 */
export class TextDialog {
  #dialog;
  #form;
  #colors;
  #picture = null;
  #imageSize = { width: 0, height: 0 };

  /** @param {import('./text.js').TextStyle} initial 初めに選んでおく形 */
  constructor(dialog, initial, insert) {
    this.#dialog = dialog;
    this.#form = dialog.querySelector('form');
    const { elements } = this.#form;
    for (const font of GENERIC_FONTS) elements.font.add(new Option(GENERIC_NAMES[font], font));
    elements.size.min = MIN_TEXT_SIZE;
    elements.size.max = MAX_TEXT_SIZE;
    elements.size.value = initial.size;
    elements.weight.value = initial.weight;
    for (const flag of FLAGS) elements[flag].checked = initial[flag];
    this.#addFonts(hasFont(initial.font) ? [initial.font] : []);
    if (hasFont(initial.font)) elements.font.value = initial.font;

    const more = dialog.querySelector('.more-fonts');
    more.hidden = !canListFonts;
    more.addEventListener('click', async () => {
      const fonts = await listFonts();
      dialog.querySelector('.font-note').textContent = fonts.length > 0
        ? `${fonts.length}種類のフォントを加えました。`
        : 'フォントの一覧を見ることが許可されませんでした。ブラウザのアドレスの左のボタンから、許可に変えられます。';
      this.#addFonts(fonts);
      elements.font.focus();
    });

    this.#form.addEventListener('input', () => this.#update());
    elements.text.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.isComposing) return;
      event.preventDefault();
      if (!this.#form.querySelector('[type="submit"]').disabled) this.#form.requestSubmit();
    });
    this.#form.addEventListener('submit', () => insert(this.#picture, this.#style));
    setUpCancel(dialog);
  }

  /** @param {{colors: object, bitmap: {width: number, height: number}}} editor 今の前景色と背景色と、絵の大きさ */
  open({ colors, bitmap }) {
    const { elements } = this.#form;
    // よくあるフォントを調べるのは、初めて使うときにする
    this.#addFonts(findCommonFonts());
    this.#colors = { ...colors };
    this.#imageSize = { width: bitmap.width, height: bitmap.height };
    this.#update();
    showDialog(this.#dialog, elements.text);
    elements.text.focus();
  }

  /** まだないフォントだけを、名前の順に加える。 */
  #addFonts(fonts) {
    const { font: select } = this.#form.elements;
    const { value } = select;
    const names = new Set([...select.options].slice(GENERIC_FONTS.length).map((option) => option.value));
    for (const font of fonts) if (!GENERIC_FONTS.includes(font)) names.add(font);
    select.length = GENERIC_FONTS.length;
    for (const name of [...names].sort((a, b) => a.localeCompare(b, 'ja'))) select.add(new Option(name, name));
    select.value = value;
  }

  get #style() {
    const { elements } = this.#form;
    return {
      font: elements.font.value,
      size: elements.size.valueAsNumber,
      weight: elements.weight.value,
      ...Object.fromEntries(FLAGS.map((flag) => [flag, elements[flag].checked])),
    };
  }

  #update() {
    const { elements } = this.#form;
    const text = elements.text.value;
    const isBlank = text.trim() === '';
    elements.weight.disabled = elements.smooth.checked;
    this.#picture = isBlank || !elements.size.validity.valid
      ? null
      : drawText(text, this.#style, this.#colors);
    this.#form.querySelector('[type="submit"]').disabled = this.#picture === null;
    this.#showPreview();
    this.#dialog.querySelector('.text-result').textContent = this.#describe(isBlank);
  }

  #describe(isBlank) {
    if (isBlank) return '文字を入れてください。';
    if (!this.#form.elements.size.validity.valid) {
      return `大きさは ${MIN_TEXT_SIZE}〜${MAX_TEXT_SIZE} の整数にしてください。`;
    }
    if (!this.#picture) return '見える所がありません。前景色が透明なときは「背景色で四角く塗る」を入れてください。';
    const { width, height } = this.#picture;
    const overflows = width > this.#imageSize.width || height > this.#imageSize.height;
    return `${width}×${height} ドット${overflows ? ' (絵より大きいので、はみ出します)' : ''}`;
  }

  #showPreview() {
    const box = this.#dialog.querySelector('.text-preview');
    const canvas = box.querySelector('canvas');
    canvas.hidden = this.#picture === null;
    if (!this.#picture) return;
    const { width, height, pixels } = this.#picture;
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), width, height), 0, 0);
    // 画面を開く前は大きさがないので、次の描き直しのときに合わせる
    requestAnimationFrame(() => {
      const fit = Math.floor(Math.min((box.clientWidth - 16) / width, (box.clientHeight - 16) / height));
      canvas.style.width = `${width * Math.min(Math.max(fit, 1), MAX_PREVIEW_ZOOM)}px`;
    });
  }
}
