import { BLACK, WHITE, blendTiles, normalizeColor, sameColor } from './colors.js';

// 前景色、背景色、1つ前の前景色と、ブレンドパレットの中身を持つ。画面には依存しない。
export class ColorState {
  #previous;

  constructor({ fore = BLACK, back = WHITE } = {}) {
    this.fore = normalizeColor(fore);
    this.back = normalizeColor(back);
    this.#previous = this.fore;
    this.locked = false;
    this.#updateBlend();
  }

  get previous() {
    return this.#previous;
  }

  // 色が変わったときだけ true を返す。
  set(target, color, { previous = this.fore } = {}) {
    if (target !== 'fore' && target !== 'back') {
      throw new TypeError(`target は "fore" か "back" で指定してください: ${target}`);
    }
    const next = normalizeColor(color);
    if (sameColor(next, this[target])) return false;
    if (target === 'fore') this.#previous = normalizeColor(previous);
    this[target] = next;
    this.#updateBlend();
    return true;
  }

  swap() {
    const { fore, back } = this;
    this.set('fore', back);
    return this.set('back', fore);
  }

  // ロック中は前景色を変えてもブレンドの中身を変えない。外すと今の色で作り直す。
  setLocked(locked) {
    this.locked = locked;
    this.#updateBlend();
  }

  // 前に保存した 2 色のブレンドにして、ロックする。前景色などは変えない。
  loadBlend({ current, previous }) {
    this.locked = true;
    this.#setBlend(normalizeColor(current), normalizeColor(previous));
  }

  #updateBlend() {
    if (!this.locked) this.#setBlend(this.fore, this.#previous);
  }

  #setBlend(current, previous) {
    this.blendSource = { current, previous }; // ブレンドの中身のもとになった 2 色
    this.blend = blendTiles(current, previous);
  }
}
