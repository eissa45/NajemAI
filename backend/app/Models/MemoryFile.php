<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class MemoryFile extends Model
{
    protected $fillable = ['user_id', 'original_name', 'stored_path', 'extension', 'size', 'sha256'];

    protected $hidden = ['stored_path'];

    protected function casts(): array
    {
        return ['size' => 'integer'];
    }
}
