import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAnimated } from '../src/animation.js';
import { fileNameFor } from '../src/file-name.js';
import { fitTo, isLarge, openingSizes } from '../src/image-size.js';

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
