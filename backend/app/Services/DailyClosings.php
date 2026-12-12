<?php

namespace App\Services;

use App\Models\BusinessBranch;
use App\Models\DailyClosing;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use InvalidArgumentException;

/**
 * «إقفال اليوم»: a business day's sales entered by hand from the till's end-of-day report, for an
 * account with no point of sale linked. Kept per account (its plan holder, so a team shares the
 * days), per branch and per day, and summed like the Foodics days, so the weekly report and the
 * VAT draft read either.
 *
 * Branches: an account that adds none keeps one closing a day (branch 0), as before. With
 * branches, each closes its own day. The plan holder enters and reads every branch; a team member
 * the holder made a branch's cashier enters and reads only their branches; any other team member
 * keeps the holder's view, as before branches existed.
 *
 * Figures: the total with VAT is the usual line on a Z report. Given the total alone, VAT is taken
 * at the standard 5% inside it; given VAT too, it is used as entered. Amounts are fils.
 */
class DailyClosings
{
    public const TIMEZONE = 'Asia/Dubai';

    /** InvalidArgumentException code: more than one branch and none was named. */
    public const BRANCH_NEEDED = 1;

    private const VAT_RATE = 5;

    private const OLDEST_DAYS = 400;

    public function __construct(private readonly PlanLimits $limits) {}

    /** The account a day belongs to: the plan holder for a team member, else the person. */
    public function accountOf(User $user): int
    {
        return ($this->limits->teamHolder($user) ?? $user)->id;
    }

    public function isHolder(User $user): bool
    {
        return $this->limits->teamHolder($user) === null;
    }

    public function hasAny(User $user): bool
    {
        return $this->scoped(DailyClosing::query()->where('account_id', $this->accountOf($user)), $user)->exists();
    }

    /** The account's branches still in use, oldest first. @return Collection<int, BusinessBranch> */
    public function branches(User $user): Collection
    {
        return BusinessBranch::query()->where('account_id', $this->accountOf($user))->whereNull('archived_at')->orderBy('id')->get();
    }

    /**
     * The branches this person may close and read: null for every branch (the holder, or a team
     * member who is no branch's cashier), else the ids of the branches they are cashier of.
     *
     * @return list<int>|null
     */
    public function allowedBranchIds(User $user): ?array
    {
        if ($this->isHolder($user)) {
            return null;
        }
        $ids = BusinessBranch::query()->where('account_id', $this->accountOf($user))->whereNull('archived_at')
            ->whereHas('cashiers', fn ($q) => $q->where('users.id', $user->id))->pluck('id')->map(fn ($id) => (int) $id)->all();

        return $ids === [] ? null : $ids;
    }

    /** The branches in use that this person may close, oldest first. @return Collection<int, BusinessBranch> */
    public function branchesFor(User $user): Collection
    {
        $allowed = $this->allowedBranchIds($user);

        return $this->branches($user)->filter(fn (BusinessBranch $b) => $allowed === null || in_array($b->id, $allowed, true))->values();
    }

    /**
     * The branch a closing goes to, from an id (the form) or a name (the chat): 0 when the account
     * has no branch, the only one the person may close when there is one, else the one named.
     *
     * @throws InvalidArgumentException with an Arabic message; code BRANCH_NEEDED when none was named
     */
    public function resolveBranch(User $user, ?int $branchId = null, ?string $branchName = null): int
    {
        $mine = $this->branchesFor($user);
        if ($this->branches($user)->isEmpty()) {
            if (($branchId ?? 0) !== 0 || filled($branchName)) {
                throw new InvalidArgumentException('لا توجد فروع في هذا الحساب.');
            }

            return 0;
        }
        if ($branchId !== null && $branchId !== 0) {
            $hit = $mine->firstWhere('id', $branchId);
        } elseif (filled($branchName)) {
            $wanted = $this->normal((string) $branchName);
            $hit = $mine->first(fn (BusinessBranch $b) => $this->normal($b->name) === $wanted)
                ?? $mine->first(fn (BusinessBranch $b) => str_contains($this->normal($b->name), $wanted) || str_contains($wanted, $this->normal($b->name)));
        } elseif ($mine->count() === 1) {
            $hit = $mine->first();
        } else {
            throw new InvalidArgumentException('اختر الفرع: '.$mine->pluck('name')->implode('، ').'.', self::BRANCH_NEEDED);
        }
        if ($hit === null) {
            throw new InvalidArgumentException('هذا الفرع غير موجود أو ليس من فروعك: '.$mine->pluck('name')->implode('، ').'.');
        }

        return $hit->id;
    }

