<?php

namespace App\Services;

use App\Models\PurchaseInvoice;
use App\Models\User;
use App\Models\ZohoBooksConnection;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

/**
 * Zoho Books, through its REST API v3: connecting an account with OAuth, listing its organisations
 * and accounts, and turning each posted purchase invoice into a balanced manual journal there.
 *
 * Najem's own ledger stays the record; Zoho receives a copy. A call that fails never rolls back an
 * invoice: the failure is kept on the invoice in polite Arabic and can be retried. Zoho's raw
 * replies go to the log only.
 */
class ZohoBooks
{
    public const PUSHED = 'pushed';

    public const FAILED = 'failed';

    public const REMOVED = 'removed';

    /** Read the organisation and its accounts, and create journals: nothing more. */
    public const SCOPES = 'ZohoBooks.settings.READ,ZohoBooks.accountants.READ,ZohoBooks.accountants.CREATE,ZohoBooks.accountants.DELETE';

    private const ACCOUNTS_SERVER = '#^https://accounts\.zoho\.(com|eu|in|com\.au|jp|ca|sa|ae|uk|com\.cn)$#';

    private const API_DOMAIN = '#^https://www\.zohoapis\.(com|eu|in|com\.au|jp|ca|sa|ae|uk|com\.cn)$#';

    private const STATE_MINUTES = 15;

    /** Najem's ledger codes and the connection field holding the Zoho account each one goes to. */
    private const ACCOUNT_FIELDS = ['5100' => 'expense_account_id', '1410' => 'vat_account_id', '2100' => 'payable_account_id'];

    public function __construct(private readonly PlanLimits $limits) {}

    public function configured(): bool
    {
        $config = config('services.zoho_books');

        return filled($config['client_id'] ?? null) && filled($config['client_secret'] ?? null) && filled($config['redirect_uri'] ?? null);
    }

    /** The connection this account's invoices use: its own, or its team's. */
    public function connectionFor(?User $user): ?ZohoBooksConnection
    {
        $ids = $this->limits->accountIds($user);

        return $ids === [] ? null : ZohoBooksConnection::query()->whereIn('user_id', $ids)->oldest('id')->first();
    }

    /** Zoho's consent page; the state names the account and can be used once, within 15 minutes. */
    public function authorizeUrl(User $user): string
    {
        $nonce = Str::random(32);
        Cache::put('zoho-books-state:'.$nonce, $user->id, now()->addMinutes(self::STATE_MINUTES));
        $state = encrypt(['u' => $user->id, 'n' => $nonce]);

        return 'https://accounts.zoho.com/oauth/v2/auth?'.http_build_query([
            'scope' => self::SCOPES,
            'client_id' => config('services.zoho_books.client_id'),
            'response_type' => 'code',
            'access_type' => 'offline',
            'prompt' => 'consent',
            'redirect_uri' => config('services.zoho_books.redirect_uri'),
            'state' => $state,
        ]);
    }

    /**
     * Completes the consent: checks the state belongs to this account and is unused, trades the code
     * for tokens at the account's own Zoho data centre, and picks the organisation if there is one.
     */
    public function connect(User $user, string $state, string $code, ?string $accountsServer): ZohoBooksConnection
    {
        try {
            $payload = decrypt($state);
        } catch (DecryptException) {
            throw new RuntimeException('رابط الربط غير صالح. ابدأ الربط من جديد.');
        }
        $nonce = is_array($payload) ? (string) ($payload['n'] ?? '') : '';
        if (($payload['u'] ?? null) !== $user->id || $nonce === '' || Cache::pull('zoho-books-state:'.$nonce) !== $user->id) {
            throw new RuntimeException('انتهت صلاحية رابط الربط أو استُخدم من قبل. ابدأ الربط من جديد.');
        }

        $server = $accountsServer ?: 'https://accounts.zoho.com';
        if (! preg_match(self::ACCOUNTS_SERVER, $server)) {
            throw new RuntimeException('مركز بيانات Zoho غير معروف. ابدأ الربط من جديد.');
        }

        $token = $this->tokenRequest($server, [
            'grant_type' => 'authorization_code',
            'code' => $code,
            'redirect_uri' => config('services.zoho_books.redirect_uri'),
        ]);
        if (blank($token['refresh_token'] ?? null)) {
            throw new RuntimeException('لم يمنح Zoho صلاحية دائمة. ابدأ الربط من جديد ووافق على الصلاحيات.');
        }
        $apiDomain = (string) ($token['api_domain'] ?? '');
        if (! preg_match(self::API_DOMAIN, $apiDomain)) {
            throw new RuntimeException('مركز بيانات Zoho غير معروف. ابدأ الربط من جديد.');
        }

        $connection = $this->connectionFor($user) ?? new ZohoBooksConnection(['user_id' => $user->id]);
        $connection->fill([
            'accounts_server' => $server,
            'api_domain' => $apiDomain,
            'refresh_token' => $token['refresh_token'],
            'access_token' => $token['access_token'] ?? null,
            'access_expires_at' => now()->addSeconds((int) ($token['expires_in'] ?? 3600)),
            'organization_id' => null,
            'organization_name' => null,
            'currency_code' => null,
            'expense_account_id' => null,
            'vat_account_id' => null,
            'payable_account_id' => null,
        ])->save();

        $organizations = $this->organizations($connection);
        if (count($organizations) === 1) {
            $this->chooseOrganization($connection, $organizations[0]['id']);
        }

        return $connection->refresh();
    }

