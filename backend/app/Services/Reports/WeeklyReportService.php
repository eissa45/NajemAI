<?php

namespace App\Services\Reports;

use App\Mail\NajemMail;
use App\Models\PurchaseInvoice;
use App\Models\User;
use App\Models\WeeklyReport;
use App\Services\DailyClosings;
use App\Services\FoodCost;
use App\Services\FoodicsPos;
use App\Services\PlanLimits;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * The weekly email to a business owner: last week's sales from Foodics (when linked) beside the
 * week before, the purchase invoices and their input VAT, the suppliers paid most, invoices still
 * awaiting approval, and the week's VAT position as an estimate.
 *
 * A week runs Monday to Sunday in UAE time. Amounts are worked in fils and shown in AED.
 */
class WeeklyReportService
{
    public const TIMEZONE = 'Asia/Dubai';

    private const TOP_SUPPLIERS = 5;

    public function __construct(
        private readonly PlanLimits $limits,
        private readonly FoodicsPos $foodics,
        private readonly DailyClosings $closings,
        private readonly FoodCost $food,
    ) {}

    /** Monday of the week before the one $now falls in, in UAE time. */
    public static function lastWeekStart(?CarbonImmutable $now = null): CarbonImmutable
    {
        $now = ($now ?? CarbonImmutable::now())->setTimezone(self::TIMEZONE);

        return $now->startOfWeek(CarbonImmutable::MONDAY)->subWeek()->startOfDay();
    }

    /**
     * Sends the report for the week starting $weekStart to the account's own address, once per week
     * unless $again. Returns false when it was already sent.
     */
    public function send(User $user, CarbonImmutable $weekStart, bool $again = false): bool
    {
        $record = WeeklyReport::query()->firstOrCreate(['user_id' => $user->id]);
        $week = $weekStart->toDateString();
        $before = $record->last_week_sent?->toDateString();

        // Claim the week before mailing: a job retried after the email went out finds the week
        // taken and sends nothing. If the mail itself fails, the claim is given back for the retry.
        if (! $again) {
            $claimed = WeeklyReport::query()->whereKey($record->id)
                ->where(fn ($q) => $q->whereNull('last_week_sent')->orWhereDate('last_week_sent', '!=', $week))
                ->update(['last_week_sent' => $week]);
            if ($claimed === 0) {
                return false;
            }
        }

        try {
            $data = $this->build($user, $weekStart);
            Mail::to($user->email)->send(new NajemMail(
                mailSubject: 'تقرير نجم الأسبوعي — '.$data['from'].' إلى '.$data['to'],
                heading: 'تقريرك الأسبوعي',
                lead: 'ملخص أسبوع العمل من '.$data['from'].' إلى '.$data['to'].'.',
                resultText: $this->markdown($data),
                button: ['label' => 'افتح نجم', 'url' => rtrim((string) config('najem_mail.site_url'), '/').'/ar/chat?bot=1'],
                note: 'يصلك هذا التقرير لأنك فعّلته في إعدادات حسابك على نجم. أوقفه من الإعدادات متى شئت.',
            ));
        } catch (Throwable $e) {
            if (! $again) {
                WeeklyReport::query()->whereKey($record->id)->update(['last_week_sent' => $before]);
            }
            throw $e;
        }

        WeeklyReport::query()->whereKey($record->id)->update(['last_sent_at' => now()]);

        return true;
    }

    /**
     * The week's figures, in fils.
     *
     * @return array<string, mixed>
     */
    public function build(User $user, CarbonImmutable $weekStart): array
    {
        $from = $weekStart->startOfDay();
        $to = $from->addDays(6);
        $today = CarbonImmutable::now(self::TIMEZONE)->startOfDay();

        // Sales: from Foodics when linked, else from the days closed by hand in Najem.
        $sales = $previous = null;
        $source = null;
        if ($connection = $this->foodics->connectionFor($user)) {
            $sales = $this->foodics->summary($connection, $from, $to, $today);
            $previous = $this->foodics->summary($connection, $from->subWeek(), $to->subWeek(), $today);
            $source = 'foodics';
        } elseif ($this->closings->hasAny($user)) {
            $sales = $this->closings->summary($user, $from, $to, $today);
            $previous = $this->closings->summary($user, $from->subWeek(), $to->subWeek(), $today);
            $source = 'closings';
        }

        $cashier = $this->food->isCashier($user);
        $posted = $this->invoices($user, $from, $to)->where('status', PurchaseInvoice::STATUS_POSTED);
        $totals = (clone $posted)->selectRaw('COUNT(*) as count, COALESCE(SUM(subtotal),0) as subtotal, COALESCE(SUM(vat_total),0) as vat, COALESCE(SUM(grand_total),0) as total')->first();
        $suppliers = (clone $posted)->selectRaw('supplier_name, COUNT(*) as count, COALESCE(SUM(grand_total),0) as total')
            ->groupBy('supplier_name')->orderByDesc('total')->limit(self::TOP_SUPPLIERS)->get()
            ->map(fn ($row) => ['name' => (string) $row->supplier_name, 'count' => (int) $row->count, 'total_fils' => $this->fils($row->total)])
            ->all();
        $pending = $this->invoices($user, $from, $to)->where('status', PurchaseInvoice::STATUS_PENDING_APPROVAL)
            ->selectRaw('COUNT(*) as count, COALESCE(SUM(grand_total),0) as total')->first();

        return [
            'from' => $from->toDateString(),
            'to' => $to->toDateString(),
            'sales' => $sales,
            'sales_source' => $source,
            'cashier' => $cashier,
            'previous_sales' => $previous,
            'purchases' => [
                'count' => (int) ($totals->count ?? 0),
                'net_fils' => $this->fils($totals->subtotal ?? 0),
                'vat_fils' => $this->fils($totals->vat ?? 0),
                'total_fils' => $this->fils($totals->total ?? 0),
            ],
            'suppliers' => $suppliers,
            'pending' => ['count' => (int) ($pending->count ?? 0), 'total_fils' => $this->fils($pending->total ?? 0)],
            'food_cost' => $sales === null ? null : $this->food->compute($user, $from, $to, $today),
            'previous_food_cost' => $sales === null ? null : $this->food->compute($user, $from->subWeek(), $to->subWeek(), $today),
        ];
    }

