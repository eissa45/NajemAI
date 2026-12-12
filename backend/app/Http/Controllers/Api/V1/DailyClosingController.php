<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\ClosingReminders;
use App\Services\DailyClosings;
use App\Services\FoodicsPos;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;

/**
 * «إقفال اليوم»: the account's days entered by hand from the till's end-of-day report.
 * The BFF sends the session's account id with every call. Amounts arrive and leave in AED.
 */
class DailyClosingController extends Controller
{
    public function __construct(private readonly DailyClosings $closings) {}

    public function index(Request $request): JsonResponse
    {
        return response()->json($this->state($this->person($request)));
    }

    public function store(Request $request): JsonResponse
    {
        $user = $this->person($request);
        $money = ['nullable', 'numeric', 'min:0', 'max:100000000'];
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d'],
            'total' => $money,
            'vat' => $money,
            'orders' => ['nullable', 'integer', 'min:0', 'max:1000000'],
            'cash' => $money,
            'card' => $money,
            'note' => ['nullable', 'string', 'max:300'],
            'branch_id' => ['nullable', 'integer', 'min:0'],
        ]);
        $figures = [];
        foreach (['total', 'vat', 'cash', 'card'] as $key) {
            if (isset($data[$key])) {
                $figures[$key] = (int) round(((float) $data[$key]) * 100);
            }
        }
        foreach (['orders', 'note'] as $key) {
            if (isset($data[$key]) && $data[$key] !== '') {
                $figures[$key] = $data[$key];
            }
        }
        try {
            $branch = $this->closings->resolveBranch($user, isset($data['branch_id']) ? (int) $data['branch_id'] : null);
            $this->closings->record($user, CarbonImmutable::parse($data['date'], DailyClosings::TIMEZONE), $figures, $branch);
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json($this->state($user));
    }

    /** The morning reminder when yesterday has no closing: on or off. */
    public function reminder(Request $request, ClosingReminders $reminders): JsonResponse
    {
        $user = $this->person($request);
        $data = $request->validate(['enabled' => ['required', 'boolean']]);
        $reminders->set($user, (bool) $data['enabled']);

        return response()->json($this->state($user));
    }

    public function destroy(Request $request, string $date): JsonResponse
    {
        $user = $this->person($request);
        $day = CarbonImmutable::createFromFormat('!Y-m-d', $date, DailyClosings::TIMEZONE) ?: abort(404);
        try {
            $this->closings->forget($user, $day, (int) $request->query('branch_id', 0));
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 403);
        }

        return response()->json($this->state($user));
    }

    private function person(Request $request): User
    {
        $data = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);

        return User::query()->findOrFail((int) $data['user_id']);
    }

    /** @return array<string, mixed> */
    private function state(User $user): array
    {
        return [
            'foodics_linked' => app(FoodicsPos::class)->connectionFor($user) !== null,
            'today' => CarbonImmutable::now(DailyClosings::TIMEZONE)->toDateString(),
            'days' => $this->closings->recent($user),
            'is_holder' => $this->closings->isHolder($user),
            'branches' => $this->closings->branchesFor($user)->map(fn ($b) => ['id' => $b->id, 'name' => $b->name])->values()->all(),
            'reminder' => app(ClosingReminders::class)->enabled($user),
            'email' => $user->email,
        ];
    }
}
