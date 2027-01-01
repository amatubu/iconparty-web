import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadSettings, saveSettings } from '../src/settings.js';

const DEFAULTS = { gridDots: false, gridGuide: 16 };

function memoryStorage(initial = null) {
  let value = initial;
  return { getItem: () => value, setItem: (_, next) => { value = next; } };
}

test('保存した設定を読み戻す', () => {
  const storage = memoryStorage();
  assert.deepEqual(loadSettings(storage), DEFAULTS);
  saveSettings(storage, { gridDots: true, gridGuide: 0 });
  assert.deepEqual(loadSettings(storage), { gridDots: true, gridGuide: 0 });
});

test('壊れた設定や使えない保存先では既定値になる', () => {
  assert.deepEqual(loadSettings(memoryStorage('{')), DEFAULTS);
  assert.deepEqual(loadSettings(memoryStorage('{"gridDots":1,"gridGuide":7}')), DEFAULTS);
  assert.deepEqual(loadSettings(null), DEFAULTS);
  saveSettings(null, DEFAULTS);
});
