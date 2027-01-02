import { isAnimated } from './animation.js';
import { Autosave } from './autosave.js';
import { Bitmap } from './bitmap.js';
import { ChoiceDialog } from './choice-dialog.js';
import { DraftStore } from './draft-store.js';
import { Editor } from './editor.js';
import {
  canOverwrite, download, pickFile, pickHandleToOpen, pickHandleToSave, requestWrite, writeFile,
} from './file-access.js';
import { fileNameFor } from './file-name.js';
import { FileError } from './file-error.js';
import { FigureDialog } from './figure-dialog.js';
import { chooseLanguage, chosenLanguage, joinSentences, t, translatePage } from './i18n.js';
import { hasPartialAlpha, readImageFile, resizePicture, toImageData } from './image-file.js';
import { MAX_PIXELS, enlargementOf, isLarge } from './image-size.js';
import { LayerPanel } from './layer-panel.js';
import { createLayer } from './layers.js';
import { isHomeScreenApp, setUpManual } from './manual-dialog.js';
import { OraError, decodeOra, encodeOra, isZip } from './ora/index.js';
import { decodeBlend, encodeBlend, isJson } from './palette/blend-file.js';
import { ColorPalette } from './palette/color-palette.js';
import { WHITE } from './palette/colors.js';
import { FIXED_MARKS, usedMarks } from './palette/marks.js';
import { PatternPicker } from './pattern-picker.js';
import { isSolid } from './patterns.js';
import { showPhoneNotice } from './phone-notice.js';
import { PngError, decodePng, encodePng, isPng } from './png/index.js';
import { Preview } from './preview.js';
import { ReduceDialog } from './reduce-dialog.js';
import { REDUCTIONS } from './reduce.js';
import { BUILT_IN_SHAPES, MAX_SHAPES, decodeShapes, encodeShapes, readShapes, sameShape } from './repeat.js';
import { RotateDialog } from './rotate-dialog.js';
import { loadSettings, saveSettings } from './settings.js';
import { ShapeDialog } from './shape-dialog.js';
import { ShapePicker } from './shape-picker.js';
import { ShrinkDialog } from './shrink-dialog.js';
import { NewImageDialog, ResizeDialog } from './size-dialogs.js';
import { browserStorage } from './storage.js';
import { isSamePicture, pictureFrom, readPicture, writePicture } from './system-clipboard.js';
import { TextDialog } from './text-dialog.js';
import { CanvasView, MAX_ZOOM, MIN_ZOOM } from './view.js';

const $ = (selector) => document.querySelector(selector);

// ほかの部品が画面の文を使うので、いちばん先に今の言語にする
translatePage();

// 前回の設定。変わるたびにブラウザへ保存する
const storage = browserStorage();
const settings = loadSettings(storage);

function remember(changes) {
  Object.assign(settings, changes);
  saveSettings(storage, settings);
}

/** 新しい絵の背景の選び方を、色にする。 */
const fillColor = (fill) => ({ white: WHITE, transparent: null, back: settings.back })[fill];

// 前回の「新規」と同じ大きさと背景で始める
const { width: startWidth, height: startHeight, fill: startFill } = settings.newImage;
const editor = new Editor(startWidth, startHeight, fillColor(startFill));
editor.colors = { fore: settings.fore, back: settings.back };
editor.masksToSelection = settings.masksToSelection;
editor.alpha = settings.alpha;
editor.blends = settings.blends;
editor.penSizes = { pencil: settings.pencil, eraser: settings.eraser };
const palette = new ColorPalette($('#palette'), { ...editor.colors, foreOptions: $('#opacity-options') });
// 画面に収まる倍率を決めるので、パレットを置いたあとに作る
const view = new CanvasView($('#viewport'), editor, { zoom: settings.zoom });

// ツール
const toolInputs = [...document.querySelectorAll('input[name="tool"]')];

function selectTool(tool) {
  editor.tool = tool;
  for (const input of toolInputs) input.checked = input.value === tool;
  // キーボードだけで使うときは、フォーカスの枠も選んだツールに移す
  if (toolInputs.includes(document.activeElement)) toolInputs.find((input) => input.checked).focus();
  const pen = editor.penSizes[tool];
  $('#pen-options').hidden = !pen;
  $('#line-options').hidden = !pen;
  if (!pen) setDotMode(false);
  $('#pattern-options').hidden = tool !== 'bucket';
  $('#bucket-options').hidden = tool !== 'bucket';
  $('#mask-options').hidden = !pen && tool !== 'bucket';
  $('#select-options').hidden = tool !== 'select';
  $('#selection-options').hidden = tool !== 'select';
  if (pen) showPenSize(pen);
  view.updatePenFrame();
}

for (const input of toolInputs) input.addEventListener('change', () => selectTool(input.value));

// 鉛筆と消しゴムの大きさ。マス目の左上から選んだマスまでが、描く形になる
const MAX_PEN_SIZE = 4;
const penSizeCells = [];
for (let height = 1; height <= MAX_PEN_SIZE; height += 1) {
  for (let width = 1; width <= MAX_PEN_SIZE; width += 1) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'pen-size';
    input.setAttribute('aria-label', t`幅 ${width}、高さ ${height}`);
    input.addEventListener('change', () => setPenSize(width, height));
    label.append(input);
    $('.pen-sizes').append(label);
    penSizeCells.push({ width, height, label, input });
  }
}

function showPenSize(pen) {
  $('#pen-size-value').textContent = `${pen.width} × ${pen.height}`;
  for (const { width, height, label, input } of penSizeCells) {
    input.checked = width === pen.width && height === pen.height;
    label.classList.toggle('covered', width <= pen.width && height <= pen.height);
  }
}

/** 範囲を超えた大きさは、いちばん近い大きさにする。 */
function setPenSize(width, height) {
  const clamp = (size) => Math.min(Math.max(size, 1), MAX_PEN_SIZE);
  const pen = { width: clamp(width), height: clamp(height) };
  editor.penSizes[editor.tool] = pen;
  remember({ [editor.tool]: pen });
  showPenSize(pen);
  view.updatePenFrame();
}

function resizePen(dx, dy) {
  const pen = editor.penSizes[editor.tool];
  if (pen && !view.busy) setPenSize(pen.width + dx, pen.height + dy);
}

// ラジオボタンの矢印キーは1列の並びとして動くので、マス目の向きに合わせる
$('.pen-sizes').addEventListener('keydown', (event) => {
  const step = {
    ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
  }[event.key];
  if (!step) return;
  event.preventDefault();
  resizePen(...step);
  penSizeCells.find(({ input }) => input.checked).input.focus();
});

// 線の形
const shapePicker = new ShapePicker($('.line-shapes'), settings.shapes);
shapePicker.addEventListener('change', () => { editor.repeatShape = shapePicker.shape; });

function setShapes(shapes) {
  remember({ shapes });
  shapePicker.update(shapes);
}

// キーで打つ
function setDotMode(on) {
  $('#dot-mode').checked = on;
  if (on === (editor.dotPoint !== null)) return;
  const { x, y } = view.centerInImage;
  editor.dotPoint = on ? { x: Math.floor(x), y: Math.floor(y) } : null;
  // スペースやリターンが、チェックやボタンを押すキーにならないようにする
  if (on) document.activeElement.blur();
}

$('#dot-mode').addEventListener('change', (event) => setDotMode(event.target.checked));

// 不透明度。画素には 1〜255 で入れ、画面には % で見せる
const opacityInputs = [...document.querySelectorAll('input[name="opacity"]')];

/** 不透明度を % にする。ほとんど透明や、ほとんど不透明な色を、0% や 100% とは見せない。 */
function opacityPercent() {
  const { alpha } = editor;
  return alpha === 255 ? 100 : Math.min(Math.max(Math.round(alpha / 2.55), 1), 99);
}

function showOpacity() {
  const percent = opacityPercent();
  for (const input of opacityInputs) input.checked = Number(input.value) === percent;
  palette.setOpacity(percent);
}

