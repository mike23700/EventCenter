# EVENTS ETAN : déploiement de la version Laravel sur o2switch

> Principe : **Laravel s'installe à côté du site actuel**, sans y toucher. On le teste sur un sous-domaine, puis on bascule le domaine en changeant **un seul réglage dans cPanel** (le dossier racine). Le retour arrière consiste à remettre l'ancien dossier. La base de données, les photos et les sessions sont **les mêmes** pour les deux versions : personne n'est déconnecté et rien n'est copié.

Durée estimée : 30 à 45 minutes. La coupure pour les invités est d'environ une minute, au moment de la bascule.

---

## Ce qui change sur le serveur

| | Aujourd'hui (Node) | Après la bascule (Laravel) |
|---|---|---|
| Dossier racine du domaine | dossier actuel (avec les lignes Passenger) | `~/eventcenter-laravel/public` |
| API | application Node (Setup Node.js App) | PHP : `~/eventcenter-laravel/backend` |
| Site, polices, musiques | servis par Node | servis directement par Apache |
| Photos (`/uploads`) | `~/eventcenter-repo/public/uploads` | **le même dossier** (lien `public/uploads`) |
| Base Postgres | `DATABASE_URL` | **la même** (reprise automatiquement) |
| Tâches automatiques | dans le processus Node | cron `schedule:run` chaque minute |
| Contrôle de vie toutes les 2 min | indispensable | facultatif (plus de mise en veille) |

`~/eventcenter-repo` (Node) **n'est ni modifié ni supprimé** : c'est le retour arrière.

---

## Étape 1 : préparer PHP (cPanel, 5 minutes)

1. Allez dans **cPanel → Sélecteur de version PHP**, ou **MultiPHP Manager** s'il existe.
   - Si MultiPHP Manager est disponible, choisissez **PHP 8.3** (ou 8.4) **pour le seul domaine** `events.etan237.com`, afin de ne pas toucher aux autres sites du compte.
   - Sinon, le sélecteur s'applique à tout le compte. Vérifiez ensuite que portfolio et suggestion-box marchent toujours.
