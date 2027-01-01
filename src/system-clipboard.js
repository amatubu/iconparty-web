// パソコンやタブレットのクリップボードとの、絵のやりとり。渡す形式は PNG。受け取る形式は、あれば PNG、なければブラウザが読めるもの。
// 読み書きできるのは、https か localhost で開いたページだけ (ブラウザの決まり)。

const PNG = 'image/png';

/**
 * 絵をクリップボードに入れる。キーやボタンの処理の中で、待たずに呼ぶこと (Safari の決まり)。
 * @param {Promise<Uint8Array>} png
 * @returns {Promise<boolean>} 入れられたかどうか
 */
export async function writePicture(png) {
  try {
    const blob = png.then((bytes) => new Blob([bytes], { type: PNG }));
    await navigator.clipboard.write([new ClipboardItem({ [PNG]: blob })]);
    return true;
  } catch {
    // 使えないブラウザと、許可されなかったとき
    return false;
  }
}

/**
 * 貼り付けのキーで届いた絵。この方法では、ブラウザは許可を求めない。
 * @param {DataTransfer} data
 * @returns {File | null}
 */
export function pictureFrom(data) {
  const pictures = [...data.files].filter(({ type }) => type.startsWith('image/'));
  return pictures.find(({ type }) => type === PNG) ?? pictures[0] ?? null;
}

/**
 * ボタンで貼り付けるときに、クリップボードの絵を読む。ブラウザが許可を求めることがある。
 * @returns {Promise<{picture: Blob | null, refused: boolean}>} refused は、許可がないか、使えないブラウザだった
 */
export async function readPicture() {
  try {
    for (const item of await navigator.clipboard.read()) {
      if (item.types.includes(PNG)) return { picture: await item.getType(PNG), refused: false };
    }
    return { picture: null, refused: false };
  } catch {
    return { picture: null, refused: true };
  }
}

/** 乗算済みの形を経て、ずれてもよい大きさ */
const TOLERANCE = 2;

/**
 * ブラウザを通って戻った絵が、渡した絵と同じかどうか。
 * ブラウザは半透明の画素の色を少し変えることがあるので、見た目の差が小さければ同じとする。
 */
export function isSamePicture(a, b) {
  if (a.width !== b.width || a.height !== b.height) return false;
  for (let at = 0; at < a.data.length; at += 4) {
    const [alphaA, alphaB] = [a.data[at + 3], b.data[at + 3]];
    if (Math.abs(alphaA - alphaB) > TOLERANCE) return false;
    for (let c = at; c < at + 3; c++) {
      if (Math.abs(a.data[c] * alphaA - b.data[c] * alphaB) > TOLERANCE * 255) return false;
    }
  }
  return true;
}
