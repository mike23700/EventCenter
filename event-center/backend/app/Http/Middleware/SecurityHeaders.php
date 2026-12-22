<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** En-têtes de sécurité (server/src/security.ts) + pas de cache proxy pour /api. */
class SecurityHeaders
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);
        $h = $response->headers;
        $h->set('X-Content-Type-Options', 'nosniff');
        $h->set('X-Frame-Options', 'SAMEORIGIN');
        $h->set('Referrer-Policy', 'strict-origin-when-cross-origin');
        // Caméra : scanner QR de l'onglet « Entrée » (même origine uniquement).
        $h->set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
        $h->set('Cross-Origin-Opener-Policy', 'same-origin');
        if ($request->isSecure()) {
            $h->set('Strict-Transport-Security', 'max-age=15552000');
        }
        // Réponses API : jamais en cache proxy ; le navigateur revalide.
        if ($request->is('api/*')) {
            if ($request->is('api/health')) {
                $h->set('Cache-Control', 'no-store');
            } else {
                $h->set('Cache-Control', 'private, no-cache');
            }
        }

        return $response;
    }
}
