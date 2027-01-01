// Tests du serveur (Code.js) avec de faux services Google.  Lancer : node tests/serveur.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { fauxGoogle } = require('./faux-google');

const FICHIER = path.join(__dirname, 'donnees-test.json');   // copie locale des données (jamais dans le dépôt)
const base = fs.existsSync(FICHIER) ? JSON.parse(fs.readFileSync(FICHIER, 'utf8')) : {
  depenses: [['id', 'date', 'categorie', 'libelle', 'montant', 'note', 'cree'],
    ['a1', '2026-12-05', 'credit', 'Crédit immobilier', '361.45', '', ''], ['a2', '2027-01-05', 'credit', 'Crédit immobilier', '361.45', '', ''],
    ['a3', '2026-11-30', 'internet', 'Sosh', '29.99', '', ''], ['p1', '2026-12-02', 'autre', 'Paypal', '41.97', '', '']],
  releves: [['id', 'date', 'energie', 'index', 'note', 'cree']],
  echeances: [['id', 'titre', 'type', 'date', 'repetition', 'montant', 'note', 'fait', 'cree'], ['e1', 'Entretien chaudière', 'entretien', '2026-12-31', 'annuelle', '', '', '', '']],
  reglages: [['cle', 'valeur'], ['prixEau', '4.34'], ['lienDrive', '']]
};
// Données réelles + 11 documents de test (les anciennes factures ne sont plus recopiées par le serveur).
const DOCS_TEST = [['id', 'nom', 'energie', 'type', 'date', 'montant', 'fichier', 'apercu', 'cree'],
  ['doc-uem', 'Échéancier UEM 2026-2027', 'elec', 'echeancier', '2026-12-08', '', '1a_terxd9_NRHuaHrHs3j8ly-aP2419zT', '1Cic1Z_5jiKFsUnU5dQTy9OkVNkeEIyDR', '2026-12-09']]
  .concat(Array.from({ length: 10 }, (_, i) => ['doc-' + i, 'Facture test ' + i, 'gaz', 'facture', '2026-0' + (i % 9 + 1) + '-01', '', 'f' + i, '', '2026-12-09']));
const RELEVES_TEST = JSON.parse(fs.readFileSync(path.join(__dirname, 'releves-test.json'), 'utf8'));
const copie = () => { const d = JSON.parse(JSON.stringify(base)); d.documents = JSON.parse(JSON.stringify(DOCS_TEST)); if (!d.releves || d.releves.length < 2) d.releves = JSON.parse(JSON.stringify(RELEVES_TEST)); return d; };
const AUJ = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date());
let n = 0;
function test(nom, fn) { fn(); n++; console.log('✓ ' + nom); }

// Données comme sur le vrai compte : imports déjà faits le 08/12/2026.
const PROPS_REELLES = { importEngie20261208: '37', importUem20261208: '26', importEau20261208: '26' };

test('première lecture : nouveaux onglets, prélèvements recopiés, MAAF', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  const t0 = Date.now();
  const d = g.api.toutLire();
  assert.ok(Date.now() - t0 < 2000);
  ['recettes', 'recurrentes', 'documents'].forEach(o => assert.ok(g.classeur.getSheetByName(o), 'onglet ' + o));
  assert.deepStrictEqual(g.classeur.getSheetByName('depenses').l[0], ['id', 'date', 'categorie', 'libelle', 'montant', 'note', 'cree', 'rec']);
  assert.strictEqual(d.recurrentes.length, 9);
  assert.ok(Array.isArray(d.documents), 'documents lus depuis le fichier');
  const maaf = d.depenses.filter(x => x.libelle === 'MAAF');
  assert.ok(maaf.length >= 12, 'MAAF créée chaque mois');
  assert.ok(maaf.every(x => x.montant === 100 && x.categorie === 'assurance' && x.rec));
  assert.strictEqual(maaf[0].date, '2026-12-05');
  // Les dépenses déjà créées par les anciens prélèvements sont rattachées, et pas recréées en double.
  const credits = d.depenses.filter(x => x.libelle === 'Crédit immobilier');
  const mois = {}; credits.forEach(x => { const k = x.date.slice(0, 7); assert.ok(!mois[k], 'crédit en double ' + k); mois[k] = 1; });
  assert.ok(credits.every(x => x.rec), 'crédits rattachés au prélèvement');
  assert.strictEqual(d.reglages.prixEau, '3.22');
  assert.strictEqual(d.reglages.creditCapitalRestant, '54421.12');
  assert.ok(/1699w7tryr/.test(d.reglages.lienDrive));
});

