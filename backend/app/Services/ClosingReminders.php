<?php

namespace App\Services;

use App\Mail\NajemMail;
use App\Models\ClosingReminder;
use App\Models\User;
use App\Services\Notifications\Notifier;
use App\Services\Workspace\Workspace;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * The morning reminder for «إقفال اليوم»: when yesterday has no closing, a note in Najem's bell
 * and an email naming the days of the last week still open. Once per person and day: the day is
 * claimed before anything is sent, and given back if the email fails so a retry can send it.
 * With branches, a day counts as open while any branch the person closes has no closing for it:
 * the holder hears about every branch, a cashier about their own. Not for an account whose sales
 * come from Foodics.
 */
class ClosingReminders
{
    /** How far back the email lists days still open. */
    private const LOOKBACK_DAYS = 7;

    public function __construct(
        private readonly DailyClosings $closings,
        private readonly FoodicsPos $foodics,
        private readonly Notifier $notifier,
    ) {}

    public function enabled(User $user): bool
    {
        return (bool) ClosingReminder::query()->where('user_id', $user->id)->value('enabled');
    }

    public function set(User $user, bool $enabled): void
    {
        ClosingReminder::query()->updateOrCreate(['user_id' => $user->id], ['enabled' => $enabled]);
    }

    /** Reminds about yesterday (UAE time) if it has no closing. Returns whether anything was sent. */
    public function remind(User $user, ?CarbonImmutable $now = null): bool
    {
        $today = CarbonImmutable::parse(($now ?? CarbonImmutable::now())->setTimezone(DailyClosings::TIMEZONE)->toDateString(), DailyClosings::TIMEZONE);
        $yesterday = $today->subDay();
        $record = ClosingReminder::query()->where('user_id', $user->id)->first();
        if ($record === null || ! $record->enabled || blank($user->email)
            || $this->foodics->connectionFor($user) !== null
            || $this->closings->summary($user, $yesterday, $yesterday, $today)['missing_days'] === 0) {
            return false;
        }

        // Claim the day first: a retried job then finds it taken.
        $before = $record->last_reminded_for?->toDateString();
        $claimed = ClosingReminder::query()->whereKey($record->id)
            ->where(fn ($q) => $q->whereNull('last_reminded_for')->orWhereDate('last_reminded_for', '!=', $yesterday->toDateString()))
            ->update(['last_reminded_for' => $yesterday->toDateString()]);
        if ($claimed === 0) {
            return false;
        }

        $open = $this->closings->summary($user, $today->subDays(self::LOOKBACK_DAYS), $yesterday, $today)['missing'];
        $site = rtrim((string) config('najem_mail.site_url'), '/');
        $title = 'لم يُسجَّل إقفال يوم '.$yesterday->toDateString();
        $lines = ['أدخل أرقام تقرير نهاية اليوم من جهاز الكاشير، أو اكتبها لنجم في المحادثة، مثل: «سجّل مبيعات أمس 4,200 شامل الضريبة و130 طلب».'];
        if (count($open) > 1 || $this->closings->branchesFor($user)->isNotEmpty()) {
            $lines[] = '';
            $lines[] = '**أيام الأسبوع الماضي بلا إقفال:** '.implode('، ', $open).'.';
        }
        $lines[] = '';
        $lines[] = 'التقرير الأسبوعي ومسودة إقرار ضريبة القيمة المضافة تبقى ناقصة حتى تُدخل هذه الأيام.';

        try {
            Mail::to($user->email)->send(new NajemMail(
                mailSubject: $title,
                heading: 'تذكير بإقفال اليوم',
                lead: $title.'.',
                resultText: implode("\n", $lines),
                button: ['label' => 'أدخل الإقفال', 'url' => $site.'/ar/daily-closing'],
                note: 'يصلك هذا التذكير لأنك فعّلته في صفحة «إقفال اليوم». أوقفه من هناك متى شئت.',
            ));
        } catch (Throwable $e) {
            ClosingReminder::query()->whereKey($record->id)->update(['last_reminded_for' => $before]);
            throw $e;
        }

        if ($workspace = Workspace::ofId($user->id)) {
            $this->notifier->notify($workspace->id, $user->id, 'closing.missing', $title,
                count($open) > 1 ? count($open).' أيام بلا إقفال في الأسبوع الماضي.' : 'أدخل أرقام نهاية اليوم.',
                '/daily-closing', dedupe: 'closing-missing:'.$yesterday->toDateString());
        }

        return true;
    }
}
