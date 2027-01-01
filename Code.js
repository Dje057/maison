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
// Copie séparée pour une autre personne (ses propres projets Google, son tableau et son Drive) :
// GitHub ajoute alors un fichier Copie.js : const COPIE_ = { comptes: ['son adresse'], connexion: '…/exec', serveur: '…/exec' };
function copie_() { return typeof COPIE_ !== 'undefined' ? COPIE_ : null; }
function comptes_() { const c = copie_(); return c ? c.comptes.map(x => String(x).toLowerCase()) : AUTORISES; }
// Dossier Drive des documents : celui de Jérôme, ou dans une copie un dossier créé tout seul dans son Drive à elle.
function dossierDocuments_() {
  if (!copie_()) return DriveApp.getFolderById(DOSSIER_DOCUMENTS);
  const id = proprietes_().DOSSIER_ID;
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const d = DriveApp.createFolder('Maison – documents'); ecrireProp_('DOSSIER_ID', d.getId()); return d;
}
// Réglages de départ : ceux de la maison de Jérôme, ou presque vides dans une copie (chacun remplit les siens).
function reglagesDefaut_() {
  if (!copie_()) return REGLAGES_DEFAUT;
  if (CACHE_.defauts) return CACHE_.defauts;
  const r = Object.assign({}, REGLAGES_DEFAUT, { nom: '', adresse: '', prenom: '',
    creditMensualite: '', creditFin: '', creditMontant: '', creditTaux: '', creditAssurance: '', creditCapitalRestant: '', creditCapitalDate: '',
    creditAutoMensualite: '', creditAutoFin: '', lienDrive: '' });
  try { r.lienDrive = dossierDocuments_().getUrl(); } catch (e) {}
  CACHE_.defauts = r; return r;
}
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
  // Raccourci Siri simple : …/exec?plein=<clé>&texte=<phrase dictée> → réponse en texte que Siri lit.
  const prm = (e && e.parameter) || {};
  if (prm.plein) {
    let texte;
    const email = verifierJeton_(prm.plein);
    if (!email || JETON_EN_COURS_.num.indexOf(RACCOURCI_) !== 0 || JETON_EN_COURS_.num !== raccourciActuel_()) texte = 'Raccourci désactivé : recrée la clé dans l\'appli Maison, Réglages, Raccourci Siri.';
    else {
      try {
        const v = prm.texte != null ? lirePhrasePlein_(prm.texte) : { m: prm.m, l: prm.l, km: prm.km };
        texte = notePlein(v.m, v.l, v.km || 0);
      } catch (er) { texte = 'Plein non noté. ' + String((er && er.message) || er); }
    }
    return ContentService.createTextOutput(texte).setMimeType(ContentService.MimeType.TEXT);
  }
  // Automatisation Apple Pay : …/exec?achat=<clé>&m=<montant>&qui=<commerçant> (« c » est réservé par Google) → dépense notée, réponse en texte.
  if (prm.achat) {
    let texte;
    const email = verifierJeton_(prm.achat);
    if (!email || JETON_EN_COURS_.num.indexOf(RACCOURCI_) !== 0 || JETON_EN_COURS_.num !== raccourciActuel_()) texte = 'Raccourci désactivé : recrée la clé dans l\'appli Maison, Réglages, Raccourci Siri.';
    else { try { texte = noteAchat(prm.m, prm.qui != null ? prm.qui : prm.c); } catch (er) { texte = 'Paiement non noté. ' + String((er && er.message) || er); } }
    journalAchat_(texte, prm);
    return ContentService.createTextOutput(texte).setMimeType(ContentService.MimeType.TEXT);
  }
  // Bilan du soir : …/exec?bilan=<clé> → texte (dépensé aujourd'hui, reste à vivre, fin du mois, alerte éventuelle).
  if (prm.bilan) {
    let texte;
    const email = verifierJeton_(prm.bilan);
    if (!email || JETON_EN_COURS_.num.indexOf(RACCOURCI_) !== 0 || JETON_EN_COURS_.num !== raccourciActuel_()) texte = 'Raccourci désactivé : recrée la clé dans l\'appli Maison, Réglages, Raccourci Siri.';
    else { try { texte = texteBilan_(aujourdhui_()); } catch (er) { texte = 'Bilan indisponible. ' + String((er && er.message) || er); } }
    return ContentService.createTextOutput(texte).setMimeType(ContentService.MimeType.TEXT);
  }
  // Raccourci « Ajouter » : …/exec?ajout=<clé>&type=depense|recette&m=<montant>&lib=<libellé> → noté, réponse en texte.
  if (prm.ajout) {
    let texte;
    const email = verifierJeton_(prm.ajout);
    if (!email || JETON_EN_COURS_.num.indexOf(RACCOURCI_) !== 0 || JETON_EN_COURS_.num !== raccourciActuel_()) texte = 'Raccourci désactivé : recrée la clé dans l\'appli Maison, Réglages, Raccourci Siri.';
    else { try { texte = noteAjout(prm.type, prm.m, prm.lib); } catch (er) { texte = 'Rien noté. ' + String((er && er.message) || er); } }
    return ContentService.createTextOutput(texte).setMimeType(ContentService.MimeType.TEXT);
  }
  if (typeof PROJET_SERVEUR !== 'undefined') return texteHtml_('Accès refusé.');
  const email = emailGoogle_();
  // Compte d'une copie séparée arrivé ici par erreur (icône d'écran d'accueil, ancien lien) : on le renvoie vers SON appli.
  const autre = !copie_() && typeof COPIES_ !== 'undefined' ? COPIES_[email] : null;
  if (comptes_().indexOf(email) < 0 && autre) {
    const lienCopie = (ADRESSE_APPLI + '?serveur=' + encodeURIComponent(autre.serveur) + '&connexion=' + encodeURIComponent(autre.connexion)).replace(/&/g, '&amp;');
    return HtmlService.createHtmlOutput('<!DOCTYPE html><html><head><base target="_top"></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f3f5f9;font-family:-apple-system,system-ui,sans-serif;color:#1f2937"><div style="text-align:center;padding:24px">' +
      '<p style="font-size:20px;font-weight:700;margin:0 0 6px">C\'est par ici</p><p style="font-size:14px;opacity:.65;margin:0 0 24px">Ton appli Maison à toi s\'ouvre avec ce bouton.</p>' +
      '<a href="' + lienCopie + '" target="_top" style="display:inline-block;padding:16px 28px;border-radius:16px;background:#2563eb;color:#fff;font-weight:700;font-size:17px;text-decoration:none">Ouvrir mon appli Maison</a></div></body></html>')
      .setTitle('Maison').addMetaTag('viewport', 'width=device-width, initial-scale=1');
  }
  if (comptes_().indexOf(email) < 0) {
    return texteHtml_('Ce compte Google (' + (email || 'inconnu') + ') n\'est pas autorisé à ouvrir l\'appli Maison.');
  }
  // Dans une copie, l'appli apprend l'adresse de SES projets Google (gardée ensuite sur le téléphone).
  const cp = copie_(), suite = cp ? '?serveur=' + encodeURIComponent(cp.serveur) + '&connexion=' + encodeURIComponent(cp.connexion) : '';
  const url = ADRESSE_APPLI + suite + '#jeton=' + encodeURIComponent(creerJeton_(email));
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
function creerJeton_(email, numAppareil, jours) {
  const maintenant = Date.now(), num = numAppareil || Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  const corps = Utilities.base64EncodeWebSafe([email, maintenant + (jours || DUREE_JETON_JOURS) * 86400000, maintenant, num].join('|'), Utilities.Charset.UTF_8).replace(/=+$/, '');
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
  if (comptes_().indexOf(email) < 0) return '';
  // « Déconnecter tous les appareils » : les jetons créés avant cette date ne marchent plus.
  const limite = Number(proprietes_().JETONS_VALIDES_APRES || 0);
  if (limite && !(Number(p[2]) > limite)) return '';
  // Appareil déconnecté un par un depuis « Appareils connectés » : son jeton ne marche plus.
  let bloques = []; try { bloques = JSON.parse(proprietes_().APPAREILS_BLOQUES || '[]'); } catch (e) { bloques = []; }
  if (bloques.indexOf(String(p[3] || 'ancien')) >= 0) return '';
  JETON_EN_COURS_.num = String(p[3] || 'ancien');
  JETON_EN_COURS_.email = email;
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
// ---- Reste à vivre calculé par le serveur (même règles que l'appli), pour le bilan du soir et l'alerte découvert.
function moisPlus_(m, n) { let y = +m.slice(0, 4), k = +m.slice(5, 7) + n; while (k > 12) { k -= 12; y++; } while (k < 1) { k += 12; y--; } return y + '-' + ('0' + k).slice(-2); }
const MOIS_FR_ = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
function resteServeur_(jour) {
  const R = reglages_(), v = x => { const n = nombre_(x); return isFinite(n) ? n : 0; }, ok = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  let S = {}; try { S = JSON.parse(R.soldesDepart || '{}') || {}; } catch (e) { S = {}; }
  const mv = [];
  lireTable_('recettes').forEach(x => { const d = String(x.date || ''); if (!ok(d) || !v(x.montant)) return;
    const b = x.categorie === 'salaire' && +d.slice(8, 10) >= 20 ? moisPlus_(d.slice(0, 7), 1) + '-01' : d;
    mv.push({ d: b, verse: b !== d ? d : '', l: x.libelle || 'Recette', m: v(x.montant) }); });
  lireTable_('depenses').forEach(x => { if (ok(x.date) && v(x.montant)) mv.push({ d: String(x.date), l: x.libelle || 'Dépense', m: -v(x.montant) }); });
  lireAuto_().forEach(e => { if (e.kind === 'ent' && ok(e.date) && v(e.amount) > 0 && !/^Noté avec Siri/.test(e.note || '')) mv.push({ d: e.date, l: 'Voiture · ' + (e.place || e.note || 'dépense'), m: -v(e.amount) }); });
  mv.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : b.m - a.m));
  const net = m => mv.reduce((t, x) => t + (x.d.slice(0, 7) === m ? x.m : 0), 0);
  const depart = m => { const k = Object.keys(S).filter(x => x <= m && S[x] !== '' && S[x] != null).sort().pop(); if (!k) return 0; let s0 = v(S[k]); for (let x = k; x < m; x = moisPlus_(x, 1)) s0 += net(x); return s0; };
  const cur = jour.slice(0, 7), nxt = moisPlus_(cur, 1);
  // Salaire du mois prochain déjà tombé : compté tout de suite, et l'horizon passe à la fin du mois prochain.
  const avance = mv.filter(x => x.verse && x.verse <= jour && x.d.slice(0, 7) === nxt);
  let auj = depart(cur) + mv.reduce((t, x) => t + (x.d.slice(0, 7) === cur && x.d <= jour ? x.m : 0), 0) + avance.reduce((t, x) => t + x.m, 0);
  const finM = avance.length ? nxt : cur;
  const futurs = mv.filter(x => x.d > jour && x.d.slice(0, 7) <= finM && avance.indexOf(x) < 0);
  let s1 = auj; futurs.forEach(x => { s1 += x.m; x.solde = s1; });
  const depenseJour = mv.reduce((t, x) => t + (x.d === jour && x.m < 0 ? -x.m : 0), 0);
  return { auj: auj, fin: s1, finM: finM, futurs: futurs, depenseJour: depenseJour, seuil: R.seuilOrange === '' || R.seuilOrange == null ? 200 : v(R.seuilOrange), lim: Math.abs(v(R.decouvertAutorise)) };
}
const eurosFr_ = (n, cts) => (n < 0 ? '−' : '') + Math.abs(n).toFixed(cts ? 2 : 0).replace(/\B(?=(\d{3})+(?!\d))/g, ' ').replace('.', ',') + ' €';
// Premier passage sous le seuil (ou sous zéro) dans les 5 prochains jours, avec le mouvement qui le provoque.
function alerteDecouvert_(z, jour) {
  const fin = plusJours_(jour, 5);
  const x = z.futurs.find(y => y.d <= fin && y.m < 0 && y.solde < 0) || z.futurs.find(y => y.d <= fin && y.m < 0 && y.solde < z.seuil);
  if (!x || z.auj < 0 && x.solde >= z.auj) return null;
  return { rouge: x.solde < 0, texte: 'Le ' + dateFr_(x.d) + ', après ' + x.l + ' (' + eurosFr_(-x.m, true) + '), tu serais à ' + eurosFr_(x.solde) + (z.lim && x.solde < -z.lim ? ', au-delà du découvert autorisé' : '') + '.' };
}
function texteBilan_(jour) {
  const z = resteServeur_(jour), a = alerteDecouvert_(z, jour);
  return 'Aujourd\'hui : ' + (z.depenseJour ? eurosFr_(z.depenseJour, true) + ' dépensés' : 'rien dépensé') + ' · Reste à vivre : ' + eurosFr_(z.auj) + ' · Fin ' + MOIS_FR_[+z.finM.slice(5, 7) - 1] + ' : ' + eurosFr_(z.fin) + (a ? '\n' + (a.rouge ? '🚨 ' : '⚠️ ') + a.texte : '');
}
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
  // Alerte découvert : un prélèvement des 5 prochains jours fait passer sous le seuil ou sous zéro
  try { const al = alerteDecouvert_(resteServeur_(jour), jour); if (al) msgs.push({ titre: al.rouge ? '🚨 Découvert en vue' : '⚠️ Compte presque à zéro', texte: al.texte, vue: 'Solde' }); } catch (e) { console.error(e); }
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
// Copie : à l'installation, le robot range les clés de notification propres à cette copie dans l'onglet « secrets ».
function initialiserNotifs(publique, privee) {
  if (JETON_EN_COURS_.num !== ROBOT_NOTIF_) throw new Error('Réservé au robot des notifications.');
  if (secretsNotif_().vapidPrivee) return { fait: false };
  const ss = fichier_(); let f = ss.getSheetByName('secrets');
  if (!f) { f = ss.insertSheet('secrets'); f.getRange(1, 1, 1, 2).setValues([['cle', 'valeur']]); }
  f.getRange(f.getLastRow() + 1, 1, 2, 2).setNumberFormat('@').setValues([['vapidPublique', String(publique)], ['vapidPrivee', String(privee)]]);
  try { reglages_(); dossierDocuments_(); TABLES && Object.keys(TABLES).forEach(n => onglet_(n)); } catch (e) { console.error(e); }
  viderCache_();
  return { fait: true, fichier: ss.getUrl() };
}
// Copie séparée seulement : efface les prélèvements recopiés par erreur à l'installation (et leurs dépenses).
function viderPrelevementsCopie() {
  if (JETON_EN_COURS_.num !== ROBOT_NOTIF_) throw new Error('Réservé au robot.');
  if (!copie_()) throw new Error('Seulement dans une copie.');
  let n = 0, m = 0;
  verrou_(() => {
    const recs = lireTable_('recurrentes'), deps = lireTable_('depenses'), garder = deps.filter(x => !x.rec);
    n = recs.length; m = deps.length - garder.length;
    reecrireTable_('recurrentes', []); reecrireTable_('depenses', garder);
    ecrireProp_('recurrentesInit', 'fait');
  });
  viderCache_();
  return { prelevements: n, depenses: m };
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
    ss = SpreadsheetApp.create(copie_() ? 'Maison – données' : 'Maison Metz – données');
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
      const D0 = reglagesDefaut_(), l = Object.keys(D0).map(k => [k, D0[k]]);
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
        // Un montant comme 29.4 peut être pris par Google pour le 29 avril : on retrouve 29.4.
        o[c] = caseLue_(nom, c, v, o);
      });
      return o;
    }).filter(o => o[cols[0]]);
  }
  CACHE_.tables[nom] = res;
  return res;
}
// ---------- Lecture sûre d'une case du tableur ----------
// Google Sheets transforme parfois tout seul ce qu'on écrit : 29.4 devient le 29 avril, 09-11 devient le 11 septembre,
// une date peut devenir un nombre de jours (46370). On remet toujours la valeur telle que l'appli l'attend.
const COLONNES_DATE = { date: true, debut: true, fin: true, jusqua: true };
const REGLAGES_DATES = /^(debutAnnee|creditDebut|creditAutoDebut|creditCapitalDate|creditAutoCapitalDate)/;
function nombreTexte_(v) {
  if (v === null || v === undefined) return NaN;
  if (typeof v === 'number') return v;
  let t = String(v).replace(/[\s\u00a0\u202f€]/g, '').replace(/[−–]/g, '-');
  if (t === '') return NaN;
  if (t.indexOf(',') >= 0 && t.indexOf('.') >= 0) t = t.replace(/\./g, '');   // 1.234,56
  return Number(t.replace(',', '.'));
}
function dateEnNombre_(d) { return Number(Utilities.formatDate(d, 'Europe/Paris', 'd') + '.' + Utilities.formatDate(d, 'Europe/Paris', 'M')); }
function serieEnDate_(n) { return Utilities.formatDate(new Date(Math.round((n - 25569) * 86400000)), 'UTC', 'yyyy-MM-dd'); }
function caseLue_(nom, c, v, o) {
  if (NUMERIQUES[c]) {
    if (v instanceof Date) return dateEnNombre_(v);
    if (v === '' || v === null || v === undefined) return null;
    const n = nombreTexte_(v); return isFinite(n) ? n : null;
  }
  if (v instanceof Date) {
    if (nom === 'reglages' && c === 'valeur' && o && !REGLAGES_DATES.test(o.cle)) return String(dateEnNombre_(v));
    if (nom === 'reglages' && c === 'valeur' && o && /^debutAnnee/.test(o.cle)) return Utilities.formatDate(v, 'Europe/Paris', 'MM-dd');
    return Utilities.formatDate(v, 'Europe/Paris', 'yyyy-MM-dd');
  }
  if (typeof v === 'number' && COLONNES_DATE[c] && v > 20000 && v < 80000) return serieEnDate_(v);
  return String(v == null ? '' : v);
}
function oublierTable_(nom) { if (CACHE_.tables) delete CACHE_.tables[nom]; }
function ligne_(nom, o) { return TABLES[nom].map(c => valeurCellule_(c, o[c])); }
function ajouterLignes_(nom, lignes) {
  if (!lignes.length) return;
  const f = onglet_(nom);
  f.getRange(f.getLastRow() + 1, 1, lignes.length, TABLES[nom].length).setNumberFormat('@').setValues(lignes);
  oublierTable_(nom);
}
// Réécrit toute la table (utilisé pour supprimer plusieurs lignes d'un coup).
function reecrireTable_(nom, objets) {
  const f = onglet_(nom), cols = TABLES[nom], n = f.getLastRow() - 1;
  if (n > 0) f.getRange(2, 1, n, cols.length).clearContent();
  if (objets.length) f.getRange(2, 1, objets.length, cols.length).setNumberFormat('@').setValues(objets.map(o => ligne_(nom, o)));
  oublierTable_(nom);
}
function valeurCellule_(col, v) {
  if (v === null || v === undefined) return '';
  if (NUMERIQUES[col]) { const n = nombreTexte_(v); return isFinite(n) ? String(n) : ''; }
  return String(v).slice(0, col === 'json' ? 5000 : 500);
}
function reglages_() {
  const D0 = reglagesDefaut_(), r = Object.assign({}, D0);
  lireTable_('reglages').forEach(x => { if (x.valeur !== '' || !(x.cle in D0)) r[x.cle] = x.valeur; });
  // Dates de début d'année (MM-JJ) que Google aurait transformées en date ou en nombre : remises au bon format.
  ['debutAnneeGaz', 'debutAnneeElec', 'debutAnneeEau'].forEach(k => {
    const v = String(r[k] || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) r[k] = v.slice(5);
    else if (/^\d{1,2}\.\d{1,2}$/.test(v)) { const [a, b] = v.split('.'); r[k] = ('0' + a).slice(-2) + '-' + (b.length === 1 ? b + '0' : b); }
    if (!/^\d{2}-\d{2}$/.test(r[k])) r[k] = D0[k];
  });
  // Les prix qui avaient été mis par erreur avant le 09/12/2026 sont corrigés.
  if (r.prixEau === '4.34') r.prixEau = D0.prixEau;
  return r;
}
function nouvelId_() { return Utilities.getUuid().slice(0, 13); }
function aujourdhui_() { return Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd'); }
function verrou_(fn) {
  const v = LockService.getScriptLock();
  v.waitLock(25000);
  try { return fn(); } finally { v.releaseLock(); }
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
  // Copie séparée : aucun prélèvement de départ (ceux-ci sont ceux de Jérôme), chacun ajoute les siens.
  if (copie_()) { ecrireProp_('recurrentesInit', 'fait'); return; }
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
  if (p.entretienJour === jour && p.recurrentesInit) return;
  verrou_(() => {
    PROPS_.v = null;
    const q = proprietes_();
    if (q.entretienJour === jour) return;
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
    const dossier = dossierDocuments_(), maintenant = new Date().toISOString(), lignes = [];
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

// Date de dernière modification du fichier Google (par l'appli, par Claude ou à la main) :
// si elle a changé depuis la copie rapide, on relit tout de suite.
function modifFichier_() { try { return DriveApp.getFileById(fichier_().getId()).getLastUpdated().getTime(); } catch (e) { return 0; } }
function toutLire(forcer) {
  const jour = aujourdhui_(), p = proprietes_();
  if (!forcer && p.entretienJour === jour) {
    const c = lireCache_();
    if (c && c.jour === jour) { const m = modifFichier_(); if (!m || (c.modif && c.modif >= m)) return c; }
  }
  entretienQuotidien_();
  const modif = modifFichier_();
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
    vapid: copie_() ? (secretsNotif_().vapidPublique || '') : '',
    serveur: 2,
    jour: jour,
    modif: modif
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
      f.getRange(i + 2, 1, 1, cols.length).setNumberFormat('@').setValues([cols.map((c, j) => c === 'id' || c === 'cree' || o[c] === undefined ? String(caseLue_(table, c, ancien[j]) == null ? '' : caseLue_(table, c, ancien[j])) : valeurCellule_(c, o[c]))]);
    } else {
      o.id = nouvelId_();
      o.cree = new Date().toISOString();
      f.getRange(f.getLastRow() + 1, 1, 1, cols.length).setNumberFormat('@').setValues([ligne_(table, o)]);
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
      if (i >= 0) f.getRange(i + 2, 2).setNumberFormat('@').setValue(v);   // en texte : Google ne transforme plus 09-11 en date
      else ajouts.push([k, v]);
    });
    if (ajouts.length) f.getRange(f.getLastRow() + 1, 1, ajouts.length, 2).setNumberFormat('@').setValues(ajouts);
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

// ---------- Raccourci Siri « Plein d'essence » ----------
// La clé du raccourci ne sert QU'À noter un plein. Une seule clé valable à la fois ; on peut la désactiver dans Réglages.
const RACCOURCI_ = 'robot-siri-';
function raccourciActuel_() { return String(proprietes_().RACCOURCI_SIRI || ''); }
function cleRaccourci() {
  if (/^robot-/.test(JETON_EN_COURS_.num)) throw new Error('Réservé à l\'appli.');
  const num = RACCOURCI_ + Utilities.getUuid().replace(/-/g, '').slice(0, 10);
  verrou_(() => { PROPS_.v = null; ecrireProp_('RACCOURCI_SIRI', num); });
  return { cle: creerJeton_(JETON_EN_COURS_.email, num, 3650), actif: true };
}
function arreterRaccourci() {
  if (/^robot-/.test(JETON_EN_COURS_.num)) throw new Error('Réservé à l\'appli.');
  verrou_(() => { PROPS_.v = null; ecrireProp_('RACCOURCI_SIRI', ''); });
  return { actif: false };
}
function etatRaccourci() { return { actif: !!raccourciActuel_() }; }
function nombre_(v) { const n = Number(String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.').replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : NaN; }
// « 100 euros 50 litres 123 000 km » (dans n'importe quel ordre) ; sans unités : euros, litres, km dans cet ordre.
function lirePhrasePlein_(phrase) {
  const t = String(phrase || '').toLowerCase().replace(/(\d),(\d)/g, '$1.$2').replace(/[\u00a0\u202f]/g, ' ');
  const o = {}, re = /(\d+(?:[ .]\d{3})*(?:\.\d+)?)\s*(€|euros?|litres?|l\b|km|kilom\S*)?/g;
  const libres = []; let x;
  while ((x = re.exec(t))) {
    const n = Number(x[1].replace(/[ ](?=\d{3}\b)/g, '').replace(/\.(?=\d{3}\b)(?!\d{3}\.)/g, x[2] && /^(km|kilom)/.test(x[2]) ? '' : '.'));
    const u = x[2] || '';
    if (/^(€|euro)/.test(u)) o.m = n; else if (/^l/.test(u)) o.l = n; else if (/^(km|kilom)/.test(u)) o.km = n; else libres.push(n);
  }
  ['m', 'l', 'km'].forEach(k => { if (o[k] == null && libres.length) o[k] = libres.shift(); });
  if (o.m == null || o.l == null) throw new Error('Je n\'ai pas compris. Dis par exemple : 100 euros 50 litres.');
  return o;
}
// Catégorie devinée d'après le nom du commerçant (Apple Pay).
const CATEGORIES_COMMERCANT_ = [
  ['courses', /carrefour|leclerc|lidl|aldi|auchan|intermarch|super ?u\b|hyper ?u\b|syst[eè]me ?u|casino|monoprix|franprix|cora\b|match\b|netto|leader ?price|grand ?frais|picard|biocoop|norma\b/],
  ['carburant', /total|esso|shell|\bbp\b|avia\b|dyneff|\bstation|carbur|essence|gazole/],
  ['repas', /mc ?do|burger|kfc|quick\b|restau|resto\b|pizz|sushi|kebab|boulang|caf[eé]\b|starbucks|subway|domino|brasserie|bistro|uber ?eats|deliveroo/],
  ['abonnement', /netflix|disney|spotify|deezer|canal|amazon prime|apple\.com|icloud|youtube/]
];
function categorieCommercant_(nom) {
  const t = String(nom || '').toLowerCase();
  for (let i = 0; i < CATEGORIES_COMMERCANT_.length; i++) if (CATEGORIES_COMMERCANT_[i][1].test(t)) return CATEGORIES_COMMERCANT_[i][0];
  return 'autre';
}
const NOMS_CATEGORIES_ = { courses: 'Courses', carburant: 'Carburant', repas: 'Repas', abonnement: 'Abonnements', autre: 'Autres' };
// Petit journal privé des 15 derniers appels de l'automatisation Apple Pay (pour comprendre une panne).
function journalAchat_(texte, prm) {
  try {
    const p = PropertiesService.getScriptProperties();
    const j = JSON.parse(p.getProperty('JOURNAL_ACHATS') || '[]');
    j.unshift({ quand: new Date().toISOString(), m: String(prm.m == null ? '(vide)' : prm.m).slice(0, 30), resultat: String(texte).slice(0, 160) });
    p.setProperty('JOURNAL_ACHATS', JSON.stringify(j.slice(0, 15)));
  } catch (e) {}
}
function lireJournalAchats() { return JSON.parse(PropertiesService.getScriptProperties().getProperty('JOURNAL_ACHATS') || '[]'); }
// Montant envoyé par l'iPhone : « 8,95 € », « €8.95 », « EUR 8,95 », « 1 234,56 € »… on garde le nombre.
function montantAchat_(v) {
  let n = nombreTexte_(v);
  if (isFinite(n)) return n;
  const t = String(v == null ? '' : v).replace(/[\s\u00a0\u202f]/g, '').match(/-?\d+(?:[.,]\d{3})*(?:[.,]\d{1,2})?/);
  return t ? nombreTexte_(t[0].replace(/[.,](?=\d{3}(\D|$))/g, '')) : NaN;
}
function noteAchat(montant, commercant) {
  const m = Math.round(Math.abs(montantAchat_(montant)) * 100) / 100;
  if (!(m > 0 && m < 10000)) throw new Error('Montant non compris : ' + montant);
  const nom = String(commercant || '').trim().slice(0, 80) || 'Paiement Apple Pay';
  // Même paiement reçu deux fois en 2 minutes (double déclenchement) : on ne le note qu'une fois.
  const cache = CacheService.getScriptCache(), cle = 'achat_' + Utilities.base64EncodeWebSafe(nom + '|' + m).slice(0, 200);
  if (cache.get(cle)) return 'Déjà noté : ' + String(m.toFixed(2)).replace('.', ',') + ' € · ' + nom + '.';
  const cat = categorieCommercant_(nom);
  viderCache_();
  verrou_(() => {
    const o = { id: nouvelId_(), date: aujourdhui_(), categorie: cat, libelle: nom, montant: m, note: 'Apple Pay', cree: new Date().toISOString() };
    ajouterLignes_('depenses', [ligne_('depenses', o)]);
  });
  cache.put(cle, '1', 120);
  return 'Dépense notée : ' + String(m.toFixed(2)).replace('.', ',') + ' € · ' + nom + ' (' + NOMS_CATEGORIES_[cat] + ').';
}
// Dépense ou recette notée depuis le raccourci « Ajouter » (sans ouvrir l'appli). Catégorie devinée d'après le libellé.
const NOMS_RECETTES_ = { salaire: 'Salaire', remboursement: 'Remboursements', prime: 'Primes', allocations: 'Allocations / CAF', vente: 'Ventes', autre: 'Autres' };
function noteAjout(type, montant, libelle) {
  const recette = /^r/i.test(String(type || '').trim());
  const m = Math.round(Math.abs(montantAchat_(montant)) * 100) / 100;
  if (!(m > 0 && m < 100000)) throw new Error('Montant non compris : ' + montant);
  const lib = String(libelle || '').trim().slice(0, 80) || (recette ? 'Recette' : 'Dépense');
  const t = lib.toLowerCase();
  const cat = recette
    ? (/salaire|paie\b|paye\b/.test(t) ? 'salaire' : /remb|rembours/.test(t) ? 'remboursement' : /prime|bonus|13e/.test(t) ? 'prime' : /caf\b|alloc/.test(t) ? 'allocations' : /vente|vinted|leboncoin|bon ?coin/.test(t) ? 'vente' : 'autre')
    : categorieCommercant_(lib);
  const table = recette ? 'recettes' : 'depenses';
  const cache = CacheService.getScriptCache(), cle = 'ajout_' + Utilities.base64EncodeWebSafe(table + '|' + lib + '|' + m).slice(0, 200);
  const euros = String(m.toFixed(2)).replace('.', ',') + ' €';
  if (cache.get(cle)) return 'Déjà noté : ' + euros + ' · ' + lib + '.';
  viderCache_();
  verrou_(() => {
    const o = { id: nouvelId_(), date: aujourdhui_(), categorie: cat, libelle: lib, montant: m, note: 'Raccourci', cree: new Date().toISOString() };
    ajouterLignes_(table, [ligne_(table, o)]);
  });
  cache.put(cle, '1', 120);
  return (recette ? 'Recette notée : +' : 'Dépense notée : ') + euros + ' · ' + lib + ' (' + (recette ? NOMS_RECETTES_[cat] : NOMS_CATEGORIES_[cat] || 'Autres') + ').';
}
function notePlein(montant, litres, km, prixLitre) {
  const m = Math.round(nombre_(montant) * 100) / 100, l = Math.round(nombre_(litres) * 100) / 100, k = Math.round(nombre_(km)), pl = Math.round(nombre_(prixLitre) * 1000) / 1000;
  if (!(m > 0 && m < 1000)) throw new Error('Montant non compris : ' + montant);
  if (!(l > 0 && l < 200)) throw new Error('Litres non compris : ' + litres);
  const jour = aujourdhui_(), prix = pl > 0 && pl < 10 ? pl : m / l;
  const txt = n => String(n).replace('.', ',');
  viderCache_();
  let nomVeh = 'voiture';
  verrou_(() => {
    const lignes = lireTable_('auto');
    const veh = lignes.filter(x => x.kind === 'veh').map(x => { try { return JSON.parse(x.json || '{}'); } catch (e) { return {}; } }).filter(v => v.id)
      .sort((a, b) => String(a.name).localeCompare(String(b.name)))[0];
    if (veh) {
      nomVeh = veh.name || nomVeh;
      const id = 'e_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), maintenant = new Date().toISOString();
      const ent = { id: id, kind: 'ent', vid: veh.id, date: jour, cat: 'fuel', amount: m, liters: l, price: Math.round(prix * 1000) / 1000, km: k > 0 ? k : '', place: '', note: 'Noté avec Siri', done: [] };
      const nouvelles = [{ id: id, kind: 'ent', vid: veh.id, json: JSON.stringify(ent), cree: maintenant }];
      if (k > Number(veh.km || 0)) lignes.forEach(x => { if (x.id === veh.id) x.json = JSON.stringify(Object.assign({}, veh, { km: k })); });
      reecrireTable_('auto', lignes.concat(nouvelles));
    }
    const o = { id: nouvelId_(), date: jour, categorie: 'carburant', libelle: 'Plein ' + nomVeh + ' · ' + txt(l) + ' L', montant: m,
      note: 'Noté avec Siri · ' + txt(prix.toFixed(3)) + ' €/L' + (k > 0 ? ' · ' + k + ' km' : ''), cree: new Date().toISOString() };
    ajouterLignes_('depenses', [ligne_('depenses', o)]);
    oublierTable_('depenses');
  });
  return 'Plein noté : ' + txt(m.toFixed(2)) + ' € pour ' + txt(l) + ' L (' + txt(prix.toFixed(3)) + ' €/L)' + (k > 0 ? ', ' + k + ' km' : '') + '.';
}

const API_ = { viderPrelevementsCopie: viderPrelevementsCopie, initialiserNotifs: initialiserNotifs, lireJournalAchats: lireJournalAchats, toutLire: toutLire, enregistrer: enregistrer, supprimer: supprimer, majReglages: majReglages, marquerFait: marquerFait,
  enregistrerRecurrente: enregistrerRecurrente, supprimerRecurrente: supprimerRecurrente,
  enregistrerAuto: enregistrerAuto, supprimerAuto: supprimerAuto,
  ajouterDocuments: ajouterDocuments, supprimerDocument: supprimerDocument, documentLire: documentLire,
  appareils: appareils, deconnecterAppareil: deconnecterAppareil, deconnecterPartout: deconnecterPartout,
  abonnerNotifications: abonnerNotifications, desabonnerNotifications: desabonnerNotifications, notificationsAEnvoyer: notificationsAEnvoyer, retirerAbonnements: retirerAbonnements,
  cleRaccourci: cleRaccourci, arreterRaccourci: arreterRaccourci, etatRaccourci: etatRaccourci, notePlein: notePlein };

function doPost(e) {
  let rep;
  try {
    const q = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const email = verifierJeton_(q.jeton);
    if (!email) rep = { connexion: true };
    else {
      const fn = String(q.fn || '');
      if (!Object.prototype.hasOwnProperty.call(API_, fn)) throw new Error('Fonction inconnue.');
      // Clé du raccourci Siri : seulement « notePlein », et seulement la clé en cours (une ancienne clé ne marche plus).
      // Réponse en texte simple, pour que Siri la lise telle quelle.
      if (JETON_EN_COURS_.num.indexOf(RACCOURCI_) === 0) {
        let texte;
        if (fn !== 'notePlein' || JETON_EN_COURS_.num !== raccourciActuel_()) texte = 'Raccourci désactivé : recrée-le dans l\'appli Maison, Réglages, Raccourci Siri.';
        else { try { texte = notePlein.apply(null, Array.isArray(q.args) ? q.args : []); } catch (er) { texte = 'Plein non noté. ' + String((er && er.message) || er); } }
        return ContentService.createTextOutput(texte).setMimeType(ContentService.MimeType.TEXT);
      }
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
function autoriser() { dossierDocuments_().getName(); return fichier_().getUrl(); }
