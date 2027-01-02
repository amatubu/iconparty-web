import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPhone } from '../src/phone-notice.js';

test('スマートフォンだけに案内を出す', () => {
  const phone = { width: 440, height: 956 };
  assert.equal(isPhone(phone, true), true);
  assert.equal(isPhone({ width: phone.height, height: phone.width }, true), true, '横向き');
  assert.equal(isPhone({ width: 744, height: 1133 }, true), false, 'iPad mini');
  assert.equal(isPhone({ width: 600, height: 960 }, true), false, '小さい Android のタブレット');
  assert.equal(isPhone({ width: 1024, height: 576 }, false), false, '画面の小さいパソコン');
});
