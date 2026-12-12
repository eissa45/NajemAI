<?php

use App\Http\Controllers\Api\V1\AutomationsController;
use App\Http\Controllers\Api\V1\BookingsController;
use App\Http\Controllers\Api\V1\DocsController;
use App\Http\Controllers\Api\V1\OutputsController;
use App\Http\Controllers\Api\V1\ProjectsController;
use App\Http\Controllers\Api\V1\RecordingsController;
use App\Http\Controllers\Api\V1\VoiceController;
use App\Http\Controllers\Api\V1\WorkspaceToolsController;
use Illuminate\Support\Facades\Route;

/*
| Workspace tools, inside the /api/v1 group (orchestrator token). Every action names the person
| (user_id, set by the BFF from the session); the workspace and permissions come from it.
*/

Route::get('tools/catalog', [WorkspaceToolsController::class, 'catalog'])->name('tools.catalog');
Route::post('tools/{tool}/call', [WorkspaceToolsController::class, 'call'])->where('tool', '[a-z_]{3,64}')->middleware('throttle:workspace-user')->name('tools.call');
Route::get('tools/calls', [WorkspaceToolsController::class, 'calls'])->name('tools.calls');
Route::get('notifications', [WorkspaceToolsController::class, 'notifications'])->name('notifications');
Route::post('notifications/read', [WorkspaceToolsController::class, 'readNotifications'])->name('notifications.read');

// Documents and knowledge.
Route::get('docs', [DocsController::class, 'index'])->name('docs.index');
Route::post('docs', [DocsController::class, 'store'])->middleware('throttle:workspace-user')->name('docs.store');
Route::post('docs/folders', [DocsController::class, 'folder'])->name('docs.folders.store');
Route::get('docs/shared/{token}', [DocsController::class, 'shared'])->where('token', '[A-Za-z0-9]{40}')->middleware('throttle:share-link')->name('docs.shared');
Route::get('docs/{doc}', [DocsController::class, 'show'])->whereUuid('doc')->name('docs.show');
Route::put('docs/{doc}', [DocsController::class, 'update'])->whereUuid('doc')->middleware('throttle:workspace-user')->name('docs.update');
Route::delete('docs/{doc}', [DocsController::class, 'destroy'])->whereUuid('doc')->name('docs.destroy');
Route::get('docs/{doc}/versions', [DocsController::class, 'versions'])->whereUuid('doc')->name('docs.versions');
Route::get('docs/{doc}/versions/{version}', [DocsController::class, 'version'])->whereUuid('doc')->whereNumber('version')->name('docs.version');
Route::post('docs/{doc}/versions/{version}/restore', [DocsController::class, 'restore'])->whereUuid('doc')->whereNumber('version')->name('docs.restore');
Route::post('docs/{doc}/share', [DocsController::class, 'share'])->whereUuid('doc')->name('docs.share');
Route::post('docs/{doc}/links', [DocsController::class, 'createLink'])->whereUuid('doc')->name('docs.links.store');
Route::delete('docs/{doc}/links/{link}', [DocsController::class, 'revokeLink'])->whereUuid('doc')->whereNumber('link')->name('docs.links.destroy');
Route::post('docs/{doc}/relate', [DocsController::class, 'link'])->whereUuid('doc')->name('docs.relate');

