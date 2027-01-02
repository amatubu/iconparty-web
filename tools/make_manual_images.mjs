// マニュアル (manual/) の画面の絵を、アプリを実際に動かして撮り直す。画面を変えたときに使う。
//   npm start          … 別のターミナルで動かしておく
//   node tools/make_manual_images.mjs      … 日本語の画面の絵と、どちらの言語でも使う見本
//   node tools/make_manual_images.mjs en   … 英語の画面の絵 (manual/en/images)
// Playwright が要る (アプリには不要なので、package.json には入れていない)。
// Linux では、漢字を日本語の字形にするために Noto Sans CJK JP も要る (Ubuntu では fonts-noto-cjk)。
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const URL_TO_SHOOT = process.env.MANUAL_URL ?? 'http://localhost:8000/';
const ENGLISH = process.argv[2] === 'en';
/** 画面の言葉が写る絵。英語版は、これだけを別に持つ */
const WITH_WORDS = new Set([
  'new-dialog', 'blend', 'screen', 'palettes', 'pattern-options', 'reshape-options', 'select-options', 'layers',
  'text-dialog', 'resize-dialog',
]);
/** 絵の置き場所。残さない絵なら null */
function save(name) {
  if (ENGLISH && !WITH_WORDS.has(name)) return null;
  return new URL(`../manual/${ENGLISH ? 'en/' : ''}images/${name}.png`, import.meta.url).pathname;
}

// 「はじめてのドット絵」のりんご。K 輪郭、G 葉、S 影、W 光
const APPLE = [
  '................',
  '........KGGG....',
  '.......K.GG.....',
  '...KKK.K.KKK....',
  '..K...KKK...K...',
  '.K...........K..',
  '.K..W.......SK..',
  '.K.WW.......SK..',
  '.K.W........SK..',
  '.K..........SK..',
  '.K..........SK..',
  '..K........SK...',
  '..K.......SSK...',
  '...K..KKKSSK....',
  '....KK...KK.....',
  '................',
];

const browser = await chromium.launch({
  env: { ...process.env, FONTCONFIG_FILE: new URL('manual-fonts.conf', import.meta.url).pathname }, // Linux だけで効く
});
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, locale: ENGLISH ? 'en-US' : 'ja-JP', permissions: ['clipboard-read', 'clipboard-write'],
});
const page = await context.newPage();
page.setDefaultTimeout(5000);
page.on('dialog', (dialog) => dialog.accept()); // 「保存していません」には、かまわず進む
await page.goto(URL_TO_SHOOT);

const canvas = page.locator('.stage > canvas');
let size = APPLE.length;

async function click(x, y) {
  const box = await canvas.boundingBox();
  const dot = box.width / size;
  await page.mouse.click(box.x + (x + 0.5) * dot, box.y + (y + 0.5) * dot);
}

async function draw(mark) {
  for (const [y, row] of APPLE.entries()) {
    for (const [x, c] of [...row].entries()) if (c === mark) await click(x, y);
  }
}

const pick = (hex, section = 'web') => page.locator(`.ip-palette-${section} [title="${hex}"]`).first().click();

async function crop(name, locators, margin = 8) {
  if (!save(name)) return;
  await page.mouse.move(700, 797); // 鉛筆の枠を絵の外へ出す
  const boxes = [];
  for (const locator of locators) boxes.push(await locator.boundingBox());
  const x = Math.max(0, Math.min(...boxes.map((b) => b.x)) - margin);
  const y = Math.max(0, Math.min(...boxes.map((b) => b.y)) - margin);
  const right = Math.min(1280, Math.max(...boxes.map((b) => b.x + b.width)) + margin);
  const bottom = Math.min(800, Math.max(...boxes.map((b) => b.y + b.height)) + margin);
  await page.screenshot({ path: save(name), clip: { x, y, width: right - x, height: bottom - y } });
}

// 1章
await page.click('#new');
await page.locator('.size-presets button', { hasText: '16×16' }).click();
await page.selectOption('#new-dialog [name=fill]', 'transparent');
await crop('new-dialog', [page.locator('#new-dialog')], 0);
await page.locator('#new-dialog button[type=submit]').click();

