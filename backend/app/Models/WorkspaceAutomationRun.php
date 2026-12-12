<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class WorkspaceAutomationRun extends Model
{
    protected $fillable = ['automation_id', 'workspace_id', 'trigger', 'dedupe_key', 'status', 'steps', 'created', 'error', 'duration_ms'];

    protected $casts = ['steps' => 'array', 'created' => 'array'];
}
