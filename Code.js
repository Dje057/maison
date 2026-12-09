// ===== Maison Metz : serveur (Google Apps Script) =====
// Ce code est envoyé dans deux projets Google du compte djephx57 :
//  - « Maison - connexion » (exécuté en tant que la personne connectée) : vérifie le compte Google
//    et donne un jeton signé, puis renvoie vers https://jeromenfd.github.io/maison/
//  - « Maison - serveur » (exécuté en tant que djephx57) : lit et écrit le fichier « Maison Metz – données »
//    pour l'appli, seulement avec un jeton valable.
// La clé de signature (SECRET_JETON, fichier Secret.js) est ajoutée par GitHub au moment de la mise en ligne.

// Comptes autorisés à ouvrir l'appli (ajouter l'adresse Gmail de Madame ici).
const AUTORISES = ['djephx57@gmail.com'];
const ADRESSE_APPLI = 'https://jeromenfd.github.io/maison/';
const DUREE_JETON_JOURS = 30;

// Onglets du fichier de données et leurs colonnes (la colonne id est toujours la première).
const TABLES = {
  depenses:   ['id', 'date', 'categorie', 'libelle', 'montant', 'note', 'cree'],
  releves:    ['id', 'date', 'energie', 'index', 'note', 'cree'],
  echeances:  ['id', 'titre', 'type', 'date', 'repetition', 'montant', 'note', 'fait', 'cree'],
  reglages:   ['cle', 'valeur']
};
const NUMERIQUES = { montant: true, index: true };
const REGLAGES_DEFAUT = {
  nom: 'Metz',
  adresse: '',
  prenom: '',
  prixElec: '0.2516',
  prixGaz: '0.1053',
  prixEau: '4.34',
  uniteGaz: 'kWh',
  coefGaz: '11.1',   // kWh par m³ de gaz (moyenne des factures Engie)
  creditMensualite: '361.45',
  creditFin: '2042-03-05',
  creditDebut: '',
  creditMontant: '',
  creditTaux: '',
  lienDrive: ''
};

// ---------- Connexion ----------
function emailGoogle_() { return String(Session.getActiveUser().getEmail() || '').toLowerCase(); }

function doGet(e) {
  if (typeof PROJET_SERVEUR !== 'undefined') return texteHtml_('Accès refusé.');
  const email = emailGoogle_();
  if (AUTORISES.indexOf(email) < 0) {
    return texteHtml_('Ce compte Google (' + (email || 'inconnu') + ') n\'est pas autorisé à ouvrir l\'appli Maison.');
  }
  const url = ADRESSE_APPLI + '#jeton=' + encodeURIComponent(creerJeton_(email));
  const lien = url.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const html = '<!DOCTYPE html><html><head><base target="_top"></head>' +
    '<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#eef0f4;font-family:-apple-system,system-ui,Segoe UI,sans-serif;color:#1f2937">' +
    '<div style="text-align:center;padding:24px">' +
    '<p style="font-size:21px;font-weight:700;margin:0 0 6px">Connexion réussie</p>' +
    '<p style="font-size:14px;opacity:.6;margin:0 0 24px">' + email.replace(/</g, '&lt;') + '</p>' +
    '<a id="go" href="' + lien + '" target="_top" style="display:inline-block;padding:14px 28px;border-radius:16px;background:#f5c518;color:#1f2937;text-decoration:none;font-weight:700;font-size:17px;box-shadow:0 8px 20px rgba(245,197,24,.35)">Ouvrir Maison</a>' +
    '</div><script>try { window.top.location.href = document.getElementById("go").href; } catch (e) {}</script></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle('Connexion – Maison').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
function texteHtml_(t) {
  return HtmlService.createHtmlOutput('<p style="font-family:Arial;margin:40px;font-size:18px">' + String(t).replace(/</g, '&lt;') + '</p>').setTitle('Maison');
}

function secretJeton_() {
  if (typeof SECRET_JETON === 'undefined' || String(SECRET_JETON).length < 32) throw new Error('Clé de connexion absente.');
  return String(SECRET_JETON);
}
function signature_(texte) {
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(texte, secretJeton_())).replace(/=+$/, '');
}
// Jeton = email | expiration | date de création | numéro de l'appareil, signé (HMAC-SHA256).
function creerJeton_(email) {
  const maintenant = Date.now(), num = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  const corps = Utilities.base64EncodeWebSafe([email, maintenant + DUREE_JETON_JOURS * 86400000, maintenant, num].join('|'), Utilities.Charset.UTF_8).replace(/=+$/, '');
  return corps + '.' + signature_(corps);
}
function verifierJeton_(jeton) {
  const t = String(jeton || '');
  const i = t.indexOf('.');
  if (i < 1 || t.length > 600) return '';
  const corps = t.slice(0, i), sig = t.slice(i + 1), attendu = signature_(corps);
  if (sig.length !== attendu.length) return '';
  let diff = 0;
  for (let k = 0; k < sig.length; k++) diff |= sig.charCodeAt(k) ^ attendu.charCodeAt(k);
  if (diff) return '';
  let texte;
  try { texte = Utilities.newBlob(Utilities.base64DecodeWebSafe(corps + '==='.slice((corps.length + 3) % 4))).getDataAsString('UTF-8'); } catch (e) { return ''; }
  const p = texte.split('|'), email = String(p[0] || '').toLowerCase();
  if (!(Number(p[1]) > Date.now())) return '';
  if (AUTORISES.indexOf(email) < 0) return '';
  // « Déconnecter tous les appareils » : les jetons créés avant cette date ne marchent plus.
  const limite = Number(PropertiesService.getScriptProperties().getProperty('JETONS_VALIDES_APRES') || 0);
  if (limite && !(Number(p[2]) > limite)) return '';
  JETON_EN_COURS_.num = String(p[3] || 'ancien');
  return email;
}
const JETON_EN_COURS_ = {};

