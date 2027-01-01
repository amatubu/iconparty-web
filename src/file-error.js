/** ファイルの中身による失敗。message はそのまま画面に出せる日本語。 */
export class FileError extends Error {
  constructor(message) {
    super(message);
    this.name = 'FileError';
  }
}
