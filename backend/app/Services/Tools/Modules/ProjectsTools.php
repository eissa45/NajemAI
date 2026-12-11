<?php

namespace App\Services\Tools\Modules;

use App\Models\Project;
use App\Models\Task;
use App\Models\User;
use App\Services\Projects\ProjectService;
use App\Services\Tools\Registry\ToolContext;
use App\Services\Tools\Registry\ToolModule;
use App\Services\Tools\Registry\ToolSpec;
use App\Services\Workspace\Links;

/** Projects and tasks for the projects agent and the meetings assistant. Plain code. */
final class ProjectsTools implements ToolModule
{
    public function __construct(private readonly ProjectService $projects) {}

    public function tools(): array
    {
        $str = fn (string $d) => ['type' => 'string', 'description' => $d];
        $date = fn (string $d) => ['type' => 'string', 'description' => $d.' (YYYY-MM-DD)'];
        $all = ['projects', 'meetings', 'knowledge', 'scheduling'];

        return [
            new ToolSpec(
                'workspace_members', 'أعضاء مساحة العمل', 'Workspace members',
                'Lists the people in the workspace (id and name), to assign tasks or bookings to the right person.',
                ['type' => 'object', 'properties' => new \stdClass],
                ['members' => 'list of {id, name}'],
                'projects.read', 'code', 'code', ['projects', 'meetings', 'scheduling'], 60,
                fn (ToolContext $ctx) => ['members' => User::query()->whereIn('id', $ctx->workspace->memberIds)->orderBy('name')->get(['id', 'name'])->toArray(), 'me' => $ctx->userId()],
            ),
            new ToolSpec(
                'projects_list', 'قائمة المشاريع', 'List projects',
                'Lists the workspace projects with their status, due date and open/overdue task counts.',
                ['type' => 'object', 'properties' => ['include_done' => ['type' => 'boolean']]],
                ['projects' => 'list of {project_id, name, status, due_date, open, overdue}'],
                'projects.read', 'code', 'code', $all, 60,
                function (ToolContext $ctx, array $in) {
                    $rows = Project::query()->where('workspace_id', $ctx->workspace->id)
                        ->when(! ($in['include_done'] ?? false), fn ($q) => $q->whereIn('status', ['active', 'on_hold']))->latest('updated_at')->limit(50)->get();

                    return ['projects' => $rows->map(fn (Project $p) => [
                        'project_id' => $p->uuid, 'name' => $p->name, 'status' => $p->status, 'due_date' => $p->due_date?->toDateString(),
                        'open' => Task::query()->where('project_id', $p->id)->whereIn('status', Task::OPEN)->count(),
                        'overdue' => Task::query()->where('project_id', $p->id)->whereIn('status', Task::OPEN)->where('due_date', '<', today()->toDateString())->count(),
                    ])->all()];
                },
            ),
            new ToolSpec(
                'project_create', 'إنشاء مشروع', 'Create a project',
                'Creates a project in the workspace.',
                ['type' => 'object', 'properties' => ['name' => $str('Project name'), 'description' => $str('Short description'), 'due_date' => $date('Target date')], 'required' => ['name']],
                ['project_id' => 'id', 'name' => 'name'],
                'projects.write', 'code', 'code', ['projects'], 10,
                function (ToolContext $ctx, array $in) {
                    $p = $this->projects->createProject($ctx->workspace, $in);

                    return ['project_id' => $p->uuid, 'name' => $p->name, 'url' => '/projects/'.$p->uuid];
                },
                writes: true,
            ),
            new ToolSpec(
                'tasks_list', 'قائمة المهام', 'List tasks',
                'Lists tasks: of a project, assigned to me, or overdue. Returns status, assignee, due date.',
                ['type' => 'object', 'properties' => [
                    'project' => $str('Project id or name'),
                    'view' => ['type' => 'string', 'enum' => ['open', 'mine', 'overdue', 'all']],
                ]],
                ['tasks' => 'list of {task_id, title, status, priority, assignee, due_date, overdue, project}'],
                'projects.read', 'code', 'code', $all, 60,
                function (ToolContext $ctx, array $in) {
                    $q = Task::query()->where('workspace_id', $ctx->workspace->id);
                    if (! empty($in['project'])) {
                        $q->where('project_id', $this->projects->project($ctx->workspace, (string) $in['project'])->id);
                    }
                    match ($in['view'] ?? 'open') {
                        'mine' => $q->where('assignee_id', $ctx->userId())->whereIn('status', Task::OPEN),
                        'overdue' => $q->whereIn('status', Task::OPEN)->where('due_date', '<', today()->toDateString()),
                        'all' => $q,
                        default => $q->whereIn('status', Task::OPEN),
                    };
                    $tasks = $q->orderByRaw('due_date IS NULL')->orderBy('due_date')->limit(60)->get();
                    $names = User::query()->whereIn('id', $tasks->pluck('assignee_id')->filter())->pluck('name', 'id');
                    $projects = Project::query()->whereIn('id', $tasks->pluck('project_id')->filter())->pluck('name', 'id');

                    return ['tasks' => $tasks->map(fn (Task $t) => [
                        'task_id' => $t->uuid, 'title' => $t->title, 'status' => $t->status, 'priority' => $t->priority,
                        'assignee' => $names[$t->assignee_id] ?? null, 'due_date' => $t->due_date?->toDateString(), 'overdue' => $t->isOverdue(),
                        'project' => $projects[$t->project_id] ?? null,
                    ])->all()];
                },
            ),
            new ToolSpec(
                'task_create', 'إنشاء مهمة', 'Create a task',
                'Creates a task, optionally in a project, as a subtask, with an assignee (member id from workspace_members, or "me") and due date.',
                ['type' => 'object', 'properties' => [
                    'title' => $str('What has to be done'),
                    'project' => $str('Project id or name'),
                    'parent' => $str('Parent task id, for a subtask'),
                    'assignee_id' => $str('Member id, or "me"'),
                    'due_date' => $date('Due date'),
                    'priority' => ['type' => 'string', 'enum' => Task::PRIORITIES],
                    'description' => $str('Details'),
                ], 'required' => ['title']],
                ['task_id' => 'id', 'url' => 'where to open it'],
                'projects.write', 'code', 'code', ['projects', 'meetings'], 30,
                function (ToolContext $ctx, array $in) {
                    $task = $this->projects->createTask($ctx->workspace, $in + ['source' => $ctx->source === 'automation' ? 'automation' : 'agent']);

                    return ['task_id' => $task->uuid, 'title' => $task->title, 'url' => '/projects/tasks/'.$task->uuid];
                },
                writes: true,
            ),
            new ToolSpec(
                'task_update', 'تحديث مهمة', 'Update a task',
                'Changes a task\'s status (todo, in_progress, review, done, cancelled), assignee, due date, priority or title, and can add a comment.',
                ['type' => 'object', 'properties' => [
                    'task_id' => $str('Task id'),
                    'status' => ['type' => 'string', 'enum' => Task::STATUSES],
                    'assignee_id' => $str('Member id, or "me"'),
                    'due_date' => $date('New due date'),
                    'priority' => ['type' => 'string', 'enum' => Task::PRIORITIES],
                    'title' => $str('New title'),
                    'comment' => $str('A comment to add'),
                ], 'required' => ['task_id']],
                ['task_id' => 'id', 'status' => 'status now'],
                'projects.write', 'code', 'code', ['projects', 'meetings'], 30,
                function (ToolContext $ctx, array $in) {
                    $task = $this->projects->task($ctx->workspace, (string) ($in['task_id'] ?? ''));
                    $changes = array_intersect_key($in, array_flip(['status', 'assignee_id', 'due_date', 'priority', 'title']));
                    if ($changes !== []) {
                        $task = $this->projects->updateTask($ctx->workspace, $task, $changes);
                    }
                    if (! empty($in['comment'])) {
                        $this->projects->comment($ctx->workspace, $task, (string) $in['comment'], $ctx->source === 'automation' ? 'automation' : 'agent');
                    }

                    return ['task_id' => $task->uuid, 'status' => $task->status, 'due_date' => $task->due_date?->toDateString()];
                },
                writes: true,
            ),
            new ToolSpec(
                'project_report', 'تقرير تقدم المشروع', 'Project progress report',
                'Progress of a project (or of all work when no project is given): counts by status, percent done, overdue tasks, due this week, done in the last 7 days, open work per person.',
                ['type' => 'object', 'properties' => ['project' => $str('Project id or name; empty for all')]],
                ['report' => 'progress figures computed from the tasks'],
                'projects.read', 'code', 'code', ['projects', 'meetings'], 30,
                fn (ToolContext $ctx, array $in) => $this->projects->report($ctx->workspace, ! empty($in['project']) ? $this->projects->project($ctx->workspace, (string) $in['project']) : null),
            ),
            new ToolSpec(
                'link_records', 'ربط عنصرين', 'Link two records',
                'Links two workspace records, e.g. a document to a task or a recording to a project. Types: doc, project, task, booking, recording, media, audio.',
                ['type' => 'object', 'properties' => [
                    'from_type' => $str('Type of the first record'), 'from_id' => $str('Its id'),
                    'to_type' => $str('Type of the second record'), 'to_id' => $str('Its id'),
                ], 'required' => ['from_type', 'from_id', 'to_type', 'to_id']],
                ['linked' => 'true'],
                'projects.write', 'code', 'code', ['projects', 'meetings', 'knowledge'], 30,
                function (ToolContext $ctx, array $in) {
                    Links::link($ctx->workspace, (string) $in['from_type'], (string) $in['from_id'], (string) $in['to_type'], (string) $in['to_id']);

                    return ['linked' => true];
                },
                writes: true,
            ),
        ];
    }
}
