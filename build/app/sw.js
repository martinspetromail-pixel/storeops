const CACHE = 'storeops-v44-shell';
const SHELL = ['./','./index.html','./invoices.js','./lcbo-check.js','./alcohol.js','./alcohol-profit.js','./alcohol-parsers.js','./calendar.js','./ctstatements.js','./batchscan.js','./payroll-calc.js','./payroll.js','./payroll-photo.js','./margin.js','./summary.js','./lead.js','./ordercheck.js','./grocery.js','./tabs.js','./planner.js','./supplies.js','./notes.js','./notes3.js','./staff-tidy.js','./handover.js','./paperwork.js','./smokes-weekly.js','./tobacco-profit.js','./tobacco-stock.js','./tobacco-shrink.js','./account.js','./schedule-upload.js','./schedule-edit.js','./staff-file.js','./trends.js','./tags.js','./charge-alerts.js','./labour.js','./cost-check.js','./price-math.js','./pricecompare.js','./salesmix-inbox.js','./fuel-shrink.js','./templates/fuel-shrink-layout.json','./storeops-background.png','./storeops-reference.png','./manifest.webmanifest','./icons/icon-192.png','./icons/icon-512.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    event.respondWith(fetch(req).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy));
      return res;
    }).catch(() => caches.match(req).then(r => r || caches.match('./index.html'))));
  }
});
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) { data = {body: event.data?.text() || 'You have a new StoreOps message.'}; }
  const title = data.title || 'StoreOps — New message';
  const options = {
    body: data.body || 'You have a new team chat message.',
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: data.tag || 'storeops-chat',
    renotify: true,
    data: {url: data.url || './'}
  };
  event.waitUntil(self.registration.showNotification(title, options));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.location.origin).href;
  event.waitUntil(clients.matchAll({type:'window', includeUncontrolled:true}).then(list => {
    const existing = list.find(c => c.url.startsWith(self.location.origin));
    if(existing){ existing.focus(); existing.postMessage({type:'open-chat'}); return existing; }
    return clients.openWindow(url);
  }));
});