    /**
     * Records (or replaces) one day of one branch. $figures in fils: total (with VAT) or net
     * (before VAT) is needed; vat, orders, cash, card and note are optional.
     *
     * @param  array{total?: int, net?: int, vat?: int, orders?: int, cash?: int, card?: int, note?: string}  $figures
     *
     * @throws InvalidArgumentException with an Arabic message for the person
     */
    public function record(User $by, CarbonImmutable $day, array $figures, int $branchId = 0): DailyClosing
    {
        $this->assertMayUse($by, $branchId);
        $today = CarbonImmutable::now(self::TIMEZONE)->startOfDay();
        $day = self::day($day);
        if ($day->gt($today)) {
            throw new InvalidArgumentException('لا يمكن إقفال يوم لم يأتِ بعد.');
        }
        if ($day->lt($today->subDays(self::OLDEST_DAYS))) {
            throw new InvalidArgumentException('هذا اليوم أقدم من أن يُدخل هنا.');
        }

        [$net, $vat, $total] = $this->split($figures);
        foreach (['cash', 'card'] as $key) {
            if (isset($figures[$key]) && $figures[$key] < 0) {
                throw new InvalidArgumentException('المبالغ لا تكون سالبة.');
            }
        }
        if (isset($figures['cash'], $figures['card']) && $figures['cash'] + $figures['card'] > $total + 100) {
            throw new InvalidArgumentException('النقد والبطاقات معاً أكثر من إجمالي اليوم. راجع الأرقام.');
        }

        // Matched by whereDate: SQLite keeps a date column with a time, so an equality on the plain
        // date would miss the stored row and a second save would break the unique key.
        $account = $this->accountOf($by);
        $row = $this->find($by, $day, $branchId)
            ?? new DailyClosing(['account_id' => $account, 'branch_id' => $branchId, 'business_date' => $day->toDateString()]);
        $row->fill([
            'orders' => isset($figures['orders']) ? max(0, (int) $figures['orders']) : null,
            'net_fils' => $net,
            'vat_fils' => $vat,
            'total_fils' => $total,
            'cash_fils' => $figures['cash'] ?? null,
            'card_fils' => $figures['card'] ?? null,
            'note' => isset($figures['note']) ? mb_substr(trim((string) $figures['note']), 0, 300) : null,
            'entered_by' => $by->id,
        ])->save();

        return $row;
    }