function setOpacity(percent) {
  editor.alpha = Math.round((percent * 255) / 100);
  remember({ alpha: editor.alpha });
  showOpacity();
}

function setBlends(blends) {
  editor.blends = blends;
  remember({ blends });
  $('#replaces-color').checked = !blends;
}

for (const input of opacityInputs) input.addEventListener('change', () => setOpacity(Number(input.value)));
$('#replaces-color').addEventListener('change', (event) => setBlends(!event.target.checked));
setBlends(editor.blends);

// 塗りの模様
const patternPicker = new PatternPicker($('.patterns'), $('#pattern-set'), settings.patternSet, editor.colors);
patternPicker.addEventListener('change', () => {
  editor.pattern = patternPicker.pattern;
  remember({ patternSet: patternPicker.set });
});
$('#replace').addEventListener('change', (event) => {
  editor.replaceMode = event.target.checked;
});
$('#mask').checked = editor.masksToSelection;
$('#mask').addEventListener('change', (event) => {
  editor.masksToSelection = event.target.checked;
  remember({ masksToSelection: editor.masksToSelection });
});

// 色
palette.addEventListener('colorchange', ({ detail: { target, color } }) => {
  editor.colors[target] = color;
  remember({ [target]: color });
  patternPicker.update(editor.colors);
});
// 幅が足りないときは、お気に入りと RGB とグレーを切り替えて見せる
const paletteTabs = [...document.querySelectorAll('[data-palette]')];
for (const tab of paletteTabs) {
  tab.addEventListener('click', () => {
    $('.palette-panel').dataset.shown = tab.dataset.palette;
    for (const other of paletteTabs) other.setAttribute('aria-pressed', String(other === tab));
  });
}
editor.addEventListener('colorpick', ({ detail: { color, alpha, previous } }) => {
  palette.setColor('fore', color, { previous });
  remember({ fore: color, alpha });
  patternPicker.update(editor.colors);
  showOpacity();
});

// ファイル
let fileName = '';
/** 上書きする先。まだないときと、上書きできないブラウザでは null */
let fileHandle = null;
let savedRevision = editor.revision;
/** 何も描いていない、新しい絵の目印 */
let blankRevision = editor.revision;

const hasUnsavedChanges = () => editor.revision !== savedRevision;

/** 保存していない絵があれば、捨ててよいか確かめる。 */
const confirmDiscard = (question) =>
  !hasUnsavedChanges() || confirm(joinSentences(t('今の絵は保存されていません。'), question));

function showMessage(text) {
  $('#message').textContent = text;
}

/** ファイルの中身による失敗を画面に出す。それ以外は不具合なので隠さない。 */
function showFileError(error) {
  if (![PngError, OraError, FileError].some((type) => error instanceof type)) throw error;
  showMessage(error.message);
}

const shrinkDialog = new ShrinkDialog($('#shrink-dialog'));
const PARTIAL_ALPHA_NOTE = t('半透明の画素があります。スポイトで色と不透明度を拾えます。');

/** PNG 以外の画像を読む。元のファイルを PNG で上書きしないように、copies を付けて返す。取りやめたときは null */
async function decodeByBrowser(file, bytes) {
  const image = await readImageFile(file);
  try {
    const size = isLarge(image)
      ? await shrinkDialog.askToOpen(image, (choice) => toImageData(image, choice))
      : image;
    if (!size) return null;
    const data = toImageData(image, size);
    const notes = [
      size.width === image.width ? '' : t`元の ${image.width}×${image.height} から縮小しました。`,
      isAnimated(bytes) ? t('動く画像なので、1コマ目だけを開きました。') : '',
      hasPartialAlpha(data) ? PARTIAL_ALPHA_NOTE : '',
      t('保存すると PNG の別のファイルになり、元のファイルは変わりません。'),
    ];
    return { size: data, load: () => editor.load(data), note: joinSentences(...notes), copies: true };
  } finally {
    image.close();
  }
}

/** 中身を読み、絵を差し替える関数と、知らせることを返す。取りやめたときは null */
async function decodeFile(file, bytes) {
  if (isZip(bytes)) {
    const { layers, active, simplified } = await decodeOra(bytes);
    return {
      size: active.bitmap,
      load: () => editor.loadLayers(layers, active),
      note: simplified
        ? t('グループや重ね方など、IconParty で扱えない情報は省きました。上書きすると失われます。')
        : '',
    };
  }
  if (!isPng(bytes)) return decodeByBrowser(file, bytes);
  const { image, info } = await decodePng(bytes);
  return {
    size: image,
    load: () => editor.load(image),
    note: info.hasPartialAlpha ? PARTIAL_ALPHA_NOTE : '',
  };
}

async function openFile(file, handle = null) {
  let opened;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (isJson(bytes)) {
      palette.loadBlend(decodeBlend(bytes));
      showMessage(t`${file.name} をブレンドパレットに読み込み、ロックしました。`);
      return;
    }
    opened = await decodeFile(file, bytes);
  } catch (error) {
    showFileError(error);
    return;
  }
  if (!opened || !confirmDiscard(t('破棄して開きますか?'))) return;
  const { size, load, note, copies = false } = opened;
  view.cancelAction();
  // 名前で保存の形式を決めるので、絵より先に替える
  fileName = copies ? fileNameFor(file.name, 'png') : file.name;
  fileHandle = copies ? null : handle;
  load();
  savedRevision = editor.revision;
  showMessage(joinSentences(t`${file.name} (${size.width}×${size.height}) を開きました。`, note));
}

async function open() {
  if (canOverwrite) {
    const handle = await pickHandleToOpen();
    if (handle) await openFile(await handle.getFile(), handle);
  } else {
    const file = await pickFile();
    if (file) await openFile(file);
  }
}

const isOra = (name) => /\.ora$/i.test(name);

/** レイヤーが 2 枚以上あるか、.ora を開いていれば、レイヤーを残す形式で保存する。 */
const saveFormat = () => (editor.layers.length > 1 || isOra(fileName) ? 'ora' : 'png');

const encodeAs = (format) =>
  (format === 'ora' ? encodeOra(editor.layers, editor.activeLayer) : encodePng(editor.image));

/**
 * ダウンロードを頼んだあとに知らせる文。iPad の Safari などは、このあとで、ダウンロードするかどうかを尋ねる。
 * iPad でホーム画面から開くと、ダウンロードにならず、渡す先を選ぶ画面が出る。
 */
function downloadNote(name) {
  if (!isHomeScreenApp() || navigator.maxTouchPoints === 0) return t`${name} のダウンロードを始めます。`;
  return /\.png$/i.test(name)
    ? t`${name} は、出てきた画面の共有ボタンから「画像を保存」を選ぶと、写真アプリに入ります。`
    : t`${name} は、出てきた画面の共有ボタンから「"ファイル"に保存」を選ぶと残ります。`;
}

async function saveByDownload(format) {
  const { revision } = editor;
  const name = fileNameFor(fileName, format);
  download(await encodeAs(format), name, format);
  fileName = name;
  savedRevision = revision;
  autosave?.schedule();
  showMessage(downloadNote(fileName));
}

/** 開いたファイルか、一度保存したファイルに上書きする。まだないか、形式が違えば保存先を選ぶ。 */
async function saveToFile(format, chooseFile) {
  const canReuse = fileHandle && isOra(fileHandle.name) === (format === 'ora');
  let handle = chooseFile || !canReuse ? null : fileHandle;
  if (handle) {
    if (!(await requestWrite(handle))) {
      showMessage(t`${handle.name} への上書きが許可されませんでした。「別名で保存」なら別のファイルに保存できます。`);
      return;
    }
  } else {
    handle = await pickHandleToSave(fileNameFor(fileName, format), format);
    if (!handle) return;
  }
  const { revision } = editor;
  await writeFile(handle, await encodeAs(format));
  fileHandle = handle;
  fileName = handle.name;
  savedRevision = revision;
  autosave?.schedule();
  showMessage(t`${fileName} に保存しました。`);
}

