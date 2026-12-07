// Service Worker extension for maktabada.so OS-level push & notification click handling.
// Loaded by the Workbox service worker via workbox.importScripts.

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    try {
      payload = { body: event.data ? event.data.text() : '' };
    } catch {
      payload = {};
    }
  }

  const title =
    typeof payload.title === 'string' && payload.title.trim()
      ? payload.title.trim()
      : 'Ogeysiis Cusub · maktabada.so';
  const body =
    typeof payload.body === 'string' && payload.body.trim()
      ? payload.body.trim()
      : 'Farriin cusub ayaa ka timid maamulka maktabada.so.';
  const bookId = typeof payload.bookId === 'string' ? payload.bookId.trim() : '';
  const announcementId =
    typeof payload.announcementId === 'string' ? payload.announcementId.trim() : '';
  const priority = payload.priority === 'important' ? 'important' : 'normal';
  const targetUrl = bookId
    ? `/?openBook=${encodeURIComponent(bookId)}`
    : typeof payload.url === 'string' && payload.url.startsWith('/')
    ? payload.url
    : '/';

  const options = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: announcementId
      ? `maktabada-admin-${announcementId}`
      : 'maktabada-admin-announcement',
    renotify: true,
    requireInteraction: priority === 'important',
    vibrate: priority === 'important' ? [200, 100, 200] : [120],
    data: {
      url: targetUrl,
      bookId,
      announcementId,
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const bookId = typeof data.bookId === 'string' ? data.bookId : '';
  const announcementId = typeof data.announcementId === 'string' ? data.announcementId : '';
  const targetPath =
    typeof data.url === 'string' && data.url.startsWith('/')
      ? data.url
      : bookId
      ? `/?openBook=${encodeURIComponent(bookId)}`
      : '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        for (const client of clientList) {
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            client.postMessage({
              type: 'MAKTABADA_NOTIFICATION_CLICK',
              bookId,
              announcementId,
            });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetPath);
        }
        return undefined;
      })
  );
});
