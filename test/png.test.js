import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deflateSync } from 'node:zlib';

import { decodePng, encodePng, pngFileName } from '../src/png/index.js';
import { crc32 } from '../src/png/format.js';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function chunk(type, body = []) {
  const typed = Buffer.concat([Buffer.from(type), Buffer.from(body)]);
  const length = Buffer.alloc(4);
  const crc = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([length, typed, crc]);
}

/** rows は、フィルターの番号を先頭に含む行の並び */
function makePng({ width, height, depth = 8, type, rows, extra = [] }) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = depth;
  ihdr[9] = type;
  return Buffer.concat([
    SIGNATURE, chunk('IHDR', ihdr), ...extra, chunk('IDAT', deflateSync(Buffer.from(rows.flat()))), chunk('IEND'),
  ]);
}

function image(width, height, pixelAt) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(pixelAt(x, y), (y * width + x) * 4);
  }
  return { width, height, data };
}

const pixels = async (png, options) => [...(await decodePng(png, options)).image.data];
const ihdrOf = (png) => ({ depth: png[24], type: png[25] });

const roundTrips = {
  '96×64 の2色': { image: image(96, 64, (x, y) => ((x ^ y) & 1 ? [0, 0, 0, 255] : [255, 255, 255, 255])), type: 3, depth: 1 },
  '透明を含む3色': { image: image(13, 7, (x) => [[0, 0, 0, 0], [255, 0, 0, 255], [0, 0, 255, 255]][x % 3]), type: 3, depth: 2 },
  '16色': { image: image(17, 3, (x) => [(x % 16) * 16, 0, 9, 255]), type: 3, depth: 4 },
  'ちょうど256色': { image: image(16, 16, (x, y) => [x * 16, y * 16, 128, 255]), type: 3, depth: 8 },
  '257色以上': { image: image(40, 30, (x, y) => [x * 6, y * 8, (x * y) % 256, 255]), type: 2, depth: 8 },
  '257色以上で透明あり': { image: image(40, 30, (x, y) => (x === y ? [0, 0, 0, 0] : [x * 6, y * 8, 7, 255])), type: 6, depth: 8 },
  '257色以上で半透明あり': { image: image(64, 64, (x, y) => [x * 4, y * 4, 200, 1 + ((x + y) % 255)]), type: 6, depth: 8 },
  '半透明のすべての段階': { image: image(255, 1, (x) => [200, 100, 50, x + 1]), type: 3, depth: 8 },
  '1×1': { image: image(1, 1, () => [1, 2, 3, 4]), type: 3, depth: 1 },
};
for (const [name, { image: original, ...format }] of Object.entries(roundTrips)) {
  test(`保存して読み直しても画素が同じ: ${name}`, async () => {
    const png = await encodePng(original);
    assert.deepEqual(ihdrOf(png), format);
    const { image: again } = await decodePng(png);
    assert.deepEqual(again, original);
    // 読み込んだ PNG をもう一度保存しても、同じファイルになる
    assert.deepEqual(await encodePng(again), png);
  });
}

// ImageMagick で作った 9×9 のインターレース PNG。画素は (x*28, y*28, 128)。
test('ほかのソフトで作ったインターレース PNG を読める', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAkAAAAJCAIAAAEY9KHRAAAAS0lEQVQY053KyQnAMBBD0TfBZbgQlzUlTKkuJZfgLOQQIgRC+gpq0kyQajOFrCSJoZImWRFGDZaPeSm6usBxko8l9Oq8+nZ86C/bATZ9Dm0pn7/BAAAAAElFTkSuQmCC', 'base64');
  assert.equal(png[28], 1);
  assert.deepEqual((await decodePng(png)).image, image(9, 9, (x, y) => [x * 28, y * 28, 128, 255]));
});

test('1〜16ビットのグレースケールを読める', async () => {
  const gray = (v) => [v, v, v, 255];
  const read = (depth, width, row) => pixels(makePng({ width, height: 1, depth, type: 0, rows: [[0, ...row]] }));
  assert.deepEqual(await read(1, 3, [0b10100000]), [255, 0, 255].flatMap(gray));
  assert.deepEqual(await read(2, 4, [0b00011011]), [0, 85, 170, 255].flatMap(gray));
  assert.deepEqual(await read(4, 2, [0x1f]), [17, 255].flatMap(gray));
  assert.deepEqual(await read(16, 2, [0x12, 0xff, 0xff, 0x00]), [0x12, 0xff].flatMap(gray));
});

