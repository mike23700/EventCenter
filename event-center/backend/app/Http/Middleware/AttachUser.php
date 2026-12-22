<?php

namespace App\Http\Middleware;

use App\Support\SessionAuth;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Résout l'utilisateur courant à partir du cookie de session (ou null) et le
 * range dans $request->attributes['currentUser']. Un pépin de base ne doit
 * jamais bloquer la requête : elle continue en « non authentifié ».
 */
class AttachUser
{
    public function handle(Request $request, Closure $next): Response
    {
        \App\Support\Policies::flushMemo();
        $user = null;
        try {
            $user = SessionAuth::userFromRequest($request);
        } catch (\Throwable $e) {
            report($e);
        }
        $request->attributes->set('currentUser', $user);

        return $next($request);
    }
}
