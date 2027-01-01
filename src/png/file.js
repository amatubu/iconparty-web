// ファイルの選択とダウンロード。ブラウザでだけ使う部分。

import { decodePng } from './decode.js';
import { encodePng } from './encode.js';

/**
 * ファイル選択の画面を出す。ボタンのクリックなど、利用者の操作の中から呼ぶこと。
 * @returns {Promise<File | null>} 取りやめたときは null
 */
export function pickPngFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,.png';
    input.addEventListener('change', () => resolve(input.files[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/**
 * 選択またはドロップされたファイルを読み込む。
 * @param {Blob} file
 * @param {Parameters<typeof decodePng>[1]} [options]
 */
export async function readPngFile(file, options) {
  return decodePng(await file.arrayBuffer(), options);
}

/**
 * 画像を PNG にしてダウンロードする。
 * @param {{width: number, height: number, data: Uint8ClampedArray}} image
 * @param {string} [name] ファイル名。拡張子 .png は、なければ付ける。
 * @returns {Promise<string>} 実際に使ったファイル名
 */
export async function downloadPng(image, name) {
  const fileName = pngFileName(name);
  const url = URL.createObjectURL(new Blob([await encodePng(image)], { type: 'image/png' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  // すぐに解放すると、保存が始まる前に消えるブラウザがある
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return fileName;
}

/** 保存に使えるファイル名に整える */
export function pngFileName(name = '') {
  const base = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/\.png$/i, '');
  return `${base || '名称未設定'}.png`;
}
