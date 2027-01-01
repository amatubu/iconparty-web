import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packColor, unpackColor } from '../src/bitmap.js';
import { Editor } from '../src/editor.js';

const RED = { r: 255, g: 0, b: 0 };
const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };

function run(editor, points, options) {
  const [first, ...rest] = points.map(([x, y]) => ({ x, y }));
  const gesture = editor.begin(first, options);
  for (const point of rest) gesture.move(point);
  gesture.end();
}

/** 白を . 、透明を _ 、黒を # 、そのほかを * で表す */
function dump({ bitmap }) {
  const symbols = new Map([
    [packColor(WHITE), '.'],
    [packColor(null), '_'],
    [packColor(BLACK), '#'],
  ]);
  return Array.from({ length: bitmap.height }, (_, y) =>
    Array.from({ length: bitmap.width }, (_, x) => symbols.get(bitmap.get(x, y)) ?? '*').join(''),
  );
}

test('初期状態は 96×64 の白', () => {
  const { bitmap } = new Editor();
  assert.deepEqual([bitmap.width, bitmap.height], [96, 64]);
  assert.ok(bitmap.pixels.every((pixel) => pixel === packColor(WHITE)));
});

test('鉛筆は離れた点の間をつなぎ、画像の外は切り捨てる', () => {
  const editor = new Editor(4, 3);
  run(editor, [[0, 0], [2, 2], [9, 2]]);
  assert.deepEqual(dump(editor), ['#...', '.#..', '..##']);
});

test('ペンは幅と高さの半分だけ左上にずれる', () => {
  const editor = new Editor(5, 4);
  editor.penSizes.pencil = { width: 3, height: 2 };
  run(editor, [[2, 2]]);
  assert.deepEqual(dump(editor), ['.....', '.###.', '.###.', '.....']);
});

test('1×1 の鉛筆は、同じ色から描き始めると背景色で消す', () => {
  const editor = new Editor(3, 1);
  run(editor, [[0, 0], [2, 0]]);
  run(editor, [[1, 0], [2, 0]]);
  assert.deepEqual(dump(editor), ['#..']);

  editor.penSizes.pencil = { width: 1, height: 2 };
  run(editor, [[0, 0]]);
  assert.deepEqual(dump(editor), ['#..']);
});

test('消しゴムは背景色で塗り、背景色が透明なら透明にする', () => {
  const editor = new Editor(4, 2);
  run(editor, [[0, 0]], { tool: 'bucket' });
  run(editor, [[1, 1]], { tool: 'eraser' });
  assert.deepEqual(dump(editor), ['..##', '..##']);
  editor.colors.back = null;
  run(editor, [[3, 1]], { tool: 'eraser' });
  assert.deepEqual(dump(editor), ['..__', '..__']);
});

test('Shift は先に動いた向きに固定する', () => {
  const editor = new Editor(4, 3);
  run(editor, [[0, 0], [1, 0], [3, 2]], { constrain: true });
  assert.deepEqual(dump(editor), ['####', '....', '....']);
});

test('Shift を押して動かさずに離すと、前の点から直線を引く', () => {
  const editor = new Editor(4, 4);
  run(editor, [[0, 0]]);
  run(editor, [[3, 3]], { constrain: true });
  assert.deepEqual(dump(editor), ['#...', '.#..', '..#.', '...#']);
});

test('バケツは上下左右につながった同じ色だけを塗る', () => {
  const editor = new Editor(4, 4);
  run(editor, [[0, 3], [3, 0]]);
  editor.colors.fore = RED;
  run(editor, [[0, 0]], { tool: 'bucket' });
  assert.deepEqual(dump(editor), ['***#', '**#.', '*#..', '#...']);
});

test('バケツは入り組んだ形の奥と最下段まで塗る', () => {
  const editor = new Editor(5, 5);
  run(editor, [[1, 0], [1, 3]]);
  run(editor, [[3, 1], [3, 4]]);
  editor.colors.fore = RED;
  run(editor, [[0, 0]], { tool: 'bucket' });
  assert.deepEqual(dump(editor), ['*#***', '*#*#*', '*#*#*', '*#*#*', '***#*']);
});

