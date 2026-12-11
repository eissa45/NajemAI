<?php

namespace App\Http\Controllers\Api\V1\Concerns;

use App\Services\Workspace\Workspace;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\HttpException;

/** The signed-in person's workspace, from the user_id the BFF adds after checking the session. */
trait WorkspaceActor
{
    protected function workspace(Request $request, ?string $permission = null): Workspace
    {
        $request->validate(['user_id' => ['required', 'integer', 'min:1']]);
        $workspace = Workspace::ofId($request->input('user_id'));
        if ($workspace === null) {
            throw new HttpException(401, 'unknown user');
        }
        if ($permission !== null && ! $workspace->can($permission)) {
            throw new HttpException(403, 'ليست لديك صلاحية لهذا الإجراء.');
        }

        return $workspace;
    }
}
