# EVENTS ETAN : passage du backend Node (Express) à Laravel

Ce dossier `event-center/` contient :

| Élément | Contenu |
|---|---|
| `src/`, `public/`, `index.html`, `vite.config.ts`, `node_modules/`… | Copie du front React actuel (identique, sauf `vite.config.ts` qui pointe vers Laravel sur le port 8000 et tourne sur le port 5174) |
| `backend/` | Nouveau backend **Laravel 13** (PHP 8.3+), branché sur la **même base Postgres** |
| `backend/database/sql/` | Copie de `server/sql` : `schema.sql` et les migrations SQL numérotées |

**Objectif :** sur o2switch, un backend PHP n'a pas de processus à garder allumé, donc pas de relance Passenger ni d'erreurs 503 « momentanément indisponible ». Le front ne change pas : Laravel expose **exactement les mêmes URL et le même JSON** que l'API Node.

---

## 1. Inventaire : ce que fait le backend Node, et son équivalent Laravel

| # | Fonction (Node : `server/src/…`) | Laravel (`backend/…`) | État |
|---|---|---|---|
| 1 | Connexion Postgres (`db.ts`, pool, délais) | `app/Support/Pg.php` (PDO, `statement_timeout` 20 s, `connect_timeout` 8 s, fuseau UTC) | ✅ fait, testé |
| 2 | Conversion des types node-pg (dates ISO, jsonb, `uuid[]`, booléens) | `Pg::cast()` / `Pg::parseArray()` : même JSON au caractère près | ✅ fait, testé |
| 3 | Connexion / déconnexion / session (`auth/*`) | `AuthController`, `Support/SessionAuth.php` | ✅ fait, testé |
| 4 | Cookie `ec_session` signé (format cookie-parser) | `SessionAuth::sign()` / `unsign()` : **compatible dans les deux sens** (même `SESSION_SECRET`) | ✅ testé : Node → Laravel et Laravel → Node |
| 5 | Mots de passe bcrypt (bcryptjs, `$2a$`) | `password_verify` ; les nouveaux hash sont écrits en `$2a$` (lisibles par Node) | ✅ fait |
| 6 | Anti force brute à la connexion (10 par IP, 5 par compte, 15 min) | `Support/RateLimit.php` (cache fichiers, **partagé** entre requêtes) | ✅ fait |
| 7 | API générique `/api/db/:table` (GET, POST et upsert, PATCH, DELETE ; filtres `eq.` `in.` `is.` `not.` `ilike.`, `order`, `limit`, `count`) | `DbController` + `QueryString` (PHP transforme `eq.id` en `eq_id` : chaîne relue à la main) | ✅ 25 lectures et 25 écritures comparées à Node : **identiques** |
| 8 | Droits : super-admin, client propriétaire, anonyme (policies.ts, ex-RLS Supabase) | `Support/Policies.php` (tables, colonnes, portée, références même mariage) | ✅ fait, refus testés |
| 9 | Livre d'or et galerie : dépôt anonyme modéré ou publication immédiate | `DbController::prepareAnonRow()` / `sectionAutoPublish()` | ✅ fait |
| 10 | API publique invités `/api/public/*` (resolve, link, lookup, register avec quotas et verrou, rsvp-config, pass, responses) | `PublicController` | ✅ fait, testé (inscription, doublon, quota plein, retrouver mon pass, pass) |
| 11 | Numéros de téléphone (Cameroun / international) | `Support/Phone.php` (même logique que `src/lib/phone.ts`) | ✅ fait |
| 12 | Codes courts invités (8) et liens par étape (6) | `Support/ShortCode.php` | ✅ fait |
| 13 | Envoi / suppression de fichiers `/api/upload` (liste blanche, limites par type, dossiers autorisés) | `UploadController` | ✅ testé (PNG ok, SVG refusé, anonyme hors galerie refusé) |
| 14 | Liens courts `/i/<code>` (302) | `ShortLinkController` | ✅ testé |
| 15 | Aperçus WhatsApp / Facebook de `/w/<slug>` (balises Open Graph) | `PreviewController` | ✅ testé (même titre que Node) |
| 16 | Création des comptes clients `/api/admin/clients` | `AdminController` | ✅ fait |
| 17 | Contrôle de vie `/api/health` | `HealthController` (ajoute `"backend":"laravel"`) | ✅ fait |
| 18 | En-têtes de sécurité, contrôle d'origine (anti-CSRF), `Cache-Control` de l'API | `Middleware/SecurityHeaders`, `SameOriginWrites` | ✅ testé (origine étrangère refusée) |
| 19 | Format des erreurs `{data:null, error:{message}}`, messages Postgres 22xxx/23xxx | `bootstrap/app.php` (gestion des exceptions) | ✅ fait. **En plus** : une base injoignable renvoie 503 (le site réessaie tout seul) |
| 20 | Expiration des sites (toutes les heures) | `php artisan sites:expire [--dry-run]` + planificateur | ✅ fait |
| 21 | Purge des sessions, codes courts manquants | `php artisan app:housekeeping` (toutes les 6 h) | ✅ fait |
| 22 | Migrations SQL (`schema_migrations`, verrou, empreintes) | `php artisan db:sql-migrate [--status]` (**même table** : la base reste compatible Node) | ✅ fait |
| 23 | Création du super-admin (`npm run seed`) | `php artisan admin:seed <email> <mot de passe>` | ✅ fait, testé |
| 24 | Service du front compilé (`dist/`) et de `/uploads` par Node | En production : **Apache directement** (voir §3). En développement : Vite | 📝 à faire au déploiement |
| 25 | Lecture des variables cPanel « Setup Node.js App » (`loadAppEnv.ts`) | Inutile : Laravel lit `backend/.env` | ✅ sans objet |

