import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alphaOf, packColor, unpackColor } from '../src/bitmap.js';
import { Editor } from '../src/editor.js';

const RED = { r: 255, g: 0, b: 0 };
const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };

const SYMBOLS = new Map([
  [packColor(WHITE), '.'], [packColor(null), '_'], [packColor(BLACK), '#'], [packColor(RED), 'R'],
]);

const dump = ({ width, height, pixels }) =>
  Array.from({ length: height }, (_, y) =>
    Array.from(pixels.subarray(y * width, (y + 1) * width), (pixel) => SYMBOLS.get(pixel) ?? '*').join(''));

function run(editor, points, options) {
  const [first, ...rest] = points.map(([x, y]) => ({ x, y }));
  const gesture = editor.begin(first, options);
  for (const point of rest) gesture.move(point);
  gesture.end();
}

const names = (editor) => editor.layers.map(({ name }) => name);
const [select, eraser, eyedropper, bucket] = ['select', 'eraser', 'eyedropper', 'bucket'].map((tool) => ({ tool }));

/** 白い背景の上に、左から 2 ドットの赤い線を引いたレイヤーがある 4×1 の絵 */
function twoLayers() {
  const editor = new Editor(4, 1);
  editor.addLayer();
  editor.colors.fore = RED;
  run(editor, [[0, 0], [1, 0]]);
  return editor;
}

test('選んでいるレイヤーだけに描き、重ねた絵は別に持つ', () => {
  const editor = twoLayers();
  assert.deepEqual(names(editor), ['背景', 'レイヤー1']);
  assert.deepEqual(editor.layers.map(({ bitmap }) => dump(bitmap)), [['....'], ['RR__']]);
  assert.deepEqual(dump(editor.image), ['RR..']);
});

test('消すと、上のレイヤーでは透明に、いちばん下では背景色になる', () => {
  const editor = twoLayers();
  run(editor, [[0, 0]], eraser);
  assert.deepEqual(dump(editor.image), ['.R..']);
  editor.selectLayer(editor.layers[0].id);
  editor.colors.back = BLACK;
  run(editor, [[3, 0]], eraser);
  assert.deepEqual(dump(editor.image), ['.R##']);
});

test('選んだ絵は、選んでいるレイヤーの分だけが動く', () => {
  const editor = twoLayers();
  editor.selectAll();
  editor.nudge(2, 0);
  assert.deepEqual(dump(editor.image), ['..RR']);
  assert.deepEqual(dump(editor.layers[0].bitmap), ['....']);
});

test('レイヤーを替えると、浮いた絵は固定し、範囲の形は残す', () => {
  const editor = twoLayers();
  run(editor, [[0, 0], [1, 0]], select);
  editor.nudge(3, 0);
  const [background, top] = editor.layers;
  editor.selectLayer(background.id);
  const { left, width, floating } = editor.selection;
  assert.deepEqual([left, width, floating], [3, 1, null]);
  editor.nudge(-1, 0);
  assert.deepEqual(dump(top.bitmap), ['___R']);

  // 戻していくと、浮いた絵とそのレイヤーに戻り、続けて動かせる
  editor.undo();
  editor.undo();
  assert.equal(editor.activeLayer.id, top.id);
  assert.ok(editor.selection.floating);
  editor.nudge(-1, 0);
  assert.deepEqual(dump(top.bitmap), ['__RR']);
});

test('白を除いて囲むと、重ねた絵ではなく、選んでいるレイヤーの輪郭に沿う', () => {
  const editor = twoLayers();
  const trim = { tool: 'select', trim: true };
  const selected = () => editor.selection && [editor.selection.left, editor.selection.width];
  editor.selectLayer(editor.layers[0].id);
  editor.colors.fore = BLACK;
  run(editor, [[3, 0]]);
  run(editor, [[0, 0], [3, 0]], trim);
  assert.deepEqual(selected(), [3, 1]);
  editor.selectLayer(editor.layers[1].id);
  run(editor, [[0, 0], [3, 0]], trim);
  assert.deepEqual(selected(), [0, 2]);
  run(editor, [[2, 0], [3, 0]], trim);
  assert.equal(selected(), null);
});

test('コピーした絵を、別のレイヤーに貼れる', () => {
  const editor = twoLayers();
  run(editor, [[0, 0], [1, 0]], select);
  editor.copySelection();
  editor.selectLayer(editor.layers[0].id);
  editor.paste({ left: 0, top: 0, width: 4, height: 1 });
  assert.ok(dump(editor.layers[0].bitmap)[0].includes('R'));
});

test('スポイトは、重ねて見えている色を拾う', () => {
  const editor = twoLayers();
  editor.updateLayer(editor.activeLayer.id, { opacity: 50 });
  run(editor, [[3, 0]], eyedropper);
  assert.deepEqual(editor.colors.fore, WHITE);
  run(editor, [[0, 0]], eyedropper);
  assert.deepEqual([editor.colors.fore, editor.alpha], [{ r: 255, g: 127, b: 127 }, 255]);
});

test('隠れているレイヤーは変えずに、知らせる', () => {
  const editor = twoLayers();
  let blocked = 0;
  editor.addEventListener('blocked', () => { blocked += 1; });
  editor.updateLayer(editor.activeLayer.id, { visible: false });
  assert.deepEqual(dump(editor.image), ['....']);
  editor.copySelection();
  run(editor, [[3, 0]]);
  run(editor, [[3, 0]], bucket);
  run(editor, [[3, 0]], eraser);
  assert.equal(editor.fill(), false);
  editor.selectAll();
  editor.nudge(1, 0);
  editor.deleteSelection();
  run(editor, [[0, 0], [1, 0]], select);
  assert.equal(blocked, 7);
  assert.deepEqual(dump(editor.bitmap), ['RR__']);
});

