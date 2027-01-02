import { FloatingWindow } from './floating-window.js';
import { t } from './i18n.js';

/** 押してからこれより動けば、並べ替えとみなす (px) */
const DRAG_THRESHOLD = 4;
/** 並べ替えの間、一覧の上下の端からこの範囲に入ると、続きの行までスクロールする (px) */
const SCROLL_EDGE = 24;
/** そのときに 1 回の描画で進む量 (px) */
const SCROLL_STEP = 4;
/** 同じ行をこの間に 2 回押すと、名前を変える (ms) */
const DOUBLE_CLICK_MS = 400;

const EYE = '<svg viewBox="0 0 20 20" aria-hidden="true"><g class="open"><path d="M2 10q8-11 16 0q-8 11-16 0z"/><circle cx="10" cy="10" r="2.5"/></g><path class="closed" d="M2 9q8 8 16 0M5 12l-1.5 2.5M10 13.5v3M15 12l1.5 2.5"/></svg>';

/**
 * レイヤーの一覧の小窓。上の行ほど手前のレイヤーになる。
 * たたむか広げるか、動かすと change イベントを出す。
 */
export class LayerPanel extends EventTarget {
  #element;
  #editor;
  #isBusy;
  #list;
  #opacity;
  #window;
  /** レイヤーの id から、行の部品を引く */
  #rows = new Map();
  #renderRequested = false;
  /** 並べ替えている間の状態。{id, pointerId, startY, y, index, moved} */
  #drag = null;
  #lastClick = { id: null, time: -Infinity };
  /** 不透明度のつまみを動かしている途中か */
  #sliding = false;