test('5種類のフィルターを元に戻せる', async () => {
  const png = makePng({
    width: 2, height: 5, type: 0,
    rows: [[0, 10, 20], [1, 5, 5], [2, 1, 1], [3, 1, 1], [4, 1, 1]],
  });
  const grays = (await pixels(png)).filter((_, i) => i % 4 === 0);
  assert.deepEqual(grays, [10, 20, 5, 10, 6, 11, 4, 8, 5, 9]);
});

test('透過色(tRNS)を透明として読む', async () => {
  const rgb = makePng({ width: 2, height: 1, type: 2, rows: [[0, 1, 2, 3, 1, 2, 4]], extra: [chunk('tRNS', [0, 1, 0, 2, 0, 3])] });
  assert.deepEqual(await pixels(rgb), [0, 0, 0, 0, 1, 2, 4, 255]);
  // 16ビットでは、上位8ビットだけが同じ色を透明にしない
  const gray16 = makePng({ width: 2, height: 1, depth: 16, type: 0, rows: [[0, 5, 1, 5, 2]], extra: [chunk('tRNS', [5, 1])] });
  assert.deepEqual(await pixels(gray16), [0, 0, 0, 0, 5, 5, 5, 255]);
});

test('半透明の扱いを選べる', async () => {
  const rgba = makePng({
    width: 4, height: 1, type: 6,
    rows: [[0, 9, 8, 7, 0, 9, 8, 7, 127, 9, 8, 7, 128, 9, 8, 7, 255]],
  });
  const clear = [0, 0, 0, 0];
  const solid = [9, 8, 7, 255];
  assert.deepEqual(await pixels(rgba), [...clear, 9, 8, 7, 127, 9, 8, 7, 128, ...solid]);
  assert.deepEqual(await pixels(rgba, { alpha: 'binary' }), [clear, clear, solid, solid].flat());
  assert.deepEqual(await pixels(rgba, { alpha: 'opaque' }), [solid, solid, solid, solid].flat());

  const indexed = makePng({
    width: 2, height: 1, type: 3, rows: [[0, 0, 1]],
    extra: [chunk('PLTE', [9, 8, 7, 9, 8, 7]), chunk('tRNS', [0, 100])],
  });
  assert.deepEqual(await pixels(indexed, { alpha: 'opaque' }), [clear, solid].flat());
  await assert.rejects(decodePng(rgba, { alpha: 'other' }), TypeError);
});

test('画面で知らせるための情報を返す', async () => {
  const one = (a) => encodePng(image(1, 1, () => [1, 2, 3, a]));
  const none = { hasTransparency: false, hasPartialAlpha: false, reducedFrom16Bit: false, animated: false };
  assert.deepEqual((await decodePng(await one(255))).info, none);
  assert.deepEqual((await decodePng(await one(0))).info, { ...none, hasTransparency: true });
  // 半透明を捨てる設定でも、元のファイルに半透明があったことは分かる
  assert.deepEqual((await decodePng(await one(9), { alpha: 'binary' })).info,
    { ...none, hasTransparency: true, hasPartialAlpha: true });
});

test('読めないファイルは理由の分かるエラーにする', async () => {
  const good = Buffer.from(await encodePng(image(8, 8, (x, y) => [x, y, 0, 255])));
  const rejects = (bytes, code, options) => assert.rejects(decodePng(bytes, options), { name: 'PngError', code });

  await rejects(new Uint8Array(0), 'not-png');
  await rejects(Buffer.from('GIF89a..........'), 'not-png');
  await rejects(good.subarray(0, 60), 'broken');
  const corrupted = Buffer.from(good);
  corrupted[45] ^= 1;
  await rejects(corrupted, 'broken');
  await rejects(makePng({ width: 9, height: 9, type: 0, rows: [[0, 1]] }), 'broken');
  await rejects(makePng({ width: 1, height: 1, type: 3, rows: [[0, 0]] }), 'broken');
  await rejects(makePng({ width: 40000, height: 1, type: 0, rows: [[0]] }), 'too-large');
  await rejects(good, 'too-large', { maxPixels: 63 });
});

test('大きさの合わない画像は保存しない', async () => {
  await assert.rejects(encodePng({ width: 2, height: 2, data: new Uint8ClampedArray(4) }), { code: 'bad-image' });
  await assert.rejects(encodePng({ width: 0, height: 0, data: new Uint8ClampedArray(0) }), { code: 'bad-image' });
});

test('ファイル名を整える', () => {
  assert.equal(pngFileName('ねこ'), 'ねこ.png');
  assert.equal(pngFileName('cat.PNG'), 'cat.png');
  assert.equal(pngFileName('a/b:c'), 'a_b_c.png');
  assert.equal(pngFileName(' '), '名称未設定.png');
  assert.equal(pngFileName(), '名称未設定.png');
});
