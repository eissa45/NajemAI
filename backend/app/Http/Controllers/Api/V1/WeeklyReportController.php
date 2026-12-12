<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Models\WeeklyReport;
use App\Services\Reports\WeeklyReportService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Throwable;

/**
 * The weekly email report: on or off for an account, and a copy of last week's report sent now.
 * The BFF sends the session's account id with every call.
 */
class WeeklyReportController extends Controller
{
    public function __construct(private readonly WeeklyReportService $reports) {}

    public function show(Request $request): JsonResponse
    {
        return response()->json($this->state($this->owner($request)));
    }

    public function update(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        $data = $request->validate(['enabled' => ['required', 'boolean']]);
        WeeklyReport::query()->updateOrCreate(['user_id' => $user->id], ['enabled' => $data['enabled']]);

        return response()->json($this->state($user));
    }

    /** Last week's report, sent now to the account's own address, whether or not it is switched on. */
    public function send(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        try {
            $this->reports->send($user, WeeklyReportService::lastWeekStart(), again: true);
        } catch (Throwable $e) {
            report($e);

            return response()->json(['message' => 'تعذّر إرسال التقرير الآن. أعد المحاولة بعد قليل.'], 502);
        }

        return response()->json($this->state($user) + ['sent_to' => $user->email]);
    }

    private function owner(Request $request): User
    {
        $data = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);

        return User::query()->findOrFail((int) $data['user_id']);
    }

    /** @return array<string, mixed> */
    private function state(User $user): array
    {
        $record = WeeklyReport::query()->where('user_id', $user->id)->first();

        return [
            'enabled' => (bool) $record?->enabled,
            'email' => $user->email,
            'last_sent_at' => $record?->last_sent_at?->toIso8601String(),
        ];
    }
}
