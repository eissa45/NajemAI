<?php

namespace App\Services\Payroll;

use App\Models\User;
use App\Services\PlanLimits;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Who may see an organisation's payroll. Payroll belongs to the plan holder, the account
 * owner, who always has it. A team member working under the holder's plan has it only when the
 * holder gave them the payroll task (najem_team_members.payroll); they then work on the
 * holder's payroll, not one of their own. Anyone else gets no payroll at all: the pages, the
 * API, the WPS file and Najem Bot's payroll summary all ask here.
 */
final class PayrollAccess
{
    public const REFUSAL = 'خدمة الرواتب خاصة بصاحب الحساب. إن احتجت إليها فاطلب منه أن يمنحك مهمة الرواتب من قسم المستخدمين في الإعدادات.';

    public function __construct(private readonly PlanLimits $limits) {}

    /** The account whose payroll this person works on, or null when they may not see payroll. */
    public function payrollOwner(?User $user): ?User
    {
        if ($user === null) {
            return null;
        }
        $holder = $this->limits->teamHolder($user);
        if ($holder === null) {
            return $user;
        }

        return $this->granted($holder, $user) ? $holder : null;
    }

    public function payrollOwnerId(?int $userId): ?int
    {
        return $userId ? $this->payrollOwner(User::query()->find($userId))?->id : null;
    }

    private function granted(User $holder, User $member): bool
    {
        return DB::table(PlanLimits::TEAM_TABLE)
            ->where('owner_id', $holder->id)
            ->where('email', Str::lower($member->email))
            ->whereNotNull('accepted_at')
            ->where('payroll', true)
            ->exists();
    }
}
