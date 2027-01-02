import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packColor, unpackColor } from '../src/bitmap.js';
import { Editor } from '../src/editor.js';
import { isSelected, outlinePath, selectRect } from '../src/selection.js';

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

test('大きさと背景を決めて始められ、取り消せるものはない', () => {
  const editor = new Editor(3, 2, null);
  assert.deepEqual(dump(editor), ['___', '___']);
  assert.ok(!editor.canUndo);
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

test('erasesSame を外すと、1×1 の鉛筆は同じ色から始めても消さずに描く', () => {
  const editor = new Editor(4, 1);
  run(editor, [[0, 0], [1, 0]]);
  run(editor, [[1, 0], [2, 0]], { erasesSame: false });
  assert.deepEqual(dump(editor), ['###.']);
  run(editor, [[1, 0]], { tool: 'eraser', erasesSame: false });
  assert.deepEqual(dump(editor), ['..#.']);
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
  assert.deepEqual([...editor.bitmap.data], [0, 0, 0, 128, 255, 0, 0, 255, 255, 0, 0, 128]);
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

/** 左上の 2×2 に、黒、赤、赤、黒を市松に置いた絵 */
function checkered(width, height) {
  const editor = new Editor(width, height);
  run(editor, [[0, 0]]);
  run(editor, [[1, 1]]);
  editor.colors.fore = RED;
  run(editor, [[1, 0]]);
  run(editor, [[0, 1]]);
  editor.tool = 'select';
  return editor;
}

const bounds = ({ selection }) =>
  selection && [selection.left, selection.top, selection.width, selection.height];

test('囲んだ範囲は両端を含み、画像の外は切り捨てる', () => {
  const editor = checkered(4, 3);
  run(editor, [[2, 1], [9, -3]]);
  assert.deepEqual(bounds(editor), [2, 0, 2, 2]);
  run(editor, [[0, 2]]);
  assert.equal(editor.selection, null);
  run(editor, [[5, 0], [9, 2]]);
  assert.equal(editor.selection, null);
});

test('選んだ絵を動かすと元の場所は背景色になり、置くまでは下の絵が残る', () => {
  const editor = checkered(5, 3);
  run(editor, [[0, 0], [1, 1]]);
  run(editor, [[0, 0], [1, 0]]);
  assert.deepEqual(dump(editor), ['.#*..', '.*#..', '.....']);
  run(editor, [[1, 0], [4, 1]]);
  assert.deepEqual(dump(editor), ['.....', '....#', '....*']);
  // 画像の外に出た部分も、浮いている間は残る
  run(editor, [[4, 1], [3, 0]]);
  assert.deepEqual(dump(editor), ['...#*', '...*#', '.....']);
  editor.deselect();
  assert.deepEqual(dump(editor), ['...#*', '...*#', '.....']);
});

test('Shift は選んだ絵の移動も縦か横に固定する', () => {
  const editor = checkered(5, 3);
  run(editor, [[0, 0], [1, 1]]);
  const gesture = editor.begin({ x: 0, y: 0 });
  gesture.move({ x: 2, y: 0 });
  gesture.move({ x: 3, y: 1 }, { constrain: true });
  assert.deepEqual(bounds(editor), [3, 0, 2, 2]);
  gesture.move({ x: 3, y: 1 });
  gesture.end();
  assert.deepEqual(bounds(editor), [3, 1, 2, 2]);
});

test('Option を押しながら動かすと、元の絵を残す', () => {
  const editor = checkered(6, 2);
  run(editor, [[0, 0], [1, 1]]);
  run(editor, [[0, 0], [2, 0]], { duplicate: true });
  run(editor, [[2, 0], [4, 0]], { duplicate: true });
  assert.deepEqual(dump(editor), ['#*#*#*', '*#*#*#']);
});

test('浮いた絵の透明な所は、下の絵が見える', () => {
  const editor = new Editor(4, 1);
  editor.colors.back = null;
  editor.penSizes.eraser = { width: 1, height: 1 };
  run(editor, [[0, 0]]);
  run(editor, [[1, 0]], { tool: 'eraser' });
  run(editor, [[0, 0], [1, 0]], { tool: 'select' });
  run(editor, [[0, 0], [2, 0]], { tool: 'select' });
  assert.deepEqual(dump(editor), ['__#.']);
});

test('削除は背景色で塗り、浮いた絵は下の絵に戻す', () => {
  const editor = checkered(4, 2);
  run(editor, [[0, 0], [0, 1]]);
  editor.deleteSelection();
  assert.deepEqual(dump(editor), ['.*..', '.#..']);
  assert.equal(editor.selection, null);
  run(editor, [[1, 0], [1, 1]]);
  run(editor, [[1, 0], [2, 0]], { duplicate: true });
  editor.deleteSelection();
  assert.deepEqual(dump(editor), ['.*..', '.#..']);
});

test('コピーした絵は同じ位置に貼り、重なるときはずらし、見えない位置なら中央に貼る', () => {
  const editor = checkered(12, 12);
  const visible = { left: 0, top: 0, width: 12, height: 12 };
  run(editor, [[0, 0], [1, 1]]);
  editor.copySelection();
  editor.paste(visible);
  assert.deepEqual(bounds(editor), [3, 3, 2, 2]);
  editor.paste(visible);
  assert.deepEqual(bounds(editor), [6, 6, 2, 2]);
  assert.equal(dump(editor)[3], '...#*.......');

  // 別の画像を開いても貼れる
  editor.load(new Editor(20, 10).bitmap);
  editor.paste({ left: 10, top: 0, width: 10, height: 6 });
  assert.deepEqual(bounds(editor), [14, 2, 2, 2]);
});

test('選択と移動は、取り消すと選択範囲も戻る', () => {
  const editor = checkered(4, 2);
  const { revision } = editor;
  const original = dump(editor);
  run(editor, [[0, 0], [1, 1]]);
  assert.equal(editor.revision, revision, '選んだだけでは画像は変わらない');
  run(editor, [[0, 0], [2, 0]]);
  const moved = dump(editor);
  assert.notEqual(editor.revision, revision);
  editor.deselect();
  editor.undo();
  // 置いたあとに取り消すと、また浮いた状態に戻る
  editor.nudge(-1, 0);
  assert.deepEqual(dump(editor), ['.#*.', '.*#.']);
  editor.undo();
  assert.deepEqual(dump(editor), moved);
  editor.undo();
  assert.deepEqual(dump(editor), original);
  assert.deepEqual(bounds(editor), [0, 0, 2, 2]);
  assert.equal(editor.revision, revision);
  editor.undo();
  assert.equal(editor.selection, null);
  editor.redo();
  editor.redo();
  assert.deepEqual(dump(editor), moved);
  assert.deepEqual(bounds(editor), [2, 0, 2, 2]);
});

test('矢印キーの押し続けは、取り消しの1段階にまとめる', () => {
  const editor = checkered(8, 2);
  const original = dump(editor);
  run(editor, [[0, 0], [1, 1]]);
  editor.nudge(1, 0);
  editor.nudge(1, 0);
  editor.nudge(1, 0, { merge: true });
  editor.nudge(1, 0, { merge: true });
  assert.deepEqual(dump(editor), ['....#*..', '....*#..']);
  editor.undo();
  assert.deepEqual(bounds(editor), [1, 0, 2, 2]);
  editor.undo();
  assert.deepEqual(dump(editor), original);
  // 直前が矢印キーの移動でなければ、まとめない
  editor.nudge(1, 0, { merge: true });
  assert.deepEqual(bounds(editor), [1, 0, 2, 2]);
  editor.nudge(100, 0);
  assert.deepEqual(bounds(editor), [7, 0, 2, 2], '画像の中に1ドットは残る');
});

test('選択の操作を中止すると、前の選択範囲と絵に戻る', () => {
  const editor = checkered(4, 2);
  run(editor, [[0, 0], [1, 1]]);
  const original = dump(editor);
  for (const points of [[[3, 0], [2, 1]], [[0, 0], [2, 0]]]) {
    const gesture = editor.begin({ x: points[0][0], y: points[0][1] });
    gesture.move({ x: points[1][0], y: points[1][1] });
    gesture.cancel();
    assert.deepEqual(dump(editor), original);
    assert.deepEqual(bounds(editor), [0, 0, 2, 2]);
  }
});

test('全体を選んだときは、中を押すと選択をやめる', () => {
  const editor = checkered(4, 2);
  editor.selectAll();
  run(editor, [[1, 1]]);
  assert.equal(editor.selection, null);
  run(editor, [[0, 0], [1, 1]]);
  run(editor, [[1, 1]]);
  assert.deepEqual(bounds(editor), [0, 0, 2, 2]);
});

test('マスクを使わなければ、描くと選択は外れ、取り消すと戻る', () => {
  const editor = checkered(4, 2);
  editor.masksToSelection = false;
  run(editor, [[0, 0], [1, 1]]);
  run(editor, [[3, 0]], { tool: 'pencil' });
  assert.equal(editor.selection, null);
  editor.undo();
  assert.deepEqual(bounds(editor), [0, 0, 2, 2]);
});

test('選択範囲があると、線は中だけに描かれ、選択は残る', () => {
  const editor = new Editor(6, 3);
  run(editor, [[1, 0], [3, 1]], { tool: 'select' });
  run(editor, [[0, 0], [5, 0]]);
  run(editor, [[0, 2], [5, 2]]);
  assert.deepEqual(dump(editor), ['.###..', '......', '......']);
  assert.deepEqual(bounds(editor), [1, 0, 3, 2]);
  run(editor, [[5, 0]], { tool: 'eraser' });
  run(editor, [[3, 1]], { tool: 'eraser' });
  assert.deepEqual(dump(editor), ['.#....', '......', '......']);
  editor.undo();
  assert.deepEqual(dump(editor), ['.###..', '......', '......']);
  editor.undo();
  assert.deepEqual(dump(editor), ['......', '......', '......'], '外に描いただけの操作は段階にならない');
});

test('バケツと置き換えは、選択範囲の外に広がらない', () => {
  const editor = new Editor(5, 2);
  run(editor, [[1, 0], [2, 1]], { tool: 'select' });
  run(editor, [[4, 0]], { tool: 'bucket' });
  assert.deepEqual(dump(editor), ['.....', '.....']);
  run(editor, [[1, 0]], { tool: 'bucket' });
  assert.deepEqual(dump(editor), ['.##..', '.##..']);
  editor.deselect();
  run(editor, [[4, 0]]);
  run(editor, [[1, 0], [2, 0]], { tool: 'select' });
  editor.colors.fore = RED;
  run(editor, [[1, 0]], { tool: 'bucket', replace: true });
  assert.deepEqual(dump(editor), ['.**.#', '.##..']);
});

test('浮いた絵に描いたものは一緒に動き、透明で消すと下の絵が見える', () => {
  const editor = checkered(7, 2);
  editor.penSizes.eraser = { width: 1, height: 1 };
  run(editor, [[0, 0], [1, 1]]);
  run(editor, [[0, 0], [2, 0]], { duplicate: true });
  const floated = dump(editor);
  run(editor, [[0, 0], [6, 0]], { tool: 'pencil' });
  assert.deepEqual(dump(editor), ['#***...', '*#*#...']);
  editor.nudge(-2, 0);
  assert.deepEqual(dump(editor), ['**.....', '*#.....']);
  editor.colors.back = null;
  run(editor, [[0, 0]], { tool: 'eraser' });
  assert.deepEqual(dump(editor), ['#*.....', '*#.....']);
  editor.undo();
  editor.undo();
  editor.undo();
  assert.deepEqual(dump(editor), floated);
});

test('マスクして描くのを中止すると、浮いた絵も元に戻る', () => {
  const editor = checkered(5, 2);
  run(editor, [[0, 0], [1, 1]]);
  run(editor, [[0, 0], [2, 0]]);
  const original = dump(editor);
  const gesture = editor.begin({ x: 2, y: 0 }, { tool: 'pencil' });
  gesture.move({ x: 3, y: 1 });
  gesture.cancel();
  editor.nudge(1, 0);
  editor.nudge(-1, 0);
  assert.deepEqual(dump(editor), original);
});

/** 中央の 2×1 を除いて選ぶ */
function ring() {
  const editor = new Editor(4, 3);
  run(editor, [[1, 1], [2, 1]], { tool: 'select' });
  editor.invertSelection();
  return editor;
}

test('反転すると選んでいない所を選び、もう一度反転すると戻る', () => {
  const editor = ring();
  assert.deepEqual(bounds(editor), [0, 0, 4, 3]);
  assert.deepEqual([...editor.selection.mask], [1, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1, 1]);
  editor.invertSelection();
  assert.deepEqual(bounds(editor), [1, 1, 2, 1]);
  assert.equal(editor.selection.mask, null);
  editor.undo();
  assert.ok(editor.selection.mask);
  editor.selectAll();
  editor.invertSelection();
  assert.equal(editor.selection, null);
});

test('端に接した範囲の反転は、残りの四角になる', () => {
  const editor = new Editor(5, 3);
  run(editor, [[0, 0], [1, 2]], { tool: 'select' });
  editor.invertSelection();
  assert.deepEqual(bounds(editor), [2, 0, 3, 3]);
  assert.equal(editor.selection.mask, null);
});

test('四角でない範囲の外には、線も塗りも出ない', () => {
  const editor = ring();
  run(editor, [[0, 1], [3, 1]]);
  assert.deepEqual(dump(editor), ['....', '#..#', '....']);
  editor.undo();
  run(editor, [[1, 1]], { tool: 'bucket' });
  run(editor, [[1, 1]], { tool: 'bucket', replace: true });
  assert.deepEqual(dump(editor), ['....', '....', '....']);
  run(editor, [[0, 0]], { tool: 'bucket' });
  assert.deepEqual(dump(editor), ['####', '#..#', '####']);
});

test('塗りは、選んでいない所を越えて広がらない', () => {
  const editor = new Editor(5, 1);
  run(editor, [[2, 0], [2, 0]], { tool: 'select' });
  assert.equal(editor.selection, null, '動かさなければ選ばない');
  run(editor, [[2, 0], [3, 0], [2, 0]], { tool: 'select' });
  editor.invertSelection();
  run(editor, [[0, 0]], { tool: 'bucket' });
  assert.deepEqual(dump(editor), ['##...']);
});

test('四角でない範囲も、移動、コピー、削除ができる', () => {
  const editor = ring();
  editor.colors.fore = RED;
  run(editor, [[0, 0]], { tool: 'bucket' });
  editor.colors.fore = BLACK;
  // 穴の中を押すと選択をやめ、選んだ所を押すと動く
  run(editor, [[0, 0], [0, 1]], { tool: 'select' });
  assert.deepEqual(dump(editor), ['....', '****', '*..*']);
  editor.copySelection();
  editor.deleteSelection();
  assert.deepEqual(dump(editor), ['....', '....', '....']);
  editor.paste({ left: 0, top: 0, width: 4, height: 3 });
  assert.deepEqual(dump(editor), ['....', '****', '*..*']);
  // 浮いた絵の穴にも描けない
  run(editor, [[0, 2], [3, 2]], { tool: 'pencil' });
  assert.deepEqual(dump(editor), ['....', '****', '#..#']);
  run(editor, [[1, 2]], { tool: 'select' });
  assert.equal(editor.selection, null);

  const other = ring();
  run(other, [[0, 0]], { tool: 'bucket' });
  other.colors.back = null;
  other.deleteSelection();
  assert.deepEqual(dump(other), ['____', '_.._', '____']);
});

test('画像からはみ出して浮いた絵を反転すると、画像の中だけを調べる', () => {
  const editor = checkered(5, 2);
  run(editor, [[0, 0], [1, 1]]);
  editor.nudge(4, 0);
  const moved = dump(editor);
  editor.invertSelection();
  assert.deepEqual(bounds(editor), [0, 0, 4, 2]);
  assert.equal(editor.selection.floating, null);
  assert.deepEqual(dump(editor), moved);
});

test('範囲の境目は、続く所を1本の線にまとめる', () => {
  assert.equal(outlinePath({ width: 4, height: 3, mask: null }), 'M0 0h4v3h-4z');
  const { selection } = ring();
  assert.equal(
    outlinePath(selection),
    'M0 0h4M1 1h2M1 2h2M0 3h4' + 'M0 0v3M1 1v1M3 1v1M4 0v3',
  );
});

/** 選んだ所を # 、そのほかを . で表す */
function dumpSelection({ bitmap, selection }) {
  return Array.from({ length: bitmap.height }, (_, y) =>
    Array.from({ length: bitmap.width }, (_, x) =>
      selection && isSelected(selection, { x, y }) ? '#' : '.').join(''),
  );
}

test('楕円は囲んだ矩形に内接し、画像の外は切り捨てる', () => {
  const editor = new Editor(6, 5);
  editor.tool = 'select';
  editor.selectShape = 'ellipse';
  run(editor, [[0, 0], [4, 4]]);
  assert.deepEqual(dumpSelection(editor), ['.###..', '#####.', '#####.', '#####.', '.###..']);
  editor.deselect();
  run(editor, [[-2, 0], [2, 4]]);
  assert.deepEqual(dumpSelection(editor), ['##....', '###...', '###...', '###...', '##....']);
  assert.deepEqual(bounds(editor), [0, 0, 3, 5]);
});

test('なげなわは、終わりと始めを結んで、線の上と内側を選ぶ', () => {
  const editor = new Editor(7, 5);
  editor.tool = 'select';
  editor.selectShape = 'lasso';
  run(editor, [[1, 0], [5, 0], [5, 4]]);
  assert.deepEqual(dumpSelection(editor), ['.#####.', '..####.', '...###.', '....##.', '.....#.']);
  assert.equal(editor.lassoPoints, null);
  run(editor, [[0, 4]]);
  assert.equal(editor.selection, null, '動かさなければ、選択をやめるだけになる');
  run(editor, [[-2, 1], [1, 1], [1, 3], [-2, 3]]);
  assert.deepEqual(bounds(editor), [0, 1, 2, 3]);
  const gesture = editor.begin({ x: 6, y: 0 });
  gesture.move({ x: 6, y: 4 });
  gesture.cancel();
  assert.equal(editor.lassoPoints, null);
  assert.deepEqual(bounds(editor), [0, 1, 2, 3]);
});

test('同じ色は、つながった所だけか、離れた所も選ぶ', () => {
  const editor = new Editor(5, 2);
  for (const point of [[0, 0], [0, 1], [1, 1], [3, 0]]) run(editor, [point]);
  editor.tool = 'select';
  editor.selectShape = 'color';
  run(editor, [[0, 0]]);
  assert.deepEqual(dumpSelection(editor), ['#....', '##...']);
  editor.replaceMode = true;
  run(editor, [[3, 0]]);
  assert.deepEqual(dumpSelection(editor), ['...#.', '.....'], 'バケツの設定には影響されない');
  run(editor, [[3, 0]], { replace: true });
  assert.deepEqual(dumpSelection(editor), ['#..#.', '##...'], '選んだ所の中でも選び直せる');
  editor.undo();
  assert.deepEqual(dumpSelection(editor), ['...#.', '.....']);
  run(editor, [[3, 0]]);
  editor.undo();
  assert.deepEqual(dumpSelection(editor), ['#....', '##...'], '同じ所を選び直しても段階にならない');
  run(editor, [[0, 0], [2, 0]]);
  assert.deepEqual(dump(editor), ['..##.', '..##.'], '中からドラッグすると動く');
  run(editor, [[-1, 0]]);
  assert.equal(editor.selection, null);
});

/** 画素を [r, g, b, a] で返す */
const rgba = ({ bitmap }, x, y = 0) =>
  [...bitmap.data.subarray((y * bitmap.width + x) * 4, (y * bitmap.width + x) * 4 + 4)];

function translucentEditor({ blends }) {
  const editor = new Editor(4, 1);
  editor.colors = { fore: RED, back: null };
  run(editor, [[0, 0]], { tool: 'eraser' });
  Object.assign(editor, { alpha: 128, blends });
  return editor;
}

test('半透明の色は、下の色を置き換え、何度塗っても変わらない', () => {
  const editor = translucentEditor({ blends: false });
  for (let i = 0; i < 2; i++) {
    run(editor, [[0, 0], [3, 0]]);
    assert.deepEqual(rgba(editor, 0), [255, 0, 0, 128]);
    assert.deepEqual(rgba(editor, 3), [255, 0, 0, 128]);
  }
});

test('混ぜて塗ると、ドラッグの中では濃くならず、塗り重ねると濃くなる', () => {
  const editor = translucentEditor({ blends: true });
  run(editor, [[0, 0], [3, 0], [0, 0]]);
  assert.deepEqual(rgba(editor, 0), [255, 0, 0, 128]);
  assert.deepEqual(rgba(editor, 3), [255, 127, 127, 255]);
  run(editor, [[0, 0]]);
  assert.deepEqual(rgba(editor, 0), [255, 0, 0, 192]);

  // 半透明どうしは、濃さに応じて色が混ざる
  editor.colors.fore = { r: 0, g: 0, b: 255 };
  run(editor, [[0, 0]]);
  assert.deepEqual(rgba(editor, 0), [109, 0, 146, 224]);

  editor.colors.fore = null;
  run(editor, [[3, 0]]);
  assert.deepEqual(rgba(editor, 3), [0, 0, 0, 0]);
});

test('バケツにも不透明度が効き、選択範囲の外には出ない', () => {
  const editor = new Editor(4, 1);
  Object.assign(editor, { alpha: 128, blends: true });
  run(editor, [[1, 0], [2, 0]], { tool: 'select' });
  run(editor, [[1, 0]], { tool: 'bucket' });
  assert.deepEqual([0, 1, 2, 3].map((x) => rgba(editor, x)[0]), [255, 127, 127, 255]);
  run(editor, [[1, 0]], { tool: 'pencil' });
  assert.deepEqual([0, 1, 2, 3].map((x) => rgba(editor, x)[0]), [255, 63, 127, 255]);
  editor.blends = false;
  run(editor, [[2, 0]], { tool: 'bucket' });
  assert.deepEqual(rgba(editor, 2), [0, 0, 0, 128]);
});

test('スポイトは不透明度も拾い、透明を拾ったときと中止したときは変えない', () => {
  const editor = new Editor(3, 1);
  editor.bitmap.pixels.set([packColor(RED, 94), packColor(null), packColor(BLACK)]);
  editor.alpha = 200;
  const picks = [];
  editor.addEventListener('colorpick', ({ detail }) => picks.push([detail.color, detail.alpha]));
  const gesture = editor.begin({ x: 0, y: 0 }, { tool: 'eyedropper' });
  gesture.move({ x: 1, y: 0 });
  gesture.move({ x: 2, y: 0 });
  gesture.cancel();
  assert.deepEqual(picks, [[RED, 94], [null, 200], [BLACK, 255], [BLACK, 200]]);
  assert.equal(editor.alpha, 200);
});

test('範囲に加えたり、範囲から除いたりできる', () => {
  const editor = new Editor(6, 3);
  editor.tool = 'select';
  run(editor, [[0, 0], [1, 1]], { combine: 'subtract' });
  assert.equal(editor.selection, null);
  run(editor, [[0, 0], [1, 1]], { combine: 'add' });
  run(editor, [[1, 1], [3, 2]], { combine: 'add' });
  assert.deepEqual(dumpSelection(editor), ['##....', '####..', '.###..']);
  run(editor, [[5, 0], [5, 2]], { combine: 'add' });
  assert.deepEqual(dumpSelection(editor), ['##...#', '####.#', '.###.#'], '離れた所も加えられる');
  run(editor, [[1, 0], [2, 1]], { combine: 'subtract' });
  assert.deepEqual(dumpSelection(editor), ['#....#', '#..#.#', '.###.#']);
  editor.undo();
  assert.deepEqual(dumpSelection(editor), ['##...#', '####.#', '.###.#']);
  run(editor, [[0, 0], [5, 2]], { combine: 'subtract' });
  assert.equal(editor.selection, null);
});

test('追加と除外は、どの選び方でも使え、何も変わらなければ段階にならない', () => {
  const editor = checkered(4, 2);
  editor.selectShape = 'color';
  editor.combineMode = 'add';
  run(editor, [[0, 0]]);
  run(editor, [[1, 0]]);
  assert.deepEqual(dumpSelection(editor), ['##..', '....']);
  run(editor, [[0, 0]]);
  run(editor, [[-1, 0]]);
  editor.undo();
  assert.deepEqual(dumpSelection(editor), ['#...', '....']);

  editor.selectShape = 'lasso';
  const gesture = editor.begin({ x: 3, y: 0 });
  gesture.move({ x: 3, y: 1 });
  assert.deepEqual(dumpSelection(editor), ['#...', '....'], 'なぞっている間は、前の範囲が残る');
  gesture.end();
  assert.deepEqual(dumpSelection(editor), ['#..#', '...#']);
});

test('浮いた絵は、範囲が変わるときだけ固定する', () => {
  const editor = checkered(5, 2);
  run(editor, [[0, 0], [1, 1]]);
  editor.nudge(1, 0);
  const moved = dump(editor);
  run(editor, [[4, 0]], { combine: 'add' });
  assert.ok(editor.selection.floating);
  run(editor, [[3, 0], [4, 0]], { combine: 'add' });
  assert.equal(editor.selection.floating, null);
  assert.deepEqual(dumpSelection(editor), ['.####', '.##..']);
  assert.deepEqual(dump(editor), moved);
});

/** 白地の真ん中の 1 ドットだけを選んだもの */
function singleDot(size) {
  const editor = new Editor(size, size);
  const center = (size - 1) / 2;
  editor.selection = selectRect({ left: center, top: center, width: 1, height: 1 }, editor.bitmap);
  return editor;
}

test('範囲を広げると、角を含めれば四角、含めなければ角の取れた形になる', () => {
  const round = singleDot(5);
  assert.ok(round.reshapeSelection('expand', { dots: 2 }));
  assert.deepEqual(dumpSelection(round), ['..#..', '.###.', '#####', '.###.', '..#..']);
  const square = singleDot(5);
  square.reshapeSelection('expand', { dots: 1, corners: true });
  assert.deepEqual(dumpSelection(square), ['.....', '.###.', '.###.', '.###.', '.....']);
  square.undo();
  assert.deepEqual(dumpSelection(square), ['.....', '.....', '..#..', '.....', '.....']);
});

test('狭めると画像の端の側も狭まり、何も残らないときは変えない', () => {
  const editor = new Editor(4, 4);
  editor.selectAll();
  assert.ok(editor.reshapeSelection('shrink'));
  assert.deepEqual(dumpSelection(editor), ['....', '.##.', '.##.', '....']);
  const before = editor.selection;
  assert.equal(editor.reshapeSelection('shrink'), false);
  assert.equal(editor.selection, before);
});

test('縁は選択範囲の外側で、塗っても中の絵は変わらない', () => {
  const editor = singleDot(5);
  run(editor, [[2, 2]], { tool: 'bucket' });
  editor.colors.fore = RED;
  assert.ok(editor.reshapeSelection('border'));
  run(editor, [[2, 1]], { tool: 'bucket', replace: true });
  assert.deepEqual(dump(editor), ['.....', '..*..', '.*#*.', '..*..', '.....']);
  const square = singleDot(3);
  square.reshapeSelection('border', { corners: true });
  assert.deepEqual(dumpSelection(square), ['###', '#.#', '###']);
});

test('画像全体の外側に縁はなく、画像の外は切り捨てる', () => {
  const editor = new Editor(3, 3);
  editor.selectAll();
  assert.equal(editor.reshapeSelection('border'), false);
  assert.equal(editor.reshapeSelection('expand'), false);
  editor.selection = selectRect({ left: 0, top: 0, width: 1, height: 1 }, editor.bitmap);
  editor.reshapeSelection('border');
  assert.deepEqual(dumpSelection(editor), ['.#.', '#..', '...']);
});

test('浮いた絵の範囲を広げると、その場所に固定する', () => {
  const editor = checkered(5, 2);
  run(editor, [[0, 0], [1, 1]]);
  editor.nudge(1, 0);
  const moved = dump(editor);
  editor.reshapeSelection('expand');
  assert.equal(editor.selection.floating, null);
  assert.deepEqual(dumpSelection(editor), ['####.', '####.']);
  assert.deepEqual(dump(editor), moved);
});

test('塗りつぶしは選んだ所だけを塗り、選んでいなければ全体を塗る', () => {
  const editor = new Editor(3, 1);
  editor.masksToSelection = false;
  run(editor, [[0, 0], [1, 0]], { tool: 'select' });
  editor.fill();
  assert.deepEqual(dump(editor), ['##.']);
  assert.equal(editor.selection.width, 2);
  editor.deselect();
  editor.fill();
  assert.deepEqual(dump(editor), ['###']);
  editor.undo();
  assert.deepEqual(dump(editor), ['##.']);
});

test('浮いた絵の塗りつぶしは、浮いたまま塗り、下の絵を変えない', () => {
  const editor = new Editor(4, 1);
  run(editor, [[0, 0], [1, 0]], { tool: 'select' });
  editor.nudge(1, 0);
  editor.fill();
  assert.deepEqual(dump(editor), ['.##.']);
  editor.nudge(1, 0);
  assert.deepEqual(dump(editor), ['..##']);
});

test('塗りつぶしとふちどりに不透明度が効く', () => {
  const editor = new Editor(3, 1);
  editor.alpha = 128;
  editor.selection = selectRect({ left: 1, top: 0, width: 1, height: 1 }, editor.bitmap);
  editor.fill();
  assert.deepEqual(rgba(editor, 1), [0, 0, 0, 128]);
  editor.blends = true;
  editor.outlineSelection();
  assert.equal(rgba(editor, 0)[3], 255);
  assert.deepEqual(rgba(editor, 1), [0, 0, 0, 128]);
});

test('ふちどりは外側だけを塗り、塗った所まで選ぶので、重ねてふちどれる', () => {
  const editor = singleDot(5);
  assert.ok(editor.outlineSelection());
  assert.deepEqual(dump(editor), ['.....', '..#..', '.#.#.', '..#..', '.....']);
  editor.colors.fore = RED;
  editor.outlineSelection();
  assert.deepEqual(dump(editor), ['..*..', '.*#*.', '*#.#*', '.*#*.', '..*..']);
  editor.undo();
  assert.deepEqual(dumpSelection(editor), ['.....', '..#..', '.###.', '..#..', '.....']);
  editor.selectAll();
  assert.equal(editor.outlineSelection(), false);
});

/** 白地に、真ん中が白い輪を描いたもの */
function ringPicture() {
  const editor = new Editor(7, 5);
  run(editor, [[2, 1], [4, 1], [4, 3], [2, 3], [2, 1]]);
  return editor;
}

test('白を除いて囲むと、外側の白だけが除かれ、内側の白は残る', () => {
  const editor = ringPicture();
  const gesture = editor.begin({ x: 0, y: 0 }, { tool: 'select', trim: true });
  gesture.move({ x: 6, y: 4 });
  assert.equal(editor.selection.width, 7, '囲んでいる間は囲んだ形のまま');
  gesture.end();
  assert.deepEqual(dumpSelection(editor), ['.......', '..###..', '..###..', '..###..', '.......']);
  editor.undo();
  assert.equal(editor.selection, null);
});

test('白を除く選択は、透明も除き、白だけなら選択なしになり、どの囲み方でも使える', () => {
  const editor = ringPicture();
  editor.colors.back = null;
  run(editor, [[0, 0], [0, 4]], { tool: 'eraser' });
  editor.trimsBlank = true;
  const trimmed = ['.......', '..###..', '..###..', '..###..', '.......'];
  for (const shape of ['rect', 'lasso']) {
    editor.selectShape = shape;
    run(editor, [[0, 0], [6, 0], [6, 4], [0, 4], [0, 0], [6, 4]].slice(shape === 'rect' ? 4 : 0), { tool: 'select' });
    assert.deepEqual(dumpSelection(editor), trimmed, shape);
    editor.deselect();
  }
  editor.selectShape = 'rect';
  run(editor, [[5, 0], [6, 4]], { tool: 'select' });
  assert.equal(editor.selection, null);
  run(editor, [[2, 0], [2, 4]], { tool: 'select' });
  run(editor, [[4, 0], [5, 4]], { tool: 'select', combine: 'add' });
  assert.deepEqual(dumpSelection(editor), ['.......', '..#.#..', '..#.#..', '..#.#..', '.......']);
});

test('自動選択は直前に描いた所を選び、動かすと描く前の絵が元のまま残る', () => {
  const editor = new Editor(4, 2);
  run(editor, [[0, 0], [3, 0]]);
  editor.colors.fore = RED;
  run(editor, [[1, 0], [1, 1]]);
  const painted = dump(editor);
  assert.equal(editor.autoSelect(), 'painted');
  assert.deepEqual(dumpSelection(editor), ['.#..', '.#..']);
  assert.deepEqual(dump(editor), painted);
  editor.nudge(1, 0);
  assert.deepEqual(dump(editor), ['##*#', '..*.']);
  editor.undo();
  editor.undo();
  assert.equal(editor.selection, null);
  assert.equal(editor.autoSelect(), 'painted', '取り消して描いた直後に戻ると、また選べる');
});

test('自動選択は、同じ色の上に描いた所も含め、バケツと、選択範囲の中に描いた所も選ぶ', () => {
  const editor = new Editor(4, 1);
  run(editor, [[1, 0], [1, 0]]);
  editor.penSizes.pencil = { width: 1, height: 2 };
  run(editor, [[0, 0], [2, 0]]);
  editor.autoSelect();
  assert.deepEqual(dumpSelection(editor), ['###.']);
  editor.load({ width: 4, height: 1, data: new Uint8ClampedArray(16).fill(255) });
  editor.selection = selectRect({ left: 1, top: 0, width: 2, height: 1 }, editor.bitmap);
  run(editor, [[1, 0]], { tool: 'bucket' });
  editor.deselect();
  editor.undo();
  editor.autoSelect();
  assert.deepEqual(dumpSelection(editor), ['.##.']);
});

test('自動選択は、透明に消した所を選んでも絵を変えない', () => {
  const editor = new Editor(3, 1);
  editor.fill();
  editor.colors.back = null;
  run(editor, [[1, 0]], { tool: 'eraser' });
  const before = dump(editor);
  editor.autoSelect();
  assert.deepEqual(dump(editor), before);
  assert.equal(editor.selection.floating, null);
});

test('描いた直後でなければ、自動選択は外側の白を除き、白だけなら変えない', () => {
  const editor = ringPicture();
  editor.selectAll();
  assert.equal(editor.autoSelect(), 'trimmed');
  assert.deepEqual(dumpSelection(editor), ['.......', '..###..', '..###..', '..###..', '.......']);
  const { selection } = editor;
  assert.equal(editor.autoSelect(), 'trimmed');
  assert.equal(editor.selection, selection);
  assert.equal(new Editor(2, 2).autoSelect(), null);
});

test('選んだ所だけの画像は、囲む矩形の大きさで、外は透明になり、見えているレイヤーを重ねる', () => {
  const editor = ringPicture();
  editor.selectShape = 'ellipse';
  editor.addLayer();
  editor.colors.fore = RED;
  run(editor, [[3, 2]]);
  run(editor, [[2, 1], [4, 3]], { tool: 'select', trim: false });
  editor.selection = { ...editor.selection, left: 1, top: 1, width: 3, height: 2, mask: Uint8Array.of(0, 1, 1, 0, 1, 1) };
  const image = editor.cropSelected();
  assert.deepEqual([image.width, image.height], [3, 2]);
  assert.deepEqual(dump({ bitmap: image }), ['_##', '_#*']);
  editor.deselect();
  assert.equal(editor.cropSelected(), null);
});
