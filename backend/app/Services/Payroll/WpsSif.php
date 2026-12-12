<?php

namespace App\Services\Payroll;

use App\Models\PayrollEmployee;
use App\Models\PayrollSetting;
use Carbon\CarbonImmutable;
use InvalidArgumentException;

/**
 * Builds a month's Salary Information File (SIF) for the UAE Wage Protection System, in the
 * Ministry's format as banks publish it (for example Dubai Islamic Bank's WPS file format guide):
 *
 *   EDR,<employee id>,<agent routing>,<account>,<pay start>,<pay end>,<days>,<fixed>,<variable>,<leave days>
 *   SCR,<employer id>,<employer bank routing>,<YYYY-MM-DD>,<HHMM>,<MMYYYY>,<EDR count>,<total>,AED,<reference>
 *
 * Amounts are worked in integer fils. Unpaid leave takes a 30th of the monthly fixed pay a day,
 * the usual UAE practice; the owner sees that rule on the page.
 */
final class WpsSif
{
    public const MAX_EMPLOYEES = 500;

    /**
     * @param  iterable<PayrollEmployee>  $employees
     * @param  array<int, array{variable_fils?: int, unpaid_days?: int}>  $inputs  by employee id
     * @return array{filename: string, content: string, summary: array}
     */
    public function build(PayrollSetting $employer, iterable $employees, CarbonImmutable $month, array $inputs, CarbonImmutable $now, string $reference = ''): array
    {
        $start = $month->startOfMonth();
        $end = $month->endOfMonth()->startOfDay();
        $days = $start->daysInMonth;
        $employerId = self::employerId($employer->establishment_id);
        if (! preg_match('/^\d{9}$/', $employer->bank_routing_code)) {
            throw new InvalidArgumentException('رمز توجيه بنك المنشأة يجب أن يكون 9 أرقام.');
        }

        $lines = [];
        $summary = [];
        $fixedTotal = 0;
        $variableTotal = 0;
        foreach ($employees as $employee) {
            $in = $inputs[$employee->id] ?? [];
            $unpaid = (int) ($in['unpaid_days'] ?? 0);
            $variable = (int) ($in['variable_fils'] ?? 0);
            if ($unpaid < 0 || $unpaid > $days) {
                throw new InvalidArgumentException("أيام الإجازة بلا راتب لـ{$employee->name} يجب أن تكون بين 0 و{$days}.");
            }
            if ($variable < 0) {
                throw new InvalidArgumentException("المبلغ المتغير لـ{$employee->name} لا يكون سالباً.");
            }
            $monthly = $employee->basic_fils + $employee->allowances_fils;
            $deduction = intdiv($monthly * $unpaid + 15, 30);
            $fixed = max(0, $monthly - $deduction);

            $personId = self::personId((string) $employee->person_id, $employee->name);
            $routing = self::routing($employee->routing_code, $employee->name);
            $account = self::account((string) $employee->account, $employee->name);

            $lines[] = implode(',', [
                'EDR', $personId, $routing, $account, $start->toDateString(), $end->toDateString(), $days,
                self::amount($fixed), self::amount($variable), $unpaid,
            ]);
            $fixedTotal += $fixed;
            $variableTotal += $variable;
            $summary[] = $employee->masked() + [
                'fixed' => self::amount($fixed),
                'variable' => self::amount($variable),
                'unpaid_days' => $unpaid,
                'deduction' => self::amount($deduction),
                'net' => self::amount($fixed + $variable),
            ];
        }
        if ($lines === []) {
            throw new InvalidArgumentException('لا يوجد موظفون نشطون في كشف هذا الشهر.');
        }
        if (count($lines) > self::MAX_EMPLOYEES) {
            throw new InvalidArgumentException('الكشف أكبر من '.self::MAX_EMPLOYEES.' موظف.');
        }

        $total = $fixedTotal + $variableTotal;
        $lines[] = implode(',', [
            'SCR', $employerId, $employer->bank_routing_code, $now->toDateString(), $now->format('Hi'), $start->format('mY'),
            count($lines), self::amount($total), 'AED', self::reference($reference),
        ]);

        return [
            'filename' => $employerId.$now->format('ymdHis').'.SIF',
            'content' => implode("\r\n", $lines)."\r\n",
            'summary' => [
                'month' => $start->format('Y-m'),
                'days_in_month' => $days,
                'employees' => count($summary),
                'fixed_total' => self::amount($fixedTotal),
                'variable_total' => self::amount($variableTotal),
                'total' => self::amount($total),
                'lines' => $summary,
            ],
        ];
    }

    /** The MOHRE establishment id: digits padded to 13, or 13 to 35 letters and digits. */
    public static function employerId(string $value): string
    {
        $value = strtoupper(preg_replace('/[\s-]/', '', $value) ?? '');
        if (preg_match('/^\d{1,13}$/', $value)) {
            return str_pad($value, 13, '0', STR_PAD_LEFT);
        }
        if (preg_match('/^[A-Z0-9]{13,35}$/', $value)) {
            return $value;
        }
        throw new InvalidArgumentException('رقم المنشأة لدى وزارة الموارد البشرية غير صحيح.');
    }

    public static function personId(string $value, string $name = ''): string
    {
        $value = strtoupper(preg_replace('/[\s-]/', '', $value) ?? '');
        if (! preg_match('/^[A-Z0-9]{14,35}$/', $value)) {
            throw new InvalidArgumentException(trim("الرقم الشخصي لدى الوزارة {$name}").' يجب أن يكون 14 خانة على الأقل.');
        }

        return $value;
    }

    public static function routing(string $value, string $name = ''): string
    {
        if (! preg_match('/^\d{9}$/', $value)) {
            throw new InvalidArgumentException(trim("رمز توجيه بنك {$name}").' يجب أن يكون 9 أرقام.');
        }

        return $value;
    }

    /** An IBAN (AE and 21 more characters) or an account with the agent, up to 23 characters. */
    public static function account(string $value, string $name = ''): string
    {
        $value = strtoupper(preg_replace('/[\s-]/', '', $value) ?? '');
        $iban = str_starts_with($value, 'AE');
        if (($iban && ! preg_match('/^AE\d{21}$/', $value)) || (! $iban && ! preg_match('/^[A-Z0-9]{1,23}$/', $value))) {
            throw new InvalidArgumentException(trim("رقم الآيبان أو الحساب {$name}").' غير صحيح: الآيبان الإماراتي 23 خانة تبدأ بـ AE.');
        }

        return $value;
    }

    public static function amount(int $fils): string
    {
        return intdiv($fils, 100).'.'.str_pad((string) ($fils % 100), 2, '0', STR_PAD_LEFT);
    }

    /** The optional employer reference: no commas or line breaks, at most 35 characters, ASCII. */
    private static function reference(string $value): string
    {
        return substr(trim(preg_replace('/[^A-Za-z0-9 .\/-]/', '', $value) ?? ''), 0, 35);
    }
}
