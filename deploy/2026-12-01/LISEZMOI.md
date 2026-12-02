> ℹ **Déployé le 1ᵉʳ décembre.** Version suivante : dossier `2026-12-02/` (paquets de celui-ci retirés).

# Mise à jour du 1ᵉʳ décembre 2026 — events.etan237.com

Version : commit `b7d2b1d` (branche `main`, poussée sur GitHub).
À appliquer **sur la version du 29 novembre déjà en ligne**. Remplace aussi la mise à jour légère du 30 novembre
(désactivation des sites expirés) : inutile de l'avoir faite, elle est incluse ici.
**Aucune migration de base**, aucune nouvelle dépendance serveur.

**Paquet léger (≈ 2 Mo)** : les 10 musiques proposées (≈ 32 Mo), déjà sur le serveur depuis le 29 novembre, ne
sont plus renvoyées ; le script les **conserve** en remplaçant le site.

---

## Contenu du dossier

| Fichier | Rôle |
|---|---|
| **`eventcenter-COMPLET.zip`** | **Le seul fichier à envoyer sur o2switch** (contient tout ce qui suit) |
| `maj-o2switch.sh` | Script de mise à jour (sauvegardes, migrations, fichiers, dépendances, redémarrage, vérifications) — nouveau : garde `dist/music` |
| `1-site.zip` | Site compilé (sans les musiques) → `~/eventcenter-repo/dist` |
| `2-api.zip` | API compilée → `~/eventcenter-repo/server` |
| `3-sql.zip` | Migrations 18 à 21 (déjà appliquées : rien de nouveau) |
| `uploads.htaccess` | Seulement si les photos étaient servies par Apache (pas le cas actuellement) |
| `SHA256SUMS.txt` | Empreintes pour vérifier que les fichiers sont arrivés intacts |

---

## 1. Ce qui change depuis le 29 novembre

**Galerie : photo ou vidéo prise directement avec la caméra**
- « Prendre une photo ou vidéo » : sur téléphone, ouvre l'appareil photo (caméra arrière, photo ou vidéo) ;
  sur ordinateur, fenêtre webcam (aperçu, déclencheur, changement de caméra).
- « Choisir dans la galerie » : plusieurs photos / vidéos d'un coup, avec progression ; plusieurs envois
  possibles sans recharger la page.

**Sites expirés désactivés automatiquement** : un site dont le délai est dépassé (fin d'accès passée, ou
14 jours après sa dernière étape sans date de fin) passe en « inactif » — par l'API au démarrage puis toutes
les heures, et par une tâche cron chaque nuit (étape 4 ci-dessous). Pour rouvrir un site : repousser d'abord sa
date de fin d'accès, puis le réactiver.

---

## 2. Mise à jour

1. cPanel → **Gestionnaire de fichiers** : vider le dossier `~/maj` (le créer s'il n'existe pas).
2. Y envoyer **`eventcenter-COMPLET.zip`**, puis clic droit → **Extract**.
3. cPanel → **Terminal** :

   ```bash
   cd ~/maj && bash maj-o2switch.sh
   ```

   À l'étape 3/8, le script doit afficher **« ✓ Musiques conservées (10 fichiers) »**.
   (Si la base vient d'être exportée via phpPgAdmin : `SKIP_DUMP=1 bash maj-o2switch.sh`.)
4. **Tâche cron (une seule fois)** — à sauter si elle a déjà été ajoutée le 30 novembre : cPanel → **Tâches
   Cron** → « Ajouter une nouvelle tâche cron » → Paramètres communs **Une fois par jour** (Heure = 3), puis
   coller **telle quelle** :

   ```bash
   PATH=$PATH:/usr/sbin:/usr/local/bin; cd ~/eventcenter-repo/server && $(ls -d ~/nodevenv/eventcenter-repo/server/*/bin/node | sort -V | tail -1) dist/expire.js >> ~/expire.log 2>&1
   ```

   Test immédiat : coller la même commande dans le **Terminal**, puis `cat ~/expire.log`
   (« aucun site expiré » ou la liste des sites désactivés).

---

## 3. Vérifications après la mise en ligne (5 minutes)

| # | Vérification | Attendu |
|---|---|---|
| 1 | Ouvrir `https://events.etan237.com/` | Accueil normal |
| 2 | Ouvrir `https://events.etan237.com/music/canon-pachelbel.mp3` | Le morceau se lit (musiques bien conservées) |
| 3 | Sur un **téléphone**, galerie d'un événement → « Prendre une photo ou vidéo » | L'appareil photo s'ouvre ; la photo prise est envoyée (en attente, ou publiée si « Publication immédiate ») |
| 4 | Même bouton, choisir **Vidéo** dans l'appareil photo, filmer quelques secondes | Vidéo envoyée |
| 5 | Sur un **ordinateur** avec webcam, même bouton | Fenêtre webcam ; le navigateur demande l'autorisation ; la photo est envoyée |
| 6 | « Choisir dans la galerie » → sélectionner 3 photos | « Envoi… 1 / 3 » puis « Merci ! 3 médias envoyés… » |
| 7 | Terminal : `cat ~/expire.log` (après le test de l'étape 4) | Une ligne datée, sans erreur de connexion |
| 8 | Admin → Événements | Les événements dont le délai est dépassé apparaissent inactifs |

---

## 4. En cas de problème

- **Musiques muettes** (vérification 2) : le serveur n'avait pas `dist/music`. Régénérer le paquet avec les
  musiques sur le PC (`WITH_MUSIC=1 SKIP_CI=1 bash deploy/build.sh`) et relancer la mise à jour.
- **Site blanc ou erreur 503** : cPanel → Setup Node.js App → **Restart**, puis lire `~/eventcenter-repo/server/stderr.log`.
- **Retour à la version précédente** : `deploy/README.md`, section 7 « Revenir en arrière » (sauvegarde
  `code-AAAAMMJJ-HHMM.zip` dans `~/sauvegardes-eventcenter`). La base n'a pas changé.
