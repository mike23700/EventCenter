<?php

namespace App\Support;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * JSON identique à l'API Node.
 *  - Le corps des requêtes est décodé en OBJETS (stdClass) : un « {} » envoyé
 *    par le front reste « {} » une fois réenregistré en jsonb (avec des
 *    tableaux associatifs PHP, il deviendrait « [] »).
 *  - Les réponses gardent les caractères accentués et les « / » lisibles.
 */
final class Json
{
    public const FLAGS = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION;

    public static function encode(mixed $value): string
    {
        return json_encode($value, self::FLAGS | JSON_THROW_ON_ERROR);
    }

    /** Corps JSON de la requête (objets stdClass), null si absent ou invalide. */
    public static function body(Request $request): mixed
    {
        $raw = $request->getContent();
        if ($raw === '' || $raw === false) {
            return null;
        }
        try {
            return json_decode($raw, false, 512, JSON_THROW_ON_ERROR | JSON_BIGINT_AS_STRING);
        } catch (\JsonException) {
            throw new HttpError(400, 'Données invalides.');
        }
    }

    /** Champ d'un corps objet (ou null). */
    public static function field(mixed $body, string $key): mixed
    {
        return is_object($body) && property_exists($body, $key) ? $body->{$key} : null;
    }

    public static function response(mixed $data, int $status = 200, array $headers = []): JsonResponse
    {
        return new JsonResponse($data, $status, $headers, self::FLAGS);
    }

    /** { data, error: null } */
    public static function ok(mixed $data, int $status = 200): JsonResponse
    {
        return self::response(['data' => $data, 'error' => null], $status);
    }

    /** { data: null, error: { message } } */
    public static function error(string $message, int $status): JsonResponse
    {
        return self::response(['data' => null, 'error' => ['message' => $message]], $status);
    }
}
