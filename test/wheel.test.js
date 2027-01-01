import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isMouseWheel } from '../src/wheel.js';

const wheel = (deltaY, wheelDeltaY, { deltaX = 0, deltaMode = 0 } = {}) => ({
  deltaX, deltaY, deltaMode, wheelDeltaY,
});

test('マウスのホイールを見分ける', () => {
  assert.ok(isMouseWheel(wheel(4.000244140625, -12)), 'macOS');
  assert.ok(isMouseWheel(wheel(-4.000244140625 * 7, 84)), 'macOS で速く回したとき');
  assert.ok(isMouseWheel(wheel(100, -120)), 'Windows');
  assert.ok(isMouseWheel(wheel(3, -120, { deltaMode: 1 })), 'Firefox');
});

test('トラックパッドのスクロールはホイールとみなさない', () => {
  assert.ok(!isMouseWheel(wheel(1, -3)));
  assert.ok(!isMouseWheel(wheel(-40, 120)), '120 の倍数になる速さ');
  assert.ok(!isMouseWheel(wheel(100, -300, { deltaX: 5 })), '斜め');
  assert.ok(!isMouseWheel(wheel(0, 0, { deltaX: 20 })), '横');
});
