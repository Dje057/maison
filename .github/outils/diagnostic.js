// Diagnostic sans données personnelles : le serveur répond-il, les données sont-elles lisibles, le site est-il servi ?
const crypto = require('crypto');
const SERVEUR = 'https://script.google.com/macros/s/' + process.env.DEPLOIEMENT_SERVEUR + '/exec';
const SECRET = process.env.APP_SECRET || '';
function jeton() {
  const t = Date.now(), corps = Buffer.from(['djephx57@gmail.com', t + 600000, t, 'robot-notifications'].join('|')).toString('base64url');
  return corps + '.' + crypto.createHmac('sha256', SECRET).update(corps).digest('base64url');
}
(async () => {
  const t0 = Date.now();
  const r = await fetch(SERVEUR, { method: 'POST', body: JSON.stringify({ jeton: jeton(), fn: 'toutLire', args: [true], appareil: 'Diagnostic' }) });
  const txt = await r.text(); let d = null; try { d = JSON.parse(txt); } catch (e) {}
  console.log('serveur → HTTP ' + r.status + ' en ' + (Date.now() - t0) + ' ms · JSON=' + !!d + ' · erreur=' + (d && d.erreur ? String(d.erreur).slice(0, 160) : 'non') + ' · taille=' + txt.length);
  if (d && d.resultat) {
    const R = d.resultat;
    Object.keys(R).forEach(k => { const v = R[k]; console.log('  ' + k + ' : ' + (Array.isArray(v) ? v.length + ' lignes' : typeof v)); });
    const nulls = (R.depenses || []).filter(x => x.montant == null || !isFinite(x.montant)).length;
    const datesKo = (R.depenses || []).filter(x => !/^\d{4}-\d{2}-\d{2}$/.test(String(x.date))).length;
    console.log('  dépenses sans montant=' + nulls + ' · dates anormales=' + datesKo);
    const rg = R.reglages || {}; console.log('  réglages : ' + Object.keys(rg).length + ' clés · types=' + JSON.stringify(Object.fromEntries(Object.entries(rg).map(([k, v]) => [k, typeof v]))).slice(0, 400));
  }
  for (let i = 0; i < 3; i++) {
    const h = await fetch('https://dje057.github.io/maison/', { method: 'HEAD', cache: 'no-store' });
    console.log('site HEAD ' + i + ' → ' + h.status + ' etag=' + h.headers.get('etag') + ' enc=' + h.headers.get('content-encoding'));
  }
  const g = await fetch('https://dje057.github.io/maison/'); const html = await g.text();
  console.log('site GET → ' + g.status + ' taille=' + html.length + ' etag=' + g.headers.get('etag') + ' version récente=' + html.includes('nbAcc'));
})().catch(e => { console.error('ERREUR ' + e.message); process.exit(1); });