    /** Revokes the grant at Zoho (best effort) and forgets the connection. */
    public function disconnect(ZohoBooksConnection $connection): void
    {
        try {
            Http::asForm()->timeout(10)->post($connection->accounts_server.'/oauth/v2/token/revoke', ['token' => $connection->refresh_token]);
        } catch (Throwable $e) {
            Log::warning('Zoho Books revoke failed', ['error' => $e->getMessage()]);
        }
        $connection->delete();
    }

    /** @return list<array{id: string, name: string, currency: string}> */
    public function organizations(ZohoBooksConnection $connection): array
    {
        $body = $this->call($connection, 'get', 'organizations');

        return array_values(array_map(fn (array $org): array => [
            'id' => (string) $org['organization_id'],
            'name' => (string) ($org['name'] ?? ''),
            'currency' => (string) ($org['currency_code'] ?? ''),
        ], $body['organizations'] ?? []));
    }

    public function chooseOrganization(ZohoBooksConnection $connection, string $organizationId): void
    {
        $organization = collect($this->organizations($connection))->firstWhere('id', $organizationId);
        if (! $organization) {
            throw new RuntimeException('هذه المنشأة ليست في حساب Zoho Books المربوط.');
        }
        $changed = $connection->organization_id !== $organization['id'];
        $connection->fill([
            'organization_id' => $organization['id'],
            'organization_name' => $organization['name'],
            'currency_code' => $organization['currency'],
        ] + ($changed ? ['expense_account_id' => null, 'vat_account_id' => null, 'payable_account_id' => null] : []));

        // Suggest the three accounts the first time, from the organisation's own chart.
        if ($changed || ! $connection->ready()) {
            $connection->fill(array_filter($this->suggest($this->accounts($connection)), fn ($id) => $id !== null));
        }
        $connection->save();
    }

    /** @return list<array{id: string, name: string, code: string, type: string}> */
    public function accounts(ZohoBooksConnection $connection): array
    {
        if (blank($connection->organization_id)) {
            return [];
        }
        $body = $this->call($connection, 'get', 'chartofaccounts', ['filter_by' => 'AccountType.Active']);

        return array_values(array_map(fn (array $account): array => [
            'id' => (string) $account['account_id'],
            'name' => (string) ($account['account_name'] ?? ''),
            'code' => (string) ($account['account_code'] ?? ''),
            'type' => (string) ($account['account_type'] ?? ''),
        ], $body['chartofaccounts'] ?? []));
    }

