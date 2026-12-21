// Langue de l'interface : français ou anglais.
// Par défaut, la première langue du navigateur que Tossy connaît (sinon l'anglais) ;
// on peut aussi la choisir dans Réglages → Général, ce choix restant sur l'appareil.
// Les textes sont écrits en français dans le code ; t() renvoie leur traduction anglaise ci-dessous.

const KEY = 'tossy:lang';
export const LANGS = { fr: 'Français', en: 'English' };

export function langPref() {
  try { const v = localStorage.getItem(KEY); return v in LANGS ? v : 'auto'; } catch { return 'auto'; }
}
export function setLangPref(v) {
  try { if (v in LANGS) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch { /* stockage indisponible */ }
}
export function browserLang() {
  for (const l of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const code = String(l || '').slice(0, 2).toLowerCase();
    if (code in LANGS) return code;
  }
  return 'en';
}
const pref = langPref();
export const lang = pref === 'auto' ? browserLang() : pref;
// Pour les dates et heures : français, ou la variante d'anglais du navigateur (britannique par défaut).
export const locale = lang === 'fr' ? 'fr-FR' : (navigator.languages || []).find((l) => /^en\b/i.test(l)) || 'en-GB';

const norm = (s) => String(s).replace(/\s+/g, ' ').trim();

// t('Envoyé à {name}', { name }) : texte traduit, variables remplacées.
export function t(fr, vars) {
  let s = lang === 'en' ? EN[norm(fr)] ?? fr : fr;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
  return s;
}
// Pluriel : tn(n, '{n} fichier', '{n} fichiers'). En français 0 et 1 sont au singulier, en anglais seul 1 l'est.
export const tn = (n, one, many) => t((lang === 'fr' ? n > 1 : n !== 1) ? many : one, { n });

// Traduit la page HTML : textes, attributs, et blocs marqués data-i18n (texte avec balises).
export function translatePage(root = document) {
  document.documentElement.lang = lang;
  if (lang === 'fr') return;
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    const s = EN[norm(el.innerHTML)];
    if (s) el.innerHTML = s;
  });
  const walker = document.createTreeWalker(root.body || root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const key = norm(n.nodeValue);
    if (key && EN[key]) n.nodeValue = n.nodeValue.replace(/\S[\s\S]*\S|\S/, EN[key]);
  }
  for (const attr of ['placeholder', 'aria-label', 'title', 'content']) {
    root.querySelectorAll(`[${attr}]`).forEach((el) => {
      const s = EN[norm(el.getAttribute(attr))];
      if (s) el.setAttribute(attr, s);
    });
  }
}

