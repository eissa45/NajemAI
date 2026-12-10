<?php

namespace App\Console\Commands;

use App\Models\AutomationWorkflow;
use App\Services\WorkflowRunner;
use Illuminate\Console\Command;
use Throwable;

/**
 * Starts every switched-on daily, weekly or monthly workflow whose time has come.
 * The scheduler calls it every five minutes (routes/console.php); the server's cron runs
 * `php artisan schedule:run` once a minute.
 */
class RunScheduledWorkflows extends Command
{
    protected $signature = 'najem:run-workflows {--limit=20 : Most workflows to start in one pass}';

    protected $description = 'Run the scheduled automation workflows that are due';

    public function handle(WorkflowRunner $runner): int
    {
        $due = AutomationWorkflow::query()
            ->where('active', true)
            ->whereIn('trigger', AutomationWorkflow::SCHEDULED)
            ->whereNotNull('next_run_at')
            ->where('next_run_at', '<=', now())
            ->orderBy('next_run_at')
            ->limit(max(1, (int) $this->option('limit')))
            ->get();

        foreach ($due as $workflow) {
            if ($refusal = $runner->refusal($workflow)) {
                // Skip this time; try again at the next start.
                $workflow->syncSchedule();
                $workflow->save();
                $this->warn("#{$workflow->id}: {$refusal}");

                continue;
            }
            try {
                $run = $runner->run($workflow, 'schedule');
                $this->info("#{$workflow->id}: {$run->status}");
            } catch (Throwable $e) {
                report($e);
                $workflow->syncSchedule();
                $workflow->save();
                $this->error("#{$workflow->id}: failed");
            }
        }

        $this->line($due->count().' workflow(s) due.');

        return self::SUCCESS;
    }
}
