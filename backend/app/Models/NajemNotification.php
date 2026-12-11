<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** An in-app notification (the bell). Sent once per dedupe_key per person. */
class NajemNotification extends Model
{
    protected $table = 'najem_notifications';

    protected $fillable = ['workspace_id', 'user_id', 'kind', 'title', 'body', 'link', 'data', 'dedupe_key', 'read_at'];

    protected $casts = ['data' => 'array', 'read_at' => 'datetime'];
}