// Projects and tasks.
Route::get('projects', [ProjectsController::class, 'index'])->name('projects.index');
Route::post('projects', [ProjectsController::class, 'store'])->name('projects.store');
Route::get('projects/tasks', [ProjectsController::class, 'tasks'])->name('projects.tasks');
Route::post('projects/tasks', [ProjectsController::class, 'storeTask'])->middleware('throttle:workspace-user')->name('projects.tasks.store');
Route::get('projects/tasks/{task}', [ProjectsController::class, 'showTask'])->whereUuid('task')->name('projects.tasks.show');
Route::put('projects/tasks/{task}', [ProjectsController::class, 'updateTask'])->whereUuid('task')->name('projects.tasks.update');
Route::delete('projects/tasks/{task}', [ProjectsController::class, 'destroyTask'])->whereUuid('task')->name('projects.tasks.destroy');
Route::post('projects/tasks/{task}/move', [ProjectsController::class, 'move'])->whereUuid('task')->name('projects.tasks.move');
Route::post('projects/tasks/{task}/dependencies', [ProjectsController::class, 'dependency'])->whereUuid('task')->name('projects.tasks.dependencies');
Route::post('projects/tasks/{task}/comments', [ProjectsController::class, 'comment'])->whereUuid('task')->name('projects.tasks.comments');
Route::post('projects/tasks/{task}/attachments', [ProjectsController::class, 'attach'])->whereUuid('task')->middleware('throttle:workspace-upload')->name('projects.tasks.attach');
Route::post('projects/tasks/{task}/relate', [ProjectsController::class, 'relate'])->whereUuid('task')->name('projects.tasks.relate');
Route::get('projects/attachments/{attachment}', [ProjectsController::class, 'attachment'])->whereNumber('attachment')->name('projects.attachments.show');
Route::get('projects/{project}', [ProjectsController::class, 'show'])->whereUuid('project')->name('projects.show');
Route::put('projects/{project}', [ProjectsController::class, 'update'])->whereUuid('project')->name('projects.update');
Route::delete('projects/{project}', [ProjectsController::class, 'destroy'])->whereUuid('project')->name('projects.destroy');
Route::get('projects/{project}/report', [ProjectsController::class, 'report'])->where('project', '[0-9a-f-]{36}|all')->name('projects.report');

// Bookings: meeting types and calendar (signed in).
Route::get('bookings/types', [BookingsController::class, 'types'])->name('bookings.types');
Route::post('bookings/types', [BookingsController::class, 'storeType'])->name('bookings.types.store');
Route::put('bookings/types/{type}', [BookingsController::class, 'updateType'])->whereUuid('type')->name('bookings.types.update');
Route::delete('bookings/types/{type}', [BookingsController::class, 'destroyType'])->whereUuid('type')->name('bookings.types.destroy');
Route::get('bookings/types/{type}/slots', [BookingsController::class, 'slots'])->whereUuid('type')->name('bookings.types.slots');
Route::get('bookings', [BookingsController::class, 'index'])->name('bookings.index');
Route::post('bookings', [BookingsController::class, 'store'])->middleware('throttle:workspace-user')->name('bookings.store');
Route::get('bookings/{booking}', [BookingsController::class, 'show'])->whereUuid('booking')->name('bookings.show');
Route::post('bookings/{booking}/cancel', [BookingsController::class, 'cancel'])->whereUuid('booking')->name('bookings.cancel');
Route::post('bookings/{booking}/reschedule', [BookingsController::class, 'reschedule'])->whereUuid('booking')->name('bookings.reschedule');

// Public booking page and the guest's own link (no account).
Route::get('book/{slug}', [BookingsController::class, 'publicType'])->where('slug', '[a-z0-9-]{1,80}')->middleware('throttle:booking-page')->name('book.show');
Route::post('book/{slug}', [BookingsController::class, 'publicBook'])->where('slug', '[a-z0-9-]{1,80}')->middleware('throttle:booking-submit')->name('book.store');
Route::get('book/manage/{token}', [BookingsController::class, 'guestShow'])->where('token', '[A-Za-z0-9]{40}')->middleware('throttle:guest-link')->name('book.manage');
Route::post('book/manage/{token}/cancel', [BookingsController::class, 'guestCancel'])->where('token', '[A-Za-z0-9]{40}')->middleware('throttle:guest-link')->name('book.manage.cancel');
Route::post('book/manage/{token}/reschedule', [BookingsController::class, 'guestReschedule'])->where('token', '[A-Za-z0-9]{40}')->middleware('throttle:guest-link')->name('book.manage.reschedule');

