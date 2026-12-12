<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Api\V1\Concerns\GuardsTools;
use App\Http\Controllers\Api\V1\Concerns\WorkspaceActor;
use App\Http\Controllers\Controller;
use App\Models\Recording;
use App\Models\ToolJob;
use App\Models\Transcript;
use App\Models\User;
use App\Services\Docs\DocService;
use App\Services\Engines\Engines;
use App\Services\Engines\ToolJobs;
use App\Services\Recordings\RecordingService;
use App\Services\Tools\Registry\ToolRefusal;
use App\Services\Workspace\Links;
use App\Services\Workspace\ShareLinks;
use App\Services\Workspace\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** Screen and voice recordings: upload in pieces, play, share, transcribe, turn into a document. */
class RecordingsController extends Controller
{
    use GuardsTools;
    use WorkspaceActor;

    public function __construct(private readonly RecordingService $recordings, private readonly ToolJobs $jobs, private readonly Engines $engines) {}

    public function index(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'recordings.read');
        $rows = Recording::query()->where('workspace_id', $ws->id)->where('status', '!=', 'uploading')->latest('id')->limit(200)->get();
        $transcribed = Transcript::query()->whereIn('recording_id', $rows->pluck('id'))->pluck('recording_id')->flip();
        $names = User::query()->whereIn('id', $rows->pluck('user_id')->unique())->pluck('name', 'id');

        return response()->json([
            'recordings' => $rows->map(fn (Recording $r) => $this->row($r) + ['transcribed' => isset($transcribed[$r->id]), 'author' => $names[$r->user_id] ?? null])->values(),
            'engines' => $this->engines->status(),
            'limits' => ['max_mb' => config('najem_engines.recordings.max_mb'), 'chunk_kb' => config('najem_engines.recordings.chunk_kb'), 'transcribe_max_minutes' => config('najem_engines.transcribe.max_minutes')],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'recordings.write');
        $data = $request->validate(['title' => ['nullable', 'string', 'max:200'], 'kind' => ['nullable', 'string'], 'mime' => ['required', 'string', 'max:120'],
            'transcribe' => ['sometimes', 'boolean'], 'language' => ['nullable', 'in:ar,en,auto']]);

        return $this->guard(fn () => response()->json($this->row($this->recordings->start($ws, $data)), 201));
    }

    /** One piece, as the raw request body (the BFF forwards the browser's blob unchanged). */
    public function chunk(Request $request, string $recording, int $index): JsonResponse
    {
        $ws = $this->workspace($request, 'recordings.write');
        $bytes = $request->getContent();
        if ($bytes === '' || strlen($bytes) > (int) config('najem_engines.recordings.chunk_kb') * 1024) {
            return response()->json(['message' => 'حجم الجزء غير صالح.', 'code' => 'bad_input'], 422);
        }

        return $this->guard(function () use ($ws, $recording, $index, $bytes) {
            $row = $this->recordings->chunk($ws, $this->recordings->find($ws, $recording), $index, $bytes);

            return response()->json(['chunks' => $row->chunks, 'size' => $row->size]);
        });
    }

    public function complete(Request $request, string $recording): JsonResponse
    {
        $ws = $this->workspace($request, 'recordings.write');
        $duration = $request->validate(['duration_seconds' => ['nullable', 'integer', 'min:0']])['duration_seconds'] ?? null;

        return $this->guard(function () use ($ws, $recording, $duration) {
            $done = $this->recordings->complete($ws, $this->recordings->find($ws, $recording), $duration);

            return response()->json($this->row($done['recording']) + ['job' => $done['job'] ? $this->jobs->row($done['job']) : null]);
        });
    }

    public function show(Request $request, string $recording): JsonResponse
    {
        $ws = $this->workspace($request, 'recordings.read');

        return $this->guard(function () use ($ws, $recording) {
            $found = $this->recordings->find($ws, $recording);
            $transcript = Transcript::query()->where('recording_id', $found->id)->first();
            $job = ToolJob::query()->where('workspace_id', $ws->id)->where('kind', 'transcribe')->where('subject_type', 'recording')->where('subject_id', $found->id)->latest('id')->first();

            return response()->json($this->row($found) + [
                'transcript' => $transcript ? ['language' => $transcript->language, 'text' => $transcript->text, 'segments' => $transcript->segments, 'duration' => (float) $transcript->duration, 'engine' => $transcript->engine, 'model' => $transcript->model, 'seconds' => $transcript->seconds] : null,
                'job' => $job ? $this->jobs->row($job) : null,
                'share_links' => ShareLinks::list($ws->id, 'recording', $found->id),
                'links' => Links::described($ws, 'recording', $found->id),
                'engines' => $this->engines->status(),
            ]);
        });
    }

    public function update(Request $request, string $recording): JsonResponse
    {
        $ws = $this->workspace($request, 'recordings.write');
        $title = $request->validate(['title' => ['required', 'string', 'max:200']])['title'];

        return $this->guard(function () use ($ws, $recording, $title) {
            $found = $this->recordings->find($ws, $recording);
            $found->update(['title' => $title]);

            return response()->json($this->row($found));
        });
    }

