import { ColorPicker } from './color-picker.js';
import { Editor } from './editor.js';
import { CanvasView, MAX_ZOOM, MIN_ZOOM } from './view.js';

const $ = (selector) => document.querySelector(selector);

const editor = new Editor();
const view = new CanvasView($('#viewport'), editor);
const picker = new ColorPicker($('#colors'), editor.colors);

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
picker.addEventListener('colorchange', ({ detail: { target, color } }) => {
  editor.colors[target] = color;
});
editor.addEventListener('colorpick', ({ detail: color }) => picker.setColor('fore', color));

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

// キーボード
const KEYS = {
  p: () => selectTool('pencil'),
  e: () => selectTool('eraser'),
  i: () => selectTool('eyedropper'),
  b: () => selectTool('bucket'),
  g: () => $('#grid-dots').click(),
  '+': zoomIn,
  '=': zoomIn,
  '-': zoomOut,
};

document.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (event.metaKey || event.ctrlKey) {
    const isRedo = (key === 'z' && event.shiftKey) || key === 'y';
    if (!isRedo && key !== 'z') return;
    event.preventDefault();
    if (isRedo) redo();
    else undo();
    return;
  }
  if (event.altKey || event.target instanceof HTMLSelectElement) return;
  KEYS[key]?.();
});

// まだ保存できないので、描いた絵を閉じる前に確かめる
window.addEventListener('beforeunload', (event) => {
  if (editor.canUndo) event.preventDefault();
});

selectTool(editor.tool);
updateHistoryButtons();
updateZoom();
updateGrid();
