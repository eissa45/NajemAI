<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class ChatLog extends Model
{
    /** Answer written from the sources alone, without a language model. */
    public const PROVIDER_EXTRACTIVE = 'extractive';

    protected $fillable = ['mode', 'depth', 'provider', 'model', 'legal_context', 'masked', 'attachments', 'sources', 'agents', 'latency_ms'];

    protected function casts(): array
    {
        return [
            'legal_context' => 'boolean',
            'masked' => 'boolean',
            'agents' => 'array',
            'attachments' => 'integer',
            'sources' => 'integer',
            'latency_ms' => 'integer',
        ];
    }
}