Choix techniques importants :
- **Aucun Eloquent ni migration Laravel** pour le schéma. Le SQL est repris tel quel de l'API Node, ce qui limite le risque, et la base reste utilisable par les deux backends pendant la transition. Les migrations Laravel par défaut (`users`, `sessions`…) ont été **supprimées** : elles auraient écrasé ou contredit les tables existantes.
- **Pas de session ni de cookies chiffrés Laravel**, pas de jeton CSRF Laravel : mêmes protections que Node (cookie signé, SameSite=Lax, contrôle de l'en-tête Origin).
- Les identifiants (uuid) sont générés en PHP, comme Node : la base ne dépend d'aucune extension.

## 2. Revue : sécurité, cache, pagination, architecture

**Sécurité**
- **SQL.** Toutes les valeurs sont passées en paramètres. Les noms de tables et de colonnes viennent d'une liste blanche (`Policies::TABLES`), y compris `select`, `order` et `on_conflict`. `limit` et `offset` sont des entiers bornés.
- **Droits.** Super-admin, propriétaire et visiteur, identiques à Node (comparés réponse par réponse). `users` et `sessions` ne sont jamais accessibles par l'API générique.
- **Sessions.** Le cookie est `httpOnly`, `SameSite=Lax` et `Secure` en production. Sa signature HMAC est vérifiée en temps constant (`hash_equals`). Les jetons font 256 bits et expirent au bout de 30 jours.
- **Connexion.** Limite de 10 essais par IP et 5 par compte en 15 minutes, stockée dans le cache et partagée entre requêtes. Le temps de réponse est le même que le compte existe ou non (hash factice). Les mots de passe sont en bcrypt.
- **IP réelle.** Aucun proxy de confiance par défaut (`config/trustedproxy.php`, réglable par `TRUSTED_PROXIES`). Sans cela, `X-Forwarded-For` permettrait de falsifier son IP et de contourner les limites. C'est testé.
- **CSRF.** Toute écriture venant d'une autre origine est refusée (`SameOriginWrites`), en plus de SameSite.
- **Fichiers envoyés.** Extensions en liste blanche, limites par type, dossiers autorisés par compte, noms aléatoires. **En plus de Node** : le contenu réel est vérifié (`finfo`), donc une page HTML, un SVG ou un script renommé en `.jpg` est refusé.
- **Taille des requêtes.** Corps JSON limité à 1 Mo (`LimitJsonBody`) ; PHP accepte jusqu’à 220 Mo pour les vidéos.
- **Erreurs.** Le format `{data:null, error:{message}}` est conservé. Aucun détail technique n'est renvoyé en production (`APP_DEBUG=false`). Seuls les messages de contrainte Postgres utiles (22xxx et 23xxx) sont transmis.
- **En-têtes.** `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `COOP`, et HSTS en HTTPS.
- **Ce qui n'est pas activé.** Laravel n'a ni session, ni cookies chiffrés, ni jeton CSRF : aucune surface en plus. Les routes `storage/*` et `/up` sont retirées.

**Cache et performance**
- **ETag sur les lectures de l'API** (`ApiEtag`) : une donnée inchangée renvoie `304` sans contenu, comme Express. Combiné avec `Cache-Control: private, no-cache`, le navigateur revalide sans tout retélécharger.
- **Vérifications de droits mémorisées pendant une requête** (`Policies::remember`). Un import de 1 000 invités fait un seul contrôle « propriétaire » au lieu de 1 000. Le mémo est vidé à chaque requête : aucun droit périmé.
- **Import groupé dans une seule transaction**, donc tout ou rien. Avec Node, un import qui échouait au milieu laissait des invités à moitié importés.
- **Production :** lancer `php artisan config:cache` et `route:cache` à chaque déploiement, et activer OPcache (sélecteur PHP o2switch). Le serveur Apache (mod_deflate) compresse le JSON.
- **Fichiers statiques** (front, assets, musiques, uploads) : servis directement par Apache, avec les mêmes durées de cache qu'aujourd'hui (`deploy/uploads.htaccess`).

**Pagination**
- `GET /api/db/:table?limit=n&offset=m` (avec `order` pour un ordre stable).
- **Plafonds :** 500 lignes pour un visiteur, 5 000 par page demandée, et 10 000 lignes sans `limit` pour un compte connecté. Ce dernier est un filet de sécurité mémoire ; un événement réel en est très loin. Le front actuel n'envoie pas d'`offset`, son comportement ne change donc pas.

**Architecture**
- **Code :**
  - `app/Support/` : la logique partagée (accès Postgres, droits, sessions, téléphone, codes courts) ;
  - `app/Http/Controllers/` : une classe par domaine ;
  - `app/Http/Middleware/` : les protections transversales ;
  - `app/Console/Commands/` : les tâches planifiées.
- **Tests (`php artisan test`) :** 18 tests sans base de données (cookie compatible Node, cookie falsifié, IP falsifiée, JSON trop gros, origine étrangère, en-têtes, téléphone, tableaux Postgres, filtres d'URL). La comparaison complète avec Node (50 requêtes) a donné 0 différence.

## 3. Ce qu'il reste à faire

1. **Recette complète dans le navigateur.** Déjà vérifié : connexion, tableau de bord, fiche d'événement, invitation personnelle. À parcourir encore :
   - invités (import Excel, tables, envoi des pass) ;
   - sections, thème et programme ;
   - pointage à l'entrée (scanner) ;
   - galerie (envoi d'un invité) ;
   - livre d'or ;
   - RSVP avec catégories.
2. **Tests avec base de données** (`backend/tests/`) : transformer les scénarios de comparaison Node/Laravel en tests PHPUnit sur une base Postgres de test. Les 18 tests sans base existent déjà.
3. **Limites PHP sur o2switch.** Dans cPanel → Sélecteur de version PHP → Options :
   - PHP 8.3 ou 8.4 ;
   - `upload_max_filesize = 210M` et `post_max_size = 220M` pour les vidéos de 200 Mo ;
   - `memory_limit = 256M` ;
   - extensions `pdo_pgsql`, `mbstring`, `openssl`.
4. **Kit de déploiement Laravel** : script de construction (`composer install --no-dev`, `config:cache`, `route:cache`), zip et LISEZMOI, sur le modèle de `deploy/build.sh`.
5. **Bascule en production** (§4), en gardant l'API Node prête pour un retour arrière.
6. **Ensuite, après une période sans incident** : arrêter l'application Node dans cPanel, retirer le cron `*/2` du contrôle de vie (il devient facultatif) et supprimer `server/`.

## 4. Déploiement prévu sur o2switch

> **Plan complet et kit prêts : voir [`deploy/PLAN-DEPLOIEMENT.md`](deploy/PLAN-DEPLOIEMENT.md)** (construction : `bash event-center/deploy/build-laravel.sh`, installation : `install-laravel.sh`). Le kit installe Laravel dans `~/eventcenter-laravel` (dossier web `public/`, code `backend/` hors ligne) ; la bascule se fait en changeant la racine du domaine dans cPanel. Testé sur un Apache + PHP 8.3 local : HTTPS forcé, `.env` inaccessible, cookie `Secure`, vidéo de 150 Mo acceptée, 304 conservé malgré le suffixe `-gzip` ajouté par Apache.

```
~/eventcenter-laravel/backend/     ← Laravel (hors de public_html : .env et code invisibles du web)
~/public_html/                     ← front compilé (dist/) + uploads/ (inchangé)
~/public_html/.htaccess            ← règles ci-dessous
```

`public_html/.htaccess` (principe) :

```apache
RewriteEngine On
# API, liens courts et aperçus → Laravel
RewriteRule ^(api/|i/[A-Za-z0-9]+$|w/) laravel.php [L,QSA]
# Fichiers existants (assets, musiques, uploads) → servis tels quels
RewriteCond %{REQUEST_FILENAME} -f
RewriteRule ^ - [L]
# Tout le reste → application React
RewriteRule ^ index.html [L]
```

`public_html/laravel.php` est un petit fichier qui charge `~/eventcenter-laravel/backend/public/index.php`. Variables de `backend/.env` en production :

```
APP_ENV=production
APP_DEBUG=false
DB_URL=postgres://<utilisateur>:<mot de passe>@localhost:5432/<base>
SESSION_SECRET=<la MÊME valeur que l'API Node>
COOKIE_SECURE=true
UPLOADS_DIR=/home/<compte>/public_html/uploads
FRONTEND_DIST=/home/<compte>/public_html
SITE_URL=https://events.etan237.com
```

Le même `SESSION_SECRET` garde les administrateurs connectés pendant la bascule. Une seule tâche cron est nécessaire :

```
* * * * * cd ~/eventcenter-laravel/backend && php artisan schedule:run >> /dev/null 2>&1
```

**Retour arrière :** il suffit de remettre l'ancien `.htaccess`, qui renvoie tout vers l'application Node. La base est la même et les sessions restent valides.

## 5. Lancer en local

```bash
cd event-center
bash dev-laravel.sh          # API Laravel sur http://localhost:8000 (Docker, PHP 8.3)
npx vite                     # site sur http://localhost:5174 (relaie /api et /i vers Laravel)
```

Commandes utiles (dans le conteneur) :

```bash
docker exec -w "$PWD/backend" etan-laravel php artisan db:sql-migrate --status
docker exec -w "$PWD/backend" etan-laravel php artisan sites:expire --dry-run
docker exec -w "$PWD/backend" etan-laravel php artisan route:list
```

La machine n'a que PHP 7.4 alors que Laravel 13 demande PHP 8.3. Le script utilise donc l'image Docker `pekegno-php`, qui contient PHP 8.3, pdo_pgsql et composer.
