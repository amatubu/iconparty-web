import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAnimated } from '../src/animation.js';
import { fileNameFor } from '../src/file-name.js';
import { Bitmap } from '../src/bitmap.js';
import { enlargementOf, fitInside, fitTo, isLarge, openingSizes } from '../src/image-size.js';
import { scaleImage } from '../src/resize.js';

/** 1×1 の GIF。コマの前に、区切りと紛らわしい値の入った拡張を付ける */
function makeGif(frames) {
  const frame = [0x21, 0xf9, 4, 0, 0x2c, 0x3b, 0, 0, 0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0];
  return Uint8Array.from([
    ...Buffer.from('GIF89a'), 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255,
    ...Array(frames).fill(frame).flat(), 0x3b,
  ]);
}

test('2コマ以上の GIF と、動く WebP を見分ける', () => {
  assert.equal(isAnimated(makeGif(1)), false);
  assert.equal(isAnimated(makeGif(2)), true);
  assert.equal(isAnimated(makeGif(2).subarray(0, 30)), false);
  const webp = (flags) => Buffer.from([...Buffer.from('RIFF\0\0\0\0WEBPVP8X\x0a\0\0\0'), flags, 0, 0, 0]);
  assert.equal(isAnimated(webp(0x10)), false);
  assert.equal(isAnimated(webp(0x12)), true);
  assert.equal(isAnimated(Uint8Array.of(0xff, 0xd8, 0xff)), false);
});

test('画像の拡張子を、保存する形式に替える', () => {
  assert.equal(fileNameFor('photo.JPG', 'png'), 'photo.png');
  assert.equal(fileNameFor('a.b.jpeg', 'ora'), 'a.b.ora');
  assert.equal(fileNameFor('v1.2', 'png'), 'v1.2.png');
});

test('大きい画像を、縦横の比を保って縮める', () => {
  assert.equal(isLarge({ width: 2048, height: 2048 }), false);
  assert.equal(isLarge({ width: 100, height: 2049 }), true);
  assert.deepEqual(fitTo({ width: 4032, height: 3024 }, 1024), { width: 1024, height: 768 });
  assert.deepEqual(fitTo({ width: 5000, height: 2 }, 128), { width: 128, height: 1 });
});

test('多すぎる画素の画像は、そのままでは開けない', () => {
  const sides = (size) => openingSizes(size).map(({ side }) => side);
  assert.deepEqual(sides({ width: 4032, height: 3024 }), [4032, 2048, 1024, 512, 256, 128]);
  assert.deepEqual(sides({ width: 8064, height: 6048 }), [2048, 1024, 512, 256, 128]);
});

test('貼る絵を、比を保って今の画像に収める', () => {
  assert.deepEqual(fitInside({ width: 1920, height: 1080 }, { width: 96, height: 64 }), { width: 96, height: 54 });
  assert.deepEqual(fitInside({ width: 10, height: 1000 }, { width: 96, height: 64 }), { width: 1, height: 64 });
  assert.deepEqual(fitInside({ width: 10, height: 10 }, { width: 96, height: 64 }), { width: 10, height: 10 });
});

test('ドット絵を整数倍に拡大した絵の、倍率を見分ける', () => {
  const art = new Bitmap(6, 4);
  art.pixels.set(Array.from({ length: 24 }, (_, i) => (i * 7) % 5));
  assert.equal(enlargementOf(art), 1);
  assert.equal(enlargementOf(scaleImage(art, { width: 48, height: 32 })), 8);
  assert.equal(enlargementOf(scaleImage(art, { width: 50, height: 32 })), 1);
  assert.equal(enlargementOf(new Bitmap(8, 8)), 1);
});
