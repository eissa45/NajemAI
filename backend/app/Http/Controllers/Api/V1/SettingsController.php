<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\MemoryFile;
use App\Models\OrganizationSetting;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * The organisation's settings page: contact details, links to shared folders and drives, and
 * the memory files (policies, price lists, templates) the agents may read.
 */
class SettingsController extends Controller
{
    public const LINK_KINDS = ['google_drive', 'onedrive', 'sharepoint', 'dropbox', 'shared_folder'];

    public const FILE_EXTENSIONS = ['pdf', 'docx', 'xlsx', 'pptx', 'txt', 'csv', 'md'];

    public const MAX_FILES = 50;

    public const MAX_FILE_KB = 20480;

    public const EMIRATES = ['abu_dhabi', 'dubai', 'sharjah', 'ajman', 'umm_al_quwain', 'ras_al_khaimah', 'fujairah'];

    // Hosts each kind of link may point at.
    private const LINK_HOSTS = [
        'google_drive' => ['/^(drive|docs)\.google\.com$/'],
        'onedrive' => ['/^onedrive\.live\.com$/', '/^1drv\.ms$/', '/^[a-z0-9-]+-my\.sharepoint\.com$/'],
        'sharepoint' => ['/^[a-z0-9-]+\.sharepoint\.com$/'],
        'dropbox' => ['/^(www\.)?dropbox\.com$/'],
    ];

    public function show(): JsonResponse
    {
        return response()->json($this->payload(OrganizationSetting::current()));
    }

    public function update(Request $request): JsonResponse
    {
        $data = $request->validate([
            'organization_name' => ['nullable', 'string', 'max:255'],
            'contact_name' => ['nullable', 'string', 'max:255'],
            'phone' => ['nullable', 'string', 'max:32'],
            'whatsapp' => ['nullable', 'string', 'max:32'],
            'email' => ['nullable', 'email:rfc', 'max:255'],
            'emirate' => ['nullable', 'in:'.implode(',', self::EMIRATES)],
            'trade_license' => ['nullable', 'string', 'max:64'],
            'trn' => ['nullable', 'regex:/^\d{15}$/'],
            'links' => ['nullable', 'array', 'max:20'],
            'links.*.kind' => ['required', 'in:'.implode(',', self::LINK_KINDS)],
            'links.*.label' => ['nullable', 'string', 'max:80'],
            'links.*.url' => ['required', 'string', 'max:2048'],
        ], [
            'email.email' => 'اكتب بريداً إلكترونياً صحيحاً.',
            'trn.regex' => 'الرقم الضريبي 15 رقماً.',
        ]);

        foreach (['phone', 'whatsapp'] as $field) {
            if (filled($data[$field] ?? null)) {
                $data[$field] = $this->phone($data[$field], $field);
            }
        }

        $links = [];
        foreach ($data['links'] ?? [] as $index => $link) {
            $links[] = [
                'kind' => $link['kind'],
                'label' => trim((string) ($link['label'] ?? '')),
                'url' => $this->link($link['kind'], trim($link['url']), $index),
            ];
        }
        $data['links'] = $links;

        $settings = OrganizationSetting::current();
        $settings->update($data);

        return response()->json($this->payload($settings->refresh()));
    }

