<?php

namespace App\Services\Workspace;

use App\Jobs\RunWorkspaceAutomation;
use App\Models\WorkspaceAutomation;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Events of the workspace tools (a recording finished, a booking made, a document saved, a task
 * changed...). Each enabled automation of the workspace that listens to the event is queued on
 * Laravel's queue (the production worker runs it), never inside the request that raised it.
 */
final class WorkspaceEvents
{
    public const EVENTS = [
        'recording.completed', 'transcript.completed', 'booking.created', 'booking.cancelled', 'booking.rescheduled',
        'doc.saved', 'doc.produce_requested', 'task.changed', 'task.due', 'voice.command',
    ];

    /** True while an automation runs: what it creates does not start other automations (no loops). */
    public static bool $muted = false;

    public static function fire(Workspace $ws, string $event, array $payload): int
    {
        if (self::$muted || ! in_array($event, self::EVENTS, true)) {
            return 0;
        }
        // Each event runs each automation once, however often its queue job is delivered.
        $payload['event_id'] ??= (string) \Illuminate\Support\Str::uuid();
        $queued = 0;
        try {
            $automations = WorkspaceAutomation::query()->where('workspace_id', $ws->id)->where('enabled', true)->get();
        } catch (Throwable) {
            return 0; // before the automations table exists
        }
        foreach ($automations as $automation) {
            if (! in_array($event, $automation->definition()['triggers'], true)) {
                continue;
            }
            RunWorkspaceAutomation::dispatch($automation->id, $ws->user->id, $event, $payload);
            $queued++;
        }
        if ($queued > 0) {
            Log::info('workspace.event', ['workspace' => $ws->id, 'event' => $event, 'automations' => $queued]);
        }

        return $queued;
    }
}
