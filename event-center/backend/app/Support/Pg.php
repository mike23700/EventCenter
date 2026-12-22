<?php

namespace App\Support;

use DateTimeImmutable;
use DateTimeZone;
use Illuminate\Support\Facades\DB;
use PDO;
use PDOStatement;

/**
 * Accès Postgres bas niveau (PDO), avec les mêmes conversions que node-pg
 * dans l'API Node, pour que le front reçoive EXACTEMENT le même JSON :
 *  - timestamptz  → chaîne ISO 8601 UTC « 2026-12-20T09:00:00.000Z » ;
 *  - jsonb / json → objets et tableaux ({} reste {}, jamais []) ;
 *  - uuid[] / text[] → tableaux ;
 *  - bool / int → types natifs.
 *
 * Paramètres positionnels « ? » (dans l'ordre). Valeurs liées :
 *  - bool → 'true' / 'false' (PDO enverrait '' pour false) ;
 *  - PgJson → texte JSON ; liste PHP → littéral de tableau Postgres ;
 *  - objet / tableau associatif → JSON.
 * Attention : jamais d'opérateur jsonb « ? » dans le SQL (PDO le prendrait
 * pour un paramètre) : utiliser jsonb_exists() à la place.
 */
final class Pg
{
    private static bool $initialized = false;

    public static function pdo(): PDO
    {
        $pdo = DB::connection()->getPdo();
        if (! self::$initialized) {
            self::$initialized = true;
            $ms = (int) config('eventcenter.statement_timeout_ms', 20000);
            $pdo->exec('set statement_timeout = '.max(1000, $ms));
        }

        return $pdo;
    }

    /** @return list<array<string, mixed>> */
    public static function select(string $sql, array $params = []): array
    {
        return self::fetchAll(self::run($sql, $params));
    }

    /** @return array<string, mixed>|null */
    public static function first(string $sql, array $params = []): ?array
    {
        return self::select($sql, $params)[0] ?? null;
    }

    /** Exécute sans résultat ; renvoie le nombre de lignes touchées. */
    public static function statement(string $sql, array $params = []): int
    {
        return self::run($sql, $params)->rowCount();
    }

