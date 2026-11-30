/* ให้แอปเปิดได้แม้ไม่มีอินเทอร์เน็ต: ดึงไฟล์ใหม่ก่อน ถ้าออฟไลน์ใช้ไฟล์ที่เก็บไว้ */
const CACHE = 'moneybook-v7';
const FILES = ['./', './index.html', './parser.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== self.location.origin) return; // ไฟล์ภายนอก (ฟอนต์ ตัวอ่านรูป) ให้เบราว์เซอร์จัดการเอง
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache' }) // ตรวจไฟล์ใหม่จากเซิร์ฟเวอร์ทุกครั้งที่ออนไลน์
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
