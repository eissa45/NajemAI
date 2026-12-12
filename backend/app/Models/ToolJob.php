<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * Background work for a tool (transcribing, speech, media). Created once per idempotency key,
 * retried up to max_attempts, cancellable, and resumed after a restart from its stored status.
 */
class ToolJob extends Model
{
    public const QUEUED = 'queued';

    public const RUNNING = 'running';

    public const COMPLETED = 'completed';

    public const FAILED = 'failed';

    public const CANCELLED = 'cancelled';

    public const ACTIVE = [self::QUEUED, self::RUNNING];

    protected $fillable = ['uuid', 'workspace_id', 'user_id', 'kind', 'status', 'progress', 'idempotency_key', 'input', 'output', 'error_code', 'attempts', 'max_attempts', 'cancel_requested', 'subject_type', 'subject_id', 'available_at', 'started_at', 'finished_at'];

    protected $casts = ['input' => 'array', 'output' => 'array', 'cancel_requested' => 'boolean', 'available_at' => 'datetime', 'started_at' => 'datetime', 'finished_at' => 'datetime'];
}
