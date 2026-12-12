<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\DailyClosings;
use App\Services\FoodCost;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use InvalidArgumentException;

/**
 * Food cost for a period, and the holder's settings behind it: which suppliers count, and the
 * branch of an invoice. The BFF sends the session's account id. Amounts leave in AED.
 */
class FoodCostController extends Controller
{
    public function __construct(private readonly FoodCost $food, private readonly DailyClosings $closings) {}

    public function show(Request $request): JsonResponse
    {
        $user = $this->person($request);
        $data = $request->validate([
            'from' => ['required', 'date_format:Y-m-d'],
            'to' => ['required', 'date_format:Y-m-d', 'after_or_equal:from'],
        ]);
        $from = CarbonImmutable::parse($data['from'], DailyClosings::TIMEZONE);
        $to = CarbonImmutable::parse($data['to'], DailyClosings::TIMEZONE);
        if ($from->diffInDays($to) > 366) {
            return response()->json(['message' => 'اختر فترة سنة على الأكثر.'], 422);
        }

        return response()->json($this->present($this->food->compute($user, $from, $to)) + [
            'is_holder' => $this->closings->isHolder($user),
            'branch_options' => $this->closings->branches($user)->map(fn ($b) => ['id' => $b->id, 'name' => $b->name])->values()->all(),
        ]);
    }

    /** Sets the food cost target in percent, or removes it with null (holder only). */
    public function target(Request $request): JsonResponse
    {
        $user = $this->person($request);
        $data = $request->validate(['target' => ['present', 'nullable', 'numeric']]);

        return $this->attempt(fn () => $this->food->setTarget($user, $data['target'] === null ? null : (float) $data['target']));
    }

    public function supplier(Request $request): JsonResponse
    {
        $user = $this->person($request);
        $data = $request->validate(['supplier' => ['required', 'string', 'max:255'], 'counted' => ['required', 'boolean']]);

        return $this->attempt(fn () => $this->food->setSupplier($user, $data['supplier'], (bool) $data['counted']));
    }

    public function invoiceBranch(Request $request, string $reference): JsonResponse
    {
        $user = $this->person($request);
        $data = $request->validate(['branch_id' => ['required', 'integer', 'min:0']]);

        return $this->attempt(fn () => $this->food->setInvoiceBranch($user, $reference, (int) $data['branch_id']));
    }

    private function attempt(callable $change): JsonResponse
    {
        try {
            $change();
        } catch (InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->json(['saved' => true]);
    }

    private function person(Request $request): User
    {
        $data = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);

        return User::query()->findOrFail((int) $data['user_id']);
    }

    /** Fils to AED for the page. @return array<string, mixed> */
    private function present(array $r): array
    {
        $aed = fn (int $fils) => $fils / 100;

        return [
            'from' => $r['from'],
            'to' => $r['to'],
            'sales_source' => $r['sales_source'],
            'sales' => $aed($r['sales_fils']),
            'cogs' => $aed($r['cogs_fils']),
            'percent' => $r['percent'],
            'target' => $r['target'],
            'over' => $r['over'],
            'missing_sales_days' => $r['missing_sales_days'],
            'branches' => array_map(fn ($b) => ['branch_id' => $b['branch_id'], 'name' => $b['name'], 'sales' => $aed($b['sales_fils']), 'cogs' => $aed($b['cogs_fils']), 'percent' => $b['percent'], 'over' => $b['over']], $r['branches']),
            'unassigned_cogs' => $aed($r['unassigned_cogs_fils']),
            'excluded' => $aed($r['excluded_fils']),
            'suppliers' => array_map(fn ($s) => ['name' => $s['name'], 'net' => $aed($s['net_fils']), 'invoices' => $s['invoices'], 'counted' => $s['counted']], $r['suppliers']),
            'invoices_without_branch' => array_map(fn ($i) => ['reference' => $i['reference'], 'supplier' => $i['supplier'], 'date' => $i['date'], 'net' => $aed($i['net_fils'])], $r['invoices_without_branch']),
        ];
    }
}
