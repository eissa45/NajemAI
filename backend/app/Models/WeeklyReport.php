<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** An account's weekly email report: whether it is on, and the last week sent. */
class WeeklyReport extends Model
{
    protected $fillable = ['user_id', 'enabled', 'last_week_sent', 'last_sent_at'];

    protected function casts(): array
    {
        return [
            'enabled' => 'boolean',
            'last_week_sent' => 'date',
            'last_sent_at' => 'datetime',
        ];
    }
}
