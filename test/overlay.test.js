import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Bitmap, packColor } from '../src/bitmap.js';
import { Editor } from '../src/editor.js';
import { isSamePicture } from '../src/system-clipboard.js';

const BLACK = packColor({ r: 0, g: 0, b: 0 });
const WHITE = packColor({ r: 255, g: 255, b: 255 });
const RED = packColor({ r: 255, g: 0, b: 0 });
const NONE = packColor(null);

function bitmapOf(width, pixels) {
  const bitmap = new Bitmap(width, pixels.length / width);
  bitmap.pixels.set(pixels);
  return bitmap;
}

const pixelsOf = (editor) => [...editor.bitmap.pixels];

/** 赤い 4×1 の絵の左端に、黒と白の絵を貼る */
function pasted() {
  const editor = new Editor();
  editor.load(bitmapOf(4, [RED, RED, RED, RED]));
  const visible = { left: 0, top: 0, width: 2, height: 1 };
  editor.paste(visible, bitmapOf(2, [BLACK, WHITE]));
  return editor;
}

test('「透明」では白い所に下の絵が見え、「不透明」に戻せる', () => {
  const editor = pasted();
  assert.deepEqual(pixelsOf(editor), [BLACK, WHITE, RED, RED]);
  editor.setOverlay({ clearsWhite: true });
  assert.deepEqual(pixelsOf(editor), [BLACK, RED, RED, RED]);
  editor.nudge(1, 0);
  assert.deepEqual(pixelsOf(editor), [RED, BLACK, RED, RED]);
  editor.setOverlay({ clearsWhite: false });
  assert.deepEqual(pixelsOf(editor), [RED, BLACK, WHITE, RED]);
  editor.undo();
  assert.deepEqual(pixelsOf(editor), [RED, BLACK, RED, RED]);
  assert.equal(editor.overlay.clearsWhite, true);
});

test('「ブレンド」は下の絵と半分ずつ混ぜ、動かしても重ならない。「透明」と一緒に使える', () => {
  const editor = pasted();
  editor.setOverlay({ blends: true });
  const half = packColor({ r: 127, g: 0, b: 0 });
  const pink = packColor({ r: 255, g: 128, b: 128 });
  assert.deepEqual(pixelsOf(editor), [half, pink, RED, RED]);
  editor.nudge(1, 0);
  editor.nudge(-1, 0);
  assert.deepEqual(pixelsOf(editor), [half, pink, RED, RED]);
  editor.setOverlay({ clearsWhite: true });
  assert.deepEqual(pixelsOf(editor), [half, RED, RED, RED]);
  editor.flip();
  assert.deepEqual(pixelsOf(editor), [RED, half, RED, RED]);
  assert.deepEqual(editor.overlay, { clearsWhite: true, blends: true });
});

test('選択をやめると見えているとおりに固定し、次に選んだ絵は不透明に戻る', () => {
  const editor = pasted();
  editor.setOverlay({ clearsWhite: true });
  editor.deselect();
  assert.deepEqual(pixelsOf(editor), [BLACK, RED, RED, RED]);
  editor.selectAll();
  assert.deepEqual(editor.overlay, { clearsWhite: false, blends: false });
});

test('浮いていない絵の重ね方は、動かしたときから効く', () => {
  const editor = new Editor();
  editor.load(bitmapOf(4, [BLACK, WHITE, RED, RED]));
  editor.begin({ x: 0, y: 0 }, { tool: 'select' }).end();
  const gesture = editor.begin({ x: 0, y: 0 }, { tool: 'select' });
  gesture.move({ x: 1, y: 0 });
  gesture.end();
  editor.setOverlay({ clearsWhite: true });
  assert.deepEqual(pixelsOf(editor), [BLACK, WHITE, RED, RED]);
  editor.nudge(2, 0);
  assert.deepEqual(pixelsOf(editor), [WHITE, WHITE, BLACK, RED]);
});

test('入れ替えは、もう一度で元に戻る。はみ出した所は変えない', () => {
  const editor = pasted();
  editor.nudge(3, 0);
  assert.deepEqual(pixelsOf(editor), [RED, RED, RED, BLACK]);
  assert.equal(editor.exchange(), true);
  assert.deepEqual(pixelsOf(editor), [RED, RED, RED, RED]);
  editor.nudge(-1, 0);
  assert.deepEqual(pixelsOf(editor), [RED, RED, RED, WHITE]);
  editor.nudge(1, 0);
  editor.exchange();
  assert.deepEqual(pixelsOf(editor), [RED, RED, RED, BLACK]);
});

test('入れ替えたあとに動かすと、選んでいた絵が残る', () => {
  const editor = pasted();
  editor.exchange();
  editor.nudge(2, 0);
  assert.deepEqual(pixelsOf(editor), [BLACK, WHITE, RED, RED]);
});

test('浮いていなければ入れ替えない', () => {
  const editor = new Editor(2, 1);
  editor.selectAll();
  assert.equal(editor.exchange(), false);
});