test('deuxième lecture du même jour : rien n\'est recréé et c\'est rapide', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  const d1 = g.api.toutLire();
  const avant = g.compteur.ecritures;
  const d2 = g.api.toutLire();
  assert.strictEqual(g.compteur.ecritures, avant, 'aucune écriture');
  assert.strictEqual(d2.depenses.length, d1.depenses.length);
});

test('une dépense ajoutée revient tout de suite dans la réponse', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  g.api.toutLire();
  const d = g.api.enregistrer('depenses', { id: 'tmp-123', date: AUJ, categorie: 'autre', libelle: 'Paypal test', montant: 12.5, note: '' });
  const x = d.depenses.find(y => y.libelle === 'Paypal test');
  assert.ok(x && x.montant === 12.5 && !/^tmp-/.test(x.id));
});

test('recettes : ajout, modification, suppression', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  let d = g.api.enregistrer('recettes', { date: '2026-12-01', categorie: 'salaire', libelle: 'Salaire', montant: 2100 });
  const r = d.recettes[0];
  assert.strictEqual(r.montant, 2100);
  d = g.api.enregistrer('recettes', Object.assign({}, r, { montant: 2150 }));
  assert.strictEqual(d.recettes[0].montant, 2150);
  d = g.api.supprimer('recettes', r.id);
  assert.strictEqual(d.recettes.length, 0);
});

test('prélèvement modifié : les mois passés restent, les mois à venir changent', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  let d = g.api.toutLire();
  const rc = d.recurrentes.find(r => r.libelle === 'MAAF');
  d = g.api.enregistrerRecurrente(Object.assign({}, rc, { montant: 105 }));
  const maaf = d.depenses.filter(x => x.rec === rc.id);
  assert.ok(maaf.filter(x => x.date <= AUJ).every(x => x.montant === 100), 'passé inchangé');
  assert.ok(maaf.filter(x => x.date > AUJ).length >= 11 && maaf.filter(x => x.date > AUJ).every(x => x.montant === 105), 'à venir mis à jour');
  const parMois = {}; maaf.forEach(x => { parMois[x.date.slice(0, 7)] = (parMois[x.date.slice(0, 7)] || 0) + 1; });
  assert.ok(Object.values(parMois).every(v => v === 1), 'un seul prélèvement par mois');
});

test('nouveau prélèvement puis suppression : les prévus disparaissent', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  g.api.toutLire();
  let d = g.api.enregistrerRecurrente({ libelle: 'Netflix', categorie: 'autre', montant: 13.49, debut: AUJ.slice(0, 8) + '15', fin: '' });
  const rc = d.recurrentes.find(r => r.libelle === 'Netflix');
  assert.ok(d.depenses.filter(x => x.rec === rc.id).length >= 12);
  d = g.api.supprimerRecurrente(rc.id);
  assert.ok(!d.recurrentes.find(r => r.id === rc.id));
  assert.ok(d.depenses.filter(x => x.rec === rc.id).every(x => x.date <= AUJ));
});

test('dépense prévue supprimée à la main : pas recréée le lendemain', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  let d = g.api.toutLire();
  const futur = d.depenses.find(x => x.libelle === 'MAAF' && x.date > AUJ);
  d = g.api.supprimer('depenses', futur.id);
  g.proprietes.entretienJour = '2000-01-01';   // comme si on était le lendemain
  d = g.api.toutLire();
  assert.ok(!d.depenses.find(x => x.libelle === 'MAAF' && x.date === futur.date));
});

