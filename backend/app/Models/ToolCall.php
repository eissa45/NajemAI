<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One call of a workspace tool, with who made it, from where, its cost class and outcome. */
class ToolCall extends Model
{
    protected $fillable = ['workspace_id', 'user_id', 'tool', 'source', 'automation_id', 'cost_class', 'status', 'input', 'error', 'duration_ms'];

    protected $casts = ['input' => 'array'];
}
