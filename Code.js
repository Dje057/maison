// ===== Maison Metz : serveur (Google Apps Script) =====
// Ce code est envoyé dans deux projets Google du compte djephx57 :
//  - « Maison - connexion » (exécuté en tant que la personne connectée) : vérifie le compte Google
//    et donne un jeton signé, puis renvoie vers https://dje057.github.io/maison/
//  - « Maison - serveur » (exécuté en tant que djephx57) : lit et écrit le fichier « Maison Metz – données »
//    et le dossier Drive « Maison – documents » pour l'appli, seulement avec un jeton valable.
// La clé de signature (SECRET_JETON, fichier Secret.js) est ajoutée par GitHub au moment de la mise en ligne.

// Comptes autorisés à ouvrir l'appli (ajouter l'adresse Gmail de Madame ici).
const AUTORISES = ['djephx57@gmail.com'];
const ADRESSE_APPLI = 'https://dje057.github.io/maison/';
const DUREE_JETON_JOURS = 30;   // prolongé à chaque utilisation (au plus une fois par jour)
// Dossier Drive « Maison – documents » (factures et échéanciers en PDF), créé le 09/12/2026.
const DOSSIER_DOCUMENTS = '1699w7tryrV5trgOlbNjdghmghda6KK94';
const TAILLE_MAX_PDF = 15 * 1024 * 1024;

