// マニュアル (manual/) の画面の絵を、アプリを実際に動かして撮り直す。画面を変えたときに使う。
//   npm start          … 別のターミナルで動かしておく
//   node tools/make_manual_images.mjs
// Playwright が要る (アプリには不要なので、package.json には入れていない)。
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const URL_TO_SHOOT = process.env.MANUAL_URL ?? 'http://localhost:8000/';
const save = (name) => new URL(`../manual/images/${name}.png`, import.meta.url).pathname;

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

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
await page.goto(URL_TO_SHOOT);

const canvas = page.locator('.stage > canvas');
const size = APPLE.length;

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
await page.locator('.ip-palette-basic [title="透明"]').click({ button: 'right' });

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

// できあがりの絵そのもの (16×16)
const apple = await canvas.evaluate((el) => el.toDataURL('image/png').split(',')[1]);
await writeFile(save('apple'), Buffer.from(apple, 'base64'));
await browser.close();
