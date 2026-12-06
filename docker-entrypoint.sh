#!/bin/bash
set -e

# Render's generateValue creates a base64-encoded 256-bit secret. Laravel
# expects encoded APP_KEY values to carry the "base64:" prefix so it decodes
# them to the 32-byte key required by AES-256-CBC.
if [[ -n "${APP_KEY:-}" && "${APP_KEY}" != base64:* ]]; then
    decoded_key_length="$(php -r '$key = base64_decode((string) getenv("APP_KEY"), true); echo $key === false ? 0 : strlen($key);')"
    if [[ "$decoded_key_length" == "32" && "${#APP_KEY}" -ne 32 ]]; then
        export APP_KEY="base64:${APP_KEY}"
        echo "[Oryzatix] Normalized generated APP_KEY for Laravel."
    fi
fi

# Render assigns a dynamic port via $PORT (defaults to 10000 on Render)
PORT="${PORT:-10000}"

echo "[Oryzatix] Configuring Apache port to ${PORT}..."
sed -i "s/80/${PORT}/g" /etc/apache2/ports.conf
sed -i "s/:80/:${PORT}/g" /etc/apache2/sites-available/*.conf

# Link storage if not already linked
if [ ! -L /var/www/html/public/storage ]; then
    echo "[Oryzatix] Linking storage directory..."
    php artisan storage:link || true
fi

# Scan writes depend on the current scans-table schema. Apply pending
# migrations before Apache accepts requests, regardless of service overrides.
echo "[Oryzatix] Running database migrations..."
php artisan migrate --force

# Optimize Laravel caches
echo "[Oryzatix] Caching configuration and routes..."
php artisan config:cache || true
php artisan route:cache || true
php artisan view:cache || true

# Give scans saved before severity percentages existed the same photo estimate.
# Runs in the background so start-up is not delayed; finished scans are skipped next time.
# Run it as the web server's account so the files it creates stay usable by scans.
(sleep 30; runuser -u www-data -- env ORYZATIX_PYTHON="${ORYZATIX_PYTHON:-/opt/oryzatix-ml/bin/python}" php artisan scans:estimate-severity || true) >> /var/www/html/storage/logs/severity-backfill.log 2>&1 &

echo "[Oryzatix] Starting Apache web server on port ${PORT}..."
"${ORYZATIX_PYTHON:-/opt/oryzatix-ml/bin/python}" /var/www/html/inference/check_scanner.py
exec apache2-foreground
