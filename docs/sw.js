// Maison : affiche les notifications envoyées par le robot (aucune mise en cache ici).
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (er) { d = { texte: e.data ? e.data.text() : '' }; }
  // Notification sans contenu = alerte immédiate du serveur : un nouvel appareil vient de se connecter.
  if (!d.titre && !d.texte) d = { titre: '🔐 Nouvel appareil connecté', texte: 'Un appareil vient de se connecter à Maison. Si ce n\'est pas toi : Réglages → Appareils connectés.', vue: 'Reglages' };
  e.waitUntil(self.registration.showNotification(d.titre || 'Maison', {
    body: d.texte || '', icon: '/maison/icone-192.png?v=3', badge: '/maison/icone-192.png?v=3',
    data: { vue: d.vue || 'Accueil' }
  }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = '/maison/#vue=' + encodeURIComponent((e.notification.data && e.notification.data.vue) || 'Accueil');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (l) {
    for (var i = 0; i < l.length; i++) { if ('focus' in l[i]) { l[i].postMessage({ vue: e.notification.data && e.notification.data.vue }); return l[i].focus(); } }
    return self.clients.openWindow(url);
  }));
});
