<?php

namespace App\Jobs;

use App\Models\WorkspaceAutomation;
use App\Services\Automations\AutomationRunner;
use App\Services\Workspace\Workspace;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;

/** One automation for one event, on the queue. The run row makes a repeated delivery a no-op. */
class RunWorkspaceAutomation implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public int $tries = 2;

    public int $timeout = 600;

    public function __construct(public readonly int $automationId, public readonly int $userId, public readonly string $trigger, public readonly array $payload) {}

    public function handle(AutomationRunner $runner): void
    {
        $automation = WorkspaceAutomation::query()->find($this->automationId);
        if ($automation === null || ! $automation->enabled) {
            return;
        }
        // The person whose action raised the event, while still in the workspace; otherwise its owner.
        $ws = Workspace::ofId($this->userId);
        if ($ws === null || $ws->id !== (int) $automation->workspace_id) {
            $ws = Workspace::ofId($automation->workspace_id);
        }
        if ($ws !== null) {
            $runner->run($automation, $ws, $this->trigger, $this->payload);
        }
    }
}
