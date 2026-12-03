const CACHE = 'shixu-pwa-v27';
const CORE = ['./', './index.html', './styles.css', './schedule.css', './records.js?v=1', './courses.js?v=4', './course-import.js?v=3', './timetable-render.js?v=3', './widget-snapshot.js?v=1', './app.js?v=2.7', './manifest.json', './icon.svg'];
self.addEventListener('install', event => {
  // 不自动 skipWaiting：新版本先停在 waiting，由页面提示用户点击后再接管，旧缓存也不会被立刻清掉。
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE)));
});
self.addEventListener('activate', event => {
  // 只有旧页面全部退出后 activate 才会发生，此时再清掉旧版本缓存是安全的。
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))));
});
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  // 页面导航用 network-first：联网时取最新页面并更新缓存，断网时回退缓存，保证离线仍能打开。
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).then(response => {
      const copy = response.clone();
      caches.open(CACHE).then(cache => cache.put('./index.html', copy));
      return response;
    }).catch(() => caches.match('./index.html').then(cached => cached || caches.match('./'))));
    return;
  }
  // 静态资源保持 cache-first：命中缓存直接返回，未命中再取网络并写缓存。
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    const copy = response.clone();
    caches.open(CACHE).then(cache => cache.put(event.request, copy));
    return response;
  }).catch(() => caches.match('./index.html'))));
});
