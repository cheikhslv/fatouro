# 💳 Le paiement sur le site Fatouro

## Comment ça se passe pour le client
1. Il ouvre un article → **Payer** → remplit ses informations (prénom, nom, email, téléphone).
   *S'il a un compte client, c'est déjà rempli.*
2. Il choisit **Wave** ou **Orange Money** et paie.
3. Il clique **« J'ai payé — envoyer ma capture sur WhatsApp »** : WhatsApp s'ouvre vers le numéro
   de la boutique avec un message déjà écrit (article, couleur, prix, nom, téléphone).
   Il joint la **capture d'écran de son paiement** et envoie.

## Ce que fait la boutique
1. La commande apparaît dans **l'espace admin → onglet Commandes**, statut **En attente**.
2. Tu reçois la capture sur WhatsApp → tu **vérifies dans ton appli Wave / Orange Money** que l'argent est arrivé.
3. Tu passes la commande en **Payée**, puis **Livrée** une fois livrée (ou **Annulée**).
   Le client qui a un compte voit le statut changer dans *Mon compte*.

> La vérification du paiement est **manuelle** : aucun email automatique n'est envoyé.

---

## Réglages (dans `js/script.js`, objet `CONFIG`)
```js
whatsapp: "221784490303",        // numéro qui reçoit les captures
paiement: {
  wave:   { lien: "https://pay.wave.com/m/XXXXXXXX/c/sn/" },
  orange: { code: "391XXXX", numero: "78 449 03 03" },
},
```
- **Wave** : lien de paiement de l'appli **Wave Business** (section « Lien de paiement »).
  Le montant de l'article est ajouté automatiquement.
- **Orange Money** : ton **code marchand** + le numéro. Tant que `code` est vide,
  le site affiche « Paiement Orange Money bientôt disponible ».
