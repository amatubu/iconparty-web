import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { Bitmap } from '../src/bitmap.js';
import { createLayer } from '../src/layers.js';
import { OraError, decodeOra, encodeOra, isZip } from '../src/ora/index.js';
import { createZip, openZip } from '../src/ora/zip.js';
import { encodePng } from '../src/png/index.js';

function bitmapOf(width, height, pixelAt) {
  const bitmap = new Bitmap(width, height);
  for (let i = 0; i < width * height; i++) bitmap.data.set(pixelAt(i % width, Math.floor(i / width)), i * 4);
  return bitmap;
}

const text = (source) => new TextEncoder().encode(source);

/** ほかのアプリが作ったような .ora */
async function makeOra(stack, { w = 2, h = 2, images = {} } = {}) {
  const files = [{ name: 'mimetype', bytes: text('image/openraster') }];
  files.push({ name: 'stack.xml', bytes: text(`<?xml version='1.0'?>\n<!-- <x> --><image w="${w}" h="${h}">${stack}</image>`) });
  for (const [name, image] of Object.entries(images)) files.push({ name, bytes: await encodePng(image) });
  return createZip(files);
}

test('レイヤーの並び、名前、表示、不透明度、半透明の画素をそのまま読み戻す', async () => {
  const layers = [
    createLayer('背景', bitmapOf(3, 2, (x, y) => [x * 80, y * 200, 7, 255])),
    createLayer('<"影" & 線>', bitmapOf(3, 2, (x) => (x ? [1, 2, 3, x] : [0, 0, 0, 0])), { opacity: 33 }),
    createLayer('下書き', bitmapOf(3, 2, () => [9, 8, 7, 128]), { visible: false }),
  ];
  const bytes = await encodeOra(layers, layers[1]);
  assert.ok(isZip(bytes));
  const result = await decodeOra(bytes);
  const plain = ({ name, visible, opacity, bitmap }) => ({ name, visible, opacity, data: [...bitmap.data] });
  assert.deepEqual(result.layers.map(plain), layers.map(plain));
  assert.equal(result.active.name, layers[1].name);
  assert.equal(result.simplified, false);
});

test('仕様で決まったファイルを、決まった形で入れる', async () => {
  const layer = createLayer('a', bitmapOf(600, 300, () => [1, 2, 3, 255]));
  const bytes = await encodeOra([layer], layer);
  // mimetype は先頭に、圧縮せずに置く
  assert.equal(new TextDecoder().decode(bytes.subarray(30, 54)), 'mimetypeimage/openraster');
  const files = openZip(bytes);
  assert.deepEqual([...files.keys()], [
    'mimetype', 'stack.xml', 'data/layer0.png', 'mergedimage.png', 'Thumbnails/thumbnail.png',
  ]);
  const thumbnail = Buffer.from(await files.get('Thumbnails/thumbnail.png')());
  assert.deepEqual([thumbnail.readUInt32BE(16), thumbnail.readUInt32BE(20)], [256, 128]);
  // 8 ビットで、パレット形式ではない
  assert.deepEqual([thumbnail[24], thumbnail[25]], [8, 2]);
});

test('ほかのアプリの、位置のずれたレイヤーとグループを読む', async () => {
  const dot = bitmapOf(1, 1, () => [5, 6, 7, 255]);
  const bytes = await makeOra(
    `<stack><stack opacity="0.5" visibility="hidden"><layer name="上" src="data/a.png" opacity="0.5" x="1" y="1"/></stack>
     <layer src='data/a.png' name='下&#x31;'></layer></stack>`,
    { images: { 'data/a.png': dot } },
  );
  const { layers, active, simplified } = await decodeOra(bytes);
  assert.deepEqual(layers.map(({ name, opacity, visible }) => [name, opacity, visible]), [['下1', 100, true], ['上', 25, false]]);
  assert.deepEqual([...layers[1].bitmap.data], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 6, 7, 255]);
  assert.equal(active, layers[1]);
  assert.equal(simplified, true);
});

test('重ね方の違いや、外にはみ出した絵を省いたことを伝える', async () => {
  const images = { 'a.png': bitmapOf(1, 1, () => [5, 6, 7, 255]) };
  const simplified = async (attributes) =>
    (await decodeOra(await makeOra(`<stack><layer src="a.png" ${attributes}/></stack>`, { images }))).simplified;
  assert.equal(await simplified(''), false);
  assert.equal(await simplified('composite-op="svg:multiply"'), true);
  assert.equal(await simplified('x="-1"'), true);
});

test('圧縮された ZIP も読む', async () => {
  const content = text('あ'.repeat(5000));
  const packed = deflateRawSync(content);
  const zip = createZip([{ name: 'a', bytes: packed }]);
  const view = new DataView(zip.buffer);
  const central = view.getUint32(zip.length - 22 + 16, true);
  const plain = new DataView(createZip([{ name: 'a', bytes: content }]).buffer);
  view.setUint16(central + 10, 8, true);
  view.setUint32(central + 16, plain.getUint32(14, true), true);
  view.setUint32(central + 24, content.length, true);
  assert.deepEqual(await openZip(zip).get('a')(), content);
  // 目次より大きく展開されるものは、途中でやめる
  view.setUint32(central + 24, 10, true);
  await assert.rejects(openZip(zip).get('a')(), OraError);
});

test('壊れたファイルは、理由を付けて断る', async () => {
  const layer = createLayer('a', new Bitmap(2, 2));
  const good = await encodeOra([layer], layer);
  await assert.rejects(decodeOra(good.subarray(0, good.length - 30)), OraError);
  const damaged = good.slice();
  damaged[200] ^= 255;
  await assert.rejects(decodeOra(damaged), OraError);
  await assert.rejects(decodeOra(createZip([{ name: 'mimetype', bytes: text('application/zip') }])), OraError);
  await assert.rejects(decodeOra(createZip([])), OraError);
  await assert.rejects(decodeOra(await makeOra('<stack></image>')), OraError);
  await assert.rejects(decodeOra(await makeOra('<stack/>')), OraError);
  await assert.rejects(decodeOra(await makeOra('<stack/>', { w: 0 })), OraError);
  await assert.rejects(decodeOra(await makeOra('<stack/>', { w: 1e6, h: 1e6 })), OraError);
  await assert.rejects(decodeOra(await makeOra('<stack><layer src="no.png"/></stack>')), OraError);
});
