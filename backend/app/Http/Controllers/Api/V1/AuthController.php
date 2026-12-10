<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

/**
 * Accounts. Reached only through the Next.js BFF (orchestrator token), which keeps the
 * session cookie. Three ways in: email and password, a new account, or Google.
 *
 * Administrators are @najemai.ae accounts only. They come in through Google, where Google
 * vouches for the address and the Workspace domain, or through a password account created on
 * the server with `php artisan najem:admin`. Public sign-up never creates one.
 */
class AuthController extends Controller
{
    public const ADMIN_DOMAIN = 'najemai.ae';

    public static function isAdminEmail(string $email): bool
    {
        return Str::endsWith(Str::lower(trim($email)), '@'.self::ADMIN_DOMAIN);
    }

    public function register(Request $request): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'email:rfc', 'max:190'],
            'password' => ['required', 'string', 'min:10', 'max:200'],
        ], [
            'password.min' => 'كلمة المرور 10 أحرف على الأقل.',
            'email.email' => 'اكتب بريداً إلكترونياً صحيحاً.',
        ]);
        $email = Str::lower(trim($data['email']));

        if (self::isAdminEmail($email)) {
            return response()->json(['message' => 'حسابات najemai.ae تدخل عبر Google أو يضيفها المسؤول.'], 422);
        }
        if (User::query()->where('email', $email)->exists()) {
            return response()->json(['message' => 'هذا البريد مسجّل. سجّل الدخول بدلاً من ذلك.'], 409);
        }

        $user = User::query()->create(['name' => trim($data['name']), 'email' => $email, 'password' => $data['password']]);
        // The role is left at the table's default ("user" here, "member" in the staging app).
        $user->forceFill(['last_login_at' => now()])->save();

        return response()->json(['user' => $this->payload($user)], 201);
    }

    public function login(Request $request): JsonResponse
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'max:190'],
            'password' => ['required', 'string', 'max:200'],
        ]);
        $user = User::query()->where('email', Str::lower(trim($data['email'])))->first();

        // Same answer whether the email is unknown or the password is wrong.
        if (! $user || ! $user->password || ! Hash::check($data['password'], $user->password)) {
            return response()->json(['message' => 'البريد أو كلمة المرور غير صحيحة.'], 401);
        }

        $user->forceFill(['last_login_at' => now()])->save();

        return response()->json(['user' => $this->payload($user)]);
    }

    /**
     * Google sign-in. The BFF has already exchanged the code with Google over TLS and checked
     * the ID token's issuer, audience and expiry; this records the account.
     */
    public function google(Request $request): JsonResponse
    {
        $data = $request->validate([
            'sub' => ['required', 'string', 'max:64'],
            'email' => ['required', 'email:rfc', 'max:190'],
            'email_verified' => ['required', 'boolean'],
            'name' => ['nullable', 'string', 'max:120'],
            'hd' => ['nullable', 'string', 'max:120'],
        ]);
        if (! $data['email_verified']) {
            return response()->json(['message' => 'بريد Google غير موثّق.'], 422);
        }
        $email = Str::lower(trim($data['email']));
        // Admin only when Google says the account belongs to the najemai.ae Workspace.
        $admin = self::isAdminEmail($email) && Str::lower((string) ($data['hd'] ?? '')) === self::ADMIN_DOMAIN;

        $user = User::query()->where('google_sub', $data['sub'])->first()
            ?? User::query()->where('email', $email)->first()
            // A Google-only account gets a random password nobody knows, so the column never
            // has to be NULL; it can still set a real one later.
            ?? new User(['email' => $email, 'name' => $data['name'] ?: Str::before($email, '@'), 'password' => Str::random(64)]);

        // Public sign-up does not check the address, so a password set before Google vouched for
        // it may be someone else's: it stops working once the address's owner signs in.
        if ($user->exists && $user->google_sub === null && $user->email_verified_at === null) {
            $user->password = Str::random(64);
        }

        $user->forceFill([
            'google_sub' => $data['sub'],
            'email' => $email,
            'email_verified_at' => $user->email_verified_at ?? now(),
            'last_login_at' => now(),
        ]);
        // Promote only; never demote a role the host app gave this account.
        if ($admin) {
            $user->role = 'admin';
        }
        if (! $user->name) {
            $user->name = $data['name'] ?: Str::before($email, '@');
        }
        $user->save();

        return response()->json(['user' => $this->payload($user)]);
    }

    private function payload(User $user): array
    {
        $role = $user->role === 'admin' && self::isAdminEmail($user->email) ? 'admin' : 'user';

        return ['id' => $user->id, 'name' => $user->name, 'email' => $user->email, 'role' => $role];
    }
}
