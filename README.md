# Maison

Appli de suivi de la maison de Metz : dépenses, recettes, crédits, énergie (gaz, électricité Tempo, eau), échéances et documents PDF.

- **Écrans** : dossier `docs/`, publiés par GitHub Pages sur https://dje057.github.io/maison/
- **Serveur** : `Code.js`, envoyé dans les deux projets Google Apps Script du compte djephx57 (« Maison - connexion » et « Maison - serveur ») par le workflow `mise-en-ligne.yml`, à chaque envoi sur `main`.
- **Données** : fichier Google Sheets « Maison Metz – données » ; PDF dans le dossier Drive « Maison – documents ». Rien de personnel n'est dans ce dépôt.

## Tests

```
node tests/serveur.test.js
NODE_PATH=<dossier de playwright> node tests/ecrans.test.js
```

Les tests utilisent de faux services Google (`tests/faux-google.js`) et une copie locale des données (`tests/donnees-test.json`, jamais envoyée sur GitHub).
