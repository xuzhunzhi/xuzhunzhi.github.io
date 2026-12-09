/* Straycat Shelter — Media-only Stale-While-Revalidate Service Worker */
const MEDIA_CACHE = 'straycat-media-v3';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== MEDIA_CACHE).map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith('/images/') && !url.pathname.startsWith('/fonts/')) return;

  // 先发起网络请求并写入/清理缓存；waitUntil 必须在 fetch 事件内同步调用
  const cachePromise = caches.open(MEDIA_CACHE);
  const networkPromise = cachePromise
    .then((cache) =>
      fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          // 缓存写入失败也不影响响应，但让 networkPromise 等到写入结束，避免 SW 提前终止
          return cache.put(req, res.clone()).catch(() => {}).then(() => res);
        }
        if (res && res.status === 404) {
          // 已删除的图片/字体：清掉旧缓存，避免永久驻留
          return cache.delete(req).catch(() => {}).then(() => res);
        }
        return res;
      })
    )
    .catch(() => null);

  event.waitUntil(networkPromise);

  event.respondWith(
    cachePromise
      .then(async (cache) => {
        const cached = await cache.match(req);
        // 命中缓存立即返回，networkPromise 在后台更新
        if (cached) return cached;
        // 未命中则复用同一个网络请求
        return (await networkPromise) || Response.error();
      })
      .catch(() => Response.error())
  );
});
