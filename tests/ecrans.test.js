// Tests des écrans dans un vrai navigateur (Chrome sans fenêtre), avec le serveur Code.js simulé.
// Lancer : NODE_PATH=/opt/npm-tools/node_modules node tests/ecrans.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');
const { fauxGoogle } = require('./faux-google');

const DOSSIER = path.join(__dirname, '..', 'docs');
const CAPTURES = process.env.CAPTURES || '';
const FICHIER = path.join(__dirname, 'donnees-test.json');
const donnees = JSON.parse(fs.readFileSync(FICHIER, 'utf8'));
// Relevés et documents de test (le serveur ne les recopie plus lui-même).
if (!donnees.releves || donnees.releves.length < 2) donnees.releves = JSON.parse(fs.readFileSync(path.join(__dirname, 'releves-test.json'), 'utf8'));
if (!donnees.documents || donnees.documents.length < 2) donnees.documents = [['id', 'nom', 'energie', 'type', 'date', 'montant', 'fichier', 'apercu', 'cree'],
  ['doc-uem', 'Échéancier UEM 2026-2027', 'elec', 'echeancier', '2026-12-08', '', '1a_terxd9_NRHuaHrHs3j8ly-aP2419zT', '', '2026-12-09'],
  ['doc-engie', 'Facture annuelle Engie 2026', 'gaz', 'facture', '2026-02-08', '-271,24 € (remboursé)', 'f-engie', '', '2026-12-09'],
  ['doc-eau', 'Facture Veolia eau oct. 2026', 'eau', 'facture', '2026-10-01', '164,68 €', 'f-eau', '', '2026-12-09']];
const g = fauxGoogle(donnees, { proprietes: {},
  drive: { '1a_terxd9_NRHuaHrHs3j8ly-aP2419zT': { buf: Buffer.from('%PDF-1.4 essai'), mime: 'application/pdf', nom: 'uem.pdf' } } });
const jeton = g.api.creerJeton_('djephx57@gmail.com');
let delai = 0, appels = [];

const serveur = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]).replace(/^\/maison\/?/, '/');
  const f = path.join(DOSSIER, p === '/' ? 'index.html' : p);
  if (!f.startsWith(DOSSIER) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html; charset=utf-8' : f.endsWith('.json') ? 'application/json' : 'image/png' });
  fs.createReadStream(f).pipe(res);
});

let n = 0;
async function etape(nom, fn) { if (process.env.COPIE && /énergie|PDF|Tempo/.test(nom)) { console.log('– (sans objet dans une copie) ' + nom); return; } await fn(); n++; console.log('✓ ' + nom); }
async function capture(page, nom) { if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, nom + '.png'), fullPage: true }); }

