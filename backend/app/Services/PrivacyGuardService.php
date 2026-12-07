<?php

namespace App\Services;

/**
 * Masks the personal identifiers that must never leave a workflow in clear text:
 * Emirates ID numbers and UAE IBANs.
 *
 * The Emirates ID keeps its 784 prefix and check digit so a reviewer can still
 * tell two documents apart; everything else is replaced.
 */
final class PrivacyGuardService
{
    public const EMIRATES_ID_MASK = '784-****-*******-';

    public const IBAN_MASK = 'AE** *** **** **** **** ***';

    // 784-YYYY-NNNNNNN-C, with hyphens, spaces or nothing between the groups.
    private const EMIRATES_ID = '/(?<!\d)784[-\s]?\d{4}[-\s]?\d{7}[-\s]?(\d)(?!\d)/u';

    // AE + 2 check digits + 3-digit bank code + 16-digit account, optionally grouped by spaces.
    private const UAE_IBAN = '/\bAE\s?\d{2}(?:\s?\d){19}\b/iu';

    public function mask(?string $input): string
    {
        if ($input === null || $input === '') {
            return '';
        }

        $masked = preg_replace(self::EMIRATES_ID, self::EMIRATES_ID_MASK.'$1', $input) ?? $input;

        return preg_replace(self::UAE_IBAN, self::IBAN_MASK, $masked) ?? $masked;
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

    /** @return array{emirates_id: int, iban: int} */
    public function findings(string $input): array
    {
        return [
            'emirates_id' => preg_match_all(self::EMIRATES_ID, $input),
            'iban' => preg_match_all(self::UAE_IBAN, $input),
        ];
    }
}
