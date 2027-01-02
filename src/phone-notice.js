/**
 * スマートフォンと見なす、画面の短い辺の長さ (CSS の px)。いちばん小さい iPad mini は 744 ある。
 * ウインドウではなく画面の大きさを見るので、パソコンの小さいウインドウや、iPad の画面分割では当てはまらない。
 */
const PHONE_SIDE = 600;

export const isPhone = ({ width, height }, isTouch) => isTouch && Math.min(width, height) < PHONE_SIDE;

/** スマートフォンで開いた人に、パソコンかタブレットを勧める。閉じれば、そのまま使える。 */
export function showPhoneNotice(dialog, { openManual, onClose }) {
  if (!isPhone(screen, matchMedia('(pointer: coarse)').matches)) return;
  dialog.querySelector('.open-manual').addEventListener('click', openManual);
  dialog.addEventListener('close', onClose, { once: true });
  dialog.showModal();
}
