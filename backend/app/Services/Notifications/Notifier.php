<?php

namespace App\Services\Notifications;

use App\Models\NajemNotification;
use Illuminate\Database\UniqueConstraintViolationException;

/**
 * In-app notifications (the bell). Plain code, no outside service. A dedupe key makes an event
 * notify once however often the job that raises it runs (a reminder, a due date).
 */
final class Notifier
{
    public function notify(int $workspaceId, int $userId, string $kind, string $title, ?string $body = null, ?string $link = null, array $data = [], ?string $dedupe = null): ?NajemNotification
    {
        if ($dedupe !== null && NajemNotification::query()->where('user_id', $userId)->where('dedupe_key', $dedupe)->exists()) {
            return null;
        }
        try {
            return NajemNotification::query()->create([
                'workspace_id' => $workspaceId, 'user_id' => $userId, 'kind' => $kind,
                'title' => mb_substr($title, 0, 200), 'body' => $body, 'link' => $link,
                'data' => $data ?: null, 'dedupe_key' => $dedupe,
            ]);
        } catch (UniqueConstraintViolationException) {
            return null; // raised twice at the same moment: the first one stands
        }
    }
}
