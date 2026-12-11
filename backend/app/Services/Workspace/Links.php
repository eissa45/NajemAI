<?php

namespace App\Services\Workspace;

use App\Models\Booking;
use App\Models\Contact;
use App\Models\Doc;
use App\Models\MediaJob;
use App\Models\Project;
use App\Models\Recording;
use App\Models\Task;
use App\Models\ToolJob;
use App\Models\WorkspaceLink;
use App\Services\Tools\Registry\ToolRefusal;
use Illuminate\Database\Eloquent\Model;

/**
 * Links between records of the workspace tools. Both ends must belong to the same workspace;
 * a link is stored once and read from either end.
 */
final class Links
{
    /** @var array<string, class-string<Model>> */
    private const MODELS = [
        'doc' => Doc::class,
        'project' => Project::class,
        'task' => Task::class,
        'booking' => Booking::class,
        'recording' => Recording::class,
        'contact' => Contact::class,
        'media' => MediaJob::class,
        'audio' => ToolJob::class,
    ];

    public static function find(Workspace $workspace, string $type, int|string $id): ?Model
    {
        $class = self::MODELS[$type] ?? null;
        if ($class === null || ! class_exists($class)) {
            return null;
        }
        $query = $class::query();
        $query = is_string($id) && ! ctype_digit($id) ? $query->where('uuid', $id) : $query->whereKey((int) $id);
        $record = $query->first();
        if ($record === null) {
            return null;
        }
        $owner = $record->workspace_id ?? null;
        if ($owner === null && $record instanceof MediaJob) {
            return $workspace->hasMember((int) $record->user_id) ? $record : null;
        }

        return (int) $owner === $workspace->id ? $record : null;
    }

    public static function link(Workspace $workspace, string $fromType, int|string $fromId, string $toType, int|string $toId): WorkspaceLink
    {
        $from = self::find($workspace, $fromType, $fromId);
        $to = self::find($workspace, $toType, $toId);
        if ($from === null || $to === null) {
            throw new ToolRefusal('not_found', 'لم يُعثر على أحد العنصرين في مساحة العمل.');
        }
        // One direction is stored, the "smaller" type first, so a link is never kept twice.
        [$a, $aId, $b, $bId] = strcmp($fromType, $toType) <= 0
            ? [$fromType, $from->getKey(), $toType, $to->getKey()]
            : [$toType, $to->getKey(), $fromType, $from->getKey()];

        return WorkspaceLink::query()->firstOrCreate(
            ['from_type' => $a, 'from_id' => $aId, 'to_type' => $b, 'to_id' => $bId],
            ['workspace_id' => $workspace->id, 'created_by' => $workspace->user->id],
        );
    }

    public static function unlink(Workspace $workspace, string $fromType, int $fromId, string $toType, int $toId): void
    {
        WorkspaceLink::query()->where('workspace_id', $workspace->id)
            ->where(fn ($q) => $q->where(['from_type' => $fromType, 'from_id' => $fromId, 'to_type' => $toType, 'to_id' => $toId])
                ->orWhere(fn ($q) => $q->where(['from_type' => $toType, 'from_id' => $toId, 'to_type' => $fromType, 'to_id' => $fromId])))
            ->delete();
    }

    /** @return list<array{type: string, id: int}> what this record is linked to */
    public static function of(int $workspaceId, string $type, int $id): array
    {
        $rows = WorkspaceLink::query()->where('workspace_id', $workspaceId)
            ->where(fn ($q) => $q->where(['from_type' => $type, 'from_id' => $id])->orWhere(fn ($q) => $q->where(['to_type' => $type, 'to_id' => $id])))
            ->get();

        return $rows->map(fn (WorkspaceLink $l) => $l->from_type === $type && (int) $l->from_id === $id
            ? ['type' => $l->to_type, 'id' => (int) $l->to_id]
            : ['type' => $l->from_type, 'id' => (int) $l->from_id])->values()->all();
    }

    /** Linked records with a title, for screens and agents. @return list<array{type: string, id: int, ref: string, title: string}> */
    public static function described(Workspace $workspace, string $type, int $id): array
    {
        $out = [];
        foreach (self::of($workspace->id, $type, $id) as $link) {
            $record = self::find($workspace, $link['type'], $link['id']);
            if ($record === null) {
                continue;
            }
            $out[] = [
                'type' => $link['type'],
                'id' => $link['id'],
                'ref' => (string) ($record->uuid ?? $record->getKey()),
                'title' => (string) ($record->title ?? $record->name ?? $record->prompt ?? $record->guest_name ?? ''),
            ];
        }

        return $out;
    }
}
