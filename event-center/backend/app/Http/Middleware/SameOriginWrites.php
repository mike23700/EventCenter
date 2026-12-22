<?php

namespace App\Http\Middleware;

use App\Support\Json;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Anti-CSRF (en plus du cookie SameSite=Lax) : une requête qui modifie des
 * données (POST/PATCH/PUT/DELETE) avec un en-tête Origin doit venir du même
 * site (Host, X-Forwarded-Host ou SITE_URL).
 */
class SameOriginWrites
{
    public function handle(Request $request, Closure $next): Response
    {
        if (in_array($request->getMethod(), ['GET', 'HEAD', 'OPTIONS'], true)) {
            return $next($request);
        }
        $origin = (string) $request->headers->get('origin', '');
        if ($origin === '') {
            return $next($request);
        }
        $originHost = self::hostOf($origin);
        $allowed = array_filter([
            (string) $request->headers->get('host', ''),
            (string) $request->headers->get('x-forwarded-host', ''),
            self::hostOf((string) config('eventcenter.site_url')),
        ]);
        if ($originHost !== '' && in_array($originHost, $allowed, true)) {
            return $next($request);
        }

        return Json::error('Origine de la requête refusée.', 403);
    }

    /** « https://exemple.com:8443/x » → « exemple.com:8443 » (comme URL.host). */
    private static function hostOf(string $url): string
    {
        $p = parse_url($url);
        if (! is_array($p) || empty($p['host'])) {
            return '';
        }
        $default = ($p['scheme'] ?? '') === 'https' ? 443 : 80;

        return $p['host'].(isset($p['port']) && $p['port'] !== $default ? ':'.$p['port'] : '');
    }
}