await page.selectOption('#zoom', '16');
// 消した所が透明になるように、背景色を透明にする
await page.locator('.ip-palette-basic .is-transparent').click({ button: 'right' });

await draw('K');
await crop('apple-1-outline', [canvas]);
await page.keyboard.press('k');
await pick('#cc0000');
await click(7, 8);
await page.keyboard.press('p');
await pick('#339900');
await draw('G');
await crop('apple-2-fill', [canvas]);

await pick('#cc0000');
await page.keyboard.press('d');
await page.keyboard.press('d');
await draw('S');
await crop('blend', [page.locator('.ip-palette-blend')]);
await pick('#ffffff');
await draw('W');
await crop('apple-3-shade', [canvas]);
await crop('preview', [page.locator('section.preview')], 0);

// 2章: 画面に番号を付ける
await page.evaluate(() => {
  const places = [
    // 番号を付ける所と、その左上からのずれ
    ['.toolbar .group', 325, 30], ['.tools', 112, 0], ['#pen-options', 112, 0], ['main canvas', 0, 0],
    ['section.preview', -12, 8], ['section.layers', -12, 8], ['.palette-panel', 320, 8],
  ];
  places.forEach(([selector, x, y], i) => {
    const box = document.querySelector(selector).getBoundingClientRect();
    const mark = Object.assign(document.createElement('div'), { textContent: i + 1, className: 'manual-mark' });
    mark.style.cssText = `position:fixed;z-index:99;width:26px;height:26px;border-radius:50%;
      background:#d00;color:#fff;font:bold 15px/26px system-ui;text-align:center;box-shadow:0 0 0 2px #fff;
      left:${box.left - 10 + x}px;top:${box.top - 10 + y}px`;
    document.body.append(mark);
  });
});
await page.mouse.move(700, 797);
await page.screenshot({ path: save('screen') });
await page.evaluate(() => document.querySelectorAll('.manual-mark').forEach((mark) => mark.remove()));
await crop('palettes', [page.locator('.palette-panel')], 0);

// 絵そのものを、1ドット1画素で残す
async function saveImage(name) {
  if (!save(name)) return;
  await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); })); // 描き終わるのを待つ
  const data = await canvas.evaluate((el) => el.toDataURL('image/png').split(',')[1]);
  await writeFile(save(name), Buffer.from(data, 'base64'));
}
await saveImage('apple');

// 3章から先: 見本の絵を開いて使う
/** paint(ctx) で描いた絵を、ドロップして開く。 */
async function open(width, height, paint, data) {
  await page.evaluate(async ([w, h, source, arg]) => {
    const picture = Object.assign(document.createElement('canvas'), { width: w, height: h });
    new Function('ctx', 'arg', `(${source})(ctx, arg)`)(picture.getContext('2d'), arg);
    const blob = await new Promise((resolve) => { picture.toBlob(resolve); });
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'sample.png', { type: 'image/png' }));
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true }));
  }, [width, height, paint.toString(), data]);
  size = width;
  await page.waitForFunction(([w, h]) => {
    const { width: nowW, height: nowH } = document.querySelector('.stage > canvas');
    return nowW === w && nowH === h && document.querySelector('#undo').disabled;
  }, [width, height]);
  await page.waitForTimeout(150);
}

const drag = async (from, to) => {
  const box = await canvas.boundingBox();
  const dot = box.width / size;
  const at = ([x, y]) => [box.x + (x + 0.5) * dot, box.y + (y + 0.5) * dot];
  await page.mouse.move(...at(from));
  await page.mouse.down();
  await page.mouse.move(...at(to), { steps: 8 });
  await page.mouse.up();
};
const press = (key) => page.keyboard.press(key);
const useTool = (name) => page.locator(`.tools input[value=${name}]`).check({ force: true });
/** 絵に重ならないように、プレビューとレイヤーの小窓を隠すか出す */
const showWindows = async (shown) => {
  await page.click('.menu:has(#show-layers) > summary');
  await page.locator('#show-preview').setChecked(shown);
  await page.locator('#show-layers').setChecked(shown);
  await page.click('.menu:has(#show-layers) > summary');
};

