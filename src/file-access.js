// 手元のファイルへの上書き保存 (File System Access API)。Chrome と Edge などで使える。
// 使えないブラウザでは、src/png/ のファイル選択とダウンロードを使う。

const PNG_TYPES = [{ description: 'PNG 画像', accept: { 'image/png': ['.png'] } }];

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
  const handles = await orNullIfCancelled(window.showOpenFilePicker({ types: PNG_TYPES }));
  return handles?.[0] ?? null;
}

/** @returns {Promise<FileSystemFileHandle | null>} */
export function pickHandleToSave(suggestedName) {
  return orNullIfCancelled(window.showSaveFilePicker({ suggestedName, types: PNG_TYPES }));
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
