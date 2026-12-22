#!/bin/bash
# Lance l'API Laravel en local (http://localhost:8000) dans Docker (PHP 8.3).
# La machine n'a que PHP 7.4 ; l'image pekegno-php contient PHP 8.3 + pdo_pgsql + composer.
# Base : conteneur etan-pg (port 5439), démarré au besoin.
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
IMAGE="${LARAVEL_IMAGE:-pekegno-php:latest}"

docker start etan-pg >/dev/null 2>&1 || true

if [ ! -d "$ROOT/backend/vendor" ]; then
  echo "Installation des dépendances PHP (composer install)…"
  docker run --rm -u "$(id -u):$(id -g)" -e COMPOSER_HOME=/tmp/composer \
    -v "$ROOT:$ROOT" -w "$ROOT/backend" --entrypoint composer "$IMAGE" install --no-interaction
fi
if [ ! -f "$ROOT/backend/.env" ]; then
  echo "backend/.env absent : copiez backend/.env.example puis complétez-le." >&2
  exit 1
fi

docker rm -f etan-laravel >/dev/null 2>&1 || true
docker run -d --name etan-laravel --network host -u "$(id -u):$(id -g)" \
  -v "$ROOT:$ROOT" -w "$ROOT/backend/public" --entrypoint php "$IMAGE" \
  -d upload_max_filesize=210M -d post_max_size=220M \
  -S 0.0.0.0:8000 ../vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php >/dev/null

sleep 1
echo "API Laravel : http://localhost:8000/api/health → $(curl -s localhost:8000/api/health)"
echo "Journal : docker logs -f etan-laravel   |   backend/storage/logs/laravel.log"
