import { Bitmap } from './bitmap.js';

/**
 * レイヤー。作ったあとは bitmap の画素のほかは変えず、変えるときは新しく作る。
 * 並びはいちばん下が先頭で、大きさはどれも同じ。opacity は 0〜100 (%) の整数。
 * @typedef {{id: number, name: string, visible: boolean, opacity: number, bitmap: Bitmap}} Layer
 */

let lastId = 0;

/** @returns {Layer} */
export function createLayer(name, bitmap, { visible = true, opacity = 100 } = {}) {
  lastId += 1;
  return { id: lastId, name, visible, opacity, bitmap };
}

/** 重ねても、この 1 枚の画像のままになるなら、その画像。そうでなければ null */
function onlyBitmap(shown) {
  return shown.length === 1 && shown[0].opacity === 100 ? shown[0].bitmap : null;
}

const shownIn = (layers) => layers.filter(({ visible, opacity }) => visible && opacity > 0);

/** 下から順に並べた shown を重ねて、result に入れる。changed(番号) が偽の画素は、そのままにする。 */
function blendLayers(shown, { pixels, data }, changed = () => true) {
  const sources = shown.map(({ bitmap, opacity }) => ({ pixels: bitmap.pixels, data: bitmap.data, opacity }));
  for (let i = 0, at = 0; i < pixels.length; i++, at += 4) {
    if (!changed(i)) continue;
    // 不透明な所より下は見えないので、そこから上だけを重ねる
    let n = sources.length - 1;
    while (n >= 0 && !(sources[n].opacity === 100 && sources[n].data[at + 3] === 255)) n--;
    pixels[i] = n >= 0 ? sources[n].pixels[i] : 0;
    for (n += 1; n < sources.length; n++) {
      if (sources[n].data[at + 3] !== 0) blendOver(data, at, sources[n]);
    }
  }
}

/**
 * 見えているレイヤーを下から重ねた、新しい画像を返す。
 * @param {readonly Layer[]} layers
 */
export function flatten(layers) {
  const { width, height } = layers[0].bitmap;
  const result = new Bitmap(width, height);
  blendLayers(shownIn(layers), result);
  return result;
}

/** 描くたびに重ね直す画像。前に重ねたときから変わった画素だけを作り直す。 */
export class Composite {
  #layers = null;
  #result = null;
  /** 前に重ねたときに選んでいたレイヤーの画像と、そのときの画素 */
  #bitmap = null;
  #pixels = null;

  /** 次は全部の画素を重ね直す。選んでいるレイヤーを替えたときに呼ぶ。 */
  reset() {
    this.#layers = null;
  }

  /**
   * 前に重ねたあとに画素が変わったのは、選んでいるレイヤーだけであること。
   * @param {readonly Layer[]} layers
   * @param {Bitmap} bitmap 選んでいるレイヤーの画像
   * @returns {Bitmap} 重ねた画像。レイヤーの画像をそのまま返すこともあるので、描かないこと
   */
  update(layers, bitmap) {
    const shown = shownIn(layers);
    const only = onlyBitmap(shown);
    if (only) {
      this.#layers = null;
      return only;
    }
    const { width, height, pixels } = bitmap;
    if (this.#result?.width !== width || this.#result.height !== height) {
      this.#result = new Bitmap(width, height);
      this.#layers = null;
    }
    const last = this.#pixels;
    const sameLayers = this.#layers === layers && this.#bitmap === bitmap;
    blendLayers(shown, this.#result, sameLayers ? (i) => pixels[i] !== last[i] : undefined);
    if (last?.length === pixels.length) last.set(pixels);
    else this.#pixels = pixels.slice();
    this.#layers = layers;
    this.#bitmap = bitmap;
    return this.#result;
  }
}

/** under の at から始まる画素に、不透明度を掛けた source の画素を重ねる。混ぜ方は blendPixels と同じ。 */
function blendOver(under, at, { data, opacity }) {
  const alpha = Math.round((data[at + 3] * opacity) / 100);
  if (alpha === 0) return;
  const rest = (under[at + 3] * (255 - alpha)) / 255;
  const total = alpha + rest;
  for (let c = at; c < at + 3; c++) under[c] = (data[c] * alpha + under[c] * rest) / total;
  under[at + 3] = total;
}