test('relevé électrique Tempo avec 6 index', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  const d = g.api.enregistrer('releves', { date: AUJ, energie: 'elec', index: 21, hpBleu: 1, hcBleu: 2, hpBlanc: 3, hcBlanc: 4, hpRouge: 5, hcRouge: 6, note: '' });
  const r = d.releves.find(x => x.energie === 'elec' && x.hpRouge === 5);
  assert.ok(r && r.hcRouge === 6 && r.index === 21);
});

test('documents : lecture depuis Drive, ajout de PDF, suppression', () => {
  const drive = { '1a_terxd9_NRHuaHrHs3j8ly-aP2419zT': { buf: Buffer.from('%PDF-1.4 test'), mime: 'application/pdf', nom: 'x.pdf' },
    '1Cic1Z_5jiKFsUnU5dQTy9OkVNkeEIyDR': { buf: Buffer.from('png'), mime: 'image/png', nom: 'x.png' } };
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES, drive });
  let d = g.api.toutLire();
  const uem = d.documents.find(x => x.nom === 'Échéancier UEM 2026-2027');
  const lu = g.api.documentLire(uem.id);
  assert.strictEqual(Buffer.from(lu.b64, 'base64').toString(), '%PDF-1.4 test');
  assert.ok(lu.apercu);
  d = g.api.ajouterDocuments([{ nom: 'Facture gaz janvier', energie: 'gaz', type: 'facture', date: '2027-01-10', mime: 'application/pdf', b64: Buffer.from('%PDF nouveau').toString('base64') },
    { nom: 'Échéancier eau 2027', energie: 'eau', type: 'echeancier', date: '2027-04-01', mime: 'application/pdf', b64: Buffer.from('%PDF eau').toString('base64') }]);
  assert.strictEqual(d.documents.length, 13);
  const nv = d.documents.find(x => x.nom === 'Facture gaz janvier');
  assert.strictEqual(Buffer.from(g.api.documentLire(nv.id).b64, 'base64').toString(), '%PDF nouveau');
  d = g.api.enregistrer('documents', { id: nv.id, nom: 'Facture gaz janv. 2027', energie: 'gaz', type: 'facture', date: '2027-01-10', montant: '120 €' });
  assert.ok(d.documents.find(x => x.nom === 'Facture gaz janv. 2027'));
  assert.ok(g.api.documentLire(nv.id).b64, 'le fichier Drive est gardé après modification');
  d = g.api.supprimerDocument(nv.id);
  assert.strictEqual(d.documents.length, 12);
});

test('Drive pas encore autorisé : message clair, le reste marche', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES, driveNonAutorise: true });
  const d = g.api.toutLire();
  assert.ok(d.depenses.length > 0);
  assert.throws(() => g.api.documentLire(d.documents[0].id), /Autoriser Drive/);
});

test('lecture du lendemain : rien n\'est recréé en double', () => {
  const g = fauxGoogle(copie(), {});
  const d = g.api.toutLire();
  g.proprietes.entretienJour = '2000-01-01';
  assert.strictEqual(g.api.toutLire().releves.length, d.releves.length);
});

test('appel par internet (doPost) avec jeton, et refus sans jeton', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  const jeton = g.api.creerJeton_('djephx57@gmail.com');
  let r = JSON.parse(g.api.doPost({ postData: { contents: JSON.stringify({ jeton, fn: 'toutLire', args: [] }) } }).texte);
  assert.ok(r.resultat && r.resultat.serveur === 2);
  r = JSON.parse(g.api.doPost({ postData: { contents: JSON.stringify({ jeton: 'faux.jeton', fn: 'toutLire' }) } }).texte);
  assert.ok(r.connexion);
  r = JSON.parse(g.api.doPost({ postData: { contents: JSON.stringify({ jeton, fn: 'fichier_' }) } }).texte);
  assert.ok(/inconnue/.test(r.erreur));
});

