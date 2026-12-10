// Diagnostic sans données personnelles : vérifie que la photo du véhicule arrive bien du serveur.
const crypto = require('crypto');
const SERVEUR = 'https://script.google.com/macros/s/' + process.env.DEPLOIEMENT_SERVEUR + '/exec';
const SECRET = process.env.APP_SECRET || '';
function jeton() {
  const t = Date.now(), corps = Buffer.from(['djephx57@gmail.com', t + 600000, t, 'robot-notifications'].join('|')).toString('base64url');
  return corps + '.' + crypto.createHmac('sha256', SECRET).update(corps).digest('base64url');
}
async function appel(fn, args) {
  const r = await fetch(SERVEUR, { method: 'POST', body: JSON.stringify({ jeton: jeton(), fn, args: args || [], appareil: 'Diagnostic' }) });
  return r.json();
}
(async () => {
  let d = await appel('toutLire', [false]);
  console.log('lecture normale : erreur=' + !!d.erreur + ' documents=' + (d.resultat ? d.resultat.documents.length : '?') + ' photo=' + !!(d.resultat && d.resultat.documents.some(x => x.energie === 'auto' && x.type === 'photo')) + ' modif=' + !!(d.resultat && d.resultat.modif));
  d = await appel('toutLire', [true]);
  console.log('lecture forcée : documents=' + (d.resultat ? d.resultat.documents.length : '?') + ' photo=' + !!(d.resultat && d.resultat.documents.some(x => x.energie === 'auto' && x.type === 'photo')));
  const p = await appel('documentLire', ['photo-vito']);
  console.log('photo : erreur=' + (p.erreur ? String(p.erreur).slice(0, 120) : 'non') + ' type=' + (p.resultat && p.resultat.type) + ' taille=' + (p.resultat ? p.resultat.b64.length : 0));
})().catch(e => { console.error(e.message); process.exit(1); });
