<?php

namespace App\Support;

/**
 * Codes courts des liens /i/<code> (voir server/src/shortCode.ts) :
 *  - invité : 8 caractères (preuve d'identité, long et aléatoire) ;
 *  - lien de partage par étape : 6 caractères.
 * Alphabet sans caractères ambigus (0/O, 1/l/I).
 */
final class ShortCode
{
    private const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

    public const GUEST_RE = '/^[A-Za-z0-9]{8}$/';

    public const LINK_RE = '/^[A-Za-z0-9]{6}$/';

    public const UUID_RE = '/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i';

    public static function random(int $length): string
    {
        $out = '';
        $max = strlen(self::ALPHABET) - 1;
        for ($i = 0; $i < $length; $i++) {
            $out .= self::ALPHABET[random_int(0, $max)];
        }

        return $out;
    }

    public static function guest(): string
    {
        return self::random(8);
    }

    public static function link(): string
    {
        return self::random(6);
    }

    public static function isGuest(mixed $v): bool
    {
        return is_string($v) && preg_match(self::GUEST_RE, $v) === 1;
    }

    public static function isLink(mixed $v): bool
    {
        return is_string($v) && preg_match(self::LINK_RE, $v) === 1;
    }

    public static function isUuid(mixed $v): bool
    {
        return is_string($v) && preg_match(self::UUID_RE, $v) === 1;
    }

    /** Codes courts des invités qui n'en ont pas (créés avant la migration 21). */
    public static function backfillGuests(): int
    {
        $rows = Pg::select('select id from guests where short_code is null limit 5000');
        foreach ($rows as $row) {
            for ($attempt = 0; $attempt < 5; $attempt++) {
                try {
                    Pg::statement('update guests set short_code = ? where id = ? and short_code is null', [self::guest(), $row['id']]);
                    break;
                } catch (\PDOException $e) {
                    if (($e->errorInfo[0] ?? '') !== '23505') {
                        throw $e;
                    }
                }
            }
        }

        return count($rows);
    }
}
