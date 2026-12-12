<?php

/*
 * Najem's workspace tools. Each module lists its tools (name, input, permission, cost class,
 * roles, limits) in code; the registry offers them to screens, agents and automations.
 */
return [
    'modules' => [
        App\Services\Tools\Modules\DocsTools::class,
        App\Services\Tools\Modules\ProjectsTools::class,
        App\Services\Tools\Modules\BookingsTools::class,
        App\Services\Tools\Modules\MeetingsVoiceTools::class,
        App\Services\Tools\Modules\MediaTools::class,
    ],

    // Background jobs (transcription, speech, media): retries and how long finished files stay.
    'jobs' => [
        'max_attempts' => (int) env('NAJEM_TOOLS_JOB_ATTEMPTS', 3),
        'retry_after_seconds' => (int) env('NAJEM_TOOLS_JOB_RETRY_AFTER', 120),
        'stale_running_minutes' => (int) env('NAJEM_TOOLS_JOB_STALE_MINUTES', 90),
        'temp_retention_hours' => (int) env('NAJEM_TOOLS_TEMP_HOURS', 24),
    ],
];
