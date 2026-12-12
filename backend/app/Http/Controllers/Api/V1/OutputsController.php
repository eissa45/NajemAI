<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Api\V1\Concerns\GuardsTools;
use App\Http\Controllers\Api\V1\Concerns\WorkspaceActor;
use App\Http\Controllers\Controller;
use App\Models\AutomationRun;
use App\Models\Doc;
use App\Models\Task;
use App\Models\WorkspaceAutomation;
use App\Models\WorkspaceAutomationRun;
use App\Services\Automations\AutomationCatalog;
use App\Services\Docs\ArabicText;
use App\Services\Docs\DocService;
use App\Services\Outputs\OutputFiles;
use App\Services\Outputs\OutputKinds;
use App\Services\Tools\Registry\ToolRefusal;
use App\Services\Workspace\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Symfony\Component\HttpFoundation\Response;

/**
 * The outputs box: every result an automation produced, in one list, newest first. Two sources:
 * the person's saved workflows (the text the agents wrote, kept on the run) and the workspace
 * automations (the documents, tasks and audio they created). Each result is sorted onto a shelf
 * (contracts, invoices, minutes…) and a workflow's text can be kept as a document.
 *
 * Internal errors of a run are never sent: a failed run says only that it failed.
 */
class OutputsController extends Controller
{
    use GuardsTools;
    use WorkspaceActor;

    private const PER_PAGE = 20;

    // How far back the box reaches for each source; older results stay on their workflow.
    private const WINDOW = 300;

    public function index(Request $request, DocService $docs): JsonResponse
    {
        $ws = $this->workspace($request);
        $data = $request->validate([
            'kind' => ['nullable', 'string', 'max:20'],
            'q' => ['nullable', 'string', 'max:120'],
            'page' => ['nullable', 'integer', 'min:1', 'max:1000'],
        ]);
        $all = $this->workflowItems($ws)->concat($this->workspaceItems($ws, $docs))
            ->sortByDesc('created_at')->values();

        $terms = ArabicText::terms((string) ($data['q'] ?? ''));
        if ($terms !== []) {
            $all = $all->filter(function (array $item) use ($terms) {
                $hay = ArabicText::fold($item['title'].' '.$item['source_title'].' '.$item['search']);
                foreach ($terms as $term) {
                    if (! str_contains($hay, $term)) {
                        return false;
                    }
                }

                return true;
            })->values();
        }
        // Shelf counts follow the search but not the shelf filter, so the chips show where results are.
        $counts = $all->countBy('kind')->all();
        $kind = (string) ($data['kind'] ?? '');
        if ($kind !== '' && OutputKinds::exists($kind)) {
            $all = $all->where('kind', $kind)->values();
        }

        $page = (int) ($data['page'] ?? 1);
        $total = $all->count();

        return response()->json([
            'data' => $all->forPage($page, self::PER_PAGE)->map(fn (array $item) => collect($item)->except('search')->all())->values(),
            'page' => $page,
            'last_page' => max(1, (int) ceil($total / self::PER_PAGE)),
            'total' => $total,
            'files' => [
                'available' => app(OutputFiles::class)->available(),
                'formats' => collect(OutputFiles::FORMATS)->map(fn (array $f, string $key) => ['key' => $key, 'ar' => $f['ar'], 'en' => $f['en']])->values(),
            ],
            'kinds' => collect(OutputKinds::LABELS)->map(fn (array $label, string $key) => [
                'key' => $key, 'ar' => $label['ar'], 'en' => $label['en'], 'count' => $counts[$key] ?? 0,
            ])->values(),
        ]);
    }

    /** One result in full: the workflow's text, or what a workspace automation made, as markdown. */
    public function show(Request $request, string $key, DocService $docs): JsonResponse
    {
        $ws = $this->workspace($request);
        [$item, $body] = $this->full($ws, $key, $docs);

        return response()->json(['item' => collect($item)->except('search')->all(), 'body' => $body]);
    }

