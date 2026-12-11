<?php

use App\Http\Controllers\Api\V1\DocsController;
use App\Http\Controllers\Api\V1\WorkspaceToolsController;
use Illuminate\Support\Facades\Route;

/*
| Workspace tools, inside the /api/v1 group (orchestrator token). Every action names the person
| (user_id, set by the BFF from the session); the workspace and permissions come from it.
*/

Route::get('tools/catalog', [WorkspaceToolsController::class, 'catalog'])->name('tools.catalog');
Route::post('tools/{tool}/call', [WorkspaceToolsController::class, 'call'])->where('tool', '[a-z_]{3,64}')->middleware('throttle:60,1')->name('tools.call');
Route::get('tools/calls', [WorkspaceToolsController::class, 'calls'])->name('tools.calls');
Route::get('notifications', [WorkspaceToolsController::class, 'notifications'])->name('notifications');
Route::post('notifications/read', [WorkspaceToolsController::class, 'readNotifications'])->name('notifications.read');

// Documents and knowledge.
Route::get('docs', [DocsController::class, 'index'])->name('docs.index');
Route::post('docs', [DocsController::class, 'store'])->middleware('throttle:60,1')->name('docs.store');
Route::post('docs/folders', [DocsController::class, 'folder'])->name('docs.folders.store');
Route::get('docs/shared/{token}', [DocsController::class, 'shared'])->where('token', '[A-Za-z0-9]{40}')->middleware('throttle:30,1')->name('docs.shared');
Route::get('docs/{doc}', [DocsController::class, 'show'])->whereUuid('doc')->name('docs.show');
Route::put('docs/{doc}', [DocsController::class, 'update'])->whereUuid('doc')->middleware('throttle:120,1')->name('docs.update');
Route::delete('docs/{doc}', [DocsController::class, 'destroy'])->whereUuid('doc')->name('docs.destroy');
Route::get('docs/{doc}/versions', [DocsController::class, 'versions'])->whereUuid('doc')->name('docs.versions');
Route::get('docs/{doc}/versions/{version}', [DocsController::class, 'version'])->whereUuid('doc')->whereNumber('version')->name('docs.version');
Route::post('docs/{doc}/versions/{version}/restore', [DocsController::class, 'restore'])->whereUuid('doc')->whereNumber('version')->name('docs.restore');
Route::post('docs/{doc}/share', [DocsController::class, 'share'])->whereUuid('doc')->name('docs.share');
Route::post('docs/{doc}/links', [DocsController::class, 'createLink'])->whereUuid('doc')->name('docs.links.store');
Route::delete('docs/{doc}/links/{link}', [DocsController::class, 'revokeLink'])->whereUuid('doc')->whereNumber('link')->name('docs.links.destroy');
Route::post('docs/{doc}/relate', [DocsController::class, 'link'])->whereUuid('doc')->name('docs.relate');
