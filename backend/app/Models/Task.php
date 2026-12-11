<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class Task extends Model
{
    use SoftDeletes;

    public const STATUSES = ['todo', 'in_progress', 'review', 'done', 'cancelled'];

    public const OPEN = ['todo', 'in_progress', 'review'];

    public const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

    public const SOURCES = ['manual', 'agent', 'automation', 'meeting'];

    protected $fillable = ['uuid', 'workspace_id', 'project_id', 'parent_id', 'title', 'description', 'status', 'priority', 'assignee_id', 'start_date', 'due_date', 'position', 'estimate_minutes', 'completed_at', 'source', 'created_by'];

    protected $casts = ['start_date' => 'date:Y-m-d', 'due_date' => 'date:Y-m-d', 'completed_at' => 'datetime'];

    public function isOverdue(): bool
    {
        return $this->due_date !== null && in_array($this->status, self::OPEN, true) && $this->due_date->lt(today());
    }
}
