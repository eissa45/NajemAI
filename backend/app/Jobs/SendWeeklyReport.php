<?php

namespace App\Jobs;

use App\Models\User;
use App\Models\WeeklyReport;
use App\Services\Reports\WeeklyReportService;
use Carbon\CarbonImmutable;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;

/** One account's weekly email, on the queue. The report row makes a repeated delivery a no-op. */
class SendWeeklyReport implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public int $tries = 2;

    public int $timeout = 300;

    public function __construct(public readonly int $userId, public readonly string $weekStart) {}

    public function handle(WeeklyReportService $reports): void
    {
        $user = User::query()->find($this->userId);
        $enabled = WeeklyReport::query()->where('user_id', $this->userId)->value('enabled');
        if ($user === null || ! $enabled || blank($user->email)) {
            return;
        }
        $reports->send($user, CarbonImmutable::parse($this->weekStart, WeeklyReportService::TIMEZONE));
    }
}