    public function destroy(Request $request, string $recording): JsonResponse
    {
        $ws = $this->workspace($request, 'recordings.write');

        return $this->guard(function () use ($ws, $recording) {
            $found = $this->recordings->find($ws, $recording);
            if ($ws->role === 'member' && (int) $found->user_id !== $ws->user->id) {
                throw new ToolRefusal('not_permitted', 'يحذف التسجيل صاحبه أو مالك مساحة العمل.');
            }
            Storage::disk('local')->delete($found->path);
            $found->delete();

            return response()->json(['deleted' => true]);
        });
    }

    /** The recording for playback; Range requests let the player seek. */
    public function file(Request $request, string $recording): BinaryFileResponse|JsonResponse
    {
        $ws = $this->workspace($request, 'recordings.read');
        $found = Recording::query()->where('workspace_id', $ws->id)->where('uuid', $recording)->where('status', '!=', 'uploading')->first();

        return $this->send($found);
    }

    public function transcribe(Request $request, string $recording): JsonResponse
    {
        $ws = $this->workspace($request, 'speech.use');
        $language = $request->validate(['language' => ['nullable', 'in:ar,en,auto']])['language'] ?? null;

        return $this->guard(fn () => response()->json($this->jobs->row($this->recordings->transcribe($ws, $this->recordings->find($ws, $recording), $language)), 202));
    }

    /** The transcript as a document in the knowledge base, linked to the recording. */
    public function toDoc(Request $request, string $recording, DocService $docs): JsonResponse
    {
        $ws = $this->workspace($request, 'docs.write');

        return $this->guard(function () use ($ws, $recording, $docs) {
            $found = $this->recordings->find($ws, $recording);
            $transcript = Transcript::query()->where('recording_id', $found->id)->first()
                ?? throw new ToolRefusal('not_found', 'لا يوجد تفريغ لهذا التسجيل بعد.');
            $lines = array_map(fn ($s) => '**'.gmdate($s['end'] >= 3600 ? 'H:i:s' : 'i:s', (int) $s['start']).'** '.$s['text'], $transcript->segments);
            $doc = $docs->create($ws, ['title' => 'تفريغ: '.$found->title, 'markdown' => implode("\n", $lines), 'source' => 'transcript', 'tags' => ['تفريغ']]);
            Links::link($ws, 'doc', $doc->id, 'recording', $found->id);

            return response()->json(['doc_id' => $doc->uuid, 'url' => '/docs/'.$doc->uuid], 201);
        });
    }

    public function createLink(Request $request, string $recording): JsonResponse
    {
        $ws = $this->workspace($request, 'recordings.write');
        $days = $request->validate(['days' => ['nullable', 'integer', 'min:1', 'max:365']])['days'] ?? 7;

        return $this->guard(function () use ($ws, $recording, $days) {
            $found = $this->recordings->find($ws, $recording);
            $made = ShareLinks::create($ws, 'recording', $found->id, $days);

            return response()->json(['id' => $made['link']->id, 'token' => $made['token'], 'expires_at' => $made['link']->expires_at], 201);
        });
    }

    public function revokeLink(Request $request, string $recording, int $link): JsonResponse
    {
        $ws = $this->workspace($request, 'recordings.write');

        return $this->guard(function () use ($ws, $recording, $link) {
            $this->recordings->find($ws, $recording);

            return response()->json(['revoked' => ShareLinks::revoke($ws->id, $link)]);
        });
    }

    public function shared(string $token): JsonResponse
    {
        $link = ShareLinks::resolve('recording', $token);
        $found = $link ? Recording::query()->whereKey($link->subject_id)->first() : null;
        if ($found === null) {
            return response()->json(['message' => 'الرابط غير صالح أو انتهت صلاحيته.'], 404);
        }
        $transcript = Transcript::query()->where('recording_id', $found->id)->value('text');

        return response()->json(['title' => $found->title, 'kind' => $found->kind, 'mime' => $found->mime, 'duration_seconds' => $found->duration_seconds, 'created_at' => $found->created_at, 'transcript' => $transcript]);
    }

    public function sharedFile(string $token): BinaryFileResponse|JsonResponse
    {
        // Reading the file does not count as another view.
        $link = preg_match('/^[A-Za-z0-9]{40}$/', $token) ? \App\Models\ShareLink::query()->where('token_hash', hash('sha256', $token))->where('subject_type', 'recording')->first() : null;

        return $this->send($link && $link->active() ? Recording::query()->whereKey($link->subject_id)->first() : null);
    }

    private function send(?Recording $found): BinaryFileResponse|JsonResponse
    {
        if ($found === null || ! $found->path || ! Storage::disk('local')->exists($found->path)) {
            return response()->json(['message' => 'التسجيل غير موجود.'], 404);
        }

        return response()->file(Storage::disk('local')->path($found->path), ['Content-Type' => $found->mime, 'Cache-Control' => 'private, no-store', 'X-Content-Type-Options' => 'nosniff']);
    }

    private function row(Recording $r): array
    {
        return ['id' => $r->uuid, 'title' => $r->title, 'kind' => $r->kind, 'status' => $r->status, 'mime' => $r->mime, 'size' => $r->size,
            'duration_seconds' => $r->duration_seconds, 'user_id' => $r->user_id, 'created_at' => $r->created_at];
    }
}
