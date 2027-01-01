/**
 * 絵を実寸 (1 ドット = CSS の 1px) で見せる。元アプリのプレビューウィンドウにあたる。
 * 絵が枠より大きいときは、編集画面の中央に見えている所に合わせてスクロールする。
 */
export class Preview {
  #editor;
  #view;
  #box;
  #canvas;
  #renderRequested = false;

  constructor(box, editor, view) {
    this.#box = box;
    this.#canvas = box.querySelector('canvas');
    this.#editor = editor;
    this.#view = view;
    editor.addEventListener('change', () => this.#requestRender());
    view.addEventListener('viewchange', () => this.#follow());
    // 表示したときや、枠の大きさが変わったとき
    new ResizeObserver(() => this.#follow()).observe(box);
    this.#requestRender();
  }

  #requestRender() {
    if (this.#renderRequested) return;
    this.#renderRequested = true;
    requestAnimationFrame(() => {
      this.#renderRequested = false;
      const { data, width, height } = this.#editor.bitmap;
      const resized = this.#canvas.width !== width || this.#canvas.height !== height;
      if (resized) {
        this.#canvas.width = width;
        this.#canvas.height = height;
      }
      this.#canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
      if (resized) this.#follow();
    });
  }

  #follow() {
    const { x, y } = this.#view.centerInImage;
    this.#box.scrollTo(x - this.#box.clientWidth / 2, y - this.#box.clientHeight / 2);
  }
}
