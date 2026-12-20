<?php

namespace App\Console\Commands;

use App\Support\Pg;
use Illuminate\Console\Command;

/**
 * Migrations SQL de la base — même mécanisme que server/src/migrate.ts, et
 * même table `schema_migrations` : la base reste compatible avec l'API Node.
 *  - database/sql/migrations/NN_nom.sql appliqués dans l'ordre ;
 *  - un fichier déjà appliqué n'est jamais rejoué (avertissement s'il a changé) ;
 *  - une transaction par migration ; verrou Postgres contre les exécutions simultanées.
 *
 * (Les migrations PHP de Laravel ne sont PAS utilisées : le schéma vient de
 * database/sql/schema.sql + ces fichiers.)
 */
class SqlMigrate extends Command
{
    protected $signature = 'db:sql-migrate {--status : Liste l\'état sans rien modifier}';

    protected $description = 'Applique les migrations SQL en attente (database/sql/migrations)';

    private const LOCK_KEY = 4820210025;

    public function handle(): int
    {
        $files = $this->files();
        Pg::statement('create table if not exists public.schema_migrations (
            name text primary key, checksum text not null, applied_at timestamptz not null default now())');
        $done = [];
        foreach (Pg::select('select name, checksum, applied_at from public.schema_migrations') as $r) {
            $done[$r['name']] = $r;
        }

        if ($this->option('status')) {
            $pending = 0;
            foreach ($files as $f) {
                $row = $done[$f['name']] ?? null;
                if (! $row) {
                    $pending++;
                }
                $state = $row
                    ? 'appliquée le '.$row['applied_at'].($row['checksum'] !== $f['checksum'] ? ' (⚠ fichier modifié depuis)' : '')
                    : 'EN ATTENTE';
                $this->line(str_pad($f['name'], 40).' '.$state);
            }
            $this->line($pending ? "\n{$pending} migration(s) en attente : php artisan db:sql-migrate" : "\nBase à jour.");

            return self::SUCCESS;
        }

        Pg::first('select pg_advisory_lock(?) as l', [self::LOCK_KEY]);
        try {
            $ran = 0;
            foreach ($files as $f) {
                $row = $done[$f['name']] ?? null;
                if ($row) {
                    if ($row['checksum'] !== $f['checksum']) {
                        $this->warn("[migrate] ⚠ {$f['name']} a été modifié après son application (non rejoué : créez plutôt une nouvelle migration).");
                    }

                    continue;
                }
                $this->line("[migrate] → {$f['name']}");
                $pdo = Pg::pdo();
                try {
                    $pdo->beginTransaction();
                    $pdo->exec($f['sql']);
                    Pg::statement('insert into public.schema_migrations (name, checksum) values (?, ?)', [$f['name'], $f['checksum']]);
                    $pdo->commit();
                } catch (\Throwable $e) {
                    if ($pdo->inTransaction()) {
                        $pdo->rollBack();
                    }
                    $this->error("Migration {$f['name']} en erreur, rien n'a été modifié : ".$e->getMessage());

                    return self::FAILURE;
                }
                $ran++;
                $this->info("[migrate] ✓ {$f['name']}");
            }
            $this->line($ran ? "[migrate] {$ran} migration(s) appliquée(s)." : '[migrate] Base à jour, aucune migration en attente.');
        } finally {
            Pg::first('select pg_advisory_unlock(?) as l', [self::LOCK_KEY]);
        }

        return self::SUCCESS;
    }

    /** @return list<array{name: string, order: int, sql: string, checksum: string}> */
    private function files(): array
    {
        $dir = database_path('sql/migrations');
        $out = [];
        foreach (scandir($dir) ?: [] as $name) {
            if (! preg_match('/^(\d+)_[a-z0-9_-]+\.sql$/i', $name, $m)) {
                continue;
            }
            $sql = (string) file_get_contents("{$dir}/{$name}");
            $out[] = ['name' => $name, 'order' => (int) $m[1], 'sql' => $sql, 'checksum' => hash('sha256', $sql)];
        }
        usort($out, static fn ($a, $b) => [$a['order'], $a['name']] <=> [$b['order'], $b['name']]);

        return $out;
    }
}
