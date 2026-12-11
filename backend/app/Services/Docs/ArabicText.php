<?php

namespace App\Services\Docs;

/**
 * Text folded for search, so «الإجتماع» finds «الاجتماع» and «مكتبة» finds «مكتبه»: diacritics and
 * tatweel removed, alef forms unified, alef maqsura to yaa, taa marbuta to haa, Arabic-Indic digits
 * to 0-9, lower case.
 */
final class ArabicText
{
    public static function fold(string $text): string
    {
        $text = preg_replace('/[\x{064B}-\x{065F}\x{0670}\x{0640}]/u', '', $text) ?? $text;
        $text = strtr($text, [
            'أ' => 'ا', 'إ' => 'ا', 'آ' => 'ا', 'ٱ' => 'ا', 'ى' => 'ي', 'ة' => 'ه', 'ؤ' => 'و', 'ئ' => 'ي',
            '٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4', '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9',
        ]);

        return mb_strtolower(preg_replace('/\s+/u', ' ', $text) ?? $text);
    }

    /** @return list<string> search terms of two characters or more */
    public static function terms(string $query): array
    {
        $words = preg_split('/[^\p{L}\p{N}]+/u', self::fold($query), -1, PREG_SPLIT_NO_EMPTY) ?: [];

        return array_values(array_unique(array_filter($words, fn ($w) => mb_strlen($w) >= 2)));
    }
}
