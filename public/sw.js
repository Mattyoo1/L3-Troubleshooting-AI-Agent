// 오프라인에서도 화면이 열리게 한다. /api 응답은 절대 저장하지 않는다.
const CACHE = 'app-v4';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.json', '/icon-192.png'])).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const save = (res, key) => { if (res.ok && res.type === 'basic') { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(key, copy))); } return res; };
  // 화면(HTML)은 새 버전을 먼저 찾고, 파일 이름에 해시가 붙는 정적 파일은 저장본을 먼저 쓴다.
  if (request.mode === 'navigate') e.respondWith(fetch(request).then((r) => (r.headers.get('content-type')?.includes('text/html') ? save(r, '/') : r)).catch(() => caches.match('/')));
  else e.respondWith(caches.match(request).then((hit) => hit || fetch(request).then((r) => save(r, request))));
});
