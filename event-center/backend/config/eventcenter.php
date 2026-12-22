<?php

/**
 * Réglages propres à EVENTS ETAN (équivalent des variables de server/.env
 * du backend Node). Lus via config('eventcenter.*') : jamais env() dans le
 * code, pour que « php artisan config:cache » fonctionne en production.
 */

$path = static function (string $value): string {
    // Chemin absolu, ou relatif au dossier backend/.
    return str_starts_with($value, '/') ? $value : base_path($value);
};

return [
    // Signe le cookie de session « ec_session » (format cookie-parser de
    // l'API Node : les deux backends peuvent partager les sessions).
    'session_secret' => (string) env('SESSION_SECRET', ''),
    'cookie_secure' => filter_var(env('COOKIE_SECURE', false), FILTER_VALIDATE_BOOL),

    // Dossier des fichiers envoyés (public_html/uploads en production).
    'uploads_dir' => $path((string) env('UPLOADS_DIR', '../public/uploads')),

    // Front compilé (index.html enrichi des balises d'aperçu pour /w/<slug>).
    'frontend_dist' => $path((string) env('FRONTEND_DIST', '../dist')),

    // URL publique (aperçus WhatsApp, contrôle d'origine des envois).
    'site_url' => rtrim((string) env('SITE_URL', ''), '/'),

    // Taille maximale d'un corps JSON (octets) — 1 Mo comme l'API Node.
    // Les envois de fichiers (multipart) ont leurs propres limites.
    'max_json_bytes' => (int) env('MAX_JSON_BYTES', 1024 * 1024),

    // Requête SQL anormalement longue : arrêtée par Postgres (ms).
    'statement_timeout_ms' => (int) env('DB_STATEMENT_TIMEOUT_MS', 20000),
];
