import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Bitmap, alphaOf, packColor, unpackColor } from '../src/bitmap.js';
import { Editor } from '../src/editor.js';
import { toHex } from '../src/palette/colors.js';
import { REDUCTIONS } from '../src/reduce.js';

const gray = (v) => ({ r: v, g: v, b: v });

function editorWith(width, height, pixelAt) {
  const bitmap = new Bitmap(width, height);
  bitmap.pixels.forEach((_, i) => { bitmap.pixels[i] = pixelAt(i % width, Math.floor(i / width)); });
  const editor = new Editor();
  editor.load(bitmap);
  return editor;
}

function select(editor, from, to) {
  const gesture = editor.begin(from, { tool: 'select' });
  gesture.move(to);
  gesture.end();
}

const reds = ({ bitmap }) => Array.from(bitmap.pixels, (pixel) => unpackColor(pixel)?.r ?? null);
const alphas = ({ bitmap }) => Array.from(bitmap.pixels, alphaOf);

test('減色の色は素材と同じ', async () => {
  const { colorModes } = JSON.parse(await readFile(new URL('../assets/palettes.json', import.meta.url)));
  for (const [kind, hexes] of Object.entries(colorModes)) {
    assert.deepEqual(REDUCTIONS[kind].colors.map(toHex).sort(), [...hexes].sort(), kind);
  }
});

test('減色はいちばん近い色に替え、不透明度と透明な所を変えない', () => {
  const pixels = [packColor({ r: 250, g: 60, b: 10 }, 100), packColor(null), packColor(gray(140))];
  const editor = editorWith(3, 1, (x) => pixels[x]);
  assert.equal(editor.reduceColors({ kind: 'web216' }), true);
  assert.deepEqual([...editor.bitmap.pixels],
    [packColor({ r: 255, g: 51, b: 0 }, 100), packColor(null), packColor(gray(153))]);
  assert.equal(editor.reduceColors({ kind: 'web216', dither: true }), false);
  editor.undo();
  assert.deepEqual([...editor.bitmap.pixels], pixels);
});

test('グレーと白黒は、見た目の明るさで決める', () => {
  const colors = [{ r: 0, g: 255, b: 0 }, { r: 0, g: 0, b: 255 }];
  const editor = editorWith(2, 1, (x) => packColor(colors[x]));
  editor.reduceColors({ kind: 'gray16' });
  assert.deepEqual(reds(editor), [153, 34]);
  editor.undo();
  editor.reduceColors({ kind: 'mono' });
  assert.deepEqual(reds(editor), [255, 0]);
});

test('ディザは、元の明るさに近い割合で点を散らす', () => {
  for (const level of [64, 128, 200]) {
    const editor = editorWith(32, 32, () => packColor(gray(level)));
    editor.reduceColors({ kind: 'mono', dither: true });
    assert.ok(reds(editor).every((v) => v === 0 || v === 255));
    const mean = reds(editor).reduce((sum, v) => sum + v) / 1024;
    assert.ok(Math.abs(mean - level) < 6, `${level} → ${mean}`);
  }
});

test('ディザの結果は、範囲の外と透明な所の色に左右されない', () => {
  const run = (outside) => {
    const editor = editorWith(8, 8, (x, y) => (x < 4 ? packColor(gray(100)) : outside(x, y)));
    select(editor, { x: 0, y: 0 }, { x: 3, y: 7 });
    editor.reduceColors({ kind: 'mono', dither: true });
    return editor;
  };
  const [first, second] = [run(() => packColor(gray(30))), run(() => packColor(null))];
  const inside = (editor) => reds(editor).filter((_, i) => i % 8 < 4);
  assert.deepEqual(inside(first), inside(second));
  assert.ok(reds(first).every((v, i) => i % 8 < 4 || v === 30));
});

test('ぼかしは自分を 1/2、隣を合わせて 1/2 で混ぜ、一色の所と端は変えない', () => {
  const editor = editorWith(5, 5, (x, y) => packColor(gray(x === 2 && y === 2 ? 240 : 0)));
  assert.equal(editor.blur(), true);
  const at = (x, y) => unpackColor(editor.bitmap.get(x, y)).r;
  assert.deepEqual([at(2, 2), at(1, 2), at(2, 3), at(1, 1), at(0, 0)], [120, 30, 30, 0, 0]);
  const flat = editorWith(3, 3, () => packColor({ r: 17, g: 99, b: 201 }, 77));
  assert.equal(flat.blur(), false);
  assert.equal(flat.canUndo, false);
});

test('ぼかすと透明との境目は半透明になり、色は濁らない', () => {
  const editor = editorWith(4, 1, (x) => packColor(x < 2 ? gray(200) : null));
  editor.blur();
  assert.deepEqual(alphas(editor), [255, 191, 64, 0]);
  assert.deepEqual(reds(editor), [200, 200, 200, null]);
});

test('ぼかしは範囲の外の色を混ぜず、浮いた絵は浮いたままにする', () => {
  const editor = editorWith(4, 1, (x) => packColor(gray([0, 200, 255, 255][x])));
  select(editor, { x: 0, y: 0 }, { x: 1, y: 0 });
  editor.blur();
  assert.deepEqual(reds(editor), [100, 100, 255, 255]);
  editor.undo();
  editor.nudge(1, 0);
  editor.blur();
  assert.ok(editor.selection.floating);
  assert.deepEqual(reds(editor), [255, 100, 100, 255]);
});

test('隠れているレイヤーは減色もぼかしもしない', () => {
  const editor = editorWith(2, 1, (x) => packColor(gray(x * 100)));
  editor.updateLayer(editor.activeLayer.id, { visible: false });
  assert.equal(editor.blur(), false);
  assert.equal(editor.reduceColors({ kind: 'mono' }), false);
  assert.deepEqual(reds(editor), [0, 100]);
});
