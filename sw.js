/* Travel Live Translator — 오프라인 셸 서비스 워커 */
const CACHE = 'tlt-shell-v1';
const CORE = [
  './', './index.html', './css/app.css', './js/phrases.js', './js/engines.js', './js/app.js',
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

  if (req.mode === 'navigate') {
    ev.respondWith(fetch(req).then(function (res) {
      const copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put('./index.html', copy); });
      return res;
    }).catch(function () { return caches.match('./index.html'); }));
    return;
  }
  ev.respondWith(caches.match(req).then(function (hit) {
    const net = fetch(req).then(function (res) {
      if (res && res.ok) caches.open(CACHE).then(function (c) { c.put(req, res.clone()); });
      return res;
    }).catch(function () { return hit; });
    return hit || net;
  }));
});
