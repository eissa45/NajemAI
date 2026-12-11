<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Ties two records of the workspace tools together (doc, project, task, booking, recording, media, contact). */
class WorkspaceLink extends Model
{
    public const TYPES = ['doc', 'project', 'task', 'booking', 'recording', 'transcript', 'media', 'audio', 'contact'];

    protected $fillable = ['workspace_id', 'from_type', 'from_id', 'to_type', 'to_id', 'created_by'];
}
