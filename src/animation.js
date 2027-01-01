// 動く画像かどうかを、ファイルの中身から調べる。

const text = (bytes, start, length) => String.fromCharCode(...bytes.subarray(start, start + length));

/** 長さの付いた小さなかたまりの並びを読み飛ばし、次の位置を返す。 */
function skipSubBlocks(bytes, at) {
  while (bytes[at] > 0) at += bytes[at] + 1;
  return at + 1;
}

const colorTableSize = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);

/** 2 コマ以上ある GIF か */
function isAnimatedGif(bytes) {
  let at = 13 + colorTableSize(bytes[10]);
  let frames = 0;
  while (at < bytes.length) {
    if (bytes[at] === 0x21) {
      at = skipSubBlocks(bytes, at + 2);
    } else if (bytes[at] === 0x2c) {
      frames += 1;
      if (frames > 1) return true;
      at = skipSubBlocks(bytes, at + 11 + colorTableSize(bytes[at + 9]));
    } else {
      return false;
    }
  }
  return false;
}

const isAnimatedWebp = (bytes) => text(bytes, 12, 4) === 'VP8X' && (bytes[20] & 0x02) !== 0;

/** 動く GIF か WebP か @param {Uint8Array} bytes */
export function isAnimated(bytes) {
  if (text(bytes, 0, 4) === 'GIF8') return isAnimatedGif(bytes);
  if (text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 4) === 'WEBP') return isAnimatedWebp(bytes);
  return false;
}
