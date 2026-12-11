<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\NajemApiKey;
use App\Models\User;
use App\Services\ResultWebhook;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/**
 * Connecting Najem to other apps and AI assistants: personal API keys (used by the public API and
 * the MCP server in the BFF) and the address run results are posted to.
 */
class ConnectController extends Controller
{
    public function __construct(private readonly ResultWebhook $webhook) {}

    public function show(Request $request): JsonResponse
    {
        return response()->json($this->state($this->owner($request)));
    }

    public function storeKey(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        $data = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'access' => ['sometimes', 'string', 'in:'.implode(',', array_keys(NajemApiKey::ACCESS))],
        ], ['name.required' => 'اكتب اسماً للمفتاح، مثل «تطبيق Claude».', 'access.in' => 'اختر صلاحية المفتاح: قراءة، أو تشغيل، أو تشغيل واعتماد.']);
        $active = NajemApiKey::query()->where('user_id', $user->id)->whereNull('revoked_at')->count();
        if ($active >= NajemApiKey::MAX_ACTIVE) {
            return response()->json(['message' => 'لديك '.NajemApiKey::MAX_ACTIVE.' مفاتيح فعّالة. ألغِ مفتاحاً لا تستخدمه أولاً.'], 422);
        }
        [$record, $key] = NajemApiKey::issue($user->id, trim($data['name']), $data['access'] ?? 'run');

        return response()->json(['key' => $key, 'record' => $this->keyRow($record), 'state' => $this->state($user)], 201);
    }

    public function destroyKey(Request $request, int $key): JsonResponse
    {
        $user = $this->owner($request);
        $record = NajemApiKey::query()->where('user_id', $user->id)->whereNull('revoked_at')->findOrFail($key);
        $record->forceFill(['revoked_at' => now()])->save();

        return response()->json($this->state($user));
    }

    /** Called by the BFF for every public API or MCP request: which account a key belongs to. */
    public function resolve(Request $request): JsonResponse
    {
        $key = (string) $request->input('key', '');
        $record = NajemApiKey::looksValid($key)
            ? NajemApiKey::query()->where('key_hash', NajemApiKey::hash($key))->whereNull('revoked_at')->first()
            : null;
        $user = $record ? User::query()->find($record->user_id) : null;
        if (! $record || ! $user) {
            return response()->json(['message' => 'مفتاح نجم غير صحيح أو أُلغي.'], 401);
        }
        if (! $record->last_used_at || $record->last_used_at->lt(now()->subMinute())) {
            $record->forceFill(['last_used_at' => now()])->save();
        }

        return response()->json([
            'user_id' => $user->id,
            'admin' => ($user->role ?? 'user') === 'admin',
            'name' => $user->name,
            'key_id' => $record->id,
            'scopes' => $record->scopeList(),
        ]);
    }

    public function updateWebhook(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        $data = $request->validate(['url' => ['present', 'nullable', 'string', 'max:500']]);
        $url = trim((string) ($data['url'] ?? ''));
        $secret = null;
        if ($url === '') {
            $user->forceFill(['najem_webhook_url' => null])->save();
        } else {
            if ($problem = $this->webhook->problem($url)) {
                return response()->json(['message' => $problem, 'errors' => ['url' => [$problem]]], 422);
            }
            $fill = ['najem_webhook_url' => $url];
            if (! $this->webhook->secretOf($user)) {
                $secret = 'whsec_'.Str::random(40);
                $fill['najem_webhook_secret'] = encrypt($secret);
            }
            $user->forceFill($fill)->save();
        }

        return response()->json(['state' => $this->state($user), 'secret' => $secret]);
    }

    public function rotateSecret(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        $secret = 'whsec_'.Str::random(40);
        $user->forceFill(['najem_webhook_secret' => encrypt($secret)])->save();

        return response()->json(['state' => $this->state($user), 'secret' => $secret]);
    }

    public function testWebhook(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        $status = $this->webhook->deliver($user, 'najem.test', [
            'message' => 'رسالة تجريبية من نجم: الربط يعمل.',
            'account' => ['name' => $user->name],
        ]);
        $message = match ($status) {
            'sent' => 'وصلت الرسالة التجريبية، ورد الخادم بنجاح.',
            'missing' => 'أضف رابط الاستقبال واحفظه أولاً.',
            default => 'لم يرد الخادم بنجاح (2xx) خلال 8 ثوانٍ. تحقق من الرابط.',
        };

        return response()->json(['status' => $status, 'message' => $message]);
    }

    private function owner(Request $request): User
    {
        $data = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);

        return User::query()->findOrFail((int) $data['user_id']);
    }

    private function state(User $user): array
    {
        return [
            'keys' => NajemApiKey::query()->where('user_id', $user->id)->whereNull('revoked_at')->latest('id')->get()
                ->map(fn (NajemApiKey $key) => $this->keyRow($key))->values(),
            'max_keys' => NajemApiKey::MAX_ACTIVE,
            'webhook' => [
                'url' => $user->najem_webhook_url,
                'has_secret' => (bool) $user->najem_webhook_secret,
            ],
        ];
    }

    private function keyRow(NajemApiKey $key): array
    {
        return [
            'id' => $key->id,
            'name' => $key->name,
            'prefix' => $key->prefix,
            'access' => $key->access(),
            'last_used_at' => $key->last_used_at?->toIso8601String(),
            'created_at' => $key->created_at?->toIso8601String(),
        ];
    }
}
