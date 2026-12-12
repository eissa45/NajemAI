<?php

namespace App\Services\Docs;

use App\Models\Doc;
use App\Models\DocFolder;
use App\Models\DocShare;
use App\Models\DocVersion;
use App\Services\Tools\Registry\ToolRefusal;
use App\Services\Workspace\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Documents of a workspace: who may see and edit each one, saving with a version check (two
 * editors never overwrite each other silently), versions to restore, and search. Plain code.
 *
 * Visibility: "workspace" pages are open to every member; "private" pages to their author and the
 * members they are shared with (view or edit). The workspace owner and admins see everything.
 */
final class DocService
{
    // Autosaves closer together than this update the page without a new version.
    private const VERSION_EVERY_SECONDS = 600;

    public function visible(Workspace $ws): Builder
    {
        $query = Doc::query()->where('workspace_id', $ws->id);
        if ($ws->role === 'member') {
            $me = $ws->user->id;
            $query->where(fn (Builder $q) => $q->where('visibility', 'workspace')->orWhere('created_by', $me)
                ->orWhereIn('id', DocShare::query()->select('doc_id')->where('user_id', $me)));
        }

        return $query;
    }

    public function find(Workspace $ws, string $uuid): Doc
    {
        return $this->visible($ws)->where('uuid', $uuid)->first()
            ?? throw new ToolRefusal('not_found', 'المستند غير موجود أو ليس لديك وصول إليه.');
    }

    public function canEdit(Workspace $ws, Doc $doc): bool
    {
        if (! $ws->can('docs.write')) {
            return false;
        }
        if ($ws->role !== 'member' || $doc->visibility === 'workspace' || (int) $doc->created_by === $ws->user->id) {
            return true;
        }

        return DocShare::query()->where('doc_id', $doc->id)->where('user_id', $ws->user->id)->where('permission', 'edit')->exists();
    }

    /** @param array{title?: string, content?: array, markdown?: string, folder_id?: ?int, parent?: ?string, tags?: array, visibility?: string, source?: string} $data */
    public function create(Workspace $ws, array $data): Doc
    {
        $ws->authorize('docs.write');
        $content = isset($data['content']) ? RichText::validate($data['content']) : RichText::fromMarkdown((string) ($data['markdown'] ?? ''));
        $title = $this->title($data['title'] ?? null, $content);
        $folder = $this->folderId($ws, $data['folder_id'] ?? null);
        $parent = ! empty($data['parent']) ? $this->find($ws, (string) $data['parent'])->id : null;

        return DB::transaction(function () use ($ws, $data, $content, $title, $folder, $parent) {
            $doc = Doc::query()->create([
                'uuid' => (string) Str::uuid(),
                'workspace_id' => $ws->id,
                'folder_id' => $folder,
                'parent_id' => $parent,
                'title' => $title,
                'tags' => $this->tags($data['tags'] ?? []),
                'visibility' => in_array($data['visibility'] ?? null, Doc::VISIBILITIES, true) ? $data['visibility'] : 'workspace',
                'source' => in_array($data['source'] ?? null, Doc::SOURCES, true) ? $data['source'] : 'manual',
                'version' => 1,
                'created_by' => $ws->user->id,
                'updated_by' => $ws->user->id,
            ] + $this->body($title, $content));
            $this->snapshot($doc, $ws->user->id, 'created');

            return $doc;
        });
    }

    /**
     * Saves a page. $baseVersion is the version the editor started from; if someone saved since,
     * the save is refused (409) and the editor offers to reload, instead of overwriting.
     */
    public function update(Workspace $ws, Doc $doc, array $data, ?int $baseVersion, bool $markVersion = false): Doc
    {
        if (! $this->canEdit($ws, $doc)) {
            throw new ToolRefusal('not_permitted', 'ليست لديك صلاحية تعديل هذا المستند.');
        }

        return DB::transaction(function () use ($ws, $doc, $data, $baseVersion, $markVersion) {
            $doc = Doc::query()->whereKey($doc->id)->lockForUpdate()->firstOrFail();
            if ($baseVersion !== null && $baseVersion !== (int) $doc->version) {
                throw new ToolRefusal('version_conflict', 'عُدّل المستند من شخص آخر بعد فتحه. أعد تحميله ثم احفظ.');
            }
            $content = array_key_exists('content', $data) ? RichText::validate($data['content'])
                : (array_key_exists('markdown', $data) ? RichText::fromMarkdown((string) $data['markdown']) : $doc->content);
            if (isset($data['append_markdown'])) {
                $extra = RichText::fromMarkdown((string) $data['append_markdown'])['content'];
                $content['content'] = array_merge($content['content'] ?? [], $extra);
            }
            $title = array_key_exists('title', $data) ? $this->title($data['title'], $content) : $doc->title;
            $changes = $this->body($title, $content) + ['title' => $title, 'updated_by' => $ws->user->id, 'version' => $doc->version + 1];
            foreach (['tags', 'visibility', 'folder_id'] as $field) {
                if (array_key_exists($field, $data)) {
                    $changes[$field] = match ($field) {
                        'tags' => $this->tags($data['tags'] ?? []),
                        'visibility' => in_array($data['visibility'], Doc::VISIBILITIES, true) ? $data['visibility'] : $doc->visibility,
                        'folder_id' => $this->folderId($ws, $data['folder_id']),
                    };
                }
            }
            $doc->fill($changes)->save();

            $last = DocVersion::query()->where('doc_id', $doc->id)->latest('id')->first();
            if ($markVersion || $last === null || $last->created_at->diffInSeconds(now()) >= self::VERSION_EVERY_SECONDS) {
                $this->snapshot($doc, $ws->user->id, $markVersion ? 'manual' : 'autosave');
            }

            return $doc;
        });
    }

