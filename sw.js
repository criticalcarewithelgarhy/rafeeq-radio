const CACHE = 'rafeeq-v59';
const STATIC = [
  '/',
  '/index.html',
  '/manifest.json',
  '/css/app.css',
  '/css/app-ltr.css',
  '/js/move.js',
  '/js/i18n.js',
  '/js/theme.js',
  '/js/zones.js',
  '/js/countries-en.js',
  '/js/stations-seed.js',
  '/js/countries-ar.js',
  '/js/store.js',
  '/js/sources.js',
  '/js/player.js',
  '/js/player-native.js',
  '/js/nav.js',
  '/js/prayer.js',
  '/js/qibla.js',
  '/js/alarm.js',
  '/js/ramadan.js',
  '/js/adhan.js',
  '/js/nowplaying.js',
  '/js/screen.js',
  '/js/globe.js',
  '/js/news.js',
  '/js/install.js',
  '/js/app.js',
  '/js/tv-web.js',
  '/js/tv.js',
  '/assets/icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(STATIC.map(u => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Pass through audio streams, external APIs, and fonts
  if (
    e.request.url.includes('api.radio-browser.info') ||
    e.request.url.includes('mp3quran') ||
    e.request.url.includes('googleapis.com') ||
    e.request.url.startsWith('http') && !url.origin.includes(self.location.hostname)
  ) {
    return;
  }
  // Cache-first for local static assets
  e.respondWith(
    caches.match(e.request).then(cached => cached || fetch(e.request))
  );
});
