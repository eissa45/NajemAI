<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A kind of meeting people can book with a host: length, weekly hours, notice, buffers, place. */
class BookingType extends Model
{
    public const LOCATIONS = ['online', 'in_person', 'phone'];

    protected $fillable = ['uuid', 'workspace_id', 'host_id', 'slug', 'title', 'description', 'duration_minutes', 'buffer_before', 'buffer_after', 'min_notice_minutes', 'max_days_ahead', 'max_per_day', 'timezone', 'weekly', 'overrides', 'location_type', 'location', 'questions', 'email_guest', 'active', 'created_by'];

    protected $casts = ['weekly' => 'array', 'overrides' => 'array', 'questions' => 'array', 'email_guest' => 'boolean', 'active' => 'boolean'];
}
