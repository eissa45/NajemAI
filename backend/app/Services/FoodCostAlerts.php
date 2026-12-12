<?php

namespace App\Services;

use App\Mail\NajemMail;
use App\Models\User;
use App\Services\Notifications\Notifier;
use App\Services\Reports\WeeklyReportService;
use App\Services\Workspace\Workspace;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * The Monday food cost alert: when last week's food cost, for the account or any branch, is above
 * the target the owner set, a note in Najem's bell and an email to the owner naming what is over.
 * Once a week: the week is claimed before anything is sent and given back if the email fails.
 */
class FoodCostAlerts
{
    public function __construct(private readonly FoodCost $food, private readonly Notifier $notifier) {}

    /** Alerts the account holder about the week starting $weekStart. Returns whether anything was sent. */
    public function alert(User $holder, CarbonImmutable $weekStart): bool
    {
        $setting = DB::table('food_cost_settings')->where('account_id', $holder->id)->first();
        if ($setting === null || $setting->target_percent === null || blank($holder->email)) {
            return false;
        }
        $from = $weekStart->startOfDay();
        $to = $from->addDays(6);
        $r = $this->food->compute($holder, $from, $to);
        $over = array_values(array_filter($r['branches'], fn (array $b) => $b['over']));
        if (! $r['over'] && $over === []) {
            return false;
        }

        $week = $from->toDateString();
        $before = $setting->last_alerted_week;
        $claimed = DB::table('food_cost_settings')->where('id', $setting->id)
            ->where(fn ($q) => $q->whereNull('last_alerted_week')->orWhereDate('last_alerted_week', '!=', $week))
            ->update(['last_alerted_week' => $week]);
        if ($claimed === 0) {
            return false;
        }

        $target = number_format((float) $setting->target_percent, 1).'%';
        $title = 'تكلفة الطعام فوق الهدف ('.$target.') — أسبوع '.$week;
        $lines = ['الهدف الذي حددته: **'.$target.'** من المبيعات قبل الضريبة.', ''];
        $lines[] = '| '.($over === [] ? 'البند' : 'الفرع').' | المشتريات | المبيعات | النسبة |';
        $lines[] = '| --- | --- | --- | --- |';
        foreach ($over as $b) {
            $lines[] = '| '.str_replace('|', '/', $b['name']).' | '.$this->aed($b['cogs_fils']).' | '.$this->aed($b['sales_fils']).' | **'.number_format((float) $b['percent'], 1).'%** |';
        }
        $lines[] = '| الإجمالي | '.$this->aed($r['cogs_fils']).' | '.$this->aed($r['sales_fils']).' | '.($r['percent'] === null ? '—' : number_format($r['percent'], 1).'%').' |';
        if ($r['missing_sales_days'] > 0) {
            $lines[] = '';
            $lines[] = 'تنبيه: '.$r['missing_sales_days'].' يوم مبيعات ناقص في هذا الأسبوع، فالنسبة قد تكون أعلى من حقيقتها. أدخل الأيام الناقصة أولاً.';
        }
        $lines[] = '';
        $lines[] = 'راجع أكبر الموردين في بطاقة «تكلفة الطعام»، وتأكد أن الإيجار والخدمات مستبعدة منها.';
        $site = rtrim((string) config('najem_mail.site_url'), '/');

        try {
            Mail::to($holder->email)->send(new NajemMail(
                mailSubject: $title,
                heading: 'تنبيه تكلفة الطعام',
                lead: 'أسبوع '.$week.' إلى '.$to->toDateString().'.',
                resultText: implode("\n", $lines),
                button: ['label' => 'افتح تكلفة الطعام', 'url' => $site.'/ar/daily-closing#food-cost'],
                note: 'يصلك هذا التنبيه لأنك حددت هدفاً لتكلفة الطعام في صفحة «إقفال اليوم». احذف الهدف هناك لإيقافه.',
            ));
        } catch (Throwable $e) {
            DB::table('food_cost_settings')->where('id', $setting->id)->update(['last_alerted_week' => $before]);
            throw $e;
        }

        if ($workspace = Workspace::ofId($holder->id)) {
            $names = $over === [] ? 'الإجمالي '.number_format((float) $r['percent'], 1).'%' : implode('، ', array_map(fn ($b) => $b['name'].' '.number_format((float) $b['percent'], 1).'%', $over));
            $this->notifier->notify($workspace->id, $holder->id, 'food_cost.over', $title, $names, '/daily-closing#food-cost', dedupe: 'food-cost-over:'.$week);
        }

        return true;
    }

    /** Monday of last week in UAE time, the week the Monday run looks at. */
    public static function lastWeek(?CarbonImmutable $now = null): CarbonImmutable
    {
        return WeeklyReportService::lastWeekStart($now);
    }

    private function aed(int $fils): string
    {
        return number_format($fils / 100, 2).' درهم';
    }
}