// ---------- Appareils connectés ----------
// Chaque appareil connecté est noté (première et dernière utilisation) pour pouvoir repérer un inconnu.
function noterAppareil_(description) {
  const num = JETON_EN_COURS_.num; if (!num) return;
  const props = PropertiesService.getScriptProperties();
  let liste = {}; try { liste = JSON.parse(props.getProperty('APPAREILS') || '{}'); } catch (e) { liste = {}; }
  const maintenant = Date.now(), a = liste[num];
  if (a && maintenant - a.dernier < 3600000) return;   // une écriture par heure au plus
  liste[num] = { appareil: String(description || 'Appareil inconnu').slice(0, 80), premier: a ? a.premier : maintenant, dernier: maintenant };
  const nums = Object.keys(liste).sort((x, y) => liste[y].dernier - liste[x].dernier);
  nums.slice(20).forEach(n => { delete liste[n]; });
  props.setProperty('APPAREILS', JSON.stringify(liste));
}
function appareils() {
  let liste = {}; try { liste = JSON.parse(PropertiesService.getScriptProperties().getProperty('APPAREILS') || '{}'); } catch (e) { liste = {}; }
  return Object.keys(liste).map(n => ({ num: n, appareil: liste[n].appareil, premier: liste[n].premier, dernier: liste[n].dernier, moi: n === JETON_EN_COURS_.num }))
    .sort((a, b) => b.dernier - a.dernier);
}
function deconnecterPartout() {
  const props = PropertiesService.getScriptProperties();
  props.setProperty('JETONS_VALIDES_APRES', String(Date.now()));
  props.deleteProperty('APPAREILS');
  return { fait: true };
}

