<?php

use App\Http\Controllers\Api\V1\InvoiceAuditController;
use App\Http\Controllers\Api\V1\OllamaProxyController;
use App\Http\Controllers\Api\V1\OrchestratorController;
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
    ->middleware([EnsureOrchestratorToken::class, 'throttle:60,1'])
    ->name('api.v1.')
    ->group(function () {
        Route::post('orchestrator/synthesize', [OrchestratorController::class, 'synthesize'])->name('orchestrator.synthesize');
        Route::get('orchestrator/catalog', [OrchestratorController::class, 'catalog'])->name('orchestrator.catalog');

        Route::post('ollama/uae-court', [OllamaProxyController::class, 'generate'])->middleware('throttle:10,1')->name('ollama.generate');
        Route::get('ollama/health', [OllamaProxyController::class, 'health'])->name('ollama.health');

        Route::post('invoices/audit-recalculate', [InvoiceAuditController::class, 'recalculate'])->name('invoices.recalculate');
        Route::post('invoices/post-ledger', [InvoiceAuditController::class, 'postLedger'])->middleware('throttle:20,1')->name('invoices.post-ledger');
    });
