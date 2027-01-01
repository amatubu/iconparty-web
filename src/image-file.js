// PNG 以外の画像 (JPEG、GIF、BMP、WebP など) の読み込み。ブラウザに読ませて、画素を canvas から取り出す。
// 不透明な画素の色は変わらない。canvas は色に不透明度を掛けて持つので、半透明の画素は色がわずかにずれる。

import { FileError } from './file-error.js';
import { MAX_PIXELS } from './image-size.js';

/**
 * @param {Blob} file
 * @returns {Promise<ImageBitmap>} 写真の向きの記録 (Exif) は反映済み。使い終えたら close() すること
 */
export async function readImageFile(file) {
  try {
    return await createImageBitmap(file);
  } catch {
    throw new FileError('開けませんでした。このブラウザで読めない形式か、ファイルが壊れています。');
  }
}

function draw(source, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new FileError('画像が大きすぎて開けませんでした。');
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  return canvas;
}

/**
 * 画素を取り出す。小さくするときは、なめらかに縮小する。
 * 一度に小さくすると画素を飛ばして粗くなるブラウザがあるので、半分ずつ縮める。
 * @param {ImageBitmap} image
 * @returns {ImageData}
 */
export function toImageData(image, { width, height }) {
  let source = image;
  let size = { width: image.width, height: image.height };
  while (size.width > width * 2 && size.height > height * 2) {
    size = { width: Math.ceil(size.width / 2), height: Math.ceil(size.height / 2) };
    if (size.width * size.height <= MAX_PIXELS) source = draw(source, size.width, size.height);
  }
  return draw(source, width, height).getContext('2d').getImageData(0, 0, width, height);
}

export function hasPartialAlpha({ data }) {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0 && data[i] !== 255) return true;
  return false;
}
