// OpenRaster (.ora) の読み書き。レイヤーごとの PNG と、並びを書いた stack.xml を ZIP にまとめた形式。
// 仕様: https://www.openraster.org/

import { Bitmap } from '../bitmap.js';
import { t } from '../i18n.js';
import { createLayer, flatten } from '../layers.js';
import { decodePng, encodePng } from '../png/index.js';
import { scaleImage } from '../resize.js';
import { OraError, broken } from './format.js';
import { escapeXml, parseXml } from './xml.js';
import { createZip, openZip } from './zip.js';

export { OraError } from './format.js';

/** @typedef {import('../layers.js').Layer} Layer */

const MIME_TYPE = 'image/openraster';
const NORMAL = 'svg:src-over';
const MAX_THUMBNAIL_SIDE = 256;
const MAX_PIXELS = 4096 * 4096;

/** ZIP で始まっているか。PNG と見分けるために使う。 */
export const isZip = (bytes) => bytes[0] === 0x50 && bytes[1] === 0x4b;

/** 仕様で 1 色あたり 8 ビットと決まっているので、パレット形式にしない。 */
const encodeLayerPng = (image) => encodePng(image, { indexed: false });

function thumbnailOf(image) {
  const ratio = MAX_THUMBNAIL_SIDE / Math.max(image.width, image.height);
  if (ratio >= 1) return image;
  const side = (length) => Math.max(Math.round(length * ratio), 1);
  return scaleImage(image, { width: side(image.width), height: side(image.height) });
}

/**
 * @param {readonly Layer[]} layers 下から順に並べたレイヤー
 * @param {Layer} active 選んでいるレイヤー
 * @returns {Promise<Uint8Array>}
 */
export async function encodeOra(layers, active) {
  const merged = flatten(layers);
  const { width, height } = merged;
  const text = (source) => new TextEncoder().encode(source);
  // 途中で描き足されても、全部のレイヤーが同じ時点の絵になるように、先にまとめて始める
  const [mergedPng, thumbnail, ...images] = await Promise.all(
    [merged, thumbnailOf(merged), ...layers.map(({ bitmap }) => bitmap)]
      .map(({ width: w, height: h, data }) => encodeLayerPng({ width: w, height: h, data: data.slice() })),
  );
  const source = (i) => `data/layer${i}.png`;
  // stack.xml では、いちばん上のレイヤーを先に書く
  const elements = layers.map(({ name, visible, opacity }, i) =>
    `  <layer name="${escapeXml(name)}" src="${source(i)}" x="0" y="0"` +
    ` opacity="${opacity / 100}" visibility="${visible ? 'visible' : 'hidden'}"` +
    ` composite-op="${NORMAL}"${layers[i] === active ? ' selected="true"' : ''}/>\n`).reverse();
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n<image version="0.0.3" w="${width}" h="${height}">\n` +
    ` <stack>\n${elements.join('')} </stack>\n</image>\n`;
  return createZip([
    // 種類を見分けられるように、必ず先頭に置く
    { name: 'mimetype', bytes: text(MIME_TYPE) },
    { name: 'stack.xml', bytes: text(xml) },
    ...images.map((bytes, i) => ({ name: source(i), bytes })),
    { name: 'mergedimage.png', bytes: mergedPng },
    { name: 'Thumbnails/thumbnail.png', bytes: thumbnail },
  ]);
}

/**
 * @param {Uint8Array} bytes
 * @returns {Promise<{layers: Layer[], active: Layer, simplified: boolean}>}
 *   layers は下から順。simplified は、グループ、重ね方、画像の外の絵など、IconParty で扱えない情報を省いたかどうか
 */
export async function decodeOra(bytes) {
  const files = openZip(bytes);
  const read = async (name) => {
    const file = files.get(name);
    if (!file) throw broken(t`${name} がありません`);
    return file();
  };
  const type = new TextDecoder().decode(await read('mimetype')).trim();
  if (type !== MIME_TYPE) throw new OraError(t('OpenRaster ファイルではありません。'));
  const image = parseXml(new TextDecoder().decode(await read('stack.xml')));
  const [width, height] = [Number(image.attributes.w), Number(image.attributes.h)];
  const isSide = (side) => Number.isInteger(side) && side > 0;
  if (!isSide(width) || !isSide(height)) throw broken(t('画像の大きさが正しくありません'));
  if (width * height > MAX_PIXELS) throw new OraError(t('画像が大きすぎるため、開けません。'));

  const found = [];
  let simplified = false;

  /** グループは、不透明度と表示を中のレイヤーに移してばらす。 */
  const visit = (element, group) => {
    const { attributes } = element;
    const opacity = Number(attributes.opacity ?? 1);
    const state = {
      x: group.x + Math.round(Number(attributes.x ?? 0) || 0),
      y: group.y + Math.round(Number(attributes.y ?? 0) || 0),
      opacity: group.opacity * Math.min(Math.max(Number.isNaN(opacity) ? 1 : opacity, 0), 1),
      visible: group.visible && attributes.visibility !== 'hidden',
    };
    if ((attributes['composite-op'] ?? NORMAL) !== NORMAL) simplified = true;
    if (element.name === 'layer') found.push({ ...state, ...attributes, ...state });
    else if (element.name === 'stack') {
      if (group !== TOP) simplified = true;
      for (const child of element.children) visit(child, state);
    }
  };
  for (const child of image.children) visit(child, TOP);

  const layers = [];
  let active = null;
  for (const { src = '', name, x, y, opacity, visible, selected } of found.reverse()) {
    if (!src.toLowerCase().endsWith('.png')) {
      simplified = true;
      continue;
    }
    const { image: picture, info } = await decodePng(await read(src));
    const placed = place(picture, x, y, width, height);
    if (placed.cropped || info.reducedFrom16Bit) simplified = true;
    const layer = createLayer(name || t`レイヤー${layers.length + 1}`, placed.bitmap, {
      visible, opacity: Math.round(opacity * 100),
    });
    layers.push(layer);
    if (selected === 'true') active = layer;
  }
  if (layers.length === 0) throw new OraError(t('開けるレイヤーがありません。'));
  return { layers, active: active ?? layers.at(-1), simplified };
}

const TOP = { x: 0, y: 0, opacity: 1, visible: true };

/** 画像と同じ大きさにして、(x, y) に置く。cropped は、外にはみ出した絵を切り捨てたかどうか */
function place({ width, height, data }, x, y, canvasWidth, canvasHeight) {
  const source = new Bitmap(width, height);
  source.data.set(data);
  const bitmap = new Bitmap(canvasWidth, canvasHeight);
  let cropped = false;
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const pixel = source.get(column, row);
      if (pixel === 0) continue;
      if (bitmap.contains(x + column, y + row)) bitmap.pixels[(y + row) * canvasWidth + x + column] = pixel;
      else cropped = true;
    }
  }
  return { bitmap, cropped };
}
