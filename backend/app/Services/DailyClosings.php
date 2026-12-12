<?php

namespace App\Services;

use App\Models\DailyClosing;
use App\Models\User;
use Carbon\CarbonImmutable;
use InvalidArgumentException;

/**
 * «إقفال اليوم»: a business day's sales entered by hand from the till's end-of-day report, for an
 * account with no point of sale linked. Kept once per account (its plan holder, so a team shares
 * one day) and summed like the Foodics days, so the weekly report and the VAT draft read either.
 *
 * Figures: the total with VAT is the usual line on a Z report. Given the total alone, VAT is taken
 * at the standard 5% inside it; given VAT too, it is used as entered. Amounts are fils.
 */
class DailyClosings
{
    public const TIMEZONE = 'Asia/Dubai';

    private const VAT_RATE = 5;

    private const OLDEST_DAYS = 400;

    public function __construct(private readonly PlanLimits $limits) {}

    /** The account a day belongs to: the plan holder for a team member, else the person. */
    public function accountOf(User $user): int
    {
        return ($this->limits->teamHolder($user) ?? $user)->id;
    }

    public function hasAny(User $user): bool
    {
        return DailyClosing::query()->where('account_id', $this->accountOf($user))->exists();
    }

    /**
     * Records (or replaces) one day. $figures in fils: total (with VAT) or net (before VAT) is
     * needed; vat, orders, cash, card and note are optional.
     *
     * @param  array{total?: int, net?: int, vat?: int, orders?: int, cash?: int, card?: int, note?: string}  $figures
     *
     * @throws InvalidArgumentException with an Arabic message for the person
     */
    public function record(User $by, CarbonImmutable $day, array $figures): DailyClosing
    {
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
        $row = DailyClosing::query()->where('account_id', $account)->whereDate('business_date', $day->toDateString())->first()
            ?? new DailyClosing(['account_id' => $account, 'business_date' => $day->toDateString()]);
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

        return [$net, $vat, $total];
    }

    /** The day's closing already saved for the account, or null. */
    public function find(User $user, CarbonImmutable $day): ?DailyClosing
    {
        return DailyClosing::query()->where('account_id', $this->accountOf($user))
            ->whereDate('business_date', self::day($day)->toDateString())->first();
    }

    public function forget(User $by, CarbonImmutable $day): bool
    {
        return DailyClosing::query()->where('account_id', $this->accountOf($by))
            ->whereDate('business_date', $day->toDateString())->delete() > 0;
    }

    /**
     * Sums the days entered between two dates, in the same shape as the Foodics summary.
     * missing_days counts the days up to yesterday with no closing entered.
     *
     * @return array{orders: int, net_fils: int, vat_fils: int, total_fils: int, cash_fils: int, card_fils: int, days: int, missing_days: int, missing: list<string>}
     */
    public function summary(User $user, CarbonImmutable $from, CarbonImmutable $to, ?CarbonImmutable $today = null): array
    {
        // Calendar days in UAE time, whatever zone the dates came in.
        $today = self::day($today ?? CarbonImmutable::now(self::TIMEZONE));
        [$from, $to] = [self::day($from), self::day($to)];
        $rows = DailyClosing::query()->where('account_id', $this->accountOf($user))
            ->whereDate('business_date', '>=', $from->toDateString())
            ->whereDate('business_date', '<=', $to->toDateString())
            ->get();
        $entered = $rows->map(fn (DailyClosing $r) => $r->business_date->toDateString())->all();

        $missing = [];
        $last = $to->min($today->subDay());
        for ($day = $from->startOfDay(); $day->lte($last); $day = $day->addDay()) {
            if (! in_array($day->toDateString(), $entered, true)) {
                $missing[] = $day->toDateString();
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
        ];
    }

    /** The calendar day of $date, as midnight in UAE time. */
    private static function day(CarbonImmutable $date): CarbonImmutable
    {
        return CarbonImmutable::parse($date->toDateString(), self::TIMEZONE);
    }

    /** The latest days entered, newest first, for the account page. @return list<array<string, mixed>> */
    public function recent(User $user, int $days = 14): array
    {
        return DailyClosing::query()->where('account_id', $this->accountOf($user))
            ->orderByDesc('business_date')->limit($days)->get()
            ->map(fn (DailyClosing $r) => [
                'date' => $r->business_date->toDateString(),
                'orders' => $r->orders,
                'net' => $r->net_fils / 100,
                'vat' => $r->vat_fils / 100,
                'total' => $r->total_fils / 100,
                'cash' => $r->cash_fils === null ? null : $r->cash_fils / 100,
                'card' => $r->card_fils === null ? null : $r->card_fils / 100,
                'note' => $r->note,
            ])->all();
    }
}
