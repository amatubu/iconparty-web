import { t } from './i18n.js';
import { setUpCancel, showDialog } from './size-dialogs.js';
import {
  GENERIC_FONTS, MAX_TEXT_SIZE, MIN_TEXT_SIZE, canListFonts, drawText, findCommonFonts, hasFont, listFonts,
} from './text.js';

const GENERIC_NAMES = { 'sans-serif': t('ゴシック体 (標準)'), serif: t('明朝体 (標準)'), monospace: t('等幅 (標準)') };
const FLAGS = ['bold', 'italic', 'underline', 'outline', 'shadow', 'smooth', 'fills'];
/** 見本の倍率を自動で決めるときの上限 */
const MAX_PREVIEW_ZOOM = 8;
/** レイヤーの名前に使う文字の数 */
const LAYER_NAME_LENGTH = 12;

/** 入れた文字の初めの行から、レイヤーの名前を作る。 */
function layerNameFor(text) {
  const line = text.trim().split('\n')[0].trim();
  const letters = [...line];
  return letters.length > LAYER_NAME_LENGTH ? `${letters.slice(0, LAYER_NAME_LENGTH).join('')}…` : line;
}

/**
 * 入れる文字、フォント、飾りを決める画面。入れる絵と同じものを、その場で見せる。
 * 決まると insert(picture, settings, layerName) を呼ぶ。layerName は、新しいレイヤーに入れないときは undefined。
 * 文字は、ページを開いている間だけ覚える。
 */
export class TextDialog {
  #dialog;
  #form;
  #colors;
  #picture = null;
  #imageSize = { width: 0, height: 0 };
  /** 新しいレイヤーに入れるか。今のレイヤーが隠れている間は、この値に関係なく新しいレイヤーに入れる */
  #prefersNewLayer;

  /**
   * @param {import('./text.js').TextStyle & {newLayer: boolean, previewZoom: number}} initial
   *   初めに選んでおく形と、新しいレイヤーに入れるかどうかと、見本の倍率 (0 は自動)
   */
  constructor(dialog, initial, insert) {
    this.#dialog = dialog;
    this.#form = dialog.querySelector('form');
    const { elements } = this.#form;
    for (const font of GENERIC_FONTS) elements.font.add(new Option(GENERIC_NAMES[font], font));
    elements.size.min = MIN_TEXT_SIZE;
    elements.size.max = MAX_TEXT_SIZE;
    elements.size.value = initial.size;
    elements.weight.value = initial.weight;
    elements.align.value = initial.align;
    for (const flag of FLAGS) elements[flag].checked = initial[flag];
    elements.previewZoom.value = initial.previewZoom;
    this.#prefersNewLayer = initial.newLayer;
    elements.newLayer.addEventListener('change', () => { this.#prefersNewLayer = elements.newLayer.checked; });
    this.#addFonts(hasFont(initial.font) ? [initial.font] : []);
    if (hasFont(initial.font)) elements.font.value = initial.font;

    const more = dialog.querySelector('.more-fonts');
    more.hidden = !canListFonts;
    more.addEventListener('click', async () => {
      const fonts = await listFonts();
      dialog.querySelector('.font-note').textContent = fonts.length > 0
        ? t`${fonts.length}種類のフォントを加えました。`
        : t('フォントの一覧を見ることが許可されませんでした。ブラウザのアドレスの左のボタンから、許可に変えられます。');
      this.#addFonts(fonts);
      elements.font.focus();
    });

    this.#form.addEventListener('input', () => this.#update());
    elements.text.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.isComposing) return;
      event.preventDefault();
      if (!this.#form.querySelector('[type="submit"]').disabled) this.#form.requestSubmit();
    });
    this.#form.addEventListener('submit', () => insert(
      this.#picture,
      { ...this.#style, newLayer: this.#prefersNewLayer, previewZoom: Number(elements.previewZoom.value) },
      elements.newLayer.checked ? layerNameFor(elements.text.value) : undefined,
    ));
    setUpCancel(dialog);
  }

  /** @param {import('./editor.js').Editor} editor 今の色、絵の大きさ、レイヤーを調べる */
  open({ colors, bitmap, activeLayer }) {
    const { elements } = this.#form;
    // よくあるフォントを調べるのは、初めて使うときにする
    this.#addFonts(findCommonFonts());
    elements.newLayer.checked = this.#prefersNewLayer || !activeLayer.visible;
    elements.newLayer.disabled = !activeLayer.visible;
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
      align: elements.align.value,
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
    if (isBlank) return t('文字を入れてください。');
    if (!this.#form.elements.size.validity.valid) {
      return t`大きさは ${MIN_TEXT_SIZE}〜${MAX_TEXT_SIZE} の整数にしてください。`;
    }
    if (!this.#picture) return t('見える所がありません。前景色が透明なときは「背景色で四角く塗る」を入れてください。');
    const { width, height } = this.#picture;
    const overflows = width > this.#imageSize.width || height > this.#imageSize.height;
    return `${t`${width}×${height} ドット`}${overflows ? t(' (絵より大きいので、はみ出します)') : ''}`;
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
      const automatic = Math.min(Math.max(fit, 1), MAX_PREVIEW_ZOOM);
      const { previewZoom } = this.#form.elements;
      previewZoom.options[0].textContent = t`自動 (${automatic * 100}%)`;
      const zoom = Number(previewZoom.value) || automatic;
      canvas.style.width = `${width * zoom}px`;
      canvas.style.height = `${height * zoom}px`;
    });
  }
}
