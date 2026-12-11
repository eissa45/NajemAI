<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Models\ZohoBooksConnection;
use App\Services\ZohoBooks;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

/**
 * Connecting an account to Zoho Books: consent, the organisation, and the three accounts Najem's
 * purchase entries go to. The BFF sends the session's account id with every call.
 */
class ZohoBooksController extends Controller
{
    public function __construct(private readonly ZohoBooks $zoho) {}

    public function show(Request $request): JsonResponse
    {
        return response()->json($this->state($this->owner($request)));
    }

    public function start(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        if (! $this->zoho->configured()) {
            return response()->json(['message' => 'ربط Zoho Books غير مفعّل على الخادم بعد. تواصل مع فريق نجم.'], 422);
        }

        return response()->json(['url' => $this->zoho->authorizeUrl($user)]);
    }

    public function callback(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        $data = $request->validate([
            'code' => ['required', 'string', 'max:500'],
            'state' => ['required', 'string', 'max:2000'],
            'accounts_server' => ['sometimes', 'nullable', 'string', 'max:100'],
        ]);
        try {
            $this->zoho->connect($user, $data['state'], $data['code'], $data['accounts_server'] ?? null);
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json($this->state($user));
    }

    /** The organisations and, once one is chosen, its active accounts, read live from Zoho. */
    public function options(Request $request): JsonResponse
    {
        $connection = $this->connection($request);
        try {
            return response()->json([
                'organizations' => $this->zoho->organizations($connection),
                'accounts' => $this->zoho->accounts($connection),
            ]);
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 502);
        }
    }

    public function update(Request $request): JsonResponse
    {
        $connection = $this->connection($request);
        $data = $request->validate([
            'organization_id' => ['required', 'string', 'max:40'],
            'expense_account_id' => ['sometimes', 'nullable', 'string', 'max:40'],
            'vat_account_id' => ['sometimes', 'nullable', 'string', 'max:40'],
            'payable_account_id' => ['sometimes', 'nullable', 'string', 'max:40'],
            'auto_push' => ['sometimes', 'boolean'],
        ]);
        try {
            if ($data['organization_id'] !== $connection->organization_id) {
                $this->zoho->chooseOrganization($connection, $data['organization_id']);
            } else {
                $fields = array_intersect_key($data, array_flip(['expense_account_id', 'vat_account_id', 'payable_account_id']));
                $known = array_column($this->zoho->accounts($connection), 'id');
                foreach ($fields as $id) {
                    if ($id !== null && ! in_array($id, $known, true)) {
                        return response()->json(['message' => 'أحد الحسابات المختارة ليس في دليل حسابات المنشأة في Zoho Books.'], 422);
                    }
                }
                $connection->fill($fields);
            }
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 502);
        }
        if (array_key_exists('auto_push', $data)) {
            $connection->auto_push = $data['auto_push'];
        }
        $connection->save();

        return response()->json($this->state($this->owner($request)));
    }

    public function destroy(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        if ($connection = $this->zoho->connectionFor($user)) {
            $this->zoho->disconnect($connection);
        }

        return response()->json($this->state($user));
    }

    private function owner(Request $request): User
    {
        $data = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);

        return User::query()->findOrFail((int) $data['user_id']);
    }

    private function connection(Request $request): ZohoBooksConnection
    {
        $connection = $this->zoho->connectionFor($this->owner($request));
        abort_if(! $connection, 404, 'لا يوجد ربط مع Zoho Books لهذا الحساب.');

        return $connection;
    }

    /** @return array<string, mixed> */
    private function state(User $user): array
    {
        $connection = $this->zoho->connectionFor($user);

        return [
            'configured' => $this->zoho->configured(),
            'connected' => (bool) $connection,
            'ready' => (bool) $connection?->ready(),
            'organization' => $connection?->organization_id ? [
                'id' => $connection->organization_id,
                'name' => $connection->organization_name,
                'currency' => $connection->currency_code,
            ] : null,
            'accounts' => $connection ? [
                'expense_account_id' => $connection->expense_account_id,
                'vat_account_id' => $connection->vat_account_id,
                'payable_account_id' => $connection->payable_account_id,
            ] : null,
            'auto_push' => (bool) ($connection?->auto_push ?? true),
            'connected_at' => $connection?->created_at?->toIso8601String(),
        ];
    }
}
