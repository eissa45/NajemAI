<?php

namespace App\Services\Workspace;

use App\Models\ShareLink;
use Illuminate\Support\Str;

/**
 * Read-only links to a document or recording for people outside Najem. The secret is shown once
 * when the link is made; only its sha256 is stored. Links expire, can be revoked, and count views.
 */
final class ShareLinks
{
    public const TYPES = ['doc', 'recording'];

    /** @return array{link: ShareLink, token: string} */
    public static function create(Workspace $ws, string $type, int $subjectId, ?int $days): array
    {
        $token = Str::random(40);
        $link = ShareLink::query()->create([
            'workspace_id' => $ws->id,
            'subject_type' => $type,
            'subject_id' => $subjectId,
            'token_hash' => hash('sha256', $token),
            'expires_at' => $days ? now()->addDays(max(1, min(365, $days))) : null,
            'created_by' => $ws->user->id,
        ]);

        return ['link' => $link, 'token' => $token];
    }

    public static function resolve(string $type, string $token): ?ShareLink
    {
        if (! preg_match('/^[A-Za-z0-9]{40}$/', $token)) {
            return null;
        }
        $link = ShareLink::query()->where('token_hash', hash('sha256', $token))->where('subject_type', $type)->first();
        if ($link === null || ! $link->active()) {
            return null;
        }
        $link->increment('views');

        return $link;
    }

    /** @return list<array{id: int, expires_at: ?string, revoked: bool, views: int, created_at: string}> */
    public static function list(int $workspaceId, string $type, int $subjectId): array
    {
        return ShareLink::query()->where('workspace_id', $workspaceId)->where('subject_type', $type)->where('subject_id', $subjectId)
            ->latest('id')->get()
            ->map(fn (ShareLink $l) => ['id' => $l->id, 'expires_at' => $l->expires_at?->toIso8601String(), 'revoked' => $l->revoked_at !== null, 'active' => $l->active(), 'views' => $l->views, 'created_at' => $l->created_at->toIso8601String()])
            ->all();
    }

    public static function revoke(int $workspaceId, int $linkId): bool
    {
        return (bool) ShareLink::query()->where('workspace_id', $workspaceId)->whereKey($linkId)->whereNull('revoked_at')->update(['revoked_at' => now()]);
    }
}
