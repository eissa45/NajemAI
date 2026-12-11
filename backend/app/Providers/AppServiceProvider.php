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
        // Every call reaches the API from the BFF's one address, so a plain throttle:N,1 would
        // share one count across all users. These count per workflow and per webhook instead.
        RateLimiter::for('workflow-runs', fn (Request $request) => Limit::perMinute(6)
            ->by('workflow-run:'.$request->route('workflow')));
        RateLimiter::for('workflow-hooks', fn (Request $request) => Limit::perMinute(20)
            ->by('workflow-hook:'.sha1((string) $request->route('token'))));
    }
}
