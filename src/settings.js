import { FIGURE_KINDS, MAX_FIGURE_DOTS } from './figure.js';
import { BLACK, WHITE, fromHex, toHex } from './palette/colors.js';
import { MARK_KINDS } from './palette/marks.js';
import { REDUCTIONS } from './reduce.js';
import { isValidSide } from './resize.js';

const STORAGE_KEY = 'iconparty.settings';

/** 区切り線の間隔 (ドット数)。0 はなし */
const GUIDES = [0, 16, 32];
const ZOOMS = [1, 2, 4, 8, 16];
/** プレビューの倍率。1 ドットを CSS の何 px で見せるか。1 が実寸 */
const PREVIEW_ZOOMS = [1, 2, 3, 4];
const PEN_SIDES = [1, 2, 3, 4];

const oneOf = (values) => (value, fallback) => (values.includes(value) ? value : fallback);
const flag = oneOf([true, false]);
const guide = oneOf(GUIDES);
const zoom = oneOf(ZOOMS);
const previewZoom = oneOf(PREVIEW_ZOOMS);
const previewBackground = oneOf(['checker', 'white', 'gray', 'black']);
const side = oneOf(PEN_SIDES);

const pen = (value, fallback) => ({
  width: side(value?.width, fallback.width),
  height: side(value?.height, fallback.height),
});

/** 不透明度 (1〜255) */
const alpha = (value, fallback) =>
  Number.isInteger(value) && value >= 1 && value <= 255 ? value : fallback;

const imageSide = (value, fallback) => (isValidSide(value) ? value : fallback);
const imageFill = oneOf(['white', 'transparent', 'back']);

const patternSet = oneOf(['standard', 'hyperCard']);
const paletteMark = oneOf(MARK_KINDS);
const figureKind = oneOf(FIGURE_KINDS);
const figureDots = (value, fallback) =>
  (Number.isInteger(value) && value >= 1 && value <= MAX_FIGURE_DOTS ? value : fallback);

const reduceKind = oneOf(Object.keys(REDUCTIONS));

const isRatio = (value) => typeof value === 'number' && value >= 0 && value <= 1;

/** プレビューの位置。動ける範囲の中の割合で、まだ動かしていなければ null */
const position = (value) =>
  isRatio(value?.x) && isRatio(value?.y) ? { x: value.x, y: value.y } : null;

/** 色は '#rrggbb'、透明は null で保存する。 */
function color(value, fallback) {
  if (value === null) return null;
  try {
    return fromHex(value);
  } catch {
    return fallback;
  }
}

/**
 * 前回の設定を読む。読めない値は既定値にする。
 * zoom は最後に使った倍率で、まだなければ null。
 * @param storage localStorage と同じ形のものか null
 */
export function loadSettings(storage) {
  let saved = null;
  try {
    saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    // 壊れているときは既定値を使う
  }
  return {
    gridDots: flag(saved?.gridDots, false),
    gridGuide: guide(saved?.gridGuide, 16),
    ruler: flag(saved?.ruler, false),
    paletteMark: paletteMark(saved?.paletteMark, 'none'),
    preview: flag(saved?.preview, true),
    previewPosition: position(saved?.previewPosition),
    previewZoom: previewZoom(saved?.previewZoom, 1),
    previewBackground: previewBackground(saved?.previewBackground, 'checker'),
    layers: flag(saved?.layers, true),
    layersPosition: position(saved?.layersPosition),
    // まだたたむか広げるかを選んでいなければ null
    layersCollapsed: flag(saved?.layersCollapsed, null),
    masksToSelection: flag(saved?.masksToSelection, true),
    alpha: alpha(saved?.alpha, 255),
    blends: flag(saved?.blends, false),
    patternSet: patternSet(saved?.patternSet, 'standard'),
    figure: {
      kind: figureKind(saved?.figure?.kind, 'edge'),
      dots: figureDots(saved?.figure?.dots, 1),
    },
    reduce: {
      kind: reduceKind(saved?.reduce?.kind, 'web216'),
      dither: flag(saved?.reduce?.dither, false),
    },
    zoom: zoom(saved?.zoom, null),
    pencil: pen(saved?.pencil, { width: 1, height: 1 }),
    eraser: pen(saved?.eraser, { width: 2, height: 2 }),
    newImage: {
      width: imageSide(saved?.newImage?.width, 96),
      height: imageSide(saved?.newImage?.height, 64),
      fill: imageFill(saved?.newImage?.fill, 'white'),
    },
    fore: color(saved?.fore, BLACK),
    back: color(saved?.back, WHITE),
  };
}

export function saveSettings(storage, settings) {
  const { fore, back } = settings;
  const json = JSON.stringify({ ...settings, fore: fore && toHex(fore), back: back && toHex(back) });
  try {
    storage?.setItem(STORAGE_KEY, json);
  } catch {
    // 保存できない環境でも、開いている間は使える
  }
}
