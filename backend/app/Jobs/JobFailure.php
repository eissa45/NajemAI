<?php

namespace App\Jobs;

use RuntimeException;

/** An expected failure with a code for the screen; retry says whether another attempt can help. */
final class JobFailure extends RuntimeException
{
    public function __construct(string $code, public readonly bool $retry = true)
    {
        parent::__construct($code);
    }
}
