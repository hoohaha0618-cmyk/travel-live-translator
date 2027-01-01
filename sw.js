/* Travel Live Translator — 오프라인 셸 서비스 워커 (v4 · 네트워크 우선 → 새 버전이 새로고침 한 번에 반영) */
const CACHE = 'tlt-shell-v4';
const CORE = [
  './', './index.html', './css/app.css', './js/phrases.js', './js/japron.js', './js/gemini.js', './js/engines.js', './js/app.js',
  './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './fonts/Pretendard-Regular.woff2', './fonts/Pretendard-Medium.woff2', './fonts/Pretendard-SemiBold.woff2',
  './fonts/Pretendard-Bold.woff2', './fonts/Pretendard-ExtraBold.woff2'
];

self.addEventListener('install', function (ev) {
  ev.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (ev) {
  ev.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (ev) {
  const req = ev.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 무료 번역 API 등 외부 요청은 그대로 통과

  // 네트워크 우선: 항상 최신 파일을 받고, 오프라인·실패 시에만 캐시로 폴백
  ev.respondWith(
    fetch(req, { cache: 'no-cache' }).then(function (res) {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        if (hit) return hit;
        if (req.mode === 'navigate') return caches.match('./index.html');
        return new Response('', { status: 503, statusText: 'offline' });
      });
    })
  );
});
