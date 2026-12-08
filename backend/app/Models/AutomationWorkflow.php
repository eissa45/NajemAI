<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class AutomationWorkflow extends Model
{
    protected $fillable = [
        'user_id', 'name', 'prompt_masked', 'engine', 'engine_model', 'legal_context', 'threshold_aed', 'agents', 'dag', 'status',
    ];

    protected function casts(): array
    {
        return [
            'legal_context' => 'boolean',
            'threshold_aed' => 'integer',
            'agents' => 'array',
            'dag' => 'array',
        ];
    }
}