    /** The result as a file: the format of its shelf unless another is asked for (pdf, docx, pptx, xlsx). */
    public function file(Request $request, string $key, DocService $docs, OutputFiles $files): Response
    {
        $ws = $this->workspace($request);
        $format = (string) $request->query('format', '');
        [$item, $body] = $this->full($ws, $key, $docs);
        try {
            $file = $files->make(self::fileDoc($item, $body), $format !== '' ? $format : OutputFiles::formatFor($item['kind']), $ws->id);
        } catch (ToolRefusal $e) {
            return response()->json(['message' => $e->getMessage(), 'code' => $e->kind], $e->kind === 'engine_not_ready' ? 503 : 422);
        }

        return response()->download($file['path'], $file['name'], ['Content-Type' => $file['mime'], 'Cache-Control' => 'private, no-store']);
    }

    /** What export.py lays out: the title, where the result came from and when, and the text. */
    public static function fileDoc(array $item, string $body): array
    {
        $date = $item['created_at'] ? Carbon::parse($item['created_at'])->setTimezone('Asia/Dubai')->locale('ar')->translatedFormat('j F Y، g:i a') : '';

        return ['title' => $item['title'], 'subtitle' => $item['source_title'], 'markdown' => $body !== '' ? $body : $item['excerpt'], 'date' => $date];
    }

    /** @return array{0: array, 1: string} */
    private function full(Workspace $ws, string $key, DocService $docs): array
    {
        [$origin, $id] = $this->parse($key);
        if ($origin === 'wf') {
            $run = $this->ownRun($ws, $id);

            return [$this->workflowItem($run), (string) $run->output_masked];
        }
        $run = $this->workspaceRuns($ws)->whereKey($id)->firstOrFail();
        $item = $this->workspaceItem($run, $ws, $docs);

        return [$item, $this->workspaceBody($run, $item, $ws, $docs)];
    }

    /** Keeps a workflow's result as a document in the «صندوق المخرجات» folder; saving twice opens the same one. */
    public function save(Request $request, string $key, DocService $docs): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.write');
        [$origin, $id] = $this->parse($key);
        abort_unless($origin === 'wf', 422, 'نتائج الأتمتة داخل مساحة العمل محفوظة في المستندات أصلاً.');

