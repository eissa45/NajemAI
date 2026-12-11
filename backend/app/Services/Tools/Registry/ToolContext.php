<?php

namespace App\Services\Tools\Registry;

use App\Services\Workspace\Workspace;

/**
 * Who is calling a tool and from where. Every call carries the person and their workspace; the
 * registry checks the permission against them, never against anything the model sent.
 */
final class ToolContext
{
    public const SOURCES = ['screen', 'chat', 'automation', 'api'];

    /** @param list<string>|null $roles  null offers every role's tools */
    public function __construct(
        public readonly Workspace $workspace,
        public readonly string $source,
        public readonly ?array $roles = null,
        public readonly ?int $automationId = null,
    ) {}

    public static function screen(Workspace $workspace): self
    {
        return new self($workspace, 'screen');
    }

    public function userId(): int
    {
        return $this->workspace->user->id;
    }
}
