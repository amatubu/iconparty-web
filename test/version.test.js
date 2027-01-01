import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const read = (name) => readFile(new URL(`../${name}`, import.meta.url), 'utf8');

test('変更履歴のいちばん上の版が、package.json の番号と同じ', async () => {
  const { version } = JSON.parse(await read('package.json'));
  const [, latest] = (await read('CHANGELOG.md')).match(/^## (\d+\.\d+\.\d+)$/m);
  assert.equal(latest, version);
});
