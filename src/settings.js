import { FIGURE_KINDS, MAX_FIGURE_DOTS } from './figure.js';
import { BLACK, WHITE, fromHex, toHex } from './palette/colors.js';
import { MARK_KINDS } from './palette/marks.js';
import { DOT_AMOUNTS, DOT_BACKGROUNDS } from './pointillize.js';
import { REDUCTIONS } from './reduce.js';
import { readShapes } from './repeat.js';
import { DEFAULT_SIZE, isValidSide } from './resize.js';
import { GENERIC_FONTS, MAX_TEXT_SIZE, MIN_TEXT_SIZE, TEXT_ALIGNMENTS, TEXT_WEIGHTS } from './text.js';
import { WIND_DIRECTIONS, WIND_POWERS } from './wind.js';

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

const dotAmount = oneOf(DOT_AMOUNTS);
const dotBackground = oneOf(DOT_BACKGROUNDS);
const windDirection = oneOf(WIND_DIRECTIONS);
const windPower = oneOf(WIND_POWERS);

/** 文字の見本の倍率。0 は、収まるいちばん大きい整数倍 */
export const TEXT_PREVIEW_ZOOMS = [0, 1, 2, 4, 8];

/** 文字の形と、入れる画面の設定。フォントは、入っていなければ使うときに標準のものに替える */
const textStyle = (value) => ({
  font: typeof value?.font === 'string' && value.font !== '' ? value.font : GENERIC_FONTS[0],
  size: Number.isInteger(value?.size) && value.size >= MIN_TEXT_SIZE && value.size <= MAX_TEXT_SIZE ? value.size : 12,
  weight: oneOf(TEXT_WEIGHTS)(value?.weight, 'normal'),
  align: oneOf(TEXT_ALIGNMENTS)(value?.align, 'left'),
  bold: flag(value?.bold, false),
  italic: flag(value?.italic, false),
  underline: flag(value?.underline, false),
  outline: flag(value?.outline, false),
  shadow: flag(value?.shadow, false),
  smooth: flag(value?.smooth, false),
  fills: flag(value?.fills, false),
  newLayer: flag(value?.newLayer, false),
  previewZoom: oneOf(TEXT_PREVIEW_ZOOMS)(value?.previewZoom, 0),
});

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
    // スマートフォンへの案内を、もう読んで閉じたかどうか
    phoneNoticeClosed: flag(saved?.phoneNoticeClosed, false),
    masksToSelection: flag(saved?.masksToSelection, true),
    alpha: alpha(saved?.alpha, 255),
    blends: flag(saved?.blends, false),
    patternSet: patternSet(saved?.patternSet, 'standard'),
    figure: {
      kind: figureKind(saved?.figure?.kind, 'edge'),
      dots: figureDots(saved?.figure?.dots, 1),
    },
    // 自分で作ったくり返す形
    shapes: readShapes(saved?.shapes),
    reduce: {
      kind: reduceKind(saved?.reduce?.kind, 'web216'),
      dither: flag(saved?.reduce?.dither, false),
    },
    pointillize: {
      amount: dotAmount(saved?.pointillize?.amount, 'many'),
      background: dotBackground(saved?.pointillize?.background, 'white'),
    },
    wind: {
      direction: windDirection(saved?.wind?.direction, 'right'),
      power: windPower(saved?.wind?.power, 'weak'),
    },
    text: textStyle(saved?.text),
    zoom: zoom(saved?.zoom, null),
    pencil: pen(saved?.pencil, { width: 1, height: 1 }),
    eraser: pen(saved?.eraser, { width: 2, height: 2 }),
    newImage: {
      width: imageSide(saved?.newImage?.width, DEFAULT_SIZE.width),
      height: imageSide(saved?.newImage?.height, DEFAULT_SIZE.height),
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
