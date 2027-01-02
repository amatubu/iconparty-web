import { ENGLISH } from './english.js';

/**
 * 画面の言葉。ソースには日本語で書き、英語の画面では english.js の表で置きかえる。
 * どちらの言語にするかは、index.html の初めのスクリプトが決めて、html の lang に入れておく。
 */
export const LANGUAGE = globalThis.document?.documentElement.lang === 'en' ? 'en' : 'ja';

/** index.html の初めのスクリプトも、この名前で読む */
const STORAGE_KEY = 'iconparty.language';

/** 「表示」メニューで選んだ言語。ブラウザの設定に合わせるなら空 */
export const chosenLanguage = (storage) => storage?.getItem(STORAGE_KEY) ?? '';

/** 次に開いたときから使う言語を決める。 */
export function chooseLanguage(storage, language) {
  if (language) storage?.setItem(STORAGE_KEY, language);
  else storage?.removeItem(STORAGE_KEY);
}

const TABLE = LANGUAGE === 'en' ? ENGLISH : {};

/**
 * 画面に出す文を、今の言語にする。表にない文は日本語のまま返す。
 * t('保存') か、値を入れる t`${name} に保存しました。` の形で使う。
 * 同じ日本語でも場所によって英語を変えたいときは、'前景色@ボタン' のように @ のあとに場所を書く。
 * 表では、値の入る所を {0}、{1}… と書くので、英語では順番を変えられる。
 */
export function t(text, ...values) {
  const key = typeof text === 'string' ? text : text.reduce((all, part, i) => `${all}{${i - 1}}${part}`);
  return (TABLE[key] ?? key.replace(/@.*$/, '')).replace(/\{(\d)\}/g, (_, i) => values[i]);
}

const TRANSLATED_ATTRIBUTES = ['title', 'aria-label', 'placeholder'];

/** HTML に日本語で書いてある文を、今の言語にする。ほかの部品が文を読む前に呼ぶ。 */
export function translatePage(root = document) {
  if (LANGUAGE === 'ja') return;
  const texts = document.createTreeWalker(root.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const { data } = texts.currentNode;
    const key = data.trim();
    if (key) texts.currentNode.data = data.replace(key, () => t(key));
  }
  for (const name of TRANSLATED_ATTRIBUTES) {
    for (const element of root.querySelectorAll(`[${name}]`)) {
      element.setAttribute(name, t(element.getAttribute(name)));
    }
  }
  // ツールの絵は、元のアプリと同じく、言語ごとに違う
  for (const image of root.querySelectorAll('img[src*="/tools/ja/"]')) {
    image.src = image.getAttribute('src').replace('/ja/', `/${LANGUAGE}/`);
  }
  root.querySelector('.help').href = `manual/${LANGUAGE}/`;
  root.documentElement.dataset.translated = '';
}

/** 続けて出す文をつなぐ。ないものは飛ばし、英語では間を空ける。 */
export const joinSentences = (...sentences) => sentences.filter(Boolean).join(LANGUAGE === 'ja' ? '' : ' ');