test('connexion : renvoie vers la nouvelle adresse dje057.github.io', () => {
  const g = fauxGoogle(copie(), { serveur: false });
  const html = g.api.doGet({}).html;
  assert.ok(html.indexOf('https://dje057.github.io/maison/#jeton=') > 0);
});

test('ouverture rapide : la 2e lecture ne relit pas le fichier ; une modification est vue tout de suite', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  g.api.toutLire();
  const avant = g.compteur.lectures;
  const d = g.api.toutLire();
  assert.strictEqual(g.compteur.lectures, avant, 'aucune lecture du fichier');
  assert.ok(d.depenses.length > 0);
  const d2 = g.api.enregistrer('depenses', { date: AUJ, categorie: 'autre', libelle: 'Après cache', montant: 3 });
  assert.ok(d2.depenses.find(x => x.libelle === 'Après cache'));
  assert.ok(g.api.toutLire().depenses.find(x => x.libelle === 'Après cache'), 'cache mis à jour');
  const avant2 = g.compteur.lectures;
  g.api.toutLire(true);
  assert.ok(g.compteur.lectures > avant2, '« Actualiser » relit le fichier');
});

test('connexion renouvelée toute seule, même appareil', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  const neuf = g.api.creerJeton_('djephx57@gmail.com');
  let r = JSON.parse(g.api.doPost({ postData: { contents: JSON.stringify({ jeton: neuf, fn: 'toutLire' }) } }).texte);
  assert.ok(!r.jeton, 'jeton récent : pas de renouvellement');
  const ancien = g.ctx.__vieuxJeton = (function () {
    const corps = Buffer.from(['djephx57@gmail.com', Date.now() + 5 * 86400000, Date.now() - 20 * 86400000, 'abc123'].join('|')).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const sig = require('crypto').createHmac('sha256', 'x'.repeat(40)).update(corps).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return corps + '.' + sig;
  })();
  r = JSON.parse(g.api.doPost({ postData: { contents: JSON.stringify({ jeton: ancien, fn: 'toutLire' }) } }).texte);
  assert.ok(r.resultat && r.jeton, 'nouveau jeton donné');
  const p = Buffer.from(r.jeton.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString().split('|');
  assert.strictEqual(p[3], 'abc123', 'même appareil');
  assert.ok(Number(p[1]) > Date.now() + 29 * 86400000, '30 jours de plus');
  r = JSON.parse(g.api.doPost({ postData: { contents: JSON.stringify({ jeton: r.jeton, fn: 'toutLire' }) } }).texte);
  assert.ok(r.resultat, 'le nouveau jeton marche');
});

test('carnet auto : véhicule, dépense, échéance ; liens gardés ; suppression', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  const avant = g.api.toutLire().auto.length;
  let d = g.api.enregistrerAuto([
    { id: 'v_test1', kind: 'veh', name: 'VITO', km: 1000, energy: 'Diesel' },
    { id: 'r_test1', kind: 'rem', vid: 'v_test1', label: 'Vidange + filtre à huile', everyKm: 15000, everyMonths: 12, lastDate: '', lastKm: '' },
    { id: 'e_test1', kind: 'ent', vid: 'v_test1', cat: 'fuel', amount: 110.01, date: '2026-11-30', liters: 55.28, place: 'TOTAL AUTOROUTE', done: [] }]);
  assert.strictEqual(d.auto.length, avant + 3);
  const e = d.auto.find(x => x.id === 'e_test1');
  assert.strictEqual(e.amount, 110.01); assert.strictEqual(e.vid, 'v_test1'); assert.strictEqual(e.place, 'TOTAL AUTOROUTE');
  d = g.api.enregistrerAuto([Object.assign({}, d.auto.find(x => x.id === 'v_test1'), { km: 1500 })]);
  assert.strictEqual(d.auto.find(x => x.id === 'v_test1').km, 1500);
  assert.strictEqual(d.auto.length, avant + 3, 'modifié, pas dupliqué');
  d = g.api.supprimerAuto(['e_test1']);
  assert.strictEqual(d.auto.length, avant + 2);
  assert.throws(() => g.api.enregistrerAuto([{ id: 'mauvais id', kind: 'veh' }]), /Rien/);
});

