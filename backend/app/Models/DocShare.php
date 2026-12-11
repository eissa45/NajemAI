<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A private document opened to one workspace member, to view or edit. */
class DocShare extends Model
{
    protected $fillable = ['doc_id', 'user_id', 'permission'];
}
