// 描いている途中の絵の控え。ブラウザの IndexedDB に残す。
// 同時に開いたタブどうしで上書きしないように、タブごとに別の控えを持つ。

const DATABASE = 'iconparty';
const STORE = 'drafts';
const BY_TIME = 'savedAt';
/** 再読み込みしたタブが、自分の控えを見つけるための目印 */
const TAB_KEY = 'iconparty.draft';

const resultOf = (request) => new Promise((resolve, reject) => {
  request.addEventListener('success', () => resolve(request.result));
  request.addEventListener('error', () => reject(request.error));
});

function openDatabase() {
  const request = indexedDB.open(DATABASE, 1);
  request.addEventListener('upgradeneeded', () => {
    request.result.createObjectStore(STORE).createIndex(BY_TIME, BY_TIME);
  });
  return resultOf(request);
}

/**
 * 控えに、このタブが使っている印を付ける。ほかのタブが使っていれば null
 * @returns {Promise<(() => void) | null>} 印を外す関数
 */
function claim(id) {
  // https か localhost でないと使えない。そのときは、タブを1つだけ開いているとみなす
  if (!navigator.locks) return Promise.resolve(() => {});
  return new Promise((resolve, reject) => {
    navigator.locks.request(`iconparty.draft.${id}`, { ifAvailable: true }, (lock) => {
      if (!lock) {
        resolve(null);
        return undefined;
      }
      return new Promise((release) => { resolve(release); });
    }).catch(reject);
  });
}

export class DraftStore {
  #database;
  #id = null;
  #release = null;
  /** このタブが最後に見た控えの時刻。控えがなければ undefined */
  #savedAt = undefined;

  constructor(database) {
    this.#database = database;
  }

  /** 使えないブラウザや設定では、失敗する。 */
  static async open() {
    return new DraftStore(await openDatabase());
  }

  #store(mode) {
    return this.#database.transaction(STORE, mode).objectStore(STORE);
  }

  /** 中身を変え、書き終えるまで待つ。 */
  #change(action) {
    const store = this.#store('readwrite');
    action(store);
    const { transaction } = store;
    const done = new Promise((resolve, reject) => {
      transaction.addEventListener('complete', () => resolve());
      transaction.addEventListener('abort', () => reject(transaction.error));
    });
    // 結果を待ってから確定する既定の動きだと、閉じる直前に書いたものが捨てられる
    transaction.commit();
    return done;
  }

  async #use(id) {
    const release = await claim(id);
    if (!release) return false;
    this.#id = id;
    this.#release = release;
    this.#savedAt = undefined;
    try {
      sessionStorage.setItem(TAB_KEY, id);
    } catch {
      // 目印を残せなくても、いちばん新しい控えを使える
    }
    return true;
  }

  /** まだ控えのない、新しい置き場所を使う。 */
  async startNew() {
    this.release();
    await this.#use(`${Date.now()}-${Math.random()}`);
  }

  /**
   * このタブの控えか、ほかのタブが使っていない、いちばん新しい控えを引き継ぐ。
   * @returns {Promise<object | undefined>} なければ undefined
   */
  async takeOver() {
    let own = null;
    try {
      own = sessionStorage.getItem(TAB_KEY);
    } catch {
      // 設定で禁止されているブラウザ
    }
    const ids = (await resultOf(this.#store('readonly').index(BY_TIME).getAllKeys())).reverse();
    if (ids.includes(own)) ids.unshift(own);
    // 保存や「新規」で控えが要らなくなったタブの再読み込みでは、ほかのタブの古い絵を出さない
    else if (own && (await this.#use(own))) return undefined;
    for (const id of ids) {
      if (!(await this.#use(id))) continue;
      const draft = await resultOf(this.#store('readonly').get(id));
      if (draft) {
        this.#savedAt = draft[BY_TIME];
        return draft;
      }
      this.release();
    }
    await this.startNew();
    return undefined;
  }

  /** 控えを書く。ページが閉じる直前でも間に合うように、呼んだらすぐに書き始める。 */
  async write(draft) {
    if (!this.#id) return;
    this.#savedAt = Date.now();
    await this.#change((drafts) => drafts.put({ ...draft, [BY_TIME]: this.#savedAt }, this.#id));
  }

  async remove() {
    if (!this.#id) return;
    this.#savedAt = undefined;
    await this.#change((drafts) => drafts.delete(this.#id));
  }

  /** 次に開くページが控えを引き継げるように、使うのをやめる。 */
  release() {
    this.#release?.();
    this.#release = null;
  }

  /**
   * ブラウザの「戻る」で、閉じたページがそのまま戻ってきたとき、また使う。
   * その間にほかのページが引き継いでいたら、そちらの絵を上書きしないように、置き場所を分ける。
   * @returns {Promise<boolean>} 元の控えをそのまま使えるかどうか
   */
  async resume() {
    if (this.#release || !this.#id) return true;
    const savedAt = this.#savedAt;
    if (await this.#use(this.#id)) {
      const draft = await resultOf(this.#store('readonly').get(this.#id));
      if (draft?.[BY_TIME] === savedAt) {
        this.#savedAt = savedAt;
        return true;
      }
    }
    await this.startNew();
    return false;
  }
}
