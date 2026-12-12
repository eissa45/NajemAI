<?php

namespace App\Services\Automations;

use App\Models\User;
use App\Services\Docs\ArabicText;
use Carbon\CarbonImmutable;

/**
 * Reads plain signals from a transcript or a spoken command without a language model: sentences,
 * the most representative ones, decisions, action items, a named team member, a due date.
 * Rules are written for Arabic first, with English equivalents.
 */
final class TextSignals
{
    private const ACTION = ['يجب', 'لازم', 'مطلوب', 'سوف ', 'سأ', 'سنقوم', 'سيقوم', 'سترسل', 'سيرسل', 'نحتاج', 'تأكد', 'تذكير', 'ذكرني', 'أرسل', 'جهز', 'جهّز', 'راجع', 'تابع', 'need to', 'will ', 'should', 'must', 'action', 'todo', 'follow up', 'send ', 'prepare'];

    private const DECISION = ['اتفقنا', 'تقرر', 'قررنا', 'تم الاتفاق', 'وافق', 'الموافقة على', 'اعتمدنا', 'اعتماد', 'agreed', 'decided', 'approved', 'decision'];

    private const STOP = ['في', 'من', 'على', 'الى', 'إلى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'التي', 'الذي', 'ان', 'أن', 'إن', 'كان', 'قد', 'ما', 'لا', 'هو', 'هي', 'و', 'ثم', 'او', 'أو', 'كل', 'بعد', 'قبل', 'the', 'and', 'to', 'of', 'a', 'in', 'is', 'we', 'it', 'for', 'that', 'on'];

    private const WEEKDAYS = ['الاحد' => 0, 'الاثنين' => 1, 'الثلاثاء' => 2, 'الاربعاء' => 3, 'الخميس' => 4, 'الجمعه' => 5, 'السبت' => 6,
        'sunday' => 0, 'monday' => 1, 'tuesday' => 2, 'wednesday' => 3, 'thursday' => 4, 'friday' => 5, 'saturday' => 6];

    /** @return list<string> */
    public static function sentences(string $text): array
    {
        $parts = preg_split('/(?<=[\.\!\?؟،,;؛])\s+|\n+/u', $text) ?: [];

        return array_values(array_filter(array_map(fn ($s) => self::clean($s), $parts), fn ($s) => mb_strlen($s) >= 8));
    }

    /** Trims spaces and punctuation, Arabic included (trim() works on bytes and would cut letters). */
    public static function clean(string $s): string
    {
        return preg_replace('/^[\s.,،؛;:!?؟]+|[\s.,،؛;:!?؟]+$/u', '', $s) ?? $s;
    }

    /** The sentences that share the most frequent words of the whole text, in their original order. */
    public static function summary(string $text, int $count = 4): array
    {
        $sentences = self::sentences($text);
        if (count($sentences) <= $count) {
            return $sentences;
        }
        $freq = [];
        foreach ($sentences as $s) {
            foreach (self::words($s) as $w) {
                $freq[$w] = ($freq[$w] ?? 0) + 1;
            }
        }
        $scores = [];
        foreach ($sentences as $i => $s) {
            $words = self::words($s);
            $scores[$i] = $words === [] ? 0 : array_sum(array_map(fn ($w) => $freq[$w], $words)) / sqrt(count($words));
        }
        arsort($scores);
        $keep = array_slice(array_keys($scores), 0, $count, true);
        sort($keep);

        return array_map(fn ($i) => $sentences[$i], $keep);
    }

    /** @return list<string> */
    public static function decisions(string $text): array
    {
        return array_values(array_filter(self::sentences($text), fn ($s) => self::has($s, self::DECISION)));
    }

    /** @return list<string> */
    public static function actions(string $text): array
    {
        // «على أحمد أن يرسل...» is an assignment; a bare «على» is not.
        return array_values(array_unique(array_filter(self::sentences($text), fn ($s) => (self::has($s, self::ACTION) || preg_match('/(^|\s)على\s+\S+\s+(أن|ان)\s/u', $s)) && ! self::has($s, self::DECISION))));
    }

    /** A workspace member whose first name appears in the sentence, when exactly one does. */
    public static function member(string $sentence, array $memberIds): ?int
    {
        $folded = ' '.ArabicText::fold($sentence).' ';
        $found = [];
        foreach (User::query()->whereIn('id', $memberIds)->get(['id', 'name']) as $user) {
            $first = ArabicText::fold(strtok((string) $user->name, ' ') ?: '');
            if (mb_strlen($first) >= 3 && preg_match('/[\s\x{0644}]'.preg_quote($first, '/').'[\s,،.]/u', $folded)) {
                $found[] = $user->id;
            }
        }

        return count(array_unique($found)) === 1 ? $found[0] : null;
    }

    /** A due date named in the sentence, relative to $today (YYYY-MM-DD, weekday, tomorrow, end of week). */
    public static function dueDate(string $sentence, CarbonImmutable $today): ?string
    {
        if (preg_match('/(\d{4}-\d{2}-\d{2})/', $sentence, $m)) {
            return $m[1];
        }
        $f = ArabicText::fold($sentence);
        if (str_contains($f, 'اليوم') || str_contains($f, 'today')) {
            return $today->toDateString();
        }
        if (preg_match('/(غدا|بكره|بكرا|tomorrow)/u', $f)) {
            return $today->addDay()->toDateString();
        }
        if (preg_match('/(نهايه الاسبوع|اخر الاسبوع|end of (the )?week)/u', $f)) {
            return $today->next(CarbonImmutable::FRIDAY)->toDateString();
        }
        foreach (self::WEEKDAYS as $name => $day) {
            if (preg_match('/(^|\s|يوم\s)'.$name.'(\s|$|[،,.])/u', $f)) {
                return ($today->dayOfWeek === $day ? $today->addWeek() : $today->next($day))->toDateString();
            }
        }

        return null;
    }

    /** @return list<string> */
    private static function words(string $s): array
    {
        $words = ArabicText::terms($s);

        return array_values(array_filter($words, fn ($w) => mb_strlen($w) > 2 && ! in_array($w, self::STOP, true)));
    }

    private static function has(string $s, array $cues): bool
    {
        $low = mb_strtolower($s);
        foreach ($cues as $cue) {
            if (str_contains($low, $cue)) {
                return true;
            }
        }

        return false;
    }

    /** The words that only say when (today, tomorrow, a weekday, a date), taken out of a title. */
    public static function withoutDates(string $s): string
    {
        $s = preg_replace('/\s*(?:يوم\s+)?(?:اليوم|غداً|غدا|بكرة|بكره|بعد\s+غد|نهاية\s+الأسبوع|الأحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الخميس|الجمعة|السبت|today|tomorrow|\d{4}-\d{2}-\d{2})\s*/u', ' ', $s) ?? $s;

        return self::clean(preg_replace('/\s{2,}/u', ' ', $s) ?? $s);
    }
}
