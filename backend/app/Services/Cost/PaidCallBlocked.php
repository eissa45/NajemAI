<?php

namespace App\Services\Cost;

use RuntimeException;

/** A paid outside call was refused because the work runs with no API budget. Never retried elsewhere. */
final class PaidCallBlocked extends RuntimeException
{
    public function __construct(public readonly string $what, public readonly string $reason)
    {
        parent::__construct("paid call blocked ($reason): $what");
    }
}
