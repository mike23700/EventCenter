<?php

namespace App\Support;

/** Valeur à enregistrer telle quelle dans une colonne jsonb (texte JSON déjà encodé). */
final class PgJson
{
    public function __construct(public readonly string $json) {}

    public static function of(mixed $value): self
    {
        return new self(Json::encode($value));
    }
}
