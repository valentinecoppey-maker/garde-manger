# Notre garde-manger : mise en ligne pas à pas

Compte environ 30 minutes, sur un ordinateur. Tout est gratuit.
Il te faut un **compte Google** (pour Firebase) et un **compte GitHub** (pour héberger l'app).

Firebase sert de base de données partagée : c'est là que l'inventaire est stocké.
GitHub Pages sert d'hébergeur : c'est lui qui donne l'adresse web de l'app.

---

## Étape 1 – Créer le projet Firebase

1. Va sur https://console.firebase.google.com et connecte-toi avec ton compte Google.
2. Clique sur **Créer un projet** (ou « Ajouter un projet »).
3. Nom : `garde-manger` (ou ce que tu veux). Continue.
4. Google Analytics : **désactive-le**, on n'en a pas besoin. Crée le projet.

## Étape 2 – Créer la base de données

1. Dans le menu de gauche : **Créer** (Build) → **Firestore Database** → **Créer une base de données**.
2. Emplacement : choisis **europe-west6 (Zurich)**. Ce choix est définitif.
3. Choisis **Démarrer en mode production**. Crée.
4. Va dans l'onglet **Règles**, efface tout et colle ceci :

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /familles/{famille}/{document=**} {
      allow read, write: if request.auth != null && famille.size() == 12;
    }
  }
}
```

5. Clique sur **Publier**.

## Étape 3 – Activer la connexion anonyme

Elle permet à l'app de fonctionner sans que tes parents aient besoin de créer un compte.

1. Menu de gauche : **Créer** → **Authentication** → **Commencer**.
2. Onglet **Méthode de connexion** → choisis **Anonyme** → active-la → **Enregistrer**.

## Étape 4 – Récupérer la configuration

1. Clique sur la roue dentée en haut à gauche → **Paramètres du projet**.
2. En bas, dans « Vos applications », clique sur l'icône **Web** `</>`.
3. Surnom : `garde-manger`. Ne coche pas « Firebase Hosting ». Clique sur **Enregistrer l'application**.
4. Firebase affiche un bloc de code avec `const firebaseConfig = { ... }`.
   Copie uniquement les lignes entre les accolades (apiKey, authDomain, projectId…).
5. Ouvre le fichier **config.js** du dossier avec un éditeur de texte (Bloc-notes, TextEdit, VS Code…)
   et remplace les lignes `"COLLE-ICI"` par les tiennes. Enregistre.

Ce n'est pas grave que cette configuration soit visible publiquement : c'est prévu comme ça avec Firebase.
Ce qui protège vos données, ce sont les règles de l'étape 2 et le code secret de la famille.

## Étape 5 – Mettre l'app en ligne avec GitHub Pages

1. Crée un compte sur https://github.com si tu n'en as pas.
2. En haut à droite, **+** → **New repository**.
   Nom : `garde-manger`, laisse-le **Public**, puis **Create repository**.
3. Sur la page du dépôt, clique sur **uploading an existing file**.
4. Glisse **tout le contenu** du dossier `garde-manger` (les fichiers ET le dossier `vendor`).
   Clique sur **Commit changes**.
5. Va dans **Settings** → **Pages** (menu de gauche).
   Sous « Build and deployment », Source : **Deploy from a branch**, branche **main**, dossier **/ (root)** → **Save**.
6. Attends 1 à 2 minutes et recharge la page : l'adresse apparaît en haut, du genre
   `https://ton-pseudo.github.io/garde-manger/`

## Étape 6 – Installer l'app sur les téléphones

1. Ouvre l'adresse sur ton téléphone.
2. Appuie sur **Créer l'inventaire familial**. Un QR code et un code s'affichent.
3. Installe l'app :
   - **iPhone** (dans Safari) : bouton Partager → **Sur l'écran d'accueil**
   - **Android** (dans Chrome) : menu ⋮ → **Installer l'application** ou **Ajouter à l'écran d'accueil**
4. Pour tes parents : ils scannent le QR code avec l'appareil photo de leur téléphone
   (ou tu leur envoies le lien avec le bouton « Copier le lien d'invitation »), puis ils installent l'app de la même façon.
   Tu retrouves le QR code à tout moment avec le bouton en forme de personnes, en haut à droite.

À la première utilisation du scanner, le téléphone demande l'accès à la caméra : il faut accepter.

---

## Si quelque chose ne marche pas

- **« Il manque la configuration Firebase »** : config.js n'a pas été rempli, ou l'ancien fichier est encore sur GitHub.
- **« Connexion impossible »** : la connexion Anonyme n'est pas activée (étape 3).
- **« Accès refusé par la base de données »** : les règles de l'étape 2 n'ont pas été publiées.
- **La caméra ne s'ouvre pas** : vérifie que l'adresse commence par `https://` et que la caméra est autorisée pour le site dans les réglages du téléphone.
- **Un produit scanné n'est pas trouvé** : normal pour certains produits suisses. Donne-lui un nom une fois, et l'app s'en souviendra pour toute la famille.

## Modifier l'app plus tard

Si tu changes un fichier, dépose-le à nouveau sur GitHub (il remplace l'ancien).
Pour que les téléphones prennent la nouvelle version, change aussi le numéro `garde-manger-v1` en `v2` dans `sw.js`.

## Ce que contient le dossier

- `index.html` : la page de l'app (apparence)
- `app.js` : le fonctionnement (scan, liste, base de données)
- `config.js` : ta configuration Firebase, **le seul fichier à modifier**
- `sw.js` et `manifest.webmanifest` : rendent l'app installable et utilisable hors ligne
- `icon-*.png` : les icônes
- `vendor/` : le lecteur de codes-barres (ZXing) et le générateur de QR code, inclus pour fonctionner sans dépendre d'autres sites

Les noms des produits viennent d'Open Food Facts (https://world.openfoodfacts.org), une base de données libre et collaborative.