// Onglets du fichier de données et leurs colonnes (la colonne id est toujours la première).
// Les nouvelles colonnes sont toujours ajoutées à la fin, pour que les anciennes lignes restent justes.
const TABLES = {
  depenses:    ['id', 'date', 'categorie', 'libelle', 'montant', 'note', 'cree', 'rec'],
  recettes:    ['id', 'date', 'categorie', 'libelle', 'montant', 'note', 'cree', 'rec'],
  releves:     ['id', 'date', 'energie', 'index', 'note', 'cree', 'hpBleu', 'hcBleu', 'hpBlanc', 'hcBlanc', 'hpRouge', 'hcRouge'],
  echeances:   ['id', 'titre', 'type', 'date', 'repetition', 'montant', 'note', 'fait', 'cree'],
  recurrentes: ['id', 'libelle', 'categorie', 'montant', 'debut', 'fin', 'dates', 'actif', 'jusqua', 'note', 'cree', 'sens'],
  documents:   ['id', 'nom', 'energie', 'type', 'date', 'montant', 'fichier', 'apercu', 'cree'],
  // Carnet auto : véhicules (veh), dépenses (ent) et échéances d'entretien (rem), détails en JSON.
  auto:        ['id', 'kind', 'vid', 'json', 'cree'],
  reglages:    ['cle', 'valeur']
};
const MODIFIABLES = { depenses: true, recettes: true, releves: true, echeances: true, documents: true };
const NUMERIQUES = { montant: true, index: true, hpBleu: true, hcBleu: true, hpBlanc: true, hcBlanc: true, hpRouge: true, hcRouge: true };
const REGLAGES_DEFAUT = {
  nom: 'Metz',
  adresse: '',
  prenom: '',
  // Électricité UEM, contrat Tempo : prix TTC du kWh (conditions particulières du contrat UEM du 09/12/2026). Abonnement 6 kVA : 161,07 € TTC par an.
  prixBleuHP: '0.1609', prixBleuHC: '0.1296',
  prixBlancHP: '0.1894', prixBlancHC: '0.1486',
  prixRougeHP: '0.7562', prixRougeHC: '0.1568',
  // Banque : découvert autorisé (en €, positif) et soldes de départ saisis par mois (JSON { "2027-01": -250 })
  decouvertAutorise: '',
  soldesDepart: '{}',
  seuilOrange: '200',   // en dessous de ce montant (mais au-dessus de 0), le reste s'affiche en orange
  prixElec: '0.1662',   // prix moyen TTC hors abonnement (facture UEM 2025-2026), pour les anciens relevés sans couleurs
  prixGaz: '0.1053',    // € TTC par kWh, hors abonnement (facture Engie du 08/02/2026)
  prixEau: '3.22',      // € TTC par m³, hors abonnement (factures Veolia avril et octobre 2026)
  uniteGaz: 'kWh',
  coefGaz: '11.1',      // kWh par m³ de gaz (moyenne des factures Engie)
  // Début de l'année comptable de chaque échéancier (mois-jour)
  debutAnneeGaz: '02-09',   // Engie : du 09/02 au 08/02
  debutAnneeElec: '09-11',  // UEM : du 11/09 au 10/09 (facture UEM du 14/09/2026)
  debutAnneeEau: '03-27',   // Veolia : relevé fin mars, solde en avril
  // Crédit immobilier (la mensualité et la date de fin viennent du prélèvement « Crédit immobilier »)
  creditMensualite: '361.45',
  creditFin: '2042-03-05',
  creditDebut: '',
  // Tableau d'amortissement CIC (prêt modulable, édité le 09/12/2026) : taux fixe 1,80 % hors assurance,
  // assurance groupe 21,16 € comprise dans la mensualité de 361,45 €.
  creditMontant: '167000',
  creditTaux: '1.80',
  creditAssurance: '21.16',
  creditCapitalRestant: '54421.12',   // capital dû avant l'échéance du 05/01/2027
  creditCapitalDate: '2026-12-08',
  // Crédit auto
  creditAutoMensualite: '377.82',
  creditAutoFin: '2033-05-10',
  creditAutoDebut: '',
  creditAutoMontant: '',
  creditAutoTaux: '',
  creditAutoAssurance: '',
  creditAutoCapitalRestant: '',
  creditAutoCapitalDate: '',
  lienDrive: 'https://drive.google.com/drive/folders/' + DOSSIER_DOCUMENTS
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
function creerJeton_(email, numAppareil) {
  const maintenant = Date.now(), num = numAppareil || Utilities.getUuid().replace(/-/g, '').slice(0, 12);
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
  const limite = Number(proprietes_().JETONS_VALIDES_APRES || 0);
  if (limite && !(Number(p[2]) > limite)) return '';
  // Appareil déconnecté un par un depuis « Appareils connectés » : son jeton ne marche plus.
  let bloques = []; try { bloques = JSON.parse(proprietes_().APPAREILS_BLOQUES || '[]'); } catch (e) { bloques = []; }
  if (bloques.indexOf(String(p[3] || 'ancien')) >= 0) return '';
  JETON_EN_COURS_.num = String(p[3] || 'ancien');
  JETON_EN_COURS_.cree = Number(p[2]) || 0;
  return email;
}
const JETON_EN_COURS_ = {};

// Toutes les propriétés du script lues en une seule fois (plus rapide que plusieurs lectures).
const PROPS_ = {};
function proprietes_() {
  if (!PROPS_.v) PROPS_.v = PropertiesService.getScriptProperties().getProperties();
  return PROPS_.v;
}
function ecrireProp_(k, v) {
  PropertiesService.getScriptProperties().setProperty(k, String(v));
  if (PROPS_.v) PROPS_.v[k] = String(v);
}

// ---------- Appareils connectés ----------
// Chaque appareil connecté est noté (première et dernière utilisation) pour pouvoir repérer un inconnu.
function noterAppareil_(description) {
  const num = JETON_EN_COURS_.num; if (!num || /^robot-/.test(num)) return;
  let liste = {}; try { liste = JSON.parse(proprietes_().APPAREILS || '{}'); } catch (e) { liste = {}; }
  const maintenant = Date.now(), a = liste[num];
  if (a && maintenant - a.dernier < 3600000) return;   // une écriture par heure au plus
  liste[num] = { appareil: String(description || 'Appareil inconnu').slice(0, 80), premier: a ? a.premier : maintenant, dernier: maintenant };
  if (!a) { try { if (alerteImmediate_()) ecrireProp_('NOTIF_VU_APPAREILS', String(maintenant)); } catch (e) { console.error(e); } }
  const nums = Object.keys(liste).sort((x, y) => liste[y].dernier - liste[x].dernier);
  nums.slice(20).forEach(n => { delete liste[n]; });
  ecrireProp_('APPAREILS', JSON.stringify(liste));
}
function appareils() {
  let liste = {}; try { liste = JSON.parse(proprietes_().APPAREILS || '{}'); } catch (e) { liste = {}; }
  return Object.keys(liste).filter(n => !/^robot-/.test(n)).map(n => ({ num: n, appareil: liste[n].appareil, premier: liste[n].premier, dernier: liste[n].dernier, moi: n === JETON_EN_COURS_.num }))
    .sort((a, b) => b.dernier - a.dernier);
}
// ---------- Alerte immédiate (nouvel appareil) : le serveur envoie lui-même une notification sans contenu ----------
// Signature ES256 (courbe P-256) écrite ici, car Apps Script n'a pas d'outil pour la faire.
const N0_ = BigInt(0), N1_ = BigInt(1), N2_ = BigInt(2), N3_ = BigInt(3), N8_ = BigInt(8), N255_ = BigInt(255);
const P256_ = {
  p: BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'),
  n: BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
  gx: BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
  gy: BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')
};
function modP_(a, m) { const r = a % m; return r < N0_ ? r + m : r; }
function invP_(a, m) {
  let [x0, x1, r0, r1] = [N0_, N1_, m, modP_(a, m)];
  while (r1 !== N0_) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [x0, x1] = [x1, x0 - q * x1]; }
  return modP_(x0, m);
}
function ajoutP_(A, B) {
  const p = P256_.p;
  if (!A) return B; if (!B) return A;
  let l;
  if (A[0] === B[0]) {
    if (modP_(A[1] + B[1], p) === N0_) return null;
    l = modP_((N3_ * A[0] * A[0] - N3_) * invP_(N2_ * A[1], p), p);
  } else l = modP_((B[1] - A[1]) * invP_(B[0] - A[0], p), p);
  const x = modP_(l * l - A[0] - B[0], p);
  return [x, modP_(l * (A[0] - x) - A[1], p)];
}
function multP_(k, Pt) { let R = null, Q = Pt; while (k > N0_) { if (k & N1_) R = ajoutP_(R, Q); Q = ajoutP_(Q, Q); k >>= N1_; } return R; }
function octetsVersGrand_(o) { let x = N0_; for (let i = 0; i < o.length; i++) x = (x << N8_) | BigInt(o[i] & 255); return x; }
function grandVers32_(x) { const o = []; for (let i = 0; i < 32; i++) { o.unshift(Number(x & N255_)); x >>= N8_; } return o.map(b => b > 127 ? b - 256 : b); }
function b64u_(v) { return Utilities.base64EncodeWebSafe(v).replace(/=+$/, ''); }
function signerES256_(texte, cleB64) {
  const n = P256_.n, d = octetsVersGrand_(Utilities.base64DecodeWebSafe(cleB64 + '==='.slice((cleB64.length + 3) % 4)));
  const e = octetsVersGrand_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texte, Utilities.Charset.UTF_8));
  for (;;) {
    // k aléatoire : 3 identifiants aléatoires (SecureRandom côté Google) passés dans SHA-256
    const k = modP_(octetsVersGrand_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid() + Date.now(), Utilities.Charset.UTF_8)), n);
    if (k === N0_) continue;
    const R = multP_(k, [P256_.gx, P256_.gy]), rr = modP_(R[0], n);
    if (rr === N0_) continue;
    const ss = modP_(invP_(k, n) * (e + rr * d), n);
    if (ss === N0_) continue;
    return b64u_(grandVers32_(rr).concat(grandVers32_(ss)));
  }
}
function secretsNotif_() {
  const secrets = {}, f = fichier_().getSheetByName('secrets');
  if (f && f.getLastRow() > 1) f.getRange(2, 1, f.getLastRow() - 1, 2).getValues().forEach(l => { secrets[String(l[0])] = String(l[1]); });
  return secrets;
}
// Notification sans contenu à chaque téléphone abonné : le téléphone affiche « Nouvel appareil connecté ».
function alerteImmediate_() {
  const abos = abonnementsNotif_(); if (!abos.length) return false;
  const sec = secretsNotif_(); if (!sec.vapidPrivee || !sec.vapidPublique) return false;
  let ok = false; const perimes = [];
  abos.forEach(a => {
    try {
      const aud = String(a.endpoint).match(/^https:\/\/[^/]+/)[0];
      const corps = Utilities.base64EncodeWebSafe(JSON.stringify({ typ: 'JWT', alg: 'ES256' }), Utilities.Charset.UTF_8).replace(/=+$/, '') + '.' +
        Utilities.base64EncodeWebSafe(JSON.stringify({ aud: aud, exp: Math.floor(Date.now() / 1000) + 43200, sub: 'mailto:djephx57@gmail.com' }), Utilities.Charset.UTF_8).replace(/=+$/, '');
      const jwt = corps + '.' + signerES256_(corps, sec.vapidPrivee);
      const rep = UrlFetchApp.fetch(a.endpoint, { method: 'post', muteHttpExceptions: true, payload: '',
        headers: { Authorization: 'vapid t=' + jwt + ', k=' + sec.vapidPublique, TTL: '86400', Urgency: 'high' } });
      const c = rep.getResponseCode();
      if (c >= 200 && c < 300) ok = true; else if (c === 404 || c === 410) perimes.push(a.endpoint); else console.error('Push ' + c + ' ' + rep.getContentText().slice(0, 200));
    } catch (e) { console.error(e); }
  });
  if (perimes.length) ecrireProp_('NOTIF_ABONNEMENTS', JSON.stringify(abonnementsNotif_().filter(a => perimes.indexOf(a.endpoint) < 0)));
  return ok;
}