test('全消去は、選んでいればその中だけを背景色にし、選択範囲は残す', () => {
  const editor = new Editor();
  editor.load(bitmapOf(3, [RED, RED, RED]));
  const gesture = editor.begin({ x: 1, y: 0 }, { tool: 'select' });
  gesture.move({ x: 2, y: 0 });
  gesture.end();
  editor.colors.back = { r: 0, g: 0, b: 0 };
  editor.masksToSelection = false;
  editor.eraseAll();
  assert.deepEqual(pixelsOf(editor), [RED, BLACK, BLACK]);
  assert.equal(editor.selection.left, 1);
  editor.deselect();
  editor.eraseAll();
  assert.deepEqual(pixelsOf(editor), [BLACK, BLACK, BLACK]);
  editor.undo();
  assert.deepEqual(pixelsOf(editor), [RED, BLACK, BLACK]);
});

test('全消去は、上のレイヤーでは透明にし、ほかのレイヤーは変えない。隠れていれば消さない', () => {
  const editor = new Editor();
  editor.load(bitmapOf(1, [RED]));
  editor.addLayer();
  editor.fill();
  editor.updateLayer(editor.activeLayer.id, { visible: false });
  assert.equal(editor.eraseAll(), false);
  editor.updateLayer(editor.activeLayer.id, { visible: true });
  editor.eraseAll();
  assert.deepEqual(pixelsOf(editor), [NONE]);
  assert.equal(editor.image.get(0, 0), RED);
});

test('ほかのアプリの絵は見えている所の中央に貼り、大きければ左上をそろえる', () => {
  const editor = new Editor(10, 10);
  const visible = { left: 2, top: 4, width: 6, height: 6 };
  const place = () => [editor.selection.left, editor.selection.top];
  editor.paste(visible, new Bitmap(2, 2, { r: 1, g: 2, b: 3 }));
  assert.deepEqual(place(), [4, 6]);
  editor.paste(visible, new Bitmap(20, 2, { r: 1, g: 2, b: 3 }));
  assert.deepEqual(place(), [2, 6]);
});

test('ブラウザを通って色が少しずれた絵を、同じ絵と見分ける', () => {
  const faint = (r) => bitmapOf(1, [packColor({ r, g: 100, b: 50 }, 8)]);
  assert.equal(isSamePicture(faint(200), faint(223)), true);
  const solid = (r) => bitmapOf(1, [packColor({ r, g: 100, b: 50 })]);
  assert.equal(isSamePicture(solid(200), solid(223)), false);
  assert.equal(isSamePicture(new Bitmap(1, 2), new Bitmap(2, 1)), false);
});

test('続けて貼ったほかのアプリの絵は少しずらし、コピーした絵は替えない', () => {
  const editor = new Editor(20, 20);
  const visible = { left: 0, top: 0, width: 20, height: 20 };
  editor.selectAll();
  editor.copySelection();
  const picture = new Bitmap(4, 4, { r: 1, g: 2, b: 3 });
  for (const left of [8, 11, 14]) {
    editor.paste(visible, picture);
    assert.equal(editor.selection.left, left);
  }
  assert.equal(editor.copied.width, 20);
});

test('選んだ絵の大きさを変えると、中心を保って浮き、選んだ形も変わる。1 回で取り消せる', () => {
  const editor = new Editor();
  editor.load(bitmapOf(4, [RED, BLACK, RED, RED, RED, RED, RED, RED]));
  editor.selectShape = 'color';
  editor.begin({ x: 1, y: 0 }, { tool: 'select' }).end();
  const { selectedPicture } = editor;
  assert.deepEqual([...selectedPicture.pixels], [BLACK]);
  const before = pixelsOf(editor);
  editor.resizeSelected(new Bitmap(2, 2, { r: 0, g: 0, b: 0 }));
  assert.deepEqual(pixelsOf(editor), [BLACK, BLACK, RED, RED, RED, RED, RED, RED]);
  assert.equal(editor.hidesFloating, true);
  editor.undo();
  assert.deepEqual(pixelsOf(editor), before);
});

test('新しいレイヤーに貼ると、コピーした位置のまま今のレイヤーの上に入り、1 回でレイヤーごと取り消せる', () => {
  const editor = new Editor();
  editor.load(bitmapOf(4, [RED, BLACK, RED, RED]));
  editor.selectShape = 'color';
  editor.begin({ x: 1, y: 0 }, { tool: 'select' }).end();
  editor.copySelection();
  const visible = { left: 0, top: 0, width: 4, height: 1 };
  const [background] = editor.layers;
  // 隠れたレイヤーを選んでいても貼れる
  editor.updateLayer(background.id, { visible: false });
  editor.paste(visible, null, { newLayer: true });
  assert.deepEqual(editor.layers.map(({ name }) => name), ['背景', 'レイヤー1']);
  assert.deepEqual(pixelsOf(editor), [NONE, BLACK, NONE, NONE]);
  editor.nudge(1, 0);
  assert.deepEqual(pixelsOf(editor), [NONE, NONE, BLACK, NONE]);
  assert.deepEqual([...editor.layers[0].bitmap.pixels], [RED, BLACK, RED, RED]);
  editor.undo();
  editor.undo();
  assert.equal(editor.layers.length, 1);
  assert.equal(editor.selection.left, 1);
});

test('浮いた絵を選んだまま新しいレイヤーに貼ると、浮いた絵は元のレイヤーに残る', () => {
  const editor = pasted();
  editor.paste({ left: 2, top: 0, width: 2, height: 1 }, bitmapOf(1, [BLACK]), { newLayer: true });
  assert.deepEqual([...editor.layers[0].bitmap.pixels], [BLACK, WHITE, RED, RED]);
  assert.deepEqual(pixelsOf(editor), [NONE, NONE, BLACK, NONE]);
});
