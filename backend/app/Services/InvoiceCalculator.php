<?php

namespace App\Services;

/**
 * Invoice arithmetic in integer fils (1/100 AED), so totals never drift.
 *
 * Quantities are held in thousandths and prices in fils; each line is rounded
 * half-up once for its net amount and once for its VAT. lib/invoices/invoiceMath.ts
 * performs the same steps in the browser; change both together.
 *
 * Amounts leave this class as exact decimal strings ("9523.81", "45000.00"), never
 * floats: PHP serialises floats to JSON with serialize_precision, which on some hosts
 * prints 9523.809999999999. The *_fils fields carry the same values as integers.
 */
final class InvoiceCalculator
{
    public const AUTO_PASS = 'AUTO_PASS';

    public const ESCALATE_WHATSAPP = 'ESCALATE_WHATSAPP';

    public function __construct(
        private readonly int $vatRatePercent = 5,
        private readonly int $thresholdAed = 50000,
    ) {}

    /**
     * @param  list<array{description?: string, quantity: int|float|string, unit_price: int|float|string, taxable?: bool}>  $lines
     * @return array<string, mixed>
     */
    public function calculate(array $lines, ?int $thresholdAed = null): array
    {
        $threshold = $thresholdAed ?? $this->thresholdAed;
        $rows = [];
        $subtotal = $vat = 0;

        foreach ($lines as $line) {
            $quantityMilli = (int) round((float) $line['quantity'] * 1000);
            $priceFils = (int) round((float) $line['unit_price'] * 100);
            $taxable = (bool) ($line['taxable'] ?? true);

            $netFils = intdiv($quantityMilli * $priceFils + 500, 1000);
            $vatFils = $taxable ? intdiv($netFils * $this->vatRatePercent + 50, 100) : 0;

            $subtotal += $netFils;
            $vat += $vatFils;
            $rows[] = [
                'description' => (string) ($line['description'] ?? ''),
                'quantity' => self::quantity($quantityMilli),
                'unit_price' => self::aed($priceFils),
                'taxable' => $taxable,
                'net' => self::aed($netFils),
                'vat' => self::aed($vatFils),
                'total' => self::aed($netFils + $vatFils),
            ];
        }

        $grand = $subtotal + $vat;

        return [
            'currency' => 'AED',
            'vat_rate_percent' => $this->vatRatePercent,
            'lines' => $rows,
            'subtotal' => self::aed($subtotal),
            'vat_total' => self::aed($vat),
            'grand_total' => self::aed($grand),
            'subtotal_fils' => $subtotal,
            'vat_total_fils' => $vat,
            'grand_total_fils' => $grand,
            'threshold_aed' => $threshold,
            // A threshold of 0 means no ceiling: nothing is escalated.
            'decision' => $threshold === 0 || $grand <= $threshold * 100 ? self::AUTO_PASS : self::ESCALATE_WHATSAPP,
        ];
    }

    /** Fils to an exact AED string with two decimals, e.g. 952381 → "9523.81". */
    public static function aed(int $fils): string
    {
        return sprintf('%d.%02d', intdiv($fils, 100), $fils % 100);
    }

    /** Thousandths to a decimal string without trailing zeros, e.g. 2500 → "2.5". */
    private static function quantity(int $milli): string
    {
        $text = sprintf('%d.%03d', intdiv($milli, 1000), $milli % 1000);

        return rtrim(rtrim($text, '0'), '.');
    }
}
