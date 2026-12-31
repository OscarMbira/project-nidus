/* global self, URL */
/**
 * Supplemental service worker script (imported by Workbox-generated SW).
 * Handles push display; server-side sending is configured separately (e.g. Edge Function).
 */
self.addEventListener('push', function (event) {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { title: 'Project Nidus', body: event.data ? event.data.text() : 'New notification' }
  }
  const title = data.title || 'Project Nidus'
  const options = {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || 'nidus-default',
    data: data.data || {},
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', function (event) {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      // v1370: open the notification's page (e.g. the approval) in an open window, else in a new one.
      for (let i = 0; i < clientList.length; i++) {
        const c = clientList[i]
        if (c.url && 'focus' in c) {
          const target = new URL(url, self.location.origin).href
          if (url !== '/' && c.url !== target && 'navigate' in c) {
            return c.navigate(target).then(function (w) { return (w || c).focus() })
          }
          return c.focus()
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url)
    })
  )
})
