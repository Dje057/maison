// Robot des notifications Maison (lancé par GitHub toutes les 15 minutes environ).
// Il demande au serveur Google les notifications à envoyer, puis les envoie aux téléphones abonnés.
const crypto = require('crypto');
const webpush = require('web-push');

const SERVEUR = 'https://script.google.com/macros/s/' + process.env.DEPLOIEMENT_SERVEUR + '/exec';
const SECRET = process.env.APP_SECRET || '';
const TEST = process.env.TEST === 'oui';
if (SECRET.length < 32) { console.error('Secret APP_SECRET absent.'); process.exit(1); }

// Jeton du robot : même format que celui de l'appli, valable 1 heure, appareil « robot-notifications ».
function jetonRobot() {
  const maintenant = Date.now();
  const corps = Buffer.from([process.env.EMAIL || 'djephx57@gmail.com', maintenant + 3600000, maintenant, 'robot-notifications'].join('|'), 'utf8').toString('base64url');
  return corps + '.' + crypto.createHmac('sha256', SECRET).update(corps).digest('base64url');
}
async function appel(fn, args) {
  const r = await fetch(SERVEUR, { method: 'POST', body: JSON.stringify({ jeton: jetonRobot(), fn, args: args || [], appareil: 'Robot des notifications' }), redirect: 'follow' });
  const d = await r.json();
  if (d.erreur || d.connexion) throw new Error('Serveur : ' + (d.erreur || 'jeton refusé'));
  return d.resultat;
}

(async () => {
  const r = await appel('notificationsAEnvoyer', [TEST]);
  console.log(r.messages.length + ' notification(s), ' + r.abonnements.length + ' appareil(s) abonné(s).');
  if (!r.messages.length || !r.abonnements.length) return;
  webpush.setVapidDetails('mailto:' + (process.env.EMAIL || 'djephx57@gmail.com'), r.vapid.publique, r.vapid.privee);
  const perimes = [];
  for (const abo of r.abonnements) {
    for (const m of r.messages) {
      try {
        await webpush.sendNotification({ endpoint: abo.endpoint, keys: abo.keys }, JSON.stringify(m), { TTL: 86400, urgency: 'normal' });
      } catch (e) {
        console.log('Échec (' + (e.statusCode || '?') + ') pour ' + (abo.appareil || 'un appareil'));
        if (e.statusCode === 404 || e.statusCode === 410) { perimes.push(abo.endpoint); break; }
      }
    }
  }
  if (perimes.length) await appel('retirerAbonnements', [perimes]);
})().catch(e => { console.error(e.message); process.exit(1); });
