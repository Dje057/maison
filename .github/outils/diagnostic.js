// Diagnostic sans données personnelles : ouvre l'appli (version du dépôt) avec les vraies données dans un Chrome
// de test et n'affiche que les erreurs JavaScript et l'écran atteint.
const crypto = require('crypto'), fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const SERVEUR = 'https://script.google.com/macros/s/' + process.env.DEPLOIEMENT_SERVEUR + '/exec';
const SECRET = process.env.APP_SECRET || '';
function jeton() {
  const t = Date.now(), corps = Buffer.from(['djephx57@gmail.com', t + 600000, t, 'robot-notifications'].join('|')).toString('base64url');
  return corps + '.' + crypto.createHmac('sha256', SECRET).update(corps).digest('base64url');
}
const D = path.join(process.cwd(), 'docs');
const srv = http.createServer((q, r) => { const p = decodeURIComponent(q.url.split('?')[0]).replace(/^\/maison\/?/, '/'); const f = path.join(D, p === '/' ? 'index.html' : p); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html; charset=utf-8' : f.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
(async () => {
  await new Promise(r => srv.listen(0, r));
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 } }); const pg = await ctx.newPage();
  const err = []; pg.on('pageerror', e => err.push('pageerror: ' + e.message + ' @ ' + String(e.stack || '').split('\n').slice(1, 3).join(' | ').replace(/http:\/\/[^ ]+\//g, ''))); pg.on('console', m => { if (m.type() === 'error') err.push('console: ' + m.text().slice(0, 200)); });
  const u = 'http://localhost:' + srv.address().port + '/maison/';
  await pg.goto(u + '#jeton=' + encodeURIComponent(jeton()));
  await pg.waitForTimeout(12000);
  const etat = await pg.evaluate(() => ({ verrou: !!document.getElementById('ecranVerrou') && !document.getElementById('ecranVerrou').hidden, hero: !!document.querySelector('#vueAccueil .hero'), blocs: document.querySelectorAll('#vueAccueil .bloc').length, texte: (document.querySelector('#vueAccueil') || document.body).innerText.length }));
  console.log('ACCUEIL → ' + JSON.stringify(etat));
  for (const v of ['Depenses', 'Recettes', 'Solde', 'Energie', 'Echeances']) { try { await pg.click('nav [data-vue=' + v + ']', { timeout: 3000 }); await pg.waitForTimeout(1200); console.log('ONGLET ' + v + ' → ok'); } catch (e) { console.log('ONGLET ' + v + ' → ' + e.message.split('\n')[0]); } }
  console.log('ERREURS (' + err.length + ')'); err.slice(0, 15).forEach(e => console.log('  ' + e));
  // Raccourci Apple Pay / Siri : clé active ? derniers appels (sans montant ni commerçant : le journal du dépôt est public)
  try {
    const ap = async fn => (await (await fetch(SERVEUR, { method: 'POST', body: JSON.stringify({ jeton: jeton(), fn: fn, args: [] }) })).json());
    console.log('RACCOURCI → ' + JSON.stringify((await ap('etatRaccourci')).resultat));
    const j = (await ap('lireJournalAchats')).resultat || [];
    console.log('APPELS APPLE PAY (' + j.length + ')'); j.forEach(x => console.log('  ' + x.quand + ' → ' + String(x.resultat).split(/[:·]/)[0].trim() + ' · montant reçu : ' + String(x.m).replace(/\d/g, '9').replace(/[A-Za-zÀ-ÿ]/g, 'a')));
  } catch (e) { console.log('RACCOURCI → erreur ' + e.message); }
  await b.close(); srv.close();
})().catch(e => { console.error('ERREUR ' + e.message); process.exit(1); });
