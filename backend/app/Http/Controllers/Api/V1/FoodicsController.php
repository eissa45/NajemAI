<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\FoodicsPos;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use RuntimeException;

/**
 * Connecting an account to its Foodics point of sale, so Najem can read its sales and output VAT.
 * The BFF sends the session's account id with every call.
 */
class FoodicsController extends Controller
{
    public function __construct(private readonly FoodicsPos $foodics) {}

    public function show(Request $request): JsonResponse
    {
        return response()->json($this->state($this->owner($request)));
    }

    public function start(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        if (! $this->foodics->configured()) {
            return response()->json(['message' => 'ربط Foodics غير مفعّل على الخادم بعد. تواصل مع فريق نجم.'], 422);
        }

        return response()->json(['url' => $this->foodics->authorizeUrl($user)]);
    }

    public function callback(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        $data = $request->validate([
            'code' => ['required', 'string', 'max:1000'],
            'state' => ['required', 'string', 'max:2000'],
        ]);
        try {
            $this->foodics->connect($user, $data['state'], $data['code']);
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json($this->state($user));
    }

    public function destroy(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        if ($connection = $this->foodics->connectionFor($user)) {
            $this->foodics->disconnect($connection);
        }

        return response()->json($this->state($user));
    }

    private function owner(Request $request): User
    {
        $data = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);

        return User::query()->findOrFail((int) $data['user_id']);
    }

    /** @return array<string, mixed> */
    private function state(User $user): array
    {
        $connection = $this->foodics->connectionFor($user);

        return [
            'configured' => $this->foodics->configured(),
            'connected' => (bool) $connection,
            'business_name' => $connection?->business_name,
            'synced_through' => $connection?->synced_through?->toDateString(),
            'sync_error' => $connection?->sync_error,
            'connected_at' => $connection?->created_at?->toIso8601String(),
        ];
    }
}
