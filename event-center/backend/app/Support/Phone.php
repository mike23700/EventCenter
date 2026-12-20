<?php

namespace App\Support;

/**
 * Numéros de téléphone (Cameroun et étranger) — MÊME LOGIQUE que
 * src/lib/phone.ts et server/src/phone.ts. Garder les trois identiques.
 * Format enregistré : 9 chiffres (Cameroun) ou « +<indicatif><numéro> ».
 */
final class Phone
{
    public const HINT = 'Cameroun : 9 chiffres (6…). Autre pays : avec l’indicatif, ex. +33 6 12 34 56 78';

    /** @return array{phone: ?string, error: ?string} */
    private static function international(string $digits): array
    {
        if (str_starts_with($digits, '237') && strlen($digits) === 12) {
            return ['phone' => substr($digits, 3), 'error' => null];
        }
        if (strlen($digits) < 8 || strlen($digits) > 15) {
            return ['phone' => null, 'error' => 'Numéro international invalide (8 à 15 chiffres après l’indicatif).'];
        }

        return ['phone' => '+'.$digits, 'error' => null];
    }

    /**
     * Numéro au format enregistré, ou message d'erreur. Vide → phone '' (pas de numéro).
     *
     * @return array{phone: ?string, error: ?string}
     */
    public static function normalize(mixed $raw, ?string $defaultCountry = null): array
    {
        $s = trim((string) ($raw ?? ''));
        if ($s === '') {
            return ['phone' => '', 'error' => null];
        }
        if (preg_match('/[^\d\s+().\-\/]/u', $s)) {
            return ['phone' => null, 'error' => 'Caractères non valides dans le numéro.'];
        }
        $plus = str_starts_with($s, '+');
        $digits = preg_replace('/\D/', '', $s);
        if ($plus) {
            return self::international($digits);
        }
        if (str_starts_with($digits, '00')) {
            return self::international(substr($digits, 2));
        }
        if (strlen($digits) === 9 && ! str_starts_with($digits, '0')) {
            return ['phone' => $digits, 'error' => null];
        }
        if (str_starts_with($digits, '0')) {
            $national = ltrim($digits, '0');
            if ($defaultCountry && $defaultCountry !== '237') {
                return self::international($defaultCountry.$national);
            }

            return ['phone' => null, 'error' => 'Ajoutez l’indicatif du pays (ex. +33 6 12 34 56 78).'];
        }
        if (strlen($digits) >= 10 && strlen($digits) <= 15) {
            return self::international($digits);
        }

        return ['phone' => null, 'error' => 'Numéro invalide. '.self::HINT.'.'];
    }

    /** Les 9 derniers chiffres : clé de comparaison (« Retrouver mon pass », doublons). */
    public static function key(?string $phone): string
    {
        $d = preg_replace('/\D/', '', (string) $phone);

        return strlen($d) > 9 ? substr($d, -9) : $d;
    }
}
