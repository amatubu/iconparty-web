// 開くたびに、全部のファイルが新しいかをサーバーに確かめる。つながらないときは、前に開いたときの控えで始める
const COPY = 'iconparty';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(latest(request.url, event));
});
async function latest(url, event) {
  const copies = await caches.open(COPY);
  try {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) return response;
    // 行き先の違うページを元の URL のまま返すと、中のリンクがずれる
    if (response.redirected) return Response.redirect(response.url);
    event.waitUntil(copies.put(url, response.clone()));
    // ブラウザのメモリーに残った古いものを、次に使わせない
    const headers = new Headers(response.headers);
    headers.set('cache-control', 'no-store');
    return new Response(response.body, { status: response.status, headers });
  } catch (error) {
    const copy = await copies.match(url);
    if (copy) return copy;
    throw error;
  }
}