2. Dans l'onglet **Extensions**, cochez : `pdo_pgsql`, `pgsql`, `mbstring`, `fileinfo`, `openssl`, `tokenizer`, `ctype`, `opcache`.
3. Dans l'onglet **Options**, réglez :
   - `upload_max_filesize = 210M` et `post_max_size = 220M` (vidéos de 200 Mo) ;
   - `memory_limit = 256M` ;
   - `max_execution_time = 300` et `max_input_time = 300` (envoi d'une grosse vidéo en 4G).

## Étape 2 : envoyer et installer le kit (Terminal, 10 minutes)

1. Dans le **Gestionnaire de fichiers**, créez le dossier `~/maj-laravel` (ou videz-le) et envoyez-y les 5 fichiers du kit :
   - `eventcenter-laravel.zip` ;
   - `install-laravel.sh` ;
   - `uploads.htaccess` ;
   - `SHA256SUMS.txt` ;
   - `LISEZMOI.md`.

   **Ne pas extraire le zip** : le script s'en charge.
2. Dans le **Terminal** cPanel :
   ```bash
   cd ~/maj-laravel && bash install-laravel.sh
   ```
   Le script fait tout ceci :
   - il vérifie le kit, PHP et ses extensions ;
   - il reprend la base, le secret de session et le dossier des photos de l'application Node ;
   - il **sauvegarde la base** dans `~/sauvegardes-eventcenter` ;
   - il installe Laravel dans `~/eventcenter-laravel` et crée `backend/.env` en production ;
   - il relie les photos et copie les musiques ;
   - il applique les migrations (il n'y en a aucune en attente aujourd'hui) et prépare les caches.

   **Le site en ligne ne change pas.**
3. Notez les deux lignes affichées à la fin : le **dossier web** et la **ligne de tâche cron**.

> En cas d'erreur de sauvegarde (`pg_dump`) : exportez la base depuis phpPgAdmin, puis relancez avec `SKIP_DUMP=1 bash install-laravel.sh`.

## Étape 3 : tester sur un sous-domaine (15 minutes)

1. Allez dans **cPanel → Domaines → Créer un domaine** et saisissez `test.etan237.com`.
   - Décochez « partager la racine ».
   - Racine : `eventcenter-laravel/public`.
2. Allez dans **cPanel → SSL/TLS Status** et lancez **Run AutoSSL** pour obtenir le HTTPS du sous-domaine. Il peut falloir quelques minutes.
3. Vérifications automatiques :
   ```bash
   cd ~/maj-laravel && TEST_URL=https://test.etan237.com SKIP_DUMP=1 bash install-laravel.sh
   ```
   Le résultat doit montrer : `"backend":"laravel"`, « Liste des invités protégée » et « .env inaccessible ».
4. Vérifications à la main sur `https://test.etan237.com` :
   - [ ] connexion admin, puis tableau de bord et un événement ;
   - [ ] ajouter, modifier puis supprimer un invité de test ; importer un petit fichier Excel ;
   - [ ] sections, thème, programme, puis enregistrement ;
   - [ ] ouvrir l'invitation d'un invité (`/w/<slug>?i=<code>`), puis « Voir mon pass » ;
   - [ ] réserver sa place (RSVP) avec un numéro de test, puis « Retrouver mon pass » ;
   - [ ] déposer une photo dans la galerie, et un message dans le livre d'or ;
   - [ ] pointage à l'entrée (scanner un QR) ;
   - [ ] un lien court `/i/<code>` ;
   - [ ] la musique du thème joue.

   Tout ce qui est fait sur le sous-domaine touche **la vraie base**. Utilisez un événement de test et supprimez vos essais.

## Étape 4 : bascule du domaine (5 minutes, à faire en heure creuse)

1. Allez dans **cPanel → Tâches Cron** :
   - ajoutez la ligne affichée par le script (chaque minute) :
     ```
     * * * * * cd ~/eventcenter-laravel/backend && /chemin/vers/php artisan schedule:run >> /dev/null 2>&1
     ```
   - gardez pour l'instant la ligne `*/2 … /api/health`. Elle reste utile pour surveiller la base.
2. Allez dans **cPanel → Domaines**. Sur la ligne `events.etan237.com`, cliquez sur **Gérer**, puis **notez la racine actuelle** : c'est votre retour arrière. Remplacez-la par `eventcenter-laravel/public` et enregistrez.
3. Allez dans **cPanel → Setup Node.js App**, puis cliquez sur **Stop App** pour l'application `eventcenter-repo/server`. **Ne la supprimez pas.**
4. Vérifiez tout de suite :
   ```bash
   curl -s https://events.etan237.com/api/health      # doit contenir "backend":"laravel"
   grep -i passenger ~/eventcenter-laravel/public/.htaccess || echo "OK : pas de Passenger"
   ```
5. Refaites rapidement la recette de l'étape 3 sur `https://events.etan237.com`. Les administrateurs déjà connectés **restent connectés**, grâce au même `SESSION_SECRET`.
6. Supprimez le sous-domaine `test.etan237.com` (cPanel → Domaines).

## Étape 5 : surveiller les jours suivants

- **Erreurs :** `ls ~/eventcenter-laravel/backend/storage/logs/`, puis `tail -50 ~/eventcenter-laravel/backend/storage/logs/laravel-AAAA-MM-JJ.log`.
- **Tâches automatiques :** `cd ~/eventcenter-laravel/backend && php artisan sites:expire --dry-run`.
- **Après 1 à 2 semaines sans incident :**
  - retirez la ligne cron `*/2 … /api/health` ;
  - supprimez l'application Node dans Setup Node.js App, puis `~/eventcenter-repo` (sans toucher à `public/uploads`, toujours utilisé) ;
  - envisagez ensuite de déplacer les photos dans `~/eventcenter-laravel`.

---

## Revenir en arrière (2 minutes)

1. Allez dans **cPanel → Domaines → events.etan237.com → Gérer** et remettez **l'ancienne racine** notée à l'étape 4.
2. Allez dans **cPanel → Setup Node.js App** et cliquez sur **Start App**.
3. Désactivez la ligne cron `schedule:run`.

La base et les photos étant communes, rien n'est perdu : ce qui a été fait sous Laravel reste visible avec Node.

**Pour revenir à la version Laravel précédente** (après une mise à jour ratée) :

```bash
cd ~ && mv eventcenter-laravel eventcenter-laravel.raté && mv eventcenter-laravel.ancien eventcenter-laravel
cd ~/eventcenter-laravel/backend && php artisan config:cache && php artisan route:cache
```

## Mises à jour suivantes

Il suffit de construire un nouveau kit (`bash event-center/deploy/build-laravel.sh`), puis de l'envoyer dans `~/maj-laravel` et de lancer `bash install-laravel.sh`. Le `.env` et les journaux sont conservés, et l'ancienne version reste dans `~/eventcenter-laravel.ancien`.

## Sécurité : points vérifiés par le kit

- **Code hors ligne :** `backend/` est **hors** du dossier web. `.env`, le code et les journaux ne sont jamais accessibles. Le `.htaccess` refuse en plus les fichiers `.env`, `.log`, `.sql`, `.zip` et `.md`.
- **Erreurs :** `APP_DEBUG=false` (aucun détail technique affiché).
- **HTTPS :** forcé, avec `COOKIE_SECURE=true` et HSTS.
- **IP :** `TRUSTED_PROXIES` est vide, donc l'IP des visiteurs ne peut pas être falsifiée (limites anti force brute).
- **Photos :** le dossier n'exécute aucun script et ne sert que les images, vidéos et sons (`uploads.htaccess`).
- **Kit :** il ne contient ni `.env`, ni photos, ni tests. Ses empreintes sont vérifiées avant l'installation.
