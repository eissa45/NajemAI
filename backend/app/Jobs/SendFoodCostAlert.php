<?php

namespace App\Jobs;

use App\Models\User;
use App\Services\FoodCostAlerts;
use Carbon\CarbonImmutable;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;

/** One account's Monday food cost alert, on the queue; the claimed week makes a retry a no-op. */
class SendFoodCostAlert implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public int $tries = 2;

    public int $timeout = 300;

    public function __construct(public readonly int $accountId, public readonly string $weekStart) {}

    public function handle(FoodCostAlerts $alerts): void
    {
        if ($holder = User::query()->find($this->accountId)) {
            $alerts->alert($holder, CarbonImmutable::parse($this->weekStart, 'Asia/Dubai'));
        }
    }
}
