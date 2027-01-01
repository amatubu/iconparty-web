/** OpenRaster の読み込みの失敗。message はそのまま画面に出せる日本語。 */
export class OraError extends Error {
  constructor(message) {
    super(message);
    this.name = 'OraError';
  }
}

export const broken = (detail) => new OraError(`OpenRaster ファイルが壊れています(${detail})。`);
