<?php

namespace App\Services\Projects;

use App\Models\Project;
use App\Models\Task;
use App\Models\TaskComment;
use App\Models\User;
use App\Services\Notifications\Notifier;
use App\Services\Tools\Registry\ToolRefusal;
use App\Services\Workspace\Workspace;
use App\Services\Workspace\WorkspaceEvents;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Projects and tasks of a workspace, in plain code: board order, subtasks, dependencies (no
 * cycles; a task is not done while what it depends on is open), comments, and progress reports.
 * Everything is checked against the caller's workspace; assignees must be workspace members.
 */
final class ProjectService
{
    public function __construct(private readonly Notifier $notifier) {}

    public function project(Workspace $ws, string $ref): Project
    {
        $query = Project::query()->where('workspace_id', $ws->id);
        $found = Str::isUuid($ref) ? $query->where('uuid', $ref)->first()
            : $query->where('name', $ref)->first() ?? Project::query()->where('workspace_id', $ws->id)->where('name', 'like', '%'.addcslashes($ref, '%_\\').'%')->first();

        return $found ?? throw new ToolRefusal('not_found', 'المشروع غير موجود في مساحة العمل.');
    }

    public function task(Workspace $ws, string $uuid): Task
    {
        return Task::query()->where('workspace_id', $ws->id)->where('uuid', $uuid)->first()
            ?? throw new ToolRefusal('not_found', 'المهمة غير موجودة في مساحة العمل.');
    }

    public function createProject(Workspace $ws, array $data): Project
    {
        $ws->authorize('projects.write');
        $this->dates($data['start_date'] ?? null, $data['due_date'] ?? null);

        return Project::query()->create([
            'uuid' => (string) Str::uuid(),
            'workspace_id' => $ws->id,
            'name' => mb_substr(trim((string) ($data['name'] ?? '')) ?: 'مشروع جديد', 0, 160),
            'description' => $data['description'] ?? null,
            'status' => 'active',
            'color' => preg_match('/^#[0-9a-fA-F]{6}$/', (string) ($data['color'] ?? '')) ? $data['color'] : null,
            'start_date' => $data['start_date'] ?? null,
            'due_date' => $data['due_date'] ?? null,
            'lead_id' => $this->member($ws, $data['lead_id'] ?? null),
            'created_by' => $ws->user->id,
        ]);
    }

    public function updateProject(Workspace $ws, Project $project, array $data): Project
    {
        $ws->authorize('projects.write');
        $changes = array_intersect_key($data, array_flip(['name', 'description', 'color', 'start_date', 'due_date']));
        if (isset($data['status'])) {
            if (! in_array($data['status'], Project::STATUSES, true)) {
                throw new ToolRefusal('bad_input', 'حالة المشروع غير معروفة.');
            }
            $changes['status'] = $data['status'];
        }
        if (array_key_exists('lead_id', $data)) {
            $changes['lead_id'] = $this->member($ws, $data['lead_id']);
        }
        $this->dates($changes['start_date'] ?? $project->start_date?->toDateString(), $changes['due_date'] ?? $project->due_date?->toDateString());
        $project->fill($changes)->save();

        return $project;
    }

    /** @param array{title: string, project?: ?string, parent?: ?string, description?: ?string, priority?: ?string, assignee_id?: mixed, start_date?: ?string, due_date?: ?string, status?: ?string, estimate_minutes?: ?int, source?: string} $data */
    public function createTask(Workspace $ws, array $data): Task
    {
        $ws->authorize('projects.write');
        $parent = ! empty($data['parent']) ? $this->task($ws, (string) $data['parent']) : null;
        $project = $parent ? ($parent->project_id ? Project::query()->find($parent->project_id) : null)
            : (! empty($data['project']) ? $this->project($ws, (string) $data['project']) : null);
        $status = $data['status'] ?? 'todo';
        if (! in_array($status, Task::STATUSES, true)) {
            throw new ToolRefusal('bad_input', 'حالة المهمة غير معروفة.');
        }
        $this->dates($data['start_date'] ?? null, $data['due_date'] ?? null);
        $title = trim((string) ($data['title'] ?? ''));
        if ($title === '') {
            throw new ToolRefusal('bad_input', 'عنوان المهمة مطلوب.');
        }

        $task = DB::transaction(fn () => Task::query()->create([
            'uuid' => (string) Str::uuid(),
            'workspace_id' => $ws->id,
            'project_id' => $project?->id,
            'parent_id' => $parent?->id,
            'title' => mb_substr($title, 0, 240),
            'description' => $data['description'] ?? null,
            'status' => $status,
            'priority' => in_array($data['priority'] ?? null, Task::PRIORITIES, true) ? $data['priority'] : 'normal',
            'assignee_id' => $this->member($ws, $data['assignee_id'] ?? null),
            'start_date' => $data['start_date'] ?? null,
            'due_date' => $data['due_date'] ?? null,
            'position' => (int) Task::query()->where('project_id', $project?->id)->where('workspace_id', $ws->id)->where('status', $status)->max('position') + 1,
            'estimate_minutes' => isset($data['estimate_minutes']) ? max(0, (int) $data['estimate_minutes']) : null,
            'completed_at' => $status === 'done' ? now() : null,
            'source' => in_array($data['source'] ?? null, Task::SOURCES, true) ? $data['source'] : 'manual',
            'created_by' => $ws->user->id,
        ]));
        $this->assigned($ws, $task, null);
        WorkspaceEvents::fire($ws, 'task.changed', ['task_id' => $task->id, 'change' => 'created']);

        return $task;
    }