    /**
     * Sends a posted invoice to Zoho as a manual journal, once. Returns the invoice's Zoho status,
     * or null when the account has no ready connection that pushes automatically (unless forced).
     */
    public function push(PurchaseInvoice $invoice, bool $force = false): ?string
    {
        if ($invoice->status !== PurchaseInvoice::STATUS_POSTED || filled($invoice->zoho_journal_id)) {
            return $invoice->zoho_status;
        }
        $connection = $this->connectionFor($invoice->user_id ? User::query()->find($invoice->user_id) : null);
        if (! $connection || ! $connection->ready() || (! $connection->auto_push && ! $force)) {
            return $invoice->zoho_status;
        }
        if ($connection->currency_code && strtoupper($connection->currency_code) !== 'AED') {
            return $this->fail($invoice, 'عملة المنشأة في Zoho Books ليست الدرهم الإماراتي، فلم يُرسل القيد.');
        }

        $lines = [];
        foreach ($invoice->ledger_entries ?? [] as $entry) {
            $field = self::ACCOUNT_FIELDS[$entry['code'] ?? ''] ?? null;
            $debit = (float) ($entry['debit'] ?? 0);
            $credit = (float) ($entry['credit'] ?? 0);
            if (! $field || ($debit <= 0 && $credit <= 0)) {
                continue;
            }
            $lines[] = [
                'account_id' => $connection->{$field},
                'debit_or_credit' => $debit > 0 ? 'debit' : 'credit',
                'amount' => round($debit > 0 ? $debit : $credit, 2),
                'description' => $entry['name_ar'] ?? '',
            ];
        }

        try {
            $body = $this->call($connection, 'post', 'journals', [], [
                'journal_date' => ($invoice->invoice_date ?? $invoice->created_at ?? now())->toDateString(),
                'reference_number' => $invoice->reference,
                'notes' => Str::limit("فاتورة مورد من نجم {$invoice->reference}: {$invoice->supplier_name} رقم {$invoice->invoice_number}", 480),
                'line_items' => $lines,
            ]);
        } catch (RuntimeException $e) {
            return $this->fail($invoice, $e->getMessage());
        }
        $journalId = (string) ($body['journal']['journal_id'] ?? '');
        if ($journalId === '') {
            return $this->fail($invoice, 'لم يؤكد Zoho Books إنشاء القيد. أعد المحاولة لاحقاً.');
        }
        $invoice->forceFill(['zoho_status' => self::PUSHED, 'zoho_journal_id' => $journalId, 'zoho_error' => null, 'zoho_pushed_at' => now()])->save();

        return self::PUSHED;
    }

    /** Takes the invoice's journal out of Zoho when the invoice leaves Najem's books (withdrawn to edit). */
    public function remove(PurchaseInvoice $invoice): ?string
    {
        if (blank($invoice->zoho_journal_id)) {
            return $invoice->zoho_status;
        }
        // Whatever happens, the invoice no longer holds the journal, so a corrected copy can be sent again.
        $journal = $invoice->zoho_journal_id;
        $invoice->forceFill(['zoho_journal_id' => null]);
        $connection = $this->connectionFor($invoice->user_id ? User::query()->find($invoice->user_id) : null);
        if (! $connection || ! $connection->organization_id) {
            return $this->fail($invoice, "سُحبت الفاتورة لكن قيدها {$invoice->reference} ما زال في Zoho Books لأن الربط أُلغي. احذفه هناك يدوياً.");
        }
        try {
            $this->call($connection, 'delete', 'journals/'.rawurlencode($journal));
        } catch (RuntimeException) {
            return $this->fail($invoice, "سُحبت الفاتورة لكن تعذّر حذف قيدها {$invoice->reference} من Zoho Books. احذفه هناك يدوياً.");
        }
        $invoice->forceFill(['zoho_status' => self::REMOVED, 'zoho_journal_id' => null, 'zoho_error' => null])->save();

        return self::REMOVED;
    }

    /**
     * Zoho's default accounts for a purchase: an expense account, the input VAT account, and
     * accounts payable. Null where the chart has no clear match; the person picks it.
     *
     * @param  list<array{id: string, name: string, code: string, type: string}>  $accounts
     * @return array{expense_account_id: ?string, vat_account_id: ?string, payable_account_id: ?string}
     */
    public function suggest(array $accounts): array
    {
        $find = function (callable $test) use ($accounts): ?string {
            foreach ($accounts as $account) {
                if ($test($account)) {
                    return $account['id'];
                }
            }

            return null;
        };
        $name = fn (array $a): string => mb_strtolower($a['name']);

        return [
            'expense_account_id' => $find(fn ($a) => $a['type'] === 'expense' && str_contains($name($a), 'purchase'))
                ?? $find(fn ($a) => $a['type'] === 'cost_of_goods_sold')
                ?? $find(fn ($a) => $a['type'] === 'expense'),
            'vat_account_id' => $find(fn ($a) => str_contains($name($a), 'input') && (str_contains($name($a), 'vat') || str_contains($name($a), 'tax')))
                ?? $find(fn ($a) => str_contains($name($a), 'ضريبة') && str_contains($name($a), 'مدخلات')),
            'payable_account_id' => $find(fn ($a) => $a['type'] === 'accounts_payable'),
        ];
    }

