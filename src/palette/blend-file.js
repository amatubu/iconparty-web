// ブレンドパレットのファイル。元アプリと同じく、中身のもとになる今の色と前の色の 2 つだけを持つ。

import { FileError } from '../file-error.js';
import { fromHex, toHex } from './colors.js';
import { t } from '../i18n.js';

const KIND = 'IconParty blend palette';

/** ブレンドパレットのファイルかもしれないか。画像と見分けるために使う。 */
export const isJson = (bytes) => bytes[0] === 0x7b;

/** @returns {Uint8Array} */
export function encodeBlend({ current, previous }) {
  const color = (value) => value && toHex(value);
  const json = { kind: KIND, current: color(current), previous: color(previous) };
  return new TextEncoder().encode(`${JSON.stringify(json, null, 2)}\n`);
}

/** 透明は null。 */
export function decodeBlend(bytes) {
  try {
    const { kind, current, previous } = JSON.parse(new TextDecoder().decode(bytes));
    if (kind !== KIND) throw new TypeError(`unknown kind: ${kind}`);
    const color = (value) => (value === null ? null : fromHex(value));
    return { current: color(current), previous: color(previous) };
  } catch {
    throw new FileError(t('IconParty のブレンドパレットのファイルではないか、壊れています。'));
  }
}
