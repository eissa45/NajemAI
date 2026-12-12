<?php

namespace App\Models;

use App\Services\Automations\AutomationCatalog;
use Illuminate\Database\Eloquent\Model;

/** One of the six workspace automations, switched on or off per workspace, with its settings. */
class WorkspaceAutomation extends Model
{
    protected $fillable = ['workspace_id', 'key', 'enabled', 'zero_api', 'settings', 'updated_by', 'last_run_at'];

    protected $casts = ['enabled' => 'boolean', 'zero_api' => 'boolean', 'settings' => 'array', 'last_run_at' => 'datetime'];

    /** @return array{key: string, triggers: list<string>, title_ar: string, ...} */
    public function definition(): array
    {
        return AutomationCatalog::get($this->key);
    }
}