    public function updateTask(Workspace $ws, Task $task, array $data): Task
    {
        $ws->authorize('projects.write');
        $before = $task->assignee_id;
        $changes = [];
        foreach (['title', 'description', 'start_date', 'due_date', 'estimate_minutes'] as $field) {
            if (array_key_exists($field, $data)) {
                $changes[$field] = $data[$field];
            }
        }
        if (isset($changes['title']) && trim((string) $changes['title']) === '') {
            throw new ToolRefusal('bad_input', 'عنوان المهمة مطلوب.');
        }
        if (array_key_exists('priority', $data)) {
            $changes['priority'] = in_array($data['priority'], Task::PRIORITIES, true) ? $data['priority'] : $task->priority;
        }
        if (array_key_exists('assignee_id', $data)) {
            $changes['assignee_id'] = $this->member($ws, $data['assignee_id']);
        }
        if (array_key_exists('project', $data)) {
            $changes['project_id'] = $data['project'] ? $this->project($ws, (string) $data['project'])->id : null;
        }
        $this->dates(
            array_key_exists('start_date', $changes) ? $changes['start_date'] : $task->start_date?->toDateString(),
            array_key_exists('due_date', $changes) ? $changes['due_date'] : $task->due_date?->toDateString(),
        );
        if (isset($data['status']) && $data['status'] !== $task->status) {
            $changes += $this->statusChange($task, (string) $data['status']);
        }
        $task->fill($changes)->save();
        $this->assigned($ws, $task, $before);
        WorkspaceEvents::fire($ws, 'task.changed', ['task_id' => $task->id, 'change' => array_keys($changes)]);

        return $task;
    }

    /** Moves a card on the board: a new column (status) and place in it. */
    public function move(Workspace $ws, Task $task, string $status, int $position): Task
    {
        $ws->authorize('projects.write');

        return DB::transaction(function () use ($ws, $task, $status, $position) {
            $changes = $status !== $task->status ? $this->statusChange($task, $status) : [];
            $column = Task::query()->where('workspace_id', $ws->id)->where('project_id', $task->project_id)
                ->where('status', $status)->where('id', '!=', $task->id)->whereNull('parent_id')
                ->orderBy('position')->lockForUpdate()->pluck('id')->all();
            $position = max(0, min($position, count($column)));
            array_splice($column, $position, 0, [$task->id]);
            foreach ($column as $i => $id) {
                if ($id !== $task->id) {
                    Task::query()->whereKey($id)->update(['position' => $i]);
                }
            }
            $task->fill($changes + ['position' => $position])->save();
            WorkspaceEvents::fire($ws, 'task.changed', ['task_id' => $task->id, 'change' => ['status']]);

            return $task;
        });
    }

    private function statusChange(Task $task, string $status): array
    {
        if (! in_array($status, Task::STATUSES, true)) {
            throw new ToolRefusal('bad_input', 'حالة المهمة غير معروفة.');
        }
        if ($status === 'done') {
            $open = Task::query()->whereIn('id', DB::table('task_dependencies')->where('task_id', $task->id)->pluck('depends_on_id'))
                ->whereIn('status', Task::OPEN)->pluck('title')->all();
            if ($open !== []) {
                throw new ToolRefusal('blocked', 'لا يمكن إنهاء المهمة قبل إنهاء ما تعتمد عليه: '.implode('، ', $open));
            }
        }

        return ['status' => $status, 'completed_at' => $status === 'done' ? now() : null];
    }

    /** $task waits for $dependsOn. Refused if it would make a loop. */
    public function depend(Workspace $ws, Task $task, Task $dependsOn): void
    {
        $ws->authorize('projects.write');
        if ($task->id === $dependsOn->id || $this->reaches($dependsOn->id, $task->id)) {
            throw new ToolRefusal('cycle', 'هذا الاعتماد يصنع حلقة بين المهام.');
        }
        DB::table('task_dependencies')->insertOrIgnore(['task_id' => $task->id, 'depends_on_id' => $dependsOn->id, 'created_at' => now(), 'updated_at' => now()]);
    }

    public function undepend(Workspace $ws, Task $task, Task $dependsOn): void
    {
        $ws->authorize('projects.write');
        DB::table('task_dependencies')->where('task_id', $task->id)->where('depends_on_id', $dependsOn->id)->delete();
    }

    /** Whether $from depends, directly or not, on $to. */
    private function reaches(int $from, int $to): bool
    {
        $seen = [];
        $queue = [$from];
        while ($queue !== []) {
            $id = array_shift($queue);
            if ($id === $to) {
                return true;
            }
            if (isset($seen[$id]) || count($seen) > 5000) {
                continue;
            }
            $seen[$id] = true;
            array_push($queue, ...DB::table('task_dependencies')->where('task_id', $id)->pluck('depends_on_id')->all());
        }

        return false;
    }

