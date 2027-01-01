import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packColor } from '../src/bitmap.js';
import { Editor } from '../src/editor.js';
import {
  BUILT_IN_SHAPES, createShape, decodeShapes, encodeShapes, placeOnGrid, readShapes, repeatLine,
} from '../src/repeat.js';
import { selectRect } from '../src/selection.js';

const DOT = { width: 1, height: 1 };
const [, SLOPE, , , DOTTED] = BUILT_IN_SHAPES.map(({ shape }) => shape);

function draw(editor, points, options) {
  const [first, ...rest] = points.map(([x, y]) => ({ x, y }));
  const gesture = editor.begin(first, options);
  for (const point of rest) gesture.move(point);
  gesture.end();
}

const dump = ({ bitmap }) => Array.from({ length: bitmap.height }, (_, y) =>
  Array.from({ length: bitmap.width }, (_, x) =>
    (bitmap.get(x, y) === packColor({ r: 0, g: 0, b: 0 }) ? '#' : '.')).join(''));

function editorWith(shape, width = 8, height = 4) {
  const editor = new Editor(width, height);
  editor.repeatShape = shape;
  return editor;
}

test('8 つの向きのうち、動かした方向にいちばん近い向きで続く', () => {
  for (const [x, y] of [[8, 4], [-8, 4], [8, -4], [-8, -4], [4, 8], [-4, 8], [4, -8], [-4, -8]]) {
    const { next, step } = repeatLine(SLOPE, { x: 0, y: 0 }, { x, y }, DOT);
    assert.deepEqual(step, { x: x / 4, y: y / 4 });
    assert.deepEqual(next, { x: step.x * 5, y: step.y * 5 });
  }
});

test('動かしている間は描き直し、1 回のドラッグが取り消しの 1 段階になる', () => {
  const editor = editorWith(SLOPE);
  draw(editor, [[0, 0], [0, 3], [4, 2]]);
  assert.deepEqual(dump(editor), ['##......', '..##....', '....##..', '........']);
  editor.undo();
  assert.deepEqual(dump(editor), Array(4).fill('........'));
  assert.equal(editor.canUndo, false);
});

test('ペンの大きさだけ、点の間も広がる', () => {
  const editor = editorWith(DOTTED, 10, 2);
  editor.penSizes.pencil = { width: 2, height: 2 };
  draw(editor, [[1, 1], [9, 1]]);
  assert.deepEqual(dump(editor), ['##..##..##', '##..##..##']);
});

test('線の端と同じ色の点から始めても消えず、Shift + クリックで前の線から続く', () => {
  const editor = editorWith(SLOPE);
  draw(editor, [[0, 0]]);
  draw(editor, [[1, 0]]);
  assert.equal(dump(editor)[0], '###.....');
  draw(editor, [[7, 3]], { constrain: true });
  assert.deepEqual(dump(editor), ['###.....', '...##...', '.....##.', '.......#']);
});

test('消しゴムでもくり返し、選んだ範囲の外には描かない', () => {
  const editor = editorWith(DOTTED, 8, 1);
  editor.fill();
  editor.penSizes.eraser = { ...DOT };
  draw(editor, [[0, 0], [7, 0]], { tool: 'eraser' });
  assert.deepEqual(dump(editor), ['.#.#.#.#']);

  const masked = editorWith(DOTTED, 8, 1);
  masked.selection = selectRect({ left: 2, top: 0, width: 3, height: 1 }, masked.bitmap);
  draw(masked, [[0, 0], [7, 0]]);
  assert.deepEqual(dump(masked), ['..#.#...']);
});

test('キーで動かして打ち、形を続ける。取り消すと点の位置も戻る', () => {
  const editor = editorWith(SLOPE);
  editor.dotPoint = { x: 0, y: 3 };
  editor.moveDot(0, 1);
  assert.deepEqual(editor.dotPoint, { x: 0, y: 3 }, '画像の外には出ない');
  editor.moveDot(0, -1);
  editor.moveDot(0, -1);
  editor.moveDot(0, 1);
  editor.moveDot(0, -1);
  editor.moveDot(1, 0);
  editor.moveDot(0, 1);
  editor.moveDot(0, 1);
  editor.moveDot(0, -1);
  editor.moveDot(1, 0);
  assert.deepEqual(editor.dotPoint, { x: 2, y: 2 });
  editor.strokeDot();
  assert.deepEqual(editor.dotPoint, { x: 2, y: 2 });
  editor.repeatDot();
  editor.repeatDot();
  assert.deepEqual(dump(editor), ['........', '....##..', '..##....', '........']);
  assert.deepEqual(editor.dotPoint, { x: 6, y: 0 });
  editor.undo();
  assert.deepEqual(editor.dotPoint, { x: 4, y: 1 });
  editor.redo();
  assert.deepEqual(editor.dotPoint, { x: 6, y: 0 });
});

test('キーで打つとき、形があっても 1 点だけ打ち、同じ色の点は消す', () => {
  const editor = editorWith(SLOPE);
  editor.dotPoint = { x: 1, y: 1 };
  editor.strokeDot();
  assert.equal(dump(editor)[1], '.#......');
  editor.strokeDot();
  assert.equal(dump(editor)[1], '........');
});

test('マス目の点から、左端の点をもとにした形を作る', () => {
  const at = (x, y) => ({ x, y });
  const shape = createShape([at(3, 1), at(2, 3)], at(5, 3));
  assert.deepEqual(shape, { dots: [at(0, 0), at(1, -2)], next: at(3, 0) });
  assert.deepEqual(placeOnGrid(shape), { dots: [at(0, 2), at(1, 0)], next: at(3, 2) });
  assert.equal(createShape([], at(1, 1)), null);
  assert.equal(createShape([at(2, 2)], at(2, 2)), null);
});

test('形の一覧をファイルにして読み戻し、使えない値は省く', () => {
  const shapes = [SLOPE, DOTTED];
  assert.deepEqual(decodeShapes(encodeShapes(shapes)), shapes);
  assert.equal(decodeShapes(new TextEncoder().encode('{"shapes":[]}')), null);
  assert.equal(decodeShapes(new Uint8Array([0x89, 0x50])), null);
  const bad = [null, {}, { dots: [], next: { x: 1, y: 0 } }, { dots: [{ x: 0, y: 0 }], next: { x: 99, y: 0 } },
    { dots: [{ x: 0.5, y: 0 }], next: { x: 1, y: 0 } }, { dots: [{ x: 0, y: 0 }], next: { x: 0, y: 0 } }];
  assert.deepEqual(readShapes([...bad, SLOPE, SLOPE]), [SLOPE]);
  assert.deepEqual(readShapes(undefined), []);
});
