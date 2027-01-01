import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bitmap, packColor, unpackColor } from '../src/bitmap.js';
import { Editor } from '../src/editor.js';
import { ColorState } from '../src/palette/color-state.js';
import { rotatePicture } from '../src/transform.js';

const WHITE = { r: 255, g: 255, b: 255 };

/** 文字ごとに違う色の絵。'.' は白、'_' は透明 */
const colorOf = (char) =>
  ({ '.': WHITE, _: null })[char] ?? { r: char.charCodeAt(0), g: 100, b: 100 };

function editorWith(rows) {
  const editor = new Editor();
  editor.load(bitmapOf(rows));
  return editor;
}

function bitmapOf(rows) {
  const bitmap = new Bitmap(rows[0].length, rows.length);
  bitmap.pixels.set([...rows.join('')].map((char) => packColor(colorOf(char))));
  return bitmap;
}

const dump = ({ width, height, pixels }) =>
  Array.from({ length: height }, (_, y) => Array.from(pixels.subarray(y * width, (y + 1) * width), (pixel) => {
    const color = unpackColor(pixel);
    if (!color) return '_';
    return color.r === 255 ? '.' : String.fromCharCode(color.r);
  }).join(''));

function select(editor, [x0, y0], [x1, y1], shape = 'rect') {
  editor.selectShape = shape;
  const gesture = editor.begin({ x: x0, y: y0 }, { tool: 'select' });
  gesture.move({ x: x1, y: y1 });
  gesture.end();
}

test('選んでいなければ、選んでいるレイヤーの全体を反転する', () => {
  const editor = editorWith(['ab_', 'cd.']);
  editor.addLayer();
  editor.selectLayer(editor.layers[0].id);
  editor.flip();
  assert.deepEqual(dump(editor.bitmap), ['_ba', '.dc']);
  editor.flip({ vertical: true });
  assert.deepEqual(dump(editor.bitmap), ['.dc', '_ba']);
  assert.equal(editor.selection, null);
  editor.undo();
  editor.undo();
  assert.deepEqual(dump(editor.bitmap), ['ab_', 'cd.']);
});

test('四角い範囲の反転は中だけを入れ替え、透明な所を背景色にしない', () => {
  const editor = editorWith(['a_cX', 'defY']);
  select(editor, [0, 0], [2, 1]);
  editor.flip();
  assert.deepEqual(dump(editor.bitmap), ['c_aX', 'fedY']);
  assert.equal(editor.selection.floating, null);
});

test('形が変わる範囲の反転は、範囲も反転して浮かせる', () => {
  const editor = editorWith(['aab', 'abb']);
  editor.selectShape = 'color';
  editor.begin({ x: 0, y: 0 }, { tool: 'select' }).end();
  editor.flip();
  assert.deepEqual(dump(editor.bitmap), ['aab', '.ab']);
  assert.deepEqual([...editor.selection.mask], [1, 1, 0, 1]);
  editor.flip();
  assert.deepEqual(dump(editor.bitmap), ['aab', 'abb']);
});

test('画像全体の回転は、全部のレイヤーと画像の縦横を回し、取り消せる', () => {
  const editor = editorWith(['abc', 'def']);
  editor.addLayer();
  select(editor, [0, 0], [1, 0]);
  let resized = 0;
  editor.addEventListener('resize', () => { resized += 1; });
  editor.rotateImage(90);
  assert.deepEqual(dump(editor.layers[0].bitmap), ['da', 'eb', 'fc']);
  assert.deepEqual([editor.bitmap.width, editor.bitmap.height, resized, editor.selection], [2, 3, 1, null]);
  editor.rotateImage(180);
  assert.deepEqual(dump(editor.layers[0].bitmap), ['cf', 'be', 'ad']);
  editor.rotateImage(-270);
  assert.deepEqual(dump(editor.layers[0].bitmap), ['abc', 'def']);
  editor.undo();
  editor.undo();
  editor.undo();
  assert.deepEqual(dump(editor.layers[0].bitmap), ['abc', 'def']);
});

test('画像全体の反転は、隠れたレイヤーも反転する', () => {
  const editor = editorWith(['ab', 'cd']);
  editor.updateLayer(editor.activeLayer.id, { visible: false });
  editor.addLayer();
  editor.bitmap.pixels.set(bitmapOf(['e_', '__']).pixels);
  editor.flipImage();
  assert.deepEqual(editor.layers.map(({ bitmap }) => dump(bitmap)), [['ba', 'dc'], ['_e', '__']]);
  editor.flipImage({ vertical: true });
  assert.deepEqual(editor.layers.map(({ bitmap }) => dump(bitmap)), [['dc', 'ba'], ['__', '_e']]);
});

test('選ばずに回すと今のレイヤーだけが回り、形が変わらなければ選ばないままにする', () => {
  const editor = editorWith(['ab', 'cd']);
  editor.duplicateLayer();
  editor.rotate(90);
  assert.deepEqual(editor.layers.map(({ bitmap }) => dump(bitmap)), [['ab', 'cd'], ['ca', 'db']]);
  assert.equal(editor.selection, null);
});

