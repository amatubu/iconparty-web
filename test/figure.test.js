import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alphaOf, packColor } from '../src/bitmap.js';
import { Editor } from '../src/editor.js';
import { FIGURE_KINDS, figureMarks } from '../src/figure.js';

const draw = (kind, width, height, dots, mask) => {
  const marks = figureMarks(kind, { width, height, dots, mask });
  return Array.from({ length: height }, (_, y) =>
    Array.from(marks.subarray(y * width, (y + 1) * width), (mark) => (mark ? '#' : '.')).join(''));
};

const dump = ({ bitmap }) => Array.from({ length: bitmap.height }, (_, y) =>
  Array.from({ length: bitmap.width }, (_, x) =>
    ({ [packColor({ r: 0, g: 0, b: 0 })]: '#', [packColor(null)]: '_' })[bitmap.get(x, y)] ?? '.').join(''));

function select(editor, from, to, shape = 'rect') {
  editor.selectShape = shape;
  const gesture = editor.begin(from, { tool: 'select' });
  gesture.move(to);
  gesture.end();
}

test('枠線は矩形の内側に、選んだ太さで描く', () => {
  assert.deepEqual(draw('edge', 6, 5, 2), ['######', '######', '##..##', '######', '######']);
});

test('枠線は四角でない範囲の形に沿う', () => {
  const mask = Uint8Array.from([0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 0]);
  assert.deepEqual(draw('edge', 5, 5, 1, mask), ['.###.', '#...#', '#...#', '#...#', '.###.']);
});

test('三角形、ひし形、対角線', () => {
  assert.deepEqual(draw('triangle', 7, 4, 1), ['...#...', '..#.#..', '.#...#.', '#######']);
  assert.deepEqual(draw('invertedTriangle', 7, 4, 1), ['#######', '.#...#.', '..#.#..', '...#...']);
  assert.deepEqual(draw('diamond', 6, 5, 1), ['..##..', '.#..#.', '#....#', '.#..#.', '..##..']);
  assert.deepEqual(draw('fallingDiagonal', 4, 4, 2), ['##..', '###.', '.###', '..##']);
  assert.deepEqual(draw('risingDiagonal', 3, 3, 1), ['..#', '.#.', '#..']);
});

test('どの図形も矩形の四辺に届き、だ円、三角形、ひし形は左右対称になる', () => {
  for (const kind of FIGURE_KINDS) {
    for (const [width, height] of [[1, 1], [2, 5], [9, 4], [16, 16], [31, 20]]) {
      for (const dots of [1, 2, 3, 40]) {
        const rows = draw(kind, width, height, dots);
        const name = `${kind} ${width}×${height} 太さ${dots}`;
        assert.ok(rows[0].includes('#') && rows.at(-1).includes('#'), name);
        assert.ok(rows.some((row) => row[0] === '#') && rows.some((row) => row.at(-1) === '#'), name);
        if (kind.endsWith('Diagonal')) continue;
        for (const row of rows) assert.equal(row, [...row].reverse().join(''), name);
      }
    }
  }
});

test('図形は選んだ範囲の中だけに描き、1 回で取り消せる', () => {
  const editor = new Editor(6, 5);
  select(editor, { x: 1, y: 1 }, { x: 4, y: 3 });
  const { selection } = editor;
  assert.equal(editor.drawFigure('edge'), true);
  assert.deepEqual(dump(editor), ['......', '.####.', '.#..#.', '.####.', '......']);
  assert.equal(editor.selection, selection);
  editor.undo();
  assert.ok(dump(editor).every((row) => row === '......'));
});

test('マスクを使わない設定でも、図形は選んだ形の外に出ない', () => {
  const editor = new Editor(5, 5);
  editor.masksToSelection = false;
  select(editor, { x: 0, y: 0 }, { x: 4, y: 4 }, 'ellipse');
  editor.drawFigure('fallingDiagonal');
  assert.deepEqual(dump(editor), ['.....', '.#...', '..#..', '...#.', '.....']);
});

test('選んでいなければ絵の全体に描き、線の重なる所も濃くならない', () => {
  const editor = new Editor(5, 5);
  editor.alpha = 128;
  editor.blends = true;
  editor.addLayer();
  editor.drawFigure('diamond', { dots: 2 });
  const alphas = new Set([...editor.bitmap.pixels].map(alphaOf));
  assert.deepEqual([...alphas].sort(), [0, 128]);
  assert.equal(editor.selection, null);
});

test('浮いた絵に描いた図形は、絵と一緒に動く', () => {
  const editor = new Editor(6, 3);
  select(editor, { x: 0, y: 0 }, { x: 2, y: 2 });
  editor.nudge(1, 0);
  editor.drawFigure('edge');
  editor.nudge(2, 0);
  assert.deepEqual(dump(editor), ['...###', '...#.#', '...###']);
});

test('隠れたレイヤーには図形を描かない', () => {
  const editor = new Editor(3, 3);
  editor.updateLayer(editor.activeLayer.id, { visible: false });
  assert.equal(editor.drawFigure('edge'), false);
  assert.ok(dump(editor).every((row) => row === '...'));
});