        return $this->guard(function () use ($ws, $id, $docs) {
            $run = $this->ownRun($ws, $id);
            if ($run->saved_doc_uuid && Doc::query()->where('workspace_id', $ws->id)->where('uuid', $run->saved_doc_uuid)->exists()) {
                return response()->json(['doc' => $run->saved_doc_uuid, 'existing' => true]);
            }
            $text = trim((string) $run->output_masked);
            abort_if($text === '', 422, 'لا يوجد نص في هذه النتيجة لحفظه.');
            $item = $this->workflowItem($run);
            $doc = $docs->create($ws, [
                'title' => $item['title'],
                'markdown' => $text,
                'folder_id' => $this->outputsFolder($ws, $docs),
                'tags' => ['مخرجات الأتمتة', OutputKinds::LABELS[$item['kind']]['ar']],
                'source' => 'automation',
            ]);
            $run->forceFill(['saved_doc_uuid' => $doc->uuid])->save();

            return response()->json(['doc' => $doc->uuid, 'existing' => false], 201);
        });
    }

    private function workflowItems(Workspace $ws): Collection
    {
        return AutomationRun::query()->with('workflow:id,name,prompt_masked')
            ->where('user_id', $ws->user->id)->latest('id')->limit(self::WINDOW)->get()
            ->map(fn (AutomationRun $run) => $this->workflowItem($run));
    }

    private function workflowItem(AutomationRun $run): array
    {
        $name = $run->workflow?->name ?: 'سير عمل #'.$run->workflow_id;
        $output = (string) $run->output_masked;
        $heading = preg_match('/^\s{0,3}#{1,3}\s+(.+)$/mu', $output, $m) ? trim($m[1], " *_\t") : null;
        $state = match ($run->status) {
            AutomationRun::PENDING_APPROVAL => 'waiting',
            AutomationRun::FAILED, AutomationRun::REJECTED => 'failed',
            default => 'done',
        };

        return [
            'key' => 'wf-'.$run->id,
            'origin' => 'workflow',
            'title' => mb_substr($heading ?: $name, 0, 160),
            'source_title' => $name,
            'kind' => $kind = OutputKinds::ofText($name, (string) $run->workflow?->prompt_masked),
            'format' => OutputFiles::formatFor($kind),
            'state' => $state,
            'trigger' => $run->source,
            'created_at' => $run->created_at?->toIso8601String(),
            // The heading is already the title: the excerpt starts after it.
            'excerpt' => $this->excerpt($heading ? (preg_replace('/^\s{0,3}#{1,3}\s+.+$/mu', '', $output, 1) ?? $output) : $output),
            'has_text' => trim($output) !== '',
            'items' => $run->saved_doc_uuid ? [['type' => 'doc', 'id' => $run->saved_doc_uuid, 'title' => $heading ?: $name]] : [],
            'saved_doc' => $run->saved_doc_uuid,
            'search' => mb_substr($output, 0, 4000),
        ];
    }

    private function workspaceRuns(Workspace $ws)
    {
        return WorkspaceAutomationRun::query()->where('workspace_id', $ws->id)->whereIn('status', ['completed', 'partial', 'failed']);
    }

    private function workspaceItems(Workspace $ws, DocService $docs): Collection
    {
        $runs = $this->workspaceRuns($ws)->latest('id')->limit(self::WINDOW)->get();
        $keys = WorkspaceAutomation::query()->whereIn('id', $runs->pluck('automation_id')->unique())->pluck('key', 'id');
        $titles = $this->titles($ws, $docs, $runs);

        return $runs
            // A follow-up or index run that made nothing is housekeeping, not a result to read.
            ->filter(fn (WorkspaceAutomationRun $run) => ($run->created ?? []) !== [] || $run->status === 'failed')
            ->map(fn (WorkspaceAutomationRun $run) => $this->workspaceItem($run, $ws, $docs, (string) ($keys[$run->automation_id] ?? ''), $titles))
            ->values();
    }

    /** @param array{doc: array<string,string>, task: array<string,string>}|null $titles */
    private function workspaceItem(WorkspaceAutomationRun $run, Workspace $ws, DocService $docs, ?string $key = null, ?array $titles = null): array
    {
        $key ??= (string) WorkspaceAutomation::query()->whereKey($run->automation_id)->value('key');
        $titles ??= $this->titles($ws, $docs, collect([$run]));
        $def = AutomationCatalog::exists($key) ? AutomationCatalog::get($key) : ['title_ar' => 'أتمتة', 'title_en' => 'Automation'];
        $items = [];
        $reply = null;
        foreach ($run->created ?? [] as $made) {
            $type = (string) ($made['type'] ?? '');
            if ($type === 'reply') {
                $reply = (string) ($made['text'] ?? '');

                continue;
            }
            $id = (string) ($made['id'] ?? '');
            // A document the person may not open (private to someone else) is left out.
            if ($type === 'doc' && ! isset($titles['doc'][$id])) {
                continue;
            }
            $items[] = ['type' => $type === 'job' ? 'audio' : $type, 'id' => $id, 'title' => $titles[$type][$id] ?? null];
        }
        $first = collect($items)->firstWhere('type', 'doc')['title'] ?? collect($items)->firstWhere('type', 'task')['title'] ?? null;

        return [
            'key' => 'ws-'.$run->id,
            'origin' => 'workspace',
            'title' => mb_substr($first ?: ($reply ?: $def['title_ar']), 0, 160),
            'source_title' => $def['title_ar'],
            'kind' => $kind = OutputKinds::ofAutomation($key),
            'format' => OutputFiles::formatFor($kind),
            'state' => $run->status === 'failed' ? 'failed' : 'done',
            'trigger' => $run->trigger,
            'created_at' => $run->created_at?->toIso8601String(),
            'excerpt' => $reply ? $this->excerpt($reply) : $this->counted($items),
            'has_text' => true,
            'items' => $items,
            'saved_doc' => null,
            'search' => collect($items)->pluck('title')->filter()->implode(' ').' '.$reply,
        ];
    }

    /** What a workspace automation made, as one page to read: each document in full, then tasks and audio. */
    private function workspaceBody(WorkspaceAutomationRun $run, array $item, Workspace $ws, DocService $docs): string
    {
        if ($item['state'] === 'failed' && $item['items'] === []) {
            return 'لم تكتمل هذه الأتمتة ولم تُنشئ شيئاً. يمكنك تشغيلها مرة أخرى من صفحة الأتمتة.';
        }
        $parts = [];
        foreach ($run->created ?? [] as $made) {
            if (($made['type'] ?? '') === 'reply') {
                $parts[] = (string) ($made['text'] ?? '');
            }
        }
        $docIds = collect($item['items'])->where('type', 'doc')->pluck('id')->all();
        if ($docIds !== []) {
            foreach ($docs->visible($ws)->whereIn('uuid', $docIds)->get(['uuid', 'title', 'text']) as $doc) {
                $parts[] = '## '.$doc->title."\n\n".mb_substr((string) $doc->text, 0, 12000);
            }
        }
        $tasks = collect($item['items'])->where('type', 'task')->pluck('title')->filter();
        if ($tasks->isNotEmpty()) {
            $parts[] = "## المهام المُنشأة\n\n".$tasks->map(fn ($t) => '- '.$t)->implode("\n");
        }
        if (collect($item['items'])->contains('type', 'audio')) {
            $parts[] = "## الصوت\n\nأُنشئ ملف صوتي، وتجده في استوديو الصوت.";
        }

        return implode("\n\n", array_filter($parts, fn ($p) => trim($p) !== ''));
    }

    /** @return array{doc: array<string,string>, task: array<string,string>} titles by uuid, only of what this person may open */
    private function titles(Workspace $ws, DocService $docs, Collection $runs): array
    {
        $ids = ['doc' => [], 'task' => []];
        foreach ($runs as $run) {
            foreach ($run->created ?? [] as $made) {
                $type = $made['type'] ?? null;
                if (isset($ids[$type]) && is_string($made['id'] ?? null)) {
                    $ids[$type][] = $made['id'];
                }
            }
        }

        return [
            'doc' => $ids['doc'] ? $docs->visible($ws)->whereIn('uuid', array_unique($ids['doc']))->pluck('title', 'uuid')->all() : [],
            'task' => $ids['task'] ? Task::query()->where('workspace_id', $ws->id)->whereIn('uuid', array_unique($ids['task']))->pluck('title', 'uuid')->all() : [],
        ];
    }

    private function counted(array $items): string
    {
        $count = collect($items)->countBy('type');
        $bits = array_filter([
            ($count['doc'] ?? 0) ? ($count['doc'].' مستند') : null,
            ($count['task'] ?? 0) ? ($count['task'].' مهمة') : null,
            ($count['audio'] ?? 0) ? ($count['audio'].' ملف صوتي') : null,
        ]);

        return $bits ? 'أنشأت: '.implode('، ', $bits) : 'لم تكتمل هذه الأتمتة.';
    }

    private function excerpt(string $text): string
    {
        $plain = preg_replace(['/^\s{0,3}#{1,6}\s+/mu', '/[*_`>|]+/u', '/\s+/u'], ['', '', ' '], $text) ?? $text;

        return mb_substr(trim($plain), 0, 220);
    }

    private function ownRun(Workspace $ws, int $id): AutomationRun
    {
        return AutomationRun::query()->with('workflow:id,name,prompt_masked')->where('user_id', $ws->user->id)->whereKey($id)->firstOrFail();
    }

    /** @return array{0: string, 1: int} */
    private function parse(string $key): array
    {
        abort_unless((bool) preg_match('/^(wf|ws)-(\d{1,18})$/', $key, $m), 404);

        return [$m[1], (int) $m[2]];
    }

    private function outputsFolder(Workspace $ws, DocService $docs): int
    {
        $existing = \App\Models\DocFolder::query()->where('workspace_id', $ws->id)->whereNull('parent_id')->where('name', 'صندوق المخرجات')->value('id');

        return $existing ?? $docs->folder($ws, 'صندوق المخرجات', null)->id;
    }
}