test('recette mensuelle : une recette chaque 15 du mois, modifiable pour l\'avenir', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  const avant = g.api.toutLire();
  const depAvant = avant.depenses.length;
  let d = g.api.enregistrerRecurrente({ sens: 'recette', libelle: 'Partage frais maison', categorie: 'autre', montant: 190, debut: '2026-12-15', fin: '', dates: '', actif: 'oui', note: '' });
  const rc = d.recurrentes.find(r => r.libelle === 'Partage frais maison');
  assert.strictEqual(rc.sens, 'recette');
  const mens = d.recettes.filter(x => x.rec === rc.id);
  assert.ok(mens.length >= 12, 'au moins 12 mois : ' + mens.length);
  assert.ok(mens.every(x => x.date.slice(8) === '15' && x.montant === 190));
  assert.strictEqual(d.depenses.length, depAvant, 'aucune dépense créée');
  d = g.api.enregistrerRecurrente(Object.assign({}, rc, { montant: 200 }));
  const apres = d.recettes.filter(x => x.rec === rc.id);
  assert.ok(apres.filter(x => x.date > '2026-12-31').every(x => x.montant === 200), 'mois à venir changés');
  d = g.api.supprimerRecurrente(rc.id);
  assert.ok(!d.recurrentes.some(r => r.id === rc.id));
});

test('déconnecter un seul appareil : son jeton est refusé, les autres marchent', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  const a = g.api.creerJeton_('djephx57@gmail.com', 'appareilA1234'), b = g.api.creerJeton_('djephx57@gmail.com', 'appareilB5678');
  const appel = (jeton, fn, args) => JSON.parse(g.api.doPost({ postData: { contents: JSON.stringify({ jeton, fn, args: args || [], appareil: 'iPhone · Safari' }) } }).texte);
  appel(a, 'toutLire'); appel(b, 'toutLire');
  const liste = appel(a, 'appareils');
  assert.ok(JSON.stringify(liste).includes('appareilB5678'), 'B dans la liste');
  appel(a, 'deconnecterAppareil', ['appareilB5678']);
  const rb = appel(b, 'toutLire');
  assert.ok(rb.connexion || rb.erreur, 'B refusé : ' + JSON.stringify(rb).slice(0, 80));
  const ra = appel(a, 'toutLire');
  assert.ok(!ra.connexion && !ra.erreur, 'A marche encore');
});

test('notifications : abonnement, alerte nouvel appareil, réservé au robot', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  const moi = g.api.creerJeton_('djephx57@gmail.com', 'monIphone123'), robot = g.api.creerJeton_('djephx57@gmail.com', 'robot-notifications');
  const appel = (jeton, fn, args, appareil) => JSON.parse(g.api.doPost({ postData: { contents: JSON.stringify({ jeton, fn, args: args || [], appareil: appareil || 'iPhone · Safari' }) } }).texte);
  const abo = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'cle', auth: 'auth' } };
  assert.strictEqual(appel(moi, 'abonnerNotifications', [abo, 'iPhone · Safari']).resultat.abonnes, 1);
  assert.ok(/robot/.test(appel(moi, 'notificationsAEnvoyer', [false]).erreur || ''), 'refusé hors robot');
  let r = appel(robot, 'notificationsAEnvoyer', [true], 'Robot').resultat;
  assert.ok(r.messages.some(m => /fonctionnent/.test(m.texte)), 'message de test');
  assert.strictEqual(r.abonnements.length, 1);
  assert.ok(!JSON.stringify(appel(moi, 'appareils').resultat).includes('robot'), 'robot caché');
  const autre = g.api.creerJeton_('djephx57@gmail.com', 'inconnu999');
  appel(autre, 'toutLire', [], 'Windows · Chrome');
  r = appel(robot, 'notificationsAEnvoyer', [false], 'Robot').resultat;
  assert.ok(r.messages.some(m => /Nouvel appareil/.test(m.titre) && /Windows/.test(m.texte)), 'alerte sécurité : ' + JSON.stringify(r.messages).slice(0, 200));
  r = appel(robot, 'notificationsAEnvoyer', [false], 'Robot').resultat;
  assert.ok(!r.messages.some(m => /Nouvel appareil/.test(m.titre)), 'alerte envoyée une seule fois');
  appel(robot, 'retirerAbonnements', [[abo.endpoint]], 'Robot');
  assert.strictEqual(appel(robot, 'notificationsAEnvoyer', [true], 'Robot').resultat.abonnements.length, 0);
});

