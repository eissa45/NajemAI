<?php

namespace App\Console\Commands;

use App\Http\Controllers\Api\V1\AuthController;
use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Str;

/**
 * Creates or updates an administrator with a password, for a @najemai.ae address only.
 * The password is asked for on the terminal and never echoed or logged.
 */
class MakeAdmin extends Command
{
    protected $signature = 'najem:admin {email} {--name=}';

    protected $description = 'Create or update a Najem administrator (@najemai.ae addresses only)';

    public function handle(): int
    {
        $email = Str::lower(trim((string) $this->argument('email')));
        if (! filter_var($email, FILTER_VALIDATE_EMAIL) || ! AuthController::isAdminEmail($email)) {
            $this->error('Administrators must use an @najemai.ae address.');

            return self::FAILURE;
        }

        $password = (string) $this->secret('Password (at least 12 characters)');
        if (Str::length($password) < 12) {
            $this->error('The password is shorter than 12 characters.');

            return self::FAILURE;
        }

        $user = User::query()->firstOrNew(['email' => $email]);
        $user->name = $this->option('name') ?: ($user->name ?: Str::before($email, '@'));
        $user->password = $password;
        $user->forceFill(['role' => 'admin', 'email_verified_at' => $user->email_verified_at ?? now()])->save();

        $this->info("Administrator ready: $email");

        return self::SUCCESS;
    }
}