  /**
   * @param {HTMLElement} element 小窓
   * @param {HTMLElement} area 編集画面
   * @param {HTMLElement} previewElement 初めの位置で、重ならないように避ける小窓
   * @param {{position: {x: number, y: number} | null, collapsed: boolean, isBusy: () => boolean}} options
   *   isBusy は、描いている途中などで、レイヤーを変えてはいけないかどうか
   */
  constructor(element, area, previewElement, editor, { position, collapsed, isBusy }) {
    super();
    this.#element = element;
    this.#editor = editor;
    this.#isBusy = isBusy;
    this.#list = element.querySelector('.layer-list');
    this.#opacity = element.querySelector('input[type="range"]');
    this.collapsed = collapsed;
    this.#showCollapsed();

    this.#window = new FloatingWindow(element, element.querySelector('.layers-bar'), {
      position,
      watched: [area, previewElement],
      defaultPlace: () => {
        const margin = 8;
        const { right, top } = area.getBoundingClientRect();
        const left = right - element.offsetWidth - margin;
        const preview = previewElement.getBoundingClientRect();
        const inTheWay = preview.right > left && preview.top < top + margin * 4;
        return { left, top: (inTheWay ? Math.max(preview.bottom, top) : top) + margin };
      },
    });
    this.#window.addEventListener('move', () => this.dispatchEvent(new Event('change')));

    element.querySelector('.collapse').addEventListener('click', () => {
      this.collapsed = !this.collapsed;
      this.#showCollapsed();
      this.dispatchEvent(new Event('change'));
    });
    for (const button of element.querySelectorAll('[data-layer-action]')) {
      button.addEventListener('click', () => {
        if (this.#isBusy()) return;
        editor[button.dataset.layerAction]();
        this.#rows.get(editor.activeLayer.id)?.row.scrollIntoView({ block: 'nearest' });
      });
    }
    this.#opacity.addEventListener('input', () => {
      if (this.#isBusy()) return;
      const opacity = Number(this.#opacity.value);
      editor.updateLayer(editor.activeLayer.id, { opacity }, { merge: this.#sliding });
      this.#sliding = true;
    });
    this.#opacity.addEventListener('change', () => { this.#sliding = false; });

    this.#list.addEventListener('click', (event) => this.#click(event));
    this.#list.addEventListener('keydown', (event) => this.#keyDown(event));
    this.#list.addEventListener('pointerdown', (event) => this.#startDrag(event));
    this.#list.addEventListener('pointermove', (event) => this.#moveDrag(event));
    this.#list.addEventListener('pointerup', (event) => this.#endDrag(event, true));
    this.#list.addEventListener('pointercancel', (event) => this.#endDrag(event, false));
    editor.addEventListener('change', () => this.#requestRender());
    this.#render();
  }

  get position() {
    return this.#window.position;
  }

  #showCollapsed() {
    this.#element.classList.toggle('collapsed', this.collapsed);
    const button = this.#element.querySelector('.collapse');
    const label = this.collapsed ? t('レイヤーの一覧を広げる') : t('レイヤーの一覧をたたむ');
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-expanded', String(!this.collapsed));
  }

  #requestRender() {
    if (this.#renderRequested) return;
    this.#renderRequested = true;
    requestAnimationFrame(() => {
      this.#renderRequested = false;
      this.#render();
    });
  }

  #render() {
    const { layers, activeLayer } = this.#editor;
    const shown = new Set(layers.map(({ id }) => id));
    for (const [id, { row }] of this.#rows) {
      if (shown.has(id)) continue;
      row.remove();
      this.#rows.delete(id);
    }
    layers.toReversed().forEach((layer, i) => {
      if (!this.#rows.has(layer.id)) this.#rows.set(layer.id, this.#createRow(layer.id));
      const { row } = this.#rows.get(layer.id);
      if (this.#list.children[i] !== row) this.#list.insertBefore(row, this.#list.children[i] ?? null);
      this.#updateRow(layer, layer === activeLayer);
    });
    if (!this.#sliding) this.#opacity.value = activeLayer.opacity;
    this.#element.querySelector('.layer-opacity output').textContent = `${activeLayer.opacity}%`;
    const disabled = {
      deleteLayer: layers.length === 1,
      mergeDown: !this.#editor.canMergeDown,
      mergeVisible: !this.#editor.canMergeVisible,
    };
    for (const [action, value] of Object.entries(disabled)) {
      this.#element.querySelector(`[data-layer-action="${action}"]`).disabled = value;
    }
  }

  #createRow(id) {
    const row = document.createElement('li');
    row.dataset.id = id;
    row.setAttribute('role', 'option');
    const eye = document.createElement('button');
    eye.type = 'button';
    eye.className = 'eye';
    eye.innerHTML = EYE;
    const thumbnail = document.createElement('canvas');
    const name = document.createElement('span');
    name.className = 'layer-name';
    const opacity = document.createElement('small');
    const handle = document.createElement('span');
    handle.className = 'handle';
    handle.title = t('ドラッグで並べ替え');
    row.append(eye, thumbnail, name, opacity, handle);
    return { row, eye, thumbnail, name, opacity, bitmap: null };
  }

  #updateRow(layer, active) {
    const parts = this.#rows.get(layer.id);
    const { row, eye, thumbnail, name, opacity } = parts;
    row.setAttribute('aria-selected', String(active));
    row.tabIndex = active ? 0 : -1;
    row.classList.toggle('hidden-layer', !layer.visible);
    const label = layer.visible ? t`「${layer.name}」を隠す` : t`「${layer.name}」を表示する`;
    eye.title = label;
    eye.setAttribute('aria-label', label);
    if (!name.querySelector('input')) {
      name.textContent = layer.name;
      name.title = t`${layer.name} (ダブルクリックで名前を変える)`;
    }
    opacity.textContent = layer.opacity === 100 ? '' : `${layer.opacity}%`;
    // 描かれて変わるのは、選んでいるレイヤーだけ
    if (!active && !parts.active && parts.bitmap === layer.bitmap) return;
    parts.active = active;
    parts.bitmap = layer.bitmap;
    const { width, height, data } = layer.bitmap;
    thumbnail.width = width;
    thumbnail.height = height;
    thumbnail.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
  }

  #idAt(target) {
    const row = target.closest('li');
    return row && Number(row.dataset.id);
  }

  #click(event) {
    const id = this.#idAt(event.target);
    if (id === null || this.#isBusy() || event.target instanceof HTMLInputElement) return;
    if (event.target.closest('.eye')) {
      const { visible } = this.#editor.layers.find((layer) => layer.id === id);
      this.#editor.updateLayer(id, { visible: !visible });
      return;
    }
    const isSecond = this.#lastClick.id === id && event.timeStamp - this.#lastClick.time < DOUBLE_CLICK_MS;
    this.#lastClick = { id, time: event.timeStamp };
    this.#editor.selectLayer(id);
    if (isSecond) this.#rename(id);
  }

  /** 行を選んでいるときは、上下の矢印キーでレイヤーを選び、Option / Alt も押すと並べ替える。 */
  #keyDown(event) {
    if (!event.target.matches('li') || this.#isBusy()) return;
    const step = { ArrowUp: 1, ArrowDown: -1 }[event.key];
    const { layers, activeLayer } = this.#editor;
    if (event.key === 'F2') {
      this.#rename(activeLayer.id);
    } else if (step) {
      const index = layers.indexOf(activeLayer) + step;
      if (event.altKey) this.#editor.moveLayer(activeLayer.id, index);
      else if (layers[index]) this.#editor.selectLayer(layers[index].id);
      this.#render();
      this.#rows.get(this.#editor.activeLayer.id).row.focus();
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  #rename(id) {
    const { name } = this.#rows.get(id);
    const layer = this.#editor.layers.find((each) => each.id === id);
    const input = document.createElement('input');
    input.type = 'text';
    input.value = layer.name;
    input.maxLength = 40;
    input.setAttribute('aria-label', t('レイヤーの名前'));
    name.replaceChildren(input);
    input.select();
    input.focus();
    let finished = false;
    const finish = (accepted) => {
      if (finished) return;
      finished = true;
      const next = input.value.trim();
      input.remove();
      const exists = this.#editor.layers.some((each) => each.id === id);
      if (accepted && next && exists) this.#editor.updateLayer(id, { name: next });
      this.#requestRender();
    };
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      // 日本語の変換を決める Enter では終えない
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter') finish(true);
      if (event.key === 'Escape') finish(false);
    });
  }

  #startDrag(event) {
    const id = this.#idAt(event.target);
    if (id === null || event.button !== 0 || this.#drag || this.#isBusy()) return;
    if (event.target.closest('.eye, input')) return;
    // 指では、行のドラッグは一覧のスクロールに使う
    if (event.pointerType === 'touch' && !event.target.closest('.handle')) return;
    this.#drag = { id, pointerId: event.pointerId, startY: event.clientY, y: event.clientY, index: null, moved: false };
  }

  #moveDrag(event) {
    const drag = this.#drag;
    if (drag?.pointerId !== event.pointerId) return;
    drag.y = event.clientY;
    if (!drag.moved) {
      if (Math.abs(event.clientY - drag.startY) < DRAG_THRESHOLD) return;
      drag.moved = true;
      this.#list.setPointerCapture(event.pointerId);
      this.#rows.get(drag.id)?.row.classList.add('dragged');
      this.#scrollWhileDragging(drag);
    }
    this.#showDropPlace(drag);
  }

  /** つかんだ行が一覧の端に来ている間、見えていない行が出るまで動かす。 */
  #scrollWhileDragging(drag) {
    if (this.#drag !== drag) return;
    const { top, bottom } = this.#list.getBoundingClientRect();
    const before = this.#list.scrollTop;
    if (drag.y < top + SCROLL_EDGE) this.#list.scrollTop -= SCROLL_STEP;
    else if (drag.y > bottom - SCROLL_EDGE) this.#list.scrollTop += SCROLL_STEP;
    if (this.#list.scrollTop !== before) this.#showDropPlace(drag);
    requestAnimationFrame(() => this.#scrollWhileDragging(drag));
  }

  /** 今の位置で放したときに入る所を、線で示す。 */
  #showDropPlace(drag) {
    const rows = [...this.#list.children];
    // 上から何行分の下に入れるか
    const gap = rows.filter((row) => {
      const { top, height } = row.getBoundingClientRect();
      return drag.y > top + height / 2;
    }).length;
    const from = rows.findIndex((row) => Number(row.dataset.id) === drag.id);
    const position = gap > from ? gap - 1 : gap;
    drag.index = rows.length - 1 - position;
    rows.forEach((row, i) => {
      row.classList.toggle('drop-above', position !== from && i === gap);
      row.classList.toggle('drop-below', position !== from && gap === rows.length && i === gap - 1);
    });
  }

  #endDrag(event, accepted) {
    const drag = this.#drag;
    if (drag?.pointerId !== event.pointerId) return;
    this.#drag = null;
    if (!drag.moved) return;
    for (const row of this.#list.children) row.classList.remove('dragged', 'drop-above', 'drop-below');
    // 並べ替えのあとに届くクリックで、行を選ばないようにする
    const stop = (click) => click.stopPropagation();
    this.#list.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => this.#list.removeEventListener('click', stop, { capture: true }));
    if (accepted && !this.#isBusy()) this.#editor.moveLayer(drag.id, drag.index);
  }
}
