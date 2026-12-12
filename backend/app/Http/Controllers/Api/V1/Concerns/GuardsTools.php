<?php

namespace App\Http\Controllers\Api\V1\Concerns;

use App\Services\Tools\Registry\ToolRefusal;
use App\Services\Tools\ToolInputError;
use App\Services\Workspace\WorkspaceDenied;
use Illuminate\Http\JsonResponse;

/** Turns the workspace services' refusals into JSON with the matching status and an Arabic message. */
trait GuardsTools
{
    protected function guard(callable $work): JsonResponse
    {
        try {
            return $work();
        } catch (ToolRefusal $e) {
            return response()->json(['message' => $e->getMessage(), 'code' => $e->kind], match ($e->kind) {
                'not_found' => 404, 'not_permitted' => 403, 'version_conflict', 'slot_taken', 'blocked', 'cycle' => 409, 'engine_not_ready' => 503, 'licence_not_cleared' => 403, 'too_large' => 413, default => 422,
            });
        } catch (WorkspaceDenied) {
            return response()->json(['message' => 'ليست لديك صلاحية لهذا الإجراء.', 'code' => 'not_permitted'], 403);
        } catch (ToolInputError $e) {
            return response()->json(['message' => 'المدخلات غير صالحة: '.$e->getMessage(), 'code' => 'bad_input'], 422);
        }
    }
}
