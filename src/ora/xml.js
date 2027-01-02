import { broken } from './format.js';
import { t } from '../i18n.js';

/** コメントなど、読み飛ばすものか、タグ 1 つ */
const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<(\/?)([^\s<>/=]+)((?:\s+[^\s<>/=]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
const ATTRIBUTE = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function unescape(text) {
  return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, decimal, name) => {
    if (name) return ENTITIES[name] ?? whole;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** 属性の値に入れられるようにする。XML に書けない制御文字は除く。 */
export function escapeXml(text) {
  const entities = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' };
  return text
    .replace(/[\u0000-\u001f\ufffe\uffff]/g, ' ')
    .replace(/[<>&"]/g, (character) => entities[character]);
}

/**
 * XML の要素と属性だけを読む。stack.xml に文章は入らないので、文字の部分は捨てる。
 * Node のテストでも動くように、DOMParser は使わない。
 * @typedef {{name: string, attributes: Record<string, string>, children: Element[]}} Element
 * @returns {Element} いちばん外側の要素
 */
export function parseXml(source) {
  const root = { name: '', attributes: {}, children: [] };
  const open = [root];
  for (const [, closing, name, attributes, selfClosing] of source.matchAll(TOKEN)) {
    if (!name) continue;
    if (closing) {
      if (open.length === 1 || open.pop().name !== name) throw broken(t('stack.xml のタグが合いません'));
      continue;
    }
    const element = { name, attributes: {}, children: [] };
    for (const [, key, double, single] of attributes.matchAll(ATTRIBUTE)) {
      element.attributes[key] = unescape(double ?? single);
    }
    open.at(-1).children.push(element);
    if (!selfClosing) open.push(element);
  }
  if (open.length !== 1 || root.children.length !== 1) throw broken(t('stack.xml が読めません'));
  return root.children[0];
}
