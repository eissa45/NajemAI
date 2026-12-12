<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Api\V1\Concerns\GuardsTools;
use App\Http\Controllers\Api\V1\Concerns\WorkspaceActor;
use App\Http\Controllers\Controller;
use App\Models\ToolJob;
use App\Services\Docs\DocService;
use App\Services\Engines\Engines;
use App\Services\Engines\ToolJobs;
use App\Services\Tools\Registry\ToolRefusal;
use App\Services\Workspace\Workspace;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** Voice studio: text or a document read aloud by Najem's own speech engine; jobs, files, cancel. */
class VoiceController extends Controller
{
    use GuardsTools;
    use WorkspaceActor;

    public function __construct(private readonly ToolJobs $jobs, private readonly Engines $engines) {}

    public function index(Request $request): JsonResponse
    {
        $ws = $this->workspace($request, 'voice.use');
        $rows = ToolJob::query()->where('workspace_id', $ws->id)->where('kind', 'speak')
            ->when($ws->role === 'member', fn ($q) => $q->where('user_id', $ws->user->id))->latest('id')->limit(100)->get();

        return response()->json([
            'jobs' => $rows->map(fn (ToolJob $j) => $this->jobs->row($j))->values(),
            // Offered: licence cleared (or allowed by the owner) and its engine passed the self-test.
            'voices' => collect(config('najem_engines.speech.voices'))->filter(fn ($v, $id) => self::voiceUsable($id) && $this->engines->available($v['requires'] ?? 'speech'))
                ->map(fn ($v, $id) => ['id' => $id, 'label_ar' => $v['label_ar'], 'label_en' => $v['label_en'], 'max_chars' => $v['max_chars'] ?? config('najem_engines.speech.max_chars')])->values(),
            'withheld' => collect(config('najem_engines.speech.voices'))->reject(fn ($v, $id) => self::voiceUsable($id) && $this->engines->available($v['requires'] ?? 'speech'))
                ->map(fn ($v, $id) => ['id' => $id, 'label_ar' => $v['label_ar'], 'label_en' => $v['label_en'], 'reason' => self::voiceUsable($id) ? 'engine_not_ready' : 'licence_not_cleared'])->values(),
            'engines' => $this->engines->status(),
            'max_chars' => config('najem_engines.speech.max_chars'),
        ]);
    }

    public function store(Request $request, DocService $docs): JsonResponse
    {
        $ws = $this->workspace($request, 'voice.use');
        $data = $request->validate([
            'text' => ['nullable', 'string'], 'doc' => ['nullable', 'uuid'], 'voice' => ['required', 'string'],
            'rate' => ['nullable', 'numeric', 'min:0.5', 'max:2'], 'title' => ['nullable', 'string', 'max:200'],
            'idempotency_key' => ['required', 'string', 'regex:/^[A-Za-z0-9-]{8,64}$/'],
        ]);

        return $this->guard(fn () => response()->json($this->jobs->row(self::speak($ws, $this->jobs, $this->engines, $docs, $data)), 202));
    }

    /** A voice whose licence allows commercial use, or any voice once the owner has allowed uncleared ones. */
    public static function voiceUsable(string $voice): bool
    {
        $v = config("najem_engines.speech.voices.$voice");

        return is_array($v) && (($v['cleared'] ?? false) || config('najem_engines.speech.uncleared_voices'));
    }

    /** Shared by the screen and the agents' tool. */
    public static function speak(Workspace $ws, ToolJobs $jobs, Engines $engines, DocService $docs, array $data): ToolJob
    {
        $ws->authorize('voice.use');
        if (! $engines->available('speech')) {
            throw new ToolRefusal('engine_not_ready', 'محرك الصوت غير مُعدّ على الخادم بعد.');
        }
        if (! array_key_exists($data['voice'] ?? '', config('najem_engines.speech.voices'))) {
            throw new ToolRefusal('bad_input', 'اختر صوتاً من القائمة.');
        }
        if (! self::voiceUsable((string) $data['voice'])) {
            throw new ToolRefusal('licence_not_cleared', 'هذا الصوت غير مرخّص للاستخدام التجاري، فلا يُستخدم إلا بقرار من صاحب المنصة.');
        }
        $voice = config('najem_engines.speech.voices.'.$data['voice']);
        if (! $engines->available($voice['requires'] ?? 'speech')) {
            throw new ToolRefusal('engine_not_ready', 'محرك هذا الصوت غير مُعدّ على الخادم بعد.');
        }
        $doc = ! empty($data['doc']) ? $docs->find($ws, (string) $data['doc']) : null;
        $text = trim($doc ? $doc->title."\n".$doc->text : (string) ($data['text'] ?? ''));
        // Task boxes and table bars are not read aloud.
        $text = trim(preg_replace(['/^\s*\[[ x]\]\s*/mu', '/\|/u', '/^-{3,}$/mu'], ['', '، ', ''], $text) ?? $text);
        if ($text === '') {
            throw new ToolRefusal('bad_input', 'لا يوجد نص لقراءته.');
        }
        $max = (int) ($voice['max_chars'] ?? config('najem_engines.speech.max_chars'));
        if (mb_strlen($text) > $max) {
            throw new ToolRefusal('too_long', "أطول نص يُقرأ $max حرف.");
        }

        return $jobs->submit($ws, 'speak', [
            'text' => $text, 'voice' => $data['voice'], 'rate' => (float) ($data['rate'] ?? 1),
            'title' => $data['title'] ?? ($doc?->title ?? Str::limit($text, 60)),
        ], (string) ($data['idempotency_key'] ?? sha1($text.$data['voice'])), $doc ? 'doc' : null, $doc?->id);
    }

    public function show(Request $request, string $job): JsonResponse
    {
        $ws = $this->workspace($request);

        return $this->guard(fn () => response()->json($this->jobs->row($this->jobs->find($ws, $job))));
    }

    public function cancel(Request $request, string $job): JsonResponse
    {
        $ws = $this->workspace($request);

        return $this->guard(fn () => response()->json($this->jobs->row($this->jobs->cancel($this->jobs->find($ws, $job)))));
    }

    public function file(Request $request, string $job): BinaryFileResponse|JsonResponse
    {
        $ws = $this->workspace($request, 'voice.use');
        $found = ToolJob::query()->where('workspace_id', $ws->id)->where('uuid', $job)->where('kind', 'speak')->where('status', ToolJob::COMPLETED)->first();
        $path = $found?->output['path'] ?? null;
        if (! $path || ! Storage::disk('local')->exists($path)) {
            return response()->json(['message' => 'الملف غير موجود.'], 404);
        }

        return response()->file(Storage::disk('local')->path($path), ['Content-Type' => 'audio/wav', 'Cache-Control' => 'private, no-store']);
    }
}
