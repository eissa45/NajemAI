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

    // A run that waited for approval and was then decided by its owner.
    public const APPROVED = 'approved';

    public const REJECTED = 'rejected';

    public const SOURCES = ['manual', 'webhook', 'schedule'];

    protected $fillable = [
        'workflow_id', 'user_id', 'source', 'status', 'decision', 'amount_aed', 'provider', 'model',
        'input_masked', 'output_masked', 'agents', 'skills', 'notified', 'latency_ms',
        'decided_at', 'decided_by', 'decided_with_key', 'decision_note', 'decision_idempotency_key',
    ];

    protected function casts(): array
    {
        return [
            'amount_aed' => 'decimal:2',
            'agents' => 'array',
            'skills' => 'array',
            'notified' => 'array',
            'latency_ms' => 'integer',
            'decided_at' => 'datetime',
        ];
    }

    public function workflow(): BelongsTo
    {
        return $this->belongsTo(AutomationWorkflow::class, 'workflow_id');
    }
}
