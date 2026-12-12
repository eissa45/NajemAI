<?php

use App\Http\Controllers\Api\V1\AccountController;
use App\Http\Controllers\Api\V1\AdminController;
use App\Http\Controllers\Api\V1\ApprovalController;
use App\Http\Controllers\Api\V1\ChannelTestController;
use App\Http\Controllers\Api\V1\ConnectController;
use App\Http\Controllers\Api\V1\WorkflowController;
use App\Http\Controllers\Api\V1\ZohoBooksController;
use App\Http\Controllers\Api\V1\WeeklyReportController;
use App\Http\Controllers\Api\V1\DailyClosingController;
use App\Http\Controllers\Api\V1\BranchController;
use App\Http\Controllers\Api\V1\FoodCostController;
use App\Http\Controllers\Api\V1\FoodicsController;
use App\Http\Controllers\Api\V1\PayrollController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\ProviderKeyController;
use App\Http\Controllers\Api\V1\ChatController;
use App\Http\Controllers\Api\V1\PaymentController;
use App\Http\Controllers\Api\V1\PerformanceController;
use App\Http\Controllers\Api\V1\InvoiceAuditController;
use App\Http\Controllers\Api\V1\OrchestratorController;
use App\Http\Controllers\Api\V1\SettingsController;
use App\Http\Controllers\Api\V1\MediaController;
use App\Http\Controllers\Api\V1\MemoryController;
use App\Http\Controllers\Api\V1\TeamController;
use App\Http\Middleware\EnsureOrchestratorToken;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| Najem orchestration API — /api/v1
|--------------------------------------------------------------------------
|
| Called server-to-server by the Next.js BFF (app/api/orchestrator and
| app/api/invoices), which holds NAJEM_ORCHESTRATOR_TOKEN.
|
*/

