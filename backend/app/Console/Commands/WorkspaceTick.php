<?php

namespace App\Console\Commands;

use App\Jobs\RunToolJob;
use App\Jobs\RunWorkspaceAutomation;
use App\Models\Booking;
use App\Models\BookingType;
use App\Models\ToolJob;
use App\Models\WorkspaceAutomation;
use App\Services\Notifications\Notifier;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;

/**
 * Every few minutes: the daily project follow-up at each workspace's hour, booking reminders to
 * hosts, recovery of engine jobs left running by a restart, and cleanup of temporary files.
 */
class WorkspaceTick extends Command
{
    protected $signature = 'najem:workspace-tick';

    protected $description = 'Workspace tools: follow-ups, reminders, job recovery and cleanup';

    public function handle(Notifier $notifier): int
    {
        $dubai = now('Asia/Dubai');

        foreach (WorkspaceAutomation::query()->where('key', 'project_followup')->where('enabled', true)->get() as $a) {
            if ((int) ($a->settings['hour'] ?? 8) === $dubai->hour) {
                RunWorkspaceAutomation::dispatch($a->id, (int) $a->workspace_id, 'schedule.daily', ['date' => $dubai->toDateString(), 'event_id' => 'daily:'.$dubai->toDateString()]);
            }
        }

        // The knowledge index is rebuilt once a night, so documents that automations wrote are listed too.
        if ($dubai->hour === 3 && $dubai->minute < 5) {
            foreach (WorkspaceAutomation::query()->where('key', 'knowledge_index')->where('enabled', true)->get() as $a) {
                RunWorkspaceAutomation::dispatch($a->id, (int) $a->workspace_id, 'schedule.daily', ['nightly' => $dubai->toDateString(), 'event_id' => 'index:'.$dubai->toDateString()]);
            }
        }

        // Hosts hear about a meeting a day and an hour before.
        $soon = Booking::query()->where('status', 'confirmed')->whereBetween('starts_at', [now()->utc()->format('Y-m-d H:i:s'), now()->utc()->addDay()->format('Y-m-d H:i:s')])->get();
        foreach ($soon as $b) {
            $minutes = now()->diffInMinutes($b->starts_at, false);
            $type = BookingType::query()->find($b->booking_type_id);
            $when = $b->starts_at->setTimezone($type?->timezone ?? 'Asia/Dubai')->format('Y-m-d H:i');
            $mark = $minutes <= 60 ? 'hour' : 'day';
            $notifier->notify($b->workspace_id, $b->host_id, 'booking.reminder', ($mark === 'hour' ? 'خلال ساعة: ' : 'غداً: ').($type?->title ?? 'موعد').' مع '.$b->guest_name, $when, '/bookings?b='.$b->uuid,
                dedupe: "reminder:$mark:{$b->id}:".$b->starts_at->timestamp);
        }

        // A job left "running" by a restart goes back to the queue (it counts as an attempt).
        $stale = now()->subMinutes((int) config('najem_tools.jobs.stale_running_minutes', 90));
        foreach (ToolJob::query()->where('status', ToolJob::RUNNING)->where('started_at', '<', $stale)->get() as $job) {
            if ($job->attempts >= $job->max_attempts) {
                $job->update(['status' => ToolJob::FAILED, 'error_code' => 'timeout', 'finished_at' => now()]);
            } else {
                $job->update(['status' => ToolJob::QUEUED, 'available_at' => now()]);
                RunToolJob::dispatch($job->id);
            }
        }

        $disk = Storage::disk('local');
        $cutoff = now()->subHours((int) config('najem_tools.jobs.temp_retention_hours', 24))->timestamp;
        foreach ($disk->files('tmp/jobs') as $file) {
            if ($disk->lastModified($file) < $cutoff) {
                $disk->delete($file);
            }
        }

        return self::SUCCESS;
    }
}
