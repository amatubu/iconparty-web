import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bitmap, alphaOf, packColor, unpackColor } from '../src/bitmap.js';
import { Editor } from '../src/editor.js';
import { pointillize } from '../src/pointillize.js';
import { composeText, indentFor } from '../src/text.js';
import { wind } from '../src/wind.js';

const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };
const gray = (v) => ({ r: v, g: v, b: v });

function bitmapWith(width, height, colorAt) {
  const bitmap = new Bitmap(width, height);
  bitmap.pixels.forEach((_, i) => { bitmap.pixels[i] = packColor(colorAt(i % width, Math.floor(i / width))); });
  return bitmap;
}

const reds = ({ pixels }) => [...pixels].map((pixel) => unpackColor(pixel)?.r ?? null);

test('点描は、絵の色の点を置き、まわりに上下左右 1/2、斜め 1/4 で混ぜる', () => {
  const bitmap = bitmapWith(4, 3, () => BLACK);
  // 幅 4 では、でたらめが 0 のとき、0 行目の点は x = 0、1 行目は 3、2 行目は 2 になる
  pointillize(bitmap, null, { amount: 'many', background: 'white', fore: null, random: () => 0 });
  const at = (x, y) => unpackColor(bitmap.get(x, y)).r;
  assert.deepEqual([at(0, 0), at(3, 1), at(2, 2)], [0, 0, 0]);
  assert.equal(at(1, 0), 127);
  assert.equal(at(1, 1), 143);
});

test('点描の背景を選べて、透明な所からは点を拾わない', () => {
  const run = (background, colorAt) => {
    const bitmap = bitmapWith(6, 6, colorAt);
    pointillize(bitmap, null, { amount: 'sparse', background, fore: gray(9), random: () => 0.5 });
    return bitmap;
  };
  assert.ok(run('transparent', () => null).pixels.every((pixel) => pixel === 0));
  assert.ok(reds(run('fore', () => null)).every((v) => v === 9));
  assert.ok(reds(run('source', () => gray(40))).every((v) => v === 40));
  assert.ok(reds(run('paleSource', () => gray(0))).includes(128));
  assert.ok([...run('transparent', () => BLACK).pixels].some((pixel) => alphaOf(pixel) === 128));
});

test('風は絵を選んだ向きへ流し、風上は変えない', () => {
  const blow = (direction) => {
    const bitmap = bitmapWith(11, 1, (x) => (x === 5 ? BLACK : WHITE));
    wind(bitmap, null, { direction, power: 'weak', random: () => 0 });
    return reds(bitmap);
  };
  const right = blow('right');
  assert.ok(right.slice(0, 5).every((v) => v === 255));
  assert.ok(right[6] < right[7] && right[7] < right[8] && right[9] < 255 && right[10] === 255);
  assert.deepEqual(blow('left'), right.toReversed());
});

test('風は透明へ半透明で流れ、色は濁らず、行を続けて流さない', () => {
  const bitmap = bitmapWith(8, 9, (x) => (x < 3 ? gray(200) : null));
  const before = bitmap.pixels.slice();
  wind(bitmap, null, { direction: 'right', power: 'strong', random: () => 0 });
  const isBlown = (y) => bitmap.pixels.subarray(y * 8, y * 8 + 8).some((pixel, x) => pixel !== before[y * 8 + x]);
  assert.deepEqual([...Array(9).keys()].filter(isBlown), [0, 3, 6]);
  assert.ok(reds(bitmap).every((v) => v === null || v === 200));
  // くじに外れ続けても、1 行は流す
  const single = bitmapWith(8, 1, (x) => (x < 3 ? BLACK : WHITE));
  wind(single, null, { direction: 'right', power: 'weak', random: () => 0.99 });
  assert.notDeepEqual(reds(single), [0, 0, 0, 255, 255, 255, 255, 255]);
});

test('点描と風は選んだ所だけを変え、取り消せる', () => {
  for (const apply of [
    (editor) => editor.pointillize({ amount: 'many', background: 'white' }),
    (editor) => editor.wind({ direction: 'left', power: 'strong' }),
  ]) {
    const editor = new Editor();
    editor.load(bitmapWith(20, 20, (x) => gray(x * 10)));
    const before = reds(editor.bitmap);
    const gesture = editor.begin({ x: 4, y: 4 }, { tool: 'select' });
    gesture.move({ x: 12, y: 12 });
    gesture.end();
    assert.equal(apply(editor), true);
    const isInside = (i) => i % 20 >= 4 && i % 20 <= 12 && i >= 80 && i < 260;
    assert.ok(reds(editor.bitmap).every((v, i) => isInside(i) || v === before[i]));
    editor.undo();
    assert.deepEqual(reds(editor.bitmap), before);
  }
});

