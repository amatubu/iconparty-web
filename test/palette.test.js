import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BASIC_COLORS, BLACK, WEB_COLORS, WHITE, blendTiles, fromHex, toHex,
} from '../src/palette/colors.js';
import { Bitmap } from '../src/bitmap.js';
import { FileError } from '../src/file-error.js';
import { decodeBlend, encodeBlend } from '../src/palette/blend-file.js';
import { ColorState } from '../src/palette/color-state.js';
import { DEFAULT_FAVORITES, Favorites, MAX_FAVORITES } from '../src/palette/favorites.js';
import { FIXED_MARKS, usedMarks } from '../src/palette/marks.js';

const RED = { r: 255, g: 0, b: 0 };
const BLUE = { r: 0, g: 0, b: 255 };

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
}

test('216色は重複がなく、元の並びになっている', () => {
  const hex = WEB_COLORS.map(toHex);
  assert.equal(new Set(hex).size, 216);
  assert.deepEqual([hex[0], hex[1], hex[6], hex[36], hex[215]],
    ['#ffffff', '#ffffcc', '#ccffff', '#ffccff', '#000000']);
});

test('カラーパレット2は赤の列のいちばん下だけが透明', () => {
  assert.equal(BASIC_COLORS.length, 64);
  assert.deepEqual(BASIC_COLORS.flatMap((c, i) => (c === null ? [i] : [])), [60]);
  assert.deepEqual(BASIC_COLORS[0], RED);
  assert.deepEqual(BASIC_COLORS[63], BLACK);
});

test('ブレンドは明暗5段階と2色の中間を返す', () => {
  const { tones, mix } = blendTiles(fromHex('336699'), BLACK);
  assert.deepEqual(tones.map(toHex), ['#77aadd', '#5588bb', '#336699', '#114477', '#002255']);
  const grays = blendTiles(WHITE, BLACK).mix.map(toHex);
  assert.deepEqual(grays, ['#ffffff', '#bfbfbf', '#7f7f7f', '#3f3f3f', '#000000']);
  assert.deepEqual(mix[4], BLACK);
});

test('透明は白として混ぜる', () => {
  assert.deepEqual(blendTiles(null, BLACK), blendTiles(WHITE, BLACK));
});

test('前景色を変えると1つ前の色とのブレンドになる', () => {
  const state = new ColorState();
  state.set('fore', RED);
  assert.equal(state.set('fore', RED), false);
  state.set('fore', BLUE);
  assert.deepEqual(state.blend, blendTiles(BLUE, RED));
  state.set('back', BLACK);
  assert.deepEqual(state.blend, blendTiles(BLUE, RED));
});

test('ロック中はブレンドが変わらず、外すと今の色になる', () => {
  const state = new ColorState({ fore: RED });
  const before = state.blend;
  state.setLocked(true);
  state.set('fore', BLUE);
  assert.deepEqual(state.blend, before);
  state.setLocked(false);
  assert.deepEqual(state.blend, blendTiles(BLUE, RED));
});

test('前景色と背景色を入れ替える (透明を含む)', () => {
  const state = new ColorState({ fore: RED, back: null });
  assert.equal(state.swap(), true);
  assert.equal(state.fore, null);
  assert.deepEqual(state.back, RED);
  assert.equal(new ColorState({ fore: RED, back: RED }).swap(), false);
});

test('不正な色と対象は受け付けない', () => {
  const state = new ColorState();
  for (const bad of [undefined, 'red', { r: 256, g: 0, b: 0 }, { r: 0.5, g: 0, b: 0 }]) {
    assert.throws(() => state.set('fore', bad), TypeError);
  }
  assert.throws(() => state.set('blend', RED), TypeError);
});

test('お気に入りは重複、透明、上限超えを登録しない', () => {
  const favorites = new Favorites();
  assert.equal(favorites.colors.length, 34);
  assert.equal(favorites.add(null), false);
  assert.equal(favorites.add(BLACK), false);
  for (let i = 0; favorites.colors.length < MAX_FAVORITES; i++) favorites.add({ r: 1, g: i, b: 2 });
  assert.equal(favorites.add({ r: 9, g: 9, b: 9 }), false);
});

test('お気に入りの登録と削除は保存され、空にもできる', () => {
  const storage = memoryStorage();
  const favorites = new Favorites(storage);
  favorites.add({ r: 1, g: 2, b: 3 });
  favorites.removeAt(0);
  assert.deepEqual(new Favorites(storage).colors, favorites.colors);
  while (favorites.removeAt(0));
  assert.deepEqual(new Favorites(storage).colors, []);
});

test('保存データが壊れているか使えないときは初期値を使う', () => {
  for (const value of ['{', '{}', '[1]', '["#12"]']) {
    const storage = memoryStorage({ 'iconparty.favorites': value });
    assert.deepEqual(new Favorites(storage).colors, DEFAULT_FAVORITES);
  }
  const denied = {
    getItem() { throw new Error('denied'); },
    setItem() { throw new Error('denied'); },
  };
  assert.equal(new Favorites(denied).add(RED), true);
});

test('1つ前の前景色を覚え、スポイトで動かしている間は拾い始める前の色を保つ', () => {
  const GREEN = { r: 0, g: 255, b: 0 };
  const state = new ColorState({ fore: RED });
  state.set('back', GREEN);
  assert.deepEqual(state.previous, RED);
  state.set('fore', null);
  assert.deepEqual(state.previous, RED);
  state.set('fore', GREEN, { previous: RED });
  assert.deepEqual([state.fore, state.previous], [GREEN, RED]);
  state.set('fore', state.previous);
  assert.deepEqual([state.fore, state.previous], [RED, GREEN]);
});

test('保存したブレンドを読み込むとロックされ、前景色は変わらない', () => {
  const saved = new ColorState({ fore: RED });
  saved.set('fore', BLUE);
  const { blend } = saved;
  saved.setLocked(true);
  saved.set('fore', WHITE);

  const state = new ColorState({ fore: BLACK });
  state.loadBlend(decodeBlend(encodeBlend(saved.blendSource)));
  assert.deepEqual(state.blend, blend);
  assert.equal(state.locked, true);
  assert.deepEqual(state.fore, BLACK);
  state.set('fore', RED);
  assert.deepEqual(state.blend, blend);
});

test('ブレンドのファイルは透明も残し、ほかの JSON は断る', () => {
  const source = { current: null, previous: RED };
  assert.deepEqual(decodeBlend(encodeBlend(source)), source);
  for (const text of ['{', '{}', '{"kind":"IconParty blend palette","current":"red","previous":null}']) {
    assert.throws(() => decodeBlend(new TextEncoder().encode(text)), FileError);
  }
});

test('使っている色に印を付ける', () => {
  const bitmap = new Bitmap(4, 1, RED);
  const used = usedMarks(bitmap);
  assert.deepEqual([RED, BLUE, null].map(used.has), [true, false, false]);
  bitmap.data.set([0, 0, 255, 100, 0, 0, 0, 0], 4);
  assert.deepEqual([RED, BLUE, null, BLACK].map(usedMarks(bitmap).has), [true, true, true, false]);
});

test('決まった色の印は、元の色の数だけある', () => {
  const count = ({ has }, colors) => colors.filter(has).length;
  assert.equal(count(FIXED_MARKS.appleIcon, DEFAULT_FAVORITES), 34);
  const all = [...new Set([...WEB_COLORS, ...BASIC_COLORS.filter(Boolean)].map(toHex))].map(fromHex);
  assert.equal(count(FIXED_MARKS.color16, all), 16);
});
