<?php

namespace App\Services;

/**
 * Masks the personal identifiers that must never reach a model, or a reply, in clear text:
 * Emirates ID numbers, UAE IBANs, payment card numbers, UAE mobile numbers and email addresses.
 *
 * Each mask keeps just enough to tell two documents apart: the Emirates ID keeps its 784 prefix
 * and check digit, a card and a mobile number keep their last digits, an email keeps its first
 * letter and its domain (the company). Tax registration numbers (TRN) are left as they are: they
 * identify a business, appear on every tax invoice, and the invoice checks need them.
 *
 * frontend/src/lib/privacy/mask.ts uses the same patterns.
 */
final class PrivacyGuardService
{
    public const EMIRATES_ID_MASK = '784-****-*******-';

    public const IBAN_MASK = 'AE** *** **** **** **** ***';

    // 784-YYYY-NNNNNNN-C, with hyphens, spaces or nothing between the groups.
    private const EMIRATES_ID = '/(?<!\d)784[-\s]?\d{4}[-\s]?\d{7}[-\s]?(\d)(?!\d)/u';

    // AE + 2 check digits + 3-digit bank code + 16-digit account, optionally grouped by spaces.
    private const UAE_IBAN = '/\bAE\s?\d{2}(?:\s?\d){19}\b/iu';

    // 13 to 19 digits, optionally grouped by single spaces or hyphens; masked only when the Luhn check passes.
    private const CARD = '/(?<![\d-])\d(?:[ -]?\d){12,18}(?![\d-])/u';

    // UAE mobile numbers: +971 5X…, 00971 5X… or 05X…, then seven digits, optionally grouped.
    private const UAE_MOBILE = '/(?<![\d+])(?:\+971|00971|0)[\s-]?5\d[\s-]?\d{3}[\s-]?\d{2}(\d{2})(?!\d)/u';

    private const EMAIL = '/\b([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/u';

    public function mask(?string $input): string
    {
        if ($input === null || $input === '') {
            return '';
        }

        $masked = preg_replace(self::EMIRATES_ID, self::EMIRATES_ID_MASK.'$1', $input) ?? $input;
        $masked = preg_replace(self::UAE_IBAN, self::IBAN_MASK, $masked) ?? $masked;
        $masked = preg_replace_callback(
            self::CARD,
            fn (array $m) => $this->isCard($m[0]) ? '**** **** **** '.substr((string) preg_replace('/\D/', '', $m[0]), -4) : $m[0],
            $masked,
        ) ?? $masked;
        $masked = preg_replace(self::UAE_MOBILE, '+971 5* *** **$1', $masked) ?? $masked;

        return preg_replace(self::EMAIL, '$1***@$2', $masked) ?? $masked;
    }

    /**
     * @param  array<array-key, mixed>  $data
     * @return array<array-key, mixed>
     */
    public function maskArray(array $data): array
    {
        array_walk_recursive($data, function (&$value): void {
            if (is_string($value)) {
                $value = $this->mask($value);
            }
        });

        return $data;
    }

    /** @return array{emirates_id: int, iban: int, card: int, mobile: int, email: int} */
    public function findings(string $input): array
    {
        preg_match_all(self::CARD, $input, $cards);

        return [
            'emirates_id' => preg_match_all(self::EMIRATES_ID, $input),
            'iban' => preg_match_all(self::UAE_IBAN, $input),
            'card' => count(array_filter($cards[0], fn (string $c) => $this->isCard($c))),
            'mobile' => preg_match_all(self::UAE_MOBILE, $input),
            'email' => preg_match_all(self::EMAIL, $input),
        ];
    }

    /** A payment card number: 13 to 19 digits that pass the Luhn check, not an Emirates ID, not one repeated digit. */
    private function isCard(string $candidate): bool
    {
        $digits = (string) preg_replace('/\D/', '', $candidate);
        $length = strlen($digits);
        // 15 digits starting 784 is an Emirates ID; starting 100 is a tax registration number (TRN).
        if ($length < 13 || $length > 19 || ($length === 15 && preg_match('/^(784|100)/', $digits)) || preg_match('/^(\d)\1+$/', $digits)) {
            return false;
        }
        $sum = 0;
        foreach (str_split(strrev($digits)) as $i => $digit) {
            $value = (int) $digit;
            if ($i % 2 === 1) {
                $value *= 2;
                if ($value > 9) {
                    $value -= 9;
                }
            }
            $sum += $value;
        }

        return $sum % 10 === 0;
    }
}
