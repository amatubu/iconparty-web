const STORAGE_KEY = 'iconparty.settings';

/** 区切り線の間隔 (ドット数)。0 はなし */
const GUIDES = [0, 16, 32];
const DEFAULTS = { gridDots: false, gridGuide: 16 };

/** 前回の設定を読む。読めない値は既定値にする。storage は localStorage と同じ形のものか null。 */
export function loadSettings(storage) {
  let saved = null;
  try {
    saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    // 壊れているときは既定値を使う
  }
  return {
    gridDots: typeof saved?.gridDots === 'boolean' ? saved.gridDots : DEFAULTS.gridDots,
    gridGuide: GUIDES.includes(saved?.gridGuide) ? saved.gridGuide : DEFAULTS.gridGuide,
  };
}

export function saveSettings(storage, settings) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // 保存できない環境でも、開いている間は使える
  }
}
