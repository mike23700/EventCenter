#!/usr/bin/env bash
# =====================================================================
# EVENTS ETAN — installation / mise à jour de la version LARAVEL sur o2switch
#
# À lancer dans le Terminal cPanel, depuis le dossier où vous avez envoyé le kit :
#     cd ~/maj-laravel && bash install-laravel.sh
#
# Ce script NE TOUCHE PAS au site en ligne : il installe Laravel à côté, dans
# ~/eventcenter-laravel. Le site ne bascule que lorsque vous changez le
# dossier racine du domaine dans cPanel (voir LISEZMOI.md, étape « Bascule »).
# Relancé plus tard avec un nouveau kit, il fait la mise à jour (le .env, les
# journaux et les réglages sont conservés ; l'ancienne version est gardée
# pour un retour arrière).
#
# Options :
#   SKIP_DUMP=1   sans pg_dump (base déjà exportée via phpPgAdmin)
#   TEST_URL=https://test.etan237.com   vérifie aussi cette adresse en ligne
# =====================================================================
set -euo pipefail

LARA="$HOME/eventcenter-laravel"
NODE_APP="$HOME/eventcenter-repo"            # installation Node actuelle (inchangée)
NODE_APP_ROOT_REL="eventcenter-repo/server"
DOMAIN="events.etan237.com"
MAJ="$(cd "$(dirname "$0")" && pwd)"
STAMP="$(date +%Y%m%d-%H%M)"
BACKUP="$HOME/sauvegardes-eventcenter"

say()  { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }
ok()   { printf '    \033[0;32m✓ %s\033[0m\n' "$*"; }
warn() { printf '    \033[0;35m! %s\033[0m\n' "$*"; }
die()  { printf '\n\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------------
say "0/8 Vérifications"
for f in eventcenter-laravel.zip uploads.htaccess SHA256SUMS.txt; do
  [ -f "$MAJ/$f" ] || die "$f manquant dans $MAJ."
done
( cd "$MAJ" && sha256sum -c --quiet SHA256SUMS.txt ) || die "Kit abîmé pendant l'envoi (empreintes différentes) : renvoyez les fichiers."
ok "Kit complet et intact"

# PHP ≥ 8.3 avec les extensions nécessaires (CLI ; le site web utilise la
# version choisie dans cPanel → Sélecteur PHP / MultiPHP).
PHP=""
for c in php /usr/local/bin/php /opt/alt/php85/usr/bin/php /opt/alt/php84/usr/bin/php /opt/alt/php83/usr/bin/php \
         /opt/cpanel/ea-php85/root/usr/bin/php /opt/cpanel/ea-php84/root/usr/bin/php /opt/cpanel/ea-php83/root/usr/bin/php; do
  if command -v "$c" >/dev/null 2>&1 && "$c" -r 'exit(PHP_VERSION_ID >= 80300 ? 0 : 1);' 2>/dev/null; then
    PHP="$(command -v "$c")"; break
  fi
done
[ -n "$PHP" ] || die "PHP 8.3 ou plus introuvable. cPanel → Sélecteur de version PHP : choisissez 8.3 (ou 8.4), puis relancez."
MISSING=""
for ext in pdo_pgsql mbstring fileinfo openssl tokenizer ctype; do
  "$PHP" -m 2>/dev/null | grep -qix "$ext" || MISSING="$MISSING $ext"
done
[ -z "$MISSING" ] || die "Extensions PHP manquantes :$MISSING → cPanel → Sélecteur de version PHP → Extensions, cochez-les puis relancez."
ok "PHP $("$PHP" -r 'echo PHP_VERSION;') ($PHP) avec pdo_pgsql, mbstring, fileinfo"

# Réglages repris de l'application Node (cPanel → Setup Node.js App →
# Environment variables), à défaut de son server/.env, à défaut demandés.
SELECTOR_JSON=""
command -v cloudlinux-selector >/dev/null 2>&1 && SELECTOR_JSON="$(cloudlinux-selector get --json --interpreter nodejs 2>/dev/null || true)"
nodeenv() {
  local name="$1" v=""
  if [ -n "$SELECTOR_JSON" ]; then
    v="$(printf '%s' "$SELECTOR_JSON" | "$PHP" -r '
      $j = json_decode(stream_get_contents(STDIN), true) ?: [];
      $raw = $j["data"] ?? $j["apps"] ?? $j; $list = array_is_list($raw) ? $raw : array_values($raw);
      foreach ($list as $a) {
        $root = rtrim((string) ($a["app_root"] ?? $a["appRoot"] ?? ""), "/");
        if (str_ends_with($root, $argv[1])) { $env = $a["env_vars"] ?? $a["envVars"] ?? []; echo (string) ($env[$argv[2]] ?? ""); break; }
      }' "$NODE_APP_ROOT_REL" "$name" 2>/dev/null || true)"
  fi
  if [ -z "$v" ] && [ -f "$NODE_APP/server/.env" ]; then
    v="$(grep -E "^$name=" "$NODE_APP/server/.env" | tail -1 | cut -d= -f2- | sed -e "s/^[\"']//" -e "s/[\"']$//")"
  fi
  printf '%s' "$v"
}
envval() { [ -f "$LARA/backend/.env" ] && grep -E "^$1=" "$LARA/backend/.env" | tail -1 | cut -d= -f2- | sed -e "s/^[\"']//" -e "s/[\"']$//" || true; }

DB_URL="$(envval DB_URL)"; [ -n "$DB_URL" ] || DB_URL="$(nodeenv DATABASE_URL)"
if [ -z "$DB_URL" ]; then
  read -r -s -p "    Collez DATABASE_URL (cPanel → Setup Node.js App → Environment variables) : " DB_URL; echo
fi
[ -n "$DB_URL" ] || die "Adresse de la base vide."
psql "$DB_URL" -Atc "select 1" >/dev/null 2>&1 || die "Connexion à la base impossible (vérifiez DATABASE_URL)."
SECRET="$(envval SESSION_SECRET)"; [ -n "$SECRET" ] || SECRET="$(nodeenv SESSION_SECRET)"
if [ "${#SECRET}" -lt 32 ]; then
  read -r -s -p "    Collez SESSION_SECRET (MÊME valeur que l'application Node, 32 caractères minimum) : " SECRET; echo
fi
[ "${#SECRET}" -ge 32 ] || die "SESSION_SECRET trop court."
case "$DB_URL$SECRET" in *"'"*) die "Apostrophe dans DATABASE_URL ou SESSION_SECRET : non pris en charge, changez la valeur.";; esac
ok "Base de données joignable, secret de session repris"

