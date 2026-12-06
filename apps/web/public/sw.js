/**
 * Service worker клуба.
 *
 * Задача — установка на экран и мгновенный повторный запуск, а не офлайн-игра.
 * Поэтому стратегии простые и безопасные:
 *   - API и сокеты никогда не кэшируются: деньги и живые события только из сети;
 *   - навигация — сеть, при обрыве отдаём сохранённую оболочку;
 *   - статика с хешем в имени — из кэша, в фоне обновляем.
 */

const VERSION = 'v1';
const SHELL_CACHE = `club-shell-${VERSION}`;
const ASSET_CACHE = `club-assets-${VERSION}`;

/** Минимум, чтобы приложение открывалось без сети. */
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== ASSET_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** Служебные пути, которые не трогаем никогда. */
function isPrivate(url) {
  return (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/socket.io') ||
    url.pathname.startsWith('/@')
  );
}

self.addEventListener('fetch', (event) => {
  const request = event.request;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isPrivate(url)) return;

  // Навигация: сначала сеть, иначе сохранённая оболочка.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put('/', copy)).catch(() => undefined);
          return response;
        })
        .catch(async () => {
          const cached = await caches.match('/');
          return cached ?? caches.match('/index.html');
        }),
    );
    return;
  }

  // Статика: из кэша сразу, обновление — в фоне.
  event.respondWith(
    caches.open(ASSET_CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      const network = fetch(request)
        .then((response) => {
          if (response.ok) cache.put(request, response.clone()).catch(() => undefined);
          return response;
        })
        .catch(() => cached);

      return cached ?? network;
    }),
  );
});
