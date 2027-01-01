import { Editor } from './editor.js';
import { ColorPalette } from './palette/color-palette.js';
import { PngError, downloadPng, pickPngFile, readPngFile } from './png/index.js';
import { CanvasView, MAX_ZOOM, MIN_ZOOM } from './view.js';

const $ = (selector) => document.querySelector(selector);

const editor = new Editor();
const palette = new ColorPalette($('#palette'), editor.colors);
// 画面に収まる倍率を決めるので、パレットを置いたあとに作る
const view = new CanvasView($('#viewport'), editor);

// ツール
const toolInputs = [...document.querySelectorAll('input[name="tool"]')];

function selectTool(tool) {
  editor.tool = tool;
  for (const input of toolInputs) input.checked = input.value === tool;
  const pen = editor.penSizes[tool];
  $('#pen-options').hidden = !pen;
  $('#bucket-options').hidden = tool !== 'bucket';
  if (pen) {
    $('#pen-width').value = pen.width;
    $('#pen-height').value = pen.height;
  }
}

for (const input of toolInputs) input.addEventListener('change', () => selectTool(input.value));
for (const side of ['width', 'height']) {
  $(`#pen-${side}`).addEventListener('change', (event) => {
    editor.penSizes[editor.tool][side] = Number(event.target.value);
  });
}
$('#replace').addEventListener('change', (event) => {
  editor.replaceMode = event.target.checked;
});

// 色
palette.addEventListener('colorchange', ({ detail: { target, color } }) => {
  editor.colors[target] = color;
});
// 幅が足りないときは、お気に入りと RGB とグレーを切り替えて見せる
const paletteTabs = [...document.querySelectorAll('[data-palette]')];
for (const tab of paletteTabs) {
  tab.addEventListener('click', () => {
    $('.palette-panel').dataset.shown = tab.dataset.palette;
    for (const other of paletteTabs) other.setAttribute('aria-pressed', String(other === tab));
  });
}
editor.addEventListener('colorpick', ({ detail: color }) => palette.setColor('fore', color));

// ファイル
let fileName = '';
let savedRevision = editor.revision;

const hasUnsavedChanges = () => editor.revision !== savedRevision;

function showMessage(text) {
  $('#message').textContent = text;
}

/** PNG の失敗を画面に出す。それ以外は不具合なので隠さない。 */
function showPngError(error) {
  if (!(error instanceof PngError)) throw error;
  showMessage(error.message);
}

async function openFile(file) {
  let result;
  try {
    result = await readPngFile(file);
  } catch (error) {
    showPngError(error);
    return;
  }
  if (hasUnsavedChanges() && !confirm('今の絵は保存されていません。破棄して開きますか?')) return;
  const { image, info } = result;
  view.cancelAction();
  editor.load(image);
  fileName = file.name;
  savedRevision = editor.revision;
  const note = info.hasPartialAlpha
    ? '半透明の画素はそのまま残ります。上から描くと、不透明か透明になります。'
    : '';
  showMessage(`${file.name} (${image.width}×${image.height}) を開きました。${note}`);
}

async function open() {
  const file = await pickPngFile();
  if (file) await openFile(file);
}

async function save() {
  if (view.busy) return;
  const { revision } = editor;
  try {
    fileName = await downloadPng(editor.bitmap, fileName);
  } catch (error) {
    showPngError(error);
    return;
  }
  savedRevision = revision;
  showMessage(`${fileName} をダウンロードしました。`);
}

$('#open').addEventListener('click', open);
$('#save').addEventListener('click', save);

document.addEventListener('dragover', (event) => event.preventDefault());
document.addEventListener('drop', (event) => {
  event.preventDefault();
  const [file] = event.dataTransfer.files;
  if (file) openFile(file);
});

// 取り消し
function undo() {
  if (!view.busy) editor.undo();
}

function redo() {
  if (!view.busy) editor.redo();
}

function updateHistoryButtons() {
  $('#undo').disabled = !editor.canUndo;
  $('#redo').disabled = !editor.canRedo;
}

$('#undo').addEventListener('click', undo);
$('#redo').addEventListener('click', redo);
editor.addEventListener('change', updateHistoryButtons);

// 倍率
function updateZoom() {
  $('#zoom').value = view.zoom;
  $('#zoom-in').disabled = view.zoom === MAX_ZOOM;
  $('#zoom-out').disabled = view.zoom === MIN_ZOOM;
}

const zoomIn = () => view.setZoom(view.zoom * 2);
const zoomOut = () => view.setZoom(view.zoom / 2);
$('#zoom-in').addEventListener('click', zoomIn);
$('#zoom-out').addEventListener('click', zoomOut);
$('#zoom').addEventListener('change', (event) => view.setZoom(Number(event.target.value)));
view.addEventListener('zoomchange', updateZoom);

// グリッド
function updateGrid() {
  view.setGrid({ dots: $('#grid-dots').checked, guide: Number($('#grid-guide').value) });
}

$('#grid-dots').addEventListener('change', updateGrid);
$('#grid-guide').addEventListener('change', updateGrid);

// 開いたメニューは、外を押すか Esc で閉じる
document.addEventListener('pointerdown', (event) => {
  const menu = $('.menu[open]');
  if (menu && !menu.contains(event.target)) menu.open = false;
});

// キーボード
const KEYS = {
  // 元アプリと同じく、もう一度押すと鉛筆と消しゴムが入れ替わる
  p: () => selectTool(editor.tool === 'pencil' ? 'eraser' : 'pencil'),
  e: () => selectTool(editor.tool === 'eraser' ? 'pencil' : 'eraser'),
  i: () => selectTool('eyedropper'),
  k: () => selectTool('bucket'),
  b: () => selectTool('bucket'),
  g: () => $('#grid-dots').click(),
  '+': zoomIn,
  '=': zoomIn,
  '-': zoomOut,
};

document.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (event.metaKey || event.ctrlKey) {
    const command = { z: event.shiftKey ? redo : undo, y: redo, o: open, s: save }[key];
    if (!command) return;
    event.preventDefault();
    if (!event.repeat || command === undo || command === redo) command();
    return;
  }
  if (key === 'escape') {
    const menu = $('.menu[open]');
    if (menu) menu.open = false;
  }
  if (event.repeat || event.altKey || event.target instanceof HTMLSelectElement) return;
  KEYS[key]?.();
});

window.addEventListener('beforeunload', (event) => {
  if (hasUnsavedChanges()) event.preventDefault();
});

selectTool(editor.tool);
updateHistoryButtons();
updateZoom();
updateGrid();
