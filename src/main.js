import { Editor } from './editor.js';
import {
  canOverwrite, pickHandleToOpen, pickHandleToSave, requestWrite, writeFile,
} from './file-access.js';
import { ColorPalette } from './palette/color-palette.js';
import {
  PngError, downloadPng, encodePng, pickPngFile, pngFileName, readPngFile,
} from './png/index.js';
import { Preview } from './preview.js';
import { loadSettings, saveSettings } from './settings.js';
import { browserStorage } from './storage.js';
import { CanvasView, MAX_ZOOM, MIN_ZOOM } from './view.js';

const $ = (selector) => document.querySelector(selector);

// 前回の設定。変わるたびにブラウザへ保存する
const storage = browserStorage();
const settings = loadSettings(storage);

function remember(changes) {
  Object.assign(settings, changes);
  saveSettings(storage, settings);
}

const editor = new Editor();
editor.colors = { fore: settings.fore, back: settings.back };
editor.penSizes = { pencil: settings.pencil, eraser: settings.eraser };
const palette = new ColorPalette($('#palette'), editor.colors);
// 画面に収まる倍率を決めるので、パレットを置いたあとに作る
const view = new CanvasView($('#viewport'), editor, { zoom: settings.zoom });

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
  view.updatePenFrame();
}

for (const input of toolInputs) input.addEventListener('change', () => selectTool(input.value));
for (const side of ['width', 'height']) {
  $(`#pen-${side}`).addEventListener('change', (event) => {
    editor.penSizes[editor.tool][side] = Number(event.target.value);
    remember({ [editor.tool]: editor.penSizes[editor.tool] });
  });
}
$('#replace').addEventListener('change', (event) => {
  editor.replaceMode = event.target.checked;
});

// 色
palette.addEventListener('colorchange', ({ detail: { target, color } }) => {
  editor.colors[target] = color;
  remember({ [target]: color });
});
// 幅が足りないときは、お気に入りと RGB とグレーを切り替えて見せる
const paletteTabs = [...document.querySelectorAll('[data-palette]')];
for (const tab of paletteTabs) {
  tab.addEventListener('click', () => {
    $('.palette-panel').dataset.shown = tab.dataset.palette;
    for (const other of paletteTabs) other.setAttribute('aria-pressed', String(other === tab));
  });
}
editor.addEventListener('colorpick', ({ detail: { color, previous } }) => {
  palette.setColor('fore', color, { previous });
  remember({ fore: color });
});

// ファイル
let fileName = '';
/** 上書きする先。まだないときと、上書きできないブラウザでは null */
let fileHandle = null;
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

async function openFile(file, handle = null) {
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
  fileHandle = handle;
  savedRevision = editor.revision;
  const note = info.hasPartialAlpha
    ? '半透明の画素はそのまま残ります。上から描くと、不透明か透明になります。'
    : '';
  showMessage(`${file.name} (${image.width}×${image.height}) を開きました。${note}`);
}

async function open() {
  if (canOverwrite) {
    const handle = await pickHandleToOpen();
    if (handle) await openFile(await handle.getFile(), handle);
  } else {
    const file = await pickPngFile();
    if (file) await openFile(file);
  }
}

async function saveByDownload() {
  const { revision } = editor;
  fileName = await downloadPng(editor.bitmap, fileName);
  savedRevision = revision;
  showMessage(`${fileName} をダウンロードしました。`);
}

/** 開いたファイルか、一度保存したファイルに上書きする。まだなければ保存先を選ぶ。 */
async function saveToFile(chooseFile) {
  let handle = chooseFile ? null : fileHandle;
  if (handle) {
    if (!(await requestWrite(handle))) {
      showMessage(`${handle.name} への上書きが許可されませんでした。「別名で保存」なら別のファイルに保存できます。`);
      return;
    }
  } else {
    handle = await pickHandleToSave(pngFileName(fileName));
    if (!handle) return;
  }
  const { revision } = editor;
  await writeFile(handle, await encodePng(editor.bitmap));
  fileHandle = handle;
  fileName = handle.name;
  savedRevision = revision;
  showMessage(`${fileName} に保存しました。`);
}

let saving = false;

async function save({ chooseFile = false } = {}) {
  if (saving || view.busy) return;
  saving = true;
  try {
    await (canOverwrite ? saveToFile(chooseFile) : saveByDownload());
  } catch (error) {
    // ファイルの移動、ディスクの空き不足、権限などは DOMException で届く
    if (error instanceof DOMException) {
      showMessage(`保存できませんでした。「別名で保存」を試してください。(${error.message})`);
    } else {
      showPngError(error);
    }
  } finally {
    saving = false;
  }
}

const saveAs = () => save({ chooseFile: true });

$('#open').addEventListener('click', open);
$('#save').addEventListener('click', () => save());
$('#save-as').addEventListener('click', saveAs);
$('#save-as').hidden = !canOverwrite;

document.addEventListener('dragover', (event) => event.preventDefault());
document.addEventListener('drop', async (event) => {
  event.preventDefault();
  const item = [...event.dataTransfer.items].find(({ kind }) => kind === 'file');
  if (!item) return;
  // どちらも、ドロップの処理の中ですぐに呼ばないと取り出せない
  const file = item.getAsFile();
  const handle = canOverwrite ? item.getAsFileSystemHandle() : null;
  if (file) await openFile(file, await handle);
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
view.addEventListener('zoomchange', () => {
  updateZoom();
  remember({ zoom: view.preferredZoom });
});

// グリッド
$('#grid-dots').checked = settings.gridDots;
$('#grid-guide').value = settings.gridGuide;

function showGrid() {
  view.setGrid({ dots: settings.gridDots, guide: settings.gridGuide });
}

function updateGrid() {
  remember({
    gridDots: $('#grid-dots').checked,
    gridGuide: Number($('#grid-guide').value),
  });
  showGrid();
}

$('#grid-dots').addEventListener('change', updateGrid);
$('#grid-guide').addEventListener('change', updateGrid);

// 実寸のプレビュー
const preview = new Preview($('.preview'), $('#viewport'), editor, view, settings.previewPosition);
preview.addEventListener('move', () => remember({ previewPosition: preview.position }));

function showPreview(shown) {
  remember({ preview: shown });
  $('.preview').hidden = !shown;
  $('#show-preview').checked = shown;
}

$('#show-preview').addEventListener('change', (event) => showPreview(event.target.checked));
$('#hide-preview').addEventListener('click', () => showPreview(false));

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

/**
 * Tab は元アプリと同じく色を戻すキーだが、ブラウザではボタン間の移動にも使う。
 * マウスやペンを使ったあとは色を戻し、Shift + Tab を押すか、キーボードだけで使う間は移動にする。
 */
let tabRecallsColor = false;
document.addEventListener('pointerdown', () => { tabRecallsColor = true; }, { capture: true });

function handleTab(event) {
  if (event.shiftKey) tabRecallsColor = false;
  if (!tabRecallsColor) return;
  event.preventDefault();
  if (event.repeat) return;
  if (event.altKey) palette.blendWithPrevious();
  else palette.recallPrevious();
}

document.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (event.metaKey || event.ctrlKey) {
    const command = { z: event.shiftKey ? redo : undo, y: redo, o: open, s: event.shiftKey && canOverwrite ? saveAs : save }[key];
    if (!command) return;
    event.preventDefault();
    if (!event.repeat || command === undo || command === redo) command();
    return;
  }
  if (key === 'tab') {
    handleTab(event);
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
showGrid();
showPreview(settings.preview);
