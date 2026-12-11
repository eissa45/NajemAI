<?php

namespace App\Services;

use App\Models\AutomationWorkflow;
use App\Models\MemoryFile;
use App\Models\NajemPlan;
use App\Models\PurchaseInvoice;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * What an account may use under its plan. An account with no paid plan in force is on the
 * free trial tier; administrators are not limited. The numbers live in
 * config('najem_orchestrator.plan_limits'), keyed by plan slug, and match the features each
 * plan advertises.
 *
 * A plan covers a number of users ("seats"). Its holder adds the others by email
 * (najem_team_members); they work under the holder's plan, and the plan's limits are counted
 * across the whole team. A member with a paid plan of their own uses their own plan.
 *
 * An administrator can lift a plan's limits for one account (users.najem_limits_lifted), for
 * example a testing account: its plan then has no ceiling on workflows, invoices, files or
 * users, for the holder and the team alike. What the plan includes (legal, WhatsApp) and the
 * day it runs out are unchanged, and it does nothing for an account with no plan in force.
 *
 * Memory files are kept under the plan's holder, so a team shares one set. A plan that does
 * not include them (a limit of 0) keeps none, and Najem does not read any for that account.
 *
 * Every check takes the account id the BFF sent. A request with no account id is not limited:
 * only the BFF holds the API token, and it always sends the signed-in account.
 */
final class PlanLimits
{
    public const TRIAL = 'trial';

    public const TEAM_TABLE = 'najem_team_members';

    /** Users a plan with lifted limits covers: enough never to be reached. */
    private const LIFTED_SEATS = 100000;

    /** @return array{tier: string, tier_name: string, unlimited: bool, workflows: ?int, invoices: ?int, seats: ?int, legal: bool, whatsapp: bool} */
    public function for(?User $user): array
    {
        return $this->resolve($user)['limits'];
    }

    /**
     * The accounts that share records with this one: the plan holder and the team members its
     * seats cover, or the account alone. Empty for a request without an account.
     *
     * @return list<int>
     */
    public function accountIds(?User $user): array
    {
        return $this->resolve($user)['ids'];
    }

    public function userOf(mixed $id): ?User
    {
        return $id ? User::query()->find((int) $id) : null;
    }

    /** An Arabic refusal when the account may not save another workflow, or null. */
    public function workflowRefusal(?User $user): ?string
    {
        $scope = $this->resolve($user);
        $limit = $scope['limits']['workflows'];
        if ($limit === null || $this->workflowsUsed($scope['ids']) < $limit) {
            return null;
        }

        return sprintf(
            'بلغت حد مسارات الأتمتة المحفوظة في %s (%d). احذف مساراً من الإعدادات أو اختر باقة أعلى.',
            $this->tierPhrase($scope['limits']), $limit,
        );
    }

    /** An Arabic refusal when the account has used this month's invoices, or null. */
    public function invoiceRefusal(?User $user): ?string
    {
        $scope = $this->resolve($user);
        $limit = $scope['limits']['invoices'];
        if ($limit === null || $this->invoicesUsed($scope['ids']) < $limit) {
            return null;
        }

        return sprintf(
            'بلغت حد فواتير الشراء لهذا الشهر في %s (%d). يتجدد الحد أول الشهر القادم، أو اختر باقة أعلى.',
            $this->tierPhrase($scope['limits']), $limit,
        );
    }

    /** An Arabic refusal when the plan does not include legal questions with the organisation's memory, or null. */
    public function legalRefusal(?User $user): ?string
    {
        return $this->for($user)['legal']
            ? null
            : 'الأسئلة القانونية مع ذاكرة المنشأة متاحة من باقة الأعمال فأعلى. اختر الباقة من الإعدادات.';
    }

    /**
     * Whose memory files the account works with, and how many the plan lets it keep. A null
     * owner is the administrators' own set; a null limit is no limit.
     *
     * @return array{owner: ?int, limit: ?int, included: bool}
     */
    public function memory(?User $user): array
    {
        $scope = $this->resolve($user);
        $limit = $scope['limits']['files'];

        return ['owner' => $scope['holder']?->id, 'limit' => $limit, 'included' => $limit === null || $limit > 0];
    }

