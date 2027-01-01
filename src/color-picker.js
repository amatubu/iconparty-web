const LABELS = { fore: '描画色', back: '背景色' };

const toHex = ({ r, g, b }) =>
  `#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`;

const fromHex = (hex) => ({
  r: parseInt(hex.slice(1, 3), 16),
  g: parseInt(hex.slice(3, 5), 16),
  b: parseInt(hex.slice(5, 7), 16),
});

/**
 * カラーパレットができるまでの簡単な色選択。
 * 利用者が色を選ぶと colorchange イベントを detail {target: 'fore' | 'back', color} で出す。
 * setColor で外から変えたときは出さない。
 */
export class ColorPicker extends EventTarget {
  #fields = {};

  constructor(element, colors) {
    super();
    for (const target of ['fore', 'back']) {
      const input = document.createElement('input');
      input.type = 'color';
      input.id = `color-${target}`;
      const transparent = document.createElement('input');
      transparent.type = 'checkbox';
      transparent.id = `transparent-${target}`;

      const label = document.createElement('label');
      label.append(LABELS[target], input);
      const transparentLabel = document.createElement('label');
      transparentLabel.append(transparent, '透明');
      const row = document.createElement('div');
      row.className = 'color-row';
      row.append(label, transparentLabel);
      element.append(row);

      this.#fields[target] = { input, transparent };
      input.addEventListener('input', () => {
        transparent.checked = false;
        this.#emit(target);
      });
      transparent.addEventListener('change', () => this.#emit(target));
      this.setColor(target, colors[target]);
    }
  }

  setColor(target, color) {
    const { input, transparent } = this.#fields[target];
    transparent.checked = color === null;
    if (color) input.value = toHex(color);
  }

  #emit(target) {
    const { input, transparent } = this.#fields[target];
    const color = transparent.checked ? null : fromHex(input.value);
    this.dispatchEvent(new CustomEvent('colorchange', { detail: { target, color } }));
  }
}
