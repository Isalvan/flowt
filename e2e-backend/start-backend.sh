#!/usr/bin/env bash
# Starts aether-backend for the end-to-end tests: disposable PostgreSQL database, no Redis,
# RabbitMQ or Reverb (file cache and sessions, synchronous queue, broadcasts to the log).
# Usage: e2e-backend/start-backend.sh <aether-backend checkout>   (PHP 8.5 and Composer on PATH)
# Database: DB_HOST/DB_PORT/DB_DATABASE/DB_USERNAME/DB_PASSWORD (defaults match the workflow).
set -euo pipefail
backend="$(cd "$1" && pwd)"
seed="$(cd "$(dirname "$0")" && pwd)/seed.php"
cd "$backend"

cat > .env <<ENV
APP_NAME=AetherBackend
APP_ENV=local
APP_KEY=
APP_DEBUG=true
APP_URL=http://localhost:8000
APP_LOCALE=es
APP_FALLBACK_LOCALE=en
LOG_CHANNEL=single
LOG_LEVEL=warning
DB_CONNECTION=pgsql
DB_HOST=${DB_HOST:-127.0.0.1}
DB_PORT=${DB_PORT:-5432}
DB_DATABASE=${DB_DATABASE:-aether_e2e}
DB_USERNAME=${DB_USERNAME:-aether}
DB_PASSWORD=${DB_PASSWORD:-aether}
BROADCAST_CONNECTION=log
CACHE_STORE=file
CACHE_DRIVER=file
QUEUE_CONNECTION=sync
SESSION_DRIVER=file
SESSION_SECURE_COOKIE=false
SANCTUM_STATEFUL_DOMAINS=localhost:4173,localhost:4174,127.0.0.1:4173,127.0.0.1:4174
CORS_ALLOWED_ORIGINS=http://localhost:4173,http://localhost:4174
MAIL_MAILER=log
ENV

[ -d vendor ] || composer install --no-interaction --prefer-dist --no-progress
php artisan key:generate --force
php artisan migrate:fresh --force
php artisan tinker --execute="$(cat "$seed")"

PHP_CLI_SERVER_WORKERS=4 nohup php artisan serve --host=127.0.0.1 --port=8000 > storage/logs/serve.log 2>&1 &
for _ in $(seq 60); do
  if curl -s -o /dev/null http://127.0.0.1:8000/api/v1/health; then echo "aether-backend listo en :8000"; exit 0; fi
  sleep 1
done
echo "aether-backend no arrancó" >&2
cat storage/logs/serve.log >&2
exit 1
