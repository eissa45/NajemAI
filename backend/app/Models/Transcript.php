<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Transcript extends Model
{
    protected $fillable = ['recording_id', 'workspace_id', 'language', 'text', 'segments', 'duration', 'engine', 'model', 'seconds'];

    protected $casts = ['segments' => 'array'];
}
