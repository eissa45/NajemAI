<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class Project extends Model
{
    use SoftDeletes;

    public const STATUSES = ['active', 'on_hold', 'done', 'archived'];

    protected $fillable = ['uuid', 'workspace_id', 'name', 'description', 'status', 'color', 'start_date', 'due_date', 'lead_id', 'created_by'];

    protected $casts = ['start_date' => 'date:Y-m-d', 'due_date' => 'date:Y-m-d'];
}