test('alerte immédiate : notification signée (ES256) envoyée une fois quand un nouvel appareil se connecte', () => {
  const crypto = require('crypto');
  const e = crypto.createECDH('prime256v1'); e.generateKeys();
  const d = copie(); d.secrets = [['cle', 'valeur'], ['vapidPublique', e.getPublicKey().toString('base64url')], ['vapidPrivee', e.getPrivateKey().toString('base64url')]];
  const opts = { proprietes: Object.assign({}, PROPS_REELLES) };
  const g = fauxGoogle(d, opts);
  const appel = (jeton, fn, args, appareil) => JSON.parse(g.api.doPost({ postData: { contents: JSON.stringify({ jeton, fn, args: args || [], appareil: appareil || 'iPhone · Safari' }) } }).texte);
  const moi = g.api.creerJeton_('djephx57@gmail.com', 'monIphone1');
  appel(moi, 'abonnerNotifications', [{ endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'a', auth: 'b' } }, 'iPhone']);
  const avant = (opts.envois || []).length;
  const pirate = g.api.creerJeton_('djephx57@gmail.com', 'pirate42');
  appel(pirate, 'toutLire', [], 'Windows · Chrome');
  appel(pirate, 'toutLire', [], 'Windows · Chrome');
  assert.strictEqual(opts.envois.length, avant + 1, 'une seule alerte');
  const env = opts.envois[opts.envois.length - 1], jwt = env.o.headers.Authorization.match(/t=([^,]+)/)[1], [h, p, s] = jwt.split('.');
  const cle = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: e.getPublicKey().subarray(1, 33).toString('base64url'), y: e.getPublicKey().subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(crypto.verify('sha256', Buffer.from(h + '.' + p), { key: cle, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')), 'signature valide');
  assert.strictEqual(JSON.parse(Buffer.from(p, 'base64url')).aud, 'https://web.push.apple.com');
});

test('raccourci Siri : plein noté seulement avec la clé en cours, et la clé ne sert qu\'à ça', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  g.api.toutLire();
  const appli = g.api.creerJeton_('djephx57@gmail.com');
  const post = (jeton, fn, args) => g.api.doPost({ postData: { contents: JSON.stringify({ jeton, fn, args }) } }).texte;
  const cle = JSON.parse(post(appli, 'cleRaccourci', [])).resultat.cle;
  assert.ok(cle && cle !== appli);
  const avant = g.classeur.getSheetByName('depenses').l.length;
  const rep = post(cle, 'notePlein', [100, 50, 0]);
  assert.strictEqual(rep, 'Plein noté : 100,00 € pour 50 L (2,000 €/L).');
  assert.ok(/1,899 €\/L/.test(post(cle, 'notePlein', [95, 50, 0, '1,899'])));
  const l = g.classeur.getSheetByName('depenses').l;
  assert.strictEqual(l.length, avant + 2);
  assert.strictEqual(l[l.length - 1][2], 'carburant');
  assert.strictEqual(l[l.length - 1][1], AUJ);
  // La clé Siri ne peut rien lire d'autre.
  assert.ok(/désactivé/.test(post(cle, 'toutLire', [])));
  // Montant incompréhensible : rien n'est noté.
  assert.ok(/non noté/.test(post(cle, 'notePlein', ['abc', 50, 0])));
  assert.strictEqual(g.classeur.getSheetByName('depenses').l.length, avant + 2);
  // Une nouvelle clé désactive l'ancienne ; « Désactiver » coupe tout.
  const cle2 = JSON.parse(post(appli, 'cleRaccourci', [])).resultat.cle;
  assert.ok(/désactivé/.test(post(cle, 'notePlein', [50, 25, 0])));
  assert.ok(/^Plein noté : 62,40 € pour 30,5 L/.test(post(cle2, 'notePlein', ['62,4', '30,5', '123456'])));
  const auto = g.api.toutLire().auto || [];
  if (auto.some(x => x.kind === 'veh')) {
    const pleins = auto.filter(x => x.kind === 'ent' && x.note === 'Noté avec Siri');
    assert.ok(pleins.length >= 3, 'pleins dans le carnet');
    assert.ok(pleins.some(x => x.price === 1.899), 'prix du litre gardé');
    assert.strictEqual(auto.filter(x => x.kind === 'veh')[0].km, 123456, 'compteur mis à jour');
  }
  // Version simple : lien GET avec la phrase dictée.
  const get = (prm) => g.api.doGet({ parameter: prm }).texte;
  assert.ok(/^Plein noté : 100,00 € pour 50 L/.test(get({ plein: cle2, texte: '100 euros 50 litres 123 000 km' })));
  assert.ok(/pas compris/.test(get({ plein: cle2, texte: 'cent balles' })));
  assert.ok(/désactivé/.test(get({ plein: appli, texte: '100 euros 50 litres' })), 'le jeton de l\'appli ne passe pas par le lien');
  JSON.parse(post(appli, 'arreterRaccourci', []));
  assert.ok(/désactivé/.test(get({ plein: cle2, texte: '100 euros 50 litres' })));
  assert.ok(/désactivé/.test(post(cle2, 'notePlein', [50, 25, 0])));
});

test('cases transformées par Google Sheets : montants, dates et réglages retrouvés', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  const L = g.api.caseLue_, D = (a, m, j) => require('vm').runInContext('new Date(' + a + ',' + m + ',' + j + ')', g.ctx);
  assert.strictEqual(L('depenses', 'montant', D(2026, 3, 29)), 29.4, '29.4 pris pour le 29 avril');
  assert.strictEqual(L('depenses', 'montant', '24,49 €'), 24.49);
  assert.strictEqual(L('depenses', 'montant', '1 234,56'), 1234.56);
  assert.strictEqual(L('depenses', 'montant', '1.234,56'), 1234.56);
  assert.strictEqual(L('depenses', 'montant', '−53,43'), -53.43);
  assert.strictEqual(L('depenses', 'montant', 'abc'), null);
  assert.strictEqual(L('depenses', 'date', D(2026, 11, 15)), '2026-12-15');
  assert.strictEqual(L('depenses', 'date', 46371), '2026-12-15', 'date devenue un nombre de jours');
  assert.strictEqual(L('reglages', 'valeur', D(2026, 0, 11), { cle: 'coefGaz' }), '11.1');
  assert.strictEqual(L('reglages', 'valeur', D(2026, 8, 11), { cle: 'debutAnneeElec' }), '09-11');
  assert.strictEqual(L('reglages', 'valeur', D(2017, 2, 10), { cle: 'creditDebut' }), '2017-03-10');
  assert.strictEqual(g.api.valeurCellule_('montant', '24,49 €'), '24.49');
  assert.strictEqual(g.api.valeurCellule_('montant', '1 234,5'), '1234.5');
});

