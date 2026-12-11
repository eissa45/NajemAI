<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/** A page in the workspace's documents: rich content (editor JSON), plain text, tags, version. */
class Doc extends Model
{
    use SoftDeletes;

    public const VISIBILITIES = ['workspace', 'private'];

    public const SOURCES = ['manual', 'transcript', 'meeting', 'agent', 'automation'];

    protected $fillable = ['uuid', 'workspace_id', 'folder_id', 'parent_id', 'title', 'content', 'text', 'search_text', 'tags', 'visibility', 'source', 'version', 'created_by', 'updated_by'];

    protected $casts = ['content' => 'array', 'tags' => 'array'];

    protected $hidden = ['search_text'];
}
