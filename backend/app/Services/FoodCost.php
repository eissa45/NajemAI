<?php

namespace App\Services;

use App\Models\BusinessBranch;
use App\Models\PurchaseInvoice;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Food cost: purchases before VAT as a share of sales before VAT, for the account and per branch.
 *
 * Purchases are the account's posted purchase invoices dated in the period (by invoice date, or
 * the day recorded when it has none), less the suppliers the account left out (rent, utilities).
 * An invoice's branch is the one set on it; when none is set and its sender is the cashier of a
 * single branch, it is that branch. Sales are the daily closings (per branch), or Foodics for the
 * account as a whole when linked. A cashier sees only their branches. Amounts are fils.
 */
class FoodCost
{
    private const LIST_LIMIT = 50;

    public function __construct(
        private readonly PlanLimits $limits,
        private readonly DailyClosings $closings,
        private readonly FoodicsPos $foodics,
    ) {}

    /** @return array<string, mixed> */
    public function compute(User $user, CarbonImmutable $from, CarbonImmutable $to, ?CarbonImmutable $today = null): array
    {
        $account = $this->closings->accountOf($user);
        $allowed = $this->closings->allowedBranchIds($user);
        $holder = User::query()->find($account) ?? $user;
        $ids = $this->limits->accountIds($holder);
        $branches = BusinessBranch::query()->where('account_id', $account)->get()->keyBy('id');
        $excluded = DB::table('food_cost_exclusions')->where('account_id', $account)->pluck('supplier_key')->all();

        // Sales.
        $sales = ['total' => 0, 'by_branch' => [], 'source' => null, 'missing_days' => 0];
        if (($connection = $this->foodics->connectionFor($holder)) !== null && $allowed === null) {
            $sum = $this->foodics->summary($connection, $from, $to, $today ?? CarbonImmutable::now(DailyClosings::TIMEZONE)->startOfDay());
            $sales = ['total' => $sum['net_fils'], 'by_branch' => [], 'source' => 'foodics', 'missing_days' => $sum['missing_days']];
        } elseif ($this->closings->hasAny($user)) {
            $sum = $this->closings->summary($user, $from, $to, $today);
            $sales = ['total' => $sum['net_fils'], 'by_branch' => [], 'source' => 'closings', 'missing_days' => $sum['missing_days']];
            foreach ($sum['branches'] as $b) {
                $sales['by_branch'][$b['branch_id']] = $b['net_fils'];
            }
        }

        // Purchases: one cashier branch per sender, for invoices with no branch set.
        $senderBranch = $this->senderBranches($account);

        // created_at is stored in UTC: an undated invoice belongs to the UAE day it was recorded on.
        $tz = DailyClosings::TIMEZONE;
        $recordedFrom = CarbonImmutable::parse($from->toDateString(), $tz)->startOfDay()->utc();
        $recordedTo = CarbonImmutable::parse($to->toDateString(), $tz)->endOfDay()->utc();
        $invoices = $ids === [] ? collect() : PurchaseInvoice::query()->whereIn('user_id', $ids)
            ->where('status', PurchaseInvoice::STATUS_POSTED)
            ->where(fn ($q) => $q
                ->where(fn ($q) => $q->whereDate('invoice_date', '>=', $from->toDateString())->whereDate('invoice_date', '<=', $to->toDateString()))
                ->orWhere(fn ($q) => $q->whereNull('invoice_date')->whereBetween('created_at', [$recordedFrom->toDateTimeString(), $recordedTo->toDateTimeString()])))
            ->orderBy('invoice_date')->get(['id', 'reference', 'user_id', 'supplier_name', 'invoice_date', 'created_at', 'subtotal', 'branch_id']);

        $cogs = 0;
        $byBranch = [];
        $unassigned = 0;
        $excludedTotal = 0;
        $suppliers = [];
        $noBranch = [];
        foreach ($invoices as $invoice) {
            $branch = (int) $invoice->branch_id ?: ($senderBranch[(int) $invoice->user_id] ?? 0);
            if ($allowed !== null && ! in_array($branch, $allowed, true)) {
                continue;
            }
            $net = (int) round(((float) $invoice->subtotal) * 100);
            $key = self::supplierKey((string) $invoice->supplier_name);
            $out = in_array($key, $excluded, true);
            $suppliers[$key] ??= ['name' => (string) $invoice->supplier_name, 'net_fils' => 0, 'invoices' => 0, 'counted' => ! $out];
            $suppliers[$key]['net_fils'] += $net;
            $suppliers[$key]['invoices']++;
            if ($out) {
                $excludedTotal += $net;

                continue;
            }
            $cogs += $net;
            if ($branch === 0) {
                $unassigned += $net;
                if ($branches->isNotEmpty() && count($noBranch) < self::LIST_LIMIT) {
                    $noBranch[] = [
                        'reference' => $invoice->reference,
                        'supplier' => (string) $invoice->supplier_name,
                        'date' => $invoice->invoice_date?->toDateString() ?? $invoice->created_at?->copy()->setTimezone($tz)->toDateString(),
                        'net_fils' => $net,
                    ];
                }
            } else {
                $byBranch[$branch] = ($byBranch[$branch] ?? 0) + $net;
            }
        }

        $rows = [];
        foreach (array_unique(array_merge(array_keys($sales['by_branch']), array_keys($byBranch))) as $id) {
            if ($id === 0) {
                continue;
            }
            $branch = $branches->get($id);
            $rows[] = [
                'branch_id' => $id,
                'name' => $branch ? $branch->name.($branch->archived_at ? ' (مؤرشف)' : '') : 'فرع محذوف',
                'sales_fils' => $sales['by_branch'][$id] ?? 0,
                'cogs_fils' => $byBranch[$id] ?? 0,
                'percent' => self::percent($byBranch[$id] ?? 0, $sales['by_branch'][$id] ?? 0),
            ];
        }
        usort($rows, fn ($a, $b) => $a['branch_id'] <=> $b['branch_id']);
        $target = $this->targetFor($account);
        $over = fn (?float $percent) => $target !== null && $percent !== null && $percent > $target;
        foreach ($rows as &$row) {
            $row['over'] = $over($row['percent']);
        }
        unset($row);
        uasort($suppliers, fn ($a, $b) => $b['net_fils'] <=> $a['net_fils']);

        return [
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'sales_source' => $sales['source'],
            'sales_fils' => $sales['total'],
            'cogs_fils' => $cogs,
            'percent' => self::percent($cogs, $sales['total']),
            'target' => $target,
            'over' => $over(self::percent($cogs, $sales['total'])),
            'missing_sales_days' => $sales['missing_days'],
            'branches' => $branches->isEmpty() ? [] : $rows,
            'unassigned_cogs_fils' => $branches->isEmpty() ? 0 : $unassigned,
            'excluded_fils' => $excludedTotal,
            'suppliers' => array_slice(array_values($suppliers), 0, self::LIST_LIMIT),
            'invoices_without_branch' => $noBranch,
        ];
    }