test('Apple Pay : paiement noté avec la clé du raccourci, catégorie devinée, pas de doublon', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  g.api.toutLire();
  const appli = g.api.creerJeton_('djephx57@gmail.com');
  const post = (jeton, fn, args) => g.api.doPost({ postData: { contents: JSON.stringify({ jeton, fn, args }) } }).texte;
  const cle = JSON.parse(post(appli, 'cleRaccourci', [])).resultat.cle;
  const get = (prm) => g.api.doGet({ parameter: prm }).texte;
  const avant = g.classeur.getSheetByName('depenses').l.length;
  assert.strictEqual(get({ achat: cle, m: '23,40 €', qui: 'CARREFOUR MARKET METZ' }), 'Dépense notée : 23,40 € · CARREFOUR MARKET METZ (Courses).');
  assert.ok(/Déjà noté/.test(get({ achat: cle, m: '23,40 €', qui: 'CARREFOUR MARKET METZ' })), 'doublon ignoré');
  assert.ok(/\(Repas\)/.test(get({ achat: cle, m: '12.5', qui: "McDonald's" })));
  assert.ok(/\(Autres\)/.test(get({ achat: cle, m: '8', qui: 'Fnac' })));
  assert.ok(/non noté/.test(get({ achat: cle, m: 'abc', qui: 'Fnac' })));
  assert.ok(/désactivé/.test(get({ achat: appli, m: '5', qui: 'Fnac' })), 'le jeton de l\'appli ne passe pas par le lien');
  const l = g.classeur.getSheetByName('depenses').l;
  assert.strictEqual(l.length, avant + 3);
  assert.strictEqual(l[avant][2], 'courses');
});