test('縦横の違うレイヤーを 90 度回すと、はみ出した所は浮いている間は残る', () => {
  const editor = editorWith(['abcd', 'efgh']);
  editor.rotate(90);
  assert.deepEqual(dump(editor.bitmap), ['.fb.', '.gc.']);
  assert.equal(editor.hidesFloating, true);
  editor.nudge(0, 1);
  assert.deepEqual(dump(editor.bitmap), ['.ea.', '.fb.']);
  editor.nudge(0, -1);
  editor.rotate(-90);
  assert.deepEqual(dump(editor.bitmap), ['abcd', 'efgh']);
  assert.equal(editor.hidesFloating, false);
});

test('選んだ絵は中心の周りに回り、2 回で上下左右が逆になり、4 回で元に戻る', () => {
  const rows = ['.....', '.abc.', '.def.', '.....', '.....'];
  const editor = editorWith(rows);
  select(editor, [1, 1], [3, 2]);
  editor.rotate(90);
  assert.deepEqual(dump(editor.bitmap), ['.....', '.da..', '.eb..', '.fc..', '.....']);
  editor.rotate(90);
  assert.deepEqual(dump(editor.bitmap), ['.....', '.fed.', '.cba.', '.....', '.....']);
  editor.nudge(0, 1);
  editor.nudge(0, -1);
  editor.rotate(-90);
  editor.nudge(1, 0);
  editor.nudge(-1, 0);
  editor.rotate(-90);
  assert.deepEqual(dump(editor.bitmap), rows);
});

test('続けて回すと、回す前の絵から作り直す', () => {
  const rows = ['.......', '.abcde.', '.fghij.', '.klmno.', '.pqrst.', '.uvwxy.', '.......'];
  const editor = editorWith(rows);
  select(editor, [1, 1], [5, 5]);
  editor.rotate(30);
  const once = dump(editor.bitmap);
  editor.rotate(30);
  editor.rotate(30);
  assert.deepEqual(dump(editor.bitmap).slice(1, 3), ['.upkfa.', '.vqlgb.']);
  editor.rotate(-60);
  assert.deepEqual(dump(editor.bitmap), once);
  editor.rotate(-30);
  assert.deepEqual(dump(editor.bitmap), rows);
});

test('レイヤーを替えたあとの回転は、前の回転の続きにしない', () => {
  const editor = editorWith(['ab', 'cd']);
  editor.addLayer();
  editor.deselect();
  editor.selectAll();
  editor.selectLayer(editor.layers[0].id);
  editor.rotate(90);
  editor.selectLayer(editor.layers[1].id);
  editor.rotate(90);
  assert.deepEqual(dump(editor.layers[0].bitmap), ['ca', 'db']);
  assert.deepEqual(dump(editor.layers[1].bitmap), ['__', '__']);
});

test('どの角度でも、元にない色を作らず、広さもほぼ変わらない', () => {
  const pixels = Uint32Array.from({ length: 20 * 10 }, (_, i) => i + 1);
  for (let angle = 1; angle < 360; angle += 7) {
    const { mask, pixels: rotated } = rotatePicture({ left: 0, top: 0, width: 20, height: 10, mask: null, pixels }, angle);
    const shown = rotated.filter((_, i) => mask === null || mask[i]);
    assert.ok(shown.every((pixel) => pixel >= 1 && pixel <= 200));
    assert.ok(Math.abs(shown.length - 200) <= 20, `${angle} 度で ${shown.length} ドット`);
  }
});

test('選ばずに斜めに回すと、画像の大きさを変えずに、回した絵を選ぶ', () => {
  const editor = editorWith(Array(9).fill('aaaaaaaaa'));
  editor.rotate(45);
  assert.equal(editor.bitmap.width, 9);
  assert.equal(dump(editor.bitmap)[0][0], '.');
  assert.ok(editor.selection.floating && editor.selection.mask);
  editor.undo();
  assert.equal(editor.selection, null);
});

test('明るさは選んだ所だけが変わり、不透明度と透明は変わらない', () => {
  const editor = editorWith(['___']);
  const [solid, translucent] = [packColor({ r: 250, g: 100, b: 0 }), packColor({ r: 250, g: 100, b: 0 }, 128)];
  editor.bitmap.pixels.set([translucent, packColor(null), solid]);
  select(editor, [0, 0], [1, 0]);
  assert.equal(editor.shade(1), true);
  assert.deepEqual([...editor.bitmap.pixels], [packColor({ r: 255, g: 134, b: 34 }, 128), packColor(null), solid]);
  editor.deselect();
  editor.shade(-1);
  assert.equal(editor.bitmap.pixels[2], packColor({ r: 216, g: 66, b: 0 }));
  const white = editorWith(['..']);
  assert.equal(white.shade(1), false);
  assert.equal(white.canUndo, false);
});

test('隠れているレイヤーは変えない', () => {
  const editor = editorWith(['ab']);
  editor.updateLayer(editor.activeLayer.id, { visible: false });
  assert.deepEqual([editor.flip(), editor.shade(-1), editor.rotate(45)], [false, false, false]);
  assert.deepEqual(dump(editor.bitmap), ['ab']);
});

test('ブレンドパレットの隣の色が、明るさの 1 段階になる', () => {
  const { blend: { tones } } = new ColorState({ fore: { r: 100, g: 100, b: 100 } });
  assert.deepEqual([tones[1].r, tones[3].r], [134, 66]);
});