// ---------- Notifications (envoyées par le robot GitHub « Notifications Maison ») ----------
const ROBOT_NOTIF_ = 'robot-notifications';
function abonnementsNotif_() { try { return JSON.parse(proprietes_().NOTIF_ABONNEMENTS || '[]'); } catch (e) { return []; } }
function abonnerNotifications(abo, appareil) {
  if (!abo || !/^https:\/\//.test(String(abo.endpoint || '')) || !abo.keys || !abo.keys.p256dh || !abo.keys.auth) throw new Error('Abonnement aux notifications invalide.');
  let fait = 0;
  verrou_(() => {
    PROPS_.v = null;
    const l = abonnementsNotif_().filter(a => a.endpoint !== abo.endpoint);
    l.push({ endpoint: String(abo.endpoint), keys: { p256dh: String(abo.keys.p256dh), auth: String(abo.keys.auth) }, appareil: String(appareil || '').slice(0, 60), num: JETON_EN_COURS_.num || '', cree: Date.now() });
    ecrireProp_('NOTIF_ABONNEMENTS', JSON.stringify(l.slice(-10)));
    fait = l.length;
  });
  return { abonnes: fait };
}
function desabonnerNotifications(endpoint) {
  verrou_(() => { PROPS_.v = null; ecrireProp_('NOTIF_ABONNEMENTS', JSON.stringify(abonnementsNotif_().filter(a => a.endpoint !== String(endpoint)))); });
  return { fait: true };
}
function plusJours_(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function dateFr_(iso) { const m = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre']; return Number(iso.slice(8, 10)) + ' ' + m[Number(iso.slice(5, 7)) - 1]; }
function messagesDuJour_(jour) {
  const msgs = [], j7 = plusJours_(jour, 7);
  lireTable_('echeances').forEach(x => {
    if (x.fait || !x.date) return;
    if (x.date === j7) msgs.push({ titre: '📅 Dans 7 jours', texte: (x.titre || 'Échéance') + ' — le ' + dateFr_(x.date), vue: 'Echeances' });
    if (x.date === jour) msgs.push({ titre: '📅 Aujourd\'hui', texte: x.titre || 'Échéance', vue: 'Echeances' });
  });
  // Carnet auto : entretiens et contrôles à date (tous les N mois depuis la dernière fois)
  const auto = lireAuto_(), vehs = {};
  auto.filter(a => a.kind === 'veh').forEach(v => { vehs[v.id] = v.name || v.nom || v.plate || 'Véhicule'; });
  auto.filter(a => a.kind === 'rem' && Number(a.everyMonths) > 0 && a.lastDate).forEach(a => {
    const d = new Date(String(a.lastDate).slice(0, 10) + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + Number(a.everyMonths));
    const ech = d.toISOString().slice(0, 10), v = vehs[a.vid] || 'Véhicule';
    if (ech === j7) msgs.push({ titre: '🚐 ' + v + ' : dans 7 jours', texte: a.label + ' — avant le ' + dateFr_(ech), vue: 'Auto' });
    if (ech === jour) msgs.push({ titre: '🚐 ' + v + ' : aujourd\'hui', texte: a.label, vue: 'Auto' });
  });
  auto.filter(a => a.kind === 'rem' && a.dueDate).forEach(a => {
    const ech = String(a.dueDate).slice(0, 10), v = vehs[a.vid] || 'Véhicule';
    if (ech === j7) msgs.push({ titre: '🚐 ' + v + ' : dans 7 jours', texte: a.label + ' — avant le ' + dateFr_(ech), vue: 'Auto' });
    if (ech === jour) msgs.push({ titre: '🚐 ' + v + ' : aujourd\'hui', texte: a.label, vue: 'Auto' });
  });
  // Dernier jour du mois : penser à tout rentrer
  const finMois = plusJours_(jour, 1).slice(8, 10) === '01';
  if (finMois) {
    msgs.push({ titre: '🧾 Fin du mois', texte: 'Pense à rentrer tes dépenses, recettes et prélèvements de ' + dateFr_(jour).split(' ')[1] + '.', vue: 'Accueil' });
  } else if (new Date(jour + 'T12:00:00Z').getUTCDay() === 0) {
    // Chaque dimanche (sauf si c'est déjà le dernier jour du mois)
    msgs.push({ titre: '🗓️ C\'est dimanche', texte: 'Pense à rentrer les recettes, dépenses et prélèvements de la semaine.', vue: 'Accueil' });
  }
  return msgs;
}
// Appelé toutes les 15 minutes par le robot : alertes de sécurité tout de suite, rappels du jour une fois, à partir de midi.
function notificationsAEnvoyer(test) {
  if (JETON_EN_COURS_.num !== ROBOT_NOTIF_) throw new Error('Réservé au robot des notifications.');
  const jour = aujourdhui_(), heure = Number(Utilities.formatDate(new Date(), 'Europe/Paris', 'H'));
  const p = proprietes_(), msgs = [];
  if (test) msgs.push({ titre: '🔔 Maison', texte: 'Les notifications fonctionnent sur cet appareil.', vue: 'Accueil' });
  // Sécurité : nouvel appareil connecté depuis la dernière vérification
  const vu = Number(p.NOTIF_VU_APPAREILS || 0), liste = appareils();
  const plusRecent = liste.reduce((m, a) => Math.max(m, Number(a.premier) || 0), vu);
  if (vu) liste.filter(a => a.premier > vu && !/^robot-/.test(a.num)).forEach(a => {
    msgs.push({ titre: '🔐 Nouvel appareil connecté', texte: a.appareil + ' à ' + Utilities.formatDate(new Date(a.premier), 'Europe/Paris', 'HH:mm') + '. Si ce n\'est pas toi : Réglages → Appareils connectés.', vue: 'Reglages' });
  });
  if (plusRecent !== vu || !vu) ecrireProp_('NOTIF_VU_APPAREILS', String(plusRecent || 1));
  if (heure >= 12 && p.NOTIF_JOUR !== jour) {
    messagesDuJour_(jour).forEach(m => msgs.push(m));
    ecrireProp_('NOTIF_JOUR', jour);
  }
  const secrets = {};
  const f = fichier_().getSheetByName('secrets');
  if (f && f.getLastRow() > 1) f.getRange(2, 1, f.getLastRow() - 1, 2).getValues().forEach(l => { secrets[String(l[0])] = String(l[1]); });
  return { messages: msgs, abonnements: msgs.length ? abonnementsNotif_() : [], vapid: msgs.length ? { publique: secrets.vapidPublique, privee: secrets.vapidPrivee } : null };
}
function retirerAbonnements(endpoints) {
  if (JETON_EN_COURS_.num !== ROBOT_NOTIF_) throw new Error('Réservé au robot des notifications.');
  const l = [].concat(endpoints || []).map(String);
  verrou_(() => { PROPS_.v = null; ecrireProp_('NOTIF_ABONNEMENTS', JSON.stringify(abonnementsNotif_().filter(a => l.indexOf(a.endpoint) < 0))); });
  return { fait: true };
}
function deconnecterAppareil(num) {
  num = String(num || '');
  if (!num) throw new Error('Appareil inconnu.');
  verrou_(() => {
    PROPS_.v = null;
    let bloques = []; try { bloques = JSON.parse(proprietes_().APPAREILS_BLOQUES || '[]'); } catch (e) { bloques = []; }
    if (bloques.indexOf(num) < 0) bloques.push(num);
    ecrireProp_('APPAREILS_BLOQUES', JSON.stringify(bloques.slice(-100)));
    let liste = {}; try { liste = JSON.parse(proprietes_().APPAREILS || '{}'); } catch (e) { liste = {}; }
    delete liste[num];
    ecrireProp_('APPAREILS', JSON.stringify(liste));
  });
  return appareils();
}
function deconnecterPartout() {
  const props = PropertiesService.getScriptProperties();
  props.setProperty('JETONS_VALIDES_APRES', String(Date.now()));
  props.deleteProperty('APPAREILS');
  return { fait: true };
}

// ---------- Fichier de données ----------
const CACHE_ = {};
function fichier_() {
  if (CACHE_.ss) return CACHE_.ss;
  let id = proprietes_().DONNEES_ID, ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('Maison Metz – données');
    ecrireProp_('DONNEES_ID', ss.getId());
  }
  CACHE_.ss = ss;
  return ss;
}
// Onglet d'une table : créé s'il manque, et les colonnes ajoutées depuis sont écrites dans l'en-tête.
function onglet_(nom) {
  CACHE_.onglets = CACHE_.onglets || {};
  if (CACHE_.onglets[nom]) return CACHE_.onglets[nom];
  const ss = fichier_(), cols = TABLES[nom];
  let f = ss.getSheetByName(nom);
  if (!f) {
    f = ss.insertSheet(nom);
    f.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    f.setFrozenRows(1);
    f.getRange('A:Z').setNumberFormat('@');
    if (nom === 'reglages') {
      const l = Object.keys(REGLAGES_DEFAUT).map(k => [k, REGLAGES_DEFAUT[k]]);
      f.getRange(2, 1, l.length, 2).setValues(l);
    }
    const vide = ss.getSheetByName('Feuille 1') || ss.getSheetByName('Sheet1');
    if (vide && ss.getSheets().length > 1) ss.deleteSheet(vide);
  } else {
    const avant = f.getLastColumn();
    if (avant < cols.length) {
      f.getRange(1, avant + 1, Math.max(1, f.getMaxRows()), cols.length - avant).setNumberFormat('@');
      f.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    }
  }
  CACHE_.onglets[nom] = f;
  return f;
}
function lireTable_(nom) {
  CACHE_.tables = CACHE_.tables || {};
  if (CACHE_.tables[nom]) return CACHE_.tables[nom];
  const cols = TABLES[nom];
  // Lecture rapide : tous les onglets d'un coup, puis chaque onglet en une seule demande.
  if (!CACHE_.feuilles) { CACHE_.feuilles = {}; fichier_().getSheets().forEach(f => { CACHE_.feuilles[f.getName()] = f; }); }
  let lignes = null;
  const fr = CACHE_.feuilles[nom];
  if (fr) {
    const tout = fr.getDataRange().getValues();
    if (tout.length && tout[0].length >= cols.length) lignes = tout.slice(1).filter(l => l.some(v => v !== '' && v != null));
  }
  if (!lignes) {  // onglet absent ou colonnes à ajouter : passage par onglet_
    const f = onglet_(nom), n = f.getLastRow() - 1;
    lignes = n >= 1 ? f.getRange(2, 1, n, cols.length).getValues() : [];
  }
  let res = [];
  if (lignes.length) {
    res = lignes.map(l => {
      const o = {};
      cols.forEach((c, j) => {
        const v = l[j];
        // Une case que Google a transformée en vraie date est remise au format 2026-12-15.
        if (v instanceof Date) { o[c] = Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd'); return; }
        o[c] = NUMERIQUES[c] ? (v === '' || v === null ? null : Number(String(v).replace(',', '.'))) : String(v == null ? '' : v);
      });
      return o;
    }).filter(o => o[cols[0]]);
  }
  CACHE_.tables[nom] = res;
  return res;
}
function oublierTable_(nom) { if (CACHE_.tables) delete CACHE_.tables[nom]; }
function ligne_(nom, o) { return TABLES[nom].map(c => valeurCellule_(c, o[c])); }
function ajouterLignes_(nom, lignes) {
  if (!lignes.length) return;
  const f = onglet_(nom);
  f.getRange(f.getLastRow() + 1, 1, lignes.length, TABLES[nom].length).setValues(lignes);
  oublierTable_(nom);
}
// Réécrit toute la table (utilisé pour supprimer plusieurs lignes d'un coup).
function reecrireTable_(nom, objets) {
  const f = onglet_(nom), cols = TABLES[nom], n = f.getLastRow() - 1;
  if (n > 0) f.getRange(2, 1, n, cols.length).clearContent();
  if (objets.length) f.getRange(2, 1, objets.length, cols.length).setValues(objets.map(o => ligne_(nom, o)));
  oublierTable_(nom);
}
function valeurCellule_(col, v) {
  if (v === null || v === undefined) return '';
  if (NUMERIQUES[col]) { const n = Number(String(v).replace(',', '.')); return isFinite(n) && String(v) !== '' ? String(n) : ''; }
  return String(v).slice(0, col === 'json' ? 5000 : 500);
}
function reglages_() {
  const r = Object.assign({}, REGLAGES_DEFAUT);
  lireTable_('reglages').forEach(x => { if (x.valeur !== '' || !(x.cle in REGLAGES_DEFAUT)) r[x.cle] = x.valeur; });
  // Les prix qui avaient été mis par erreur avant le 09/12/2026 sont corrigés.
  if (r.prixEau === '4.34') r.prixEau = REGLAGES_DEFAUT.prixEau;
  return r;
}
function nouvelId_() { return Utilities.getUuid().slice(0, 13); }
function aujourdhui_() { return Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd'); }
function verrou_(fn) {
  const v = LockService.getScriptLock();
  v.waitLock(25000);
  try { return fn(); } finally { v.releaseLock(); }
}

// ---------- Imports faits une seule fois (relevés repris des espaces clients le 08/12/2026) ----------
const IMPORT_ENGIE_ = [['2023-12-07', 10163], ['2024-01-06', 10448], ['2024-02-06', 10819], ['2024-03-06', 11056], ['2024-04-06', 11246], ['2024-05-06', 11381], ['2024-06-06', 11428], ['2024-07-06', 11459], ['2024-08-06', 11485], ['2024-09-06', 11507], ['2024-10-06', 11570], ['2024-11-06', 11699], ['2024-12-06', 11973], ['2025-01-06', 12332], ['2025-02-06', 12708], ['2025-03-06', 12979], ['2025-04-06', 13150], ['2025-05-06', 13235], ['2025-06-06', 13277], ['2025-07-06', 13299], ['2025-08-06', 13323], ['2025-09-06', 13345], ['2025-10-06', 13407], ['2025-11-06', 13537], ['2025-12-06', 13794], ['2026-01-06', 14117], ['2026-02-06', 14469], ['2026-03-06', 14693], ['2026-04-06', 14893], ['2026-05-06', 14968], ['2026-06-06', 15027], ['2026-07-06', 15049], ['2026-08-06', 15069], ['2026-09-06', 15090], ['2026-10-06', 15112], ['2026-11-06', 15253], ['2026-12-06', 15540]];
// Électricité UEM : consommations mensuelles enregistrées comme un cumul (0 au 01/05/2024).
const IMPORT_UEM_ = [['2024-05-01', 0], ['2024-06-01', 268], ['2024-07-01', 434], ['2024-08-01', 588], ['2024-09-01', 742], ['2024-10-01', 920], ['2024-11-01', 1104], ['2024-12-01', 1517], ['2025-01-01', 1758], ['2025-02-01', 1999], ['2025-03-01', 2217], ['2025-04-01', 2386], ['2025-05-01', 2585], ['2025-06-01', 2791], ['2025-07-01', 2990], ['2025-08-01', 3196], ['2025-09-01', 3402], ['2025-10-01', 3601], ['2025-11-01', 3807], ['2025-12-01', 4041], ['2026-01-01', 4300], ['2026-02-01', 4559], ['2026-03-01', 4794], ['2026-04-01', 5018], ['2026-05-01', 5243], ['2026-06-01', 5476]];
// Eau Veolia : index au 1er de chaque mois (compteur changé en mai 2025).
const IMPORT_EAU_ = [
  ['2024-12-01', 1270.116, 'ancien compteur'], ['2025-01-01', 1277.243, 'ancien compteur'], ['2025-02-01', 1285.396, 'ancien compteur'],
  ['2025-03-01', 1293.176, 'ancien compteur'], ['2025-04-01', 1301.75, 'ancien compteur'], ['2025-04-30', 1310.472, 'ancien compteur'],
  ['2025-05-01', 0.322, 'nouveau compteur'], ['2025-06-01', 7.91], ['2025-07-01', 14.667], ['2025-08-01', 21.95], ['2025-09-01', 28.632],
  ['2025-10-01', 36.045], ['2025-11-01', 43.813], ['2025-12-01', 51.188], ['2026-01-01', 58.725], ['2026-02-01', 66.305], ['2026-03-01', 74.643],
  ['2026-04-01', 82.936], ['2026-05-01', 90.773], ['2026-06-01', 98.031], ['2026-07-01', 105.647], ['2026-08-01', 111.263], ['2026-09-01', 118.754],
  ['2026-10-01', 124.68], ['2026-11-01', 131.523], ['2026-12-01', 138.186]
];
function importReleves_(cle, energieId, donnees, note) {
  if (proprietes_()[cle]) return;
  const deja = {};
  lireTable_('releves').forEach(x => { if (x.energie === energieId) deja[x.date] = true; });
  const maintenant = new Date().toISOString();
  ajouterLignes_('releves', donnees.filter(r => !deja[r[0]]).map(r =>
    ligne_('releves', { id: nouvelId_(), date: r[0], energie: energieId, index: r[1], note: note(r), cree: maintenant })));
  ecrireProp_(cle, 'fait');
}

// ---------- Prélèvements automatiques (onglet « recurrentes », modifiables dans l'appli) ----------
// Au premier lancement, les prélèvements qui étaient écrits dans le code sont recopiés dans l'onglet.
// « jusqua » = date de la dernière dépense déjà créée : une dépense supprimée à la main n'est donc pas recréée.
const RECURRENTES_INIT_ = [
  { libelle: 'Crédit immobilier', categorie: 'credit', montant: 361.45, debut: '2026-12-05', fin: '2042-03-05' },
  { libelle: 'Crédit auto', categorie: 'creditauto', montant: 377.82, debut: '2026-12-10', fin: '2033-05-10' },
  { libelle: 'MAAF', categorie: 'assurance', montant: 100, debut: '2026-12-05', fin: '', note: 'Mensualité MAAF (demandée le 08/12/2026)' },
  { libelle: 'Sosh', categorie: 'internet', montant: 29.99, debut: '2026-01-30', fin: '' },
  { libelle: 'Bouygues Telecom', categorie: 'internet', montant: 9.99, debut: '2026-01-30', fin: '' },
  { libelle: 'UEM électricité (mensualité)', categorie: 'electricite', montant: 70, debut: '2026-11-05', fin: '2027-08-05', note: 'Échéancier UEM : régularisation vers le 09/09/2027' },
  { libelle: 'Engie gaz (mensualité)', categorie: 'gaz', montant: 240, dates: '2026-09-22,2026-10-22,2026-11-23,2026-12-22,2027-01-22', note: 'Échéancier Engie : facture annuelle vers le 08/02/2027' },
  { libelle: 'Veolia eau (mensualité)', categorie: 'eau', montant: 43.80, dates: '2026-06-05,2026-07-06,2026-08-05,2026-09-07,2026-10-05,2026-11-05,2026-12-07,2027-01-05,2027-02-05' },
  { libelle: 'Veolia eau (mensualité)', categorie: 'eau', montant: 43.76, dates: '2027-03-05' }
];
function initRecurrentes_() {
  if (proprietes_().recurrentesInit) return;
  const existantes = lireTable_('recurrentes');
  if (!existantes.length) {
    const depenses = lireTable_('depenses'), maintenant = new Date().toISOString();
    const lignes = [], marques = {};
    RECURRENTES_INIT_.forEach(rc => {
      const id = nouvelId_();
      const memes = depenses.filter(x => x.libelle === rc.libelle && Math.abs((x.montant || 0) - rc.montant) < 0.005);
      memes.forEach(x => { marques[x.id] = id; });
      const jusqua = memes.reduce((m, x) => x.date > m ? x.date : m, '');
      lignes.push(ligne_('recurrentes', Object.assign({ id: id, actif: 'oui', jusqua: jusqua, cree: maintenant, debut: '', fin: '', dates: '', note: '' }, rc)));
    });
    ajouterLignes_('recurrentes', lignes);
    if (Object.keys(marques).length) reecrireTable_('depenses', depenses.map(x => marques[x.id] ? Object.assign({}, x, { rec: marques[x.id] }) : x));
  }
  ecrireProp_('recurrentesInit', 'fait');
}
// Dates prévues d'un prélèvement : liste précise (« dates »), ou chaque mois le même jour de « debut » à « fin ».
// Sans date de fin, les mensualités sont créées jusqu'à 12 mois à l'avance.
function datesRecurrente_(rc, horizon) {
  if (rc.dates) return String(rc.dates).split(/[\s,;]+/).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rc.debut)) return [];
  const fin = /^\d{4}-\d{2}-\d{2}$/.test(rc.fin) ? rc.fin : horizon;
  const jour = Number(rc.debut.slice(8, 10)), res = [];
  let a = Number(rc.debut.slice(0, 4)), m = Number(rc.debut.slice(5, 7));
  for (let n = 0; n < 600; n++) {
    const dernierJour = new Date(a, m, 0).getDate();
    const d = a + '-' + ('0' + m).slice(-2) + '-' + ('0' + Math.min(jour, dernierJour)).slice(-2);
    if (d > fin) break;
    res.push(d);
    m++; if (m > 12) { m = 1; a++; }
  }
  return res;
}
function horizon_() { const d = new Date(); d.setFullYear(d.getFullYear() + 1); return Utilities.formatDate(d, 'Europe/Paris', 'yyyy-MM-dd'); }
// Crée les dépenses prévues qui manquent (après « jusqua ») ; seulement pour les prélèvements donnés, ou tous.
function genererRecurrentes_(seulement) {
  const recs = lireTable_('recurrentes'), horizon = horizon_(), maintenant = new Date().toISOString();
  const lignes = [], lignesRec = [], majs = {};
  recs.forEach(rc => {
    if (seulement && !seulement[rc.id]) return;
    if (rc.actif === 'non') return;
    const dates = datesRecurrente_(rc, horizon).filter(d => !rc.jusqua || d > rc.jusqua);
    if (!dates.length) return;
    const recette = rc.sens === 'recette';
    dates.forEach(d => (recette ? lignesRec : lignes).push(ligne_(recette ? 'recettes' : 'depenses', { id: nouvelId_(), date: d, categorie: rc.categorie, libelle: rc.libelle, montant: rc.montant,
      note: rc.note || (recette ? 'Recette mensuelle' : rc.fin ? 'Prélèvement mensuel (jusqu\'au ' + rc.fin.split('-').reverse().join('/') + ')' : 'Prélèvement automatique'), cree: maintenant, rec: rc.id })));
    majs[rc.id] = dates[dates.length - 1];
  });
  ajouterLignes_('depenses', lignes);
  if (lignesRec.length) ajouterLignes_('recettes', lignesRec);
  if (Object.keys(majs).length) reecrireTable_('recurrentes', lireTable_('recurrentes').map(r => majs[r.id] ? Object.assign({}, r, { jusqua: majs[r.id] }) : r));
}
// Une fois par jour au plus : imports et mensualités à venir.
function entretienQuotidien_() {
  const p = proprietes_(), jour = aujourdhui_();
  if (p.entretienJour === jour && p.recurrentesInit && p.importEngie20261208 && p.importUem20261208 && p.importEau20261208) return;
  verrou_(() => {
    PROPS_.v = null;
    const q = proprietes_();
    if (q.entretienJour === jour) return;
    try { importReleves_('importEngie20261208', 'gaz', IMPORT_ENGIE_, () => 'Engie (relevé réel)'); } catch (e) { console.error(e); }
    try { importReleves_('importUem20261208', 'elec', IMPORT_UEM_, () => 'UEM (cumul des consommations mensuelles)'); } catch (e) { console.error(e); }
    try { importReleves_('importEau20261208', 'eau', IMPORT_EAU_, r => 'Veolia' + (r[2] ? ' (' + r[2] + ')' : '')); } catch (e) { console.error(e); }
    try { initDocuments_(); } catch (e) { console.error(e); }
    try { initRecurrentes_(); } catch (e) { console.error(e); }
    try { genererRecurrentes_(); } catch (e) { console.error(e); }
    ecrireProp_('entretienJour', jour);
    viderCache_();
  });
}

// Retire les lignes à venir (dépenses ou recettes) créées par un mensuel.
function retirerAVenir_(id, auj) {
  ['depenses', 'recettes'].forEach(t => {
    const l = lireTable_(t), garde = l.filter(x => !(x.rec === id && x.date > auj));
    if (garde.length !== l.length) reecrireTable_(t, garde);
  });
}
function enregistrerRecurrente(obj) {
  viderCache_();
  verrou_(() => {
    const o = Object.assign({}, obj || {});
    if (!o.libelle) throw new Error('Indiquez un libellé.');
    if (!(Number(o.montant) || Number(o.montant) === 0)) throw new Error('Indiquez un montant.');
    const auj = aujourdhui_(), recs = lireTable_('recurrentes');
    if (o.id) {
      const ancien = recs.find(r => r.id === String(o.id));
      if (!ancien) throw new Error('Prélèvement introuvable, rechargez l\'appli.');
      // Les dépenses déjà passées restent ; celles à venir sont refaites avec les nouvelles valeurs.
      retirerAVenir_(ancien.id, auj);
      const nouveau = Object.assign({}, ancien, o, { id: ancien.id, cree: ancien.cree, jusqua: ancien.jusqua && ancien.jusqua < auj ? ancien.jusqua : auj });
      reecrireTable_('recurrentes', recs.map(r => r.id === ancien.id ? nouveau : r));
      genererRecurrentes_({ [ancien.id]: true });
    } else {
      o.id = nouvelId_(); o.cree = new Date().toISOString(); o.actif = o.actif || 'oui'; o.jusqua = '';
      ajouterLignes_('recurrentes', [ligne_('recurrentes', o)]);
      genererRecurrentes_({ [o.id]: true });
    }
  });
  return toutLire();
}
function supprimerRecurrente(id) {
  viderCache_();
  verrou_(() => {
    const auj = aujourdhui_();
    retirerAVenir_(String(id), auj);
    reecrireTable_('recurrentes', lireTable_('recurrentes').filter(r => r.id !== String(id)));
  });
  return toutLire();
}

// ---------- Documents PDF (dossier Drive « Maison – documents ») ----------
// Les 11 documents qui étaient dans le code ont été copiés dans le dossier le 09/12/2026 (PDF + aperçu PNG).
const DOCUMENTS_INIT_ = [
  ['Échéancier UEM 2026-2027', 'elec', 'echeancier', '2026-12-08', '', '1a_terxd9_NRHuaHrHs3j8ly-aP2419zT', '1Cic1Z_5jiKFsUnU5dQTy9OkVNkeEIyDR'],
  ['Échéancier Engie gaz 2026-2027', 'gaz', 'echeancier', '2026-12-08', '', '1_x64i3N6cvaIGK0w1quNIaa5kr3qeS5B', '1-AVtfpmuwe76YMTpcRWzqfmkoCIm62uK'],
  ['Facture annuelle Engie 2026', 'gaz', 'facture', '2026-02-08', '-271,24 € (remboursé)', '1s78Qhnv9wRzlOLqlj7_NGPFWOmk5CYxr', '1M6ko0UTSzt67EnIPnUmNJqB6SBPgXWAt'],
  ['Facture annuelle Engie 2025', 'gaz', 'facture', '2025-02-08', '46,33 €', '1gX1uhjrHvDZJ4hZ-XL4IKqCe4GxmJFT_', '12lLGgIZmou1wr7n-_0UnZQ5UzvGjUsAZ'],
  ['Facture annuelle Engie 2024', 'gaz', 'facture', '2024-02-08', '-234,26 € (remboursé)', '15bERqM-xz2337I7ysRTy32FKmXQftKIj', '1RX0JXQ6gugZTvu0hwUqzvQbrlctg_2QC'],
  ['Facture Veolia eau oct. 2026 (avec l\'échéancier)', 'eau', 'facture', '2026-10-01', '164,68 €', '1wTcA2LHwhYntxJf5c80MBu8HmbpJgv68', '1IhbXWb6Djuv7qKbHTZwJFxQtBhfM6BPF'],
  ['Facture Veolia eau avril 2026', 'eau', 'facture', '2026-04-03', '184,87 €', '1ewk6mS1PlMffuMC2RCCWqGSN_jCybioB', '1gg7f7qIAmJQuFQVQb8R8GAt3ppcKLkX2'],
  ['Facture Veolia eau oct. 2025', 'eau', 'facture', '2025-10-02', '253,09 €', '1_-oNPY2DE1-utoIsZI2EmjKpkvpU7b0I', '1-65a0SEYglgw-7lhcWh7l8Be378n27XF'],
  ['Facture Veolia eau avril 2025', 'eau', 'facture', '2025-04-04', '189,54 €', '1IwTtfDI_QZ6R8zRCIcPyNuRsakBvB04m', '17PTawGUZLh_I82-Ul80U86j7L-Mvt4Z6'],
  ['Facture Veolia eau oct. 2024', 'eau', 'facture', '2024-10-15', '166,57 €', '1ZwEcfyN_2ip2HLgrJjx9b4U1kWSBVEBe', '1hZybTOco-v5t7YH_2k5bgMxbyx51l9Dk'],
  ['Facture Veolia eau avril 2024', 'eau', 'facture', '2024-04-10', '166,51 €', '1FAuREG0rH-yYMJlEZZAuTw3BzLnpM5ZL', '1XcqtPYyMsJ9qCqpF16KePmzrF0Pp6lAR']
];
function initDocuments_() {
  if (proprietes_().documentsInit) return;
  if (!lireTable_('documents').length) {
    const maintenant = new Date().toISOString();
    ajouterLignes_('documents', DOCUMENTS_INIT_.map(d => ligne_('documents',
      { id: nouvelId_(), nom: d[0], energie: d[1], type: d[2], date: d[3], montant: d[4], fichier: d[5], apercu: d[6], cree: maintenant })));
  }
  ecrireProp_('documentsInit', 'fait');
}
function drive_(fn) {
  try { return fn(); } catch (e) {
    if (/autoris|authoriz|permission/i.test(String(e && e.message))) throw new Error('Google Drive doit être autorisé une fois : ouvrez le lien « Autoriser Drive » dans Réglages.');
    throw e;
  }
}
function documentLire(id) {
  const d = lireTable_('documents').find(x => x.id === String(id));
  if (!d || !d.fichier) throw new Error('Document introuvable.');
  return drive_(() => {
    const f = DriveApp.getFileById(d.fichier), blob = f.getBlob();
    let apercu = '';
    if (d.apercu) { try { apercu = Utilities.base64Encode(DriveApp.getFileById(d.apercu).getBlob().getBytes()); } catch (e) { apercu = ''; } }
    return { nom: d.nom, type: blob.getContentType() || 'application/pdf', b64: Utilities.base64Encode(blob.getBytes()), apercu: apercu };
  });
}
// Ajoute un ou plusieurs PDF : [{ nom, energie, type, date, montant, mime, b64 }]
function ajouterDocuments(liste) {
  viderCache_();
  const docs = (Array.isArray(liste) ? liste : [liste]).filter(Boolean);
  if (!docs.length) throw new Error('Aucun fichier.');
  drive_(() => {
    const dossier = DriveApp.getFolderById(DOSSIER_DOCUMENTS), maintenant = new Date().toISOString(), lignes = [];
    docs.forEach(d => {
      const octets = Utilities.base64Decode(String(d.b64 || ''));
      if (!octets.length) throw new Error('Fichier vide : ' + (d.nom || ''));
      if (octets.length > TAILLE_MAX_PDF) throw new Error('Fichier trop gros (15 Mo au plus) : ' + (d.nom || ''));
      const nom = String(d.nom || 'Document').slice(0, 120);
      const mime = /^(application\/pdf|image\/(png|jpeg|heic))$/.test(String(d.mime)) ? String(d.mime) : 'application/pdf';
      const fichier = dossier.createFile(Utilities.newBlob(octets, mime, nom + (mime === 'application/pdf' ? '.pdf' : '')));
      lignes.push(ligne_('documents', { id: nouvelId_(), nom: nom, energie: d.energie || '', type: d.type || 'facture', date: d.date || aujourdhui_(),
        montant: d.montant || '', fichier: fichier.getId(), apercu: '', cree: maintenant }));
    });
    verrou_(() => ajouterLignes_('documents', lignes));
  });
  return toutLire();
}
function supprimerDocument(id) {
  const d = lireTable_('documents').find(x => x.id === String(id));
  if (d) {
    try { DriveApp.getFileById(d.fichier).setTrashed(true); if (d.apercu) DriveApp.getFileById(d.apercu).setTrashed(true); } catch (e) { console.error(e); }
  }
  return supprimer('documents', id);
}

// ---------- Fonctions appelées par l'appli ----------
// La réponse complète est gardée en mémoire (6 h au plus) : l'ouverture de l'appli ne relit pas le fichier.
// Toute modification faite par l'appli vide cette mémoire ; « Actualiser » la vide aussi.
const CACHE_CLE_ = 'toutLire_v4';
function lireCache_() {
  try {
    const c = CacheService.getScriptCache(), meta = c.get(CACHE_CLE_);
    if (!meta) return null;
    const n = Number(meta), cles = [];
    for (let i = 0; i < n; i++) cles.push(CACHE_CLE_ + '_' + i);
    const morceaux = c.getAll(cles);
    let texte = '';
    for (let i = 0; i < n; i++) { const m = morceaux[cles[i]]; if (m == null) return null; texte += m; }
    return JSON.parse(texte);
  } catch (e) { return null; }
}
function ecrireCache_(donnees) {
  try {
    const texte = JSON.stringify(donnees), taille = 40000, valeurs = {};
    let n = 0;
    for (let i = 0; i < texte.length; i += taille) valeurs[CACHE_CLE_ + '_' + (n++)] = texte.slice(i, i + taille);
    if (n > 40) return;
    const c = CacheService.getScriptCache();
    c.putAll(valeurs, 21600);
    c.put(CACHE_CLE_, String(n), 21600);
  } catch (e) { console.error(e); }
}
function viderCache_() { try { CacheService.getScriptCache().remove(CACHE_CLE_); } catch (e) { console.error(e); } }

function toutLire(forcer) {
  const jour = aujourdhui_(), p = proprietes_();
  if (!forcer && p.entretienJour === jour) {
    const c = lireCache_();
    if (c && c.jour === jour) return c;
  }
  entretienQuotidien_();
  const d = {
    depenses: lireTable_('depenses'),
    recettes: lireTable_('recettes'),
    releves: lireTable_('releves'),
    echeances: lireTable_('echeances'),
    recurrentes: lireTable_('recurrentes'),
    documents: lireTable_('documents').map(x => ({ id: x.id, nom: x.nom, energie: x.energie, type: x.type, facture: x.type === 'facture', date: x.date, montant: x.montant })),
    auto: lireAuto_(),
    reglages: reglages_(),
    url: fichier_().getUrl(),
    serveur: 2,
    jour: jour
  };
  ecrireCache_(d);
  return d;
}
function enregistrer(table, obj) {
  viderCache_();
  if (!MODIFIABLES[table]) throw new Error('Table inconnue.');
  const cols = TABLES[table];
  verrou_(() => {
    const f = onglet_(table), o = Object.assign({}, obj || {});
    if (o.id && !/^tmp-/.test(String(o.id))) {
      const ids = f.getLastRow() > 1 ? f.getRange(2, 1, f.getLastRow() - 1, 1).getValues().map(l => String(l[0])) : [];
      const i = ids.indexOf(String(o.id));
      if (i < 0) throw new Error('Élément introuvable, rechargez l\'appli.');
      const ancien = f.getRange(i + 2, 1, 1, cols.length).getValues()[0];
      // Une colonne absente de la demande garde sa valeur (ex. le fichier Drive d'un document).
      f.getRange(i + 2, 1, 1, cols.length).setValues([cols.map((c, j) => c === 'id' || c === 'cree' || o[c] === undefined ? String(ancien[j]) : valeurCellule_(c, o[c]))]);
    } else {
      o.id = nouvelId_();
      o.cree = new Date().toISOString();
      f.appendRow(ligne_(table, o));
    }
    oublierTable_(table);
  });
  return toutLire();
}
function supprimer(table, id) {
  viderCache_();
  if (!MODIFIABLES[table]) throw new Error('Table inconnue.');
  verrou_(() => {
    const f = onglet_(table), n = f.getLastRow() - 1;
    if (n > 0) {
      const ids = f.getRange(2, 1, n, 1).getValues().map(l => String(l[0]));
      const i = ids.indexOf(String(id));
      if (i >= 0) f.deleteRow(i + 2);
    }
    oublierTable_(table);
  });
  return toutLire();
}
function majReglages(valeurs) {
  viderCache_();
  verrou_(() => {
    const f = onglet_('reglages'), n = f.getLastRow() - 1;
    const cles = n > 0 ? f.getRange(2, 1, n, 1).getValues().map(l => String(l[0])) : [];
    const ajouts = [];
    Object.keys(valeurs || {}).forEach(k => {
      if (!Object.prototype.hasOwnProperty.call(REGLAGES_DEFAUT, k)) return;
      const v = String(valeurs[k] == null ? '' : valeurs[k]).slice(0, 4000);
      const i = cles.indexOf(k);
      if (i >= 0) f.getRange(i + 2, 2).setValue(v);
      else ajouts.push([k, v]);
    });
    if (ajouts.length) f.getRange(f.getLastRow() + 1, 1, ajouts.length, 2).setValues(ajouts);
    oublierTable_('reglages');
  });
  return toutLire();
}
// Marque une échéance comme faite ; si elle se répète, la prochaine date est calculée.
function marquerFait(id) {
  const e = Object.assign({}, lireTable_('echeances').find(x => x.id === String(id)) || {});
  if (!e.id) throw new Error('Échéance introuvable.');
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

// ---------- Carnet auto ----------
function lireAuto_() {
  return lireTable_('auto').map(x => {
    let o = {};
    try { o = JSON.parse(x.json || '{}') || {}; } catch (e) { o = {}; }
    return Object.assign(o, { id: x.id, kind: x.kind, vid: x.vid || o.vid || '' });
  });
}
// Enregistre plusieurs éléments d'un coup (l'appli choisit les numéros, pour garder les liens véhicule ↔ dépenses).
function enregistrerAuto(liste) {
  viderCache_();
  verrou_(() => {
    const objets = (Array.isArray(liste) ? liste : [liste]).filter(o => o && /^[a-z]_[a-z0-9]{4,30}$/i.test(String(o.id)) && /^(veh|ent|rem)$/.test(String(o.kind)));
    if (!objets.length) throw new Error('Rien à enregistrer.');
    const lignes = lireTable_('auto'), parId = {};
    lignes.forEach((l, i) => { parId[l.id] = i; });
    const maintenant = new Date().toISOString(), nouvelles = [];
    objets.forEach(o => {
      const json = JSON.stringify(o);
      if (json.length > 5000) throw new Error('Élément trop long.');
      const ligne = { id: String(o.id), kind: String(o.kind), vid: String(o.vid || ''), json: json };
      if (parId[ligne.id] != null) { const l = lignes[parId[ligne.id]]; Object.assign(l, ligne); }
      else { ligne.cree = maintenant; nouvelles.push(ligne); }
    });
    reecrireTable_('auto', lignes.concat(nouvelles));
  });
  return toutLire();
}
function supprimerAuto(ids) {
  viderCache_();
  const liste = (Array.isArray(ids) ? ids : [ids]).map(String);
  verrou_(() => reecrireTable_('auto', lireTable_('auto').filter(l => liste.indexOf(l.id) < 0)));
  return toutLire();
}

const API_ = { toutLire: toutLire, enregistrer: enregistrer, supprimer: supprimer, majReglages: majReglages, marquerFait: marquerFait,
  enregistrerRecurrente: enregistrerRecurrente, supprimerRecurrente: supprimerRecurrente,
  enregistrerAuto: enregistrerAuto, supprimerAuto: supprimerAuto,
  ajouterDocuments: ajouterDocuments, supprimerDocument: supprimerDocument, documentLire: documentLire,
  appareils: appareils, deconnecterAppareil: deconnecterAppareil, deconnecterPartout: deconnecterPartout,
  abonnerNotifications: abonnerNotifications, desabonnerNotifications: desabonnerNotifications, notificationsAEnvoyer: notificationsAEnvoyer, retirerAbonnements: retirerAbonnements };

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
      // Connexion renouvelée toute seule (une fois par jour au plus) : 30 jours de plus à chaque utilisation.
      if (Date.now() - (JETON_EN_COURS_.cree || 0) > 86400000) rep.jeton = creerJeton_(email, JETON_EN_COURS_.num !== 'ancien' ? JETON_EN_COURS_.num : '');
    }
  } catch (err) {
    rep = { erreur: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(rep)).setMimeType(ContentService.MimeType.JSON);
}

// À lancer une fois dans l'éditeur du projet « serveur » pour donner les autorisations (fichier et Drive).
function autoriser() { DriveApp.getFolderById(DOSSIER_DOCUMENTS).getName(); return fichier_().getUrl(); }