// Screen and voice recordings, transcripts.
Route::get('recordings', [RecordingsController::class, 'index'])->name('recordings.index');
Route::post('recordings', [RecordingsController::class, 'store'])->middleware('throttle:workspace-user')->name('recordings.store');
Route::get('recordings/shared/{token}', [RecordingsController::class, 'shared'])->where('token', '[A-Za-z0-9]{40}')->middleware('throttle:share-link')->name('recordings.shared');
Route::get('recordings/shared/{token}/file', [RecordingsController::class, 'sharedFile'])->where('token', '[A-Za-z0-9]{40}')->name('recordings.shared.file');
Route::put('recordings/{recording}/chunks/{index}', [RecordingsController::class, 'chunk'])->whereUuid('recording')->whereNumber('index')->middleware('throttle:workspace-user')->name('recordings.chunk');
Route::post('recordings/{recording}/complete', [RecordingsController::class, 'complete'])->whereUuid('recording')->name('recordings.complete');
Route::get('recordings/{recording}', [RecordingsController::class, 'show'])->whereUuid('recording')->name('recordings.show');
Route::put('recordings/{recording}', [RecordingsController::class, 'update'])->whereUuid('recording')->name('recordings.update');
Route::delete('recordings/{recording}', [RecordingsController::class, 'destroy'])->whereUuid('recording')->name('recordings.destroy');
Route::get('recordings/{recording}/file', [RecordingsController::class, 'file'])->whereUuid('recording')->name('recordings.file');
Route::post('recordings/{recording}/transcribe', [RecordingsController::class, 'transcribe'])->whereUuid('recording')->middleware('throttle:workspace-user')->name('recordings.transcribe');
Route::post('recordings/{recording}/doc', [RecordingsController::class, 'toDoc'])->whereUuid('recording')->name('recordings.doc');
Route::post('recordings/{recording}/links', [RecordingsController::class, 'createLink'])->whereUuid('recording')->name('recordings.links.store');
Route::delete('recordings/{recording}/links/{link}', [RecordingsController::class, 'revokeLink'])->whereUuid('recording')->whereNumber('link')->name('recordings.links.destroy');

// Voice studio (speech jobs).
Route::get('voice', [VoiceController::class, 'index'])->name('voice.index');
Route::post('voice', [VoiceController::class, 'store'])->middleware('throttle:workspace-user')->name('voice.store');
Route::get('voice/{job}', [VoiceController::class, 'show'])->whereUuid('job')->name('voice.show');
Route::post('voice/{job}/cancel', [VoiceController::class, 'cancel'])->whereUuid('job')->name('voice.cancel');
Route::get('voice/{job}/file', [VoiceController::class, 'file'])->whereUuid('job')->name('voice.file');

// Workspace automations.
// The outputs box: every automation result in one list (saved workflows and workspace automations).
Route::get('outputs', [OutputsController::class, 'index'])->name('outputs.index');
Route::get('outputs/{key}', [OutputsController::class, 'show'])->where('key', '(wf|ws)-[0-9]{1,18}')->name('outputs.show');
Route::get('outputs/{key}/file', [OutputsController::class, 'file'])->where('key', '(wf|ws)-[0-9]{1,18}')->middleware('throttle:workspace-user')->name('outputs.file');
Route::post('outputs/{key}/save', [OutputsController::class, 'save'])->where('key', 'wf-[0-9]{1,18}')->middleware('throttle:workspace-user')->name('outputs.save');
Route::get('automations', [AutomationsController::class, 'index'])->name('automations.index');
Route::put('automations/{key}', [AutomationsController::class, 'update'])->where('key', '[a-z_]{3,40}')->name('automations.update');
Route::post('automations/{key}/run', [AutomationsController::class, 'run'])->where('key', '[a-z_]{3,40}')->middleware('throttle:workspace-user')->name('automations.run');
Route::post('voice-command', [AutomationsController::class, 'voiceCommand'])->middleware('throttle:workspace-user')->name('voice-command');
