<?php

namespace App\Support;

use Illuminate\Http\Request;

/**
 * Paramètres d'URL lus « à la Express » : PHP transforme les points des noms
 * de paramètres en « _ » ($_GET['eq_id'] pour « eq.id »), ce qui casserait
 * les filtres du client db.ts (eq.wedding_id, in.id, not.x…). On relit donc
 * la chaîne brute. Paramètre répété : la première valeur compte (comme
 * l'API Node).
 */
final class QueryString
{
    /** @return array<string, string> */
    public static function parse(Request $request): array
    {
        $raw = (string) $request->server('QUERY_STRING', '');
        $out = [];
        if ($raw === '') {
            return $out;
        }
        foreach (explode('&', $raw) as $pair) {
            if ($pair === '') {
                continue;
            }
            $eq = strpos($pair, '=');
            $key = urldecode($eq === false ? $pair : substr($pair, 0, $eq));
            $value = $eq === false ? '' : urldecode(substr($pair, $eq + 1));
            if ($key === '' || array_key_exists($key, $out)) {
                continue;
            }
            $out[$key] = $value;
        }

        return $out;
    }
}
