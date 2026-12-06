const CACHE_NAME = 'validaspei-v10';
const STATIC_LIBS_CACHE = 'validaspei-libs-v1';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './js/banks.js',
  './js/storage.js',
  './js/parser.js',
  './js/ocr.js',
  './js/gemini.js',
  './js/cepXml.js',
  './js/app.js'
];

const HEAVY_STATIC_ASSETS = [
  './libs/jspdf.umd.min.js',
  './libs/pdfjs/pdf.min.js',
  './libs/pdfjs/pdf.worker.min.js',
  './libs/tesseract/tesseract.min.js',
  './libs/tesseract/worker.min.js',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS).catch(() => {})),
      caches.open(STATIC_LIBS_CACHE).then((cache) => cache.addAll(HEAVY_STATIC_ASSETS).catch(() => {}))
    ])
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== STATIC_LIBS_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isHeavyStatic = url.pathname.includes('/libs/') || url.pathname.includes('/icons/');

  if (isHeavyStatic) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((response) => {
          if (response && response.status === 200) {
            const copy = response.clone();
            caches.open(STATIC_LIBS_CACHE).then((cache) => cache.put(event.request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // Network-First para HTML/CSS/JS -> siempre obtienes la versión más reciente al instante
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