const PLAIN = { weight: 'normal', smooth: false, outline: false, shadow: false, fills: false };

/** 9×9 の中央の 1 ドットだけに、濃さ value の字がある */
const dot = (value = 255) => {
  const coverage = new Uint8Array(81);
  coverage[40] = value;
  return { width: 9, height: 9, coverage };
};

test('文字は中間の濃さを残さず、線の太さで拾う濃さが変わる', () => {
  const colors = { fore: BLACK, back: WHITE };
  assert.deepEqual([...composeText(dot(120), PLAIN, colors).pixels], [packColor(BLACK)]);
  assert.equal(composeText(dot(120), { ...PLAIN, weight: 'thin' }, colors), null);
  assert.deepEqual([...composeText(dot(70), { ...PLAIN, weight: 'thick' }, colors).pixels], [packColor(BLACK)]);
  assert.deepEqual([...composeText(dot(120), { ...PLAIN, smooth: true }, colors).pixels], [packColor(BLACK, 120)]);
});

test('背景を塗ると字のまわりを 1 ドット空け、前景色が透明なら字を抜く', () => {
  const filled = composeText(dot(), { ...PLAIN, fills: true }, { fore: null, back: WHITE });
  assert.deepEqual([filled.width, filled.height], [3, 3]);
  assert.deepEqual(reds(filled), [255, 255, 255, 255, null, 255, 255, 255, 255]);
  assert.equal(composeText(dot(), PLAIN, { fore: null, back: WHITE }), null);
});

test('袋文字は中を背景色で抜き、影文字は右下に影を付ける', () => {
  const colors = { fore: BLACK, back: WHITE };
  assert.deepEqual(reds(composeText(dot(), { ...PLAIN, outline: true }, colors)), [0, 0, 0, 0, 255, 0, 0, 0, 0]);
  assert.deepEqual(reds(composeText(dot(), { ...PLAIN, shadow: true }, colors)), [
    0, 0, 0, null,
    0, 255, 0, 0,
    0, 0, 0, 0,
    null, 0, 0, 0,
  ]);
});

test('入れた文字は、選んだ所か見えている所の中央に浮き、動かすと下の絵が残る', () => {
  const editor = new Editor();
  editor.load(bitmapWith(10, 10, () => WHITE));
  const picture = { width: 2, height: 1, pixels: Uint32Array.of(packColor(BLACK), 0) };
  assert.equal(editor.insert(picture, { left: 0, top: 0, width: 10, height: 10 }), true);
  assert.deepEqual([editor.selection.left, editor.selection.top], [4, 4]);
  editor.nudge(3, 0);
  assert.deepEqual(reds(editor.bitmap).flatMap((v, i) => (v === 0 ? [i] : [])), [47]);
  editor.undo();
  editor.undo();
  assert.equal(editor.selection, null);
  assert.ok(reds(editor.bitmap).every((v) => v === 255));
});

test('新しいレイヤーに入れると、隠れたレイヤーの上にも入り、取り消し 1 回でレイヤーごと戻る', () => {
  const editor = new Editor();
  editor.load(bitmapWith(10, 10, () => WHITE));
  editor.updateLayer(editor.activeLayer.id, { visible: false });
  const below = editor.bitmap.pixels.slice();
  const picture = { width: 2, height: 1, pixels: Uint32Array.of(packColor(BLACK, 90), 0) };
  const visible = { left: 0, top: 0, width: 10, height: 10 };
  assert.equal(editor.insert(picture, visible), false);
  assert.equal(editor.insert(picture, visible, { layerName: '文字' }), true);
  assert.deepEqual(editor.layers.map(({ name }) => name), ['背景', '文字']);
  assert.equal(editor.activeLayer.name, '文字');
  assert.equal(editor.bitmap.get(4, 4), packColor(BLACK, 90));
  editor.nudge(1, 0);
  assert.deepEqual([editor.bitmap.get(4, 4), editor.bitmap.get(5, 4)], [0, packColor(BLACK, 90)]);
  assert.deepEqual(editor.layers[0].bitmap.pixels, below);
  editor.undo();
  editor.undo();
  assert.deepEqual([editor.layers.length, editor.selection], [1, null]);
  editor.redo();
  assert.equal(editor.bitmap.get(4, 4), packColor(BLACK, 90));
  assert.ok(editor.selection.floating);
});

test('行は揃え方に合わせて字下げし、半端なドットは切り捨てる', () => {
  assert.deepEqual(['left', 'center', 'right'].map((align) => indentFor(align, 10, 21)), [0, 5, 11]);
  assert.deepEqual(['left', 'center', 'right'].map((align) => indentFor(align, 21, 21)), [0, 0, 0]);
});