    /** Before VAT, VAT and total from what was entered. @return array{int, int, int} */
    public function split(array $figures): array
    {
        $total = $figures['total'] ?? null;
        $net = $figures['net'] ?? null;
        $vat = $figures['vat'] ?? null;
        if ($total === null && $net === null) {
            throw new InvalidArgumentException('أدخل إجمالي مبيعات اليوم شامل الضريبة.');
        }
        foreach ([$total, $net, $vat] as $amount) {
            if ($amount !== null && $amount < 0) {
                throw new InvalidArgumentException('المبالغ لا تكون سالبة.');
            }
        }
        // «5» in the VAT field is the rate with its % left off, not five dirhams: VAT is then worked
        // out at 5%, unless the day is so small that five dirhams really is about 5% of it.
        if ($vat === self::VAT_RATE * 100) {
            $guess = $total !== null
                ? intdiv($total * self::VAT_RATE * 2 + (100 + self::VAT_RATE), (100 + self::VAT_RATE) * 2)
                : intdiv($net * self::VAT_RATE + 50, 100);
            if ($vat * 2 < $guess) {
                $vat = null;
            }
        }
        if ($total !== null && $net !== null && $vat === null) {
            $vat = $total - $net;
        }
        if ($total !== null) {
            $vat ??= intdiv($total * self::VAT_RATE * 2 + (100 + self::VAT_RATE), (100 + self::VAT_RATE) * 2);
            $net ??= $total - $vat;
        } else {
            $vat ??= intdiv($net * self::VAT_RATE + 50, 100);
            $total = $net + $vat;
        }
        if ($net < 0 || $net + $vat !== $total) {
            throw new InvalidArgumentException('الأرقام لا تتطابق: الإجمالي يساوي المبيعات قبل الضريبة مع الضريبة.');
        }
        // A VAT figure far from 5% of the sales before VAT is a typing slip: most often the rate «5»
        // written in the amount field. The day is refused with what Najem would have worked out.
        $expected = intdiv($total * self::VAT_RATE * 2 + (100 + self::VAT_RATE), (100 + self::VAT_RATE) * 2);
        if ($total > 0 && ($vat * 2 < $expected || $vat > intdiv($net * self::VAT_RATE + 50, 100) + 100)) {
            $hint = $vat === self::VAT_RATE * 100 ? ' يبدو أنك كتبت النسبة 5% في خانة المبلغ.' : '';
            throw new InvalidArgumentException(sprintf(
                'الضريبة %s درهم لا تناسب مبيعات بـ%s درهم؛ ضريبة 5%% منها نحو %s درهم.%s اترك خانة الضريبة فارغة ليحسبها نجم، أو اكتب مبلغ الضريبة المطبوع في التقرير.',
                number_format($vat / 100, 2), number_format($total / 100, 2), number_format($expected / 100, 2), $hint,
            ));
        }

        return [$net, $vat, $total];
    }

    /** The branch's closing already saved for the day, or null. */
    public function find(User $user, CarbonImmutable $day, int $branchId = 0): ?DailyClosing
    {
        return DailyClosing::query()->where('account_id', $this->accountOf($user))->where('branch_id', $branchId)
            ->whereDate('business_date', self::day($day)->toDateString())->first();
    }

    /** @throws InvalidArgumentException when the person may not close that branch */
    public function forget(User $by, CarbonImmutable $day, int $branchId = 0): bool
    {
        $this->assertMayUse($by, $branchId);

        return DailyClosing::query()->where('account_id', $this->accountOf($by))->where('branch_id', $branchId)
            ->whereDate('business_date', self::day($day)->toDateString())->delete() > 0;
    }

    /**
     * Sums the days this person may read between two dates, in the same shape as the Foodics
     * summary, with a per-branch breakdown when the account has branches. A day is missing when it
     * is before today and has no closing: per branch in use (from the day it was added), or for
     * the account when it has no branch.
     *
     * @return array{orders: int, net_fils: int, vat_fils: int, total_fils: int, cash_fils: int, card_fils: int, days: int, missing_days: int, missing: list<string>, branches: list<array<string, mixed>>}
     */
    public function summary(User $user, CarbonImmutable $from, CarbonImmutable $to, ?CarbonImmutable $today = null): array
    {
        // Calendar days in UAE time, whatever zone the dates came in.
        $today = self::day($today ?? CarbonImmutable::now(self::TIMEZONE));
        [$from, $to] = [self::day($from), self::day($to)];
        $rows = $this->scoped(DailyClosing::query()->where('account_id', $this->accountOf($user)), $user)
            ->whereDate('business_date', '>=', $from->toDateString())
            ->whereDate('business_date', '<=', $to->toDateString())
            ->get();
        $last = $to->min($today->subDay());
        $open = fn (Collection $branchRows, CarbonImmutable $start) => $this->openDays($branchRows, $start->max($from), $last);

        $inUse = $this->branchesFor($user);
        $named = BusinessBranch::query()->where('account_id', $this->accountOf($user))->get()->keyBy('id');
        $breakdown = [];
        $missing = [];
        if ($named->isEmpty()) {
            $missing = $open($rows, $from);
        } else {
            $ids = $rows->pluck('branch_id')->map(fn ($id) => (int) $id)->merge($inUse->pluck('id'))->unique()->sort()->values();
            foreach ($ids as $id) {
                $branchRows = $rows->where('branch_id', $id);
                $branch = $named->get($id);
                $name = $branch === null ? 'بلا فرع' : $branch->name.($branch->archived_at ? ' (مؤرشف)' : '');
                $gaps = $branch !== null && $branch->archived_at === null
                    ? $open($branchRows, self::day(CarbonImmutable::parse($branch->created_at)->setTimezone(self::TIMEZONE)))
                    : [];
                foreach ($gaps as $date) {
                    $missing[] = $date.' ('.$branch->name.')';
                }
                $breakdown[] = [
                    'branch_id' => $id,
                    'name' => $name,
                    'orders' => (int) $branchRows->sum('orders'),
                    'net_fils' => (int) $branchRows->sum('net_fils'),
                    'vat_fils' => (int) $branchRows->sum('vat_fils'),
                    'total_fils' => (int) $branchRows->sum('total_fils'),
                    'days' => $branchRows->count(),
                    'missing' => $gaps,
                ];
            }
        }

        return [
            'orders' => (int) $rows->sum('orders'),
            'net_fils' => (int) $rows->sum('net_fils'),
            'vat_fils' => (int) $rows->sum('vat_fils'),
            'total_fils' => (int) $rows->sum('total_fils'),
            'cash_fils' => (int) $rows->sum('cash_fils'),
            'card_fils' => (int) $rows->sum('card_fils'),
            'days' => $rows->count(),
            'missing_days' => count($missing),
            'missing' => $missing,
            'branches' => $breakdown,
        ];
    }

