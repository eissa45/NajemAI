<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Api\V1\Concerns\WorkspaceActor;
use App\Http\Controllers\Controller;
use App\Models\NajemNotification;
use App\Models\ToolCall;
use App\Services\Tools\Registry\RoleRouter;
use App\Services\Tools\Registry\ToolContext;
use App\Services\Tools\Registry\ToolRegistry;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The workspace tool catalogue (what each tool takes, returns, needs and costs), a single door to
 * call a tool from a screen or Najem's API, the call log, and the notification bell.
 */
class WorkspaceToolsController extends Controller
{
    use WorkspaceActor;

    public function __construct(private readonly ToolRegistry $registry) {}

    public function catalog(Request $request): JsonResponse
    {
        $workspace = $this->workspace($request);
        $ctx = ToolContext::screen($workspace);
        $allowed = array_map(fn ($spec) => $spec->name, $this->registry->available($ctx));

        return response()->json([
            'roles' => RoleRouter::ROLES,
            'tools' => array_values(array_map(fn ($spec) => $spec->describe() + ['allowed' => in_array($spec->name, $allowed, true)], $this->registry->all())),
        ]);
    }

    public function call(Request $request, string $tool): JsonResponse
    {
        $workspace = $this->workspace($request);
        $input = $request->validate(['input' => ['sometimes', 'array']])['input'] ?? [];
        $source = $request->boolean('api') ? 'api' : 'screen';
        $output = $this->registry->call(new ToolContext($workspace, $source), $tool, $input);
        $status = match ($output['error'] ?? null) {
            null => 200,
            'unknown_tool' => 404,
            'not_permitted' => 403,
            'rate_limited' => 429,
            'blocked_cost' => 402,
            default => 422,
        };

        return response()->json($output, $status);
    }

    public function calls(Request $request): JsonResponse
    {
        $workspace = $this->workspace($request);
        $rows = ToolCall::query()->where('workspace_id', $workspace->id)
            ->when($workspace->role === 'member', fn ($q) => $q->where('user_id', $workspace->user->id))
            ->latest('id')->limit(100)
            ->get(['id', 'user_id', 'tool', 'source', 'automation_id', 'cost_class', 'status', 'error', 'duration_ms', 'created_at']);

        return response()->json(['calls' => $rows]);
    }

    public function notifications(Request $request): JsonResponse
    {
        $workspace = $this->workspace($request);
        $mine = NajemNotification::query()->where('user_id', $workspace->user->id);

        return response()->json([
            'unread' => (clone $mine)->whereNull('read_at')->count(),
            'items' => $mine->latest('id')->limit(30)->get(['id', 'kind', 'title', 'body', 'link', 'read_at', 'created_at']),
        ]);
    }

    public function readNotifications(Request $request): JsonResponse
    {
        $workspace = $this->workspace($request);
        $ids = $request->validate(['ids' => ['sometimes', 'array'], 'ids.*' => ['integer']])['ids'] ?? null;
        NajemNotification::query()->where('user_id', $workspace->user->id)->whereNull('read_at')
            ->when($ids !== null, fn ($q) => $q->whereIn('id', $ids))
            ->update(['read_at' => now()]);

        return response()->json(['ok' => true]);
    }
}
