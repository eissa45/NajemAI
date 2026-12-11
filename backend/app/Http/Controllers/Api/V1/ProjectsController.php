<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Api\V1\Concerns\GuardsTools;
use App\Http\Controllers\Api\V1\Concerns\WorkspaceActor;
use App\Http\Controllers\Controller;
use App\Models\Project;
use App\Models\Task;
use App\Models\TaskAttachment;
use App\Models\TaskComment;
use App\Models\User;
use App\Services\Projects\ProjectService;
use App\Services\Workspace\Links;
use App\Services\Workspace\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Projects and tasks for the screens: list, board, task details, timeline, reports. */
class ProjectsController extends Controller
{
    use GuardsTools;
    use WorkspaceActor;

    private const ATTACHMENT_MAX_KB = 25600;

    public function __construct(private readonly ProjectService $projects) {}

    public function index(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.read');
        $projects = Project::query()->where('workspace_id', $ws->id)
            ->when(! $request->boolean('archived'), fn ($q) => $q->where('status', '!=', 'archived'))
            ->orderByRaw("CASE status WHEN 'active' THEN 0 WHEN 'on_hold' THEN 1 WHEN 'done' THEN 2 ELSE 3 END")->latest('updated_at')->get();
        $counts = Task::query()->where('workspace_id', $ws->id)->whereNull('parent_id')->where('status', '!=', 'cancelled')
            ->selectRaw("project_id, COUNT(*) AS total, SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done, SUM(CASE WHEN status IN ('todo','in_progress','review') AND due_date < ? THEN 1 ELSE 0 END) AS overdue", [today()->toDateString()])
            ->groupBy('project_id')->get()->keyBy('project_id');

        return response()->json([
            'projects' => $projects->map(fn (Project $p) => $this->projectRow($p) + [
                'total' => (int) ($counts[$p->id]->total ?? 0),
                'done' => (int) ($counts[$p->id]->done ?? 0),
                'overdue' => (int) ($counts[$p->id]->overdue ?? 0),
            ])->values(),
            'members' => $this->members($ws),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.write');
        $data = $request->validate([
            'name' => ['required', 'string', 'max:160'], 'description' => ['nullable', 'string', 'max:5000'],
            'color' => ['nullable', 'string'], 'start_date' => ['nullable', 'date_format:Y-m-d'], 'due_date' => ['nullable', 'date_format:Y-m-d'],
            'lead_id' => ['nullable', 'integer'],
        ]);

        return $this->guard(fn () => response()->json($this->projectRow($this->projects->createProject($ws, $data)), 201));
    }

    /** The board: the project's top-level tasks by column, with subtask and dependency counts. */
    public function show(Request $request, string $project): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.read');

        return $this->guard(function () use ($ws, $project) {
            $found = $this->projects->project($ws, $project);
            $tasks = Task::query()->where('project_id', $found->id)->orderBy('position')->orderBy('id')->get();

            return response()->json([
                'project' => $this->projectRow($found),
                'tasks' => $this->taskRows($tasks->whereNull('parent_id'), $tasks),
                'members' => $this->members($ws),
                'links' => Links::described($ws, 'project', $found->id),
            ]);
        });
    }

    public function update(Request $request, string $project): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.write');
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:160'], 'description' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'color' => ['sometimes', 'nullable', 'string'], 'status' => ['sometimes', 'string'],
            'start_date' => ['sometimes', 'nullable', 'date_format:Y-m-d'], 'due_date' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'lead_id' => ['sometimes', 'nullable', 'integer'],
        ]);

        return $this->guard(fn () => response()->json($this->projectRow($this->projects->updateProject($ws, $this->projects->project($ws, $project), $data))));
    }

    public function destroy(Request $request, string $project): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.write');

        return $this->guard(function () use ($ws, $project) {
            $this->projects->project($ws, $project)->delete();

            return response()->json(['deleted' => true]);
        });
    }

    public function report(Request $request, string $project): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.read');

        return $this->guard(fn () => response()->json($this->projects->report($ws, $project === 'all' ? null : $this->projects->project($ws, $project))));
    }

    /** Tasks across projects: mine, overdue, or due in a range (the timeline). */
    public function tasks(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.read');
        $filter = $request->validate([
            'view' => ['nullable', 'in:mine,overdue,timeline,all'], 'project' => ['nullable', 'string'],
            'from' => ['nullable', 'date_format:Y-m-d'], 'to' => ['nullable', 'date_format:Y-m-d'],
        ]);

        return $this->guard(function () use ($ws, $filter) {
            $query = Task::query()->where('workspace_id', $ws->id);
            if (! empty($filter['project'])) {
                $query->where('project_id', $this->projects->project($ws, $filter['project'])->id);
            }
            match ($filter['view'] ?? 'all') {
                'mine' => $query->where('assignee_id', $ws->user->id)->whereIn('status', Task::OPEN),
                'overdue' => $query->whereIn('status', Task::OPEN)->where('due_date', '<', today()->toDateString()),
                'timeline' => $query->where(fn ($q) => $q->whereNotNull('due_date')->orWhereNotNull('start_date'))
                    ->when($filter['from'] ?? null, fn ($q, $from) => $q->where(fn ($w) => $w->where('due_date', '>=', $from)->orWhereNull('due_date')))
                    ->when($filter['to'] ?? null, fn ($q, $to) => $q->where(fn ($w) => $w->where('start_date', '<=', $to)->orWhere(fn ($x) => $x->whereNull('start_date')->where('due_date', '<=', $to)))),
                default => $query,
            };
            $tasks = $query->orderByRaw('due_date IS NULL')->orderBy('due_date')->limit(500)->get();

            return response()->json(['tasks' => $this->taskRows($tasks, $tasks), 'members' => $this->members($ws)]);
        });
    }

    public function storeTask(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.write');
        $data = $request->validate([
            'title' => ['required', 'string', 'max:240'], 'description' => ['nullable', 'string', 'max:20000'],
            'project' => ['nullable', 'string'], 'parent' => ['nullable', 'uuid'], 'status' => ['nullable', 'string'],
            'priority' => ['nullable', 'string'], 'assignee_id' => ['nullable'], 'start_date' => ['nullable', 'date_format:Y-m-d'],
            'due_date' => ['nullable', 'date_format:Y-m-d'], 'estimate_minutes' => ['nullable', 'integer', 'min:0', 'max:100000'],
        ]);

        return $this->guard(fn () => response()->json($this->taskDetail($ws, $this->projects->createTask($ws, $data)), 201));
    }

    public function showTask(Request $request, string $task): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.read');

        return $this->guard(fn () => response()->json($this->taskDetail($ws, $this->projects->task($ws, $task))));
    }

    public function updateTask(Request $request, string $task): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.write');
        $data = $request->validate([
            'title' => ['sometimes', 'string', 'max:240'], 'description' => ['sometimes', 'nullable', 'string', 'max:20000'],
            'status' => ['sometimes', 'string'], 'priority' => ['sometimes', 'string'], 'assignee_id' => ['sometimes', 'nullable'],
            'start_date' => ['sometimes', 'nullable', 'date_format:Y-m-d'], 'due_date' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'estimate_minutes' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:100000'], 'project' => ['sometimes', 'nullable', 'string'],
        ]);

        return $this->guard(fn () => response()->json($this->taskDetail($ws, $this->projects->updateTask($ws, $this->projects->task($ws, $task), $data))));
    }

    public function move(Request $request, string $task): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.write');
        $data = $request->validate(['status' => ['required', 'string'], 'position' => ['required', 'integer', 'min:0']]);

        return $this->guard(function () use ($ws, $task, $data) {
            $moved = $this->projects->move($ws, $this->projects->task($ws, $task), $data['status'], (int) $data['position']);

            return response()->json(['id' => $moved->uuid, 'status' => $moved->status, 'position' => $moved->position]);
        });
    }

    public function destroyTask(Request $request, string $task): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.write');

        return $this->guard(function () use ($ws, $task) {
            $this->projects->task($ws, $task)->delete();

            return response()->json(['deleted' => true]);
        });
    }

    public function dependency(Request $request, string $task): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.write');
        $data = $request->validate(['depends_on' => ['required', 'uuid'], 'remove' => ['sometimes', 'boolean']]);

        return $this->guard(function () use ($ws, $task, $data, $request) {
            $found = $this->projects->task($ws, $task);
            $other = $this->projects->task($ws, $data['depends_on']);
            $request->boolean('remove') ? $this->projects->undepend($ws, $found, $other) : $this->projects->depend($ws, $found, $other);

            return response()->json($this->taskDetail($ws, $found));
        });
    }

    public function comment(Request $request, string $task): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.write');
        $body = $request->validate(['body' => ['required', 'string', 'max:5000']])['body'];

        return $this->guard(function () use ($ws, $task, $body) {
            $found = $this->projects->task($ws, $task);
            $this->projects->comment($ws, $found, $body);

            return response()->json($this->taskDetail($ws, $found), 201);
        });
    }

    public function attach(Request $request, string $task): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.write');
        $request->validate(['file' => ['required', 'file', 'max:'.self::ATTACHMENT_MAX_KB]]);

        return $this->guard(function () use ($ws, $task, $request) {
            $found = $this->projects->task($ws, $task);
            $file = $request->file('file');
            $ext = strtolower(preg_replace('/[^a-z0-9]/i', '', $file->getClientOriginalExtension()) ?: 'bin');
            if (in_array($ext, ['php', 'phtml', 'phar', 'exe', 'bat', 'cmd', 'sh', 'js', 'html', 'htm', 'svg'], true)) {
                $ext .= '.txt'; // kept, but never served as something that runs
            }
            $path = $file->storeAs("workspace/{$ws->id}/tasks/{$found->uuid}", Str::random(24).'.'.$ext, 'local');
            TaskAttachment::query()->create([
                'task_id' => $found->id, 'user_id' => $ws->user->id,
                'name' => mb_substr($file->getClientOriginalName(), 0, 200), 'path' => $path,
                'mime' => $file->getMimeType(), 'size' => $file->getSize(),
            ]);

            return response()->json($this->taskDetail($ws, $found), 201);
        });
    }

    public function attachment(Request $request, int $attachment): StreamedResponse|JsonResponse
    {
        $ws = $this->workspace($request, 'projects.read');
        $row = TaskAttachment::query()->whereKey($attachment)
            ->whereIn('task_id', Task::query()->select('id')->where('workspace_id', $ws->id))->first();
        if ($row === null || ! Storage::disk('local')->exists($row->path)) {
            return response()->json(['message' => 'المرفق غير موجود.'], 404);
        }

        return Storage::disk('local')->download($row->path, $row->name, ['X-Content-Type-Options' => 'nosniff', 'Content-Type' => 'application/octet-stream']);
    }

    public function relate(Request $request, string $task): JsonResponse
    {
        $ws = $this->workspace($request, 'projects.write');
        $data = $request->validate(['type' => ['required', 'in:doc,booking,recording,media,audio,contact,project'], 'ref' => ['required', 'string', 'max:64']]);

        return $this->guard(function () use ($ws, $task, $data) {
            $found = $this->projects->task($ws, $task);
            Links::link($ws, 'task', $found->id, $data['type'], $data['ref']);

            return response()->json($this->taskDetail($ws, $found));
        });
    }

    private function projectRow(Project $p): array
    {
        return ['id' => $p->uuid, 'name' => $p->name, 'description' => $p->description, 'status' => $p->status, 'color' => $p->color,
            'start_date' => $p->start_date?->toDateString(), 'due_date' => $p->due_date?->toDateString(), 'lead_id' => $p->lead_id, 'updated_at' => $p->updated_at];
    }

    private function taskRows($tasks, $all): array
    {
        $ids = $all->pluck('id');
        $subs = $all->whereNotNull('parent_id')->groupBy('parent_id');
        $blocking = DB::table('task_dependencies')->join('tasks', 'tasks.id', '=', 'task_dependencies.depends_on_id')
            ->whereIn('task_dependencies.task_id', $tasks->pluck('id'))->whereIn('tasks.status', Task::OPEN)
            ->selectRaw('task_dependencies.task_id, COUNT(*) AS n')->groupBy('task_dependencies.task_id')->pluck('n', 'task_id');
        $projects = Project::query()->whereIn('id', $tasks->pluck('project_id')->filter()->unique())->get(['id', 'uuid', 'name'])->keyBy('id');
        unset($ids);

        return $tasks->map(fn (Task $t) => [
            'id' => $t->uuid, 'title' => $t->title, 'status' => $t->status, 'priority' => $t->priority,
            'assignee_id' => $t->assignee_id, 'start_date' => $t->start_date?->toDateString(), 'due_date' => $t->due_date?->toDateString(),
            'position' => $t->position, 'overdue' => $t->isOverdue(), 'source' => $t->source,
            'project' => $t->project_id && isset($projects[$t->project_id]) ? ['id' => $projects[$t->project_id]->uuid, 'name' => $projects[$t->project_id]->name] : null,
            'parent' => $t->parent_id ? optional($all->firstWhere('id', $t->parent_id))->uuid : null,
            'subtasks' => ['total' => ($subs[$t->id] ?? collect())->count(), 'done' => ($subs[$t->id] ?? collect())->where('status', 'done')->count()],
            'blocked_by' => (int) ($blocking[$t->id] ?? 0),
        ])->values()->all();
    }

    private function taskDetail(Workspace $ws, Task $task): array
    {
        $task->refresh();
        $subtasks = Task::query()->where('parent_id', $task->id)->orderBy('position')->get();
        $deps = Task::query()->whereIn('id', DB::table('task_dependencies')->where('task_id', $task->id)->pluck('depends_on_id'))->get(['uuid', 'title', 'status']);
        $blocks = Task::query()->whereIn('id', DB::table('task_dependencies')->where('depends_on_id', $task->id)->pluck('task_id'))->get(['uuid', 'title', 'status']);
        $comments = TaskComment::query()->where('task_id', $task->id)->orderBy('id')->get();
        $names = User::query()->whereIn('id', $comments->pluck('user_id')->filter())->pluck('name', 'id');

        return [
            'task' => $this->taskRows(collect([$task]), collect([$task])->merge($subtasks))[0] + ['description' => $task->description, 'estimate_minutes' => $task->estimate_minutes, 'completed_at' => $task->completed_at],
            'subtasks' => $this->taskRows($subtasks, $subtasks),
            'depends_on' => $deps->map(fn ($d) => ['id' => $d->uuid, 'title' => $d->title, 'status' => $d->status])->values(),
            'blocks' => $blocks->map(fn ($d) => ['id' => $d->uuid, 'title' => $d->title, 'status' => $d->status])->values(),
            'comments' => $comments->map(fn (TaskComment $c) => ['id' => $c->id, 'author' => $names[$c->user_id] ?? null, 'body' => $c->body, 'source' => $c->source, 'created_at' => $c->created_at])->values(),
            'attachments' => TaskAttachment::query()->where('task_id', $task->id)->get(['id', 'name', 'mime', 'size', 'created_at']),
            'links' => Links::described($ws, 'task', $task->id),
            'members' => $this->members($ws),
        ];
    }

    private function members(Workspace $ws): array
    {
        return User::query()->whereIn('id', $ws->memberIds)->orderBy('name')->get(['id', 'name'])->toArray();
    }
}
