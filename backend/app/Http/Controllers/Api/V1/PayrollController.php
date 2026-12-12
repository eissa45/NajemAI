<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\PayrollEmployee;
use App\Models\PayrollSetting;
use App\Models\User;
use App\Services\Payroll\PayrollAccess;
use App\Services\Payroll\WpsSif;
use Carbon\CarbonImmutable;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;

/**
 * Payroll and WPS salary files for an account's own employees. The BFF sends the session's
 * account id with every call. Person numbers and accounts are stored encrypted and come back
 * only inside the salary file; every other answer shows their last four characters.
 *
 * Payroll is the plan holder's. A team member reaches the holder's payroll only when the holder
 * gave them the payroll task; any other member is refused on every route (PayrollAccess).
 */
class PayrollController extends Controller
{
    public function __construct(private readonly WpsSif $sif, private readonly PayrollAccess $access) {}

    /** Whether the signed-in account may see payroll, for the menu and the page; never refused. */
    public function access(Request $request): JsonResponse
    {
        $user = $this->account($request);
        $owner = $this->access->payrollOwner($user);

        return response()->json(['allowed' => $owner !== null, 'holder' => $owner !== null && $owner->id === $user->id]);
    }

    public function show(Request $request): JsonResponse
    {
        return response()->json($this->state($this->owner($request)));
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        $data = $request->validate([
            'establishment_id' => ['required', 'string', 'max:40'],
            'bank_routing_code' => ['required', 'string', 'max:12'],
        ]);
        $values = $this->checked(fn () => [
            'establishment_id' => WpsSif::employerId($data['establishment_id']),
            'bank_routing_code' => WpsSif::routing(preg_replace('/\s/', '', $data['bank_routing_code']) ?? ''),
        ]);
        PayrollSetting::query()->updateOrCreate(['user_id' => $user->id], $values);

        return response()->json($this->state($user));
    }

    public function storeEmployee(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        if (PayrollEmployee::query()->where('user_id', $user->id)->count() >= WpsSif::MAX_EMPLOYEES) {
            throw ValidationException::withMessages(['name' => 'وصلت إلى الحد الأعلى لعدد الموظفين.']);
        }
        $employee = new PayrollEmployee(['user_id' => $user->id]);
        $this->fill($employee, $request, creating: true);

        return response()->json($this->state($user), 201);
    }

    public function updateEmployee(Request $request, int $employee): JsonResponse
    {
        $user = $this->owner($request);
        $this->fill($this->employee($user, $employee), $request, creating: false);

        return response()->json($this->state($user));
    }

    public function destroyEmployee(Request $request, int $employee): JsonResponse
    {
        $user = $this->owner($request);
        $this->employee($user, $employee)->delete();

        return response()->json($this->state($user));
    }

    /** A month's payroll: the totals per employee, and the SIF file to upload to the bank. */
    public function run(Request $request): JsonResponse
    {
        $user = $this->owner($request);
        $data = $request->validate([
            'month' => ['required', 'date_format:Y-m'],
            'reference' => ['nullable', 'string', 'max:35'],
            'lines' => ['array', 'max:'.WpsSif::MAX_EMPLOYEES],
            'lines.*.employee_id' => ['required', 'integer'],
            'lines.*.variable' => ['nullable', 'numeric', 'min:0', 'max:10000000'],
            'lines.*.unpaid_days' => ['nullable', 'integer', 'min:0', 'max:31'],
        ]);
        $employer = PayrollSetting::query()->where('user_id', $user->id)->first();
        if ($employer === null) {
            throw ValidationException::withMessages(['month' => 'أدخل أولاً رقم المنشأة ورمز توجيه بنكها.']);
        }
        $inputs = [];
        foreach ($data['lines'] ?? [] as $line) {
            $inputs[(int) $line['employee_id']] = [
                'variable_fils' => (int) round(((float) ($line['variable'] ?? 0)) * 100),
                'unpaid_days' => (int) ($line['unpaid_days'] ?? 0),
            ];
        }
        $employees = PayrollEmployee::query()->where('user_id', $user->id)->where('active', true)->orderBy('name')->get();
        $now = CarbonImmutable::now('Asia/Dubai');

        return response()->json($this->checked(fn () => $this->sif->build(
            $employer, $employees, CarbonImmutable::createFromFormat('!Y-m', $data['month'], 'Asia/Dubai'), $inputs, $now, (string) ($data['reference'] ?? ''),
        )));
    }

    private function fill(PayrollEmployee $employee, Request $request, bool $creating): void
    {
        $need = $creating ? 'required' : 'sometimes';
        $data = $request->validate([
            'name' => [$need, 'string', 'max:120'],
            'person_id' => [$need, 'string', 'max:40'],
            'routing_code' => [$need, 'string', 'max:12'],
            'account' => [$need, 'string', 'max:40'],
            'basic' => [$need, 'numeric', 'min:0', 'max:10000000'],
            'allowances' => ['nullable', 'numeric', 'min:0', 'max:10000000'],
            'active' => ['sometimes', 'boolean'],
        ]);
        $this->checked(function () use ($employee, $data) {
            if (isset($data['name'])) {
                $employee->name = trim($data['name']);
            }
            if (isset($data['person_id'])) {
                $employee->person_id = WpsSif::personId($data['person_id']);
                $employee->person_id_last4 = substr($employee->person_id, -4);
            }
            if (isset($data['routing_code'])) {
                $employee->routing_code = WpsSif::routing(preg_replace('/\s/', '', $data['routing_code']) ?? '');
            }
            if (isset($data['account'])) {
                $employee->account = WpsSif::account($data['account']);
                $employee->account_last4 = substr($employee->account, -4);
            }
            if (isset($data['basic'])) {
                $employee->basic_fils = (int) round(((float) $data['basic']) * 100);
            }
            if (array_key_exists('allowances', $data)) {
                $employee->allowances_fils = (int) round(((float) ($data['allowances'] ?? 0)) * 100);
            }
            if (isset($data['active'])) {
                $employee->active = (bool) $data['active'];
            }
        });
        $employee->save();
    }

    /** A rule broken in WpsSif comes back as a validation error the page shows. */
    private function checked(callable $work): mixed
    {
        try {
            return $work();
        } catch (InvalidArgumentException $e) {
            throw ValidationException::withMessages(['payroll' => $e->getMessage()]);
        }
    }

    private function employee(User $user, int $id): PayrollEmployee
    {
        return PayrollEmployee::query()->where('user_id', $user->id)->findOrFail($id);
    }

    /** The account whose payroll this request works on: the holder's, or a polite refusal. */
    private function owner(Request $request): User
    {
        $owner = $this->access->payrollOwner($this->account($request));
        if ($owner === null) {
            throw new HttpResponseException(response()->json(['message' => PayrollAccess::REFUSAL], 403));
        }

        return $owner;
    }

    private function account(Request $request): User
    {
        $data = $request->validate(['user_id' => ['required', 'integer', 'min:1']]);

        return User::query()->findOrFail((int) $data['user_id']);
    }

    /** @return array<string, mixed> */
    private function state(User $user): array
    {
        $settings = PayrollSetting::query()->where('user_id', $user->id)->first();

        return [
            'settings' => $settings ? ['establishment_id' => $settings->establishment_id, 'bank_routing_code' => $settings->bank_routing_code] : null,
            'employees' => PayrollEmployee::query()->where('user_id', $user->id)->orderBy('name')->get()
                ->map(fn (PayrollEmployee $e) => $e->masked())->all(),
        ];
    }
}
