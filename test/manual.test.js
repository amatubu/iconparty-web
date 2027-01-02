import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { test } from 'node:test';

const MANUAL = new URL('../manual/', import.meta.url);
const PAGES = ['index.html', 'differences.html', 'history.html'];
const idsIn = (html) => [...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);

/** リンク先のファイル。/ で終わるものは index.html */
const fileAt = (link, page) => {
  const url = new URL(link, page);
  const { hash } = url;
  url.hash = '';
  return { file: url.pathname.endsWith('/') ? new URL('index.html', url) : url, id: hash.slice(1) };
};

for (const name of PAGES.flatMap((page) => [page, `en/${page}`])) {
  test(`マニュアルの絵とリンクの先がある: ${name}`, async () => {
    const page = new URL(name, MANUAL);
    const html = await readFile(page, 'utf8');
    for (const [, link] of html.matchAll(/ (?:href|src)="([^"]+)"/g)) {
      const { file, id } = fileAt(link, page);
      await access(file);
      if (id) assert.ok(idsIn(await readFile(file, 'utf8')).includes(id), link);
    }
  });
}

test('英語のマニュアルに、日本語のマニュアルの章や節が全部ある', async () => {
  for (const page of PAGES) {
    const [japanese, english] = await Promise.all(
      [page, `en/${page}`].map((name) => readFile(new URL(name, MANUAL), 'utf8')),
    );
    const known = idsIn(english);
    assert.deepEqual(idsIn(japanese).filter((id) => !known.includes(id)), [], page);
  }
});