// ---------- Fichier de données ----------
const CACHE_FICHIER_ = {};
function fichier_() {
  if (CACHE_FICHIER_.ss) return CACHE_FICHIER_.ss;
  const p = PropertiesService.getScriptProperties();
  let id = p.getProperty('DONNEES_ID'), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('Maison Metz – données');
    p.setProperty('DONNEES_ID', ss.getId());
  }
  Object.keys(TABLES).forEach(nom => {
    let f = ss.getSheetByName(nom);
    if (!f) {
      f = ss.insertSheet(nom);
      f.getRange(1, 1, 1, TABLES[nom].length).setValues([TABLES[nom]]).setFontWeight('bold');
      f.setFrozenRows(1);
      f.getRange('A:Z').setNumberFormat('@');
      if (nom === 'reglages') {
        const l = Object.keys(REGLAGES_DEFAUT).map(k => [k, REGLAGES_DEFAUT[k]]);
        f.getRange(2, 1, l.length, 2).setValues(l);
      }
    }
  });
  const vide = ss.getSheetByName('Feuille 1') || ss.getSheetByName('Sheet1');
  if (vide && ss.getSheets().length > 1) ss.deleteSheet(vide);
  CACHE_FICHIER_.ss = ss;
  return ss;
}
function lireTable_(nom) {
  const f = fichier_().getSheetByName(nom), cols = TABLES[nom];
  const n = f.getLastRow() - 1;
  if (n < 1) return [];
  return f.getRange(2, 1, n, cols.length).getValues().map(l => {
    const o = {};
    cols.forEach((c, j) => { const v = l[j]; o[c] = NUMERIQUES[c] ? (v === '' ? null : Number(String(v).replace(',', '.'))) : String(v); });
    return o;
  }).filter(o => o[cols[0]]);
}
function valeurCellule_(col, v) {
  if (v === null || v === undefined) return '';
  if (NUMERIQUES[col]) { const n = Number(String(v).replace(',', '.')); return isFinite(n) ? String(n) : ''; }
  return String(v).slice(0, 500);
}
function reglages_() {
  const r = Object.assign({}, REGLAGES_DEFAUT);
  lireTable_('reglages').forEach(x => { r[x.cle] = x.valeur; });
  return r;
}

