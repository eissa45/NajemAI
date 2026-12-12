<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Scheduled automation workflows. Needs the server cron: * * * * * php artisan schedule:run
Schedule::command('najem:run-workflows')->everyFiveMinutes()->withoutOverlapping(30);

// Image and Video jobs: hand queued ones to the GPU service, follow them, and copy finished files home.
Artisan::command('najem:media-advance', function () {
    app(\App\Services\Media\MediaService::class)->advance();
})->purpose('Move image and video generation jobs along');
Schedule::command('najem:media-advance')->everyMinute()->withoutOverlapping(10);

// Workspace tools: daily project follow-up, booking reminders, engine job recovery, temp cleanup.
Schedule::command('najem:workspace-tick')->everyFiveMinutes()->withoutOverlapping(10);
