// เก็บโครงหน้า "เอกสารสแกนแหลมฉบัง" ไว้ในเบราว์เซอร์ เพื่อให้หน้าที่เปิดค้างไว้ (หรือเปิดใหม่) ยังขึ้นได้แม้เครื่องหลักปิดอยู่
// ไม่เก็บข้อมูลจากจดหมาย: ข้อมูลล่าสุดเก็บใน localStorage ของหน้าเอง เมื่อเครื่องหลักกลับมา หน้าจะดึงใหม่เอง
const CACHE = 'lcb-shell-v1';
const SHELL = ['/lcb-scan', '/styles.css', '/pages/lcb-scan.css', '/pages/lcb-scan.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => Promise.all(SHELL.map((u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? c.put(u, r) : null)).catch(() => {}))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// ออนไลน์ใช้ของใหม่เสมอ (และอัปเดตของที่เก็บไว้) ต่อเครื่องหลักไม่ได้หรือตอบผิดปกติจึงใช้ของที่เก็บไว้
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !SHELL.includes(url.pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 5000);
    try {
      const res = await fetch(url.pathname, { signal: ctl.signal, cache: 'no-store' });
      if (res.ok) { cache.put(url.pathname, res.clone()); return res; }
      return (await cache.match(url.pathname)) || res;
    } catch {
      return (await cache.match(url.pathname)) || Response.error();
    } finally {
      clearTimeout(t);
    }
  })());
});