// ---------- Fonctions appelées par l'appli ----------
// Relevés réels du compteur de gaz (index en m³) repris de l'espace client Engie le 08/12/2026.
// Ajoutés une seule fois dans le fichier, à la prochaine ouverture de l'appli (les dates déjà présentes sont ignorées).
const IMPORT_ENGIE_ = [['2023-12-07', 10163], ['2024-01-06', 10448], ['2024-02-06', 10819], ['2024-03-06', 11056], ['2024-04-06', 11246], ['2024-05-06', 11381], ['2024-06-06', 11428], ['2024-07-06', 11459], ['2024-08-06', 11485], ['2024-09-06', 11507], ['2024-10-06', 11570], ['2024-11-06', 11699], ['2024-12-06', 11973], ['2025-01-06', 12332], ['2025-02-06', 12708], ['2025-03-06', 12979], ['2025-04-06', 13150], ['2025-05-06', 13235], ['2025-06-06', 13277], ['2025-07-06', 13299], ['2025-08-06', 13323], ['2025-09-06', 13345], ['2025-10-06', 13407], ['2025-11-06', 13537], ['2025-12-06', 13794], ['2026-01-06', 14117], ['2026-02-06', 14469], ['2026-03-06', 14693], ['2026-04-06', 14893], ['2026-05-06', 14968], ['2026-06-06', 15027], ['2026-07-06', 15049], ['2026-08-06', 15069], ['2026-09-06', 15090], ['2026-10-06', 15112], ['2026-11-06', 15253], ['2026-12-06', 15540]];
// Électricité UEM (contrat Tempo) : UEM ne donne que la consommation de chaque mois (mai 2024 → mai 2026),
// pas l'index du compteur. On l'enregistre comme un cumul (0 au 01/05/2024) : l'écran Énergie retrouve ainsi
// exactement les kWh de chaque mois. Repris de l'agence en ligne UEM le 08/12/2026.
const IMPORT_UEM_ = [['2024-05-01', 0], ['2024-06-01', 268], ['2024-07-01', 434], ['2024-08-01', 588], ['2024-09-01', 742], ['2024-10-01', 920], ['2024-11-01', 1104], ['2024-12-01', 1517], ['2025-01-01', 1758], ['2025-02-01', 1999], ['2025-03-01', 2217], ['2025-04-01', 2386], ['2025-05-01', 2585], ['2025-06-01', 2791], ['2025-07-01', 2990], ['2025-08-01', 3196], ['2025-09-01', 3402], ['2025-10-01', 3601], ['2025-11-01', 3807], ['2025-12-01', 4041], ['2026-01-01', 4300], ['2026-02-01', 4559], ['2026-03-01', 4794], ['2026-04-01', 5018], ['2026-05-01', 5243], ['2026-06-01', 5476]];
function importUem_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('importUem20261208')) return;
  const verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    if (props.getProperty('importUem20261208')) return;
    const deja = {};
    lireTable_('releves').forEach(x => { if (x.energie === 'elec') deja[x.date] = true; });
    const cols = TABLES.releves, maintenant = new Date().toISOString();
    const lignes = IMPORT_UEM_.filter(r => !deja[r[0]]).map(r => {
      const o = { id: Utilities.getUuid().slice(0, 13), date: r[0], energie: 'elec', index: r[1], note: 'UEM (cumul des consommations mensuelles)', cree: maintenant };
      return cols.map(c => valeurCellule_(c, o[c]));
    });
    if (lignes.length) {
      const f = fichier_().getSheetByName('releves');
      f.getRange(f.getLastRow() + 1, 1, lignes.length, cols.length).setValues(lignes);
    }
    props.setProperty('importUem20261208', String(lignes.length));
  } finally { verrou.releaseLock(); }
}
// Eau (Veolia / Eau de Metz) : index du compteur au 1er de chaque mois, en m³, repris le 08/12/2026.
// Le compteur a été changé en mai 2025 : l'ancien finit à 1310,472 m³, le nouveau repart de 0.
const IMPORT_EAU_ = [
  ['2024-12-01', 1270.116, 'ancien compteur'], ['2025-01-01', 1277.243, 'ancien compteur'], ['2025-02-01', 1285.396, 'ancien compteur'],
  ['2025-03-01', 1293.176, 'ancien compteur'], ['2025-04-01', 1301.75, 'ancien compteur'], ['2025-04-30', 1310.472, 'ancien compteur'],
  ['2025-05-01', 0.322, 'nouveau compteur'], ['2025-06-01', 7.91], ['2025-07-01', 14.667], ['2025-08-01', 21.95], ['2025-09-01', 28.632],
  ['2025-10-01', 36.045], ['2025-11-01', 43.813], ['2025-12-01', 51.188], ['2026-01-01', 58.725], ['2026-02-01', 66.305], ['2026-03-01', 74.643],
  ['2026-04-01', 82.936], ['2026-05-01', 90.773], ['2026-06-01', 98.031], ['2026-07-01', 105.647], ['2026-08-01', 111.263], ['2026-09-01', 118.754],
  ['2026-10-01', 124.68], ['2026-11-01', 131.523], ['2026-12-01', 138.186]
];
function importEau_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('importEau20261208')) return;
  const verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    if (props.getProperty('importEau20261208')) return;
    const deja = {};
    lireTable_('releves').forEach(x => { if (x.energie === 'eau') deja[x.date] = true; });
    const cols = TABLES.releves, maintenant = new Date().toISOString();
    const lignes = IMPORT_EAU_.filter(r => !deja[r[0]]).map(r => {
      const o = { id: Utilities.getUuid().slice(0, 13), date: r[0], energie: 'eau', index: r[1], note: 'Veolia' + (r[2] ? ' (' + r[2] + ')' : ''), cree: maintenant };
      return cols.map(c => valeurCellule_(c, o[c]));
    });
    if (lignes.length) {
      const f = fichier_().getSheetByName('releves');
      f.getRange(f.getLastRow() + 1, 1, lignes.length, cols.length).setValues(lignes);
    }
    props.setProperty('importEau20261208', String(lignes.length));
  } finally { verrou.releaseLock(); }
}
function importEngie_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('importEngie20261208')) return;
  const verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    if (props.getProperty('importEngie20261208')) return;
    const deja = {};
    lireTable_('releves').forEach(x => { if (x.energie === 'gaz') deja[x.date] = true; });
    const cols = TABLES.releves, maintenant = new Date().toISOString();
    const lignes = IMPORT_ENGIE_.filter(r => !deja[r[0]]).map(r => {
      const o = { id: Utilities.getUuid().slice(0, 13), date: r[0], energie: 'gaz', index: r[1], note: 'Engie (relevé réel)', cree: maintenant };
      return cols.map(c => valeurCellule_(c, o[c]));
    });
    if (lignes.length) {
      const f = fichier_().getSheetByName('releves');
      f.getRange(f.getLastRow() + 1, 1, lignes.length, cols.length).setValues(lignes);
    }
    props.setProperty('importEngie20261208', String(lignes.length));
  } finally { verrou.releaseLock(); }
}

