<?php

namespace App\Services\Tools\Registry;

use App\Models\ToolCall;
use App\Services\Cost\CostScope;
use App\Services\Cost\PaidCallBlocked;
use App\Services\Tools\ToolInputError;
use App\Services\Workspace\WorkspaceDenied;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\RateLimiter;
use Throwable;

/**
 * Every tool of the workspace modules, and the one door they are called through. Before a tool
 * runs the registry checks, on the server: the permission in the caller's workspace, the cost
 * class against the current cost scope, and the per-minute limit. Each call is written to
 * tool_calls with its outcome, so agents' and automations' actions can be reviewed.
 *
 * Results are plain arrays. A refusal comes back as ['error' => code, 'message_ar' => ...] so a
 * model can read it and tell the person; it is never dressed up as a result.
 */
final class ToolRegistry
{
    /** @var array<string, ToolSpec>|null */
    private ?array $specs = null;

    /** @return array<string, ToolSpec> */
    public function all(): array
    {
        if ($this->specs === null) {
            $this->specs = [];
            foreach (config('najem_tools.modules', []) as $class) {
                foreach (app($class)->tools() as $spec) {
                    $this->specs[$spec->name] = $spec;
                }
            }
        }

        return $this->specs;
    }

    public function get(string $name): ?ToolSpec
    {
        return $this->all()[$name] ?? null;
    }

    /**
     * The tools this caller may use: permitted in the workspace, allowed by the cost scope, and
     * belonging to one of the requested roles.
     *
     * @return list<ToolSpec>
     */
    public function available(ToolContext $ctx): array
    {
        $paid = CostScope::current()->paidApiAllowed();

        return array_values(array_filter($this->all(), fn (ToolSpec $spec) => $ctx->workspace->can($spec->permission)
            && ($paid || $spec->cost !== 'api')
            && ($ctx->roles === null || array_intersect($ctx->roles, $spec->roles) !== [])
            && $this->engineReady($spec)));
    }

    /** A tool that needs an engine is offered only while that engine is set up and verified. */
    public function engineReady(ToolSpec $spec): bool
    {
        return match ($spec->requires) {
            null => true,
            'gpu' => ($health = app(\App\Services\Media\MediaService::class)->health()) !== null && in_array(true, $health['ready'] ?? [], true),
            default => app(\App\Services\Engines\Engines::class)->available($spec->requires),
        };
    }

    public function call(ToolContext $ctx, string $name, array $input): array
    {
        $spec = $this->get($name);
        if ($spec === null) {
            return ['error' => 'unknown_tool'];
        }
        $started = hrtime(true);
        $status = 'ok';
        $error = null;

        try {
            $ctx->workspace->authorize($spec->permission);
            if ($spec->cost === 'api') {
                CostScope::current()->assertPaidApiAllowed("tool $name");
            }
            $key = "tool:{$ctx->workspace->id}:$name";
            if (RateLimiter::tooManyAttempts($key, $spec->perMinute)) {
                $status = 'rate_limited';
                $output = ['error' => 'rate_limited', 'message_ar' => 'طلبات كثيرة لهذه الأداة في دقيقة واحدة. حاول بعد قليل.'];
            } else {
                RateLimiter::hit($key, 60);
                $output = ($spec->handler)($ctx, $input);
            }
        } catch (WorkspaceDenied) {
            $status = 'denied';
            $output = ['error' => 'not_permitted', 'message_ar' => 'ليست لديك صلاحية لهذا الإجراء في مساحة العمل.'];
        } catch (PaidCallBlocked $e) {
            $status = 'blocked_cost';
            $output = ['error' => 'blocked_cost', 'message_ar' => 'هذا المسار يعمل بلا رسوم API، فلم تُستدعَ الأداة المدفوعة.'];
            $error = $e->reason;
        } catch (ToolInputError $e) {
            $status = 'error';
            $output = ['error' => 'bad_input', 'message' => $e->getMessage()];
            $error = $e->getMessage();
        } catch (ToolRefusal $e) {
            $status = 'error';
            $output = ['error' => $e->kind, 'message_ar' => $e->getMessage()];
            $error = $e->kind;
        } catch (Throwable $e) {
            Log::error('tool.failed', ['tool' => $name, 'error' => $e->getMessage()]);
            $status = 'error';
            $output = ['error' => 'tool_failed', 'message_ar' => 'تعذّر تنفيذ الأداة. لم يُحفظ شيء.'];
            $error = class_basename($e);
        }

        ToolCall::query()->create([
            'workspace_id' => $ctx->workspace->id,
            'user_id' => $ctx->userId(),
            'tool' => $name,
            'source' => $ctx->source,
            'automation_id' => $ctx->automationId,
            'cost_class' => $spec->cost,
            'status' => $status,
            'input' => self::trim($input),
            'error' => $error ? mb_substr($error, 0, 190) : null,
            'duration_ms' => (int) ((hrtime(true) - $started) / 1_000_000),
        ]);

        return $output;
    }

    /** Long text inputs are kept short in the audit log. */
    private static function trim(array $input): array
    {
        array_walk_recursive($input, function (&$value) {
            if (is_string($value) && mb_strlen($value) > 300) {
                $value = mb_substr($value, 0, 300).'…';
            }
        });

        return $input;
    }
}
