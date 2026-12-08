# 🔐 Espace admin Fatouro — gérer les articles et les photos

Les articles ne passent plus par Google Sheets / Excel.
Ils sont rangés dans une **vraie base de données (Supabase, gratuite)** et se gèrent
depuis la page **`admin.html`** du site, avec un **compte admin** (email + mot de passe).

Depuis l'espace admin, tu peux :
- ➕ **ajouter** un article (nom, catégorie, prix, stock, couleurs…)
- ✏️ **modifier** un article
- 🗑 **supprimer** un article (ses photos sont supprimées aussi)
- 👁 **masquer / afficher** un article sur le site, sans le supprimer
- 📷 **ajouter** des photos, **remplacer** une photo (⟳), **supprimer** une photo (🗑),
  et **changer l'ordre** (← →) : la 1ʳᵉ photo est la photo principale.

---

## Mise en place (une seule fois, ~10 minutes)

### 1. Créer la base de données
1. Va sur **[supabase.com](https://supabase.com)** → **Start your project** → connecte-toi (avec Google ou GitHub).
2. **New project** :
   - *Name* : `fatouro`
   - *Database Password* : choisis un mot de passe fort et **garde-le**.
   - *Region* : **West EU (Paris)** ou la plus proche.
3. Attends 1-2 minutes que le projet soit prêt.

### 2. Créer les tables et le stockage des photos
1. Dans le menu de gauche : **SQL Editor** → **New query**.
2. Ouvre le fichier **`supabase/schema.sql`** du projet, **copie tout**, colle-le, puis clique **Run**.
3. Tu dois voir « Success ». ✅

### 3. Brancher le site à la base
1. Menu de gauche : **Project Settings → API** (ou **Data API**).
2. Copie **Project URL** et la clé **anon public**.
3. Colle-les dans **`js/db-config.js`** :
   ```js
   url: "https://xxxxxxxx.supabase.co",
   anonKey: "eyJhbGciOi....",
   ```
   > La clé *anon public* peut être publiée sans risque : seul un compte admin peut modifier les articles.
   > ⚠️ Ne colle **jamais** la clé *service_role* (secrète) dans le site.

### 4. Régler la connexion (une seule fois)
Dans Supabase : **Authentication → Sign In / Providers → Email** :
- **désactive « Confirm email »** (les comptes utilisent un nom d'utilisateur, pas un vrai email),
- laisse **« Allow new users to sign up »** activé (nécessaire pour les comptes clients),
- clique **Save**.

### 5. Créer le compte admin (sans aucune commande SQL)
1. Ouvre **`admin.html`** → **« Pas encore de compte ? Créer un compte »**.
2. La page affiche **« Créer le compte admin »** : choisis le **nom d'utilisateur** (ex. `FATOURO`)
   et le **mot de passe**, puis **Créer le compte**.
3. ✅ Ce **premier compte devient automatiquement l'admin principal**.

👥 **Ajouter un autre admin** : la personne crée son compte sur `admin.html` (« Créer un compte »),
puis toi, dans l'espace admin, bouton **Admins** → tu tapes son nom d'utilisateur → **Ajouter**.
Pour retirer un admin : bouton **Admins** → **Retirer**.

> Une personne qui crée un compte sans être ajoutée par un admin **ne peut rien faire** :
> elle voit seulement « pas encore les droits admin ».

### 6. Publier
Envoie les modifications sur GitHub (`git push`) : le site se met à jour.

---

## Utilisation au quotidien

1. Ouvre **`https://<ton-site>/admin.html`** (sur téléphone ou ordinateur).
2. Connecte-toi avec ton nom d'utilisateur et ton mot de passe.
3. **+ Nouvel article** → remplis le formulaire → **Ajouter des photos** → **Enregistrer**.

| Champ | Effet sur le site |
|---|---|
| **Prix** vide | affiche « Sur commande » |
| **Stock** = `0` | badge « Épuisé » |
| **Stock** vide | le stock n'est pas affiché |
| **Couleurs** | pastilles cliquables (ex. `Rouge, Bleu marine, Beige`) |
| **En vente** décoché | article caché du site (mais gardé dans l'admin) |
| **Nouveauté** coché | article affiché dans « Nouveautés » sur l'accueil |

📸 Les photos sont **réduites automatiquement** avant l'envoi (plus rapide, même depuis un téléphone).
Les photos **verticales** (portrait) rendent le mieux.

Les changements apparaissent **immédiatement** sur le site (recharge la page).

---

## 👤 Comptes clients (facultatifs) et commandes

- Les clients **peuvent acheter sans compte**, comme avant.
- S'ils le souhaitent, ils créent un compte sur **`compte.html`** (bouton 👤 **Compte** en haut du site)
  avec leur **email** + mot de passe. Avantages pour eux :
  - formulaire de paiement **rempli automatiquement** (nom, email, téléphone),
  - **historique de leurs commandes** avec le statut (en attente, payée, livrée, annulée).
- Un compte client **n'a aucun droit admin** : il ne peut ni voir ni modifier les articles des autres.

### Suivre les commandes (espace admin → onglet « Commandes »)
Chaque commande confirmée par un client (avec **ou** sans compte) arrive ici :
article, couleur, prix, mode de paiement, nom, téléphone (cliquable → WhatsApp) et email.
1. Le client dit avoir payé → statut **En attente**.
2. Tu vérifies dans ton appli **Wave / Orange Money** → passe-la en **Payée**.
3. Une fois livrée → **Livrée** (ou **Annulée** si besoin).
Le client voit le statut se mettre à jour dans son compte.

> 🔑 **Client qui a oublié son mot de passe** : dans Supabase, *Authentication → Users* → clique
> sur son email → change le mot de passe, puis communique-le-lui (WhatsApp). Il pourra ensuite
> le changer lui-même dans *Mon compte*.

---

## Problèmes fréquents
- **« La base de données n'est pas encore branchée »** → étape 3 pas faite (`js/db-config.js`).
- **« Pas encore les droits admin »** → un admin doit t'ajouter (bouton **Admins**).
- **« Compte pas encore confirmé »** → étape 4 pas faite : désactive « Confirm email »,
  supprime le compte dans *Authentication → Users*, puis recrée-le sur `admin.html`.
- **Mot de passe oublié** → dans Supabase : *Authentication → Users* → clique sur le compte
  → change le mot de passe.
- ℹ️ Sur l'offre gratuite, Supabase **met en pause** un projet resté **7 jours sans aucune visite**.
  Il suffit alors de cliquer **Restore project** dans le tableau de bord Supabase.