// Dépenses qui reviennent chaque mois, du mois de début jusqu'à la date de fin, le même jour du mois.
// Un mois qui a déjà une dépense du même montant n'est pas doublé (donc la saisie faite à la main compte).
const RECURRENTES_ = [
  // crédit immobilier, demandé le 08/12/2026 : 361,45 € le 5 de chaque mois jusqu'au 05/03/2042
  { libelle: 'Crédit immobilier', categorie: 'credit', montant: 361.45, debut: '2026-12-05', fin: '2042-03-05' },
  // crédit auto, demandé le 08/12/2026 : 377,82 € le 10 de chaque mois jusqu'au 10/05/2033
  { libelle: 'Crédit auto', categorie: 'creditauto', montant: 377.82, debut: '2026-12-10', fin: '2033-05-10' },
  // Sosh (internet), demandé le 08/12/2026 (depuis janvier 2026 pour avoir l'année complète) : 29,99 € le 30 de chaque mois, sans date de fin
  // (sans fin : les mensualités sont créées jusqu'à 12 mois à l'avance, puis complétées à chaque ouverture)
  { libelle: 'Sosh', categorie: 'internet', montant: 29.99, debut: '2026-01-30', fin: '' },
  // Bouygues Telecom (abonnement téléphone), demandé le 08/12/2026 (depuis janvier 2026) : 9,99 € le 30 de chaque mois, sans date de fin
  { libelle: 'Bouygues Telecom', categorie: 'internet', montant: 9.99, debut: '2026-01-30', fin: '' },
  // Électricité UEM (contrat Tempo 547020), échéancier lu sur l'agence en ligne le 08/12/2026 :
  // 10 mensualités de 70 € le 5 du mois, de novembre 2026 à août 2027 (pas de prélèvement en septembre
  // et octobre : régularisation prévue le 09/09/2027, puis nouvel échéancier à ajouter ici).
  { libelle: 'UEM électricité (mensualité)', categorie: 'electricite', montant: 70, debut: '2026-11-05', fin: '2027-08-05' },
  // Gaz Engie (compte 511 571 158), échéancier mis à jour lu sur l'espace client le 08/12/2026 : 240 € aux dates ci-dessous
  // (facture annuelle de régularisation vers le 08/02/2027, avec un nouvel échéancier à ajouter ici).
  { libelle: 'Engie gaz (mensualité)', categorie: 'gaz', montant: 240, dates: ['2026-09-22', '2026-10-22', '2026-11-23', '2026-12-22', '2027-01-22'] },
  // Veolia eau : plan de mensualisation 2026-2027 (espace client, 08/12/2026) ; la dernière est de 43,76 €.
  { libelle: 'Veolia eau (mensualité)', categorie: 'eau', montant: 43.80, dates: ['2026-06-05', '2026-07-06', '2026-08-05', '2026-09-07', '2026-10-05', '2026-11-05', '2026-12-07', '2027-01-05', '2027-02-05'] },
  { libelle: 'Veolia eau (mensualité)', categorie: 'eau', montant: 43.76, dates: ['2027-03-05'] },
  // Début 2026 : prélèvements réels des plans précédents et régularisations (repris des factures, 08/12/2026).
  { libelle: 'Engie gaz – prélèvement', categorie: 'gaz', montant: 240.41, dates: ['2026-01-22'] },
  { libelle: 'Engie gaz – régularisation (remboursé)', categorie: 'gaz', montant: -271.24, dates: ['2026-02-08'] },
  { libelle: 'Engie gaz – prélèvement', categorie: 'gaz', montant: 230, dates: ['2026-03-23', '2026-04-22', '2026-05-22', '2026-06-22', '2026-07-22', '2026-08-24'] },
  { libelle: 'UEM électricité – prélèvement', categorie: 'electricite', montant: 63, dates: ['2026-01-05', '2026-02-05', '2026-03-05', '2026-04-05', '2026-05-05', '2026-06-05', '2026-07-05', '2026-08-05', '2026-09-05'] },
  { libelle: 'UEM électricité – régularisation (remboursé)', categorie: 'electricite', montant: -24.49, dates: ['2026-09-21'] },
  { libelle: 'Veolia eau – prélèvement', categorie: 'eau', montant: 35.61, dates: ['2026-01-05', '2026-02-05'] },
  { libelle: 'Veolia eau – prélèvement', categorie: 'eau', montant: 35.62, dates: ['2026-03-05'] },
  { libelle: 'Veolia eau – solde de la facture', categorie: 'eau', montant: 81.85, dates: ['2026-04-17'] }
];
function recurrentes_() {
  const depenses = lireTable_('depenses');
  const cols = TABLES.depenses, lignes = [];
  const dansUnAn = new Date(); dansUnAn.setFullYear(dansUnAn.getFullYear() + 1);
  const limiteSansFin = Utilities.formatDate(dansUnAn, 'Europe/Paris', 'yyyy-MM-dd');
  RECURRENTES_.forEach(rc => {
    // Échéancier à dates précises (fournisseur) : une dépense par date, sauf si le mois a déjà ce montant.
    if (rc.dates) {
      const dejaMois = {};
      depenses.filter(x => Math.abs((x.montant || 0) - rc.montant) < 0.005 && /^\d{4}-\d{2}-\d{2}$/.test(x.date)).forEach(x => { dejaMois[x.date.slice(0, 7)] = true; });
      rc.dates.forEach(date => {
        if (dejaMois[date.slice(0, 7)]) return;
        const o = { id: Utilities.getUuid().slice(0, 13), date: date, categorie: rc.categorie, libelle: rc.libelle, montant: rc.montant,
          note: 'Échéancier du fournisseur', cree: new Date().toISOString() };
        lignes.push(cols.map(c => valeurCellule_(c, o[c])));
      });
      return;
    }
    const fin = rc.fin || limiteSansFin;
    const memes = depenses.filter(x => Math.abs((x.montant || 0) - rc.montant) < 0.005 && /^\d{4}-\d{2}-\d{2}$/.test(x.date));
    const moisPris = {}; memes.forEach(x => { moisPris[x.date.slice(0, 7)] = true; });
    const jour = Number(rc.debut.slice(8, 10));
    let a = Number(rc.debut.slice(0, 4)), m = Number(rc.debut.slice(5, 7));
    for (let n = 0; n < 600; n++) {
      const dernierJour = new Date(a, m, 0).getDate();
      const date = a + '-' + ('0' + m).slice(-2) + '-' + ('0' + Math.min(jour, dernierJour)).slice(-2);
      if (date > fin) break;
      if (!moisPris[date.slice(0, 7)]) {
        const o = { id: Utilities.getUuid().slice(0, 13), date: date, categorie: rc.categorie, libelle: rc.libelle, montant: rc.montant,
          note: rc.fin ? 'Prélèvement mensuel (jusqu\'au ' + rc.fin.split('-').reverse().join('/') + ')' : 'Prélèvement mensuel', cree: new Date().toISOString() };
        lignes.push(cols.map(c => valeurCellule_(c, o[c])));
      }
      m++; if (m > 12) { m = 1; a++; }
    }
  });
  if (!lignes.length) return;
  const f = fichier_().getSheetByName('depenses');
  f.getRange(f.getLastRow() + 1, 1, lignes.length, cols.length).setValues(lignes);
}function recurrentesVerrou_() {
  const verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try { recurrentes_(); } finally { verrou.releaseLock(); }
}