/** 画像などを別のファイルに書き出す。編集中の絵は、保存していないままにする。 */
async function exportFile(encode, name, format) {
  if (!canOverwrite) {
    download(await encode(), name, format);
    showMessage(downloadNote(name));
    return;
  }
  const handle = await pickHandleToSave(name, format);
  if (!handle) return;
  await writeFile(handle, await encode());
  showMessage(t`${handle.name} に書き出しました。`);
}

let saving = false;

/** 保存や書き出しを、重ならないように行い、失敗を画面に出す。 */
async function write(action) {
  if (saving || view.busy) return;
  saving = true;
  try {
    await action();
  } catch (error) {
    // ファイルの移動、ディスクの空き不足、権限などは DOMException で届く
    if (error instanceof DOMException) {
      showMessage(t`保存できませんでした。別のファイルを選んで試してください。(${error.message})`);
    } else {
      showFileError(error);
    }
  } finally {
    saving = false;
  }
}

const save = ({ chooseFile = false } = {}) =>
  write(() => (canOverwrite ? saveToFile(saveFormat(), chooseFile) : saveByDownload(saveFormat())));
const saveAs = () => save({ chooseFile: true });
const exportPng = () => write(() => exportFile(() => encodePng(editor.image), fileNameFor(fileName, 'png'), 'png'));
const exportSelection = () => write(async () => {
  const image = editor.cropSelected();
  if (!image) {
    showMessage(t('画像の中に、選んだ所がありません。'));
    return;
  }
  const whole = fileNameFor(fileName, 'png');
  await exportFile(() => encodePng(image), whole.replace(/\.png$/, t('-選択部分.png')), 'png');
});
const exportBlend = () =>
  write(() => exportFile(() => encodeBlend(palette.blendSource), t('ブレンドパレット.json'), 'json'));

$('#open').addEventListener('click', open);
$('#save').addEventListener('click', () => save());
$('#save-as').addEventListener('click', saveAs);
$('#save-as').hidden = !canOverwrite;
for (const [id, action] of [['export', exportPng], ['export-selection', exportSelection], ['export-blend', exportBlend]]) {
  $(`#${id}`).addEventListener('click', () => {
    $('#export-menu').open = false;
    document.activeElement.blur();
    action();
  });
}

// 新規作成と画像サイズ
function createImage({ width, height, fill }) {
  if (!confirmDiscard(t('破棄して新しく作りますか?'))) return false;
  fileName = '';
  fileHandle = null;
  editor.load(new Bitmap(width, height, fillColor(fill)));
  savedRevision = editor.revision;
  blankRevision = editor.revision;
  remember({ newImage: { width, height, fill } });
  showMessage(t`${width}×${height} の新しい絵を作りました。`);
  return true;
}

/** 大きさを選ぶ画面の見本を作る関数 */
const resizerOf = (picture) => (choice) => resizePicture(picture, choice);

const shrunkNote = (original, { width }) =>
  (width < original.width ? t`元の ${original.width}×${original.height} から縮めました。` : '');

/** クリップボードの絵を、新しい絵として開く。まだ保存していない絵として扱う。 */
async function newFromClipboard() {
  if (view.busy || saving) return;
  const { picture, problem } = await readClipboard();
  if (!picture) {
    showMessage(problem);
    return;
  }
  if (view.busy || saving || isDialogOpen()) return;
  const size = isLarge(picture)
    ? await shrinkDialog.askToOpen(picture, resizerOf(picture), { enlargement: enlargementOf(picture) })
    : picture;
  if (!size || !confirmDiscard(t('破棄して、クリップボードの絵を開きますか?'))) return;
  const opened = resizePicture(picture, size);
  fileName = '';
  fileHandle = null;
  editor.load(opened);
  savedRevision = null;
  const note = t`クリップボードの絵 (${opened.width}×${opened.height}) を開きました。`;
  showMessage(joinSentences(note, shrunkNote(picture, opened), problem));
}

$('#new-from-clipboard').addEventListener('click', () => {
  $('#new-dialog').close();
  newFromClipboard();
});

const newImageDialog = new NewImageDialog($('#new-dialog'), settings.newImage, createImage);
const resizeDialog = new ResizeDialog($('#resize-dialog'), ({ fill, ...options }) => {
  editor.resize({ ...options, fill: fillColor(fill) });
});

// 保存の途中で別の絵に替えると、前の絵のファイルに上書きしてしまう
$('#new').addEventListener('click', () => {
  if (!view.busy && !saving) newImageDialog.open();
});
$('#resize').addEventListener('click', () => {
  if (!view.busy) resizeDialog.open(editor.bitmap);
});

function showImageSize() {
  $('#image-size').textContent = `${editor.bitmap.width}×${editor.bitmap.height}`;
}

editor.addEventListener('load', showImageSize);
editor.addEventListener('resize', showImageSize);

/** 新規作成などの画面が開いている間は、後ろの絵を変えない。 */
const isDialogOpen = () => $('dialog[open]') !== null;

/** 文字を打っている間は、キーをショートカットに使わない。 */
const isTyping = (event) => event.target.matches?.('input[type="text"]') ?? false;