    /**
     * Limits a purchase invoice query to what this person may see: the whole account for the
     * holder and for members who are no branch's cashier; for a cashier, the invoices they sent
     * and those of their branches (set on the invoice, or sent by a single-branch cashier of one).
     */
    public function visible(Builder $query, User $user): Builder
    {
        $account = $this->closings->accountOf($user);
        $holder = User::query()->find($account) ?? $user;
        $ids = $this->limits->accountIds($holder);
        $query->whereIn('user_id', $ids === [] ? [0] : $ids);
        $allowed = $this->closings->allowedBranchIds($user);
        if ($allowed === null) {
            return $query;
        }
        $senders = array_keys(array_filter($this->senderBranches($account), fn (int $branch) => in_array($branch, $allowed, true)));

        return $query->where(fn ($q) => $q
            ->where('user_id', $user->id)
            ->orWhereIn('branch_id', $allowed)
            ->orWhere(fn ($q) => $q->where('branch_id', 0)->whereIn('user_id', $senders === [] ? [0] : $senders)));
    }

    /** Whether this person sees only their branches (a branch cashier). */
    public function isCashier(User $user): bool
    {
        return $this->closings->allowedBranchIds($user) !== null;
    }

    /** Cashiers of exactly one branch in use, by user id: the branch their unassigned invoices go to. @return array<int, int> */
    private function senderBranches(int $account): array
    {
        return DB::table('branch_cashiers')->join('business_branches', 'business_branches.id', '=', 'branch_cashiers.branch_id')
            ->where('business_branches.account_id', $account)->whereNull('business_branches.archived_at')
            ->select('branch_cashiers.user_id', DB::raw('MIN(branch_cashiers.branch_id) as branch_id'), DB::raw('COUNT(*) as n'))
            ->groupBy('branch_cashiers.user_id')->get()->filter(fn ($r) => (int) $r->n === 1)
            ->mapWithKeys(fn ($r) => [(int) $r->user_id => (int) $r->branch_id])->all();
    }

