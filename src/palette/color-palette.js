import {
  BASIC_COLORS, BASIC_COLUMNS, WEB_COLORS, WEB_COLUMNS, fromHex, sameColor, toHex,
} from './colors.js';
import { t } from '../i18n.js';
import { browserStorage } from '../storage.js';
import { ColorState } from './color-state.js';
import { FAVORITE_COLUMNS, Favorites, MAX_FAVORITES } from './favorites.js';

// カラーパレット 2 は、場所を取らないように色の系統ごとに 1 行ずつ、横長に並べる
const BASIC_STEPS = BASIC_COLORS.length / BASIC_COLUMNS;
const BASIC_ROWS = BASIC_COLORS.map((_, i) => (
  BASIC_COLORS[(i % BASIC_STEPS) * BASIC_COLUMNS + Math.floor(i / BASIC_STEPS)]
));

const TARGET_NAMES = { fore: t('前景色'), back: t('背景色') };
const TARGET_BUTTONS = { fore: t('前景色@ボタン'), back: t('背景色@ボタン') };

function element(tag, className, props = {}) {
  return Object.assign(document.createElement(tag), { className, ...props });
}

function paint(el, color) {
  el.style.backgroundColor = color ? toHex(color) : '';
  el.classList.toggle('is-transparent', color === null);
}

// カラーパレット、ブレンドパレット、お気に入りをまとめた部品。
//   const palette = new ColorPalette(要素, { fore, back });
//   foreOptions に要素を渡すと、前景色とブレンドパレットの間に置く
//   palette.addEventListener('colorchange', (e) => e.detail); // { target, color }
//   palette.setColor('fore', { r, g, b });                    // イベントは出ない
export class ColorPalette extends EventTarget {
  #state;
  #favorites;
  #swatches = {};
  #grids = [];
  #blendCells;
  #favoriteCells;
  #lock;
  #activeTarget = 'fore'; // 普通のクリックやタップで変える色
  #targetButtons = {};
  #removing = false; // お気に入りの削除モード
  #removeButton;
  #marks = null;
  #opacity = 100;

  constructor(root, { fore, back, foreOptions = '', storage = browserStorage() } = {}) {
    super();
    this.#state = new ColorState({ fore, back });
    this.#favorites = new Favorites(storage);
    root.classList.add('ip-palette');
    root.append(
      this.#buildBlend(foreOptions),
      this.#buildWebColors(),
      this.#buildBasicColors(),
      this.#buildFavorites(),
    );
    this.#render();
  }

