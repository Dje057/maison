// Met en ligne une copie séparée de l'appli Maison dans le compte Google d'une autre personne.
// Entrée : CONFIG = fichier JSON déchiffré { clasprc, secret, email, vapidPublique, vapidPrivee }, NOM = nom de la copie.
// Crée la première fois deux projets Google dans SON compte (« Maison - connexion » et « Maison - serveur »),
// puis à chaque fois y envoie le code et met à jour les adresses. L'état (identifiants des projets, sans secret)
// est gardé dans .github/copies/<nom>.json. Rien de personnel n'est affiché dans le journal.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { execSync } = require('child_process');

const NOM = String(process.env.NOM || '').replace(/[^a-z0-9-]/gi, '');
const cfg = JSON.parse(fs.readFileSync(process.env.CONFIG, 'utf8'));
const RACINE = process.cwd();
const ETAT_F = path.join(RACINE, '.github/copies', NOM + '.json');
const etat = fs.existsSync(ETAT_F) ? JSON.parse(fs.readFileSync(ETAT_F, 'utf8')) : {};
const url = id => 'https://script.google.com/macros/s/' + id + '/exec';

fs.writeFileSync(path.join(os.homedir(), '.clasprc.json'), JSON.stringify(cfg.clasprc));
function clasp(args, dir) { return execSync('clasp ' + args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
function sauver() { fs.writeFileSync(ETAT_F, JSON.stringify(etat, null, 2) + '\n'); }

const dossiers = {};
function preparer(proj) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), NOM + '-' + proj + '-'));
  dossiers[proj] = dir;
  if (!etat[proj] || !etat[proj].scriptId) {
    clasp('create --type standalone --title "Maison - ' + proj + '"', dir);
    const id = JSON.parse(fs.readFileSync(path.join(dir, '.clasp.json'), 'utf8')).scriptId;
    if (!id) throw new Error('Projet ' + proj + ' non créé.');
    etat[proj] = { scriptId: id }; sauver();
    console.log('Projet « Maison - ' + proj + ' » créé.');
  }
  fs.writeFileSync(path.join(dir, '.clasp.json'), JSON.stringify({ scriptId: etat[proj].scriptId, rootDir: '.' }));
  for (const f of fs.readdirSync(dir)) if (/\.(js|gs|json)$/.test(f) && f !== '.clasp.json') fs.rmSync(path.join(dir, f));
  fs.copyFileSync(path.join(RACINE, proj, 'appsscript.json'), path.join(dir, 'appsscript.json'));
  fs.copyFileSync(path.join(RACINE, 'Code.js'), path.join(dir, 'Code.js'));
  fs.writeFileSync(path.join(dir, 'Secret.js'), "const SECRET_JETON = '" + cfg.secret + "';\n");
  if (proj === 'serveur') fs.writeFileSync(path.join(dir, 'Serveur.js'), 'const PROJET_SERVEUR = true;\n');
}
function deployer(proj, message) {
  const dir = dossiers[proj];
  clasp('push --force', dir);
  if (etat[proj].deploymentId) { clasp('deploy -i ' + etat[proj].deploymentId + ' -d "' + message + '"', dir); return; }
  const sortie = clasp('deploy -d "' + message + '"', dir);
  const m = /AKfyc[\w-]+/.exec(sortie);
  if (!m) throw new Error('Adresse du projet ' + proj + ' introuvable après la mise en ligne.');
  etat[proj].deploymentId = m[0]; sauver();
}

(async () => {
  const message = 'GitHub : ' + String(process.env.MESSAGE || 'mise à jour').replace(/"/g, '').slice(0, 80);
  ['connexion', 'serveur'].forEach(preparer);
  // Première fois : une mise en ligne pour obtenir les adresses, puis on les écrit dans Copie.js.
  ['connexion', 'serveur'].forEach(p => { if (!etat[p].deploymentId) deployer(p, 'Installation'); });
  const copie = { comptes: [String(cfg.email).toLowerCase()], connexion: url(etat.connexion.deploymentId), serveur: url(etat.serveur.deploymentId) };
  for (const p of ['connexion', 'serveur']) {
    fs.writeFileSync(path.join(dossiers[p], 'Copie.js'), 'const COPIE_ = ' + JSON.stringify(copie) + ';\n');
    deployer(p, message);
  }
  console.log('Copie « ' + NOM + ' » à jour.');
  console.log('Lien de connexion : ' + copie.connexion);
  console.log('Lien d\'autorisation du serveur : ' + copie.serveur);
  // Clés de notification propres à la copie (ne marche qu'une fois le serveur autorisé par la personne).
  try {
    const t = Date.now(), corps = Buffer.from([copie.comptes[0], t + 600000, t, 'robot-notifications'].join('|')).toString('base64url');
    const jeton = corps + '.' + crypto.createHmac('sha256', cfg.secret).update(corps).digest('base64url');
    const r = await fetch(copie.serveur, { method: 'POST', body: JSON.stringify({ jeton, fn: 'initialiserNotifs', args: [cfg.vapidPublique, cfg.vapidPrivee] }) });
    const d = await r.json();
    console.log('Serveur de la copie : ' + (d.erreur ? 'erreur ' + d.erreur : d.connexion ? 'jeton refusé' : 'prêt' + (d.resultat && d.resultat.fait ? ' (fichier de données créé)' : '')));
  } catch (e) { console.log('Serveur de la copie : pas encore autorisé (la personne doit ouvrir le lien d\'autorisation).'); }
})().catch(e => { console.error(String(e.stderr || e.message || e).slice(0, 600)); process.exit(1); });
