import { t } from './i18n.js';

// 手元のファイルの読み書き。Chrome と Edge などでは、選んだファイルに上書きできる (File System Access API)。
// 使えないブラウザでは、ファイル選択の画面とダウンロードを使う。

const MIME_TYPES = { png: 'image/png', ora: 'image/openraster', json: 'application/json', shapes: 'application/json' };
const PICKER_TYPES = {
  png: { description: t('PNG 画像'), accept: { [MIME_TYPES.png]: ['.png'] } },
  ora: { description: t('OpenRaster (レイヤー付き)'), accept: { [MIME_TYPES.ora]: ['.ora'] } },
  json: { description: t('ブレンドパレット'), accept: { [MIME_TYPES.json]: ['.json'] } },
  shapes: { description: t('くり返す形'), accept: { [MIME_TYPES.shapes]: ['.json'] } },
};
/** ブラウザが読めるかどうかは、開くときに確かめる。 */
const OPEN_TYPES = [{
  description: t('画像とブレンドパレット'),
  accept: {
    'image/*': ['.png', '.jpg', '.jpeg', '.jfif', '.gif', '.bmp', '.webp', '.avif', '.heic', '.heif'],
    [MIME_TYPES.ora]: ['.ora'],
    [MIME_TYPES.json]: ['.json'],
  },
}];

export const canOverwrite = 'showOpenFilePicker' in window && 'showSaveFilePicker' in window;

/** 利用者が選ぶのをやめたときは null にする。 */
async function orNullIfCancelled(promise) {
  try {
    return await promise;
  } catch (error) {
    if (error.name === 'AbortError') return null;
    throw error;
  }
}

/** @returns {Promise<FileSystemFileHandle | null>} */
export async function pickHandleToOpen() {
  const handles = await orNullIfCancelled(window.showOpenFilePicker({ types: OPEN_TYPES }));
  return handles?.[0] ?? null;
}

/**
 * @param {'png' | 'ora' | 'json' | 'shapes'} format
 * @returns {Promise<FileSystemFileHandle | null>}
 */
export function pickHandleToSave(suggestedName, format) {
  return orNullIfCancelled(window.showSaveFilePicker({ suggestedName, types: [PICKER_TYPES[format]] }));
}

/** 開いただけのファイルには、最初の上書きのときにブラウザが許可を求める。 */
export async function requestWrite(handle) {
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
}

/** 書き終えるまで元のファイルは変わらない。途中で失敗したら元のまま残す。 */
export async function writeFile(handle, bytes) {
  const stream = await handle.createWritable();
  try {
    await stream.write(bytes);
  } catch (error) {
    await stream.abort();
    throw error;
  }
  await stream.close();
}

/**
 * 上書きできないブラウザで、開くファイルを選ぶ。
 * iPad は知らない拡張子を選べないようにすることがあるので、種類を絞らず、開くときに中身で確かめる。
 * @returns {Promise<File | null>} 取りやめたときは null
 */
export function pickFile() {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.addEventListener('change', () => resolve(input.files[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** @param {'png' | 'ora' | 'json' | 'shapes'} format */
export function download(bytes, name, format) {
  const url = URL.createObjectURL(new Blob([bytes], { type: MIME_TYPES[format] }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // すぐに解放すると、保存が始まる前に消えるブラウザがある
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