# Dossier des photos de l'application Node (le même sera utilisé).
# Mise à jour : celui du .env Laravel (l'application Node peut avoir été supprimée).
UPL="$(envval UPLOADS_DIR)"
if [ -z "$UPL" ]; then
  UPL_REL="$(nodeenv UPLOADS_DIR)"; UPL_REL="${UPL_REL:-../public/uploads}"
  case "$UPL_REL" in /*) UPL="$UPL_REL" ;; *) UPL="$(cd "$NODE_APP/server" 2>/dev/null && realpath -m "$UPL_REL" || true)" ;; esac
fi
[ -n "$UPL" ] && [ -d "$UPL" ] || die "Dossier des photos introuvable ($UPL). Vérifiez UPLOADS_DIR de l'application Node."
ok "Photos : $UPL ($(du -sh "$UPL" | cut -f1))"

# ---------------------------------------------------------------------
say "1/8 Sauvegardes → $BACKUP"
mkdir -p "$BACKUP"
if [ "${SKIP_DUMP:-0}" = "1" ]; then
  warn "pg_dump ignoré (SKIP_DUMP=1)"
else
  pg_dump "$DB_URL" > "$BACKUP/base-$STAMP.sql" \
    || { rm -f "$BACKUP/base-$STAMP.sql"; die "pg_dump a échoué. Exportez la base via phpPgAdmin puis relancez : SKIP_DUMP=1 bash install-laravel.sh"; }
  ok "Base : base-$STAMP.sql ($(du -h "$BACKUP/base-$STAMP.sql" | cut -f1))"
fi

# ---------------------------------------------------------------------
say "2/8 Extraction de la nouvelle version"
NEW="$LARA.new"
rm -rf "$NEW" && mkdir -p "$NEW"
unzip -q "$MAJ/eventcenter-laravel.zip" -d "$NEW"
[ -f "$NEW/backend/vendor/autoload.php" ] && [ -f "$NEW/public/index.html" ] || die "Zip incomplet."
if [ -d "$LARA" ]; then
  # Mise à jour : réglages et données locales conservés.
  [ -f "$LARA/backend/.env" ] && cp -p "$LARA/backend/.env" "$NEW/backend/.env"
  [ -d "$LARA/backend/storage/logs" ] && cp -rp "$LARA/backend/storage/logs/." "$NEW/backend/storage/logs/" 2>/dev/null || true
  ok "Mise à jour d'une installation existante (.env et journaux conservés)"
else
  ok "Première installation"
fi
mkdir -p "$NEW/backend/storage/logs" "$NEW/backend/storage/framework/cache/data" \
         "$NEW/backend/storage/framework/views" "$NEW/backend/storage/framework/sessions" "$NEW/backend/bootstrap/cache"
chmod -R u+rwX,go-w "$NEW"
chmod 600 "$NEW/backend/.env" 2>/dev/null || true

# ---------------------------------------------------------------------
say "3/8 Réglages (backend/.env)"
if [ ! -f "$NEW/backend/.env" ]; then
  SITE_URL="$(nodeenv SITE_URL)"; SITE_URL="${SITE_URL:-https://$DOMAIN}"
  umask 077
  cat > "$NEW/backend/.env" <<ENV
APP_NAME="EVENTS ETAN"
APP_ENV=production
APP_KEY=
APP_DEBUG=false
APP_URL=$SITE_URL
APP_LOCALE=fr
APP_FALLBACK_LOCALE=fr

LOG_CHANNEL=daily
LOG_LEVEL=warning
LOG_DAILY_DAYS=14

DB_CONNECTION=pgsql
DB_URL='$DB_URL'

SESSION_DRIVER=array
CACHE_STORE=file
QUEUE_CONNECTION=sync

SESSION_SECRET='$SECRET'
COOKIE_SECURE=true
UPLOADS_DIR=$UPL
FRONTEND_DIST=$LARA/public
SITE_URL=$SITE_URL
TRUSTED_PROXIES=
ENV
  umask 022
  ( cd "$NEW/backend" && "$PHP" artisan key:generate --force --no-interaction >/dev/null )
  ok ".env créé (mêmes base, secret et photos que l'application Node)"
else
  ok ".env existant conservé"
fi
grep -q "^APP_DEBUG=false" "$NEW/backend/.env" || warn "APP_DEBUG n'est pas à false dans .env : à corriger (les erreurs seraient détaillées en ligne)."

# ---------------------------------------------------------------------
say "4/8 Photos et musiques"
ln -sfn "$UPL" "$NEW/public/uploads"
if [ -f "$UPL/.htaccess" ] && ! cmp -s "$UPL/.htaccess" "$MAJ/uploads.htaccess"; then
  cp "$UPL/.htaccess" "$BACKUP/uploads-htaccess-$STAMP.bak"
fi
cp "$MAJ/uploads.htaccess" "$UPL/.htaccess"
ok "public/uploads → $UPL (protection .htaccess installée)"
MUSIC_SRC=""
for d in "$LARA/public/music" "$NODE_APP/dist/music"; do
  [ -d "$d" ] && [ -n "$(ls -A "$d" 2>/dev/null)" ] && { MUSIC_SRC="$d"; break; }
done
if [ -n "$MUSIC_SRC" ]; then
  cp -r "$MUSIC_SRC" "$NEW/public/music"
  ok "Musiques reprises de $MUSIC_SRC ($(ls "$NEW/public/music" | wc -l) fichiers)"
else
  warn "Aucune musique trouvée : les musiques proposées du thème ne joueront pas."
fi

# ---------------------------------------------------------------------
say "5/8 Base de données (migrations SQL, même table que Node)"
( cd "$NEW/backend" && "$PHP" artisan db:sql-migrate --no-interaction ) || die "Migration en erreur (rien n'a été remplacé)."
ok "Base à jour"

# ---------------------------------------------------------------------
say "6/8 Optimisation (caches de configuration et de routes)"
( cd "$NEW/backend" && "$PHP" artisan config:cache >/dev/null && "$PHP" artisan route:cache >/dev/null ) \
  || die "Mise en cache impossible : vérifiez backend/.env."
( cd "$NEW/backend" && "$PHP" artisan sites:expire --dry-run | sed 's/^/    /' )
ok "Caches prêts"

# ---------------------------------------------------------------------
say "7/8 Mise en place"
if [ -d "$LARA" ]; then
  rm -rf "$LARA.ancien"
  mv "$LARA" "$LARA.ancien"
fi
mv "$NEW" "$LARA"
# Les chemins mis en cache pointaient vers .new : on les régénère.
( cd "$LARA/backend" && "$PHP" artisan config:cache >/dev/null && "$PHP" artisan route:cache >/dev/null )
if grep -qiE "^[^#]*Passenger|CLOUDLINUX PASSENGER" "$LARA/public/.htaccess"; then
  warn "Des lignes PASSENGER sont présentes dans public/.htaccess : arrêtez l'application Node (Setup Node.js App → Stop)."
fi
if [ -d "$LARA.ancien" ]; then ok "Installé dans $LARA (version précédente gardée : $LARA.ancien)"; else ok "Installé dans $LARA"; fi

# ---------------------------------------------------------------------
say "8/8 Vérifications"
( cd "$LARA/backend" && "$PHP" artisan db:sql-migrate --status | tail -1 | sed 's/^/    /' )
if [ -n "${TEST_URL:-}" ]; then
  h="$(curl -s "$TEST_URL/api/health" || true)"
  printf '%s' "$h" | grep -q '"backend":"laravel"' && ok "$TEST_URL/api/health → $h" || warn "$TEST_URL/api/health → $h"
  g="$(curl -s "$TEST_URL/api/db/guests" || true)"
  printf '%s' "$g" | grep -q "Accès refusé" && ok "Liste des invités protégée" || warn "Réponse inattendue de /api/db/guests : $g"
  e="$(curl -s -o /dev/null -w '%{http_code}' "$TEST_URL/.env" || true)"
  [ "$e" = "403" ] || [ "$e" = "404" ] && ok ".env inaccessible en ligne ($e)" || warn ".env répond $e : à corriger immédiatement"
fi

printf '\n\033[1;32mInstallation terminée — le site en ligne n'"'"'a PAS changé.\033[0m\n'
printf 'Dossier web à utiliser : %s/public\n' "$LARA"
printf 'Tâche cron (cPanel → Tâches Cron, chaque minute) :\n'
printf '  * * * * * cd %s/backend && %s artisan schedule:run >> /dev/null 2>&1\n' "$LARA" "$PHP"
printf 'Étapes suivantes : LISEZMOI.md (test sur sous-domaine, puis bascule).\n'
