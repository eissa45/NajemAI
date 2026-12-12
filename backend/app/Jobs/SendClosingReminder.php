<?php

namespace App\Jobs;

use App\Models\User;
use App\Services\ClosingReminders;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;

/** One person's morning closing reminder, on the queue; the reminder row makes a retry a no-op. */
class SendClosingReminder implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    public int $tries = 2;

    public int $timeout = 120;

    public function __construct(public readonly int $userId) {}

    public function handle(ClosingReminders $reminders): void
    {
        if ($user = User::query()->find($this->userId)) {
            $reminders->remind($user);
        }
    }
}
