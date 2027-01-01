import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { alphaOf, packColor } from '../src/bitmap.js';
import { Editor } from '../src/editor.js';
import { SOLID, isSolid, parsePattern } from '../src/patterns.js';

const BLACK = { r: 0, g: 0, b: 0 };
const WHITE = { r: 255, g: 255, b: 255 };
const RED = { r: 255, g: 0, b: 0 };
const CHECKER = parsePattern('aa55aa55aa55aa55');
/** 縦の線が 4 ドットごとに入る */
const STRIPES = parsePattern('8888888888888888');

const dump = ({ bitmap }) => {
  const symbols = { [packColor(WHITE)]: '.', [packColor(BLACK)]: '#', [packColor(RED)]: 'r', [packColor(null)]: '_' };
  return Array.from({ length: bitmap.height }, (_, y) =>
    Array.from({ length: bitmap.width }, (_, x) => symbols[bitmap.get(x, y)] ?? '*').join(''));
};

function pour(editor, x, y, options) {
  editor.begin({ x, y }, { tool: 'bucket', ...options }).end();
}

function select(editor, from, to) {
  const gesture = editor.begin(from, { tool: 'select' });
  gesture.move(to);
  gesture.end();
}

test('素材の模様はどちらの種類も読め、前景色だけの模様を含む', async () => {
  const { fill, fillHyperCard } = JSON.parse(await readFile(new URL('../assets/patterns.json', import.meta.url)));
  for (const [{ patterns }, count] of [[fill, 24], [fillHyperCard, 40]]) {
    assert.equal(patterns.length, count);
    assert.ok(patterns.map(parsePattern).every((pattern) => pattern.length === 8));
    assert.ok(patterns.map(parsePattern).some(isSolid));
  }
  assert.ok(isSolid(SOLID));
});

test('バケツは前景色と背景色の模様で塗り、線を越えない', () => {
  const editor = new Editor(6, 3);
  const line = editor.begin({ x: 4, y: 0 });
  line.move({ x: 4, y: 2 });
  line.end();
  editor.pattern = CHECKER;
  editor.colors = { fore: BLACK, back: RED };
  pour(editor, 0, 0);
  assert.deepEqual(dump(editor), ['#r#r#.', 'r#r##.', '#r#r#.']);
  editor.undo();
  assert.deepEqual(dump(editor), ['....#.', '....#.', '....#.']);
});

test('置き換えでは、離れた同じ色の所も模様で塗る', () => {
  const editor = new Editor(5, 1);
  editor.begin({ x: 2, y: 0 }).end();
  editor.pattern = CHECKER;
  editor.colors = { fore: RED, back: null };
  pour(editor, 0, 0, { replace: true });
  assert.deepEqual(dump(editor), ['r_#_r']);
});

test('模様の位置は画像にそろい、別々に塗ってもつながる', () => {
  const editor = new Editor(8, 2);
  editor.pattern = STRIPES;
  select(editor, { x: 1, y: 0 }, { x: 5, y: 1 });
  pour(editor, 2, 0);
  assert.deepEqual(dump(editor), ['....#...', '....#...']);
  editor.invertSelection();
  editor.fill();
  assert.deepEqual(dump(editor), ['#...#...', '#...#...']);
});

test('不透明度は模様の両方の色に効き、混ぜるときは下の色に重ねる', () => {
  const editor = new Editor(2, 1);
  editor.pattern = CHECKER;
  editor.alpha = 128;
  pour(editor, 0, 0);
  assert.deepEqual([...editor.bitmap.pixels].map(alphaOf), [128, 128]);
  editor.undo();
  editor.blends = true;
  pour(editor, 0, 0);
  assert.equal(editor.bitmap.get(0, 0), packColor({ r: 127, g: 127, b: 127 }));
  assert.equal(editor.bitmap.get(1, 0), packColor(WHITE));
});
