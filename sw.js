// tools/build-sw.mjs が生成。直接編集しない。
const CACHE = 'eiyo-note-b8679b696041';
const CAMERA = 'eiyo-cam-1fede06cbc6d';
const FILES = [
  "./",
  "data/dri.js",
  "data/foods.js",
  "data/methods.js",
  "data/photo-labels.js",
  "data/recipes.js",
  "data/sell.js",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "index.html",
  "manifest.webmanifest",
  "src/app.js",
  "src/camera.js",
  "src/catalog.js",
  "src/course.js",
  "src/html.js",
  "src/label-text.js",
  "src/mascot.js",
  "src/native.js",
  "src/nutrients.js",
  "src/nutrition.js",
  "src/photo-worker.js",
  "src/plan.js",
  "src/radar.js",
  "src/recommend.js",
  "src/records.js",
  "src/requirements.js",
  "src/review.js",
  "src/search.js",
  "src/shopping.js",
  "src/status.js",
  "src/store.js",
  "styles.css"
];
self.addEventListener('install', (e) => {
  // 古いタブが残っていても、次に開いたときから新しい版にする（画面は起動時に全部読み込むので、混ざらない）
  self.skipWaiting();
  // HTTPキャッシュの古いファイルが混ざらないよう、必ず取り直す
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => /^eiyo-(note|cam)-/.test(k) && k !== CACHE && k !== CAMERA).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (new URL(e.request.url).pathname.includes('/vendor/')) {
    e.respondWith(caches.open(CAMERA).then(async (c) => {
      const hit = await c.match(e.request.url);
      if (hit) return hit;
      const res = await fetch(e.request.url, { cache: 'no-cache' });
      if (res.status === 200) e.waitUntil(c.put(e.request.url, res.clone()).catch(() => {}));
      return res;
    }));
    return;
  }
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit ?? fetch(e.request)));
});