    /** The latest days this person may read, newest first, for the account page. @return list<array<string, mixed>> */
    public function recent(User $user, int $days = 14): array
    {
        $names = BusinessBranch::query()->where('account_id', $this->accountOf($user))->pluck('name', 'id');

        return $this->scoped(DailyClosing::query()->where('account_id', $this->accountOf($user)), $user)
            ->orderByDesc('business_date')->orderBy('branch_id')->limit($days)->get()
            ->map(fn (DailyClosing $r) => [
                'date' => $r->business_date->toDateString(),
                'branch_id' => $r->branch_id,
                'branch' => $r->branch_id ? ($names[$r->branch_id] ?? null) : null,
                'orders' => $r->orders,
                'net' => $r->net_fils / 100,
                'vat' => $r->vat_fils / 100,
                'total' => $r->total_fils / 100,
                'cash' => $r->cash_fils === null ? null : $r->cash_fils / 100,
                'card' => $r->card_fils === null ? null : $r->card_fils / 100,
                'note' => $r->note,
            ])->all();
    }

    /** @throws InvalidArgumentException when the person may not close that branch */
    private function assertMayUse(User $user, int $branchId): void
    {
        $allowed = $this->allowedBranchIds($user);
        if ($allowed !== null && ! in_array($branchId, $allowed, true)) {
            throw new InvalidArgumentException('هذا الفرع ليس من الفروع المسندة إليك.');
        }
        if ($branchId !== 0 && ! BusinessBranch::query()->whereKey($branchId)->where('account_id', $this->accountOf($user))->whereNull('archived_at')->exists()) {
            throw new InvalidArgumentException('هذا الفرع غير موجود.');
        }
    }

    /** Limits a closings query to the branches the person may read. */
    private function scoped($query, User $user)
    {
        $allowed = $this->allowedBranchIds($user);

        return $allowed === null ? $query : $query->whereIn('branch_id', $allowed);
    }

    /** Days from $start to $last with no row. @return list<string> */
    private function openDays(Collection $rows, CarbonImmutable $start, CarbonImmutable $last): array
    {
        $entered = $rows->map(fn (DailyClosing $r) => $r->business_date->toDateString())->all();
        $open = [];
        for ($day = $start; $day->lte($last); $day = $day->addDay()) {
            if (! in_array($day->toDateString(), $entered, true)) {
                $open[] = $day->toDateString();
            }
        }

        return $open;
    }

    private function normal(string $name): string
    {
        return mb_strtolower(trim(preg_replace('/\s+/u', ' ', str_replace(['أ', 'إ', 'آ', 'ة'], ['ا', 'ا', 'ا', 'ه'], $name)) ?? $name));
    }

    /** The calendar day of $date, as midnight in UAE time. */
    private static function day(CarbonImmutable $date): CarbonImmutable
    {
        return CarbonImmutable::parse($date->toDateString(), self::TIMEZONE);
    }
}
