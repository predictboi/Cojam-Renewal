// Imported by the existing Workbox worker. Never open a URL supplied by a push.
const pushRoutes = {
  daily: '/?topics=1', reminder: '/?topics=1', results: '/results?topics=1',
  extra: '/?topics=1&mission=extra', flash: '/live?topics=1', friends: '/invite?topics=1'
};
self.addEventListener('push', event => {
  let message;
  try { message = event.data.json(); } catch { return; }
  if (!Object.hasOwn(pushRoutes, message?.kind) || typeof message.body !== 'string') return;
  event.waitUntil(self.registration.showNotification('COJAM', {
    body: message.body, icon: '/icons/icon-192.png', tag: 'cojam-' + message.kind,
    data: { kind: message.kind }
  }));
});
self.addEventListener('notificationclick', event => {
  const kind = event.notification.data?.kind;
  if (!Object.hasOwn(pushRoutes, kind)) return;
  event.notification.close();
  event.waitUntil((async () => {
    const url = new URL(pushRoutes[kind], self.location.origin).href;
    const windows = await self.clients.matchAll({type:'window', includeUncontrolled:true});
    const existing = windows.find(client => client.url === url);
    if (existing) return existing.focus();
    return self.clients.openWindow(url);
  })());
});