    /** The email body, in the small markdown NajemMail renders. */
    public function markdown(array $data): string
    {
        $lines = [];

        $sales = $data['sales'];
        if ($sales !== null) {
            $prev = $data['previous_sales'];
            $fromClosings = ($data['sales_source'] ?? null) === 'closings';
            $lines[] = $fromClosings ? '## المبيعات من إقفال اليوم' : '## المبيعات من Foodics';
            $lines[] = '| البند | هذا الأسبوع | الأسبوع السابق | التغيّر |';
            $lines[] = '| --- | --- | --- | --- |';
            $lines[] = '| '.($fromClosings ? 'الطلبات' : 'الطلبات المغلقة').' | '.number_format($sales['orders']).' | '.number_format($prev['orders']).' | '.$this->change($sales['orders'], $prev['orders']).' |';
            foreach ([['المبيعات قبل الضريبة', 'net_fils'], ['ضريبة المخرجات', 'vat_fils'], ['الإجمالي', 'total_fils']] as [$label, $key]) {
                $lines[] = "| $label | ".$this->aed($sales[$key]).' | '.$this->aed($prev[$key]).' | '.$this->change($sales[$key], $prev[$key]).' |';
            }
            if ($fromClosings && count($sales['branches'] ?? []) > 1) {
                $lines[] = '';
                $lines[] = '### حسب الفرع';
                $lines[] = '| الفرع | الطلبات | قبل الضريبة | الضريبة | الإجمالي |';
                $lines[] = '| --- | --- | --- | --- | --- |';
                foreach ($sales['branches'] as $branch) {
                    $lines[] = '| '.str_replace('|', '/', $branch['name']).' | '.number_format($branch['orders']).' | '.$this->aed($branch['net_fils']).' | '.$this->aed($branch['vat_fils']).' | '.$this->aed($branch['total_fils']).' |';
                }
            }
            if ($fromClosings && $sales['missing_days'] > 0) {
                $lines[] = '';
                $lines[] = '**أيام بلا إقفال:** '.implode('، ', $sales['missing']).'. أدخلها من صفحة «إقفال اليوم» في قائمة Work أو اكتبها لنجم في المحادثة لتكتمل الأرقام.';
            } elseif (! $fromClosings && ($sales['missing_days'] > 0 || $prev['missing_days'] > 0)) {
                $lines[] = '';
                $lines[] = 'بعض الأيام ما زالت تُقرأ من Foodics، فالأرقام أعلاه ناقصة.';
            }
        } else {
            $lines[] = '## المبيعات';
            $lines[] = 'سجّل «إقفال اليوم» من صفحته في قائمة Work أو اكتبه لنجم في المحادثة، أو اربط نظام نقاط البيع Foodics، فتظهر مبيعاتك وضريبة المخرجات هنا كل أسبوع.';
        }

        $p = $data['purchases'];
        $lines[] = '';
        $lines[] = '## المشتريات';
        $lines[] = '| البند | القيمة |';
        $lines[] = '| --- | --- |';
        $lines[] = '| فواتير مرحّلة | '.number_format($p['count']).' |';
        $lines[] = '| قبل الضريبة | '.$this->aed($p['net_fils']).' |';
        $lines[] = '| ضريبة المدخلات | '.$this->aed($p['vat_fils']).' |';
        $lines[] = '| الإجمالي | '.$this->aed($p['total_fils']).' |';
        if ($data['pending']['count'] > 0) {
            $lines[] = '';
            $lines[] = '**بانتظار الاعتماد:** '.number_format($data['pending']['count']).' فاتورة بإجمالي '.$this->aed($data['pending']['total_fils']).'، ولم تُحسب أعلاه.';
        }

        if ($data['suppliers'] !== []) {
            $lines[] = '';
            $lines[] = '## أعلى الموردين هذا الأسبوع';
            $lines[] = '| المورد | الفواتير | الإجمالي |';
            $lines[] = '| --- | --- | --- |';
            foreach ($data['suppliers'] as $supplier) {
                $name = str_replace('|', '/', $supplier['name']);
                $lines[] = "| $name | ".number_format($supplier['count']).' | '.$this->aed($supplier['total_fils']).' |';
            }
        }

        $food = $data['food_cost'] ?? null;
        if ($food !== null && $food['percent'] !== null) {
            $before = $data['previous_food_cost']['percent'] ?? null;
            $lines[] = '';
            $lines[] = '## تكلفة الطعام';
            $lines[] = 'المشتريات قبل الضريبة نسبةً إلى المبيعات قبل الضريبة، بعد استبعاد الموردين الذين أخرجتهم (كالإيجار).';
            $lines[] = '';
            $lines[] = '| '.(count($food['branches']) > 0 ? 'الفرع' : 'البند').' | المشتريات | المبيعات | النسبة |';
            $lines[] = '| --- | --- | --- | --- |';
            foreach ($food['branches'] as $branch) {
                $lines[] = '| '.str_replace('|', '/', $branch['name']).' | '.$this->aed($branch['cogs_fils']).' | '.$this->aed($branch['sales_fils']).' | '.$this->pct($branch['percent']).($branch['over'] ? ' ⚠ فوق الهدف' : '').' |';
            }
            if ($food['unassigned_cogs_fils'] > 0) {
                $lines[] = '| مشتريات بلا فرع | '.$this->aed($food['unassigned_cogs_fils']).' | — | — |';
            }
            $lines[] = '| **الإجمالي** | '.$this->aed($food['cogs_fils']).' | '.$this->aed($food['sales_fils']).' | **'.$this->pct($food['percent']).'** |';
            if ($food['target'] !== null) {
                $lines[] = '';
                $lines[] = 'الهدف: '.$this->pct($food['target']).($food['over'] ? ' — **الإجمالي فوق الهدف.**' : '.');
            }
            if ($before !== null) {
                $diff = round($food['percent'] - $before, 1);
                $lines[] = '';
                $lines[] = 'الأسبوع السابق: '.$this->pct($before).' ('.($diff > 0 ? 'ارتفعت ' : ($diff < 0 ? 'انخفضت ' : 'بلا تغيير')).($diff != 0 ? number_format(abs($diff), 1).' نقطة' : '').').';
            }
            if ($food['missing_sales_days'] > 0) {
                $lines[] = '';
                $lines[] = 'أيام المبيعات الناقصة تجعل النسبة أعلى من حقيقتها.';
            }
        }

        // A branch cashier's report has no VAT estimate: VAT is the account's, not a branch's.
        if ($sales !== null && ! ($data['cashier'] ?? false)) {
            $net = $sales['vat_fils'] - $p['vat_fils'];
            $lines[] = '';
            $lines[] = '## ضريبة القيمة المضافة لهذا الأسبوع (تقدير)';
            $lines[] = 'ضريبة المخرجات '.$this->aed($sales['vat_fils']).' ناقص ضريبة المدخلات '.$this->aed($p['vat_fils']).' = **'
                .$this->aed(abs($net)).' '.($net >= 0 ? 'مستحقة' : 'قابلة للاسترداد').'**.';
            $lines[] = '';
            $lines[] = $fromClosings
                ? 'هذا تقدير لأسبوع واحد وليس إقراراً، مبني على أرقام إقفال اليوم كما أُدخلت. راجعها مع تقارير الكاشير قبل تقديم الإقرار.'
                : 'هذا تقدير لأسبوع واحد وليس إقراراً. المرتجعات والطلبات الملغاة في Foodics غير مخصومة، فراجعها قبل تقديم الإقرار.';
        }

        return implode("\n", $lines);
    }

    /** Purchase invoices of the account dated in the week (by invoice date, or the day recorded). */
    /** The week's invoices this person may see (a branch cashier: their branches only). */
    private function invoices(User $user, CarbonImmutable $from, CarbonImmutable $to): Builder
    {
        return $this->food->visible(PurchaseInvoice::query(), $user)->where(fn ($q) => $q
            ->where(fn ($q) => $q->whereDate('invoice_date', '>=', $from->toDateString())->whereDate('invoice_date', '<=', $to->toDateString()))
            ->orWhere(fn ($q) => $q->whereNull('invoice_date')->whereBetween('created_at', [$from->startOfDay(), $to->endOfDay()])));
    }

    private function change(int $now, int $before): string
    {
        if ($before === 0) {
            return '—';
        }
        $percent = ($now - $before) * 100 / $before;

        return ($percent >= 0 ? '+' : '−').number_format(abs($percent), 1).'%';
    }

    private function pct(?float $percent): string
    {
        return $percent === null ? '—' : number_format($percent, 1).'%';
    }

    private function aed(int $fils): string
    {
        return number_format($fils / 100, 2).' درهم';
    }

    private function fils(mixed $amount): int
    {
        return (int) round(((float) $amount) * 100);
    }
}