document.addEventListener('dragover', (event) => event.preventDefault());
document.addEventListener('drop', async (event) => {
  event.preventDefault();
  if (isDialogOpen()) return;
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

function updateEditButtons() {
  $('#undo').disabled = !editor.canUndo;
  $('#redo').disabled = !editor.canRedo;
  for (const id of ['deselect', 'invert', 'cut', 'copy', 'delete', 'fill', 'outline', 'expand', 'shrink', 'border', 'export-selection']) $(`#${id}`).disabled = !editor.selection;
  $('#exchange').disabled = !editor.selection?.floating;
  $('#resize-selected').disabled = !editor.selection;
}

$('#undo').addEventListener('click', undo);
$('#redo').addEventListener('click', redo);
editor.addEventListener('change', updateEditButtons);

// 選択範囲
const shapeInputs = [...document.querySelectorAll('input[name="select-shape"]')];

function selectShape(shape) {
  editor.selectShape = shape;
  for (const input of shapeInputs) {
    input.checked = input.value === shape;
    if (input.checked) $('#select-shape-name').textContent = input.getAttribute('aria-label');
  }
  $('#apart-option').hidden = shape !== 'color';
  $('#trim-option').hidden = shape === 'color';
}

/** 選択ツールにする。もう選択ツールなら、選び方を順に切り替える。 */
function selectToolOrNextShape() {
  if (editor.tool !== 'select') {
    selectTool('select');
    return;
  }
  const next = shapeInputs.findIndex((input) => input.checked) + 1;
  selectShape(shapeInputs[next % shapeInputs.length].value);
}

for (const input of shapeInputs) input.addEventListener('change', () => selectShape(input.value));
const combineInputs = [...document.querySelectorAll('input[name="combine-mode"]')];

function setCombineMode(mode) {
  editor.combineMode = mode;
  for (const input of combineInputs) input.checked = input.value === mode;
}

for (const input of combineInputs) {
  input.addEventListener('change', () => setCombineMode(input.value));
}
$('#trim').addEventListener('change', (event) => {
  editor.trimsBlank = event.target.checked;
});
$('#apart').addEventListener('change', (event) => {
  editor.selectsApart = event.target.checked;
});

function selectAll() {
  if (view.busy) return;
  selectTool('select');
  editor.selectAll();
}

function deselect() {
  if (!view.busy) editor.deselect();
}

/** 選んだ絵をすぐに動かせるように、選択ツールにする。 */
function autoSelect() {
  if (view.busy) return;
  const selected = editor.autoSelect();
  if (!selected) {
    showMessage(t('白と透明のほかに、選ぶ所がありません。'));
    return;
  }
  selectTool('select');
  setCombineMode('new');
  showMessage(selected === 'painted' ? t('直前に描いた所を選びました。') : t('外側の白と透明を除いて選びました。'));
}

/** 反転したあとの範囲に続けて描けるように、ツールは変えない。 */
function invertSelection() {
  if (!view.busy) editor.invertSelection();
}

const MAX_RESHAPE_DOTS = 8;
for (let dots = 1; dots <= MAX_RESHAPE_DOTS; dots += 1) {
  $('#reshape-dots').add(new Option(t`${dots}ドット`, dots));
}

const reshapeOptions = () => ({
  dots: Number($('#reshape-dots').value),
  corners: $('#reshape-corners').checked,
});

const NO_OUTSIDE = t('画像の中に、選択範囲の外側がありません。');

/** 範囲を広げる、狭める、縁だけにする。続けて描けるように、ツールは変えない。 */
function reshapeSelection(kind) {
  if (view.busy) return;
  const changed = editor.reshapeSelection(kind, reshapeOptions());
  const failure = {
    expand: t('これ以上は広げられません。'),
    shrink: t('これ以上狭めると、選ぶ所がなくなります。'),
    border: NO_OUTSIDE,
  }[kind];
  showMessage(changed ? '' : failure);
}

/** F キーはどのツールでも使えるので、半透明や模様で塗ったことを知らせる文 */
const opacityNote = () => (editor.alpha === 255 ? '' : t`不透明度 ${opacityPercent()}% で`);
const patternNote = () => (isSolid(editor.pattern) ? '' : t('バケツの模様で'));

function fill() {
  if (view.busy) return;
  if (!editor.fill()) return;
  const place = editor.selection ? t('選んだ所') : t('絵の全体');
  showMessage(t`${place}を${patternNote()}${opacityNote()}塗りました。`);
}

/** 隠れているレイヤーなら、変えられないことを知らせて false を返す。 */
function canEdit() {
  const { name, visible } = editor.activeLayer;
  if (!visible) showMessage(t`「${name}」は隠れているので変えられません。レイヤーの一覧で、目の印を押すと表示されます。`);
  return visible;
}

editor.addEventListener('blocked', canEdit);

function outline() {
  if (view.busy || !canEdit()) return;
  const options = reshapeOptions();
  const painted = editor.outlineSelection(options);
  showMessage(painted ? t`${opacityNote()}${options.dots}ドットの太さでふちどりました。` : NO_OUTSIDE);
}

/**
 * 最後にここでコピーしてから、ほかのアプリに移っていないかどうか。
 * その間は、クリップボードを読まずに、コピーした絵をそのまま貼れる。
 */
let copiedLast = false;
window.addEventListener('blur', () => { copiedLast = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden) copiedLast = false; });

/** ほかのアプリでも貼れるように、パソコンやタブレットのクリップボードにも入れる。 */
function copy() {
  if (view.busy || !editor.selection) return;
  editor.copySelection();
  copiedLast = true;
  const { copied } = editor;
  const text = t`${copied.width}×${copied.height} ドットをコピーしました。`;
  showMessage(text);
  writePicture(encodePng(copied, { indexed: false })).then((written) => {
    if (written || $('#message').textContent !== text) return;
    showMessage(tjoinSentences(text, t('ブラウザの制限で、貼り付けられるのは IconParty の中だけです。')));
  });
}

function deleteSelection() {
  if (!view.busy) editor.deleteSelection();
}

function cut() {
  copy();
  deleteSelection();
}

const NO_PICTURE = t('クリップボードに、貼り付けられる絵がありません。');
const CANNOT_READ = t('ブラウザの制限か設定で、クリップボードを読めませんでした。');

/** クリップボードから受け取る画素数の上限。6K や 8K の画面を写した絵も、縮めて使えるようにする */
const MAX_CLIPBOARD_PIXELS = 8192 * 4320;

async function decodePicture(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (isPng(bytes)) return (await decodePng(bytes, { maxPixels: MAX_CLIPBOARD_PIXELS })).image;
  const image = await readImageFile(blob);
  try {
    if (image.width * image.height > MAX_PIXELS) {
      throw new FileError(t('クリップボードの画像が大きすぎます。ファイルにして「開く」で開くと、縮めて使えます。'));
    }
    return toImageData(image, image);
  } finally {
    image.close();
  }
}

/** クリップボードから届いた画像を絵にする。ここでコピーした絵が戻ってきたのなら、色のずれない元の絵にする。 */
async function toPicture(blob) {
  const image = await decodePicture(blob);
  const { copied } = editor;
  if (copied && isSamePicture(copied, image)) return copied;
  const picture = new Bitmap(image.width, image.height);
  picture.data.set(image.data);
  return picture;
}

/**
 * ボタンなどから、クリップボードの絵を読む。読めなければ、ここでコピーした絵にする。
 * @returns {Promise<{picture: Bitmap | null, problem: string}>} problem は利用者に知らせること
 */
async function readClipboard() {
  if (copiedLast) return { picture: editor.copied, problem: '' };
  const { picture, refused } = await readPicture();
  if (picture) {
    try {
      return { picture: await toPicture(picture), problem: '' };
    } catch (error) {
      if (!(error instanceof PngError || error instanceof FileError)) throw error;
      return { picture: null, problem: error.message };
    }
  }
  const { copied } = editor;
  if (!refused) return { picture: copied, problem: copied ? '' : NO_PICTURE };
  return {
    picture: copied,
    problem: joinSentences(CANNOT_READ, copied && t('IconParty の中でコピーした絵を使いました。')),
  };
}

/**
 * 今の画像より大きい絵は、大きさを尋ねてから貼る。
 * @param {Bitmap} original 貼る絵。ここでコピーした絵と同じなら、コピーした位置に貼る
 * @param {{newLayer?: boolean}} options newLayer なら、新しいレイヤーに貼る
 */
async function pastePicture(original, { newLayer = false } = {}) {
  if (view.busy || isDialogOpen() || (!newLayer && !canEdit())) return;
  const { bitmap, copied } = editor;
  const isLarger = original.width > bitmap.width || original.height > bitmap.height;
  const size = isLarger ? await shrinkDialog.askToPaste(original, bitmap, resizerOf(original)) : original;
  if (!size) return;
  const picture = resizePicture(original, size);
  const isOurs = copied !== null && isSamePicture(copied, picture);
  selectTool('select');
  // 貼った絵をすぐに動かせるようにする
  setCombineMode('new');
  editor.paste(view.visibleRect, isOurs ? null : picture, { newLayer });
  const { width, height } = picture;
  const place = newLayer ? t`新しいレイヤー「${editor.activeLayer.name}」に、` : '';
  if (editor.hidesFloating) showMessage(OVERFLOWING);
  else if (isOurs && !newLayer) showMessage('');
  else showMessage(joinSentences(t`${place}${width}×${height} の絵を貼り付けました。`, shrunkNote(original, picture)));
}

/** 貼り付けのボタン。options は pastePicture と同じ */
async function paste(options) {
  if (view.busy) return;
  const { picture, problem } = await readClipboard();
  if (picture) await pastePicture(picture, options);
  const hint = !picture && problem === CANNOT_READ && t('Ctrl / ⌘ + V のキーなら貼り付けられます。');
  if (problem) showMessage(joinSentences(problem, hint));
}

const pasteToNewLayer = () => paste({ newLayer: true });

/** 文字を貼れる欄にいるとき、画面が開いているときは、そちらに任せる。 */
const pastesElsewhere = ({ target }) =>
  isDialogOpen() || (target.closest?.('input:not([type="radio"], [type="checkbox"], [type="range"]), textarea') ?? null) !== null;

// Safari は、ここで受け取ると伝えないと、入力欄の外では paste を出さないことがある
document.addEventListener('beforepaste', (event) => {
  if (!pastesElsewhere(event)) event.preventDefault();
});

/** 貼り付けのキー。ブラウザに許可を求められずに読める。 */
document.addEventListener('paste', async (event) => {
  if (pastesElsewhere(event)) return;
  event.preventDefault();
  if (view.busy) return;
  // どちらも、待つと読めなくなる
  const file = copiedLast ? null : pictureFrom(event.clipboardData);
  try {
    const picture = file ? await toPicture(file) : editor.copied;
    if (picture) await pastePicture(picture);
    else showMessage(NO_PICTURE);
  } catch (error) {
    showFileError(error);
  }
});

// 選んだ絵の重ね方
const clearsWhiteInputs = [...document.querySelectorAll('input[name="clears-white"]')];

function showOverlay() {
  const { clearsWhite, blends } = editor.overlay;
  for (const input of clearsWhiteInputs) input.checked = (input.value === 'true') === clearsWhite;
  $('#blends').checked = blends;
  for (const input of [...clearsWhiteInputs, $('#blends')]) input.disabled = !editor.selection;
}

editor.addEventListener('change', showOverlay);

function setOverlay(changes) {
  if (view.busy || !canEdit()) {
    showOverlay();
    return;
  }
  if (!editor.selection) {
    showMessage(t('重ね方は、選んだ絵があるときに変えられます。'));
    return;
  }
  editor.setOverlay(changes);
  const { overlay: { clearsWhite, blends }, selection } = editor;
  const names = [clearsWhite ? t('透明') : t('不透明'), ...(blends ? [t('ブレンド')] : [])];
  const overlay = names.join(t('、'));
  showMessage(selection.floating ? t`重ね方: ${overlay}` : t`重ね方: ${overlay}。選んだ絵を動かすと、この重ね方になります。`);
}

for (const input of clearsWhiteInputs) {
  input.addEventListener('change', () => setOverlay({ clearsWhite: input.value === 'true' }));
}
$('#blends').addEventListener('change', (event) => setOverlay({ blends: event.target.checked }));

function exchange() {
  if (view.busy || !canEdit()) return;
  const exchanged = editor.exchange();
  showMessage(exchanged ? t('下の絵と入れ替えました。') : t('入れ替えは、動かした絵か貼り付けた絵を選んでいるときに使えます。'));
}

/** 選んだ絵だけの大きさを変える。 */
async function resizeSelected() {
  if (view.busy || !canEdit()) return;
  const picture = editor.selectedPicture;
  if (!picture) return;
  const size = await shrinkDialog.askToResize(picture, editor.bitmap, resizerOf(picture));
  if (!size || (size.width === picture.width && size.height === picture.height)) return;
  editor.resizeSelected(resizePicture(picture, size));
  // 大きさを変えた絵をすぐに動かせるようにする
  selectTool('select');
  setCombineMode('new');
  showMessage(editor.hidesFloating ? OVERFLOWING : t`選んだ絵を ${size.width}×${size.height} にしました。`);
}

// 全消去
function eraseAll() {
  if (view.busy || !editor.eraseAll()) return;
  const all = editor.layers.length > 1 ? t`「${editor.activeLayer.name}」の全体` : t('絵の全体');
  showMessage(t`${editor.selection ? t('選んだ所') : all}を消しました。「取り消し」で戻せます。`);
}

for (const [id, action] of [['edit-paste-to-layer', pasteToNewLayer], ['resize-selected', resizeSelected], ['exchange', exchange], ['erase-all', eraseAll]]) {
  $(`#${id}`).addEventListener('click', () => {
    $('#edit-menu').open = false;
    document.activeElement.blur();
    action();
  });
}

// 消しゴムのダブルクリック。元アプリと同じく、使っていたツールに戻す。
// 指やペンでは、続けて触っただけで消えないように、メニューからだけにする
const eraserButton = toolInputs.find(({ value }) => value === 'eraser').closest('label');
let eraserPress = { isMouse: false, toolBefore: null };
eraserButton.addEventListener('pointerdown', ({ pointerType }) => {
  eraserPress.isMouse = pointerType === 'mouse';
});
eraserButton.addEventListener('mousedown', ({ detail }) => {
  if (detail === 1) eraserPress.toolBefore = editor.tool;
});
eraserButton.addEventListener('dblclick', () => {
  if (!eraserPress.isMouse || view.busy) return;
  selectTool(eraserPress.toolBefore);
  eraseAll();
});

const textDialog = new TextDialog($('#text-dialog'), settings.text, (picture, text, layerName) => {
  remember({ text });
  if (!editor.insert(picture, view.visibleRect, { layerName })) return;
  // 入れた文字をすぐに動かせるようにする
  selectTool('select');
  setCombineMode('new');
  const place = layerName === undefined ? '' : t`新しいレイヤー「${layerName}」に`;
  showMessage(editor.hidesFloating ? OVERFLOWING : t`${place}文字を入れました。ドラッグか矢印キーで動かせます。`);
});

function openTextDialog() {
  if (!view.busy) textDialog.open(editor);
}

$('#insert-text').addEventListener('click', () => {
  document.activeElement.blur();
  openTextDialog();
});

$('#select-all').addEventListener('click', selectAll);
$('#auto-select').addEventListener('click', autoSelect);
$('#deselect').addEventListener('click', deselect);
$('#invert').addEventListener('click', invertSelection);
for (const kind of ['expand', 'shrink', 'border']) {
  $(`#${kind}`).addEventListener('click', () => reshapeSelection(kind));
}
$('#fill').addEventListener('click', fill);
$('#outline').addEventListener('click', outline);
$('#cut').addEventListener('click', cut);
$('#copy').addEventListener('click', copy);
$('#paste').addEventListener('click', () => paste());
$('#paste-to-layer').addEventListener('click', pasteToNewLayer);
$('#delete').addEventListener('click', deleteSelection);

// 効果。選んだ所か、選んでいなければ今のレイヤーの全体にかける。image で始まるものは全部のレイヤーにかける

/** 最後にかけた効果。まだなければ null。{name, apply} */
let lastEffect = null;

/**
 * 効果をかけて、「効果の繰り返し」でもう一度かけられるように覚える。
 * @param {string} name メニューに出す名前
 * @param {() => boolean | void} apply かけられなかったときは false を返す
 */
function runEffect(name, apply) {
  if (view.busy || apply() === false) return;
  lastEffect = { name, apply };
  $('#repeat-effect').disabled = false;
  $('#last-effect').textContent = name;
}

function repeatEffect() {
  if (lastEffect) runEffect(lastEffect.name, lastEffect.apply);
}

const flip = (vertical) =>
  runEffect(vertical ? t('上下反転') : t('左右反転'), () => editor.flip({ vertical }));

const OVERFLOWING = t('画像からはみ出した所があります。選択をやめるまでは残っていて、動かすと見えます。');

function applyRotation(angle) {
  const hadSelection = editor.selection !== null;
  if (!editor.rotate(angle)) return false;
  if (!hadSelection && editor.selection) {
    // 回した絵をすぐに動かせるようにする
    selectTool('select');
    setCombineMode('new');
  }
  showMessage(editor.hidesFloating ? OVERFLOWING : '');
  return true;
}

function rotate(angle) {
  const name = angle === 180 ? t('180°回転')
    : angle > 0 ? t`右に${angle}°回転` : t`左に${-angle}°回転`;
  runEffect(name, () => applyRotation(angle));
}

editor.addEventListener('change', () => {
  if ($('#message').textContent === OVERFLOWING && !editor.hidesFloating) showMessage('');
});

/** 全部のレイヤーにかける。 */
function transformImage(name, action) {
  runEffect(name, () => {
    action();
    showMessage('');
  });
}

/** 今のレイヤーの色を変える。describe(変わったかどうか) が、知らせる文を返す。 */
function runFilter(name, filter, describe) {
  runEffect(name, () => {
    if (!canEdit()) return false;
    showMessage(describe(filter()));
    return true;
  });
}

function shade(direction) {
  const [name, failure] = direction > 0
    ? [t('明るく'), t('これ以上は明るくできません。')]
    : [t('暗く'), t('これ以上は暗くできません。')];
  runFilter(name, () => editor.shade(direction), (changed) => (changed ? '' : failure));
}

function blur() {
  runFilter(t('ぼかし'), () => editor.blur(), (changed) => (changed ? '' : t('ぼかしても変わる所がありません。')));
}

function reduceColors({ kind, dither }) {
  const { name: colors, max } = REDUCTIONS[kind];
  const name = dither ? t`${colors} (ディザ)` : colors;
  const unchanged = max ? t`もう${max}色以下なので、色は変わりません。` : t`もう${colors}に収まっています。`;
  runFilter(name, () => editor.reduceColors({ kind, dither }), (changed) =>
    (changed ? t`${name}に減らしました。` : unchanged));
}

const reduceDialog = new ReduceDialog($('#reduce-dialog'), settings.reduce, (reduce) => {
  remember({ reduce });
  reduceColors(reduce);
});

/** 効果をかける所 */
const effectTarget = () => (editor.selection ? t('選んだ所') : t('今のレイヤーの全体'));

function openReduceDialog() {
  if (view.busy || !canEdit()) return;
  reduceDialog.open(t`${effectTarget()}の色を、減らします。`);
}

function pointillize(options) {
  runFilter(t('点描'), () => editor.pointillize(options), (changed) => (changed ? '' : t('点描にしても変わる所がありません。')));
}

const pointillizeDialog = new ChoiceDialog($('#pointillize-dialog'), settings.pointillize, (options) => {
  remember({ pointillize: options });
  pointillize(options);
});

function blowWind(options) {
  runFilter(t('風'), () => editor.wind(options), (changed) => (changed ? '' : t('風で流れる絵がありません。')));
}

const windDialog = new ChoiceDialog($('#wind-dialog'), settings.wind, (options) => {
  remember({ wind: options });
  blowWind(options);
});

/** かける所を describe で説明して、効果の画面を開く。 */
function openEffectDialog(dialog, describe) {
  if (view.busy || !canEdit()) return;
  dialog.open(describe(effectTarget()));
}

function applyFigure({ kind, name, dots }) {
  if (!editor.drawFigure(kind, { dots })) return false;
  showMessage(t`${name}を${opacityNote()}${dots}ドットの太さで描きました。`);
  return true;
}

function drawFigure({ opacity, replaces, ...figure }) {
  const { kind, name, dots } = figure;
  if (opacity !== null) setOpacity(opacity);
  setBlends(!replaces);
  remember({ figure: { kind, dots } });
  runEffect(t`${name}を描く (${dots}ドット)`, () => applyFigure(figure));
}

const figureDialog = new FigureDialog($('#figure-dialog'), settings.figure, drawFigure);

function openFigureDialog() {
  if (view.busy || !canEdit()) return;
  const { selection, bitmap, blends, colors } = editor;
  const { width, height } = selection ?? bitmap;
  figureDialog.open({
    target: t`${selection ? t('選んだ範囲') : t('絵の全体')} (${width}×${height}) いっぱいに、前景色で描きます。`,
    opacity: opacityPercent(),
    blends,
    erases: colors.fore === null,
  });
}

const rotateDialog = new RotateDialog($('#rotate-dialog'), rotate);
const EFFECTS = {
  repeat: repeatEffect,
  flipHorizontal: () => flip(false),
  flipVertical: () => flip(true),
  rotateRight: () => rotate(90),
  rotateLeft: () => rotate(-90),
  rotateHalf: () => rotate(180),
  rotateFreely: () => { if (!view.busy && canEdit()) rotateDialog.open(); },
  drawFigure: openFigureDialog,
  lighten: () => shade(1),
  darken: () => shade(-1),
  blur,
  reduceColors: openReduceDialog,
  pointillize: () => openEffectDialog(pointillizeDialog, (target) => t`${target}を、絵の色の点で描き直します。`),
  wind: () => openEffectDialog(windDialog, (target) => t`${target}の絵を、ところどころ横に流します。`),
  imageFlipHorizontal: () => transformImage(t('画像を左右反転'), () => editor.flipImage()),
  imageFlipVertical: () => transformImage(t('画像を上下反転'), () => editor.flipImage({ vertical: true })),
  imageRotateRight: () => transformImage(t('画像を右に90°回転'), () => editor.rotateImage(90)),
  imageRotateLeft: () => transformImage(t('画像を左に90°回転'), () => editor.rotateImage(-90)),
  imageRotateHalf: () => transformImage(t('画像を180°回転'), () => editor.rotateImage(180)),
};
for (const button of document.querySelectorAll('[data-effect]')) {
  button.addEventListener('click', () => {
    $('#effects').open = false;
    // メニューに残ったままだと、Enter が選択をやめるキーではなく、メニューを開くキーになる
    document.activeElement.blur();
    EFFECTS[button.dataset.effect]();
  });
}

// くり返す形を作る、書き出す、読み込む
async function exportShapes() {
  let note;
  await write(async () => {
    const name = t('くり返す形.json');
    const bytes = encodeShapes(settings.shapes);
    if (!canOverwrite) {
      download(bytes, name, 'shapes');
      note = downloadNote(name);
      return;
    }
    const handle = await pickHandleToSave(name, 'shapes');
    if (!handle) return;
    await writeFile(handle, bytes);
    note = t`${handle.name} に書き出しました。`;
  });
  return note;
}

async function importShapes() {
  const file = await pickFile();
  if (!file) return '';
  const loaded = decodeShapes(new Uint8Array(await file.arrayBuffer()));
  if (!loaded) return t`${file.name} は、くり返す形のファイルではありません。`;
  const before = settings.shapes.length;
  const fresh = loaded.filter((shape) => !isBuiltIn(shape));
  setShapes(readShapes([...settings.shapes, ...fresh]));
  const added = settings.shapes.length - before;
  if (added === 0 && before < MAX_SHAPES) return t('新しい形はありませんでした。');
  return joinSentences(
    t`${added} 個の形を加えました。`,
    settings.shapes.length === MAX_SHAPES && t`自分の形は ${MAX_SHAPES} 個までです。`,
  );
}

const isBuiltIn = (shape) => BUILT_IN_SHAPES.some((each) => sameShape(each.shape, shape));
const shapeDialog = new ShapeDialog($('#shape-dialog'), {
  getShapes: () => settings.shapes,
  getSelected: () => shapePicker.shape,
  isKnown: (shape) => isBuiltIn(shape) || settings.shapes.some((each) => sameShape(each, shape)),
  add: (shape) => {
    setShapes([...settings.shapes, shape]);
    shapePicker.pick(shape);
  },
  removeSelected: () =>
    setShapes(settings.shapes.filter((shape) => !sameShape(shape, shapePicker.shape))),
  exportAll: exportShapes,
  importFile: importShapes,
});
$('#edit-shapes').addEventListener('click', () => { if (!view.busy) shapeDialog.open(); });

// 倍率。幅の狭いタブレットでは、上のバーの代わりに「表示」メニューに出す
const zoomSelects = [$('#zoom'), $('#menu-zoom select')];

function updateZoom() {
  for (const select of zoomSelects) select.value = view.zoom;
  $('#zoom-in').disabled = view.zoom === MAX_ZOOM;
  $('#zoom-out').disabled = view.zoom === MIN_ZOOM;
}

const zoomIn = () => view.setZoom(view.zoom * 2);
const zoomOut = () => view.setZoom(view.zoom / 2);
$('#zoom-in').addEventListener('click', zoomIn);
$('#zoom-out').addEventListener('click', zoomOut);
for (const select of zoomSelects) {
  select.addEventListener('change', () => view.setZoom(Number(select.value)));
}
view.addEventListener('zoomchange', () => {
  updateZoom();
  // 上のバーに倍率が出ていなければ、変わったことを文で知らせる
  if (!$('#zoom').offsetParent) showMessage(t`倍率 ${view.zoom * 100}%`);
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

// 選択枠。隠したままだと、次に選んだときに見えなくて困るので、選択をやめたら出す
function showSelectionFrame(shown) {
  view.showsSelection = shown;
  $('#show-selection').checked = shown;
}

$('#show-selection').addEventListener('change', (event) => showSelectionFrame(event.target.checked));
editor.addEventListener('change', () => {
  if (!editor.selection) showSelectionFrame(true);
  $('#show-selection').disabled = !editor.selection;
});

function toggleSelectionFrame() {
  if (!editor.selection) return;
  showSelectionFrame(!view.showsSelection);
  showMessage(view.showsSelection ? '' : t('選択枠を隠しました。Shift + H で出せます。選択をやめると元に戻ります。'));
}

// ルーラー
function showRuler(shown) {
  remember({ ruler: shown });
  $('#ruler').checked = shown;
  view.setRuler(shown);
}

$('#ruler').addEventListener('change', (event) => showRuler(event.target.checked));

// パレットの色の印
const MARKS_UPDATE_MS = 150;
let marksTimer = null;

function scheduleMarks() {
  marksTimer ??= setTimeout(showMarks, MARKS_UPDATE_MS);
}

function showMarks() {
  marksTimer = null;
  // 大きい絵では数えるのに時間がかかるので、描き終えるのを待つ
  if (view.busy) {
    scheduleMarks();
    return;
  }
  const kind = settings.paletteMark;
  palette.setMarks(kind === 'used' ? usedMarks(editor.bitmap) : FIXED_MARKS[kind] ?? null);
}

$('#palette-mark').value = settings.paletteMark;
$('#palette-mark').addEventListener('change', (event) => {
  remember({ paletteMark: event.target.value });
  showMarks();
});
editor.addEventListener('change', () => {
  if (settings.paletteMark === 'used') scheduleMarks();
});

// プレビュー
const preview = new Preview($('.preview'), $('#viewport'), editor, view, {
  position: settings.previewPosition,
  zoom: settings.previewZoom,
  background: settings.previewBackground,
});
preview.addEventListener('change', () => remember({
  previewPosition: preview.position,
  previewZoom: preview.zoom,
  previewBackground: preview.background,
}));

function showPreview(shown) {
  remember({ preview: shown });
  $('.preview').hidden = !shown;
  $('#show-preview').checked = shown;
}

$('#show-preview').addEventListener('change', (event) => showPreview(event.target.checked));
$('#hide-preview').addEventListener('click', () => showPreview(false));

// レイヤー
const layerPanel = new LayerPanel($('.layers'), $('#viewport'), $('.preview'), editor, {
  position: settings.layersPosition,
  // 縦に持ったタブレットなどでは、絵に重なるので、初めはたたんでおく
  collapsed: settings.layersCollapsed ?? matchMedia('(max-width: 999px)').matches,
  isBusy: () => view.busy,
});
layerPanel.addEventListener('change', () => remember({
  layersPosition: layerPanel.position,
  layersCollapsed: layerPanel.collapsed,
}));

function showLayers(shown) {
  remember({ layers: shown });
  $('.layers').hidden = !shown;
  $('#show-layers').checked = shown;
}

$('#show-layers').addEventListener('change', (event) => showLayers(event.target.checked));
$('#hide-layers').addEventListener('click', () => showLayers(false));

/** 開いたメニューを画面に収める。上のバーは幅によって折り返すので、開いた位置から測る。 */
function fitMenu(menu) {
  const MARGIN = 8;
  const items = menu.querySelector('.menu-items');
  // innerWidth は、はみ出した分だけタブレットで広がることがあるので使わない
  const { clientWidth, clientHeight } = document.documentElement;
  items.style.left = '';
  const { top, right } = items.getBoundingClientRect();
  items.style.left = `${Math.min(clientWidth - MARGIN - right, 0)}px`;
  items.style.maxHeight = `${clientHeight - MARGIN - top}px`;
}

for (const menu of document.querySelectorAll('.menu')) {
  menu.addEventListener('toggle', () => { if (menu.open) fitMenu(menu); });
}
window.addEventListener('resize', () => {
  const menu = $('.menu[open]');
  if (menu) fitMenu(menu);
});

// 開いたメニューは、外を押すか Esc で閉じる
document.addEventListener('pointerdown', (event) => {
  const menu = $('.menu[open]');
  if (menu && !menu.contains(event.target)) menu.open = false;
});

// 倍率などを選んだあとに絵を押したら、キーを選択欄ではなくショートカットに使えるようにする
$('#viewport').addEventListener('pointerdown', () => {
  if (document.activeElement instanceof HTMLSelectElement) document.activeElement.blur();
});

// キーボード
const KEYS = {
  // 元アプリと同じく、もう一度押すと鉛筆と消しゴムが入れ替わる
  p: () => selectTool(editor.tool === 'pencil' ? 'eraser' : 'pencil'),
  e: () => selectTool(editor.tool === 'eraser' ? 'pencil' : 'eraser'),
  i: () => selectTool('eyedropper'),
  k: () => selectTool('bucket'),
  b: () => selectTool('bucket'),
  m: selectToolOrNextShape,
  f: fill,
  a: blur,
  r: repeatEffect,
  s: autoSelect,
  h: EFFECTS.flipHorizontal,
  v: EFFECTS.flipVertical,
  l: () => palette.lighten(),
  d: () => palette.darken(),
  g: () => $('#grid-dots').click(),
  '+': zoomIn,
  '=': zoomIn,
  '-': zoomOut,
  '[': () => resizePen(-1, -1),
  ']': () => resizePen(1, 1),
  o: () => setOverlay({ clearsWhite: false }),
  t: () => setOverlay({ clearsWhite: true }),
  x: exchange,
};

/** Shift を押しながらのキー。ここになければ KEYS を使う */
const SHIFT_KEYS = {
  // 元アプリのブレンドは B だが、ここではバケツに使っている
  b: () => setOverlay({ blends: !editor.overlay.blends }),
  h: toggleSelectionFrame,
};

/**
 * 減色のキー。元アプリと同じく、Shift でディザ、Option + 4 で 16 色グレーになる。
 * Shift や Option を押すと入る文字が変わるので、文字ではなくキーの位置で調べる。
 * @returns {{kind: string, dither: boolean} | null}
 */
function reductionFor({ code, altKey, shiftKey }) {
  const kind = altKey
    ? { Digit4: 'gray16' }[code]
    : { Digit1: 'mono', Digit3: 'appleIcon', Digit4: 'color16', Digit6: 'web216' }[code];
  return kind ? { kind, dither: shiftKey } : null;
}

/**
 * Tab は元アプリと同じく色を戻すキーだが、ブラウザではボタン間の移動にも使う。
 * マウスやペンを使ったあとは色を戻し、Shift + Tab を押すか、キーボードだけで使う間は移動にする。
 */
let pointerUsedLast = false;
document.addEventListener('pointerdown', () => { pointerUsedLast = true; }, { capture: true });

/** 押したボタンや選んだ項目の上で意味を持つキー */
const CONTROL_KEYS = ['Tab', 'Enter', ' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

// マウスなどで押したボタンにはフォーカスが残り、ショートカットを使うとブラウザが枠を出すので、先に外す
document.addEventListener('keydown', (event) => {
  if (!pointerUsedLast || CONTROL_KEYS.includes(event.key) || isTyping(event)) return;
  const control = event.target.closest?.(':is(.toolbar, .sidebar, #opacity-options) :is(button, input, summary)');
  control?.blur();
}, { capture: true });

function handleTab(event) {
  if (event.shiftKey) pointerUsedLast = false;
  if (!pointerUsedLast) return;
  event.preventDefault();
  if (event.repeat) return;
  if (event.altKey) palette.blendWithPrevious();
  else palette.recallPrevious();
}

const ARROWS = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

/**
 * 選んだ絵を、矢印キーで動かし、Delete で消す。
 * 移動は元アプリと同じく 1 ドットで、Option で 8 ドット、Shift も足すと 16 ドット。
 * お気に入りの色を消すキーなどより先に調べる。ただし、キーボードだけで色やツールを選んでいる間は譲る。
 */
function handleSelectionKey(event) {
  if (isDialogOpen() || isTyping(event)) return;
  const arrow = ARROWS[event.key];
  const deletes = event.key === 'Delete' || event.key === 'Backspace';
  if (!editor.selection || !(arrow || deletes) || event.metaKey || event.ctrlKey) return;
  const control = pointerUsedLast ? 'select' : 'select, input, #palette *';
  if (event.target.closest(control)) return;
  event.preventDefault();
  event.stopPropagation();
  if (deletes) {
    deleteSelection();
  } else if (!view.busy) {
    const step = event.altKey ? (event.shiftKey ? 16 : 8) : 1;
    editor.nudge(arrow[0] * step, arrow[1] * step, { merge: event.repeat });
  }
}

/** キーで打つときに点を動かす向き。元アプリと同じテンキーも使える */
const DOT_MOVES = {
  ...ARROWS,
  Numpad1: [-1, 1], Numpad2: [0, 1], Numpad3: [1, 1], Numpad4: [-1, 0],
  Numpad6: [1, 0], Numpad7: [-1, -1], Numpad8: [0, -1], Numpad9: [1, -1],
};

/** キーで打つ間だけ、矢印、スペース、リターン、Esc を先に受け取る。ほかのキーはいつもどおり働く。 */
function handleDotKey(event) {
  if (!editor.dotPoint || isDialogOpen() || isTyping(event)) return;
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  // メニューを開いている間と、キーボードだけで色やツールを選んでいる間は譲る
  if ($('.menu[open]') || event.target.closest(pointerUsedLast ? 'select' : 'select, input, button, summary, #palette *')) return;
  const move = DOT_MOVES[event.code];
  const isDot = event.key === ' ' || event.code === 'Numpad5';
  const isRepeat = event.key === 'Enter';
  if (!move && !isDot && !isRepeat && event.key !== 'Escape') return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (view.busy) return;
  if (move) editor.moveDot(...move);
  else if (event.key === 'Escape') setDotMode(false);
  else if (isDot && !event.repeat) editor.strokeDot();
  else if (isRepeat && editor.repeatShape) editor.repeatDot();
  else if (isRepeat) showMessage(t('左の「線の形」でくり返す形を選ぶと、リターンで続けて描けます。'));
}

document.addEventListener('keydown', handleDotKey, { capture: true });
document.addEventListener('keydown', handleSelectionKey, { capture: true });

document.addEventListener('keydown', (event) => {
  if (isDialogOpen() || isTyping(event)) return;
  const key = event.key.toLowerCase();
  if (event.metaKey || event.ctrlKey) {
    const command = { z: event.shiftKey ? redo : undo, y: redo, o: event.shiftKey ? newFromClipboard : open, s: event.shiftKey && canOverwrite ? saveAs : save }[key]
      ?? (event.shiftKey ? { i: invertSelection, v: pasteToNewLayer } : { a: selectAll, c: copy, x: cut })[key];
    // 貼り付けのキーは、ブラウザが出す paste で受け取る。押し続けても 1 回だけ貼る
    if (key === 'v' && event.repeat) event.preventDefault();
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
    else deselect();
  }
  // ボタンなどの上の Enter は、それを押すキーのままにする
  if (key === 'enter' && !event.target.closest('button, summary, select')) deselect();
  if (event.repeat || event.target instanceof HTMLSelectElement) return;
  const reduction = reductionFor(event);
  if (reduction) {
    event.preventDefault();
    reduceColors(reduction);
    return;
  }
  if (event.altKey) return;
  (event.shiftKey && SHIFT_KEYS[key] ? SHIFT_KEYS : KEYS)[key]?.();
});

// 途中の絵の控え
/** @type {Autosave | null} 前の控えを調べ終えるまでと、残せないブラウザでは null */
let autosave = null;
let autosaveFailed = false;

/**
 * 控えを残す絵の状態。何も描いていない絵と、上書き保存でファイルに残っている絵には、控えは要らない。
 * ダウンロードでは、本当にファイルに残ったかが分からないので、保存したあとも控えを残す。
 */
function draftState() {
  const unsaved = hasUnsavedChanges();
  const { revision } = editor;
  const needed = unsaved || (!canOverwrite && revision !== blankRevision);
  return needed ? { revision, unsaved } : null;
}

const createDraft = () => ({
  fileName,
  fileHandle,
  unsaved: hasUnsavedChanges(),
  active: editor.layers.indexOf(editor.activeLayer),
  layers: editor.layers.map(({ name, visible, opacity, bitmap: { width, height, data } }) => (
    { name, visible, opacity, width, height, data }
  )),
});

function restoreDraft(draft) {
  const layers = draft.layers.map(({ name, visible, opacity, width, height, data }) => {
    const bitmap = new Bitmap(width, height);
    bitmap.data.set(data);
    return createLayer(name, bitmap, { visible, opacity });
  });
  ({ fileName, fileHandle } = draft);
  editor.loadLayers(layers, layers[draft.active]);
  savedRevision = draft.unsaved ? null : editor.revision;
  const resumed = fileName ? t`${fileName} の続きから始めました。` : t('続きから始めました。');
  showMessage(joinSentences(resumed, t('新しい絵を描くときは「新規」を押してください。')));
}

async function startAutosave() {
  const store = await DraftStore.open();
  let draft = await store.takeOver();
  if (draft && (editor.revision !== blankRevision || view.busy)) {
    // もう描き始めていたら邪魔をせず、前の絵は次に開いたときに出す
    await store.startNew();
    draft = undefined;
  }
  if (draft) restoreDraft(draft);
  autosave = new Autosave({
    store,
    getState: draftState,
    getDraft: createDraft,
    isBusy: () => view.busy,
    written: draft ? draftState() : null,
    onFail: () => {
      if (!autosaveFailed) showMessage(t('途中の絵をブラウザに残せませんでした。こまめに保存してください。'));
      autosaveFailed = true;
    },
  });
  editor.addEventListener('change', () => autosave.schedule());
  autosave.schedule();
  // タブレットでは、ほかのアプリに移ったまま閉じられることがある
  document.addEventListener('visibilitychange', () => { if (document.hidden) autosave.flush(); });
  window.addEventListener('pagehide', () => {
    autosave.flush();
    store.release();
  });
  window.addEventListener('pageshow', async ({ persisted }) => {
    if (!persisted || (await store.resume())) return;
    autosave.forget();
    autosave.schedule();
  });
}

// 画面の言葉。ページを読み直して替えるので、途中の絵は控えに残して続きから始める
let changingLanguage = false;
$('#language').value = chosenLanguage(storage);
$('#language').addEventListener('change', async ({ target }) => {
  await autosave?.flush();
  if ((!autosave || autosaveFailed) && !confirmDiscard(t('破棄して、言語を変えますか?'))) {
    target.value = chosenLanguage(storage);
    return;
  }
  chooseLanguage(storage, target.value);
  changingLanguage = true;
  location.reload();
});

startAutosave().catch((error) => {
  // ブラウザの設定で禁止されているときなど。控えがないだけで、ほかは使える
  if (!(error instanceof DOMException)) throw error;
});

setUpManual($('.help'), $('#manual-dialog'));

window.addEventListener('beforeunload', (event) => {
  if (hasUnsavedChanges() && !changingLanguage) event.preventDefault();
});

selectTool(editor.tool);
selectShape(editor.selectShape);
setCombineMode(editor.combineMode);
showOpacity();
updateEditButtons();
showOverlay();
$('#show-selection').disabled = true;
updateZoom();
showImageSize();
showGrid();
showRuler(settings.ruler);
showMarks();
showPreview(settings.preview);
showLayers(settings.layers);
if (!settings.phoneNoticeClosed) {
  showPhoneNotice($('#phone-notice'), {
    openManual: () => $('.help').click(),
    onClose: () => remember({ phoneNoticeClosed: true }),
  });
}

// index.html が、最後まで動いたかをこの印で確かめる。必ずいちばん下に置く
document.documentElement.dataset.started = 'true';
