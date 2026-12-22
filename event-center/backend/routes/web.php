<?php

use App\Http\Controllers\PreviewController;
use App\Http\Controllers\ShortLinkController;
use Illuminate\Support\Facades\Route;

/*
| Pages servies par Laravel hors /api. Le reste du site (index.html, assets,
| musiques, /uploads) est servi directement par Apache en production
| (voir PLAN-LARAVEL.md, « Déploiement »), et par Vite en développement.
*/

// Liens courts /i/<code> (invitation personnelle ou lien par étape).
Route::get('/i/{code}', ShortLinkController::class)->where('code', '[A-Za-z0-9]+');

// Site public d'un événement : index.html enrichi des balises d'aperçu WhatsApp.
Route::get('/w/{slug}/{rest?}', PreviewController::class)->where('rest', '.*');
