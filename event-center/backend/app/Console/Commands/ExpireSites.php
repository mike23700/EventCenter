<?php

namespace App\Console\Commands;

use App\Support\Pg;
use Illuminate\Console\Command;

/**
 * Désactive les sites dont le délai d'accès est dépassé (server/src/expire.ts) :
 * access_end passé, ou sans access_end, 14 jours après la dernière étape.
 * Planifiée toutes les heures (routes/console.php).
 */
class ExpireSites extends Command
{
    protected $signature = 'sites:expire {--dry-run : Liste seulement, sans rien modifier}';

    protected $description = 'Passe en inactif les sites dont la période d\'accès est terminée';

    private const EXPIRED_WHERE = <<<'SQL'
        w.is_active = true
        and (
          (w.access_end is not null and w.access_end < now())
          or (
            w.access_end is null
            and exists (select 1 from wedding_events e where e.wedding_id = w.id and e.date is not null)
            and now() > (select max(e.date) from wedding_events e where e.wedding_id = w.id) + interval '14 days'
          )
        )
        SQL;

    public function handle(): int
    {
        $dry = (bool) $this->option('dry-run');
        $rows = Pg::select($dry
            ? 'select w.id, w.slug, w.name from weddings w where '.self::EXPIRED_WHERE.' order by w.slug'
            : 'update weddings w set is_active = false, updated_at = now() where '.self::EXPIRED_WHERE.' returning w.id, w.slug, w.name');
        $stamp = now()->format('d/m/Y H:i:s');
        if (! $rows) {
            $this->line("{$stamp} — aucun site expiré.");

            return self::SUCCESS;
        }
        $this->line("{$stamp} — ".count($rows).' site(s) '.($dry ? 'à désactiver (simulation, rien modifié)' : 'désactivé(s)').' :');
        foreach ($rows as $r) {
            $this->line("  - {$r['slug']} ({$r['name']})");
        }
        if (! $dry) {
            logger()->info('[expire] '.count($rows).' site(s) désactivé(s) : '.implode(', ', array_column($rows, 'slug')));
        }

        return self::SUCCESS;
    }
}