test('バケツは白と透明を区別し、置き換えは離れた場所も塗る', () => {
  const editor = new Editor(5, 1);
  editor.colors.back = null;
  editor.penSizes.eraser = { width: 1, height: 1 };
  run(editor, [[1, 0]], { tool: 'eraser' });
  run(editor, [[3, 0]], { tool: 'eraser' });
  run(editor, [[0, 0]], { tool: 'bucket' });
  assert.deepEqual(dump(editor), ['#_._.']);
  run(editor, [[1, 0]], { tool: 'bucket', replace: true });
  assert.deepEqual(dump(editor), ['##.#.']);
});

test('スポイトは色と透明を拾い、画像は変えない', () => {
  const editor = new Editor(2, 1);
  const picked = [];
  editor.addEventListener('colorpick', ({ detail }) => picked.push(detail.color));
  editor.colors.fore = null;
  run(editor, [[1, 0]]);
  run(editor, [[0, 0], [1, 0], [5, 0]], { tool: 'eyedropper' });
  assert.deepEqual(picked, [WHITE, null]);
  assert.equal(editor.colors.fore, null);
  assert.deepEqual(dump(editor), ['._']);
});

test('取り消しとやり直しは多段で、新しく描くとやり直しは消える', () => {
  const editor = new Editor(3, 1);
  const states = [dump(editor)];
  for (let x = 0; x < 3; x++) {
    run(editor, [[x, 0]]);
    states.push(dump(editor));
  }
  for (const state of states.slice(0, 3).reverse()) {
    editor.undo();
    assert.deepEqual(dump(editor), state);
  }
  assert.equal(editor.canUndo, false);
  editor.redo();
  assert.deepEqual(dump(editor), states[1]);
  run(editor, [[2, 0]]);
  assert.equal(editor.canRedo, false);
});

test('変化のない操作は取り消しに残らず、中止した操作は元に戻る', () => {
  const editor = new Editor(3, 1);
  run(editor, [[0, 0]], { tool: 'eraser' });
  assert.equal(editor.canUndo, false);
  const gesture = editor.begin({ x: 0, y: 0 });
  gesture.move({ x: 2, y: 0 });
  gesture.cancel();
  assert.deepEqual(dump(editor), ['...']);
  assert.equal(editor.canUndo, false);
});

test('色の変換は往復で変わらない', () => {
  assert.deepEqual(unpackColor(packColor({ r: 1, g: 128, b: 254 })), { r: 1, g: 128, b: 254 });
  assert.equal(unpackColor(packColor(null)), null);
});

test('開いた画像の半透明の画素は、上から描いた所だけが変わる', () => {
  const editor = new Editor();
  run(editor, [[0, 0]]);
  const data = Uint8ClampedArray.of(255, 0, 0, 128, 255, 0, 0, 255, 255, 0, 0, 128);
  editor.load({ width: 3, height: 1, data });
  assert.equal(editor.canUndo, false);

  run(editor, [[0, 0]], { tool: 'eyedropper' });
  assert.deepEqual(editor.colors.fore, RED);
  editor.colors.fore = BLACK;
  run(editor, [[0, 0]], { tool: 'bucket' });
  assert.deepEqual([...editor.bitmap.data], [0, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 128]);
  editor.undo();
  assert.deepEqual(editor.bitmap.data, data);
});

test('revision は、取り消して同じ状態に戻ると同じ値になる', () => {
  const editor = new Editor(3, 1);
  const initial = editor.revision;
  run(editor, [[0, 0]]);
  const saved = editor.revision;
  assert.notEqual(saved, initial);
  run(editor, [[1, 0]]);
  assert.notEqual(editor.revision, saved);
  editor.undo();
  assert.equal(editor.revision, saved);
  editor.undo();
  assert.equal(editor.revision, initial);
});