  get fore() { return this.#copy('fore'); }
  get back() { return this.#copy('back'); }

  // previous は「1つ前の前景色」にする色。省略すると、変える直前の前景色になる。
  setColor(target, color, { previous } = {}) {
    if (this.#state.set(target, color, { previous })) this.#render();
  }

  // 1つ前に選んでいた前景色に戻す。もう一度呼ぶと元の色になる。
  recallPrevious() {
    this.#pick('fore', this.#state.previous);
  }

  // 前景色を、1つ前の前景色との中間の色にする。
  blendWithPrevious() {
    this.#pick('fore', this.#state.blend.mix[2]);
  }

  // 前景色を1段階明るくする。元のアプリと同じく、ブレンドパレットの隣の色を選ぶ。
  lighten() {
    this.#pick('fore', this.#state.blend.tones[1]);
  }

  // 前景色を1段階暗くする。
  darken() {
    this.#pick('fore', this.#state.blend.tones[3]);
  }

  // ブレンドパレットの中身のもとになった 2 色 { current, previous }。ロック中は、ロックしたときの色。
  get blendSource() { return this.#state.blendSource; }

  // 保存してあった 2 色のブレンドにして、ロックする。
  loadBlend(source) {
    this.#state.loadBlend(source);
    this.#render();
  }

  // marks.has(色) が true の色に印を付ける。null なら付けない。
  setMarks(marks) {
    this.#marks = marks;
    this.#render();
  }

  // 前景色で描くときの不透明度 (%)。100 でなければ、前景色の見本を透かして数字を添える。
  setOpacity(percent) {
    this.#opacity = percent;
    this.#renderOpacity();
  }

  #copy(target) {
    const color = this.#state[target];
    return color && { ...color };
  }

  #pick(target, color) {
    if (!this.#state.set(target, color)) return;
    this.#render();
    this.#emit(target);
  }

  #emit(target) {
    this.dispatchEvent(new CustomEvent('colorchange', {
      detail: { target, color: this.#copy(target) },
    }));
  }

  #section(title, name) {
    const section = element('section', `ip-palette-section ip-palette-${name}`);
    section.setAttribute('aria-label', title);
    section.append(element('h2', 'ip-palette-title', { textContent: title }));
    return section;
  }

  // 色のマス目を作る。colorAt(i) が undefined のマスは空き。
  #grid(container, count, columns, colorAt, { place, onEmpty, onRemove } = {}) {
    const cells = Array.from({ length: count }, (_, i) => {
      const cell = element('button', 'ip-palette-cell', { type: 'button', tabIndex: i ? -1 : 0 });
      (place?.(i) ?? container).append(cell);
      return cell;
    });
    const focus = (i) => {
      cells.forEach((cell, j) => { cell.tabIndex = i === j ? 0 : -1; });
      cells[i].focus();
    };
    const choose = (event) => {
      const i = cells.indexOf(event.target.closest('button'));
      if (i < 0) return;
      event.preventDefault();
      focus(i);
      const color = colorAt(i);
      const secondary = event.type === 'contextmenu' || event.altKey;
      if (color === undefined) {
        if (!secondary) onEmpty?.();
      } else if (onRemove && !secondary && (this.#removing || event.metaKey || event.ctrlKey)) {
        onRemove(i);
      } else {
        this.#pick(secondary ? 'back' : this.#activeTarget, color);
      }
    };
    container.addEventListener('click', choose);
    container.addEventListener('contextmenu', choose);
    container.addEventListener('keydown', (event) => {
      const i = cells.indexOf(event.target);
      if (i < 0) return;
      const step = {
        ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns,
      }[event.key];
      if (step !== undefined) {
        event.preventDefault();
        if (cells[i + step]) focus(i + step);
      } else if (onRemove && (event.key === 'Delete' || event.key === 'Backspace')) {
        event.preventDefault();
        if (colorAt(i) !== undefined) onRemove(i);
      }
    });
    return cells;
  }

  #button(text, action) {
    const button = element('button', 'ip-palette-button', { type: 'button', textContent: text });
    button.addEventListener('click', () => {
      action();
      this.#render();
    });
    return button;
  }

  #label(cell, color) {
    cell.title = color === undefined ? t('空き') : color ? toHex(color) : t('透明');
    cell.setAttribute('aria-label', cell.title);
  }

