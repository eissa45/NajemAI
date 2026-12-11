<?php

namespace App\Services\Tools\Registry;

use RuntimeException;

/** A tool declined for a reason the person should read (Arabic message, stable code). */
final class ToolRefusal extends RuntimeException
{
    public function __construct(public readonly string $kind, string $messageAr)
    {
        parent::__construct($messageAr);
    }
}
