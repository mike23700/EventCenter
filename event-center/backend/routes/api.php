<?php

use App\Http\Controllers\AdminController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\DbController;
use App\Http\Controllers\HealthController;
use App\Http\Controllers\PublicController;
use App\Http\Controllers\UploadController;
use Illuminate\Support\Facades\Route;

/*
| API EVENTS ETAN (préfixe /api) — mêmes URL et mêmes réponses que l'API Node
| (server/src/index.ts). Le front (src/lib/db.ts, publicApi.ts, auth) ne change pas.
*/

Route::get('/health', HealthController::class);

Route::post('/auth/login', [AuthController::class, 'login']);
Route::post('/auth/logout', [AuthController::class, 'logout']);
Route::get('/auth/session', [AuthController::class, 'session']);

Route::post('/admin/clients', [AdminController::class, 'createClient']);

Route::post('/upload', [UploadController::class, 'store']);
Route::delete('/upload', [UploadController::class, 'destroy']);

Route::post('/public/guest/resolve', [PublicController::class, 'resolveGuest']);
Route::post('/public/link/resolve', [PublicController::class, 'resolveLink']);
Route::post('/public/guest/lookup', [PublicController::class, 'lookupGuest']);
Route::post('/public/guest/register', [PublicController::class, 'registerGuest']);
Route::post('/public/rsvp-config', [PublicController::class, 'rsvpConfigRoute']);
Route::post('/public/guest/pass', [PublicController::class, 'guestPass']);
Route::post('/public/guest/responses', [PublicController::class, 'guestResponses']);

Route::get('/db/{table}', [DbController::class, 'select']);
Route::post('/db/{table}', [DbController::class, 'insert']);
Route::patch('/db/{table}', [DbController::class, 'update']);
Route::delete('/db/{table}', [DbController::class, 'delete']);
