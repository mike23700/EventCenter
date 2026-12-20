<?php

namespace App\Support;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;

/**
 * Limitation de débit (connexion, recherches publiques, envois) — mêmes
 * règles que server/src/security.ts. Stockée dans le cache Laravel (fichiers) :
 * partagée entre toutes les requêtes PHP, contrairement à l'API Node où
 * chaque process avait ses propres compteurs.
 */
final class RateLimit
{
    /** IP du client (derrière un proxy de confiance : voir bootstrap/app.php). */
    public static function clientKey(Request $request): string
    {
        return $request->ip() ?: 'inconnu';
    }

    /** Compte un coup pour (nom, clé) ; false si la limite est dépassée sur la fenêtre. */
    public static function hit(string $name, string $key, int $windowSeconds, int $max): bool
    {
        $id = 'rl:'.$name.':'.sha1($key);
        if (RateLimiter::tooManyAttempts($id, $max)) {
            return false;
        }
        RateLimiter::hit($id, $windowSeconds);

        return true;
    }

    public static function reset(string $name, string $key): void
    {
        RateLimiter::clear('rl:'.$name.':'.sha1($key));
    }

    /** Lève une 429 (format de l'API) si la limite par IP est dépassée. */
    public static function enforce(Request $request, string $name, int $windowSeconds, int $max, ?string $message = null): void
    {
        if (! self::hit($name, self::clientKey($request), $windowSeconds, $max)) {
            throw new TooManyRequests($windowSeconds, $message ?? 'Trop de requêtes, réessayez dans quelques minutes.');
        }
    }
}
