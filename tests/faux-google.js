// Faux services Google (Sheets, Drive, propriétés…) pour tester Code.js sur l'ordinateur, sans toucher aux vraies données.
'use strict';
const crypto = require('crypto');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

function fauxGoogle(donnees, options) {
  options = options || {};
  const proprietes = Object.assign({}, options.proprietes || {});
  const fichiersDrive = Object.assign({}, options.drive || {});
  const compteur = { lectures: 0, ecritures: 0 };
  const cache = {};

  function Feuille(nom, lignes) {
    this.nom = nom;
    this.l = (lignes || []).map(r => r.slice());
  }
  Feuille.prototype = {
    getName() { return this.nom; },
    getLastRow() { for (let i = this.l.length - 1; i >= 0; i--) if (this.l[i].some(v => v !== '' && v != null)) return i + 1; return 0; },
    getLastColumn() { let m = 0; this.l.forEach(r => { for (let j = r.length - 1; j >= 0; j--) if (r[j] !== '' && r[j] != null) { m = Math.max(m, j + 1); break; } }); return m; },
    getMaxRows() { return Math.max(1000, this.l.length); },
    getRange(r, c, nr, nc) {
      if (typeof r === 'string') return new Plage(this, 1, 1, this.getMaxRows(), 26);
      return new Plage(this, r, c, nr || 1, nc || 1);
    },
    getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); },
    appendRow(v) { compteur.ecritures++; this.l.splice(this.getLastRow(), 0, v.slice()); },
    deleteRow(i) { compteur.ecritures++; this.l.splice(i - 1, 1); },
    setFrozenRows() {}
  };
  function Plage(f, r, c, nr, nc) { this.f = f; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
  Plage.prototype = {
    getValues() {
      compteur.lectures++;
      const res = [];
      for (let i = 0; i < this.nr; i++) {
        const ligne = this.f.l[this.r - 1 + i] || [];
        const out = [];
        for (let j = 0; j < this.nc; j++) { const v = ligne[this.c - 1 + j]; out.push(v == null ? '' : v); }
        res.push(out);
      }
      return res;
    },
    setValues(v) {
      compteur.ecritures++;
      if (v.length !== this.nr || v.some(x => x.length !== this.nc)) throw new Error('Taille de plage incorrecte (' + this.nr + 'x' + this.nc + ')');
      for (let i = 0; i < this.nr; i++) {
        const k = this.r - 1 + i;
        while (this.f.l.length <= k) this.f.l.push([]);
        for (let j = 0; j < this.nc; j++) this.f.l[k][this.c - 1 + j] = v[i][j];
      }
      return this;
    },
    setValue(v) { return this.setValues([[v]]); },
    clearContent() {
      compteur.ecritures++;
      for (let i = 0; i < this.nr; i++) { const l = this.f.l[this.r - 1 + i]; if (l) for (let j = 0; j < this.nc; j++) l[this.c - 1 + j] = ''; }
      return this;
    },
    setFontWeight() { return this; },
    setNumberFormat() { return this; }
  };
  const classeur = {
    feuilles: Object.keys(donnees).map(n => new Feuille(n, donnees[n])),
    getSheetByName(n) { return this.feuilles.find(f => f.nom === n) || null; },
    insertSheet(n) { const f = new Feuille(n, []); this.feuilles.push(f); return f; },
    getSheets() { return this.feuilles; },
    deleteSheet(f) { this.feuilles = this.feuilles.filter(x => x !== f); },
    getUrl() { return 'https://docs.google.com/spreadsheets/d/test'; },
    getId() { return 'test'; }
  };
  if (!proprietes.DONNEES_ID) proprietes.DONNEES_ID = 'test';

  const octetsVersB64 = b => Buffer.from(Array.from(b, x => x & 255)).toString('base64');
  const ctx = {
    console: options.console || { log() {}, error() {} },
    SpreadsheetApp: { openById() { return classeur; }, create() { return classeur; } },
    PropertiesService: { getScriptProperties() { return {
      getProperties() { return Object.assign({}, proprietes); },
      getProperty(k) { return k in proprietes ? proprietes[k] : null; },
      setProperty(k, v) { proprietes[k] = String(v); },
      deleteProperty(k) { delete proprietes[k]; }
    }; } },
    CacheService: { getScriptCache() { return {
      get(k) { return k in cache ? cache[k] : null; },
      getAll(ks) { const o = {}; ks.forEach(k => { if (k in cache) o[k] = cache[k]; }); return o; },
      put(k, v) { if (String(v).length > 100000) throw new Error('trop gros'); cache[k] = String(v); },
      putAll(o) { Object.keys(o).forEach(k => this.put(k, o[k])); },
      remove(k) { delete cache[k]; }
    }; } },
    LockService: { getScriptLock() { return { waitLock() {}, releaseLock() {} }; } },
    Session: { getActiveUser() { return { getEmail() { return options.email || 'djephx57@gmail.com'; } }; } },
    Utilities: {
      Charset: { UTF_8: 'utf8' },
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest(alg, t) { return Array.from(crypto.createHash('sha256').update(typeof t === 'string' ? Buffer.from(t, 'utf8') : Buffer.from(Array.from(t, x => x & 255))).digest()).map(x => x > 127 ? x - 256 : x); },
      getUuid() { return crypto.randomUUID(); },
      formatDate(d, tz, fmt) {
        const p = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
        const hm = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
        if (fmt === 'H') return String(Number(hm.slice(0, 2)));
        if (fmt === 'HH:mm') return hm;
        const pz = tz === 'UTC' ? new Intl.DateTimeFormat('fr-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d) : p;
        if (fmt === 'd') return String(Number(pz.slice(8, 10)));
        if (fmt === 'M') return String(Number(pz.slice(5, 7)));
        if (fmt === 'MM-dd') return pz.slice(5);
        if (fmt !== 'yyyy-MM-dd') throw new Error('format non géré');
        return pz;
      },
      base64Encode(b) { return octetsVersB64(b); },
      base64Decode(s) { return Array.from(Buffer.from(String(s), 'base64')).map(x => x > 127 ? x - 256 : x); },
      base64EncodeWebSafe(v) { const b = typeof v === 'string' ? Buffer.from(v, 'utf8') : Buffer.from(Array.from(v, x => x & 255)); return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_'); },
      base64DecodeWebSafe(s) { return Array.from(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')).map(x => x > 127 ? x - 256 : x); },
      computeHmacSha256Signature(t, k) { return Array.from(crypto.createHmac('sha256', k).update(t, 'utf8').digest()).map(x => x > 127 ? x - 256 : x); },
      newBlob(b, mime, nom) {
        const buf = Buffer.from(Array.from(b, x => x & 255));
        return { getDataAsString() { return buf.toString('utf8'); }, getBytes() { return Array.from(buf).map(x => x > 127 ? x - 256 : x); }, getContentType() { return mime || 'application/octet-stream'; }, nom: nom, buf: buf };
      }
    },
    DriveApp: {
      getFileById(id) {
        if (options.driveNonAutorise) throw new Error('Exception: You do not have permission to call DriveApp.getFileById. Required permissions: https://www.googleapis.com/auth/drive');
        const f = fichiersDrive[id]; if (!f) throw new Error('Fichier Drive introuvable ' + id);
        return { getBlob() { return ctx.Utilities.newBlob(Array.from(f.buf), f.mime, f.nom); }, setTrashed(v) { f.corbeille = v; } };
      },
      getFolderById() {
        if (options.driveNonAutorise) throw new Error('You do not have permission to call DriveApp.getFolderById');
        return { getName() { return 'Maison – documents'; }, createFile(blob) { const id = 'drive-' + crypto.randomUUID().slice(0, 8); fichiersDrive[id] = { buf: blob.buf, mime: blob.getContentType(), nom: blob.nom }; return { getId() { return id; } }; } };
      }
    },
    UrlFetchApp: { fetch(url, o) { (options.envois = options.envois || []).push({ url, o }); const c = options.codePush || 201; return { getResponseCode() { return c; }, getContentText() { return ''; } }; } },
    ContentService: { MimeType: { JSON: 'json', TEXT: 'text' }, createTextOutput(s) { return { texte: s, setMimeType() { return this; } }; } },
    HtmlService: { createHtmlOutput(h) { return { html: h, setTitle() { return this; }, addMetaTag() { return this; } }; } }
  };
  vm.createContext(ctx);
  const code = fs.readFileSync(path.join(__dirname, '..', 'Code.js'), 'utf8');
  vm.runInContext(code + '\n;const SECRET_JETON = "' + 'x'.repeat(40) + '";' + (options.serveur === false ? '' : 'const PROJET_SERVEUR = true;') +
    '\nthis.__api = { toutLire, enregistrer, supprimer, majReglages, marquerFait, enregistrerRecurrente, supprimerRecurrente, ajouterDocuments, supprimerDocument, documentLire, enregistrerAuto, supprimerAuto, doPost, doGet, creerJeton_, verifierJeton_, caseLue_, valeurCellule_, texteBilan_, resteServeur_ };', ctx);
  // Chaque appel du vrai serveur est une nouvelle exécution : on vide les caches entre deux appels.
  const api = {};
  Object.keys(ctx.__api).forEach(k => { api[k] = function () { vm.runInContext('CACHE_.ss=null;CACHE_.onglets=null;CACHE_.tables=null;CACHE_.feuilles=null;PROPS_.v=null;', ctx); return ctx.__api[k].apply(null, arguments); }; });
  return { api, classeur, proprietes, fichiersDrive, compteur, ctx, cache };
}
module.exports = { fauxGoogle };
