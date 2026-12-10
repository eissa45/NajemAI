<?php

namespace App\Models;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

class AutomationWorkflow extends Model
{
    /** message and upload start through the webhook (or by hand); the others on a schedule. */
    public const TRIGGERS = ['message', 'upload', 'daily', 'weekly', 'monthly'];

    public const SCHEDULED = ['daily', 'weekly', 'monthly'];

    public const NOTIFY = ['whatsapp', 'email', 'both'];

    // Scheduled runs start at this hour, UAE time.
    public const RUN_HOUR = 8;

    public const TIMEZONE = 'Asia/Dubai';

    protected $fillable = [
        'user_id', 'name', 'prompt_masked', 'engine', 'engine_model', 'legal_context', 'threshold_aed', 'agents', 'dag', 'status',
        'trigger', 'notify', 'active', 'webhook_token', 'next_run_at', 'last_run_at',
    ];

    protected $hidden = ['webhook_token'];

    protected function casts(): array
    {
        return [
            'legal_context' => 'boolean',
            'threshold_aed' => 'integer',
            'agents' => 'array',
            'dag' => 'array',
            'active' => 'boolean',
            'next_run_at' => 'datetime',
            'last_run_at' => 'datetime',
        ];
    }

    public function runs(): HasMany
    {
        return $this->hasMany(AutomationRun::class, 'workflow_id');
    }

    public function isScheduled(): bool
    {
        return in_array($this->trigger, self::SCHEDULED, true);
    }

    /** Gives the workflow its own webhook address, once. */
    public function ensureWebhookToken(): void
    {
        $this->webhook_token ??= Str::random(48);
    }

    /**
     * Brings the schedule in line with the trigger and the on/off switch: the next start for an
     * active scheduled workflow, none otherwise.
     */
    public function syncSchedule(?CarbonInterface $now = null): void
    {
        $this->next_run_at = $this->active && $this->isScheduled()
            ? self::nextRun((string) $this->trigger, $now ?? now())
            : null;
    }

    /** The first start strictly after $after: 08:00 UAE time daily, on Sundays, or on the 1st. */
    public static function nextRun(string $trigger, CarbonInterface $after): CarbonImmutable
    {
        $local = CarbonImmutable::instance($after)->setTimezone(self::TIMEZONE);
        $at = $local->setTime(self::RUN_HOUR, 0);

        $next = match ($trigger) {
            'weekly' => $at->dayOfWeek === CarbonInterface::SUNDAY && $at > $local ? $at : $at->next(CarbonInterface::SUNDAY)->setTime(self::RUN_HOUR, 0),
            'monthly' => $at->day === 1 && $at > $local ? $at : $at->startOfMonth()->addMonthNoOverflow()->setTime(self::RUN_HOUR, 0),
            default => $at > $local ? $at : $at->addDay(),
        };

        return $next->utc();
    }
}
