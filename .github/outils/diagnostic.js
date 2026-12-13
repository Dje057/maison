// Diagnostic sans données personnelles : teste les liens des raccourcis (Apple Pay, plein) avec une fausse clé.
const SERVEUR = 'https://script.google.com/macros/s/' + process.env.DEPLOIEMENT_SERVEUR + '/exec';
async function essai(nom, url, opts) {
  try {
    const r = await fetch(url, opts || {});
    const t = (await r.text()).replace(/\s+/g, ' ');
    console.log(nom + ' → HTTP ' + r.status + ' · ' + (r.headers.get('content-type') || '') + ' · ' + t.slice(0, 140));
  } catch (e) { console.log(nom + ' → erreur ' + e.message); }
}
(async () => {
  await essai('GET achat', SERVEUR + '?achat=faux&m=12%2C50&c=Test%20Magasin');
  await essai('GET achat sans montant', SERVEUR + '?achat=faux&m=&c=');
  await essai('POST achat', SERVEUR + '?achat=faux&m=1&c=Test', { method: 'POST', body: '' });
  await essai('POST json achat', SERVEUR + '?achat=faux&m=1&c=Test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  await essai('GET plein', SERVEUR + '?plein=faux&texte=100%20euros%2050%20litres');
})();