  #fixedGrid(container, colors, columns, place) {
    const cells = this.#grid(container, colors.length, columns, (i) => colors[i], { place });
    cells.forEach((cell, i) => {
      paint(cell, colors[i]);
      this.#label(cell, colors[i]);
    });
    this.#grids.push({ cells, colors });
  }

  #buildBlend(foreOptions) {
    const section = this.#section(t('ブレンドパレット'), 'blend');
    const current = element('div', 'ip-palette-current');
    for (const target of ['fore', 'back']) {
      const name = TARGET_NAMES[target];
      const label = element('label', 'ip-palette-swatch', { title: t`${name}を選ぶ` });
      const input = element('input', '', { type: 'color' });
      input.setAttribute('aria-label', name);
      // input イベントは選んでいる途中にも出るため、確定時の change だけを使う
      input.addEventListener('change', () => this.#pick(target, fromHex(input.value)));
      label.append(input);
      const button = this.#button(TARGET_BUTTONS[target], () => { this.#activeTarget = target; });
      button.title = t`クリックやタップで${name}を変える`;
      this.#targetButtons[target] = button;
      current.append(button, label);
      this.#swatches[target] = { label, input };
    }
    const swap = this.#button(t('入替'), () => {
      if (!this.#state.swap()) return;
      this.#render();
      this.#emit('fore');
      this.#emit('back');
    });
    swap.title = t('前景色と背景色を入れ替える');
    this.#lock = this.#button(t('ロック'), () => this.#state.setLocked(!this.#state.locked));
    const actions = element('div', 'ip-palette-actions');
    actions.append(swap, this.#lock);

    const grid = element('div', 'ip-palette-grid');
    this.#blendCells = this.#grid(grid, 10, 5, (i) => this.#blendColors()[i]);
    section.append(current, foreOptions, grid, actions);
    return section;
  }

  #blendColors() {
    return [...this.#state.blend.tones, ...this.#state.blend.mix];
  }

  #buildWebColors() {
    const section = this.#section(t('216色'), 'web');
    const container = element('div', 'ip-palette-blocks');
    const blocks = Array.from({ length: 6 }, () => element('div', 'ip-palette-grid'));
    container.append(...blocks);
    this.#fixedGrid(container, WEB_COLORS, WEB_COLUMNS,
      (i) => blocks[Math.floor((i % WEB_COLUMNS) / 6)]);
    section.append(container);
    return section;
  }

  #buildBasicColors() {
    const section = this.#section(t('RGBとグレー'), 'basic');
    const grid = element('div', 'ip-palette-grid');
    this.#fixedGrid(grid, BASIC_ROWS, BASIC_STEPS);
    section.append(grid);
    return section;
  }

  #buildFavorites() {
    const section = this.#section(t('お気に入り'), 'favorites');
    const grid = element('div', 'ip-palette-grid');
    this.#favoriteCells = this.#grid(grid, MAX_FAVORITES, FAVORITE_COLUMNS,
      (i) => this.#favorites.colors[i], {
        onEmpty: () => { if (this.#favorites.add(this.#state.fore)) this.#render(); },
        onRemove: (i) => { if (this.#favorites.removeAt(i)) this.#render(); },
      });
    this.#removeButton = this.#button(t('削除'), () => { this.#removing = !this.#removing; });
    this.#removeButton.title = t('オンの間は、選んだお気に入りを削除する');
    // 透明のマスは「RGBとグレー」にある。切り替えて片方だけを出す画面では、お気に入りの側にも出す
    const clear = element('div', 'ip-palette-clear');
    this.#fixedGrid(clear, [null], 1);
    section.append(clear, element('p', 'ip-palette-hint', {
      textContent: t('空きを選ぶと登録'),
    }), this.#removeButton, grid);
    return section;
  }

  #renderOpacity() {
    const { label, input } = this.#swatches.fore;
    const { fore } = this.#state;
    const translucent = fore !== null && this.#opacity < 100;
    const note = translucent ? `${this.#opacity}%` : '';
    label.classList.toggle('is-translucent', translucent);
    label.style.setProperty('--ip-color', fore && toHex(fore));
    label.style.setProperty('--ip-opacity', note || null);
    label.dataset.opacity = note;
    const opacity = note && t` (不透明度 ${note})`;
    label.title = `${t`${TARGET_NAMES.fore}を選ぶ`}${opacity}`;
    input.setAttribute('aria-label', `${TARGET_NAMES.fore}${opacity}`);
  }

  #render() {
    const { fore, locked } = this.#state;
    for (const [target, { label, input }] of Object.entries(this.#swatches)) {
      const color = this.#state[target];
      paint(label, color);
      input.value = color ? toHex(color) : '#ffffff';
    }
    this.#renderOpacity();
    for (const [target, button] of Object.entries(this.#targetButtons)) {
      button.setAttribute('aria-pressed', String(target === this.#activeTarget));
    }
    this.#lock.setAttribute('aria-pressed', String(locked));
    this.#removeButton.setAttribute('aria-pressed', String(this.#removing));

    const colors = this.#blendColors();
    this.#blendCells.forEach((cell, i) => {
      paint(cell, colors[i]);
      this.#label(cell, colors[i]);
    });

    const favorites = this.#favorites.colors;
    this.#favoriteCells.forEach((cell, i) => {
      paint(cell, favorites[i]);
      this.#label(cell, favorites[i]);
      cell.classList.toggle('is-empty', i >= favorites.length);
    });

    const grids = [...this.#grids, { cells: this.#favoriteCells, colors: favorites }];
    for (const { cells, colors: list } of [...grids, { cells: this.#blendCells, colors }]) {
      cells.forEach((cell, i) => {
        const marked = list[i] !== undefined && (this.#marks?.has(list[i]) ?? false);
        cell.classList.toggle('is-marked', marked);
      });
    }
    for (const { cells, colors: list } of grids) {
      // 黒はカラーパレット2に3つある。元のアプリと同じく、最後の灰色の列に印を付ける
      const selected = list.findLastIndex((c) => sameColor(c, fore));
      cells.forEach((cell, i) => {
        cell.classList.toggle('is-selected', i === selected);
        cell.setAttribute('aria-pressed', String(i === selected));
      });
    }
  }
}
