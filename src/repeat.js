import { t } from './i18n.js';

/**
 * くり返し線。短い形を規則正しく続けて描く。元アプリの「描画点ライブラリ」のコマンドを、向きによらない形にしたもの。
 * 形は、左端の点 (同じ列ならいちばん上) を (0, 0) とする。
 * @typedef {{x: number, y: number}} Point
 * @typedef {{dots: readonly Point[], next: Point}} RepeatShape
 *   dots は打つ点で、next は次のくり返しの (0, 0) が来る所
 */

/** 形を作るマス目の一辺 */
export const GRID_SIDE = 8;
/** 自分の形の数の上限 */
export const MAX_SHAPES = 64;

const FILE_FORMAT = 'iconparty-repeat-shapes';

const row = (count, x, y) => ({
  dots: Array.from({ length: count }, (_, i) => ({ x: i, y: 0 })),
  next: { x, y },
});

/** 元の描画点ライブラリにある 39 個のコマンドは、向きをそろえるとこの 8 つになる */
export const BUILT_IN_SHAPES = [
  { name: t('1ドットずつの斜め線'), shape: row(1, 1, 1) },
  { name: t('2ドットずつの斜め線'), shape: row(2, 2, 1) },
  { name: t('3ドットずつの斜め線'), shape: row(3, 3, 1) },
  { name: t('まっすぐな線 (3ドットずつ)'), shape: row(3, 3, 0) },
  { name: t('点線 (1つ打って1つ空ける)'), shape: row(1, 2, 0) },
  { name: t('点線 (2つ打って2つ空ける)'), shape: row(2, 4, 0) },
  { name: t('点線 (1つ打って2つ空ける)'), shape: row(1, 3, 0) },
  { name: t('点線 (2つ打って1つ空ける)'), shape: row(2, 3, 0) },
];

/** 向きの変え方。左右反転、上下反転、縦横の入れ替えの組み合わせで、初めのものは何も変えない */
const TURNS = Array.from({ length: 8 }, (_, i) => ({ x, y }) => {
  const flipped = { x: i & 1 ? -x : x, y: i & 2 ? -y : y };
  return i & 4 ? { x: flipped.y, y: flipped.x } : flipped;
});

const dot = (a, b) => a.x * b.x + a.y * b.y;

/** 進む方向が heading にいちばん近くなるように、形の向きを変える。 */
export function turnShape({ dots, next }, heading) {
  let best = TURNS[0];
  for (const turn of TURNS) {
    if (dot(turn(next), heading) > dot(best(next), heading)) best = turn;
  }
  return { dots: dots.map(best), next: best(next) };
}

/**
 * start から end の近くまで形をくり返すときの、ペンを置く点。動かさなければ 1 回だけ置く。
 * 1 マスはペンの大きさになる (元アプリと同じ)。
 * @returns {{points: Point[], next: Point, step: Point}} next は続きを始める点、step は 1 回で進むマス数
 */
export function repeatLine(shape, start, end, pen) {
  const toPoint = ({ x, y }) => ({ x: start.x + x * pen.width, y: start.y + y * pen.height });
  const heading = { x: (end.x - start.x) / pen.width, y: (end.y - start.y) / pen.height };
  const { dots, next: step } = turnShape(shape, heading);
  const count = Math.max(Math.round(dot(step, heading) / dot(step, step)), 0) + 1;
  const points = [];
  for (let i = 0; i < count; i++) {
    for (const { x, y } of dots) points.push(toPoint({ x: step.x * i + x, y: step.y * i + y }));
  }
  return { points, next: toPoint({ x: step.x * count, y: step.y * count }), step };
}

/**
 * マス目に打った点から形を作る。
 * @param {Point[]} dots
 * @param {Point} next 次の形の左端の点が来るマス
 * @returns {RepeatShape | null} 点がないか、次の始まりが左端の点と同じで進まなければ null
 */
export function createShape(dots, next) {
  const sorted = dots.toSorted((a, b) => a.x - b.x || a.y - b.y);
  const origin = sorted[0];
  if (!origin || (next.x === origin.x && next.y === origin.y)) return null;
  const move = ({ x, y }) => ({ x: x - origin.x, y: y - origin.y });
  return { dots: sorted.map(move), next: move(next) };
}

/** 形をマス目に置いたときの、点と次の始まり */
export function placeOnGrid({ dots, next }) {
  const all = [...dots, next];
  const left = Math.min(...all.map(({ x }) => x));
  const top = Math.min(...all.map(({ y }) => y));
  const move = ({ x, y }) => ({ x: x - left, y: y - top });
  return { dots: dots.map(move), next: move(next) };
}

export const sameShape = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const isPoint = (value) => Number.isInteger(value?.x) && Number.isInteger(value?.y);

/** 保存してあった値を形に直す。使えない値なら null */
function readShape(value) {
  if (!Array.isArray(value?.dots) || value.dots.length > GRID_SIDE ** 2) return null;
  if (![...value.dots, value.next].every(isPoint)) return null;
  const unique = new Map(value.dots.map(({ x, y }) => [`${x},${y}`, { x, y }]));
  const shape = createShape([...unique.values()], value.next);
  if (!shape) return null;
  const { dots, next } = placeOnGrid(shape);
  return [...dots, next].every(({ x, y }) => x < GRID_SIDE && y < GRID_SIDE) ? shape : null;
}

/** 使えない形と、同じ形の 2 つ目からを除く。 @returns {RepeatShape[]} */
export function readShapes(values) {
  const shapes = [];
  for (const value of Array.isArray(values) ? values : []) {
    const shape = readShape(value);
    if (shape && !shapes.some((other) => sameShape(other, shape))) shapes.push(shape);
    if (shapes.length === MAX_SHAPES) break;
  }
  return shapes;
}

/** @param {RepeatShape[]} shapes */
export const encodeShapes = (shapes) =>
  new TextEncoder().encode(`${JSON.stringify({ format: FILE_FORMAT, version: 1, shapes }, null, 1)}\n`);

/** @returns {RepeatShape[] | null} くり返す形のファイルでなければ null */
export function decodeShapes(bytes) {
  try {
    const file = JSON.parse(new TextDecoder().decode(bytes));
    return file?.format === FILE_FORMAT ? readShapes(file.shapes) : null;
  } catch {
    return null;
  }
}
