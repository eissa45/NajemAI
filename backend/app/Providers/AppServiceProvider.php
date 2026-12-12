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
        // Everything else counts per account: the user_id the BFF sends from the session, or, with no
        // account (a visitor, a sign-in), the person's own address, which the BFF forwards in
        // X-Najem-Client-Ip (lib/api/client.ts). Only a call without it falls back to the BFF's address.
        $client = fn (Request $request) => substr((string) ($request->header('X-Najem-Client-Ip') ?: $request->ip()), 0, 64);
        $account = fn (Request $request) => (int) $request->input('user_id') > 0
            ? 'user:'.(int) $request->input('user_id')
            : 'ip:'.$client($request);
        foreach ([
            'api' => 60,              // every orchestrator route
            'chat' => 30,             // Najem Bot replies and file reading
            'uploads' => 30,          // settings and memory files
            'invoices' => 20,         // posting an invoice, sending it to Zoho
            'media' => 20,            // image and video jobs
            'connect-callback' => 10, // returns from Zoho and Foodics consent
        ] as $name => $perMinute) {
            RateLimiter::for($name, fn (Request $request) => Limit::perMinute($perMinute)->by($name.':'.$account($request)));
        }
        RateLimiter::for('weekly-report-send', fn (Request $request) => Limit::perMinutes(10, 3)
            ->by('weekly-report-send:'.$account($request)));
        RateLimiter::for('payroll-run', fn (Request $request) => Limit::perMinute(20)
            ->by('payroll-run:'.$account($request)));
        // Sign-in and sign-up have no account yet: per person's address, and for a sign-in per email too.
        RateLimiter::for('auth', fn (Request $request) => Limit::perMinute(20)->by('auth:'.$client($request)
            .($request->routeIs('api.v1.auth.login') ? ':'.sha1(mb_strtolower(trim((string) $request->input('email')))) : '')));

        RateLimiter::for('guest-link', fn (Request $request) => Limit::perMinute(20)
            ->by('guest:'.sha1((string) $request->route('token'))));
    }
}
