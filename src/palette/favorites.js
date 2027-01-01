import { fromHex, sameColor, toHex } from './colors.js';

export const FAVORITE_COLUMNS = 16;
export const MAX_FAVORITES = 96;
const STORAGE_KEY = 'iconparty.favorites';

// 元のアプリの初期値 (clut 130 "Apple Icon Colors" の先頭34色)。
export const DEFAULT_FAVORITES = [
  'ffffcc', 'ffcc99', 'cc9966', 'ff6633', '33ff99', '00bb00', '339966', '336666',
  '99ffff', '0099ff', '0000dd', '330099', 'ccccff', '9999ff', '6666cc', '333366',
  'ff66cc', '990066', '996699', 'ffffff', 'eeeeee', 'dddddd', 'cccccc', 'bbbbbb',
  'aaaaaa', '888888', '777777', '555555', '444444', '222222', '111111', '000000',
  'ffff00', 'dd0000',
].map(fromHex);

// お気に入りの色。storage は localStorage と同じ形のもの。null なら保存しない。
export class Favorites {
  #storage;

  constructor(storage = null) {
    this.#storage = storage;
    this.colors = this.#load() ?? [...DEFAULT_FAVORITES];
  }

  // 透明、登録済みの色、上限を超える色は登録せず、false を返す。
  add(color) {
    if (color === null || this.colors.length >= MAX_FAVORITES) return false;
    if (this.colors.some((c) => sameColor(c, color))) return false;
    this.colors.push({ ...color });
    this.#save();
    return true;
  }

  removeAt(index) {
    if (index < 0 || index >= this.colors.length) return false;
    this.colors.splice(index, 1);
    this.#save();
    return true;
  }

  #load() {
    try {
      const saved = JSON.parse(this.#storage?.getItem(STORAGE_KEY) ?? 'null');
      return Array.isArray(saved) ? saved.slice(0, MAX_FAVORITES).map(fromHex) : null;
    } catch {
      return null; // 読めない、または壊れているときは初期値に戻す
    }
  }

  #save() {
    try {
      this.#storage?.setItem(STORAGE_KEY, JSON.stringify(this.colors.map(toHex)));
    } catch {
      // 保存できない環境でも、開いている間は使える
    }
  }
}