    /** @return array<string, mixed> */
    private function call(ZohoBooksConnection $connection, string $method, string $path, array $query = [], ?array $json = null): array
    {
        $url = $connection->api_domain.'/books/v3/'.$path;
        if ($path !== 'organizations') {
            $query['organization_id'] = $connection->organization_id;
        }
        try {
            $request = Http::withHeaders(['Authorization' => 'Zoho-oauthtoken '.$this->accessToken($connection)])->acceptJson()->timeout(15);
            $response = match ($method) {
                'get' => $request->get($url, $query),
                'post' => $request->post($url.'?'.http_build_query($query), $json ?? []),
                'delete' => $request->delete($url.'?'.http_build_query($query)),
            };
        } catch (RuntimeException $e) {
            throw $e;
        } catch (Throwable $e) {
            Log::warning('Zoho Books request failed', ['path' => $path, 'error' => $e->getMessage()]);
            throw new RuntimeException('تعذّر الوصول إلى Zoho Books الآن. أعد المحاولة بعد قليل.');
        }

        return $this->body($response, $path);
    }

    /** @return array<string, mixed> */
    private function body(Response $response, string $path): array
    {
        $body = $response->json() ?? [];
        if ($response->successful() && (int) ($body['code'] ?? 0) === 0) {
            return $body;
        }
        Log::warning('Zoho Books replied with an error', ['path' => $path, 'status' => $response->status(), 'code' => $body['code'] ?? null, 'message' => $body['message'] ?? null]);

        throw new RuntimeException(match (true) {
            $response->status() === 401 => 'انتهت صلاحية الربط مع Zoho Books. افصل الربط ثم اربطه من جديد.',
            $response->status() === 429 => 'وصل Zoho Books إلى حد الطلبات المسموح. أعد المحاولة بعد قليل.',
            default => 'رفض Zoho Books الطلب. تأكد من الحسابات المختارة في إعدادات الربط ثم أعد المحاولة.',
        });
    }

    private function accessToken(ZohoBooksConnection $connection): string
    {
        if (filled($connection->access_token) && $connection->access_expires_at?->isAfter(now()->addMinute())) {
            return $connection->access_token;
        }
        $token = $this->tokenRequest($connection->accounts_server, [
            'grant_type' => 'refresh_token',
            'refresh_token' => $connection->refresh_token,
        ]);
        $connection->forceFill([
            'access_token' => $token['access_token'],
            'access_expires_at' => now()->addSeconds((int) ($token['expires_in'] ?? 3600)),
        ])->save();

        return $token['access_token'];
    }

    /** @return array<string, mixed> */
    private function tokenRequest(string $server, array $fields): array
    {
        try {
            $response = Http::asForm()->acceptJson()->timeout(15)->post($server.'/oauth/v2/token', $fields + [
                'client_id' => config('services.zoho_books.client_id'),
                'client_secret' => config('services.zoho_books.client_secret'),
            ]);
        } catch (Throwable $e) {
            Log::warning('Zoho token request failed', ['error' => $e->getMessage()]);
            throw new RuntimeException('تعذّر الوصول إلى Zoho الآن. أعد المحاولة بعد قليل.');
        }
        $body = $response->json() ?? [];
        if (! $response->successful() || isset($body['error']) || blank($body['access_token'] ?? null)) {
            Log::warning('Zoho token request refused', ['status' => $response->status(), 'error' => $body['error'] ?? null]);
            throw new RuntimeException('رفض Zoho منح الصلاحية. افصل الربط ثم اربطه من جديد.');
        }

        return $body;
    }

    private function fail(PurchaseInvoice $invoice, string $message): string
    {
        $invoice->forceFill(['zoho_status' => self::FAILED, 'zoho_error' => Str::limit($message, 290)])->save();

        return self::FAILED;
    }
}
