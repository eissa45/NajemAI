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

// Foodics: read the last three business days again for every linked point of sale, after they close.
Artisan::command('najem:foodics-sync', function () {
    $today = \Carbon\CarbonImmutable::today();
    \App\Models\FoodicsConnection::query()->pluck('id')->each(
        fn (int $id) => \App\Jobs\SyncFoodicsSales::dispatch($id, $today->subDays(3)->toDateString(), $today->subDay()->toDateString())
    );
})->purpose('Read recent Foodics sales into Najem');
Schedule::command('najem:foodics-sync')->dailyAt('04:30')->withoutOverlapping(60);

// Weekly email report: every Monday at 09:00 UAE time (05:00 UTC), after the night's Foodics read.
Artisan::command('najem:weekly-reports', function () {
    $week = \App\Services\Reports\WeeklyReportService::lastWeekStart()->toDateString();
    \App\Models\WeeklyReport::query()->where('enabled', true)->pluck('user_id')->each(
        fn (int $id) => \App\Jobs\SendWeeklyReport::dispatch($id, $week)
    );
})->purpose('Queue the weekly email report for every account that turned it on');
Schedule::command('najem:weekly-reports')->weeklyOn(1, '05:00')->timezone('UTC')->withoutOverlapping(60);

// «إقفال اليوم» reminder: every morning at 11:00 UAE time (07:00 UTC), for yesterday if it has no closing.
Artisan::command('najem:closing-reminders', function () {
    \App\Models\ClosingReminder::query()->where('enabled', true)->pluck('user_id')->each(
        fn (int $id) => \App\Jobs\SendClosingReminder::dispatch($id)
    );
})->purpose('Queue the morning reminder for everyone whose yesterday has no daily closing');
Schedule::command('najem:closing-reminders')->dailyAt('07:00')->timezone('UTC')->withoutOverlapping(30);

// Food cost alert: every Monday at 09:30 UAE time (05:30 UTC), for last week, to owners who set a target.
Artisan::command('najem:food-cost-alerts', function () {
    $week = \App\Services\FoodCostAlerts::lastWeek()->toDateString();
    \Illuminate\Support\Facades\DB::table('food_cost_settings')->whereNotNull('target_percent')->pluck('account_id')->each(
        fn ($id) => \App\Jobs\SendFoodCostAlert::dispatch((int) $id, $week)
    );
})->purpose('Queue the Monday food cost alert for every account with a target');
Schedule::command('najem:food-cost-alerts')->weeklyOn(1, '05:30')->timezone('UTC')->withoutOverlapping(60);
