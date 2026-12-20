#!/usr/bin/env bash
# =====================================================================
# EVENTS ETAN (version Laravel) — construction du kit de déploiement o2switch
# Usage (depuis la racine du projet) :   bash event-center/deploy/build-laravel.sh
#   KIT=AAAA-MM-JJ  nom du dossier du kit (par défaut : date du jour + « -laravel »)
#
# Produit event-center/deploy/<kit>/ :
#   eventcenter-laravel.zip   backend/ (Laravel + vendor, sans .env) + public/ (site compilé)
#   install-laravel.sh        installation / mise à jour sur le serveur
#   uploads.htaccess          protection du dossier des photos
#   LISEZMOI.md               plan de déploiement complet
#   SHA256SUMS.txt            empreintes
# Les musiques (≈ 32 Mo) et les photos ne sont PAS dans le zip : le script
# d'installation reprend celles déjà en place sur le serveur.
# PHP 8.3 + composer : via Docker (image pekegno-php), la machine n'ayant que PHP 7.4.
# =====================================================================
set -euo pipefail

EC="$(cd "$(dirname "$0")/.." && pwd)"           # event-center/
ROOT="$(cd "$EC/.." && pwd)"
KIT="${KIT:-$(date +%Y-%m-%d)-laravel}"
OUT="$EC/deploy/$KIT"
mkdir -p "$HOME/.cache/composer-etan"
IMAGE="${LARAVEL_IMAGE:-pekegno-php:latest}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "==> 1/6 Tests du backend Laravel"
docker run --rm -u "$(id -u):$(id -g)" -v "$EC:$EC" -w "$EC/backend" --entrypoint php "$IMAGE" artisan test >/dev/null \
  || { echo "Tests en échec : php artisan test" >&2; exit 1; }

echo "==> 2/6 Vérification TypeScript + build du site"
( cd "$EC" && npm run build >/dev/null )

echo "==> 3/6 Site compilé (sans photos ni musiques)"
mkdir -p "$WORK/kit/public"
cp -r "$EC/dist/." "$WORK/kit/public/"
rm -rf "$WORK/kit/public/uploads" "$WORK/kit/public/music"
cp "$EC/deploy/web/index.php" "$EC/deploy/web/.htaccess" "$WORK/kit/public/"

echo "==> 4/6 Backend Laravel (dépendances de production uniquement)"
mkdir -p "$WORK/kit/backend"
( cd "$EC/backend" && tar --exclude=./vendor --exclude=./.env --exclude=./node_modules \
    --exclude='./storage/logs/*' --exclude='./storage/framework/cache/data/*' \
    --exclude='./storage/framework/views/*' --exclude='./storage/framework/sessions/*' \
    --exclude='./bootstrap/cache/*.php' --exclude=./tests --exclude=./.phpunit.cache \
    -cf - . ) | tar -xf - -C "$WORK/kit/backend"
docker run --rm -u "$(id -u):$(id -g)" -e COMPOSER_HOME="$HOME/.cache/composer-etan" -v "$HOME/.cache/composer-etan:$HOME/.cache/composer-etan" -v "$WORK:$WORK" -w "$WORK/kit/backend" \
  --entrypoint composer "$IMAGE" install --no-dev --optimize-autoloader --no-interaction --quiet
rm -f "$WORK/kit/backend/public/index.php" "$WORK/kit/backend/public/.htaccess"
[ -f "$WORK/kit/backend/.env" ] && { echo "ERREUR : .env dans le kit" >&2; exit 1; }

echo "==> 5/6 Assemblage du kit → $OUT"
mkdir -p "$OUT"
rm -f "$OUT/eventcenter-laravel.zip"
( cd "$WORK/kit" && zip -qr -X "$OUT/eventcenter-laravel.zip" backend public )
cp "$EC/deploy/install-laravel.sh" "$OUT/"
cp "$ROOT/deploy/uploads.htaccess" "$OUT/"
cp "$EC/deploy/PLAN-DEPLOIEMENT.md" "$OUT/LISEZMOI.md"
( cd "$OUT" && sha256sum eventcenter-laravel.zip install-laravel.sh uploads.htaccess > SHA256SUMS.txt )

echo "==> 6/6 Contrôles"
LIST="$(unzip -l "$OUT/eventcenter-laravel.zip")"
grep -q "backend/vendor/autoload.php" <<<"$LIST" || { echo "vendor absent" >&2; exit 1; }
grep -q "public/index.html" <<<"$LIST" || { echo "site absent" >&2; exit 1; }
if grep -qE "(^|/)\.env$|public/uploads/|backend/tests/|backend/vendor/.*/(phpunit|mockery)/" <<<"$LIST"; then echo "Fichier interdit dans le zip" >&2; exit 1; fi
ls -lh "$OUT"
echo "Kit prêt : $OUT"