    /** The account's food cost target in percent, or null when none is set. */
    public function target(User $user): ?float
    {
        return $this->targetFor($this->closings->accountOf($user));
    }

    /** Sets the target (holder only); null removes it, and with it the weekly alert. */
    public function setTarget(User $user, ?float $percent): void
    {
        $this->assertHolder($user);
        if ($percent !== null && ($percent <= 0 || $percent > 100)) {
            throw new InvalidArgumentException('الهدف نسبة بين 1 و100.');
        }
        DB::table('food_cost_settings')->updateOrInsert(
            ['account_id' => $this->closings->accountOf($user)],
            ['target_percent' => $percent === null ? null : round($percent, 1), 'updated_at' => now(), 'created_at' => now()],
        );
    }

    private function targetFor(int $account): ?float
    {
        $value = DB::table('food_cost_settings')->where('account_id', $account)->value('target_percent');

        return $value === null ? null : (float) $value;
    }

    /** Counts a supplier's invoices in the food cost, or leaves them out (holder only). */
    public function setSupplier(User $user, string $supplier, bool $counted): void
    {
        $this->assertHolder($user);
        $key = self::supplierKey($supplier);
        if ($key === '') {
            throw new InvalidArgumentException('اسم المورد مطلوب.');
        }
        $account = $this->closings->accountOf($user);
        if ($counted) {
            DB::table('food_cost_exclusions')->where('account_id', $account)->where('supplier_key', $key)->delete();

            return;
        }
        DB::table('food_cost_exclusions')->updateOrInsert(
            ['account_id' => $account, 'supplier_key' => $key],
            ['supplier_name' => mb_substr(trim($supplier), 0, 255), 'updated_at' => now(), 'created_at' => now()],
        );
    }

    /** Sets the branch of one of the account's purchase invoices (holder only; 0 clears it). */
    public function setInvoiceBranch(User $user, string $reference, int $branchId): void
    {
        $this->assertHolder($user);
        $account = $this->closings->accountOf($user);
        $invoice = PurchaseInvoice::query()->where('reference', $reference)
            ->whereIn('user_id', $this->limits->accountIds(User::query()->findOrFail($account)))->first();
        if ($invoice === null) {
            throw new InvalidArgumentException('الفاتورة غير موجودة.');
        }
        if ($branchId !== 0 && ! BusinessBranch::query()->whereKey($branchId)->where('account_id', $account)->whereNull('archived_at')->exists()) {
            throw new InvalidArgumentException('هذا الفرع غير موجود.');
        }
        $invoice->forceFill(['branch_id' => $branchId])->save();
    }

    public static function supplierKey(string $name): string
    {
        return mb_substr(mb_strtolower(trim(preg_replace('/\s+/u', ' ', $name) ?? $name)), 0, 191);
    }

    /** One decimal, or null without sales. */
    public static function percent(int $cogs, int $sales): ?float
    {
        return $sales > 0 ? round($cogs * 100 / $sales, 1) : null;
    }

    private function assertHolder(User $user): void
    {
        if (! $this->closings->isHolder($user)) {
            throw new InvalidArgumentException('صاحب الحساب وحده يغيّر هذا الإعداد.');
        }
    }
}
