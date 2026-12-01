> ⚠ **Remplacé par le dossier `2026-12-01/`** : ne pas déployer celui-ci (paquets retirés).

# Mise à jour du 30 novembre 2026 — events.etan237.com

Version : commit `6e74d3c` (branche `main`, poussée sur GitHub).
Ce dossier **remplace celui du 29 novembre** (jamais déployé) : il contient tout son contenu, plus la
désactivation automatique des sites expirés. **Ne déployer que ce dossier.**
Mise à jour **du site et de l'API uniquement** : **aucune migration de base**, aucune nouvelle dépendance serveur.

> **Avant la mise en ligne** : dérouler en local `Guide_de_test_evenements_et_personnalisation.pdf`
> (guide n° 4, 90 tests) avec le fichier `Invites_test_import.xlsx`. Les guides n° 1 à 3 restent valables
> (dossier `deploy/` du dépôt).

---

## Contenu du dossier

| Fichier | Rôle |
|---|---|
| **`eventcenter-COMPLET.zip`** | **Le seul fichier à envoyer sur o2switch** : contient tout ce qui suit (sauf les guides) |
| `maj-o2switch.sh` | Script de mise à jour automatique (sauvegardes, migrations, fichiers, dépendances, redémarrage, vérifications) |
| `1-site.zip` | Site compilé → `~/eventcenter-repo/dist` (inclut `dist/music/`, les 10 musiques proposées) |
| `2-api.zip` | API compilée → `~/eventcenter-repo/server` (`dist/`, `app.js`, `package.json`, `package-lock.json`, migrations) |
| `3-sql.zip` | Migrations 18 à 21 (déjà appliquées en production : rien de nouveau) + schéma complet pour une installation neuve |
| `uploads.htaccess` | Seulement si les photos étaient servies par Apache (pas le cas actuellement) |
| `Guide_de_test_evenements_et_personnalisation.pdf` | Guide de test n° 4 |
| `Invites_test_import.xlsx` | Fichier de test de l'import d'invités (guide n° 4, bloc BE) |
| `SHA256SUMS.txt` | Empreintes des fichiers, pour vérifier qu'ils sont arrivés intacts |

---

## 1. Ce qui change

**Tous les événements** : la plateforme n'est plus réservée aux mariages. 17 types (mariage, fiançailles,
baptême, communion, naissance, anniversaire, diplôme, retraite, deuil / obsèques, veillée / hommage, gala,
conférence, autre) ; formulaire de création, textes du site, messages WhatsApp et aperçus de liens adaptés.
Les mariages existants gardent exactement leurs textes.

**Thème**
- Aperçu d'un modèle avant de le choisir.
- Décors : bibliothèque d'images, une image par emplacement (4 coins, milieux des bords, bandeaux pleine largeur
  haut / bas), rotation, miroir, retournement, hauteur des bandeaux ; page de garde et site réglés séparément.
  Les anciens réglages sont repris automatiquement.
- Musique d'ambiance : 10 morceaux libres de droits à écouter avant de choisir (liste dépliable).
- Animations au défilement (type, cible, vitesse, répétition) avec aperçu ; animation propre à chaque section.