test('Raccourci « Ajouter » : dépense ou recette notée avec la clé, catégorie devinée', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  g.api.toutLire();
  const appli = g.api.creerJeton_('djephx57@gmail.com');
  const post = (jeton, fn, args) => g.api.doPost({ postData: { contents: JSON.stringify({ jeton, fn, args }) } }).texte;
  const cle = JSON.parse(post(appli, 'cleRaccourci', [])).resultat.cle;
  const get = (prm) => g.api.doGet({ parameter: prm }).texte;
  const dep0 = g.classeur.getSheetByName('depenses').l.length, rec0 = g.classeur.getSheetByName('recettes').l.length;
  assert.strictEqual(get({ ajout: cle, type: 'Dépense', m: '12,50', lib: 'Boulangerie Paul' }), 'Dépense notée : 12,50 € · Boulangerie Paul (Repas).');
  assert.ok(/Déjà noté/.test(get({ ajout: cle, type: 'Dépense', m: '12,50', lib: 'Boulangerie Paul' })), 'doublon ignoré');
  assert.strictEqual(get({ ajout: cle, type: 'Recette', m: '45', lib: 'Remboursement Vinted' }), 'Recette notée : +45,00 € · Remboursement Vinted (Remboursements).');
  assert.ok(/Rien noté/.test(get({ ajout: cle, type: 'Recette', m: 'zéro', lib: 'x' })));
  assert.ok(/désactivé/.test(get({ ajout: appli, type: 'Dépense', m: '5', lib: 'x' })));
  assert.strictEqual(g.classeur.getSheetByName('depenses').l.length, dep0 + 1);
  const r = g.classeur.getSheetByName('recettes').l;
  assert.strictEqual(r.length, rec0 + 1);
  assert.strictEqual(r[rec0][2], 'remboursement');
});

test('Bilan du soir et alerte découvert : texte clair, chiffres cohérents', () => {
  const g = fauxGoogle(copie(), { proprietes: PROPS_REELLES });
  g.api.toutLire();
  const appli = g.api.creerJeton_('djephx57@gmail.com');
  const post = (jeton, fn, args) => g.api.doPost({ postData: { contents: JSON.stringify({ jeton, fn, args }) } }).texte;
  const cle = JSON.parse(post(appli, 'cleRaccourci', [])).resultat.cle;
  const t = g.api.doGet({ parameter: { bilan: cle } }).texte;
  console.log('   ' + t.replace(/\n/g, ' / '));
  assert.ok(/^Aujourd'hui : ([\d\s]+,\d\d € dépensés|rien dépensé) · Reste à vivre : −?[\d\s]+ € · Fin [a-zéû]+ : −?[\d\s]+ €/.test(t), t);
  assert.ok(/désactivé/.test(g.api.doGet({ parameter: { bilan: appli } }).texte));
});

console.log('\n' + n + ' tests réussis.');
