<?php

namespace App\Services\Tools\Modules;

use App\Services\Docs\DocService;
use App\Services\Tools\Registry\ToolContext;
use App\Services\Tools\Registry\ToolModule;
use App\Services\Tools\Registry\ToolSpec;
use App\Services\Workspace\Links;
use App\Services\Workspace\WorkspaceEvents;

/** Documents for the knowledge agent: search, read, create, update. Plain code, no outside calls. */
final class DocsTools implements ToolModule
{
    public function __construct(private readonly DocService $docs) {}

    public function tools(): array
    {
        $str = fn (string $d) => ['type' => 'string', 'description' => $d];

        return [
            new ToolSpec(
                'docs_search', 'البحث في المستندات', 'Search documents',
                'Searches the workspace documents the person may see, by words in the title and text (Arabic spelling variants match). Returns titles, ids and a snippet.',
                ['type' => 'object', 'properties' => ['query' => $str('Words to find'), 'limit' => ['type' => 'integer', 'description' => '1-20, default 8']], 'required' => ['query']],
                ['results' => 'list of {doc_id, title, snippet, updated_at}'],
                'docs.read', 'code', 'code', ['knowledge', 'meetings', 'projects', 'voice', 'visual'], 60,
                fn (ToolContext $ctx, array $in) => ['results' => array_map(fn ($hit) => [
                    'doc_id' => $hit['doc']->uuid, 'title' => $hit['doc']->title, 'snippet' => $hit['snippet'], 'updated_at' => $hit['doc']->updated_at?->toIso8601String(),
                ], $this->docs->search($ctx->workspace, (string) ($in['query'] ?? ''), max(1, min(20, (int) ($in['limit'] ?? 8)))))],
            ),
            new ToolSpec(
                'docs_read', 'قراءة مستند', 'Read a document',
                'Reads one document as plain text (tasks as [ ]/[x], tables as | cells |), with what it is linked to.',
                ['type' => 'object', 'properties' => ['doc_id' => $str('The document id from docs_search')], 'required' => ['doc_id']],
                ['doc_id' => 'id', 'title' => 'title', 'text' => 'plain text (first 20,000 characters)', 'links' => 'linked records'],
                'docs.read', 'code', 'code', ['knowledge', 'meetings', 'projects', 'voice', 'visual'], 60,
                function (ToolContext $ctx, array $in) {
                    $doc = $this->docs->find($ctx->workspace, (string) ($in['doc_id'] ?? ''));

                    return ['doc_id' => $doc->uuid, 'title' => $doc->title, 'text' => mb_substr($doc->text, 0, 20000), 'truncated' => mb_strlen($doc->text) > 20000, 'tags' => $doc->tags ?? [], 'links' => Links::described($ctx->workspace, 'doc', $doc->id)];
                },
            ),
            new ToolSpec(
                'docs_create', 'إنشاء مستند', 'Create a document',
                'Creates a document in the workspace from Markdown (# headings, - lists, - [ ] tasks, | tables |). Optionally links it to a project or booking.',
                ['type' => 'object', 'properties' => [
                    'title' => $str('Title'),
                    'markdown' => $str('Body in simple Markdown'),
                    'tags' => ['type' => 'array', 'items' => ['type' => 'string']],
                    'project_id' => $str('Optional project id to link'),
                    'booking_id' => $str('Optional booking id to link'),
                ], 'required' => ['title', 'markdown']],
                ['doc_id' => 'id of the new document', 'url' => 'where to open it'],
                'docs.write', 'code', 'hosting', ['knowledge', 'meetings', 'projects'], 20,
                function (ToolContext $ctx, array $in) {
                    $doc = $this->docs->create($ctx->workspace, ['title' => $in['title'] ?? null, 'markdown' => (string) ($in['markdown'] ?? ''), 'tags' => $in['tags'] ?? [], 'source' => $ctx->source === 'automation' ? 'automation' : 'agent']);
                    foreach (['project' => 'project_id', 'booking' => 'booking_id'] as $type => $key) {
                        if (! empty($in[$key])) {
                            Links::link($ctx->workspace, 'doc', $doc->id, $type, (string) $in[$key]);
                        }
                    }
                    WorkspaceEvents::fire($ctx->workspace, 'doc.saved', ['doc_id' => $doc->id]);

                    return ['doc_id' => $doc->uuid, 'title' => $doc->title, 'url' => '/docs/'.$doc->uuid];
                },
                writes: true,
            ),
            new ToolSpec(
                'docs_update', 'تحديث مستند', 'Update a document',
                'Appends Markdown to a document, or replaces its body, or renames it. Keeps a version that can be restored.',
                ['type' => 'object', 'properties' => [
                    'doc_id' => $str('Document id'),
                    'append_markdown' => $str('Markdown to add at the end'),
                    'replace_markdown' => $str('Markdown to replace the whole body'),
                    'title' => $str('New title'),
                ], 'required' => ['doc_id']],
                ['doc_id' => 'id', 'version' => 'new version number'],
                'docs.write', 'code', 'hosting', ['knowledge', 'meetings', 'projects'], 20,
                function (ToolContext $ctx, array $in) {
                    $doc = $this->docs->find($ctx->workspace, (string) ($in['doc_id'] ?? ''));
                    $changes = array_filter([
                        'append_markdown' => $in['append_markdown'] ?? null,
                        'markdown' => $in['replace_markdown'] ?? null,
                        'title' => $in['title'] ?? null,
                    ], fn ($v) => $v !== null);
                    $saved = $this->docs->update($ctx->workspace, $doc, $changes, null, true);
                    WorkspaceEvents::fire($ctx->workspace, 'doc.saved', ['doc_id' => $saved->id]);

                    return ['doc_id' => $saved->uuid, 'version' => $saved->version];
                },
                writes: true,
            ),
        ];
    }
}
