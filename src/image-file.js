// PNG 以外の画像 (JPEG、GIF、BMP、WebP など) の読み込み。ブラウザに読ませて、画素を canvas から取り出す。
// 不透明な画素の色は変わらない。canvas は色に不透明度を掛けて持つので、半透明の画素は色がわずかにずれる。

import { Bitmap } from './bitmap.js';
import { FileError } from './file-error.js';
import { t } from './i18n.js';
import { MAX_PIXELS } from './image-size.js';
import { scaleImage } from './resize.js';

/**
 * @param {Blob} file
 * @returns {Promise<ImageBitmap>} 写真の向きの記録 (Exif) は反映済み。使い終えたら close() すること
 */
export async function readImageFile(file) {
  try {
    return await createImageBitmap(file);
  } catch {
    throw new FileError(t('開けませんでした。このブラウザで読めない形式か、ファイルが壊れています。'));
  }
}

function draw(source, width, height, smooth = true) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new FileError(t('画像が大きすぎて開けませんでした。'));
  context.imageSmoothingEnabled = smooth;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

/**
 * 画素を取り出す。小さくするときは、なめらかに縮小する。
 * 一度に小さくすると画素を飛ばして粗くなるブラウザがあるので、半分ずつ縮める。
 * @param {ImageBitmap | HTMLCanvasElement} image
 * @param {{width: number, height: number, smooth?: boolean}} size smooth が false なら、色を混ぜずに縮小する
 * @returns {ImageData}
 */
export function toImageData(image, { width, height, smooth = true }) {
  let source = image;
  let size = { width: image.width, height: image.height };
  while (smooth && size.width > width * 2 && size.height > height * 2) {
    size = { width: Math.ceil(size.width / 2), height: Math.ceil(size.height / 2) };
    if (size.width * size.height <= MAX_PIXELS) source = draw(source, size.width, size.height);
  }
  return draw(source, width, height, smooth).getContext('2d').getImageData(0, 0, width, height);
}

/**
 * 絵の大きさを変えた新しい絵を返す。smooth は縮めるときだけ効き、色を混ぜてなめらかにする。
 * そうでなければ、いちばん近いドットをそのまま使う。
 * @param {Bitmap} bitmap
 * @param {{width: number, height: number, smooth?: boolean}} size
 */
export function resizePicture(bitmap, { width, height, smooth = false }) {
  if (width === bitmap.width && height === bitmap.height) return bitmap;
  if (!smooth || (width >= bitmap.width && height >= bitmap.height)) return scaleImage(bitmap, { width, height });
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d').putImageData(new ImageData(bitmap.data, bitmap.width, bitmap.height), 0, 0);
  const resized = new Bitmap(width, height);
  resized.data.set(toImageData(canvas, { width, height }).data);
  return resized;
}

export function hasPartialAlpha({ data }) {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0 && data[i] !== 255) return true;
  return false;
}
