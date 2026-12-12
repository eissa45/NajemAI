<?php

namespace App\Providers;

use App\Services\Cost\CostScope;
use App\Services\Tools\Registry\ToolRegistry;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        // One cost scope per request or queued job; the tool registry is built once per request.
        $this->app->scoped(CostScope::class);
        $this->app->scoped(ToolRegistry::class);
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        config(['mail.from' => ['address' => config('najem_mail.from_address'), 'name' => config('najem_mail.from_name')]]);

        // Every call reaches the API from the BFF's one address, so a plain throttle:N,1 would
        // share one count across all users. These count per workflow and per webhook instead.
        RateLimiter::for('workflow-runs', fn (Request $request) => Limit::perMinute(6)
            ->by('workflow-run:'.$request->route('workflow')));
        RateLimiter::for('workflow-hooks', fn (Request $request) => Limit::perMinute(20)
            ->by('workflow-hook:'.sha1((string) $request->route('token'))));

        // Workspace tools: per signed-in person; public pages per link and per visitor address
        // (the BFF passes the visitor's address in X-Najem-Client-Ip).
        $visitor = fn (Request $request) => substr((string) $request->header('X-Najem-Client-Ip', 'unknown'), 0, 64);
        RateLimiter::for('workspace-user', fn (Request $request) => Limit::perMinute(240)
            ->by('ws-user:'.(int) $request->input('user_id')));
        RateLimiter::for('workspace-upload', fn (Request $request) => Limit::perMinute(30)
            ->by('ws-upload:'.(int) $request->input('user_id')));
        RateLimiter::for('share-link', fn (Request $request) => Limit::perMinute(60)
            ->by('share:'.sha1((string) $request->route('token'))));
        RateLimiter::for('booking-page', fn (Request $request) => Limit::perMinute(60)
            ->by('book-page:'.$request->route('slug').':'.$visitor($request)));
        RateLimiter::for('booking-submit', fn (Request $request) => [
            Limit::perMinute(5)->by('book-submit:'.$request->route('slug').':'.$visitor($request)),
            Limit::perHour(200)->by('book-submit-page:'.$request->route('slug')),
        ]);
        RateLimiter::for('guest-link', fn (Request $request) => Limit::perMinute(20)
            ->by('guest:'.sha1((string) $request->route('token'))));
    }
}
