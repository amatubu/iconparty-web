import { t } from './i18n.js';

const IMAGE_EXTENSION = /\.(png|ora|jpe?g|jfif|gif|bmp|webp|avif|hei[cf]|ico|tiff?)$/i;

/** 保存に使えるファイル名に整え、画像の拡張子を extension ('png' か 'ora') に替える。 */
export function fileNameFor(name = '', extension) {
  const base = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(IMAGE_EXTENSION, '');
  return `${base || t('名称未設定')}.${extension}`;
}
