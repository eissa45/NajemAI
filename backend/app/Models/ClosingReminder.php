<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A person's morning reminder when yesterday has no daily closing. */
class ClosingReminder extends Model
{
    protected $fillable = ['user_id', 'enabled', 'last_reminded_for'];

    protected function casts(): array
    {
        return ['enabled' => 'boolean', 'last_reminded_for' => 'date'];
    }
}