test('追加、複製、並べ替え、削除と、その取り消し', () => {
  const editor = twoLayers();
  const states = [];
  const step = (action) => {
    states.push([names(editor), dump(editor.image), editor.activeLayer.name]);
    action();
  };
  step(() => editor.duplicateLayer());
  step(() => run(editor, [[0, 0], [3, 0]], { ...eraser }));
  step(() => editor.moveLayer(editor.layers[0].id, 2));
  assert.deepEqual(names(editor), ['レイヤー1', 'レイヤー1のコピー', '背景']);
  assert.deepEqual(dump(editor.image), ['....']);
  step(() => editor.deleteLayer());
  assert.equal(editor.activeLayer.name, 'レイヤー1');
  step(() => editor.addLayer());
  assert.deepEqual(names(editor), ['レイヤー1', 'レイヤー2', '背景']);

  const last = [names(editor), dump(editor.image), editor.activeLayer.name];
  for (const state of states.toReversed()) {
    editor.undo();
    assert.deepEqual([names(editor), dump(editor.image), editor.activeLayer.name], state);
  }
  for (let i = 0; i < states.length; i++) editor.redo();
  assert.deepEqual([names(editor), dump(editor.image), editor.activeLayer.name], last);
});

test('最後の 1 枚は消さない', () => {
  const editor = new Editor(1, 1);
  editor.deleteLayer();
  assert.equal(editor.layers.length, 1);
  assert.equal(editor.canUndo, false);
});

test('レイヤーを選ぶだけなら、取り消しの段階も保存の要る変化も作らない', () => {
  const editor = twoLayers();
  const { revision } = editor;
  editor.selectLayer(editor.layers[0].id);
  assert.equal(editor.revision, revision);
  editor.undo();
  assert.equal(editor.activeLayer, editor.layers[1]);
  assert.deepEqual(dump(editor.image), ['....']);
});

test('続けて変えた不透明度は、取り消しの 1 段階にまとめる', () => {
  const editor = twoLayers();
  const { id } = editor.activeLayer;
  editor.updateLayer(id, { opacity: 80 });
  for (const opacity of [60, 40, 20]) editor.updateLayer(id, { opacity }, { merge: true });
  assert.equal(editor.activeLayer.opacity, 20);
  editor.undo();
  assert.equal(editor.activeLayer.opacity, 100);
  editor.redo();
  assert.equal(editor.activeLayer.opacity, 20);
});

test('まとめても見た目は変わらず、取り消せる', () => {
  const editor = twoLayers();
  editor.updateLayer(editor.activeLayer.id, { opacity: 50 });
  const before = editor.image.pixels.slice();
  editor.mergeDown();
  assert.deepEqual(names(editor), ['背景']);
  assert.deepEqual(editor.image.pixels, before);
  editor.undo();
  assert.deepEqual(names(editor), ['背景', 'レイヤー1']);
  assert.deepEqual(editor.image.pixels, before);
  assert.deepEqual(dump(editor.layers[1].bitmap), ['RR__']);
});

test('表示しているものだけをまとめ、隠れたレイヤーは残す', () => {
  const editor = twoLayers();
  editor.addLayer();
  editor.updateLayer(editor.activeLayer.id, { visible: false });
  assert.equal(editor.canMergeDown, false);
  editor.mergeVisible();
  assert.deepEqual(names(editor), ['背景', 'レイヤー2']);
  assert.deepEqual(dump(editor.image), ['RR..']);
  assert.equal(editor.canMergeVisible, false);
});

test('前に重ねた絵の使い回しで、消したレイヤーの絵を壊さない', () => {
  const editor = new Editor(2, 1);
  assert.deepEqual(dump(editor.image), ['..']);
  editor.addLayer();
  run(editor, [[0, 0]]);
  const [background] = editor.layers;
  editor.moveLayer(background.id, 1);
  editor.selectLayer(background.id);
  editor.deleteLayer();
  editor.addLayer();
  editor.colors.fore = RED;
  run(editor, [[1, 0]]);
  assert.deepEqual(dump(editor.image), ['#R']);
  assert.deepEqual(dump(background.bitmap), ['..']);
});

test('画像サイズは全部のレイヤーで変わり、上のレイヤーの余白は透明になる', () => {
  const editor = twoLayers();
  let resized = 0;
  editor.addEventListener('resize', () => { resized += 1; });
  editor.resize({ width: 5, height: 1, fill: BLACK });
  assert.deepEqual(editor.layers.map(({ bitmap }) => dump(bitmap)), [['....#'], ['RR___']]);
  assert.deepEqual(dump(editor.image), ['RR..#']);
  editor.undo();
  assert.deepEqual(dump(editor.image), ['RR..']);
  assert.equal(resized, 2);
});

test('半透明の画素とレイヤーの不透明度を掛け合わせる', () => {
  const editor = twoLayers();
  editor.alpha = 128;
  run(editor, [[0, 0]]);
  editor.updateLayer(editor.layers[0].id, { visible: false });
  editor.updateLayer(editor.activeLayer.id, { opacity: 50 });
  const pixel = editor.image.get(0, 0);
  assert.deepEqual([unpackColor(pixel), alphaOf(pixel)], [RED, 64]);
});
