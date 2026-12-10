<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Scheduled automation workflows. Needs the server cron: * * * * * php artisan schedule:run
Schedule::command('najem:run-workflows')->everyFiveMinutes()->withoutOverlapping(30);