    /** An Arabic refusal when the account may not keep another memory file, or null. */
    public function fileRefusal(?User $user): ?string
    {
        $scope = $this->resolve($user);
        $limit = $scope['limits']['files'];
        if ($limit === null) {
            return null;
        }
        if ($limit === 0) {
            return 'ملفات المنشأة وذاكرتها متاحة من باقة الأعمال فأعلى. اختر الباقة من الإعدادات.';
        }
        if ($this->filesUsed($scope['holder']?->id) < $limit) {
            return null;
        }

        return sprintf(
            'بلغت حد ملفات المنشأة في %s (%d). احذف ملفاً قديماً أو اختر باقة أعلى.',
            $this->tierPhrase($scope['limits']), $limit,
        );
    }

    /** Memory files kept under the owner; null counts the administrators' own. */
    public function filesUsed(?int $owner): int
    {
        return MemoryFile::query()->where('user_id', $owner)->count();
    }

    public function whatsappAllowed(?User $user): bool
    {
        return $this->for($user)['whatsapp'];
    }

    /** What the account page shows: the tier, and what has been used against each limit. */
    public function usage(User $user): array
    {
        $scope = $this->resolve($user);
        $limits = $scope['limits'];

        return [
            'tier' => $limits['tier'],
            'tier_name' => $limits['tier_name'],
            'unlimited' => $limits['unlimited'],
            'workflows' => ['used' => $this->workflowsUsed($scope['ids']), 'limit' => $limits['workflows']],
            'invoices' => ['used' => $this->invoicesUsed($scope['ids']), 'limit' => $limits['invoices']],
            'seats' => ['used' => 1 + $this->memberCount($scope['holder'] ?? $user), 'limit' => $limits['seats']],
            'files' => ['used' => $this->filesUsed($scope['holder']?->id), 'limit' => $limits['files']],
            'legal' => $limits['legal'],
            'whatsapp' => $limits['whatsapp'],
            // Set when the account works under someone else's plan.
            'team_owner' => $scope['holder'] && $scope['holder']->id !== $user->id ? $scope['holder']->name : null,
        ];
    }

    /** How many users the account's own paid plan covers, itself included. */
    public function ownSeats(User $user): int
    {
        $plan = $this->activePlan($user);

        return $plan ? $this->seats($user, $plan) : (int) (config('najem_orchestrator.plan_limits.'.self::TRIAL.'.seats') ?? 1);
    }

    /** The plan holder the account works under through a team, or null. */
    public function teamHolder(User $user): ?User
    {
        $holder = $this->resolve($user)['holder'];

        return $holder && $holder->id !== $user->id ? $holder : null;
    }

    /**
     * The limits that apply to the account, whose plan they come from, and the accounts whose
     * usage is counted together against them.
     *
     * @return array{limits: array<string, mixed>, holder: ?User, ids: list<int>}
     */
    private function resolve(?User $user): array
    {
        if ($user === null || $user->role === 'admin') {
            return [
                'limits' => ['tier' => 'admin', 'tier_name' => 'مسؤول', 'unlimited' => true, 'workflows' => null, 'invoices' => null, 'seats' => null, 'files' => null, 'legal' => true, 'whatsapp' => true],
                'holder' => null,
                'ids' => $user ? [$user->id] : [],
            ];
        }

        $holder = $user;
        $plan = $this->activePlan($user);
        if ($plan === null && ($owner = $this->seatedUnder($user))) {
            [$holder, $plan] = $owner;
        }

        $tiers = config('najem_orchestrator.plan_limits');
        $limits = $tiers[$plan?->slug ?? self::TRIAL] ?? $tiers[self::TRIAL];
        $lifted = $plan !== null && $this->lifted($holder);
        $seats = $plan ? $this->seats($holder, $plan) : (int) ($limits['seats'] ?? 1);

        return [
            'limits' => [
                'tier' => $plan?->slug ?? self::TRIAL,
                'tier_name' => $plan?->name_ar ?? 'التجربة المجانية',
                'unlimited' => false,
                'workflows' => $lifted ? null : $limits['workflows'],
                'invoices' => $lifted ? null : $limits['invoices'],
                'seats' => $lifted ? null : $seats,
                'files' => $lifted ? null : (int) ($limits['files'] ?? 0),
                'legal' => (bool) $limits['legal'],
                'whatsapp' => (bool) $limits['whatsapp'],
            ],
            'holder' => $holder,
            'ids' => $plan ? $this->teamIds($holder, $seats) : [$user->id],
        ];
    }

