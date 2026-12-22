<?php

namespace App\Http\Controllers;

use App\Support\Json;
use App\Support\Pg;
use Illuminate\Http\JsonResponse;

/**
 * Contrôle de vie (/api/health). Toujours 200 ; db:false si la base ne
 * répond pas. En PHP il n'y a pas de process permanent à garder éveillé :
 * « uptime » vaut 0 et la tâche cron n'est plus indispensable (on la garde
 * pour surveiller la base).
 */
class HealthController extends Controller
{
    public function __invoke(): JsonResponse
    {
        $started = microtime(true);
        try {
            Pg::first('select 1 as ok');
            $db = true;
        } catch (\Throwable) {
            $db = false;
        }

        return Json::response([
            'ok' => true,
            'db' => $db,
            'ms' => (int) round((microtime(true) - $started) * 1000),
            'uptime' => 0,
            'backend' => 'laravel',
        ]);
    }
}
