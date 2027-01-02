const WRITE_DELAY_MS = 1000;

/**
 * 絵が変わるたびに、少し待ってから控えを残す。
 * @typedef {{revision: object, unsaved: boolean}} State 絵の状態の目印と、保存していないかどうか
 */
export class Autosave {
  #store;
  #getState;
  #getDraft;
  #isBusy;
  #onFail;
  #timer = null;
  /** 最後に残した状態。控えがなければ null */
  #written = null;

  /**
   * @param {{store: import('./draft-store.js').DraftStore, getState: () => State | null, getDraft: () => object,
   *   isBusy: () => boolean, onFail: (error: unknown) => void, written?: State | null}} options
   *   getState は、控えの要らない絵なら null を返す。isBusy の間は、描きかけなので待つ
   */
  constructor({ store, getState, getDraft, isBusy, onFail, written = null }) {
    this.#store = store;
    this.#getState = getState;
    this.#getDraft = getDraft;
    this.#isBusy = isBusy;
    this.#onFail = onFail;
    this.#written = written;
  }

  schedule() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      if (this.#isBusy()) this.schedule();
      else this.flush();
    }, WRITE_DELAY_MS);
  }

  /** 待たずに残す。前に残したときから変わっていなければ、何もしない。 */
  async flush() {
    clearTimeout(this.#timer);
    const state = this.#getState();
    const last = this.#written;
    if (state?.revision === last?.revision && state?.unsaved === last?.unsaved) return;
    this.#written = state;
    try {
      await (state ? this.#store.write(this.#getDraft()) : this.#store.remove());
    } catch (error) {
      // 次に変わったときに、もう一度試す
      if (this.#written === state) this.#written = last;
      this.#onFail(error);
    }
  }

  /** 控えの置き場所が替わったので、次は必ず残す。 */
  forget() {
    this.#written = null;
  }
}
