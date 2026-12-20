<?php

use App\Http\Middleware\ApiEtag;
use App\Http\Middleware\AttachUser;
use App\Http\Middleware\LimitJsonBody;
use App\Http\Middleware\SameOriginWrites;
use App\Http\Middleware\SecurityHeaders;
use App\Support\HttpError;
use App\Support\Json;
use App\Support\TooManyRequests;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // Proxys de confiance : config/trustedproxy.php (TRUSTED_PROXIES), aucun
        // par défaut. TrustProxies est déjà dans la pile globale de Laravel.

        // Pas de cookies chiffrés, ni session Laravel, ni jeton CSRF : le cookie
        // « ec_session » est signé à la manière de l'API Node (App\Support\SessionAuth)
        // et les écritures sont protégées par SameOriginWrites + SameSite=Lax.
        $middleware->group('web', [
            \Illuminate\Routing\Middleware\SubstituteBindings::class,
            AttachUser::class,
        ]);
        $middleware->group('api', [
            LimitJsonBody::class,
            \Illuminate\Routing\Middleware\SubstituteBindings::class,
            SameOriginWrites::class,
            AttachUser::class,
            ApiEtag::class,
        ]);

        $middleware->append(SecurityHeaders::class);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // Erreurs métier : { data: null, error: { message } } (format de l'API Node).
        $exceptions->render(function (HttpError $e) {
            $response = Json::error($e->getMessage(), $e->status);
            if ($e instanceof TooManyRequests) {
                $response->headers->set('Retry-After', (string) $e->retryAfter);
            }

            return $response;
        });

        $exceptions->render(function (NotFoundHttpException|MethodNotAllowedHttpException $e, Request $request) {
            if ($request->is('api/*')) {
                return Json::error('Introuvable.', 404);
            }

            return null;
        });

        // Erreurs Postgres : contraintes métier (23xxx : unicité…, 22xxx : valeur
        // invalide) → message utile ; le reste reste générique. Toujours 400,
        // comme l'API Node (le front ne réessaie pas, il affiche le message).
        $exceptions->render(function (QueryException|\PDOException $e, Request $request) {
            if (! $request->is('api/*')) {
                return null;
            }
            $pdo = $e instanceof QueryException ? $e->getPrevious() : $e;
            $state = $pdo instanceof \PDOException ? (string) ($pdo->errorInfo[0] ?? $pdo->getCode()) : '';
            if (preg_match('/^(23|22)/', $state)) {
                $raw = $pdo instanceof \PDOException ? (string) ($pdo->errorInfo[2] ?? $pdo->getMessage()) : $e->getMessage();
                // « ERREUR:  message\nDETAIL: … » → « message »
                $first = trim(strtok($raw, "\n") ?: $raw);
                $message = preg_replace('/^[A-ZÉÈ]+:\s+/u', '', $first);

                return Json::error($message, 400);
            }
            // Base injoignable (relance de Postgres par l'hébergeur) : 503, le
            // front réessaie tout seul (src/lib/db.ts).
            if (in_array($state, ['08000', '08001', '08003', '08006', '57P01', '57P02', '57P03'], true)) {
                return Json::error('Le serveur est momentanément indisponible. Réessayez dans quelques secondes.', 503);
            }

            return Json::error('Erreur serveur. Réessayez ou contactez le support.', 400);
        });

        $exceptions->render(function (\Throwable $e, Request $request) {
            if ($request->is('api/*') && ! config('app.debug')) {
                return Json::error('Erreur serveur. Réessayez ou contactez le support.', 400);
            }

            return null;
        });

        $exceptions->dontReport([HttpError::class]);
    })->create();