    public function restore(Workspace $ws, Doc $doc, int $versionId): Doc
    {
        $version = DocVersion::query()->where('doc_id', $doc->id)->whereKey($versionId)->first()
            ?? throw new ToolRefusal('not_found', 'النسخة غير موجودة.');
        // The current state is kept first, so a restore can itself be undone.
        $this->snapshot($doc, $ws->user->id, 'before_restore');

        return $this->update($ws, $doc, ['title' => $version->title, 'content' => $version->content], null, true);
    }

    /**
     * Search by words in title and text (Arabic folded). Every word must appear; titles weigh more.
     *
     * @return list<array{doc: Doc, snippet: string, score: int}>
     */
    public function search(Workspace $ws, string $query, int $limit = 20, ?array $onlyIds = null, bool $anyWord = false): array
    {
        $terms = ArabicText::terms($query);
        if ($anyWord) {
            // A question: its longer words, any of which may match (short words match everything).
            $terms = array_values(array_filter($terms, fn ($t) => mb_strlen($t) >= 4));
        }
        if ($terms === []) {
            return [];
        }
        $rows = $this->visible($ws)
            ->when($onlyIds !== null, fn ($q) => $q->whereIn('id', $onlyIds))
            ->where(function (Builder $q) use ($terms, $anyWord) {
                foreach ($terms as $term) {
                    $like = '%'.addcslashes($term, '%_\\').'%';
                    $anyWord ? $q->orWhere('search_text', 'like', $like) : $q->where('search_text', 'like', $like);
                }
            })
            ->latest('updated_at')->limit(200)->get();

        $results = [];
        foreach ($rows as $doc) {
            $title = ArabicText::fold($doc->title);
            $text = $doc->search_text;
            $score = 0;
            foreach ($terms as $term) {
                $score += substr_count($title, $term) * 5 + min(20, substr_count($text, $term));
            }
            $results[] = ['doc' => $doc, 'snippet' => $this->snippet($doc->text, $terms), 'score' => $score];
        }
        usort($results, fn ($a, $b) => $b['score'] <=> $a['score']);

        return array_slice($results, 0, $limit);
    }

    private function snippet(string $text, array $terms): string
    {
        $folded = ArabicText::fold($text);
        $pos = null;
        foreach ($terms as $term) {
            $p = mb_strpos($folded, $term);
            if ($p !== false && ($pos === null || $p < $pos)) {
                $pos = $p;
            }
        }
        // Folding keeps the text's length except for removed marks, so the position is close enough.
        $start = max(0, ($pos ?? 0) - 60);

        return trim(($start > 0 ? '…' : '').mb_substr($text, $start, 220));
    }

    public function folder(Workspace $ws, string $name, ?int $parentId): DocFolder
    {
        $ws->authorize('docs.write');

        return DocFolder::query()->create([
            'workspace_id' => $ws->id,
            'parent_id' => $this->folderId($ws, $parentId),
            'name' => mb_substr(trim($name) ?: 'مجلد جديد', 0, 120),
            'created_by' => $ws->user->id,
        ]);
    }

    private function folderId(Workspace $ws, mixed $id): ?int
    {
        if ($id === null || $id === '') {
            return null;
        }

        return DocFolder::query()->where('workspace_id', $ws->id)->whereKey((int) $id)->value('id')
            ?? throw new ToolRefusal('not_found', 'المجلد غير موجود.');
    }

    private function snapshot(Doc $doc, int $userId, string $reason): void
    {
        DocVersion::query()->create([
            'doc_id' => $doc->id, 'version' => $doc->version, 'title' => $doc->title,
            'content' => $doc->content, 'reason' => $reason, 'created_by' => $userId, 'created_at' => now(),
        ]);
    }

    private function body(string $title, array $content): array
    {
        $text = RichText::toText($content);

        // Linked pages' ids go in the search text too, so a page can list what links to it.
        $refs = implode(' ', RichText::docRefs($content));

        return ['content' => $content, 'text' => $text, 'search_text' => ArabicText::fold($title."\n".$text)."\n".$refs];
    }

    private function title(?string $title, array $content): string
    {
        $title = trim((string) $title);
        if ($title === '') {
            $first = strtok(RichText::toText($content), "\n");
            $title = $first !== false && trim($first) !== '' ? trim($first, " #-[]x\t") : 'مستند بلا عنوان';
        }

        return mb_substr($title, 0, 200);
    }

    /** @return list<string> */
    private function tags(mixed $tags): array
    {
        $tags = is_array($tags) ? $tags : [];

        return array_values(array_unique(array_slice(array_filter(array_map(fn ($t) => mb_substr(trim((string) $t), 0, 40), $tags)), 0, 20)));
    }
}
