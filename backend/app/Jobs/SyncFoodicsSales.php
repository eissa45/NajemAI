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

/** Reads a run of business days from Foodics into Najem's daily sales rows, on the queue. */
class SyncFoodicsSales implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public int $tries = 2;

    public int $timeout = 1800;

    public function __construct(public readonly int $connectionId, public readonly string $from, public readonly string $to) {}

    public function handle(FoodicsPos $foodics): void
    {
        $connection = FoodicsConnection::query()->find($this->connectionId);
        if ($connection === null) {
            return;
        }
        try {
            $foodics->sync($connection, CarbonImmutable::parse($this->from), CarbonImmutable::parse($this->to));
        } catch (RuntimeException) {
            // Kept on the connection as sync_error, in Arabic, for the account page.
        }
    }
}
