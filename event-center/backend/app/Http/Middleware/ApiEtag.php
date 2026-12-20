<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * ETag sur les lectures de l'API (comme Express) : avec « Cache-Control:
 * private, no-cache », le navigateur revalide à chaque fois et reçoit un
 * « 304 Not Modified » sans corps quand les données n'ont pas changé — moins
 * de données sur la 4G des invités.
 */
class ApiEtag
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);
        if (! in_array($request->getMethod(), ['GET', 'HEAD'], true) || $response->getStatusCode() !== 200) {
            return $response;
        }
        $content = $response->getContent();
        if (! is_string($content) || $content === '') {
            return $response;
        }
        // Apache (mod_deflate) ajoute « -gzip » à l'ETag des réponses
        // compressées : le navigateur le renvoie tel quel. On le retire avant
        // de comparer, sinon le 304 ne se déclencherait jamais en production.
        $inm = (string) $request->headers->get('If-None-Match', '');
        if ($inm !== '') {
            $request->headers->set('If-None-Match', preg_replace('/-(gzip|br)(?=")/', '', $inm));
        }
        $response->setEtag(substr(hash('sha256', $content), 0, 32), true);
        $response->isNotModified($request); // passe en 304 si If-None-Match correspond

        return $response;
    }
}