    /**
     * Transaction : $fn reçoit rien et renvoie sa valeur. Toute exception
     * annule (rollback) puis est relancée.
     */
    public static function transaction(callable $fn): mixed
    {
        $pdo = self::pdo();
        $pdo->beginTransaction();
        try {
            $result = $fn();
            $pdo->commit();

            return $result;
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }

    public static function run(string $sql, array $params = []): PDOStatement
    {
        $st = self::pdo()->prepare($sql);
        $i = 1;
        foreach ($params as $p) {
            [$value, $type] = self::bindable($p);
            $st->bindValue($i++, $value, $type);
        }
        $st->execute();

        return $st;
    }

    /**
     * Nouvel identifiant (uuid v4), généré côté application comme l'API Node :
     * la base ne dépend d'aucune extension (pgcrypto) en mutualisé.
     */
    public static function uuid(): string
    {
        $b = random_bytes(16);
        $b[6] = chr((ord($b[6]) & 0x0F) | 0x40);
        $b[8] = chr((ord($b[8]) & 0x3F) | 0x80);

        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4));
    }

    /** Littéral de tableau Postgres à une dimension : {"a","b"}. */
    public static function arrayLiteral(array $values): string
    {
        $items = array_map(static function ($v): string {
            if ($v === null) {
                return 'NULL';
            }
            if (is_bool($v)) {
                return $v ? 'true' : 'false';
            }

            return '"'.str_replace(['\\', '"'], ['\\\\', '\\"'], (string) $v).'"';
        }, array_values($values));

        return '{'.implode(',', $items).'}';
    }

    /** @return array{0: mixed, 1: int} */
    private static function bindable(mixed $v): array
    {
        if ($v === null) {
            return [null, PDO::PARAM_NULL];
        }
        if (is_bool($v)) {
            return [$v ? 'true' : 'false', PDO::PARAM_STR];
        }
        if (is_int($v)) {
            return [$v, PDO::PARAM_INT];
        }
        if ($v instanceof PgJson) {
            return [$v->json, PDO::PARAM_STR];
        }
        if (is_array($v) && array_is_list($v)) {
            return [self::arrayLiteral($v), PDO::PARAM_STR];
        }
        if (is_array($v) || is_object($v)) {
            return [Json::encode($v), PDO::PARAM_STR];
        }
        if (is_float($v)) {
            return [(string) $v, PDO::PARAM_STR];
        }

        return [(string) $v, PDO::PARAM_STR];
    }

    /** @return list<array<string, mixed>> */
    private static function fetchAll(PDOStatement $st): array
    {
        $n = $st->columnCount();
        if ($n === 0) {
            return [];
        }
        $names = [];
        $types = [];
        for ($i = 0; $i < $n; $i++) {
            $meta = $st->getColumnMeta($i) ?: [];
            $names[$i] = (string) ($meta['name'] ?? $i);
            $types[$i] = (string) ($meta['native_type'] ?? '');
        }
        $out = [];
        while (($r = $st->fetch(PDO::FETCH_NUM)) !== false) {
            $row = [];
            foreach ($r as $i => $value) {
                $row[$names[$i]] = self::cast($value, $types[$i]);
            }
            $out[] = $row;
        }

        return $out;
    }

    private static function cast(mixed $v, string $type): mixed
    {
        if ($v === null) {
            return null;
        }
        if (is_resource($v)) {
            $v = stream_get_contents($v);
        }

        switch ($type) {
            case 'timestamptz':
            case 'timestamp':
                return self::isoDate((string) $v, $type === 'timestamp');
            case 'json':
            case 'jsonb':
                return is_string($v) ? json_decode($v, false, 512, JSON_BIGINT_AS_STRING) : $v;
            case 'bool':
                return is_bool($v) ? $v : ($v === 't' || $v === 'true' || $v === '1' || $v === 1);
            case 'int2':
            case 'int4':
            case 'int8':
            case 'oid':
                return is_int($v) ? $v : (int) $v;
            case 'float4':
            case 'float8':
                return (float) $v;
        }
        if (str_starts_with($type, '_') && is_string($v)) {
            $items = self::parseArray($v);
            if (in_array($type, ['_int2', '_int4', '_int8'], true)) {
                return array_map(static fn ($x) => $x === null ? null : (int) $x, $items);
            }

            return $items;
        }

        return $v;
    }

    /** « 2026-12-20 09:00:00.123+00 » → « 2026-12-20T09:00:00.123Z ». */
    private static function isoDate(string $v, bool $naive): string
    {
        try {
            $d = $naive
                ? new DateTimeImmutable($v, new DateTimeZone('UTC'))
                : new DateTimeImmutable($v);

            return $d->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.v\Z');
        } catch (\Exception) {
            return $v;
        }
    }

    /** Tableau Postgres à une dimension « {a,"b c",NULL} » → liste PHP. */
    public static function parseArray(string $literal): array
    {
        $s = trim($literal);
        if ($s === '{}' || $s === '') {
            return [];
        }
        $s = substr($s, 1, -1);
        $out = [];
        $len = strlen($s);
        $i = 0;
        while ($i < $len) {
            if ($s[$i] === '"') {
                $i++;
                $buf = '';
                while ($i < $len && $s[$i] !== '"') {
                    if ($s[$i] === '\\' && $i + 1 < $len) {
                        $i++;
                    }
                    $buf .= $s[$i];
                    $i++;
                }
                $i++; // guillemet fermant
                $out[] = $buf;
            } else {
                $end = strpos($s, ',', $i);
                $raw = $end === false ? substr($s, $i) : substr($s, $i, $end - $i);
                $out[] = strtoupper($raw) === 'NULL' ? null : $raw;
                $i = $end === false ? $len : $end + 1;
                continue;
            }
            if ($i < $len && $s[$i] === ',') {
                $i++;
            }
        }

        return $out;
    }
}
