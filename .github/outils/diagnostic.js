// Diagnostic sans données personnelles : teste les liens des raccourcis (Apple Pay, plein) avec une fausse clé.
const SERVEUR = 'https://script.google.com/macros/s/' + process.env.DEPLOIEMENT_SERVEUR + '/exec';
async function essai(nom, url, opts) {
  try {
    const r = await fetch(url, opts || {});
    const brut = await r.text();
    const t = brut.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    console.log(nom + ' → HTTP ' + r.status + ' · ' + (r.headers.get('content-type') || '') + ' · ' + t.slice(0, 300));
  } catch (e) { console.log(nom + ' → erreur ' + e.message); }
}
(async () => {
  await essai('GET achat', SERVEUR + '?achat=faux&m=12%2C50&qui=Test%20Magasin');
  await essai('GET achat sans montant', SERVEUR + '?achat=faux&m=&qui=');
  await essai('POST achat', SERVEUR + '?achat=faux&m=1&qui=Test', { method: 'POST', body: '' });
  await essai('POST json achat', SERVEUR + '?achat=faux&m=1&qui=Test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  await essai('GET plein', SERVEUR + '?plein=faux&texte=100%20euros%2050%20litres');
})();
