<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/** A screen or microphone recording, or an uploaded audio/video file, kept on Najem's disk. */
class Recording extends Model
{
    use SoftDeletes;

    public const KINDS = ['screen', 'audio', 'upload'];

    protected $fillable = ['uuid', 'workspace_id', 'user_id', 'title', 'kind', 'status', 'path', 'mime', 'size', 'chunks', 'duration_seconds', 'transcribe', 'language'];

    protected $casts = ['transcribe' => 'boolean'];

    protected $hidden = ['path'];
}
