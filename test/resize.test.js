import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bitmap } from '../src/bitmap.js';
import { Editor } from '../src/editor.js';
import { fromDots, isValidSide, resizeCanvas, scaleImage, toDots } from '../src/resize.js';

/** 画素の値をそのまま並べた画像 */
function bitmapOf(rows) {
  const bitmap = new Bitmap(rows[0].length, rows.length);
  bitmap.pixels.set(rows.flat());
  return bitmap;
}

const rowsOf = ({ width, height, pixels }) =>
  Array.from({ length: height }, (_, y) => [...pixels.subarray(y * width, (y + 1) * width)]);

const SOURCE = [[1, 2, 3], [4, 5, 6]];

test('余白を足すと、選んだ位置に元の絵を置く', () => {
  const resize = (horizontal, vertical) =>
    rowsOf(resizeCanvas(bitmapOf(SOURCE), { width: 5, height: 4, horizontal, vertical }));
  assert.deepEqual(resize(0, 0), [[1, 2, 3, 0, 0], [4, 5, 6, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]]);
  assert.deepEqual(resize(0.5, 0.5), [[0, 0, 0, 0, 0], [0, 1, 2, 3, 0], [0, 4, 5, 6, 0], [0, 0, 0, 0, 0]]);
  assert.deepEqual(resize(1, 1), [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 1, 2, 3], [0, 0, 4, 5, 6]]);
});

test('小さくすると、選んだ位置を残して切り取る。片方だけ広げることもできる', () => {
  const resize = (options) => rowsOf(resizeCanvas(bitmapOf(SOURCE), options));
  assert.deepEqual(resize({ width: 2, height: 1 }), [[1, 2]]);
  assert.deepEqual(resize({ width: 2, height: 1, horizontal: 1, vertical: 1 }), [[5, 6]]);
  assert.deepEqual(resize({ width: 1, height: 3, horizontal: 0.5, vertical: 1 }), [[0], [2], [5]]);
});

test('余白は指定した色になる', () => {
  const color = { r: 9, g: 8, b: 7 };
  const { data } = resizeCanvas(bitmapOf(SOURCE), { width: 4, height: 2, fill: color });
  assert.deepEqual([...data.subarray(12, 16)], [9, 8, 7, 255]);
});

test('拡大縮小は、元の画素だけを使う', () => {
  const scale = (width, height) => rowsOf(scaleImage(bitmapOf(SOURCE), { width, height }));
  assert.deepEqual(scale(6, 4), [
    [1, 1, 2, 2, 3, 3], [1, 1, 2, 2, 3, 3], [4, 4, 5, 5, 6, 6], [4, 4, 5, 5, 6, 6],
  ]);
  assert.deepEqual(scale(1, 2), [[2], [5]]);
  const doubled = scaleImage(bitmapOf(SOURCE), { width: 6, height: 4 });
  assert.deepEqual(rowsOf(scaleImage(doubled, { width: 3, height: 2 })), SOURCE);
});

test('% とドットを行き来しても、ドット数は変わらない', () => {
  for (const side of [1, 7, 96, 2048]) {
    for (const dots of [1, 3, 65, 999, 2048]) {
      assert.equal(toDots(fromDots(dots, 'percent', side), 'percent', side), dots);
    }
  }
});

test('大きさは 1〜2048。もっと大きい絵では今の大きさまで', () => {
  assert.deepEqual([0, 1, 2048, 2049, 1.5, NaN].map((side) => isValidSide(side)), [
    false, true, true, false, false, false,
  ]);
  assert.ok(isValidSide(3000, 3000));
  assert.ok(!isValidSide(3001, 3000));
});

function draw(editor, x, y) {
  editor.begin({ x, y }).end();
}

test('サイズの変更は、前後の描画も含めて取り消してやり直せる', () => {
  const editor = new Editor(3, 2);
  const states = [rowsOf(editor.bitmap)];
  const step = (action) => {
    action();
    states.push(rowsOf(editor.bitmap));
  };
  const resizes = [];
  editor.addEventListener('resize', () => resizes.push(editor.bitmap.width));
  step(() => draw(editor, 0, 0));
  step(() => editor.resize({ width: 5, height: 3 }));
  step(() => draw(editor, 4, 2));
  step(() => editor.resize({ width: 10, height: 6, scale: true }));
  step(() => draw(editor, 9, 0));

  for (let i = states.length - 2; i >= 0; i--) {
    editor.undo();
    assert.deepEqual(rowsOf(editor.bitmap), states[i]);
  }
  assert.ok(!editor.canUndo);
  for (const state of states.slice(1)) {
    editor.redo();
    assert.deepEqual(rowsOf(editor.bitmap), state);
  }
  assert.deepEqual(resizes, [5, 10, 5, 3, 5, 10]);
});

test('サイズを変えると浮いた絵を固定して選択をやめ、取り消すと選択も戻る', () => {
  const editor = new Editor(4, 4);
  draw(editor, 0, 0);
  editor.selectShape = 'rect';
  const gesture = editor.begin({ x: 0, y: 0 }, { tool: 'select' });
  gesture.move({ x: 1, y: 1 });
  gesture.end();
  editor.nudge(1, 0);
  const { selection, revision } = editor;
  const moved = rowsOf(editor.bitmap);
  editor.resize({ width: 4, height: 2 });
  assert.equal(editor.selection, null);
  assert.deepEqual(rowsOf(editor.bitmap), moved.slice(0, 2));
  assert.notEqual(editor.revision, revision);
  editor.undo();
  assert.equal(editor.selection, selection);
  assert.equal(editor.revision, revision);
});

test('同じ大きさへの変更は、取り消しの段階を作らない', () => {
  const editor = new Editor(4, 4);
  editor.resize({ width: 4, height: 4 });
  assert.ok(!editor.canUndo);
});
