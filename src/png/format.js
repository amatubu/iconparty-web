// PNG の読み込みと保存で共通に使う定義。DOM には依存しない。

export const SIGNATURE = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

/** PNG で始まっているか。ほかの形式と見分けるために使う。 */
export const isPng = (bytes) => SIGNATURE.every((byte, i) => bytes[i] === byte);

export const GRAY = 0;
export const RGB = 2;
export const INDEXED = 3;
export const GRAY_ALPHA = 4;
export const RGBA = 6;

/** 1画素あたりの値の数 */
export const CHANNELS = { [GRAY]: 1, [RGB]: 3, [INDEXED]: 1, [GRAY_ALPHA]: 2, [RGBA]: 4 };

/** 元の IconParty と同じ、1辺の上限 */
export const MAX_SIDE = 32767;

/** 読み書きの失敗。message はそのまま画面に出せる日本語、code は判別用。 */
export class PngError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'PngError';
    this.code = code;
  }
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** PNG の Paeth 予測 */
export function paeth(a, b, c) {
  const pa = Math.abs(b - c);
  const pb = Math.abs(a - c);
  const pc = Math.abs(a + b - 2 * c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}
