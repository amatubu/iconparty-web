// ZIP の読み書き。OpenRaster に要る分だけで、暗号化と 4GB を超えるもの (ZIP64) は扱わない。

import { crc32 } from '../png/format.js';
import { OraError, broken } from './format.js';
import { t } from '../i18n.js';

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const LOCAL_SIZE = 30;
const CENTRAL_SIZE = 46;
const END_SIZE = 22;
const MAX_COMMENT = 0xffff;
const UTF8 = 0x0800;
const ENCRYPTED = 1;
const STORED = 0;
const DEFLATED = 8;
/** 1980-01-01。作った日時は残さない */
const DATE = 0x21;

/**
 * ファイルを順に入れた ZIP を作る。中身の PNG は圧縮済みなので、どれも圧縮しない。
 * @param {{name: string, bytes: Uint8Array}[]} files
 */
export function createZip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const { name, bytes } of files) {
    const encodedName = new TextEncoder().encode(name);
    const crc = crc32(bytes);
    const header = (size, signature, start) => {
      const view = new DataView(new ArrayBuffer(size));
      view.setUint32(0, signature, true);
      view.setUint16(start, 20, true);
      view.setUint16(start + 2, UTF8, true);
      view.setUint16(start + 4, STORED, true);
      view.setUint16(start + 8, DATE, true);
      view.setUint32(start + 10, crc, true);
      view.setUint32(start + 14, bytes.length, true);
      view.setUint32(start + 18, bytes.length, true);
      view.setUint16(start + 22, encodedName.length, true);
      return view;
    };
    const local = header(LOCAL_SIZE, LOCAL, 4);
    const central = header(CENTRAL_SIZE, CENTRAL, 6);
    central.setUint16(4, 20, true);
    central.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), encodedName, bytes);
    directory.push(new Uint8Array(central.buffer), encodedName);
    offset += LOCAL_SIZE + encodedName.length + bytes.length;
  }
  const end = new DataView(new ArrayBuffer(END_SIZE));
  end.setUint32(0, END, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directory.reduce((sum, { length }) => sum + length, 0), true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...directory, new Uint8Array(end.buffer)];
  const zip = new Uint8Array(all.reduce((sum, { length }) => sum + length, 0));
  let position = 0;
  for (const part of all) {
    zip.set(part, position);
    position += part.length;
  }
  return zip;
}

/**
 * ZIP の目次を読む。
 * @param {Uint8Array} bytes
 * @returns {Map<string, () => Promise<Uint8Array>>} 名前と、その中身を取り出す関数
 */
export function openZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - END_SIZE;
  const last = Math.max(end - MAX_COMMENT, 0);
  while (end >= last && view.getUint32(end, true) !== END) end--;
  if (end < last) throw broken(t('ZIP の目次がありません'));

  const files = new Map();
  try {
    const count = view.getUint16(end + 10, true);
    let position = view.getUint32(end + 16, true);
    for (let i = 0; i < count; i++) {
      if (view.getUint32(position, true) !== CENTRAL) throw broken(t('ZIP の目次が読めません'));
      const nameLength = view.getUint16(position + 28, true);
      const entry = {
        flags: view.getUint16(position + 8, true),
        method: view.getUint16(position + 10, true),
        crc: view.getUint32(position + 16, true),
        packedSize: view.getUint32(position + 20, true),
        size: view.getUint32(position + 24, true),
        offset: view.getUint32(position + 42, true),
      };
      const nameStart = position + CENTRAL_SIZE;
      const name = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + nameLength));
      files.set(name, () => extract(bytes, view, name, entry));
      position = nameStart + nameLength +
        view.getUint16(position + 30, true) + view.getUint16(position + 32, true);
    }
  } catch (error) {
    if (error instanceof RangeError) throw broken(t('ZIP の目次が途中で切れています'));
    throw error;
  }
  return files;
}

async function extract(bytes, view, name, { flags, method, crc, packedSize, size, offset }) {
  if (flags & ENCRYPTED) throw new OraError(t('暗号化されたファイルは開けません。'));
  if (offset + LOCAL_SIZE > bytes.length || view.getUint32(offset, true) !== LOCAL) {
    throw broken(t`${name} がありません`);
  }
  const start = offset + LOCAL_SIZE +
    view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
  const packed = bytes.subarray(start, start + packedSize);
  let content;
  if (method === STORED) content = packed;
  else if (method === DEFLATED) content = await inflate(packed, size, name);
  else throw new OraError(t('対応していない圧縮方式のファイルです。'));
  if (content.length !== size || crc32(content) !== crc) throw broken(t`${name} が読めません`);
  return content;
}

/** 目次に書かれた大きさを超えたら、そこでやめる。 */
async function inflate(packed, size, name) {
  const content = new Uint8Array(Math.min(size, packed.length * 1032 + 1024));
  let length = 0;
  try {
    const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      content.set(value, length);
      length += value.length;
    }
  } catch {
    throw broken(t`${name} を展開できません`);
  }
  return content.subarray(0, length);
}
