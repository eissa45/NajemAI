<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Api\V1\Concerns\WorkspaceActor;
use App\Http\Controllers\Controller;
use App\Models\Doc;
use App\Models\DocFolder;
use App\Models\DocShare;
use App\Models\DocVersion;
use App\Models\User;
use App\Services\Docs\DocService;
use App\Services\Tools\Registry\ToolRefusal;
use App\Services\Tools\ToolInputError;
use App\Services\Workspace\Links;
use App\Services\Workspace\ShareLinks;
use App\Services\Workspace\Workspace;
use App\Services\Workspace\WorkspaceEvents;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Documents and knowledge for the screens: folders, pages, versions, sharing, links, search. */
class DocsController extends Controller
{
    use WorkspaceActor;

    public function __construct(private readonly DocService $docs) {}

    public function index(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.read');
        $q = trim((string) $request->query('q', ''));
        if ($q !== '') {
            $hits = $this->docs->search($ws, $q, 40);

            return response()->json(['docs' => array_map(fn ($hit) => $this->summary($hit['doc']) + ['snippet' => $hit['snippet']], $hits)]);
        }
        $docs = $this->docs->visible($ws)
            ->when($request->filled('folder'), fn ($query) => $query->where('folder_id', (int) $request->query('folder')))
            ->when($request->filled('tag'), fn ($query) => $query->whereJsonContains('tags', (string) $request->query('tag')))
            ->latest('updated_at')->limit(200)
            ->get(['id', 'uuid', 'title', 'folder_id', 'parent_id', 'tags', 'visibility', 'source', 'version', 'created_by', 'updated_at']);

        return response()->json([
            'docs' => $docs->map(fn (Doc $doc) => $this->summary($doc))->values(),
            'folders' => DocFolder::query()->where('workspace_id', $ws->id)->orderBy('name')->get(['id', 'parent_id', 'name']),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.write');
        $data = $request->validate([
            'title' => ['nullable', 'string', 'max:200'],
            'content' => ['nullable', 'array'],
            'markdown' => ['nullable', 'string', 'max:500000'],
            'folder_id' => ['nullable', 'integer'],
            'parent' => ['nullable', 'uuid'],
            'tags' => ['nullable', 'array'],
            'visibility' => ['nullable', 'in:workspace,private'],
        ]);

        return $this->guard(function () use ($ws, $data) {
            $doc = $this->docs->create($ws, $data);
            WorkspaceEvents::fire($ws, 'doc.saved', ['doc_id' => $doc->id]);

            return response()->json($this->full($ws, $doc), 201);
        });
    }

    public function show(Request $request, string $doc): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.read');

        return $this->guard(fn () => response()->json($this->full($ws, $this->docs->find($ws, $doc))));
    }

    public function update(Request $request, string $doc): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.write');
        $data = $request->validate([
            'title' => ['sometimes', 'nullable', 'string', 'max:200'],
            'content' => ['sometimes', 'array'],
            'tags' => ['sometimes', 'nullable', 'array'],
            'visibility' => ['sometimes', 'in:workspace,private'],
            'folder_id' => ['sometimes', 'nullable', 'integer'],
            'base_version' => ['required', 'integer'],
            'mark_version' => ['sometimes', 'boolean'],
        ]);

        return $this->guard(function () use ($ws, $doc, $data, $request) {
            $saved = $this->docs->update($ws, $this->docs->find($ws, $doc), $data, (int) $data['base_version'], $request->boolean('mark_version'));
            WorkspaceEvents::fire($ws, 'doc.saved', ['doc_id' => $saved->id]);

            return response()->json(['uuid' => $saved->uuid, 'version' => $saved->version, 'updated_at' => $saved->updated_at]);
        });
    }

    public function destroy(Request $request, string $doc): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.write');