export const EN = {
  // ---- page
  "Envoie tes fichiers d'un appareil à l'autre, en local ou à distance.": 'Send your files from one device to another, nearby or far away.',
  "Tes fichiers, d'un appareil <span>à l'autre.</span>": 'Your files, from one device <span>to another.</span>',
  "Vise un appareil, c'est parti : réseau local d'abord, serveur en secours.": 'Aim at a device and off it goes: local network first, the server as backup.',
  'un QR code à scanner, sans mot de passe': 'a QR code to scan, no password',
  'Connexion': 'Sign in',
  'Code de configuration': 'Setup code',
  "Code d'appareil": 'Device code',
  'Identifiant': 'Username',
  'ton identifiant': 'your username',
  'Mot de passe': 'Password',
  'au moins 8 caractères': 'at least 8 characters',
  'Afficher': 'Show',
  'Masquer': 'Hide',
  'Se connecter': 'Sign in',
  '← Retour à la connexion': '← Back to sign in',
  'ou': 'or',
  "Utiliser un code d'appareil": 'Use a device code',
  'Sur un appareil déjà connecté, ouvre <b>Ajouter un appareil</b> et scanne le QR code — pas besoin de mot de passe.':
    'On a device that is already signed in, open <b>Add a device</b> and scan the QR code — no password needed.',
  "Pas de compte ? Demande un lien d'invitation à la personne qui gère ce Tossy.": 'No account? Ask whoever runs this Tossy for an invitation link.',
  'Installer': 'Install',
  'Cet appareil': 'This device',
  'Réglages': 'Settings',
  'Mes appareils': 'My devices',
  'On lance ça <span class="grad-text">où&nbsp;?</span>': 'Where shall we <span class="grad-text">toss it?</span>',
  'Ajoute ton premier appareil': 'Add your first device',
  'Ouvre Tossy sur ton autre appareil (téléphone, PC du boulot…) et connecte-toi avec ton identifiant. Ou plus simple : scanne un QR code.':
    'Open Tossy on your other device (phone, work computer…) and sign in with your username. Or, simpler: scan a QR code.',
  'Ajouter un appareil': 'Add a device',
  '+ Ajouter un appareil': '+ Add a device',
  'Activité': 'Activity',
  'Tout effacer': 'Clear all',
  "Rien pour l'instant. Les fichiers, liens et textes que tu envoies ou reçois s'afficheront ici.": 'Nothing yet. The files, links and texts you send or receive will show up here.',
  'Lâche pour envoyer': 'Drop to send',
  'Fermer': 'Close',
  "Scanne ce QR code avec l'appareil photo de ton autre appareil : il sera connecté à ton compte, sans mot de passe.":
    "Scan this QR code with your other device's camera: it will be signed in to your account, without a password.",
  'Tu peux aussi simplement te connecter avec ton identifiant et ton mot de passe.': 'You can also simply sign in with your username and password.',
  'Envoyer vers…': 'Send to…',
  'Envoyer un texte': 'Send a text',
  'Un lien, une note, un code…': 'A link, a note, a code…',
  'Envoyer': 'Send',
  "Lien d'invitation": 'Invitation link',
  'Envoie ce lien à la personne à inviter. Il sert une seule fois et expire dans 7 jours. Elle aura son propre compte et ne verra que ses appareils.':
    'Send this link to the person you are inviting. It works once and expires in 7 days. They will have their own account and only see their own devices.',
  'Copier': 'Copy',
  'Créer un compte': 'Create an account',
  '3 à 32 caractères': '3 to 32 characters',
  'Générer': 'Generate',
  'Administrateur de ce Tossy': 'Administrator of this Tossy',
  'Créer le compte': 'Create account',
  'Catégories de réglages': 'Settings categories',
  'Général': 'General',
  'Appareils': 'Devices',
  'Compte': 'Account',
  'Admin': 'Admin',
  "Nom de l'appareil": 'Device name',
  "C'est ce nom que verront tes autres appareils.": 'This is the name your other devices will see.',
  'Réception': 'Receiving',
  'Enregistrer automatiquement': 'Save automatically',
  'Les fichiers reçus sont téléchargés dès leur arrivée.': 'Received files are downloaded as soon as they arrive.',
  'Notifications': 'Notifications',
  'Activer': 'Turn on',
  'Appli Android': 'Android app',
  'Appli Windows': 'Windows app',
  'Dossier de réception': 'Received files folder',
  'Les fichiers reçus vont dans le dossier ci-dessous dès leur arrivée.': 'Received files go to the folder below as soon as they arrive.',
  'Lancer au démarrage de Windows': 'Start with Windows',
  'Tossy reçoit en arrière-plan, même fenêtre fermée.': 'Tossy receives in the background, even with its window closed.',
  'Affichées par Windows quand Tossy est caché.': 'Shown by Windows while Tossy is hidden.',
  'Glisse des fichiers ici, colle avec <kbd>Ctrl+V</kbd>, ou fais un clic droit sur un fichier → <b>Envoyer vers → Tossy</b>.':
    'Drag files here, paste with <kbd>Ctrl+V</kbd>, or right-click a file → <b>Send to → Tossy</b>.',
  'Serveur': 'Server',
  'Changer': 'Change',
  'Langue': 'Language',
  'Affichage': 'Display',
  'Thème': 'Theme',
  "Le sombre assombrit l'activité et les fenêtres.": 'Dark darkens the activity and the windows.',
  'Clair': 'Light',
  'Sombre': 'Dark',
  "Automatique (celui de l'appareil)": "Automatic (the device's setting)",
  "Langue de l'interface": 'Interface language',
  'Automatique : celle de ton navigateur.': "Automatic: your browser's language.",
  'Automatique ({lang})': 'Automatic ({lang})',
  'Retirer un appareil le déconnecte de ton compte. Pour le remettre, il faudra se reconnecter dessus.':
    'Removing a device signs it out of your account. To add it back, sign in on it again.',
  'Sécurité': 'Security',
  'Changer de mot de passe': 'Change password',
  'Tes autres appareils restent connectés.': 'Your other devices stay signed in.',
  'Mot de passe actuel': 'Current password',
  'Nouveau mot de passe': 'New password',
  'Enregistrer': 'Save',
  'Se déconnecter de cet appareil': 'Sign out of this device',
  'Comptes': 'Accounts',
  '+ Créer un compte': '+ Create an account',
  'Inviter par lien': 'Invite by link',
  "Chaque personne a son propre compte et ne voit que ses appareils. Un compte créé ici est permanent ; un lien d'invitation sert une seule fois et expire dans 7 jours.":
    'Everyone has their own account and only sees their own devices. An account created here is permanent; an invitation link works once and expires in 7 days.',
  "Garder l'activité": 'Keep activity',
  "Sur chaque appareil, la liste et les fichiers reçus restent après un rechargement, puis s'effacent.":
    'On each device, the list and the received files stay after a reload, then are erased.',
  '1 heure': '1 hour',
  '6 heures': '6 hours',
  '1 jour': '1 day',
  '3 jours': '3 days',
  '1 semaine': '1 week',
  '30 jours': '30 days',
  "Ajoute un bouton « Crafty » aux fichiers de ces types : ils s'ouvrent dans ton Crafty, dans l'application qui convient. Laisse l'adresse vide pour ne pas l'utiliser.":
    'Adds a "Crafty" button to files of these types: they open in your Crafty, in the right app. Leave the address empty to not use it.',
  'Adresse de Crafty': 'Crafty address',
  'Types de fichiers': 'File types',

  // ---- connexion
  'Bienvenue sur ton Tossy': 'Welcome to your Tossy',
  'Crée le compte administrateur. Le code de configuration est affiché dans les logs du serveur (dans Coolify : ta ressource → Logs).':
    'Create the administrator account. The setup code is shown in the server logs (in Coolify: your resource → Logs).',
  'Créer mon compte': 'Create my account',
  'Créer ton compte': 'Create your account',
  'Tu as été invité sur ce Tossy. Choisis un identifiant et un mot de passe.': 'You have been invited to this Tossy. Choose a username and a password.',
  'Tape le code affiché sous le QR code, sur ton appareil déjà connecté.': 'Type the code shown under the QR code on your device that is already signed in.',
  'Connecter cet appareil': 'Connect this device',
  'Tape le code à 6 caractères': 'Type the 6-character code',
  "Remplis l'identifiant et le mot de passe": 'Fill in the username and password',
  'Serveur injoignable. Réessaie dans un instant.': "Can't reach the server. Try again in a moment.",
  '{error}. Demande un nouveau QR code.': '{error}. Ask for a new QR code.',
  'Tu es déjà connecté sur cet appareil': 'You are already signed in on this device',
  'Erreur au démarrage : {error}': 'Startup error: {error}',

  // ---- appareils et état
  'Téléphone': 'Phone',
  'Tablette': 'Tablet',
  'Ordinateur': 'Computer',
  'Appareil': 'Device',
  'PC Windows': 'Windows PC',
  'PC Linux': 'Linux PC',
  'jamais vu': 'never seen',
  "vu à l'instant": 'seen just now',
  'vu il y a {n} min': 'seen {n} min ago',
  'vu il y a {n} h': 'seen {n} h ago',
  'vu il y a {n} j': 'seen {n} d ago',
  'En ligne': 'Online',
  'Hors ligne · {seen}': 'Offline · {seen}',
  'Hors ligne · {seen} — recevra à sa prochaine ouverture': 'Offline · {seen} — will receive next time it opens',
  'Dernier': 'Last',
  'Envoyer un fichier': 'Send a file',
  'Texte': 'Text',
  'Connecté': 'Connected',
  'Connexion au serveur…': 'Connecting to the server…',
  'Cet appareil a été déconnecté de ton compte.': 'This device has been signed out of your account.',
  'Tossy est ouvert ailleurs (un autre onglet ?).': 'Tossy is open somewhere else (another tab?).',
  'Utiliser ici': 'Use here',
  '« {name} » est connecté ✓': '"{name}" is connected ✓',
  "Depuis n'importe quelle appli, fais <b>Partager → Tossy</b>.": 'From any app, tap <b>Share → Tossy</b>.',
  "Depuis n'importe quelle appli, fais <b>Partager → Tossy</b> (installe l'appli d'abord).": 'From any app, tap <b>Share → Tossy</b> (install the app first).',
  'Glisse des fichiers ici, colle avec <kbd>Ctrl+V</kbd>, ou fais <b>Partager → Tossy</b> sur Android.':
    'Drag files here, paste with <kbd>Ctrl+V</kbd>, or use <b>Share → Tossy</b> on Android.',

  // ---- activité
  'Réseau local': 'Local network',
  'Direct': 'Direct',
  'Relais': 'Relay',
  'Via le serveur': 'Via the server',
  'Connexion…': 'Connecting…',
  '✓ Terminé': '✓ Done',
  '✓ Envoyé': '✓ Sent',
  'En attente<br>de récupération': 'Waiting<br>to be picked up',
  '✓ Récupéré': '✓ Picked up',
  'Échec': 'Failed',
  'De {peer}': 'From {peer}',
  'À {peer}': 'To {peer}',
  'Lien de {peer}': 'Link from {peer}',
  'Lien pour {peer}': 'Link for {peer}',
  'Texte de {peer}': 'Text from {peer}',
  'Texte pour {peer}': 'Text for {peer}',
  'plus disponible ici': 'no longer available here',
  'Réenregistrer': 'Save again',
  'Aperçu': 'Preview',
  'Aperçu de {name}': 'Preview of {name}',
  'Ouvrir': 'Open',
  'Repartager': 'Share again',
  'Renvoyer': 'Send again',
  'Ouvrir dans Crafty': 'Open in Crafty',
  'Partager': 'Share',
  'Partage impossible': "Couldn't share",
  'Fenêtre bloquée : autorise les fenêtres pour ce site': 'Window blocked: allow pop-ups for this site',
  'Fichier reçu': 'File received',
  '{name} — de {peer}': '{name} — from {peer}',
  'fichier': 'file',
  '{n} fichier': '{n} file',
  '{n} fichiers': '{n} files',
  'trop gros pour le relais (max {size})': 'too big for the relay (max {size})',
  'erreur {status}': 'error {status}',
  'Erreur {status}': 'Error {status}',
  'réseau indisponible': 'network unavailable',
  'hors connexion': 'offline',
  'interrompu': 'interrupted',
  'expiré ou déjà récupéré': 'expired or already picked up',
  'Ta session a expiré, reconnecte-toi.': 'Your session has expired, please sign in again.',
  'écriture impossible': "couldn't write the file",
  'Enregistrement impossible : {error}': "Couldn't save: {error}",
  'Texte reçu et copié dans le presse-papiers ✓': 'Text received and copied to the clipboard ✓',
  'Copié ✓': 'Copied ✓',
  'Copie impossible : sélectionne le texte à la main': "Couldn't copy: select the text by hand",
  "Ajoute d'abord un autre appareil": 'Add another device first',
  'Lecture impossible : {error}': "Couldn't read: {error}",
  "Ajoute un appareil : l'envoi partira juste après": 'Add a device: the transfer will start right after',
  'Envoi vers {name}…': 'Sending to {name}…',
  'Pas de connexion au serveur, réessaie dans un instant.': 'No connection to the server, try again in a moment.',
  "Ou ouvre {host}, touche « Utiliser un code d'appareil » et tape ce code. Valable {time}.":
    'Or open {host}, tap "Use a device code" and type this code. Valid for {time}.',
  'Code expiré — ferme et rouvre cette fenêtre.': 'Code expired — close and reopen this window.',
  'Envoyer un texte à {name}': 'Send a text to {name}',
  "Lâche les fichiers sur l'appareil de destination": 'Drop the files on the destination device',
  'Lâche pour envoyer à {name}': 'Drop to send to {name}',
  "Lâche sur l'appareil de destination": 'Drop on the destination device',

  // ---- réglages
  'Membre': 'Member',
  'Activées : tu es prévenu quand quelque chose arrive.': "On: you're notified when something arrives.",
  "Bloquées dans les réglages d'Android (Applis → Tossy).": 'Blocked in Android settings (Apps → Tossy).',
  'Bloquées dans les réglages du navigateur.': 'Blocked in the browser settings.',
  'Être prévenu quand quelque chose arrive.': 'Get notified when something arrives.',
  'Non disponibles sur ce navigateur.': 'Not available in this browser.',
  "Aucun appareil pour l'instant.": 'No devices yet.',
  'Retirer': 'Remove',
  'Retirer « {name} » ? Il sera déconnecté de ton compte.': 'Remove "{name}"? It will be signed out of your account.',
  'Mot de passe changé ✓': 'Password changed ✓',
  'Se déconnecter ? Cet appareil sera retiré de ton compte.': 'Sign out? This device will be removed from your account.',
  'toi': 'you',
  'Administrateur': 'Administrator',
  '{n} appareil': '{n} device',
  '{n} appareils': '{n} devices',
  'Supprimer': 'Delete',
  'Supprimer le compte « {name} » ? Ses appareils seront déconnectés et ses envois en attente effacés.':
    'Delete the account "{name}"? Its devices will be signed out and its pending transfers erased.',
  'Nouveau mot de passe pour {name}': 'New password for {name}',
  "Choisis-en un nouveau et donne-le à la personne : elle pourra le changer dans l'onglet Compte. Ses appareils restent connectés.":
    'Choose a new one and give it to the person: they can change it in the Account tab. Their devices stay signed in.',
  "Le compte est permanent (pas d'invitation qui expire). Donne l'identifiant et le mot de passe à la personne : elle pourra changer de mot de passe ensuite.":
    'The account is permanent (no expiring invitation). Give the username and password to the person: they can change the password afterwards.',
  'Compte créé ✓': 'Account created ✓',
  'Durée enregistrée ✓': 'Duration saved ✓',
  'Crafty enregistré ✓': 'Crafty saved ✓',

  // ---- messages du serveur et des transferts (rtc.js)
  'Le serveur ne répond pas': 'The server is not responding',
  'Serveur injoignable': "Can't reach the server",
  'Adresse invalide': 'Invalid address',
  'Cet identifiant est déjà pris': 'This username is already taken',
  "Change ton propre mot de passe dans l'onglet Compte": 'Change your own password in the Account tab',
  'Code de configuration incorrect (regarde les logs du serveur)': 'Wrong setup code (check the server logs)',
  'Code invalide ou expiré': 'Invalid or expired code',
  'Compte introuvable': 'Account not found',
  'Durée invalide': 'Invalid duration',
  'Identifiant : 3 à 32 caractères (lettres, chiffres, . _ -)': 'Username: 3 to 32 characters (letters, digits, . _ -)',
  'Identifiant ou mot de passe incorrect': 'Wrong username or password',
  'Invitation invalide ou expirée': 'Invalid or expired invitation',
  'JSON attendu': 'JSON expected',
  'JSON invalide': 'Invalid JSON',
  'Le mot de passe doit faire au moins 8 caractères': 'The password must be at least 8 characters',
  'Le nouveau mot de passe doit faire au moins 8 caractères': 'The new password must be at least 8 characters',
  'Mot de passe actuel incorrect': 'Wrong current password',
  'Méthode non autorisée': 'Method not allowed',
  'Non connecté': 'Not signed in',
  'Requête trop grosse': 'Request too large',
  "Réservé à l'administrateur": 'Administrator only',
  'Tossy est déjà configuré': 'Tossy is already set up',
  "Trop d'essais. Réessaie dans un quart d'heure.": 'Too many attempts. Try again in 15 minutes.',
  'Tu ne peux pas supprimer ton propre compte': "You can't delete your own account",
  'Appareil inconnu': 'Unknown device',
  'Taille requise': 'Size required',
  'Fichier trop gros pour le relais': 'File too big for the relay',
  'Fichier expiré ou déjà récupéré': 'File expired or already picked up',
  'Transfert incomplet': 'Incomplete transfer',
  'Connexion directe impossible': 'Direct connection not possible',
  'Canal fermé': 'Channel closed',
  'Connexion directe échouée': 'Direct connection failed',
  'Connexion interrompue': 'Connection interrupted',
  'Pas de confirmation de réception': 'No delivery confirmation',
};