    public function upload(Request $request): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'max:'.self::MAX_FILE_KB],
            // A PDF's text, read by the Next.js server; Laravel has no PDF parser.
            'text' => ['sometimes', 'nullable', 'string'],
        ], ['file.max' => 'الحد الأقصى للملف 20 ميغابايت.']);

        $file = $request->file('file');
        $extension = strtolower($file->getClientOriginalExtension());
        if (! in_array($extension, self::FILE_EXTENSIONS, true)) {
            throw ValidationException::withMessages(['file' => 'الملفات المقبولة: PDF وWord وExcel وPowerPoint والنصوص وCSV.']);
        }
        if (MemoryFile::query()->whereNull('user_id')->count() >= self::MAX_FILES) {
            return response()->json(['message' => 'بلغت ملفات الذاكرة الحد الأقصى ('.self::MAX_FILES.' ملفاً). احذف ملفاً قديماً أولاً.'], 422);
        }

        $sha = hash_file('sha256', $file->getRealPath());
        if ($existing = MemoryFile::query()->whereNull('user_id')->where('sha256', $sha)->first()) {
            return response()->json(['message' => 'هذا الملف مرفوع مسبقاً باسم «'.$existing->original_name.'».'], 409);
        }

        // Stored by content hash on the private disk: never under public/, never by the user's file name.
        $path = $file->storeAs('memory', $sha.'.'.$extension, 'local');
        $memory = MemoryFile::create([
            'original_name' => mb_substr(basename($file->getClientOriginalName()), 0, 255),
            'stored_path' => $path,
            'extension' => $extension,
            'size' => $file->getSize(),
            'sha256' => $sha,
        ]);
        $memory->keepText($request->input('text'));

        return response()->json($this->fileRow($memory), 201);
    }

    public function download(MemoryFile $file): StreamedResponse
    {
        // Only the administrators' own files; an account's files go through MemoryController.
        abort_unless($file->user_id === null, 404);
        abort_unless(Storage::disk('local')->exists($file->stored_path), 404);

        return Storage::disk('local')->download($file->stored_path, $file->original_name);
    }

    public function destroy(MemoryFile $file): JsonResponse
    {
        abort_unless($file->user_id === null, 404);
        $file->removeStored();
        $file->delete();

        return response()->json(['deleted' => true]);
    }

    /** @return array<string, mixed> */
    private function payload(OrganizationSetting $settings): array
    {
        return $settings->only([
            'organization_name', 'contact_name', 'phone', 'whatsapp', 'email', 'emirate', 'trade_license', 'trn',
        ]) + [
            'links' => $settings->links ?? [],
            'files' => MemoryFile::query()->whereNull('user_id')->latest('id')->get()->map(fn (MemoryFile $f) => $this->fileRow($f))->values(),
            'limits' => ['max_files' => self::MAX_FILES, 'max_file_mb' => self::MAX_FILE_KB / 1024, 'extensions' => self::FILE_EXTENSIONS],
            'updated_at' => $settings->updated_at?->toIso8601String(),
        ];
    }

    /** @return array<string, mixed> */
    private function fileRow(MemoryFile $file): array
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

    /** UAE numbers in any usual form become +971…; other countries must start with +. */
    private function phone(string $input, string $field): string
    {
        $digits = preg_replace('/[^\d+]/', '', $input);
        $digits = preg_replace('/(?!^)\+/', '', $digits);
        if (str_starts_with($digits, '00')) {
            $digits = '+'.substr($digits, 2);
        } elseif (str_starts_with($digits, '971')) {
            $digits = '+'.$digits;
        } elseif (preg_match('/^0\d{8,9}$/', $digits)) {
            $digits = '+971'.substr($digits, 1);
        }

        $uae = str_starts_with($digits, '+971');
        if (($uae && ! preg_match('/^\+971(5\d{8}|[2-9]\d{7})$/', $digits)) || ! preg_match('/^\+\d{8,15}$/', $digits)) {
            throw ValidationException::withMessages([$field => 'رقم الهاتف غير صحيح. مثال: 050 123 4567 أو ‎+971 4 123 4567.']);
        }

        return $digits;
    }

    private function link(string $kind, string $url, int $index): string
    {
        $field = "links.$index.url";
        if ($kind === 'shared_folder' && preg_match('/^(\\\\\\\\[\w.$-]+\\\\[^\r\n]+|smb:\/\/[\w.-]+\/[^\s]+)$/u', $url)) {
            return $url;
        }

        $parts = parse_url($url);
        if (($parts['scheme'] ?? null) !== 'https' || empty($parts['host']) || isset($parts['user']) || isset($parts['pass'])) {
            throw ValidationException::withMessages([$field => $kind === 'shared_folder'
                ? 'رابط المجلد المشترك يبدأ بـ https:// أو مسار شبكة مثل \\\\server\\folder.'
                : 'الرابط يجب أن يبدأ بـ https://.']);
        }

        $host = strtolower($parts['host']);
        $allowed = self::LINK_HOSTS[$kind] ?? null;
        if ($allowed && ! collect($allowed)->contains(fn (string $pattern) => preg_match($pattern, $host))) {
            throw ValidationException::withMessages([$field => [
                'google_drive' => 'هذا ليس رابط Google Drive.',
                'onedrive' => 'هذا ليس رابط OneDrive.',
                'sharepoint' => 'هذا ليس رابط SharePoint.',
                'dropbox' => 'هذا ليس رابط Dropbox.',
            ][$kind]]);
        }

        return $url;
    }
}
