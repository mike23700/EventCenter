<?php

namespace App\Support;

use RuntimeException;

/**
 * Erreur métier renvoyée au front sous la forme de l'API Node :
 * { "data": null, "error": { "message": "…" } } avec le statut HTTP donné.
 */
class HttpError extends RuntimeException
{
    public function __construct(public readonly int $status, string $message)
    {
        parent::__construct($message);
    }
}
