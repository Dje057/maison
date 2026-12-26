// État d'une copie séparée, sans rien de personnel : nombre de lignes par table et les mois concernés.
'use strict';
const fs = require('fs'), crypto = require('crypto');
const cfg = JSON.parse(fs.readFileSync(process.env.CONFIG, 'utf8'));
const etat = JSON.parse(fs.readFileSync('.github/copies/' + process.env.NOM + '.json', 'utf8'));
(async () => {
  const t = Date.now(), corps = Buffer.from([cfg.email, t + 600000, t, 'robot-notifications'].join('|')).toString('base64url');
  const jeton = corps + '.' + crypto.createHmac('sha256', cfg.secret).update(corps).digest('base64url');
  const appel = async (fn) => (await (await fetch('https://script.google.com/macros/s/' + etat.serveur.deploymentId + '/exec', { method: 'POST', body: JSON.stringify({ jeton, fn, args: [] }) })).json());
  if (process.env.ACTION === 'vider-prelevements') { const v = await appel('viderPrelevementsCopie'); console.log('Nettoyage : ' + JSON.stringify(v.resultat || v.erreur)); }
  const r = await fetch('https://script.google.com/macros/s/' + etat.serveur.deploymentId + '/exec', { method: 'POST', body: JSON.stringify({ jeton, fn: 'toutLire', args: [] }) });
  const d = (await r.json()).resultat || {};
  for (const k of ['depenses', 'recettes', 'recurrentes', 'echeances', 'releves', 'documents', 'auto']) {
    const l = d[k] || [];
    const mois = [...new Set(l.map(x => String(x.date || x.debut || '').slice(0, 7)).filter(Boolean))].sort();
    console.log(k + ' : ' + l.length + ' ligne(s)' + (mois.length ? ' · mois ' + mois[0] + ' → ' + mois[mois.length - 1] : '') + (k === 'depenses' ? ' · dont ' + l.filter(x => x.rec).length + ' issues de prélèvements' : ''));
  }
  const g = d.reglages || {};
  console.log('réglages remplis : ' + Object.keys(g).filter(k => g[k] !== '' && g[k] !== '{}').length + ' · crédit immo rempli : ' + (g.creditMensualite ? 'oui' : 'non') + ' · solde de départ : ' + (g.soldesDepart && g.soldesDepart !== '{}' ? 'oui' : 'non'));
})().catch(e => { console.error(e.message); process.exit(1); });