        return $this->guard(function () use ($ws, $doc) {
            $found = $this->docs->find($ws, $doc);
            if (! $this->docs->canEdit($ws, $found)) {
                throw new ToolRefusal('not_permitted', 'ليست لديك صلاحية حذف هذا المستند.');
            }
            $found->delete(); // soft delete: kept for recovery

            return response()->json(['deleted' => true]);
        });
    }

    public function versions(Request $request, string $doc): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.read');

        return $this->guard(function () use ($ws, $doc) {
            $found = $this->docs->find($ws, $doc);
            $rows = DocVersion::query()->where('doc_id', $found->id)->latest('id')->limit(100)->get(['id', 'version', 'title', 'reason', 'created_by', 'created_at']);
            $names = User::query()->whereIn('id', $rows->pluck('created_by'))->pluck('name', 'id');

            return response()->json(['versions' => $rows->map(fn ($v) => $v->toArray() + ['author' => $names[$v->created_by] ?? null])]);
        });
    }

    public function version(Request $request, string $doc, int $version): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.read');

        return $this->guard(function () use ($ws, $doc, $version) {
            $found = $this->docs->find($ws, $doc);
            $row = DocVersion::query()->where('doc_id', $found->id)->whereKey($version)->firstOrFail();

            return response()->json(['id' => $row->id, 'version' => $row->version, 'title' => $row->title, 'content' => $row->content, 'created_at' => $row->created_at]);
        });
    }

    public function restore(Request $request, string $doc, int $version): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.write');

        return $this->guard(function () use ($ws, $doc, $version) {
            $restored = $this->docs->restore($ws, $this->docs->find($ws, $doc), $version);
            WorkspaceEvents::fire($ws, 'doc.saved', ['doc_id' => $restored->id]);

            return response()->json($this->full($ws, $restored));
        });
    }

    public function folder(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.write');
        $data = $request->validate(['name' => ['required', 'string', 'max:120'], 'parent_id' => ['nullable', 'integer']]);

        return $this->guard(fn () => response()->json($this->docs->folder($ws, $data['name'], $data['parent_id'] ?? null), 201));
    }

    public function share(Request $request, string $doc): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.write');
        $data = $request->validate(['member_id' => ['required', 'integer'], 'permission' => ['required', 'in:view,edit,none']]);

        return $this->guard(function () use ($ws, $doc, $data) {
            $found = $this->docs->find($ws, $doc);
            if (! $this->docs->canEdit($ws, $found) || ! $ws->hasMember((int) $data['member_id'])) {
                throw new ToolRefusal('not_permitted', 'يمكن المشاركة مع أعضاء مساحة العمل فقط، ولمن يملك التعديل.');
            }
            $data['permission'] === 'none'
                ? DocShare::query()->where('doc_id', $found->id)->where('user_id', $data['member_id'])->delete()
                : DocShare::query()->updateOrCreate(['doc_id' => $found->id, 'user_id' => $data['member_id']], ['permission' => $data['permission']]);

            return response()->json($this->full($ws, $found));
        });
    }

    public function createLink(Request $request, string $doc): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.write');
        $days = $request->validate(['days' => ['nullable', 'integer', 'min:1', 'max:365']])['days'] ?? null;

        return $this->guard(function () use ($ws, $doc, $days) {
            $found = $this->docs->find($ws, $doc);
            if (! $this->docs->canEdit($ws, $found)) {
                throw new ToolRefusal('not_permitted', 'ليست لديك صلاحية مشاركة هذا المستند.');
            }
            $made = ShareLinks::create($ws, 'doc', $found->id, $days);

            // The token is returned once; only its hash is stored.
            return response()->json(['id' => $made['link']->id, 'token' => $made['token'], 'expires_at' => $made['link']->expires_at], 201);
        });
    }

    public function revokeLink(Request $request, string $doc, int $link): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.write');

        return $this->guard(function () use ($ws, $doc, $link) {
            $this->docs->find($ws, $doc);

            return response()->json(['revoked' => ShareLinks::revoke($ws->id, $link)]);
        });
    }

    public function link(Request $request, string $doc): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.write');
        $data = $request->validate(['type' => ['required', 'in:project,task,booking,recording,contact,media,audio,doc'], 'ref' => ['required', 'string', 'max:64'], 'remove' => ['sometimes', 'boolean']]);

        return $this->guard(function () use ($ws, $doc, $data, $request) {
            $found = $this->docs->find($ws, $doc);
            if ($request->boolean('remove')) {
                $target = Links::find($ws, $data['type'], $data['ref']);
                if ($target) {
                    Links::unlink($ws, 'doc', $found->id, $data['type'], (int) $target->getKey());
                }
            } else {
                Links::link($ws, 'doc', $found->id, $data['type'], $data['ref']);
            }

            return response()->json(['links' => Links::described($ws, 'doc', $found->id)]);
        });
    }

    /** A page opened from a read-only share link (no Najem account). */
    public function shared(string $token): JsonResponse
    {
        $link = ShareLinks::resolve('doc', $token);
        $doc = $link ? Doc::query()->whereKey($link->subject_id)->first() : null;
        if ($doc === null) {
            return response()->json(['message' => 'الرابط غير صالح أو انتهت صلاحيته.'], 404);
        }

        return response()->json(['title' => $doc->title, 'content' => $doc->content, 'updated_at' => $doc->updated_at]);
    }

    private function summary(Doc $doc): array
    {
        return ['uuid' => $doc->uuid, 'title' => $doc->title, 'folder_id' => $doc->folder_id, 'parent_id' => $doc->parent_id, 'tags' => $doc->tags ?? [], 'visibility' => $doc->visibility, 'source' => $doc->source, 'version' => $doc->version, 'updated_at' => $doc->updated_at];
    }

    private function full(Workspace $ws, Doc $doc): array
    {
        $parent = $doc->parent_id ? Doc::query()->whereKey($doc->parent_id)->value('uuid') : null;
        $children = $this->docs->visible($ws)->where('parent_id', $doc->id)->get(['uuid', 'title']);
        $backlinks = $this->docs->visible($ws)->where('search_text', 'like', '%'.$doc->uuid.'%')->where('id', '!=', $doc->id)->limit(20)->get(['uuid', 'title']);

        return $this->summary($doc) + [
            'content' => $doc->content,
            'parent' => $parent,
            'children' => $children,
            'backlinks' => $backlinks,
            'can_edit' => $this->docs->canEdit($ws, $doc),
            'shares' => DocShare::query()->where('doc_id', $doc->id)->get(['user_id', 'permission']),
            'share_links' => ShareLinks::list($ws->id, 'doc', $doc->id),
            'links' => Links::described($ws, 'doc', $doc->id),
            'members' => User::query()->whereIn('id', $ws->memberIds)->get(['id', 'name']),
        ];
    }

    private function guard(callable $work): JsonResponse
    {
        try {
            return $work();
        } catch (ToolRefusal $e) {
            return response()->json(['message' => $e->getMessage(), 'code' => $e->kind], match ($e->kind) {
                'not_found' => 404, 'not_permitted' => 403, 'version_conflict' => 409, default => 422,
            });
        } catch (ToolInputError $e) {
            return response()->json(['message' => 'محتوى المستند غير صالح: '.$e->getMessage(), 'code' => 'bad_input'], 422);
        }
    }
}
