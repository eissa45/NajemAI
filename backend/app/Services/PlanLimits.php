<?php

namespace App\Services;

use App\Models\AutomationWorkflow;
use App\Models\NajemPlan;
use App\Models\PurchaseInvoice;
use App\Models\User;

/**
 * What an account may use under its plan. An account with no paid plan in force is on the
 * free trial tier; administrators are not limited. The numbers live in
 * config('najem_orchestrator.plan_limits'), keyed by plan slug, and match the features each
 * plan advertises.
 *
 * Every check takes the account id the BFF sent. A request with no account id is not limited:
 * only the BFF holds the API token, and it always sends the signed-in account.
 */
final class PlanLimits
{
    public const TRIAL = 'trial';

    /** @return array{tier: string, tier_name: string, unlimited: bool, workflows: ?int, invoices: ?int, legal: bool, whatsapp: bool} */
    public function for(?User $user): array
    {
        if ($user === null || $user->role === 'admin') {
            return ['tier' => 'admin', 'tier_name' => 'مسؤول', 'unlimited' => true, 'workflows' => null, 'invoices' => null, 'legal' => true, 'whatsapp' => true];
        }

        $plan = $this->activePlan($user);
        $tiers = config('najem_orchestrator.plan_limits');
        $limits = $tiers[$plan?->slug ?? self::TRIAL] ?? $tiers[self::TRIAL];

        return [
            'tier' => $plan?->slug ?? self::TRIAL,
            'tier_name' => $plan?->name_ar ?? 'التجربة المجانية',
            'unlimited' => false,
            'workflows' => $limits['workflows'],
            'invoices' => $limits['invoices'],
            'legal' => (bool) $limits['legal'],
            'whatsapp' => (bool) $limits['whatsapp'],
        ];
    }

    public function userOf(mixed $id): ?User
    {
        return $id ? User::query()->find((int) $id) : null;
    }

    /** An Arabic refusal when the account may not save another workflow, or null. */
    public function workflowRefusal(?User $user): ?string
    {
        $limits = $this->for($user);
        if ($limits['workflows'] === null || $this->workflowsUsed($user) < $limits['workflows']) {
            return null;
        }

        return sprintf(
            'بلغت حد مسارات الأتمتة المحفوظة في %s (%d). احذف مساراً من الإعدادات أو اختر باقة أعلى.',
            $this->tierPhrase($limits), $limits['workflows'],
        );
    }

    /** An Arabic refusal when the account has used this month's invoices, or null. */
    public function invoiceRefusal(?User $user): ?string
    {
        $limits = $this->for($user);
        if ($limits['invoices'] === null || $this->invoicesUsed($user) < $limits['invoices']) {
            return null;
        }

        return sprintf(
            'بلغت حد فواتير الشراء لهذا الشهر في %s (%d). يتجدد الحد أول الشهر القادم، أو اختر باقة أعلى.',
            $this->tierPhrase($limits), $limits['invoices'],
        );
    }

    /** An Arabic refusal when the plan does not include the local legal model, or null. */
    public function legalRefusal(?User $user): ?string
    {
        return $this->for($user)['legal']
            ? null
            : 'السياق القانوني على النموذج المحلي متاح من باقة الأعمال فأعلى. اختر الباقة من الإعدادات.';
    }

    public function whatsappAllowed(?User $user): bool
    {
        return $this->for($user)['whatsapp'];
    }

    /** What the account page shows: the tier, and what has been used against each limit. */
    public function usage(User $user): array
    {
        $limits = $this->for($user);

        return [
            'tier' => $limits['tier'],
            'tier_name' => $limits['tier_name'],
            'unlimited' => $limits['unlimited'],
            'workflows' => ['used' => $this->workflowsUsed($user), 'limit' => $limits['workflows']],
            'invoices' => ['used' => $this->invoicesUsed($user), 'limit' => $limits['invoices']],
            'legal' => $limits['legal'],
            'whatsapp' => $limits['whatsapp'],
        ];
    }

    private function activePlan(User $user): ?NajemPlan
    {
        $until = $user->najem_plan_until ? substr((string) $user->najem_plan_until, 0, 10) : null;
        if (! $user->najem_plan_id || $until === null || $until < now()->toDateString()) {
            return null;
        }

        return NajemPlan::query()->find($user->najem_plan_id);
    }

    private function workflowsUsed(?User $user): int
    {
        return $user ? AutomationWorkflow::query()->where('user_id', $user->id)->count() : 0;
    }

    /** Invoices the account submitted since the first of this month. */
    private function invoicesUsed(?User $user): int
    {
        return $user
            ? PurchaseInvoice::query()->where('user_id', $user->id)->where('created_at', '>=', now()->startOfMonth())->count()
            : 0;
    }

    /** @param array{tier: string, tier_name: string} $limits */
    private function tierPhrase(array $limits): string
    {
        return $limits['tier'] === self::TRIAL ? 'التجربة المجانية' : 'باقة '.$limits['tier_name'];
    }
}
