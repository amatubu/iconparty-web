/** ホーム画面に追加したアイコンから開いているかどうか。タブがないので、別のページへ移ると戻りにくい。 */
export const isHomeScreenApp = () =>
  navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

/**
 * ホーム画面から開いているときは、マニュアルへのリンクで、ページを移らずに絵の上に重ねて出す。
 * 絵も、取り消しの履歴も、そのまま残る。
 */
export function setUpManual(link, dialog) {
  const frame = dialog.querySelector('iframe');
  dialog.querySelector('button').addEventListener('click', () => dialog.close());
  // マニュアルの中の「IconParty を開く」は、重ねた画面の中で開かず、絵に戻る
  frame.addEventListener('load', () => {
    frame.contentDocument.querySelector('.open-app')?.addEventListener('click', (event) => {
      event.preventDefault();
      dialog.close();
    });
  });
  link.addEventListener('click', (event) => {
    if (!isHomeScreenApp()) return;
    event.preventDefault();
    // 2回目からは、前に読んでいた所を出す
    if (!frame.hasAttribute('src')) frame.src = link.href;
    dialog.showModal();
  });
}
