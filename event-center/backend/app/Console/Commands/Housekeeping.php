<?php

namespace App\Console\Commands;

use App\Support\SessionAuth;
use App\Support\ShortCode;
use Illuminate\Console\Command;

/**
 * Entretien (ce que l'API Node faisait au démarrage / toutes les 6 h) :
 * sessions expirées supprimées, codes courts manquants attribués.
 */
class Housekeeping extends Command
{
    protected $signature = 'app:housekeeping';

    protected $description = 'Purge les sessions expirées et complète les codes courts des invités';

    public function handle(): int
    {
        $purged = SessionAuth::purgeExpired();
        $codes = ShortCode::backfillGuests();
        $this->line("Sessions expirées supprimées : {$purged}. Codes courts attribués : {$codes}.");

        return self::SUCCESS;
    }
}
