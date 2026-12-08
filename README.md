# Fatouro

Site vitrine de **Fatouro** — marque sénégalaise de prêt-à-porter inspirée de la mode africaine (femmes, hommes, enfants). Boutique située aux **Almadies, Dakar**.

## 🌐 Aperçu

Site vitrine statique (HTML / CSS / JavaScript), sans dépendance ni étape de build.
Il présente la marque, les collections (Femmes · Hommes · Enfants), un catalogue,
et permet de **commander directement via WhatsApp**.

| Section    | Contenu                                              |
|------------|------------------------------------------------------|
| Accueil    | Logo, slogan, appels à l'action                      |
| Collections| Femmes · Hommes · Enfants                            |
| Catalogue  | Grille de modèles avec bouton « Commander » WhatsApp |
| À propos   | Histoire de la marque                                |
| Contact    | Boutique Almadies · WhatsApp · Instagram             |

## 📁 Structure

```
.
├── index.html · femmes.html · hommes.html · enfants.html   Pages du site
├── admin.html          Espace admin (articles, photos, commandes, admins)
├── compte.html         Compte client facultatif (profil + historique des commandes)
├── css/style.css       Styles du site       ·  css/admin.css  Styles de l'admin
├── js/script.js        Site : catalogue, fiches, paiement, liens WhatsApp/Instagram
├── js/admin.js         Admin : articles, photos, commandes, admins
├── js/compte.js        Compte client : inscription, connexion, profil, commandes
├── js/db-config.js     Connexion à la base de données (Supabase)
├── supabase/schema.sql Création de la base (tables, sécurité, stockage photos)
└── assets/             Logo, logos de paiement
```

## 🛍️ Articles & espace admin

Les articles sont stockés dans une base de données **Supabase** et gérés depuis
**`admin.html`** avec un compte admin (ajout, modification, suppression, photos, suivi des commandes).
Les clients peuvent **s'ils le veulent** créer un compte (`compte.html`) ; l'achat reste possible sans compte.
👉 Mise en place pas à pas : **[GUIDE-ADMIN.md](GUIDE-ADMIN.md)**.

## ⚙️ Personnalisation

Dans **`js/script.js`** (objet `CONFIG`) : numéro **WhatsApp**, **Instagram**, **TikTok**,
paiement (voir [GUIDE-PAIEMENT.md](GUIDE-PAIEMENT.md)).

## ▶️ Lancer en local

Ouvrez simplement `index.html` dans un navigateur, ou servez le dossier :

```bash
# Python
python -m http.server 8000
# puis ouvrir http://localhost:8000
```

## 🚀 Mettre en ligne gratuitement (GitHub Pages)

1. Poussez le code sur GitHub (branche `main`).
2. Dépôt → **Settings → Pages**.
3. *Source* : **Deploy from a branch** → branche `main` / dossier `/ (root)`.
4. Le site sera publié sur `https://<votre-utilisateur>.github.io/fatouro/`.

## 📌 À compléter

- [ ] Numéro WhatsApp réel
- [ ] Identifiant Instagram réel
- [ ] Brancher la base de données et créer le compte admin (GUIDE-ADMIN.md)
- [ ] Adresse précise / horaires de la boutique
