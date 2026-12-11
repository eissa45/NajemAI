<?php

namespace App\Services\Workspace;

use RuntimeException;

/** The person may not do this in their workspace. Shown as a plain refusal, never as a fault. */
final class WorkspaceDenied extends RuntimeException
{
    public function __construct(public readonly string $permission)
    {
        parent::__construct("not permitted: $permission");
    }
}
