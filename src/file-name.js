/** 保存に使えるファイル名に整え、拡張子を extension ('png' か 'ora') にする。 */
export function fileNameFor(name = '', extension) {
  const base = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/\.(png|ora)$/i, '');
  return `${base || '名称未設定'}.${extension}`;
}
