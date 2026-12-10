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
- [Déployer sur Coolify](#déployer-sur-coolify)
- [Autres déploiements](#autres-déploiements)
- [Configuration](#configuration)
- [Développement en local](#développement-en-local)
- [Structure du projet](#structure-du-projet)
- [Limites et pistes](#limites-et-pistes)

## Pourquoi Tossy ?

Faire passer un fichier de son téléphone à son PC, c'est souvent pénible : mail pour les petits fichiers, cloud pour les gros, appli qui n'existe pas sur le PC du travail… Tossy règle ça :

- **une seule appli web**, qui marche dans n'importe quel navigateur (rien à installer au travail) et s'installe comme une vraie appli sur Android et sur PC ;
- **le chemin le plus rapide, choisi tout seul** : en local quand on est sur le même réseau, à travers Internet sinon ;
- **dans le menu « Partager » d'Android** : Partager → Tossy, et c'est parti.

## Fonctionnalités

| | |
|---|---|
| ⚡ **Même réseau** | Transfert direct d'appareil à appareil, sans passer par Internet. |
| 🌐 **Réseaux différents** | Connexion directe à travers Internet quand c'est possible, sinon passage par le serveur. |
| 📦 **Appareil éteint** | Le fichier attend sur le serveur (24 h par défaut) et arrive dès que Tossy est rouvert. |
| 📱 **Menu Partager Android** | Tossy apparaît dans le menu Partager de toutes les applis une fois installé. |
| 🖱️ **Sur PC** | Glisser-déposer, Ctrl+V, ou boutons « Fichiers » / « Texte ». |
| 📋 **Textes et liens** | Copiés automatiquement dans le presse-papiers à l'arrivée. |
| 🔐 **Jumelage** | Par QR code ou code à 6 caractères, une seule fois par appareil. Seuls tes appareils jumelés se voient. |
| 📁 **Tous les fichiers** | Aucun type interdit, pas de limite de taille en direct (4 Go par défaut via le serveur). |

## Utilisation

### 1. Jumeler ses appareils (une seule fois)

1. Sur le PC, ouvre ton Tossy (par exemple **https://tossy.example.com**) et clique **« Afficher un code »**.
2. Sur le téléphone, scanne le QR code avec l'appareil photo. Tu peux aussi ouvrir Tossy et taper le code.
3. C'est fait : chaque appareil voit l'autre dans « Mes appareils ».

Pour ajouter un troisième appareil (le PC du travail par exemple), refais la même chose depuis n'importe quel appareil déjà jumelé.

### 2. Installer Tossy sur Android (pour le menu Partager)

Dans Chrome, ouvre Tossy puis touche **« Installer »** en haut de la page (ou menu ⋮ → *Ajouter à l'écran d'accueil* → *Installer*). Tossy apparaît alors dans le menu **Partager** de toutes les applis.

### 3. Envoyer

- **Depuis Android** : dans n'importe quelle appli, **Partager → Tossy**. Avec un seul autre appareil, l'envoi part directement. Sinon, Tossy demande vers lequel.
- **Depuis un PC** : glisse les fichiers dans la fenêtre, colle-les avec **Ctrl+V**, ou clique **« Fichiers »** / **« Texte »** sur l'appareil de destination.

Le badge sur chaque envoi indique le chemin utilisé : **⚡ Réseau local**, **Direct** (à travers Internet) ou **Via serveur**.

### 4. Recevoir

Les fichiers sont **enregistrés automatiquement** dans le dossier Téléchargements (désactivable dans ⚙️ Réglages). Un texte reçu est copié dans le presse-papiers. Si Tossy était fermé, les fichiers en attente arrivent à la prochaine ouverture.

### Réglages (⚙️)

Renommer l'appareil, activer les notifications, couper l'enregistrement automatique, et **retirer un appareil** (téléphone perdu, PC qu'on ne veut plus) : un appareil retiré ne peut plus rien envoyer ni recevoir.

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

1. Chaque appareil reste connecté au serveur (WebSocket). Le serveur sait quels appareils sont jumelés ensemble et lesquels sont en ligne.
2. Pour un envoi, les deux appareils négocient une connexion **WebRTC** par l'intermédiaire du serveur, puis les données circulent **directement** de l'un à l'autre, chiffrées (DTLS). Sur le même Wi-Fi, elles restent dans le réseau local.
3. Si la connexion directe n'aboutit pas en 10 secondes (réseau d'entreprise strict…) ou si le destinataire est hors ligne, le fichier est **déposé sur le serveur**. Il est supprimé dès qu'il a été récupéré, ou au bout de 24 h.

Le serveur ne voit donc passer **que** les fichiers relayés, jamais les transferts directs.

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

   C'est là que sont gardés les jumelages et les fichiers en attente. Sans ce volume, tout est perdu à chaque redéploiement, et il faudrait tout rejumeler.

4. **Variables d'environnement** (onglet *Environment Variables*) — facultatif, les valeurs par défaut conviennent. Voir [Configuration](#configuration).

5. **Déployer** : bouton **Deploy**. Une fois terminé, vérifie :
   - `https://tossy.example.com/api/health` doit répondre `{"ok":true,...}` ;
   - la page d'accueil doit afficher un point vert à côté du nom de l'appareil (connexion au serveur établie).

6. **Mises à jour automatiques** (facultatif) : pour redéployer à chaque `git push`, va dans l'onglet *Webhooks* de la ressource. Copie l'URL GitHub qu'il donne et ajoute-la dans *GitHub → Settings → Webhooks* du dépôt (Content type `application/json`, avec le secret indiqué). Sinon, il suffit de cliquer **Redeploy** dans Coolify.

### Bon à savoir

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
| `DATA_DIR` | `./data` (`/app/data` dans Docker) | Jumelages et fichiers en attente. |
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

Ouvre http://localhost:8080. Pour simuler deux appareils sur le même PC, ouvre aussi **http://127.0.0.1:8080** dans un autre onglet : c'est vu comme un autre appareil. Jumelle-les avec le code, puis glisse un fichier.

| Commande | Effet |
|---|---|
| `npm start` | Lance le serveur. |
| `npm run dev` | Lance le serveur et le redémarre à chaque modification. |
| `npm run icons` | Régénère les icônes (sans dépendance). |

## Structure du projet

```
server/index.js           Serveur : fichiers statiques, jumelage, signalisation WebRTC, dépôt temporaire
public/index.html         Page de l'appli
public/app.js             Interface, envoi/réception, glisser-déposer, réglages
public/rtc.js             Transferts directs WebRTC (découpage, contrôle de débit, écriture sur disque)
public/sw.js              Service worker : installation, cache, réception du menu Partager
public/idb.js             Passage des fichiers partagés du service worker à la page
public/manifest.webmanifest  Manifeste PWA (dont l'entrée « share_target » pour Android)
public/icons/             Icônes générées
scripts/make-icons.mjs    Générateur d'icônes
Dockerfile                Image de production (utilisée par Coolify)
```

## Limites et pistes

- **iPhone** : Safari ne permet pas aux applis web d'apparaître dans le menu Partager. On peut envoyer depuis l'appli Tossy, mais pas depuis le menu Partager.
- **Réception en direct** : Tossy doit être ouvert sur l'appareil qui reçoit (onglet ou appli). Sinon le fichier passe par le dépôt serveur et arrive à la prochaine ouverture.
  *Piste : notifications push pour prévenir même quand Tossy est fermé.*
- **Fichiers relayés** : stockés en clair sur le serveur, puis supprimés après récupération (ou au bout de 24 h).
  *Piste : chiffrement de bout en bout du dépôt.*
- **Windows** : pas encore d'entrée « Envoyer vers Tossy » dans le clic droit.
  *Piste : petite appli native (Tauri) autour de la même interface.*
- L'historique d'activité n'est pas conservé au rechargement de la page.
