<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One image or video generation request. The file lives on Najem's private disk once the job
 * completes; the GPU machine's copy is deleted after it is read back.
 */
class MediaJob extends Model
{
    public const QUEUED = 'queued';

    public const SUBMITTED = 'submitted';

    public const RUNNING = 'running';

    public const COMPLETED = 'completed';

    public const FAILED = 'failed';

    public const ACTIVE = [self::QUEUED, self::SUBMITTED, self::RUNNING];

    protected $fillable = [
        'uuid', 'user_id', 'kind', 'mode', 'prompt', 'params', 'idempotency_key', 'input_path', 'source_job_id',
        'status', 'error_code', 'output_path', 'output_mime', 'output_size', 'submitted_at', 'started_at', 'finished_at',
    ];

    protected function casts(): array
    {
        return [
            'params' => 'array',
            'submitted_at' => 'datetime',
            'started_at' => 'datetime',
            'finished_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function active(): bool
    {
        return in_array($this->status, self::ACTIVE, true);
    }
}
