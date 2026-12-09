// Échange le code d'autorisation Google (adresse « http://localhost:8888/?code=… » copiée par l'utilisateur)
// contre un accès durable pour clasp, et l'écrit au format ~/.clasprc.json (clasp 3).
// Le client OAuth est celui, public, de l'outil clasp de Google.
'use strict';
const CLIENT_ID = '1072944905499-vm2v2i5dvn0a0d2o4ca36i1vge8cvbn0.apps.googleusercontent.com';
const CLIENT_SECRET = 'v6V3fKV_zWU7iw1DrpO1rknX';
const REDIRECTION = 'http://localhost:8888';

(async () => {
  const brut = String(process.env.ADRESSE || '').trim();
  let code = brut;
  try { const u = new URL(brut); code = u.searchParams.get('code') || ''; if (u.searchParams.get('error')) throw new Error('Google a refusé : ' + u.searchParams.get('error')); } catch (e) { if (/refusé/.test(e.message)) throw e; }
  if (!code) throw new Error('Aucun code dans l\'adresse collée.');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECTION, grant_type: 'authorization_code' })
  });
  const t = await r.json();
  if (!r.ok || !t.refresh_token) throw new Error('Échange refusé par Google : ' + (t.error_description || t.error || r.status) + '. Refaites l\'autorisation (le code ne sert qu\'une fois et expire vite).');
  process.stdout.write(JSON.stringify({ tokens: { default: {
    type: 'authorized_user', client_id: CLIENT_ID, client_secret: CLIENT_SECRET,
    refresh_token: t.refresh_token, access_token: t.access_token, token_type: t.token_type || 'Bearer',
    scope: t.scope, expiry_date: Date.now() + (Number(t.expires_in) || 3600) * 1000
  } } }));
})().catch(e => { console.error(e.message); process.exit(1); });
