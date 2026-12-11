<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A saved state of a document, to compare with or restore. */
class DocVersion extends Model
{
    public const UPDATED_AT = null;

    protected $fillable = ['doc_id', 'version', 'title', 'content', 'reason', 'created_by', 'created_at'];

    protected $casts = ['content' => 'array'];
}
