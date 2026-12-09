<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One run of a saved workflow: what started it, what the agents wrote, and who was told. */
class AutomationRun extends Model
{
    public const COMPLETED = 'completed';

    public const PENDING_APPROVAL = 'pending_approval';

    public const FAILED = 'failed';

    public const SOURCES = ['manual', 'webhook', 'schedule'];

    protected $fillable = [
        'workflow_id', 'user_id', 'source', 'status', 'decision', 'amount_aed', 'provider', 'model',
        'input_masked', 'output_masked', 'agents', 'skills', 'notified', 'latency_ms',
    ];

    protected function casts(): array
    {
        return [
            'amount_aed' => 'decimal:2',
            'agents' => 'array',
            'skills' => 'array',
            'notified' => 'array',
            'latency_ms' => 'integer',
        ];
    }

    public function workflow(): BelongsTo
    {
        return $this->belongsTo(AutomationWorkflow::class, 'workflow_id');
    }
}
