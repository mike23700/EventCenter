<?php

namespace App\Support;

/** 429 avec l'en-tête Retry-After (secondes). */
final class TooManyRequests extends HttpError
{
    public function __construct(public readonly int $retryAfter, string $message)
    {
        parent::__construct(429, $message);
    }
}
