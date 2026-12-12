<?php

namespace App\Jobs;

use App\Models\FoodicsConnection;
use App\Services\FoodicsPos;
use Carbon\CarbonImmutable;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use RuntimeException;

/**
 * Reads a run of business days from Foodics into Najem's daily sales rows, on the queue. One job
 * reads at most FoodicsPos::DAYS_PER_JOB days, then queues the rest, so each job ends well inside
 * the queue's retry window (retry_after 660 s on the server) and is never run twice at once.
 */
class SyncFoodicsSales implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public int $tries = 2;

    /** Below the worker's --timeout (600 s) and the queue's retry_after (660 s). */
    public int $timeout = 540;

    /** Time after which the job stops starting new days; one busy day can still take a while. */
    private const BUDGET_SECONDS = 360;

    public function __construct(public readonly int $connectionId, public readonly string $from, public readonly string $to) {}

    public function handle(FoodicsPos $foodics): void
    {
        $connection = FoodicsConnection::query()->find($this->connectionId);
        if ($connection === null) {
            return;
        }
        $from = CarbonImmutable::parse($this->from);
        $to = CarbonImmutable::parse($this->to);
        if ($to->lt($from)) {
            return;
        }
        // Day by day, until the job has read DAYS_PER_JOB days or spent BUDGET_SECONDS; the rest is queued.
        $started = microtime(true);
        $day = $from;
        $read = 0;
        try {
            while ($day->lte($to) && $read < FoodicsPos::DAYS_PER_JOB && microtime(true) - $started < self::BUDGET_SECONDS) {
                $foodics->sync($connection, $day, $day);
                $day = $day->addDay();
                $read++;
            }
        } catch (RuntimeException) {
            // Kept on the connection as sync_error, in Arabic, for the account page. The rest is not
            // read: a refused token or a rate limit would refuse it too.
            return;
        }
        if ($day->lte($to)) {
            self::dispatch($this->connectionId, $day->toDateString(), $this->to);
        }
    }
}
