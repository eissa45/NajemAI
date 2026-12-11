<?php

namespace App\Services\Workspace;

use App\Models\User;
use App\Services\PlanLimits;

/**
 * The space a person works in: the plan holder's account and the team members its seats cover.
 * Najem has no separate workspace table; the plan holder's user id is the workspace id, so every
 * record of the new tools carries it and is shared with exactly the accounts that share invoices.
 *
 * Permissions are checked here on the server for every screen, agent and automation call.
 */
final class Workspace
{
    public const PERMISSIONS = [
        'docs.read', 'docs.write',
        'projects.read', 'projects.write',
        'bookings.read', 'bookings.write',
        'recordings.read', 'recordings.write',
        'speech.use', 'voice.use', 'media.use',
        'automations.manage',
    ];

    /** Members may do everything but change the workspace's automations. */
    private const MEMBER_DENIED = ['automations.manage'];

    /** @param list<int> $memberIds */
    private function __construct(
        public readonly int $id,
        public readonly User $user,
        public readonly array $memberIds,
        public readonly string $role,
    ) {}

    public static function of(User $user): self
    {
        $limits = app(PlanLimits::class);
        $holder = $limits->memory($user)['owner'] ?? null;
        $ids = $limits->accountIds($user);
        $id = $holder ?? $user->id;
        $role = $user->role === 'admin' ? 'admin' : ($id === $user->id ? 'owner' : 'member');

        return new self($id, $user, array_values(array_unique(array_merge([$user->id, $id], $ids))), $role);
    }

    public static function ofId(mixed $userId): ?self
    {
        $user = $userId ? User::query()->find((int) $userId) : null;

        return $user ? self::of($user) : null;
    }

    public function can(string $permission): bool
    {
        if (! in_array($permission, self::PERMISSIONS, true)) {
            return false;
        }

        return $this->role !== 'member' || ! in_array($permission, self::MEMBER_DENIED, true);
    }

    public function authorize(string $permission): void
    {
        if (! $this->can($permission)) {
            throw new WorkspaceDenied($permission);
        }
    }

    public function hasMember(int $userId): bool
    {
        return in_array($userId, $this->memberIds, true);
    }
}
