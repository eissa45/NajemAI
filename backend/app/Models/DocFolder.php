<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class DocFolder extends Model
{
    protected $fillable = ['workspace_id', 'parent_id', 'name', 'created_by'];
}
