// 圖片、字型這類由瀏覽器直接讀取的 /api/… 網址，轉給頁面裡的後端回答（一般請求不經過這裡）
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || !u.pathname.startsWith('/api/') || e.request.method !== 'GET') return;
  e.respondWith((async () => {
    const page = e.clientId && (await self.clients.get(e.clientId));
    if (!page) return new Response(null, { status: 404 });
    const r = await new Promise((ok) => {
      const c = new MessageChannel(); c.port1.onmessage = (m) => ok(m.data); setTimeout(() => ok({ status: 504, headers: {}, body: null }), 15000);
      page.postMessage({ demoApi: u.pathname + u.search }, [c.port2]);
    });
    return new Response(r.body, { status: r.status, headers: r.headers });
  })());
});
