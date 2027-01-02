import assert from 'node:assert/strict';
import { glob, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { ENGLISH } from '../src/english.js';

const ROOT = new URL('..', import.meta.url);
const read = (path) => readFile(new URL(path, ROOT), 'utf8');
const JAPANESE = /[ぁ-んァ-ヶ一-龠、。]/;
/** 言語を選ぶメニューでは、どちらの画面でもそのまま見せる */
const UNTRANSLATED = new Set(['日本語']);
/** 開発用の、画面に出ない文がある所 */
const INTERNAL = new Set(['src/english.js', 'src/palette/colors.js', 'src/palette/color-state.js']);

/** HTML の文と、説明などの属性 */
async function textsInPage() {
  const body = (await read('index.html')).replace(/<!--.*?-->|<head>.*?<\/head>/gs, '');
  const attributes = [...body.matchAll(/ (?:title|aria-label|placeholder)="([^"]*)"/g)].map(([, text]) => text);
  const texts = body.replace(/<[^>]*>/g, '\n').split('\n').map((text) => text.trim());
  return [...attributes, ...texts].filter((text) => JAPANESE.test(text) && !UNTRANSLATED.has(text));
}

const keyOf = (template) => {
  let index = -1;
  return template.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, () => `{${index += 1}}`);
};

/** 行の終わりまでか、まとまりのコメントを除く。文字列の中の // は、画面に出す文にはない */
const withoutComments = (source) => source.replace(/\/\*.*?\*\//gs, '').replace(/(^|\s)\/\/.*$/gm, '');

async function textsInSources() {
  const keys = [];
  const bare = [];
  for await (const path of glob('src/**/*.js', { cwd: ROOT.pathname })) {
    if (INTERNAL.has(path)) continue;
    const rest = withoutComments(await read(path))
      .replace(/\bt\('((?:[^'\\]|\\.)*)'\)/g, (_, key) => { keys.push(key); return ''; })
      .replace(/\bt`([^`]*)`/g, (_, template) => { keys.push(keyOf(template)); return ''; });
    bare.push(...rest.split('\n').filter((line) => JAPANESE.test(line)).map((line) => `${path}: ${line.trim()}`));
  }
  return { keys: keys.filter((key) => JAPANESE.test(key)), bare };
}

test('画面に出す日本語は、全部 t を通している', async () => {
  assert.deepEqual((await textsInSources()).bare, []);
});

test('英語の表に、足りない文も、使わない文もない', async () => {
  const used = new Set([...await textsInPage(), ...(await textsInSources()).keys]);
  assert.deepEqual([...used].filter((key) => !Object.hasOwn(ENGLISH, key)), []);
  assert.deepEqual(Object.keys(ENGLISH).filter((key) => !used.has(key)), []);
});

test('英語の文に、日本語が残らず、値の入る所も同じ', () => {
  const places = (text) => [...new Set(text.match(/\{\d\}/g))].sort();
  for (const [japanese, english] of Object.entries(ENGLISH)) {
    assert.doesNotMatch(english, JAPANESE);
    assert.deepEqual(places(english), places(japanese), japanese);
  }
});
