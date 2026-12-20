<?php

/**
 * EVENTS ETAN — point d'entrée Laravel, placé dans le dossier web du domaine
 * (~/eventcenter-laravel/public). Le code Laravel est dans ../backend, HORS
 * du dossier web : .env, code et journaux ne sont jamais accessibles en ligne.
 * Apache n'envoie ici que /api/*, /i/<code> et /w/<slug> (voir .htaccess).
 */

use Illuminate\Foundation\Application;
use Illuminate\Http\Request;

define('LARAVEL_START', microtime(true));

$backend = __DIR__.'/../backend';

if (file_exists($maintenance = $backend.'/storage/framework/maintenance.php')) {
    require $maintenance;
}

require $backend.'/vendor/autoload.php';

/** @var Application $app */
$app = require_once $backend.'/bootstrap/app.php';
$app->usePublicPath(__DIR__);

$app->handleRequest(Request::capture());
