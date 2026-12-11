<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Booking extends Model
{
    public const STATUSES = ['confirmed', 'cancelled'];

    protected $fillable = ['uuid', 'workspace_id', 'booking_type_id', 'host_id', 'starts_at', 'ends_at', 'slot_key', 'status', 'guest_name', 'guest_email', 'guest_phone', 'guest_timezone', 'notes', 'answers', 'manage_token_hash', 'previous_starts_at', 'reschedules', 'cancel_reason', 'cancelled_at', 'source', 'created_by'];

    protected $casts = ['starts_at' => 'immutable_datetime', 'ends_at' => 'immutable_datetime', 'previous_starts_at' => 'immutable_datetime', 'cancelled_at' => 'immutable_datetime', 'answers' => 'array'];

    protected $hidden = ['manage_token_hash', 'slot_key'];
}
