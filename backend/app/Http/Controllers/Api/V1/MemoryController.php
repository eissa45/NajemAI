<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\MemoryFile;
use App\Models\User;
use App\Services\PlanLimits;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * An account's memory files: the policies, price lists and templates Najem may read when it
 * answers that account. A team shares one set, kept under the plan's holder, and the plan
 * decides how many files it may hold. The BFF sends the signed-in account's id.
 */
class MemoryController extends Controller
{
    public function __construct(private readonly PlanLimits $limits) {}

    public function index(Request $request): JsonResponse
    {
        return response()->json($this->payload($this->user($request)));
    }

    public function store(Request $request): JsonResponse
    {
        $user = $this->user($request);
        $request->validate([
            'file' => ['required', 'file', 'max:'.SettingsController::MAX_FILE_KB],
            // A PDF's text, read by the Next.js server; Laravel has no PDF parser.
            'text' => ['sometimes', 'nullable', 'string'],
        ], ['file.max' => 'الحد الأقصى للملف 20 ميغابايت.']);

        $file = $request->file('file');
        $extension = strtolower($file->getClientOriginalExtension());
        if (! in_array($extension, SettingsController::FILE_EXTENSIONS, true)) {
            throw ValidationException::withMessages(['file' => 'الملفات المقبولة: PDF وWord وExcel وPowerPoint والنصوص وCSV.']);
        }
        if ($refusal = $this->limits->fileRefusal($user)) {
            return response()->json(['message' => $refusal, 'limit' => 'files'], 403);
        }

        $owner = $this->limits->memory($user)['owner'];
        $sha = hash_file('sha256', $file->getRealPath());
        if ($existing = MemoryFile::query()->where('user_id', $owner)->where('sha256', $sha)->first()) {
            return response()->json(['message' => 'هذا الملف مرفوع مسبقاً باسم «'.$existing->original_name.'».'], 409);
        }

        // On the private disk, in the owner's own folder, named by content hash.
        $path = $file->storeAs("memory/u$owner", $sha.'.'.$extension, 'local');
        $memory = MemoryFile::create([
            'user_id' => $owner,
            'original_name' => mb_substr(basename($file->getClientOriginalName()), 0, 255),
            'stored_path' => $path,
            'extension' => $extension,
            'size' => $file->getSize(),
            'sha256' => $sha,
        ]);
        $memory->keepText($request->input('text'));

        return response()->json($this->row($memory), 201);
    }

    public function download(Request $request, int $file): StreamedResponse
    {
        $memory = $this->owned($request, $file);
        abort_unless(Storage::disk('local')->exists($memory->stored_path), 404);

        return Storage::disk('local')->download($memory->stored_path, $memory->original_name);
    }

    public function destroy(Request $request, int $file): JsonResponse
    {
        $memory = $this->owned($request, $file);
        $memory->removeStored();
        $memory->delete();

        return response()->json(['deleted' => true]);
    }

    /** Removes every file an account holds; used when the account is deleted. */
    public static function purge(int $owner): void
    {
        foreach (MemoryFile::query()->where('user_id', $owner)->get() as $memory) {
            $memory->removeStored();
            $memory->delete();
        }
    }

    private function owned(Request $request, int $file): MemoryFile
    {
        $owner = $this->limits->memory($this->user($request))['owner'];
        $memory = MemoryFile::query()->where('user_id', $owner)->find($file);
        abort_if($memory === null, 404, 'الملف غير موجود.');

        return $memory;
    }

    private function user(Request $request): User
    {
        $user = $this->limits->userOf($request->input('user_id'));
        abort_if($user === null, 404, 'الحساب غير موجود.');

        return $user;
    }

    /** @return array<string, mixed> */
    private function payload(User $user): array
    {
        $memory = $this->limits->memory($user);

        return [
            'files' => MemoryFile::query()->where('user_id', $memory['owner'])->latest('id')->get()->map(fn (MemoryFile $f) => $this->row($f))->values(),
            'used' => $this->limits->filesUsed($memory['owner']),
            'limit' => $memory['limit'],
            'max_file_mb' => SettingsController::MAX_FILE_KB / 1024,
            'extensions' => SettingsController::FILE_EXTENSIONS,
        ];
    }

    /** @return array<string, mixed> */
    private function row(MemoryFile $file): array
    {
        return [
            'id' => $file->id,
            'name' => $file->original_name,
            'extension' => $file->extension,
            'size' => $file->size,
            'searchable' => $file->searchable(),
            'created_at' => $file->created_at?->toIso8601String(),
        ];
    }
}