Route::prefix('v1')
    ->middleware([EnsureOrchestratorToken::class, 'throttle:api'])
    ->name('api.v1.')
    ->group(function () {
        Route::post('orchestrator/synthesize', [OrchestratorController::class, 'synthesize'])->name('orchestrator.synthesize');
        Route::get('orchestrator/catalog', [OrchestratorController::class, 'catalog'])->name('orchestrator.catalog');


        Route::post('invoices/audit-recalculate', [InvoiceAuditController::class, 'recalculate'])->name('invoices.recalculate');
        Route::post('invoices/post-ledger', [InvoiceAuditController::class, 'postLedger'])->middleware('throttle:invoices')->name('invoices.post-ledger');
        // «الفواتير المرسلة»: the account's own invoices; the BFF sets user_id from the session.
        Route::get('invoices/mine', [InvoiceAuditController::class, 'mine'])->name('invoices.mine');
        Route::post('invoices/{reference}/withdraw', [InvoiceAuditController::class, 'withdraw'])->where('reference', 'NJM-\d{8}-\d{6}')->name('invoices.withdraw');
        Route::put('invoices/{reference}', [InvoiceAuditController::class, 'resend'])->where('reference', 'NJM-\d{8}-\d{6}')->name('invoices.resend');
        Route::delete('invoices/{reference}', [InvoiceAuditController::class, 'destroy'])->where('reference', 'NJM-\d{8}-\d{6}')->name('invoices.destroy');
        Route::post('invoices/{reference}/zoho', [InvoiceAuditController::class, 'pushToZoho'])->where('reference', 'NJM-\d{8}-\d{6}')->middleware('throttle:invoices')->name('invoices.zoho');

        // Administrator dashboard; the BFF checks the admin session before forwarding.
        Route::prefix('admin')->name('admin.')->group(function () {
            $reference = 'NJM-\d{8}-\d{6}';
            Route::get('overview', [AdminController::class, 'overview'])->name('overview');
            Route::get('invoices', [AdminController::class, 'invoices'])->name('invoices');
            Route::get('invoices/{reference}', [AdminController::class, 'invoice'])->where('reference', $reference)->name('invoice');
            Route::post('invoices/{reference}/approve', [AdminController::class, 'approve'])->where('reference', $reference)->name('invoices.approve');
            Route::post('invoices/{reference}/reject', [AdminController::class, 'reject'])->where('reference', $reference)->name('invoices.reject');
            Route::get('workflows', [AdminController::class, 'workflows'])->name('workflows');
            Route::get('plans', [AccountController::class, 'adminPlans'])->name('plans');
            Route::put('plans/{plan}', [AccountController::class, 'adminUpdatePlan'])->whereNumber('plan')->name('plans.update');
            Route::get('accounts', [AccountController::class, 'adminAccounts'])->name('accounts');
            Route::get('payments', [PaymentController::class, 'adminIndex'])->name('payments');
            Route::get('payment-gateway', [PaymentController::class, 'gateway'])->name('gateway');
            Route::put('payment-gateway', [PaymentController::class, 'updateGateway'])->name('gateway.update');
            Route::delete('payment-gateway', [PaymentController::class, 'destroyGateway'])->name('gateway.destroy');
            Route::put('accounts/{user}/plan', [AccountController::class, 'adminSetPlan'])->whereNumber('user')->name('accounts.plan');
            Route::get('provider-keys',[ProviderKeyController::class, 'index'])->name('provider-keys');
            Route::put('provider-keys/{provider}', [ProviderKeyController::class, 'update'])->whereAlpha('provider')->name('provider-keys.update');
            Route::delete('provider-keys/{provider}', [ProviderKeyController::class, 'destroy'])->whereAlpha('provider')->name('provider-keys.destroy');
        });

        // Accounts; the BFF keeps the session cookie.
        Route::prefix('auth')->name('auth.')->middleware('throttle:auth')->group(function () {
            Route::post('register', [AuthController::class, 'register'])->name('register');
            Route::post('login', [AuthController::class, 'login'])->name('login');
            Route::post('google', [AuthController::class, 'google'])->name('google');
        });

        // Organisation settings; the BFF checks the admin session before forwarding.
        Route::prefix('settings')->name('settings.')->group(function () {
            Route::get('/', [SettingsController::class, 'show'])->name('show');
            Route::put('/', [SettingsController::class, 'update'])->name('update');
            Route::post('files', [SettingsController::class, 'upload'])->middleware('throttle:uploads')->name('files.upload');
            Route::get('files/{file}', [SettingsController::class, 'download'])->whereNumber('file')->name('files.download');
            Route::delete('files/{file}', [SettingsController::class, 'destroy'])->whereNumber('file')->name('files.destroy');
        });

        // Najem Bot; the BFF checks the admin session before forwarding.
        Route::prefix('chat')->name('chat.')->group(function () {
            Route::get('providers', [ChatController::class, 'providers'])->name('providers');
            Route::post('/', [ChatController::class, 'reply'])->middleware('throttle:chat')->name('reply');
            Route::post('extract', [ChatController::class, 'extract'])->middleware('throttle:chat')->name('extract');
        });

        // An account's own saved workflows; the BFF sends the session's account id.
        Route::get('workflows', [WorkflowController::class, 'index'])->name('workflows.index');
        Route::put('workflows/{workflow}', [WorkflowController::class, 'update'])->whereNumber('workflow')->name('workflows.update');
        Route::delete('workflows/{workflow}', [WorkflowController::class, 'destroy'])->whereNumber('workflow')->name('workflows.destroy');
        Route::post('workflows/{workflow}/run', [WorkflowController::class, 'run'])->whereNumber('workflow')->middleware('throttle:workflow-runs')->name('workflows.run');
        Route::get('workflows/{workflow}/runs', [WorkflowController::class, 'runs'])->whereNumber('workflow')->name('workflows.runs');
        // Forwarded by the BFF's public /api/hooks/workflows/{token}; the token is the credential.
        Route::post('hooks/workflows/{token}', [WorkflowController::class, 'hook'])->where('token', '[A-Za-z0-9]{48}')->middleware('throttle:workflow-hooks')->name('workflows.hook');

        // Runs waiting for approval, decided by their owner with a personal key (public API and MCP).
        Route::get('approvals', [ApprovalController::class, 'index'])->name('approvals.index');
        Route::post('approvals/{run}/approve', [ApprovalController::class, 'approve'])->whereNumber('run')->name('approvals.approve');
        Route::post('approvals/{run}/reject', [ApprovalController::class, 'reject'])->whereNumber('run')->name('approvals.reject');

        // Connecting Najem to other apps: API keys, and where run results are posted.
        Route::prefix('account/connect')->name('connect.')->group(function () {
            Route::get('/', [ConnectController::class, 'show'])->name('show');
            Route::post('keys', [ConnectController::class, 'storeKey'])->name('keys.store');
            Route::delete('keys/{key}', [ConnectController::class, 'destroyKey'])->whereNumber('key')->name('keys.destroy');
            Route::put('webhook', [ConnectController::class, 'updateWebhook'])->name('webhook.update');
            Route::post('webhook/secret', [ConnectController::class, 'rotateSecret'])->name('webhook.secret');
            Route::post('webhook/test', [ConnectController::class, 'testWebhook'])->name('webhook.test');
            // Zoho Books: consent, the organisation and the accounts Najem's entries go to.
            Route::get('zoho', [ZohoBooksController::class, 'show'])->name('zoho.show');
            Route::post('zoho/start', [ZohoBooksController::class, 'start'])->name('zoho.start');
            Route::post('zoho/callback', [ZohoBooksController::class, 'callback'])->middleware('throttle:connect-callback')->name('zoho.callback');
            Route::get('zoho/options', [ZohoBooksController::class, 'options'])->name('zoho.options');
            Route::put('zoho', [ZohoBooksController::class, 'update'])->name('zoho.update');
            Route::delete('zoho', [ZohoBooksController::class, 'destroy'])->name('zoho.destroy');
            // Foodics: the point of sale whose closed orders Najem reads as sales and output VAT.
            Route::get('foodics', [FoodicsController::class, 'show'])->name('foodics.show');
            Route::post('foodics/start', [FoodicsController::class, 'start'])->name('foodics.start');
            Route::post('foodics/callback', [FoodicsController::class, 'callback'])->middleware('throttle:connect-callback')->name('foodics.callback');
            Route::delete('foodics', [FoodicsController::class, 'destroy'])->name('foodics.destroy');
            // The weekly email report: on or off, and last week's report sent now.
            Route::get('weekly-report', [WeeklyReportController::class, 'show'])->name('weekly-report.show');
            Route::put('weekly-report', [WeeklyReportController::class, 'update'])->name('weekly-report.update');
            Route::post('weekly-report/send', [WeeklyReportController::class, 'send'])->middleware('throttle:weekly-report-send')->name('weekly-report.send');
        });
        // Payroll and WPS salary files; person numbers and accounts are stored encrypted.
        // The plan holder's alone, and members the holder gave the payroll task (PayrollAccess).
        Route::prefix('account/payroll')->name('payroll.')->group(function () {
            Route::get('access', [PayrollController::class, 'access'])->name('access');
            Route::get('/',[PayrollController::class, 'show'])->name('show');
            Route::put('settings', [PayrollController::class, 'updateSettings'])->name('settings');
            Route::post('employees', [PayrollController::class, 'storeEmployee'])->name('employees.store');
            Route::put('employees/{employee}', [PayrollController::class, 'updateEmployee'])->whereNumber('employee')->name('employees.update');
            Route::delete('employees/{employee}', [PayrollController::class, 'destroyEmployee'])->whereNumber('employee')->name('employees.destroy');
            Route::post('run', [PayrollController::class, 'run'])->middleware('throttle:payroll-run')->name('run');
        });
        // Which account an API key belongs to; the BFF asks before every public API or MCP call.
        Route::post('connect/resolve', [ConnectController::class, 'resolve'])->name('connect.resolve');

        // Plans on sale, and an account's own contact channels and plan.
        Route::get('plans', [AccountController::class, 'plans'])->name('plans');
        Route::get('account', [AccountController::class, 'show'])->name('account.show');
        Route::put('account', [AccountController::class, 'update'])->name('account.update');
        Route::delete('account', [AccountController::class, 'destroy'])->name('account.destroy');
        // «إقفال اليوم»: the day's sales from the till's end-of-day report, entered by hand.
        Route::get('account/closings', [DailyClosingController::class, 'index'])->name('closings.index');
        Route::put('account/closings', [DailyClosingController::class, 'store'])->name('closings.store');
        // Food cost: purchases as a share of sales, per branch; which suppliers count and invoice branches.
        Route::get('account/food-cost', [FoodCostController::class, 'show'])->name('food-cost.show');
        Route::put('account/food-cost/target', [FoodCostController::class, 'target'])->name('food-cost.target');
        Route::put('account/food-cost/supplier', [FoodCostController::class, 'supplier'])->name('food-cost.supplier');
        Route::put('account/food-cost/invoices/{reference}/branch', [FoodCostController::class, 'invoiceBranch'])->where('reference', 'NJM-\\d{8}-\\d{6}')->name('food-cost.invoice-branch');
        // Branches and their cashiers; the plan holder changes them.
        Route::get('account/branches', [BranchController::class, 'index'])->name('branches.index');
        Route::post('account/branches', [BranchController::class, 'store'])->name('branches.store');
        Route::put('account/branches/{branch}', [BranchController::class, 'update'])->whereNumber('branch')->name('branches.update');
        Route::delete('account/branches/{branch}', [BranchController::class, 'destroy'])->whereNumber('branch')->name('branches.destroy');
        Route::put('account/closings/reminder', [DailyClosingController::class, 'reminder'])->name('closings.reminder');
        Route::delete('account/closings/{date}', [DailyClosingController::class, 'destroy'])->where('date', '\\d{4}-\\d{2}-\\d{2}')->name('closings.destroy');
        Route::put('account/plan-request', [AccountController::class, 'requestPlan'])->name('account.plan-request');
        Route::post('account/channels/test', [ChannelTestController::class, 'test'])->name('account.channels.test');

        // The users a plan covers: its holder adds the others by email.
        Route::get('account/files', [MemoryController::class, 'index'])->name('account.files');
        Route::post('account/files', [MemoryController::class, 'store'])->middleware('throttle:uploads')->name('account.files.store');
        Route::get('account/files/{file}', [MemoryController::class, 'download'])->whereNumber('file')->name('account.files.download');
        Route::delete('account/files/{file}', [MemoryController::class, 'destroy'])->whereNumber('file')->name('account.files.destroy');
        Route::get('account/team', [TeamController::class, 'show'])->name('team.show');
        Route::post('account/team', [TeamController::class, 'store'])->name('team.store');
        Route::post('account/team/membership', [TeamController::class, 'accept'])->name('team.accept');
        Route::delete('account/team/membership', [TeamController::class, 'leave'])->name('team.leave');
        Route::put('account/team/{member}', [TeamController::class, 'update'])->whereNumber('member')->name('team.update');
        Route::delete('account/team/{member}',[TeamController::class, 'destroy'])->whereNumber('member')->name('team.destroy');

        // Image and Video: generation on Najem's own GPU server (MediaController, media-service/).
        Route::get('media/capabilities', [MediaController::class, 'capabilities'])->name('media.capabilities');
        Route::get('media/jobs', [MediaController::class, 'index'])->name('media.jobs');
        Route::post('media/jobs', [MediaController::class, 'store'])->middleware('throttle:media')->name('media.jobs.store');
        Route::get('media/jobs/{job}', [MediaController::class, 'show'])->whereUuid('job')->name('media.jobs.show');
        Route::get('media/jobs/{job}/file', [MediaController::class, 'file'])->whereUuid('job')->name('media.jobs.file');

        // Workspace tools: documents, projects, bookings, recordings, speech, media (routes/workspace.php).
        require __DIR__.'/workspace.php';

        // Plan payments; the BFF talks to the payment provider and reports what it read back.
        Route::post('account/checkout', [PaymentController::class, 'checkout'])->name('payments.checkout');
        Route::get('account/payments', [PaymentController::class, 'mine'])->name('payments.mine');
        Route::post('payments/{payment}/confirm', [PaymentController::class, 'confirm'])->whereNumber('payment')->name('payments.confirm');
        Route::post('payments/ziina/webhook', [PaymentController::class, 'webhook'])->name('payments.webhook');

        Route::get('performance',[PerformanceController::class, 'show'])->name('performance');
    });
