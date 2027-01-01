import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');

test('画面と変更履歴の番号が、package.json と同じ', async () => {
  const { version } = JSON.parse(await read('package.json'));
  const [, shown] = (await read('index.html')).match(/>version ([\d.]+)</);
  const [, latest] = (await read('CHANGELOG.md')).match(/^## (\d+\.\d+\.\d+)$/m);
  assert.equal(shown, version);
  assert.equal(latest, version);
});