/** 夕焼けの海。効果の見本に使う */
function sunset(ctx) {
  const mix = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join()})`;
  for (let y = 0; y < 32; y++) {
    ctx.fillStyle = mix([60, 70, 150], [255, 170, 90], Math.floor(y / 2) / 15);
    ctx.fillRect(0, y, 48, 1);
  }
  const disc = (cx, cy, r, color) => {
    ctx.fillStyle = color;
    for (let y = -r; y <= r; y++) {
      const half = Math.floor(Math.sqrt((r + 0.3) ** 2 - y * y));
      ctx.fillRect(cx - half, cy + y, half * 2 + 1, 1);
    }
  };
  disc(31, 23, 8, '#ffee99');
  for (let x = 0; x < 48; x++) {
    const top = 32 - Math.max(0, 15 - Math.abs(x - 11), 8 - Math.abs(x - 23));
    ctx.fillStyle = '#4a3a5c';
    ctx.fillRect(x, top, 1, 32 - top);
  }
  for (let y = 32; y < 48; y++) {
    ctx.fillStyle = mix([190, 110, 110], [30, 40, 90], Math.floor((y - 32) / 2) / 7);
    ctx.fillRect(0, y, 48, 1);
  }
  ctx.fillStyle = '#ffdd88';
  for (const [x, y, w] of [[25, 33, 13], [27, 35, 9], [24, 37, 8], [30, 39, 7], [27, 42, 5], [30, 45, 4]]) ctx.fillRect(x, y, w, 1);
}

/** りんごを (x, y) に置く。ground は下の色 */
function apple(ctx, { rows, x, y, ground }) {
  const colors = { K: '#000000', G: '#339900', S: '#880000', W: '#ffffff', R: '#cc0000' };
  if (ground) {
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, 99, 99);
  }
  rows.forEach((row, j) => [...row].forEach((c, i) => {
    if (c === '.') return;
    ctx.fillStyle = colors[c];
    ctx.fillRect(x + i, y + j, 1, 1);
  }));
}
// 輪郭の中の空きを赤にする
const RED_APPLE = APPLE.map((row, y) => (y < 4 || y > 13 ? row : row.replace(/^(\.*K)(.*)(K\.*)$/, (_, a, b, c) => a + b.replaceAll('.', 'R') + c)));

await showWindows(false);
await page.locator('.ip-palette-web [title="#ffffff"]').click({ button: 'right' });

// 3章: 線の形
const white = (ctx) => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 99, 99); };
await open(48, 24, white);
await useTool('pencil');
await pick('#000000');
const shapes = page.locator('.line-shapes label');
await shapes.nth(1).click();
await drag([3, 3], [18, 18]);
await shapes.nth(2).click();
await drag([22, 3], [44, 14]);
await shapes.nth(5).click();
await drag([22, 18], [44, 18]);
await shapes.nth(7).click();
await drag([22, 21], [44, 21]);
await saveImage('line-shapes');
await shapes.nth(0).click();

// 3章: 模様
await open(48, 16, white);
await useTool('bucket');
await pick('#0066cc');
await page.locator('.ip-palette-web [title="#99ccff"]').click({ button: 'right' });
const patterns = page.locator('.patterns [role=radio], .patterns label');
for (const [i, n] of [5, 11, 18].entries()) {
  await useTool('select');
  await drag([i * 16, 0], [i * 16 + 15, 15]);
  await useTool('bucket');
  await patterns.nth(n).click();
  await click(i * 16 + 8, 8);
  await press('Escape');
}
await saveImage('patterns');
await crop('pattern-options', [page.locator('#pattern-options')]);
await patterns.nth(0).click();

// 3章: 不透明度
for (const [name, replaces] of [['opacity-blend', false], ['opacity-replace', true]]) {
  await open(24, 16, (ctx) => { ctx.fillStyle = '#ffcc00'; ctx.fillRect(0, 0, 24, 16); ctx.fillStyle = '#0066cc'; ctx.fillRect(12, 0, 12, 16); });
  await useTool('pencil');
  await pick('#cc0000');
  await page.locator('#opacity-options').getByText('50', { exact: true }).click();
  await page.locator('#replaces-color').setChecked(replaces);
  await page.locator('.pen-sizes input').last().click({ force: true });
  await drag([3, 8], [20, 8]);
  await crop(name, [canvas], 0);
}
await page.locator('#opacity-options').getByText('100%', { exact: true }).click();
await page.locator('.pen-sizes input').first().click({ force: true });

// 5章: ふちどる
await open(24, 24, apple, { rows: RED_APPLE, x: 4, y: 4, ground: '#336699' });
await saveImage('outline-before');
await useTool('select');
await page.locator('[name=select-shape][value=color]').check({ force: true });
await click(0, 0);
await page.click('#invert');
await pick('#ffffff');
await page.click('#outline');
await crop('selected', [canvas], 0);
await page.click('.reshape > summary');
await page.locator('.sidebar').evaluate((el) => { el.scrollTop = el.scrollHeight; });
await crop('reshape-options', [page.locator('.reshape')], 6);
await page.click('.reshape > summary');
await press('Escape');
await saveImage('outline-after');
await page.locator('[name=select-shape][value=rect]').check({ force: true });
await crop('select-options', [page.locator('#select-options'), page.locator('#selection-options')], 2);

// 5章: 重ね方、6章: レイヤー
await open(16, 16, apple, { rows: RED_APPLE, x: 0, y: 0, ground: '#ffffff' });
await press('ControlOrMeta+a');
await press('ControlOrMeta+c');
for (const [name, keys] of [['overlay-opaque', []], ['overlay-clear', ['t']], ['overlay-blend', ['Shift+B']]]) {
  await open(48, 48, sunset);
  await press('ControlOrMeta+v');
  await page.waitForFunction(() => !document.querySelector('#exchange').disabled);
  for (const key of keys) await press(key);
  await saveImage(name);
}
await open(16, 16, apple, { rows: RED_APPLE, x: 0, y: 0 });
await press('ControlOrMeta+a');
await press('ControlOrMeta+c');
await showWindows(true);
await open(48, 48, sunset);
await press('ControlOrMeta+Shift+v');
await page.waitForFunction(() => document.querySelectorAll('.layer-list > li').length === 2);
await press('Escape');
await crop('layers', [page.locator('section.layers')], 0);

// 7章: 効果
const effect = async (name) => {
  await page.click('#effects > summary');
  await page.click(`[data-effect=${name}]`);
};
const choose = async (dialog, values) => {
  for (const [name, value] of Object.entries(values)) await page.locator(`#${dialog} [name=${name}][value=${value}]`).check();
  await page.locator(`#${dialog} [type=submit]`).click();
};
await page.locator('.ip-palette-basic .is-transparent').click({ button: 'right' });
const samples = {
  'effect-none': () => {},
  'effect-blur': () => press('a'),
  'effect-rotate': async () => { await effect('rotateFreely'); await page.locator('#rotate-dialog [type=submit]').click(); await press('Escape'); },
  'effect-reduce': async () => { await effect('reduceColors'); await choose('reduce-dialog', { kind: 'adaptive16' }); },
  'effect-dither': () => press('Shift+Digit4'),
  'effect-pointillize': async () => { await effect('pointillize'); await choose('pointillize-dialog', { amount: 'many', background: 'white' }); },
  'effect-wind': async () => { await effect('wind'); await choose('wind-dialog', { direction: 'right', power: 'normal' }); },
};
for (const [name, run] of Object.entries(samples)) {
  await open(48, 48, sunset);
  await run();
  await page.waitForTimeout(100);
  await saveImage(name);
}

// 7章: 文字と図形
await open(96, 64, white);
await pick('#cc0000');
await page.click('#insert-text');
await page.fill('#text-dialog textarea', ENGLISH ? 'Pixel Art\nIconParty' : 'ドット絵\nIconParty');
await page.locator('#text-dialog [name=align][value=center]').check({ force: true });
await page.waitForTimeout(300);
await crop('text-dialog', [page.locator('#text-dialog')], 0);
await page.locator('#text-dialog .cancel').click();
await effect('drawFigure');
await crop('figure-dialog', [page.locator('#figure-dialog')], 0);
await page.locator('#figure-dialog .cancel').click();

// 8章
await page.click('#resize');
await crop('resize-dialog', [page.locator('#resize-dialog')], 0);
await browser.close();
