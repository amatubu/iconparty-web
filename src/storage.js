/** localStorage。使えないブラウザでは null。 */
export function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // 設定で禁止されているブラウザ
  }
}