    public function comment(Workspace $ws, Task $task, string $body, string $source = 'manual'): TaskComment
    {
        $ws->authorize('projects.write');
        $body = trim($body);
        if ($body === '') {
            throw new ToolRefusal('bad_input', 'التعليق فارغ.');
        }
        $comment = TaskComment::query()->create(['task_id' => $task->id, 'user_id' => $ws->user->id, 'body' => mb_substr($body, 0, 5000), 'source' => $source]);
        foreach (array_unique(array_filter([$task->assignee_id, $task->created_by])) as $to) {
            if ((int) $to !== $ws->user->id && $ws->hasMember((int) $to)) {
                $this->notifier->notify($ws->id, (int) $to, 'task.comment', 'تعليق جديد على: '.$task->title, mb_substr($body, 0, 200), '/projects/tasks/'.$task->uuid);
            }
        }

        return $comment;
    }

    /** Progress of one project, or of all the workspace's open work. */
    public function report(Workspace $ws, ?Project $project = null): array
    {
        $tasks = Task::query()->where('workspace_id', $ws->id)->when($project, fn ($q) => $q->where('project_id', $project->id))->get();
        $today = CarbonImmutable::today();
        $counted = $tasks->where('status', '!=', 'cancelled');
        $done = $counted->where('status', 'done')->count();
        $overdue = $tasks->filter(fn (Task $t) => $t->isOverdue());
        $names = User::query()->whereIn('id', $tasks->pluck('assignee_id')->filter()->unique())->pluck('name', 'id');

        return [
            'project' => $project ? ['id' => $project->uuid, 'name' => $project->name, 'status' => $project->status, 'due_date' => $project->due_date?->toDateString()] : null,
            'total' => $counted->count(),
            'by_status' => collect(Task::STATUSES)->mapWithKeys(fn ($s) => [$s => $tasks->where('status', $s)->count()])->all(),
            'progress_percent' => $counted->count() ? (int) round($done * 100 / $counted->count()) : 0,
            'overdue' => $overdue->map(fn (Task $t) => ['id' => $t->uuid, 'title' => $t->title, 'due_date' => $t->due_date->toDateString(), 'days_late' => (int) $t->due_date->diffInDays($today), 'assignee' => $names[$t->assignee_id] ?? null])->values()->all(),
            'due_this_week' => $tasks->filter(fn (Task $t) => in_array($t->status, Task::OPEN, true) && $t->due_date && $t->due_date->between($today, $today->addDays(7)))
                ->map(fn (Task $t) => ['id' => $t->uuid, 'title' => $t->title, 'due_date' => $t->due_date->toDateString(), 'assignee' => $names[$t->assignee_id] ?? null])->values()->all(),
            'completed_last_7_days' => $tasks->filter(fn (Task $t) => $t->completed_at && $t->completed_at->gte($today->subDays(7)))->count(),
            'by_assignee' => $tasks->whereIn('status', Task::OPEN)->groupBy('assignee_id')->map(fn (Collection $g, $id) => ['assignee' => $names[$id] ?? 'غير مسندة', 'open' => $g->count()])->values()->all(),
        ];
    }

    private function assigned(Workspace $ws, Task $task, ?int $before): void
    {
        if ($task->assignee_id && $task->assignee_id !== $before && $task->assignee_id !== $ws->user->id) {
            $this->notifier->notify($ws->id, $task->assignee_id, 'task.assigned', 'أُسندت إليك مهمة: '.$task->title,
                $task->due_date ? 'الاستحقاق '.$task->due_date->toDateString() : null, '/projects/tasks/'.$task->uuid);
        }
    }

    /** A member's id, "me", or null; anyone outside the workspace is refused. */
    public function member(Workspace $ws, mixed $id): ?int
    {
        if ($id === null || $id === '') {
            return null;
        }
        if ($id === 'me') {
            return $ws->user->id;
        }
        if (! is_numeric($id)) {
            $match = User::query()->whereIn('id', $ws->memberIds)->where('name', 'like', '%'.addcslashes((string) $id, '%_\\').'%')->pluck('id');
            if ($match->count() !== 1) {
                throw new ToolRefusal('bad_input', 'لم أحدد عضو الفريق بدقة. اختر الاسم من قائمة الأعضاء.');
            }

            return (int) $match->first();
        }
        if (! $ws->hasMember((int) $id)) {
            throw new ToolRefusal('not_permitted', 'يمكن إسناد المهام لأعضاء مساحة العمل فقط.');
        }

        return (int) $id;
    }

    private function dates(?string $start, ?string $due): void
    {
        foreach ([$start, $due] as $date) {
            if ($date !== null && $date !== '' && ! preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
                throw new ToolRefusal('bad_input', 'التاريخ يُكتب بصيغة YYYY-MM-DD.');
            }
        }
        if ($start && $due && $due < $start) {
            throw new ToolRefusal('bad_input', 'تاريخ الاستحقاق قبل تاريخ البدء.');
        }
    }
}