// Documents PDF (échéanciers…) : fichier Documents.js, présent seulement dans le projet serveur.
function documentsListe_() {
  if (typeof DOCUMENTS_ === 'undefined') return [];
  return Object.keys(DOCUMENTS_).map(id => ({ id: id, nom: DOCUMENTS_[id].nom, energie: DOCUMENTS_[id].energie || '', date: DOCUMENTS_[id].date || '', facture: !!DOCUMENTS_[id].facture, montant: DOCUMENTS_[id].montant || '' }));
}
function documentLire(id) {
  if (typeof DOCUMENTS_ === 'undefined' || !Object.prototype.hasOwnProperty.call(DOCUMENTS_, String(id))) throw new Error('Document introuvable.');
  const d = DOCUMENTS_[String(id)];
  return { nom: d.nom, type: d.type || 'application/pdf', b64: d.b64, apercu: d.apercu || '' };
}

function toutLire() {
  const ss = fichier_();
  try { importEngie_(); } catch (e) { console.error(e); }
  try { importUem_(); } catch (e) { console.error(e); }
  try { importEau_(); } catch (e) { console.error(e); }
  try { recurrentesVerrou_(); } catch (e) { console.error(e); }
  return {
    depenses: lireTable_('depenses'),
    releves: lireTable_('releves'),
    echeances: lireTable_('echeances'),
    reglages: reglages_(),
    documents: documentsListe_(),
    url: ss.getUrl()
  };
}
function enregistrer(table, obj) {
  if (!TABLES[table] || table === 'reglages') throw new Error('Table inconnue.');
  const cols = TABLES[table], f = fichier_().getSheetByName(table);
  const verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    const o = Object.assign({}, obj || {});
    if (o.id) {
      const ids = f.getLastRow() > 1 ? f.getRange(2, 1, f.getLastRow() - 1, 1).getValues().map(l => String(l[0])) : [];
      const i = ids.indexOf(String(o.id));
      if (i < 0) throw new Error('Élément introuvable, rechargez l\'appli.');
      const ancien = f.getRange(i + 2, 1, 1, cols.length).getValues()[0];
      f.getRange(i + 2, 1, 1, cols.length).setValues([cols.map((c, j) => c === 'id' || c === 'cree' ? String(ancien[j]) : valeurCellule_(c, o[c]))]);
    } else {
      o.id = Utilities.getUuid().slice(0, 13);
      o.cree = new Date().toISOString();
      f.appendRow(cols.map(c => valeurCellule_(c, o[c])));
    }
  } finally { verrou.releaseLock(); }
  return toutLire();
}
function supprimer(table, id) {
  if (!TABLES[table] || table === 'reglages') throw new Error('Table inconnue.');
  const f = fichier_().getSheetByName(table);
  const verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    const n = f.getLastRow() - 1;
    if (n > 0) {
      const ids = f.getRange(2, 1, n, 1).getValues().map(l => String(l[0]));
      const i = ids.indexOf(String(id));
      if (i >= 0) f.deleteRow(i + 2);
    }
  } finally { verrou.releaseLock(); }
  return toutLire();
}
function majReglages(valeurs) {
  const f = fichier_().getSheetByName('reglages');
  const verrou = LockService.getScriptLock();
  verrou.waitLock(20000);
  try {
    const n = f.getLastRow() - 1;
    const cles = n > 0 ? f.getRange(2, 1, n, 1).getValues().map(l => String(l[0])) : [];
    Object.keys(valeurs || {}).forEach(k => {
      if (!Object.prototype.hasOwnProperty.call(REGLAGES_DEFAUT, k)) return;
      const v = String(valeurs[k] == null ? '' : valeurs[k]).slice(0, 500);
      const i = cles.indexOf(k);
      if (i >= 0) f.getRange(i + 2, 2).setValue(v);
      else { f.appendRow([k, v]); cles.push(k); }
    });
  } finally { verrou.releaseLock(); }
  return toutLire();
}
// Marque une échéance comme faite ; si elle se répète, la prochaine date est calculée.
function marquerFait(id) {
  const liste = lireTable_('echeances');
  const e = liste.find(x => x.id === String(id));
  if (!e) throw new Error('Échéance introuvable.');
  const mois = { mensuelle: 1, trimestrielle: 3, semestrielle: 6, annuelle: 12, '2ans': 24 }[e.repetition];
  if (mois && /^\d{4}-\d{2}-\d{2}$/.test(e.date)) {
    const d = new Date(e.date + 'T12:00:00');
    d.setMonth(d.getMonth() + mois);
    e.date = Utilities.formatDate(d, 'Europe/Paris', 'yyyy-MM-dd');
    e.fait = '';
  } else {
    e.fait = e.fait ? '' : 'oui';
  }
  return enregistrer('echeances', e);
}

const API_ = { toutLire: toutLire, enregistrer: enregistrer, supprimer: supprimer, majReglages: majReglages, marquerFait: marquerFait,
  appareils: appareils, deconnecterPartout: deconnecterPartout, documentLire: documentLire };

function doPost(e) {
  let rep;
  try {
    const q = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const email = verifierJeton_(q.jeton);
    if (!email) rep = { connexion: true };
    else {
      const fn = String(q.fn || '');
      if (!Object.prototype.hasOwnProperty.call(API_, fn)) throw new Error('Fonction inconnue.');
      try { noterAppareil_(q.appareil); } catch (er) { console.error(er); }
      rep = { resultat: API_[fn].apply(null, Array.isArray(q.args) ? q.args : []), email: email };
    }
  } catch (err) {
    rep = { erreur: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(rep)).setMimeType(ContentService.MimeType.JSON);
}

// À lancer une fois dans l'éditeur du projet « serveur » pour donner les autorisations.
function autoriser() { return fichier_().getUrl(); }
