<p align="center">
  <img src="public/icons/icon-192.png" width="96" height="96" alt="Logo Tossy">
</p>

<h1 align="center">Tossy</h1>

<p align="center">
  Envoie n'importe quel fichier, texte ou lien d'un appareil à l'autre — téléphone, PC perso, PC du boulot — en deux gestes.
</p>

---

## Sommaire

- [Pourquoi Tossy ?](#pourquoi-tossy-)
- [Fonctionnalités](#fonctionnalités)
- [Utilisation](#utilisation)
- [Comment ça marche](#comment-ça-marche)
- [Appli Android](#appli-android)
- [Appli Windows](#appli-windows)
- [Déployer sur Coolify](#déployer-sur-coolify)
- [Autres déploiements](#autres-déploiements)
- [Configuration](#configuration)
- [Développement en local](#développement-en-local)
- [Structure du projet](#structure-du-projet)
- [Sécurité](#sécurité)
- [Limites et pistes](#limites-et-pistes)

## Pourquoi Tossy ?

Faire passer un fichier de son téléphone à son PC, c'est souvent pénible : mail pour les petits fichiers, cloud pour les gros, appli qui n'existe pas sur le PC du travail… Tossy règle ça :

- **une seule appli web**, qui marche dans n'importe quel navigateur (rien à installer au travail) et s'installe comme une vraie appli sur Android et sur PC ;
- **le chemin le plus rapide, choisi tout seul** : en local quand on est sur le même réseau, à travers Internet sinon ;
- **dans le menu « Partager » d'Android** : Partager → Tossy, et c'est parti ;
- **privé** : ton Tossy est protégé par des comptes. Personne ne peut l'utiliser sans y avoir été invité.

## Fonctionnalités

| | |
|---|---|
| ⚡ **Même réseau** | Transfert direct d'appareil à appareil, sans passer par Internet. |
| 🌐 **Réseaux différents** | Connexion directe à travers Internet quand c'est possible, sinon passage par le serveur. |
| 📦 **Appareil éteint** | Le fichier attend sur le serveur (24 h par défaut) et arrive dès que Tossy est rouvert. |
| 📱 **Menu Partager Android** | Tossy apparaît dans le menu Partager de toutes les applis une fois installé. |
| 🖱️ **Sur PC** | Glisser-déposer, Ctrl+V, ou boutons « Fichiers » / « Texte ». |
| 🪟 **Appli Windows** | Tossy reste dans la zone de notification, reçoit en arrière-plan dans le dossier de ton choix, et apparaît dans *clic droit → Envoyer vers*. |
| 📋 **Textes et liens** | Copiés automatiquement dans le presse-papiers à l'arrivée. |
| 🔐 **Comptes privés** | Pas d'inscription publique : le premier compte (admin) est créé avec un code affiché dans les logs du serveur ; l'admin crée ensuite les autres comptes ou envoie une invitation. Chaque compte ne voit que ses propres appareils. |
| 👀 **Aperçu** | Images, musique, vidéos, PDF et textes reçus se regardent ou s'écoutent directement dans l'activité. |
| 🔁 **Repartager** | Un fichier reçu se renvoie en un geste vers un autre de tes appareils. |
| 🕒 **Activité gardée** | La liste et les fichiers reçus restent après un rechargement, puis s'effacent au bout de la durée choisie par l'admin (1 h à 30 jours). |
| 🧩 **Crafty** | Un fichier reçu (PDF, Word, tableur…) s'ouvre en un geste dans [Crafty](#ouvrir-dans-crafty), dans l'application qui convient. |
| 📷 **Ajout d'appareil sans mot de passe** | Un appareil déjà connecté affiche un QR code : on le scanne avec l'autre, et il est connecté au compte. |
| 🌍 **Français et anglais** | La langue suit celle du navigateur (anglais si ce n'est pas le français) ; on peut la choisir dans les réglages. |
| 📁 **Tous les fichiers** | Aucun type interdit, pas de limite de taille en direct (4 Go par défaut via le serveur). |

## Utilisation

### 1. Créer ton compte (une seule fois)

À la toute première ouverture, Tossy demande un **code de configuration**. Il est affiché dans les **logs du serveur** (dans Coolify : ta ressource → *Logs*), par exemple :

```
   Code de première configuration : ABCD-EF12
```

Saisis-le avec l'identifiant et le mot de passe de ton choix : c'est le compte **administrateur**. Une fois ce compte créé, plus personne ne peut s'inscrire sans invitation. Le code change à chaque redémarrage tant qu'aucun compte n'existe.

### 2. Ajouter tes appareils

Sur chaque autre appareil (téléphone, PC du boulot…), ouvre ton Tossy et :

- **connecte-toi** avec ton identifiant et ton mot de passe ;
- **ou, plus simple**, sur un appareil déjà connecté, touche **« Ajouter un appareil »** et scanne le QR code avec l'autre. Il est connecté à ton compte sans taper de mot de passe. Le code à 6 caractères sous le QR code fonctionne aussi : *« Utiliser un code d'appareil »* sur l'écran de connexion.

Chaque appareil reste connecté (environ un an sans s'en servir avant de devoir se reconnecter).

### 3. Ajouter quelqu'un (facultatif)

Dans ⚙️ Réglages → *Admin* (visible seulement par l'administrateur) :

- **« Créer un compte »** : un compte permanent, avec l'identifiant et le mot de passe que tu choisis (bouton *Générer* pour un mot de passe au hasard). Donne-les à la personne, elle pourra changer de mot de passe ensuite.
- **« Inviter par lien »** : un lien à usage unique, valable 7 jours ; la personne choisit elle-même son identifiant et son mot de passe.

Chaque personne ne voit que ses appareils. Au même endroit, l'administrateur peut donner un **nouveau mot de passe** à un compte (mot de passe oublié) ou le **supprimer**.

### 4. Installer Tossy sur Android (pour le menu Partager)

Deux possibilités :

- **L'appli Android** (recommandé) : voir [Appli Android](#appli-android).
- **L'appli web** : dans Chrome, ouvre Tossy puis touche **« Installer »** en haut de la page (ou menu ⋮ → *Ajouter à l'écran d'accueil* → *Installer*).

Dans les deux cas, Tossy apparaît dans le menu **Partager** de toutes les applis. N'installe pas les deux, sinon Tossy apparaît deux fois dans ce menu.

### 5. Envoyer

- **Depuis Android** : dans n'importe quelle appli, **Partager → Tossy**. Avec un seul autre appareil, l'envoi part directement. Sinon, Tossy demande vers lequel.
- **Depuis un PC** : glisse les fichiers dans la fenêtre, colle-les avec **Ctrl+V**, ou clique **« Envoyer un fichier »** / **« Texte »** sur l'appareil de destination.

Le badge sur chaque envoi indique le chemin utilisé : **⚡ Réseau local**, **Direct** (à travers Internet) ou **Via le serveur**.

### 6. Recevoir

Les fichiers sont **enregistrés automatiquement** dans le dossier Téléchargements (désactivable dans ⚙️ Réglages). Un texte reçu est copié dans le presse-papiers. Si Tossy était fermé, les fichiers en attente arrivent à la prochaine ouverture.

Dans l'**Activité**, chaque fichier reçu a ses boutons : *Enregistrer*, *Aperçu* (image, vidéo, PDF, texte ; la musique se lit sur place), *Ouvrir*, *Repartager* vers un autre appareil, *Partager* vers une autre appli (navigateurs qui le permettent) et *Crafty* si c'est configuré. Sur téléphone, seul le premier bouton garde son libellé : les autres sont des icônes.

L'activité est gardée sur l'appareil (fichiers compris, jusqu'à 512 Mo chacun) : elle reste après un rechargement et s'efface au bout de la durée réglée par l'administrateur (1 jour par défaut). *Tout effacer* la vide tout de suite ; se déconnecter aussi.

### Réglages (⚙️)

Rangés en onglets :

- **Général** : nom de l'appareil, enregistrement automatique, notifications, thème (clair par défaut, sombre ou celui de l'appareil), langue (et, dans les applis Android et Windows, l'adresse du serveur ; dans l'appli Windows, le dossier de réception et le lancement au démarrage).
- **Appareils** : tous les appareils du compte. **Retirer** un appareil (téléphone perdu, PC qu'on ne veut plus) le déconnecte aussitôt du compte.
- **Compte** : changer de mot de passe, se déconnecter.
- **Admin** (administrateur) : comptes (création, invitation, nouveau mot de passe, suppression), durée de l'activité, Crafty.

### Ouvrir dans Crafty

Crafty est une appli à héberger soi-même qui sert les applications web Craft (PdfCraft, WordCraft, GridCraft…). Pour que les fichiers reçus dans Tossy s'y ouvrent :

1. Dans ⚙️ Réglages → *Admin* → *Crafty*, saisis l'adresse de ton Crafty et les types de fichiers concernés (par défaut : pdf, docx, doc, odt, rtf, txt, md, xlsx, xls, ods, csv, tsv, pptx, dxf, dwg, psd).
2. Un bouton **Crafty** apparaît sur ces fichiers. Il ouvre la page `/import` de Crafty dans une nouvelle fenêtre (connexion à Crafty demandée la première fois), qui reçoit le fichier, demande confirmation, l'enregistre dans le dossier **Reçus** et l'ouvre dans la bonne application.

Il faut une version de Crafty qui a la page `/import`. Le fichier passe directement d'une fenêtre à l'autre dans le navigateur (`postMessage`) : il ne transite pas par le serveur Tossy. Les fenêtres doivent être autorisées pour le site Tossy.

## Comment ça marche

```
   Téléphone                                          PC
       │   1. se trouvent et s'authentifient           │
       └────────────►  Serveur Tossy  ◄────────────────┘
       │                                               │
       │   2. transfert direct, chiffré (WebRTC)       │
       └───────────────────────────────────────────────┘
       │                                               │
       │   3. si le direct échoue ou si l'autre        │
       │      appareil est fermé : dépôt sur le        │
       └──────────────► serveur ──────────────────────►┘
```

1. Chaque appareil reste connecté au serveur (WebSocket), avec la session de son compte. Le serveur sait quels appareils appartiennent à quel compte et lesquels sont en ligne. Un appareil ne peut échanger qu'avec les appareils de son propre compte.
2. Pour un envoi, les deux appareils négocient une connexion **WebRTC** par l'intermédiaire du serveur, puis les données circulent **directement** de l'un à l'autre, chiffrées (DTLS). Sur le même Wi-Fi, elles restent dans le réseau local.
3. Si la connexion directe n'aboutit pas en 10 secondes (réseau d'entreprise strict…) ou si le destinataire est hors ligne, le fichier est **déposé sur le serveur**. Il est supprimé dès qu'il a été récupéré, ou au bout de 24 h.

Le serveur ne voit donc passer **que** les fichiers relayés, jamais les transferts directs.

## Appli Android

Le dossier [`android/`](android) contient une appli Android native (Kotlin). Elle affiche l'interface de ton serveur Tossy, la même que dans le navigateur, et ajoute ce qu'un site ne peut pas faire seul :

- **Partager → Tossy** depuis n'importe quelle appli, pour des fichiers, des liens ou du texte ;
- **enregistrement des fichiers reçus** dans *Téléchargements/Tossy* ;
- **notifications** quand quelque chose arrive pendant que l'appli est en arrière-plan ;
- le **nom du téléphone** est repris automatiquement.

Ses écrans à elle (adresse du serveur, erreurs de connexion) sont en français sur un téléphone en français, en anglais sinon ; depuis Android 13, la langue de l'appli se choisit aussi dans les réglages du téléphone (*Applis → Tossy → Langue*).

Au premier lancement, l'appli demande l'**adresse de ton serveur** (par exemple `tossy.example.com`). Aucune adresse n'est inscrite dans le code : la même appli fonctionne avec n'importe quel serveur Tossy. L'adresse se change ensuite dans ⚙️ Réglages → *Général* → *Appli Android*.

### Télécharger l'APK

L'APK prêt à installer est dans la [dernière version publiée](../../releases/latest), rubrique *Assets*. Il faut Android 10 ou plus récent.

### Installer sur le téléphone

Ouvre l'APK sur le téléphone. Android demande d'autoriser l'installation depuis cette source (Chrome, Fichiers…) : accepte pour cette fois. Ou, avec le téléphone branché en mode débogage USB : `adb install Tossy-0.1.0.apk`.

Si tu avais installé l'appli web (via Chrome), désinstalle-la pour ne pas avoir deux Tossy dans le menu Partager.

### Compiler l'APK soi-même

Il faut Android Studio, ou le SDK Android avec un JDK 17 ou plus récent.

```powershell
cd android
.\gradlew.bat assembleRelease
```

L'APK est créé dans `android/app/build/outputs/apk/release/app-release.apk` (environ 350 Ko). Il est signé avec la clé de débogage d'Android Studio : parfait pour l'installer toi-même, mais pas pour le Play Store.

## Appli Windows

Le dossier [`windows/`](windows) contient une petite appli Windows (C#, .NET Framework 4.8 et WebView2, déjà présents sur Windows 10 et 11). Comme l'appli Android, elle affiche l'interface de ton serveur Tossy et ajoute ce qu'un onglet ne sait pas faire :

- **en arrière-plan** : Tossy vit dans la zone de notification (en bas à droite) et se lance à l'ouverture de la session. Même fenêtre fermée, il reçoit ;
- **réception automatique** : les fichiers reçus arrivent directement dans un dossier (*Téléchargements\Tossy* par défaut), sans boîte de dialogue ; les textes et liens vont dans le presse-papiers ;
- **petite fenêtre** : un clic sur l'icône ouvre Tossy au-dessus de la barre des tâches. On y glisse des fichiers sur l'appareil de destination, ou on clique *Envoyer un fichier*. La fenêtre reste au premier plan pour qu'on puisse y glisser des fichiers depuis l'Explorateur ; la croix ou Échap la cachent ;
- **clic droit → Envoyer vers → Tossy** sur n'importe quel fichier de l'Explorateur ;
- **notifications Windows** à l'arrivée d'un fichier ; un clic ouvre l'Explorateur sur le fichier ;
- *Ouvrir* dans l'activité ouvre le fichier reçu avec l'appli de Windows qui convient.

Le menu de l'icône (clic droit) permet d'ouvrir le dossier de réception, d'en changer, de choisir le lancement au démarrage, de changer de serveur et de quitter. Les mêmes réglages sont dans ⚙️ Réglages → *Général*.

### Télécharger l'exe

L'exe prêt à lancer est dans les [versions publiées](../../releases?q=windows), celles nommées *Tossy pour Windows*, rubrique *Assets*. Il faut Windows 10 ou plus récent.

### Installer

Lance `Tossy-X.Y.Z.exe` (un seul fichier, environ 1,6 Mo). Il s'installe tout seul dans ton profil, sans droits administrateur (`%LOCALAPPDATA%\Programs\Tossy`), ajoute un raccourci au menu Démarrer et l'entrée *Envoyer vers*, puis demande l'adresse de ton serveur. Relancer un `Tossy.exe` plus récent met à jour l'appli. Pour le retirer : *Paramètres → Applications → Tossy → Désinstaller* (les fichiers reçus sont gardés).

L'exe n'est pas signé : au premier lancement, Windows SmartScreen peut afficher « Windows a protégé votre ordinateur » → *Informations complémentaires* → *Exécuter quand même*. Certains antivirus (Malwarebytes notamment) peuvent aussi bloquer par erreur un exe tout juste compilé ; il suffit alors de le restaurer depuis leur quarantaine.

### Compiler l'appli soi-même

Il faut le [SDK .NET](https://dotnet.microsoft.com/download) 8 ou plus récent (il sait compiler pour .NET Framework 4.8).

```powershell
cd windows
dotnet build -c Release
```

L'exe est créé dans `windows/bin/Release/net48/Tossy.exe` ; les DLL de WebView2 y sont intégrées, il se suffit à lui-même. L'icône `windows/Tossy.ico` est générée par `npm run icons`.

### Publier une nouvelle version

GitHub compile l'exe tout seul ([`.github/workflows/windows-release.yml`](.github/workflows/windows-release.yml)) : il suffit de pousser un tag `windows-vX.Y.Z`.

```powershell
git tag windows-v0.2.0
git push origin windows-v0.2.0
```

Quelques minutes plus tard, la version *Tossy pour Windows 0.2.0* apparaît dans les Releases avec `Tossy-0.2.0.exe` et son empreinte SHA-256. Le numéro de l'appli vient du tag. Si tu as créé la Release à la main avant de pousser le tag, ses notes sont gardées et seul l'exe y est ajouté. Depuis l'onglet *Actions*, *Run workflow* compile sans rien publier : l'exe est alors dans les artefacts du run.

## Déployer sur Coolify

Tossy se déploie comme n'importe quelle appli Coolify à partir de ce dépôt public : le `Dockerfile` fourni suffit.

### Prérequis

- Un serveur avec Coolify v4.
- Un enregistrement DNS **A** `tossy.example.com` → adresse IP du VPS. Remplace `tossy.example.com` par ton propre domaine partout dans ce guide. Crée l’enregistrement **avant** le premier déploiement, pour que le certificat HTTPS soit obtenu automatiquement.

> ⚠️ **Cloudflare** : si le domaine est géré chez Cloudflare, mets cet enregistrement en **« DNS only »** (nuage gris). Avec le proxy activé (nuage orange), Cloudflare limite chaque envoi à 100 Mo sur l'offre gratuite, ce qui bloque les gros fichiers relayés.

### Étapes

1. **Créer la ressource**
   Dans Coolify : *Projects* → ton projet → *+ New* → **Public Repository**.
   - Repository URL : l’adresse de ce dépôt GitHub (ou de ton fork)
   - Branch : `main`
   - Build Pack : **Dockerfile**
   - Continue.

2. **Configurer le domaine et le port** (onglet *General*)
   - **Domains** : `https://tossy.example.com`
   - **Ports Exposes** : `8080`

3. **Ajouter le stockage persistant** (onglet *Persistent Storage* → *+ Add* → *Volume*)
   - Name : `tossy-data`
   - Destination Path : `/app/data`

   C'est là que sont gardés les comptes, les sessions et les fichiers en attente. Sans ce volume, tout est perdu à chaque redéploiement : il faudrait recréer les comptes et reconnecter chaque appareil.

4. **Variables d'environnement** (onglet *Environment Variables*) — facultatif, les valeurs par défaut conviennent. Voir [Configuration](#configuration).

5. **Déployer** : bouton **Deploy**. Une fois terminé, vérifie :
   - `https://tossy.example.com/api/health` doit répondre `{"ok":true,...}` ;
   - la page d'accueil doit proposer de créer le compte administrateur.

6. **Créer le compte administrateur** : onglet *Logs* de la ressource, repère la ligne `Code de première configuration : XXXX-XXXX`, puis saisis ce code sur la page d'accueil avec ton identifiant et ton mot de passe. Fais-le juste après le déploiement : tant qu'aucun compte n'existe, la page de création reste accessible (mais inutilisable sans le code).

7. **Mises à jour automatiques** (facultatif) : pour redéployer à chaque `git push`, va dans l'onglet *Webhooks* de la ressource. Copie l'URL GitHub qu'il donne et ajoute-la dans *GitHub → Settings → Webhooks* du dépôt (Content type `application/json`, avec le secret indiqué). Sinon, il suffit de cliquer **Redeploy** dans Coolify.

### Bon à savoir

- **Mise à jour depuis la version 0.1** (jumelage sans compte) : les anciens jumelages et fichiers en attente sont effacés au premier démarrage. Crée le compte administrateur comme à l'étape 6, puis reconnecte tes appareils.
- **Mot de passe oublié** : il n'y a pas de récupération par e-mail. L'administrateur donne un nouveau mot de passe au compte (⚙️ Réglages → *Admin* → *Mot de passe*). Pour l'administrateur unique : arrête Tossy, supprime le fichier `state.json` du volume (cela efface tous les comptes) et recommence à l'étape 6.
- **WebSocket** : le proxy de Coolify (Traefik ou Caddy) les gère sans réglage particulier.
- **Contrôle de santé** : le `Dockerfile` en inclut un (`/api/health`). Coolify affiche donc l'état *Healthy*.
- **Gros envois relayés coupés au bout d'environ 1 minute ?** Traefik v3 a un délai de lecture de 60 s par défaut. Dans *Servers* → ton serveur → *Proxy*, ajoute à la commande de Traefik
  `--entrypoints.https.transport.respondingTimeouts.readTimeout=0`
  puis redémarre le proxy. Ça ne concerne que le relais : les transferts directs ne passent pas par le proxy.

## Autres déploiements

**Docker seul** :

```bash
docker build -t tossy .
docker run -d --name tossy -p 8080:8080 -v tossy-data:/app/data --restart unless-stopped tossy
```

Il faut ensuite un reverse proxy HTTPS devant (Caddy, Nginx, Traefik). Exemple avec Caddy :

```
tossy.example.com {
    reverse_proxy localhost:8080
}
```

**Sans Docker** : Node.js 18 ou plus, puis `npm ci --omit=dev && npm start`, derrière le même reverse proxy.

> Le **HTTPS est obligatoire** pour que Tossy s'installe sur Android et apparaisse dans le menu Partager.

## Configuration

Toutes les variables sont facultatives.

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | `8080` | Port d'écoute. |
| `HOST` | `0.0.0.0` | Adresse d'écoute. |
| `DATA_DIR` | `./data` (`/app/data` dans Docker) | Comptes, sessions et fichiers en attente. |
| `MAX_DROP_MB` | `4096` | Taille max d'un fichier relayé par le serveur (pas de limite en direct). |
| `DROP_TTL_HOURS` | `24` | Durée de conservation d'un fichier non récupéré. |
| `STUN_URLS` | serveurs STUN publics de Google et Cloudflare | Serveurs STUN (séparés par des virgules), utilisés pour établir le direct à travers Internet. |
| `TURN_URLS`, `TURN_USERNAME`, `TURN_PASSWORD` | — | Serveur TURN optionnel (ex. coturn). Utile seulement si tu veux un transfert « direct » même derrière des pare-feux stricts ; sans lui, Tossy bascule simplement sur le dépôt serveur. |
| `TLS_CERT`, `TLS_KEY` | — | Chemins d'un certificat pour servir en HTTPS sans reverse proxy (inutile avec Coolify). |

## Développement en local

```powershell
npm install
npm run dev
```

Ouvre http://localhost:8080 et crée le compte avec le code affiché dans le terminal. Pour simuler deux appareils sur le même PC, ouvre aussi **http://127.0.0.1:8080** dans un autre onglet : c'est vu comme un autre appareil. Connecte-le (identifiant ou code d'appareil), puis glisse un fichier.

| Commande | Effet |
|---|---|
| `npm start` | Lance le serveur. |
| `npm run dev` | Lance le serveur et le redémarre à chaque modification. |
| `npm run icons` | Régénère les icônes à partir de `assets/logo-source.webp` (utilise `sharp`, installé en dépendance de développement). |

## Structure du projet

```
server/index.js           Serveur : comptes et sessions, fichiers statiques, signalisation WebRTC, dépôt temporaire
public/index.html         Page de l'appli
public/app.js             Interface, connexion, envoi/réception, glisser-déposer, réglages
public/rtc.js             Transferts directs WebRTC (découpage, contrôle de débit, écriture sur disque)
public/sw.js              Service worker : installation, cache, réception du menu Partager
public/idb.js             Passage des fichiers partagés du service worker à la page
public/history.js         Activité gardée sur l'appareil (IndexedDB), effacée après la durée choisie
public/i18n.js            Langue de l'interface (détection, choix) et traductions anglaises
public/manifest.webmanifest  Manifeste PWA (dont l'entrée « share_target » pour Android)
public/icons/             Icônes générées
assets/logo-source.webp   Logo d'origine
scripts/make-icons.mjs    Générateur d'icônes
Dockerfile                Image de production (utilisée par Coolify)
android/                  Appli Android (Kotlin) : WebView de l'interface + partage, téléchargements, notifications
windows/                  Appli Windows (C#) : zone de notification, réception dans un dossier, « Envoyer vers »
```

## Sécurité

- Mots de passe hachés avec **scrypt** ; sessions dans un cookie `HttpOnly`, `SameSite=Lax`, `Secure` en HTTPS.
- Après 20 essais ratés (mot de passe, code, invitation) en un quart d'heure, une adresse IP est bloquée temporairement.
- Toute l'API, le WebSocket et les téléchargements exigent une session. Le WebSocket refuse les connexions venant d'un autre site.
- Un compte ne peut ni voir les appareils d'un autre compte, ni leur envoyer quoi que ce soit.
- Les fichiers de l'appli sont servis sous une adresse versionnée (`/v/<empreinte>/…`) : un cache (navigateur, Cloudflare…) ne peut plus mélanger une page récente avec un ancien script.
- Appli Android : la page ne peut appeler les fonctions d'Android que si elle vient du serveur choisi, et les liens vers d'autres sites s'ouvrent dans le navigateur. Une fenêtre ouverte par la page (Crafty) n'a pas accès à ces fonctions.
- Un fichier reçu de type page web, SVG ou script n'est jamais affiché ni exécuté par Tossy : il s'ouvre comme un fichier brut.
- L'activité gardée sur un appareil est effacée à la déconnexion.

## Limites et pistes

- **iPhone** : Safari ne permet pas aux applis web d'apparaître dans le menu Partager. On peut envoyer depuis l'appli Tossy, mais pas depuis le menu Partager.
- **Réception en direct** : Tossy doit être ouvert sur l'appareil qui reçoit (onglet ou appli ; l'appli Windows, elle, tourne en arrière-plan). Sinon le fichier passe par le dépôt serveur et arrive à la prochaine ouverture.
  *Piste : notifications push pour prévenir même quand Tossy est fermé.*
- **Fichiers relayés** : stockés en clair sur le serveur, puis supprimés après récupération (ou au bout de 24 h).
  *Piste : chiffrement de bout en bout du dépôt.*
- L'historique d'activité n'est pas conservé au rechargement de la page.
