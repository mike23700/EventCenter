<?php

/**
 * Proxys de confiance (lu par Illuminate\Http\Middleware\TrustProxies).
 * VIDE par défaut : sur o2switch, Apache reçoit directement le client. Faire
 * confiance à X-Forwarded-For sans proxy réel permettrait à n'importe qui de
 * falsifier son IP, donc de contourner les limites de débit (connexion…).
 * Derrière un vrai proxy : TRUSTED_PROXIES=10.0.0.1,10.0.0.2 (ou « * »).
 */
$raw = trim((string) env('TRUSTED_PROXIES', ''));

return [
    'proxies' => $raw === '' ? null : ($raw === '*' ? '*' : array_map('trim', explode(',', $raw))),
];
