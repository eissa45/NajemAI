<?php

namespace App\Services\Tools\Registry;

use Closure;

/**
 * One tool an agent, an automation or a screen may call.
 *
 * - permission: checked against the caller's workspace on the server before the call.
 * - execution:  "code" runs directly; "engine" sends work to a local engine (transcription,
 *               speech, image, video) and returns a job to follow; "llm" needs a language model.
 * - cost:       code | hosting | compute | api (see CostScope). "api" tools are refused in
 *               zero-budget automations.
 * - roles:      which functional agent roles offer the tool to the model.
 * - perMinute:  calls per workspace per minute.
 * - handler:    fn (ToolContext $ctx, array $input): array. Throw ToolInputError for bad input.
 */
final class ToolSpec
{
    public const EXECUTIONS = ['code', 'engine', 'llm'];

    public const ROLES = ['knowledge', 'projects', 'scheduling', 'meetings', 'voice', 'visual'];

    /**
     * @param  list<string>  $roles
     * @param  array<string, mixed>  $parameters  JSON Schema of the input
     * @param  array<string, mixed>  $output  short description of the result's fields
     */
    public function __construct(
        public readonly string $name,
        public readonly string $labelAr,
        public readonly string $labelEn,
        public readonly string $description,
        public readonly array $parameters,
        public readonly array $output,
        public readonly string $permission,
        public readonly string $execution,
        public readonly string $cost,
        public readonly array $roles,
        public readonly int $perMinute,
        public readonly Closure $handler,
        public readonly bool $writes = false,
        public readonly ?string $requires = null,
    ) {}

    /** What the language model is shown. */
    public function definition(): array
    {
        return ['name' => $this->name, 'description' => $this->description, 'parameters' => $this->parameters];
    }

    /** What screens and the tool catalogue show. */
    public function describe(): array
    {
        return [
            'name' => $this->name,
            'label_ar' => $this->labelAr,
            'label_en' => $this->labelEn,
            'description' => $this->description,
            'input' => $this->parameters,
            'output' => $this->output,
            'permission' => $this->permission,
            'execution' => $this->execution,
            'cost' => $this->cost,
            'roles' => $this->roles,
            'per_minute' => $this->perMinute,
            'writes' => $this->writes,
            'requires' => $this->requires,
        ];
    }
}