    /**
     * The holder and plan the account works under as a team member, when the holder's plan is
     * in force, the member has accepted the invitation, and is within the seats it covers (the
     * earliest added come first).
     *
     * @return array{0: User, 1: NajemPlan}|null
     */
    private function seatedUnder(User $user): ?array
    {
        $row = DB::table(self::TEAM_TABLE)->where('email', Str::lower($user->email))->whereNotNull('accepted_at')->first();
        $owner = $row ? User::query()->find($row->owner_id) : null;
        $plan = $owner ? $this->activePlan($owner) : null;
        if ($plan === null) {
            return null;
        }

        $seats = $this->seats($owner, $plan);
        $ahead = DB::table(self::TEAM_TABLE)->where('owner_id', $owner->id)->where('id', '<', $row->id)->count();

        return $ahead < $seats - 1 ? [$owner, $plan] : null;
    }

    /**
     * The holder and the members within the plan's seats who have signed up and accepted.
     *
     * @return list<int>
     */
    private function teamIds(User $holder, int $seats): array
    {
        $emails = DB::table(self::TEAM_TABLE)->where('owner_id', $holder->id)->orderBy('id')->limit(max(0, $seats - 1))->get(['email', 'accepted_at'])
            ->whereNotNull('accepted_at')->pluck('email')->all();
        $members = $emails === [] ? [] : User::query()->whereIn(DB::raw('lower(email)'), $emails)->pluck('id')->all();

        return array_values(array_unique(array_merge([$holder->id], array_map('intval', $members))));
    }

    private function memberCount(User $holder): int
    {
        return DB::table(self::TEAM_TABLE)->where('owner_id', $holder->id)->count();
    }

    /** Whether an administrator lifted the plan's limits for this holder. */
    private function lifted(User $holder): bool
    {
        return (bool) ($holder->najem_limits_lifted ?? false);
    }

    /** How many users the holder's plan covers, the holder included. */
    private function seats(User $holder, NajemPlan $plan): int
    {
        return $this->lifted($holder)
            ? self::LIFTED_SEATS
            : (int) (config("najem_orchestrator.plan_limits.{$plan->slug}.seats") ?? 1);
    }

    private function activePlan(User $user): ?NajemPlan
    {
        $until = $user->najem_plan_until ? substr((string) $user->najem_plan_until, 0, 10) : null;
        if (! $user->najem_plan_id || $until === null || $until < now()->toDateString()) {
            return null;
        }

        return NajemPlan::query()->find($user->najem_plan_id);
    }

    /** @param list<int> $ids */
    private function workflowsUsed(array $ids): int
    {
        return $ids === [] ? 0 : AutomationWorkflow::query()->whereIn('user_id', $ids)->count();
    }

    /**
     * Invoices the accounts submitted since the first of this month.
     *
     * @param  list<int>  $ids
     */
    private function invoicesUsed(array $ids): int
    {
        return $ids === [] ? 0 : PurchaseInvoice::withTrashed()->whereIn('user_id', $ids)->where('created_at', '>=', now()->startOfMonth())->count();
    }

    /** @param array{tier: string, tier_name: string} $limits */
    private function tierPhrase(array $limits): string
    {
        return $limits['tier'] === self::TRIAL ? 'التجربة المجانية' : 'باقة '.$limits['tier_name'];
    }
}
