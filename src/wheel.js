/** macOS の Chrome と Safari で、マウスのホイールの deltaY はこの値の倍数になる */
const MAC_MOUSE_DELTA = 4.000244140625;

/**
 * マウスのホイールなら true、トラックパッドの 2 本指のスクロールなら false。
 * ブラウザには両者を区別する正式な方法がないため、値の特徴から推測する。
 * Magic Mouse は、トラックパッドと同じ形で届くので false になる。
 */
export function isMouseWheel(event) {
  // Firefox は、先に deltaMode を読んだときだけホイールを行単位で返す
  if (event.deltaMode !== 0) return true;
  if (event.deltaX !== 0 || event.deltaY === 0) return false;
  if (event.deltaY % MAC_MOUSE_DELTA === 0) return true;
  // Windows と Linux のホイールは 120 の倍数。トラックパッドは wheelDeltaY が deltaY の -3 倍になる
  return event.wheelDeltaY % 120 === 0 && event.wheelDeltaY !== event.deltaY * -3;
}
