<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Guards /api/v1. The Next.js BFF holds the token server-side and sends it as a
 * bearer token; browsers never call this API directly.
 *
 * Without a configured token the API is open only in the local and testing
 * environments, so a deploy that forgets the secret fails closed.
 */
class EnsureOrchestratorToken
{
    public function handle(Request $request, Closure $next): Response
    {
        $expected = (string) config('najem_orchestrator.api_token');

        if ($expected === '') {
            if (app()->environment(['local', 'testing'])) {
                return $next($request);
            }

            return response()->json(['message' => 'الخدمة غير مفعّلة حالياً.'], 503);
        }

        if (! hash_equals($expected, (string) $request->bearerToken())) {
            return response()->json(['message' => 'غير مصرّح.'], 401);
        }

        return $next($request);
    }
}
