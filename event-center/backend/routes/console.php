<?php

use Illuminate\Support\Facades\Schedule;

/*
| Tâches planifiées. Sur o2switch, une seule tâche cron (cPanel → Tâches Cron) :
|   * * * * * cd ~/eventcenter-laravel/backend && php artisan schedule:run >> /dev/null 2>&1
*/

// Sites dont la période d'accès est terminée → inactifs.
Schedule::command('sites:expire')->hourly()->withoutOverlapping();

// Sessions expirées, codes courts manquants.
Schedule::command('app:housekeeping')->everySixHours()->withoutOverlapping();