(async () => {
  await new Promise(r => serveur.listen(0, r));
  const base = 'http://localhost:' + serveur.address().port + '/maison/';
  const navigateur = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await navigateur.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const page = await ctx.newPage();
  const erreurs = [];
  const accueil = async () => { if (await page.isVisible('nav [data-vue="Accueil"]')) await page.click('nav [data-vue="Accueil"]'); else await page.click('section.page:not([hidden]) .btnMaison'); };
  page.on('pageerror', e => erreurs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Content Security Policy|favicon/.test(m.text())) erreurs.push(m.text()); });
  await page.route('https://script.google.com/**', async route => {
    const q = JSON.parse(route.request().postData() || '{}');
    appels.push(q.fn);
    const rep = g.api.doPost({ postData: { contents: JSON.stringify(q) } }).texte;
    if (delai) await new Promise(r => setTimeout(r, delai));
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: rep });
  });
  const sc = process.env.COPIE ? '?serveur=' + encodeURIComponent('https://script.google.com/macros/s/AKfycbTESTSERVEURCOPIE000000/exec') + '&connexion=' + encodeURIComponent('https://script.google.com/macros/s/AKfycbTESTCONNEXIONCOPIE0000/exec') : '';
  await page.goto(base + sc + '#jeton=' + encodeURIComponent(jeton));
  await page.waitForSelector('#vueAccueil .hero');

  await etape('accueil : crédit auto sous crédit immobilier, sans « Dernières dépenses »', async () => {
    const t = await page.textContent('#vueAccueil');
    assert.ok(!/Dernières dépenses/.test(t));
    const i = t.indexOf('Crédit immobilier'), j = t.indexOf('Crédit auto');
    assert.ok(i > 0 && j > i, 'ordre des crédits');
    assert.ok(/restant dû/.test(t));
    assert.ok(/Recettes de décembre/.test(t) || /Recettes de/.test(t));
    await capture(page, '01-accueil');
  });

  await etape('accueil : prochaines échéances remplies (entretien + prélèvements)', async () => {
    const t = await page.textContent('#vueAccueil');
    const k = t.indexOf('Prochaines échéances');
    const suite = t.slice(k);
    assert.ok(!/Rien de prévu/.test(suite), 'encart vide');
    assert.ok(/Entretien chaudière/.test(suite), 'entretien chaudière affiché');
    assert.ok(/Prélèvement/.test(suite), 'prélèvements affichés');
  });

  await etape('une dépense ajoutée se voit tout de suite (avant la réponse du serveur)', async () => {
    delai = 2500;
    await page.click('#btnPlus');
    await page.click('#chDep');
    await page.fill('#fMontant', '41,97');
    await page.selectOption('#fCat', 'autre');
    await page.fill('#fLib', 'Paypal achat');
    await page.click('#fOk');
    await page.waitForTimeout(300);
    const t = await page.textContent('#vueDepenses');
    assert.ok(!(await page.isHidden('#vueDepenses')), 'écran Dépenses ouvert');
    assert.ok(/Paypal achat/.test(t), 'visible tout de suite');
    assert.ok(await page.$('.ligne.nouveau'), 'ligne mise en évidence');
    await capture(page, '02-depense-ajoutee');
    await page.waitForTimeout(2800);
    delai = 0;
    assert.ok(/Paypal achat/.test(await page.textContent('#vueDepenses')), 'toujours là après la réponse');
    assert.ok(g.classeur.getSheetByName('depenses').l.some(r => r[3] === 'Paypal achat'), 'enregistrée dans le fichier');
  });

  await etape('dépenses : pas d\'année 2025, boutons « Par mois » / « Sur l\'année »', async () => {
    const t = await page.textContent('#vueDepenses .annees');
    assert.ok(!/2025/.test(t));
    await page.click('[data-dmode="annee"]');
    const annee = await page.textContent('#vueDepenses .barres');
    await page.click('[data-dmode="mois"]');
    const mois = await page.textContent('#vueDepenses .barres');
    assert.notStrictEqual(annee, mois);
    assert.ok(/Crédit immobilier/.test(mois) && /361,45/.test(mois), 'crédit sur un mois = 1 mensualité');
    await capture(page, '03-depenses');
  });

  await etape('recettes : onglet en bas, ajout visible tout de suite', async () => {
    await page.click('nav [data-vue="Recettes"]');
    await page.click('#btnNouvelleRec');
    await page.fill('#fMontant', '2 150');
    await page.fill('#fLib', 'Salaire décembre');
    if (await page.$('#fDate')) await page.fill('#fDate', '2026-12-10');   // milieu de mois (fin de mois = mois suivant)
    await page.click('#fOk');
    await page.waitForTimeout(200);
    const t = await page.textContent('#vueRecettes');
    assert.ok(/Salaire décembre/.test(t) && /2\s?150,00/.test(t));
    await page.waitForTimeout(300);
    await capture(page, '04-recettes');
  });

  await etape('énergie électricité : relevé Tempo à 6 index, totaux par couleur et des 3 couleurs', async () => {
    await page.click('nav [data-vue="Energie"]');
    await page.click('[data-energie="elec"]');
    const releve = async (date, v) => {
      await page.click('#btnReleve');
      for (const [k, x] of Object.entries(v)) await page.fill('#f_' + k, String(x));
      await page.fill('#fDate', date);
      return page.textContent('#fCalcul');
    };
    await releve('2026-11-01', { hpBleu: 1000, hcBleu: 800, hpBlanc: 200, hcBlanc: 150, hpRouge: 50, hcRouge: 40 });
    await page.click('#fOk'); await page.waitForTimeout(400);
    const calc = await releve('2026-12-01', { hpBleu: 1150, hcBleu: 920, hpBlanc: 230, hcBlanc: 170, hpRouge: 60, hcRouge: 45 });
    assert.ok(/Bleu\s*270 kWh/.test(calc), calc);
    assert.ok(/Blanc\s*50 kWh/.test(calc) && /Rouge\s*15 kWh/.test(calc));
    assert.ok(/Total des 3 couleurs\s*335 kWh/.test(calc), calc);
    await capture(page, '05-releve-tempo');
    await page.click('#fOk'); await page.waitForTimeout(500);
    const t = await page.textContent('#vueEnergie');
    assert.ok(/Tempo par couleur/.test(t) && /3 couleurs/.test(t));
    assert.ok(/Bleu 270 · Blanc 50 · Rouge 15 kWh/.test(t), 'détail du relevé');
    await capture(page, '06-energie-elec');
  });

  await etape('énergie gaz : année comptable Engie et prix au kWh / m³', async () => {
    await page.click('[data-energie="gaz"]');
    const t = await page.textContent('#vueEnergie');
    assert.ok(/févr 2026 → févr 2027/.test(t), 'année comptable : ' + t.slice(0, 400));
    assert.ok(/9 févr\. 2026/.test(t));
    assert.ok(/€\/kWh/.test(t) && /€\/m³/.test(t));
    assert.ok(/Consommation à ce jour\s*[1-9]/.test(t), 'consommation gaz calculée');
    assert.ok(!/Facture annuelle Engie 2025/.test(t), 'pas de 2025');
    assert.ok(/Facture annuelle Engie 2026/.test(t));
    await capture(page, '07-energie-gaz');
  });

  await etape('énergie eau : ajout de plusieurs PDF', async () => {
    await page.click('[data-energie="eau"]');
    await page.click('#btnDocs');
    await page.setInputFiles('#dFichiers', [
      { name: 'Facture eau avril 2027.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 a') },
      { name: 'Echeancier eau 2027.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 b') }]);
    await page.selectOption('#dType', 'echeancier');
    await page.click('#dOk');
    await page.waitForFunction(() => /Echeancier eau 2027/.test(document.getElementById('vueEnergie').textContent));
    assert.ok(/Facture eau avril 2027/.test(await page.textContent('#vueEnergie')));
    await capture(page, '08-energie-eau');
  });

  await etape('ouvrir un PDF', async () => {
    await page.click('[data-energie="elec"]');
    await page.click('[data-doc]');
    await page.waitForSelector('.feuille h3');
    assert.ok(/Échéancier UEM/.test(await page.textContent('.feuille')));
    await page.click('#fenetre', { position: { x: 10, y: 10 } });
  });

  await etape('crédit immobilier : capital restant dû 54 421,12 € et tableau d\'amortissement', async () => {
    await accueil();
    await page.click('#vueAccueil [data-credit="credit"].carte');
    const t = await page.textContent('#vueCredit');
    assert.ok(/54\s?421,12/.test(t), 'capital banque');
    assert.ok(/Taux\s*1,80 %/.test(t), 'taux de la banque');
    assert.ok(/Intérêts restants\s*7\s?851,12/.test(t), 'intérêts identiques au tableau CIC : ' + t.slice(t.indexOf('Intérêts'), t.indexOf('Intérêts') + 40));
    assert.ok(/Dernière mensualité \(montant\)\s*360,62/.test(t), 'dernière mensualité CIC');
    assert.ok(/Tableau d'amortissement/.test(t) && /2042/.test(t));
    await page.click('[data-amort="2027"]');
    const t2 = await page.textContent('#vueCredit table');
    assert.ok((t2.match(/janv\.|févr\./g) || []).length >= 2, 'détail par mois');
    assert.ok(/5 janv\.\s*258,66\s*€\s*81,63\s*€\s*54\s?162,46/.test(t2), 'janvier 2027 comme le tableau CIC');
    await capture(page, '09-credit');
    await page.click('[data-choix-credit="creditauto"]');
    assert.ok(/377,82/.test(await page.textContent('#vueCredit')));
  });

  await etape('prélèvements : MAAF modifiable, les mois à venir suivent', async () => {
    await page.click('nav [data-vue="Depenses"]');
    await page.click('[data-aller="Prelevements"]');
    const t = await page.textContent('#vuePrelevements');
    assert.ok(/MAAF/.test(t) && /100,00/.test(t));
    await capture(page, '10-prelevements');
    const ligne = await page.$('#vuePrelevements .ligne:has-text("MAAF")');
    await ligne.click();
    await page.fill('#pMontant', '102');
    await page.click('#pOk');
    await page.waitForFunction(() => /102,00/.test(document.getElementById('vuePrelevements').textContent));
    const futures = g.classeur.getSheetByName('depenses').l.filter(r => r[3] === 'MAAF');
    assert.ok(futures.some(r => r[4] === '102'), 'dépenses à venir mises à jour');
  });

  await etape('échéances : filtre « Prélèvements » et réglages Tempo', async () => {
    await page.click('nav [data-vue="Echeances"]');
    await page.click('[data-filtre="prelev"]');
    assert.ok(/prélèvements dans les 60 jours/.test(await page.textContent('#vueEcheances')));
    await accueil();
    await page.click('[data-aller="Reglages"]');
    const t = await page.textContent('#vueReglages');
    assert.ok(/Rouge heures pleines/.test(t));
    assert.strictEqual(await page.inputValue('#rg_prixRougeHP'), '0,7562');
    assert.strictEqual(await page.inputValue('#rg_debutAnneeGaz'), '09/02');
    await page.click('details[data-menu=gaz] summary');
    await page.fill('#rg_prixEau', '3,30');
    await page.click('#btnSauver');
    await page.waitForTimeout(400);
    assert.ok(g.classeur.getSheetByName('reglages').l.some(r => r[0] === 'prixEau' && Number(r[1]) === 3.3));
    await capture(page, '11-reglages');
  });

  await etape('carnet auto : VITO, nouvelle dépense, compteur et entretien fait', async () => {
    await accueil();
    const t = await page.textContent('#vueAccueil');
    assert.ok(/VITO/.test(t) && /Voiture/.test(t), 'carte voiture sur l\'accueil');
    await page.click('#vueAccueil .lien[data-aller="Auto"]');
    let a = await page.textContent('#vueAuto');
    assert.ok(/VITO/.test(a) && /FJ-332-PK/.test(a));
    assert.ok(/Prix moyen du litre\s*1,990 €/.test(a), 'prix du litre (110,01 / 55,28)');
    await capture(page, '12-auto');
    await page.click('#btnDepAuto');
    await page.selectOption('#aCat', 'maint');
    await page.fill('#aMontant', '189,90');
    await page.fill('#aKm', '152300');
    await page.fill('#aLieu', 'Garage Metz');
    await page.check('.aFait[value="r_mxf8szb1oozo"]');
    await page.click('#aOk');
    await page.waitForTimeout(300);
    a = await page.textContent('#vueAuto');
    assert.ok(/Garage Metz/.test(a) && /189,90/.test(a), 'dépense visible tout de suite');
    assert.ok(/152\s?300 km/.test(a), 'compteur mis à jour');
    await page.waitForTimeout(600);
    const lignes = g.classeur.getSheetByName('auto').l;
    assert.ok(lignes.some(r => r[1] === 'ent' && /Garage Metz/.test(r[3])), 'enregistrée dans le fichier');
    assert.ok(lignes.some(r => r[0] === 'r_mxf8szb1oozo' && /"lastKm":152300/.test(r[3])), 'vidange marquée faite');
    await page.click('[data-onglet-auto="echeances"]');
    assert.ok(/Vidange \+ filtre à huile[\s\S]*dans 15\s?000 km/.test(await page.textContent('#vueAuto')));
    await capture(page, '13-auto-echeances');
  });

  await etape('rechargement : les données s\'affichent tout de suite depuis l\'appareil', async () => {
    delai = 3000;
    await page.reload();
    await page.waitForSelector('#vueAccueil .hero', { timeout: 1500 });
    delai = 0;
  });

  assert.deepStrictEqual(erreurs, [], 'erreurs dans la page : ' + erreurs.join(' | '));
  console.log('\n' + n + ' tests d\'écrans réussis, sans erreur dans la page.');
  await navigateur.close();
  serveur.close();
})().catch(async e => { console.error('✗ ' + (e && e.stack || e)); process.exit(1); });
