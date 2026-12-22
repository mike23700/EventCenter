<?php

namespace App\Http\Middleware;

use App\Support\Json;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Corps JSON limité à 1 Mo (comme express.json({ limit: '1mb' })). PHP accepte
 * jusqu'à post_max_size (≈ 120 Mo pour les vidéos) : sans cette limite, un
 * corps JSON énorme serait décodé en mémoire. Les envois de fichiers
 * (multipart/form-data) ne sont pas concernés.
 */
class LimitJsonBody
{
    public function handle(Request $request, Closure $next): Response
    {
        $type = (string) $request->headers->get('content-type', '');
        if (! str_starts_with(strtolower($type), 'multipart/form-data')) {
            $max = (int) config('eventcenter.max_json_bytes', 1024 * 1024);
            $length = (int) $request->headers->get('content-length', '0');
            if ($length > $max || strlen((string) $request->getContent()) > $max) {
                return Json::error('Données trop volumineuses.', 413);
            }
        }

        return $next($request);
    }
}
