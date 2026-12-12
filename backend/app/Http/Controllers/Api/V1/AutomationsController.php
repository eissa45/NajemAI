<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Api\V1\Concerns\GuardsTools;
use App\Http\Controllers\Api\V1\Concerns\WorkspaceActor;
use App\Http\Controllers\Controller;
use App\Jobs\RunWorkspaceAutomation;
use App\Models\ToolJob;
use App\Models\WorkspaceAutomation;
use App\Models\WorkspaceAutomationRun;
use App\Services\Automations\AutomationCatalog;
use App\Services\Engines\Engines;
use App\Services\Engines\ToolJobs;
use App\Services\Recordings\RecordingService;
use App\Services\Tools\Registry\ToolRefusal;
use App\Services\Workspace\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** The six automations of a workspace: state, settings, runs; and the voice command door. */
class AutomationsController extends Controller
{
    use GuardsTools;
    use WorkspaceActor;

    public function index(Request $request, Engines $engines): JsonResponse
    {
        $ws = $this->workspace($request);
        $rows = WorkspaceAutomation::query()->where('workspace_id', $ws->id)->get()->keyBy('key');
        $status = $engines->status();
        $out = [];
        foreach (AutomationCatalog::ALL as $key => $def) {
            $row = $rows[$key] ?? null;
            $missing = array_values(array_filter($def['engines'], fn ($e) => ! ($status[$e] ?? false)));
            $out[] = [
                'key' => $key, 'title_ar' => $def['title_ar'], 'title_en' => $def['title_en'], 'description_ar' => $def['description_ar'],
                'role' => $def['role'], 'triggers' => $def['triggers'],
                'enabled' => (bool) $row?->enabled, 'zero_api' => $row ? (bool) $row->zero_api : true,
                'settings' => array_merge($def['settings'], $row?->settings ?? []),
                'needs_engines' => $missing, 'last_run_at' => $row?->last_run_at,
                'runs' => $row ? WorkspaceAutomationRun::query()->where('automation_id', $row->id)->latest('id')->limit(5)
                    ->get(['id', 'trigger', 'status', 'steps', 'created', 'error', 'duration_ms', 'created_at']) : [],
            ];
        }

        return response()->json(['automations' => $out, 'can_manage' => $ws->can('automations.manage')]);
    }

    public function update(Request $request, string $key): JsonResponse
    {
        $ws = $this->workspace($request, 'automations.manage');
        abort_unless(AutomationCatalog::exists($key), 404);
        $data = $request->validate(['enabled' => ['sometimes', 'boolean'], 'zero_api' => ['sometimes', 'boolean'], 'settings' => ['sometimes', 'array']]);
        $def = AutomationCatalog::get($key);
        $settings = array_intersect_key($data['settings'] ?? [], $def['settings']);
        $row = WorkspaceAutomation::query()->firstOrNew(['workspace_id' => $ws->id, 'key' => $key]);
        $row->fill([
            'enabled' => $data['enabled'] ?? $row->enabled ?? false,
            // Turning paid API calls on for an automation is the owner's explicit choice, never a default.
            'zero_api' => $data['zero_api'] ?? $row->zero_api ?? true,
            'settings' => array_merge($row->settings ?? [], $settings),
            'updated_by' => $ws->user->id,
        ])->save();

        return response()->json(['key' => $key, 'enabled' => $row->enabled, 'zero_api' => $row->zero_api, 'settings' => array_merge($def['settings'], $row->settings ?? [])]);
    }

    /** Runs an automation now for an item (a recording, booking, document) or, for follow-up, today. */
    public function run(Request $request, string $key): JsonResponse
    {
        $ws = $this->workspace($request);
        abort_unless(AutomationCatalog::exists($key), 404);
        $data = $request->validate(['recording' => ['nullable', 'uuid'], 'booking' => ['nullable', 'uuid'], 'doc' => ['nullable', 'uuid']]);
        $row = WorkspaceAutomation::query()->where('workspace_id', $ws->id)->where('key', $key)->where('enabled', true)->first();
        if ($row === null) {
            return response()->json(['message' => 'فعّل هذه الأتمتة أولاً.', 'code' => 'disabled'], 409);
        }
        [$trigger, $payload] = match ($key) {
            'meeting_minutes' => ['transcript.completed', ['recording_id' => $this->id($ws, 'recording', $data['recording'] ?? null)]],
            'booking_brief' => ['booking.created', ['booking_id' => $this->id($ws, 'booking', $data['booking'] ?? null)]],
            'doc_to_media' => ['doc.produce_requested', ['doc_id' => $this->id($ws, 'doc', $data['doc'] ?? null)]],
            'project_followup' => ['schedule.daily', ['date' => now('Asia/Dubai')->toDateString(), 'manual' => now()->timestamp]],
            'knowledge_index' => ['doc.saved', ['manual' => now()->timestamp]],
            default => throw new ToolRefusal('bad_input', 'هذه الأتمتة تبدأ بأمر صوتي.'),
        };
        RunWorkspaceAutomation::dispatch($row->id, $ws->user->id, $trigger, $payload + ['event_id' => (string) \Illuminate\Support\Str::uuid()]);

        return response()->json(['queued' => true], 202);
    }

    /** A spoken command: a short recording (transcribed, then acted on) or its text. */
    public function voiceCommand(Request $request, RecordingService $recordings, ToolJobs $jobs, Engines $engines): JsonResponse
    {
        $ws = $this->workspace($request);
        $data = $request->validate(['recording' => ['nullable', 'uuid'], 'text' => ['nullable', 'string', 'max:1000']]);
        $row = WorkspaceAutomation::query()->where('workspace_id', $ws->id)->where('key', 'voice_command')->where('enabled', true)->first();
        if ($row === null) {
            return response()->json(['message' => 'فعّل أتمتة «من الأمر الصوتي إلى إجراء» من صفحة الأتمتة.', 'code' => 'disabled'], 409);
        }

        return $this->guard(function () use ($ws, $data, $row, $recordings, $jobs, $engines) {
            if (! empty($data['text'])) {
                RunWorkspaceAutomation::dispatch($row->id, $ws->user->id, 'voice.command', ['text' => $data['text'], 'event_id' => (string) \Illuminate\Support\Str::uuid()]);

                return response()->json(['queued' => true], 202);
            }
            $recording = $recordings->find($ws, (string) ($data['recording'] ?? ''));
            if (! $engines->available('transcription')) {
                throw new ToolRefusal('engine_not_ready', 'محرك التفريغ غير مُعدّ على الخادم بعد.');
            }
            $ws->authorize('speech.use');
            $job = $jobs->submit($ws, 'transcribe', ['recording_id' => $recording->id, 'command' => true], 'command:'.$recording->id, 'recording', $recording->id);

            return response()->json(['job' => $jobs->row($job)], 202);
        });
    }

    private function id(Workspace $ws, string $type, ?string $uuid): int
    {
        $found = $uuid ? \App\Services\Workspace\Links::find($ws, $type, $uuid) : null;

        return $found ? (int) $found->getKey() : throw new ToolRefusal('not_found', 'اختر العنصر الذي تُشغَّل عليه الأتمتة.');
    }
}