**Site**
- Page de garde : le site n'apparaît plus une fraction de seconde avant l'enveloppe.
- Galerie : case « Publication immédiate » (comme le Livre d'or), 8 dispositions, photos affichables
  directement dans la section.
- Galerie : l'envoi d'une photo par un visiteur non connecté fonctionne de nouveau (l'API refusait la demande).
- Cadeaux : image animée (GIF / WebP animé, ou courte vidéo MP4 / WebM lue en boucle, sans son).

**Invités** : import d'une liste depuis Excel (.xlsx) ou CSV, avec aperçu ligne par ligne et doublons ignorés.

**Sites expirés désactivés automatiquement** : un site dont le délai est dépassé (fin d'accès passée, ou
14 jours après sa dernière étape sans date de fin) passe en « inactif ». L'API le fait à son démarrage puis
toutes les heures ; une tâche cron facultative assure un passage chaque nuit (étape 5 ci-dessous).
Pour rouvrir un site : repousser d'abord sa date de fin d'accès, puis le réactiver.

**Rapidité et chargement**
- Cache : à la 2ᵉ visite, le site, la galerie et le livre d'or s'affichent immédiatement (dernière version connue),
  puis se mettent à jour en arrière-plan.
- Shimmers (reflets animés) à la place des contenus pendant leur chargement, sur le site et dans l'admin ;
  les images apparaissent en fondu.
- Photos JPEG de plus de 600 Ko réduites avant l'envoi (2048 px, environ 300 à 600 Ko) ; métadonnées
  (dont la position GPS) supprimées. Les photos déjà en ligne ne changent pas.
- Cache navigateur : photos envoyées 1 an, musiques 30 jours ; bibliothèques du site gardées d'une mise à jour à l'autre.

---

## 2. Mise à jour automatique (méthode recommandée)

1. cPanel → **Gestionnaire de fichiers** : créer le dossier `~/maj` (le vider s'il existe déjà).
2. Y envoyer **`eventcenter-COMPLET.zip`**, puis clic droit → **Extract**.
3. cPanel → **Terminal** :

   ```bash
   cd ~/maj && bash maj-o2switch.sh
   ```

   (Si la base vient d'être exportée via phpPgAdmin : `SKIP_DUMP=1 bash maj-o2switch.sh`.)
4. Le script sauvegarde la base et le code dans `~/sauvegardes-eventcenter`, n'applique aucune migration
   (elles sont toutes déjà enregistrées dans `schema_migrations`), remplace `dist/` et `server/dist/`, réinstalle les dépendances, redémarre
   l'application et vérifie que le site répond. Il s'arrête à la première erreur.

5. **Tâche cron (une seule fois, après la mise à jour)** : cPanel → **Tâches Cron** → « Ajouter une nouvelle
   tâche cron » → Paramètres communs **Une fois par jour** (mettre Heure = 3 pour 3 h du matin), puis coller
   **telle quelle** cette commande (rien à remplacer) :

   ```bash
   PATH=$PATH:/usr/sbin:/usr/local/bin; cd ~/eventcenter-repo/server && $(ls -d ~/nodevenv/eventcenter-repo/server/*/bin/node | sort -V | tail -1) dist/expire.js >> ~/expire.log 2>&1
   ```

   Elle lit seule `DATABASE_URL` dans Setup Node.js App (aucun mot de passe à recopier). Pour la tester tout de
   suite, coller la même commande dans le **Terminal** cPanel puis lire le résultat : `cat ~/expire.log`
   (« aucun site expiré » ou la liste des sites désactivés).

Méthode manuelle, retour arrière, dépannage : voir `deploy/README.md` du dépôt (sections 4, 6 et 7) ;
ces procédures sont inchangées.

---

## 3. Vérifications après la mise en ligne (10 minutes)

| # | Vérification | Attendu |
|---|---|---|
| 1 | Ouvrir `https://events.etan237.com/` | Accueil « Sites d'événements sur mesure » |
| 2 | Ouvrir `https://events.etan237.com/music/canon-pachelbel.mp3` | Le morceau se lit (sinon `dist/music` manque : relancer l'extraction de `1-site.zip`) |
| 3 | Admin → menu « Événements » → un mariage existant → ouvrir son site | Page de garde directe (pas de flash), textes inchangés, décors comme avant |
| 4 | Thème → « Aperçu » sur un autre modèle | Le site s'affiche dans ce modèle ; rien n'est enregistré |
| 5 | Thème → Musique d'ambiance → déplier, écouter un morceau | Lecture dans l'admin |
| 6 | Sur le site, déposer une photo dans la galerie (téléphone, non connecté) | Envoi accepté (en attente, ou publiée si « Publication immédiate ») |
| 7 | Invités → « Importer » → `Invites_test_import.xlsx` sur un événement de test, puis supprimer les invités importés | Aperçu : 10 à importer, 2 ignorées |
| 8 | Créer un événement « Baptême » de test, ouvrir son site, puis le supprimer | « Invitation au baptême de … » |
| 9 | Partager un lien personnel sur WhatsApp | Aperçu « <prénom>, vous êtes invité(e) au mariage de … » |
| 10 | Ouvrir la galerie d'un événement, recharger la page | 1ʳᵉ fois : shimmers puis photos en fondu ; 2ᵉ fois : affichage immédiat |
| 11 | Depuis un téléphone, envoyer une photo dans la galerie, puis l'ouvrir en grand | Photo nette, dans le bon sens ; fichier d'environ 300 à 600 Ko (clic droit → Enregistrer, ou Gestionnaire de fichiers) |
| 12 | Outils du navigateur (F12) → Réseau → recharger la galerie → cliquer une photo de `/uploads/` | En-tête `Cache-Control: public, max-age=31536000, immutable` |
| 13 | Terminal cPanel : `cd ~/eventcenter-repo/server && source ~/nodevenv/eventcenter-repo/server/*/bin/activate && npm run expire -- --dry-run` | Liste des sites qui seraient désactivés (rien n'est modifié) |
| 14 | Le lendemain : `cat ~/expire.log` | Une ligne datée par nuit, sans erreur de connexion |

---

## 4. En cas de problème

- **Site blanc ou erreur 503** : cPanel → Setup Node.js App → **Restart**, puis lire `~/eventcenter-repo/server/stderr.log`.
- **Musiques muettes** : vérifier que `~/eventcenter-repo/dist/music/` contient 10 fichiers `.mp3`.
- **Retour à la version précédente** : `deploy/README.md`, section 7 « Revenir en arrière » (sauvegarde `code-AAAAMMJJ-HHMM.zip`
  dans `~/sauvegardes-eventcenter`). Aucune donnée n'est à restaurer : la base n'a pas changé.

---

## 5. Licences des musiques

Les 10 morceaux de `dist/music/` sont du domaine public ou sous licence Creative Commons (source : Wikimedia
Commons ; détail dans `src/lib/musicCatalog.json`). Pour les licences « CC BY » (Wagner, Haendel, Vivaldi),
le crédit de l'interprète s'affiche automatiquement en bas du site quand le morceau est choisi.
